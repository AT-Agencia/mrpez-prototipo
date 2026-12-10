// @ts-check
/**
 * Planificador de tareas persistidas. Dueño: PV-02. Firmas: `contratos/servidor.js` (Planificador).
 *
 * - Las tareas viven en la colección `tareasProgramadas` (se guardan con el mundo).
 * - `programar(t, {tipo, ejecutarEn, clave, datos})` es idempotente por `clave`: si ya existe una tarea
 *   con esa clave se devuelve la existente sin cambios. Excepción: si la existente está `cancelada`,
 *   se reactiva con el nuevo instante y los nuevos datos (así «cancelar y volver a programar» un
 *   recordatorio con la misma clave funciona).
 * - `ejecutarHasta(hasta)` ejecuta en orden cronológico (y, a igual instante, en orden de creación)
 *   las tareas pendientes con `ejecutarEn <= hasta`, incluidas las que programen otras tareas durante
 *   el mismo avance. Antes de cada tarea mueve el reloj a su instante. Cada tarea corre en su propia
 *   transacción; si falla, se revierte, se marca `fallida` con el error y el avance continúa.
 *   Límite: LIMITE_TAREAS_POR_AVANCE por llamada.
 * - Un tipo de `TAREAS_EN_ESPERA_DE_MODULO` sin manejador no se ejecuta ni falla: sigue `pendiente`
 *   hasta que su módulo registre el manejador. Cualquier otro tipo sin manejador falla con NO_DISPONIBLE.
 */
import { LIMITE_TAREAS_POR_AVANCE, TAREAS_EN_ESPERA_DE_MODULO } from '../contratos/servidor.js';
import { aMs, deMs } from '../nucleo/tiempo.js';
import { numeroDe } from '../nucleo/ids.js';
import { ErrorAlmacen } from './almacen.js';

const COL = 'tareasProgramadas';

/**
 * @typedef {import('../contratos/servidor.js').Transaccion} Transaccion
 * @typedef {import('../contratos/servidor.js').SolicitudTarea} SolicitudTarea
 * @typedef {import('../contratos/entidades.js').TareaProgramada} TareaProgramada
 * @typedef {(tarea:TareaProgramada, ctx:{t:Transaccion, ahora:string, programar:(s:SolicitudTarea)=>TareaProgramada}) => void|Promise<void>} ManejadorTarea
 */

/**
 * @param {{
 *   almacen: import('./almacen.js').AlmacenServidor,
 *   reloj: {mover:(instante:string)=>void},
 *   limite?: number,
 * }} dependencias
 */
