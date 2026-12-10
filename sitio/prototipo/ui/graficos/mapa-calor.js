// @ts-check
// Mapa de calor (día × hora, etapa × mes) y cohortes de recompra (PV-04). Escala secuencial de Laguna
// en seis pasos; las celdas sin dato van rayadas y lo dicen en la tabla equivalente.
import { html } from '../../app/html.js';
import { useState } from 'preact/hooks';
import { nivelSecuencial } from './escalas.js';
import { MarcoGrafico, InfoGrafico, FilaInfo, atributosSvg, fmt, anchoTexto, recortar } from './base.js';
import { claseSi, formatoPorcentaje, formatoNumero, usarId } from '../util.js';

/**
 * Rejilla común con navegación en dos dimensiones.
 * @param {{titulo: string, descripcion?: string, filas: string[], columnas: string[], valores: (number|null)[][],
 *   texto: (v: number|null) => string, textoCorto: (v: number|null) => string, anchoMarcas: number, extraIzq?: {titulo: string, valores: string[]},
 *   alto: number, alPulsarCelda?: (f: number, c: number) => void, nombreValor: string}} p
 */
function Rejilla({ titulo, descripcion, filas, columnas, valores, texto, textoCorto, extraIzq, alPulsarCelda, nombreValor, ancho }) {
  const id = usarId('rejilla');
  const [activa, setActiva] = useState(/** @type {[number, number]|null} */ (null));
  const planos = valores.flat().filter(Number.isFinite);
  const min = Math.min(...planos);
  const max = Math.max(...planos);
  const izqFilas = Math.min(Math.round(ancho * 0.3), Math.max(...filas.map((f) => anchoTexto(f, 12))) + 10);
  const izqExtra = extraIzq ? Math.max(anchoTexto(extraIzq.titulo), ...extraIzq.valores.map((v) => anchoTexto(v))) + 14 : 0;
  const izq = izqFilas + izqExtra;
  const arriba = 22;
  const celdaW = Math.max(14, (ancho - izq) / Math.max(1, columnas.length));
  const celdaH = Math.max(26, Math.min(34, celdaW * 0.8));
  const alto = arriba + filas.length * celdaH + 2;
  const muestraTexto = celdaW >= Math.max(30, ...planos.map((v) => anchoTexto(textoCorto(v), 11) + 6));
  const saltoCol = Math.max(1, Math.ceil(Math.max(...columnas.map((c) => anchoTexto(c, 12))) / celdaW));
  const teclas = (e) => {
    const [f, c] = activa || [0, 0];
    let nf = f; let nc = c;
    if (!activa && /Arrow|Home|End/.test(e.key)) { e.preventDefault(); setActiva([0, 0]); return; }
    if (e.key === 'ArrowRight') nc = Math.min(columnas.length - 1, c + 1);
    else if (e.key === 'ArrowLeft') nc = Math.max(0, c - 1);
    else if (e.key === 'ArrowDown') nf = Math.min(filas.length - 1, f + 1);
    else if (e.key === 'ArrowUp') nf = Math.max(0, f - 1);
    else if (e.key === 'Home') nc = 0;
    else if (e.key === 'End') nc = columnas.length - 1;
    else if ((e.key === 'Enter' || e.key === ' ') && activa && alPulsarCelda) { e.preventDefault(); alPulsarCelda(f, c); return; }
    else if (e.key === 'Escape') { setActiva(null); return; }
    else return;
    e.preventDefault();
    setActiva([nf, nc]);
  };
  const v = activa ? valores[activa[0]]?.[activa[1]] ?? null : null;
  return html`<svg ...${atributosSvg({ ancho, alto })} class=${claseSi('ui-graf__svg', alPulsarCelda && 'es-pulsable')}
    aria-label=${titulo + '. Usa las flechas para recorrer las celdas.'} onKeyDown=${teclas} onPointerLeave=${() => setActiva(null)}>
    <title>${titulo}</title>${descripcion && html`<desc>${descripcion}</desc>`}
    <defs><pattern id=${id + '-rayas'} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line class="ui-calor__raya" x1="0" y1="0" x2="0" y2="6" /></pattern></defs>
    <g class="ui-graf__eje" aria-hidden="true">
      ${columnas.map((c, j) => j % saltoCol === 0 && html`<text x=${izq + j * celdaW + celdaW / 2} y="14" text-anchor="middle">${c}</text>`)}
      ${extraIzq && html`<text x=${izqFilas + izqExtra - 10} y="14" text-anchor="end">${extraIzq.titulo}</text>`}
      ${filas.map((f, i) => html`<text class="ui-graf__categoria" x="0" y=${arriba + i * celdaH + celdaH / 2} dy="0.32em">${recortar(f, izqFilas - 8)}</text>`)}
      ${extraIzq && filas.map((_, i) => html`<text x=${izqFilas + izqExtra - 10} y=${arriba + i * celdaH + celdaH / 2} dy="0.32em" text-anchor="end">${extraIzq.valores[i]}</text>`)}
    </g>
    ${filas.map((_, i) => columnas.map((__, j) => {
      const valor = valores[i]?.[j] ?? null;
      const nivel = nivelSecuencial(valor, min, max);
      const x = izq + j * celdaW;
      const y = arriba + i * celdaH;
      const es = activa && activa[0] === i && activa[1] === j;
      return html`<g class=${claseSi('ui-calor__celda', es && 'es-activa')} onPointerEnter=${() => setActiva([i, j])}
        onClick=${alPulsarCelda && valor != null ? () => alPulsarCelda(i, j) : undefined} style=${`--i:${i + j}`}>
        <rect x=${x + 1} y=${y + 1} width=${celdaW - 2} height=${celdaH - 2} rx="3"
          class=${nivel == null ? 'ui-calor__nula' : `ui-graf-sec-${nivel}`} fill=${nivel == null ? `url(#${id}-rayas)` : undefined} />
        ${muestraTexto && valor != null && html`<text class=${claseSi('ui-calor__texto', nivel != null && nivel >= 3 && 'es-inverso')} x=${x + celdaW / 2} y=${y + celdaH / 2} dy="0.32em" text-anchor="middle">${textoCorto(valor)}</text>`}
      </g>`;
    }))}
  </svg>
  ${activa && html`<${InfoGrafico} x=${izq + activa[1] * celdaW + celdaW / 2} y=${arriba + activa[0] * celdaH - 4} ancho=${ancho}>
    <p class="ui-graf__info-titulo">${filas[activa[0]]}, ${columnas[activa[1]]}</p>
    <${FilaInfo} nombre=${nombreValor} valor=${v == null ? 'Sin dato' : texto(v)} />
  </${InfoGrafico}>`}`;
}

