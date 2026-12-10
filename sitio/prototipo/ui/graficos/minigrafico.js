// @ts-check
// Minigráfico (PV-04): tendencia sin ejes ni tabla; decorativo junto a un Indicador.
import { html } from '../../app/html.js';
import { escalaLineal, trazoLinea, trazoArea } from './escalas.js';

/** @param {{serie: number[], tono?: 'laguna'|'aviso', ancho?: number, alto?: number, etiqueta?: string}} props */
export function Minigrafico({ serie = [], tono = 'laguna', ancho = 96, alto = 32, etiqueta }) {
  const valores = serie.filter(Number.isFinite);
  if (valores.length < 2) return null;
  const min = Math.min(...valores);
  const max = Math.max(...valores);
  const x = escalaLineal([0, serie.length - 1], [2, ancho - 4]);
  const y = escalaLineal([min, max === min ? min + 1 : max], [alto - 4, 4]);
  const puntos = serie.map((v, i) => ({ x: x(i), y: Number.isFinite(v) ? y(v) : null }));
  const ultimo = puntos[puntos.length - 1];
  return html`<svg class=${'ui-mini ui-mini--' + tono} width=${ancho} height=${alto} viewBox=${`0 0 ${ancho} ${alto}`}
    aria-hidden=${etiqueta ? undefined : 'true'} role=${etiqueta ? 'img' : undefined} aria-label=${etiqueta} focusable="false">
    <path class="ui-mini__area" d=${trazoArea(puntos, alto)} />
    <path class="ui-mini__linea" d=${trazoLinea(puntos)} pathLength="1" />
    ${ultimo.y != null && html`<circle class="ui-mini__punto" cx=${ultimo.x} cy=${ultimo.y} r="2.5" />`}
  </svg>`;
}
