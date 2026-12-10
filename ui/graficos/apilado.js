// @ts-check
// Barras apiladas (composición), verticales u horizontales, absolutas o normalizadas al 100 % (PV-04).
import { html } from '../../app/html.js';
import { escalaLineal, escalaBandas, ticksBonitos, apilar, normalizar } from './escalas.js';
import { MarcoGrafico, InfoGrafico, FilaInfo, Leyenda, usarActivo, atributosSvg, fmt, anchoTexto, recortar } from './base.js';
import { claseSi, formatoPorcentaje } from '../util.js';

/**
 * @param {{titulo: string, descripcion?: string, formato?: 'pesos'|'numero'|'porcentaje', alto?: number, cargando?: boolean,
 *   sinDatos?: string, verComoTabla?: boolean, alPulsar?: (dato: any) => void,
 *   categorias: string[], series: {nombre: string, valores: number[]}[], orientacion?: 'vertical'|'horizontal', normalizado?: boolean}} props
 */
export function GraficoApilado({ titulo, descripcion, formato = 'numero', alto, cargando, sinDatos, verComoTabla = true, alPulsar, categorias = [], series = [], orientacion = 'vertical', normalizado , acciones, csv }) {
  const lista = series.slice(0, 4);
  const horizontal = orientacion === 'horizontal';
  const altoFinal = alto ?? (horizontal ? Math.max(120, categorias.length * 40 + 24) : 260);
  const { activo, setActivo, teclas } = usarActivo(categorias.length);
  const crudos = lista.map((s) => s.valores);
  const fracciones = normalizar(crudos);
  const pilas = apilar(normalizado ? fracciones : crudos);
  const totales = categorias.map((_, j) => crudos.reduce((t, s) => t + (Number.isFinite(s[j]) ? s[j] : 0), 0));
  const fmtEje = (v) => (normalizado ? formatoPorcentaje(v) : fmt(v, formato, true));
  const elegir = (j) => alPulsar?.({ categoria: categorias[j], valores: lista.map((s) => ({ serie: s.nombre, valor: s.valores[j] })) });
  const tabla = {
    columnas: ['Categoría', ...lista.map((s) => s.nombre), 'Total'],
    filas: categorias.map((c, j) => [c, ...lista.map((s, i) => fmt(s.valores[j], formato) + (normalizado ? ` (${formatoPorcentaje(fracciones[i][j])})` : '')), fmt(totales[j], formato)]),
  };
  const anuncio = activo != null ? `${categorias[activo]}: ${lista.map((s) => `${s.nombre} ${fmt(s.valores[activo], formato)}`).join(', ')}` : '';
  const vacio = !categorias.length || totales.every((t) => !t);

  return html`<${MarcoGrafico} acciones=${acciones} csv=${csv} titulo=${titulo} descripcion=${descripcion} cargando=${cargando} sinDatos=${sinDatos}
    vacio=${vacio} verComoTabla=${verComoTabla} tabla=${tabla} alto=${altoFinal} anuncio=${anuncio}
    clase=${claseSi('ui-graf--apilado', horizontal && 'ui-graf--horizontal')}
    leyenda=${html`<${Leyenda} elementos=${lista.map((s, i) => ({ nombre: s.nombre, color: i + 1 }))} />`}>
    ${(ancho) => {
      const max = normalizado ? 1 : Math.max(...totales);
      const ticks = normalizado ? [0, 0.25, 0.5, 0.75, 1] : ticksBonitos(0, max, horizontal ? Math.max(3, Math.floor(ancho / 120)) : Math.max(3, Math.round(altoFinal / 60)));
      const vMax = ticks[ticks.length - 1];
      let cuerpo;
      let info;
      if (horizontal) {
        const izq = Math.min(Math.round(ancho * 0.36), Math.max(...categorias.map((c) => anchoTexto(c, 13))) + 16);
        const m = { arriba: 4, abajo: 22, izq, der: 12 };
        const v = escalaLineal([0, vMax], [m.izq, ancho - m.der]);
        const b = escalaBandas(categorias.length, [m.arriba, altoFinal - m.abajo], 0.36);
        cuerpo = html`<g class="ui-graf__rejilla" aria-hidden="true">${ticks.map((t) => html`<line y1=${m.arriba} y2=${altoFinal - m.abajo} x1=${v(t)} x2=${v(t)} class=${t === 0 ? 'es-cero' : ''} />`)}</g>
          <g class="ui-graf__eje" aria-hidden="true">${ticks.map((t) => html`<text x=${v(t)} y=${altoFinal - 6} text-anchor="middle">${fmtEje(t)}</text>`)}</g>
          ${categorias.map((c, j) => html`<g class=${claseSi('ui-graf__marca', activo === j && 'es-activa')} onPointerEnter=${() => setActivo(j)} onClick=${alPulsar ? () => elegir(j) : undefined} style=${`--i:${j}`}>
            <rect class="ui-graf__zona" x="0" y=${b(j) - b.paso * 0.18} width=${ancho} height=${b.paso} />
            <text class="ui-graf__categoria" x=${m.izq - 10} y=${b(j) + b.banda / 2} dy="0.32em" text-anchor="end">${recortar(c, m.izq - 10, 13)}</text>
            ${lista.map((s, i) => {
              const [a0, a1] = pilas[i][j];
              const w = v(a1) - v(a0);
              return w > 0 && html`<rect class=${`ui-graf__barra es-horizontal es-segmento ui-graf-c${i + 1}`} x=${v(a0)} y=${b(j)} width=${Math.max(0, w - 1)} height=${b.banda} />`;
            })}
          </g>`)}`;
        if (activo != null) info = { x: v(normalizado ? 1 : totales[activo]) / 1, y: b(activo) - 6 };
      } else {
        const izq = Math.max(...ticks.map((t) => anchoTexto(fmtEje(t)))) + 12;
        const m = { arriba: 12, abajo: 30, izq, der: 8 };
        const v = escalaLineal([0, vMax], [altoFinal - m.abajo, m.arriba]);
        const b = escalaBandas(categorias.length, [m.izq, ancho - m.der], 0.32);
        const salto = Math.max(1, Math.ceil(Math.max(...categorias.map((c) => anchoTexto(c))) / b.paso));
        cuerpo = html`<g class="ui-graf__rejilla" aria-hidden="true">${ticks.map((t) => html`<line x1=${m.izq} x2=${ancho - m.der} y1=${v(t)} y2=${v(t)} class=${t === 0 ? 'es-cero' : ''} />`)}</g>
          <g class="ui-graf__eje" aria-hidden="true">${ticks.map((t) => html`<text x=${m.izq - 8} y=${v(t)} dy="0.32em" text-anchor="end">${fmtEje(t)}</text>`)}</g>
          ${categorias.map((c, j) => html`<g class=${claseSi('ui-graf__marca', activo === j && 'es-activa')} onPointerEnter=${() => setActivo(j)} onClick=${alPulsar ? () => elegir(j) : undefined} style=${`--i:${j}`}>
            <rect class="ui-graf__zona" x=${b(j) - b.paso * 0.16} y=${m.arriba} width=${b.paso} height=${altoFinal - m.arriba - m.abajo} />
            ${lista.map((s, i) => {
              const [a0, a1] = pilas[i][j];
              const h = v(a0) - v(a1);
              return h > 0 && html`<rect class=${`ui-graf__barra es-segmento ui-graf-c${i + 1}`} x=${b(j)} y=${v(a1)} width=${b.banda} height=${Math.max(0, h - 1)} />`;
            })}
            ${j % salto === 0 && html`<text class="ui-graf__categoria" x=${b(j) + b.banda / 2} y=${altoFinal - 10} text-anchor="middle">${recortar(c, b.paso * salto - 4)}</text>`}
          </g>`)}`;
        if (activo != null) info = { x: b(activo) + b.banda / 2, y: v(normalizado ? 1 : totales[activo]) - 8 };
      }
      return html`<svg ...${atributosSvg({ ancho, alto: altoFinal })} class=${claseSi('ui-graf__svg', alPulsar && 'es-pulsable')}
        aria-label=${titulo + '. Usa las flechas para recorrer las categorías.'}
        onPointerLeave=${() => setActivo(null)} onKeyDown=${(e) => teclas(e, elegir)}>
        <title>${titulo}</title>${descripcion && html`<desc>${descripcion}</desc>`}
        ${cuerpo}
      </svg>
      ${info && html`<${InfoGrafico} x=${info.x} y=${info.y} ancho=${ancho}>
        <p class="ui-graf__info-titulo">${categorias[activo]}</p>
        ${lista.map((s, i) => html`<${FilaInfo} color=${i + 1} nombre=${s.nombre} valor=${normalizado ? `${formatoPorcentaje(fracciones[i][activo])}` : fmt(s.valores[activo], formato)} />`)}
        <${FilaInfo} nombre="Total" valor=${fmt(totales[activo], formato)} />
      </${InfoGrafico}>`}`;
    }}
  </${MarcoGrafico}>`;
}
