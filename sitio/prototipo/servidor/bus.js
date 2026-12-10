// @ts-check
/**
 * Bus de eventos del servidor simulado. Dueño: PV-02. Firmas: `contratos/servidor.js` (Bus).
 *
 * - `publicar` lo llama el almacén DESPUÉS de confirmar una transacción. Entrega los eventos en orden
 *   y espera a cada suscriptor antes de pasar al siguiente: así, cuando una transacción termina, los
 *   efectos encadenados (tareas programadas, mensajes en cola) ya existen. Esto hace el avance del
 *   reloj determinista.
 * - Un error en un suscriptor se registra en `errores` y no interrumpe a los demás.
 * - Patrones: nombre exacto, `entidad.*` o `*`.
 */
import { encajaEvento } from '../contratos/api.js';
import { crearId } from '../nucleo/ids.js';

const MAX_RECIENTES = 300;
const MAX_ERRORES = 100;

/**
 * @param {string} patron @param {string} nombre
 */
export function encaja(patron, nombre) {
  return patron === '*' || encajaEvento(patron, nombre);
}

/**
 * @typedef {import('../contratos/eventos.js').SobreEvento} SobreEvento
 * @typedef {{patron:string, fn:(e:SobreEvento)=>void|Promise<void>}} Suscripcion
 */

/**
 * @param {{alError?: (registro:{evento:SobreEvento, patron:string, error:any}) => void}} [opciones]
 */
export function crearBus(opciones = {}) {
  /** @type {Suscripcion[]} */
  let suscripciones = [];
  /** @type {SobreEvento[]} */
  const recientes = [];
  /** @type {{instante:string, evento:string, patron:string, mensaje:string}[]} */
  const errores = [];
  let contador = 0;

  /**
   * @param {string} patron
   * @param {(e:SobreEvento)=>void|Promise<void>} fn
   */
  function escuchar(patron, fn) {
    const sus = { patron, fn };
    suscripciones.push(sus);
    return () => { suscripciones = suscripciones.filter((s) => s !== sus); };
  }

  /**
   * Completa el sobre (`id` correlativo) si falta.
   * @param {Partial<SobreEvento> & {nombre:string}} e
   * @returns {SobreEvento}
   */
  function sellar(e) {
    contador += 1;
    return Object.freeze({
      id: e.id || crearId('EVT', contador),
      nombre: /** @type {any} */ (e.nombre),
      carga: Object.freeze({ ...(e.carga || {}) }),
      instante: e.instante || '',
      actorId: e.actorId ?? null,
      clave: e.clave ?? null,
    });
  }

  /** @param {(Partial<SobreEvento> & {nombre:string})[]} eventos */
  async function publicar(eventos) {
    for (const crudo of eventos) {
      const evento = sellar(crudo);
      recientes.push(evento);
      if (recientes.length > MAX_RECIENTES) recientes.splice(0, recientes.length - MAX_RECIENTES);
      // Copia: un suscriptor puede darse de baja (o alta) mientras se entrega.
      for (const sus of suscripciones.slice()) {
        if (!encaja(sus.patron, evento.nombre)) continue;
        try {
          await sus.fn(evento);
        } catch (error) {
          errores.push({ instante: evento.instante, evento: evento.nombre, patron: sus.patron, mensaje: String(error?.message || error) });
          if (errores.length > MAX_ERRORES) errores.shift();
          opciones.alError?.({ evento, patron: sus.patron, error });
        }
      }
    }
  }

  return {
    escuchar,
    publicar,
    /** @param {number} [n] */
    recientes: (n = 50) => recientes.slice(-n),
    /** Errores de suscriptores (diagnóstico del panel de demostración y de las pruebas). */
    errores: () => errores.slice(),
    /** Vacía el registro (al reiniciar el mundo). Mantiene las suscripciones y el correlativo. */
    limpiar() { recientes.length = 0; errores.length = 0; },
  };
}
