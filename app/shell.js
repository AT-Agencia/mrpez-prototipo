// @ts-check
/**
 * Marco de la aplicación (PV-05).
 *   export default function Shell({ ruta, params, consulta, children })
 *
 * Decide el marco con `ruta.marco`:
 * - 'interno': barra lateral clara colapsable, barra superior (migas, búsqueda, notificaciones, usuario)
 *   y, en móvil, navegación inferior de cinco destinos con hojas deslizantes.
 * - 'tecnico': columna móvil propia (centrada a 430 px en escritorio).
 * - 'publico': cabecera de marca, sin navegación interna.
 * - 'acceso': pantalla limpia de ingreso.
 * Sin sesión, una ruta interna muestra el ingreso en su lugar y vuelve a ella al entrar.
 * Sin permiso, muestra un aviso con la salida a la pantalla inicial del rol.
 * Los avisos (`Toasts`) los monta una sola vez `app/aplicacion.js`, fuera del marco.
 */
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { html } from './html.js';
import { SECCIONES } from './rutas.js';
import { enlace, navegar, ubicacion } from './enrutador.js';
import { alcance } from '../contratos/permisos.js';
import { NOMBRES_ROL } from '../contratos/entidades.js';
import { modo } from './modo.js';
import Acceso, { sesion, usarSesion, usarPersonas, entrarComo, salir, TONO_ROL } from './acceso.js';
import { BarraLateral, NavegacionInferior, HojaMas, destinoSeccion, inicioDe, alternarLateral, masAbierto, usarColapsoEfectivo } from './navegacion.js';
import { BotonBusqueda, PaletaComandos, paletaAbierta, abrirPaleta, accionesMarco, DialogoAtajos, atajosAbiertos } from './busqueda.js';
import { BotonNotificaciones, CentroNotificaciones, notificacionesAbiertas } from './notificaciones.js';
import { PanelDemo, AnfitrionTelefono, abrirDemo, alternarDemo, demoAbierto, telefonoAbierto } from './demo/panel.js';
import { usarAhora } from './demo/reloj.js';
import { Icono, Avatar, Menu } from '../ui/index.js';
import { formatoFecha, formatoHora } from '../nucleo/formato.js';

// ── Entrada escalonada: una vez por sesión del navegador ──────────────────────
const CLAVE_ENTRADA = 'mrpez-v2/entrada-vista';
let entradaPendiente = (() => {
  if (!modo.animaciones) return false;
  try { return sessionStorage.getItem(CLAVE_ENTRADA) !== '1'; } catch { return false; }
})();
function consumirEntrada() {
  if (!entradaPendiente) return false;
  entradaPendiente = false;
  try { sessionStorage.setItem(CLAVE_ENTRADA, '1'); } catch { /* sin almacenamiento */ }
  return true;
}

// ── Atajos globales ───────────────────────────────────────────────────────────
const escribiendo = (el) => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
function alTeclaGlobal(e) {
  const mod = e.ctrlKey || e.metaKey;
  const tecla = e.key.toLowerCase();
  if (mod && e.shiftKey && tecla === 'd') { e.preventDefault(); alternarDemo(); return; }
  if (mod && !e.shiftKey && tecla === 'k') { e.preventDefault(); paletaAbierta.value = !paletaAbierta.value; return; }
  if (mod || e.altKey || escribiendo(e.target) || document.querySelector('dialog[open]')) return;
  if (e.key === '/') { e.preventDefault(); abrirPaleta(); }
  else if (e.key === '[') { e.preventDefault(); alternarLateral(); }
  else if (e.key === '?') { e.preventDefault(); atajosAbiertos.value = true; }
}

function usarAtajosGlobales() {
  useEffect(() => {
    addEventListener('keydown', alTeclaGlobal);
    return () => removeEventListener('keydown', alTeclaGlobal);
  }, []);
}

/** Acciones del marco disponibles en la paleta. */
function usarAccionesMarco() {
  useEffect(() => {
    accionesMarco.value = [
      { id: 'marco-persona', titulo: 'Cambiar de persona', subtitulo: 'Entrar con otro rol', icono: 'users', ejecutar: () => navegar('/entrar') },
      { id: 'marco-demo', titulo: 'Abrir el panel de demostración', subtitulo: 'Reloj simulado, fallos y reinicio', icono: 'flask-conical', ejecutar: abrirDemo },
      { id: 'marco-telefono', titulo: 'Abrir el teléfono simulado del cliente', icono: 'smartphone', ejecutar: () => { telefonoAbierto.value = true; } },
      { id: 'marco-lateral', titulo: 'Contraer o expandir la barra lateral', icono: 'panel-left', ejecutar: alternarLateral },
      { id: 'marco-atajos', titulo: 'Ver atajos de teclado', icono: 'keyboard', ejecutar: () => { atajosAbiertos.value = true; } },
    ];
  }, []);
}

