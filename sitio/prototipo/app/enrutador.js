// @ts-check
/**
 * Enrutador por hash. Dueño: coordinador (PV-00).
 *
 * - Rutas `#/clientes/CLI-0042?segmento=dormidos`. La tabla vive en `app/rutas.js`.
 * - `ubicacion` es una señal con la ruta resuelta y el módulo de la vista ya cargado.
 * - Cambios de ruta con `document.startViewTransition` si el navegador la soporta y hay animaciones.
 * - Las funciones puras (`compilarPatron`, `coincidir`, `analizarHash`, `construir`) se prueban en Node.
 *
 * API para vistas y marco:
 *   import { navegar, enlace, ubicacion } from '../../app/enrutador.js';
 *   html`<a href=${enlace('/clientes/' + id)}>…</a>`;   navegar('/clientes?segmento=dormidos');
 */
import { signal } from '../vendor/signals-core@1.14.5/signals-core.mjs';

/**
 * @typedef {import('../contratos/vistas.js').DefRuta} DefRuta
 * @typedef {{
 *   version: number, camino: string, consulta: Record<string,string>, ruta: DefRuta|null,
 *   params: Record<string,string>, modulo: {default: Function, meta?: any}|null, error: Error|null
 * }} Ubicacion
 */

/** @param {string} patron */
export function compilarPatron(patron) {
  const claves = [];
  const segmentos = patron.split('/').filter(Boolean);
  const fuente = segmentos.map((s) => {
    if (s.startsWith(':')) { claves.push(s.slice(1)); return '/([^/]+)'; }
    return '/' + s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }).join('');
  return {
    regex: new RegExp(`^${fuente || '/'}/?$`),
    claves,
    estaticos: segmentos.filter((s) => !s.startsWith(':')).length,
  };
}

const compilados = new WeakMap();
/** @param {DefRuta} ruta */
function compilado(ruta) {
  let c = compilados.get(ruta);
  if (!c) { c = compilarPatron(ruta.patron); compilados.set(ruta, c); }
  return c;
}

/**
 * Busca la ruta que coincide. Gana la de más segmentos estáticos (así `/clientes/revisar`
 * gana a `/clientes/:id` sin depender del orden).
 * @param {DefRuta[]} rutas @param {string} camino
 * @returns {{ruta: DefRuta, params: Record<string,string>}|null}
 */
export function coincidir(rutas, camino) {
  let mejor = null;
  for (const ruta of rutas) {
    const c = compilado(ruta);
    const m = c.regex.exec(camino);
    if (!m) continue;
    if (mejor && mejor.estaticos >= c.estaticos) continue;
    const params = {};
    c.claves.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
    mejor = { ruta, params, estaticos: c.estaticos };
  }
  return mejor && { ruta: mejor.ruta, params: mejor.params };
}

/**
 * @param {string} hash  `#/clientes?segmento=x` (con o sin `#`)
 * @returns {{camino: string, consulta: Record<string,string>}}
 */
export function analizarHash(hash) {
  const limpio = (hash || '').replace(/^#/, '') || '/';
  const [caminoCrudo, query = ''] = limpio.split('?');
  const camino = ('/' + caminoCrudo.replace(/^\/+/, '')).replace(/(.)\/+$/, '$1');
  return { camino, consulta: Object.fromEntries(new URLSearchParams(query)) };
}

/**
 * Construye un camino a partir de un patrón.
 * @param {string} patron @param {Record<string,string|number>} [params] @param {Record<string,any>} [consulta]
 */
export function construir(patron, params = {}, consulta = {}) {
  const camino = patron.replace(/:(\w+)/g, (_, k) => {
    if (params[k] === undefined) throw new Error(`Falta el parámetro ${k} para ${patron}`);
    return encodeURIComponent(String(params[k]));
  });
  const q = new URLSearchParams(Object.entries(consulta).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)])).toString();
  return q ? `${camino}?${q}` : camino;
}

/** href para un camino interno: `enlace('/clientes')` → `#/clientes`. */
export const enlace = (camino) => '#' + (camino.startsWith('/') ? camino : '/' + camino);

/** @type {import('../vendor/signals-core@1.14.5/signals-core.mjs').Signal<Ubicacion>} */
export const ubicacion = signal({ version: 0, camino: '', consulta: {}, ruta: null, params: {}, modulo: null, error: null });

