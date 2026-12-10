// @ts-check
// Ilustraciones lineales de los estados vacíos (PV-04): trazo Laguna, relleno Agua, 120 px.
// Dibujos propios: pecera vacía (sin datos), burbujas (todo al día), pez tras una roca (sin resultados),
// manguera suelta (conexión caída).
import { html } from '../../app/html.js';

const DIBUJOS = {
  pecera: () => html`
    <path class="ui-ilus__agua" d="M18 44c7-4 14-4 21 0s14 4 21 0 14-4 21 0 14 4 21 0v34a6 6 0 0 1-6 6H24a6 6 0 0 1-6-6Z"/>
    <path class="ui-ilus__arena" d="M18 74c12-4 26-5 42-3s30 2 42-1v8a6 6 0 0 1-6 6H24a6 6 0 0 1-6-6Z"/>
    <rect class="ui-ilus__trazo" x="18" y="24" width="84" height="60" rx="6"/>
    <path class="ui-ilus__trazo" d="M18 44c7-4 14-4 21 0s14 4 21 0 14-4 21 0 14 4 21 0"/>
    <path class="ui-ilus__trazo" d="M14 24h92"/>
    <path class="ui-ilus__trazo ui-ilus__fino" d="M34 74V60c0-4-4-6-4-10M34 64c3-3 7-3 9-8M86 72V58c0-3 3-5 3-8M86 62c-3-2-6-2-8-6"/>
    <path class="ui-ilus__trazo ui-ilus__fino" d="M28 32h10"/>`,
  burbujas: () => html`
    <circle class="ui-ilus__agua-2" cx="68" cy="34" r="17"/>
    <circle class="ui-ilus__trazo" cx="68" cy="34" r="17"/>
    <path class="ui-ilus__trazo ui-ilus__marca" d="m60 34 6 6 11-12"/>
    <circle class="ui-ilus__trazo" cx="44" cy="56" r="7"/>
    <circle class="ui-ilus__trazo" cx="84" cy="62" r="5"/>
    <circle class="ui-ilus__trazo" cx="54" cy="74" r="4"/>
    <circle class="ui-ilus__trazo" cx="36" cy="30" r="3"/>
    <circle class="ui-ilus__trazo" cx="94" cy="40" r="2.5"/>
    <path class="ui-ilus__trazo ui-ilus__fino" d="M22 88c8-3 16-3 24 0s16 3 24 0 16-3 24 0 8 2 4 1"/>
    <path class="ui-ilus__trazo ui-ilus__fino" d="M63 27a9 9 0 0 1 6-3"/>`,
  'pez-roca': () => html`
    <path class="ui-ilus__trazo ui-ilus__fino" d="M14 86h92"/>
    <path class="ui-ilus__pez" d="M80 48c3-5 8-8 13-8 6 0 10 3 12 8-2 5-6 8-12 8-5 0-10-3-13-8Z"/>
    <path class="ui-ilus__trazo" d="M80 48c3-5 8-8 13-8 6 0 10 3 12 8-2 5-6 8-12 8-5 0-10-3-13-8Z"/>
    <circle class="ui-ilus__relleno-trazo" cx="99" cy="46.5" r="1.4"/>
    <path class="ui-ilus__agua" d="M22 86c-2-14 4-28 16-36 10-7 24-9 34-4 12 6 16 22 14 40Z"/>
    <path class="ui-ilus__trazo" d="M22 86c-2-14 4-28 16-36 10-7 24-9 34-4 12 6 16 22 14 40"/>
    <path class="ui-ilus__trazo ui-ilus__fino" d="M40 64c4-3 9-4 14-3M60 72c3-1 7-1 10 1"/>
    <circle class="ui-ilus__trazo" cx="96" cy="28" r="3"/>
    <circle class="ui-ilus__trazo" cx="104" cy="18" r="2"/>`,
  manguera: () => html`
    <path class="ui-ilus__trazo ui-ilus__grueso" d="M14 30h22c10 0 16 6 16 16v14c0 10 6 16 16 16h8"/>
    <rect class="ui-ilus__agua-2" x="74" y="70" width="10" height="12" rx="2"/>
    <rect class="ui-ilus__trazo" x="74" y="70" width="10" height="12" rx="2"/>
    <path class="ui-ilus__trazo ui-ilus__grueso" d="M106 76h-8"/>
    <rect class="ui-ilus__trazo" x="90" y="70" width="8" height="12" rx="2"/>
    <path class="ui-ilus__trazo ui-ilus__fino" d="M86 64l2-5M88 88l2 5M80 60v-5"/>
    <path class="ui-ilus__agua" d="M84 92c0-3 2-5 3-7 1 2 3 4 3 7a3 3 0 0 1-6 0Z"/>
    <path class="ui-ilus__trazo ui-ilus__fino" d="M84 92c0-3 2-5 3-7 1 2 3 4 3 7a3 3 0 0 1-6 0Z"/>
    <rect class="ui-ilus__trazo" x="8" y="22" width="8" height="16" rx="2"/>`,
};

/** @param {{nombre: 'pecera'|'burbujas'|'pez-roca'|'manguera', tamano?: number}} props */
export function Ilustracion({ nombre, tamano = 120 }) {
  return html`<svg class="ui-ilus" width=${tamano} height=${Math.round(tamano * 0.8)} viewBox="0 0 120 96" aria-hidden="true" focusable="false">
    ${(DIBUJOS[nombre] || DIBUJOS.pecera)()}
  </svg>`;
}
