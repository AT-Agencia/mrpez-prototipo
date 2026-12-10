// @ts-check
/**
 * Piezas comunes de Conversaciones (PV-11): etiquetas, permisos de la persona activa, ventana de 24 h
 * con el reloj simulado y nombre visible de una conversación.
 */
import { sesion } from '../../app/acceso.js';
import { instante } from '../../app/api.js';
import { alcance } from '../../contratos/permisos.js';
import { diferenciaMinutos, diferenciaDias } from '../../nucleo/tiempo.js';
import { formatoTelefono, formatoHora, formatoFecha } from '../../nucleo/formato.js';

/** @param {string} accion */
export const puedo = (accion) => !!alcance(sesion.value?.rol ?? null, accion);
export const yo = () => sesion.value?.usuario?.id ?? null;
export const ahora = () => instante.value;

export const CANALES = {
  whatsapp: { etiqueta: 'WhatsApp', icono: 'whatsapp' },
  messenger: { etiqueta: 'Messenger', icono: 'message-circle' },
  instagram: { etiqueta: 'Instagram', icono: 'camera' },
};

export const INTENCIONES = {
  pregunta: { etiqueta: 'Pregunta', icono: 'circle-help' },
  problema: { etiqueta: 'Problema', icono: 'triangle-alert' },
  compra: { etiqueta: 'Quiere comprar', icono: 'shopping-bag' },
  servicio: { etiqueta: 'Servicio', icono: 'wrench' },
  baja: { etiqueta: 'Pide la baja', icono: 'bell-off' },
  otro: { etiqueta: 'Otro', icono: 'message-circle' },
};

/** Estado guardado → estado de la bandeja. */
export const ESTADOS = {
  abierta: { etiqueta: 'Por atender', tono: 'aviso', icono: 'circle-dot' },
  pendiente: { etiqueta: 'En curso', tono: 'info', icono: 'loader' },
  cerrada: { etiqueta: 'Resuelta', tono: 'exito', icono: 'circle-check' },
};

/** @param {any} c conversación con `cliente` y `contacto` */
export function nombreDe(c) {
  return c?.cliente?.nombre || c?.contacto?.nombreVisible || (c?.contacto?.telefono ? formatoTelefono(c.contacto.telefono) : c?.contacto?.identificador) || 'Contacto sin nombre';
}

/**
 * Ventana de 24 h con el reloj simulado vigente.
 * @param {string|null|undefined} hasta
 * @returns {{abierta: boolean, minutos: number, texto: string, corta: string}}
 */
export function ventanaDe(hasta) {
  const ya = ahora();
  if (!hasta || !ya) return { abierta: false, minutos: 0, texto: 'Ventana cerrada', corta: 'Cerrada' };
  const min = Math.floor(diferenciaMinutos(ya, hasta));
  if (min <= 0) return { abierta: false, minutos: 0, texto: 'Ventana cerrada', corta: 'Cerrada' };
  const h = Math.floor(min / 60);
  const m = min % 60;
  const corta = h > 0 ? `${h} h${m && h < 3 ? ` ${m} min` : ''}` : `${m} min`;
  return { abierta: true, minutos: min, texto: `Ventana abierta: quedan ${corta}`, corta };
}

/** «hoy a las 3:10 p. m.», «mañana a las…» o «el lun. 7 dic. a las…». @param {string|null|undefined} inst */
export function momento(inst) {
  if (!inst) return '';
  const ya = ahora();
  const hora = formatoHora(inst);
  const dias = ya ? diferenciaDias(ya, inst) : null;
  if (dias === 0) return `hoy a las ${hora}`;
  if (dias === 1) return `mañana a las ${hora}`;
  return `el ${formatoFecha(inst, 'dia')} a las ${hora}`;
}

/** Texto corto del último mensaje para la fila de la bandeja. @param {any} m */
export function extracto(m) {
  if (!m) return 'Sin mensajes todavía';
  const cuerpo = (m.cuerpo || (m.tipo === 'imagen' ? 'Imagen' : m.tipo === 'documento' ? 'Documento' : '')).replace(/\s+/g, ' ');
  if (m.direccion === 'entrante') return cuerpo;
  if (m.origen === 'asistente') return `Asistente: ${cuerpo}`;
  if (m.origen && m.origen !== 'manual') return `Automático: ${cuerpo}`;
  return `Tú: ${cuerpo}`;
}
