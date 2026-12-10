// @ts-check
// Burbuja de mensaje por canal (PV-04): entrante/saliente, plantilla con botones, imagen, nota interna
// (solo equipo), automático rotulado con su seguimiento y marcas de estado.
import { html } from '../../app/html.js';
import { claseSi, formatoHora } from '../util.js';
import { Icono } from '../iconos.js';

const CANALES = {
  whatsapp: { etiqueta: 'WhatsApp', icono: 'whatsapp' },
  messenger: { etiqueta: 'Messenger', icono: 'message-circle' },
  instagram: { etiqueta: 'Instagram', icono: 'camera' },
  telefono: { etiqueta: 'Llamada', icono: 'phone' },
  correo: { etiqueta: 'Correo', icono: 'mail' },
};

/** Estado del mensaje → icono, texto accesible y tono. */
const ESTADOS = {
  programado: { icono: 'calendar-clock', texto: 'Programado' },
  retenido: { icono: 'clock', texto: 'Retenido' },
  'en-cola': { icono: 'clock', texto: 'En cola' },
  aceptado: { icono: 'check', texto: 'Enviado' },
  enviado: { icono: 'check', texto: 'Enviado' },
  entregado: { icono: 'check-check', texto: 'Entregado' },
  leido: { icono: 'check-check', texto: 'Leído', tono: 'leido' },
  fallido: { icono: 'circle-alert', texto: 'No se envió', tono: 'fallo' },
  'fallido-definitivo': { icono: 'circle-x', texto: 'No se pudo enviar', tono: 'fallo' },
  cancelado: { icono: 'ban', texto: 'Cancelado' },
  'envio-asistido': { icono: 'hand', texto: 'Envío asistido' },
  recibido: null,
};

const ORIGENES = { seguimiento: 'seguimiento', oferta: 'oferta', servicio: 'aviso de servicio', asistente: 'asistente', sistema: 'sistema' };

/**
 * @param {{mensaje: any, vista?: 'equipo'|'cliente', seguimientoNombre?: string, autorNombre?: string,
 *   alReintentar?: (m: any) => void, alPulsarBoton?: (b: any) => void, mostrarCanal?: boolean}} props
 */
export function Burbuja({ mensaje: m, vista = 'equipo', seguimientoNombre, autorNombre, alReintentar, alPulsarBoton, mostrarCanal }) {
  if (!m) return null;
  const nota = m.direccion === 'interna' || m.tipo === 'nota';
  if (nota && vista === 'cliente') return null;
  const propia = vista === 'equipo' ? m.direccion === 'saliente' : m.direccion === 'entrante';
  const lado = nota ? 'nota' : propia ? 'propia' : 'ajena';
  const automatico = !nota && m.direccion === 'saliente' && m.origen && m.origen !== 'manual' && m.origen !== 'cliente';
  const estado = m.direccion === 'saliente' ? ESTADOS[m.estado] : null;
  const fallo = m.estado === 'fallido' || m.estado === 'fallido-definitivo';
  const instante = m.leidoEn || m.entregadoEn || m.enviadoEn || m.programadoPara || m.creadoEn;
  const hora = formatoHora(m.enviadoEn || m.programadoPara || m.creadoEn || instante);
  const canal = CANALES[m.canal] || CANALES.whatsapp;
  const rotulo = vista === 'equipo' && (nota
    ? html`<span class="ui-burbuja__rotulo"><${Icono} nombre="lock" tamano=${16} />Nota interna${autorNombre ? ` de ${autorNombre}` : ''}, solo la ve el equipo</span>`
    : automatico
      ? html`<span class="ui-burbuja__rotulo"><${Icono} nombre="bot" tamano=${16} />${m.origen === 'seguimiento' && seguimientoNombre ? `Enviado por el seguimiento ${seguimientoNombre}` : `Automático: ${ORIGENES[m.origen] || 'sistema'}`}</span>`
      : m.direccion === 'saliente' && autorNombre ? html`<span class="ui-burbuja__rotulo">Enviado por ${autorNombre}</span>` : null);

  return html`<div class=${claseSi('ui-burbuja', `ui-burbuja--${lado}`, `ui-burbuja--${m.canal || 'whatsapp'}`, automatico && 'es-automatica', fallo && 'es-fallida')}>
    ${rotulo}
    <div class="ui-burbuja__globo">
      ${m.tipo === 'plantilla' && vista === 'equipo' && html`<span class="ui-burbuja__plantilla"><${Icono} nombre="file-check" tamano=${16} />Plantilla aprobada</span>`}
      ${m.tipo === 'imagen' && html`<div class="ui-burbuja__imagen" role="img" aria-label="Imagen adjunta"><${Icono} nombre="image" tamano=${24} /></div>`}
      ${m.tipo === 'documento' && html`<div class="ui-burbuja__documento"><${Icono} nombre="file-text" tamano=${20} /><span>Documento adjunto</span></div>`}
      ${m.cuerpo && html`<p class="ui-burbuja__texto">${m.cuerpo}</p>`}
      <span class="ui-burbuja__meta">
        ${mostrarCanal && html`<span class="ui-burbuja__canal"><${Icono} nombre=${canal.icono} tamano=${16} />${canal.etiqueta}</span>`}
        ${hora && html`<time datetime=${instante}>${hora}</time>`}
        ${estado && html`<span class=${claseSi('ui-burbuja__estado', estado.tono && `es-${estado.tono}`)} title=${estado.texto}>
          <${Icono} nombre=${estado.icono} tamano=${16} etiqueta=${estado.texto} />
        </span>`}
      </span>
    </div>
    ${m.botones?.length > 0 && html`<div class="ui-burbuja__botones">
      ${m.botones.map((b) => html`<button type="button" class="ui-burbuja__boton" disabled=${!alPulsarBoton} onClick=${() => alPulsarBoton?.(b)}>
        ${b.tipo === 'enlace' && html`<${Icono} nombre="external-link" tamano=${16} />`}${b.texto}
      </button>`)}
    </div>`}
    ${fallo && vista === 'equipo' && html`<p class="ui-burbuja__fallo" role="status">
      <${Icono} nombre="circle-alert" tamano=${16} />${m.motivoRetencion || 'El canal rechazó el mensaje.'}
      ${alReintentar && m.estado === 'fallido' && html`<button type="button" class="ui-burbuja__reintentar" onClick=${() => alReintentar(m)}>Reintentar</button>`}
    </p>`}
  </div>`;
}
