// @ts-check
/**
 * Recurso `ofertas` (PV-13): campañas de oferta por segmento con aprobación, programación, envío
 * escalonado y resultados calculados con los mensajes y las compras reales del almacén.
 *
 * Ciclo: borrador → por aprobar → programada → enviando → finalizada (o cancelada). Una oferta
 * programada o enviándose puede pausarse (`pausada: true`) y reanudarse.
 *
 * Reglas (todas del núcleo o de los servicios compartidos):
 * - Audiencia y exclusiones: `segmentos.js` (cartera de PV-10 y `servicios.mensajeria.decidir`).
 * - Horario legal de publicidad: `proximoMomentoPermitido` de `nucleo/canal.js` con `horarios.publicidad`.
 * - Límite diario de la conexión: `whatsapp.limiteDiario` (el resto sale en lotes los días siguientes).
 * - Costo: `servicios.mensajeria.estimarCosto` (tarifas de `whatsapp.tarifas`).
 * - Resultados: `embudoMensajes` y `ventasAsociadas` de `nucleo/indicadores.js` (`ventas.atribucionDias`).
 * - Bonos de la oferta: `servicios.bonos.emitir`.
 */
import { definirRecurso, paginar } from './base.js';
import { audienciaDe, reglaDe, reglaValida, reglaVacia, candidatosDe, enControl, lector, TEXTOS_EXCLUSION } from './segmentos.js';
import { proximoMomentoPermitido, nivelConsentimiento } from '../../nucleo/canal.js';
import { embudoMensajes, ventasAsociadas } from '../../nucleo/indicadores.js';
import { nombreDePila, rellenarVariables } from '../../nucleo/texto.js';
import { diaCivil, sumarDias, instante, compararInstantes, diferenciaDias } from '../../nucleo/tiempo.js';
import { formatoFecha, formatoHora } from '../../nucleo/formato.js';
import { crearCodigoBono } from '../../nucleo/ids.js';
import { crearAzar } from '../../nucleo/azar.js';
import { vigenciaPorDias } from '../../nucleo/bonos.js';

/** Estados en los que la oferta todavía se puede editar. */
const EDITABLES = ['borrador', 'por-aprobar'];
/** Estados con envío pendiente o en curso. */
const ACTIVAS = ['programada', 'enviando'];

// ─────────────────────────────────────────────────────────────────────────────
// Momento de envío y reparto por días
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Primer instante permitido para publicidad a partir de `desde` (horario legal, sin domingos ni festivos).
 * @param {string} desde @param {Record<string, any>} ajustes
 */
export function momentoPermitido(desde, ajustes) {
  return proximoMomentoPermitido(desde, true, ajustes) ?? desde;
}

/**
 * Mensajes de plantilla que la cuenta ya inició ese día (cuentan para el límite diario de la conexión).
 * @param {any} t @param {string} momento
 */
export function iniciadosDelDia(t, momento) {
  const dia = diaCivil(momento);
  return t.consultar('mensajes', {
    filtro: (/** @type {any} */ m) => m.direccion === 'saliente' && m.tipo === 'plantilla' && m.estado !== 'cancelado'
      && diaCivil(m.programadoPara || m.enviadoEn || m.creadoEn) === dia,
  }).length;
}

/**
 * Reparto de los destinatarios en lotes diarios según el límite de la conexión.
 * @param {number} total @param {string} inicio primer momento permitido @param {number} usadosHoy
 * @param {Record<string, any>} ajustes
 * @returns {{numero:number, programadoPara:string, cantidad:number, enviadoEn:null}[]}
 */
export function repartoPorDias(total, inicio, usadosHoy, ajustes) {
  const limite = Math.max(1, Number(ajustes['whatsapp.limiteDiario']) || 250);
  /** @type {{numero:number, programadoPara:string, cantidad:number, enviadoEn:null}[]} */
  const lotes = [];
  let restantes = total;
  let momento = inicio;
  let disponibles = Math.max(0, limite - usadosHoy);
  for (let n = 0; restantes > 0 && n < 400; n++) {
    if (disponibles > 0) {
      const cantidad = Math.min(restantes, disponibles);
      lotes.push({ numero: lotes.length, programadoPara: momento, cantidad, enviadoEn: null });
      restantes -= cantidad;
    }
    momento = momentoPermitido(instante(sumarDias(diaCivil(momento), 1), '00:00'), ajustes);
    disponibles = limite;
  }
  if (!lotes.length) lotes.push({ numero: 0, programadoPara: inicio, cantidad: 0, enviadoEn: null });
  return lotes;
}

// ─────────────────────────────────────────────────────────────────────────────
// Envío (lo usan `aprobar` y el manejador `ofertas.envio`)
// ─────────────────────────────────────────────────────────────────────────────

/** Variables de la plantilla para un cliente. @param {any} plantilla @param {any} oferta @param {any} cliente @param {any} bono */
function variablesPara(plantilla, oferta, cliente, bono) {
  /** @type {Record<string, string>} */
  const v = { ...(oferta.variables || {}) };
  v.nombre = nombreDePila(cliente.nombre) || cliente.nombre;
  if (bono) {
    v.porcentaje = `${bono.porcentaje} %`;
    v.codigo = bono.codigo;
    v.vence = formatoFecha(bono.validoHasta, 'larga');
  }
  for (const nombre of plantilla?.variables || []) if (v[nombre] == null) v[nombre] = '';
  return v;
}

/**
 * Prepara el envío de la oferta: calcula la audiencia en este momento, separa el grupo de control y
 * reparte a los destinatarios por días. Deja la oferta `enviando`.
 * @param {any} t @param {any} oferta @param {{almacen:any, servicios:any, ajustes:Record<string, any>}} deps
 */
function prepararEnvio(t, oferta, deps) {
  const regla = reglaDe(t, oferta) ?? oferta.regla ?? null;
  const momento = momentoPermitido(t.ahora, deps.ajustes);
  const a = audienciaDe({
    t, almacen: deps.almacen, mensajeria: deps.servicios.mensajeria, regla, plantillaId: oferta.plantillaId,
    momento, ahora: t.ahora, ajustes: deps.ajustes, controlPct: oferta.grupoControlPct ?? 0, semilla: oferta.id,
  });
  const destinatariosIds = a.destinatarios.map((d) => d.cliente.id);
  const lotes = repartoPorDias(destinatariosIds.length, momento, iniciadosDelDia(t, momento), deps.ajustes);
  const costo = deps.servicios.mensajeria.estimarCosto(t, { plantillaId: oferta.plantillaId, destinatarios: destinatariosIds.length }).costo;
  return t.actualizar('ofertas', oferta.id, {
    estado: 'enviando', inicioEnvio: t.ahora, destinatariosIds, controlIds: a.control.map((d) => d.cliente.id),
    bloqueos: a.bloqueos, lotes, costoEstimado: costo,
    audiencia: { total: a.total, destinatarios: destinatariosIds.length, control: a.control.length, excluidos: a.excluidos },
  });
}

