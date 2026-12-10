// @ts-check
// Tarjeta, pares etiqueta-valor, indicador y cifra animada (PV-04).
import { html } from '../../app/html.js';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { claseSi, formatoValor, hrefDe, sinMovimiento, duracion } from '../util.js';
import { Icono } from '../iconos.js';
import { Minigrafico } from '../graficos/minigrafico.js';

/**
 * @param {{titulo?: any, subtitulo?: any, accion?: any, enlace?: string, relleno?: boolean, children?: any, clase?: string,
 *   nivel?: 2|3, [k: string]: any}} props
 */
export function Tarjeta({ titulo, subtitulo, accion, enlace, relleno = true, children, clase, nivel = 2, ...resto }) {
  const Titulo = nivel === 3 ? 'h3' : 'h2';
  const cabecera = (titulo || accion) && html`<header class="ui-tarjeta__cabecera">
    <div class="ui-tarjeta__titulos">
      ${titulo && html`<${Titulo} class="ui-tarjeta__titulo">${enlace ? html`<a class="ui-tarjeta__enlace" href=${hrefDe(enlace)}>${titulo}</a>` : titulo}</${Titulo}>`}
      ${subtitulo && html`<p class="ui-tarjeta__subtitulo">${subtitulo}</p>`}
    </div>
    ${accion && html`<div class="ui-tarjeta__accion">${accion}</div>`}
  </header>`;
  return html`<section class=${claseSi('ui-tarjeta', relleno && 'ui-tarjeta--relleno', enlace && 'ui-tarjeta--enlazada', clase)} ...${resto}>
    ${cabecera}
    ${children != null && html`<div class="ui-tarjeta__cuerpo">${children}</div>`}
  </section>`;
}

/** @param {{pares: {etiqueta: any, valor: any}[], columnas?: 1|2}} props */
export function ParesValor({ pares = [], columnas = 1 }) {
  return html`<dl class=${claseSi('ui-pares', columnas === 2 && 'ui-pares--2')}>
    ${pares.map((p) => html`<div class="ui-pares__par"><dt>${p.etiqueta}</dt><dd>${p.valor ?? '—'}</dd></div>`)}
  </dl>`;
}

const anteriores = new Map();

/**
 * Cifra con conteo desde el valor anterior. El valor final está en el DOM (texto accesible);
 * el conteo va en un nodo `aria-hidden`.
 * @param {{valor: number, formato: 'pesos'|'numero'|'porcentaje', clave?: string, decimales?: number}} props
 */
export function Cifra({ valor, formato, clave, decimales }) {
  const nodo = useRef(/** @type {HTMLSpanElement|null} */ (null));
  const previo = useRef(/** @type {number|null} */ (clave && anteriores.has(clave) ? anteriores.get(clave) : null));
  const final = formatoValor(valor, formato, { decimales });
  useLayoutEffect(() => {
    const el = nodo.current;
    const desde = previo.current ?? 0;
    previo.current = valor;
    if (clave) anteriores.set(clave, valor);
    if (!el) return undefined;
    if (sinMovimiento() || desde === valor || !Number.isFinite(valor)) { el.textContent = final; return undefined; }
    el.textContent = formatoValor(desde, formato, { decimales });
    const ms = duracion(5) || 650;
    const inicio = performance.now();
    let cuadro = 0;
    const paso = (t) => {
      const p = Math.min(1, (t - inicio) / ms);
      const suave = 1 - (1 - p) ** 4;
      const actual = desde + (valor - desde) * suave;
      el.textContent = formatoValor(formato === 'porcentaje' ? actual : Math.round(actual), formato, { decimales });
      if (p < 1) cuadro = requestAnimationFrame(paso);
    };
    cuadro = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(cuadro);
  }, [valor, formato]);
  return html`<span class="ui-cifra"><span class="sr-only">${final}</span><span ref=${nodo} aria-hidden="true"></span></span>`;
}

/**
 * Tarjeta de indicador: etiqueta, cifra con conteo, variación con signo y texto, minigráfico opcional.
 * @param {{etiqueta: string, valor: number|null, formato: 'pesos'|'numero'|'porcentaje',
 *   variacion?: {relativa: number|null, texto: string}, favorable?: 'subir'|'bajar', serie?: number[], enlace?: string,
 *   tono?: 'normal'|'aviso', sinDatos?: string, cargando?: boolean}} props
 */
export function Indicador({ etiqueta, valor, formato, variacion, favorable = 'subir', serie, enlace, tono = 'normal', sinDatos, cargando }) {
  if (cargando) {
    return html`<div class="ui-indicador es-cargando" aria-busy="true"><span class="ui-esqueleto ui-esqueleto--texto" style="width:45%"></span><span class="ui-esqueleto ui-esqueleto--cifra"></span><span class="ui-esqueleto ui-esqueleto--texto" style="width:70%"></span></div>`;
  }
  const rel = variacion?.relativa;
  const sentido = rel == null || rel === 0 ? 'igual' : rel > 0 ? 'sube' : 'baja';
  const bueno = sentido === 'igual' ? null : (sentido === 'sube') === (favorable === 'subir');
  const icono = sentido === 'sube' ? 'trending-up' : sentido === 'baja' ? 'trending-down' : 'minus';
  const signo = rel == null ? '' : `${rel > 0 ? '+' : rel < 0 ? '−' : ''}${formatoValor(Math.abs(rel), 'porcentaje')}`;
  const cuerpo = html`
    <span class="ui-indicador__etiqueta">${etiqueta}</span>
    ${valor == null
      ? html`<span class="ui-indicador__sin-datos">${sinDatos || 'Sin datos en este periodo'}</span>`
      : html`<span class="ui-indicador__cifra"><${Cifra} valor=${valor} formato=${formato} clave=${'ind:' + etiqueta} /></span>`}
    <span class="ui-indicador__pie">
      ${variacion && html`<span class=${claseSi('ui-indicador__variacion', bueno === true && 'es-favorable', bueno === false && 'es-desfavorable')}>
        <${Icono} nombre=${icono} tamano=${16} />${signo && html`<strong>${signo}</strong>`}<span>${variacion.texto}</span>
      </span>`}
      ${serie?.length > 1 && html`<${Minigrafico} serie=${serie} tono=${tono === 'aviso' ? 'aviso' : 'laguna'} />`}
    </span>`;
  const clases = claseSi('ui-indicador', tono === 'aviso' && 'ui-indicador--aviso', enlace && 'ui-indicador--enlace');
  return enlace
    ? html`<a class=${clases} href=${hrefDe(enlace)}>${cuerpo}<${Icono} nombre="arrow-up-right" tamano=${16} clase="ui-indicador__ir" /></a>`
    : html`<div class=${clases}>${cuerpo}</div>`;
}
