// @ts-check
/**
 * Servicios compartidos entre módulos (ver `contratos/servidor.js`). Lo crea PV-02 en O1; desde
 * entonces SOLO lo edita el coordinador.
 *
 * Cada paquete dueño exporta por defecto en `servidor/servicios/<nombre>.js` un objeto con sus
 * funciones `(t, datos) => …` o una fábrica `(dependencias) => objeto`, que recibe
 * `{almacen, planificador, bus, reloj, ajustes, ajuste, conectores, servicios}` (`servicios` es este mismo
 * conjunto ya creado, para llamarse entre ellos en tiempo de ejecución).
 *
 *   import mensajeria from './servicios/mensajeria.js';
 *   export const SERVICIOS = { mensajeria };
 */
import notificaciones from './servicios/notificaciones.js';
import enlaces from './servicios/enlaces.js';
import agenda from './servicios/agenda.js';
import mensajeria from './servicios/mensajeria.js';
import tareas from './servicios/tareas.js';
import revision from './servicios/revision.js';
import bonos from './servicios/bonos.js';
import seguimientos from './servicios/seguimientos.js';

/** @type {Record<string, any>} */
export const SERVICIOS = { notificaciones, enlaces, agenda, mensajeria, tareas, revision, seguimientos, bonos };
