// @ts-check
/**
 * Azar reproducible con semilla de texto (generador sfc32 sembrado con cyrb128).
 * La misma semilla da siempre la misma secuencia, en Node y en el navegador. Dueño: PV-01.
 */

/**
 * Hash de 32 bits sin signo (FNV-1a sobre unidades UTF-16).
 * @param {string} texto
 */
export function hashCadena(texto) {
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i += 1) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Cuatro palabras de 32 bits para sembrar sfc32. @param {string} texto */
function cyrb128(texto) {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0, k; i < texto.length; i += 1) {
    k = texto.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4; h2 ^= h1; h3 ^= h1; h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

/**
 * @typedef {{
 *   semilla: string,
 *   siguiente: () => number,
 *   entero: (min: number, max: number) => number,
 *   elegir: <T>(lista: T[]) => T,
 *   elegirPonderado: <T>(lista: T[], pesos: number[]) => T,
 *   barajar: <T>(lista: T[]) => T[],
 *   normal: (media?: number, desv?: number) => number,
 *   bernoulli: (p: number) => boolean,
 *   derivar: (sufijo: string) => Azar,
 * }} Azar
 */

/**
 * @param {string} semilla
 * @returns {Azar}
 */
export function crearAzar(semilla) {
  const texto = String(semilla);
  let [a, b, c, d] = cyrb128(texto);

  const crudo = () => {
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
    let t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return t >>> 0;
  };
  for (let i = 0; i < 15; i += 1) crudo(); // calentamiento

  /** Número en [0, 1). */
  const siguiente = () => crudo() / 4294967296;

  /** Entero en [min, max], ambos incluidos. @param {number} min @param {number} max */
  const entero = (min, max) => {
    const lo = Math.ceil(Math.min(min, max));
    const hi = Math.floor(Math.max(min, max));
    return lo + Math.floor(siguiente() * (hi - lo + 1));
  };

  /** @template T @param {T[]} lista @returns {T} */
  const elegir = (lista) => {
    if (!lista || lista.length === 0) throw new RangeError('No se puede elegir de una lista vacía');
    return lista[Math.floor(siguiente() * lista.length)];
  };

  /** @template T @param {T[]} lista @param {number[]} pesos @returns {T} */
  const elegirPonderado = (lista, pesos) => {
    if (!lista || lista.length === 0) throw new RangeError('No se puede elegir de una lista vacía');
    const total = pesos.reduce((s, p) => s + Math.max(0, p || 0), 0);
    if (total <= 0) return elegir(lista);
    let r = siguiente() * total;
    for (let i = 0; i < lista.length; i += 1) {
      r -= Math.max(0, pesos[i] || 0);
      if (r < 0) return lista[i];
    }
    return lista[lista.length - 1];
  };

  /** Copia barajada (Fisher–Yates); no modifica la lista original. @template T @param {T[]} lista */
  const barajar = (lista) => {
    const copia = [...lista];
    for (let i = copia.length - 1; i > 0; i -= 1) {
      const j = Math.floor(siguiente() * (i + 1));
      [copia[i], copia[j]] = [copia[j], copia[i]];
    }
    return copia;
  };

  /** Normal por Box–Muller (consume dos números por llamada). */
  const normal = (media = 0, desv = 1) => {
    const u = 1 - siguiente(); // (0, 1]
    const v = siguiente();
    return media + desv * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };

  /** @param {number} p probabilidad 0..1 */
  const bernoulli = (p) => siguiente() < p;

  /** Generador independiente y estable: no depende de cuántos números se hayan consumido. */
  const derivar = (/** @type {string} */ sufijo) => crearAzar(`${texto}/${sufijo}`);

  return { semilla: texto, siguiente, entero, elegir, elegirPonderado, barajar, normal, bernoulli, derivar };
}
