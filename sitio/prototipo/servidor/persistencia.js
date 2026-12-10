// @ts-check
/**
 * Persistencia del mundo. Dueño: PV-02. Firmas: `contratos/servidor.js` (Persistencia).
 *
 * Adaptadores con la misma interfaz:
 * - `memoria`: para Node, las pruebas y el modo prueba (copias con `structuredClone`).
 * - `indexeddb`: ADAPTADOR CON DOM. Base `mrpez-v2`, almacenes `instantaneas` y `blobs`.
 *
 * También aquí (DOM, con alternativa sin efecto en Node):
 * - `crearGuardadoDiferido`: guarda la instantánea 400 ms después de la última confirmación.
 * - `tomarPestana`: Web Lock de una sola pestaña activa; otra pestaña puede «usar aquí» y quitarlo.
 */

const NOMBRE_BD = 'mrpez-v2';
const VERSION_BD = 1;

/**
 * @typedef {import('../contratos/servidor.js').Persistencia} Persistencia
 */

/** @returns {Persistencia & {tipo:'memoria'}} */
export function crearPersistenciaMemoria() {
  /** @type {Map<string, any>} */
  const instantaneas = new Map();
  /** @type {Map<string, Blob>} */
  const blobs = new Map();
  return {
    tipo: 'memoria',
    async leer(clave) { return instantaneas.has(clave) ? structuredClone(instantaneas.get(clave)) : null; },
    async guardar(clave, datos) { instantaneas.set(clave, structuredClone(datos)); },
    async leerBlob(clave) { return blobs.get(clave) ?? null; },
    async guardarBlob(clave, blob) { blobs.set(clave, blob); },
    async borrarTodo() { instantaneas.clear(); blobs.clear(); },
  };
}

/** ¿Hay IndexedDB en este entorno? */
export const hayIndexedDb = () => typeof globalThis.indexedDB !== 'undefined' && globalThis.indexedDB !== null;

/**
 * ADAPTADOR CON DOM (IndexedDB).
 * @param {{nombre?: string}} [opciones]
 * @returns {Persistencia & {tipo:'indexeddb'}}
 */
export function crearPersistenciaIndexedDb(opciones = {}) {
  const nombre = opciones.nombre || NOMBRE_BD;
  /** @type {Promise<IDBDatabase>|null} */
  let abierta = null;

  /** @returns {Promise<IDBDatabase>} */
  function bd() {
    if (!abierta) {
      abierta = new Promise((resolver, rechazar) => {
        const solicitud = globalThis.indexedDB.open(nombre, VERSION_BD);
        solicitud.onupgradeneeded = () => {
          const db = solicitud.result;
          if (!db.objectStoreNames.contains('instantaneas')) db.createObjectStore('instantaneas');
          if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
        };
        solicitud.onsuccess = () => resolver(solicitud.result);
        solicitud.onerror = () => rechazar(solicitud.error);
      });
    }
    return abierta;
  }

  /**
   * @param {'instantaneas'|'blobs'} almacen @param {'readonly'|'readwrite'} modo
   * @param {(s:IDBObjectStore) => IDBRequest|void} fn
   */
  async function operar(almacen, modo, fn) {
    const db = await bd();
    return new Promise((resolver, rechazar) => {
      const tx = db.transaction(almacen, modo);
      const solicitud = fn(tx.objectStore(almacen));
      tx.oncomplete = () => resolver(solicitud ? solicitud.result : undefined);
      tx.onerror = () => rechazar(tx.error);
      tx.onabort = () => rechazar(tx.error);
    });
  }

  return {
    tipo: 'indexeddb',
    async leer(clave) { return (await operar('instantaneas', 'readonly', (s) => s.get(clave))) ?? null; },
    async guardar(clave, datos) { await operar('instantaneas', 'readwrite', (s) => s.put(datos, clave)); },
    async leerBlob(clave) { return (await operar('blobs', 'readonly', (s) => s.get(clave))) ?? null; },
    async guardarBlob(clave, blob) { await operar('blobs', 'readwrite', (s) => s.put(blob, clave)); },
    async borrarTodo() {
      await operar('instantaneas', 'readwrite', (s) => { s.clear(); });
      await operar('blobs', 'readwrite', (s) => { s.clear(); });
    },
  };
}

