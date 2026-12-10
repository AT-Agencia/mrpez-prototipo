// @ts-check
/**
 * Cliente de la API para la interfaz. Dueño: PV-02 (única excepción de PV-02 dentro de `app/`).
 * Contrato: `contratos/servidor.js` (Consulta, `app/api.js`).
 *
 *   import { api, usarConsulta, usarComando } from '../../app/api.js';
 *
 *   const clientes = usarConsulta('clientes.listar', { filtro: { segmento } });
 *   // clientes.estado.value: 'cargando'|'listo'|'error'; clientes.datos.value; clientes.error.value;
 *   // clientes.lento.value (más de 300 ms cargando); await clientes.recargar()
 *
 *   const guardar = usarComando('clientes.actualizar');
 *   const r = await guardar.ejecutar({ id, version, parche });   // guardar.enCurso.value mientras corre
 *
 *   await api.conversaciones.responder({ conversacionId, texto });
 *
 * - Las consultas se vuelven a pedir solas (sin pasar por «cargando») cuando el bus publica un evento
 *   de su `invalidaCon` en `contratos/api.js`. Los eventos de un mismo instante se agrupan.
 * - Al cambiar la sesión (`sesion.iniciada`) o regenerarse el mundo (`mundo.reiniciado`) se vuelven a
 *   pedir todas las consultas activas, tengan o no ese evento en su `invalidaCon`: nunca quedan en
 *   pantalla datos del rol anterior (si el nuevo rol no puede verlos, pasan a error `SIN_PERMISO`).
 * - Antes de `conectarServidor`, `api` responde `NO_DISPONIBLE` y las consultas esperan en 'cargando'.
 * - `conectarServidor(servidor)` lo llama `app/arranque.js` tras `iniciarServidor`; además expone
 *   `reloj`, `api` y `reiniciar` en `window.__mrpez` (solo en modo prueba).
 */
import { signal, batch, effect } from '@preact/signals';
import { useEffect, useMemo, useRef } from 'preact/hooks';
import { API, fallo, encajaEvento } from '../contratos/api.js';
import { exponerEnPrueba } from './modo.js';

const MS_LENTO = 300;

/** @param {string} patron @param {string} nombre */
const encaja = (patron, nombre) => patron === '*' || encajaEvento(patron, nombre);

/** @type {any} */
let servidor = null;
/** @type {(s:any) => void} */
let resolverListo = () => {};
/** Promesa que se resuelve con el servidor cuando está conectado. */
export const servidorListo = new Promise((r) => { resolverListo = r; });
/** `true` cuando el servidor está conectado. */
export const conectado = signal(false);
/** Instante simulado vigente (copia de `reloj.senal`); `null` antes de conectar. */
export const instante = signal(/** @type {string|null} */ (null));
/** Pestaña activa (una sola pestaña guarda el mundo). */
export const pestanaActiva = signal(true);

// ─────────────────────────────────────────────────────────────────────────────
// Invalidación por eventos
// ─────────────────────────────────────────────────────────────────────────────

/** @typedef {{patrones:string[], invalidar:() => void}} Registro */
/** Eventos tras los que se vuelve a pedir toda consulta activa. */
const EVENTOS_DE_CONTEXTO = new Set(['sesion.iniciada', 'mundo.reiniciado']);
/** @type {Set<Registro>} */
const activas = new Set();
/** @type {Set<Registro>} */
const marcadas = new Set();
/** @type {any} */
let pendienteVaciar = null;
/** @type {{patron:string, fn:(e:any)=>void}[]} */
const oyentes = [];

/** @param {any} evento */
function alEvento(evento) {
  const deContexto = EVENTOS_DE_CONTEXTO.has(evento.nombre);
  for (const reg of activas) {
    if (deContexto || reg.patrones.some((p) => encaja(p, evento.nombre))) marcadas.add(reg);
  }
  for (const o of oyentes.slice()) {
    if (encaja(o.patron, evento.nombre)) { try { o.fn(evento); } catch { /* un oyente no rompe a los demás */ } }
  }
  if (marcadas.size && !pendienteVaciar) {
    pendienteVaciar = setTimeout(() => {
      pendienteVaciar = null;
      const lista = [...marcadas];
      marcadas.clear();
      for (const reg of lista) if (activas.has(reg)) reg.invalidar();
    }, 0);
  }
}

