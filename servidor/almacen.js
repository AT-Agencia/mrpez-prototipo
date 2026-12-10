// @ts-check
/**
 * Almacén transaccional en memoria. Dueño: PV-02. Firmas: `contratos/servidor.js` (Almacen, Transaccion).
 *
 * - Colecciones de `contratos/entidades.js` (ESQUEMAS) indexadas por `id` y por sus índices declarados.
 * - Toda escritura va dentro de `tx(fn)`: los cambios y los eventos se acumulan en una capa propia de la
 *   transacción y se confirman juntos; si `fn` lanza, no se aplica nada y el error se relanza.
 * - Las transacciones se serializan (una cola). Los eventos se publican en el bus DESPUÉS de confirmar
 *   y de liberar la cola; la promesa de `tx` se resuelve cuando los suscriptores terminaron.
 *   Por eso NUNCA se llama a `almacen.tx` desde dentro de otra transacción (se bloquearía): dentro de una
 *   transacción se trabaja con su `t`.
 * - Las entidades guardadas están congeladas: no se mutan, se actualizan con `t.actualizar`.
 * - Optimismo: `actualizar(col, id, parche, versionEsperada)` falla con `CONFLICTO_VERSION` si la versión
 *   guardada no es la esperada.
 */
import { signal } from '../vendor/signals-core@1.14.5/signals-core.mjs';
import { ESQUEMAS, COLECCIONES, validarEntidad } from '../contratos/entidades.js';
import { validarEvento } from '../contratos/eventos.js';
import { crearId, numeroDe } from '../nucleo/ids.js';

/** Error tipado del almacén y del servidor. `codigo`: ERRORES_ALMACEN o un código de `CODIGOS_ERROR`. */
export class ErrorAlmacen extends Error {
  /** @param {string} codigo @param {string} [mensaje] @param {any} [detalles] */
  constructor(codigo, mensaje, detalles) {
    super(mensaje || codigo);
    this.name = 'ErrorAlmacen';
    this.codigo = codigo;
    this.detalles = detalles;
  }
}

/** Congela en profundidad objetos y listas planos. @template T @param {T} v @returns {T} */
export function congelar(v) {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    const proto = Object.getPrototypeOf(v);
    if (proto === Object.prototype || proto === null || Array.isArray(v)) {
      Object.freeze(v);
      for (const k of Object.keys(v)) congelar(/** @type {any} */ (v)[k]);
    }
  }
  return v;
}

/** Copia profunda de datos planos (deja pasar Blob y similares por referencia). @param {any} v @returns {any} */
function copiar(v) {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(copiar);
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) return v;
  /** @type {Record<string, any>} */
  const r = {};
  for (const k of Object.keys(v)) if (v[k] !== undefined) r[k] = copiar(v[k]);
  return r;
}

/** Clave de índice: solo valores primitivos; `undefined` cuenta como `null`. @param {any} v */
const claveIndice = (v) => (v === undefined ? null : v);
const indexable = (v) => v === null || ['string', 'number', 'boolean'].includes(typeof v);

/** @param {string|((a:any,b:any)=>number)|undefined} orden */
function comparadorDe(orden) {
  if (!orden) return null;
  if (typeof orden === 'function') return orden;
  const desc = orden.startsWith('-');
  const campo = desc ? orden.slice(1) : orden;
  return (/** @type {any} */ a, /** @type {any} */ b) => {
    const x = a[campo]; const y = b[campo];
    if (x === y) return 0;
    if (x === undefined || x === null) return 1;   // vacíos al final en ambos sentidos
    if (y === undefined || y === null) return -1;
    const r = x < y ? -1 : 1;
    return desc ? -r : r;
  };
}

/**
 * @typedef {import('../contratos/servidor.js').OpcionesConsulta} OpcionesConsulta
 * @typedef {import('../contratos/servidor.js').Transaccion} Transaccion
 */

/**
 * @param {{ahora: () => string, bus?: {publicar: (eventos:any[]) => Promise<void>}|null, validarEventos?: boolean}} opciones
 */
