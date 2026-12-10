// @ts-check
/**
 * Recurso `resultados` (PV-18): tableros del negocio. Toda cifra sale de `nucleo/indicadores.js` y
 * `nucleo/segmentos.js`; aquí solo se eligen los periodos, se agrupan los datos y se arma lo que la
 * interfaz pinta. Cada cifra trae el enlace a la lista que la explica, y esa lista se construye con el
 * mismo filtro, de modo que la tarjeta y la lista siempre cuadran.
 *
 * Rendimiento: los datos base (compras ordenadas, mensajes por cliente…) se preparan una vez por
 * revisión del almacén; cada respuesta se memoriza por revisión, instante y entrada. Cualquier
 * transacción confirmada (una venta sincronizada, un mensaje entregado) cambia la revisión e invalida.
 *
 * Periodos admitidos: `semana`, `mes` (este mes), `mes-pasado`, `30d`, `90d`, `trimestre`, `12m` o
 * `{desde, hasta}` (personalizado). Comparación: `anterior` o `anio-anterior`.
 */
import { definirRecurso, paginar } from './base.js';
import * as I from '../../nucleo/indicadores.js';
import { redactarResumen } from '../../nucleo/asistente.js';
import { atributosCliente, tercilesMonto, puntajeRFM, segmentoDe, cicloRecompra, cicloDeCategoria } from '../../nucleo/segmentos.js';
import { ocupacion } from '../../nucleo/agenda.js';
import {
  diaCivil, sumarDias, diferenciaDias, inicioDeSemana, finDeMes, sumarMesesAjustado, compararInstantes,
  diferenciaMinutos, instante as instanteDe,
} from '../../nucleo/tiempo.js';
import { formatoPesos, formatoFecha, formatoPorcentaje, formatoNumero, formatoHora, pluralizar } from '../../nucleo/formato.js';
import { NOMBRES_SEGMENTO } from '../../contratos/entidades.js';
import { cartera } from './clientes.js';
import oportunidadesRecurso from './oportunidades.js';
import bonosRecurso from './bonos.js';
import segmentosRecurso from './segmentos.js';
import seguimientosRecurso from './seguimientos.js';
import { resultadosDe } from './ofertas.js';

// ─────────────────────────────────────────────────────────────────────────────
// Periodos
// ─────────────────────────────────────────────────────────────────────────────

export const PERIODOS = {
  semana: 'Esta semana',
  mes: 'Este mes',
  'mes-pasado': 'Mes pasado',
  '30d': 'Últimos 30 días',
  '90d': 'Últimos 90 días',
  trimestre: 'Este trimestre',
  '12m': 'Últimos 12 meses',
};

/**
 * Periodo concreto a partir de la elección de la persona.
 * @param {any} periodo @param {string} ahora @param {(c:any, m?:string)=>any} [error]
 * @returns {{id:string, desde:string, hasta:string, nombre:string}}
 */
export function resolverPeriodo(periodo, ahora, error) {
  const hoy = diaCivil(ahora);
  if (periodo && typeof periodo === 'object') {
    const { desde, hasta } = periodo;
    const valido = /^\d{4}-\d{2}-\d{2}$/;
    if (!valido.test(desde || '') || !valido.test(hasta || '') || desde > hasta) {
      if (error) throw error('VALIDACION', 'Elige una fecha de inicio anterior a la de fin.');
      return resolverPeriodo('mes', ahora);
    }
    const h = hasta > hoy ? hoy : hasta;
    const d = desde > h ? h : desde;
    return { id: 'personalizado', desde: d, hasta: h, nombre: `Del ${formatoFecha(d)} al ${formatoFecha(h)}` };
  }
  const id = typeof periodo === 'string' && periodo in PERIODOS ? periodo : 'mes';
  /** @type {{desde:string, hasta:string}} */
  let p;
  if (id === 'mes-pasado') {
    const desde = sumarMesesAjustado(`${hoy.slice(0, 8)}01`, -1);
    p = { desde, hasta: finDeMes(desde) };
  } else if (id === '30d') p = { desde: sumarDias(hoy, -29), hasta: hoy };
  else if (id === '90d') p = { desde: sumarDias(hoy, -89), hasta: hoy };
  else p = I.periodo(/** @type {any} */ (id), ahora);
  return { id, ...p, nombre: /** @type {any} */ (PERIODOS)[id] };
}

/** @param {{desde:string, hasta:string}} p @param {string} modo */
export function comparacionDe(p, modo) {
  const m = modo === 'anio-anterior' ? 'anio-anterior' : 'anterior';
  const c = I.periodoComparacion(p, m);
  return { ...c, modo: m, nombre: m === 'anio-anterior' ? 'el mismo periodo del año anterior' : 'el periodo anterior' };
}

/** Texto corto de un periodo: «1 – 7 dic. 2026». @param {{desde:string, hasta:string}} p */
export const textoPeriodo = (p) => (p.desde === p.hasta ? formatoFecha(p.desde) : `${formatoFecha(p.desde)} – ${formatoFecha(p.hasta)}`);

/** @param {{desde:string, hasta:string}} p @param {number} dias */
const desplazar = (p, dias) => ({ desde: sumarDias(p.desde, dias), hasta: sumarDias(p.hasta, dias) });
/** @param {string} inst @param {{desde:string, hasta:string}} p */
const dentro = (inst, p) => { const d = diaCivil(inst); return d >= p.desde && d <= p.hasta; };
/** @param {{desde:string, hasta:string}} p */
const diasDe = (p) => diferenciaDias(p.desde, p.hasta) + 1;

// ─────────────────────────────────────────────────────────────────────────────
// Datos base (una vez por revisión del almacén)
// ─────────────────────────────────────────────────────────────────────────────

const esFactura = (/** @type {any} */ c) => (c.tipoDocumento ?? 'factura') === 'factura' && (c.total ?? 0) > 0;
const identificada = (/** @type {any} */ c) => !!c.clienteId && !c.ventaMostrador;
const salio = (/** @type {any} */ m) => m.direccion === 'saliente' && (!!m.enviadoEn || ['enviado', 'entregado', 'leido', 'fallido', 'fallido-definitivo'].includes(m.estado));

/** @type {WeakMap<any, {rev:number, datos:any}>} */
const memoBase = new WeakMap();

/**
 * @param {any} almacen
 */
export function base(almacen) {
  const rev = almacen.revision.peek();
  const previo = memoBase.get(almacen);
  if (previo && previo.rev === rev) return previo.datos;
  const compras = almacen.consultar('compras').slice().sort((a, b) => compararInstantes(a.fecha, b.fecha));
  const mensajes = almacen.consultar('mensajes');
  const salientes = mensajes.filter(salio);
  const entrantes = mensajes.filter((m) => m.direccion === 'entrante');
  const entregados = salientes.filter((m) => m.entregadoEn);
  const bonos = almacen.consultar('bonos');
  const canjeados = bonos.filter((b) => b.estado === 'canjeado');
  /** @type {Map<string, any[]>} */ const entregadosPorCliente = new Map();
  for (const m of entregados) { if (!m.clienteId) continue; const l = entregadosPorCliente.get(m.clienteId) ?? []; l.push(m); entregadosPorCliente.set(m.clienteId, l); }
  /** @type {Map<string, any[]>} */ const canjeadosPorCliente = new Map();
  for (const b of canjeados) { const l = canjeadosPorCliente.get(b.clienteId) ?? []; l.push(b); canjeadosPorCliente.set(b.clienteId, l); }
  /** @type {Map<string, any[]>} */ const comprasPorCliente = new Map();
  for (const c of compras) { if (!c.clienteId) continue; const l = comprasPorCliente.get(c.clienteId) ?? []; l.push(c); comprasPorCliente.set(c.clienteId, l); }
  const productos = almacen.consultar('productos');
  const categorias = almacen.consultar('categorias');
  const clientes = new Map(almacen.consultar('clientes').map((c) => [c.id, c]));
  const usuarios = new Map(almacen.consultar('usuarios').map((u) => [u.id, u]));
  const primeraFecha = (/** @type {string[]} */ l) => l.filter(Boolean).sort()[0] ?? null;
  const reportes = almacen.consultar('reportes');
  const datos = {
    rev, compras, mensajes, salientes, entrantes, entregados, bonos, canjeados, entregadosPorCliente, canjeadosPorCliente, comprasPorCliente,
    productos, categorias, clientes, usuarios,
    productosPorId: new Map(productos.map((p) => [p.id, p])),
    categoriasPorId: new Map(categorias.map((c) => [c.id, c])),
    citas: almacen.consultar('citas'),
    disponibilidad: almacen.consultar('disponibilidad'),
    reportes,
    tareas: almacen.consultar('tareas'),
    ofertas: almacen.consultar('ofertas'),
    inscripciones: almacen.consultar('inscripciones'),
    seguimientos: almacen.consultar('seguimientos'),
    pasos: almacen.consultar('pasosEjecutados'),
    plantillas: new Map(almacen.consultar('plantillas').map((p) => [p.id, p])),
    solicitudes: almacen.consultar('solicitudes'),
    beneficios: almacen.consultar('beneficios'),
    conversaciones: almacen.consultar('conversaciones'),
    sincronizaciones: almacen.consultar('sincronizaciones', { filtro: (s) => s.conectorId === 'ventas' }).sort((a, b) => compararInstantes(a.inicio, b.inicio)),
    conectores: new Map(almacen.consultar('conectores').map((c) => [c.id, c])),
    // Desde cuándo registra el producto cada dato (para decirlo cuando un periodo empieza antes).
    desde: {
      compras: compras[0] ? diaCivil(compras[0].fecha) : null,
      mensajes: primeraFecha(mensajes.map((m) => m.creadoEn)) ? diaCivil(primeraFecha(mensajes.map((m) => m.creadoEn))) : null,
      encuestas: primeraFecha(reportes.map((r) => r.encuesta?.en)) ? diaCivil(primeraFecha(reportes.map((r) => r.encuesta?.en))) : null,
      tareas: primeraFecha(almacen.consultar('tareas').map((t) => t.creadoEn)) ? diaCivil(primeraFecha(almacen.consultar('tareas').map((t) => t.creadoEn))) : null,
    },
  };
  memoBase.set(almacen, { rev, datos });
  return datos;
}

/** Compras del periodo (búsqueda binaria sobre la lista ordenada). @param {any} B @param {{desde:string, hasta:string}} p */
export function comprasEn(B, p) {
  const desde = instanteDe(p.desde);
  const hasta = instanteDe(sumarDias(p.hasta, 1));
  const l = B.compras;
  let lo = 0; let hi = l.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (compararInstantes(l[m].fecha, desde) < 0) lo = m + 1; else hi = m; }
  const salida = [];
  for (let i = lo; i < l.length && compararInstantes(l[i].fecha, hasta) < 0; i++) salida.push(l[i]);
  return salida;
}

/** Compras hasta una fecha incluida (para atributos a una fecha pasada). @param {any} B @param {string} fecha */
function comprasHasta(B, fecha) {
  const hasta = instanteDe(sumarDias(fecha, 1));
  const l = B.compras;
  let lo = 0; let hi = l.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (compararInstantes(l[m].fecha, hasta) < 0) lo = m + 1; else hi = m; }
  return lo;
}

// ─────────────────────────────────────────────────────────────────────────────
// Memoria de respuestas
// ─────────────────────────────────────────────────────────────────────────────

/** @type {WeakMap<any, {rev:number, mapa:Map<string, any>}>} */
const memoRespuestas = new WeakMap();

/**
 * Memoriza `fn()` por revisión del almacén y clave.
 * @template T @param {any} almacen @param {string} clave @param {() => T} fn @returns {T}
 */
function memorizar(almacen, clave, fn) {
  const rev = almacen.revision.peek();
  let m = memoRespuestas.get(almacen);
  if (!m || m.rev !== rev) { m = { rev, mapa: new Map() }; memoRespuestas.set(almacen, m); }
  if (m.mapa.has(clave)) return m.mapa.get(clave);
  const v = fn();
  if (m.mapa.size > 60) m.mapa.delete(m.mapa.keys().next().value);
  m.mapa.set(clave, v);
  return v;
}

// ─────────────────────────────────────────────────────────────────────────────
// Segmentos a una fecha (para la evolución y la comparación semanal)
// ─────────────────────────────────────────────────────────────────────────────

/** @type {Map<string, Map<string, {segmento:string|null, m:number, monto12m:number}>>} */
const memoSegmentos = new Map();

/**
 * Segmento de cada cliente vigente a una fecha, con las reglas del núcleo. La memoria se conserva
 * entre revisiones mientras no cambien las compras hasta esa fecha ni los ajustes.
 * @param {any} almacen @param {any} B @param {string} fecha @param {Record<string, any>} ajustes
 */
export function segmentosAl(almacen, B, fecha, ajustes) {
  const firma = `${fecha}|${comprasHasta(B, fecha)}|${B.clientes.size}|${JSON.stringify([ajustes['segmentos.rfm'], ajustes['segmentos.recienLlegadosDias'], ajustes['segmentos.inactividadDias']])}`;
  const previo = memoSegmentos.get(firma);
  if (previo) return previo;
  const raiz = raices(B);
  const corte = `${fecha}T23:59:59-05:00`;
  /** @type {Map<string, any[]>} */ const porRaiz = new Map();
  for (let i = 0, n = comprasHasta(B, fecha); i < n; i++) {
    const c = B.compras[i];
    if (!identificada(c)) continue;
    const r = raiz.get(c.clienteId) ?? c.clienteId;
    const l = porRaiz.get(r) ?? [];
    l.push(r === c.clienteId ? c : { ...c, clienteId: r });
    porRaiz.set(r, l);
  }
  /** @type {Map<string, any>} */ const atributos = new Map();
  for (const [id, compras] of porRaiz) {
    const cliente = B.clientes.get(id);
    if (!cliente || cliente.fusionadoEn) continue;
    atributos.set(id, atributosCliente(cliente, compras, corte, ajustes));
  }
  const terciles = tercilesMonto([...atributos.values()].map((a) => a.monto12m));
  /** @type {Map<string, {segmento:string|null, m:number, monto12m:number}>} */
  const salida = new Map();
  for (const [id, a] of atributos) {
    const rfm = puntajeRFM(a, ajustes, terciles);
    salida.set(id, { segmento: segmentoDe(a, rfm, ajustes), m: rfm.m, monto12m: a.monto12m });
  }
  if (memoSegmentos.size > 40) memoSegmentos.delete(memoSegmentos.keys().next().value);
  memoSegmentos.set(firma, salida);
  return salida;
}

/** Ficha vigente de cada cliente (sigue las fusiones). @param {any} B @returns {Map<string, string>} */
function raices(B) {
  if (B.raices) return B.raices;
  /** @type {Map<string, string>} */ const m = new Map();
  for (const c of B.clientes.values()) {
    let actual = c; const vistos = new Set();
    while (actual?.fusionadoEn && !vistos.has(actual.id)) { vistos.add(actual.id); actual = B.clientes.get(actual.fusionadoEn) ?? null; }
    m.set(c.id, actual?.id ?? c.id);
  }
  B.raices = m;
  return m;
}

