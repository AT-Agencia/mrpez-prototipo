// @ts-check
// Capa flotante anclada a un elemento (menús, selector, emergentes) (PV-04).
// Se pinta con un portal y `position: fixed`, se recoloca al desplazar y se da la vuelta si no cabe
// debajo. Cierra con Esc o al pulsar fuera. El portal va a <body>, salvo que el ancla esté dentro de un
// <dialog> abierto: entonces va dentro de ese diálogo (un diálogo modal vive en la capa superior y deja
// inerte todo lo demás, así que un flotante en <body> quedaría debajo y sin respuesta).
import { html } from '../../app/html.js';
import { createPortal } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { claseSi, usarPresencia } from '../util.js';

/**
 * @param {{ancla: {current: HTMLElement|null}, abierto: boolean, alCerrar?: () => void, lado?: 'abajo'|'arriba'|'izquierda'|'derecha',
 *   alinear?: 'inicio'|'fin'|'centro', anchoAncla?: boolean, clase?: string, rol?: string, id?: string, children: any,
 *   cerrarFuera?: boolean, separacion?: number, [k: string]: any}} props
 */
export function Flotante({ ancla, abierto, alCerrar, lado = 'abajo', alinear = 'inicio', anchoAncla, clase, rol, id, children, cerrarFuera = true, separacion = 6, ...resto }) {
  const { montado, estado } = usarPresencia(abierto, 3);
  const caja = useRef(/** @type {HTMLDivElement|null} */ (null));
  const [pos, setPos] = useState(/** @type {{top:number, left:number, width?:number, lado:string}|null} */ (null));
  // El ancla ya está montada cuando el flotante se abre: se decide el anfitrión al pintar.
  const anfitrion = montado ? /** @type {HTMLElement|null} */ (ancla.current?.closest?.('dialog[open]') ?? null) : null;

  useLayoutEffect(() => {
    if (!montado) { setPos(null); return undefined; }
    const colocar = () => {
      const a = ancla.current?.getBoundingClientRect();
      const c = caja.current;
      if (!a || !c) return;
      const w = c.offsetWidth;
      const h = c.offsetHeight;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      let l = lado;
      if (l === 'abajo' && a.bottom + separacion + h > vh - 8 && a.top - separacion - h > 8) l = 'arriba';
      else if (l === 'arriba' && a.top - separacion - h < 8) l = 'abajo';
      if (l === 'derecha' && a.right + separacion + w > vw - 8) l = 'izquierda';
      else if (l === 'izquierda' && a.left - separacion - w < 8) l = 'derecha';
      let top; let left;
      if (l === 'abajo' || l === 'arriba') {
        top = l === 'abajo' ? a.bottom + separacion : a.top - separacion - h;
        const ancho = anchoAncla ? Math.max(a.width, w) : w;
        left = alinear === 'fin' ? a.right - ancho : alinear === 'centro' ? a.left + a.width / 2 - ancho / 2 : a.left;
      } else {
        left = l === 'derecha' ? a.right + separacion : a.left - separacion - w;
        top = a.top + a.height / 2 - h / 2;
      }
      left = Math.max(8, Math.min(left, vw - (anchoAncla ? Math.max(a.width, w) : w) - 8));
      top = Math.max(8, Math.min(top, vh - h - 8));
      // Dentro de un diálogo con transformación, `fixed` se mide desde el diálogo, no desde la ventana.
      const contenedor = c.parentElement;
      if (contenedor && contenedor !== document.body && getComputedStyle(contenedor).transform !== 'none') {
        const r = contenedor.getBoundingClientRect();
        top -= r.top + contenedor.clientTop;
        left -= r.left + contenedor.clientLeft;
      }
      setPos({ top, left, width: anchoAncla ? a.width : undefined, lado: l });
    };
    colocar();
    window.addEventListener('scroll', colocar, true);
    window.addEventListener('resize', colocar);
    return () => { window.removeEventListener('scroll', colocar, true); window.removeEventListener('resize', colocar); };
  }, [montado, anfitrion, lado, alinear]);

  useEffect(() => {
    if (!abierto || !alCerrar) return undefined;
    const tecla = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); alCerrar(); ancla.current?.focus?.(); } };
    const fuera = (e) => {
      if (!cerrarFuera) return;
      const t = /** @type {Node} */ (e.target);
      if (caja.current?.contains(t) || ancla.current?.contains(t)) return;
      alCerrar();
    };
    document.addEventListener('keydown', tecla, true);
    document.addEventListener('pointerdown', fuera, true);
    return () => { document.removeEventListener('keydown', tecla, true); document.removeEventListener('pointerdown', fuera, true); };
  }, [abierto, alCerrar]);

  if (!montado || typeof document === 'undefined') return null;
  const estilo = pos
    ? `top:${pos.top}px;left:${pos.left}px;${pos.width ? `min-width:${pos.width}px;` : ''}`
    : 'top:0;left:0;visibility:hidden;';
  return createPortal(html`<div ref=${caja} id=${id} role=${rol} class=${claseSi('ui-flotante', clase)}
    data-lado=${pos?.lado || lado} data-estado=${estado} style=${estilo} ...${resto}>${children}</div>`, anfitrion ?? document.body);
}
