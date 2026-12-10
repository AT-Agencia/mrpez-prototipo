// @ts-check
// Gráfico de líneas y áreas temporales (PV-04). Máximo cuatro series; la de comparación va discontinua y gris.
import { html } from '../../app/html.js';
import { escalaLineal, escalaTiempo, ticksBonitos, trazoLinea, trazoArea, masCercano, diaJuliano } from './escalas.js';
import { MarcoGrafico, InfoGrafico, FilaInfo, Leyenda, usarActivo, atributosSvg, anchoTexto, recortar } from './base.js';
import { formatoFecha, formatoNumero, formatoValor, claseSi } from '../util.js';

/**
 * @param {{titulo: string, descripcion?: string, formato?: 'pesos'|'numero'|'porcentaje', alto?: number, cargando?: boolean,
 *   sinDatos?: string, verComoTabla?: boolean, alPulsar?: (dato: any) => void,
 *   series: {nombre: string, puntos: {x: string|number, y: number|null}[], estilo?: 'principal'|'comparacion'}[],
 *   area?: boolean, ejeX?: 'fecha'|'numero', formatoX?: (x: any) => string, decimales?: number}} props
 *   `decimales`: cifras decimales de los valores (pH 7,2; amonio 0,25). Por defecto, enteros.
 */
