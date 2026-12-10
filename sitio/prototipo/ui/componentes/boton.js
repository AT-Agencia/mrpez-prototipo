// @ts-check
// Botón y atajo de teclado (PV-04).
import { html } from '../../app/html.js';
import { claseSi, hrefDe } from '../util.js';
import { Icono } from '../iconos.js';

/**
 * @param {{variante?: 'principal'|'secundario'|'discreto'|'peligro', tamano?: 'sm'|'md'|'lg', icono?: string,
 *   iconoFinal?: string, soloIcono?: boolean, etiqueta?: string, cargando?: boolean, deshabilitado?: boolean,
 *   tipo?: 'button'|'submit', href?: string, alPulsar?: (e: Event) => void, children?: any, clase?: string,
 *   [k: string]: any}} props
 */
export function Boton({
  variante = 'secundario', tamano = 'md', icono, iconoFinal, soloIcono, etiqueta, cargando, deshabilitado,
  tipo = 'button', href, alPulsar, children, clase, ...resto
}) {
  const inactivo = deshabilitado || cargando;
  const clases = claseSi('ui-boton', `ui-boton--${variante}`, `ui-boton--${tamano}`, soloIcono && 'ui-boton--icono', cargando && 'es-cargando', clase);
  const tam = tamano === 'sm' ? 16 : 20;
  const contenido = html`
    ${cargando ? html`<span class="ui-boton__giro" aria-hidden="true"></span>` : icono && html`<${Icono} nombre=${icono} tamano=${tam} />`}
    ${soloIcono ? html`<span class="sr-only">${etiqueta}</span>` : html`<span class="ui-boton__texto">${children ?? etiqueta}</span>`}
    ${!soloIcono && iconoFinal && html`<${Icono} nombre=${iconoFinal} tamano=${tam} />`}
    ${cargando && html`<span class="sr-only" role="status">Cargando</span>`}`;
  if (href && !inactivo) {
    return html`<a class=${clases} href=${hrefDe(href)} title=${soloIcono ? etiqueta : undefined} onClick=${alPulsar} ...${resto}>${contenido}</a>`;
  }
  return html`<button class=${clases} type=${tipo} disabled=${inactivo} aria-busy=${cargando ? 'true' : undefined}
    title=${soloIcono ? etiqueta : undefined} onClick=${alPulsar} ...${resto}>${contenido}</button>`;
}

/** @param {{teclas: string[]}} props */
export function Atajo({ teclas = [] }) {
  return html`<span class="ui-atajo">${teclas.map((t, i) => html`${i > 0 && html`<span class="ui-atajo__mas" aria-hidden="true">+</span>`}<kbd>${t}</kbd>`)}</span>`;
}
