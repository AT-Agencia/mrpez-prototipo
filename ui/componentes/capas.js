// @ts-check
// Capas (PV-04): panel lateral de detalle (hoja deslizante en móvil), diálogo de confirmación, confirmar(),
// contenedor de toasts y notificar().
import { html } from '../../app/html.js';
import { createPortal, render } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { claseSi, usarId, usarMovil, usarPresencia, atraparFoco, enfocables, hrefDe } from '../util.js';
import { Icono } from '../iconos.js';
import { Boton } from './boton.js';

/** Devuelve el foco al elemento que abrió la capa cuando se cierra. @param {boolean} abierto */
function usarRetornoFoco(abierto) {
  const previo = useRef(/** @type {HTMLElement|null} */ (null));
  useLayoutEffect(() => {
    if (abierto) previo.current = /** @type {HTMLElement|null} */ (document.activeElement);
    else if (previo.current) { const el = previo.current; previo.current = null; requestAnimationFrame(() => el.isConnected && el.focus()); }
  }, [abierto]);
  useEffect(() => () => { const el = previo.current; if (el?.isConnected) requestAnimationFrame(() => el.focus()); }, []);
}

/**
 * Panel lateral de detalle (escritorio, no bloquea la lista) u hoja deslizante (móvil, anclajes 50 % y 92 %).
 * @param {{abierto: boolean, titulo: any, alCerrar: () => void, enlaceCompleto?: string, ancho?: number, children?: any,
 *   pie?: any, subtitulo?: any}} props
 */
export function Panel({ abierto, titulo, alCerrar, enlaceCompleto, ancho = 440, children, pie, subtitulo }) {
  const movil = usarMovil();
  const { montado, estado } = usarPresencia(abierto, 4);
  const caja = useRef(/** @type {HTMLDivElement|null} */ (null));
  const idTitulo = usarId('panel');
  const [alto, setAlto] = useState(/** @type {'medio'|'alto'} */ ('medio'));
  const arrastre = useRef(/** @type {{y:number, t:number}|null} */ (null));
  usarRetornoFoco(abierto);

  // Efecto de diseño: la tecla Escape debe funcionar desde el primer pintado del panel. Con
  // useEffect el oyente esperaba al siguiente cuadro y un Escape inmediato se perdía.
  useLayoutEffect(() => {
    if (!abierto) return undefined;
    setAlto('medio');
    requestAnimationFrame(() => (caja.current?.querySelector('[data-autofoco]') || caja.current)?.focus());
    const tecla = (e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); alCerrar(); } };
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [abierto]);

  if (!montado) return null;
  const empezar = (e) => { arrastre.current = { y: e.clientY, t: Date.now() }; e.currentTarget.setPointerCapture?.(e.pointerId); };
  const terminar = (e) => {
    const a = arrastre.current;
    arrastre.current = null;
    if (!a) return;
    const dy = e.clientY - a.y;
    if (Math.abs(dy) < 8) { setAlto((h) => (h === 'medio' ? 'alto' : 'medio')); return; }
    if (dy < -40) setAlto('alto');
    else if (dy > 40) { if (alto === 'alto') setAlto('medio'); else alCerrar(); }
  };
  const contenido = html`<div ref=${caja} class=${claseSi('ui-panel', movil ? 'ui-panel--hoja' : 'ui-panel--lateral', movil && `ui-panel--${alto}`)}
    role="dialog" aria-modal=${movil ? 'true' : 'false'} aria-labelledby=${idTitulo} tabindex="-1" data-estado=${estado}
    style=${movil ? undefined : `--ui-panel-ancho:${ancho}px`}
    onKeyDown=${movil ? (e) => atraparFoco(e, caja.current) : undefined}>
    ${movil && html`<button type="button" class="ui-panel__asa" aria-label=${alto === 'medio' ? 'Expandir panel' : 'Reducir panel'}
      onPointerDown=${empezar} onPointerUp=${terminar}><span aria-hidden="true"></span></button>`}
    <header class="ui-panel__cabecera">
      <div class="ui-panel__titulos">
        <h2 id=${idTitulo} class="ui-panel__titulo">${titulo}</h2>
        ${subtitulo && html`<p class="ui-panel__subtitulo">${subtitulo}</p>`}
      </div>
      ${enlaceCompleto && html`<${Boton} variante="discreto" tamano="sm" soloIcono icono="external-link" etiqueta="Abrir completo" href=${hrefDe(enlaceCompleto)} />`}
      <${Boton} variante="discreto" tamano="sm" soloIcono icono="x" etiqueta="Cerrar" alPulsar=${alCerrar} />
    </header>
    <div class="ui-panel__cuerpo">${children}</div>
    ${pie && html`<footer class="ui-panel__pie">${pie}</footer>`}
  </div>`;
  return createPortal(html`${movil && html`<div class="ui-velo" data-estado=${estado} onClick=${alCerrar}></div>`}${contenido}`, document.body);
}