export function crearPlanificador({ almacen, reloj, limite = LIMITE_TAREAS_POR_AVANCE }) {
  /** @type {Map<string, ManejadorTarea>} */
  const manejadores = new Map();
  /** Tareas programadas o reactivadas desde el último vistazo del bucle de ejecución. @type {TareaProgramada[]} */
  let recientes = [];
  /** @type {{instante:string, tareaId:string, tipo:string, mensaje:string}[]} */
  const errores = [];

  /** @param {any} v */
  function normalizar(v) {
    try { return deMs(aMs(v)); } catch { throw new ErrorAlmacen('VALIDACION', `Instante no válido para la tarea: ${v}`); }
  }

  /**
   * @param {Transaccion} t
   * @param {SolicitudTarea} solicitud
   * @returns {TareaProgramada}
   */
  function programar(t, solicitud) {
    const { tipo, ejecutarEn, clave, datos } = solicitud || /** @type {any} */ ({});
    if (typeof tipo !== 'string' || !tipo) throw new ErrorAlmacen('VALIDACION', 'La tarea necesita un tipo.');
    if (typeof clave !== 'string' || !clave) throw new ErrorAlmacen('VALIDACION', 'La tarea necesita una clave.');
    const instante = normalizar(ejecutarEn);
    const existente = t.consultar(COL, { indice: 'clave', valor: clave })[0];
    if (existente) {
      if (existente.estado !== 'cancelada') return existente;
      const reactivada = t.actualizar(COL, existente.id, { tipo, ejecutarEn: instante, datos: datos ?? null, estado: 'pendiente', intentos: 0, ultimoError: null });
      recientes.push(reactivada);
      return reactivada;
    }
    const tarea = t.insertar(COL, { tipo, ejecutarEn: instante, clave, datos: datos ?? null, estado: 'pendiente', intentos: 0, ultimoError: null });
    recientes.push(tarea);
    return tarea;
  }

  /** @param {Transaccion} t @param {string} clave */
  function cancelar(t, clave) {
    const existente = t.consultar(COL, { indice: 'clave', valor: clave })[0];
    if (!existente || existente.estado !== 'pendiente') return false;
    t.actualizar(COL, existente.id, { estado: 'cancelada' });
    return true;
  }

  /** @param {string} tipo @param {ManejadorTarea} fn */
  function registrarManejador(tipo, fn) {
    manejadores.set(tipo, fn);
  }

  /** @param {TareaProgramada} tarea */
  async function ejecutarUna(tarea) {
    reloj.mover(tarea.ejecutarEn);
    try {
      await almacen.tx(async (t) => {
        const actual = t.obtener(COL, tarea.id);
        if (!actual || actual.estado !== 'pendiente') return;
        const fn = manejadores.get(actual.tipo);
        if (!fn) throw new ErrorAlmacen('NO_DISPONIBLE', `No hay manejador registrado para «${actual.tipo}».`);
        await fn(actual, { t, ahora: t.ahora, programar: (s) => programar(t, s) });
        const despues = t.obtener(COL, actual.id);
        if (despues && despues.estado === 'pendiente') {
          t.actualizar(COL, actual.id, { estado: 'ejecutada', intentos: actual.intentos + 1, ultimoError: null });
        }
      }, { actorId: null });
      return true;
    } catch (error) {
      const mensaje = String(/** @type {any} */ (error)?.message || error);
      errores.push({ instante: tarea.ejecutarEn, tareaId: tarea.id, tipo: tarea.tipo, mensaje });
      if (errores.length > 100) errores.shift();
      await almacen.tx((t) => {
        const actual = t.obtener(COL, tarea.id);
        if (actual && actual.estado === 'pendiente') t.actualizar(COL, actual.id, { estado: 'fallida', intentos: actual.intentos + 1, ultimoError: mensaje });
      }, { actorId: null });
      return false;
    }
  }

  /**
   * @param {string} hasta
   * @returns {Promise<number>} Tareas ejecutadas (con éxito o con fallo).
   */
  async function ejecutarHasta(hasta) {
    const tope = aMs(hasta);
    /** @type {Map<string, number>} */
    const memo = new Map();
    /** @param {string} s */
    const ms = (s) => { let v = memo.get(s); if (v === undefined) { v = aMs(s); memo.set(s, v); } return v; };
    /** @param {TareaProgramada} a @param {TareaProgramada} b */
    const antes = (a, b) => (ms(a.ejecutarEn) - ms(b.ejecutarEn)) || ((numeroDe(a.id) ?? 0) - (numeroDe(b.id) ?? 0));

    recientes = [];
    const cola = almacen.consultar(COL, { indice: 'estado', valor: 'pendiente', filtro: (e) => ms(e.ejecutarEn) <= tope }).sort(antes);
    let i = 0;
    let ejecutadas = 0;
    while (ejecutadas < limite) {
      if (recientes.length) {
        // Inserta en orden las recién programadas que vencen dentro de este avance.
        for (const nueva of recientes.splice(0)) {
          if (ms(nueva.ejecutarEn) > tope) continue;
          let j = i;
          while (j < cola.length && antes(cola[j], nueva) <= 0) j += 1;
          cola.splice(j, 0, nueva);
        }
      }
      const siguiente = cola[i];
      if (!siguiente) break;
      i += 1;
      const actual = almacen.obtener(COL, siguiente.id);
      if (!actual || actual.estado !== 'pendiente' || actual.ejecutarEn !== siguiente.ejecutarEn) {
        // Cancelada, ya ejecutada o reprogramada (la versión vigente llega por `recientes`).
        continue;
      }
      // Módulo aún no construido: la tarea espera a su manejador sin fallar.
      if (!manejadores.has(actual.tipo) && TAREAS_EN_ESPERA_DE_MODULO.includes(actual.tipo)) continue;
      await ejecutarUna(actual);
      ejecutadas += 1;
    }
    return ejecutadas;
  }

  /**
   * @param {{tipo?:string, estado?:string}} [filtro]
   * @returns {TareaProgramada[]}
   */
  function listar(filtro = {}) {
    return almacen.consultar(COL, {
      ...(filtro.estado ? { indice: 'estado', valor: filtro.estado } : {}),
      ...(filtro.tipo ? { filtro: (e) => e.tipo === filtro.tipo } : {}),
      orden: (a, b) => (aMs(a.ejecutarEn) - aMs(b.ejecutarEn)) || ((numeroDe(a.id) ?? 0) - (numeroDe(b.id) ?? 0)),
    });
  }

  return {
    programar,
    cancelar,
    registrarManejador,
    ejecutarHasta,
    listar,
    /** Tipos con manejador (diagnóstico). */
    tipos: () => [...manejadores.keys()],
    /** Fallos recientes de tareas (diagnóstico del panel de demostración y pruebas). */
    errores: () => errores.slice(),
  };
}

/** @typedef {ReturnType<typeof crearPlanificador>} PlanificadorServidor */
