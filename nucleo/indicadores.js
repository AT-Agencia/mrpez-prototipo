// @ts-check
/**
 * Indicadores del negocio con definiciones exactas. Las cifras se calculan siempre aquí, con reglas
 * fijas; el asistente solo redacta.
 *
 * Definiciones:
 * - Periodo: semana (lunes a hoy), mes (día 1 a hoy), trimestre (inicio del trimestre a hoy) o 12 meses
 *   (los 365 días que terminan hoy). Fechas civiles inclusivas `{desde, hasta}`.
 * - Ventas netas: facturas menos notas crédito y devoluciones del periodo, incluidas las ventas de
 *   mostrador. Ticket promedio = total de facturas / número de facturas.
 * - Cliente activo: cliente identificado con al menos una factura en los últimos
 *   `segmentos.inactividadDias.activo` días (incluido el día de corte).
 * - Cliente nuevo: su primera factura cae en el periodo; «con kit» si ese día compró un kit.
 * - Recompra a N días: de los clientes con factura en el periodo, fracción que volvió a comprar en los
 *   N días siguientes a su primera factura del periodo.
 * - Venta asociada: factura de un cliente con bono canjeado, o en los `ventas.atribucionDias` días
 *   civiles siguientes a un mensaje entregado de seguimiento, oferta o servicio (último contacto).
 *   Se dice «asociada», no «generada».
 *
 * Dueño: PV-06.
 */
import { diaCivil, diferenciaDias, sumarDias, sumarMesesAjustado, inicioDeSemana, diaSemana, finDeMes, compararInstantes, sumarMinutos } from './tiempo.js';
import { ocupacion } from './agenda.js';

/** Origen de una venta asociada a la postventa → nombre visible. */
export const ORIGENES_VENTA = Object.freeze({ seguimiento: 'Seguimientos', oferta: 'Ofertas', cumpleanos: 'Cumpleaños', servicio: 'Servicios' });

/** @param {any} c */
const esFactura = (c) => (c.tipoDocumento ?? 'factura') === 'factura' && (c.total ?? 0) > 0;
/** @param {any} c */
const esAjuste = (c) => c.tipoDocumento === 'nota-credito' || c.tipoDocumento === 'devolucion';
/** @param {any} c */
const identificada = (c) => !!c.clienteId && !c.ventaMostrador;
/** @param {string} instanteOFecha @param {{desde:string, hasta:string}} p */
const enPeriodo = (instanteOFecha, { desde, hasta }) => {
  const d = diaCivil(instanteOFecha);
  return d >= diaCivil(desde) && d <= diaCivil(hasta);
};

// ── Periodos ───────────────────────────────────────────────────────────────

/**
 * Periodo en curso hasta hoy.
 * @param {'semana'|'mes'|'trimestre'|'12m'} tipo @param {string} ahora
 * @returns {{desde:string, hasta:string}}
 */
export function periodo(tipo, ahora) {
  const hoy = diaCivil(ahora);
  if (tipo === 'semana') return { desde: inicioDeSemana(hoy), hasta: hoy };
  if (tipo === 'mes') return { desde: `${hoy.slice(0, 8)}01`, hasta: hoy };
  if (tipo === 'trimestre') {
    const mes = Number(hoy.slice(5, 7));
    const inicio = mes - ((mes - 1) % 3);
    return { desde: `${hoy.slice(0, 5)}${String(inicio).padStart(2, '0')}-01`, hasta: hoy };
  }
  return { desde: sumarDias(hoy, -364), hasta: hoy };
}

/**
 * Periodo con el que comparar. «anterior»: mismo tramo del mes o trimestre anterior si el periodo
 * empieza el día 1 (mes a la fecha contra el mismo tramo del mes pasado); si no, los mismos días
 * justo antes. «anio-anterior»: mismas fechas un año antes.
 * @param {{desde:string, hasta:string}} p @param {'anterior'|'anio-anterior'} modo
 */
