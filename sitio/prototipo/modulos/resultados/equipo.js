// @ts-check
/** `#/resultados/equipo` (PV-18): tablero de carga del equipo. El cuerpo vive en `tableros.js`. */
import { html } from '../../app/html.js';
import { TableroArea } from './tableros.js';

/** @param {{consulta?: Record<string, string>}} p */
export default function TableroEquipo({ consulta = {} }) {
  return html`<${TableroArea} area="equipo" activa="equipo" titulo="Carga del equipo" camino="/resultados/equipo" q=${consulta} />`;
}