export function GraficoLineas({ titulo, descripcion, formato = 'numero', alto = 260, cargando, sinDatos, verComoTabla = true, alPulsar, series = [], area, ejeX = 'fecha', formatoX, decimales , acciones, csv }) {
  const fmt = (/** @type {any} */ v, /** @type {any} */ f, compacto = false) => formatoValor(v, f, { compacto, decimales });
  const lista = series.slice(0, 4);
  const xs = [...new Set(lista.flatMap((s) => s.puntos.map((p) => p.x)))]
    .sort((a, b) => (ejeX === 'fecha' ? diaJuliano(String(a)) - diaJuliano(String(b)) : Number(a) - Number(b)));
  const valorEn = (s, x) => s.puntos.find((p) => p.x === x)?.y ?? null;
  const etiquetaX = (x) => (formatoX ? formatoX(x) : ejeX === 'fecha' ? formatoFecha(String(x), 'breve') : formatoNumero(Number(x)));
  const etiquetaXLarga = (x) => (formatoX ? formatoX(x) : ejeX === 'fecha' ? formatoFecha(String(x), 'corta') : formatoNumero(Number(x)));
  const todos = lista.flatMap((s) => s.puntos.map((p) => p.y)).filter(Number.isFinite);
  const { activo, setActivo, teclas } = usarActivo(xs.length);
  const color = (s, i) => (s.estilo === 'comparacion' ? 4 : i + 1 - lista.slice(0, i).filter((o) => o.estilo === 'comparacion').length);
  const tabla = {
    columnas: [ejeX === 'fecha' ? 'Fecha' : 'Valor', ...lista.map((s) => s.nombre)],
    filas: xs.map((x) => [etiquetaXLarga(x), ...lista.map((s) => fmt(valorEn(s, x), formato))]),
  };
  const anuncio = activo != null && xs[activo] != null
    ? `${etiquetaXLarga(xs[activo])}: ${lista.map((s) => `${s.nombre} ${fmt(valorEn(s, xs[activo]), formato)}`).join(', ')}`
    : '';
  const elegir = (i) => alPulsar?.({ x: xs[i], valores: lista.map((s) => ({ serie: s.nombre, y: valorEn(s, xs[i]) })) });

  return html`<${MarcoGrafico} acciones=${acciones} csv=${csv} titulo=${titulo} descripcion=${descripcion} cargando=${cargando} sinDatos=${sinDatos}
    vacio=${!todos.length} verComoTabla=${verComoTabla} tabla=${tabla} alto=${alto} anuncio=${anuncio} clase="ui-graf--lineas"
    leyenda=${lista.length > 1 && html`<${Leyenda} elementos=${lista.map((s, i) => ({ nombre: s.nombre, color: color(s, i), discontinua: s.estilo === 'comparacion' }))} />`}>
    ${(ancho) => {
      const ticksY = ticksBonitos(Math.min(0, ...todos), Math.max(...todos), Math.max(3, Math.round(alto / 60)));
      const yMin = ticksY[0];
      const yMax = ticksY[ticksY.length - 1];
      const izq = Math.max(...ticksY.map((t) => anchoTexto(fmt(t, formato, true)))) + 12;
      const m = { arriba: 12, der: 16, abajo: 28, izq };
      const x = ejeX === 'fecha'
        ? escalaTiempo([String(xs[0]), String(xs[xs.length - 1])], [m.izq, ancho - m.der])
        : escalaLineal([Number(xs[0]), Number(xs[xs.length - 1])], [m.izq, ancho - m.der]);
      const y = escalaLineal([yMin, yMax], [alto - m.abajo, m.arriba]);
      const px = xs.map((v) => /** @type {any} */ (x)(v));
      const cuantas = Math.max(2, Math.min(xs.length, Math.floor((ancho - m.izq) / 72)));
      const pasoX = Math.max(1, Math.ceil((xs.length - 1) / (cuantas - 1)));
      const marcasX = xs.map((v, i) => i).filter((i) => i % pasoX === 0);
      const ultimaMarca = marcasX[marcasX.length - 1];
      if (ultimaMarca !== xs.length - 1 && px[xs.length - 1] - px[ultimaMarca] < 48) marcasX.pop();
      const pos = (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setActivo(masCercano(px, e.clientX - r.left));
      };
      const valoresActivos = activo != null ? lista.map((s) => valorEn(s, xs[activo])).filter(Number.isFinite) : [];
      const yInfo = valoresActivos.length ? y(Math.max(...valoresActivos)) : m.arriba;
      return html`<svg ...${atributosSvg({ ancho, alto })} aria-labelledby=${undefined} aria-label=${titulo + '. Usa las flechas para recorrer los puntos.'}
        onPointerMove=${pos} onPointerLeave=${() => setActivo(null)} onKeyDown=${(e) => teclas(e, elegir)}
        onClick=${alPulsar && activo != null ? () => elegir(activo) : undefined} class=${claseSi('ui-graf__svg', alPulsar && 'es-pulsable')}>
        <title>${titulo}</title>${descripcion && html`<desc>${descripcion}</desc>`}
        <g class="ui-graf__rejilla" aria-hidden="true">
          ${ticksY.map((t) => html`<line x1=${m.izq} x2=${ancho - m.der} y1=${y(t)} y2=${y(t)} class=${t === 0 ? 'es-cero' : ''} />`)}
        </g>
        <g class="ui-graf__eje" aria-hidden="true">
          ${ticksY.map((t) => html`<text x=${m.izq - 8} y=${y(t)} dy="0.32em" text-anchor="end">${fmt(t, formato, true)}</text>`)}
          ${marcasX.map((i) => html`<text x=${px[i]} y=${alto - 8} text-anchor=${i === 0 ? 'start' : i === xs.length - 1 ? 'end' : 'middle'}>${etiquetaX(xs[i])}</text>`)}
        </g>
        ${area && lista.map((s, i) => s.estilo !== 'comparacion' && html`<path class=${`ui-graf__area ui-graf-c${color(s, i)}`}
          d=${trazoArea(xs.map((v, j) => ({ x: px[j], y: valorEn(s, v) == null ? null : y(valorEn(s, v)) })), y(Math.max(0, yMin)))} />`)}
        ${activo != null && html`<line class="ui-graf__guia" x1=${px[activo]} x2=${px[activo]} y1=${m.arriba} y2=${alto - m.abajo} />`}
        ${lista.map((s, i) => {
          const d = trazoLinea(xs.map((v, j) => ({ x: px[j], y: valorEn(s, v) == null ? null : y(valorEn(s, v)) })));
          return html`<path class=${claseSi('ui-graf__linea', `ui-graf-c${color(s, i)}`, s.estilo === 'comparacion' && 'es-comparacion')} d=${d}
            pathLength=${s.estilo === 'comparacion' ? undefined : 1} />`;
        })}
        ${activo != null && lista.map((s, i) => {
          const v = valorEn(s, xs[activo]);
          return v != null && html`<circle class=${`ui-graf__punto ui-graf-c${color(s, i)}`} cx=${px[activo]} cy=${y(v)} r="4" />`;
        })}
      </svg>
      ${activo != null && html`<${InfoGrafico} x=${px[activo]} y=${yInfo - 10} ancho=${ancho}>
        <p class="ui-graf__info-titulo">${etiquetaXLarga(xs[activo])}</p>
        ${lista.map((s, i) => html`<${FilaInfo} color=${color(s, i)} discontinua=${s.estilo === 'comparacion'} nombre=${recortar(s.nombre, 150)} valor=${fmt(valorEn(s, xs[activo]), formato)} />`)}
      </${InfoGrafico}>`}`;
    }}
  </${MarcoGrafico}>`;
}