export function periodoComparacion({ desde, hasta }, modo) {
  const d = diaCivil(desde);
  const h = diaCivil(hasta);
  /** @param {number} meses */
  const moverMeses = (meses) => {
    const nd = sumarMesesAjustado(d, meses);
    let nh = sumarMesesAjustado(h, meses);
    if (h === finDeMes(h)) nh = finDeMes(nh);
    return { desde: nd, hasta: nh };
  };
  if (modo === 'anio-anterior') return moverMeses(-12);
  if (d.slice(8) === '01') {
    const mesesSpan = (Number(h.slice(0, 4)) - Number(d.slice(0, 4))) * 12 + Number(h.slice(5, 7)) - Number(d.slice(5, 7));
    if (mesesSpan === 0) return moverMeses(-1);
    if (mesesSpan <= 2 && (Number(d.slice(5, 7)) - 1) % 3 === 0) return moverMeses(-3);
  }
  const n = diferenciaDias(d, h) + 1;
  // Semana en curso (de lunes a hoy): los mismos días de la semana anterior, no los días justo antes
  // (comparar el lunes con el domingo, día sin tienda abierta, no dice nada).
  if (n < 7 && diaSemana(d) === 'lun') return { desde: sumarDias(d, -7), hasta: sumarDias(h, -7) };
  return { desde: sumarDias(d, -n), hasta: sumarDias(h, -n) };
}

/**
 * Variación entre dos valores. La relativa es null si el anterior es 0.
 * @param {number} actual @param {number} anterior
 */
export function variacion(actual, anterior) {
  return { absoluta: actual - anterior, relativa: anterior ? (actual - anterior) / Math.abs(anterior) : null };
}

// ── Ventas y clientes ──────────────────────────────────────────────────────

/**
 * @param {any[]} compras @param {{desde:string, hasta:string}} p
 * @returns {{total:number, facturas:number, ticketPromedio:number}}
 */
export function ventasNetas(compras, p) {
  let bruto = 0;
  let ajustes = 0;
  let facturas = 0;
  for (const c of compras || []) {
    if (!enPeriodo(c.fecha, p)) continue;
    if (esFactura(c)) { bruto += c.total; facturas += 1; } else if (esAjuste(c)) ajustes += Math.abs(c.total);
  }
  return { total: bruto - ajustes, facturas, ticketPromedio: facturas ? Math.round(bruto / facturas) : 0 };
}

/**
 * Clientes identificados con factura en los últimos `activo` días hasta `fecha` (incluida).
 * @param {any[]} compras @param {string} fecha @param {Record<string, any>} ajustes
 */
export function clientesActivos(compras, fecha, ajustes) {
  const dias = ajustes['segmentos.inactividadDias']?.activo ?? 90;
  const set = new Set();
  for (const c of compras || []) {
    if (!identificada(c) || !esFactura(c)) continue;
    const d = diferenciaDias(c.fecha, fecha);
    if (d >= 0 && d <= dias) set.add(c.clienteId);
  }
  return set.size;
}

/** @param {any} compra @param {Map<string, any>} productos */
const traeKit = (compra, productos) => (compra.lineas || []).some((l) => l.esKit || productos.get(l.productoId)?.esKit);
/** @param {any} coleccion */
const mapaPorId = (coleccion) => (coleccion instanceof Map ? coleccion : new Map((Array.isArray(coleccion) ? coleccion : Object.values(coleccion || {})).map((x) => [x.id, x])));

/**
 * Primera factura (día) de cada cliente identificado.
 * @param {any[]} compras @returns {Map<string, string>}
 */
function primerasCompras(compras) {
  /** @type {Map<string, string>} */
  const primeras = new Map();
  for (const c of compras || []) {
    if (!identificada(c) || !esFactura(c)) continue;
    const d = diaCivil(c.fecha);
    const previo = primeras.get(c.clienteId);
    if (!previo || d < previo) primeras.set(c.clienteId, d);
  }
  return primeras;
}

/**
 * Clientes cuya primera factura cae en el periodo. Tercer parámetro opcional: catálogo de productos
 * para saber qué es kit (sin él, `linea.esKit`).
 * @param {any[]} compras @param {{desde:string, hasta:string}} p @param {any} [productos]
 */