/** @param {Map<string, {segmento:string|null}>} mapa @param {string} segmento */
const contarSegmento = (mapa, segmento) => { let n = 0; for (const v of mapa.values()) if (v.segmento === segmento) n += 1; return n; };


/** @type {WeakMap<any, Map<string, number>>} */
const memoSemanas = new WeakMap();

/**
 * Punto de un minigráfico semanal. Las semanas ya cerradas se memorizan mientras no cambien las
 * compras hasta su cierre ni los ajustes; la semana en curso se calcula siempre.
 * @param {any} almacen @param {any} B @param {string} ind @param {{desde:string, hasta:string}} s
 * @param {string} hoy @param {string} firma @param {() => number} fn
 */
function puntoSemana(almacen, B, ind, s, hoy, firma, fn) {
  if (s.hasta >= hoy) return fn();
  let m = memoSemanas.get(almacen);
  if (!m) { m = new Map(); memoSemanas.set(almacen, m); }
  const clave = `${ind}|${s.desde}|${s.hasta}|${comprasHasta(B, s.hasta)}|${firma}`;
  const previo = m.get(clave);
  if (previo !== undefined) return previo;
  const v = fn();
  if (m.size > 3000) m.clear();
  m.set(clave, v);
  return v;
}

/** Activos a una fecha con el núcleo, pasándole solo las compras de su ventana. @param {any} B @param {string} fecha @param {any} ajustes */
const activosAl = (B, fecha, ajustes) => I.clientesActivos(comprasEn(B, { desde: sumarDias(fecha, -(ajustes['segmentos.inactividadDias']?.activo ?? 90)), hasta: fecha }), fecha, ajustes);
/** Recompra con el núcleo, pasándole solo las compras entre el inicio de la base y el fin de la ventana. */
const recompraDe = (/** @type {any} */ B, /** @type {{desde:string, hasta:string}} */ pBase, /** @type {number} */ d) => I.recompra(comprasEn(B, { desde: pBase.desde, hasta: sumarDias(pBase.hasta, d) }), pBase, d);

// ─────────────────────────────────────────────────────────────────────────────
// Piezas de cálculo con el núcleo
// ─────────────────────────────────────────────────────────────────────────────

/** Ventas asociadas del periodo con el núcleo. @param {any} B @param {{desde:string, hasta:string}} p @param {any} ajustes */
const asociadasEn = (B, p, ajustes) => {
  // Solo los mensajes y bonos de los clientes que compraron en el periodo: mismo resultado, menos trabajo.
  const compras = comprasEn(B, p);
  const ids = new Set();
  for (const c of compras) if (c.clienteId) ids.add(c.clienteId);
  const mensajes = []; const bonos = [];
  for (const id of ids) {
    const m = B.entregadosPorCliente.get(id); if (m) for (const x of m) mensajes.push(x);
    const b = B.canjeadosPorCliente.get(id); if (b) for (const x of b) bonos.push(x);
  }
  return I.ventasAsociadas(compras, mensajes, bonos, p, ajustes);
};

/**
 * Origen de cada compra asociada (la misma regla del núcleo, aplicada compra por compra con solo los
 * mensajes y bonos de ese cliente). La suma cuadra con `ventasAsociadas` del periodo.
 * @param {any} B @param {{desde:string, hasta:string}} p @param {any} ajustes
 */
function comprasAsociadas(B, p, ajustes) {
  const filas = [];
  for (const c of comprasEn(B, p)) {
    if (!identificada(c) || !esFactura(c)) continue;
    const r = I.ventasAsociadas([c], B.entregadosPorCliente.get(c.clienteId) || [], B.canjeadosPorCliente.get(c.clienteId) || [], p, ajustes);
    const origen = Object.keys(r.porOrigen)[0];
    if (origen) filas.push({ compra: c, origen });
  }
  return filas;
}

/** Ventas netas de clientes identificados (base del porcentaje asociado). @param {any} B @param {{desde:string, hasta:string}} p */
const ventasIdentificadas = (B, p) => I.ventasNetas(comprasEn(B, p).filter(identificada), p);

/** Clientes identificados activos a una fecha (ids), con la misma regla que `clientesActivos`. */
function idsActivos(/** @type {any} */ B, /** @type {string} */ fecha, /** @type {any} */ ajustes) {
  const dias = ajustes['segmentos.inactividadDias']?.activo ?? 90;
  const ids = new Set();
  for (const c of comprasEn(B, { desde: sumarDias(fecha, -dias), hasta: fecha })) if (identificada(c) && esFactura(c)) ids.add(c.clienteId);
  return ids;
}

/** Primera factura de cada cliente identificado. @param {any} B */
function primeras(B) {
  /** @type {Map<string, any>} */ const m = new Map();
  for (const c of B.compras) if (identificada(c) && esFactura(c) && !m.has(c.clienteId)) m.set(c.clienteId, c);
  return m;
}

/** Base de la recompra: quién compró en `base` y si volvió en `dias`. @param {any} B @param {{desde:string, hasta:string}} pBase @param {number} dias */
function filasRecompra(B, pBase, dias) {
  const filas = [];
  for (const [clienteId, compras] of B.comprasPorCliente) {
    const fechas = compras.filter((c) => identificada(c) && esFactura(c)).map((c) => diaCivil(c.fecha)).sort();
    const primera = fechas.find((f) => f >= pBase.desde && f <= pBase.hasta);
    if (!primera) continue;
    const vuelta = fechas.find((f) => { const d = diferenciaDias(primera, f); return d > 0 && d <= dias; });
    filas.push({ clienteId, primera, vuelta: vuelta ?? null });
  }
  return filas;
}

/** Tasa de entrega de los últimos 7 días que terminan en `hasta`. @param {any} B @param {string} hasta */
const saludEn = (B, hasta) => I.tasaEntrega(B.salientes, { desde: sumarDias(hasta, -6), hasta });

/** Citas del periodo por su inicio. @param {any} B @param {{desde:string, hasta:string}} p */
const citasEn = (B, p) => B.citas.filter((c) => dentro(c.inicio, p));

/**
 * Embudo de mensajes con el núcleo, agrupado por cliente (o contacto) para no cruzar toda la base.
 * @param {any[]} salientes @param {any} B @param {any} ajustes
 */
export function embudoDe(salientes, B, ajustes) {
  const clave = (/** @type {any} */ m) => m.clienteId ?? `c:${m.contactoId}`;
  /** @type {Map<string, any[]>} */ const grupos = new Map();
  for (const m of salientes) { const k = clave(m); const l = grupos.get(k) ?? []; l.push(m); grupos.set(k, l); }
  /** @type {Map<string, any[]>} */ const entrantes = new Map();
  for (const e of B.entrantes) { const k = clave(e); if (!grupos.has(k)) continue; const l = entrantes.get(k) ?? []; l.push(e); entrantes.set(k, l); }
  const total = { enviados: 0, entregados: 0, leidos: 0, respondidos: 0, compradores: 0 };
  for (const [k, l] of grupos) {
    const compras = k.startsWith('c:') ? [] : (B.comprasPorCliente.get(k) || []);
    const e = I.embudoMensajes([...l, ...(entrantes.get(k) || [])], compras, ajustes);
    for (const c of /** @type {(keyof typeof total)[]} */ (Object.keys(total))) total[c] += e[c];
  }
  return total;
}

/** Semanas (lunes a domingo, la última recortada a `hasta`) que terminan en `hasta`. @param {string} hasta @param {number} n */
function ultimasSemanas(hasta, n) {
  const lunes = inicioDeSemana(hasta);
  return Array.from({ length: n }, (_, i) => {
    const desde = sumarDias(lunes, -7 * (n - 1 - i));
    const fin = sumarDias(desde, 6);
    return { desde, hasta: fin > hasta ? hasta : fin };
  });
}

/** Meses (AAAA-MM) que terminan en el de `hasta`. @param {string} hasta @param {number} n */
function ultimosMeses(hasta, n) {
  return Array.from({ length: n }, (_, i) => sumarMesesAjustado(`${hasta.slice(0, 7)}-01`, -(n - 1 - i)).slice(0, 7));
}
/** @param {string} mes AAAA-MM @param {string} [tope] */
const periodoMes = (mes, tope) => { const d = `${mes}-01`; const h = finDeMes(d); return { desde: d, hasta: tope && h > tope ? tope : h }; };

const NOMBRE_MES = ['ene.', 'feb.', 'mar.', 'abr.', 'may.', 'jun.', 'jul.', 'ago.', 'sep.', 'oct.', 'nov.', 'dic.'];
/** «dic. 2026» @param {string} mes AAAA-MM */
export const textoMes = (mes) => `${NOMBRE_MES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(0, 4)}`;

/**
 * Variación legible. Si el periodo de comparación empieza antes del primer dato registrado, no hay
 * con qué comparar: devuelve la variación vacía con el texto «sin periodo comparable» en vez de un
 * porcentaje engañoso.
 * @param {number} actual @param {number} anterior @param {string} contra @param {boolean} [comparable]
 */
function variacionDe(actual, anterior, contra, comparable = true) {
  if (!comparable) return { absoluta: null, relativa: null, anterior: null, texto: 'sin periodo comparable' };
  const v = I.variacion(actual, anterior);
  return { ...v, anterior, texto: `vs. ${contra}` };
}

/**
 * ¿Hay datos registrados desde el inicio del tramo? (`dato`: compras, mensajes…). Sin fecha de inicio
 * conocida se da por completo.
 * @param {any} B @param {{desde:string}} tramo @param {'compras'|'mensajes'|'encuestas'|'tareas'} [dato]
 */
export function hayDatosDesde(B, tramo, dato = 'compras') {
  const inicio = B.desde?.[dato];
  return !inicio || tramo.desde >= inicio;
}

/** Semana en curso sin terminar (la última de una serie que acaba hoy). @param {{desde:string, hasta:string}} s @param {string} hoy */
const semanaIncompleta = (s, hoy) => s.hasta >= hoy && diferenciaDias(s.desde, s.hasta) < 6;

// ─────────────────────────────────────────────────────────────────────────────
// Resumen del negocio
// ─────────────────────────────────────────────────────────────────────────────

export const ORIGENES = I.ORIGENES_VENTA;

/** Último corte de ventas leído (frescura de los datos comerciales). @param {any} B */
export function ultimoCorte(B) {
  const ok = B.sincronizaciones.filter((s) => s.estado !== 'fallida' && s.estado !== 'en-curso');
  const ultima = ok[ok.length - 1];
  return ultima ? { instante: ultima.fin ?? ultima.inicio, corte: ultima.corte ?? null, texto: `Ventas al corte de ${ultima.corte ? formatoHora(`${diaCivil(ultima.inicio)}T${ultima.corte}:00-05:00`) : formatoHora(ultima.inicio)} del ${formatoFecha(ultima.inicio)}` } : null;
}

/**
 * Las ocho cifras del resumen con su comparación, minigráfico, enlace y explicación.
 * @param {any} ctx @param {any} B @param {ReturnType<typeof resolverPeriodo>} p @param {ReturnType<typeof comparacionDe>} c
 */
