// @ts-check
/**
 * Atributos de cliente, segmentación por recencia, frecuencia y monto, etapa del ciclo de vida,
 * ciclo de recompra por categoría, oportunidades y próxima mejor acción.
 *
 * Definiciones:
 * - Solo cuentan las compras con cliente (nunca las ventas de mostrador). Una compra es una factura;
 *   las notas crédito y devoluciones restan en el monto pero no cuentan como compra.
 * - Recencia: días civiles desde la última factura. Frecuencia de 12 meses: facturas en los últimos
 *   365 días (incluido hoy). Monto de 12 meses: facturas menos notas crédito en ese plazo.
 * - Puntos de recencia y frecuencia con umbrales fijos (`segmentos.rfm`); el monto por terciles de la
 *   base (alto, medio, bajo) porque la base es pequeña.
 * - Los siete segmentos se asignan en este orden de precedencia (el primero que cumple gana):
 *   recién llegados, en riesgo, dormidos, grandes acuaristas, fieles, prometedores, ocasionales.
 *   «Antes» en riesgo y dormidos se mide con las facturas de toda la historia del cliente.
 *
 * Dueño: PV-06.
 */
import { diaCivil, diferenciaDias, sumarDias, compararInstantes } from './tiempo.js';
import { normalizarTexto } from './texto.js';

/** @param {any} coleccion lista, mapa o registro → Map por id */
const mapaPorId = (coleccion) => (coleccion instanceof Map ? coleccion : new Map((Array.isArray(coleccion) ? coleccion : Object.values(coleccion || {})).map((x) => [x.id, x])));

/** @param {any} c */
const esFactura = (c) => (c.tipoDocumento ?? 'factura') === 'factura' && (c.total ?? 0) > 0;
/** @param {any} c */
const esAjuste = (c) => c.tipoDocumento === 'nota-credito' || c.tipoDocumento === 'devolucion';

/** Días dentro de «12 meses». */
const DIAS_12M = 365;

/**
 * Atributos de un cliente a una fecha.
 * El quinto parámetro, opcional, trae el catálogo para agrupar por categoría y detectar kits:
 * `{productos, categorias, acuarios}` (listas o mapas). Sin él se usan `linea.categoriaId` y `linea.esKit`.
 * @param {any} cliente @param {any[]} compras @param {string} ahora @param {Record<string, any>} ajustes
 * @param {{productos?:any, categorias?:any, acuarios?:any[]}} [extra]
 */
