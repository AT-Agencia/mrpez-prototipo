// @ts-check
/**
 * `#/resultados/seguimientos` (PV-18): tablero de Seguimientos. El de Ofertas y bonos tiene ruta propia
 * (`/resultados/ofertas`); los enlaces antiguos con `?tablero=ofertas` se redirigen allí.
 */
import { html } from '../../app/html.js';
import { useEffect } from 'preact/hooks';
import { navegar, construir } from '../../app/enrutador.js';
import { TableroArea } from './tableros.js';

/** @param {{consulta?: Record<string, string>}} p */
export default function TableroSeguimientos({ consulta = {} }) {
  const antiguo = consulta.tablero === 'ofertas';
  useEffect(() => {
    if (!antiguo) return;
    const { tablero, ...resto } = consulta;
    navegar(construir('/resultados/ofertas', {}, resto), { reemplazar: true });
  }, [antiguo]);
  if (antiguo) return null;
  return html`<${TableroArea} key="seguimientos" area="seguimientos" activa="seguimientos" titulo="Resultados de seguimientos" camino="/resultados/seguimientos" q=${consulta} />`;
}
