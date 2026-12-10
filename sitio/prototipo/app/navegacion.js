// @ts-check
/**
 * Navegación del marco (PV-05): secciones visibles por rol, barra lateral colapsable,
 * navegación inferior móvil con «Más» y capas de diálogo/hoja reutilizables por el marco.
 *
 * Una sección se muestra si el rol puede ver alguna de sus rutas; su enlace lleva a la ruta
 * principal si está permitida y, si no, a la primera ruta permitida de la sección.
 */
import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { html } from './html.js';
import { SECCIONES, RUTAS } from './rutas.js';
import { enlace } from './enrutador.js';
import { alcance } from '../contratos/permisos.js';
import { rutaInicial } from '../nucleo/permisos.js';
import { Icono } from '../ui/index.js';

/** @typedef {import('../contratos/vistas.js').DefSeccion} DefSeccion */
/** @typedef {DefSeccion & {destino: string}} SeccionVisible */

const CLAVE_LATERAL = 'mrpez-v2/lateral-colapsada';
const leerPreferencia = () => { try { return localStorage.getItem(CLAVE_LATERAL) === '1'; } catch { return false; } };

/** Barra lateral contraída (64 px). Se alterna con `[` y se recuerda entre sesiones. */
export const lateralColapsada = signal(leerPreferencia());
export function alternarLateral() {
  lateralColapsada.value = !lateralColapsada.value;
  try { localStorage.setItem(CLAVE_LATERAL, lateralColapsada.value ? '1' : '0'); } catch { /* sin almacenamiento */ }
}

/** @param {string} consulta */
function usarMedia(consulta) {
  const [coincide, setCoincide] = useState(() => !!globalThis.matchMedia?.(consulta).matches);
  useEffect(() => {
    const mm = globalThis.matchMedia?.(consulta);
    if (!mm) return undefined;
    const f = () => setCoincide(mm.matches);
    f();
    mm.addEventListener('change', f);
    return () => mm.removeEventListener('change', f);
  }, [consulta]);
  return coincide;
}

/** Contraída por preferencia o por ancho de tableta (768–1023 px). */
export function usarColapsoEfectivo() {
  const tableta = usarMedia('(min-width: 768px) and (max-width: 1023px)');
  return lateralColapsada.value || tableta;
}

/** Hoja «Más» de la navegación inferior móvil. */
export const masAbierto = signal(false);

/** @param {string} patron */
function resolverRedireccion(patron) {
  const r = RUTAS.find((x) => x.patron === patron);
  return r?.redirigir ? r.redirigir : patron;
}

/**
 * Destino de una sección para un rol, o null si el rol no puede ver ninguna de sus rutas.
 * @param {DefSeccion} s @param {string|null|undefined} rol
 */
export function destinoSeccion(s, rol) {
  if (!rol) return null;
  const principal = resolverRedireccion(s.ruta);
  const ruta = RUTAS.find((r) => r.patron === principal);
  if (ruta && alcance(rol, ruta.permiso)) return principal;
  const otra = RUTAS.find((r) => r.seccion === s.id && !r.redirigir && !r.patron.includes(':') && alcance(rol, r.permiso));
  return otra ? otra.patron : null;
}

/**
 * Secciones visibles para un rol, en el orden de `SECCIONES`.
 * @param {string|null|undefined} rol
 * @returns {SeccionVisible[]}
 */
export function seccionesPara(rol) {
  const visibles = [];
  for (const s of SECCIONES) {
    const destino = destinoSeccion(s, rol);
    if (destino) visibles.push({ ...s, destino });
  }
  return visibles;
}

/** Ruta inicial de cada rol. */
export const inicioDe = (rol) => (rol ? rutaInicial(rol) : '/entrar');

/** Nombre corto en la navegación inferior. */
const nombreMovil = (s) => (s.id === 'servicios' ? 'Agenda' : s.titulo);

/**
 * Capa modal basada en <dialog>: foco atrapado, Esc cierra, el foco vuelve al disparador.
 * `clase` decide la forma (paleta, hoja, panel lateral).
 * Con `modal = false` no bloquea la página (panel de demostración): Esc sigue cerrando.
 * @param {{abierto: boolean, alCerrar: () => void, clase: string, etiqueta: string, modal?: boolean, children?: any}} props
 */
export function Capa({ abierto, alCerrar, clase, etiqueta, modal = true, children }) {
  const ref = useRef(/** @type {HTMLDialogElement|null} */ (null));
  const disparador = useRef(/** @type {HTMLElement|null} */ (null));
  useLayoutEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (abierto && !d.open) {
      disparador.current = /** @type {HTMLElement|null} */ (document.activeElement);
      if (modal) d.showModal(); else d.show();
    } else if (!abierto && d.open) {
      d.close();
    }
  }, [abierto]);
  useEffect(() => () => { if (ref.current?.open) ref.current.close(); }, []);
  const cerrar = () => {
    alCerrar();
    const previo = disparador.current;
    if (previo && document.contains(previo)) requestAnimationFrame(() => previo.focus());
  };
  return html`<dialog ref=${ref} class=${clase} aria-label=${etiqueta}
    onCancel=${(e) => { e.preventDefault(); cerrar(); }}
    onKeyDown=${(e) => { if (!modal && e.key === 'Escape') { e.preventDefault(); cerrar(); } }}
    onClick=${(e) => { if (e.target === ref.current) cerrar(); }}>
    ${abierto ? children : null}
  </dialog>`;
}