export function atributosCliente(cliente, compras, ahora, ajustes, extra = {}) {
  const productos = mapaPorId(extra.productos);
  const categorias = mapaPorId(extra.categorias);
  const hoy = diaCivil(ahora);
  const propias = (compras || [])
    .filter((c) => c.clienteId === cliente.id && !c.ventaMostrador && compararInstantes(c.fecha, ahora) <= 0)
    .sort((a, b) => compararInstantes(a.fecha, b.fecha));
  const facturas = propias.filter(esFactura);

  let frecuencia12m = 0;
  let monto12m = 0;
  let montoTotal = 0;
  let tieneKit = false;
  /** @type {Record<string, {fechas:string[], ultima:string, compras:number, monto:number, clave:string, nombre:string|null}>} */
  const porCategoria = {};
  for (const c of propias) {
    const dias = diferenciaDias(c.fecha, hoy);
    const en12m = dias < DIAS_12M;
    const importe = esAjuste(c) ? -Math.abs(c.total) : c.total;
    montoTotal += importe;
    if (en12m) monto12m += importe;
    if (!esFactura(c)) continue;
    if (en12m) frecuencia12m += 1;
    const dia = diaCivil(c.fecha);
    const vistas = new Set();
    for (const l of c.lineas || []) {
      const p = productos.get(l.productoId);
      if (l.esKit || p?.esKit) tieneKit = true;
      const categoriaId = l.categoriaId ?? p?.categoriaId;
      if (!categoriaId) continue;
      const cat = categorias.get(categoriaId);
      const entrada = porCategoria[categoriaId] ??= { fechas: [], ultima: dia, compras: 0, monto: 0, clave: normalizarTexto(cat?.nombre ?? categoriaId), nombre: cat?.nombre ?? null };
      entrada.monto += l.total ?? 0;
      if (!vistas.has(categoriaId)) {
        vistas.add(categoriaId);
        entrada.compras += 1;
        if (!entrada.fechas.includes(dia)) entrada.fechas.push(dia);
        entrada.ultima = dia;
      }
    }
  }
  const primera = facturas[0] ? diaCivil(facturas[0].fecha) : null;
  const ultima = facturas.length ? diaCivil(facturas[facturas.length - 1].fecha) : null;
  const acuarios = (extra.acuarios || []).filter((a) => a.clienteId === cliente.id && a.activo !== false);
  const recienDias = ajustes['segmentos.recienLlegadosDias'] ?? 60;
  return {
    diasDesdeUltimaCompra: ultima ? diferenciaDias(ultima, hoy) : null,
    diasDesdePrimeraCompra: primera ? diferenciaDias(primera, hoy) : null,
    frecuencia12m,
    frecuenciaTotal: facturas.length,
    monto12m,
    montoTotal,
    primeraCompra: primera,
    ultimaCompra: ultima,
    porCategoria,
    tieneKit,
    acuarios: acuarios.length,
    tiposAcuario: [...new Set(acuarios.map((a) => a.tipo))],
    recienLlegado: primera != null && diferenciaDias(primera, hoy) <= recienDias,
  };
}

/**
 * Cortes de terciles del monto (rango más cercano). Monto bajo: ≤ corteBajo; alto: > corteAlto.
 * Solo cuentan montos positivos.
 * @param {number[]} listaMontos @returns {[number, number]}
 */
export function tercilesMonto(listaMontos) {
  const v = (listaMontos || []).filter((n) => n > 0).sort((a, b) => a - b);
  if (!v.length) return [0, 0];
  return [v[Math.ceil(v.length / 3) - 1], v[Math.ceil((2 * v.length) / 3) - 1]];
}

/**
 * Puntos de 1 a 5 para recencia y frecuencia y de 1 a 3 para monto. Sin compras: todo 0.
 * @param {any} atributos @param {Record<string, any>} ajustes @param {[number, number]} terciles
 * @returns {{r:number, f:number, m:number}}
 */
export function puntajeRFM(atributos, ajustes, terciles) {
  if (atributos.diasDesdeUltimaCompra == null) return { r: 0, f: 0, m: 0 };
  const rfm = ajustes['segmentos.rfm'] ?? { recenciaDias: [30, 60, 90, 180], frecuencia12m: [8, 5, 3, 2] };
  const [r5, r4, r3, r2] = rfm.recenciaDias;
  const d = atributos.diasDesdeUltimaCompra;
  const r = d <= r5 ? 5 : d <= r4 ? 4 : d <= r3 ? 3 : d <= r2 ? 2 : 1;
  const [f5, f4, f3, f2] = rfm.frecuencia12m;
  const n = atributos.frecuencia12m;
  const f = n >= f5 ? 5 : n >= f4 ? 4 : n >= f3 ? 3 : n >= f2 ? 2 : 1;
  const [bajo, alto] = terciles || [0, 0];
  const monto = atributos.monto12m ?? 0;
  const m = monto > alto && alto > 0 ? 3 : monto > bajo ? 2 : 1;
  return { r, f, m };
}

