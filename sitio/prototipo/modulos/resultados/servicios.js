// @ts-check
/** `#/resultados/servicios` (PV-18): tablero de Servicios. El cuerpo vive en `tableros.js`. */
import { html } from '../../app/html.js';
import { TableroArea } from './tableros.js';

/** @param {{consulta?: Record<string, string>}} p */
export default function TableroServicios({ consulta = {} }) {
  return html`<${TableroArea} area="servicios" activa="servicios" titulo="Resultados de servicios" camino="/resultados/servicios" q=${consulta} />`;
}
