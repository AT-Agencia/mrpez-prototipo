// @ts-check
/**
 * Recurso `seguimientos` (PV-12): seguimientos automáticos, sus inscripciones y su actividad.
 *
 * - Las cifras (enviados, respondidos, recompras asociadas) salen de los pasos ejecutados, los mensajes
 *   y las compras del almacén: un mensaje cuenta como respondido si el cliente escribió en esa
 *   conversación dentro de las 72 horas siguientes; una compra se asocia si llega dentro de
 *   `ventas.atribucionDias` después de un mensaje del seguimiento.
 * - Editar guarda un borrador (`seguimiento.borrador`, o los pasos mismos si el seguimiento aún es un
 *   borrador); publicar crea una versión nueva con `publicarVersion` y las inscripciones en curso
 *   terminan en la suya.
 * - La actividad clasifica lo bloqueado o aplazado por la regla que lo frenó (horario legal, tope,
 *   sin autorización, ventana de 24 horas) con los códigos de `nucleo/canal.js`.
 */
import { definirRecurso, paginar } from './base.js';
import { seguimientosPredefinidos, vincularPlantillas, publicarVersion, pasosDeVersion, programarPasos } from '../../nucleo/seguimientos.js';
import { MOTIVOS_ENVIO } from '../../nucleo/canal.js';
import { rellenarVariables, nombreDePila, coincideBusqueda } from '../../nucleo/texto.js';
import { compararInstantes, diaCivil, sumarDias, inicioDeSemana, aMs } from '../../nucleo/tiempo.js';

const VIVAS = ['activa', 'pausada'];
const HORAS_RESPUESTA = 72;
/** Variables que el seguimiento sabe rellenar solo. */
export const VARIABLES_CONOCIDAS = ['nombre', 'producto', 'enlace', 'acuario', 'vence', 'porcentaje', 'codigo', 'categoria'];

/** Regla que frenó un mensaje o un paso, por código de `nucleo/canal.js` o por el motivo del motor. */
const REGLA_POR_CODIGO = {
  'horario-publicidad': 'horario', 'horario-servicio': 'horario', 'sin-horario': 'horario',
  'tope-mensual': 'tope', 'tope-diario': 'tope',
  'baja-todo': 'autorizacion', 'baja-promociones': 'autorizacion', 'servicio-revocado': 'autorizacion', 'promociones-revocado': 'autorizacion', 'promociones-sin-registro': 'autorizacion',
  'fuera-de-ventana': 'ventana', 'canal-sin-plantillas': 'ventana',
  'plantilla-no-aprobada': 'plantilla', 'plantilla-en-espera': 'plantilla',
  'sin-contacto': 'contacto', 'sin-whatsapp': 'contacto',
};
const CODIGO_POR_MOTIVO = new Map(Object.entries(MOTIVOS_ENVIO).map(([c, m]) => [m, c]));
export const REGLAS = {
  horario: 'Horario legal', tope: 'Tope de mensajes', autorizacion: 'Sin autorización', ventana: 'Ventana de 24 horas',
  plantilla: 'Plantilla sin aprobar', contacto: 'Sin contacto válido', pausa: 'Fecha pasada en pausa', otra: 'Otra regla',
};

/** @param {string|null|undefined} motivo @param {string|null|undefined} [codigo] @returns {keyof typeof REGLAS} */
export function reglaDe(motivo, codigo) {
  const c = codigo || (motivo ? CODIGO_POR_MOTIVO.get(motivo) : null);
  if (c && REGLA_POR_CODIGO[c]) return /** @type {any} */ (REGLA_POR_CODIGO[c]);
  const m = String(motivo ?? '');
  if (/autoriz|no recibir|baja/i.test(m)) return 'autorizacion';
  if (/horario|domingo|festivo/i.test(m)) return 'horario';
  if (/máximo|tope/i.test(m)) return 'tope';
  if (/ventana/i.test(m)) return 'ventana';
  if (/pausa/i.test(m)) return 'pausa';
  if (/plantilla/i.test(m)) return 'plantilla';
  if (/contacto|whatsapp/i.test(m)) return 'contacto';
  return 'otra';
}

// ── Índices de una consulta ────────────────────────────────────────────────

/**
 * Lee una vez lo que necesitan las cifras: inscripciones por seguimiento, pasos por inscripción,
 * mensajes de seguimiento con su respuesta y compras asociadas.
 * @param {any} a almacén @param {Record<string, any>} ajustes
 */
