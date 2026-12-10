// @ts-check
/**
 * Trabajo sin conexión del técnico (PV-15).
 *
 * Lo que el técnico hace en una visita se guarda primero en el teléfono (borrador por visita) y se
 * manda al servidor con una cola ordenada. Si no hay conexión, o el almacenamiento de fotos no
 * responde, la cola espera y se vacía sola al volver: con el evento `online`, al cambiar el estado de
 * un conector y con un reintento cada pocos segundos. Nada se pierde al recargar (almacenamiento local;
 * en modo prueba, en memoria, igual que el servidor simulado).
 *
 * Operaciones de la cola: `estado` (en camino, llegada), `foto`, `guardar` (una sola por visita, al
 * final), `enviar` y `fallida`.
 */
import { signal, computed } from '@preact/signals';
import { api, escucharEventos } from '../../app/api.js';
import { modo } from '../../app/modo.js';
import { sesion } from '../../app/acceso.js';
import { notificar } from '../../ui/index.js';

/**
 * @typedef {{idLocal:string, src:string, archivoId?:string|null}} FotoLocal
 * @typedef {{
 *   citaId:string, reporteId?:string|null, cliente?:string, estadoLocal?:string|null,
 *   campos: Record<string, any>, fotos: {antes: FotoLocal[], despues: FotoLocal[]},
 *   enviarSolicitado?: boolean, fallida?: {motivo:string}|null, aviso?: any, error?: string|null,
 *   marcadoPorSubir?: boolean, actualizadoEn: number
 * }} Borrador
 * @typedef {{id:string, citaId:string, tipo:'estado'|'foto'|'guardar'|'enviar'|'fallida', estado?:string,
 *   momento?:'antes'|'despues', idLocal?:string, motivo?:string, intentos:number, error?:string|null}} Operacion
 */

const REINTENTO_MS = 4000;
const TRANSITORIOS = ['NO_DISPONIBLE', 'INTERNO', 'SIN_SESION'];

/** Almacenamiento del dispositivo. */
const memoria = new Map();
const dispositivo = {
  /** @param {string} k */
  leer(k) {
    if (modo.prueba) return memoria.get(k) ?? null;
    try { return globalThis.localStorage?.getItem(k) ?? null; } catch { return null; }
  },
  /** @param {string} k @param {string} v */
  escribir(k, v) {
    if (modo.prueba) { memoria.set(k, v); return true; }
    try { globalThis.localStorage?.setItem(k, v); return true; } catch { return false; }
  },
  /** @param {string} k */
  borrar(k) { memoria.delete(k); try { globalThis.localStorage?.removeItem(k); } catch { /* sin almacenamiento */ } },
};

/** ¿Hay conexión? (navegador). */
export const enLinea = signal(globalThis.navigator?.onLine !== false);
/** Sincronizando ahora. */
export const sincronizando = signal(false);
/** Último problema transitorio (texto para la persona) o null. */
export const problema = signal(/** @type {string|null} */ (null));
/** Estado del dispositivo: borradores por visita y cola. */
export const local = signal(/** @type {{borradores: Record<string, Borrador>, cola: Operacion[]}} */ ({ borradores: {}, cola: [] }));
/** Operaciones pendientes. */
export const pendientes = computed(() => local.value.cola.length);

let usuarioCargado = /** @type {string|null} */ (null);
/** Visitas que el teléfono ya envió en esta sesión (no se vuelve a abrir su borrador). */
const cerradas = new Set();
let avisoEspacio = false;
let temporizador = /** @type {any} */ (null);
let corriendo = false;

const claveDe = (/** @type {string} */ uid) => `mrpez-v2:tecnico:${uid}`;

/** Carga el estado del técnico de la sesión (una vez por persona). */
export function prepararDispositivo() {
  const uid = sesion.value?.usuario?.id ?? null;
  if (!uid || uid === usuarioCargado) return;
  usuarioCargado = uid;
  let guardado = null;
  try { guardado = JSON.parse(dispositivo.leer(claveDe(uid)) || 'null'); } catch { guardado = null; }
  local.value = guardado && guardado.borradores && Array.isArray(guardado.cola) ? guardado : { borradores: {}, cola: [] };
  programarVaciado(0);
}

function persistir() {
  if (!usuarioCargado) return;
  const ok = dispositivo.escribir(claveDe(usuarioCargado), JSON.stringify(local.value));
  if (!ok && !avisoEspacio) {
    avisoEspacio = true;
    notificar({ tono: 'error', texto: 'El teléfono no tiene espacio para guardar más fotos sin conexión. Envía lo pendiente apenas tengas señal.' });
  }
}