/** Definiciones legibles de los segmentos, en orden de precedencia. */
export const DEFINICIONES_SEGMENTO = [
  { id: 'recien-llegados', texto: 'Primera compra en los últimos días configurados.', accionSugerida: 'Acompañamiento; si compró kit, ya está en un seguimiento.' },
  { id: 'en-riesgo', texto: 'Compraba con frecuencia y ahora lleva tiempo sin comprar (recencia de 2 puntos).', accionSugerida: 'Llamada o mensaje del equipo esta semana.' },
  { id: 'dormidos', texto: 'Compró varias veces y lleva mucho tiempo sin comprar (recencia de 1 punto).', accionSugerida: 'Reactivación con plantilla de marketing.' },
  { id: 'grandes-acuaristas', texto: 'Monto de 12 meses en el tercio alto y frecuencia de 3 puntos o más.', accionSugerida: 'Atención personal y oferta de mantenimiento recurrente.' },
  { id: 'fieles', texto: 'Compra reciente y frecuente (4 puntos o más en recencia y en frecuencia).', accionSugerida: 'Reconocimiento y prioridad en la agenda, sin descuentos innecesarios.' },
  { id: 'prometedores', texto: 'Compra reciente (4 puntos o más) y frecuencia de 2 o 3 puntos.', accionSugerida: 'Recordar los consumibles en su ciclo.' },
  { id: 'ocasionales', texto: 'Una sola compra y no tan reciente.', accionSugerida: 'Solo cumpleaños y campañas generales.' },
];

/**
 * Segmento del cliente (o null si no encaja en ninguno).
 * @param {any} atributos @param {{r:number, f:number, m:number}} rfm @param {Record<string, any>} ajustes
 * @returns {string|null}
 */
export function segmentoDe(atributos, rfm, ajustes) {
  if (!rfm || !rfm.r) return null;
  const recienDias = ajustes['segmentos.recienLlegadosDias'] ?? 60;
  const total = atributos.frecuenciaTotal ?? atributos.frecuencia12m;
  if (atributos.diasDesdePrimeraCompra != null && atributos.diasDesdePrimeraCompra <= recienDias) return 'recien-llegados';
  if (total >= 3 && rfm.r === 2) return 'en-riesgo';
  if (rfm.r === 1 && total >= 2) return 'dormidos';
  if (rfm.m === 3 && rfm.f >= 3) return 'grandes-acuaristas';
  if (rfm.r >= 4 && rfm.f >= 4) return 'fieles';
  if (rfm.r >= 4 && rfm.f >= 2 && rfm.f <= 3) return 'prometedores';
  if (total === 1 && rfm.r <= 3) return 'ocasionales';
  return null;
}

/**
 * Etapa del ciclo de vida: baja (baja total), prospecto (sin compras), nuevo (en un acompañamiento
 * de kit, es decir, con una inscripción activa o pausada que nació de una compra), activo (compra en
 * `segmentos.inactividadDias.activo`), en riesgo (hasta `inactivo`) o inactivo.
 * @param {any} cliente @param {any} atributos @param {{inscripcionesActivas?:any[], conversaciones?:any[]}} ctx @param {Record<string, any>} ajustes
 * @returns {'prospecto'|'nuevo'|'activo'|'en-riesgo'|'inactivo'|'baja'}
 */
export function etapaDe(cliente, atributos, ctx, ajustes) {
  if (cliente?.baja === 'todo') return 'baja';
  if (atributos.diasDesdeUltimaCompra == null) return 'prospecto';
  if ((ctx?.inscripcionesActivas || []).some((i) => ['activa', 'pausada'].includes(i.estado) && (i.compraId || i.esAcompanamiento))) return 'nuevo';
  const { activo = 90, inactivo = 180 } = ajustes['segmentos.inactividadDias'] ?? {};
  const d = atributos.diasDesdeUltimaCompra;
  if (d <= activo) return 'activo';
  if (d <= inactivo) return 'en-riesgo';
  return 'inactivo';
}

/**
 * Regla de un segmento predefinido. Como los segmentos tienen precedencia, la regla compara el
 * segmento ya calculado (`atributos.segmento`, que pone quien llama con `segmentoDe`); así la
 * audiencia de una oferta coincide siempre con el conteo del segmento.
 * @param {string} idSegmento
 */
