// @ts-check
/**
 * Utilidades de texto: búsqueda tolerante a tildes, iniciales y variables de plantilla. Dueño: PV-01.
 */

/** Minúsculas, sin tildes ni diéresis (la ñ pasa a n), espacios simples y sin bordes. @param {any} texto */
export function normalizarTexto(texto) {
  if (texto == null) return '';
  return String(texto)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** @param {any} v @returns {string} */
const aplanar = (v) => {
  if (v == null) return '';
  if (Array.isArray(v)) return v.map(aplanar).join(' ');
  if (typeof v === 'object') return Object.values(v).map(aplanar).join(' ');
  return String(v);
};
/** @param {string} s */
const soloDigitos = (s) => s.replace(/\D/g, '');

/**
 * ¿Todas las palabras de la consulta aparecen en el texto? Ignora mayúsculas y tildes.
 * Una consulta numérica compara solo dígitos, así «300 555 0142» encuentra «+57 300 555 0142».
 * El texto puede ser una cadena, una lista o un objeto (se buscan sus valores).
 * Una consulta vacía coincide con todo.
 * @param {any} texto @param {string} consulta
 */
export function coincideBusqueda(texto, consulta) {
  const q = normalizarTexto(consulta);
  if (!q) return true;
  const plano = aplanar(texto);
  const t = normalizarTexto(plano);
  if (q.split(' ').every((p) => t.includes(p))) return true;
  const digitos = soloDigitos(q);
  if (digitos.length >= 3 && /^[\d\s+().-]+$/.test(q)) return soloDigitos(plano).includes(digitos);
  return false;
}

const PARTICULAS = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e']);
/** @param {any} nombre @returns {string[]} */
const palabras = (nombre) => String(nombre ?? '').trim().split(/\s+/).filter(Boolean);
/** @param {string} p */
const capital = (p) => p.charAt(0).toLocaleUpperCase('es') + p.slice(1).toLocaleLowerCase('es');

/** 'Laura Gómez Ruiz' → 'LG'; 'María de los Ángeles' → 'MÁ'. @param {string} nombre */
export function iniciales(nombre) {
  const p = palabras(nombre).filter((w) => !PARTICULAS.has(w.toLowerCase()));
  return p.slice(0, 2).map((w) => w.charAt(0).toLocaleUpperCase('es')).join('');
}

/** 'laura gómez' → 'Laura'. @param {string} nombre */
export function nombreDePila(nombre) {
  const p = palabras(nombre);
  return p.length ? capital(p[0]) : '';
}

/**
 * Rellena `{{variable}}` (también `{{ variable }}` y `{{1}}`). Lo que falta se deja tal cual en el
 * texto y se informa en `faltantes` (sin repetir, en orden de aparición) para que quien envía decida.
 * @param {string} cuerpo
 * @param {Record<string, any>|any[]} [variables]
 * @returns {{texto: string, faltantes: string[]}}
 */
export function rellenarVariables(cuerpo, variables = {}) {
  /** @type {string[]} */
  const faltantes = [];
  const fuente = /** @type {Record<string, any>} */ (variables || {});
  const texto = String(cuerpo ?? '').replace(/\{\{\s*([\p{L}\p{N}_.-]+)\s*\}\}/gu, (todo, nombre) => {
    const valor = Array.isArray(variables)
      ? (/^\d+$/.test(nombre) ? variables[Number(nombre) - 1] : undefined)
      : fuente[nombre];
    if (valor == null || String(valor).trim() === '') {
      if (!faltantes.includes(nombre)) faltantes.push(nombre);
      return todo;
    }
    return String(valor);
  });
  return { texto, faltantes };
}