function indicadoresResumen(ctx, B, p, c) {
  const ajustes = ctx.ajustes();
  const contra = c.nombre;
  const semanas = ultimasSemanas(p.hasta, 12);
  const qp = consultaPeriodo(p);
  const atribucion = ajustes['ventas.atribucionDias'] ?? 14;
  const hoy = diaCivil(ctx.ahora);
  const firma = JSON.stringify(ajustes);
  /** @param {string} ind @param {(s:{desde:string, hasta:string}) => number} fn */
  // La semana en curso aún no termina: la serie se corta en la última semana completa (no se dibuja una caída).
  const completas = semanaIncompleta(semanas[semanas.length - 1], hoy) ? semanas.slice(0, -1) : semanas;
  const serie = (ind, fn) => completas.map((s) => puntoSemana(ctx.almacen, B, ind, s, hoy, firma, () => fn(s)));
  const okC = hayDatosDesde(B, c);
  const diasActivo = ajustes['segmentos.inactividadDias']?.activo ?? 90;

  // 1 · Ventas netas
  const v = I.ventasNetas(comprasEn(B, p), p);
  const vc = I.ventasNetas(comprasEn(B, c), c);
  const ventas = {
    id: 'ventas', etiqueta: 'Ventas netas', valor: v.total, formato: 'pesos',
    variacion: variacionDe(v.total, vc.total, contra, okC),
    serie: serie('ventas', (s) => I.ventasNetas(comprasEn(B, s), s).total),
    detalle: `${pluralizar(v.facturas, 'factura', 'facturas')} · ticket promedio ${formatoPesos(v.ticketPromedio)}`,
    conteo: v.facturas, enlace: lista('ventas', qp),
    explicacion: 'Suma de las facturas del periodo menos las notas crédito y devoluciones, incluidas las ventas de mostrador. El ticket promedio divide lo facturado entre el número de facturas. Llegan con los cortes del sistema de facturación, no al instante.',
  };

  // 2 · Clientes activos (al cierre del periodo)
  const act = activosAl(B, p.hasta, ajustes);
  const actC = activosAl(B, c.hasta, ajustes);
  const activos = {
    id: 'activos', etiqueta: 'Clientes activos', valor: act, formato: 'numero',
    variacion: variacionDe(act, actC, `el cierre ${contra.replace(/^el /, 'del ')}`, hayDatosDesde(B, { desde: sumarDias(c.hasta, 1 - diasActivo) })),
    serie: serie('activos', (s) => activosAl(B, s.hasta, ajustes)),
    detalle: `Compraron en los ${diasActivo} días hasta el ${formatoFecha(p.hasta)}`,
    conteo: act, enlace: lista('activos', qp),
    explicacion: `Clientes identificados (con documento o teléfono) que tienen al menos una factura en los ${diasActivo} días que terminan al cierre del periodo. Las ventas de mostrador no cuentan porque no se sabe quién compró.`,
  };

  // 3 · Clientes nuevos
  const nu = I.clientesNuevos(B.compras, p, B.productos);
  const nuC = I.clientesNuevos(B.compras, c, B.productos);
  const nuevos = {
    id: 'nuevos', etiqueta: 'Clientes nuevos', valor: nu.total, formato: 'numero',
    variacion: variacionDe(nu.total, nuC.total, contra, okC),
    serie: serie('nuevos', (s) => I.clientesNuevos(B.compras.slice(0, comprasHasta(B, s.hasta)), s, B.productos).total),
    detalle: `${pluralizar(nu.conKit, 'llegó', 'llegaron')} con un kit`,
    conteo: nu.total, enlace: lista('nuevos', qp),
    explicacion: 'Clientes identificados cuya primera factura cae en el periodo. «Con kit» quiere decir que ese mismo día se llevaron un kit de acuario, pecera o bettera y entraron al acompañamiento.',
  };

  // 4 · Recompra a 30/60/90 días (base desplazada para que la ventana esté completa)
  const tasas = [30, 60, 90].map((d) => ({ dias: d, base: desplazar(p, -d), tasa: recompraDe(B, desplazar(p, -d), d) }));
  const tasasC = [30, 60, 90].map((d) => recompraDe(B, desplazar(c, -d), d));
  const base90 = tasas[2].base;
  const filas90 = filasRecompra(B, base90, 90);
  const recompra = {
    id: 'recompra', etiqueta: 'Recompra a 90 días', valor: tasas[2].tasa, formato: 'porcentaje',
    variacion: hayDatosDesde(B, desplazar(c, -90)) ? { ...variacionDe(tasas[2].tasa, tasasC[2], contra), relativa: tasasC[2] ? (tasas[2].tasa - tasasC[2]) / tasasC[2] : null } : variacionDe(0, 0, contra, false),
    serie: serie('recompra', (s) => recompraDe(B, desplazar(s, -90), 90)),
    tasas: tasas.map((t) => ({ dias: t.dias, tasa: t.tasa, enlace: lista('recompra', { ...qp, dias: t.dias }) })),
    detalle: `30 días: ${formatoPorcentaje(tasas[0].tasa)} · 60 días: ${formatoPorcentaje(tasas[1].tasa)}`,
    conteo: filas90.length, enlace: lista('recompra', { ...qp, dias: 90 }),
    explicacion: `De los clientes que compraron entre el ${formatoFecha(base90.desde)} y el ${formatoFecha(base90.hasta)} (90 días antes del periodo, para que todos hayan tenido 90 días completos), qué parte volvió a comprar dentro de los 90 días siguientes a su primera compra. Lo mismo a 30 y 60 días con su propia base.`,
  };

  // 5 · Ventas asociadas a la postventa
  const as = asociadasEn(B, p, ajustes);
  const asC = asociadasEn(B, c, ajustes);
  const ident = ventasIdentificadas(B, p).total;
  const asociadas = {
    id: 'asociadas', etiqueta: 'Ventas asociadas a la postventa', valor: as.total, formato: 'pesos',
    variacion: variacionDe(as.total, asC.total, contra, okC && hayDatosDesde(B, c, 'mensajes')),
    serie: serie('asociadas', (s) => asociadasEn(B, s, ajustes).total),
    detalle: `${formatoPorcentaje(ident ? as.total / ident : 0)} de las ventas a clientes identificados · ${pluralizar(as.compras, 'compra', 'compras')}`,
    porOrigen: Object.entries(ORIGENES).map(([k, n]) => ({ origen: k, nombre: n, valor: as.porOrigen[k] ?? 0, enlace: lista('asociadas', { ...qp, origen: k }) })),
    conteo: as.compras, enlace: lista('asociadas', qp),
    explicacion: `Compras de clientes que usaron un bono, o que compraron en los ${atribucion} días siguientes a recibir un mensaje de un seguimiento, una oferta o un servicio. Decimos «asociadas» y no «generadas»: es posible que el cliente hubiera comprado de todos modos. Cada compra cuenta una sola vez, por el último contacto.`,
  };

  // 6 · Clientes en riesgo (segmento «En riesgo» de Clientes, hoy; comparación con la semana anterior)
  const { filas } = cartera(ctx.almacen, ctx.ahora, ajustes);
  let riesgoHoy = 0; let valorEnJuego = 0;
  for (const f of filas.values()) if (f.segmento === 'en-riesgo') { riesgoHoy += 1; valorEnJuego += Math.max(0, f.atributos.monto12m); }
  const riesgoSemana = contarSegmento(segmentosAl(ctx.almacen, B, sumarDias(hoy, -7), ajustes), 'en-riesgo');
  const serieRiesgo = semanas.slice(0, -1).map((s) => contarSegmento(segmentosAl(ctx.almacen, B, s.hasta, ajustes), 'en-riesgo'));
  const riesgo = {
    id: 'riesgo', etiqueta: 'Clientes en riesgo', valor: riesgoHoy, formato: 'numero', favorable: 'bajar', tono: 'aviso',
    variacion: variacionDe(riesgoHoy, riesgoSemana, 'hace una semana'),
    serie: [...serieRiesgo, riesgoHoy],
    detalle: `${formatoPesos(valorEnJuego)} compraron en 12 meses`,
    conteo: riesgoHoy, enlace: '/clientes?segmento=en-riesgo', alModulo: true,
    explicacion: 'Clientes que compraban con frecuencia (tres compras o más) y ahora llevan entre dos y tres meses sin volver. Es la cifra de hoy, sin importar el periodo elegido, y abre la misma lista que el segmento «En riesgo» de Clientes. El valor en juego es lo que compraron en los últimos 12 meses.',
  };

  // 7 · Servicios realizados y ocupación
  const citasP = citasEn(B, p);
  const realizadas = citasP.filter((x) => x.estado === 'realizada').length;
  const programadas = citasP.filter((x) => x.estado !== 'cancelada').length;
  const realizadasC = citasEn(B, c).filter((x) => x.estado === 'realizada').length;
  const ocup = ocupacion(B.disponibilidad, B.citas, p.desde, p.hasta);
  const servicios = {
    id: 'servicios', etiqueta: 'Servicios realizados', valor: realizadas, formato: 'numero',
    variacion: variacionDe(realizadas, realizadasC, contra, okC),
    serie: serie('servicios', (s) => citasEn(B, s).filter((x) => x.estado === 'realizada').length),
    ocupacion: ocup,
    detalle: `de ${pluralizar(programadas, 'agendada', 'agendadas')} · ocupación ${formatoPorcentaje(ocup)}`,
    conteo: realizadas, enlace: lista('servicios', qp),
    explicacion: 'Visitas del periodo que el técnico cerró como realizadas, frente a las agendadas (sin contar las canceladas). La ocupación divide las horas reservadas entre las horas disponibles que el equipo técnico marcó en su disponibilidad.',
  };

  // 8 · Salud de las automatizaciones (últimos 7 días + último corte de ventas)
  const tasa7 = saludEn(B, hoy);
  const tasa7C = saludEn(B, sumarDias(hoy, -7));
  const minimo = (ajustes['alertas.entregas']?.minimoPct ?? 90) / 100;
  const ultima = B.sincronizaciones[B.sincronizaciones.length - 1];
  const corteFallido = ultima?.estado === 'fallida';
  const fallidos7 = B.salientes.filter((m) => (m.estado === 'fallido' || m.estado === 'fallido-definitivo') && dentro(m.enviadoEn ?? m.creadoEn, { desde: sumarDias(hoy, -6), hasta: hoy })).length;
  const enOrden = tasa7 >= minimo && !corteFallido;
  const salud = {
    id: 'salud', etiqueta: 'Mensajes entregados (7 días)', valor: tasa7, formato: 'porcentaje', tono: enOrden ? 'normal' : 'aviso',
    variacion: { ...variacionDe(tasa7, tasa7C, 'los 7 días anteriores'), relativa: tasa7C ? (tasa7 - tasa7C) / tasa7C : null },
    serie: serie('salud', (s) => saludEn(B, s.hasta)),
    estado: enOrden ? 'Todo en orden' : corteFallido ? 'El último corte de ventas falló' : 'Se entregan menos mensajes de lo normal',
    detalle: `${enOrden ? 'Todo en orden' : corteFallido ? 'El último corte de ventas falló' : 'Entregas por debajo de lo normal'} · ${pluralizar(fallidos7, 'mensaje fallido', 'mensajes fallidos')}`,
    conteo: fallidos7, enlace: lista('fallidos', {}),
    explicacion: `Mensajes entregados sobre los que salieron en los últimos 7 días, contando los fallidos. Debajo del ${formatoPorcentaje(minimo)} o si el último corte de ventas no llegó, la tarjeta se pone en aviso. «Leído» depende de que el cliente tenga activas las confirmaciones de lectura, así que es un mínimo.`,
  };

  return [ventas, activos, nuevos, recompra, asociadas, riesgo, servicios, salud];
}

/** Consulta del hash que lleva el periodo a las listas. @param {ReturnType<typeof resolverPeriodo>} p */
export function consultaPeriodo(p) {
  return p.id === 'personalizado' ? { periodo: 'personalizado', desde: p.desde, hasta: p.hasta } : { periodo: p.id };
}

/** Enlace a una lista de resultados (panel). @param {string} indicador @param {Record<string, any>} q */
export function lista(indicador, q = {}) {
  const params = new URLSearchParams(Object.entries({ lista: indicador, ...q }).filter(([, v]) => v != null && v !== '').map(([k, v]) => [k, String(v)]));
  return `/resultados?${params.toString()}`;
}

/**
 * Gráfico principal: ventas netas del periodo (por día o por semana) con la parte asociada y la
 * serie de comparación alineada.
 * @param {any} B @param {ReturnType<typeof resolverPeriodo>} p @param {ReturnType<typeof comparacionDe>} c @param {any} ajustes
 */
function graficoVentas(B, p, c, ajustes) {
  const porDia = diasDe(p) <= 45;
  /** @type {{desde:string, hasta:string}[]} */
  const tramos = [];
  // Por día, los días aún sin ventas registradas al final del periodo (hoy antes del primer corte) no se
  // dibujan como una caída a cero.
  const ultimaVenta = B.compras.length ? diaCivil(B.compras[B.compras.length - 1].fecha) : p.desde;
  const finDias = ultimaVenta < p.hasta && ultimaVenta >= p.desde ? ultimaVenta : p.hasta;
  if (porDia) for (let d = p.desde; d <= finDias; d = sumarDias(d, 1)) tramos.push({ desde: d, hasta: d });
  else {
    for (let s = inicioDeSemana(p.desde); s <= p.hasta; s = sumarDias(s, 7)) tramos.push({ desde: s < p.desde ? p.desde : s, hasta: sumarDias(s, 6) > p.hasta ? p.hasta : sumarDias(s, 6) });
    // La semana en curso aún no termina: el gráfico se corta en la última semana completa.
    const ultimo = tramos[tramos.length - 1];
    if (tramos.length > 1 && ultimo.hasta >= ultimaVenta && diferenciaDias(inicioDeSemana(ultimo.desde), ultimo.hasta) < 6) tramos.pop();
  }
  const offset = diferenciaDias(p.desde, c.desde);
  const puntos = tramos.map((t) => {
    const tc = desplazar(t, offset);
    return {
      x: porDia ? t.desde : inicioDeSemana(t.desde) < p.desde ? t.desde : inicioDeSemana(t.desde),
      ventas: I.ventasNetas(comprasEn(B, t), t).total,
      asociadas: asociadasEn(B, t, ajustes).total,
      comparacion: c.desde >= (B.desde.compras ?? '0000') || tc.desde >= (B.desde.compras ?? '0000') ? I.ventasNetas(comprasEn(B, tc), tc).total : null,
    };
  });
  return { granularidad: porDia ? 'dia' : 'semana', puntos };
}

/**
 * Alertas y anomalías con reglas fijas, ordenadas por gravedad.
 * @param {any} ctx @param {any} B
 */