/**
 * @param {'indexeddb'|'memoria'} [tipo]  Sin tipo: IndexedDB si existe, si no memoria.
 * @returns {Persistencia & {tipo:string}}
 */
export function crearPersistencia(tipo) {
  if (tipo === 'memoria') return crearPersistenciaMemoria();
  if (tipo === 'indexeddb' || hayIndexedDb()) {
    if (!hayIndexedDb()) return crearPersistenciaMemoria();
    return crearPersistenciaIndexedDb();
  }
  return crearPersistenciaMemoria();
}

/**
 * Guardado con retardo: cada `programar()` reinicia la espera; pasados `retardoMs` sin cambios se
 * guarda lo que devuelva `obtener()`. `vaciar()` guarda ya lo pendiente. Un guardado que falla deja
 * el cambio como pendiente (no se pierde en silencio).
 * @param {{
 *   persistencia: Persistencia, clave: () => string, obtener: () => Record<string, any[]>,
 *   retardoMs?: number, activo?: () => boolean,
 *   temporizador?: {setTimeout: typeof setTimeout, clearTimeout: typeof clearTimeout},
 *   alError?: (e:any) => void,
 * }} opciones
 */
export function crearGuardadoDiferido(opciones) {
  const { persistencia, clave, obtener, retardoMs = 400, activo = () => true, temporizador = globalThis, alError } = opciones;
  /** @type {any} */
  let espera = null;
  let pendiente = false;
  /** @type {Promise<void>} */
  let enCurso = Promise.resolve();

  async function guardarAhora() {
    espera = null;
    if (!pendiente || !activo()) return;
    pendiente = false;
    const datos = obtener();
    // Si la escritura falla, lo pendiente sigue pendiente: el próximo `vaciar()` (o cambio) lo reintenta.
    enCurso = enCurso.then(() => persistencia.guardar(clave(), datos)).catch((e) => { pendiente = true; alError?.(e); });
    await enCurso;
  }

  return {
    programar() {
      pendiente = true;
      if (espera) temporizador.clearTimeout(espera);
      espera = temporizador.setTimeout(() => { guardarAhora(); }, retardoMs);
    },
    async vaciar() {
      if (espera) temporizador.clearTimeout(espera);
      await guardarAhora();
      await enCurso;
    },
    cancelar() {
      if (espera) temporizador.clearTimeout(espera);
      espera = null;
      pendiente = false;
    },
  };
}

/**
 * ADAPTADOR CON DOM (Web Locks). Toma el bloqueo de pestaña activa sin esperar.
 * Sin Web Locks (Node, navegadores antiguos) la pestaña se considera activa.
 * @param {{nombre?: string, alCambiar?: (activa:boolean) => void}} [opciones]
 * @returns {Promise<{activa: boolean, usarAqui: () => Promise<boolean>, soltar: () => void}>}
 */
export async function tomarPestana(opciones = {}) {
  const nombre = opciones.nombre || 'mrpez-v2-pestana';
  const locks = /** @type {any} */ (globalThis.navigator)?.locks;
  if (!locks?.request) return { activa: true, usarAqui: async () => true, soltar: () => {} };

  /** @type {(() => void)|null} */
  let soltarActual = null;
  let activa = false;

  /** @param {boolean} v */
  const fijar = (v) => { if (activa !== v) { activa = v; opciones.alCambiar?.(v); } estado.activa = v; };

  /** @param {Record<string, any>} op @returns {Promise<boolean>} */
  function pedir(op) {
    return new Promise((resolver) => {
      locks.request(nombre, op, (/** @type {any} */ lock) => {
        if (!lock) { resolver(false); return undefined; }
        resolver(true);
        // Se mantiene mientras la promesa no se resuelva.
        return new Promise((liberar) => { soltarActual = () => liberar(undefined); });
      }).catch(() => {
        // Otra pestaña usó «usar aquí» (steal): este bloqueo se perdió.
        soltarActual = null;
        fijar(false);
      });
    });
  }

  const estado = {
    activa: false,
    async usarAqui() {
      const ok = await pedir({ steal: true });
      fijar(ok);
      return ok;
    },
    soltar() { soltarActual?.(); soltarActual = null; fijar(false); },
  };
  fijar(await pedir({ ifAvailable: true }));
  return estado;
}