function indices(a, ajustes) {
  /** @type {Map<string, any[]>} */ const insPorSeg = new Map();
  /** @type {Map<string, any>} */ const insPorId = new Map();
  for (const i of a.consultar('inscripciones')) {
    insPorId.set(i.id, i);
    if (!insPorSeg.has(i.seguimientoId)) insPorSeg.set(i.seguimientoId, []);
    insPorSeg.get(i.seguimientoId).push(i);
  }
  /** @type {Map<string, any[]>} */ const pasosPorIns = new Map();
  for (const p of a.consultar('pasosEjecutados')) {
    if (!pasosPorIns.has(p.inscripcionId)) pasosPorIns.set(p.inscripcionId, []);
    pasosPorIns.get(p.inscripcionId).push(p);
  }
  // Entrantes por conversación (para saber si un mensaje se respondió).
  /** @type {Map<string, number[]>} */ const entrantes = new Map();
  /** @type {any[]} */ const salientes = [];
  for (const m of a.consultar('mensajes')) {
    if (m.direccion === 'entrante' && m.conversacionId) {
      if (!entrantes.has(m.conversacionId)) entrantes.set(m.conversacionId, []);
      entrantes.get(m.conversacionId).push(aMs(m.creadoEn));
    } else if (m.origen === 'seguimiento' && m.origenId && m.direccion === 'saliente') salientes.push(m);
  }
  for (const l of entrantes.values()) l.sort((x, y) => x - y);
  const ventanaMs = HORAS_RESPUESTA * 3600 * 1000;
  /** @type {Map<string, {mensaje:any, respondido:boolean}>} */ const mensajes = new Map();
  /** @type {Map<string, any[]>} */ const mensajesPorIns = new Map();
  for (const m of salientes) {
    const salio = m.enviadoEn ?? (['enviado', 'entregado', 'leido'].includes(m.estado) ? m.creadoEn : null);
    let respondido = false;
    if (salio && m.conversacionId) {
      const desde = aMs(salio);
      respondido = (entrantes.get(m.conversacionId) || []).some((x) => x > desde && x <= desde + ventanaMs);
    }
    const r = { mensaje: m, respondido, salio };
    mensajes.set(m.id, r);
    if (!mensajesPorIns.has(m.origenId)) mensajesPorIns.set(m.origenId, []);
    mensajesPorIns.get(m.origenId).push(r);
  }
  const atribucion = ajustes['ventas.atribucionDias'] ?? 14;
  /** @type {Map<string, any[]>} */ const comprasPorCliente = new Map();
  const compras = (/** @type {string} */ clienteId) => {
    if (!comprasPorCliente.has(clienteId)) {
      comprasPorCliente.set(clienteId, a.consultar('compras', { indice: 'clienteId', valor: clienteId, filtro: (/** @type {any} */ c) => !c.ventaMostrador && (c.tipoDocumento ?? 'factura') === 'factura' }));
    }
    return comprasPorCliente.get(clienteId);
  };
  /** Compras asociadas a una inscripción. @param {any} ins */
  const recomprasDe = (ins) => {
    const salidas = (mensajesPorIns.get(ins.id) || []).filter((r) => r.salio).map((r) => r.salio);
    if (!salidas.length) return [];
    return compras(ins.clienteId).filter((c) => c.id !== ins.compraId && salidas.some((s) => compararInstantes(c.fecha, s) > 0 && compararInstantes(c.fecha, sumarDias(s, atribucion)) <= 0));
  };
  return { insPorSeg, insPorId, pasosPorIns, mensajes, mensajesPorIns, recomprasDe };
}

/** Cifras de un seguimiento. @param {any} seg @param {ReturnType<typeof indices>} ix @param {string} ahora */
function cifras(seg, ix, ahora) {
  const ins = ix.insPorSeg.get(seg.id) || [];
  const porEstado = { activa: 0, pausada: 0, completada: 0, 'objetivo-cumplido': 0, baja: 0, interrumpida: 0 };
  let enviados = 0;
  let respondidos = 0;
  let recompras = 0;
  let ventas = 0;
  const lunes = inicioDeSemana(diaCivil(ahora));
  const serie = Array(8).fill(0);
  const inicioSerie = aMs(`${sumarDias(lunes, -7 * 7)}T00:00:00-05:00`);
  const semanaMs = 7 * 86400000;
  for (const i of ins) {
    porEstado[i.estado] = (porEstado[i.estado] ?? 0) + 1;
    for (const r of ix.mensajesPorIns.get(i.id) || []) {
      if (!r.salio) continue;
      enviados += 1;
      if (r.respondido) respondidos += 1;
      const k = Math.floor((aMs(r.salio) - inicioSerie) / semanaMs);
      if (k >= 0 && k < 8) serie[k] += 1;
    }
    for (const c of ix.recomprasDe(i)) { recompras += 1; ventas += c.total || 0; }
  }
  return {
    inscritosActivos: porEstado.activa + porEstado.pausada, activas: porEstado.activa, pausadas: porEstado.pausada, porEstado,
    totalInscritos: ins.length, enviados, respondidos, tasaRespuesta: enviados ? respondidos / enviados : null,
    recompras, ventasAsociadas: ventas, serie,
  };
}

// ── Validación del recorrido ───────────────────────────────────────────────

const CONDICIONES = ['respondio', 'compro-categoria', 'tiene-consentimiento', 'abrio-enlace', 'reservo', 'bono-canjeado', 'beneficio-disponible'];

/**
 * Problemas de un recorrido antes de publicar. `error` impide publicar; `aviso` no.
 * @param {any} a almacén o transacción @param {any[]} pasos @param {{proposito?: string}} seg
 * @returns {{pasoId: string|null, nivel: 'error'|'aviso', texto: string}[]}
 */
