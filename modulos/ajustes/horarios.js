// @ts-check
/**
 * `#/ajustes/horarios` (PV-20): reglas de servicios a domicilio y agenda (duraciones, traslados,
 * reservas por enlace, mantenimiento incluido, recordatorios, jornada, planes y reporte).
 */
import { html } from '../../app/html.js';
import { MarcoAjustes } from './comun.js';
import { BloqueReglas } from './reglas-ui.js';
import { PAGINAS_REGLAS } from './secciones.js';

/** @param {{consulta?: Record<string, string>}} props */
export default function Horarios({ consulta = {} }) {
  const def = PAGINAS_REGLAS.servicios;
  return html`<${MarcoAjustes} activa="servicios" titulo=${def.titulo} descripcion=${def.descripcion}>
    <${BloqueReglas} pagina="servicios" permiso="ajustes.horarios" resaltar=${consulta.regla || null} />
  </${MarcoAjustes}>`;
}
