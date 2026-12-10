// @ts-check
/**
 * Registro de manejadores del bus y del planificador. Lo crea PV-02 en O1; desde entonces SOLO lo
 * edita el coordinador. Cada módulo exporta por defecto `registrar(dependencias)` en
 * `servidor/manejadores/<modulo>.js`, que recibe
 * `{bus, planificador, almacen, servicios, ajuste, ajustes, conectores, reloj}`.
 *
 *   import seguimientos from './seguimientos.js';
 *   export const MANEJADORES = [seguimientos];
 */
import notificaciones from './notificaciones.js';
import servicios from './servicios.js';
import conversaciones from './conversaciones.js';
import clientes from './clientes.js';
import conexiones from './conexiones.js';
import ofertas from './ofertas.js';
import publico from './publico.js';
import seguimientos from './seguimientos.js';
import resultados from './resultados.js';

/** @type {((dependencias:any) => void)[]} */
export const MANEJADORES = [notificaciones, servicios, conversaciones, clientes, conexiones, publico, seguimientos, ofertas, resultados];