export function validarRecorrido(a, pasos, seg) {
  /** @type {{pasoId: string|null, nivel: 'error'|'aviso', texto: string}[]} */
  const problemas = [];
  const p = (/** @type {string|null} */ pasoId, /** @type {'error'|'aviso'} */ nivel, /** @type {string} */ texto) => problemas.push({ pasoId, nivel, texto });
  if (!Array.isArray(pasos) || !pasos.length) { p(null, 'error', 'El seguimiento no tiene pasos.'); return problemas; }
  if (!pasos.some((x) => ['enviar', 'tarea', 'bono'].includes(x.tipo))) p(null, 'error', 'Añade al menos un mensaje, una tarea o un bono.');
  const ids = new Set();
  pasos.forEach((paso, i) => {
    const c = paso.config || {};
    if (!paso.id || ids.has(paso.id)) p(paso.id ?? null, 'error', 'Hay dos pasos con el mismo identificador.');
    ids.add(paso.id);
    if (!String(paso.titulo ?? '').trim()) p(paso.id, 'error', `El paso ${i + 1} no tiene nombre.`);
    if (paso.tipo === 'esperar') {
      const total = (Number(c.dias) || 0) + (Number(c.semanas) || 0) + (Number(c.meses) || 0);
      if (!(total > 0) && c.antesDeVencerBono == null && !c.hora) p(paso.id, 'error', `«${paso.titulo}»: la espera está vacía. Indica días, semanas o meses.`);
      if ([c.dias, c.semanas, c.meses].some((v) => v != null && (Number(v) < 0 || !Number.isFinite(Number(v))))) p(paso.id, 'error', `«${paso.titulo}»: la espera no puede ser negativa.`);
    } else if (paso.tipo === 'enviar') {
      const pl = c.plantillaId ? a.obtener('plantillas', c.plantillaId) : null;
      if (!pl) { p(paso.id, 'error', `«${paso.titulo}»: elige la plantilla del mensaje.`); return; }
      if (pl.estadoAprobacion === 'rechazada' || pl.estadoAprobacion === 'borrador') p(paso.id, 'error', `«${paso.titulo}»: la plantilla «${pl.nombre}» no está aprobada por WhatsApp.`);
      else if (pl.estadoAprobacion !== 'aprobada' && pl.estadoAprobacion !== 'recategorizada') p(paso.id, 'aviso', `«${paso.titulo}»: la plantilla «${pl.nombre}» está en revisión; los mensajes esperarán a que WhatsApp la apruebe.`);
      const sueltas = (pl.variables || []).filter((/** @type {string} */ v) => !VARIABLES_CONOCIDAS.includes(v) && !(c.variables && c.variables[v]));
      if (sueltas.length) p(paso.id, 'error', `«${paso.titulo}»: falta el valor de ${sueltas.map((/** @type {string} */ v) => `{{${v}}}`).join(', ')}.`);
      if (seg.proposito === 'servicio' && (c.proposito ?? seg.proposito) === 'servicio' && pl.categoria === 'marketing') p(paso.id, 'aviso', `«${paso.titulo}»: es una plantilla de marketing; solo llegará a quien autorizó promociones.`);
    } else if (paso.tipo === 'condicion') {
      if (!CONDICIONES.includes(c.si)) p(paso.id, 'error', `«${paso.titulo}»: elige qué se comprueba.`);
      if (!['continuar', 'saltar', 'terminar'].includes(c.entonces)) p(paso.id, 'error', `«${paso.titulo}»: elige qué pasa si se cumple.`);
      if (c.si === 'compro-categoria' && !String(c.valor ?? '').trim()) p(paso.id, 'error', `«${paso.titulo}»: elige la categoría comprada.`);
      if (i === pasos.length - 1) p(paso.id, 'error', `«${paso.titulo}»: una condición no puede ser el último paso.`);
      if (c.entonces === 'saltar' && i >= pasos.length - 2) p(paso.id, 'aviso', `«${paso.titulo}»: no hay un paso después para saltar.`);
    } else if (paso.tipo === 'tarea') {
      if (String(c.titulo ?? '').trim().length < 3) p(paso.id, 'error', `«${paso.titulo}»: escribe qué debe hacer el equipo.`);
    } else if (paso.tipo === 'bono') {
      const pct = Number(c.porcentaje);
      if (!(pct >= 1 && pct <= 90)) p(paso.id, 'error', `«${paso.titulo}»: el descuento debe estar entre 1 % y 90 %.`);
    } else if (paso.tipo === 'salida') {
      if (i !== pasos.length - 1) p(paso.id, 'error', '«Fin del seguimiento» debe ser el último paso.');
    } else p(paso.id ?? null, 'error', `El paso ${i + 1} tiene un tipo desconocido.`);
  });
  return problemas;
}

/** Normaliza los pasos que llegan del editor (sin campos de la interfaz). @param {any[]} pasos */
function limpiarPasos(pasos) {
  if (!Array.isArray(pasos)) return [];
  return pasos.map((x) => ({ id: String(x.id), tipo: x.tipo, titulo: String(x.titulo ?? '').slice(0, 80), config: { ...(x.config || {}) } }));
}

// ── Presentación ───────────────────────────────────────────────────────────

/** @param {any} pl */
const resumenPlantilla = (pl) => (pl ? { id: pl.id, nombre: pl.nombre, cuerpo: pl.cuerpo, botones: pl.botones || [], categoria: pl.categoria, estadoAprobacion: pl.estadoAprobacion, variables: pl.variables || [] } : null);

/**
 * Próximo paso visible (mensaje, tarea, bono o fin) de una inscripción viva, con su instante previsto.
 * @param {any} seg @param {any} ins @param {Record<string, any>} ajustes
 */
function proximoPaso(seg, ins, ajustes) {
  if (!VIVAS.includes(ins.estado)) return null;
  const pasos = pasosDeVersion(seg, ins.seguimientoVersion);
  const plan = programarPasos(pasos, ins.iniciadaEn, ajustes);
  for (let i = ins.pasoActual ?? 0; i < pasos.length; i += 1) {
    if (pasos[i].tipo === 'esperar' || pasos[i].tipo === 'condicion') continue;
    const instante = plan[i]?.instante ?? null;
    return { indice: i, id: pasos[i].id, tipo: pasos[i].tipo, titulo: pasos[i].titulo, instante: ins.proximoPasoEn && instante && compararInstantes(instante, ins.proximoPasoEn) < 0 ? ins.proximoPasoEn : instante };
  }
  return null;
}

