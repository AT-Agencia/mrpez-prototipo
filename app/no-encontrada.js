// @ts-check
/**
 * Página no encontrada (PV-05). La pinta el marco interno con la sesión activa, o el marco limpio sin ella.
 */
import { html } from './html.js';
import { enlace, ubicacion } from './enrutador.js';
import { sesion } from './acceso.js';
import { inicioDe } from './navegacion.js';
import { abrirPaleta } from './busqueda.js';
import { Icono } from '../ui/index.js';

export default function NoEncontrada() {
  const rol = sesion.value?.rol ?? null;
  const inicio = sesion.value ? inicioDe(rol) : '/entrar';
  const camino = ubicacion.value.camino;
  return html`<section class="marco-estado marco-estado--no-encontrada" aria-labelledby="marco-no-encontrada">
    <svg class="marco-estado-ilustracion" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
      <rect x="14" y="30" width="92" height="66" rx="10" class="marco-ilus-vidrio" />
      <path d="M14 48c8-5 15-5 23 0s15 5 23 0 15-5 23 0 15 5 23 0" class="marco-ilus-agua" />
      <path d="M68 74c4-6 11-8 18-5 2 1 4 3 5 5-1 2-3 4-5 5-7 3-14 1-18-5Z" class="marco-ilus-pez" />
      <path d="m68 74-6-5v10Z" class="marco-ilus-pez" />
      <path d="M30 96c0-12 8-20 18-20s16 8 16 20" class="marco-ilus-roca" />
      <circle cx="56" cy="40" r="2.5" class="marco-ilus-burbuja" />
      <circle cx="62" cy="34" r="1.8" class="marco-ilus-burbuja" />
    </svg>
    <h1 id="marco-no-encontrada">No encontramos esta página</h1>
    <p>El enlace <code>${camino}</code> no lleva a ninguna parte de MR. PEZ. Puede que esté incompleto o que la página haya cambiado de lugar.</p>
    <div class="marco-estado-acciones">
      <a class="marco-boton marco-boton--principal" href=${enlace(inicio)}>${sesion.value ? 'Ir a mi inicio' : 'Ir al ingreso'}</a>
      ${sesion.value && html`<button type="button" class="marco-boton" onClick=${abrirPaleta}><${Icono} nombre="search" tamano=${16} />Buscar</button>`}
    </div>
  </section>`;
}
