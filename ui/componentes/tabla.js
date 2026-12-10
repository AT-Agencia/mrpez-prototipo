// @ts-check
// Tabla con orden, selección en lote, cabecera fija y paginación; en móvil, lista de tarjetas.
// Lista de registros con virtualización opcional (PV-04).
import { html } from '../../app/html.js';
import { useRef, useState } from 'preact/hooks';
import { claseSi, usarMovil, formatoNumero } from '../util.js';
import { Icono } from '../iconos.js';
import { Boton } from './boton.js';
import { Casilla } from './controles.js';
import { Esqueleto, ErrorCarga } from './estados.js';

/**
 * @param {{pagina: number, porPagina: number, total: number, alCambiar: (p: number) => void, etiqueta?: string}} props
 */
export function Paginacion({ pagina, porPagina, total, alCambiar, etiqueta = 'Paginación' }) {
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  const desde = total === 0 ? 0 : (pagina - 1) * porPagina + 1;
  const hasta = Math.min(total, pagina * porPagina);
  const numeros = [];
  for (let i = 1; i <= paginas; i++) {
    if (i === 1 || i === paginas || Math.abs(i - pagina) <= 1) numeros.push(i);
    else if (numeros[numeros.length - 1] !== '…') numeros.push('…');
  }
  return html`<nav class="ui-paginacion" aria-label=${etiqueta}>
    <p class="ui-paginacion__resumen">${formatoNumero(desde)}–${formatoNumero(hasta)} de ${formatoNumero(total)}</p>
    <div class="ui-paginacion__botones">
      <${Boton} variante="discreto" tamano="sm" soloIcono icono="chevron-left" etiqueta="Página anterior" deshabilitado=${pagina <= 1} alPulsar=${() => alCambiar(pagina - 1)} />
      ${numeros.map((n) => (n === '…'
        ? html`<span class="ui-paginacion__salto" aria-hidden="true">…</span>`
        : html`<button type="button" class=${claseSi('ui-paginacion__numero', n === pagina && 'es-actual')} aria-current=${n === pagina ? 'page' : undefined}
            aria-label=${`Página ${n}`} onClick=${() => alCambiar(/** @type {number} */ (n))}>${n}</button>`))}
      <${Boton} variante="discreto" tamano="sm" soloIcono icono="chevron-right" etiqueta="Página siguiente" deshabilitado=${pagina >= paginas} alPulsar=${() => alCambiar(pagina + 1)} />
    </div>
  </nav>`;
}

/**
 * @typedef {{clave: string, titulo: string, alinear?: 'izq'|'der'|'centro', ordenable?: boolean, ancho?: string|number,
 *   render?: (fila: any) => any, principal?: boolean, ocultarEnMovil?: boolean}} Columna
 */

/**
 * @param {{columnas: Columna[], filas: any[], claveFila: (f: any) => string, orden?: {clave: string, sentido: 'asc'|'desc'},
 *   alOrdenar?: (o: {clave: string, sentido: 'asc'|'desc'}) => void, seleccionables?: boolean, seleccion?: string[],
 *   alSeleccionar?: (ids: string[]) => void, accionesLote?: any, alPulsarFila?: (f: any) => void, vacio?: any,
 *   cargando?: boolean, error?: string, alReintentar?: () => void, etiqueta?: string,
 *   pagina?: {pagina: number, porPagina: number, total: number, alCambiar: (p: number) => void}}} props
 */
