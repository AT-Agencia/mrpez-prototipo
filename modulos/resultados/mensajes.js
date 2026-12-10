// @ts-check
/** `#/resultados/mensajes` (PV-18): tablero de Mensajes. El cuerpo vive en `tableros.js`. */
import { html } from '../../app/html.js';
import { TableroArea } from './tableros.js';

/** @param {{consulta?: Record<string, string>}} p */
export default function TableroMensajes({ consulta = {} }) {
  return html`<${TableroArea} area="mensajes" activa="mensajes" titulo="Resultados de mensajes" camino="/resultados/mensajes" q=${consulta} />`;
}
