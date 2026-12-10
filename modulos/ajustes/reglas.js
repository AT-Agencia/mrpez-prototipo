// @ts-check
/**
 * `#/ajustes/reglas` (PV-20): reglas de mensajes; con `?grupo=seguimiento`, seguimiento y cumpleaños;
 * con `?grupo=avanzadas`, ventas, ofertas, segmentos y alertas. `?regla=<clave>` lleva a una regla.
 */
import { html } from '../../app/html.js';
import { MarcoAjustes, puedo } from './comun.js';
import { Boton } from '../../ui/index.js';
import { BloqueReglas } from './reglas-ui.js';
import { PAGINAS_REGLAS } from './secciones.js';

const GRUPOS = { seguimiento: 'seguimiento', avanzadas: 'avanzadas' };

/** @param {{consulta?: Record<string, string>}} props */
export default function Reglas({ consulta = {} }) {
  const pagina = GRUPOS[consulta.grupo] || 'mensajes';
  const def = PAGINAS_REGLAS[pagina];
  // Los textos de cada mensaje viven en Plantillas de WhatsApp (PV-11).
  const acciones = pagina === 'mensajes' && puedo('plantillas.ver')
    ? html`<${Boton} variante="secundario" icono="message-circle" href="/ajustes/plantillas">Ver plantillas</${Boton}>` : null;
  return html`<${MarcoAjustes} activa=${pagina} titulo=${def.titulo} descripcion=${def.descripcion} acciones=${acciones}>
    <${BloqueReglas} key=${pagina} pagina=${pagina} resaltar=${consulta.regla || null} />
  </${MarcoAjustes}>`;
}
