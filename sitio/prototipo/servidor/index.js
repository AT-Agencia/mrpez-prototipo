// @ts-check
/**
 * Arranque del servidor simulado. Dueño: PV-02. Firmas: `contratos/servidor.js` (Servidor).
 *
 *   const servidor = await iniciarServidor({ modo: 'prueba', semilla: 'mrpez-v2' });
 *   const r = await servidor.api.sesion.personas();
 *
 * Orden: bus → reloj → almacén → planificador → ajustes → conectores → servicios → manejadores → API →
 * mundo (instantánea guardada o mundo nuevo) → guardado automático.
 *
 * Mundo inicial: `opciones.generarMundo({semilla, inicio, ahora})` devuelve `{colecciones, ahora?}` o
 * directamente `Record<coleccion, entidad[]>` (síncrono o promesa). Sin generador se usa
 * `mundoMinimo` (cuatro personas, una por rol, y las conexiones del contrato). PV-03 aporta el
 * generador real y el coordinador lo pasa aquí.
 */
import { effect, signal } from '../vendor/signals-core@1.14.5/signals-core.mjs';
import { SEMILLA, INSTANTE_INICIAL, INICIO_HISTORIA, VERSION_ESQUEMA, clavePersistencia } from '../contratos/servidor.js';
import { IDS_CONECTOR } from '../contratos/conectores.js';
import { aMs } from '../nucleo/tiempo.js';
import { crearBus } from './bus.js';
import { crearReloj } from './reloj.js';
import { crearAlmacen } from './almacen.js';
import { crearPlanificador } from './planificador.js';
import { crearServicioAjustes } from './ajustes.js';
import { crearPersistencia, crearGuardadoDiferido, tomarPestana } from './persistencia.js';
import { crearConectores, documentoConector } from './conectores/base.js';
import { crearApi } from './api/base.js';
import { RECURSOS } from './api/index.js';
import { MANEJADORES } from './manejadores/index.js';
import { CONECTORES_ACTIVOS } from './conectores/index.js';
import { SERVICIOS } from './servicios.js';

/** Cada cuántos minutos simulados se avisa `reloj.avanzado` en tiempo acelerado si no corrió ninguna tarea. */
const AVISO_ACELERADO_MIN = 15;

/**
 * Mundo mínimo para arrancar sin el generador de PV-03: personas sintéticas y conexiones.
 * @param {{semilla?:string, inicio?:string, ahora?:string}} [_opciones]
 * @returns {{colecciones: Record<string, any[]>, ahora: string}}
 */
export function mundoMinimo(_opciones = {}) {
  const base = { creadoEn: INICIO_HISTORIA, actualizadoEn: INICIO_HISTORIA, version: 1 };
  const usuarios = [
    { id: 'USR-0001', nombre: 'Valentina Ríos', iniciales: 'VR', rol: 'administracion', activo: true, turno: 'manana' },
    { id: 'USR-0002', nombre: 'Camilo Pérez', iniciales: 'CP', rol: 'atencion', activo: true, turno: 'manana' },
    { id: 'USR-0003', nombre: 'Daniela Ortiz', iniciales: 'DO', rol: 'coordinacion', activo: true, turno: 'manana' },
    { id: 'USR-0004', nombre: 'Andrés Mejía', iniciales: 'AM', rol: 'tecnico', activo: true, turno: 'manana', zonas: [], capacidadHorasDia: 8 },
  ].map((u) => ({ ...u, ...base }));
  const conectores = IDS_CONECTOR.map((id) => ({ ...documentoConector(id), ...base }));
  return { colecciones: { usuarios, conectores }, ahora: INSTANTE_INICIAL };
}

/**
 * @typedef {{
 *   modo?: 'normal'|'prueba',
 *   semilla?: string,
 *   persistencia?: 'indexeddb'|'memoria',
 *   adaptadorPersistencia?: import('../contratos/servidor.js').Persistencia,
 *   generarMundo?: (o:{semilla:string, inicio:string, ahora:string}) => any,
 *   latencia?: boolean,
 *   guardadoAutomatico?: boolean,
 *   sesionInicial?: string|null,
 *   recursos?: any[], manejadores?: any[], conectores?: any[], servicios?: Record<string, any>,
 *   alErrorInterno?: (e:any, donde:string) => void,
 * }} OpcionesIniciar
 */

/**
 * @param {OpcionesIniciar} [opciones]
 */
