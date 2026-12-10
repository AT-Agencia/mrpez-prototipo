// @ts-check
/**
 * Base común de los conectores simulados. Dueño: PV-02. Contrato: `contratos/conectores.js`.
 *
 * Ningún conector sale a internet. La base pone: estado, cola de salida (tareas `conector.reintento`),
 * reintentos con espera creciente, perfil de fallos determinista (semilla + clave + intento),
 * registro técnico (`registroConectores`), métricas y entrada de eventos externos («webhooks»).
 *
 * Un conector concreto (`servidor/conectores/<id>.js`) solo define operaciones y entrantes:
 *
 *   import { definirConector } from './base.js';
 *   export default definirConector({
 *     id: 'ventas',
 *     operaciones: { async listarNovedades(entrada, ctx) { …; return { referencia, datos }; } },
 *     alRecibir: { archivo_creado: async (carga, ctx) => { … } },
 *     // Opcional: cuando un elemento que quedó en cola termina (éxito o fallo definitivo).
 *     alResolver: async (elemento, recibo, ctx) => { … },
 *   });
 *
 * `ctx` de operaciones y entrantes: `{t, ahora, reloj, azar, ajustes, ajuste, tx, emitir, registrar,
 * programar, fallar, conector, servicios}`. Todo ocurre dentro de la transacción `t` de quien llama;
 * `tx(fn)` reutiliza esa misma transacción. `fallar(codigo)` provoca un fallo con un código de
 * `CODIGOS_FALLO` (por ejemplo `numero-sin-whatsapp` según el dato) y aplica su política de reintento.
 *
 * Llamar: `await conectores.ejecutar(id, operacion, entrada, {clave, t})` → Recibo. Con `t`, todo ocurre
 * en esa transacción (lo normal dentro de un comando o de una tarea); sin `t`, abre la suya.
 * La misma `clave` nunca ejecuta dos veces el mismo efecto: devuelve el recibo final o el de la cola.
 */
import { CONECTORES, CODIGOS_FALLO, IDS_CONECTOR } from '../../contratos/conectores.js';
import { crearAzar } from '../../nucleo/azar.js';
import { crearToken } from '../../nucleo/ids.js';
import { aMs, sumarMinutos } from '../../nucleo/tiempo.js';
import { ErrorAlmacen } from '../almacen.js';
import { leerAjuste } from '../ajustes.js';

/** Instante de los elementos aparcados hasta que el conector se reconecte. */
export const EN_ESPERA_DE_RECONEXION = '9999-12-31T00:00:00-05:00';
export const TIPO_TAREA_REINTENTO = 'conector.reintento';
const REINTENTOS_POR_DEFECTO = [1, 5, 30];
/** Códigos de conexión: al agotar reintentos el elemento espera a la reconexión en vez de abandonarse. */
const CODIGOS_DE_CONEXION = new Set(['conexion-caida', 'credencial-vencida']);
const ESTADO_HTTP = {
  'proveedor-no-disponible': 503, 'conexion-caida': 503, 'credencial-vencida': 401, 'limite-publicidad-usuario': 429,
  'fuera-de-ventana': 400, 'numero-sin-whatsapp': 404, 'plantilla-no-aprobada': 400, 'archivo-faltante': 404,
  'estructura-invalida': 422, 'subida-interrumpida': 408, 'destinatario-sin-usuario': 404,
};

/** Error que una operación lanza con `ctx.fallar(codigo)`. */
export class FalloConector extends Error {
  /** @param {string} codigo @param {string} [mensaje] */
  constructor(codigo, mensaje) {
    super(mensaje || /** @type {any} */ (CODIGOS_FALLO)[codigo]?.mensaje || codigo);
    this.name = 'FalloConector';
    this.codigoFallo = codigo;
  }
}