export function reglaPredefinida(idSegmento) {
  return { campo: 'segmento', operador: '=', valor: idSegmento };
}

/** @param {any} obj @param {string} ruta */
const leer = (obj, ruta) => ruta.split('.').reduce((v, k) => (v == null ? undefined : v[k]), obj);

/**
 * Evalúa una regla `{y}` / `{o}` / `{campo, operador, valor}` sobre los atributos. Los campos admiten
 * rutas con punto (`porCategoria.CAT-0001.compras`). Una comparación con un valor ausente es falsa.
 * @param {any} regla @param {any} atributos @returns {boolean}
 */
export function evaluarRegla(regla, atributos) {
  if (!regla) return true;
  if (Array.isArray(regla.y)) return regla.y.every((r) => evaluarRegla(r, atributos));
  if (Array.isArray(regla.o)) return regla.o.some((r) => evaluarRegla(r, atributos));
  const v = leer(atributos, regla.campo);
  const objetivo = regla.valor;
  switch (regla.operador) {
    case 'existe': return v != null && !(Array.isArray(v) && !v.length);
    case 'no-existe': return v == null || (Array.isArray(v) && !v.length);
    case '=': return v === objetivo;
    case '!=': return v !== objetivo;
    case 'en': return Array.isArray(objetivo) && (Array.isArray(v) ? v.some((x) => objetivo.includes(x)) : objetivo.includes(v));
    case 'no-en': return Array.isArray(objetivo) && !(Array.isArray(v) ? v.some((x) => objetivo.includes(x)) : objetivo.includes(v));
    default: {
      if (v == null || objetivo == null) return false;
      if (regla.operador === '>') return v > objetivo;
      if (regla.operador === '>=') return v >= objetivo;
      if (regla.operador === '<') return v < objetivo;
      if (regla.operador === '<=') return v <= objetivo;
      return false;
    }
  }
}

// ── Recompra ───────────────────────────────────────────────────────────────

/**
 * Ciclo de recompra de una categoría para un cliente: con `recompra.comprasParaCicloPersonal`
 * compras o más, la mediana de días entre compras consecutivas (ciclo propio); si no, el de la
 * categoría. Sin ninguno, null.
 * @param {string[]} fechasCompraCategoria @param {number|null|undefined} cicloCategoria @param {Record<string, any>} ajustes
 * @returns {{dias:number, personal:boolean}|null}
 */
export function cicloRecompra(fechasCompraCategoria, cicloCategoria, ajustes) {
  const fechas = [...new Set((fechasCompraCategoria || []).map(diaCivil))].sort();
  if (fechas.length >= (ajustes['recompra.comprasParaCicloPersonal'] ?? 3)) {
    const intervalos = fechas.slice(1).map((f, i) => diferenciaDias(fechas[i], f)).sort((a, b) => a - b);
    const mitad = Math.floor(intervalos.length / 2);
    const mediana = intervalos.length % 2 ? intervalos[mitad] : (intervalos[mitad - 1] + intervalos[mitad]) / 2;
    return { dias: Math.round(mediana), personal: true };
  }
  return cicloCategoria ? { dias: cicloCategoria, personal: false } : null;
}

/**
 * Ciclo de referencia de una categoría: `recompra.cicloPorCategoria` por id o por nombre normalizado.
 * @param {string} categoriaId @param {any} entrada atributos.porCategoria[categoriaId] @param {Record<string, any>} ajustes
 */
export function cicloDeCategoria(categoriaId, entrada, ajustes) {
  const tabla = ajustes['recompra.cicloPorCategoria'] ?? {};
  return tabla[categoriaId] ?? tabla[entrada?.clave] ?? entrada?.cicloDias ?? null;
}