/**
 * Envía un lote de la oferta por el servicio de mensajería. Idempotente: un lote ya enviado no se
 * repite y cada mensaje lleva la clave `oferta:<id>:<cliente>`. Si quedan lotes, programa el siguiente;
 * si no, deja la oferta finalizada y emite `oferta.enviada`.
 * @param {any} t @param {string} ofertaId @param {number} numero
 * @param {{almacen:any, servicios:any, planificador:any, ajustes:Record<string, any>}} deps
 * @returns {Promise<{enviados:number, bloqueados:number, omitida?:string}>}
 */
export async function enviarLote(t, ofertaId, numero, deps) {
  let oferta = t.obtener('ofertas', ofertaId);
  if (!oferta) return { enviados: 0, bloqueados: 0, omitida: 'no existe' };
  if (!ACTIVAS.includes(oferta.estado)) return { enviados: 0, bloqueados: 0, omitida: oferta.estado };
  if (oferta.pausada) return { enviados: 0, bloqueados: 0, omitida: 'pausada' };
  if (oferta.estado === 'programada') oferta = prepararEnvio(t, oferta, deps);
  let lotes = (oferta.lotes || []).map((/** @type {any} */ l) => ({ ...l }));
  const lote = lotes.find((/** @type {any} */ l) => l.numero === numero) ?? lotes.find((/** @type {any} */ l) => !l.enviadoEn);
  if (!lote || lote.enviadoEn) return { enviados: 0, bloqueados: 0, omitida: 'lote enviado' };
  /** @param {any} l */
  const programarLote = (l) => deps.planificador.programar(t, { tipo: 'ofertas.envio', ejecutarEn: l.programadoPara, clave: `oferta:${oferta.id}:lote:${l.numero}:${l.programadoPara}`, datos: { ofertaId: oferta.id, lote: l.numero } });
  // El lote tiene su día: si el reparto lo pasó a otro día (cupo de la cuenta agotado), espera a ese día.
  if (lote.programadoPara && compararInstantes(lote.programadoPara, t.ahora) > 0) {
    programarLote(lote);
    return { enviados: 0, bloqueados: 0, omitida: 'programado' };
  }
  // El límite diario de la cuenta se comprueba al despachar: lo que no cabe hoy pasa a los días siguientes.
  const limite = Math.max(1, Number(deps.ajustes['whatsapp.limiteDiario']) || 250);
  const disponibles = Math.max(0, limite - iniciadosDelDia(t, t.ahora));
  if (disponibles < lote.cantidad) {
    const posteriores = lotes.filter((/** @type {any} */ l) => l.numero > lote.numero);
    const resto = lote.cantidad - disponibles + posteriores.reduce((n, /** @type {any} */ l) => n + l.cantidad, 0);
    const manana = momentoPermitido(instante(sumarDias(diaCivil(t.ahora), 1), '00:00'), deps.ajustes);
    const nuevos = repartoPorDias(resto, manana, 0, deps.ajustes).map((l, i) => ({ ...l, numero: lote.numero + 1 + i }));
    lote.cantidad = disponibles;
    lotes = [...lotes.filter((/** @type {any} */ l) => l.numero <= lote.numero), ...nuevos];
    if (!disponibles) {
      // Hoy no cabe ninguno: el lote entero espera al siguiente día permitido.
      lotes = lotes.filter((/** @type {any} */ l) => l.numero !== lote.numero).map((/** @type {any} */ l, i) => ({ ...l, numero: lote.numero + i }));
      t.actualizar('ofertas', oferta.id, { lotes });
      programarLote(lotes.find((/** @type {any} */ l) => l.numero === lote.numero));
      return { enviados: 0, bloqueados: 0, omitida: 'limite-diario' };
    }
  }
  const desde = lotes.filter((/** @type {any} */ l) => l.numero < lote.numero).reduce((s, /** @type {any} */ l) => s + l.cantidad, 0);
  const ids = (oferta.destinatariosIds || []).slice(desde, desde + lote.cantidad);
  const plantilla = t.obtener('plantillas', oferta.plantillaId);
  const bloqueos = [...(oferta.bloqueos || [])];
  let enviados = 0;
  let pendientes = 0;
  let fallidos = 0;
  for (const clienteId of ids) {
    const cliente = t.obtener('clientes', clienteId);
    if (!cliente) continue;
    const clave = `oferta:${oferta.id}:${clienteId}`;
    const previo = t.consultar('mensajes', { indice: 'claveEvento', valor: clave, limite: 1 })[0];
    let bono = null;
    if (!previo && oferta.bonoPorcentaje) {
      bono = deps.servicios.bonos.emitir(t, { clienteId, motivo: 'oferta', porcentaje: oferta.bonoPorcentaje, dias: oferta.bonoVigenciaDias ?? 14, origenId: oferta.id });
    }
    const m = await deps.servicios.mensajeria.enviar(t, {
      clienteId, plantillaId: oferta.plantillaId, variables: variablesPara(plantilla, oferta, cliente, bono),
      proposito: 'promociones', origen: 'oferta', origenId: oferta.id, claveEvento: clave,
    });
    if (m?.bloqueado) {
      bloqueos.push({ clienteId, codigo: m.codigo ?? 'otro', motivo: m.motivo ?? TEXTOS_EXCLUSION.otro });
      if (bono) t.actualizar('bonos', bono.id, { estado: 'anulado' });
    } else if (['enviado', 'entregado', 'leido'].includes(m?.estado)) enviados += 1;
    else if (m?.estado === 'fallido' || m?.estado === 'fallido-definitivo') fallidos += 1;
    else pendientes += 1;
  }
  // `enviadoEn` del lote: cuando se entregó a mensajería. Cuántos salieron de verdad, cuántos siguen
  // programados, retenidos o en la cola del conector y cuántos fallaron se cuentan por separado.
  lote.enviadoEn = t.ahora;
  lote.enviados = enviados;
  lote.pendientes = pendientes;
  lote.fallidos = fallidos;
  const siguiente = lotes.find((/** @type {any} */ l) => !l.enviadoEn);
  const fin = !siguiente;
  oferta = t.actualizar('ofertas', oferta.id, {
    lotes, bloqueos, ...(fin ? { estado: 'finalizada', enviadaEn: t.ahora } : {}),
  });
  if (siguiente) {
    programarLote(siguiente);
  } else {
    const total = lotes.reduce((s, /** @type {any} */ l) => s + (l.enviados ?? 0), 0);
    t.emitir('oferta.enviada', { ofertaId: oferta.id, enviados: total });
  }
  t.emitir('oferta.guardada', { ofertaId: oferta.id, estado: oferta.estado });
  return { enviados, pendientes, fallidos, bloqueados: ids.length - enviados - pendientes - fallidos };
}

