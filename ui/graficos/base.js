// @ts-check
// Piezas comunes de los gráficos (PV-04): marco con título que dice la conclusión, descripción,
// «Ver como tabla», estados de carga y sin datos, medida del ancho real, información emergente
// y recorrido por teclado con anuncio accesible.
import { html } from '../../app/html.js';
import { useState, useRef } from 'preact/hooks';
import { claseSi, usarAncho, usarId, formatoValor, sinMovimiento } from '../util.js';
import { Icono } from '../iconos.js';
import { Esqueleto } from '../componentes/estados.js';
import { Ilustracion } from '../componentes/ilustraciones.js';

/** Ancho aproximado de un texto de 12 px de la interfaz (sin medir en el DOM). @param {string} t @param {number} [px] */
export const anchoTexto = (t, px = 12) => Math.ceil(String(t).length * px * 0.58);

/** Recorta un texto a `max` px aproximados con «…». @param {string} t @param {number} max @param {number} [px] */
export function recortar(t, max, px = 12) {
  const s = String(t);
  if (anchoTexto(s, px) <= max) return s;
  const n = Math.max(1, Math.floor(max / (px * 0.58)) - 1);
  return s.slice(0, n).trimEnd() + '…';
}

/** Valor formateado para ejes y etiquetas (compacto) o para tooltip y tabla (completo). */
export const fmt = (v, formato, compacto = false) => formatoValor(v, formato, { compacto });

/**
 * Índice activo para recorrer marcas con teclado o puntero.
 * @param {number} total
 */
export function usarActivo(total) {
  const [activo, setActivo] = useState(/** @type {number|null} */ (null));
  const teclas = (e, alElegir) => {
    if (!total) return;
    const actual = activo ?? -1;
    let nuevo = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') nuevo = Math.min(total - 1, actual + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') nuevo = Math.max(0, actual < 0 ? 0 : actual - 1);
    else if (e.key === 'Home') nuevo = 0;
    else if (e.key === 'End') nuevo = total - 1;
    else if ((e.key === 'Enter' || e.key === ' ') && activo != null && alElegir) { e.preventDefault(); alElegir(activo); return; }
    else if (e.key === 'Escape') { setActivo(null); return; }
    if (nuevo != null) { e.preventDefault(); setActivo(nuevo); }
  };
  return { activo, setActivo, teclas };
}

/**
 * Información emergente posicionada en px dentro del lienzo del gráfico.
 * @param {{x: number, y: number, ancho: number, children: any}} p
 */
export function InfoGrafico({ x, y, ancho, children }) {
  const lado = x < 90 ? 'izq' : x > ancho - 90 ? 'der' : 'centro';
  return html`<div class=${claseSi('ui-graf__info', `ui-graf__info--${lado}`)} style=${`left:${Math.round(x)}px;top:${Math.round(y)}px`} aria-hidden="true">${children}</div>`;
}

/** Fila de la información emergente. @param {{color?: number|string, nombre: any, valor: any, discontinua?: boolean}} p */
export const FilaInfo = ({ color, nombre, valor, discontinua }) => html`<div class="ui-graf__info-fila">
  ${color != null && html`<span class=${claseSi('ui-graf__muestra', `ui-graf-c${color}`, discontinua && 'es-discontinua')}></span>`}
  <span class="ui-graf__info-nombre">${nombre}</span><strong>${valor}</strong>
</div>`;

/** Leyenda con texto (nunca solo color). @param {{elementos: {nombre: string, color: number|string, discontinua?: boolean}[]}} p */
export const Leyenda = ({ elementos }) => html`<ul class="ui-graf__leyenda">
  ${elementos.map((e) => html`<li><span class=${claseSi('ui-graf__muestra', `ui-graf-c${e.color}`, e.discontinua && 'es-discontinua')} aria-hidden="true"></span>${e.nombre}</li>`)}
</ul>`;

/**
 * Descarga la tabla del gráfico (la misma de «Ver como tabla») como CSV con «;» y BOM, para Excel.
 * @param {string} nombre archivo, con o sin `.csv` @param {{columnas: string[], filas: any[][]}} tabla
 */
