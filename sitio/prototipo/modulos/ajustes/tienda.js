// @ts-check
/**
 * `#/ajustes/tienda` (PV-20): datos de la tienda, zona horaria y horario de atención por turnos.
 */
import { html } from '../../app/html.js';
import { MarcoAjustes } from './comun.js';
import { BloqueReglas } from './reglas-ui.js';
import { PAGINAS_REGLAS } from './secciones.js';

/** @param {{consulta?: Record<string, string>}} props */
export default function Tienda({ consulta = {} }) {
  const def = PAGINAS_REGLAS.tienda;
  return html`<${MarcoAjustes} activa="tienda" titulo=${def.titulo} descripcion=${def.descripcion}>
    <${BloqueReglas} pagina="tienda" resaltar=${consulta.regla || null} />
  </${MarcoAjustes}>`;
}