/** @param {(estado: {borradores: Record<string, Borrador>, cola: Operacion[]}) => void} fn */
function cambiar(fn) {
  const copia = structuredClone(local.value);
  fn(copia);
  local.value = copia;
  persistir();
}

/** Borrador de una visita (o null). @param {string} citaId */
export const borradorDe = (citaId) => local.value.borradores[citaId] ?? null;

/** Operaciones pendientes de una visita. @param {string} citaId */
export const pendientesDe = (citaId) => local.value.cola.filter((o) => o.citaId === citaId);

/**
 * Crea el borrador de la visita a partir del reporte del servidor (si existe).
 * @param {string} citaId @param {{reporte?: any, cliente?: string}} [base]
 */
export function asegurarBorrador(citaId, base = {}) {
  if (local.value.borradores[citaId]) return local.value.borradores[citaId];
  if (cerradas.has(citaId)) return null;
  const r = base.reporte;
  /** @type {Borrador} */
  const b = {
    citaId, reporteId: r?.id ?? null, cliente: base.cliente, estadoLocal: null,
    campos: r ? {
      estadoInicial: r.estadoInicial || '', parametros: { ...(r.parametros || {}) },
      checklist: r.checklist?.length && r.version > 1 ? r.checklist : [], actividades: r.actividades || [],
      recomendaciones: r.recomendaciones || '', productosSugeridos: r.productosSugeridos || [],
      frecuenciaRecomendadaDias: r.frecuenciaRecomendadaDias ?? null, conformidad: r.conformidad ?? null,
    } : { estadoInicial: '', parametros: {}, checklist: [], actividades: [], recomendaciones: '', productosSugeridos: [], frecuenciaRecomendadaDias: null, conformidad: null },
    fotos: {
      antes: (r?.fotosUrl?.antes || []).map((/** @type {any} */ f) => ({ idLocal: f.id, src: f.url, archivoId: f.id })),
      despues: (r?.fotosUrl?.despues || []).map((/** @type {any} */ f) => ({ idLocal: f.id, src: f.url, archivoId: f.id })),
    },
    actualizadoEn: Date.now(),
  };
  cambiar((e) => { e.borradores[citaId] = b; });
  return b;
}

/** Descarta el borrador de una visita (y lo que tuviera en cola). @param {string} citaId */
export function descartarBorrador(citaId) {
  cambiar((e) => { delete e.borradores[citaId]; e.cola = e.cola.filter((o) => o.citaId !== citaId); });
}

let secuencia = 0;
const nuevoId = (/** @type {string} */ p) => `${p}-${Date.now().toString(36)}-${(secuencia++).toString(36)}`;

/** @param {Omit<Operacion, 'id'|'intentos'>} op */
function encolar(op) {
  cambiar((e) => {
    if (op.tipo === 'guardar') e.cola = e.cola.filter((o) => !(o.tipo === 'guardar' && o.citaId === op.citaId));
    e.cola.push({ ...op, id: nuevoId('op'), intentos: 0, error: null });
  });
  programarVaciado(0);
}

// ── Acciones del técnico ─────────────────────────────────────────────────────

/** «Voy en camino» o «Llegué». @param {string} citaId @param {'en-camino'|'en-curso'} estado @param {any} [base] */
export function marcar(citaId, estado, base) {
  asegurarBorrador(citaId, base);
  cambiar((e) => { e.borradores[citaId].estadoLocal = estado; e.borradores[citaId].error = null; });
  encolar({ citaId, tipo: 'estado', estado });
}

/** Cambia campos del reporte (se guarda en el teléfono al instante). @param {string} citaId @param {Record<string, any>} campos */
export function editar(citaId, campos) {
  cambiar((e) => {
    const b = e.borradores[citaId];
    if (!b) return;
    b.campos = { ...b.campos, ...campos };
    b.actualizadoEn = Date.now();
  });
  encolar({ citaId, tipo: 'guardar' });
}

/** Añade una foto. @param {string} citaId @param {'antes'|'despues'} momento @param {string} src */
export function agregarFoto(citaId, momento, src) {
  const idLocal = nuevoId('f');
  cambiar((e) => { e.borradores[citaId]?.fotos[momento].push({ idLocal, src, archivoId: null }); });
  encolar({ citaId, tipo: 'foto', momento, idLocal });
  return idLocal;
}

/** Quita una foto (si ya subió, el guardado siguiente la saca del reporte). @param {string} citaId @param {'antes'|'despues'} momento @param {string} idLocal */
export function quitarFoto(citaId, momento, idLocal) {
  cambiar((e) => {
    const b = e.borradores[citaId];
    if (!b) return;
    b.fotos[momento] = b.fotos[momento].filter((f) => f.idLocal !== idLocal);
    e.cola = e.cola.filter((o) => !(o.tipo === 'foto' && o.idLocal === idLocal));
  });
  encolar({ citaId, tipo: 'guardar' });
}