// ─────────────────────────────────────────────────────────────────────────────
// Resultados
// ─────────────────────────────────────────────────────────────────────────────

const esFactura = (/** @type {any} */ c) => (c.tipoDocumento ?? 'factura') === 'factura' && (c.total ?? 0) > 0;
const SALIERON = ['enviado', 'entregado', 'leido', 'fallido', 'fallido-definitivo'];
const salio = (/** @type {any} */ m) => SALIERON.includes(m.estado) || !!m.enviadoEn;

/** @type {WeakMap<any, Map<string, any>>} */
const memoria = new WeakMap();

/**
 * Resultados de una oferta con los mensajes y las compras del almacén.
 * @param {any} almacen @param {any} oferta @param {Record<string, any>} ajustes @param {string} ahora
 */
export function resultadosDe(almacen, oferta, ajustes, ahora) {
  let m = memoria.get(almacen);
  if (!m) { m = new Map(); memoria.set(almacen, m); }
  const clave = `${almacen.revision.peek()}|${oferta.id}|${oferta.version}|${diaCivil(ahora)}`;
  if (m.has(clave)) return m.get(clave);
  if (m.size > 80) m.clear();

  const mensajes = almacen.consultar('mensajes', { indice: 'origenId', valor: oferta.id }).filter((/** @type {any} */ x) => x.origen === 'oferta');
  const clientes = [...new Set(mensajes.map((/** @type {any} */ x) => x.clienteId).filter(Boolean))];
  /** @type {any[]} */
  const entrantes = [];
  /** @type {any[]} */
  const compras = [];
  const desde = oferta.inicioEnvio ?? oferta.programadaPara ?? oferta.creadoEn;
  for (const id of clientes) {
    for (const x of almacen.consultar('mensajes', { indice: 'clienteId', valor: id })) if (x.direccion === 'entrante' && compararInstantes(x.creadoEn, desde) >= 0) entrantes.push(x);
    for (const c of almacen.consultar('compras', { indice: 'clienteId', valor: id })) if (!c.ventaMostrador && compararInstantes(c.fecha, desde) >= 0) compras.push(c);
  }
  const embudo = embudoMensajes([...mensajes, ...entrantes], compras, ajustes);
  const bonos = almacen.consultar('bonos', { filtro: (/** @type {any} */ b) => b.origenId === oferta.id });
  // Una compra con el bono de otro origen (cumpleaños, otra oferta) no se asocia a esta oferta.
  const propios = new Set(bonos.map((/** @type {any} */ b) => b.id));
  for (let i = compras.length - 1; i >= 0; i--) if (compras[i].bonoId && !propios.has(compras[i].bonoId)) compras.splice(i, 1);
  const canjeados = bonos.filter((/** @type {any} */ b) => b.estado === 'canjeado');
  const asociadas = ventasAsociadas(compras, mensajes.filter((/** @type {any} */ x) => x.entregadoEn), canjeados, { desde: diaCivil(desde), hasta: diaCivil(ahora) }, ajustes);
  const ventana = ajustes['ventas.atribucionDias'] ?? 14;

  // Compras asociadas, una por factura, con el mensaje que las abrió.
  /** @type {Map<string, any>} */
  const porCliente = new Map(mensajes.filter((/** @type {any} */ x) => x.entregadoEn).map((/** @type {any} */ x) => [x.clienteId, x]));
  const bonoPorCompra = new Map(canjeados.filter((/** @type {any} */ b) => b.compraId).map((/** @type {any} */ b) => [b.compraId, b]));
  const listaCompras = compras.filter((c) => {
    if (!esFactura(c)) return false;
    if (bonoPorCompra.has(c.id)) return true;
    const msj = porCliente.get(c.clienteId);
    return !!msj && compararInstantes(c.fecha, msj.entregadoEn) >= 0 && diferenciaDias(msj.entregadoEn, c.fecha) <= ventana;
  }).sort((a, b) => compararInstantes(b.fecha, a.fecha));

  const bajas = clientes.filter((id) => {
    const c = almacen.obtener('clientes', id);
    const p = c?.consentimientos?.promociones;
    const msj = porCliente.get(id);
    return !!msj && (c?.baja === 'promociones' || c?.baja === 'todo' || p?.estado === 'revocado') && p?.fecha && compararInstantes(p.fecha, msj.entregadoEn) >= 0 && diferenciaDias(msj.entregadoEn, p.fecha) <= 7;
  }).length;
  const costoReal = mensajes.filter(salio).reduce((s, /** @type {any} */ x) => s + (x.costoEstimado ?? 0), 0);
  const res = {
    mensajes, entrantes, compras: listaCompras, bonos, embudo,
    metricas: {
      enviados: embudo.enviados, entregados: embudo.entregados, leidos: embudo.leidos, respondidos: embudo.respondidos,
      bajas, compradores: new Set(listaCompras.map((c) => c.clienteId)).size, ventasAsociadas: asociadas.total,
    },
    costoReal,
  };
  m.set(clave, res);
  return res;
}

/**
 * Grupo de control de una oferta. Las ofertas nuevas lo guardan; para las anteriores se reconstruye:
 * clientes de la regla en la fecha del envío que podían recibir publicidad y no la recibieron.
 * @param {any} almacen @param {any} oferta @param {Set<string>} destinatarios @param {Record<string, any>} ajustes
 */
