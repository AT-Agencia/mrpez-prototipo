// @ts-check
/** `#/resultados/clientes` (PV-18): tablero de Clientes. El cuerpo vive en `tableros.js`. */
import { html } from '../../app/html.js';
import { TableroArea } from './tableros.js';

/** @param {{consulta?: Record<string, string>}} p */
export default function TableroClientes({ consulta = {} }) {
  return html`<${TableroArea} area="clientes" activa="clientes" titulo="Resultados de clientes" camino="/resultados/clientes" q=${consulta} />`;
}
