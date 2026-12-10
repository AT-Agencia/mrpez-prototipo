// @ts-check
/**
 * Identificadores legibles (`CLI-0042`), tokens de enlace y códigos de bono. Dueño: PV-01.
 */

/** Minúsculas y dígitos sin caracteres que se confunden (0/o, 1/l/i). */
export const ALFABETO_TOKEN = 'abcdefghjkmnpqrstuvwxyz23456789';
/** Mayúsculas y dígitos sin caracteres que se confunden, para dictar en mostrador. */
export const ALFABETO_CODIGO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/**
 * @param {string} prefijo p. ej. 'CLI'
 * @param {number} n entero positivo
 * @returns {string} 'CLI-0042' (mínimo 4 dígitos)
 */
export function crearId(prefijo, n) {
  if (!Number.isInteger(n) || n < 0) throw new RangeError(`Número de identificador no válido: ${n}`);
  return `${prefijo}-${String(n).padStart(4, '0')}`;
}

/** 'CLI-0042' → 'CLI'. @param {string} id */
export function prefijoDe(id) {
  const i = String(id).lastIndexOf('-');
  return i < 0 ? '' : String(id).slice(0, i);
}

/** 'CLI-0042' → 42; `null` si el identificador no termina en número. @param {string} id */
export function numeroDe(id) {
  const m = /-(\d+)$/.exec(String(id));
  return m ? Number(m[1]) : null;
}

/**
 * @param {{entero: (min: number, max: number) => number}} azar
 * @param {string} alfabeto @param {number} n
 */
const tomar = (azar, alfabeto, n) => {
  let s = '';
  for (let i = 0; i < n; i += 1) s += alfabeto[azar.entero(0, alfabeto.length - 1)];
  return s;
};

/**
 * Token para enlaces públicos.
 * @param {{entero: (min: number, max: number) => number}} azar generador de `azar.js`
 * @param {number} [longitud]
 */
export function crearToken(azar, longitud = 12) {
  return tomar(azar, ALFABETO_TOKEN, longitud);
}

/**
 * Código de bono legible en mostrador: 'PEZ-7K3M-Q9'.
 * @param {{entero: (min: number, max: number) => number}} azar
 */
export function crearCodigoBono(azar) {
  return `PEZ-${tomar(azar, ALFABETO_CODIGO, 4)}-${tomar(azar, ALFABETO_CODIGO, 2)}`;
}
