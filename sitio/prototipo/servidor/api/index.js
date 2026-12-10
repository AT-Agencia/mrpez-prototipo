// @ts-check
/**
 * Registro de recursos de la API. Lo crea PV-02 en O1; desde entonces SOLO lo edita el coordinador.
 * Cada recurso es el `export default definirRecurso(...)` de `servidor/api/<recurso>.js`.
 * Los métodos del contrato sin recurso registrado responden `NO_DISPONIBLE`.
 */
import sesion from './sesion.js';
import demo from './demo.js';
import busqueda from './busqueda.js';
import notificaciones from './notificaciones.js';
import agenda from './agenda.js';
import solicitudes from './solicitudes.js';
import espera from './espera.js';
import planes from './planes.js';
import encargos from './encargos.js';
import reportes from './reportes.js';
import tecnico from './tecnico.js';
import conversaciones from './conversaciones.js';
import mensajes from './mensajes.js';
import plantillas from './plantillas.js';
import telefono from './telefono.js';
import ajustes from './ajustes.js';
import usuarios from './usuarios.js';
import zonas from './zonas.js';
import catalogo from './catalogo.js';
import auditoria from './auditoria.js';
import clientes from './clientes.js';
import acuarios from './acuarios.js';
import compras from './compras.js';
import revision from './revision.js';
import historico from './historico.js';
import tareas from './tareas.js';
import notas from './notas.js';
import conexiones from './conexiones.js';
import segmentos from './segmentos.js';
import ofertas from './ofertas.js';
import bonos from './bonos.js';
import oportunidades from './oportunidades.js';
import seguimientos from './seguimientos.js';
import publico from './publico.js';
import hoy from './hoy.js';
import relevo from './relevo.js';
import resultados from './resultados.js';
import asistente from './asistente.js';

export const RECURSOS = [sesion, demo, busqueda, notificaciones, agenda, solicitudes, espera, planes, encargos, reportes, tecnico, conversaciones, mensajes, plantillas, telefono, ajustes, usuarios, zonas, catalogo, auditoria, clientes, acuarios, compras, revision, historico, tareas, notas, conexiones, publico, seguimientos, segmentos, ofertas, bonos, oportunidades, hoy, relevo, resultados, asistente];