function controlDe(almacen, oferta, destinatarios, ajustes) {
  if (Array.isArray(oferta.controlIds)) return oferta.controlIds;
  const n = oferta.audiencia?.control ?? 0;
  if (!n || !oferta.programadaPara) return [];
  const regla = oferta.regla ?? { campo: 'diasDesdeUltimaCompra', operador: '<', valor: 240 };
  const posibles = candidatosDe(almacen, regla, oferta.programadaPara, ajustes)
    .filter((f) => !destinatarios.has(f.cliente.id) && nivelConsentimiento(f.cliente, 'promociones') === 'permitido')
    .map((f) => f.cliente.id)
    .sort((a, b) => (enControl(oferta.id, a, 50) === enControl(oferta.id, b, 50) ? a.localeCompare(b) : enControl(oferta.id, a, 50) ? -1 : 1));
  return posibles.slice(0, n);
}

/**
 * Compra en la ventana de atribución: fracción de un grupo que compró tras el envío.
 * @param {any} almacen @param {string[]} ids @param {string} desde @param {number} dias
 */
function tasaCompra(almacen, ids, desde, dias) {
  if (!ids.length) return { clientes: 0, compradores: 0, tasa: 0, ventas: 0 };
  let compradores = 0;
  let ventas = 0;
  for (const id of ids) {
    const suyas = almacen.consultar('compras', { indice: 'clienteId', valor: id })
      .filter((/** @type {any} */ c) => esFactura(c) && !c.ventaMostrador && compararInstantes(c.fecha, desde) >= 0 && diferenciaDias(desde, c.fecha) <= dias);
    if (suyas.length) { compradores += 1; ventas += suyas.reduce((s, /** @type {any} */ c) => s + c.total, 0); }
  }
  return { clientes: ids.length, compradores, tasa: compradores / ids.length, ventas };
}

