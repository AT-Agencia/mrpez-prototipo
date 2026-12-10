// @ts-check
// Casilla, interruptor y control segmentado (PV-04).
import { html } from '../../app/html.js';
import { useEffect, useRef } from 'preact/hooks';
import { claseSi, usarId } from '../util.js';
import { Icono } from '../iconos.js';

/**
 * @param {{etiqueta: any, marcado?: boolean, alCambiar?: (v: boolean) => void, descripcion?: any, deshabilitado?: boolean,
 *   indeterminado?: boolean, etiquetaOculta?: boolean, id?: string}} props
 */
export function Casilla({ etiqueta, marcado, alCambiar, descripcion, deshabilitado, indeterminado, etiquetaOculta, id }) {
  const propio = usarId('casilla');
  const cid = id || propio;
  const ref = useRef(/** @type {HTMLInputElement|null} */ (null));
  useEffect(() => { if (ref.current) ref.current.indeterminate = !!indeterminado; }, [indeterminado]);
  return html`<label class=${claseSi('ui-casilla', deshabilitado && 'es-deshabilitado')} for=${cid}>
    <input ref=${ref} id=${cid} type="checkbox" class="ui-casilla__nativa" checked=${!!marcado} disabled=${deshabilitado}
      aria-describedby=${descripcion ? cid + '-desc' : undefined}
      onChange=${(e) => alCambiar?.(e.currentTarget.checked)} />
    <span class=${claseSi('ui-casilla__caja', marcado && 'esta-marcada', indeterminado && 'esta-indeterminada')} aria-hidden="true">
      ${indeterminado ? html`<${Icono} nombre="minus" tamano=${16} />` : marcado && html`<${Icono} nombre="check" tamano=${16} />`}
    </span>
    <span class=${claseSi('ui-casilla__textos', etiquetaOculta && 'sr-only')}>
      <span class="ui-casilla__etiqueta">${etiqueta}</span>
      ${descripcion && html`<span class="ui-casilla__descripcion" id=${cid + '-desc'}>${descripcion}</span>`}
    </span>
  </label>`;
}

/**
 * @param {{etiqueta: any, activo?: boolean, alCambiar?: (v: boolean) => void, descripcion?: any, deshabilitado?: boolean, id?: string}} props
 */
export function Interruptor({ etiqueta, activo, alCambiar, descripcion, deshabilitado, id }) {
  const propio = usarId('interruptor');
  const cid = id || propio;
  return html`<div class=${claseSi('ui-interruptor', deshabilitado && 'es-deshabilitado')}>
    <span class="ui-interruptor__textos">
      <label class="ui-interruptor__etiqueta" for=${cid}>${etiqueta}</label>
      ${descripcion && html`<span class="ui-interruptor__descripcion" id=${cid + '-desc'}>${descripcion}</span>`}
    </span>
    <button id=${cid} type="button" role="switch" class=${claseSi('ui-interruptor__control', activo && 'esta-activo')}
      aria-checked=${activo ? 'true' : 'false'} aria-describedby=${descripcion ? cid + '-desc' : undefined}
      disabled=${deshabilitado} onClick=${() => alCambiar?.(!activo)}>
      <span class="ui-interruptor__perilla" aria-hidden="true"></span>
    </button>
  </div>`;
}

/**
 * @param {{etiqueta: string, opciones: {valor: any, etiqueta: string, icono?: string}[], valor: any,
 *   alCambiar?: (v: any) => void, tamano?: 'sm'|'md', deshabilitado?: boolean}} props
 */
export function Segmentado({ etiqueta, opciones = [], valor, alCambiar, tamano = 'md', deshabilitado }) {
  const grupo = useRef(/** @type {HTMLDivElement|null} */ (null));
  const indice = Math.max(0, opciones.findIndex((o) => o.valor === valor));
  const mover = (e) => {
    const paso = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!paso) return;
    e.preventDefault();
    const nuevo = (indice + paso + opciones.length) % opciones.length;
    alCambiar?.(opciones[nuevo].valor);
    requestAnimationFrame(() => /** @type {HTMLElement|undefined} */ (grupo.current?.querySelectorAll('[role="radio"]')[nuevo])?.focus());
  };
  return html`<div ref=${grupo} class=${claseSi('ui-segmentado', `ui-segmentado--${tamano}`)} role="radiogroup" aria-label=${etiqueta}
    style=${`--ui-seg-n:${opciones.length};--ui-seg-i:${indice}`} onKeyDown=${mover}>
    <span class="ui-segmentado__marca" aria-hidden="true"></span>
    ${opciones.map((o) => {
      const sel = o.valor === valor;
      return html`<button type="button" role="radio" aria-checked=${sel ? 'true' : 'false'} tabindex=${sel ? 0 : -1}
        class=${claseSi('ui-segmentado__opcion', sel && 'esta-elegida')} disabled=${deshabilitado} onClick=${() => alCambiar?.(o.valor)}>
        ${o.icono && html`<${Icono} nombre=${o.icono} tamano=${16} />`}${o.etiqueta}
      </button>`;
    })}
  </div>`;
}