export function Tabla({
  columnas = [], filas = [], claveFila, orden, alOrdenar, seleccionables, seleccion = [], alSeleccionar, accionesLote,
  alPulsarFila, vacio, cargando, error, alReintentar, pagina, etiqueta,
}) {
  const movil = usarMovil();
  if (error) return html`<${ErrorCarga} mensaje=${error} alReintentar=${alReintentar} />`;
  if (cargando) return html`<${Esqueleto} forma=${movil ? 'lista' : 'tabla'} filas=${5} />`;
  if (!filas.length && vacio) return vacio;

  const ids = filas.map(claveFila);
  const marcadas = ids.filter((id) => seleccion.includes(id));
  const todas = marcadas.length > 0 && marcadas.length === ids.length;
  const alguna = marcadas.length > 0 && !todas;
  const alternar = (id, v) => alSeleccionar?.(v ? [...new Set([...seleccion, id])] : seleccion.filter((x) => x !== id));
  const alternarTodas = (v) => alSeleccionar?.(v ? [...new Set([...seleccion, ...ids])] : seleccion.filter((x) => !ids.includes(x)));
  const ordenar = (c) => {
    if (!c.ordenable || !alOrdenar) return;
    alOrdenar({ clave: c.clave, sentido: orden?.clave === c.clave && orden.sentido === 'asc' ? 'desc' : 'asc' });
  };
  const celda = (c, f) => (c.render ? c.render(f) : f[c.clave] ?? '—');
  const lote = seleccionables && seleccion.length > 0 && html`<div class="ui-tabla__lote" role="region" aria-label="Acciones para la selección">
    <span class="ui-tabla__lote-cuenta"><strong>${formatoNumero(seleccion.length)}</strong> ${seleccion.length === 1 ? 'seleccionado' : 'seleccionados'}</span>
    <div class="ui-tabla__lote-acciones">${accionesLote}</div>
    <${Boton} variante="discreto" tamano="sm" alPulsar=${() => alSeleccionar?.([])}>Quitar selección</${Boton}>
  </div>`;
  const pie = pagina && html`<${Paginacion} ...${pagina} />`;

  if (movil) {
    const principal = columnas.find((c) => c.principal) || columnas[0];
    const resto = columnas.filter((c) => c !== principal && !c.ocultarEnMovil);
    return html`<div class="ui-tabla ui-tabla--tarjetas">
      ${lote}
      <ul class="ui-tabla__tarjetas" aria-label=${etiqueta}>
        ${filas.map((f) => {
          const id = claveFila(f);
          const sel = seleccion.includes(id);
          return html`<li key=${id} class=${claseSi('ui-tabla__tarjeta', sel && 'esta-elegida', alPulsarFila && 'es-pulsable')}>
            ${seleccionables && html`<div class="ui-tabla__tarjeta-casilla"><${Casilla} etiqueta=${'Seleccionar ' + id} etiquetaOculta marcado=${sel} alCambiar=${(v) => alternar(id, v)} /></div>`}
            <div class="ui-tabla__tarjeta-cuerpo">
              ${alPulsarFila
                ? html`<button type="button" class="ui-tabla__tarjeta-titulo" onClick=${() => alPulsarFila(f)}>${celda(principal, f)}</button>`
                : html`<div class="ui-tabla__tarjeta-titulo">${celda(principal, f)}</div>`}
              <dl class="ui-tabla__tarjeta-datos">
                ${resto.map((c) => html`<div><dt>${c.titulo}</dt><dd class=${c.alinear === 'der' ? 'es-cifra' : undefined}>${celda(c, f)}</dd></div>`)}
              </dl>
            </div>
            ${alPulsarFila && html`<${Icono} nombre="chevron-right" tamano=${20} clase="ui-tabla__tarjeta-ir" />`}
          </li>`;
        })}
      </ul>
      ${pie}
    </div>`;
  }

  return html`<div class="ui-tabla">
    ${lote}
    <div class="ui-tabla__marco">
      <table class="ui-tabla__tabla" aria-label=${etiqueta}>
        <thead>
          <tr>
            ${seleccionables && html`<th class="ui-tabla__sel" scope="col">
              <${Casilla} etiqueta="Seleccionar todas las filas visibles" etiquetaOculta marcado=${todas} indeterminado=${alguna} alCambiar=${alternarTodas} />
            </th>`}
            ${columnas.map((c) => {
              const activa = orden?.clave === c.clave;
              const aria = c.ordenable ? (activa ? (orden.sentido === 'asc' ? 'ascending' : 'descending') : 'none') : undefined;
              return html`<th scope="col" aria-sort=${aria} class=${claseSi(`ui-tabla__th--${c.alinear || 'izq'}`)}
                style=${c.ancho ? `width:${typeof c.ancho === 'number' ? c.ancho + 'px' : c.ancho}` : undefined}>
                ${c.ordenable && alOrdenar
                  ? html`<button type="button" class=${claseSi('ui-tabla__orden', activa && 'es-activa')} onClick=${() => ordenar(c)}>
                      ${c.titulo}<${Icono} nombre=${activa ? (orden.sentido === 'asc' ? 'arrow-up' : 'arrow-down') : 'arrow-up-down'} tamano=${16} />
                    </button>`
                  : c.titulo}
              </th>`;
            })}
            ${alPulsarFila && html`<th class="ui-tabla__ir" aria-hidden="true"></th>`}
          </tr>
        </thead>
        <tbody>
          ${filas.map((f) => {
            const id = claveFila(f);
            const sel = seleccion.includes(id);
            return html`<tr key=${id} class=${claseSi(sel && 'esta-elegida', alPulsarFila && 'es-pulsable')}
              tabindex=${alPulsarFila ? 0 : undefined}
              onClick=${alPulsarFila ? (e) => { if (!e.target.closest('input, button, a, label')) alPulsarFila(f); } : undefined}
              onKeyDown=${alPulsarFila ? (e) => { if (e.key === 'Enter' && e.currentTarget === e.target) alPulsarFila(f); } : undefined}>
              ${seleccionables && html`<td class="ui-tabla__sel"><${Casilla} etiqueta=${'Seleccionar ' + id} etiquetaOculta marcado=${sel} alCambiar=${(v) => alternar(id, v)} /></td>`}
              ${columnas.map((c) => html`<td class=${`ui-tabla__td--${c.alinear || 'izq'}`}>${celda(c, f)}</td>`)}
              ${alPulsarFila && html`<td class="ui-tabla__ir"><${Icono} nombre="chevron-right" tamano=${16} /></td>`}
            </tr>`;
          })}
        </tbody>
      </table>
    </div>
    ${pie}
  </div>`;
}

