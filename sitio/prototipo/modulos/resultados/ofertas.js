// @ts-check
/** `#/resultados/ofertas` (PV-18): tablero de Ofertas y bonos. El cuerpo vive en `tableros.js`. */
import { html } from '../../app/html.js';
import { TableroArea } from './tableros.js';

/** @param {{consulta?: Record<string, string>}} p */
export default function TableroOfertas({ consulta = {} }) {
  return html`<${TableroArea} area="ofertas" activa="ofertas" titulo="Resultados de ofertas y bonos" camino="/resultados/ofertas" q=${consulta} />`;
}