// ── Piezas ────────────────────────────────────────────────────────────────────
const Salto = () => html`<a class="marco-salto" href="#contenido"
  onClick=${(e) => { e.preventDefault(); document.getElementById('contenido')?.focus(); }}>Saltar al contenido</a>`;

/** Marca discreta y permanente. Abre el panel de demostración. */
function DatosFicticios({ compacta = false }) {
  const ahora = usarAhora();
  return html`<button type="button" class=${compacta ? 'marco-ficticios marco-ficticios--compacta' : 'marco-ficticios'}
    onClick=${() => { masAbierto.value = false; abrirDemo(); }} aria-haspopup="dialog" aria-label=${'Datos ficticios. Abrir el panel de demostración' + (ahora ? `. Reloj simulado: ${formatoFecha(ahora, 'corta')}, ${formatoHora(ahora)}` : '')}
    data-pista="Datos ficticios">
    <span class="marco-ficticios-icono" aria-hidden="true"><${Icono} nombre="flask-conical" tamano=${16} /></span>
    <span class="marco-ficticios-texto">
      <span class="marco-ficticios-titulo">Datos ficticios</span>
      ${!compacta && ahora && html`<span class="marco-ficticios-hora">${formatoFecha(ahora, 'dia')}, ${formatoHora(ahora)}</span>`}
    </span>
  </button>`;
}

/** Migas: sección › página (la página toma el título dinámico de la vista si lo hay). */
function Migas({ ruta, params, rol }) {
  const seccion = SECCIONES.find((s) => s.id === ruta.seccion);
  const meta = ubicacion.value.modulo?.meta;
  const titulo = typeof meta?.titulo === 'function' ? meta.titulo(params) : ruta.titulo;
  const destino = seccion ? destinoSeccion(seccion, rol) : null;
  const mismo = seccion && (seccion.titulo === titulo || destino === ubicacion.value.camino);
  return html`<nav class="marco-migas" aria-label="Estás en">
    <ol>
      ${seccion && html`<li class=${mismo ? 'marco-migas-actual' : ''}>
        ${mismo ? html`<span aria-current="page">${seccion.titulo}</span>` : html`<a href=${enlace(destino || seccion.ruta)}>${seccion.titulo}</a>`}
      </li>`}
      ${!mismo && html`<li class="marco-migas-actual"><span aria-current="page">${titulo}</span></li>`}
    </ol>
  </nav>`;
}

/** Menú de usuario: persona activa, cambio de persona, atajos y salida. */
function MenuUsuario({ usuario, rol }) {
  const { grupos } = usarPersonas();
  const otras = grupos.flatMap((g) => g.personas.slice(0, 1)).filter((p) => p.id !== usuario.id);
  const elementos = [
    ...otras.map((p) => ({ etiqueta: `Entrar como ${p.nombre} (${NOMBRES_ROL[p.rol]})`, icono: 'repeat', alPulsar: () => entrarComo(p.id, { avisar: true, quedarse: true }) })),
    { etiqueta: 'Ver todas las personas', icono: 'users', alPulsar: () => navegar('/entrar') },
    { etiqueta: 'Atajos de teclado', icono: 'keyboard', alPulsar: () => { atajosAbiertos.value = true; } },
    { etiqueta: 'Salir', icono: 'log-out', alPulsar: salir },
  ];
  const disparador = html`<button type="button" class="marco-usuario" aria-label=${`${usuario.nombre}, ${NOMBRES_ROL[rol] ?? rol}. Abrir menú`}>
    <${Avatar} nombre=${usuario.nombre} tamano=${32} tono=${TONO_ROL[rol]} />
    <span class="marco-usuario-texto">
      <span class="marco-usuario-nombre">${usuario.nombre}</span>
      <span class="marco-usuario-rol">${NOMBRES_ROL[rol] ?? rol}</span>
    </span>
    <${Icono} nombre="chevron-down" tamano=${16} />
  </button>`;
  return html`<div class="marco-usuario-menu">
    <${Menu} etiqueta=${`Menú de ${usuario.nombre}`} disparador=${disparador} elementos=${elementos} />
  </div>`;
}