/**
 * Diálogo modal de confirmación (foco atrapado, Esc cierra, foco de vuelta al disparador).
 * @param {{abierto: boolean, titulo: any, descripcion?: any, alCerrar: () => void,
 *   acciones?: {etiqueta: string, variante?: 'principal'|'secundario'|'discreto'|'peligro', alPulsar: () => void, cargando?: boolean}[],
 *   destructivo?: boolean, children?: any}} props
 */
export function Dialogo({ abierto, titulo, descripcion, alCerrar, acciones = [], destructivo, children }) {
  const { montado, estado } = usarPresencia(abierto, 4);
  const caja = useRef(/** @type {HTMLDivElement|null} */ (null));
  const idT = usarId('dialogo');
  usarRetornoFoco(abierto);
  useLayoutEffect(() => {
    if (!abierto) return undefined;
    requestAnimationFrame(() => {
      const raiz = caja.current;
      if (!raiz) return;
      // En destructivos el foco empieza en la acción segura (la primera); si no, en la principal.
      const botones = enfocables(raiz).filter((e) => e.closest('.ui-dialogo__acciones'));
      (destructivo ? botones[0] : botones[botones.length - 1] || raiz)?.focus();
    });
    const tecla = (e) => { if (e.key === 'Escape') { e.preventDefault(); alCerrar(); } };
    document.addEventListener('keydown', tecla);
    const previo = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', tecla); document.body.style.overflow = previo; };
  }, [abierto]);
  if (!montado) return null;
  return createPortal(html`<div class="ui-velo ui-velo--dialogo" data-estado=${estado} onClick=${alCerrar}></div>
    <div class="ui-dialogo-capa" data-estado=${estado}>
      <div ref=${caja} class=${claseSi('ui-dialogo', destructivo && 'ui-dialogo--destructivo')} role=${destructivo ? 'alertdialog' : 'dialog'}
        aria-modal="true" aria-labelledby=${idT} aria-describedby=${descripcion ? idT + '-d' : undefined} tabindex="-1"
        onKeyDown=${(e) => atraparFoco(e, caja.current)}>
        <div class="ui-dialogo__cabecera">
          ${destructivo && html`<span class="ui-dialogo__icono"><${Icono} nombre="triangle-alert" tamano=${20} /></span>`}
          <div>
            <h2 id=${idT} class="ui-dialogo__titulo">${titulo}</h2>
            ${descripcion && html`<p id=${idT + '-d'} class="ui-dialogo__descripcion">${descripcion}</p>`}
          </div>
        </div>
        ${children && html`<div class="ui-dialogo__cuerpo">${children}</div>`}
        <div class="ui-dialogo__acciones">
          ${acciones.map((a) => html`<${Boton} variante=${a.variante || 'secundario'} cargando=${a.cargando} alPulsar=${a.alPulsar}>${a.etiqueta}</${Boton}>`)}
        </div>
      </div>
    </div>`, document.body);
}

/**
 * Pide confirmación con un diálogo. Resuelve `true` si se confirma.
 * @param {{titulo: string, descripcion?: string, confirmar: string, cancelar?: string, destructivo?: boolean}} op
 * @returns {Promise<boolean>}
 */