export function clientesNuevos(compras, p, productos) {
  const catalogo = mapaPorId(productos);
  const primeras = primerasCompras(compras);
  let total = 0;
  let conKit = 0;
  for (const [clienteId, dia] of primeras) {
    if (!enPeriodo(dia, p)) continue;
    total += 1;
    if ((compras || []).some((c) => c.clienteId === clienteId && esFactura(c) && diaCivil(c.fecha) === dia && traeKit(c, catalogo))) conKit += 1;
  }
  return { total, conKit };
}

/**
 * Fracción de clientes con factura en el periodo que volvió a comprar en los `dias` siguientes a su
 * primera factura del periodo.
 * @param {any[]} compras @param {{desde:string, hasta:string}} p @param {number} dias
 */
export function recompra(compras, p, dias) {
  /** @type {Map<string, string[]>} */
  const porCliente = new Map();
  for (const c of compras || []) {
    if (!identificada(c) || !esFactura(c)) continue;
    const lista = porCliente.get(c.clienteId) ?? [];
    lista.push(diaCivil(c.fecha));
    porCliente.set(c.clienteId, lista);
  }
  let base = 0;
  let volvieron = 0;
  for (const fechas of porCliente.values()) {
    fechas.sort();
    const primera = fechas.find((f) => enPeriodo(f, p));
    if (!primera) continue;
    base += 1;
    if (fechas.some((f) => { const d = diferenciaDias(primera, f); return d > 0 && d <= dias; })) volvieron += 1;
  }
  return base ? volvieron / base : 0;
}

/** Orígenes de mensaje que abren atribución. */
const ORIGENES_ATRIBUCION = ['seguimiento', 'oferta', 'servicio'];

/**
 * Ventas asociadas a la postventa. Cada factura cuenta una vez: primero por bono canjeado (origen
 * según el motivo del bono: cumpleanos, oferta o servicio) y si no, por el último mensaje entregado
 * al cliente dentro de la ventana de atribución (origen del mensaje).
 * @param {any[]} compras @param {any[]} mensajesEntregados @param {any[]} bonosCanjeados
 * @param {{desde:string, hasta:string}} p @param {Record<string, any>} ajustes
 * @returns {{total:number, porOrigen:Record<string, number>, compras:number}}
 */
export function ventasAsociadas(compras, mensajesEntregados, bonosCanjeados, p, ajustes) {
  const ventana = ajustes['ventas.atribucionDias'] ?? 14;
  /** @type {Map<string, any>} */
  const bonoPorCompra = new Map();
  for (const b of bonosCanjeados || []) if (b.compraId) bonoPorCompra.set(b.compraId, b);
  const bonosPorId = new Map((bonosCanjeados || []).map((b) => [b.id, b]));
  /** @type {Map<string, any[]>} */
  const mensajesPorCliente = new Map();
  for (const m of mensajesEntregados || []) {
    if (!m.clienteId || !m.entregadoEn || (m.direccion && m.direccion !== 'saliente') || !ORIGENES_ATRIBUCION.includes(m.origen)) continue;
    const lista = mensajesPorCliente.get(m.clienteId) ?? [];
    lista.push(m);
    mensajesPorCliente.set(m.clienteId, lista);
  }
  /** @type {Record<string, number>} */
  const porOrigen = {};
  let total = 0;
  let cuenta = 0;
  for (const c of compras || []) {
    if (!identificada(c) || !esFactura(c) || !enPeriodo(c.fecha, p)) continue;
    let origen = null;
    const bono = bonoPorCompra.get(c.id) ?? (c.bonoId ? bonosPorId.get(c.bonoId) ?? { motivo: 'oferta' } : null);
    if (bono) origen = bono.motivo ?? 'oferta';
    else {
      const previos = (mensajesPorCliente.get(c.clienteId) || [])
        .filter((m) => compararInstantes(m.entregadoEn, c.fecha) <= 0 && diferenciaDias(m.entregadoEn, c.fecha) <= ventana)
        .sort((a, b) => compararInstantes(b.entregadoEn, a.entregadoEn));
      if (previos.length) origen = previos[0].origen;
    }
    if (!origen) continue;
    porOrigen[origen] = (porOrigen[origen] ?? 0) + c.total;
    total += c.total;
    cuenta += 1;
  }
  return { total, porOrigen, compras: cuenta };
}