function alertasDe(ctx, B) {
  const ajustes = ctx.ajustes();
  const ahora = ctx.ahora;
  const hoy = diaCivil(ahora);
  /** @type {any[]} */
  const alertas = [];

  // Corte de ventas faltante o conexión de ventas caída.
  const ventas = B.conectores.get('ventas');
  const espera = ajustes['ventas.alertaCorteFaltanteMin'] ?? 45;
  for (const h of ajustes['ventas.cortes'] ?? ['13:30', '18:30']) {
    const momento = `${hoy}T${h}:00-05:00`;
    if (diferenciaMinutos(momento, ahora) < espera) continue;
    const llego = B.sincronizaciones.some((s) => s.corte === h && diaCivil(s.inicio) === hoy && s.estado !== 'fallida');
    if (!llego) {
      alertas.push({
        id: `corte-${h}`, tono: 'peligro', icono: 'file-x', orden: 1,
        titulo: `No ha llegado el corte de ventas de las ${formatoHora(momento)}`,
        detalle: `Pasaron ${formatoNumero(diferenciaMinutos(momento, ahora))} minutos. Las cifras de ventas de hoy están incompletas hasta que llegue.`,
        enlace: '/conexiones/ventas', accion: { etiqueta: 'Revisar la conexión', enlace: '/conexiones/ventas' },
      });
    }
  }
  if (ventas && ventas.estado !== 'conectado') {
    alertas.push({
      id: 'ventas-desconectada', tono: 'peligro', icono: 'plug-zap', orden: 1,
      titulo: 'La lectura de ventas no está conectada',
      detalle: 'Mientras tanto no entran facturas nuevas ni se inscriben clientes en sus seguimientos.',
      enlace: '/conexiones/ventas', accion: { etiqueta: 'Ver la conexión', enlace: '/conexiones/ventas' },
    });
  }

  // Caída de entregas en 24 horas o plantilla que falla seguido.
  const regla = ajustes['alertas.entregas'] ?? { minimoPct: 90, fallosSeguidosPlantilla: 3 };
  const desde24 = new Date(Date.parse(ahora) - 24 * 3600e3);
  const ultimas24 = B.salientes.filter((m) => m.enviadoEn && Date.parse(m.enviadoEn) >= desde24.getTime());
  if (ultimas24.length >= 10) {
    const entregados = ultimas24.filter((m) => m.entregadoEn).length;
    const pendientes = ultimas24.filter((m) => m.estado === 'enviado').length;
    const tasa = entregados / Math.max(1, ultimas24.length - pendientes);
    if (ultimas24.length - pendientes >= 10 && tasa < regla.minimoPct / 100) {
      alertas.push({
        id: 'entregas', tono: 'peligro', icono: 'message-square', orden: 2,
        titulo: `Solo se entregó el ${formatoPorcentaje(tasa)} de los mensajes en 24 horas`,
        detalle: `Lo normal es más del ${formatoPorcentaje(regla.minimoPct / 100)}. Revisa los fallidos y su causa.`,
        cifra: ultimas24.length - pendientes - entregados, enlace: lista('fallidos', {}), accion: { etiqueta: 'Ver los fallidos', enlace: lista('fallidos', {}) },
      });
    }
  }
  /** @type {Map<string, any[]>} */ const porPlantilla = new Map();
  for (const m of B.salientes) { if (!m.plantillaId || !m.enviadoEn) continue; const l = porPlantilla.get(m.plantillaId) ?? []; l.push(m); porPlantilla.set(m.plantillaId, l); }
  for (const [pid, l] of porPlantilla) {
    l.sort((a, b) => compararInstantes(a.enviadoEn, b.enviadoEn));
    const ult = l.slice(-regla.fallosSeguidosPlantilla);
    if (ult.length === regla.fallosSeguidosPlantilla && ult.every((m) => m.estado === 'fallido' || m.estado === 'fallido-definitivo') && diferenciaDias(ult[ult.length - 1].enviadoEn, hoy) <= 7) {
      const nombre = B.plantillas.get(pid)?.nombre ?? 'una plantilla';
      alertas.push({
        id: `plantilla-${pid}`, tono: 'peligro', icono: 'file-x', orden: 2,
        titulo: `La plantilla «${nombre}» falló ${regla.fallosSeguidosPlantilla} veces seguidas`,
        detalle: 'Puede estar pausada o rechazada por WhatsApp. Mientras tanto, sus envíos no llegan.',
        enlace: '/ajustes/plantillas', accion: { etiqueta: 'Revisar plantillas', enlace: '/ajustes/plantillas' },
      });
    }
  }

  // Ventas fuera de lo normal (semana pasada completa frente a las 8 anteriores).
  const anomalia = ajustes['alertas.anomalia'] ?? { desviaciones: 2, semanas: 8 };
  const lunes = inicioDeSemana(hoy);
  const serie = I.seriesSemanales(B.compras, { desde: sumarDias(lunes, -7 * (anomalia.semanas + 1)), hasta: sumarDias(lunes, -1) });
  if (I.esAnomalia(serie.map((s) => s.total), ajustes)) {
    const ultimo = serie[serie.length - 1];
    const previos = serie.slice(-anomalia.semanas - 1, -1);
    const media = previos.reduce((s, x) => s + x.total, 0) / previos.length;
    const rel = media ? (ultimo.total - media) / media : 0;
    alertas.push({
      id: 'anomalia-ventas', tono: rel < 0 ? 'aviso' : 'info', icono: rel < 0 ? 'trending-down' : 'trending-up', orden: 3,
      titulo: `Las ventas de la semana pasada ${rel < 0 ? 'cayeron' : 'subieron'} ${formatoPorcentaje(Math.abs(rel))} frente a su promedio`,
      detalle: `${formatoPesos(ultimo.total)} contra un promedio de ${formatoPesos(Math.round(media))} en las ${anomalia.semanas} semanas anteriores. Se sale de lo normal para esta tienda.`,
      enlace: lista('ventas', { periodo: 'personalizado', desde: ultimo.semana, hasta: sumarDias(ultimo.semana, 6) }),
      accion: { etiqueta: 'Ver las facturas', enlace: lista('ventas', { periodo: 'personalizado', desde: ultimo.semana, hasta: sumarDias(ultimo.semana, 6) }) },
    });
  }

  // Técnicos sobrecargados o con mucho espacio esta semana.
  const semana = { desde: lunes, hasta: sumarDias(lunes, 6) };
  const ocupa = I.ocupacionPorTecnico(B.disponibilidad, B.citas, semana);
  // Lo habitual de cada técnico: su ocupación en las semanas anteriores (las mismas que la anomalía).
  const previas = Array.from({ length: anomalia.semanas }, (_, k) => I.ocupacionPorTecnico(B.disponibilidad, B.citas, { desde: sumarDias(lunes, -7 * (k + 1)), hasta: sumarDias(lunes, -7 * (k + 1) + 6) }));
  for (const [tid, o] of Object.entries(ocupa)) {
    const nombre = B.usuarios.get(tid)?.nombre ?? 'Un técnico';
    if (o > 0.9) {
      alertas.push({
        id: `tecnico-${tid}`, tono: 'aviso', icono: 'calendar-x', orden: 3,
        titulo: `${nombre} tiene la semana al ${formatoPorcentaje(o)}`,
        detalle: 'Por encima del 90 % no queda margen para urgencias ni traslados largos. Conviene pasar alguna visita a otra persona.',
        enlace: '/servicios/agenda', accion: { etiqueta: 'Abrir la agenda', enlace: '/servicios/agenda' },
      });
    } else if (I.semanaHolgada(o, previas.map((p) => p[tid]).filter((x) => x !== undefined))) {
      const esperando = ctx.almacen.consultar('espera', { filtro: (/** @type {any} */ e) => e.estado === 'esperando' }).length;
      alertas.push({
        id: `tecnico-${tid}`, tono: 'info', icono: 'calendar-plus', orden: 4,
        titulo: `${nombre} tiene la semana libre en un ${formatoPorcentaje(1 - o)}`,
        detalle: esperando ? `Hay ${pluralizar(esperando, 'cliente', 'clientes')} en lista de espera que podrían tomar esos cupos.` : 'Es un buen momento para invitar a quienes tienen el mantenimiento incluido sin usar.',
        enlace: esperando ? '/servicios/espera' : '/servicios/agenda', accion: { etiqueta: esperando ? 'Ver la lista de espera' : 'Abrir la agenda', enlace: esperando ? '/servicios/espera' : '/servicios/agenda' },
      });
    }
  }

  // Ofertas recientes con respuesta muy por debajo de las demás.
  const enviadas = B.ofertas.filter((o) => o.estado === 'finalizada' && (o.metricas?.entregados ?? 0) >= 10);
  const lecturas = enviadas.map((o) => o.metricas.leidos / o.metricas.entregados);
  const mediaLectura = lecturas.length ? lecturas.reduce((s, x) => s + x, 0) / lecturas.length : 0;
  for (const o of enviadas) {
    const cuando = o.programadaPara ?? o.actualizadoEn;
    if (diferenciaDias(cuando, hoy) > 30) continue;
    const lect = o.metricas.leidos / o.metricas.entregados;
    if (mediaLectura && lect < mediaLectura * 0.6) {
      alertas.push({
        id: `oferta-${o.id}`, tono: 'aviso', icono: 'megaphone', orden: 3,
        titulo: `«${o.nombre}» se leyó poco: ${formatoPorcentaje(lect)}`,
        detalle: `Las ofertas suelen leerse un ${formatoPorcentaje(mediaLectura)}. Revisa el texto, el horario o el segmento antes de repetirla.`,
        enlace: `/ofertas/${o.id}`, accion: { etiqueta: 'Ver la oferta', enlace: `/ofertas/${o.id}` },
      });
    }
  }
  return alertas.sort((a, b) => a.orden - b.orden);
}

/**
 * Oportunidades de la semana: cifras tomadas de las mismas consultas que abren sus listas.
 * @param {any} ctx @param {any} B
 */
async function oportunidadesSemana(ctx, B) {
  const ajustes = ctx.ajustes();
  /** @type {any[]} */
  const lista_ = [];
  try {
    const rep = await oportunidadesRecurso.consultas.listar({ filtro: { estado: 'por-atender', semana: true }, porPagina: 1 }, ctx);
    lista_.push({
      id: 'recompras', icono: 'repeat', titulo: 'Deberían recomprar esta semana', cifra: rep.total, formato: 'numero',
      detalle: 'Su ciclo de alimento, acondicionador o material filtrante se cumple en estos días.',
      enlace: '/ofertas/oportunidades?semana=1', accion: { etiqueta: 'Preparar recordatorios', enlace: '/ofertas/oportunidades?semana=1' },
    });
  } catch { /* sin permiso o sin datos: la oportunidad no aparece */ }
  try {
    const bon = await bonosRecurso.consultas.listar({ filtro: { estado: 'vigente', motivo: 'cumpleanos' }, porPagina: 1 }, ctx);
    const diasAviso = Number(ctx.ajuste('cumpleanos.recordatorioAntesDeVencer')) || 5;
    const pronto = await bonosRecurso.consultas.listar({ filtro: { estado: 'vigente', motivo: 'cumpleanos', venceEnDias: diasAviso }, porPagina: 1 }, ctx);
    const { filas } = cartera(ctx.almacen, ctx.ahora, ajustes);
    const mes = Number(diaCivil(ctx.ahora).slice(5, 7));
    let cumplen = 0;
    for (const f of filas.values()) if (f.cliente.cumpleanos?.mes === mes) cumplen += 1;
    lista_.push({
      id: 'cumpleanos', icono: 'cake', titulo: 'Cumplen años este mes', cifra: cumplen, formato: 'numero',
      detalle: `${pluralizar(bon.total, 'bono de cumpleaños vigente', 'bonos de cumpleaños vigentes')} por canjear en mostrador${pronto.total ? `; ${pronto.total} ${pronto.total === 1 ? 'vence' : 'vencen'} en los próximos ${diasAviso} días` : ''}.`,
      enlace: '/clientes?vista=cumplen', accion: { etiqueta: 'Ver los bonos', enlace: '/ofertas/bonos?motivo=cumpleanos&estado=vigente' },
    });
  } catch { /* idem */ }
  const valiosos = filasValiososEnRiesgo(ctx);
  const enJuego = valiosos.reduce((s, f) => s + Math.max(0, f.atributos.monto12m), 0);
  const segRiesgo = ctx.almacen.consultar('segmentos', { filtro: (/** @type {any} */ s) => s.predefinido && s.regla?.valor === 'en-riesgo' })[0];
  lista_.push({
    id: 'valiosos', icono: 'star', titulo: 'Clientes valiosos en riesgo', cifra: valiosos.length, formato: 'numero', tono: valiosos.length ? 'aviso' : 'normal',
    detalle: `Del tercio que más compra y llevan tiempo sin volver: ${formatoPesos(enJuego)} en 12 meses.`,
    enlace: lista('valiosos', {}), accion: segRiesgo ? { etiqueta: 'Crear oferta para este grupo', enlace: `/ofertas/nueva?segmento=${segRiesgo.id}` } : null,
  });
  const incl = filasIncluidosSinAgendar(B, ctx.ahora, ajustes);
  if (incl.length) {
    lista_.push({
      id: 'incluidos', icono: 'wrench', titulo: 'Mantenimientos incluidos sin agendar', cifra: incl.length, formato: 'numero',
      detalle: `Kits comprados hace más de ${ajustes['alertas.incluidoSinAgendarDias'] ?? 21} días cuya visita incluida sigue sin reservar, hayan pedido cita o no. No es la misma cifra que «Solicitudes por agendar» de Servicios, que cuenta pedidos de visita de cualquier servicio.`,
      enlace: lista('incluidos', {}), accion: { etiqueta: 'Ver quiénes son', enlace: lista('incluidos', {}) },
    });
  }
  return lista_;
}

/** Segmento «En riesgo» con monto de 12 meses en el tercio alto. @param {any} ctx */
function filasValiososEnRiesgo(ctx) {
  const { filas } = cartera(ctx.almacen, ctx.ahora, ctx.ajustes());
  return [...filas.values()].filter((f) => f.segmento === 'en-riesgo' && f.rfm?.m === 3).sort((a, b) => b.atributos.monto12m - a.atributos.monto12m);
}

/** Beneficios disponibles creados hace más de `alertas.incluidoSinAgendarDias`. @param {any} B @param {string} ahora @param {any} ajustes */
function filasIncluidosSinAgendar(B, ahora, ajustes) {
  const dias = ajustes['alertas.incluidoSinAgendarDias'] ?? 21;
  return B.beneficios.filter((b) => b.estado === 'disponible' && diferenciaDias(b.creadoEn, ahora) > dias && compararInstantes(ahora, b.validoHasta) <= 0)
    .sort((a, b) => compararInstantes(a.validoHasta, b.validoHasta));
}

/** Avisos de honestidad sobre el periodo. @param {any} B @param {any} p @param {any} c */
function avisosDatos(B, p, c) {
  const avisos = [];
  if (B.desde.compras && c.desde < B.desde.compras) avisos.push(`La comparación está incompleta: el historial de ventas empieza el ${formatoFecha(B.desde.compras)}.`);
  if (B.desde.compras && p.desde < B.desde.compras) avisos.push(`El periodo empieza antes del primer dato de ventas (${formatoFecha(B.desde.compras)}).`);
  return avisos;
}