/** Leyenda de la escala secuencial. @param {{min: string, max: string}} p */
const LeyendaSecuencial = ({ min, max }) => html`<div class="ui-calor__leyenda" aria-hidden="true">
  <span>${min}</span>${[0, 1, 2, 3, 4, 5].map((n) => html`<span class=${`ui-calor__paso ui-graf-sec-${n}`}></span>`)}<span>${max}</span>
  <span class="ui-calor__sin"><span class="ui-calor__paso ui-calor__paso--nulo"></span>Sin dato</span>
</div>`;

/**
 * @param {{titulo: string, descripcion?: string, formato?: 'pesos'|'numero'|'porcentaje', alto?: number, cargando?: boolean,
 *   sinDatos?: string, verComoTabla?: boolean, filas: string[], columnas: string[], valores: (number|null)[][],
 *   alPulsarCelda?: (fila: string, columna: string) => void, nombreValor?: string}} props
 */
export function MapaCalor({ titulo, descripcion, formato = 'numero', alto = 240, cargando, sinDatos, verComoTabla = true, filas = [], columnas = [], valores = [], alPulsarCelda, nombreValor = 'Valor', acciones, csv }) {
  const planos = valores.flat().filter(Number.isFinite);
  const tabla = {
    columnas: ['', ...columnas],
    filas: filas.map((f, i) => [f, ...columnas.map((_, j) => (valores[i]?.[j] == null ? 'Sin dato' : fmt(valores[i][j], formato)))]),
  };
  return html`<${MarcoGrafico} acciones=${acciones} csv=${csv} titulo=${titulo} descripcion=${descripcion} cargando=${cargando} sinDatos=${sinDatos}
    vacio=${!planos.length} verComoTabla=${verComoTabla} tabla=${tabla} alto=${alto} clase="ui-graf--calor"
    leyenda=${planos.length > 0 && html`<${LeyendaSecuencial} min=${fmt(Math.min(...planos), formato, true)} max=${fmt(Math.max(...planos), formato, true)} />`}>
    ${(ancho) => html`<${Rejilla} titulo=${titulo} descripcion=${descripcion} filas=${filas} columnas=${columnas} valores=${valores} ancho=${ancho}
      texto=${(v) => fmt(v, formato)} textoCorto=${(v) => fmt(v, formato, true)} nombreValor=${nombreValor}
      alPulsarCelda=${alPulsarCelda ? (i, j) => alPulsarCelda(filas[i], columnas[j]) : undefined} />`}
  </${MarcoGrafico}>`;
}