/**
 * Elemento de navegación lateral.
 * @param {{s: SeccionVisible, activa: boolean, indice: number}} props
 */
function ElementoLateral({ s, activa, indice }) {
  return html`<li style=${`--i:${indice}`}>
    <a class="marco-enlace" href=${enlace(s.destino)} aria-current=${activa ? 'page' : undefined} data-pista=${s.titulo}>
      <${Icono} nombre=${s.icono} />
      <span class="marco-enlace-texto">${s.titulo}</span>
    </a>
  </li>`;
}

/**
 * Barra lateral clara (248/64 px).
 * @param {{rol: string|null, seccion: string|null, pie?: any}} props
 */
export function BarraLateral({ rol, seccion, pie }) {
  const secciones = seccionesPara(rol);
  const colapsada = usarColapsoEfectivo();
  const principales = secciones.filter((s) => s.grupo === 'principal');
  const inferiores = secciones.filter((s) => s.grupo === 'inferior');
  return html`<aside class="marco-lateral" data-colapsada=${colapsada ? 'si' : 'no'}>
    <div class="marco-lateral-cabeza">
      <a class="marco-marca" href=${enlace(inicioDe(rol))} aria-label="MR. PEZ, ir al inicio">
        <img src="assets/marca/isotipo-favicon.png" alt="" width="28" height="28" />
        <span class="marco-marca-texto">MR. PEZ</span>
      </a>
    </div>
    <nav class="marco-nav" aria-label="Secciones">
      <ul class="marco-lista">
        ${principales.map((s, i) => html`<${ElementoLateral} key=${s.id} s=${s} activa=${s.id === seccion} indice=${i} />`)}
      </ul>
      ${inferiores.length > 0 && html`<ul class="marco-lista marco-lista--inferior">
        ${inferiores.map((s, i) => html`<${ElementoLateral} key=${s.id} s=${s} activa=${s.id === seccion} indice=${principales.length + i} />`)}
      </ul>`}
    </nav>
    <div class="marco-lateral-pie">
      ${pie}
      <button type="button" class="marco-colapsar" onClick=${alternarLateral}
        aria-label=${colapsada ? 'Expandir la barra lateral' : 'Contraer la barra lateral'} aria-expanded=${colapsada ? 'false' : 'true'}
        data-pista=${colapsada ? 'Expandir' : 'Contraer'}>
        <${Icono} nombre=${colapsada ? 'panel-left-open' : 'panel-left-close'} />
        <span class="marco-enlace-texto">Contraer</span>
      </button>
    </div>
  </aside>`;
}

/**
 * Navegación inferior móvil: hasta cuatro destinos marcados `movil` y «Más».
 * @param {{rol: string|null, seccion: string|null}} props
 */
export function NavegacionInferior({ rol, seccion }) {
  const secciones = seccionesPara(rol);
  const fijas = secciones.filter((s) => s.movil).slice(0, 4);
  const resto = secciones.filter((s) => !fijas.includes(s));
  const enMas = seccion !== null && resto.some((s) => s.id === seccion);
  return html`<nav class="marco-inferior" aria-label="Secciones" style=${`--columnas:${fijas.length + 1}`}>
    ${fijas.map((s) => html`<a key=${s.id} class="marco-inferior-enlace" href=${enlace(s.destino)} aria-current=${s.id === seccion ? 'page' : undefined}>
      <${Icono} nombre=${s.icono} />
      <span>${nombreMovil(s)}</span>
    </a>`)}
    <button type="button" class="marco-inferior-enlace" aria-haspopup="dialog" aria-expanded=${masAbierto.value ? 'true' : 'false'}
      aria-current=${enMas ? 'page' : undefined} onClick=${() => { masAbierto.value = true; }}>
      <${Icono} nombre="ellipsis" />
      <span>Más</span>
    </button>
  </nav>`;
}

/**
 * Hoja «Más» (móvil): el resto de secciones, la persona activa y el acceso a la demostración.
 * @param {{rol: string|null, seccion: string|null, persona?: any, pie?: any}} props
 */
export function HojaMas({ rol, seccion, persona, pie }) {
  const secciones = seccionesPara(rol);
  const fijas = secciones.filter((s) => s.movil).slice(0, 4);
  const resto = secciones.filter((s) => !fijas.includes(s));
  const cerrar = () => { masAbierto.value = false; };
  return html`<${Capa} abierto=${masAbierto.value} alCerrar=${cerrar} clase="marco-hoja" etiqueta="Más secciones">
    <div class="marco-hoja-cuerpo">
      <div class="marco-hoja-asa" aria-hidden="true"></div>
      <div class="marco-hoja-cabeza">
        <h2 class="marco-hoja-titulo">Más</h2>
        <button type="button" class="marco-boton-icono" onClick=${cerrar} aria-label="Cerrar">
          <${Icono} nombre="x" />
        </button>
      </div>
      ${resto.length > 0 && html`<ul class="marco-hoja-lista">
        ${resto.map((s) => html`<li key=${s.id}>
          <a class="marco-hoja-enlace" href=${enlace(s.destino)} aria-current=${s.id === seccion ? 'page' : undefined} onClick=${cerrar}>
            <${Icono} nombre=${s.icono} />
            <span>${s.titulo}</span>
            <${Icono} nombre="chevron-right" />
          </a>
        </li>`)}
      </ul>`}
      ${persona}
      ${pie}
    </div>
  </${Capa}>`;
}