/** Resumen completo (memorizado). @param {any} ctx @param {any} entrada */
export function calcularResumen(ctx, entrada = {}) {
  const p = resolverPeriodo(entrada.periodo, ctx.ahora, ctx.error);
  const c = comparacionDe(p, entrada.comparacion);
  return memorizar(ctx.almacen, `resumen|${ctx.ahora}|${p.desde}|${p.hasta}|${p.id}|${c.modo}`, () => {
    const B = base(ctx.almacen);
    const ajustes = ctx.ajustes();
    const indicadores = indicadoresResumen(ctx, B, p, c);
    const { filas } = cartera(ctx.almacen, ctx.ahora, ajustes);
    const mesAtras = segmentosAl(ctx.almacen, B, sumarDias(diaCivil(ctx.ahora), -30), ajustes);
    const clientesPorSegmento = Object.entries(NOMBRES_SEGMENTO).map(([id, nombre]) => {
      let n = 0;
      for (const f of filas.values()) if (f.segmento === id) n += 1;
      return { id, nombre, valor: n, anterior: contarSegmento(mesAtras, id), enlace: `/clientes?segmento=${id}` };
    });
    const asociadas = indicadores.find((x) => x.id === 'asociadas');
    return {
      periodo: { ...p, texto: textoPeriodo(p) },
      comparacion: { ...c, texto: textoPeriodo(c) },
      indicadores,
      ventasPorSemana: graficoVentas(B, p, c, ajustes),
      asociadasPorOrigen: asociadas?.porOrigen ?? [],
      clientesPorSegmento,
      alertas: alertasDe(ctx, B),
      corte: ultimoCorte(B),
      avisos: avisosDatos(B, p, c),
      atribucionDias: ajustes['ventas.atribucionDias'] ?? 14,
    };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Tableros por área
// ─────────────────────────────────────────────────────────────────────────────

export const AREAS = {
  clientes: { permiso: 'resultados.clientes', titulo: 'Clientes' },
  seguimientos: { permiso: 'resultados.postventa', titulo: 'Seguimientos' },
  mensajes: { permiso: 'resultados.postventa', titulo: 'Mensajes' },
  ofertas: { permiso: 'resultados.postventa', titulo: 'Ofertas y bonos' },
  servicios: { permiso: 'resultados.servicios', titulo: 'Servicios' },
  equipo: { permiso: 'resultados.resumen', titulo: 'Equipo' },
};

/** @param {any} ctx @param {any} B @param {any} p @param {any} c */
async function areaClientes(ctx, B, p, c) {
  const ajustes = ctx.ajustes();
  const qp = consultaPeriodo(p);
  const hoy = diaCivil(ctx.ahora);
  const { filas } = cartera(ctx.almacen, ctx.ahora, ajustes);
  // Segmentos: tamaño hoy y evolución de 12 meses (fin de cada mes).
  const meses = ultimosMeses(hoy, 12);
  const cortes = meses.map((m) => (m === hoy.slice(0, 7) ? hoy : finDeMes(`${m}-01`)));
  const instantaneas = cortes.map((f) => (f === hoy ? null : segmentosAl(ctx.almacen, B, f, ajustes)));
  const segmentos = Object.entries(NOMBRES_SEGMENTO).map(([id, nombre]) => {
    let n = 0; let valor = 0;
    for (const f of filas.values()) if (f.segmento === id) { n += 1; valor += Math.max(0, f.atributos.monto12m); }
    return { id, nombre, valor: n, valor12m: valor, enlace: `/clientes?segmento=${id}`, evolucion: instantaneas.map((s, i) => (s ? contarSegmento(s, id) : n)) };
  });
  const evolucion = { categorias: meses.map(textoMes), series: segmentos.map((s) => ({ nombre: s.nombre, valores: s.evolucion })) };

  // Cohortes por mes de primera compra (12 más recientes con mes completo de entrada).
  // Un mes que aún no termina (o no ha llegado) queda vacío: no se pinta como retención baja.
  const mesActual = hoy.slice(0, 7);
  const todas = I.cohortes(B.compras, 12).filter((co) => co.mes < mesActual).slice(-12);
  const cohortes = todas.map((co) => ({
    mes: co.mes, etiqueta: textoMes(co.mes), tamano: co.clientes,
    retencion: co.retencion.map((r, i) => (sumarMesesAjustado(`${co.mes}-01`, i + 1).slice(0, 7) >= mesActual ? null : r)),
  }));
  const mes1 = cohortes.map((co) => co.retencion[0]).filter((r) => r != null);
  const retencionMes1 = mes1.length ? mes1.reduce((s, r) => s + r, 0) / mes1.length : 0;

  // Valor del cliente: 12 meses por segmento y por cohorte a 6 y 12 meses.
  const prim = primeras(B);
  const valorCohorte = cohortes.map((co) => {
    const ids = [...prim.entries()].filter(([, f]) => diaCivil(f.fecha).slice(0, 7) === co.mes).map(([id]) => id);
    /** @param {number} meses */
    const promedio = (meses) => {
      const limite = sumarMesesAjustado(`${co.mes}-01`, meses);
      if (limite > hoy) return null;
      let total = 0;
      for (const id of ids) for (const x of B.comprasPorCliente.get(id) || []) if (diaCivil(x.fecha) < limite) total += esFactura(x) ? x.total : (x.tipoDocumento === 'nota-credito' || x.tipoDocumento === 'devolucion') ? -Math.abs(x.total) : 0;
      return ids.length ? Math.round(total / ids.length) : null;
    };
    return { mes: co.mes, etiqueta: co.etiqueta, clientes: ids.length, a6: promedio(6), a12: promedio(12) };
  });
  const montos = [...filas.values()].map((f) => f.atributos.monto12m).filter((m) => m > 0);
  const valorPromedio = montos.length ? Math.round(montos.reduce((s, m) => s + m, 0) / montos.length) : 0;

  // Ciclo de recompra por categoría consumible: mediana observada frente al ciclo configurado.
  const ciclos = B.categorias.filter((cat) => cat.consumible).map((cat) => {
    /** @type {number[]} */ const intervalos = [];
    let personales = 0;
    for (const f of filas.values()) {
      const e = f.atributos.porCategoria?.[cat.id];
      if (!e || e.fechas.length < 2) continue;
      const ciclo = cicloRecompra(e.fechas, null, ajustes);
      if (ciclo) { intervalos.push(ciclo.dias); personales += 1; }
    }
    intervalos.sort((a, b) => a - b);
    const mediana = intervalos.length ? intervalos[Math.floor(intervalos.length / 2)] : null;
    return { id: cat.id, nombre: cat.nombre, configurado: cicloDeCategoria(cat.id, { clave: cat.nombre.toLowerCase(), cicloDias: cat.cicloDias }, ajustes), observado: mediana, clientes: personales };
  });

  // Calidad de datos: facturas identificadas frente a mostrador, por mes.
  const mesesCalidad = ultimosMeses(hoy, 12);
  const calidad = mesesCalidad.map((m) => {
    const pm = periodoMes(m, hoy);
    const fact = comprasEn(B, pm).filter(esFactura);
    const idn = fact.filter(identificada).length;
    return { mes: m, etiqueta: textoMes(m), identificadas: idn, mostrador: fact.length - idn };
  });
  const factP = comprasEn(B, p).filter(esFactura);
  const idnP = factP.filter(identificada).length;
  const sinDocumento = [...filas.values()].filter((f) => !f.cliente.documento).length;
  const revisionAbierta = ctx.almacen.consultar('revision', { filtro: (/** @type {any} */ r) => r.estado === 'abierto' }).length;

  return {
    indicadores: [
      { id: 'cartera', etiqueta: 'Clientes con compras', valor: [...filas.values()].filter((f) => f.atributos.frecuenciaTotal > 0).length, formato: 'numero', enlace: '/clientes', explicacion: 'Fichas con al menos una factura identificada en todo el historial. La cartera de Clientes cuenta además los prospectos, que aún no compran.' },
      { id: 'activos', etiqueta: 'Clientes activos', valor: I.clientesActivos(B.compras, p.hasta, ajustes), formato: 'numero', enlace: lista('activos', qp), explicacion: 'Con alguna compra en los últimos días configurados como «activo», al cierre del periodo.' },
      { id: 'retencion', etiqueta: 'Vuelven el mes siguiente', valor: retencionMes1, formato: 'porcentaje', explicacion: 'Promedio de las cohortes: qué parte de quienes compraron por primera vez en un mes volvió a comprar el mes siguiente.' },
      { id: 'valor', etiqueta: 'Valor promedio en 12 meses', valor: valorPromedio, formato: 'pesos', explicacion: 'Lo que compró en promedio un cliente con compras en los últimos 12 meses, descontando notas crédito. No es un pronóstico.' },
      { id: 'identificadas', etiqueta: 'Facturas con cliente', valor: factP.length ? idnP / factP.length : 0, formato: 'porcentaje', explicacion: 'Facturas del periodo con comprador identificado. Las de «consumidor final» no se pueden atribuir a nadie, así que no entran en recompra, segmentos ni seguimientos.' },
    ],
    graficos: { segmentos, evolucion, cohortes, valorCohorte, ciclos, calidad },
    tablas: { calidadResumen: [{ etiqueta: 'Fichas sin documento', valor: sinDocumento, enlace: '/clientes?sinDocumento=1' }, { etiqueta: 'Casos por revisar', valor: revisionAbierta, enlace: '/clientes/revisar' }] },
    notas: [
      B.desde.compras ? `Las cohortes usan el historial disponible desde ${textoMes(B.desde.compras.slice(0, 7))}; con más historia importada se completarán.` : null,
      'Sin costos de compra no se calculan margen ni rentabilidad.',
    ].filter(Boolean),
  };
}

/** @param {any} ctx @param {any} B @param {any} p @param {any} c */
async function areaSeguimientos(ctx, B, p, c) {
  const ajustes = ctx.ajustes();
  const qp = consultaPeriodo(p);
  const insPorId = new Map(B.inscripciones.map((/** @type {any} */ i) => [i.id, i]));
  const segPorId = new Map(B.seguimientos.map((/** @type {any} */ s) => [s.id, s]));
  const salP = B.salientes.filter((/** @type {any} */ m) => m.origen === 'seguimiento' && dentro(m.enviadoEn ?? m.creadoEn, p));
  /** @type {Map<string, any[]>} */ const porSeg = new Map();
  for (const m of salP) {
    const ins = insPorId.get(m.origenId);
    const sid = ins?.seguimientoId ?? 'otro';
    const l = porSeg.get(sid) ?? []; l.push(m); porSeg.set(sid, l);
  }
  const as = asociadasEn(B, p, ajustes);
  const asC = asociadasEn(B, c, ajustes);
  const filasAsoc = comprasAsociadas(B, p, ajustes).filter((f) => f.origen === 'seguimiento');
  /** @type {Map<string, number>} */ const ventasPorSeg = new Map();
  for (const f of filasAsoc) {
    const m = (B.entregadosPorCliente.get(f.compra.clienteId) || []).filter((x) => x.origen === 'seguimiento' && compararInstantes(x.entregadoEn, f.compra.fecha) <= 0).sort((a, b) => compararInstantes(b.entregadoEn, a.entregadoEn))[0];
    const sid = insPorId.get(m?.origenId)?.seguimientoId ?? 'otro';
    ventasPorSeg.set(sid, (ventasPorSeg.get(sid) ?? 0) + f.compra.total);
  }
  const porSeguimiento = B.seguimientos.map((/** @type {any} */ s) => {
    const e = embudoDe(porSeg.get(s.id) || [], B, ajustes);
    const altas = B.inscripciones.filter((/** @type {any} */ i) => i.seguimientoId === s.id && dentro(i.iniciadaEn, p)).length;
    const activos = B.inscripciones.filter((/** @type {any} */ i) => i.seguimientoId === s.id && (i.estado === 'activa' || i.estado === 'pausada')).length;
    return { id: s.id, nombre: s.nombre, estado: s.estado, altas, activos, ...e, ventasAsociadas: ventasPorSeg.get(s.id) ?? 0, enlace: `/seguimientos/${s.id}` };
  }).filter((/** @type {any} */ s) => s.enviados || s.altas || s.activos);

  // Por paso del seguimiento principal (el de más envíos): lo que corrió, lo que salió, lo bloqueado.
  const principal = [...porSeguimiento].sort((a, b) => b.enviados - a.enviados)[0];
  const pasosSeg = principal ? segPorId.get(principal.id)?.pasos ?? [] : [];
  const pasosP = B.pasos.filter((/** @type {any} */ x) => dentro(x.ejecutadoEn ?? x.programadoPara, p) && insPorId.get(x.inscripcionId)?.seguimientoId === principal?.id);
  const porPaso = pasosSeg.filter((/** @type {any} */ x) => x.tipo === 'enviar').map((/** @type {any} */ paso) => {
    const l = pasosP.filter((/** @type {any} */ x) => x.pasoId === paso.id);
    const mensajes = l.map((/** @type {any} */ x) => x.mensajeId).filter(Boolean).map((/** @type {string} */ id) => ctx.almacen.obtener('mensajes', id)).filter(Boolean);
    const e = embudoDe(mensajes.filter(salio), B, ajustes);
    return { id: paso.id, nombre: paso.titulo, corridos: l.length, bloqueados: l.filter((/** @type {any} */ x) => x.resultado === 'omitido' || x.resultado === 'fallido').length, ...e };
  });
  const total = embudoDe(salP, B, ajustes);
  let bloqueadosSemana = null;
  try { bloqueadosSemana = (await seguimientosRecurso.consultas.actividad({ id: 'todos', filtro: { categoria: 'bloqueado', dia: 'semana' }, porPagina: 1 }, ctx)).total; } catch { /* sin permiso */ }
  const respuestas = total.enviados ? total.respondidos / total.entregados : 0;
  return {
    indicadores: [
      { id: 'enviados', etiqueta: 'Mensajes de seguimiento', valor: total.enviados, formato: 'numero', enlace: lista('mensajes', { ...qp, origen: 'seguimiento' }), explicacion: 'Mensajes automáticos de los seguimientos que salieron en el periodo.' },
      { id: 'respuesta', etiqueta: 'Respondieron', valor: total.entregados ? total.respondidos / total.entregados : 0, formato: 'porcentaje', explicacion: 'Mensajes entregados a los que el cliente contestó dentro de la ventana de 24 horas.' },
      { id: 'recompra', etiqueta: 'Ventas asociadas', valor: as.porOrigen.seguimiento ?? 0, formato: 'pesos', variacion: variacionDe(as.porOrigen.seguimiento ?? 0, asC.porOrigen.seguimiento ?? 0, c.nombre, hayDatosDesde(B, c, 'mensajes')), enlace: lista('asociadas', { ...qp, origen: 'seguimiento' }), explicacion: `Compras en los ${ajustes['ventas.atribucionDias'] ?? 14} días siguientes a un mensaje de seguimiento entregado (último contacto).` },
      { id: 'bloqueados', etiqueta: 'Pasos bloqueados (7 días)', valor: bloqueadosSemana, formato: 'numero', enlace: '/seguimientos?vista=actividad&categoria=bloqueado&periodo=semana', alModulo: true, explicacion: 'Pasos que no salieron por una regla: sin autorización, número sin WhatsApp, tope de publicidad o fuera de horario. Abre la actividad de Seguimientos con ese filtro.' },
    ],
    graficos: { porSeguimiento, porPaso, principal: principal ? { id: principal.id, nombre: principal.nombre } : null, embudo: total },
    tablas: {},
    notas: [respuestas ? null : null, '«Leído» es un mínimo: depende de que el cliente tenga activas las confirmaciones de lectura.'].filter(Boolean),
  };
}

/** @param {any} ctx @param {any} B @param {any} p @param {any} c */
async function areaMensajes(ctx, B, p, c) {
  const ajustes = ctx.ajustes();
  const qp = consultaPeriodo(p);
  const salP = B.salientes.filter((/** @type {any} */ m) => dentro(m.enviadoEn ?? m.creadoEn, p));
  const salC = B.salientes.filter((/** @type {any} */ m) => dentro(m.enviadoEn ?? m.creadoEn, c));
  const CANALES = { whatsapp: 'WhatsApp', instagram: 'Instagram', messenger: 'Messenger' };
  const porCanal = Object.entries(CANALES).map(([id, nombre]) => ({ id, nombre, ...embudoDe(salP.filter((/** @type {any} */ m) => m.canal === id), B, ajustes), enlace: lista('mensajes', { ...qp, canal: id }) })).filter((x) => x.enviados);
  const CATEGORIAS = { marketing: 'Publicidad', utilidad: 'Utilidad', servicio: 'Atención al cliente' };
  const porCategoria = Object.entries(CATEGORIAS).map(([id, nombre]) => ({ id, nombre, ...embudoDe(salP.filter((/** @type {any} */ m) => m.categoriaCobro === id), B, ajustes), enlace: lista('mensajes', { ...qp, categoria: id }) })).filter((x) => x.enviados);
  const ORIGENES_M = { seguimiento: 'Seguimientos', oferta: 'Ofertas', servicio: 'Servicios', manual: 'Escritos por el equipo', sistema: 'Avisos del sistema', asistente: 'Asistente' };
  const porOrigen = Object.entries(ORIGENES_M).map(([id, nombre]) => ({ id, nombre, valor: salP.filter((/** @type {any} */ m) => m.origen === id).length, enlace: lista('mensajes', { ...qp, origen: id }) })).filter((x) => x.valor);
  const tarifas = ajustes['whatsapp.tarifas'] ?? {};
  const costo = salP.reduce((s, /** @type {any} */ m) => s + (m.costoEstimado ?? 0), 0);
  const costoC = salC.reduce((s, /** @type {any} */ m) => s + (m.costoEstimado ?? 0), 0);
  const costoPorCategoria = Object.entries(CATEGORIAS).map(([id, nombre]) => ({ etiqueta: nombre, valor: salP.filter((/** @type {any} */ m) => m.categoriaCobro === id).reduce((s, /** @type {any} */ m) => s + (m.costoEstimado ?? 0), 0) }));
  const total = embudoDe(salP, B, ajustes);
  const totalC = embudoDe(salC, B, ajustes);
  const fallidos = salP.filter((/** @type {any} */ m) => m.estado === 'fallido' || m.estado === 'fallido-definitivo');
  /** @type {Record<string, number>} */ const causas = {};
  for (const m of fallidos) causas[m.codigoError ?? 'sin-causa'] = (causas[m.codigoError ?? 'sin-causa'] ?? 0) + 1;
  const CAUSAS = { 'numero-sin-whatsapp': 'El número no tiene WhatsApp', 'limite-publicidad-usuario': 'WhatsApp limitó la publicidad a ese usuario', 'proveedor-no-disponible': 'El proveedor no respondió', 'sin-causa': 'Sin causa informada' };
  // Bloqueos por regla: pasos de seguimiento que no salieron, por motivo.
  const pasosP = B.pasos.filter((/** @type {any} */ x) => (x.resultado === 'omitido' || x.resultado === 'fallido') && dentro(x.ejecutadoEn ?? x.programadoPara, p));
  /** @type {Record<string, number>} */ const bloqueos = {};
  for (const x of pasosP) bloqueos[x.motivo ?? 'Sin motivo'] = (bloqueos[x.motivo ?? 'Sin motivo'] ?? 0) + 1;
  const atia = B.conectores.get('atia');
  const salud = I.tasaEntrega(B.salientes, { desde: sumarDias(diaCivil(ctx.ahora), -6), hasta: diaCivil(ctx.ahora) });
  // Envíos por semana (12 semanas hasta el cierre del periodo).
  const semanas = ultimasSemanas(p.hasta, 12);
  const porSemana = semanas.map((s) => {
    const l = B.salientes.filter((/** @type {any} */ m) => dentro(m.enviadoEn ?? m.creadoEn, s));
    return { x: s.desde, enviados: l.length, entregados: l.filter((/** @type {any} */ m) => m.entregadoEn).length, leidos: l.filter((/** @type {any} */ m) => m.leidoEn || m.estado === 'leido').length };
  });
  return {
    indicadores: [
      { id: 'enviados', etiqueta: 'Mensajes enviados', valor: total.enviados, formato: 'numero', variacion: variacionDe(total.enviados, totalC.enviados, c.nombre, hayDatosDesde(B, c, 'mensajes')), enlace: lista('mensajes', qp), explicacion: 'Mensajes que salieron hacia el cliente por cualquier canal, incluidos los que después fallaron.' },
      { id: 'entrega', etiqueta: 'Entregados', valor: total.enviados ? total.entregados / total.enviados : 0, formato: 'porcentaje', explicacion: 'Entregados sobre enviados, según el acuse del proveedor.' },
      { id: 'lectura', etiqueta: 'Leídos (mínimo)', valor: total.entregados ? total.leidos / total.entregados : 0, formato: 'porcentaje', explicacion: 'Leídos sobre entregados. Es un mínimo: quien desactivó las confirmaciones de lectura cuenta como no leído.' },
      { id: 'costo', etiqueta: 'Costo estimado', valor: costo, formato: 'pesos', favorable: 'bajar', variacion: variacionDe(costo, costoC, c.nombre, hayDatosDesde(B, c, 'mensajes')), explicacion: `Suma de las tarifas de referencia configuradas (publicidad ${formatoPesos(tarifas.marketing ?? 0)}, utilidad ${formatoPesos(tarifas.utilidad ?? 0)}, atención ${formatoPesos(tarifas.servicio ?? 0)} por mensaje). No es la factura del proveedor.` },
      { id: 'fallidos', etiqueta: 'Fallidos', valor: fallidos.length, formato: 'numero', favorable: 'bajar', enlace: lista('mensajes', { ...qp, estado: 'fallido' }), explicacion: 'Mensajes que el proveedor no pudo entregar, con su causa.' },
    ],
    graficos: {
      embudo: total, porCanal, porCategoria, porOrigen, costoPorCategoria, porSemana,
      causas: Object.entries(causas).map(([k, n]) => ({ etiqueta: /** @type {any} */ (CAUSAS)[k] ?? k, valor: n })),
      bloqueos: Object.entries(bloqueos).map(([k, n]) => ({ etiqueta: k.replace(/\.$/, ''), valor: n, enlace: '/seguimientos?vista=actividad&categoria=bloqueado&periodo=semana' })),
      conexion: { nombre: atia?.nombre ?? 'WhatsApp', estado: atia?.estado ?? 'desconocido', entrega7d: salud, enCola: atia?.metricas?.enCola ?? 0, latencia: atia?.metricas?.latenciaMediaMs ?? null, enlace: '/conexiones/atia' },
    },
    tablas: {},
    notas: ['«Leído» depende de las confirmaciones de lectura del cliente: se muestra como mínimo observado.', 'Los costos usan tarifas de referencia editables en Ajustes; la tarifa real depende del proveedor.'],
  };
}

/** @param {any} ctx @param {any} B @param {any} p @param {any} c */
async function areaOfertas(ctx, B, p, c) {
  const hoy = diaCivil(ctx.ahora);
  const ofertas = B.ofertas.filter((/** @type {any} */ o) => o.estado === 'finalizada' || o.estado === 'enviando')
    .filter((/** @type {any} */ o) => dentro(o.programadaPara ?? o.actualizadoEn, p) || (p.id !== 'personalizado' && diasDe(p) < 90 && diferenciaDias(o.programadaPara ?? o.actualizadoEn, hoy) <= 120))
    .sort((a, b) => compararInstantes(b.programadaPara ?? b.actualizadoEn, a.programadaPara ?? a.actualizadoEn));
  // Las mismas métricas en vivo que muestra el detalle de la oferta (no las guardadas al enviarla).
  const ajustesOfertas = ctx.ajustes();
  const resultados = ofertas.map((/** @type {any} */ o) => {
    const metricas = resultadosDe(ctx.almacen, o, ajustesOfertas, ctx.ahora).metricas;
    return {
      id: o.id, nombre: o.nombre, fecha: o.programadaPara ?? o.actualizadoEn, ...metricas, costo: o.costoEstimado ?? 0,
      retorno: o.costoEstimado ? (metricas.ventasAsociadas ?? 0) / o.costoEstimado : null, enlace: `/ofertas/${o.id}`,
    };
  });
  const bonosP = B.bonos.filter((/** @type {any} */ b) => dentro(b.emitidoEn, p));
  const canjeP = B.bonos.filter((/** @type {any} */ b) => b.estado === 'canjeado' && b.canjeadoEn && dentro(b.canjeadoEn, p));
  const vencP = B.bonos.filter((/** @type {any} */ b) => b.estado === 'vencido' && dentro(b.validoHasta, p));
  const meses = ultimosMeses(p.hasta, 12);
  const bonosPorMes = {
    categorias: meses.map(textoMes),
    series: [
      { nombre: 'Emitidos', valores: meses.map((m) => B.bonos.filter((/** @type {any} */ b) => b.emitidoEn.slice(0, 7) === m).length) },
      { nombre: 'Canjeados', valores: meses.map((m) => B.bonos.filter((/** @type {any} */ b) => b.canjeadoEn?.slice(0, 7) === m).length) },
      { nombre: 'Vencidos', valores: meses.map((m) => B.bonos.filter((/** @type {any} */ b) => b.estado === 'vencido' && b.validoHasta.slice(0, 7) === m).length) },
    ],
  };
  const MOTIVOS = { cumpleanos: 'Cumpleaños', oferta: 'Oferta', servicio: 'Servicio o cortesía' };
  const porMotivo = Object.entries(MOTIVOS).map(([id, nombre]) => {
    const em = bonosP.filter((/** @type {any} */ b) => b.motivo === id).length;
    const cj = canjeP.filter((/** @type {any} */ b) => b.motivo === id).length;
    return { id, nombre, emitidos: em, canjeados: cj, tasa: em ? cj / em : null, enlace: `/ofertas/bonos?motivo=${id}&estado=todos` };
  }).filter((x) => x.emitidos || x.canjeados);
  const ventasConBono = canjeP.reduce((s, /** @type {any} */ b) => s + (b.compraId ? ctx.almacen.obtener('compras', b.compraId)?.total ?? 0 : 0), 0);
  // Las cifras del periodo cuentan solo las ofertas enviadas dentro de él; la tabla puede mostrar
  // también las de los últimos meses para tener con qué comparar.
  const delPeriodo = resultados.filter((r) => dentro(r.fecha, p));
  const costoTotal = delPeriodo.reduce((s, /** @type {any} */ r) => s + r.costo, 0);
  const ventasTotal = delPeriodo.reduce((s, /** @type {any} */ r) => s + (r.ventasAsociadas ?? 0), 0);
  const conGrupoControl = ofertas.filter((/** @type {any} */ o) => o.grupoControlPct > 0).length;
  return {
    indicadores: [
      { id: 'ofertas', etiqueta: 'Ofertas enviadas', valor: delPeriodo.length, formato: 'numero', enlace: '/ofertas?estado=finalizada', alModulo: true, explicacion: 'Ofertas enviadas en el periodo. La tabla de abajo muestra también las de los últimos meses para tener con qué comparar.' },
      { id: 'ventas', etiqueta: 'Ventas asociadas a ofertas', valor: ventasTotal, formato: 'pesos', explicacion: 'Suma de lo que compraron los destinatarios de las ofertas enviadas en el periodo, dentro de la ventana de atribución de cada una. Asociadas, no generadas.' },
      { id: 'costo', etiqueta: 'Costo estimado de envío', valor: costoTotal, formato: 'pesos', favorable: 'bajar', explicacion: 'Mensajes de publicidad de las ofertas enviadas en el periodo, por la tarifa de referencia configurada.' },
      { id: 'canjes', etiqueta: 'Bonos canjeados', valor: canjeP.length, formato: 'numero', enlace: '/ofertas/bonos?estado=canjeado', alModulo: true, explicacion: 'Bonos usados en mostrador en el periodo.' },
      { id: 'ventasBono', etiqueta: 'Ventas con bono', valor: ventasConBono, formato: 'pesos', explicacion: 'Total de las facturas en las que se canjeó un bono en el periodo.' },
    ],
    graficos: { resultados, bonosPorMes, porMotivo, emitidos: bonosP.length, canjeados: canjeP.length, vencidos: vencP.length },
    tablas: {},
    notas: [conGrupoControl ? null : 'Ninguna oferta del periodo usó grupo de control: no hay forma de saber cuánto se habría vendido sin el mensaje. Activarlo en la próxima oferta da la única medida honesta del efecto.'].filter(Boolean),
  };
}

/** @param {any} ctx @param {any} B @param {any} p @param {any} c */
async function areaServicios(ctx, B, p, c) {
  const qp = consultaPeriodo(p);
  const semanas = ultimasSemanas(p.hasta, Math.max(8, Math.min(26, Math.ceil(diasDe(p) / 7))));
  const visitasPorSemana = {
    categorias: semanas.map((s) => formatoFecha(s.desde)),
    series: [
      { nombre: 'Realizadas', valores: semanas.map((s) => citasEn(B, s).filter((x) => x.estado === 'realizada').length) },
      { nombre: 'Fallidas', valores: semanas.map((s) => citasEn(B, s).filter((x) => x.estado === 'fallida').length) },
    ],
  };
  const tecnicos = [...B.usuarios.values()].filter((u) => u.rol === 'tecnico');
  const ocupa = I.ocupacionPorTecnico(B.disponibilidad, B.citas, p);
  const porTecnico = tecnicos.map((u) => ({
    id: u.id, nombre: u.nombre, ocupacion: ocupa[u.id] ?? 0,
    visitas: citasEn(B, p).filter((x) => x.tecnicoId === u.id && x.estado === 'realizada').length,
  }));
  const citasP = citasEn(B, p);
  const fallidas = citasP.filter((x) => x.estado === 'fallida');
  // Invitación → reserva: solicitudes nacidas de un seguimiento en el periodo.
  const invitaciones = B.solicitudes.filter((/** @type {any} */ s) => s.origen === 'seguimiento' && dentro(s.creadoEn, p));
  const reservadas = invitaciones.filter((/** @type {any} */ s) => !!s.citaId || s.etapa === 'agendada');
  // Repetición: visitas realizadas cuyo cliente tuvo otra antes del doble de la frecuencia recomendada.
  const realizadasTodas = B.citas.filter((/** @type {any} */ x) => x.estado === 'realizada').sort((a, b) => compararInstantes(a.inicio, b.inicio));
  const reportePorCita = new Map(B.reportes.map((/** @type {any} */ r) => [r.citaId, r]));
  let baseRep = 0; let repitieron = 0;
  for (const x of realizadasTodas) {
    if (!dentro(x.inicio, desplazar(p, -90))) continue;
    const frecuencia = reportePorCita.get(x.id)?.frecuenciaRecomendadaDias ?? 45;
    baseRep += 1;
    if (realizadasTodas.some((y) => y.clienteId === x.clienteId && compararInstantes(y.inicio, x.inicio) > 0 && diferenciaDias(x.inicio, y.inicio) <= frecuencia * 2)) repitieron += 1;
  }
  // Satisfacción: encuesta de una pregunta tras el reporte.
  const encuestas = B.reportes.filter((/** @type {any} */ r) => r.encuesta?.respuesta && dentro(r.encuesta.en, p));
  const RESPUESTAS = { excelente: 'Excelente', bien: 'Bien', mejorable: 'Mejorable' };
  const satisfaccion = Object.entries(RESPUESTAS).map(([id, nombre]) => ({ id, nombre, valor: encuestas.filter((/** @type {any} */ r) => r.encuesta.respuesta === id).length }));
  const enviadosRep = B.reportes.filter((/** @type {any} */ r) => (r.estado === 'enviado' || r.estado === 'entregado') && dentro(r.salidaEn, p)).length;
  // Ingresos por servicio: valor de las visitas pagadas realizadas en el periodo.
  const tipos = new Map(ctx.almacen.consultar('tiposServicio').map((/** @type {any} */ t) => [t.id, t]));
  const ingresosPorTipo = [...tipos.values()].map((t) => ({ etiqueta: t.nombre, valor: citasP.filter((x) => x.estado === 'realizada' && x.tipoServicioId === t.id && x.financiacion !== 'incluida').reduce((s, x) => s + (x.valor ?? 0), 0) }));
  const incluidas = citasP.filter((x) => x.estado === 'realizada' && x.financiacion === 'incluida').length;
  const realizadasP = citasP.filter((x) => x.estado === 'realizada').length;
  const realizadasC = citasEn(B, c).filter((x) => x.estado === 'realizada').length;
  const excelente = encuestas.length ? encuestas.filter((/** @type {any} */ r) => r.encuesta.respuesta === 'excelente').length / encuestas.length : null;
  return {
    indicadores: [
      { id: 'realizadas', etiqueta: 'Visitas realizadas', valor: realizadasP, formato: 'numero', variacion: variacionDe(realizadasP, realizadasC, c.nombre, hayDatosDesde(B, c, 'compras')), enlace: lista('servicios', qp), explicacion: 'Visitas que el técnico cerró como realizadas en el periodo.' },
      { id: 'fallidas', etiqueta: 'Visitas fallidas', valor: fallidas.length, formato: 'numero', favorable: 'bajar', enlace: lista('servicios', { ...qp, estado: 'fallida' }), explicacion: 'El técnico llegó y no pudo hacer la visita (nadie en casa, acceso, cliente canceló en la puerta).' },
      { id: 'conversion', etiqueta: 'Invitación → reserva', valor: invitaciones.length ? reservadas.length / invitaciones.length : null, formato: 'porcentaje', explicacion: 'De las invitaciones a reservar que mandaron los seguimientos en el periodo, cuántas terminaron en una visita agendada.' },
      { id: 'repeticion', etiqueta: 'Repiten visita', valor: baseRep ? repitieron / baseRep : null, formato: 'porcentaje', explicacion: 'De las visitas realizadas tres meses antes del periodo, cuántos clientes tuvieron otra antes de que pasara el doble de la frecuencia que recomendó el técnico.' },
      { id: 'satisfaccion', etiqueta: 'Calificaron «Excelente»', valor: excelente, formato: 'porcentaje', sinDatos: 'Aún no hay respuestas', explicacion: 'Encuesta de una pregunta que llega con el reporte de la visita. Solo cuenta a quienes respondieron.' },
    ],
    graficos: { visitasPorSemana, porTecnico, satisfaccion, encuestas: encuestas.length, reportesEnviados: enviadosRep, ingresosPorTipo, incluidas, invitaciones: invitaciones.length, reservadas: reservadas.length },
    tablas: {},
    notas: [
      encuestas.length < 30 ? `Con ${pluralizar(encuestas.length, 'respuesta', 'respuestas')} la satisfacción es orientativa: se vuelve confiable desde unas 30.` : null,
      B.desde.encuestas && p.desde < B.desde.encuestas ? `La encuesta de satisfacción se registra desde el ${formatoFecha(B.desde.encuestas)}.` : null,
      'Los ingresos son el valor de las visitas pagadas; las incluidas por la compra de un kit no suman.',
    ].filter(Boolean),
  };
}

/** @param {any} ctx @param {any} B @param {any} p @param {any} c */
async function areaEquipo(ctx, B, p, c) {
  const personas = [...B.usuarios.values()].filter((u) => u.activo !== false).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const tareasP = B.tareas.filter((/** @type {any} */ t) => dentro(t.actualizadoEn, p) && (t.estado === 'hecha' || t.estado === 'descartada'));
  // Tiempo de primera respuesta: entrante → primera saliente escrita por una persona en la conversación.
  /** @type {Map<string, any[]>} */ const porConv = new Map();
  for (const m of B.mensajes) { if (!m.conversacionId || !dentro(m.creadoEn, p)) continue; const l = porConv.get(m.conversacionId) ?? []; l.push(m); porConv.set(m.conversacionId, l); }
  /** @type {Map<string, number[]>} */ const tiempos = new Map();
  for (const l of porConv.values()) {
    l.sort((a, b) => compararInstantes(a.creadoEn, b.creadoEn));
    let pendiente = null;
    for (const m of l) {
      if (m.direccion === 'entrante') { pendiente ??= m; continue; }
      if (pendiente && m.direccion === 'saliente' && m.autorId) {
        const t = tiempos.get(m.autorId) ?? []; t.push(diferenciaMinutos(pendiente.creadoEn, m.creadoEn)); tiempos.set(m.autorId, t);
        pendiente = null;
      }
    }
  }
  const mediana = (/** @type {number[]} */ l) => { if (!l?.length) return null; const s = [...l].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
  const ahora = ctx.ahora;
  const filas = personas.map((u) => {
    const mias = tareasP.filter((/** @type {any} */ t) => t.asignadaA === u.id);
    const abiertas = B.tareas.filter((/** @type {any} */ t) => t.asignadaA === u.id && (t.estado === 'abierta' || t.estado === 'en-curso'));
    return {
      id: u.id, nombre: u.nombre, rol: u.rol,
      atendidas: mias.filter((/** @type {any} */ t) => t.estado === 'hecha').length,
      abiertas: abiertas.length,
      vencidas: abiertas.filter((/** @type {any} */ t) => t.venceEn && compararInstantes(t.venceEn, ahora) < 0).length,
      respuestas: tiempos.get(u.id)?.length ?? 0,
      medianaRespuestaMin: mediana(tiempos.get(u.id) ?? []),
    };
  }).filter((f) => f.atendidas || f.abiertas || f.respuestas);
  const sinAsignar = B.tareas.filter((/** @type {any} */ t) => !t.asignadaA && (t.estado === 'abierta' || t.estado === 'en-curso'));
  const todas = [...tiempos.values()].flat();
  const reportesMismoDia = B.reportes.filter((/** @type {any} */ r) => dentro(r.salidaEn, p) && (r.estado === 'enviado' || r.estado === 'entregado')).length;
  return {
    indicadores: [
      { id: 'atendidas', etiqueta: 'Tareas atendidas', valor: tareasP.filter((/** @type {any} */ t) => t.estado === 'hecha').length, formato: 'numero', explicacion: 'Tareas internas marcadas como hechas en el periodo, de todo el equipo.' },
      { id: 'respuesta', etiqueta: 'Primera respuesta (mediana)', valor: mediana(todas), formato: 'numero', unidad: 'min', favorable: 'bajar', explicacion: 'Minutos entre el primer mensaje del cliente y la primera respuesta escrita por una persona del equipo, en la mitad de los casos o menos.' },
      { id: 'sinAsignar', etiqueta: 'Tareas sin asignar', valor: sinAsignar.length, formato: 'numero', favorable: 'bajar', enlace: '/hoy', alModulo: true, explicacion: 'Tareas abiertas en la cola compartida que nadie ha tomado.' },
      { id: 'reportes', etiqueta: 'Reportes enviados', valor: reportesMismoDia, formato: 'numero', explicacion: 'Reportes de visita que llegaron al cliente en el periodo.' },
    ],
    graficos: { porPersona: filas },
    tablas: {},
    notas: ['Sirve para repartir la carga, no para comparar personas: se ordena por nombre y no se publica fuera de Administración.', B.desde.tareas && p.desde < B.desde.tareas ? `Las tareas se registran desde el ${formatoFecha(B.desde.tareas)}.` : null].filter(Boolean),
  };
}

const CONSTRUCTORES = { clientes: areaClientes, seguimientos: areaSeguimientos, mensajes: areaMensajes, ofertas: areaOfertas, servicios: areaServicios, equipo: areaEquipo };

// ─────────────────────────────────────────────────────────────────────────────
// Listas (cada cifra abre la suya)
// ─────────────────────────────────────────────────────────────────────────────

const COL = {
  cliente: { clave: 'cliente', titulo: 'Cliente' },
  fecha: { clave: 'fecha', titulo: 'Fecha', formato: 'fecha' },
  total: { clave: 'total', titulo: 'Total', formato: 'pesos', alinear: 'der' },
};
/** @param {any} B @param {string|null} id */
const nombreCliente = (B, id) => (id ? B.clientes.get(id)?.nombre ?? 'Cliente sin ficha' : 'Venta de mostrador');

/**
 * @param {any} ctx @param {any} entrada
 * @returns {Promise<{titulo:string, filtros:string[], columnas:any[], filas:any[], resumen?:string, nota?:string}>}
 */
async function construirLista(ctx, entrada) {
  const indicador = entrada.indicador;
  const f = entrada.filtro || {};
  const periodoEntrada = entrada.periodo === 'personalizado' || (f.desde && f.hasta) ? { desde: f.desde ?? entrada.desde, hasta: f.hasta ?? entrada.hasta } : entrada.periodo;
  const p = resolverPeriodo(periodoEntrada, ctx.ahora);
  const B = base(ctx.almacen);
  const ajustes = ctx.ajustes();
  const tp = `${p.nombre === PERIODOS.mes || p.id !== 'personalizado' ? p.nombre : p.nombre} (${textoPeriodo(p)})`;
  switch (indicador) {
    case 'ventas': {
      const docs = comprasEn(B, p);
      const facturas = docs.filter(esFactura);
      const v = I.ventasNetas(docs, p);
      const ajustesDocs = docs.filter((x) => x.tipoDocumento === 'nota-credito' || x.tipoDocumento === 'devolucion');
      const aj = ajustesDocs.reduce((s, x) => s + Math.abs(x.total), 0);
      return {
        titulo: 'Facturas del periodo', filtros: [tp, 'Facturas con valor positivo'],
        columnas: [{ clave: 'documento', titulo: 'Factura' }, COL.fecha, COL.cliente, { clave: 'vendedor', titulo: 'Vendedor' }, COL.total],
        filas: facturas.slice().reverse().map((x) => ({ id: x.id, documento: x.documento?.canonico ?? x.id, fecha: x.fecha, cliente: nombreCliente(B, x.ventaMostrador ? null : x.clienteId), vendedor: x.vendedor ?? '—', total: x.total, enlace: x.clienteId && !x.ventaMostrador ? `/clientes/${x.clienteId}/compras` : null })),
        resumen: `${pluralizar(facturas.length, 'factura', 'facturas')} por ${formatoPesos(v.total + aj)}${aj ? `, menos ${formatoPesos(aj)} en ${pluralizar(ajustesDocs.length, 'nota crédito o devolución', 'notas crédito y devoluciones')}` : ''} = ${formatoPesos(v.total)} netos.`,
      };
    }
    case 'activos': {
      const ids = idsActivos(B, p.hasta, ajustes);
      const dias = ajustes['segmentos.inactividadDias']?.activo ?? 90;
      const filas = [...ids].map((id) => {
        const l = (B.comprasPorCliente.get(id) || []).filter((x) => esFactura(x) && diaCivil(x.fecha) <= p.hasta);
        const ultima = l[l.length - 1];
        return { id, cliente: nombreCliente(B, id), fecha: ultima?.fecha ?? null, compras: l.filter((x) => diferenciaDias(x.fecha, p.hasta) <= dias).length, enlace: `/clientes/${id}` };
      }).sort((a, b) => compararInstantes(b.fecha, a.fecha));
      return { titulo: 'Clientes activos', filtros: [`Con compra entre el ${formatoFecha(sumarDias(p.hasta, -dias))} y el ${formatoFecha(p.hasta)}`, 'Solo clientes identificados'], columnas: [COL.cliente, { ...COL.fecha, titulo: 'Última compra' }, { clave: 'compras', titulo: `Compras en ${dias} días`, formato: 'numero', alinear: 'der' }], filas };
    }
    case 'nuevos': {
      const prim = primeras(B);
      const filas = [];
      for (const [id, compra] of prim) {
        if (!dentro(compra.fecha, p)) continue;
        const conKit = (B.comprasPorCliente.get(id) || []).some((x) => esFactura(x) && diaCivil(x.fecha) === diaCivil(compra.fecha) && (x.lineas || []).some((/** @type {any} */ l) => l.esKit || B.productosPorId.get(l.productoId)?.esKit));
        if (f.conKit === 'si' && !conKit) continue;
        filas.push({ id, cliente: nombreCliente(B, id), fecha: compra.fecha, kit: conKit ? 'Sí' : 'No', total: compra.total, enlace: `/clientes/${id}` });
      }
      filas.sort((a, b) => compararInstantes(b.fecha, a.fecha));
      return { titulo: 'Clientes nuevos', filtros: [tp, 'Primera factura en el periodo', ...(f.conKit === 'si' ? ['Con kit'] : [])], columnas: [COL.cliente, { ...COL.fecha, titulo: 'Primera compra' }, { clave: 'kit', titulo: 'Con kit' }, { ...COL.total, titulo: 'Primera factura' }], filas };
    }
    case 'recompra': {
      const dias = [30, 60, 90].includes(Number(f.dias ?? entrada.dias)) ? Number(f.dias ?? entrada.dias) : 90;
      const pBase = desplazar(p, -dias);
      const filas = filasRecompra(B, pBase, dias).map((x) => ({ id: x.clienteId, cliente: nombreCliente(B, x.clienteId), fecha: x.primera, volvio: x.vuelta ? `Sí, el ${formatoFecha(x.vuelta)}` : 'No', enlace: `/clientes/${x.clienteId}` }))
        .sort((a, b) => (a.volvio === 'No' ? 1 : 0) - (b.volvio === 'No' ? 1 : 0) || compararInstantes(b.fecha, a.fecha));
      const volvieron = filas.filter((x) => x.volvio !== 'No').length;
      return { titulo: `Recompra a ${dias} días`, filtros: [`Compraron entre el ${formatoFecha(pBase.desde)} y el ${formatoFecha(pBase.hasta)}`, `Volvieron en ${dias} días`], columnas: [COL.cliente, { ...COL.fecha, titulo: 'Compra de base' }, { clave: 'volvio', titulo: '¿Volvió?' }], filas, resumen: `${formatoNumero(volvieron)} de ${formatoNumero(filas.length)} volvieron (${formatoPorcentaje(filas.length ? volvieron / filas.length : 0)}).` };
    }
    case 'asociadas': {
      const origen = f.origen ?? entrada.origen;
      const filas = comprasAsociadas(B, p, ajustes).filter((x) => !origen || x.origen === origen)
        .map((x) => ({ id: x.compra.id, documento: x.compra.documento?.canonico ?? x.compra.id, fecha: x.compra.fecha, cliente: nombreCliente(B, x.compra.clienteId), origen: /** @type {any} */ (ORIGENES)[x.origen] ?? x.origen, total: x.compra.total, enlace: `/clientes/${x.compra.clienteId}/compras` }))
        .sort((a, b) => compararInstantes(b.fecha, a.fecha));
      const suma = filas.reduce((s, x) => s + x.total, 0);
      return {
        titulo: 'Ventas asociadas a la postventa', filtros: [tp, ...(origen ? [`Origen: ${/** @type {any} */ (ORIGENES)[origen] ?? origen}`] : []), `Ventana de ${ajustes['ventas.atribucionDias'] ?? 14} días`],
        columnas: [{ clave: 'documento', titulo: 'Factura' }, COL.fecha, COL.cliente, { clave: 'origen', titulo: 'Asociada a' }, COL.total], filas,
        resumen: `${pluralizar(filas.length, 'compra', 'compras')} por ${formatoPesos(suma)}.`,
        nota: 'Compras con bono canjeado o hechas en la ventana tras un mensaje entregado. Puede que el cliente hubiera comprado de todos modos.',
      };
    }
    case 'servicios': {
      const estado = f.estado ?? entrada.estado ?? 'realizada';
      const tipos = new Map(ctx.almacen.consultar('tiposServicio').map((/** @type {any} */ t) => [t.id, t.nombre]));
      const filas = citasEn(B, p).filter((x) => x.estado === estado).sort((a, b) => compararInstantes(b.inicio, a.inicio))
        .map((x) => ({ id: x.id, fecha: x.inicio, cliente: nombreCliente(B, x.clienteId), servicio: tipos.get(x.tipoServicioId) ?? 'Servicio', tecnico: B.usuarios.get(x.tecnicoId)?.nombre ?? '—', total: x.financiacion === 'incluida' ? 0 : x.valor, enlace: `/clientes/${x.clienteId}` }));
      return { titulo: estado === 'fallida' ? 'Visitas fallidas' : 'Visitas realizadas', filtros: [tp, estado === 'fallida' ? 'Estado: fallida' : 'Estado: realizada'], columnas: [COL.fecha, COL.cliente, { clave: 'servicio', titulo: 'Servicio' }, { clave: 'tecnico', titulo: 'Técnico' }, { ...COL.total, titulo: 'Valor' }], filas };
    }
    case 'fallidos': {
      const hoy = diaCivil(ctx.ahora);
      const p7 = { desde: sumarDias(hoy, -6), hasta: hoy };
      const filas = B.salientes.filter((/** @type {any} */ m) => (m.estado === 'fallido' || m.estado === 'fallido-definitivo') && dentro(m.enviadoEn ?? m.creadoEn, p7))
        .map((/** @type {any} */ m) => ({ id: m.id, fecha: m.enviadoEn ?? m.creadoEn, cliente: nombreCliente(B, m.clienteId), plantilla: B.plantillas.get(m.plantillaId)?.nombre ?? 'Texto libre', causa: textoCausa(m.codigoError), enlace: m.conversacionId ? `/conversaciones/${m.conversacionId}` : null }));
      return { titulo: 'Mensajes fallidos de los últimos 7 días', filtros: [`Del ${formatoFecha(p7.desde)} al ${formatoFecha(p7.hasta)}`, 'Estado: fallido'], columnas: [COL.fecha, COL.cliente, { clave: 'plantilla', titulo: 'Mensaje' }, { clave: 'causa', titulo: 'Causa' }], filas };
    }
    case 'mensajes': {
      const canal = f.canal ?? entrada.canal; const categoria = f.categoria ?? entrada.categoria; const origen = f.origen ?? entrada.origen; const estado = f.estado ?? entrada.estado;
      const filas = B.salientes.filter((/** @type {any} */ m) => dentro(m.enviadoEn ?? m.creadoEn, p) && (!canal || m.canal === canal) && (!categoria || m.categoriaCobro === categoria) && (!origen || m.origen === origen) && (!estado || (estado === 'fallido' ? m.estado === 'fallido' || m.estado === 'fallido-definitivo' : m.estado === estado)))
        .sort((a, b) => compararInstantes(b.enviadoEn ?? b.creadoEn, a.enviadoEn ?? a.creadoEn))
        .map((/** @type {any} */ m) => ({ id: m.id, fecha: m.enviadoEn ?? m.creadoEn, cliente: nombreCliente(B, m.clienteId), plantilla: B.plantillas.get(m.plantillaId)?.nombre ?? 'Texto libre', estado: TEXTO_ESTADO[m.estado] ?? m.estado, costo: m.costoEstimado ?? 0, enlace: m.conversacionId ? `/conversaciones/${m.conversacionId}` : null }));
      const filtros = [tp];
      if (canal) filtros.push(`Canal: ${{ whatsapp: 'WhatsApp', instagram: 'Instagram', messenger: 'Messenger' }[/** @type {'whatsapp'} */ (canal)] ?? canal}`);
      if (categoria) filtros.push(`Categoría: ${{ marketing: 'publicidad', utilidad: 'utilidad', servicio: 'atención al cliente' }[/** @type {'marketing'} */ (categoria)] ?? categoria}`);
      if (origen) filtros.push(`Origen: ${{ seguimiento: 'seguimientos', oferta: 'ofertas', servicio: 'servicios', manual: 'equipo', sistema: 'sistema', asistente: 'asistente' }[/** @type {'oferta'} */ (origen)] ?? origen}`);
      if (estado) filtros.push(`Estado: ${TEXTO_ESTADO[estado] ?? estado}`);
      return { titulo: 'Mensajes enviados', filtros, columnas: [COL.fecha, COL.cliente, { clave: 'plantilla', titulo: 'Mensaje' }, { clave: 'estado', titulo: 'Estado' }, { clave: 'costo', titulo: 'Costo estimado', formato: 'pesos', alinear: 'der' }], filas };
    }
    case 'valiosos': {
      const filas = filasValiososEnRiesgo(ctx).map((x) => ({ id: x.cliente.id, cliente: x.cliente.nombre, fecha: x.atributos.ultimaCompra, compras: x.atributos.frecuenciaTotal, total: x.atributos.monto12m, enlace: `/clientes/${x.cliente.id}` }));
      return { titulo: 'Clientes valiosos en riesgo', filtros: ['Segmento: En riesgo', 'Compras de 12 meses en el tercio alto'], columnas: [COL.cliente, { ...COL.fecha, titulo: 'Última compra' }, { clave: 'compras', titulo: 'Compras', formato: 'numero', alinear: 'der' }, { ...COL.total, titulo: 'Compró en 12 meses' }], filas };
    }
    case 'incluidos': {
      const filas = filasIncluidosSinAgendar(B, ctx.ahora, ajustes).map((/** @type {any} */ b) => ({ id: b.id, cliente: nombreCliente(B, b.clienteId), fecha: b.creadoEn, vence: b.validoHasta, enlace: `/clientes/${b.clienteId}/acuarios` }));
      return { titulo: 'Mantenimientos incluidos sin agendar', filtros: [`Kit comprado hace más de ${ajustes['alertas.incluidoSinAgendarDias'] ?? 21} días`, 'Sin visita reservada'], columnas: [COL.cliente, { ...COL.fecha, titulo: 'Compra del kit' }, { clave: 'vence', titulo: 'Vence', formato: 'fecha' }], filas };
    }
    case 'cohorte': {
      const mes = String(f.mes ?? entrada.mes ?? '');
      const k = Number(f.k ?? entrada.k ?? 1);
      const objetivo = sumarMesesAjustado(`${mes}-01`, k).slice(0, 7);
      const prim = primeras(B);
      const filas = [];
      for (const [id, compra] of prim) {
        if (diaCivil(compra.fecha).slice(0, 7) !== mes) continue;
        const enObjetivo = (B.comprasPorCliente.get(id) || []).filter((x) => identificada(x) && esFactura(x) && diaCivil(x.fecha).slice(0, 7) === objetivo);
        if (!enObjetivo.length) continue;
        filas.push({ id, cliente: nombreCliente(B, id), fecha: enObjetivo[0].fecha, total: enObjetivo.reduce((s, x) => s + x.total, 0), enlace: `/clientes/${id}` });
      }
      return { titulo: `Cohorte de ${mes ? textoMes(mes) : ''}`, filtros: [`Primera compra en ${mes ? textoMes(mes) : '—'}`, `Volvieron en ${objetivo ? textoMes(objetivo) : '—'} (mes ${k})`], columnas: [COL.cliente, { ...COL.fecha, titulo: 'Compra en ese mes' }, { ...COL.total, titulo: 'Compró ese mes' }], filas };
    }
    default:
      throw ctx.error('VALIDACION', 'No conocemos esa lista.');
  }
}

const TEXTO_ESTADO = /** @type {Record<string, string>} */ ({ enviado: 'Enviado', entregado: 'Entregado', leido: 'Leído', fallido: 'Fallido', 'fallido-definitivo': 'Fallido', programado: 'Programado', retenido: 'Retenido', cancelado: 'Bloqueado' });
/** @param {string|null|undefined} codigo */
const textoCausa = (codigo) => ({ 'numero-sin-whatsapp': 'El número no tiene WhatsApp', 'limite-publicidad-usuario': 'WhatsApp limitó la publicidad a ese usuario', 'proveedor-no-disponible': 'El proveedor no respondió' })[/** @type {'numero-sin-whatsapp'} */ (codigo)] ?? 'Sin causa informada';

/** Celda de CSV. @param {any} v */
function celda(v) {
  const s = v == null ? '' : String(v);
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
/** CSV con punto y coma (Excel en español). @param {string[]} columnas @param {any[][]} filas */
export function aCsv(columnas, filas) {
  return '﻿' + [columnas, ...filas].map((f) => f.map(celda).join(';')).join('\r\n');
}

// ─────────────────────────────────────────────────────────────────────────────
// Resumen semanal
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Cifras de una semana (lunes a domingo) para el resumen del lunes. Solo números del núcleo.
 * @param {any} ctx @param {string} [semana] lunes de la semana resumida
 */
export function cifrasSemana(ctx, semana) {
  const hoy = diaCivil(ctx.ahora);
  const lunes = semana ? inicioDeSemana(semana) : sumarDias(inicioDeSemana(hoy), -7);
  const p = { id: 'personalizado', desde: lunes, hasta: sumarDias(lunes, 6) > hoy ? hoy : sumarDias(lunes, 6), nombre: 'Semana' };
  const c = { desde: sumarDias(lunes, -7), hasta: sumarDias(lunes, -1) };
  const B = base(ctx.almacen);
  const ajustes = ctx.ajustes();
  const v = I.ventasNetas(comprasEn(B, p), p);
  const vc = I.ventasNetas(comprasEn(B, c), c);
  const as = asociadasEn(B, p, ajustes);
  const nu = I.clientesNuevos(B.compras, p, B.productos);
  const nuC = I.clientesNuevos(B.compras, c, B.productos);
  const realizadas = citasEn(B, p).filter((x) => x.estado === 'realizada').length;
  const ocup = ocupacion(B.disponibilidad, B.citas, p.desde, p.hasta);
  const entrega = I.tasaEntrega(B.salientes, p);
  const { filas } = cartera(ctx.almacen, ctx.ahora, ajustes);
  let riesgo = 0; for (const f of filas.values()) if (f.segmento === 'en-riesgo') riesgo += 1;
  const riesgoAntes = contarSegmento(segmentosAl(ctx.almacen, B, p.hasta, ajustes), 'en-riesgo');
  const ident = ventasIdentificadas(B, p).total;
  const qp = { periodo: 'personalizado', desde: p.desde, hasta: p.hasta };
  return {
    semana: lunes, periodo: { desde: p.desde, hasta: p.hasta, texto: textoPeriodo(p) },
    ventas: { valor: v.total, anterior: vc.total, facturas: v.facturas, ticket: v.ticketPromedio, enlace: lista('ventas', qp) },
    asociadas: { valor: as.total, compras: as.compras, porcentaje: ident ? as.total / ident : 0, porOrigen: as.porOrigen, enlace: lista('asociadas', qp) },
    nuevos: { valor: nu.total, conKit: nu.conKit, anterior: nuC.total, enlace: lista('nuevos', qp) },
    servicios: { valor: realizadas, ocupacion: ocup, enlace: lista('servicios', qp) },
    entrega: { valor: entrega, enlace: lista('fallidos', {}) },
    riesgo: { valor: riesgo, anterior: riesgoAntes, enlace: '/clientes?segmento=en-riesgo' },
    atribucionDias: ajustes['ventas.atribucionDias'] ?? 14,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Recurso
// ─────────────────────────────────────────────────────────────────────────────

export default definirRecurso('resultados', {
  consultas: {
    async resumen(entrada = {}, ctx) {
      const r = calcularResumen(ctx, entrada);
      const oportunidades = await oportunidadesSemana(ctx, base(ctx.almacen));
      return { ...r, oportunidades };
    },

    async area(entrada = {}, ctx) {
      const area = /** @type {keyof typeof AREAS} */ (entrada.area);
      const def = AREAS[area];
      if (!def) throw ctx.error('VALIDACION', 'Ese tablero no existe.');
      if (!ctx.puede(def.permiso)) throw ctx.error('SIN_PERMISO', 'Tu rol no tiene acceso a este tablero.');
      const p = resolverPeriodo(entrada.periodo, ctx.ahora, ctx.error);
      const c = comparacionDe(p, entrada.comparacion);
      const clave = `area|${area}|${ctx.ahora}|${p.desde}|${p.hasta}|${c.modo}|${ctx.sesion?.rol}`;
      const rev = ctx.almacen.revision.peek();
      const previo = memoAreas.get(clave);
      if (previo && previo.rev === rev && previo.almacen === ctx.almacen) return previo.datos;
      const B = base(ctx.almacen);
      const datos = await CONSTRUCTORES[area](ctx, B, p, c);
      const salida = { area, titulo: def.titulo, periodo: { ...p, texto: textoPeriodo(p) }, comparacion: { ...c, texto: textoPeriodo(c) }, corte: ultimoCorte(B), ...datos };
      if (memoAreas.size > 40) memoAreas.delete(memoAreas.keys().next().value);
      memoAreas.set(clave, { rev, almacen: ctx.almacen, datos: salida });
      return salida;
    },

    async lista(entrada = {}, ctx) {
      const r = await construirLista(ctx, entrada);
      const pagina = paginar(r.filas, entrada);
      return { ...pagina, titulo: r.titulo, filtros: r.filtros, columnas: r.columnas, resumen: r.resumen ?? null, nota: r.nota ?? null };
    },

    async resumenSemanal(entrada = {}, ctx) {
      const cifras = cifrasSemana(ctx, entrada.semana);
      const alertas = alertasDe(ctx, base(ctx.almacen)).slice(0, 3).map((a) => ({ titulo: a.titulo, enlace: a.enlace, tono: a.tono }));
      const texto = redactarResumen(cifras, alertas);
      const config = ctx.ajuste('resultados.resumenSemanal');
      const enviados = ctx.almacen.consultar('tareasProgramadas', { filtro: (/** @type {any} */ t) => t.tipo === 'resultados.resumenSemanal' })
        .sort((a, b) => compararInstantes(b.ejecutarEn, a.ejecutarEn))
        .map((/** @type {any} */ t) => ({ id: t.id, ejecutarEn: t.ejecutarEn, estado: t.estado, canal: t.datos?.canal ?? null, semana: t.datos?.semana ?? null, titular: t.datos?.titular ?? null }));
      return { texto, cifras, alertas, basadoEnCorte: ultimoCorte(base(ctx.almacen)), programacion: config, envios: enviados };
    },
  },
  comandos: {
    async exportar({ recurso, filtro = {}, formato = 'csv' } = {}, ctx) {
      if (formato !== 'csv') throw ctx.error('VALIDACION', 'Por ahora solo se exporta a CSV.');
      let columnas; let filas; let nombre; let personales = false;
      if (recurso === 'lista') {
        const r = await construirLista(ctx, filtro);
        columnas = r.columnas.map((/** @type {any} */ c) => c.titulo);
        filas = r.filas.map((x) => r.columnas.map((/** @type {any} */ c) => valorCsv(x[c.clave], c.formato)));
        nombre = r.titulo;
        personales = r.columnas.some((/** @type {any} */ c) => c.clave === 'cliente');
      } else if (recurso === 'tabla') {
        if (!Array.isArray(filtro.columnas) || !Array.isArray(filtro.filas)) throw ctx.error('VALIDACION', 'Faltan las columnas o las filas de la tabla.');
        columnas = filtro.columnas.map(String);
        filas = filtro.filas.map((/** @type {any[]} */ f) => (Array.isArray(f) ? f : []).map((v) => (v == null ? '' : v)));
        nombre = String(filtro.titulo ?? 'Tabla');
      } else throw ctx.error('VALIDACION', 'No sabemos exportar eso.');
      const contenido = aCsv(columnas, filas);
      const slug = nombre.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'resultados';
      const nombreArchivo = `mrpez-${slug}-${diaCivil(ctx.ahora)}.csv`;
      await ctx.tx((/** @type {any} */ t) => {
        t.emitir('exportacion.realizada', { recurso: recurso === 'lista' ? `lista:${filtro.indicador}` : `tabla:${nombre}`, filas: filas.length, formato: 'csv' });
      });
      ctx.auditar({ accion: 'resultados.exportar', entidad: 'resultados', entidadId: null, nombre: `${nombre} (${filas.length} filas${personales ? ', con datos de clientes' : ''})`, despues: { archivo: nombreArchivo, filas: filas.length } });
      return { nombreArchivo, contenido, filas: filas.length };
    },
  },
});

/** @type {Map<string, {rev:number, almacen:any, datos:any}>} */
const memoAreas = new Map();

/** @param {any} v @param {string} [formato] */
function valorCsv(v, formato) {
  if (v == null) return '';
  if (formato === 'fecha') return String(v).length > 10 ? `${diaCivil(v)} ${formatoHora(v)}` : v;
  return v;
}
