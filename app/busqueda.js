// @ts-check
/**
 * Búsqueda global y paleta de comandos (PV-05).
 *
 * `Ctrl/⌘ + K` o `/` abre la paleta. Busca clientes (nombre, teléfono o cédula), conversaciones
 * y visitas con `busqueda.buscar`, y ofrece secciones y acciones según el rol. Flechas para moverse,
 * Intro para abrir, Esc para cerrar.
 */
import { signal, useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { html } from './html.js';
import { api } from './api.js';
import { navegar } from './enrutador.js';
import { Capa, seccionesPara, alternarLateral } from './navegacion.js';
import { Icono, Atajo } from '../ui/index.js';

export const paletaAbierta = signal(false);
export const abrirPaleta = () => { paletaAbierta.value = true; };

/** Acciones del marco que no dependen del servidor (las registra el marco al montar). */
export const accionesMarco = signal(/** @type {{id: string, titulo: string, subtitulo?: string, icono: string, ejecutar: () => void}[]} */ ([]));

/** Minúsculas sin tildes, para comparar en el navegador. */
export const normalizar = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const coincide = (texto, q) => !q || normalizar(texto).includes(q);

const ES_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const TECLA_MOD = ES_MAC ? '⌘' : 'Ctrl';

const TITULOS_GRUPO = { secciones: 'Ir a', acciones: 'Acciones', clientes: 'Clientes', conversaciones: 'Conversaciones', visitas: 'Visitas' };
const ICONO_GRUPO = { clientes: 'user-round', conversaciones: 'message-circle', visitas: 'calendar-check', acciones: 'zap', secciones: 'arrow-right' };

/**
 * Botón de búsqueda de la barra superior (aspecto de campo en escritorio, icono en móvil).
 */
export function BotonBusqueda() {
  return html`<button type="button" class="marco-buscar" onClick=${abrirPaleta} aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K /">
    <${Icono} nombre="search" />
    <span class="marco-buscar-texto">Buscar o ir a…</span>
    <span class="marco-buscar-atajo"><${Atajo} teclas=${[TECLA_MOD, 'K']} /></span>
  </button>`;
}

/**
 * Paleta de comandos.
 * @param {{rol: string|null}} props
 */
export function PaletaComandos({ rol }) {
  const cerrar = () => { paletaAbierta.value = false; };
  return html`<${Capa} abierto=${paletaAbierta.value} alCerrar=${cerrar} clase="marco-paleta" etiqueta="Buscar o ir a">
    <${ContenidoPaleta} rol=${rol} alCerrar=${cerrar} />
  </${Capa}>`;
}

/** @param {{rol: string|null, alCerrar: () => void}} props */
function ContenidoPaleta({ rol, alCerrar }) {
  const texto = useSignal('');
  const remotos = useSignal(/** @type {any[]} */ ([]));
  const remotosDe = useSignal(/** @type {string|null} */ (null));
  const estado = useSignal(/** @type {'quieto'|'buscando'|'error'} */ ('quieto'));
  const activo = useSignal(0);
  const entrada = useRef(/** @type {HTMLInputElement|null} */ (null));
  const lista = useRef(/** @type {HTMLDivElement|null} */ (null));

  useEffect(() => { entrada.current?.focus(); }, []);

  // Consulta al servidor con una espera corta mientras se escribe.
  useEffect(() => {
    const q = texto.value.trim();
    let vigente = true;
    const t = setTimeout(async () => {
      estado.value = 'buscando';
      const r = await api.busqueda.buscar({ texto: q, limite: 6 });
      if (!vigente) return;
      remotosDe.value = q;
      if (r.ok) { remotos.value = r.datos.grupos || []; estado.value = 'quieto'; } else { remotos.value = []; estado.value = 'error'; }
    }, q ? 120 : 0);
    return () => { vigente = false; clearTimeout(t); };
  }, [texto.value]);

  const q = normalizar(texto.value);
  /** @type {{tipo: string, elementos: {id: string, titulo: string, subtitulo?: string, enlace?: string, icono?: string, ejecutar?: () => void}[]}[]} */
  const grupos = [];
  const destinos = rol === 'tecnico'
    ? [{ id: 'sec-mi-dia', titulo: 'Mi día', enlace: '/tecnico', icono: 'sun' }, { id: 'sec-calendario', titulo: 'Mi calendario', enlace: '/tecnico/calendario', icono: 'calendar-days' }]
    : seccionesPara(rol).map((s) => ({ id: 'sec-' + s.id, titulo: s.titulo, enlace: s.destino, icono: s.icono }));
  const secciones = destinos.filter((s) => coincide(s.titulo, q));
  // Mientras llega la respuesta de lo último escrito, se filtra lo anterior para no mostrar resultados ajenos.
  const vigentes = remotosDe.value === texto.value.trim();
  const remotosPorTipo = Object.fromEntries(remotos.value.map((g) => [g.tipo,
    (g.elementos || []).filter((e) => vigentes || coincide(`${e.titulo} ${e.subtitulo ?? ''}`, q))]));
  for (const tipo of ['clientes', 'conversaciones', 'visitas']) {
    if (remotosPorTipo[tipo]?.length) grupos.push({ tipo, elementos: remotosPorTipo[tipo] });
  }
  const acciones = [
    ...(remotosPorTipo.acciones || []),
    ...accionesMarco.value.filter((a) => (rol !== 'tecnico' || a.id !== 'marco-lateral') && coincide(`${a.titulo} ${a.subtitulo ?? ''}`, q)),
  ];
  if (q) {
    if (acciones.length) grupos.push({ tipo: 'acciones', elementos: acciones });
    if (secciones.length) grupos.push({ tipo: 'secciones', elementos: secciones });
  } else {
    if (secciones.length) grupos.push({ tipo: 'secciones', elementos: secciones });
    if (acciones.length) grupos.push({ tipo: 'acciones', elementos: acciones.slice(0, 6) });
  }
  const planos = grupos.flatMap((g) => g.elementos.map((e) => ({ ...e, tipo: g.tipo })));
  const indice = Math.min(activo.value, Math.max(0, planos.length - 1));

  const abrir = (e) => {
    alCerrar();
    if (e.ejecutar) e.ejecutar();
    else if (e.enlace) navegar(e.enlace);
  };
  const alTeclear = (ev) => {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (!planos.length) return;
      const paso = ev.key === 'ArrowDown' ? 1 : -1;
      activo.value = (indice + paso + planos.length) % planos.length;
      requestAnimationFrame(() => lista.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }));
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      if (planos[indice]) abrir(planos[indice]);
    }
  };

  let n = -1;
  const idOpcion = (i) => `marco-paleta-op-${i}`;
  return html`<div class="marco-paleta-cuerpo">
    <div class="marco-paleta-campo">
      <${Icono} nombre="search" />
      <input ref=${entrada} type="text" role="combobox" aria-expanded="true" aria-controls="marco-paleta-lista"
        aria-autocomplete="list" aria-activedescendant=${planos.length ? idOpcion(indice) : undefined}
        aria-label="Buscar o ir a" placeholder="Busca un cliente, una conversación o una acción"
        value=${texto.value} onInput=${(e) => { texto.value = e.currentTarget.value; activo.value = 0; }} onKeyDown=${alTeclear}
        autocomplete="off" spellcheck=${false} />
      <button type="button" class="marco-paleta-esc" onClick=${alCerrar} aria-label="Cerrar la búsqueda">Esc</button>
    </div>
    <div ref=${lista} id="marco-paleta-lista" class="marco-paleta-lista" role="listbox" aria-label="Resultados">
      ${grupos.map((g) => html`<div key=${g.tipo} role="group" aria-labelledby=${'marco-grupo-' + g.tipo} class="marco-paleta-grupo">
        <div id=${'marco-grupo-' + g.tipo} class="marco-paleta-grupo-titulo">${TITULOS_GRUPO[g.tipo] ?? g.tipo}</div>
        ${g.elementos.map((e) => {
          n += 1;
          const i = n;
          return html`<div key=${e.id} id=${idOpcion(i)} role="option" aria-selected=${i === indice ? 'true' : 'false'}
            class="marco-paleta-op" onMouseMove=${() => { if (activo.peek() !== i) activo.value = i; }} onClick=${() => abrir(e)}>
            <span class="marco-paleta-op-icono"><${Icono} nombre=${e.icono || ICONO_GRUPO[g.tipo] || 'arrow-right'} /></span>
            <span class="marco-paleta-op-texto">
              <span class="marco-paleta-op-titulo">${e.titulo}</span>
              ${e.subtitulo && html`<span class="marco-paleta-op-sub">${e.subtitulo}</span>`}
            </span>
            ${i === indice && html`<span class="marco-paleta-op-intro" aria-hidden="true">Intro</span>`}
          </div>`;
        })}
      </div>`)}
      ${planos.length === 0 && html`<div class="marco-paleta-vacio" role="status">
        ${estado.value === 'buscando'
          ? 'Buscando…'
          : estado.value === 'error'
            ? 'La búsqueda no respondió. Vuelve a intentarlo en un momento.'
            : html`<strong>Sin coincidencias para «${texto.value.trim()}»</strong><span>Prueba con el nombre, el teléfono o la cédula del cliente.</span>`}
      </div>`}
    </div>
    <div class="marco-paleta-pie" aria-hidden="true">
      <span><${Atajo} teclas=${['↑']} /><${Atajo} teclas=${['↓']} /> moverse</span>
      <span><${Atajo} teclas=${['Intro']} /> abrir</span>
      <span><${Atajo} teclas=${['Esc']} /> cerrar</span>
    </div>
  </div>`;
}