/**
 * Fecha en que el cliente debería recomprar la categoría (última compra + ciclo).
 * @param {any} atributos @param {string} categoriaId @param {Record<string, any>} ajustes
 * @returns {string|null}
 */
export function recompraEsperada(atributos, categoriaId, ajustes) {
  const entrada = atributos.porCategoria?.[categoriaId];
  if (!entrada) return null;
  const ciclo = cicloRecompra(entrada.fechas, cicloDeCategoria(categoriaId, entrada, ajustes), ajustes);
  return ciclo ? sumarDias(entrada.ultima, ciclo.dias) : null;
}

/**
 * Oportunidades de venta de un cliente:
 * - reposición: recompra esperada de una categoría dentro de `recompra.avisoDias` o vencida hace
 *   como mucho un ciclo (marcada en riesgo si se pasó más de `recompra.riesgoPctCiclo` del ciclo).
 *   Quien se saltó un ciclo entero ya no «debería recomprar»: es un cliente en riesgo o dormido;
 * - reposición de respaldo: sin ciclo de alimento calculable, `recompra.respaldo.diasSinAlimento`
 *   días sin comprarlo con al menos `comprasMinimas` compras de alimento, mientras siga activo;
 * - reactivación: acaba de dejar de ser activo (entre `segmentos.inactividadDias.activo` y
 *   `recompra.ventanaReactivacionDias` días más). Los inactivos de hace más tiempo son segmento, no
 *   oportunidad del día.
 * @param {any} cliente @param {any} atributos @param {string} ahora @param {Record<string, any>} ajustes
 * @returns {{tipo:'reposicion'|'reactivacion', categoriaId?:string, motivo:string, valorEstimado?:number, enRiesgo?:boolean, fecha?:string}[]}
 */
export function oportunidadesDe(cliente, atributos, ahora, ajustes) {
  /** @type {any[]} */
  const lista = [];
  if (!cliente || atributos.diasDesdeUltimaCompra == null) return lista;
  const hoy = diaCivil(ahora);
  const aviso = ajustes['recompra.avisoDias'] ?? 7;
  const riesgoPct = ajustes['recompra.riesgoPctCiclo'] ?? 50;
  const respaldo = ajustes['recompra.respaldo'] ?? { diasSinAlimento: 60, comprasMinimas: 2 };
  for (const [categoriaId, entrada] of Object.entries(atributos.porCategoria || {})) {
    const nombre = entrada.nombre ?? entrada.clave;
    const valorEstimado = entrada.compras ? Math.round(entrada.monto / entrada.compras) : undefined;
    const ciclo = cicloRecompra(entrada.fechas, cicloDeCategoria(categoriaId, entrada, ajustes), ajustes);
    if (ciclo) {
      const fecha = sumarDias(entrada.ultima, ciclo.dias);
      const faltan = diferenciaDias(hoy, fecha);
      if (faltan > aviso) continue;
      const vencidaDias = -faltan;
      if (vencidaDias > ciclo.dias) continue;
      const enRiesgo = vencidaDias > (ciclo.dias * riesgoPct) / 100;
      const motivo = faltan >= 0
        ? `Debería recomprar ${nombre} en ${faltan} días (ciclo ${ciclo.personal ? 'propio' : 'de la categoría'} de ${ciclo.dias} días).`
        : `Su recompra de ${nombre} venció hace ${vencidaDias} días (ciclo ${ciclo.personal ? 'propio' : 'de la categoría'} de ${ciclo.dias} días).`;
      lista.push({ tipo: 'reposicion', categoriaId, motivo, valorEstimado, enRiesgo, fecha });
    } else if (entrada.clave === 'alimento' && entrada.compras >= respaldo.comprasMinimas) {
      const sin = diferenciaDias(entrada.ultima, hoy);
      if (sin >= respaldo.diasSinAlimento && sin <= (ajustes['segmentos.inactividadDias']?.activo ?? 90)) lista.push({ tipo: 'reposicion', categoriaId, motivo: `Lleva ${sin} días sin comprar alimento.`, valorEstimado, enRiesgo: false, fecha: sumarDias(entrada.ultima, respaldo.diasSinAlimento) });
    }
  }
  const { activo = 90 } = ajustes['segmentos.inactividadDias'] ?? {};
  const ventana = ajustes['recompra.ventanaReactivacionDias'] ?? 30;
  if (atributos.diasDesdeUltimaCompra > activo && atributos.diasDesdeUltimaCompra <= activo + ventana) {
    lista.push({ tipo: 'reactivacion', motivo: `Lleva ${atributos.diasDesdeUltimaCompra} días sin comprar.`, valorEstimado: atributos.frecuenciaTotal ? Math.round(atributos.montoTotal / atributos.frecuenciaTotal) : undefined });
  }
  return lista;
}