/** Bloque de persona en la hoja «Más» (móvil). */
function PersonaEnHoja({ usuario, rol }) {
  return html`<div class="marco-hoja-persona">
    <${Avatar} nombre=${usuario.nombre} tamano=${40} tono=${TONO_ROL[rol]} />
    <span class="marco-usuario-texto">
      <span class="marco-usuario-nombre">${usuario.nombre}</span>
      <span class="marco-usuario-rol">${NOMBRES_ROL[rol] ?? rol}</span>
    </span>
    <a class="marco-boton-texto" href=${enlace('/entrar')} onClick=${() => { masAbierto.value = false; }}>Cambiar</a>
  </div>`;
}

/** Aviso sin permiso, dentro del marco. */
function SinPermiso({ rol }) {
  return html`<section class="marco-estado" aria-labelledby="marco-estado-titulo">
    <span class="marco-estado-icono" aria-hidden="true"><${Icono} nombre="lock" tamano=${24} /></span>
    <h1 id="marco-estado-titulo">Esta página no está disponible para tu rol</h1>
    <p>Como ${NOMBRES_ROL[rol] ?? 'esta persona'} no tienes acceso a esta parte de MR. PEZ. Si la necesitas, entra con otra persona.</p>
    <div class="marco-estado-acciones">
      <a class="marco-boton marco-boton--principal" href=${enlace(inicioDe(rol))}>Ir a mi inicio</a>
      <a class="marco-boton" href=${enlace('/entrar')}>Cambiar de persona</a>
    </div>
  </section>`;
}

/** Capas comunes a los marcos con sesión. */
function Capas({ rol }) {
  return html`
    <${PaletaComandos} rol=${rol} />
    <${CentroNotificaciones} />
    <${PanelDemo} />
    <${DialogoAtajos} />
    <${AnfitrionTelefono} />`;
}

// ── Marcos ────────────────────────────────────────────────────────────────────
function MarcoInterno({ ruta, params, actual, children }) {
  const rol = actual?.rol ?? null;
  const entradaRef = useRef(/** @type {boolean|null} */ (null));
  if (entradaRef.current === null && actual) entradaRef.current = consumirEntrada();
  const entrada = !!entradaRef.current;
  const pie = html`<${DatosFicticios} />`;
  const colapsada = usarColapsoEfectivo();
  return html`<div class="marco" data-colapsada=${colapsada ? 'si' : 'no'} data-entrada=${entrada ? 'si' : undefined}>
    <${Salto} />
    <${BarraLateral} rol=${rol} seccion=${ruta.seccion} pie=${pie} />
    <div class="marco-columna">
      <header class="marco-superior">
        <a class="marco-marca marco-marca--movil" href=${enlace(inicioDe(rol))} aria-label="MR. PEZ, ir al inicio">
          <img src="assets/marca/isotipo-favicon.png" alt="" width="28" height="28" />
        </a>
        <div class="marco-superior-titulo">
          <${Migas} ruta=${ruta} params=${params} rol=${rol} />
          <${DatosFicticios} compacta=${true} />
        </div>
        <div class="marco-superior-centro"><${BotonBusqueda} /></div>
        <div class="marco-superior-derecha">
          ${actual && html`<${BotonNotificaciones} key=${actual.usuario.id} />`}
          ${actual && html`<${MenuUsuario} usuario=${actual.usuario} rol=${rol} />`}
        </div>
      </header>
      <main id="contenido" class="marco-contenido" tabindex="-1">${children}</main>
    </div>
    <${NavegacionInferior} rol=${rol} seccion=${ruta.seccion} />
    <${HojaMas} rol=${rol} seccion=${ruta.seccion}
      persona=${actual && html`<${PersonaEnHoja} usuario=${actual.usuario} rol=${rol} />`}
      pie=${html`<div class="marco-hoja-pie"><${DatosFicticios} /></div>`} />
    <${Capas} rol=${rol} />
  </div>`;
}

