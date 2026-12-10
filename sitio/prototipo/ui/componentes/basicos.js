// @ts-check
// Avatar, chip de estado, información emergente y menú (PV-04).
import { html } from '../../app/html.js';
import { cloneElement } from 'preact';
import { useRef, useState, useEffect } from 'preact/hooks';
import { claseSi, iniciales, usarId } from '../util.js';
import { Icono } from '../iconos.js';
import { Flotante } from './flotante.js';

/**
 * @param {{nombre: string, tamano?: 24|32|40|56, imagen?: string, tono?: 'laguna'|'coral'|'neutro'}} props
 */
export function Avatar({ nombre, tamano = 32, imagen, tono = 'neutro' }) {
  return html`<span class=${claseSi('ui-avatar', `ui-avatar--${tono}`, `ui-avatar--${tamano}`)} title=${nombre} role="img" aria-label=${nombre}>
    ${imagen ? html`<img src=${imagen} alt="" width=${tamano} height=${tamano} />` : html`<span aria-hidden="true">${iniciales(nombre)}</span>`}
  </span>`;
}

/**
 * Estado con texto y signo (nunca solo color).
 * @param {{tono?: 'neutro'|'info'|'exito'|'aviso'|'peligro', icono?: string, children?: any, clase?: string}} props
 */
export function Chip({ tono = 'neutro', icono, children, clase }) {
  return html`<span class=${claseSi('ui-chip', `ui-chip--${tono}`, clase)}>
    ${icono ? html`<${Icono} nombre=${icono} tamano=${16} />` : html`<span class="ui-chip__punto" aria-hidden="true"></span>`}
    <span>${children}</span>
  </span>`;
}

/**
 * Información emergente al pasar o enfocar. El texto queda enlazado con `aria-describedby`.
 * @param {{texto: any, lado?: 'arriba'|'abajo'|'izquierda'|'derecha', children: any}} props
 */
export function Emergente({ texto, lado = 'arriba', children }) {
  const id = usarId('emergente');
  const ancla = useRef(/** @type {HTMLSpanElement|null} */ (null));
  const [visible, setVisible] = useState(false);
  const temporizador = useRef(/** @type {any} */ (null));
  const mostrar = () => { clearTimeout(temporizador.current); temporizador.current = setTimeout(() => setVisible(true), 250); };
  const ocultar = () => { clearTimeout(temporizador.current); setVisible(false); };
  useEffect(() => () => clearTimeout(temporizador.current), []);
  return html`<span ref=${ancla} class="ui-emergente-ancla" aria-describedby=${id}
    onPointerEnter=${mostrar} onPointerLeave=${ocultar} onFocusIn=${() => setVisible(true)} onFocusOut=${ocultar}>
    ${children}
    <span id=${id} class="sr-only">${texto}</span>
    <${Flotante} ancla=${ancla} abierto=${visible} alCerrar=${ocultar} lado=${lado} alinear="centro" clase="ui-emergente" aria-hidden="true" cerrarFuera=${false}>
      ${texto}
    </${Flotante}>
  </span>`;
}

/**
 * Menú de acciones con navegación por flechas.
 * @param {{etiqueta: string, disparador: any, elementos: {etiqueta: string, icono?: string, alPulsar: () => void,
 *   peligro?: boolean, deshabilitado?: boolean}[], alinear?: 'inicio'|'fin'}} props
 */
export function Menu({ etiqueta, disparador, elementos = [], alinear = 'fin' }) {
  const id = usarId('menu');
  const ancla = useRef(/** @type {HTMLSpanElement|null} */ (null));
  const caja = useRef(/** @type {HTMLDivElement|null} */ (null));
  const [abierto, setAbierto] = useState(false);
  const botonDe = () => /** @type {HTMLElement|null} */ (ancla.current?.querySelector('button, a, [tabindex]'));
  const elementosDom = () => /** @type {HTMLElement[]} */ ([...(caja.current?.querySelectorAll('[role="menuitem"]:not([disabled])') || [])]);

  useEffect(() => {
    if (abierto) requestAnimationFrame(() => elementosDom()[0]?.focus());
  }, [abierto]);

  const cerrar = (devolver = true) => { setAbierto(false); if (devolver) botonDe()?.focus(); };
  const teclas = (e) => {
    const lista = elementosDom();
    const i = lista.indexOf(/** @type {HTMLElement} */ (document.activeElement));
    if (e.key === 'ArrowDown') { e.preventDefault(); lista[(i + 1) % lista.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); lista[(i - 1 + lista.length) % lista.length]?.focus(); }
    else if (e.key === 'Home') { e.preventDefault(); lista[0]?.focus(); }
    else if (e.key === 'End') { e.preventDefault(); lista[lista.length - 1]?.focus(); }
    else if (e.key === 'Tab') cerrar(false);
  };
  const disparo = cloneElement(disparador, {
    'aria-haspopup': 'menu', 'aria-expanded': abierto ? 'true' : 'false', 'aria-controls': id,
    ...(typeof disparador.type === 'function' ? { alPulsar: () => setAbierto((a) => !a) } : { onClick: () => setAbierto((a) => !a) }),
  });
  return html`<span ref=${ancla} class="ui-menu-ancla">
    ${disparo}
    <${Flotante} ancla=${ancla} abierto=${abierto} alCerrar=${() => cerrar(true)} alinear=${alinear} clase="ui-menu">
      <div ref=${caja} id=${id} role="menu" aria-label=${etiqueta} onKeyDown=${teclas}>
        ${elementos.map((el) => html`<button type="button" role="menuitem" tabindex="-1" disabled=${el.deshabilitado}
          class=${claseSi('ui-menu__elemento', el.peligro && 'es-peligro')}
          onClick=${() => { cerrar(true); el.alPulsar?.(); }}>
          ${el.icono ? html`<${Icono} nombre=${el.icono} tamano=${16} />` : html`<span class="ui-menu__hueco"></span>`}
          <span>${el.etiqueta}</span>
        </button>`)}
      </div>
    </${Flotante}>
  </span>`;
}