export function confirmar({ titulo, descripcion, confirmar: textoConfirmar, cancelar = 'Cancelar', destructivo }) {
  return new Promise((resolver) => {
    const host = document.createElement('div');
    document.body.append(host);
    let resuelto = false;
    const terminar = (v) => {
      if (resuelto) return;
      resuelto = true;
      resolver(v);
      pintar(false);
      setTimeout(() => { render(null, host); host.remove(); }, 400);
    };
    const pintar = (abierto) => render(html`<${Dialogo} abierto=${abierto} titulo=${titulo} descripcion=${descripcion} destructivo=${destructivo}
      alCerrar=${() => terminar(false)}
      acciones=${[
        { etiqueta: cancelar, variante: 'secundario', alPulsar: () => terminar(false) },
        { etiqueta: textoConfirmar, variante: destructivo ? 'peligro' : 'principal', alPulsar: () => terminar(true) },
      ]} />`, host);
    pintar(true);
  });
}

// ── Toasts ────────────────────────────────────────────────────────────────
/** @typedef {{id: number, tono: 'exito'|'info'|'error', texto: string, accion?: {etiqueta: string, alPulsar: () => void}, deshacer?: () => void, saliendo?: boolean}} Toast */
const toasts = signal(/** @type {Toast[]} */ ([]));
let siguienteId = 1;
let montados = 0;
const temporizadores = new Map();

function quitar(id) {
  clearTimeout(temporizadores.get(id));
  temporizadores.delete(id);
  toasts.value = toasts.value.map((t) => (t.id === id ? { ...t, saliendo: true } : t));
  setTimeout(() => { toasts.value = toasts.value.filter((t) => t.id !== id); }, document.documentElement.classList.contains('sin-animaciones') ? 0 : 160);
}

/**
 * Muestra un aviso breve. Máximo tres visibles; se va a los 5 s salvo los errores.
 * @param {{tono?: 'exito'|'info'|'error', texto: string, accion?: {etiqueta: string, alPulsar: () => void}, deshacer?: () => void}} t
 * @returns {number} id
 */
export function notificar({ tono = 'info', texto, accion, deshacer }) {
  if (!montados && typeof document !== 'undefined') {
    const host = document.createElement('div');
    document.body.append(host);
    render(html`<${Toasts} />`, host);
  }
  const id = siguienteId++;
  const lista = [...toasts.value.filter((t) => !t.saliendo), { id, tono, texto, accion, deshacer }];
  while (lista.length > 3) { const viejo = lista.shift(); if (viejo) quitar(viejo.id); }
  toasts.value = [...toasts.value.filter((t) => t.saliendo && t.id !== id), ...lista];
  if (tono !== 'error') temporizadores.set(id, setTimeout(() => quitar(id), 5000));
  return id;
}

/** Contenedor único de toasts (lo monta el marco). Si hay otro montado, no pinta nada. */
export function Toasts() {
  const [propio] = useState(() => ++montados === 1);
  useEffect(() => () => { montados--; }, []);
  if (!propio) return null;
  const lista = toasts.value;
  const icono = { exito: 'circle-check', info: 'info', error: 'circle-x' };
  return html`<div class="ui-toasts" role="region" aria-label="Avisos">
    <div class="ui-toasts__vivo" aria-live="polite" aria-relevant="additions">
      ${lista.filter((t) => t.tono !== 'error').map((t) => html`<${ToastItem} key=${t.id} t=${t} icono=${icono[t.tono]} />`)}
    </div>
    <div class="ui-toasts__vivo" role="alert" aria-live="assertive">
      ${lista.filter((t) => t.tono === 'error').map((t) => html`<${ToastItem} key=${t.id} t=${t} icono=${icono.error} />`)}
    </div>
  </div>`;
}

/** @param {{t: Toast, icono: string}} p */
function ToastItem({ t, icono }) {
  return html`<div class=${claseSi('ui-toast', `ui-toast--${t.tono}`, t.saliendo && 'esta-saliendo')}>
    <${Icono} nombre=${icono} tamano=${20} clase="ui-toast__icono" />
    <p class="ui-toast__texto">${t.texto}</p>
    ${t.deshacer && html`<button type="button" class="ui-toast__accion" onClick=${() => { t.deshacer?.(); quitar(t.id); }}>Deshacer</button>`}
    ${t.accion && html`<button type="button" class="ui-toast__accion" onClick=${() => { t.accion?.alPulsar(); quitar(t.id); }}>${t.accion.etiqueta}</button>`}
    <button type="button" class="ui-toast__cerrar" aria-label="Cerrar aviso" onClick=${() => quitar(t.id)}><${Icono} nombre="x" tamano=${16} /></button>
  </div>`;
}