/**
 * Escucha eventos del bus desde la interfaz (avisos, notificaciones emergentes).
 * Funciona aunque el servidor aún no esté conectado. Devuelve la función para dejar de escuchar.
 * @param {string} patron  Nombre exacto, `entidad.*` o `*`.
 * @param {(evento: import('../contratos/eventos.js').SobreEvento) => void} fn
 */
export function escucharEventos(patron, fn) {
  const o = { patron, fn };
  oyentes.push(o);
  return () => { const i = oyentes.indexOf(o); if (i >= 0) oyentes.splice(i, 1); };
}

// ─────────────────────────────────────────────────────────────────────────────
// Conexión
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Conecta el cliente al servidor simulado. Lo llama una vez `app/arranque.js`.
 * @param {import('../servidor/index.js').ServidorSimulado} s
 */
export function conectarServidor(s) {
  if (servidor) return;
  servidor = s;
  s.bus.escuchar('*', alEvento);
  effect(() => { instante.value = s.reloj.senal.value; });
  effect(() => { pestanaActiva.value = s.pestana.activa.value; });
  exponerEnPrueba({ reloj: s.reloj, api: s.api, reiniciar: () => s.reiniciar() });
  conectado.value = true;
  resolverListo(s);
}

/** Servidor conectado o `null` (para el panel de demostración). */
export const servidorActual = () => servidor;

/** Recupera esta pestaña como activa si otra la tenía. */
export async function usarAqui() {
  const s = await servidorListo;
  return s.pestana.usarAqui();
}

// ─────────────────────────────────────────────────────────────────────────────
// api.<recurso>.<metodo>(entrada) → Resultado
// ─────────────────────────────────────────────────────────────────────────────

/** @param {string} recurso @param {string} metodo @param {any} [entrada] */
function llamar(recurso, metodo, entrada) {
  if (!servidor) return Promise.resolve(fallo('NO_DISPONIBLE'));
  const fn = servidor.api?.[recurso]?.[metodo];
  if (!fn) return Promise.resolve(fallo('NO_DISPONIBLE'));
  return fn(entrada ?? {});
}

/** @type {Record<string, Record<string, (entrada?:any) => Promise<import('../contratos/api.js').Resultado<any>>>>} */
export const api = (() => {
  /** @type {Record<string, any>} */
  const r = {};
  for (const [recurso, def] of Object.entries(API)) {
    /** @type {Record<string, any>} */
    const m = {};
    for (const metodo of [...Object.keys(def.consultas), ...Object.keys(def.comandos)]) {
      m[metodo] = (/** @type {any} */ entrada) => llamar(recurso, metodo, entrada);
    }
    r[recurso] = Object.freeze(m);
  }
  return Object.freeze(r);
})();

/** @param {string} nombre */
function partir(nombre) {
  const [recurso, metodo] = String(nombre).split('.');
  return { recurso, metodo };
}

// ─────────────────────────────────────────────────────────────────────────────
// Consultas reactivas
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @typedef {import('../contratos/servidor.js').Consulta & {
 *   cambiar: (nombre:string, entrada:any) => Promise<void>,
 *   cerrar: () => void,
 * }} ConsultaViva
 */

/**
 * Consulta reactiva fuera de un componente. Llama a `cerrar()` cuando ya no se use.
 * @param {string} nombre  'recurso.metodo'
 * @param {any} [entrada]
 * @returns {ConsultaViva}
 */
