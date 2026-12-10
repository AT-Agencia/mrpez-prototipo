// @ts-check
/**
 * Conectores activos. Lo crea PV-02 en O1; desde entonces SOLO lo edita el coordinador.
 * Cada conector es el `export default definirConector(...)` de `servidor/conectores/<id>.js`.
 * Un conector del contrato sin implementación registrada responde `NO_DISPONIBLE` al ejecutarlo;
 * su documento en la colección `conectores` existe igual (estado y perfil del contrato).
 *
 *   import atia from './atia.js';
 *   export const CONECTORES_ACTIVOS = [atia];
 */

import atia from './atia.js';
import ventas from './ventas.js';
import archivos from './archivos.js';
import chatInterno from './chat-interno.js';
import calendario from './calendario.js';

/** @type {Readonly<import('./base.js').DescriptorConector>[]} */
export const CONECTORES_ACTIVOS = [atia, ventas, archivos, chatInterno, calendario];