// ── Mensajes ───────────────────────────────────────────────────────────────

const SALIERON = ['enviado', 'entregado', 'leido', 'fallido', 'fallido-definitivo'];
/** @param {any} m */
const salio = (m) => m.direccion !== 'entrante' && m.direccion !== 'interna' && (SALIERON.includes(m.estado) || !!m.enviadoEn);
/** @param {any} m */
const entregado = (m) => !!m.entregadoEn || m.estado === 'entregado' || m.estado === 'leido';

/**
 * Fracción de mensajes entregados sobre los que salieron (incluidos los fallidos) en el periodo.
 * Sin mensajes, 0.
 * @param {any[]} mensajes @param {{desde:string, hasta:string}} p
 */
export function tasaEntrega(mensajes, p) {
  const salidos = (mensajes || []).filter((m) => salio(m) && enPeriodo(m.enviadoEn ?? m.programadoPara ?? m.creadoEn, p));
  if (!salidos.length) return 0;
  return salidos.filter(entregado).length / salidos.length;
}

/**
 * Embudo de un conjunto de mensajes salientes: enviados, entregados, leídos (mínimo observado),
 * respondidos (un mensaje del cliente dentro de `whatsapp.ventanaHoras` tras el envío) y compradores
 * (clientes distintos con factura en `ventas.atribucionDias` días tras la entrega).
 * Los mensajes entrantes de la lista solo sirven para contar respuestas.
 * @param {any[]} mensajes @param {any[]} compras @param {Record<string, any>} ajustes
 */
export function embudoMensajes(mensajes, compras, ajustes) {
  const salientes = (mensajes || []).filter(salio);
  const entrantes = (mensajes || []).filter((m) => m.direccion === 'entrante');
  const horas = ajustes['whatsapp.ventanaHoras'] ?? 24;
  const ventana = ajustes['ventas.atribucionDias'] ?? 14;
  let entregados = 0;
  let leidos = 0;
  let respondidos = 0;
  const compradores = new Set();
  for (const m of salientes) {
    if (entregado(m)) entregados += 1;
    if (m.leidoEn || m.estado === 'leido') leidos += 1;
    const desde = m.enviadoEn ?? m.entregadoEn;
    if (desde) {
      const hasta = sumarMinutos(desde, horas * 60);
      if (entrantes.some((e) => (e.contactoId === m.contactoId || (m.clienteId && e.clienteId === m.clienteId)) && compararInstantes(e.creadoEn, desde) > 0 && compararInstantes(e.creadoEn, hasta) <= 0)) respondidos += 1;
    }
    if (m.clienteId && m.entregadoEn && (compras || []).some((c) => c.clienteId === m.clienteId && esFactura(c) && compararInstantes(c.fecha, m.entregadoEn) >= 0 && diferenciaDias(m.entregadoEn, c.fecha) <= ventana)) compradores.add(m.clienteId);
  }
  return { enviados: salientes.length, entregados, leidos, respondidos, compradores: compradores.size };
}

// ── Cohortes y series ──────────────────────────────────────────────────────

/** @param {string} mes 'AAAA-MM' @param {number} n */
const sumarMes = (mes, n) => sumarMesesAjustado(`${mes}-01`, n).slice(0, 7);

/**
 * Cohortes por mes de primera factura: `retencion[k-1]` = fracción de la cohorte con factura en el
 * mes k después del de entrada (k = 1..meses).
 * @param {any[]} compras @param {number} meses
 * @returns {{mes:string, clientes:number, retencion:number[]}[]}
 */
export function cohortes(compras, meses) {
  const primeras = primerasCompras(compras);
  /** @type {Map<string, Set<string>>} */
  const mesesPorCliente = new Map();
  for (const c of compras || []) {
    if (!identificada(c) || !esFactura(c)) continue;
    const set = mesesPorCliente.get(c.clienteId) ?? new Set();
    set.add(diaCivil(c.fecha).slice(0, 7));
    mesesPorCliente.set(c.clienteId, set);
  }
  /** @type {Map<string, string[]>} */
  const grupos = new Map();
  for (const [clienteId, dia] of primeras) {
    const mes = dia.slice(0, 7);
    grupos.set(mes, [...(grupos.get(mes) ?? []), clienteId]);
  }
  return [...grupos.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([mes, clientes]) => ({
    mes,
    clientes: clientes.length,
    retencion: Array.from({ length: meses }, (_, i) => {
      const objetivo = sumarMes(mes, i + 1);
      return clientes.filter((id) => mesesPorCliente.get(id)?.has(objetivo)).length / clientes.length;
    }),
  }));
}