/**
 * Lista de registros. Con `virtual` (más de 200 elementos) solo pinta las filas visibles; `altoFila`
 * fija la altura por fila (52 px por defecto) y `alto` la del contenedor desplazable.
 * @param {{elementos: any[], claveElemento: (e: any) => string, render: (e: any) => any, vacio?: any, cargando?: boolean,
 *   error?: string, alReintentar?: () => void, virtual?: boolean, alto?: number, altoFila?: number, etiqueta?: string}} props
 */
export function Lista({ elementos = [], claveElemento, render, vacio, cargando, error, alReintentar, virtual, alto = 420, altoFila = 52, etiqueta }) {
  const caja = useRef(/** @type {HTMLDivElement|null} */ (null));
  const [desplazado, setDesplazado] = useState(0);
  if (error) return html`<${ErrorCarga} mensaje=${error} alReintentar=${alReintentar} />`;
  if (cargando) return html`<${Esqueleto} forma="lista" filas=${5} />`;
  if (!elementos.length && vacio) return vacio;
  if (!virtual) {
    return html`<ul class="ui-lista" aria-label=${etiqueta}>${elementos.map((e) => html`<li key=${claveElemento(e)} class="ui-lista__elemento">${render(e)}</li>`)}</ul>`;
  }
  const margen = 6;
  const primero = Math.max(0, Math.floor(desplazado / altoFila) - margen);
  const cuantos = Math.ceil(alto / altoFila) + margen * 2;
  const visibles = elementos.slice(primero, primero + cuantos);
  return html`<div ref=${caja} class="ui-lista ui-lista--virtual" style=${`height:${alto}px`} tabindex="0" role="region" aria-label=${etiqueta || 'Lista'}
    onScroll=${(e) => setDesplazado(e.currentTarget.scrollTop)}>
    <ul style=${`height:${elementos.length * altoFila}px`} aria-rowcount=${elementos.length}>
      ${visibles.map((e, i) => html`<li key=${claveElemento(e)} class="ui-lista__elemento" aria-setsize=${elementos.length} aria-posinset=${primero + i + 1}
        style=${`transform:translateY(${(primero + i) * altoFila}px);height:${altoFila}px`}>${render(e)}</li>`)}
    </ul>
  </div>`;
}
