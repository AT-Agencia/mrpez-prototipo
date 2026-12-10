// @ts-check
// Embudo (PV-04): barras horizontales con la tasa de paso entre etapas.
import { html } from '../../app/html.js';
import { escalaLineal } from './escalas.js';
import { MarcoGrafico, usarActivo, fmt, recortar, anchoTexto } from './base.js';
import { claseSi, formatoPorcentaje } from '../util.js';

/**
 * @param {{titulo: string, descripcion?: string, formato?: 'pesos'|'numero'|'porcentaje', alto?: number, cargando?: boolean,
 *   sinDatos?: string, verComoTabla?: boolean, alPulsar?: (dato: any) => void, pasos: {etiqueta: string, valor: number}[]}} props
 */
export function GraficoEmbudo({ titulo, descripcion, formato = 'numero', cargando, sinDatos, verComoTabla = true, alPulsar, pasos = [] , acciones, csv }) {
  const filaAlto = 62;
  const altoFinal = Math.max(80, pasos.length * filaAlto);
  const { activo, setActivo, teclas } = usarActivo(pasos.length);
  const primero = pasos[0]?.valor || 0;
  const tasaPaso = (i) => (i > 0 && pasos[i - 1].valor ? pasos[i].valor / pasos[i - 1].valor : null);
  const tabla = {
    columnas: ['Etapa', 'Clientes', 'Desde la etapa anterior', 'Desde el inicio'],
    filas: pasos.map((p, i) => [p.etiqueta, fmt(p.valor, formato), i ? formatoPorcentaje(tasaPaso(i) ?? 0) : '—', formatoPorcentaje(primero ? p.valor / primero : 0)]),
  };
  const anuncio = activo != null && pasos[activo]
    ? `${pasos[activo].etiqueta}: ${fmt(pasos[activo].valor, formato)}${activo ? `, ${formatoPorcentaje(tasaPaso(activo) ?? 0)} de la etapa anterior` : ''}`
    : '';
  return html`<${MarcoGrafico} acciones=${acciones} csv=${csv} titulo=${titulo} descripcion=${descripcion} cargando=${cargando} sinDatos=${sinDatos}
    vacio=${!primero} verComoTabla=${verComoTabla} tabla=${tabla} alto=${altoFinal} anuncio=${anuncio} clase="ui-graf--embudo">
    ${(ancho) => {
      const x = escalaLineal([0, primero], [0, ancho]);
      return html`<svg class=${claseSi('ui-graf__svg', alPulsar && 'es-pulsable')} width=${ancho} height=${altoFinal} viewBox=${`0 0 ${ancho} ${altoFinal}`}
        role="group" tabindex="0" aria-label=${titulo + '. Usa las flechas para recorrer las etapas.'}
        onPointerLeave=${() => setActivo(null)} onKeyDown=${(e) => teclas(e, (i) => alPulsar?.(pasos[i]))}>
        <title>${titulo}</title>${descripcion && html`<desc>${descripcion}</desc>`}
        ${pasos.map((p, i) => {
          const y = i * filaAlto;
          const w = Math.max(3, x(p.valor));
          const t = tasaPaso(i);
          const valorTexto = `${fmt(p.valor, formato)} (${formatoPorcentaje(primero ? p.valor / primero : 0)})`;
          return html`<g class=${claseSi('ui-graf__marca', activo === i && 'es-activa')} style=${`--i:${i}`}
            onPointerEnter=${() => setActivo(i)} onClick=${alPulsar ? () => alPulsar(p) : undefined}>
            <rect class="ui-graf__zona" x="0" y=${y} width=${ancho} height=${filaAlto} />
            <text class="ui-embudo__etiqueta" x="0" y=${y + 16}>${recortar(p.etiqueta, ancho - anchoTexto(valorTexto, 13) - 16, 13)}</text>
            <text class="ui-embudo__valor" x=${ancho} y=${y + 16} text-anchor="end">${valorTexto}</text>
            <rect class="ui-embudo__pista" x="0" y=${y + 26} width=${ancho} height="20" rx="4" />
            <rect class="ui-graf__barra es-horizontal ui-graf-c1" x="0" y=${y + 26} width=${w} height="20" rx="4" />
            ${t != null && html`<text class=${claseSi('ui-embudo__tasa', w + 170 > ancho && 'es-dentro')} x=${w + 170 > ancho ? w - 8 : w + 8} y=${y + 40}
              text-anchor=${w + 170 > ancho ? 'end' : 'start'}>${formatoPorcentaje(t)} de la etapa anterior</text>`}
          </g>`;
        })}
      </svg>`;
    }}
  </${MarcoGrafico}>`;
}