/**
 * Ventas netas por semana (lunes) entre las semanas de `desde` y `hasta`, con las semanas vacías.
 * @param {any[]} compras @param {{desde:string, hasta:string}} p
 * @returns {{semana:string, total:number}[]}
 */
export function seriesSemanales(compras, { desde, hasta }) {
  const primera = inicioDeSemana(diaCivil(desde));
  const ultima = inicioDeSemana(diaCivil(hasta));
  /** @type {Map<string, number>} */
  const totales = new Map();
  for (let s = primera; s <= ultima; s = sumarDias(s, 7)) totales.set(s, 0);
  for (const c of compras || []) {
    const semana = inicioDeSemana(diaCivil(c.fecha));
    if (!totales.has(semana)) continue;
    const importe = esFactura(c) ? c.total : esAjuste(c) ? -Math.abs(c.total) : 0;
    totales.set(semana, /** @type {number} */ (totales.get(semana)) + importe);
  }
  return [...totales.entries()].map(([semana, total]) => ({ semana, total }));
}

/**
 * ¿El último valor de la serie se sale de `desviaciones` desviaciones estándar del promedio de las
 * `semanas` anteriores? Con menos historia, no hay anomalía.
 * @param {number[]} serie @param {Record<string, any>} ajustes
 */
export function esAnomalia(serie, ajustes) {
  const { desviaciones = 2, semanas = 8 } = ajustes['alertas.anomalia'] ?? {};
  if (!serie || serie.length < semanas + 1) return false;
  const ultimo = serie[serie.length - 1];
  const previos = serie.slice(-semanas - 1, -1);
  const media = previos.reduce((s, v) => s + v, 0) / previos.length;
  const desv = Math.sqrt(previos.reduce((s, v) => s + (v - media) ** 2, 0) / previos.length);
  if (desv === 0) return ultimo !== media;
  return Math.abs(ultimo - media) > desviaciones * desv;
}

/**
 * Ocupación de cada técnico en el periodo (0..1).
 * @param {any[]} disponibilidad @param {any[]} citas @param {{desde:string, hasta:string}} p
 * @returns {Record<string, number>}
 */
export function ocupacionPorTecnico(disponibilidad, citas, { desde, hasta }) {
  const tecnicos = [...new Set((disponibilidad || []).map((d) => d.tecnicoId))].sort();
  return Object.fromEntries(tecnicos.map((t) => [t, ocupacion(disponibilidad.filter((d) => d.tecnicoId === t), (citas || []).filter((c) => c.tecnicoId === t), desde, hasta)]));
}

/**
 * ¿La semana de un técnico está anormalmente libre? Lo está si su ocupación queda por debajo de
 * `umbral` y, además, por debajo de `fraccionHabitual` de lo habitual para esa persona (media de las
 * semanas anteriores con datos). Así una tienda que de costumbre tiene poca agenda no recibe la
 * misma alerta todas las semanas; la recibe cuando una semana se sale de su normalidad.
 * @param {number} actual ocupación de la semana (0..1) @param {number[]} previas ocupación de semanas anteriores
 * @param {{umbral?:number, fraccionHabitual?:number}} [op]
 * @returns {boolean}
 */
export function semanaHolgada(actual, previas, { umbral = 0.3, fraccionHabitual = 0.5 } = {}) {
  if (!Number.isFinite(actual) || actual >= umbral) return false;
  const validas = (previas || []).filter((x) => Number.isFinite(x));
  if (!validas.length) return false;
  const media = validas.reduce((s, x) => s + x, 0) / validas.length;
  return media > 0 && actual < media * fraccionHabitual;
}
