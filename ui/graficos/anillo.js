// @ts-check
// Anillo (PV-04): solo para ocupación y tasas (una fracción 0..1) o composición de hasta cuatro partes.
import { html } from '../../app/html.js';
import { trazoArco } from './escalas.js';
import { MarcoGrafico, usarActivo, fmt } from './base.js';
import { claseSi, formatoPorcentaje } from '../util.js';

/**
 * @param {{titulo: string, descripcion?: string, formato?: 'pesos'|'numero'|'porcentaje', alto?: number, cargando?: boolean,
 *   sinDatos?: string, verComoTabla?: boolean, alPulsar?: (dato: any) => void,
 *   partes?: {nombre: string, valor: number}[], valor?: number, etiqueta?: string}} props
 */
export function GraficoAnillo({ titulo, descripcion, formato = 'numero', alto = 180, cargando, sinDatos, verComoTabla = true, alPulsar, partes, valor, etiqueta , acciones, csv }) {
  const tasa = !partes && Number.isFinite(valor);
  const lista = tasa
    ? [{ nombre: etiqueta || 'Avance', valor: Math.max(0, Math.min(1, /** @type {number} */ (valor))) }, { nombre: 'Resto', valor: 1 - Math.max(0, Math.min(1, /** @type {number} */ (valor))) }]
    : (partes || []).slice(0, 4);
  const total = lista.reduce((t, p) => t + Math.max(0, p.valor || 0), 0);
  const { activo, setActivo, teclas } = usarActivo(tasa ? 1 : lista.length);
  const elegir = (i) => alPulsar?.(tasa ? { valor, etiqueta } : lista[i]);
  const tabla = tasa
    ? { columnas: ['Medida', 'Valor'], filas: [[etiqueta || 'Avance', formatoPorcentaje(/** @type {number} */ (valor))]] }
    : { columnas: ['Parte', 'Valor', 'Proporción'], filas: lista.map((p) => [p.nombre, fmt(p.valor, formato), formatoPorcentaje(total ? p.valor / total : 0)]) };
  const anuncio = activo != null && !tasa && lista[activo] ? `${lista[activo].nombre}: ${fmt(lista[activo].valor, formato)}, ${formatoPorcentaje(total ? lista[activo].valor / total : 0)}` : '';
  const vacio = tasa ? false : !total;

  return html`<${MarcoGrafico} acciones=${acciones} csv=${csv} titulo=${titulo} descripcion=${descripcion} cargando=${cargando} sinDatos=${sinDatos}
    vacio=${vacio} verComoTabla=${verComoTabla} tabla=${tabla} alto=${alto} anuncio=${anuncio} clase="ui-graf--anillo">
    ${(ancho) => {
      const d = Math.min(alto, 200, ancho);
      const r = d / 2;
      const grosor = Math.max(12, Math.round(d * 0.13));
      let a = 0;
      const arcos = lista.map((p, i) => {
        const frac = total ? Math.max(0, p.valor) / total : 0;
        const a0 = a;
        a += frac * Math.PI * 2;
        const hueco = lista.length > 1 && frac > 0 && frac < 1 ? 0.02 : 0;
        return { p, i, d: trazoArco(r, r, r - 2, r - 2 - grosor, a0 + hueco / 2, a - hueco / 2) };
      });
      const centro = tasa
        ? html`<span class="ui-anillo__cifra">${formatoPorcentaje(/** @type {number} */ (valor))}</span><span class="ui-anillo__pie">${etiqueta}</span>`
        : activo != null && lista[activo]
          ? html`<span class="ui-anillo__cifra">${formatoPorcentaje(total ? lista[activo].valor / total : 0)}</span><span class="ui-anillo__pie">${lista[activo].nombre}</span>`
          : html`<span class="ui-anillo__cifra">${fmt(total, formato, true)}</span><span class="ui-anillo__pie">Total</span>`;
      return html`<div class="ui-anillo">
        <div class="ui-anillo__dibujo" style=${`width:${d}px;height:${d}px`}>
          <svg class="ui-graf__svg" width=${d} height=${d} viewBox=${`0 0 ${d} ${d}`} role="group" tabindex=${tasa ? undefined : 0}
            aria-label=${titulo + (tasa ? '' : '. Usa las flechas para recorrer las partes.')}
            onPointerLeave=${() => setActivo(null)} onKeyDown=${(e) => teclas(e, elegir)}>
            <title>${titulo}</title>${descripcion && html`<desc>${descripcion}</desc>`}
            <circle class="ui-anillo__pista" cx=${r} cy=${r} r=${r - 2 - grosor / 2} stroke-width=${grosor} />
            ${arcos.map(({ p, i, d: trazo }) => (tasa && i === 1 ? null : html`<path class=${claseSi('ui-anillo__arco', `ui-graf-c${tasa ? 1 : i + 1}`, activo === i && 'es-activa', activo != null && activo !== i && 'es-atenuada', alPulsar && 'es-pulsable')}
              d=${trazo} onPointerEnter=${() => setActivo(i)} onClick=${alPulsar ? () => elegir(i) : undefined}><title>${p.nombre}: ${fmt(p.valor, formato)}</title></path>`))}
          </svg>
          <div class="ui-anillo__centro" aria-hidden="true">${centro}</div>
        </div>
        ${!tasa && html`<ul class="ui-anillo__leyenda">
          ${lista.map((p, i) => html`<li class=${claseSi(activo === i && 'es-activa')} onPointerEnter=${() => setActivo(i)} onPointerLeave=${() => setActivo(null)}>
            <span class=${`ui-graf__muestra ui-graf-c${i + 1}`} aria-hidden="true"></span>
            <span class="ui-anillo__nombre">${p.nombre}</span>
            <strong>${fmt(p.valor, formato)}</strong>
            <span class="ui-anillo__porc">${formatoPorcentaje(total ? p.valor / total : 0)}</span>
          </li>`)}
        </ul>`}
      </div>`;
    }}
  </${MarcoGrafico}>`;
}
