// @ts-check
/**
 * Tiempo civil de Bogotá. Colombia usa UTC−5 todo el año (sin horario de verano), así que basta
 * un desplazamiento fijo: no dependemos de la base de zonas del sistema ni de `Intl`.
 *
 * - FechaCivil: `AAAA-MM-DD`. Hora: `HH:MM` (24 h). Instante: ISO 8601 con `-05:00`
 *   (`2026-12-07T08:30:00-05:00`). Se aceptan instantes con otro desplazamiento o `Z`;
 *   lo que se devuelve siempre va en `-05:00`.
 * - Nada de `Date.now()`: el instante actual lo da el reloj simulado del servidor.
 *
 * Dueño: PV-01.
 */
import { esFestivo } from './festivos.js';

export const ZONA = 'America/Bogota';

const MIN_MS = 60000;
const DIA_MS = 86400000;
const DESPLAZAMIENTO_MS = -5 * 3600000;
const DIAS = /** @type {const} */ (['dom', 'lun', 'mar', 'mie', 'jue', 'vie', 'sab']);

const esFecha = (/** @type {any} */ v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Milisegundos UTC de un instante (o de la medianoche de Bogotá de una fecha). @param {string} v */
export function aMs(v) {
  if (esFecha(v)) return Date.parse(`${v}T00:00:00-05:00`);
  const ms = typeof v === 'string' ? Date.parse(v) : NaN;
  if (Number.isNaN(ms)) throw new TypeError(`Instante no válido: ${v}`);
  return ms;
}

/** Instante ISO en Bogotá a partir de milisegundos UTC. @param {number} ms */
export function deMs(ms) {
  const iso = new Date(ms + DESPLAZAMIENTO_MS).toISOString(); // AAAA-MM-DDTHH:MM:SS.mmmZ
  const fraccion = iso.slice(19, 23);
  return `${iso.slice(0, 19)}${fraccion === '.000' ? '' : fraccion}-05:00`;
}

/** @param {string} f */
const numeroDia = (f) => Math.floor(Date.UTC(Number(f.slice(0, 4)), Number(f.slice(5, 7)) - 1, Number(f.slice(8, 10))) / DIA_MS);
/** @param {number} n */
const deNumeroDia = (n) => new Date(n * DIA_MS).toISOString().slice(0, 10);
/** @param {string} hora 'HH:MM' o 'HH:MM:SS' → minutos del día (con fracción) */
const minutosDeHora = (hora) => {
  const [h, m, s = '0'] = hora.split(':');
  return Number(h) * 60 + Number(m) + Number(s) / 60;
};
/** Minutos transcurridos del día civil del instante. @param {string} inst */
const minutosDelDia = (inst) => {
  const ms = aMs(inst) + DESPLAZAMIENTO_MS;
  return (((ms % DIA_MS) + DIA_MS) % DIA_MS) / MIN_MS;
};

/**
 * @param {string} fecha FechaCivil
 * @param {string} [hora] 'HH:MM' o 'HH:MM:SS'
 * @returns {string} Instante
 */
export function instante(fecha, hora = '00:00') {
  if (!esFecha(fecha)) throw new TypeError(`Fecha no válida: ${fecha}`);
  const h = hora.length === 5 ? `${hora}:00` : hora;
  return deMs(Date.parse(`${fecha}T${h}-05:00`));
}

/** @param {string} inst Instante (una FechaCivil se devuelve igual) @returns {string} */
export function diaCivil(inst) {
  if (esFecha(inst)) return inst;
  return deMs(aMs(inst)).slice(0, 10);
}

/** @param {string} inst @returns {string} 'HH:MM' */
export function horaCivil(inst) {
  return deMs(aMs(inst)).slice(11, 16);
}

/** @param {string} fechaOInstante @returns {'lun'|'mar'|'mie'|'jue'|'vie'|'sab'|'dom'} */
export function diaSemana(fechaOInstante) {
  const n = numeroDia(diaCivil(fechaOInstante));
  return DIAS[(((n + 4) % 7) + 7) % 7];
}

/** @param {string} inst @param {number} n minutos (puede ser negativo) */
export function sumarMinutos(inst, n) {
  return deMs(aMs(inst) + n * MIN_MS);
}

/**
 * Suma días civiles. Una fecha devuelve fecha; un instante, instante a la misma hora
 * (sin horario de verano, un día son siempre 24 h).
 * @param {string} fechaOInstante @param {number} n
 */
export function sumarDias(fechaOInstante, n) {
  if (esFecha(fechaOInstante)) return deNumeroDia(numeroDia(fechaOInstante) + n);
  return deMs(aMs(fechaOInstante) + n * DIA_MS);
}

/**
 * Suma meses ajustando al último día del mes de llegada: 31/01 + 1 = 28/02 (o 29/02 en bisiesto).
 * Con un instante conserva la hora.
 * @param {string} fecha FechaCivil (o Instante) @param {number} n
 */
export function sumarMesesAjustado(fecha, n) {
  const f = diaCivil(fecha);
  const anio = Number(f.slice(0, 4));
  const mes = Number(f.slice(5, 7)) - 1 + n;
  const anioFinal = anio + Math.floor(mes / 12);
  const mesFinal = ((mes % 12) + 12) % 12; // 0..11
  const dia = Math.min(Number(f.slice(8, 10)), diasDelMes(anioFinal, mesFinal + 1));
  const resultado = `${String(anioFinal).padStart(4, '0')}-${String(mesFinal + 1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
  return esFecha(fecha) ? resultado : instante(resultado, deMs(aMs(fecha)).slice(11, 19));
}

/** @param {string} desde @param {string} hasta @returns {number} minutos (hasta − desde) */
export function diferenciaMinutos(desde, hasta) {
  return (aMs(hasta) - aMs(desde)) / MIN_MS;
}

/** Días civiles entre dos fechas o instantes (hasta − desde), sin importar la hora. */
export function diferenciaDias(/** @type {string} */ desde, /** @type {string} */ hasta) {
  return numeroDia(diaCivil(hasta)) - numeroDia(diaCivil(desde));
}

/** Lunes de la semana de la fecha. @param {string} fecha @returns {string} */
export function inicioDeSemana(fecha) {
  const n = numeroDia(diaCivil(fecha));
  const semana = (((n + 4) % 7) + 7) % 7; // 0 = domingo
  return deNumeroDia(n - ((semana + 6) % 7));
}

/** @param {number} anio @param {number} mes 1..12 */
export function diasDelMes(anio, mes) {
  return new Date(Date.UTC(anio, mes, 0)).getUTCDate();
}

/** Último día del mes de la fecha. @param {string} fecha @returns {string} */
export function finDeMes(fecha) {
  const f = diaCivil(fecha);
  return `${f.slice(0, 8)}${String(diasDelMes(Number(f.slice(0, 4)), Number(f.slice(5, 7)))).padStart(2, '0')}`;
}

/** @param {number} anio */
export function esBisiesto(anio) {
  return (anio % 4 === 0 && anio % 100 !== 0) || anio % 400 === 0;
}

/** @param {string} a @param {string} b @returns {-1|0|1} */
export function compararInstantes(a, b) {
  const d = aMs(a) - aMs(b);
  return d < 0 ? -1 : d > 0 ? 1 : 0;
}

/**
 * ¿La hora civil del instante está en la franja? Inicio incluido, fin excluido.
 * Si `inicio > fin` la franja cruza la medianoche (p. ej. 22:00–06:00).
 * @param {string} inst @param {{inicio: string, fin: string}} franja
 */
export function enFranja(inst, { inicio, fin }) {
  const m = minutosDelDia(inst);
  const i = minutosDeHora(inicio);
  const f = minutosDeHora(fin);
  if (i === f) return false;
  return i < f ? m >= i && m < f : m >= i || m < f;
}

/**
 * Normaliza un horario a franjas `[inicio, fin]` por día.
 * Acepta el horario semanal de ajustes (`{lun: [['07:00','19:00']], …, dom: []}`, también con
 * franjas `{inicio, fin}`) o una franja única `{inicio, fin}` que vale todos los días.
 * @param {any} horario @param {string} dia
 * @returns {[string, string][]}
 */
function franjasDelDia(horario, dia) {
  if (!horario) return [];
  if (typeof horario.inicio === 'string' && typeof horario.fin === 'string') return [[horario.inicio, horario.fin]];
  const lista = horario[dia] || [];
  return lista.map((/** @type {any} */ f) => (Array.isArray(f) ? [f[0], f[1]] : [f.inicio, f.fin]));
}

/**
 * Sin lista explícita se usa la regla de `festivos.js` (vale para cualquier año).
 * @param {any} festivos @returns {{has: (fecha: string) => boolean}}
 */
const conjuntoFestivos = (festivos) => {
  if (festivos == null) return { has: esFestivo };
  return typeof festivos.has === 'function' ? festivos : new Set(festivos);
};

/**
 * ¿El instante cae dentro del horario? Un festivo no tiene horario.
 * Para un horario que valga también en festivos (mensajes de servicio), pasa `festivos = []`.
 * @param {string} inst
 * @param {any} horario horario semanal o franja `{inicio, fin}`
 * @param {string[]|Set<string>} [festivos] por defecto, la regla de `festivos.js`
 */
export function enHorarioSemanal(inst, horario, festivos) {
  const fecha = diaCivil(inst);
  if (conjuntoFestivos(festivos).has(fecha)) return false;
  return franjasDelDia(horario, diaSemana(fecha)).some(([inicio, fin]) => enFranja(inst, { inicio, fin }));
}

/**
 * Primer instante permitido por el horario a partir de `inst` (el mismo si ya es válido).
 * Busca hasta un año adelante; si el horario está vacío devuelve `null`.
 * @param {string} inst @param {any} horario @param {string[]|Set<string>} [festivos]
 * @returns {string|null}
 */
export function siguienteMomentoPermitido(inst, horario, festivos) {
  const conjunto = conjuntoFestivos(festivos);
  if (enHorarioSemanal(inst, horario, conjunto)) return inst;
  const ahora = minutosDelDia(inst);
  let fecha = diaCivil(inst);
  for (let i = 0; i <= 370; i += 1, fecha = sumarDias(fecha, 1)) {
    if (conjunto.has(fecha)) continue;
    const inicios = franjasDelDia(horario, diaSemana(fecha))
      .filter(([a, b]) => a !== b)
      .map(([a]) => a)
      .filter((a) => i > 0 || minutosDeHora(a) > ahora)
      .sort();
    if (inicios.length) return instante(fecha, inicios[0]);
  }
  return null;
}