/** @param {any} c */
const resumenCliente = (c) => (c ? { id: c.id, nombre: c.nombre } : null);

/** Texto del disparador para la interfaz. @param {any} d */
export function textoDisparador(d) {
  const c = d?.config ?? {};
  switch (d?.tipo) {
    case 'compra-kit': return c.requiereBeneficio ? 'Compra de un kit de acuario con mantenimiento incluido' : `Compra de un kit (${(c.familias || []).join(', ') || 'cualquier familia'})`;
    case 'compra-categoria': return 'Se cumple el ciclo de recompra de un consumible';
    case 'servicio-realizado': return 'Visita de mantenimiento realizada';
    case 'fecha-anual': return 'Cumpleaños del cliente';
    case 'inactividad': return `${c.dias ?? 180} días sin comprar`;
    case 'segmento': return 'Entrada a un segmento';
    default: return 'Inscripción manual';
  }
}

/** Carga del seguimiento para la interfaz: con el borrador y sus problemas. @param {any} a @param {any} seg */
function conBorrador(a, seg) {
  const pasos = seg.borrador?.pasos ?? seg.pasos;
  return { ...seg, disparadorTexto: textoDisparador(seg.disparador), problemas: validarRecorrido(a, pasos, seg), tieneCambios: !!seg.borrador || seg.estado === 'borrador' };
}

/** Vista de la mensajería sobre el almacén (para decidir sin escribir). @param {any} a @param {string} ahora */
const lector = (a, ahora) => ({ obtener: (/** @type {string} */ c, /** @type {string} */ id) => a.obtener(c, id), consultar: (/** @type {string} */ c, /** @type {any} */ o) => a.consultar(c, o), contar: (/** @type {string} */ c, /** @type {any} */ o) => a.contar(c, o), ahora });

