// @ts-check
// Barras verticales u horizontales con comparación opcional (PV-04). El eje siempre empieza en cero.
import { html } from '../../app/html.js';
import { escalaLineal, escalaBandas, ticksBonitos, dominioDesdeCero } from './escalas.js';
import { MarcoGrafico, InfoGrafico, FilaInfo, Leyenda, usarActivo, atributosSvg, fmt, anchoTexto, recortar, irA } from './base.js';
import { claseSi } from '../util.js';

/**
 * @param {{titulo: string, descripcion?: string, formato?: 'pesos'|'numero'|'porcentaje', alto?: number, cargando?: boolean,
 *   sinDatos?: string, verComoTabla?: boolean, alPulsar?: (dato: any) => void,
 *   datos: {etiqueta: string, valor: number, enlace?: string}[], orientacion?: 'vertical'|'horizontal',
 *   comparacion?: number[], nombreSerie?: string, nombreComparacion?: string, destacar?: number}} props
 */
export function GraficoBarras({
  titulo, descripcion, formato = 'numero', alto, cargando, sinDatos, verComoTabla = true, alPulsar, datos = [],
  orientacion = 'vertical', comparacion, nombreSerie = 'Valor', nombreComparacion = 'Periodo anterior', destacar, acciones, csv }) {
  const horizontal = orientacion === 'horizontal';
  const altoFinal = alto ?? (horizontal ? Math.max(120, datos.length * 36 + 16) : 260);
  const { activo, setActivo, teclas } = usarActivo(datos.length);
  const conComp = Array.isArray(comparacion) && comparacion.length > 0;
  const elegir = (i) => { const d = datos[i]; if (!d) return; if (alPulsar) alPulsar(d); else irA(d.enlace); };
  const pulsable = !!alPulsar || datos.some((d) => d.enlace);
  const tabla = {
    columnas: ['Categoría', nombreSerie, ...(conComp ? [nombreComparacion] : [])],
    filas: datos.map((d, i) => [d.etiqueta, fmt(d.valor, formato), ...(conComp ? [fmt(comparacion[i], formato)] : [])]),
  };
  const anuncio = activo != null && datos[activo] ? `${datos[activo].etiqueta}: ${fmt(datos[activo].valor, formato)}${conComp ? `; ${nombreComparacion} ${fmt(comparacion[activo], formato)}` : ''}` : '';
  const valores = [...datos.map((d) => d.valor), ...(conComp ? comparacion : [])];

  return html`<${MarcoGrafico} acciones=${acciones} csv=${csv} titulo=${titulo} descripcion=${descripcion} cargando=${cargando} sinDatos=${sinDatos}
    vacio=${!datos.length} verComoTabla=${verComoTabla} tabla=${tabla} alto=${altoFinal} anuncio=${anuncio}
    clase=${claseSi('ui-graf--barras', horizontal && 'ui-graf--horizontal')}
    leyenda=${conComp && html`<${Leyenda} elementos=${[{ nombre: nombreSerie, color: 1 }, { nombre: nombreComparacion, color: 'comp' }]} />`}>
    ${(ancho) => {
      const [d0, d1] = dominioDesdeCero(valores);
      const ticks = ticksBonitos(d0, d1, horizontal ? Math.max(3, Math.floor(ancho / 120)) : Math.max(3, Math.round(altoFinal / 60)));
      const vMin = ticks[0];
      const vMax = ticks[ticks.length - 1];
      let marcas;
      let info = null;
      let ejes;
      // En anchos estrechos la etiqueta va encima de la barra para no recortarla.
      const apilada = horizontal && ancho < 440 && !alto;
      const altoSvg = apilada ? datos.length * 50 + 26 : altoFinal;
      if (horizontal) {
        // La etiqueta se dibuja en izq − 10 alineada a la derecha: el margen deja 6 px de holgura para que
        // las etiquetas cortas («Cumpleaños», «Seguimientos») no se recorten.
        const izq = apilada ? 0 : Math.min(Math.round(ancho * 0.38), Math.max(...datos.map((d) => anchoTexto(d.etiqueta, 13))) + 16);
        const der = Math.max(...datos.map((d) => anchoTexto(fmt(d.valor, formato, true)))) + 14;
        const m = { arriba: apilada ? 18 : 4, abajo: 22, izq, der };
        const v = escalaLineal([vMin, vMax], [m.izq, ancho - m.der]);
        const b = escalaBandas(datos.length, [m.arriba, altoSvg - m.abajo], apilada ? 0.62 : 0.32);
        ejes = html`<g class="ui-graf__rejilla" aria-hidden="true">${ticks.map((t) => html`<line y1=${m.arriba} y2=${altoSvg - m.abajo} x1=${v(t)} x2=${v(t)} class=${t === 0 ? 'es-cero' : ''} />`)}</g>
          <g class="ui-graf__eje" aria-hidden="true">${ticks.map((t, i) => (i % (ticks.length > 6 ? 2 : 1) === 0) && html`<text x=${v(t)} y=${altoSvg - 6} text-anchor=${i === 0 && apilada ? 'start' : 'middle'}>${fmt(t, formato, true)}</text>`)}</g>`;
        marcas = datos.map((d, i) => {
          const x0 = v(Math.min(0, d.valor));
          const w = Math.max(1, Math.abs(v(d.valor) - v(0)));
          const yb = b(i);
          return html`<g class=${claseSi('ui-graf__marca', activo === i && 'es-activa', destacar != null && destacar !== i && 'es-atenuada')}
            onPointerEnter=${() => setActivo(i)} onClick=${pulsable ? () => elegir(i) : undefined} style=${`--i:${i}`}>
            <rect class="ui-graf__zona" x="0" y=${yb - b.paso * 0.16} width=${ancho} height=${b.paso} />
            ${apilada
              ? html`<text class="ui-graf__categoria" x="0" y=${yb - 6}>${recortar(d.etiqueta, ancho - 8, 13)}</text>`
              : html`<text class="ui-graf__categoria" x=${m.izq - 10} y=${yb + b.banda / 2} dy="0.32em" text-anchor="end">${recortar(d.etiqueta, m.izq - 10, 13)}</text>`}
            <rect class="ui-graf__barra ui-graf-c1 es-horizontal" x=${x0} y=${yb} width=${w} height=${b.banda} rx="3" />
            ${conComp && Number.isFinite(comparacion[i]) && html`<line class="ui-graf__comp" x1=${v(comparacion[i])} x2=${v(comparacion[i])} y1=${yb - 3} y2=${yb + b.banda + 3} />`}
            <text class="ui-graf__valor" x=${v(Math.max(0, d.valor)) + 6} y=${yb + b.banda / 2} dy="0.32em">${fmt(d.valor, formato, true)}</text>
          </g>`;
        });
        if (activo != null && datos[activo]) info = { x: v(Math.max(0, datos[activo].valor)), y: b(activo) - 6 };
      } else {
        const izq = Math.max(...ticks.map((t) => anchoTexto(fmt(t, formato, true)))) + 12;
        const m = { arriba: 18, abajo: 30, izq, der: 8 };
        const v = escalaLineal([vMin, vMax], [altoFinal - m.abajo, m.arriba]);
        const b = escalaBandas(datos.length, [m.izq, ancho - m.der], 0.3);
        const conValor = b.banda >= anchoTexto(fmt(Math.max(...datos.map((d) => d.valor)), formato, true)) - 6;
        const saltoEtiqueta = Math.max(1, Math.ceil(Math.max(...datos.map((d) => anchoTexto(d.etiqueta))) / b.paso));
        ejes = html`<g class="ui-graf__rejilla" aria-hidden="true">${ticks.map((t) => html`<line x1=${m.izq} x2=${ancho - m.der} y1=${v(t)} y2=${v(t)} class=${t === 0 ? 'es-cero' : ''} />`)}</g>
          <g class="ui-graf__eje" aria-hidden="true">${ticks.map((t) => html`<text x=${m.izq - 8} y=${v(t)} dy="0.32em" text-anchor="end">${fmt(t, formato, true)}</text>`)}</g>`;
        marcas = datos.map((d, i) => {
          const y0 = v(Math.max(0, d.valor));
          const h = Math.max(1, Math.abs(v(d.valor) - v(0)));
          const xb = b(i);
          return html`<g class=${claseSi('ui-graf__marca', activo === i && 'es-activa', destacar != null && destacar !== i && 'es-atenuada')}
            onPointerEnter=${() => setActivo(i)} onClick=${pulsable ? () => elegir(i) : undefined} style=${`--i:${i}`}>
            <rect class="ui-graf__zona" x=${xb - b.paso * 0.15} y=${m.arriba} width=${b.paso} height=${altoFinal - m.arriba - m.abajo} />
            <rect class="ui-graf__barra ui-graf-c1" x=${xb} y=${y0} width=${b.banda} height=${h} rx="3" />
            ${conComp && Number.isFinite(comparacion[i]) && html`<line class="ui-graf__comp" x1=${xb - 3} x2=${xb + b.banda + 3} y1=${v(comparacion[i])} y2=${v(comparacion[i])} />`}
            ${conValor && html`<text class="ui-graf__valor" x=${xb + b.banda / 2} y=${y0 - 6} text-anchor="middle">${fmt(d.valor, formato, true)}</text>`}
            ${i % saltoEtiqueta === 0 && html`<text class="ui-graf__categoria" x=${xb + b.banda / 2} y=${altoFinal - 10} text-anchor="middle">${recortar(d.etiqueta, b.paso * saltoEtiqueta - 4)}</text>`}
          </g>`;
        });
        if (activo != null && datos[activo]) info = { x: b(activo) + b.banda / 2, y: v(Math.max(0, datos[activo].valor, conComp ? comparacion[activo] ?? 0 : 0)) - 22 };
      }
      return html`<svg ...${atributosSvg({ ancho, alto: horizontal ? altoSvg : altoFinal })} class=${claseSi('ui-graf__svg', pulsable && 'es-pulsable')}
        aria-label=${titulo + '. Usa las flechas para recorrer las barras.'}
        onPointerLeave=${() => setActivo(null)} onKeyDown=${(e) => teclas(e, elegir)}>
        <title>${titulo}</title>${descripcion && html`<desc>${descripcion}</desc>`}
        ${ejes}
        ${marcas}
      </svg>
      ${info && html`<${InfoGrafico} x=${info.x} y=${info.y} ancho=${ancho}>
        <p class="ui-graf__info-titulo">${datos[activo].etiqueta}</p>
        <${FilaInfo} color=${1} nombre=${nombreSerie} valor=${fmt(datos[activo].valor, formato)} />
        ${conComp && html`<${FilaInfo} color="comp" nombre=${nombreComparacion} valor=${fmt(comparacion[activo], formato)} />`}
      </${InfoGrafico}>`}`;
    }}
  </${MarcoGrafico}>`;
}