/** Atajos de teclado del marco (diálogo «?»). */
export const atajosAbiertos = signal(false);

export function DialogoAtajos() {
  const cerrar = () => { atajosAbiertos.value = false; };
  const filas = [
    [[TECLA_MOD, 'K'], 'Buscar o ir a'],
    [['/'], 'Buscar o ir a, si no estás escribiendo'],
    [['['], 'Contraer o expandir la barra lateral'],
    [['?'], 'Ver estos atajos'],
    [[TECLA_MOD, 'Mayús', 'D'], 'Panel de demostración'],
    [['Esc'], 'Cerrar el panel o la ventana abierta'],
  ];
  return html`<${Capa} abierto=${atajosAbiertos.value} alCerrar=${cerrar} clase="marco-dialogo" etiqueta="Atajos de teclado">
    <div class="marco-dialogo-cuerpo">
      <div class="marco-hoja-cabeza">
        <h2 class="marco-hoja-titulo">Atajos de teclado</h2>
        <button type="button" class="marco-boton-icono" onClick=${cerrar} aria-label="Cerrar"><${Icono} nombre="x" /></button>
      </div>
      <dl class="marco-atajos">
        ${filas.map(([teclas, que]) => html`<div key=${que + teclas.join()}><dt><${Atajo} teclas=${teclas} /></dt><dd>${que}</dd></div>`)}
      </dl>
    </div>
  </${Capa}>`;
}

export { alternarLateral };