export default definirRecurso('seguimientos', {
  consultas: {
    async listar(_entrada, ctx) {
      const a = ctx.almacen;
      const ix = indices(a, ctx.ajustes());
      return a.consultar('seguimientos', { orden: (x, y) => (y.prioridad ?? 0) - (x.prioridad ?? 0) || x.id.localeCompare(y.id) })
        .map((s) => ({ ...s, ...cifras(s, ix, ctx.ahora), disparadorTexto: textoDisparador(s.disparador), tieneCambios: !!s.borrador || s.estado === 'borrador', pasosVisibles: (s.pasos || []).filter((p) => p.tipo !== 'esperar').length }));
    },

    async obtener({ id } = {}, ctx) {
      const a = ctx.almacen;
      const seg = a.obtener('seguimientos', id);
      if (!seg) throw ctx.error('NO_ENCONTRADO', 'Ese seguimiento no existe.');
      const ix = indices(a, ctx.ajustes());
      const ins = ix.insPorSeg.get(seg.id) || [];
      const vivas = ins.filter((i) => VIVAS.includes(i.estado));
      /** @type {Map<string, {alcanzados:Set<string>, enviados:number, respondidos:number, omitidos:number, retenidos:number, tareas:number, bonos:number, condiciones:number}>} */
      const porPaso = new Map();
      for (const i of ins) {
        for (const pe of ix.pasosPorIns.get(i.id) || []) {
          if (!porPaso.has(pe.pasoId)) porPaso.set(pe.pasoId, { alcanzados: new Set(), enviados: 0, respondidos: 0, omitidos: 0, retenidos: 0, tareas: 0, bonos: 0, condiciones: 0 });
          const x = porPaso.get(pe.pasoId);
          x.alcanzados.add(i.id);
          if (pe.resultado === 'enviado') { x.enviados += 1; if (pe.mensajeId && ix.mensajes.get(pe.mensajeId)?.respondido) x.respondidos += 1; }
          else if (pe.resultado === 'omitido' || pe.resultado === 'fallido') x.omitidos += 1;
          else if (pe.resultado === 'retenido' || pe.resultado === 'pendiente') x.retenidos += 1;
          else if (pe.resultado === 'tarea-creada') x.tareas += 1;
          else if (pe.resultado === 'bono-emitido') x.bonos += 1;
          else x.condiciones += 1;
        }
      }
      const pasos = (seg.pasos || []).map((p, indice) => {
        const x = porPaso.get(p.id);
        return {
          ...p, indice,
          clientes: vivas.filter((i) => (i.seguimientoVersion ?? seg.versionPublicada) === seg.versionPublicada && i.pasoActual === indice).length,
          alcanzados: x?.alcanzados.size ?? 0, enviados: x?.enviados ?? 0, respondidos: x?.respondidos ?? 0, omitidos: x?.omitidos ?? 0,
          retenidos: x?.retenidos ?? 0, tareas: x?.tareas ?? 0, bonos: x?.bonos ?? 0, salidas: x?.condiciones ?? 0,
          plantilla: p.tipo === 'enviar' ? resumenPlantilla(a.obtener('plantillas', p.config?.plantillaId)) : null,
        };
      });
      const versiones = (seg.versiones?.length ? seg.versiones : [{ version: seg.versionPublicada, pasos: seg.pasos }]).map((v) => ({
        version: v.version, publicadaEn: v.publicadaEn ?? seg.creadoEn, pasos: (v.pasos || []).length,
        enCurso: vivas.filter((i) => (i.seguimientoVersion ?? 1) === v.version).length,
      })).reverse();
      const plantillasIds = new Set([...(seg.pasos || []), ...(seg.borrador?.pasos || [])].filter((p) => p.tipo === 'enviar').map((p) => p.config?.plantillaId));
      const plantillas = a.consultar('plantillas').filter((p) => plantillasIds.has(p.id) || p.estadoAprobacion !== 'rechazada').map(resumenPlantilla);
      return {
        seguimiento: conBorrador(a, seg), pasos, versiones, resumen: cifras(seg, ix, ctx.ahora), plantillas,
        variablesConocidas: VARIABLES_CONOCIDAS,
      };
    },

    async actividad({ id, filtro = {}, pagina, porPagina } = {}, ctx) {
      const a = ctx.almacen;
      const global = !id || id === 'todos';
      const seg = global ? null : a.obtener('seguimientos', id);
      if (!global && !seg) throw ctx.error('NO_ENCONTRADO', 'Ese seguimiento no existe.');
      const segs = new Map(a.consultar('seguimientos').map((s) => [s.id, s]));
      const ins = new Map(a.consultar('inscripciones', global ? {} : { indice: 'seguimientoId', valor: id }).map((i) => [i.id, i]));
      const hoy = diaCivil(ctx.ahora);
      const desdeDia = filtro.dia === 'hoy' ? hoy : filtro.dia === 'semana' ? sumarDias(hoy, -6) : null;
      /** @param {any} pe */
      const categoria = (pe) => {
        if (pe.resultado === 'enviado' || pe.resultado === 'tarea-creada' || pe.resultado === 'bono-emitido') return 'salio';
        if (pe.resultado === 'retenido' || pe.resultado === 'pendiente') return 'programado';
        if (pe.resultado === 'omitido' || pe.resultado === 'fallido') return 'bloqueado';
        return 'decision';
      };
      const filas = [];
      const resumen = { salio: 0, programado: 0, bloqueado: 0, decision: 0, porRegla: /** @type {Record<string, number>} */ ({}) };
      for (const pe of a.consultar('pasosEjecutados')) {
        const i = ins.get(pe.inscripcionId);
        if (!i) continue;
        const cat = categoria(pe);
        const cuando = pe.ejecutadoEn ?? pe.programadoPara;
        const mensaje = pe.mensajeId ? a.obtener('mensajes', pe.mensajeId) : null;
        const regla = cat === 'bloqueado' || cat === 'programado' ? reglaDe(pe.motivo ?? mensaje?.motivoRetencion, mensaje?.codigoError) : null;
        if (diaCivil(cuando) === hoy) {
          resumen[cat] += 1;
          if (regla) resumen.porRegla[regla] = (resumen.porRegla[regla] ?? 0) + 1;
        }
        if (filtro.categoria && filtro.categoria !== 'todo' && filtro.categoria !== cat) continue;
        if (filtro.regla && filtro.regla !== regla) continue;
        if (desdeDia && diaCivil(cuando) < desdeDia) continue;
        filas.push({ pe, i, cat, cuando, mensaje, regla });
      }
      if (filtro.texto) {
        const texto = String(filtro.texto);
        for (let k = filas.length - 1; k >= 0; k -= 1) {
          const c = a.obtener('clientes', filas[k].i.clienteId);
          if (!coincideBusqueda(`${c?.nombre ?? ''} ${filas[k].pe.pasoId}`, texto)) filas.splice(k, 1);
        }
      }
      filas.sort((x, y) => (compararInstantes(y.cuando, x.cuando)) || y.pe.id.localeCompare(x.pe.id));
      const p = paginar(filas, { pagina, porPagina });
      const ajustes = ctx.ajustes();
      // Próximos pasos de las inscripciones activas (lo que está programado y aún no corre).
      const proximos = [];
      for (const i of ins.values()) {
        if (i.estado !== 'activa') continue;
        const s = segs.get(i.seguimientoId);
        if (!s || s.estado !== 'activo') continue;
        const pp = proximoPaso(s, i, ajustes);
        if (!pp?.instante || pp.tipo === 'salida') continue;
        if (compararInstantes(pp.instante, sumarDias(ctx.ahora, 7)) > 0) continue;
        proximos.push({ inscripcionId: i.id, cliente: resumenCliente(a.obtener('clientes', i.clienteId)), seguimiento: { id: s.id, nombre: s.nombre }, paso: pp });
      }
      proximos.sort((x, y) => compararInstantes(x.paso.instante, y.paso.instante));
      return {
        ...p,
        elementos: p.elementos.map(({ pe, i, cat, cuando, mensaje, regla }) => {
          const s = segs.get(i.seguimientoId);
          const paso = s ? pasosDeVersion(s, i.seguimientoVersion).find((x) => x.id === pe.pasoId) : null;
          return {
            ...pe, cuando, categoria: cat, regla, reglaTexto: regla ? REGLAS[regla] : null,
            cliente: resumenCliente(a.obtener('clientes', i.clienteId)),
            seguimiento: s ? { id: s.id, nombre: s.nombre } : null,
            paso: paso ? { id: paso.id, tipo: paso.tipo, titulo: paso.titulo } : { id: pe.pasoId, tipo: null, titulo: pe.pasoId },
            mensaje: mensaje ? { id: mensaje.id, estado: mensaje.estado, programadoPara: mensaje.programadoPara ?? null, motivoRetencion: mensaje.motivoRetencion ?? null, conversacionId: mensaje.conversacionId ?? null } : null,
          };
        }),
        resumen, proximos: proximos.slice(0, 40), totalProximos: proximos.length, reglas: REGLAS,
      };
    },

    async inscripciones({ filtro = {}, pagina, porPagina } = {}, ctx) {
      const a = ctx.almacen;
      const ajustes = ctx.ajustes();
      const segs = new Map(a.consultar('seguimientos').map((s) => [s.id, s]));
      let lista;
      if (filtro.clienteId) lista = a.consultar('inscripciones', { indice: 'clienteId', valor: filtro.clienteId });
      else if (filtro.seguimientoId) lista = a.consultar('inscripciones', { indice: 'seguimientoId', valor: filtro.seguimientoId });
      else lista = a.consultar('inscripciones');
      if (filtro.seguimientoId) lista = lista.filter((i) => i.seguimientoId === filtro.seguimientoId);
      if (filtro.id) lista = lista.filter((i) => i.id === filtro.id);
      const estado = filtro.estado;
      if (estado === 'vivas') lista = lista.filter((i) => VIVAS.includes(i.estado));
      else if (estado === 'terminadas') lista = lista.filter((i) => !VIVAS.includes(i.estado));
      else if (estado) lista = lista.filter((i) => i.estado === estado);
      const clientes = (/** @type {string} */ cid) => a.obtener('clientes', cid);
      if (filtro.texto) lista = lista.filter((i) => coincideBusqueda(clientes(i.clienteId)?.nombre ?? '', String(filtro.texto)));
      const filas = lista.map((i) => {
        const s = segs.get(i.seguimientoId);
        const pp = s ? proximoPaso(s, i, ajustes) : null;
        return { i, s, pp };
      });
      filas.sort((x, y) => {
        const vx = VIVAS.includes(x.i.estado) ? 0 : 1;
        const vy = VIVAS.includes(y.i.estado) ? 0 : 1;
        if (vx !== vy) return vx - vy;
        if (!vx) return compararInstantes(x.pp?.instante ?? '9999', y.pp?.instante ?? '9999') || x.i.id.localeCompare(y.i.id);
        return compararInstantes(y.i.actualizadoEn, x.i.actualizadoEn);
      });
      const p = paginar(filas, { pagina, porPagina });
      const conteos = { activa: 0, pausada: 0, terminadas: 0 };
      for (const i of lista) { if (i.estado === 'activa') conteos.activa += 1; else if (i.estado === 'pausada') conteos.pausada += 1; else conteos.terminadas += 1; }
      return {
        ...p, conteos,
        elementos: p.elementos.map(({ i, s, pp }) => {
          const pasos = s ? pasosDeVersion(s, i.seguimientoVersion) : [];
          const ultimo = a.consultar('pasosEjecutados', { indice: 'inscripcionId', valor: i.id }).sort((x, y) => compararInstantes(y.ejecutadoEn ?? y.programadoPara, x.ejecutadoEn ?? x.programadoPara))[0] ?? null;
          const pasoUltimo = ultimo ? pasos.find((x) => x.id === ultimo.pasoId) : null;
          return {
            ...i, cliente: resumenCliente(clientes(i.clienteId)), seguimiento: s ? { id: s.id, nombre: s.nombre, estado: s.estado, proposito: s.proposito } : null,
            proximoPaso: pp, totalPasos: pasos.length, pasoActualTitulo: pasos[i.pasoActual]?.titulo ?? null,
            ultimoPaso: ultimo ? { ...ultimo, titulo: pasoUltimo?.titulo ?? ultimo.pasoId } : null,
            versionActual: s?.versionPublicada ?? 1,
          };
        }),
      };
    },

    async probar({ seguimiento: borrador, clienteId } = {}, ctx) {
      const a = ctx.almacen;
      const base = borrador?.id ? a.obtener('seguimientos', borrador.id) : null;
      const pasos = limpiarPasos(borrador?.pasos ?? base?.borrador?.pasos ?? base?.pasos ?? []);
      const proposito = borrador?.proposito ?? base?.proposito ?? 'servicio';
      let cliente = clienteId ? a.obtener('clientes', clienteId) : null;
      if (!cliente) {
        // Cliente de ejemplo: uno con WhatsApp y las dos autorizaciones.
        cliente = a.consultar('clientes', { filtro: (c) => !c.baja && c.consentimientos?.servicio?.estado === 'otorgado' && c.consentimientos?.promociones?.estado === 'otorgado' && !!c.cumpleanos, limite: 1 })[0] ?? null;
      }
      const ajustes = ctx.ajustes();
      const inicio = ctx.ahora;
      const plan = programarPasos(pasos, inicio, ajustes);
      const problemas = validarRecorrido(a, pasos, { proposito });
      const mensajeria = ctx.servicios?.mensajeria;
      const t = lector(a, ctx.ahora);
      const nombre = nombreDePila(cliente?.nombre ?? '') || 'Laura';
      return pasos.map((paso, i) => {
        const instante = plan[i]?.instante ?? inicio;
        const fila = /** @type {any} */ ({ instante, paso: { id: paso.id, tipo: paso.tipo, titulo: paso.titulo, config: paso.config }, cliente: resumenCliente(cliente), problemas: problemas.filter((x) => x.pasoId === paso.id) });
        if (paso.tipo !== 'enviar') return fila;
        const pl = a.obtener('plantillas', paso.config?.plantillaId);
        if (!pl) return fila;
        const variables = {
          nombre, producto: 'acuario Panorámico 60 L', enlace: '/#/p/reserva/…', acuario: 'acuario de la sala', vence: '31 de diciembre',
          porcentaje: '15 %', codigo: 'PEZ-7K3M-Q9', categoria: 'acondicionador', ...(paso.config?.variables || {}),
        };
        fila.burbuja = { plantilla: resumenPlantilla(pl), cuerpo: rellenarVariables(pl.cuerpo, variables).texto, botones: pl.botones || [] };
        if (mensajeria?.decidir && cliente) {
          try {
            const d = mensajeria.decidir(t, { clienteId: cliente.id, plantillaId: pl.id, proposito: paso.config?.proposito ?? proposito, origen: 'seguimiento', programadoPara: compararInstantes(instante, ctx.ahora) > 0 ? instante : undefined, claveEvento: 'prueba' });
            if (d.resultado === 'bloquear') fila.omitidoPor = d.motivo ?? 'Una regla impide el envío.';
            else if (d.resultado === 'retener' && d.retenerHasta) { fila.saleEn = d.retenerHasta; fila.retenidoPor = d.motivo ?? null; }
            else if (d.resultado === 'retener') fila.retenidoPor = d.motivo ?? null;
            if (d.categoriaCobro) fila.costo = d.costo ?? null;
          } catch { /* sin decisión: la vista previa sigue */ }
        }
        return fila;
      });
    },
  },

  comandos: {
    async crear({ desde, base } = {}, ctx) {
      return ctx.tx((t) => {
        let datos;
        if (desde === 'duplicar') {
          const s = t.obtener('seguimientos', base);
          if (!s) throw ctx.error('NO_ENCONTRADO', 'Ese seguimiento no existe.');
          datos = { nombre: `${s.nombre} (copia)`, descripcion: s.descripcion, proposito: s.proposito, prioridad: s.prioridad, disparador: structuredClone(s.disparador), pasos: structuredClone(s.borrador?.pasos ?? s.pasos) };
        } else if (desde === 'plantilla') {
          const pre = seguimientosPredefinidos(ctx.ajustes()).find((s) => s.clave === base);
          if (!pre) throw ctx.error('VALIDACION', 'Elige una plantilla de seguimiento.');
          const ids = Object.fromEntries(t.consultar('plantillas', { filtro: (p) => !!p.clave }).map((p) => [p.clave, p.id]));
          const v = vincularPlantillas(pre, ids);
          datos = { nombre: `${v.nombre} (nuevo)`, descripcion: v.descripcion, proposito: v.proposito, prioridad: v.prioridad, disparador: v.disparador, pasos: v.pasos };
        } else throw ctx.error('VALIDACION', 'Indica si se crea desde una plantilla o duplicando otro seguimiento.');
        const s = t.insertar('seguimientos', { ...datos, estado: 'borrador', versionPublicada: 0, predefinido: false, versiones: [], borrador: null });
        ctx.auditar({ accion: 'seguimientos.crear', entidad: 'seguimientos', entidadId: s.id, antes: null, despues: { nombre: s.nombre, estado: s.estado }, nombre: s.nombre });
        return conBorrador(t, s);
      });
    },

    async guardarBorrador({ id, version, cambios = {} } = {}, ctx) {
      return ctx.tx((t) => {
        const s = t.obtener('seguimientos', id);
        if (!s) throw ctx.error('NO_ENCONTRADO', 'Ese seguimiento no existe.');
        if (version != null && version !== s.version) throw ctx.error('CONFLICTO_VERSION');
        if (cambios?.descartar) {
          if (s.estado === 'borrador') throw ctx.error('REGLA', 'Un seguimiento nuevo no tiene una versión publicada a la que volver.');
          return conBorrador(t, t.actualizar('seguimientos', s.id, { borrador: null }));
        }
        const nombre = cambios.nombre != null ? String(cambios.nombre).trim().slice(0, 80) : undefined;
        if (nombre !== undefined && nombre.length < 3) throw ctx.error('VALIDACION', 'El nombre del seguimiento es muy corto.');
        const pasos = cambios.pasos ? limpiarPasos(cambios.pasos) : undefined;
        if (pasos && pasos.length > 60) throw ctx.error('VALIDACION', 'Un seguimiento admite hasta 60 pasos.');
        const descripcion = cambios.descripcion != null ? String(cambios.descripcion).slice(0, 300) : undefined;
        let nuevo;
        if (s.estado === 'borrador') {
          nuevo = t.actualizar('seguimientos', s.id, { ...(nombre !== undefined ? { nombre } : {}), ...(descripcion !== undefined ? { descripcion } : {}), ...(pasos ? { pasos } : {}) });
        } else {
          const previo = s.borrador ?? { pasos: s.pasos, nombre: s.nombre, descripcion: s.descripcion, basadoEn: s.versionPublicada };
          nuevo = t.actualizar('seguimientos', s.id, {
            borrador: { ...previo, ...(nombre !== undefined ? { nombre } : {}), ...(descripcion !== undefined ? { descripcion } : {}), ...(pasos ? { pasos } : {}), guardadoEn: t.ahora, autorId: t.actorId ?? null },
          });
        }
        return conBorrador(t, nuevo);
      });
    },

    async publicar({ id, version } = {}, ctx) {
      return ctx.tx((t) => {
        const s = t.obtener('seguimientos', id);
        if (!s) throw ctx.error('NO_ENCONTRADO', 'Ese seguimiento no existe.');
        if (version != null && version !== s.version) throw ctx.error('CONFLICTO_VERSION');
        const pasos = s.borrador?.pasos ?? s.pasos;
        if (s.estado !== 'borrador' && !s.borrador) throw ctx.error('REGLA', 'No hay cambios por publicar.');
        const problemas = validarRecorrido(t, pasos, s);
        const errores = problemas.filter((p) => p.nivel === 'error');
        if (errores.length) throw ctx.error('VALIDACION', errores[0].texto, { problemas: errores });
        let parche;
        if (s.estado === 'borrador' || !s.versionPublicada) {
          parche = { pasos, versionPublicada: 1, versiones: [{ version: 1, pasos, publicadaEn: t.ahora }], estado: 'activo', borrador: null };
        } else {
          const v = publicarVersion(s, pasos, t.ahora);
          parche = { pasos: v.pasos, versionPublicada: v.versionPublicada, versiones: v.versiones, borrador: null, nombre: s.borrador?.nombre ?? s.nombre, descripcion: s.borrador?.descripcion ?? s.descripcion };
        }
        const nuevo = t.actualizar('seguimientos', s.id, parche);
        t.emitir('seguimiento.publicado', { seguimientoId: s.id, version: nuevo.versionPublicada });
        if (s.estado === 'borrador') t.emitir('seguimiento.estado-cambiado', { seguimientoId: s.id, estado: 'activo' });
        ctx.auditar({ accion: 'seguimientos.publicar', entidad: 'seguimientos', entidadId: s.id, antes: { version: s.versionPublicada, pasos: s.pasos.length }, despues: { version: nuevo.versionPublicada, pasos: nuevo.pasos.length }, nombre: nuevo.nombre });
        return conBorrador(t, nuevo);
      });
    },

    async cambiarEstado({ id, estado } = {}, ctx) {
      if (!['activo', 'pausado'].includes(estado)) throw ctx.error('VALIDACION', 'El estado debe ser activo o en pausa.');
      return ctx.tx((t) => {
        const s = t.obtener('seguimientos', id);
        if (!s) throw ctx.error('NO_ENCONTRADO', 'Ese seguimiento no existe.');
        if (s.estado === 'borrador') throw ctx.error('REGLA', 'Publica el seguimiento antes de activarlo.');
        if (s.estado === estado) return conBorrador(t, s);
        const nuevo = t.actualizar('seguimientos', s.id, { estado });
        t.emitir('seguimiento.estado-cambiado', { seguimientoId: s.id, estado });
        ctx.auditar({ accion: 'seguimientos.cambiarEstado', entidad: 'seguimientos', entidadId: s.id, antes: { estado: s.estado }, despues: { estado }, nombre: s.nombre });
        return conBorrador(t, nuevo);
      });
    },

    async inscribir({ seguimientoId, clienteId, acuarioId } = {}, ctx) {
      const servicio = ctx.servicios?.seguimientos;
      if (!servicio) throw ctx.error('NO_DISPONIBLE');
      if (!seguimientoId || !clienteId) throw ctx.error('VALIDACION', 'Elige el seguimiento y el cliente.');
      return ctx.tx((t) => {
        const ins = servicio.inscribir(t, { seguimientoId, clienteId, acuarioId: acuarioId ?? null, manual: true });
        const c = t.obtener('clientes', clienteId);
        ctx.auditar({ accion: 'seguimientos.inscribir', entidad: 'inscripciones', entidadId: ins.id, antes: null, despues: { seguimientoId, clienteId }, nombre: c?.nombre ?? null });
        return ins;
      });
    },

    async intervenir({ inscripcionId, accion, motivo } = {}, ctx) {
      const servicio = ctx.servicios?.seguimientos;
      if (!servicio) throw ctx.error('NO_DISPONIBLE');
      if (!['pausar', 'reanudar', 'terminar', 'saltar-paso'].includes(accion)) throw ctx.error('VALIDACION', 'Acción no válida.');
      const texto = typeof motivo === 'string' ? motivo.trim() : '';
      if (accion === 'terminar' && texto.length < 3) throw ctx.error('VALIDACION', 'Escribe el motivo para sacar al cliente del seguimiento.');
      return ctx.tx(async (t) => {
        const ins = t.obtener('inscripciones', inscripcionId);
        if (!ins) throw ctx.error('NO_ENCONTRADO', 'Esa inscripción no existe.');
        let nueva;
        if (accion === 'pausar') {
          if (ins.estado !== 'activa') throw ctx.error('REGLA', ins.estado === 'pausada' ? 'Ya está en pausa.' : 'Esta inscripción ya terminó.');
          nueva = servicio.pausar(t, ins, { por: 'persona', motivo: texto || 'Pausado por el equipo' });
        } else if (accion === 'reanudar') {
          if (ins.estado !== 'pausada') throw ctx.error('REGLA', 'Solo se reanuda una inscripción en pausa.');
          nueva = servicio.reanudar(t, ins);
        } else if (accion === 'terminar') {
          if (!VIVAS.includes(ins.estado)) throw ctx.error('REGLA', 'Esta inscripción ya terminó.');
          nueva = servicio.terminar(t, ins, { estado: 'interrumpida', motivo: texto });
        } else {
          nueva = servicio.saltarPaso(t, ins, texto || null);
        }
        const c = t.obtener('clientes', ins.clienteId);
        ctx.auditar({ accion: `seguimientos.intervenir.${accion}`, entidad: 'inscripciones', entidadId: ins.id, antes: { estado: ins.estado, pasoActual: ins.pasoActual }, despues: { estado: nueva.estado, pasoActual: nueva.pasoActual }, motivo: texto || null, nombre: c?.nombre ?? null });
        return nueva;
      });
    },
  },
});

