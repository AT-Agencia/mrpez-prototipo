// @ts-check
// Pestañas de sección y filtros con chips aplicados (PV-04).
import { html } from '../../app/html.js';
import { useRef } from 'preact/hooks';
import { claseSi, hrefDe, formatoNumero } from '../util.js';
import { Icono } from '../iconos.js';

/**
 * Con `enlace` cada pestaña cambia la ruta (navegación compartible); sin él, es un tablist con flechas.
 * @param {{etiqueta: string, pestanas: {id: string, etiqueta: string, enlace?: string, contador?: number, icono?: string}[],
 *   activa: string, alCambiar?: (id: string) => void, idPanel?: string}} props
 */
export function Pestanas({ etiqueta, pestanas = [], activa, alCambiar, idPanel }) {
  const lista = useRef(/** @type {HTMLDivElement|null} */ (null));
  const sonEnlaces = pestanas.some((p) => p.enlace);
  const contenido = (p) => html`${p.icono && html`<${Icono} nombre=${p.icono} tamano=${16} />`}<span>${p.etiqueta}</span>${p.contador != null && html`<span class="ui-pestanas__contador">${formatoNumero(p.contador)}</span>`}`;
  if (sonEnlaces) {
    return html`<nav class="ui-pestanas" aria-label=${etiqueta}><div class="ui-pestanas__lista">
      ${pestanas.map((p) => html`<a class=${claseSi('ui-pestanas__pestana', p.id === activa && 'es-activa')} href=${hrefDe(p.enlace)}
        aria-current=${p.id === activa ? 'page' : undefined} onClick=${() => alCambiar?.(p.id)}>${contenido(p)}</a>`)}
    </div></nav>`;
  }
  const mover = (e) => {
    const i = pestanas.findIndex((p) => p.id === activa);
    const paso = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    let nuevo = -1;
    if (paso) nuevo = (i + paso + pestanas.length) % pestanas.length;
    else if (e.key === 'Home') nuevo = 0;
    else if (e.key === 'End') nuevo = pestanas.length - 1;
    if (nuevo < 0) return;
    e.preventDefault();
    alCambiar?.(pestanas[nuevo].id);
    requestAnimationFrame(() => /** @type {HTMLElement|undefined} */ (lista.current?.querySelectorAll('[role="tab"]')[nuevo])?.focus());
  };
  return html`<div class="ui-pestanas"><div ref=${lista} class="ui-pestanas__lista" role="tablist" aria-label=${etiqueta} onKeyDown=${mover}>
    ${pestanas.map((p) => html`<button type="button" role="tab" id=${'pestana-' + p.id} aria-selected=${p.id === activa ? 'true' : 'false'}
      aria-controls=${idPanel} tabindex=${p.id === activa ? 0 : -1}
      class=${claseSi('ui-pestanas__pestana', p.id === activa && 'es-activa')} onClick=${() => alCambiar?.(p.id)}>${contenido(p)}</button>`)}
  </div></div>`;
}

/**
 * Barra de filtros: controles (children) y chips de lo aplicado, cada uno con «Quitar».
 * @param {{aplicados?: {clave: string, etiqueta: string}[], alQuitar?: (clave: string) => void, alLimpiar?: () => void, children?: any}} props
 */
export function Filtros({ aplicados = [], alQuitar, alLimpiar, children }) {
  return html`<div class="ui-filtros">
    ${children && html`<div class="ui-filtros__controles">${children}</div>`}
    ${aplicados.length > 0 && html`<div class="ui-filtros__aplicados" role="group" aria-label="Filtros aplicados">
      ${aplicados.map((f) => html`<span class="ui-filtro-aplicado">
        <span>${f.etiqueta}</span>
        <button type="button" aria-label=${'Quitar filtro ' + f.etiqueta} onClick=${() => alQuitar?.(f.clave)}><${Icono} nombre="x" tamano=${16} /></button>
      </span>`)}
      ${alLimpiar && aplicados.length > 1 && html`<button type="button" class="ui-filtros__limpiar" onClick=${alLimpiar}>Limpiar filtros</button>`}
    </div>`}
  </div>`;
}