/** Oferta con sus métricas en vivo y los nombres que la interfaz necesita. @param {any} ctx @param {any} o */
function conMetricas(ctx, o) {
  const ajustes = ctx.ajustes();
  const r = ['enviando', 'finalizada'].includes(o.estado) ? resultadosDe(ctx.almacen, o, ajustes, ctx.ahora) : null;
  const plantilla = ctx.almacen.obtener('plantillas', o.plantillaId);
  const segmento = o.segmentoId ? ctx.almacen.obtener('segmentos', o.segmentoId) : null;
  const persona = (/** @type {string|null|undefined} */ id) => (id ? ctx.almacen.obtener('usuarios', id)?.nombre ?? null : null);
  const lotes = o.lotes || [];
  const pendientes = lotes.filter((/** @type {any} */ l) => !l.enviadoEn);
  return {
    ...o,
    destinatariosIds: undefined, controlIds: undefined, bloqueos: undefined,
    metricas: r ? r.metricas : o.metricas,
    costoReal: r ? r.costoReal : 0,
    plantilla: plantilla ? { id: plantilla.id, nombre: plantilla.nombre, estadoAprobacion: plantilla.estadoAprobacion, categoria: plantilla.categoria } : null,
    segmento: segmento ? { id: segmento.id, nombre: segmento.nombre } : null,
    creadaPorNombre: persona(o.creadaPor), aprobadaPorNombre: persona(o.aprobadaPor),
    proximoLote: pendientes[0] ?? null,
    progreso: lotes.length ? lotes.filter((/** @type {any} */ l) => l.enviadoEn).reduce((s, /** @type {any} */ l) => s + l.cantidad, 0) / Math.max(1, lotes.reduce((s, /** @type {any} */ l) => s + l.cantidad, 0)) : null,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Validación de borradores
// ─────────────────────────────────────────────────────────────────────────────

/** @param {any} ctx @param {any} t @param {any} datos */
function validarBorrador(ctx, t, datos) {
  const nombre = String(datos.nombre ?? '').trim();
  if (!nombre) throw ctx.error('VALIDACION', 'Ponle un nombre a la oferta.');
  if (datos.segmentoId && !t.obtener('segmentos', datos.segmentoId)) throw ctx.error('VALIDACION', 'El segmento elegido ya no existe.');
  if (!datos.segmentoId && datos.regla && !reglaValida(datos.regla)) throw ctx.error('VALIDACION', 'Alguna condición de la audiencia no es válida.');
  if (datos.plantillaId) {
    const p = t.obtener('plantillas', datos.plantillaId);
    if (!p) throw ctx.error('VALIDACION', 'La plantilla elegida no existe.');
    if (p.categoria !== 'marketing') throw ctx.error('VALIDACION', 'Las ofertas usan plantillas de publicidad.');
  }
  const pct = Number(datos.grupoControlPct ?? 0);
  if (!(pct >= 0 && pct <= 50)) throw ctx.error('VALIDACION', 'El grupo de control debe estar entre 0 % y 50 %.');
  if (datos.bonoPorcentaje != null && !(Number(datos.bonoPorcentaje) >= 1 && Number(datos.bonoPorcentaje) <= 90)) throw ctx.error('VALIDACION', 'El descuento del bono debe estar entre 1 % y 90 %.');
  return nombre;
}

/** Comprueba que una oferta está completa para aprobarse. @param {any} ctx @param {any} t @param {any} o */
function validarCompleta(ctx, t, o) {
  if (!o.plantillaId) throw ctx.error('VALIDACION', 'Elige la plantilla del mensaje.');
  if (!o.segmentoId && reglaVacia(o.regla)) throw ctx.error('VALIDACION', 'Elige la audiencia: un segmento o al menos una condición.');
  const p = t.obtener('plantillas', o.plantillaId);
  if (!p || !['aprobada', 'recategorizada'].includes(p.estadoAprobacion)) {
    throw ctx.error('REGLA', `La plantilla «${p?.nombre ?? 'elegida'}» no está aprobada por WhatsApp. Elige otra o espera su aprobación.`);
  }
  const faltan = (p.variables || []).filter((/** @type {string} */ v) => !['nombre', 'porcentaje', 'codigo', 'vence'].includes(v) && !String(o.variables?.[v] ?? '').trim());
  if (faltan.length) throw ctx.error('VALIDACION', `Completa ${faltan.map((v) => `«${v}»`).join(', ')} del mensaje.`);
  if ((p.variables || []).includes('codigo') && !o.bonoPorcentaje) throw ctx.error('VALIDACION', 'Esta plantilla lleva un código de bono: indica el descuento.');
}

// ─────────────────────────────────────────────────────────────────────────────
// Recurso
// ─────────────────────────────────────────────────────────────────────────────

const ORDEN_ESTADO = { 'por-aprobar': 0, enviando: 1, programada: 2, borrador: 3, finalizada: 4, cancelada: 5 };

const recurso = definirRecurso('ofertas', {
  consultas: {
    async listar({ filtro = {}, ...pag }, ctx) {
      let lista = ctx.almacen.consultar('ofertas');
      const conteos = { todas: lista.length, ...Object.fromEntries(Object.keys(ORDEN_ESTADO).map((e) => [e, lista.filter((o) => o.estado === e).length])) };
      if (filtro.estado === 'activas') lista = lista.filter((o) => !['finalizada', 'cancelada'].includes(o.estado));
      else if (filtro.estado) lista = lista.filter((o) => o.estado === filtro.estado);
      lista.sort((a, b) => (/** @type {any} */ (ORDEN_ESTADO)[a.estado] - /** @type {any} */ (ORDEN_ESTADO)[b.estado])
        || compararInstantes(b.programadaPara ?? b.actualizadoEn, a.programadaPara ?? a.actualizadoEn));
      const pagina = paginar(lista, pag);
      return { ...pagina, elementos: pagina.elementos.map((o) => conMetricas(ctx, o)), conteos };
    },

    async obtener({ id }, ctx) {
      const o = ctx.almacen.obtener('ofertas', id);
      if (!o) throw ctx.error('NO_ENCONTRADO', 'No encontramos esa oferta.');
      const ajustes = ctx.ajustes();
      const oferta = conMetricas(ctx, o);
      const plantilla = ctx.almacen.obtener('plantillas', o.plantillaId);
      if (!['enviando', 'finalizada'].includes(o.estado)) {
        return { oferta, plantilla, embudo: null, fallos: [], comparacionControl: null, destinatarios: [], compras: [], entregas: [], bonos: null };
      }
      const r = resultadosDe(ctx.almacen, o, ajustes, ctx.ahora);
      const nombre = (/** @type {string} */ cid) => ctx.almacen.obtener('clientes', cid)?.nombre ?? 'Cliente';
      const respondio = new Set(r.entrantes.map((/** @type {any} */ e) => e.clienteId));
      const compro = new Set(r.compras.map((/** @type {any} */ c) => c.clienteId));

      // Fallos y bloqueos con su causa.
      /** @type {Map<string, number>} */
      const causas = new Map();
      for (const m of r.mensajes) {
        if (m.estado === 'cancelado' || m.estado === 'fallido' || m.estado === 'fallido-definitivo') {
          const causa = m.motivoRetencion || (m.codigoError ? `Error del proveedor (${m.codigoError})` : 'No se pudo enviar');
          causas.set(causa, (causas.get(causa) ?? 0) + 1);
        }
      }
      for (const b of o.bloqueos || []) causas.set(b.motivo, (causas.get(b.motivo) ?? 0) + 1);
      if (!o.bloqueos) {
        for (const [k, v] of Object.entries(o.audiencia?.excluidos || {})) if (v) causas.set(/** @type {any} */ (TEXTOS_EXCLUSION)[k] ?? k, (causas.get(/** @type {any} */ (TEXTOS_EXCLUSION)[k] ?? k) ?? 0) + v);
      }
      const fallos = [...causas].map(([causa, cantidad]) => ({ causa, cantidad })).sort((a, b) => b.cantidad - a.cantidad);

      // Destinatarios con su estado.
      const destinatarios = r.mensajes.map((/** @type {any} */ m) => ({
        clienteId: m.clienteId, nombre: nombre(m.clienteId), mensajeId: m.id, estado: m.estado,
        enviadoEn: m.enviadoEn, entregadoEn: m.entregadoEn, leidoEn: m.leidoEn, programadoPara: m.programadoPara,
        motivo: m.motivoRetencion ?? null, respondio: respondio.has(m.clienteId), compro: compro.has(m.clienteId),
      }));
      const pendientesIds = new Set(destinatarios.map((/** @type {any} */ d) => d.clienteId));
      for (const cid of o.destinatariosIds || []) {
        if (!pendientesIds.has(cid)) destinatarios.push({ clienteId: cid, nombre: nombre(cid), mensajeId: null, estado: 'en-espera', enviadoEn: null, entregadoEn: null, leidoEn: null, programadoPara: o.lotes?.find((/** @type {any} */ l) => !l.enviadoEn)?.programadoPara ?? null, motivo: 'Sale en un lote de los próximos días', respondio: false, compro: false });
      }
      for (const b of o.bloqueos || []) destinatarios.push({ clienteId: b.clienteId, nombre: nombre(b.clienteId), mensajeId: null, estado: 'excluido', enviadoEn: null, entregadoEn: null, leidoEn: null, programadoPara: null, motivo: b.motivo, respondio: false, compro: false });

      // Línea de tiempo de entregas (por hora el primer día; por día si el envío tomó varios días).
      const entregadosEn = r.mensajes.map((/** @type {any} */ m) => m.entregadoEn).filter(Boolean).sort();
      const variosDias = entregadosEn.length && diaCivil(entregadosEn[0]) !== diaCivil(entregadosEn[entregadosEn.length - 1]);
      /** @type {Map<string, number>} */
      const cubetas = new Map();
      for (const e of entregadosEn) {
        const k = variosDias ? diaCivil(e) : `${e.slice(0, 13)}:00`;
        cubetas.set(k, (cubetas.get(k) ?? 0) + 1);
      }
      const entregas = [...cubetas].map(([momento, cantidad]) => ({ momento, cantidad, escala: variosDias ? 'dia' : 'hora' }));

      // Comparación con el grupo de control.
      let comparacionControl = null;
      const ids = controlDe(ctx.almacen, o, new Set(r.mensajes.map((/** @type {any} */ m) => m.clienteId)), ajustes);
      if (ids.length) {
        const dias = ajustes['ventas.atribucionDias'] ?? 14;
        const inicio = o.inicioEnvio ?? o.programadaPara;
        const recibieron = tasaCompra(ctx.almacen, r.mensajes.filter((/** @type {any} */ m) => m.entregadoEn).map((/** @type {any} */ m) => m.clienteId), inicio, dias);
        const control = tasaCompra(ctx.almacen, ids, inicio, dias);
        comparacionControl = { recibieron, control, diferencia: recibieron.tasa - control.tasa, dias, cerrada: diferenciaDias(inicio, ctx.ahora) > dias };
      }

      const compras = r.compras.map((/** @type {any} */ c) => {
        const bono = r.bonos.find((/** @type {any} */ b) => b.compraId === c.id);
        return { id: c.id, clienteId: c.clienteId, cliente: nombre(c.clienteId), fecha: c.fecha, documento: c.documento?.canonico ?? null, total: c.total, bono: bono ? { codigo: bono.codigo, porcentaje: bono.porcentaje } : null };
      });
      const bonos = o.bonoPorcentaje ? {
        emitidos: r.bonos.filter((/** @type {any} */ b) => b.estado !== 'anulado').length,
        canjeados: r.bonos.filter((/** @type {any} */ b) => b.estado === 'canjeado').length,
        vigentes: r.bonos.filter((/** @type {any} */ b) => b.estado === 'vigente').length,
      } : null;
      return { oferta, plantilla, embudo: r.embudo, fallos, comparacionControl, destinatarios, compras, entregas, bonos, atribucionDias: ajustes['ventas.atribucionDias'] ?? 14 };
    },

    async estimar({ segmentoId, regla, plantillaId, programadaPara, grupoControlPct = 0, variables = {}, bonoPorcentaje = null, ofertaId = null }, ctx) {
      const efectiva = reglaDe(ctx.almacen, { segmentoId, regla });
      if (segmentoId && !efectiva) throw ctx.error('NO_ENCONTRADO', 'El segmento no existe.');
      if (efectiva && !reglaValida(efectiva)) throw ctx.error('VALIDACION', 'Alguna condición de la audiencia no es válida.');
      const ajustes = ctx.ajustes();
      const t = lector(ctx);
      const pedido = programadaPara && compararInstantes(programadaPara, ctx.ahora) > 0 ? programadaPara : ctx.ahora;
      const momento = momentoPermitido(pedido, ajustes);
      const a = audienciaDe({ t, almacen: ctx.almacen, mensajeria: ctx.servicios.mensajeria, regla: efectiva, plantillaId, momento, ahora: ctx.ahora, ajustes, controlPct: Number(grupoControlPct) || 0, semilla: ofertaId ?? 'estimacion' });
      const plantilla = plantillaId ? ctx.almacen.obtener('plantillas', plantillaId) : null;
      const costo = plantilla ? ctx.servicios.mensajeria.estimarCosto(t, { plantillaId, destinatarios: a.destinatarios.length }) : { costo: 0, porMensaje: 0, categoria: null };
      const reparto = repartoPorDias(a.destinatarios.length, momento, iniciadosDelDia(t, momento), ajustes);
      /** @type {string[]} */
      const avisos = [];
      if (compararInstantes(momento, pedido) > 0) avisos.push(`Sale el ${formatoFecha(momento, 'larga')} a partir de las ${formatoHora(momento)}: la hora elegida está fuera del horario legal para publicidad.`);
      if (reparto.length > 1) avisos.push(`La conexión de WhatsApp permite ${ajustes['whatsapp.limiteDiario']} clientes nuevos al día: el envío se reparte en ${reparto.length} días.`);
      if (plantilla && !['aprobada', 'recategorizada'].includes(plantilla.estadoAprobacion)) avisos.push(`La plantilla «${plantilla.nombre}» no está aprobada por WhatsApp.`);
      if (a.excluidos.tope) avisos.push(`${a.excluidos.tope} clientes ya recibieron ${ajustes['mensajeria.maxPublicidadPorMes']} promociones este mes y no la recibirán.`);
      const muestra = a.destinatarios.slice(0, 5).map((d) => {
        const ejemplo = bonoPorcentaje ? { porcentaje: bonoPorcentaje, codigo: crearCodigoBono(crearAzar(`muestra|${d.cliente.id}`)), validoHasta: vigenciaPorDias(momento, 14) } : null;
        const v = variablesPara(plantilla, { variables }, d.cliente, ejemplo);
        return {
          cliente: { id: d.cliente.id, nombre: d.cliente.nombre },
          burbuja: plantilla ? rellenarVariables(plantilla.cuerpo, v).texto : null,
          saleEn: d.retenerHasta ?? momento,
        };
      });
      // Categorías que más compró la audiencia (para la ayuda de redacción).
      /** @type {Map<string, number>} */
      const porCategoria = new Map();
      for (const d of a.destinatarios) for (const c of d.atr.categorias || []) porCategoria.set(c, (porCategoria.get(c) ?? 0) + 1);
      const categorias = new Map(ctx.almacen.consultar('categorias').map((c) => [c.id, c]));
      const categoriasFrecuentes = [...porCategoria].filter(([id]) => categorias.get(id) && !categorias.get(id).nombre.startsWith('Kits') && categorias.get(id).nombre !== 'Servicios')
        .sort((x, y) => y[1] - x[1]).slice(0, 3).map(([id, clientes]) => ({ id, nombre: categorias.get(id).nombre, consumible: !!categorias.get(id).consumible, clientes }));
      return {
        audiencia: { total: a.total, destinatarios: a.destinatarios.length, control: a.control.length, excluidos: a.excluidos },
        categoriasFrecuentes,
        costoEstimado: costo.costo, costoPorMensaje: costo.porMensaje, categoria: costo.categoria,
        momento, pedido, reparto, muestra, avisos, limiteDiario: ajustes['whatsapp.limiteDiario'],
        topeMensual: ajustes['mensajeria.maxPublicidadPorMes'], requiereAprobacion: ajustes['ofertas.requiereAprobacion'] !== false,
      };
    },
  },

  comandos: {
    async guardar({ oferta, version }, ctx) {
      if (!oferta || typeof oferta !== 'object') throw ctx.error('VALIDACION', 'Faltan los datos de la oferta.');
      const ajustes = ctx.ajustes();
      return ctx.tx(async (/** @type {any} */ t) => {
        // Pausar o reanudar una oferta programada o enviándose.
        if (oferta.id && typeof oferta.pausada === 'boolean' && Object.keys(oferta).every((k) => ['id', 'pausada', 'version'].includes(k))) {
          if (!ctx.puede('ofertas.aprobar')) throw ctx.error('SIN_PERMISO', 'Solo quien aprueba ofertas puede pausarlas o reanudarlas.');
          const previa = t.obtener('ofertas', oferta.id);
          if (!previa) throw ctx.error('NO_ENCONTRADO', 'No encontramos esa oferta.');
          if (!ACTIVAS.includes(previa.estado)) throw ctx.error('REGLA', 'Solo se pausa una oferta programada o que se está enviando.');
          if (!!previa.pausada === oferta.pausada) return previa;
          /** @type {Record<string, any>} */
          const parche = { pausada: oferta.pausada, pausadaEn: oferta.pausada ? t.ahora : null, pausadaPor: oferta.pausada ? ctx.sesion?.usuario?.id ?? null : null };
          if (!oferta.pausada) {
            // Reanudar: el envío pendiente sale en el siguiente momento permitido.
            const pendiente = (previa.lotes || []).find((/** @type {any} */ l) => !l.enviadoEn);
            const base = previa.estado === 'programada' ? previa.programadaPara : pendiente?.programadoPara;
            const cuando = momentoPermitido(base && compararInstantes(base, t.ahora) > 0 ? base : t.ahora, ajustes);
            const n = (previa.reanudaciones ?? 0) + 1;
            parche.reanudaciones = n;
            if (previa.estado === 'programada') parche.programadaPara = cuando;
            if (pendiente) parche.lotes = previa.lotes.map((/** @type {any} */ l) => (l.numero === pendiente.numero ? { ...l, programadoPara: cuando } : l));
            ctx.planificador.programar(t, { tipo: 'ofertas.envio', ejecutarEn: cuando, clave: `oferta:${previa.id}:reanudar:${n}`, datos: { ofertaId: previa.id, lote: pendiente?.numero ?? 0 } });
          }
          const nueva = t.actualizar('ofertas', previa.id, parche, version ?? oferta.version);
          ctx.auditar({ accion: oferta.pausada ? 'ofertas.pausar' : 'ofertas.reanudar', entidad: 'ofertas', entidadId: nueva.id, antes: { pausada: !!previa.pausada }, despues: { pausada: nueva.pausada }, nombre: nueva.nombre });
          t.emitir('oferta.guardada', { ofertaId: nueva.id, estado: nueva.estado });
          return nueva;
        }

        const nombre = validarBorrador(ctx, t, { ...(oferta.id ? t.obtener('ofertas', oferta.id) ?? {} : {}), ...oferta });
        const campos = ['segmentoId', 'regla', 'plantillaId', 'variables', 'programadaPara', 'grupoControlPct', 'bonoPorcentaje', 'bonoVigenciaDias', 'descripcion'];
        /** @type {Record<string, any>} */
        const datos = { nombre };
        for (const c of campos) if (oferta[c] !== undefined) datos[c] = oferta[c];
        if (datos.segmentoId) datos.regla = null;
        // Una fecha pedida fuera del horario de publicidad se guarda ya corrida al siguiente momento permitido.
        if (datos.programadaPara && compararInstantes(datos.programadaPara, t.ahora) > 0) datos.programadaPara = momentoPermitido(datos.programadaPara, ajustes);
        if (oferta.id) {
          const previa = t.obtener('ofertas', oferta.id);
          if (!previa) throw ctx.error('NO_ENCONTRADO', 'No encontramos esa oferta.');
          if (!EDITABLES.includes(previa.estado)) throw ctx.error('REGLA', 'Esta oferta ya se aprobó: para cambiarla, pausa o cancela el envío.');
          const nueva = t.actualizar('ofertas', previa.id, { ...datos, estado: 'borrador' }, version ?? oferta.version);
          ctx.auditar({ entidad: 'ofertas', entidadId: nueva.id, antes: { nombre: previa.nombre, estado: previa.estado }, despues: { nombre: nueva.nombre, estado: nueva.estado }, nombre: nueva.nombre });
          t.emitir('oferta.guardada', { ofertaId: nueva.id, estado: nueva.estado });
          return nueva;
        }
        const nueva = t.insertar('ofertas', {
          segmentoId: null, regla: null, plantillaId: '', variables: {}, programadaPara: null, grupoControlPct: ajustes['ofertas.grupoControlPct'] ?? 0, bonoPorcentaje: null,
          ...datos, estado: 'borrador', creadaPor: ctx.sesion?.usuario?.id ?? 'sistema', aprobadaPor: null,
          audiencia: { total: 0, destinatarios: 0, control: 0, excluidos: { sinConsentimiento: 0, baja: 0, tope: 0, sinCanal: 0, enConversacion: 0 } },
          costoEstimado: 0, metricas: { enviados: 0, entregados: 0, leidos: 0, respondidos: 0, bajas: 0, compradores: 0, ventasAsociadas: 0 },
        });
        ctx.auditar({ entidad: 'ofertas', entidadId: nueva.id, antes: null, despues: { nombre: nueva.nombre, estado: nueva.estado }, nombre: nueva.nombre });
        t.emitir('oferta.guardada', { ofertaId: nueva.id, estado: nueva.estado });
        return nueva;
      });
    },

    async enviarAAprobacion({ id, version }, ctx) {
      const ajustes = ctx.ajustes();
      return ctx.tx(async (/** @type {any} */ t) => {
        const o = t.obtener('ofertas', id);
        if (!o) throw ctx.error('NO_ENCONTRADO', 'No encontramos esa oferta.');
        if (o.estado !== 'borrador') throw ctx.error('REGLA', 'Solo un borrador se envía a aprobación.');
        validarCompleta(ctx, t, o);
        const regla = reglaDe(t, o);
        const momento = momentoPermitido(o.programadaPara && compararInstantes(o.programadaPara, t.ahora) > 0 ? o.programadaPara : t.ahora, ajustes);
        const a = audienciaDe({ t, almacen: ctx.almacen, mensajeria: ctx.servicios.mensajeria, regla, plantillaId: o.plantillaId, momento, ahora: t.ahora, ajustes, controlPct: o.grupoControlPct ?? 0, semilla: o.id });
        if (!a.destinatarios.length) throw ctx.error('REGLA', 'Nadie de esta audiencia puede recibir la oferta. Revisa las exclusiones.');
        const costo = ctx.servicios.mensajeria.estimarCosto(t, { plantillaId: o.plantillaId, destinatarios: a.destinatarios.length }).costo;
        const nueva = t.actualizar('ofertas', id, {
          estado: 'por-aprobar', enviadaAAprobacionEn: t.ahora, costoEstimado: costo,
          audiencia: { total: a.total, destinatarios: a.destinatarios.length, control: a.control.length, excluidos: a.excluidos },
        }, version);
        ctx.servicios.notificaciones?.crear(t, { rol: 'administracion', tipo: 'asignacion', texto: `La oferta «${nueva.nombre}» espera tu aprobación (${a.destinatarios.length} clientes).`, enlace: `/ofertas/${id}`, clave: `aprobar:${id}:${nueva.version}` });
        ctx.auditar({ accion: 'ofertas.enviarAAprobacion', entidad: 'ofertas', entidadId: id, antes: { estado: o.estado }, despues: { estado: nueva.estado }, nombre: nueva.nombre });
        t.emitir('oferta.guardada', { ofertaId: id, estado: nueva.estado });
        return nueva;
      });
    },

    async aprobar({ id, version, programadaPara }, ctx) {
      const ajustes = ctx.ajustes();
      return ctx.tx(async (/** @type {any} */ t) => {
        const o = t.obtener('ofertas', id);
        if (!o) throw ctx.error('NO_ENCONTRADO', 'No encontramos esa oferta.');
        if (!EDITABLES.includes(o.estado)) throw ctx.error('REGLA', 'Esta oferta ya no está pendiente de aprobación.');
        validarCompleta(ctx, t, o);
        const pedido = programadaPara && compararInstantes(programadaPara, t.ahora) > 0 ? programadaPara : t.ahora;
        const cuando = momentoPermitido(pedido, ajustes);
        const regla = reglaDe(t, o);
        const a = audienciaDe({ t, almacen: ctx.almacen, mensajeria: ctx.servicios.mensajeria, regla, plantillaId: o.plantillaId, momento: cuando, ahora: t.ahora, ajustes, controlPct: o.grupoControlPct ?? 0, semilla: o.id });
        if (!a.destinatarios.length) throw ctx.error('REGLA', 'Nadie de esta audiencia puede recibir la oferta. Revisa las exclusiones.');
        const usuario = ctx.sesion?.usuario?.id ?? 'sistema';
        const claveEnvio = `oferta:${id}:aprobada:${(o.aprobaciones ?? 0) + 1}`;
        let nueva = t.actualizar('ofertas', id, {
          estado: 'programada', aprobadaPor: usuario, aprobadaEn: t.ahora, programadaPara: cuando, pausada: false,
          aprobaciones: (o.aprobaciones ?? 0) + 1, claveEnvio,
          audiencia: { total: a.total, destinatarios: a.destinatarios.length, control: a.control.length, excluidos: a.excluidos },
          costoEstimado: ctx.servicios.mensajeria.estimarCosto(t, { plantillaId: o.plantillaId, destinatarios: a.destinatarios.length }).costo,
        }, version);
        t.emitir('oferta.aprobada', { ofertaId: id, aprobadaPor: usuario });
        t.emitir('oferta.programada', { ofertaId: id, programadaPara: cuando, destinatarios: a.destinatarios.length });
        ctx.auditar({ accion: 'ofertas.aprobar', entidad: 'ofertas', entidadId: id, antes: { estado: o.estado }, despues: { estado: 'programada', programadaPara: cuando }, nombre: nueva.nombre });
        if (o.creadaPor && o.creadaPor !== usuario) {
          ctx.servicios.notificaciones?.crear(t, { usuarioId: o.creadaPor, tipo: 'sistema', texto: `Se aprobó la oferta «${nueva.nombre}»: sale el ${formatoFecha(cuando, 'larga')}.`, enlace: `/ofertas/${id}`, clave: `aprobada:${id}` });
        }
        if (compararInstantes(cuando, t.ahora) <= 0) {
          await enviarLote(t, id, 0, { almacen: ctx.almacen, servicios: ctx.servicios, planificador: ctx.planificador, ajustes });
          nueva = t.obtener('ofertas', id);
        } else {
          ctx.planificador.programar(t, { tipo: 'ofertas.envio', ejecutarEn: cuando, clave: claveEnvio, datos: { ofertaId: id, lote: 0 } });
        }
        return nueva;
      });
    },

    async cancelar({ id, motivo }, ctx) {
      return ctx.tx((/** @type {any} */ t) => {
        const o = t.obtener('ofertas', id);
        if (!o) throw ctx.error('NO_ENCONTRADO', 'No encontramos esa oferta.');
        if (['finalizada', 'cancelada'].includes(o.estado)) throw ctx.error('REGLA', 'Esta oferta ya terminó.');
        if (ACTIVAS.includes(o.estado) && !ctx.puede('ofertas.aprobar')) throw ctx.error('SIN_PERMISO', 'Solo quien aprueba ofertas puede cancelar un envío programado.');
        for (const l of o.lotes || []) if (!l.enviadoEn) { ctx.planificador.cancelar(t, `oferta:${id}:lote:${l.numero}`); ctx.planificador.cancelar(t, `oferta:${id}:lote:${l.numero}:${l.programadoPara}`); }
        ctx.planificador.cancelar(t, `oferta:${id}`);
        if (o.claveEnvio) ctx.planificador.cancelar(t, o.claveEnvio);
        for (let n = 1; n <= (o.reanudaciones ?? 0); n++) ctx.planificador.cancelar(t, `oferta:${id}:reanudar:${n}`);
        const nueva = t.actualizar('ofertas', id, { estado: 'cancelada', canceladaEn: t.ahora, motivoCancelacion: motivo ?? null, canceladaPor: ctx.sesion?.usuario?.id ?? null });
        ctx.auditar({ accion: 'ofertas.cancelar', entidad: 'ofertas', entidadId: id, antes: { estado: o.estado }, despues: { estado: 'cancelada' }, motivo: motivo ?? null, nombre: nueva.nombre });
        t.emitir('oferta.cancelada', { ofertaId: id, motivo: motivo ?? null });
        return nueva;
      });
    },
    /** Alias fino: pausar = `guardar({oferta: {id, pausada: true}})`. */
    async pausar({ id, version }, ctx) { return recurso.comandos.guardar({ oferta: { id, pausada: true, ...(version != null ? { version } : {}) } }, ctx); },
    /** Alias fino: reanudar = `guardar({oferta: {id, pausada: false}})`. */
    async reanudar({ id, version }, ctx) { return recurso.comandos.guardar({ oferta: { id, pausada: false, ...(version != null ? { version } : {}) } }, ctx); },
  },
});

export default recurso;