export function crearAlmacen({ ahora, bus = null, validarEventos = true }) {
  /** @type {Map<string, Map<string, any>>} */
  const datos = new Map();
  /** @type {Map<string, Map<string, Map<any, Set<string>>>>} */
  const indices = new Map();
  /** @type {Map<string, number>} */
  const contadores = new Map();
  const revision = signal(0);
  /** @type {Promise<any>} */
  let cola = Promise.resolve();

  function vaciar() {
    for (const col of COLECCIONES) {
      datos.set(col, new Map());
      const idx = new Map();
      for (const campo of ESQUEMAS[col].indices || []) idx.set(campo, new Map());
      indices.set(col, idx);
      contadores.set(col, 0);
    }
  }
  vaciar();

  /** @param {string} col */
  function coleccion(col) {
    const m = datos.get(col);
    if (!m) throw new ErrorAlmacen('VALIDACION', `Colección desconocida: ${col}`);
    return m;
  }

  /** @param {string} col @param {any} e */
  function indexar(col, e) {
    for (const [campo, mapa] of /** @type {Map<string, Map<any, Set<string>>>} */ (indices.get(col))) {
      const v = claveIndice(e[campo]);
      if (!indexable(v)) continue;
      let ids = mapa.get(v);
      if (!ids) { ids = new Set(); mapa.set(v, ids); }
      ids.add(e.id);
    }
  }
  /** @param {string} col @param {any} e */
  function desindexar(col, e) {
    for (const [campo, mapa] of /** @type {Map<string, Map<any, Set<string>>>} */ (indices.get(col))) {
      const v = claveIndice(e[campo]);
      const ids = mapa.get(v);
      if (ids) { ids.delete(e.id); if (!ids.size) mapa.delete(v); }
    }
  }
  /** @param {string} col @param {string} id */
  function notarId(col, id, mapa = contadores) {
    const n = numeroDe(id);
    if (n !== null && n > (mapa.get(col) ?? contadores.get(col) ?? 0)) mapa.set(col, n);
  }

  /**
   * Selección sobre lo confirmado más, opcionalmente, la capa de una transacción.
   * @param {string} col @param {OpcionesConsulta} [op] @param {Map<string, any>|undefined} [capa]
   * @param {boolean} [paginar]
   */
  function seleccionar(col, op = {}, capa, paginar = true) {
    const base = coleccion(col);
    const conIndice = op.indice !== undefined;
    const valor = claveIndice(op.valor);
    /** @type {Iterable<any>} */
    let candidatos;
    if (conIndice) {
      const idx = indices.get(col)?.get(/** @type {string} */ (op.indice));
      if (idx) {
        const ids = idx.get(valor);
        candidatos = ids ? [...ids].map((id) => base.get(id)) : [];
      } else {
        candidatos = [...base.values()].filter((e) => claveIndice(e[/** @type {string} */ (op.indice)]) === valor);
      }
    } else {
      candidatos = base.values();
    }
    const lista = [];
    for (const e of candidatos) {
      if (capa && capa.has(e.id)) continue;
      if (!op.filtro || op.filtro(e)) lista.push(e);
    }
    if (capa) {
      for (const e of capa.values()) {
        if (e === null) continue;
        if (conIndice && claveIndice(e[/** @type {string} */ (op.indice)]) !== valor) continue;
        if (op.filtro && !op.filtro(e)) continue;
        lista.push(e);
      }
    }
    const cmp = comparadorDe(op.orden);
    if (cmp) lista.sort(cmp);
    if (!paginar) return lista;
    const desde = op.desde || 0;
    return op.limite !== undefined ? lista.slice(desde, desde + op.limite) : (desde ? lista.slice(desde) : lista);
  }

  /** @param {string} col @param {string} id */
  const obtener = (col, id) => coleccion(col).get(id) ?? null;

  /**
   * @param {{actorId?: string|null}} opciones
   * @returns {{t: Transaccion, confirmar: () => any[], cerrar: () => void}}
   */
  function abrir(opciones) {
    /** @type {Map<string, Map<string, any>>} */
    const capas = new Map();
    /** @type {Map<string, number>} */
    const contadoresTx = new Map();
    /** @type {any[]} */
    const eventos = [];
    const instante = ahora();
    const actorId = opciones.actorId ?? null;
    let cerrada = false;

    const vigente = () => { if (cerrada) throw new ErrorAlmacen('INTERNO', 'La transacción ya terminó.'); };
    /** @param {string} col */
    const capaDe = (col) => {
      coleccion(col);
      let c = capas.get(col);
      if (!c) { c = new Map(); capas.set(col, c); }
      return c;
    };
    /** @param {string} col @param {string} id */
    const leer = (col, id) => {
      const capa = capas.get(col);
      if (capa && capa.has(id)) return capa.get(id);
      return obtener(col, id);
    };
    /** @param {string} col */
    const siguienteNumero = (col) => {
      const n = (contadoresTx.get(col) ?? contadores.get(col) ?? 0) + 1;
      contadoresTx.set(col, n);
      return n;
    };
    /** @param {string} col @param {any} e */
    const validar = (col, e) => {
      const r = validarEntidad(col, e);
      if (!r.ok) throw new ErrorAlmacen('VALIDACION', `Datos no válidos en ${col}: ${r.errores.join('; ')}`, { coleccion: col, errores: r.errores });
    };

    /** @type {Transaccion} */
    const t = {
      ahora: instante,
      actorId,
      obtener(col, id) { vigente(); return leer(col, id); },
      consultar(col, op) { vigente(); return seleccionar(col, op, capas.get(col)); },
      contar(col, op) { vigente(); return seleccionar(col, { ...op, desde: 0, limite: undefined }, capas.get(col), false).length; },
      insertar(col, entrada) {
        vigente();
        const esq = ESQUEMAS[col];
        if (!esq) throw new ErrorAlmacen('VALIDACION', `Colección desconocida: ${col}`);
        let id = entrada?.id;
        if (id === undefined || id === null) {
          if (esq.idLibre) {
            if (col === 'ajustes' && typeof entrada?.clave === 'string') id = entrada.clave;
            else throw new ErrorAlmacen('VALIDACION', `La colección ${col} necesita un identificador explícito.`);
          } else {
            id = crearId(/** @type {string} */ (esq.prefijo), siguienteNumero(col));
          }
        } else {
          if (leer(col, id)) throw new ErrorAlmacen('DUPLICADO', `Ya existe ${id} en ${col}.`, { coleccion: col, id });
          notarId(col, id, contadoresTx);
        }
        const nueva = { ...copiar(entrada), id, creadoEn: instante, actualizadoEn: instante, version: 1 };
        validar(col, nueva);
        congelar(nueva);
        capaDe(col).set(id, nueva);
        return nueva;
      },
      actualizar(col, id, parche, versionEsperada) {
        vigente();
        const actual = leer(col, id);
        if (!actual) throw new ErrorAlmacen('NO_ENCONTRADO', `No existe ${id} en ${col}.`, { coleccion: col, id });
        if (versionEsperada !== undefined && versionEsperada !== null && versionEsperada !== actual.version) {
          throw new ErrorAlmacen('CONFLICTO_VERSION', undefined, { coleccion: col, id, esperada: versionEsperada, actual: actual.version });
        }
        /** @type {Record<string, any>} */
        const nueva = { ...actual };
        for (const [k, v] of Object.entries(parche || {})) {
          if (k === 'id' || k === 'creadoEn' || k === 'version' || k === 'actualizadoEn') continue;
          if (v === undefined) delete nueva[k]; else nueva[k] = copiar(v);
        }
        nueva.version = actual.version + 1;
        nueva.actualizadoEn = instante;
        validar(col, nueva);
        congelar(nueva);
        capaDe(col).set(id, nueva);
        return nueva;
      },
      eliminar(col, id) {
        vigente();
        if (!leer(col, id)) throw new ErrorAlmacen('NO_ENCONTRADO', `No existe ${id} en ${col}.`, { coleccion: col, id });
        capaDe(col).set(id, null);
      },
      emitir(nombre, carga, op = {}) {
        vigente();
        if (validarEventos) {
          const r = validarEvento(nombre, carga);
          if (!r.ok) throw new ErrorAlmacen('VALIDACION', `Evento no válido: ${r.errores.join('; ')}`, { evento: nombre, errores: r.errores });
        }
        eventos.push({ nombre, carga: copiar(carga), instante, actorId, clave: op.clave ?? null });
      },
    };

    function confirmar() {
      let cambios = 0;
      for (const [col, capa] of capas) {
        const base = coleccion(col);
        for (const [id, e] of capa) {
          const anterior = base.get(id);
          if (anterior) desindexar(col, anterior);
          if (e === null) base.delete(id);
          else { base.set(id, e); indexar(col, e); }
          cambios += 1;
        }
      }
      for (const [col, n] of contadoresTx) if (n > (contadores.get(col) ?? 0)) contadores.set(col, n);
      if (cambios) revision.value = revision.peek() + 1;
      return eventos.slice();
    }

    return { t, confirmar, cerrar: () => { cerrada = true; } };
  }

  /**
   * @template T
   * @param {(t:Transaccion) => Promise<T>|T} fn
   * @param {{actorId?: string|null}} [opciones]
   * @returns {Promise<T>}
   */
  function tx(fn, opciones = {}) {
    const confirmada = cola.then(async () => {
      const { t, confirmar, cerrar } = abrir(opciones);
      try {
        const valor = await fn(t);
        const eventos = confirmar();
        return { valor, eventos };
      } finally {
        cerrar();
      }
    });
    cola = confirmada.then(() => {}, () => {});
    return confirmada.then(async ({ valor, eventos }) => {
      if (eventos.length && bus) await bus.publicar(eventos);
      return valor;
    });
  }

  /** Espera a que terminen las transacciones en curso (no las publicaciones). */
  const esperar = () => cola;

  return {
    tx,
    obtener,
    /** @param {string} col @param {OpcionesConsulta} [op] */
    consultar: (col, op) => seleccionar(col, op),
    /** @param {string} col @param {OpcionesConsulta} [op] */
    contar: (col, op) => seleccionar(col, { ...op, desde: 0, limite: undefined }, undefined, false).length,
    revision,
    /** @returns {Record<string, any[]>} */
    instantanea() {
      /** @type {Record<string, any[]>} */
      const r = {};
      for (const [col, m] of datos) r[col] = [...m.values()];
      return r;
    },
    /**
     * Sustituye todo el contenido (mundo generado o instantánea guardada). No valida: el generador y
     * la persistencia ya entregan entidades válidas; las pruebas de datos lo comprueban.
     * @param {Record<string, any[]>} entrada
     */
    cargar(entrada) {
      for (const col of Object.keys(entrada || {})) if (!ESQUEMAS[col]) throw new ErrorAlmacen('VALIDACION', `Colección desconocida: ${col}`);
      vaciar();
      for (const [col, lista] of Object.entries(entrada || {})) {
        const m = coleccion(col);
        for (const e of lista || []) {
          const id = e.id ?? (col === 'ajustes' ? e.clave : undefined);
          if (typeof id !== 'string') throw new ErrorAlmacen('VALIDACION', `Entidad sin identificador en ${col}.`);
          const ent = congelar(e.id === id ? e : { ...e, id });
          m.set(id, ent);
          indexar(col, ent);
          notarId(col, id);
        }
      }
      revision.value = revision.peek() + 1;
    },
    esperar,
    /** Cuántas entidades hay por colección (diagnóstico). */
    tamanos: () => Object.fromEntries([...datos].map(([c, m]) => [c, m.size])),
  };
}

/** @typedef {ReturnType<typeof crearAlmacen>} AlmacenServidor */
