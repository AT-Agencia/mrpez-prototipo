// @ts-check
/**
 * Reloj simulado para la interfaz (PV-05). El instante sale del servidor, nunca de `Date.now()`.
 */
import { usarConsulta, instante } from '../api.js';

/** Estado del panel de demostración (reloj, fallos, latencia). */
export function usarEstadoDemo() {
  return usarConsulta('demo.estado', {});
}

/** Instante simulado vigente (sigue también al reloj acelerado), o null mientras el servidor arranca. */
export function usarAhora() {
  return instante.value;
}
