// @ts-check
/**
 * Piezas compartidas de Clientes (PV-10): nombres y tonos de etapa, segmento y autorizaciones,
 * permisos de la sesión y cabecera de página.
 */
import { html } from '../../app/html.js';
import { sesion } from '../../app/acceso.js';
import { puede } from '../../nucleo/permisos.js';
import { NOMBRES_SEGMENTO, SEGMENTOS_PREDEFINIDOS, NOMBRES_CANAL } from '../../contratos/entidades.js';
import { Chip } from '../../ui/index.js';

export { NOMBRES_SEGMENTO, SEGMENTOS_PREDEFINIDOS, NOMBRES_CANAL };

export const NOMBRES_ETAPA = {
  prospecto: 'Prospecto', nuevo: 'En acompañamiento', activo: 'Activo', 'en-riesgo': 'Alejándose', inactivo: 'Inactivo', baja: 'De baja',
};
export const TONO_ETAPA = { prospecto: 'neutro', nuevo: 'info', activo: 'exito', 'en-riesgo': 'aviso', inactivo: 'neutro', baja: 'peligro' };
export const ICONO_ETAPA = { prospecto: 'user-round', nuevo: 'sprout', activo: 'circle-check', 'en-riesgo': 'triangle-alert', inactivo: 'circle-pause', baja: 'ban' };

/** Texto de cada nivel de autorización por propósito. */
export const TEXTO_NIVEL = {
  permitido: 'Autorizado', 'sin-registro': 'Sin registro', revocado: 'No autorizado', baja: 'De baja',
};
const TONO_NIVEL = { permitido: 'exito', 'sin-registro': 'neutro', revocado: 'peligro', baja: 'peligro' };
const ICONO_NIVEL = { permitido: 'shield-check', 'sin-registro': 'shield', revocado: 'shield-alert', baja: 'shield-alert' };

/** ¿La sesión puede hacer esta acción? */
export const permite = (accion, registro) => puede(sesion.value ?? null, accion, registro);
export const usuarioActual = () => sesion.value?.usuario ?? null;

/** @param {{etapa: string|null|undefined}} p */
export function ChipEtapa({ etapa }) {
  if (!etapa) return null;
  return html`<${Chip} tono=${TONO_ETAPA[etapa] || 'neutro'} icono=${ICONO_ETAPA[etapa]}>${NOMBRES_ETAPA[etapa] || etapa}</${Chip}>`;
}

/** @param {{segmento: string|null|undefined}} p */
export function ChipSegmento({ segmento }) {
  if (!segmento) return null;
  return html`<span class="cli-segmento" data-segmento=${segmento}>${NOMBRES_SEGMENTO[segmento] || segmento}</span>`;
}

/** Autorización de un propósito («Servicio: Autorizado»). @param {{proposito: 'servicio'|'promociones', nivel: string, corto?: boolean}} p */
export function ChipAutorizacion({ proposito, nivel, corto }) {
  const nombre = proposito === 'servicio' ? 'Servicio' : 'Promociones';
  return html`<${Chip} tono=${TONO_NIVEL[nivel] || 'neutro'} icono=${ICONO_NIVEL[nivel] || 'shield'}>
    ${corto ? nombre : html`${nombre}: ${TEXTO_NIVEL[nivel] || nivel}`}
  </${Chip}>`;
}

/**
 * Cabecera de página: título (único h1), descripción y acciones.
 * @param {{titulo: any, descripcion?: any, acciones?: any, antes?: any}} p
 */
export function Cabecera({ titulo, descripcion, acciones, antes }) {
  return html`<header class="cli-cabecera">
    <div class="cli-cabecera__textos">
      ${antes}
      <h1 class="cli-cabecera__titulo">${titulo}</h1>
      ${descripcion && html`<p class="cli-cabecera__descripcion">${descripcion}</p>`}
    </div>
    ${acciones && html`<div class="cli-cabecera__acciones">${acciones}</div>`}
  </header>`;
}

/** Nombre del día y mes de un cumpleaños `{dia, mes}`. */
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const textoCumpleanos = (c) => (c?.dia && c?.mes ? `${c.dia} de ${MESES[c.mes - 1]}` : null);
export { MESES };

/** Texto del documento `{tipo, numero}`. */
export const textoDocumento = (d) => (d?.numero ? `${d.tipo || 'CC'} ${d.numero}` : null);