export async function iniciarServidor(opciones = {}) {
  const modo = opciones.modo === 'prueba' ? 'prueba' : 'normal';
  const prueba = modo === 'prueba';
  let semilla = opciones.semilla || SEMILLA;
  const generarMundo = opciones.generarMundo || mundoMinimo;
  const tipoPersistencia = opciones.adaptadorPersistencia ? 'externa' : (opciones.persistencia || (prueba ? 'memoria' : 'indexeddb'));
  const persistencia = opciones.adaptadorPersistencia || crearPersistencia(/** @type {any} */ (tipoPersistencia));
  const guardadoAutomatico = opciones.guardadoAutomatico ?? (!prueba || !!opciones.adaptadorPersistencia);
  let latenciaActiva = opciones.latencia ?? !prueba;
  const alErrorInterno = opciones.alErrorInterno || ((e, donde) => { console.error(`Error interno en ${donde}:`, e); });

  // ── Piezas ───────────────────────────────────────────────────────────────
  const bus = crearBus({ alError: ({ evento, patron, error }) => alErrorInterno(error, `suscriptor ${patron} de ${evento.nombre}`) });
  const reloj = crearReloj({ acelerable: !prueba });
  const almacen = crearAlmacen({ ahora: reloj.ahora, bus });
  const planificador = crearPlanificador({ almacen, reloj });
  reloj.conectarPlanificador(planificador.ejecutarHasta);
  const ajustes = crearServicioAjustes(almacen);
  const conectores = crearConectores({
    almacen, planificador, reloj, ajustes,
    semilla: () => semilla,
    descriptores: opciones.conectores || CONECTORES_ACTIVOS,
    latenciaReal: () => latenciaActiva,
  });

  /** @type {Record<string, any>} */
  const servicios = {};
  const depServicios = { almacen, planificador, bus, reloj, ajustes, ajuste: (/** @type {string} */ c) => ajustes.leer(c), conectores, servicios };
  for (const [nombre, impl] of Object.entries(opciones.servicios || SERVICIOS)) {
    servicios[nombre] = typeof impl === 'function' ? impl(depServicios) : impl;
  }
  conectores.conectarServicios(servicios);

  for (const registrar of opciones.manejadores || MANEJADORES) {
    registrar({ bus, planificador, almacen, servicios, ajuste: depServicios.ajuste, ajustes, conectores, reloj });
  }

  // ── Sesión ───────────────────────────────────────────────────────────────
  /** @type {{usuario:any, rol:any}|null} */
  let sesionActual = null;
  const sesion = {
    actual: () => sesionActual,
    /** @param {any} usuario */
    fijar(usuario) { sesionActual = { usuario, rol: usuario.rol }; guardado?.programar(); },
    limpiar() { sesionActual = null; guardado?.programar(); },
  };
  /** @param {string|null|undefined} usuarioId */
  function restaurarSesion(usuarioId) {
    const u = usuarioId ? almacen.obtener('usuarios', usuarioId) : null;
    sesionActual = u && u.activo !== false ? { usuario: u, rol: u.rol } : null;
  }

  // ── Mundo ────────────────────────────────────────────────────────────────
  /** @type {'restaurado'|'generado'} */
  let origenMundo = 'generado';

  /** @param {{nuevo?: boolean}} [op] */
  async function cargarMundo(op = {}) {
    /** @type {any} */
    let guardada = null;
    if (!op.nuevo) {
      try { guardada = await persistencia.leer(clavePersistencia(semilla)); } catch { guardada = null; }
    }
    const meta = guardada?._meta?.[0];
    if (guardada && meta?.versionEsquema === VERSION_ESQUEMA) {
      const { _meta, ...colecciones } = guardada;
      almacen.cargar(colecciones);
      await reloj.fijar(meta.ahora || INSTANTE_INICIAL);
      if (typeof meta.latencia === 'boolean' && opciones.latencia === undefined && !prueba) latenciaActiva = meta.latencia;
      restaurarSesion(meta.sesionUsuarioId);
      origenMundo = 'restaurado';
    } else {
      const mundo = await generarMundo({ semilla, inicio: INICIO_HISTORIA, ahora: INSTANTE_INICIAL });
      const colecciones = mundo?.colecciones ?? mundo ?? {};
      almacen.cargar(colecciones);
      await reloj.fijar(mundo?.ahora || INSTANTE_INICIAL);
      origenMundo = 'generado';
    }
    await almacen.tx((t) => conectores.asegurar(t));
  }

  function instantanea() {
    return {
      ...almacen.instantanea(),
      _meta: [{ versionEsquema: VERSION_ESQUEMA, semilla, ahora: reloj.ahora(), sesionUsuarioId: sesionActual?.usuario?.id ?? null, latencia: latenciaActiva }],
    };
  }

  // ── Pestaña activa (solo con IndexedDB) ──────────────────────────────────
  const pestanaActiva = signal(true);
  /** @type {Awaited<ReturnType<typeof tomarPestana>>|null} */
  let bloqueo = null;
  if (/** @type {any} */ (persistencia).tipo === 'indexeddb') {
    bloqueo = await tomarPestana({ alCambiar: (v) => { pestanaActiva.value = v; } });
    pestanaActiva.value = bloqueo.activa;
  }

  /** @type {ReturnType<typeof crearGuardadoDiferido>|null} */
  let guardado = null;
  if (guardadoAutomatico) {
    guardado = crearGuardadoDiferido({
      persistencia,
      clave: () => clavePersistencia(semilla),
      obtener: instantanea,
      activo: () => pestanaActiva.peek(),
      alError: (e) => alErrorInterno(e, 'guardado'),
    });
    // Al ocultar o cerrar la pestaña no se espera el retardo: se guarda ya lo pendiente.
    const doc = /** @type {any} */ (globalThis).document;
    if (doc?.addEventListener && /** @type {any} */ (persistencia).tipo === 'indexeddb') {
      const guardarYa = () => { guardado?.vaciar(); };
      globalThis.addEventListener?.('pagehide', guardarYa);
      doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'hidden') guardarYa(); });
    }
  }

  await cargarMundo();
  if (!sesionActual) {
    const inicial = opciones.sesionInicial !== undefined
      ? opciones.sesionInicial
      : (prueba ? almacen.consultar('usuarios', { indice: 'rol', valor: 'administracion', orden: 'id', limite: 1 })[0]?.id ?? null : null);
    restaurarSesion(inicial);
  }

  // ── Reloj → evento `reloj.avanzado` ──────────────────────────────────────
  let desdeAcelerado = /** @type {string|null} */ (null);
  reloj.alAvanzar(async (r, origen) => {
    if (r.hasta === r.desde) return;
    if (origen === 'acelerado') {
      desdeAcelerado = desdeAcelerado || r.desde;
      const transcurrido = (aMs(r.hasta) - aMs(desdeAcelerado)) / 60000;
      if (r.tareasEjecutadas === 0 && transcurrido < AVISO_ACELERADO_MIN) { guardado?.programar(); return; }
      const desde = desdeAcelerado;
      desdeAcelerado = null;
      await almacen.tx((t) => t.emitir('reloj.avanzado', { desde, hasta: r.hasta, tareasEjecutadas: r.tareasEjecutadas }), { actorId: null });
    } else {
      desdeAcelerado = null;
      await almacen.tx((t) => t.emitir('reloj.avanzado', { desde: r.desde, hasta: r.hasta, tareasEjecutadas: r.tareasEjecutadas }), { actorId: null });
    }
    guardado?.programar();
  });

  // ── Guardado automático tras cada confirmación ───────────────────────────
  let primera = true;
  const dejarDeObservar = effect(() => {
    almacen.revision.value; // dependencia
    if (primera) { primera = false; return; }
    guardado?.programar();
  });

  // ── API ──────────────────────────────────────────────────────────────────
  /** @param {{semilla?: string}} [op] */
  async function reiniciar(op = {}) {
    reloj.modo('pausado');
    await reloj.esperar();
    await almacen.esperar();
    guardado?.cancelar();
    const usuarioId = sesionActual?.usuario?.id ?? null;
    if (op.semilla) semilla = op.semilla;
    bus.limpiar();
    await cargarMundo({ nuevo: true });
    restaurarSesion(usuarioId);
    await almacen.tx((t) => t.emitir('mundo.reiniciado', { semilla }), { actorId: usuarioId });
    guardado?.programar();
  }

  const interno = {
    sesion,
    semilla: () => semilla,
    latencia: { activa: () => latenciaActiva, fijar: (/** @type {boolean} */ v) => { latenciaActiva = !!v; guardado?.programar(); } },
    reiniciar,
  };

  const nucleoApi = crearApi({
    recursos: opciones.recursos || RECURSOS,
    almacen, reloj, planificador, bus, ajustes, conectores, servicios, sesion,
    latencia: () => latenciaActiva,
    semilla,
    interno,
    alErrorInterno,
  });

  const servidor = {
    modo,
    api: nucleoApi.api,
    almacen,
    bus,
    reloj,
    planificador,
    ajustes,
    conectores,
    servicios,
    sesion,
    /** Reinicia el mundo (contrato: `reiniciar(opciones?)`). */
    reiniciar,
    /** Semilla vigente. */
    semilla: () => semilla,
    /** `'restaurado'` si se recuperó una instantánea; `'generado'` si es un mundo nuevo. */
    origenMundo: () => origenMundo,
    /** Pestaña activa (Web Lock). Si es `false`, esta pestaña no guarda; `usarAqui()` la recupera. */
    pestana: {
      activa: pestanaActiva,
      async usarAqui() {
        if (!bloqueo) return true;
        const ok = await bloqueo.usarAqui();
        if (ok) await cargarMundo();
        return ok;
      },
    },
    /** Guarda ya la instantánea pendiente. */
    persistir: async () => { if (guardado) { guardado.programar(); await guardado.vaciar(); } },
    /** Fallos inyectados en la API (pruebas y panel de demostración). */
    inyectarFallo: nucleoApi.inyectarFallo,
    limpiarFallos: nucleoApi.limpiarFallos,
    /** Diagnóstico: recursos que no encajan con el contrato y errores capturados. */
    diagnostico: () => ({
      problemas: nucleoApi.problemas.slice(),
      erroresApi: nucleoApi.errores(),
      erroresBus: bus.errores(),
      erroresTareas: planificador.errores(),
      tamanos: almacen.tamanos(),
    }),
    /** Detiene temporizadores (modo acelerado y guardado). Para pruebas y cierre. */
    async detener() {
      reloj.detener();
      dejarDeObservar();
      if (guardado) await guardado.vaciar();
      bloqueo?.soltar();
    },
  };
  return servidor;
}

/** @typedef {Awaited<ReturnType<typeof iniciarServidor>>} ServidorSimulado */
