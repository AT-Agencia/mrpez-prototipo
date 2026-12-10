// @ts-check
/**
 * Iconos del kit (PV-04): sprite SVG de `<symbol>` embebido una sola vez en el documento.
 * Base: subconjunto de Lucide (ISC) en `vendor/lucide@1.88.0/`, copiado a `iconos-datos.js` por
 * `pruebas/ui/generar-iconos.mjs`. Iconos de dominio propios en el mismo estilo de trazo
 * (rejilla de 24 px, trazo 1,75 px, uniones redondeadas, `currentColor`).
 *
 * Único archivo del prototipo autorizado a usar `innerHTML` (contenido propio, no del usuario).
 */
import { html } from '../app/html.js';
import { LUCIDE } from './iconos-datos.js';

/** Iconos de dominio dibujados para MR. PEZ (pecera, filtro, planta, WhatsApp de trazo). */
const PROPIOS = {
  pecera: '<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 9.5c1.5-1 3-1 4.5 0s3 1 4.5 0 3-1 4.5 0 3 1 4.5 0"/><path d="M8.5 15c1-1.3 2.6-1.8 4.2-1.1.7.3 1.2.7 1.5 1.1-.3.4-.8.8-1.5 1.1-1.6.7-3.2.2-4.2-1.1Z"/><path d="m8.5 15-1.6-1.2v2.4Z"/><path d="M17 17.5v-4M18.5 17.5v-2.5"/>',
  filtro: '<rect x="6" y="3" width="11" height="9" rx="1.5"/><path d="M17 6h2a1.5 1.5 0 0 1 1.5 1.5v1.5"/><path d="M20.5 12v.5M20.5 15v.5"/><path d="M9.5 12v8.5"/><path d="M8 20.5h3"/><path d="M9 6.5h5M9 9h5"/><path d="M3 15.5c1.2-.8 2.3-.8 3.5 0"/>',
  planta: '<path d="M12 21v-9"/><path d="M12 15c-3.3 0-5.5-2.2-5.5-5.5 3.3 0 5.5 2.2 5.5 5.5Z"/><path d="M12 12c0-3.6 2.2-6.5 5.5-7 .3 3.4-2 6.4-5.5 7Z"/><path d="M12 9.5c-.8-2-2.4-3.4-4.3-3.9"/><path d="M8 21h8"/>',
  whatsapp: '<path d="M4 20.5 5.2 17A8.4 8.4 0 1 1 8.3 19.6Z"/><path d="M9.2 8.6c-.3.6-.3 1.4.1 2.3a7.8 7.8 0 0 0 3.8 3.8c.9.4 1.7.4 2.3.1l.6-1.1-1.9-1-1 .7a4.9 4.9 0 0 1-2.4-2.4l.7-1-1-1.9Z"/>',
};

/** Nombres en español del contrato → icono. */
const ALIAS = {
  pez: 'fish',
  gota: 'droplet',
  termometro: 'thermometer',
};

/** @param {string} nombre */
function resolver(nombre) {
  const n = ALIAS[nombre] || nombre;
  if (PROPIOS[n]) return { id: n, cuerpo: PROPIOS[n] };
  if (LUCIDE[n]) return { id: n, cuerpo: LUCIDE[n] };
  return null;
}

/** Todos los nombres disponibles (para el catálogo). */
export const NOMBRES_ICONOS = Object.freeze([...Object.keys(PROPIOS), ...Object.keys(ALIAS), ...Object.keys(LUCIDE)]);

/** ¿Existe el icono? @param {string} nombre */
export const existeIcono = (nombre) => !!resolver(nombre);

const ID_SPRITE = 'ui-sprite-iconos';
const incluidos = new Set();
/** @type {SVGSVGElement|null} */
let sprite = null;

/** Añade el `<symbol>` del icono al sprite del documento (una sola vez por icono). @param {{id:string, cuerpo:string}} r */
function asegurarSimbolo(r) {
  if (incluidos.has(r.id) || typeof document === 'undefined') return;
  if (!sprite) {
    sprite = /** @type {SVGSVGElement|null} */ (/** @type {unknown} */ (document.getElementById(ID_SPRITE)));
    if (!sprite) {
      sprite = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      sprite.id = ID_SPRITE;
      sprite.setAttribute('aria-hidden', 'true');
      sprite.setAttribute('focusable', 'false');
      sprite.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
      document.body.prepend(sprite);
    }
  }
  const simbolo = document.createElementNS('http://www.w3.org/2000/svg', 'symbol');
  simbolo.id = `ui-i-${r.id}`;
  simbolo.setAttribute('viewBox', '0 0 24 24');
  simbolo.innerHTML = r.cuerpo; // contenido propio del kit (Lucide copiado o dibujo propio)
  sprite.append(simbolo);
  incluidos.add(r.id);
}

/**
 * @param {{nombre: string, tamano?: 16|20|24|number, etiqueta?: string, clase?: string}} props
 */
export function Icono({ nombre, tamano = 20, etiqueta, clase }) {
  const r = resolver(nombre) || resolver('circle');
  if (!r) return null;
  asegurarSimbolo(r);
  return html`<svg class=${'ui-icono' + (clase ? ' ' + clase : '')} width=${tamano} height=${tamano} viewBox="0 0 24 24"
    fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
    role=${etiqueta ? 'img' : undefined} aria-label=${etiqueta || undefined} aria-hidden=${etiqueta ? undefined : 'true'} focusable="false">
    <use href=${'#ui-i-' + r.id} />
  </svg>`;
}