/**
 * @typedef {import('../../contratos/conectores.js').Recibo} Recibo
 * @typedef {import('../../contratos/conectores.js').ElementoCola} ElementoCola
 * @typedef {import('../../contratos/servidor.js').Transaccion} Transaccion
 * @typedef {{
 *   id: string,
 *   operaciones: Record<string, (entrada:any, ctx:any) => any>,
 *   alRecibir: Record<string, (carga:any, ctx:any) => any>,
 *   alResolver?: (elemento:ElementoCola, recibo:Recibo, ctx:any) => any,
 *   aplicaFallo?: (codigo:string, elemento:ElementoCola, t:Transaccion) => boolean,
 *   ajustarReintento?: (propuesto:string, elemento:ElementoCola, ctx:any) => string,
 *   antesDeIntentar?: (elemento:ElementoCola, ctx:any) => boolean|Promise<boolean>,
 * }} DescriptorConector
 */

/**
 * `aplicaFallo(codigo, elemento, t)` (opcional) decide si un fallo específico del perfil
 * (`perfilFallos.especificos`) puede darse en esa operación: por ejemplo, el límite de publicidad
 * solo afecta a plantillas de marketing. Sin él, los específicos se aplican a toda operación.
 * `ajustarReintento(propuesto, elemento, ctx)` (opcional) mueve el siguiente intento a un momento válido
 * para el conector (por ejemplo, la publicidad solo sale en su horario).
 * `antesDeIntentar(elemento, ctx)` (opcional) se llama antes de cada intento que sale de la cola
 * (reintento, reconexión o reintento manual): si devuelve `false`, el dueño del envío lo retiró (la
 * regla ya no lo deja salir en este instante) y el elemento sale de la cola sin ejecutarse.
 * @param {{id:string, operaciones?:DescriptorConector['operaciones'], alRecibir?:DescriptorConector['alRecibir'], alResolver?:DescriptorConector['alResolver'], aplicaFallo?:DescriptorConector['aplicaFallo'], ajustarReintento?:DescriptorConector['ajustarReintento'], antesDeIntentar?:DescriptorConector['antesDeIntentar']}} def
 * @returns {Readonly<DescriptorConector>}
 */
export function definirConector({ id, operaciones = {}, alRecibir = {}, alResolver, aplicaFallo, ajustarReintento, antesDeIntentar }) {
  if (!(/** @type {any} */ (CONECTORES)[id])) throw new Error(`Conector fuera del contrato: ${id}`);
  return Object.freeze({ id, operaciones, alRecibir, ...(alResolver ? { alResolver } : {}), ...(aplicaFallo ? { aplicaFallo } : {}), ...(ajustarReintento ? { ajustarReintento } : {}), ...(antesDeIntentar ? { antesDeIntentar } : {}) });
}

/**
 * Documento inicial de un conector para la colección `conectores`.
 * @param {string} id
 */
export function documentoConector(id) {
  const def = /** @type {any} */ (CONECTORES)[id];
  if (!def) throw new ErrorAlmacen('VALIDACION', `Conector fuera del contrato: ${id}`);
  return {
    id,
    nombre: def.nombre,
    descripcion: def.descripcion,
    categoria: def.categoria,
    estado: def.estadoInicial,
    config: {},
    credencial: def.estadoInicial === 'configurando' ? null : { mascara: '•••• •••• 4821', cuenta: 'Cuenta de la tienda', caducaEn: null },
    capacidades: [...def.capacidades],
    perfilFallos: structuredClone(def.perfilFallos),
    metricas: { enviados: 0, entregados: 0, fallidos: 0, enCola: 0, latenciaMediaMs: 0 },
    ultimaSincronizacion: null,
    proximaSincronizacion: null,
    falloDemo: null,
  };
}

/** Quita blobs y binarios de lo que se guarda en el registro técnico. @param {any} v @returns {any} */
function resumirCarga(v) {
  if (v === null || typeof v !== 'object') return v;
  if (typeof Blob !== 'undefined' && v instanceof Blob) return { blob: true, tipo: v.type, tamano: v.size };
  if (ArrayBuffer.isView(v) || v instanceof ArrayBuffer) return { binario: true, tamano: v.byteLength };
  if (Array.isArray(v)) return v.map(resumirCarga);
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) return String(v);
  /** @type {Record<string, any>} */
  const r = {};
  for (const k of Object.keys(v)) if (v[k] !== undefined) r[k] = resumirCarga(v[k]);
  return r;
}