/** Pide enviar el reporte (sale cuando todo lo anterior subió). @param {string} citaId */
export function solicitarEnvio(citaId) {
  cambiar((e) => { const b = e.borradores[citaId]; if (b) { b.enviarSolicitado = true; b.error = null; } });
  encolar({ citaId, tipo: 'guardar' });
  encolar({ citaId, tipo: 'enviar' });
}

/** Visita fallida con su motivo. @param {string} citaId @param {string} motivo @param {any} [base] */
export function registrarFallida(citaId, motivo, base) {
  asegurarBorrador(citaId, base);
  cambiar((e) => {
    const b = e.borradores[citaId];
    b.fallida = { motivo }; b.estadoLocal = 'fallida'; b.error = null;
    e.cola = e.cola.filter((o) => o.citaId !== citaId || o.tipo === 'estado');
  });
  encolar({ citaId, tipo: 'fallida', motivo });
}

// ── Vaciado de la cola ───────────────────────────────────────────────────────

/** @param {number} ms */
function programarVaciado(ms) {
  clearTimeout(temporizador);
  temporizador = setTimeout(() => { vaciar(); }, ms);
}

/** Campos del reporte para el servidor. @param {Borrador} b */
function paraServidor(b) {
  const c = b.campos || {};
  return {
    estadoInicial: c.estadoInicial || '',
    parametros: Object.fromEntries(Object.entries(c.parametros || {}).filter(([, v]) => v != null && v !== '' && Number.isFinite(Number(v))).map(([k, v]) => [k, Number(v)])),
    checklist: (c.checklist || []).filter((/** @type {any} */ x) => x && typeof x.ok === 'boolean').map((/** @type {any} */ x) => ({ item: x.item, ok: x.ok, ...(x.ok ? {} : { nota: x.nota || '' }) })),
    actividades: c.actividades || [],
    recomendaciones: c.recomendaciones || '',
    productosSugeridos: c.productosSugeridos || [],
    frecuenciaRecomendadaDias: c.frecuenciaRecomendadaDias ?? null,
    conformidad: c.conformidad ?? null,
    fotos: {
      antes: b.fotos.antes.map((f) => f.archivoId).filter(Boolean),
      despues: b.fotos.despues.map((f) => f.archivoId).filter(Boolean),
    },
  };
}

/** Id del reporte de la visita (lo crea si aún no existe). @param {string} citaId */
async function reporteDe(citaId) {
  const b = borradorDe(citaId);
  if (b?.reporteId) return b.reporteId;
  const r = await api.reportes.guardar({ reporte: { citaId } });
  if (!r.ok) return r;
  cambiar((e) => { if (e.borradores[citaId]) e.borradores[citaId].reporteId = r.datos.id; });
  return r.datos.id;
}

/**
 * Ejecuta una operación. Devuelve `{ok}` o el error de la API.
 * @param {Operacion} op @returns {Promise<{ok:true}|{ok:false, error:{codigo:string, mensaje:string}}>}
 */
