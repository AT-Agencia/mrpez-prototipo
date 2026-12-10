// @ts-check
/**
 * Escalas y geometría de los gráficos (PV-04). Funciones puras SIN Preact: se prueban en Node
 * (`pruebas/ui/escalas.test.mjs`). Contrato: `ESCALAS` en `contratos/ui.js`.
 */

/**
 * Escala lineal continua. `escala(v)` → px; `escala.invertir(px)` → v.
 * Con dominio degenerado (min = max) devuelve el centro del rango.
 * @param {[number, number]} dominio @param {[number, number]} rango
 */
export function escalaLineal(dominio, rango) {
  const [d0, d1] = dominio;
  const [r0, r1] = rango;
  const ancho = d1 - d0;
  /** @param {number} v */
  const escala = (v) => (ancho === 0 ? (r0 + r1) / 2 : r0 + ((v - d0) / ancho) * (r1 - r0));
  escala.invertir = (/** @type {number} */ px) => (r1 === r0 ? d0 : d0 + ((px - r0) / (r1 - r0)) * ancho);
  escala.dominio = /** @type {[number, number]} */ ([d0, d1]);
  escala.rango = /** @type {[number, number]} */ ([r0, r1]);
  return escala;
}

/** Días desde 1970-01-01 de una FechaCivil `AAAA-MM-DD` (o un instante ISO; usa su fecha civil). @param {string} fecha */
export function diaJuliano(fecha) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(fecha));
  if (!m) throw new TypeError(`Fecha civil no válida: ${fecha}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000;
}

/** Inverso de `diaJuliano`. @param {number} dia */
export function fechaDeDia(dia) {
  const d = new Date(Math.round(dia) * 86400000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/**
 * Escala de tiempo sobre fechas civiles (días enteros, sin zona horaria).
 * @param {[string, string]} dominio @param {[number, number]} rango
 */
export function escalaTiempo(dominio, rango) {
  const lineal = escalaLineal([diaJuliano(dominio[0]), diaJuliano(dominio[1])], rango);
  /** @param {string} fecha */
  const escala = (fecha) => lineal(diaJuliano(fecha));
  escala.invertir = (/** @type {number} */ px) => fechaDeDia(lineal.invertir(px));
  escala.dominio = dominio;
  escala.rango = rango;
  return escala;
}

/** Paso «bonito» (1, 2, 2,5, 5 × 10^n) para cubrir `ancho` en unas `cantidad` divisiones. */
function pasoBonito(ancho, cantidad) {
  const crudo = ancho / Math.max(1, cantidad);
  const potencia = 10 ** Math.floor(Math.log10(crudo));
  const fraccion = crudo / potencia;
  const base = fraccion <= 1 ? 1 : fraccion <= 2 ? 2 : fraccion <= 2.5 ? 2.5 : fraccion <= 5 ? 5 : 10;
  return base * potencia;
}

/**
 * Marcas de eje «bonitas» que CUBREN [min, max] (la primera ≤ min y la última ≥ max).
 * Con min = max devuelve un intervalo alrededor del valor (o [0, 1] si es 0).
 * @param {number} min @param {number} max @param {number} [cantidad]
 * @returns {number[]}
 */
export function ticksBonitos(min, max, cantidad = 5) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (min > max) [min, max] = [max, min];
  if (min === max) {
    if (min === 0) return [0, 1];
    const p = pasoBonito(Math.abs(min), 2);
    min = min > 0 ? 0 : min - p;
    max = max < 0 ? 0 : max + (max > 0 ? 0 : p);
    if (min === max) max = min + p;
  }
  const paso = pasoBonito(max - min, cantidad);
  const inicio = Math.floor(min / paso + 1e-9) * paso;
  const fin = Math.ceil(max / paso - 1e-9) * paso;
  const decimales = Math.max(0, -Math.floor(Math.log10(paso) + 1e-9) + (paso % 1 ? 1 : 0));
  const salida = [];
  for (let v = inicio, i = 0; v <= fin + paso * 1e-6 && i < 100; i++, v = inicio + i * paso) {
    salida.push(Number(v.toFixed(Math.min(10, decimales + 2))));
  }
  return salida;
}

/**
 * Apila series. `series[i][j]` = valor de la serie i en la categoría j. Devuelve la misma forma
 * con `[inicio, fin]`. Los positivos se apilan hacia arriba desde 0 y los negativos hacia abajo.
 * Los valores ausentes (null/NaN) cuentan como 0.
 * @param {number[][]} series
 * @returns {[number, number][][]}
 */
export function apilar(series) {
  const categorias = Math.max(0, ...series.map((s) => s.length));
  const arriba = new Array(categorias).fill(0);
  const abajo = new Array(categorias).fill(0);
  return series.map((s) => {
    const fila = /** @type {[number, number][]} */ ([]);
    for (let j = 0; j < categorias; j++) {
      const v = Number.isFinite(s[j]) ? s[j] : 0;
      if (v >= 0) { fila.push([arriba[j], arriba[j] + v]); arriba[j] += v; }
      else { fila.push([abajo[j] + v, abajo[j]]); abajo[j] += v; }
    }
    return fila;
  });
}

/**
 * Normaliza series apiladas a fracciones del total por categoría (0..1). Categorías con total 0 quedan en 0.
 * @param {number[][]} series
 */
export function normalizar(series) {
  const categorias = Math.max(0, ...series.map((s) => s.length));
  const totales = new Array(categorias).fill(0);
  series.forEach((s) => s.forEach((v, j) => { totales[j] += Math.max(0, Number.isFinite(v) ? v : 0); }));
  return series.map((s) => s.map((v, j) => (totales[j] ? Math.max(0, Number.isFinite(v) ? v : 0) / totales[j] : 0)));
}

/**
 * Escala de bandas (categorías). `escala(i)` → inicio de la banda; `escala.banda` → ancho.
 * @param {number} cantidad @param {[number, number]} rango @param {number} [relleno] fracción 0..1 entre bandas
 */
export function escalaBandas(cantidad, rango, relleno = 0.3) {
  const [r0, r1] = rango;
  const n = Math.max(1, cantidad);
  const paso = (r1 - r0) / (n + relleno);
  const banda = paso * (1 - relleno);
  const escala = (/** @type {number} */ i) => r0 + paso * relleno + i * paso;
  escala.banda = banda;
  escala.paso = paso;
  return escala;
}

/**
 * Dominio de valores para un eje que empieza en cero (las barras siempre parten de 0).
 * @param {number[]} valores
 * @returns {[number, number]}
 */
export function dominioDesdeCero(valores) {
  const finitos = valores.filter(Number.isFinite);
  const min = Math.min(0, ...finitos);
  const max = Math.max(0, ...finitos);
  return [min, max === min ? min + 1 : max];
}

/**
 * Trazo SVG de una línea por puntos (segmentos rectos; los huecos `null` cortan la línea).
 * @param {{x:number, y:number|null}[]} puntos
 */
export function trazoLinea(puntos) {
  let d = '';
  let abierto = false;
  for (const p of puntos) {
    if (p.y == null || !Number.isFinite(p.y)) { abierto = false; continue; }
    d += `${abierto ? 'L' : 'M'}${redondear(p.x)},${redondear(p.y)}`;
    abierto = true;
  }
  return d;
}

/**
 * Trazo SVG del área bajo una línea hasta `base` (px). Ignora huecos uniendo los extremos.
 * @param {{x:number, y:number|null}[]} puntos @param {number} base
 */
export function trazoArea(puntos, base) {
  const validos = puntos.filter((p) => p.y != null && Number.isFinite(p.y));
  if (!validos.length) return '';
  const linea = validos.map((p, i) => `${i ? 'L' : 'M'}${redondear(p.x)},${redondear(/** @type {number} */ (p.y))}`).join('');
  return `${linea}L${redondear(validos[validos.length - 1].x)},${redondear(base)}L${redondear(validos[0].x)},${redondear(base)}Z`;
}

/**
 * Arco de anillo entre dos ángulos (radianes, 0 = arriba, sentido horario).
 * @param {number} cx @param {number} cy @param {number} rExt @param {number} rInt @param {number} a0 @param {number} a1
 */
export function trazoArco(cx, cy, rExt, rInt, a0, a1) {
  const total = a1 - a0;
  if (total <= 0) return '';
  // Un anillo completo no se puede dibujar con un único arco: se parte en dos.
  if (total >= Math.PI * 2 - 1e-6) {
    const medio = a0 + Math.PI;
    return trazoArco(cx, cy, rExt, rInt, a0, medio) + trazoArco(cx, cy, rExt, rInt, medio, a0 + Math.PI * 2 - 1e-6);
  }
  const punto = (r, a) => [cx + r * Math.sin(a), cy - r * Math.cos(a)].map(redondear);
  const grande = total > Math.PI ? 1 : 0;
  const [x0, y0] = punto(rExt, a0);
  const [x1, y1] = punto(rExt, a1);
  const [x2, y2] = punto(rInt, a1);
  const [x3, y3] = punto(rInt, a0);
  return `M${x0},${y0}A${rExt},${rExt} 0 ${grande} 1 ${x1},${y1}L${x2},${y2}A${rInt},${rInt} 0 ${grande} 0 ${x3},${y3}Z`;
}

/**
 * Nivel de una escala secuencial de `niveles` pasos para un valor en [min, max]. null → null.
 * @param {number|null} v @param {number} min @param {number} max @param {number} [niveles]
 */
export function nivelSecuencial(v, min, max, niveles = 6) {
  if (v == null || !Number.isFinite(v)) return null;
  if (max <= min) return niveles - 1;
  const t = Math.min(1, Math.max(0, (v - min) / (max - min)));
  return Math.min(niveles - 1, Math.floor(t * niveles));
}

/** Índice del valor más cercano a `x` en una lista ordenada de posiciones. @param {number[]} posiciones @param {number} x */
export function masCercano(posiciones, x) {
  let mejor = 0;
  let distancia = Infinity;
  posiciones.forEach((p, i) => { const d = Math.abs(p - x); if (d < distancia) { distancia = d; mejor = i; } });
  return mejor;
}

/** @param {number} v */
function redondear(v) {
  return Math.round(v * 100) / 100;
}
