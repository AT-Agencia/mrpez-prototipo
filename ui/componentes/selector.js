// @ts-check
// Selector (PV-04): lista desplegable accesible (combobox + listbox), con búsqueda y selección múltiple.
import { html } from '../../app/html.js';
import { useRef, useState, useEffect } from 'preact/hooks';
import { claseSi, usarId } from '../util.js';
import { Icono } from '../iconos.js';
import { EnvoltorioCampo } from './campo.js';
import { Flotante } from './flotante.js';

const normalizar = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * @param {{etiqueta: any, opciones: {valor: any, etiqueta: string, descripcion?: string}[], valor: any,
 *   alCambiar?: (v: any) => void, buscable?: boolean, multiple?: boolean, ayuda?: any, error?: any,
 *   deshabilitado?: boolean, marcador?: string, requerido?: boolean, etiquetaOculta?: boolean, id?: string, clase?: string}} props
 */
export function Selector({ etiqueta, opciones = [], valor, alCambiar, buscable, multiple, ayuda, error, deshabilitado, marcador = 'Elige una opción', requerido, etiquetaOculta, id, clase }) {
  const propio = usarId('selector');
  const cid = id || propio;
  const ancla = useRef(/** @type {HTMLButtonElement|null} */ (null));
  const busqueda = useRef(/** @type {HTMLInputElement|null} */ (null));
  const lista = useRef(/** @type {HTMLUListElement|null} */ (null));
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState('');
  const [activo, setActivo] = useState(0);
  const elegidos = multiple ? (Array.isArray(valor) ? valor : []) : [valor];
  const visibles = buscable && texto ? opciones.filter((o) => normalizar(o.etiqueta + ' ' + (o.descripcion || '')).includes(normalizar(texto))) : opciones;

  const resumen = multiple
    ? (elegidos.length === 0 ? '' : elegidos.length === 1 ? opciones.find((o) => o.valor === elegidos[0])?.etiqueta : `${elegidos.length} seleccionadas`)
    : opciones.find((o) => o.valor === valor)?.etiqueta;

  useEffect(() => {
    if (!abierto) return;
    setTexto('');
    const i = Math.max(0, opciones.findIndex((o) => elegidos.includes(o.valor)));
    setActivo(i);
    requestAnimationFrame(() => (buscable ? busqueda.current : lista.current)?.focus());
  }, [abierto]);

  useEffect(() => {
    lista.current?.querySelector(`[data-indice="${activo}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [activo, abierto]);

  const elegir = (o) => {
    if (multiple) {
      const nuevo = elegidos.includes(o.valor) ? elegidos.filter((v) => v !== o.valor) : [...elegidos, o.valor];
      alCambiar?.(nuevo);
    } else {
      alCambiar?.(o.valor);
      setAbierto(false);
      ancla.current?.focus();
    }
  };

  const teclas = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActivo((i) => Math.min(visibles.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActivo((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Home') { e.preventDefault(); setActivo(0); }
    else if (e.key === 'End') { e.preventDefault(); setActivo(visibles.length - 1); }
    else if (e.key === 'Enter' || (e.key === ' ' && !buscable)) { e.preventDefault(); if (visibles[activo]) elegir(visibles[activo]); }
    else if (e.key === 'Tab') setAbierto(false);
  };

  const idLista = cid + '-lista';
  const idActivo = visibles[activo] ? `${cid}-op-${activo}` : undefined;
  return html`<${EnvoltorioCampo} id=${cid} etiqueta=${etiqueta} ayuda=${ayuda} error=${error} requerido=${requerido} etiquetaOculta=${etiquetaOculta} clase=${clase}>
    <button ref=${ancla} id=${cid} type="button" class=${claseSi('ui-entrada', 'ui-selector', abierto && 'esta-abierto', !resumen && 'sin-valor')}
      role="combobox" aria-haspopup="listbox" aria-expanded=${abierto ? 'true' : 'false'} aria-controls=${idLista}
      aria-invalid=${error ? 'true' : undefined} aria-describedby=${error ? cid + '-error' : ayuda ? cid + '-ayuda' : undefined}
      disabled=${deshabilitado}
      onClick=${() => setAbierto((a) => !a)}
      onKeyDown=${(e) => { if (!abierto && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); setAbierto(true); } }}>
      <span class="ui-selector__valor">${resumen || marcador}</span>
      <${Icono} nombre="chevrons-up-down" tamano=${16} clase="ui-selector__flecha" />
    </button>
    <${Flotante} ancla=${ancla} abierto=${abierto} alCerrar=${() => setAbierto(false)} anchoAncla clase="ui-selector__capa">
      ${buscable && html`<div class="ui-selector__buscar">
        <${Icono} nombre="search" tamano=${16} />
        <input ref=${busqueda} type="text" class="ui-selector__entrada" placeholder="Buscar" value=${texto}
          role="combobox" aria-expanded="true" aria-controls=${idLista} aria-activedescendant=${idActivo} aria-label=${'Buscar en ' + (typeof etiqueta === 'string' ? etiqueta : 'opciones')}
          onInput=${(e) => { setTexto(e.currentTarget.value); setActivo(0); }} onKeyDown=${teclas} />
      </div>`}
      <ul ref=${lista} id=${idLista} role="listbox" class="ui-selector__lista" tabindex=${buscable ? -1 : 0}
        aria-multiselectable=${multiple ? 'true' : undefined} aria-activedescendant=${buscable ? undefined : idActivo}
        aria-label=${typeof etiqueta === 'string' ? etiqueta : undefined} onKeyDown=${buscable ? undefined : teclas}>
        ${visibles.length === 0 && html`<li class="ui-selector__vacio" role="presentation">Sin coincidencias para «${texto}»</li>`}
        ${visibles.map((o, i) => {
          const marcado = elegidos.includes(o.valor);
          return html`<li id=${`${cid}-op-${i}`} data-indice=${i} role="option" aria-selected=${marcado ? 'true' : 'false'}
            class=${claseSi('ui-selector__opcion', i === activo && 'es-activa', marcado && 'es-elegida')}
            onPointerMove=${() => setActivo(i)} onClick=${() => elegir(o)}>
            ${multiple && html`<span class=${claseSi('ui-casilla__caja', marcado && 'esta-marcada')} aria-hidden="true">${marcado && html`<${Icono} nombre="check" tamano=${16} />`}</span>`}
            <span class="ui-selector__texto"><span>${o.etiqueta}</span>${o.descripcion && html`<small>${o.descripcion}</small>`}</span>
            ${!multiple && marcado && html`<${Icono} nombre="check" tamano=${16} clase="ui-selector__marca" />`}
          </li>`;
        })}
      </ul>
    </${Flotante}>
  </${EnvoltorioCampo}>`;
}