async function ejecutar(op) {
  const b = borradorDe(op.citaId);
  if (!b) return { ok: true };
  if (op.tipo === 'estado') {
    const r = await api.tecnico.marcarEstado({ citaId: op.citaId, estado: op.estado });
    if (!r.ok) return r.error.codigo === 'REGLA' ? { ok: true } : r;
    cambiar((e) => {
      const x = e.borradores[op.citaId];
      if (!x) return;
      if (r.datos.reporteId) x.reporteId = r.datos.reporteId;
      if (op.estado === 'en-camino') x.aviso = r.datos.aviso ?? null;
    });
    if (op.estado === 'en-camino' && r.datos.aviso) {
      const bloqueado = ['cancelado', 'retenido', 'fallido'].includes(r.datos.aviso.estado);
      notificar(bloqueado
        ? { tono: 'info', texto: `WhatsApp no dejó avisarle a ${b.cliente ?? 'el cliente'} que vas en camino. Llámalo si hace falta.` }
        : { tono: 'exito', texto: `Le avisamos a ${b.cliente ?? 'el cliente'} que vas en camino.` });
    }
    return { ok: true };
  }
  if (op.tipo === 'foto') {
    const foto = b.fotos[op.momento ?? 'antes'].find((f) => f.idLocal === op.idLocal);
    if (!foto || foto.archivoId) return { ok: true };
    const id = await reporteDe(op.citaId);
    if (typeof id !== 'string') return id;
    const r = await api.reportes.subirFoto({ reporteId: id, momento: op.momento, archivo: foto.src, idLocal: op.idLocal, intento: op.intentos + 1 });
    if (!r.ok) return r;
    cambiar((e) => {
      const f = e.borradores[op.citaId]?.fotos[op.momento ?? 'antes'].find((x) => x.idLocal === op.idLocal);
      if (f) f.archivoId = r.datos.id;
    });
    return { ok: true };
  }
  if (op.tipo === 'guardar') {
    const id = b.reporteId;
    const r = await api.reportes.guardar({ reporte: { ...(id ? { id } : { citaId: op.citaId }), ...paraServidor(b) } });
    if (!r.ok) return r;
    if (!id) cambiar((e) => { if (e.borradores[op.citaId]) e.borradores[op.citaId].reporteId = r.datos.id; });
    return { ok: true };
  }
  if (op.tipo === 'enviar') {
    const id = await reporteDe(op.citaId);
    if (typeof id !== 'string') return id;
    const r = await api.reportes.enviar({ id });
    if (!r.ok) return r;
    cerradas.add(op.citaId);
    cambiar((e) => { delete e.borradores[op.citaId]; });
    notificar({ tono: 'exito', texto: `Reporte enviado a ${b.cliente ?? 'el cliente'}. Le llega por WhatsApp con su enlace.` });
    return { ok: true };
  }
  if (op.tipo === 'fallida') {
    const r = await api.tecnico.marcarEstado({ citaId: op.citaId, estado: 'fallida', motivo: op.motivo });
    if (!r.ok) return r;
    cerradas.add(op.citaId);
    cambiar((e) => { delete e.borradores[op.citaId]; });
    notificar({ tono: 'info', texto: `Visita a ${b.cliente ?? 'el cliente'} registrada como no realizada. Coordinación ya lo ve.` });
    return { ok: true };
  }
  return { ok: true };
}

/** Marca el reporte «por subir» en el servidor cuando el envío espera fotos. @param {string} citaId */
async function marcarPorSubir(citaId) {
  const b = borradorDe(citaId);
  if (!b?.enviarSolicitado || b.marcadoPorSubir || !b.reporteId) return;
  const r = await api.reportes.guardar({ reporte: { id: b.reporteId, estado: 'pendiente-subida' } });
  if (r.ok) cambiar((e) => { if (e.borradores[citaId]) e.borradores[citaId].marcadoPorSubir = true; });
}

/** Vacía la cola en orden mientras haya conexión. */
export async function vaciar() {
  if (corriendo || !usuarioCargado) return;
  if (!enLinea.value) { problema.value = null; return; }
  corriendo = true;
  sincronizando.value = local.value.cola.length > 0;
  try {
    while (local.value.cola.length && enLinea.value) {
      const op = local.value.cola[0];
      const r = await ejecutar(op);
      if (!enLinea.value) break;
      if (r.ok) {
        cambiar((e) => { e.cola = e.cola.filter((o) => o.id !== op.id); });
        problema.value = null;
        continue;
      }
      if (TRANSITORIOS.includes(r.error.codigo)) {
        cambiar((e) => { const o = e.cola.find((x) => x.id === op.id); if (o) { o.intentos += 1; o.error = r.error.mensaje; } });
        problema.value = op.tipo === 'foto'
          ? 'Las fotos no están subiendo: el almacenamiento no responde. Quedan en el teléfono y se reintenta solo.'
          : r.error.mensaje;
        if (op.tipo === 'foto') await marcarPorSubir(op.citaId);
        programarVaciado(REINTENTO_MS);
        break;
      }
      // Error definitivo: la operación sale de la cola y la visita muestra el motivo.
      cambiar((e) => {
        e.cola = e.cola.filter((o) => o.id !== op.id);
        const x = e.borradores[op.citaId];
        if (x) {
          x.error = r.error.mensaje;
          if (op.tipo === 'enviar') { x.enviarSolicitado = false; }
          if (op.tipo === 'fallida') { x.fallida = null; x.estadoLocal = null; }
        }
      });
      notificar({ tono: 'error', texto: r.error.mensaje });
    }
  } finally {
    corriendo = false;
    sincronizando.value = false;
  }
}

/** Arranca la escucha de conexión (una vez). */
let escuchando = false;
export function escucharConexion() {
  if (escuchando || typeof window === 'undefined') return;
  escuchando = true;
  window.addEventListener('online', () => { enLinea.value = true; problema.value = null; programarVaciado(0); });
  window.addEventListener('offline', () => { enLinea.value = false; });
  escucharEventos('conector.estado-cambiado', () => { if (local.value.cola.length) programarVaciado(300); });
  escucharEventos('mundo.reiniciado', () => {
    if (usuarioCargado) dispositivo.borrar(claveDe(usuarioCargado));
    local.value = { borradores: {}, cola: [] };
  });
}