export function crearConsulta(nombre, entrada = {}) {
  const estado = signal(/** @type {'cargando'|'listo'|'error'} */ ('cargando'));
  const datos = signal(/** @type {any} */ (null));
  const error = signal(/** @type {any} */ (null));
  const lento = signal(false);
  let actual = { ...partir(nombre), entrada };
  let secuencia = 0;
  let cerrada = false;
  /** @type {any} */
  let temporizador = null;

  /** @type {Registro} */
  const registro = { patrones: [], invalidar: () => { pedir(true); } };
  const fijarPatrones = () => {
    registro.patrones = API[actual.recurso]?.consultas?.[actual.metodo]?.invalidaCon || [];
  };
  fijarPatrones();

  /** @param {boolean} silencioso */
  async function pedir(silencioso) {
    if (cerrada) return;
    const n = ++secuencia;
    if (!silencioso || estado.peek() !== 'listo') {
      batch(() => { estado.value = 'cargando'; lento.value = false; });
      clearTimeout(temporizador);
      temporizador = setTimeout(() => { if (n === secuencia && estado.peek() === 'cargando') lento.value = true; }, MS_LENTO);
    }
    await servidorListo;
    if (cerrada || n !== secuencia) return;
    const existe = !!API[actual.recurso]?.consultas?.[actual.metodo];
    const r = existe ? await llamar(actual.recurso, actual.metodo, actual.entrada) : fallo('NO_DISPONIBLE');
    if (cerrada || n !== secuencia) return;
    clearTimeout(temporizador);
    batch(() => {
      lento.value = false;
      if (r.ok) { datos.value = r.datos; error.value = null; estado.value = 'listo'; }
      else { error.value = r.error; estado.value = 'error'; }
    });
  }

  activas.add(registro);
  pedir(false);

  return {
    estado,
    datos,
    error,
    lento,
    recargar: () => pedir(false),
    cambiar(nuevoNombre, nuevaEntrada) {
      actual = { ...partir(nuevoNombre), entrada: nuevaEntrada };
      fijarPatrones();
      return pedir(false);
    },
    cerrar() {
      cerrada = true;
      clearTimeout(temporizador);
      activas.delete(registro);
      marcadas.delete(registro);
    },
  };
}

/** @param {string} nombre @param {any} entrada */
const claveDe = (nombre, entrada) => `${nombre}|${JSON.stringify(entrada ?? {})}`;

/**
 * Hook: consulta reactiva que se vuelve a pedir si cambia `nombre` o `entrada` (comparada por valor)
 * y cuando llegan sus eventos de invalidación. Se cierra al desmontar.
 * @param {string} nombre @param {any} [entrada]
 * @returns {import('../contratos/servidor.js').Consulta}
 */
export function usarConsulta(nombre, entrada = {}) {
  const clave = claveDe(nombre, entrada);
  /** @type {{current: ConsultaViva|null}} */
  const ref = useRef(null);
  const claveRef = useRef(clave);
  if (!ref.current) ref.current = crearConsulta(nombre, entrada);
  useEffect(() => {
    if (claveRef.current !== clave) {
      claveRef.current = clave;
      ref.current?.cambiar(nombre, entrada);
    }
  }, [clave]);
  useEffect(() => () => { ref.current?.cerrar(); }, []);
  return ref.current;
}

// ─────────────────────────────────────────────────────────────────────────────
// Comandos
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Comando fuera de un componente.
 * @param {string} nombre 'recurso.metodo'
 */
export function crearComando(nombre) {
  const { recurso, metodo } = partir(nombre);
  const enCurso = signal(false);
  const error = signal(/** @type {any} */ (null));
  const ultimo = signal(/** @type {any} */ (null));
  return {
    enCurso,
    error,
    ultimo,
    /** @param {any} [entrada] @returns {Promise<import('../contratos/api.js').Resultado<any>>} */
    async ejecutar(entrada) {
      enCurso.value = true;
      try {
        const existe = !!API[recurso]?.comandos?.[metodo];
        const r = existe ? await llamar(recurso, metodo, entrada) : fallo('NO_DISPONIBLE');
        batch(() => { ultimo.value = r; error.value = r.ok ? null : r.error; });
        return r;
      } finally {
        enCurso.value = false;
      }
    },
  };
}

/**
 * Hook: `{ejecutar(entrada) → Resultado, enCurso, error, ultimo}`. Nunca lanza.
 * @param {string} nombre
 */
export function usarComando(nombre) {
  return useMemo(() => crearComando(nombre), [nombre]);
}
