// @ts-check
/**
 * Ingreso y sesión (PV-05).
 *
 * - Exporta por defecto la vista `#/entrar`: elegir una persona ficticia de uno de los cuatro roles.
 *   No hay contraseñas: la demostración cambia de persona con un clic.
 * - Exporta el estado de sesión que usa el marco: `sesion` (undefined = cargando, null = sin sesión),
 *   `usarSesion()` (sincroniza con `sesion.actual`) y `entrarComo()` / `salir()`.
 */
import { signal, useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { html } from './html.js';
import { api, usarConsulta } from './api.js';
import { navegar, ubicacion, coincidir } from './enrutador.js';
import { RUTAS } from './rutas.js';
import { alcance } from '../contratos/permisos.js';
import { rutaInicial } from '../nucleo/permisos.js';
import { NOMBRES_ROL, ROLES } from '../contratos/entidades.js';
import { Avatar, Icono, notificar } from '../ui/index.js';

/** @typedef {{usuario: any, rol: string}} Sesion */

/** Sesión activa. `undefined` mientras se consulta; `null` sin sesión. */
export const sesion = signal(/** @type {Sesion|null|undefined} */ (undefined));

/** Qué ve cada rol, para elegir persona con conocimiento de causa. */
export const DESCRIPCION_ROL = {
  administracion: 'Resumen del negocio, ofertas por aprobar, conexiones y ajustes.',
  atencion: 'Conversaciones de WhatsApp, clientes, ventas de mostrador y bonos.',
  coordinacion: 'Agenda de mantenimientos, solicitudes y disponibilidad del equipo técnico.',
  tecnico: 'Sus visitas del día y los reportes, desde el teléfono.',
};

export const TONO_ROL = { administracion: 'laguna', atencion: 'coral', coordinacion: 'neutro', tecnico: 'laguna' };

/**
 * Mantiene `sesion` al día con la consulta `sesion.actual` (se invalida con `sesion.iniciada`).
 * La llama el marco una sola vez por montaje.
 */
export function usarSesion() {
  const consulta = usarConsulta('sesion.actual', {});
  const estado = consulta.estado.value;
  const datos = consulta.datos.value;
  useEffect(() => {
    if (estado === 'listo') sesion.value = datos ? { usuario: datos.usuario, rol: datos.rol } : null;
  }, [estado, datos]);
  return consulta;
}

/**
 * ¿El rol puede abrir este camino y es de su experiencia? El técnico se queda en su marco móvil
 * y los demás roles en el marco interno.
 */
function permitido(camino, rol) {
  const limpio = camino.split('?')[0];
  const hallada = coincidir(RUTAS, limpio);
  if (!hallada || hallada.ruta.patron === '/entrar' || hallada.ruta.marco === 'publico') return false;
  if ((rol === 'tecnico') !== (hallada.ruta.marco === 'tecnico')) return false;
  return !!alcance(rol, hallada.ruta.permiso);
}

/**
 * Entra como una persona ficticia y lleva a `volver` si su rol lo permite o a su inicio.
 * @param {string} usuarioId @param {{volver?: string|null, avisar?: boolean, quedarse?: boolean}} [opciones]
 */
export async function entrarComo(usuarioId, opciones = {}) {
  const r = await api.sesion.entrar({ usuarioId });
  if (!r.ok) {
    notificar({ tono: 'error', texto: r.error.mensaje });
    return false;
  }
  const { usuario, rol, inicio } = r.datos;
  sesion.value = { usuario, rol };
  const actual = ubicacion.peek().camino;
  let destino = inicio || rutaInicial(rol);
  if (opciones.volver && permitido(opciones.volver, rol)) destino = opciones.volver;
  else if (opciones.quedarse && permitido(actual, rol)) destino = actual;
  if (opciones.avisar) notificar({ tono: 'info', texto: `Ahora entras como ${usuario.nombre}, de ${NOMBRES_ROL[rol] ?? rol}.` });
  if (destino !== actual) await navegar(destino);
  return true;
}

/** Cierra la sesión y vuelve a la pantalla de ingreso. */
export async function salir() {
  await api.sesion.salir({});
  await navegar('/entrar');
  sesion.value = null;
}

/** Lista de personas ficticias agrupadas por rol (vacía mientras el servidor arranca). */
export function usarPersonas() {
  const consulta = usarConsulta('sesion.personas', {});
  const lista = /** @type {any[]} */ (consulta.datos.value || []);
  const grupos = ROLES.map((rol) => ({ rol, personas: lista.filter((p) => p.rol === rol && p.activo !== false) }))
    .filter((g) => g.personas.length > 0);
  return { consulta, grupos };
}

/**
 * Tarjeta de persona para elegir con quién entrar.
 * @param {{persona: any, actual?: boolean, alElegir: () => void, ocupado?: boolean}} props
 */
function TarjetaPersona({ persona, actual, alElegir, ocupado }) {
  return html`<button type="button" class="acc-persona" onClick=${alElegir} disabled=${ocupado} aria-current=${actual ? 'true' : undefined}>
    <${Avatar} nombre=${persona.nombre} tamano=${40} tono=${TONO_ROL[persona.rol]} />
    <span class="acc-persona-texto">
      <span class="acc-persona-nombre">${persona.nombre}</span>
      <span class="acc-persona-rol">${NOMBRES_ROL[persona.rol] ?? persona.rol}</span>
      <span class="acc-persona-ayuda">${DESCRIPCION_ROL[persona.rol]}</span>
    </span>
    <span class="acc-persona-ir" aria-hidden="true"><${Icono} nombre=${actual ? 'check' : 'arrow-right'} /></span>
  </button>`;
}

/**
 * Vista `#/entrar`. También la usa el marco cuando alguien abre una ruta interna sin sesión
 * (`volver` lleva de regreso a esa ruta).
 * @param {{consulta?: Record<string,string>, volver?: string}} props
 */
export default function Acceso({ consulta = {}, volver }) {
  const { consulta: personas, grupos } = usarPersonas();
  const ocupado = useSignal(false);
  const destino = volver ?? consulta.volver ?? null;
  const actual = sesion.value?.usuario?.id;
  const elegir = async (p) => {
    if (ocupado.peek()) return;
    ocupado.value = true;
    await entrarComo(p.id, { volver: destino });
    ocupado.value = false;
  };
  const cargando = personas.estado.value !== 'listo';
  return html`<section class="acc" aria-labelledby="acc-titulo">
    <div class="acc-marca">
      <div class="acc-marca-cabeza">
        <img src="assets/marca/isotipo-favicon.png" alt="" width="36" height="36" />
        <span>MR. PEZ</span>
      </div>
      <p class="acc-lema">Clientes, conversaciones y mantenimientos de la tienda en un solo lugar.</p>
      <img class="acc-mascota" src="assets/marca/mascota-estatica.png" alt="" width="220" height="220" />
    </div>
    <div class="acc-panel">
      <h1 id="acc-titulo">${destino ? 'Entra para continuar' : 'Elige con quién entrar'}</h1>
      <p class="acc-ayuda">Cada persona tiene un rol distinto y ve la aplicación a su manera. Puedes cambiar de persona en cualquier momento desde tu menú.</p>
      ${cargando
        ? html`<div class="acc-lista" aria-busy="true">
            ${[0, 1, 2, 3].map((i) => html`<div key=${i} class="acc-persona acc-persona--esqueleto" aria-hidden="true"></div>`)}
            <p class="sr-only" role="status">Cargando personas…</p>
          </div>`
        : grupos.length === 0
          ? html`<p class="acc-vacio" role="status">No hay personas disponibles. Reinicia los datos de demostración con Ctrl + Mayús + D.</p>`
          : html`<div class="acc-lista">
              ${grupos.flatMap((g) => g.personas.map((p) => html`<${TarjetaPersona} key=${p.id} persona=${p} actual=${p.id === actual}
                ocupado=${ocupado.value} alElegir=${() => elegir(p)} />`))}
            </div>`}
      <p class="acc-nota">
        <${Icono} nombre="info" tamano=${16} />
        <span>Sin contraseñas: las personas y los datos de esta demostración son ficticios.</span>
      </p>
    </div>
  </section>`;
}
