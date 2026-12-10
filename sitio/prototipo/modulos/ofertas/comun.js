// @ts-check
/**
 * Piezas compartidas de Ofertas (PV-13): navegación de la sección, cabecera, estados con su tono,
 * textos de exclusión, permisos de la sesión y utilidades de fecha.
 */
import { html } from '../../app/html.js';
import { sesion } from '../../app/acceso.js';
import { instante } from '../../app/api.js';
import { puede } from '../../nucleo/permisos.js';
import { diaCivil } from '../../nucleo/tiempo.js';
import { formatoFecha, formatoHora } from '../../nucleo/formato.js';
import { Chip, Pestanas, Vacio, ErrorCarga } from '../../ui/index.js';

/** ¿La sesión puede hacer esta acción? */
export const permite = (/** @type {string} */ accion, /** @type {any} */ registro) => puede(sesion.value ?? null, accion, registro);
export const usuarioActual = () => sesion.value?.usuario ?? null;
export const ahora = () => instante.value || new Date().toISOString();
export const hoy = () => diaCivil(ahora());

export const ESTADOS_OFERTA = {
  borrador: { texto: 'Borrador', tono: 'neutro', icono: 'pencil' },
  'por-aprobar': { texto: 'Por aprobar', tono: 'aviso', icono: 'hourglass' },
  programada: { texto: 'Programada', tono: 'info', icono: 'calendar-clock' },
  enviando: { texto: 'Enviándose', tono: 'info', icono: 'send' },
  finalizada: { texto: 'Enviada', tono: 'exito', icono: 'check' },
  cancelada: { texto: 'Cancelada', tono: 'neutro', icono: 'ban' },
};

/** @param {{oferta: any}} p */
export function ChipOferta({ oferta }) {
  if (oferta.pausada && ['programada', 'enviando'].includes(oferta.estado)) return html`<${Chip} tono="aviso" icono="pause">Pausada</${Chip}>`;
  const e = /** @type {any} */ (ESTADOS_OFERTA)[oferta.estado] ?? { texto: oferta.estado, tono: 'neutro', icono: 'circle' };
  return html`<${Chip} tono=${e.tono} icono=${e.icono}>${e.texto}</${Chip}>`;
}

export const ESTADOS_BONO = {
  vigente: { texto: 'Vigente', tono: 'exito', icono: 'ticket' },
  canjeado: { texto: 'Canjeado', tono: 'info', icono: 'check' },
  vencido: { texto: 'Vencido', tono: 'neutro', icono: 'clock' },
  anulado: { texto: 'Anulado', tono: 'peligro', icono: 'ban' },
};
/** @param {{estado: string}} p */
export function ChipBono({ estado }) {
  const e = /** @type {any} */ (ESTADOS_BONO)[estado] ?? { texto: estado, tono: 'neutro', icono: 'circle' };
  return html`<${Chip} tono=${e.tono} icono=${e.icono}>${e.texto}</${Chip}>`;
}
export const MOTIVOS_BONO = { cumpleanos: 'Cumpleaños', oferta: 'Oferta', servicio: 'Servicio o cortesía' };

export const EXCLUSIONES = [
  { clave: 'sinConsentimiento', texto: 'Sin autorización de promociones', ayuda: 'Nunca autorizaron recibir publicidad o la retiraron.' },
  { clave: 'baja', texto: 'Pidieron no recibir promociones', ayuda: 'Tocaron «No recibir promociones» o escribieron BAJA.' },
  { clave: 'tope', texto: 'Ya tienen el máximo de promociones del mes', ayuda: 'El tope mensual por cliente protege la relación y la calidad de la cuenta.' },
  { clave: 'sinCanal', texto: 'Sin WhatsApp donde escribirles', ayuda: 'El número no tiene WhatsApp o no hay un celular válido.' },
  { clave: 'enConversacion', texto: 'En una conversación abierta', ayuda: 'El equipo les está atendiendo: no se les cruza una oferta.' },
];

/** Pestañas de la sección. */
const SECCIONES = [
  { id: 'ofertas', etiqueta: 'Ofertas', enlace: '/ofertas', permiso: 'ofertas.ver' },
  { id: 'segmentos', etiqueta: 'Segmentos', enlace: '/ofertas?vista=segmentos', permiso: 'ofertas.ver' },
  { id: 'bonos', etiqueta: 'Bonos', enlace: '/ofertas/bonos', permiso: 'bonos.ver' },
  { id: 'canje', etiqueta: 'Canjear bono', enlace: '/ofertas/canje', permiso: 'bonos.canjear' },
  { id: 'oportunidades', etiqueta: 'Recompra', enlace: '/ofertas/oportunidades', permiso: 'oportunidades.gestionar' },
];

/** @param {{activa: string, contadores?: Record<string, number|undefined>}} p */
export function NavOfertas({ activa, contadores = {} }) {
  const pestanas = SECCIONES.filter((s) => permite(s.permiso)).map((s) => ({ id: s.id, etiqueta: s.etiqueta, enlace: s.enlace, contador: contadores[s.id] }));
  return html`<div class="ofe-nav"><${Pestanas} etiqueta="Vistas de Ofertas" activa=${activa} pestanas=${pestanas} /></div>`;
}

/** Cabecera de página: único h1. @param {{titulo: any, descripcion?: any, acciones?: any, antes?: any}} p */
export function Cabecera({ titulo, descripcion, acciones, antes }) {
  return html`<header class="ofe-cabecera">
    <div class="ofe-cabecera__textos">
      ${antes}
      <h1 class="ofe-cabecera__titulo">${titulo}</h1>
      ${descripcion && html`<p class="ofe-cabecera__descripcion">${descripcion}</p>`}
    </div>
    ${acciones && html`<div class="ofe-cabecera__acciones">${acciones}</div>`}
  </header>`;
}

/** Error de una consulta: sin permiso o reintentar. @param {{consulta: any, quien?: string}} p */
export function ErrorConsulta({ consulta, quien = 'Administración' }) {
  const e = consulta.error.value;
  if (e?.codigo === 'SIN_PERMISO') return html`<${Vacio} ilustracion="pez-roca" titulo="Tu rol no tiene acceso a esta parte" texto=${`Si la necesitas, pídele acceso a ${quien}.`} />`;
  return html`<${ErrorCarga} mensaje=${e?.mensaje} alReintentar=${() => consulta.recargar()} />`;
}

/** «lun. 14 dic., 7:00 a. m.» @param {string|null|undefined} inst */
export const fechaHora = (inst) => (inst ? `${formatoFecha(inst, 'dia')}, ${formatoHora(inst)}` : '—');

/** Fracción segura. @param {number} a @param {number} b */
export const tasa = (a, b) => (b > 0 ? a / b : 0);

/** Retorno: ventas asociadas por cada peso de mensajería. @param {number} ventas @param {number} costo */
export const textoRetorno = (ventas, costo) => (costo > 0 ? `${Math.round(ventas / costo).toLocaleString('es-CO')} a 1` : '—');