/** @type {DefRuta[]} */
let tabla = [];
/** @type {DefRuta|null} */
let rutaNoEncontrada = null;
let usarTransiciones = false;
let turno = 0;
/** @type {{version: number, resolver: () => void}[]} */
let esperas = [];
/** @type {Map<DefRuta, Promise<any>>} */
const cacheModulos = new Map();

/** El componente raíz llama a esto cuando terminó de pintar la versión `v`. */
export function marcarPintada(v) {
  const listas = esperas.filter((e) => e.version <= v);
  esperas = esperas.filter((e) => e.version > v);
  listas.forEach((e) => e.resolver());
}

/** Promesa que se cumple cuando se pinte la versión `v` (o una posterior), con tope de 3 s. */
function esperarPintado(v) {
  return new Promise((resolver) => {
    const entrada = { version: v, resolver };
    esperas.push(entrada);
    setTimeout(() => {
      if (!esperas.includes(entrada)) return;
      esperas = esperas.filter((e) => e !== entrada);
      console.warn('La vista tardó más de 3 s en pintarse.');
      resolver();
    }, 3000);
  });
}

/** @param {DefRuta} ruta */
function cargarModulo(ruta) {
  if (!cacheModulos.has(ruta)) {
    const p = /** @type {() => Promise<any>} */ (ruta.cargar)();
    cacheModulos.set(ruta, p);
    p.catch(() => cacheModulos.delete(ruta));
  }
  return /** @type {Promise<any>} */ (cacheModulos.get(ruta));
}

async function resolver() {
  const mio = ++turno;
  const { camino, consulta } = analizarHash(location.hash);
  const hallada = coincidir(tabla, camino);
  if (hallada?.ruta.redirigir) {
    history.replaceState(null, '', enlace(hallada.ruta.redirigir));
    return resolver();
  }
  const ruta = hallada?.ruta || rutaNoEncontrada;
  const params = hallada?.params || {};
  let modulo = null;
  let error = null;
  try {
    modulo = ruta ? await cargarModulo(ruta) : null;
  } catch (e) {
    error = /** @type {Error} */ (e);
    console.error(`No se pudo cargar la vista de ${camino}`, e);
  }
  if (mio !== turno) return; // llegó una navegación más reciente
  const siguiente = { version: ubicacion.peek().version + 1, camino, consulta, ruta, params, modulo, error };
  const titulo = typeof modulo?.meta?.titulo === 'function' ? modulo.meta.titulo(params) : ruta?.titulo;
  const aplicar = () => {
    ubicacion.value = siguiente;
    document.title = titulo ? `${titulo} · MR. PEZ` : 'MR. PEZ';
    return esperarPintado(siguiente.version);
  };
  const documento = /** @type {any} */ (document);
  if (usarTransiciones && typeof documento.startViewTransition === 'function' && siguiente.version > 1) {
    await documento.startViewTransition(aplicar).finished.catch(() => {});
  } else {
    await aplicar();
  }
}

/**
 * Arranca el enrutador. Resuelve cuando la primera vista está pintada.
 * @param {DefRuta[]} rutas
 * @param {{transiciones?: boolean, noEncontrada?: DefRuta}} [opciones]
 */
export function iniciarEnrutador(rutas, opciones = {}) {
  tabla = rutas;
  rutaNoEncontrada = opciones.noEncontrada || null;
  usarTransiciones = !!opciones.transiciones;
  addEventListener('hashchange', () => { resolver(); });
  return resolver();
}

/**
 * Navega a un camino interno (`/clientes/CLI-0042`). Resuelve cuando la vista está pintada.
 * @param {string} destino @param {{reemplazar?: boolean}} [opciones]
 */
export function navegar(destino, opciones = {}) {
  const hash = enlace(destino);
  if (hash === location.hash || (hash === '#/' && !location.hash)) return Promise.resolve();
  const espera = esperarPintado(ubicacion.peek().version + 1); // la siguiente vista pintada
  if (opciones.reemplazar) { history.replaceState(null, '', hash); resolver(); } else { location.hash = hash; }
  return espera;
}

/** Vuelve atrás en el historial. */
export const atras = () => history.back();
