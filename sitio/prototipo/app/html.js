// @ts-check
// Plantillas Preact con htm. Dueño: coordinador (PV-00).
// Uso: import { html } from '../../app/html.js';  html`<${Componente} prop=${valor} />`
// htm escapa los valores interpolados: no hace falta escape manual.
import { h, Fragment } from 'preact';
import htm from 'htm';

export const html = htm.bind(h);
export { h, Fragment };