export function descargarTablaCsv(nombre, tabla) {
  const celda = (/** @type {any} */ v) => { const t = String(v ?? ''); return /[";\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const texto = '\ufeff' + [tabla.columnas, ...tabla.filas].map((f) => f.map(celda).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([texto], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre.endsWith('.csv') ? nombre : `${nombre}.csv`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Marco común. `children(ancho)` dibuja el SVG al ancho real del lienzo.
 * @param {{titulo: string, descripcion?: string, cargando?: boolean, sinDatos?: string, vacio?: boolean,
 *   verComoTabla?: boolean, tabla: {columnas: string[], filas: any[][], alinear?: ('izq'|'der')[]}, leyenda?: any,
 *   alto: number, clase?: string, anuncio?: string, children: (ancho: number) => any, acciones?: any}} p
 */
export function MarcoGrafico({ titulo, descripcion, cargando, sinDatos, vacio, verComoTabla = true, tabla, leyenda, alto, clase, anuncio, children, acciones, csv }) {
  const id = usarId('graf');
  const [comoTabla, setComoTabla] = useState(false);
  const [ref, ancho] = usarAncho(560);
  const animar = useRef(!sinMovimiento()).current;
  const dibujar = Array.isArray(children) ? children.find((c) => typeof c === 'function') : children;
  let cuerpo;
  if (cargando) cuerpo = html`<div style=${`height:${alto}px`}><${Esqueleto} forma="grafico" /></div>`;
  else if (vacio) {
    cuerpo = html`<div class="ui-graf__sin-datos" style=${`min-height:${Math.min(alto, 220)}px`}>
      <${Ilustracion} nombre="pecera" tamano=${88} />
      <p>${sinDatos || 'Todavía no hay datos para este periodo.'}</p>
    </div>`;
  } else if (comoTabla) {
    cuerpo = html`<div class="ui-graf__tabla-marco"><table class="ui-graf__tabla">
      <caption class="sr-only">${titulo}</caption>
      <thead><tr>${tabla.columnas.map((c, i) => html`<th scope="col" class=${tabla.alinear?.[i] === 'der' || (i > 0 && !tabla.alinear) ? 'es-der' : ''}>${c}</th>`)}</tr></thead>
      <tbody>${tabla.filas.map((f) => html`<tr>${f.map((v, i) => (i === 0 ? html`<th scope="row">${v}</th>` : html`<td class=${tabla.alinear?.[i] === 'izq' ? '' : 'es-der'}>${v}</td>`))}</tr>`)}</tbody>
    </table></div>`;
  } else {
    cuerpo = html`${leyenda}<div ref=${ref} class="ui-graf__lienzo" style=${`min-height:${alto}px`}>${ancho > 0 && dibujar(ancho)}</div>`;
  }
  return html`<figure class=${claseSi('ui-graf', animar && 'ui-graf--animado', clase)} aria-labelledby=${id + '-t'} aria-describedby=${descripcion ? id + '-d' : undefined}>
    <figcaption class="ui-graf__cabecera">
      <div class="ui-graf__titulos">
        <p class="ui-graf__titulo" id=${id + '-t'}>${titulo}</p>
        ${descripcion && html`<p class="ui-graf__descripcion" id=${id + '-d'}>${descripcion}</p>`}
      </div>
      <div class="ui-graf__acciones">
        ${acciones}
        ${csv && tabla && !cargando && !vacio && html`<button type="button" class="ui-graf__alternar" onClick=${() => descargarTablaCsv(csv, tabla)}>
          <${Icono} nombre="download" tamano=${16} />Descargar CSV
        </button>`}
        ${verComoTabla && !cargando && !vacio && html`<button type="button" class="ui-graf__alternar" aria-pressed=${comoTabla ? 'true' : 'false'} onClick=${() => setComoTabla((v) => !v)}>
          <${Icono} nombre=${comoTabla ? 'chart-column' : 'table-2'} tamano=${16} />${comoTabla ? 'Ver como gráfico' : 'Ver como tabla'}
        </button>`}
      </div>
    </figcaption>
    ${cuerpo}
    <p class="sr-only" aria-live="polite">${anuncio || ''}</p>
  </figure>`;
}

/**
 * Atributos del SVG interactivo: un único punto de tabulación; las flechas recorren las marcas.
 * @param {{titulo: string, descripcion?: string, ancho: number, alto: number}} p
 */
export function atributosSvg({ ancho, alto }) {
  return {
    class: 'ui-graf__svg', width: ancho, height: alto, viewBox: `0 0 ${ancho} ${alto}`,
    role: 'group', tabindex: 0, 'aria-roledescription': 'gráfico',
  };
}

/** Navega a un camino interno si el dato trae enlace. @param {string} [enlace] */
export function irA(enlace) {
  if (!enlace) return;
  globalThis.location.hash = enlace.startsWith('#') ? enlace.slice(1) : enlace;
}