function MarcoTecnico({ ruta, actual, children }) {
  const camino = ubicacion.value.camino;
  const enCalendario = camino.startsWith('/tecnico/calendario');
  return html`<div class="marco-tecnico">
    <${Salto} />
    <div class="marco-tecnico-columna">
      <header class="marco-tecnico-cabeza">
        <a class="marco-marca" href=${enlace('/tecnico')} aria-label="MR. PEZ, ir a Mi día">
          <img src="assets/marca/isotipo-favicon.png" alt="" width="28" height="28" />
        </a>
        <span class="marco-tecnico-titulo">${ruta.titulo}</span>
        <${DatosFicticios} compacta=${true} />
        ${actual && html`<${MenuUsuario} usuario=${actual.usuario} rol=${actual.rol} />`}
      </header>
      <main id="contenido" class="marco-tecnico-contenido" tabindex="-1">${children}</main>
      ${actual?.rol === 'tecnico' && html`<nav class="marco-tecnico-nav" aria-label="Secciones">
        <a href=${enlace('/tecnico')} aria-current=${!enCalendario ? 'page' : undefined}><${Icono} nombre="sun" /><span>Mi día</span></a>
        <a href=${enlace('/tecnico/calendario')} aria-current=${enCalendario ? 'page' : undefined}><${Icono} nombre="calendar-days" /><span>Calendario</span></a>
      </nav>`}
    </div>
    <${Capas} rol=${actual?.rol ?? null} />
  </div>`;
}

function MarcoPublico({ children }) {
  return html`<div class="marco-publico">
    <${Salto} />
    <header class="marco-publico-cabeza">
      <div class="marco-publico-marca">
        <img src="assets/marca/isotipo-favicon.png" alt="" width="36" height="36" />
        <span>MR. PEZ</span>
      </div>
      <svg class="marco-publico-onda" viewBox="0 0 1440 40" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <path d="M0 22 C 180 2, 360 2, 540 20 S 900 40, 1080 20 S 1320 4, 1440 16 L1440 40 L0 40 Z" />
      </svg>
    </header>
    <main id="contenido" class="marco-publico-contenido" tabindex="-1">${children}</main>
    <footer class="marco-publico-pie">
      <p>MR. PEZ, tienda de acuarios.</p>
      <p class="marco-publico-demo">Página de demostración con datos ficticios.</p>
    </footer>
  </div>`;
}

function MarcoAcceso({ children }) {
  return html`<div class="marco-acceso">
    <${Salto} />
    <main id="contenido" class="marco-acceso-contenido" tabindex="-1">${children}</main>
    <div class="marco-acceso-pie"><${DatosFicticios} compacta=${true} /></div>
    <${PanelDemo} />
  </div>`;
}

/**
 * @param {{ruta: import('../contratos/vistas.js').DefRuta, params?: any, consulta?: any, children?: any}} props
 */
export default function Shell({ ruta, params = {}, consulta = {}, children }) {
  usarSesion();
  usarAtajosGlobales();
  usarAccionesMarco();
  const actual = sesion.value;
  useLayoutEffect(() => {
    // Cierra capas abiertas al cambiar de ruta.
    paletaAbierta.value = false;
    notificacionesAbiertas.value = false;
    masAbierto.value = false;
  }, [ubicacion.value.camino]);

  if (ruta.marco === 'publico') return html`<${MarcoPublico}>${children}</${MarcoPublico}>`;
  if (ruta.marco === 'acceso') return html`<${MarcoAcceso}>${children}</${MarcoAcceso}>`;

  // Sin sesión (consultada y vacía): el ingreso ocupa el lugar de la vista y vuelve aquí al entrar.
  if (actual === null && ruta.permiso !== null) {
    const volver = ubicacion.value.camino + (Object.keys(consulta).length ? '?' + new URLSearchParams(consulta) : '');
    return html`<${MarcoAcceso}><${Acceso} volver=${volver} /></${MarcoAcceso}>`;
  }
  // Página no encontrada sin sesión: marco limpio.
  if (actual === null && ruta.marco === 'interno') return html`<${MarcoAcceso}>${children}</${MarcoAcceso}>`;
  const negado = actual && ruta.permiso !== null && !alcance(actual.rol, ruta.permiso);
  const contenido = negado ? html`<${SinPermiso} rol=${actual.rol} />` : children;
  if (ruta.marco === 'tecnico') return html`<${MarcoTecnico} ruta=${ruta} actual=${actual}>${contenido}</${MarcoTecnico}>`;
  return html`<${MarcoInterno} ruta=${ruta} params=${params} actual=${actual}>${contenido}</${MarcoInterno}>`;
}