/**
 * @param {{
 *   almacen: import('../almacen.js').AlmacenServidor,
 *   planificador: import('../planificador.js').PlanificadorServidor,
 *   reloj: import('../reloj.js').RelojServidor,
 *   ajustes: import('../ajustes.js').ServicioAjustes,
 *   semilla: string|(() => string),
 *   descriptores?: Readonly<DescriptorConector>[],
 *   latenciaReal?: () => boolean,
 *   dormir?: (ms:number) => Promise<void>,
 * }} dependencias
 */
export function crearConectores(dependencias) {
  const { almacen, planificador, reloj, ajustes } = dependencias;
  const semillaDe = typeof dependencias.semilla === 'function' ? dependencias.semilla : () => /** @type {string} */ (dependencias.semilla);
  const latenciaReal = dependencias.latenciaReal || (() => false);
  const dormir = dependencias.dormir || ((ms) => new Promise((r) => setTimeout(r, ms)));
  /** @type {Map<string, Readonly<DescriptorConector>>} */
  const porId = new Map();
  for (const d of dependencias.descriptores || []) porId.set(d.id, d);
  /** @type {any} */
  let servicios = {};
  let sinClave = 0;

  /** @param {Transaccion} t @param {string} id */
  function documento(t, id) {
    const doc = t.obtener('conectores', id);
    if (doc) return doc;
    return t.insertar('conectores', documentoConector(id));
  }

  /** @param {Transaccion} t */
  function asegurar(t) {
    for (const id of IDS_CONECTOR) documento(t, id);
  }

  /**
   * Esperas (minutos) según la política del código y el conector.
   * @param {Transaccion} t @param {string} id @param {string} politica
   */
  function esperas(t, id, politica) {
    if (politica === 'una-vez-24h') return [leerAjuste(t, 'whatsapp.reintentoLimiteUsuarioHoras') * 60];
    if (politica !== 'creciente') return [];
    if (id === 'atia') return leerAjuste(t, 'whatsapp.reintentosMin');
    if (id === 'ventas') {
      const { cadaMin, duranteMin } = leerAjuste(t, 'ventas.reintento') || {};
      if (cadaMin > 0 && duranteMin > 0) return Array.from({ length: Math.max(1, Math.floor(duranteMin / cadaMin)) }, () => cadaMin);
    }
    return REINTENTOS_POR_DEFECTO;
  }

  /**
   * Decide si este intento falla por el perfil (no por la operación).
   * @param {any} doc @param {ReturnType<typeof crearAzar>} azar @param {string} ahora
   * @param {(codigo:string) => boolean} [aplica] ¿Puede darse este fallo específico en esta operación?
   * @returns {{codigo:string, definitivo?:boolean}|null}
   */
  function falloSimulado(doc, azar, ahora, aplica = () => true) {
    const p = doc.perfilFallos || {};
    if (doc.estado === 'configurando') return { codigo: 'conexion-caida' };
    if (p.credencialVencida) return { codigo: 'credencial-vencida' };
    if (p.caidaForzada || doc.estado === 'desconectado') return { codigo: 'conexion-caida' };
    const i = p.interrupcionProgramada;
    if (i && aMs(i.desde) <= aMs(ahora) && aMs(ahora) < aMs(i.hasta)) return { codigo: 'conexion-caida' };
    let r = azar.siguiente();
    for (const [codigo, tasa] of Object.entries(p.especificos || {})) {
      // Un fallo que no aplica a la operación no se da, pero su tasa se consume igual: el resto
      // del perfil (y la semilla) se comporta igual con y sin él.
      if (r < tasa && aplica(codigo)) return { codigo };
      if (r < tasa) return null;
      r -= tasa;
    }
    if (r < (p.tasaDefinitiva || 0)) return { codigo: 'proveedor-no-disponible', definitivo: true };
    r -= p.tasaDefinitiva || 0;
    if (r < (p.tasaTransitoria || 0)) return { codigo: 'proveedor-no-disponible' };
    return null;
  }

  /** @param {Transaccion} t @param {string} id @param {Record<string, any>} entrada */
  function registrar(t, id, entrada) {
    return t.insertar('registroConectores', {
      conectorId: id, instante: t.ahora, direccion: 'saliente', operacion: '', estadoHttp: 200, latenciaMs: 0,
      correlacion: '', intento: 1, carga: null, referencia: null, ...entrada,
      ...(entrada.carga !== undefined ? { carga: resumirCarga(entrada.carga) } : {}),
    });
  }

  /** @param {Transaccion} t @param {string} id */
  function contarCola(t, id) {
    return t.contar('tareasProgramadas', { indice: 'estado', valor: 'pendiente', filtro: (e) => e.tipo === TIPO_TAREA_REINTENTO && e.datos?.conectorId === id });
  }

  /** @param {Transaccion} t @param {string} id @param {(m:any) => any} cambio */
  function actualizarMetricas(t, id, cambio) {
    const doc = documento(t, id);
    const metricas = { ...doc.metricas, ...cambio(doc.metricas) };
    metricas.enCola = contarCola(t, id);
    t.actualizar('conectores', id, { metricas });
  }

  /**
   * Contexto que reciben operaciones y entrantes.
   * @param {Transaccion} t @param {string} id @param {ReturnType<typeof crearAzar>} azar
   */
  function contexto(t, id, azar) {
    return {
      t,
      ahora: t.ahora,
      reloj,
      azar,
      ajustes: ajustes.todos(),
      /** @param {string} clave */
      ajuste: (clave) => leerAjuste(t, clave),
      /** @param {(t:Transaccion)=>any} fn */
      tx: (fn) => fn(t),
      /** @param {string} nombre @param {any} carga @param {{clave?:string}} [op] */
      emitir: (nombre, carga, op) => t.emitir(nombre, carga, op),
      /** @param {Record<string, any>} entrada */
      registrar: (entrada) => registrar(t, id, entrada),
      /** @param {import('../../contratos/servidor.js').SolicitudTarea} s */
      programar: (s) => planificador.programar(t, s),
      /** @param {string} codigo @param {string} [mensaje] */
      fallar: (codigo, mensaje) => { throw new FalloConector(codigo, mensaje); },
      conector: t.obtener('conectores', id),
      servicios,
    };
  }

  /** @param {any} doc @param {ElementoCola} el */
  const azarDe = (doc, el) => crearAzar(`${semillaDe()}|${doc.id}|${el.operacion}|${el.clave}|${/** @type {any} */ (el).ronda ?? 0}|${el.intento}`);

  /**
   * Busca el resultado final de una clave ya ejecutada o el elemento de la cola que la lleva.
   * @param {Transaccion} t @param {string} id @param {string} clave
   * @returns {Recibo|null}
   */
  function previo(t, id, clave) {
    const final = t.consultar('registroConectores', { indice: 'conectorId', valor: id, filtro: (r) => r.correlacion === clave && r.carga?.final === true })[0];
    if (final) return final.carga.recibo;
    const enCola = t.consultar('tareasProgramadas', { indice: 'estado', valor: 'pendiente', filtro: (e) => e.tipo === TIPO_TAREA_REINTENTO && e.datos?.conectorId === id && e.datos?.clave === clave })[0];
    if (enCola) {
      return { referencia: enCola.clave, estado: 'en-cola', ocurridoEn: enCola.creadoEn, error: { codigo: enCola.datos.ultimoError, mensaje: /** @type {any} */ (CODIGOS_FALLO)[enCola.datos.ultimoError]?.mensaje || '', definitivo: false } };
    }
    return null;
  }

  /**
   * Un intento de un elemento. Devuelve el recibo y deja programado el siguiente intento si toca.
   * @param {Transaccion} t @param {ElementoCola} el @param {{desdeCola:boolean, revalidar?:boolean}} modo
   * @returns {Promise<Recibo>}
   */
  async function intentar(t, el, modo) {
    const desc = porId.get(el.conectorId);
    const doc = documento(t, el.conectorId);
    const azar = azarDe(doc, el);
    if ((modo.desdeCola || modo.revalidar) && desc?.antesDeIntentar) {
      const sigue = await desc.antesDeIntentar(el, contexto(t, el.conectorId, azar.derivar('antes')));
      if (sigue === false) {
        /** @type {Recibo} */
        const recibo = { referencia: `${el.conectorId}-retirado`, estado: 'fallido', ocurridoEn: t.ahora, error: { codigo: 'retirado', mensaje: 'La regla de envío ya no lo deja salir en este momento.', definitivo: true } };
        registrar(t, el.conectorId, { operacion: el.operacion, estadoHttp: 0, latenciaMs: 0, correlacion: el.clave, intento: el.intento, carga: { entrada: el.entrada, retirado: true } });
        actualizarMetricas(t, el.conectorId, () => ({}));
        return recibo;
      }
    }
    const [minLat, maxLat] = doc.perfilFallos?.latenciaMs || [0, 0];
    const latenciaMs = azar.entero(minLat, maxLat);
    let fallo = falloSimulado(doc, azar, t.ahora, (codigo) => (desc?.aplicaFallo ? desc.aplicaFallo(codigo, el, t) : true));
    /** @type {any} */
    let salida = null;
    if (!fallo) {
      const fn = desc?.operaciones?.[el.operacion];
      if (!fn) throw new ErrorAlmacen('NO_DISPONIBLE', `La operación ${el.operacion} no está disponible en ${el.conectorId}.`);
      try {
        salida = await fn(el.entrada, contexto(t, el.conectorId, azar.derivar('operacion')));
      } catch (e) {
        if (e instanceof FalloConector) fallo = { codigo: e.codigoFallo };
        else throw e;
      }
    }

    if (!fallo) {
      /** @type {Recibo} */
      const recibo = {
        referencia: salida?.referencia ?? `${el.conectorId}-${crearToken(azar.derivar('referencia'), 10)}`,
        estado: 'completado',
        ocurridoEn: t.ahora,
        ...(salida && 'datos' in salida ? { datos: salida.datos } : {}),
      };
      registrar(t, el.conectorId, {
        operacion: el.operacion, estadoHttp: 200, latenciaMs, correlacion: el.clave, intento: el.intento,
        carga: { entrada: el.entrada, recibo, final: true },
      });
      actualizarMetricas(t, el.conectorId, (m) => ({
        enviados: m.enviados + 1,
        latenciaMediaMs: Math.round((m.latenciaMediaMs * m.enviados + latenciaMs) / (m.enviados + 1)),
      }));
      if (modo.desdeCola) await desc?.alResolver?.(el, recibo, contexto(t, el.conectorId, azar.derivar('resolver')));
      return recibo;
    }

    const politica = /** @type {any} */ (CODIGOS_FALLO)[fallo.codigo] || { mensaje: fallo.codigo, reintento: 'no', definitivo: true };
    const listaEsperas = fallo.definitivo || politica.definitivo ? [] : esperas(t, el.conectorId, politica.reintento);
    const espera = listaEsperas[el.intento - 1];
    const deConexion = CODIGOS_DE_CONEXION.has(fallo.codigo);
    const abandonar = espera === undefined && !deConexion;
    const error = { codigo: fallo.codigo, mensaje: politica.mensaje, definitivo: abandonar };

    if (abandonar) {
      /** @type {Recibo} */
      const recibo = { referencia: `${el.conectorId}-${crearToken(azar.derivar('referencia'), 10)}`, estado: 'fallido', ocurridoEn: t.ahora, error };
      registrar(t, el.conectorId, {
        operacion: el.operacion, estadoHttp: ESTADO_HTTP[fallo.codigo] || 500, latenciaMs, correlacion: el.clave, intento: el.intento,
        carga: { entrada: el.entrada, recibo, final: true },
      });
      actualizarMetricas(t, el.conectorId, (m) => ({ fallidos: m.fallidos + 1 }));
      t.emitir('conector.fallo', { conectorId: el.conectorId, operacion: el.operacion, codigo: fallo.codigo, intento: el.intento, definitivo: true });
      if (modo.desdeCola) await desc?.alResolver?.(el, recibo, contexto(t, el.conectorId, azar.derivar('resolver')));
      return recibo;
    }

    registrar(t, el.conectorId, {
      operacion: el.operacion, estadoHttp: ESTADO_HTTP[fallo.codigo] || 500, latenciaMs, correlacion: el.clave, intento: el.intento,
      carga: { entrada: el.entrada, error: fallo.codigo },
    });
    const aparcar = espera === undefined;
    const siguiente = {
      conectorId: el.conectorId, operacion: el.operacion, entrada: el.entrada, clave: el.clave,
      intento: el.intento + 1,
      ...(/** @type {any} */ (el).ronda ? { ronda: /** @type {any} */ (el).ronda } : {}),
      proximoIntentoEn: aparcar ? EN_ESPERA_DE_RECONEXION : sumarMinutos(t.ahora, espera),
      ultimoError: fallo.codigo,
    };
    if (!aparcar && desc?.ajustarReintento) siguiente.proximoIntentoEn = desc.ajustarReintento(siguiente.proximoIntentoEn, el, contexto(t, el.conectorId, azar.derivar('reintento'))) || siguiente.proximoIntentoEn;
    planificador.programar(t, {
      tipo: TIPO_TAREA_REINTENTO,
      ejecutarEn: siguiente.proximoIntentoEn,
      // La ronda forma parte de la clave: tras `vaciarCola` el intento vuelve a 1 y, sin ella, el
      // reintento de un segundo fallo chocaría con la tarea ya ejecutada de la ronda anterior.
      clave: `cola:${el.conectorId}:${el.clave}:${/** @type {any} */ (el).ronda ? `r${/** @type {any} */ (el).ronda}:` : ''}${siguiente.intento}`,
      datos: siguiente,
    });
    actualizarMetricas(t, el.conectorId, () => ({}));
    // Al quedar a la espera de la reconexión (o sin reintentos de conexión), una sola alerta.
    if (aparcar) t.emitir('conector.fallo', { conectorId: el.conectorId, operacion: el.operacion, codigo: fallo.codigo, intento: el.intento, definitivo: false });
    return { referencia: `cola:${el.conectorId}:${el.clave}`, estado: 'en-cola', ocurridoEn: t.ahora, error };
  }

  planificador.registrarManejador(TIPO_TAREA_REINTENTO, async (tarea, { t }) => {
    await intentar(t, /** @type {ElementoCola} */ (tarea.datos), { desdeCola: true });
  });

  /**
   * @param {string} id @param {string} operacion @param {any} entrada
   * @param {{clave?: string, t?: Transaccion, revalidar?: boolean}} [opciones] `revalidar`: es un reintento
   *   (manual) de algo que estuvo en la cola: pasa antes por `antesDeIntentar`.
   * @returns {Promise<Recibo>}
   */
  async function ejecutar(id, operacion, entrada, opciones = {}) {
    if (!(/** @type {any} */ (CONECTORES)[id])) throw new ErrorAlmacen('VALIDACION', `Conector desconocido: ${id}`);
    const desc = porId.get(id);
    if (!desc) throw new ErrorAlmacen('NO_DISPONIBLE', `El conector ${id} todavía no está disponible.`);
    if (!desc.operaciones[operacion]) throw new ErrorAlmacen('VALIDACION', `Operación desconocida en ${id}: ${operacion}`);
    sinClave += 1;
    const clave = opciones.clave || `${operacion}:sin-clave:${sinClave}`;
    /** @param {Transaccion} t */
    const correr = async (t) => {
      const anterior = previo(t, id, clave);
      if (anterior) return anterior;
      return intentar(t, { conectorId: id, operacion, entrada, clave, intento: 1, proximoIntentoEn: t.ahora }, { desdeCola: false, revalidar: !!opciones.revalidar });
    };
    if (opciones.t) return correr(opciones.t);
    if (latenciaReal()) {
      const doc = almacen.obtener('conectores', id);
      const [a, b] = doc?.perfilFallos?.latenciaMs || [0, 0];
      await dormir(crearAzar(`${semillaDe()}|${id}|${clave}|latencia`).entero(a, b));
    }
    return almacen.tx(correr);
  }

  /**
   * Entrada de un evento externo («webhook»): queda en el registro técnico y llega a `alRecibir`.
   * @param {string} id @param {string} tipo @param {any} carga @param {{t?: Transaccion}} [opciones]
   */
  async function recibir(id, tipo, carga, opciones = {}) {
    const desc = porId.get(id);
    const fn = desc?.alRecibir?.[tipo];
    if (!fn) throw new ErrorAlmacen('VALIDACION', `El conector ${id} no recibe «${tipo}».`);
    /** @param {Transaccion} t */
    const correr = async (t) => {
      const registro = registrar(t, id, {
        direccion: 'entrante', operacion: tipo, estadoHttp: 200, latenciaMs: 0,
        correlacion: String(carga?.referencia ?? `${tipo}:${t.ahora}`), intento: 1, carga,
      });
      return fn(carga, contexto(t, id, crearAzar(`${semillaDe()}|${id}|entrante|${registro.id}`)));
    };
    return opciones.t ? correr(opciones.t) : almacen.tx(correr);
  }

  /**
   * Cambia el estado y emite `conector.estado-cambiado` si cambió (o si `forzar`).
   * @param {Transaccion} t @param {string} id @param {import('../../contratos/conectores.js').EstadoConector} estado
   * @param {string|null} [causa] @param {boolean} [forzar]
   */
  function cambiarEstado(t, id, estado, causa = null, forzar = false) {
    const doc = documento(t, id);
    if (doc.estado === estado && !forzar) return doc;
    const nuevo = doc.estado === estado ? doc : t.actualizar('conectores', id, { estado });
    t.emitir('conector.estado-cambiado', { conectorId: id, de: doc.estado, a: estado, causa });
    return nuevo;
  }

  /**
   * Procesa ya los elementos en cola de un conector (incluidos los aparcados) y emite
   * `conector.cola-vaciada`. Los que vuelvan a fallar siguen su política desde el primer intento.
   * No adelanta los que esperan por decisión del proveedor y no por la conexión (p. ej. el límite de
   * publicidad por usuario, que pide 24 horas): esos salen a su hora. Cada intento pasa por
   * `antesDeIntentar`, que vuelve a aplicar las reglas del dueño al instante real.
   * @param {Transaccion} t @param {string} id
   */
  async function vaciarCola(t, id) {
    const esperaDelProveedor = (/** @type {any} */ e) => e.ejecutarEn !== EN_ESPERA_DE_RECONEXION && e.ejecutarEn > t.ahora
      && /** @type {any} */ (CODIGOS_FALLO)[e.datos?.ultimoError]?.reintento === 'una-vez-24h';
    const elementos = t.consultar('tareasProgramadas', { indice: 'estado', valor: 'pendiente', filtro: (e) => e.tipo === TIPO_TAREA_REINTENTO && e.datos?.conectorId === id && !esperaDelProveedor(e), orden: 'creadoEn' });
    let procesados = 0;
    for (const tarea of elementos) {
      t.actualizar('tareasProgramadas', tarea.id, { estado: 'ejecutada', intentos: tarea.intentos + 1 });
      const recibo = await intentar(t, { ...tarea.datos, intento: 1, ronda: (tarea.datos.ronda ?? 0) + 1 }, { desdeCola: true });
      if (recibo.estado === 'completado') procesados += 1;
    }
    actualizarMetricas(t, id, () => ({}));
    t.emitir('conector.cola-vaciada', { conectorId: id, procesados });
    return procesados;
  }

  /**
   * Reconectar: limpia caída y credencial vencida, deja el conector conectado y vacía la cola.
   * @param {Transaccion} t @param {string} id
   */
  async function reconectar(t, id) {
    const doc = documento(t, id);
    const base = /** @type {any} */ (CONECTORES)[id].perfilFallos;
    t.actualizar('conectores', id, {
      perfilFallos: { ...doc.perfilFallos, caidaForzada: false, credencialVencida: false, interrupcionProgramada: null, latenciaMs: [...base.latenciaMs], tasaTransitoria: base.tasaTransitoria },
      credencial: doc.credencial ? { ...doc.credencial, caducaEn: null } : doc.credencial,
      falloDemo: null,
    });
    cambiarEstado(t, id, 'conectado', 'reconexion');
    await vaciarCola(t, id);
    return t.obtener('conectores', id);
  }

  /**
   * Fallo provocado desde el panel de demostración. Un fallo activo por conector; activar otro lo
   * sustituye. Al apagar una caída o una credencial vencida se vacía la cola.
   * @param {Transaccion} t
   * @param {{conectorId:string, tipo:'caida'|'credencial-vencida'|'lento'|'tasa', activo:boolean, tasa?:number}} f
   */
  async function fijarFallo(t, { conectorId, tipo, activo, tasa }) {
    if (!['caida', 'credencial-vencida', 'lento', 'tasa'].includes(tipo)) throw new ErrorAlmacen('VALIDACION', `Tipo de fallo desconocido: ${tipo}`);
    if (activo && tipo === 'tasa' && tasa !== undefined && !(tasa >= 0 && tasa <= 1)) throw new ErrorAlmacen('VALIDACION', 'La tasa debe estar entre 0 y 1.');
    const doc = documento(t, conectorId);
    const base = /** @type {any} */ (CONECTORES)[conectorId].perfilFallos;
    const perfil = { ...doc.perfilFallos, caidaForzada: false, credencialVencida: false, latenciaMs: [...base.latenciaMs], tasaTransitoria: base.tasaTransitoria };
    let estado = /** @type {import('../../contratos/conectores.js').EstadoConector} */ (doc.estado === 'configurando' ? 'configurando' : 'conectado');
    if (activo) {
      if (tipo === 'caida') { perfil.caidaForzada = true; estado = 'desconectado'; }
      if (tipo === 'credencial-vencida') { perfil.credencialVencida = true; estado = 'desconectado'; }
      if (tipo === 'lento') { perfil.latenciaMs = [base.latenciaMs[0] * 5, base.latenciaMs[1] * 5]; if (estado === 'conectado') estado = 'degradado'; }
      if (tipo === 'tasa') { perfil.tasaTransitoria = tasa ?? 0.5; if (estado === 'conectado') estado = 'degradado'; }
    }
    const anterior = doc.falloDemo;
    t.actualizar('conectores', conectorId, {
      perfilFallos: perfil,
      falloDemo: activo ? { tipo, ...(tipo === 'tasa' ? { tasa: perfil.tasaTransitoria } : {}) } : null,
      ...(doc.credencial ? { credencial: { ...doc.credencial, caducaEn: activo && tipo === 'credencial-vencida' ? t.ahora : null } } : {}),
    });
    cambiarEstado(t, conectorId, estado, activo ? `demo:${tipo}` : 'demo:restablecido', true);
    const eraDeConexion = !!anterior && (anterior.tipo === 'caida' || anterior.tipo === 'credencial-vencida');
    if (eraDeConexion && estado !== 'desconectado' && estado !== 'configurando') await vaciarCola(t, conectorId);
  }

  /** Fallos de demostración activos por conector (para `demo.estado`). */
  function fallos() {
    /** @type {Record<string, {activo:boolean, tipo:string|null, tasa?:number}>} */
    const r = {};
    for (const id of IDS_CONECTOR) {
      const f = almacen.obtener('conectores', id)?.falloDemo;
      r[id] = f ? { activo: true, ...f } : { activo: false, tipo: null };
    }
    return r;
  }

  /**
   * Elementos de la cola de salida de un conector (para Conexiones).
   * @param {string} id
   */
  function cola(id) {
    return planificador.listar({ estado: 'pendiente', tipo: TIPO_TAREA_REINTENTO })
      .filter((e) => e.datos?.conectorId === id)
      .map((e) => ({ ...e.datos, tareaId: e.id, enEsperaDeReconexion: e.ejecutarEn === EN_ESPERA_DE_RECONEXION }));
  }

  return {
    ejecutar,
    recibir,
    cambiarEstado,
    reconectar,
    vaciarCola,
    fijarFallo,
    fallos,
    cola,
    asegurar,
    /** Conectores con implementación registrada. */
    disponibles: () => [...porId.keys()],
    /** @param {Readonly<DescriptorConector>} d */
    registrar: (d) => { porId.set(d.id, d); },
    /** @param {any} s Servicios compartidos (se conectan después de crearlos). */
    conectarServicios: (s) => { servicios = s; },
  };
}

/** @typedef {ReturnType<typeof crearConectores>} Conectores */
