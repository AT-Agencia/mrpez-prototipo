// @ts-check
// Línea de tiempo del cliente (PV-04): agrupada por día, con filtro por tipo y origen visible
// (persona, automática o importado).
import { html } from '../../app/html.js';
import { claseSi, formatoFecha, formatoHora, hrefDe } from '../util.js';
import { Icono } from '../iconos.js';
import { Esqueleto } from '../componentes/estados.js';

/** Tipos conocidos → icono y nombre del filtro. Los desconocidos usan un punto. */
export const TIPOS_LINEA = {
  compra: { icono: 'shopping-bag', nombre: 'Compras' },
  mensaje: { icono: 'message-square', nombre: 'Mensajes' },
  visita: { icono: 'wrench', nombre: 'Visitas' },
  reporte: { icono: 'clipboard-check', nombre: 'Reportes' },
  bono: { icono: 'ticket-percent', nombre: 'Bonos' },
  etapa: { icono: 'git-branch', nombre: 'Seguimientos' },
  seguimiento: { icono: 'git-branch', nombre: 'Seguimientos' },
  nota: { icono: 'pencil', nombre: 'Notas' },
  llamada: { icono: 'phone', nombre: 'Llamadas' },
  consentimiento: { icono: 'shield-check', nombre: 'Consentimiento' },
};

const ORIGEN = { automatica: { texto: 'Automático', icono: 'bot' }, importado: { texto: 'Importado', icono: 'download' } };

/**
 * @param {{elementos: {instante: string, tipo: string, titulo: any, detalle?: any, origen: 'persona'|'automatica'|'importado', enlace?: string}[],
 *   filtros?: string[], alFiltrar?: (filtros: string[]) => void, cargando?: boolean, vacio?: any}} props
 */
export function LineaDeTiempo({ elementos = [], filtros, alFiltrar, cargando, vacio }) {
  if (cargando) return html`<${Esqueleto} forma="lista" filas=${4} />`;
  const tipos = [...new Set(elementos.map((e) => e.tipo))];
  const activos = filtros?.length ? filtros : null;
  const visibles = activos ? elementos.filter((e) => activos.includes(e.tipo)) : elementos;
  const ordenados = [...visibles].sort((a, b) => (a.instante < b.instante ? 1 : -1));
  const dias = [];
  for (const e of ordenados) {
    const dia = String(e.instante).slice(0, 10);
    if (!dias.length || dias[dias.length - 1].dia !== dia) dias.push({ dia, items: [] });
    dias[dias.length - 1].items.push(e);
  }
  const alternar = (t) => {
    if (!alFiltrar) return;
    const base = activos || [];
    alFiltrar(base.includes(t) ? base.filter((x) => x !== t) : [...base, t]);
  };
  return html`<div class="ui-linea">
    ${alFiltrar && tipos.length > 1 && html`<div class="ui-linea__filtros" role="group" aria-label="Filtrar por tipo">
      <button type="button" class=${claseSi('ui-linea__filtro', !activos && 'es-activo')} aria-pressed=${!activos ? 'true' : 'false'} onClick=${() => alFiltrar([])}>Todo</button>
      ${tipos.map((t) => html`<button type="button" class=${claseSi('ui-linea__filtro', activos?.includes(t) && 'es-activo')}
        aria-pressed=${activos?.includes(t) ? 'true' : 'false'} onClick=${() => alternar(t)}>
        <${Icono} nombre=${TIPOS_LINEA[t]?.icono || 'circle-dot'} tamano=${16} />${TIPOS_LINEA[t]?.nombre || t}
      </button>`)}
    </div>`}
    ${!ordenados.length
      ? (vacio || html`<p class="ui-linea__vacio">No hay actividad de este tipo.</p>`)
      : html`<ol class="ui-linea__dias">
        ${dias.map((d) => html`<li class="ui-linea__dia">
          <h3 class="ui-linea__fecha"><time datetime=${d.dia}>${formatoFecha(d.dia, 'larga')}</time></h3>
          <ol class="ui-linea__items">
            ${d.items.map((e) => {
              const o = ORIGEN[e.origen];
              const titulo = e.enlace ? html`<a href=${hrefDe(e.enlace)}>${e.titulo}</a>` : e.titulo;
              return html`<li class=${claseSi('ui-linea__item', `ui-linea__item--${e.origen}`)}>
                <span class="ui-linea__marca" aria-hidden="true"><${Icono} nombre=${TIPOS_LINEA[e.tipo]?.icono || 'circle-dot'} tamano=${16} /></span>
                <div class="ui-linea__contenido">
                  <p class="ui-linea__titulo">${titulo}</p>
                  ${e.detalle && html`<p class="ui-linea__detalle">${e.detalle}</p>`}
                  <p class="ui-linea__meta">
                    <time datetime=${e.instante}>${formatoHora(e.instante)}</time>
                    ${o && html`<span class="ui-linea__origen"><${Icono} nombre=${o.icono} tamano=${16} />${o.texto}</span>`}
                  </p>
                </div>
              </li>`;
            })}
          </ol>
        </li>`)}
      </ol>`}
  </div>`;
}
