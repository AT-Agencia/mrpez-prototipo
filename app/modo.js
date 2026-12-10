// @ts-check
/**
 * Modo de ejecución. Dueño: coordinador (PV-00).
 *
 * `?modo=prueba` (antes del hash: `/?modo=prueba#/hoy`):
 * - latencia simulada 0 (la lee PV-02 de `modo.latencia`);
 * - animaciones y transiciones de vista desactivadas (clase `sin-animaciones` en <html>);
 * - semilla fija `mrpez-v2`, reloj pausado;
 * - `window.__mrpez` con `listo()`, `navegar()`, `rutaActual()`, `rutas()`, y lo que añadan PV-02 y PV-05
 *   con `exponerEnPrueba({reloj, api, reiniciar})`.
 */
import { SEMILLA } from '../contratos/servidor.js';

const parametros = new URLSearchParams(globalThis.location?.search || '');
const prueba = parametros.get('modo') === 'prueba';
const reducido = !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export const modo = Object.freeze({
  prueba,
  /** Latencia simulada activa (el panel de demostración puede apagarla en modo normal). */
  latencia: !prueba,
  /** Transiciones de vista, conteos y trazados. */
  animaciones: !prueba && !reducido,
  semilla: parametros.get('semilla') || SEMILLA,
});

/** @type {Partial<import('../contratos/servidor.js').GanchoPrueba>} */
const gancho = { reloj: null, api: null, reiniciar: null };

/** Prepara <html> y, en modo prueba, `window.__mrpez`. Lo llama `app/arranque.js` una vez. */
export function prepararModo() {
  const raiz = document.documentElement;
  if (!modo.animaciones) raiz.classList.add('sin-animaciones');
  if (modo.prueba) {
    raiz.classList.add('modo-prueba');
    Object.defineProperty(globalThis, '__mrpez', { value: gancho, configurable: false, writable: false });
  }
}

/**
 * Añade piezas al gancho de pruebas. No hace nada fuera del modo prueba.
 * @param {Partial<import('../contratos/servidor.js').GanchoPrueba>} parcial
 */
export function exponerEnPrueba(parcial) {
  if (!modo.prueba) return;
  Object.assign(gancho, parcial);
}