/**
 * Cohortes de recompra: retención (0..1) por mes desde la primera compra.
 * @param {{titulo: string, descripcion?: string, alto?: number, cargando?: boolean, sinDatos?: string, verComoTabla?: boolean,
 *   cohortes: {etiqueta: string, tamano: number, retencion: (number|null)[]}[], alPulsarCelda?: (cohorte: any, mes: number) => void,
 *   formato?: string}} props
 */
export function GraficoCohortes({ titulo, descripcion, alto = 260, cargando, sinDatos, verComoTabla = true, cohortes = [], alPulsarCelda, acciones, csv }) {
  const meses = Math.max(0, ...cohortes.map((c) => c.retencion.length));
  const columnas = Array.from({ length: meses }, (_, i) => (i === 0 ? 'Mes 0' : `Mes ${i}`));
  const valores = cohortes.map((c) => Array.from({ length: meses }, (_, i) => c.retencion[i] ?? null));
  const tabla = {
    columnas: ['Cohorte', 'Clientes', ...columnas],
    filas: cohortes.map((c, i) => [c.etiqueta, formatoNumero(c.tamano), ...valores[i].map((v) => (v == null ? '—' : formatoPorcentaje(v)))]),
  };
  const planos = valores.flat().filter(Number.isFinite);
  return html`<${MarcoGrafico} acciones=${acciones} csv=${csv} titulo=${titulo} descripcion=${descripcion} cargando=${cargando} sinDatos=${sinDatos}
    vacio=${!planos.length} verComoTabla=${verComoTabla} tabla=${tabla} alto=${alto} clase="ui-graf--cohortes"
    leyenda=${planos.length > 0 && html`<${LeyendaSecuencial} min=${formatoPorcentaje(Math.min(...planos))} max=${formatoPorcentaje(Math.max(...planos))} />`}>
    ${(ancho) => html`<${Rejilla} titulo=${titulo} descripcion=${descripcion} filas=${cohortes.map((c) => c.etiqueta)} columnas=${columnas}
      valores=${valores} ancho=${ancho} nombreValor="Siguen comprando"
      extraIzq=${{ titulo: 'Clientes', valores: cohortes.map((c) => formatoNumero(c.tamano)) }}
      texto=${(v) => formatoPorcentaje(v)} textoCorto=${(v) => formatoPorcentaje(v)}
      alPulsarCelda=${alPulsarCelda ? (i, j) => alPulsarCelda(cohortes[i], j) : undefined} />`}
  </${MarcoGrafico}>`;
}