/**
 * Próxima mejor acción por reglas con puntaje (explicables, sin modelo):
 * responder un mensaje (100) > usar el mantenimiento incluido (80) > reposición (60, 70 en riesgo) >
 * reactivación (50) > felicitar en su mes de cumpleaños (40) > completar el documento (20).
 * @param {{cliente:any, atributos:any, conversaciones?:any[], beneficios?:any[], oportunidades?:any[], ahora:string}} p
 * @returns {{tipo:string, texto:string, accion:{etiqueta:string, ruta:string}, puntaje:number}|null}
 */
export function proximaAccion({ cliente, atributos, conversaciones = [], beneficios = [], oportunidades = [], ahora }) {
  if (!cliente) return null;
  /** @type {{tipo:string, texto:string, accion:{etiqueta:string, ruta:string}, puntaje:number}[]} */
  const opciones = [];
  const pendiente = conversaciones.find((c) => c.estado !== 'cerrada' && (c.noLeidos ?? 0) > 0);
  if (pendiente) opciones.push({ tipo: 'responder', puntaje: 100, texto: 'Tiene un mensaje sin responder.', accion: { etiqueta: 'Abrir conversación', ruta: `/conversaciones/${pendiente.id}` } });
  const incluido = beneficios.find((b) => b.estado === 'disponible' && compararInstantes(ahora, b.validoHasta) <= 0);
  if (incluido) opciones.push({ tipo: 'agendar-incluido', puntaje: 80, texto: `Ofrécele el mantenimiento incluido: vence en ${diferenciaDias(ahora, incluido.validoHasta)} días.`, accion: { etiqueta: 'Agendar visita', ruta: '/servicios/solicitudes' } });
  for (const o of oportunidades) {
    if (o.estado && !['nueva', 'pospuesta'].includes(o.estado)) continue;
    if (o.tipo === 'reposicion') opciones.push({ tipo: 'reposicion', puntaje: o.enRiesgo ? 70 : 60, texto: o.motivo, accion: { etiqueta: 'Ver oportunidad', ruta: '/ofertas/oportunidades' } });
    if (o.tipo === 'reactivacion') opciones.push({ tipo: 'reactivacion', puntaje: 50, texto: o.motivo, accion: { etiqueta: 'Ver oportunidad', ruta: '/ofertas/oportunidades' } });
  }
  if (cliente.cumpleanos && Number(diaCivil(ahora).slice(5, 7)) === cliente.cumpleanos.mes) {
    opciones.push({ tipo: 'felicitar', puntaje: 40, texto: 'Cumple años este mes.', accion: { etiqueta: 'Ver bonos', ruta: '/ofertas/bonos' } });
  }
  if (!cliente.documento) opciones.push({ tipo: 'completar-datos', puntaje: 20, texto: 'Falta su número de documento para reconocer sus compras.', accion: { etiqueta: 'Completar datos', ruta: `/clientes/${cliente.id}/datos` } });
  if (!opciones.length) return null;
  opciones.sort((a, b) => b.puntaje - a.puntaje);
  return opciones[0];
}
