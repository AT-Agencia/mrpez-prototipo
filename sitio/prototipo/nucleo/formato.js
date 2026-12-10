// @ts-check
/**
 * Formato colombiano para pantalla, sin depender de `Intl` (mismo resultado en cualquier motor).
 * Miles con punto, decimales con coma, `$ 45.900`, `12 %`, `7 dic. 2026`, `1:30 p. m.`.
 * Separador entre cifra y unidad: espacio normal (para que no se parta, usa `white-space: nowrap`).
 * Un valor ausente o no numérico se muestra como «—», nunca como «NaN». Dueño: PV-01.
 */
import { diaCivil, diaSemana, horaCivil, diferenciaMinutos, diferenciaDias } from './tiempo.js';

export const VACIO = '—';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MESES_CORTOS = ['ene.', 'feb.', 'mar.', 'abr.', 'may.', 'jun.', 'jul.', 'ago.', 'sept.', 'oct.', 'nov.', 'dic.'];
const DIAS = { lun: 'lunes', mar: 'martes', mie: 'miércoles', jue: 'jueves', vie: 'viernes', sab: 'sábado', dom: 'domingo' };
const DIAS_CORTOS = { lun: 'lun.', mar: 'mar.', mie: 'mié.', jue: 'jue.', vie: 'vie.', sab: 'sáb.', dom: 'dom.' };

/** @param {any} n */
const valido = (n) => typeof n === 'number' && Number.isFinite(n);

/**
 * @param {number} n @param {number} [decimales]
 * @returns {string} '1.234' / '1.234,5'
 */
export function formatoNumero(n, decimales = 0) {
  if (!valido(n)) return VACIO;
  const fijo = Math.abs(n).toFixed(decimales);
  const [entera, fraccion] = fijo.split('.');
  const conMiles = entera.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const negativo = n < 0 && Number(fijo) !== 0;
  return `${negativo ? '-' : ''}${conMiles}${fraccion ? `,${fraccion}` : ''}`;
}

/** @param {number} n pesos @returns {string} '$ 45.900' / '-$ 12.000' */
export function formatoPesos(n) {
  if (!valido(n)) return VACIO;
  const r = Math.round(n);
  return `${r < 0 ? '-' : ''}$ ${formatoNumero(Math.abs(r))}`;
}

/** @param {number} fraccion 0.12 → '12 %' @param {number} [decimales] */
export function formatoPorcentaje(fraccion, decimales = 0) {
  if (!valido(fraccion)) return VACIO;
  // Evita errores de coma flotante (0.145 * 100 = 14.499999…).
  const pct = Number((fraccion * 100).toFixed(10));
  return `${formatoNumero(pct, decimales)} %`;
}

/**
 * @param {string} fechaOInstante
 * @param {'corta'|'larga'|'dia'|'mes'|'completa'} [estilo]
 *   corta '7 dic. 2026' · larga 'lunes 7 de diciembre' · dia 'lun. 7 dic.' ·
 *   mes 'diciembre de 2026' · completa 'lunes 7 de diciembre de 2026'
 */
export function formatoFecha(fechaOInstante, estilo = 'corta') {
  if (!fechaOInstante) return VACIO;
  const f = diaCivil(fechaOInstante);
  const anio = f.slice(0, 4);
  const mes = Number(f.slice(5, 7)) - 1;
  const dia = Number(f.slice(8, 10));
  const ds = diaSemana(f);
  switch (estilo) {
    case 'larga': return `${DIAS[ds]} ${dia} de ${MESES[mes]}`;
    case 'completa': return `${DIAS[ds]} ${dia} de ${MESES[mes]} de ${anio}`;
    case 'dia': return `${DIAS_CORTOS[ds]} ${dia} ${MESES_CORTOS[mes]}`;
    case 'mes': return `${MESES[mes]} de ${anio}`;
    default: return `${dia} ${MESES_CORTOS[mes]} ${anio}`;
  }
}

/** @param {string} instanteOHora Instante o 'HH:MM' @returns {string} '1:30 p. m.' */
export function formatoHora(instanteOHora) {
  if (!instanteOHora) return VACIO;
  const hm = /^\d{2}:\d{2}/.test(instanteOHora) ? instanteOHora.slice(0, 5) : horaCivil(instanteOHora);
  const h = Number(hm.slice(0, 2));
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${hm.slice(3, 5)} ${h < 12 ? 'a. m.' : 'p. m.'}`;
}

/**
 * @param {number} n @param {string} singular @param {string} [plural] por defecto singular + «s»
 * @returns {string} '1 cliente' / '1.250 clientes'
 */
export function pluralizar(n, singular, plural) {
  const p = plural ?? (/[aeiouáéó]$/i.test(singular) ? `${singular}s` : `${singular}es`);
  return `${formatoNumero(n)} ${n === 1 ? singular : p}`;
}

/**
 * Tiempo relativo en palabras. Menos de una hora en minutos; el mismo día en horas;
 * si no, por días civiles («ayer», «mañana», «hace 9 días»), luego meses y años.
 * @param {string} instante @param {string} ahora
 */
export function formatoRelativo(instante, ahora) {
  if (!instante || !ahora) return VACIO;
  const min = diferenciaMinutos(ahora, instante); // > 0 futuro
  const abs = Math.abs(min);
  const envolver = (/** @type {string} */ s) => (min < 0 ? `hace ${s}` : `en ${s}`);
  if (abs < 1) return 'ahora mismo';
  if (abs < 60) return envolver(pluralizar(Math.floor(abs), 'minuto'));
  const dias = diferenciaDias(ahora, instante);
  if (dias === 0) return envolver(pluralizar(Math.floor(abs / 60), 'hora'));
  if (dias === -1) return 'ayer';
  if (dias === 1) return 'mañana';
  const d = Math.abs(dias);
  if (d < 45) return envolver(pluralizar(d, 'día'));
  if (d < 365) return envolver(pluralizar(Math.round(d / 30.44), 'mes', 'meses'));
  return envolver(pluralizar(Math.floor(d / 365.25), 'año'));
}

/**
 * '+573005550142' → '+57 300 555 0142'. Diez dígitos sin indicativo se asumen de Colombia.
 * Lo que no se reconoce se devuelve tal cual.
 * @param {string|null|undefined} e164
 */
export function formatoTelefono(e164) {
  if (!e164) return VACIO;
  const crudo = String(e164).trim();
  const d = crudo.replace(/\D/g, '');
  let nacional = null;
  if (d.length === 12 && d.startsWith('57')) nacional = d.slice(2);
  else if (d.length === 10 && !crudo.startsWith('+')) nacional = d;
  if (!nacional) return crudo;
  return `+57 ${nacional.slice(0, 3)} ${nacional.slice(3, 6)} ${nacional.slice(6)}`;
}
