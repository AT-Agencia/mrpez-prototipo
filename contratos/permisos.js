// @ts-check
/**
 * Matriz rol × acción. ÚNICO ESCRITOR: coordinador (PV-00).
 * Propuesta del equipo para la demostración (análisis 03 §7 y 08 §3.4); no aprobada por el cliente.
 * Ajustes › Permisos (PV-20) la muestra en lectura; no se edita en esta versión.
 *
 * Valores: `true` = permitido; `'propio'` = solo sobre registros ligados a la persona
 * (el técnico, sus visitas, sus clientes y sus reportes); ausente = no permitido.
 * Permisos especiales que usa el contrato de API: `null` (página pública, sin sesión) y
 * `'sesion'` (cualquier persona con sesión). La comprobación con alcance la hace
 * `nucleo/permisos.js` (PV-06) a partir de esta tabla.
 */

/** @type {Record<string, string>} */
export const ACCIONES = {
  'hoy.ver': 'Ver su pantalla Hoy',
  'conversaciones.ver': 'Ver la bandeja de conversaciones',
  'conversaciones.responder': 'Responder y enviar plantillas',
  'conversaciones.asignar': 'Tomar, asignar y cerrar conversaciones',
  'clientes.ver': 'Ver clientes, acuarios y compras',
  'clientes.ver-valor': 'Ver valor de 12 meses y segmento de valor',
  'clientes.crear': 'Crear clientes y registrar ventas de mostrador',
  'clientes.editar': 'Editar datos de contacto, consentimientos y bajas',
  'clientes.fusionar': 'Fusionar y deshacer fusiones',
  'clientes.exportar': 'Exportar listas con datos personales',
  'acuarios.editar': 'Añadir y editar acuarios',
  'revision.ver': 'Ver «Revisión de datos»',
  'revision.resolver': 'Resolver casos de revisión',
  'tareas.ver': 'Ver tareas',
  'tareas.gestionar': 'Crear, tomar y completar tareas',
  'relevo.escribir': 'Escribir la nota de cambio de turno',
  'servicios.ver': 'Ver agenda, solicitudes y reportes',
  'servicios.agendar': 'Reservar, reprogramar y cancelar visitas',
  'servicios.disponibilidad': 'Editar disponibilidad del equipo técnico',
  'servicios.reasignar': 'Reasignar visitas entre técnicos',
  'servicios.planes': 'Gestionar planes de mantenimiento',
  'servicios.encargos': 'Gestionar encargos de alimento vivo',
  'reportes.editar': 'Escribir y corregir reportes de visita',
  'tecnico.usar': 'Usar la vista móvil del técnico',
  'seguimientos.ver': 'Ver seguimientos y su actividad',
  'seguimientos.editar': 'Crear, editar, publicar y pausar seguimientos',
  'seguimientos.intervenir': 'Sacar, pausar o reanudar a un cliente',
  'ofertas.ver': 'Ver ofertas y resultados',
  'ofertas.crear': 'Crear borradores de oferta',
  'ofertas.aprobar': 'Aprobar y programar ofertas',
  'bonos.ver': 'Ver bonos',
  'bonos.canjear': 'Canjear bonos en mostrador',
  'oportunidades.gestionar': 'Gestionar oportunidades de recompra',
  'plantillas.ver': 'Ver plantillas de WhatsApp',
  'plantillas.editar': 'Editar plantillas y enviarlas a revisión',
  'resultados.resumen': 'Ver el resumen del negocio',
  'resultados.clientes': 'Ver tablero de clientes',
  'resultados.postventa': 'Ver tableros de seguimientos, mensajes y ofertas',
  'resultados.servicios': 'Ver tablero de servicios',
  'resultados.exportar': 'Exportar tableros y recibir el resumen semanal',
  'conexiones.ver': 'Ver conexiones y su registro',
  'conexiones.gestionar': 'Sincronizar, reconectar y configurar conexiones',
  'ajustes.ver': 'Entrar a Ajustes',
  'ajustes.editar': 'Cambiar reglas, tienda y catálogo',
  'ajustes.horarios': 'Cambiar horarios y cobertura',
  'usuarios.gestionar': 'Gestionar usuarios y roles',
  'auditoria.ver': 'Ver el registro de actividad',
  'demo.usar': 'Usar el panel de demostración y el teléfono simulado',
};

/** @typedef {true|'propio'} Alcance */

/** @type {Record<import('./entidades.js').Rol, Record<string, Alcance>>} */
export const MATRIZ = {
  administracion: {
    'hoy.ver': true,
    'conversaciones.ver': true,
    'clientes.ver': true, 'clientes.ver-valor': true, 'clientes.crear': true, 'clientes.editar': true,
    'clientes.fusionar': true, 'clientes.exportar': true, 'acuarios.editar': true,
    'revision.ver': true, 'revision.resolver': true,
    'tareas.ver': true, 'tareas.gestionar': true, 'relevo.escribir': true,
    'servicios.ver': true,
    'seguimientos.ver': true, 'seguimientos.editar': true, 'seguimientos.intervenir': true,
    'ofertas.ver': true, 'ofertas.crear': true, 'ofertas.aprobar': true,
    'bonos.ver': true, 'bonos.canjear': true, 'oportunidades.gestionar': true,
    'plantillas.ver': true, 'plantillas.editar': true,
    'resultados.resumen': true, 'resultados.clientes': true, 'resultados.postventa': true,
    'resultados.servicios': true, 'resultados.exportar': true,
    'conexiones.ver': true, 'conexiones.gestionar': true,
    'ajustes.ver': true, 'ajustes.editar': true, 'ajustes.horarios': true,
    'usuarios.gestionar': true, 'auditoria.ver': true,
    'demo.usar': true,
  },
  atencion: {
    'hoy.ver': true,
    'conversaciones.ver': true, 'conversaciones.responder': true, 'conversaciones.asignar': true,
    'clientes.ver': true, 'clientes.ver-valor': true, 'clientes.crear': true, 'clientes.editar': true,
    'acuarios.editar': true,
    'revision.ver': true, 'revision.resolver': true,
    'tareas.ver': true, 'tareas.gestionar': true, 'relevo.escribir': true,
    'servicios.ver': true, 'servicios.agendar': true, 'servicios.encargos': true,
    'seguimientos.ver': true, 'seguimientos.intervenir': true,
    'ofertas.ver': true, 'ofertas.crear': true,
    'bonos.ver': true, 'bonos.canjear': true, 'oportunidades.gestionar': true,
    'plantillas.ver': true,
    'resultados.postventa': true,
    'ajustes.ver': true,
    'demo.usar': true,
  },
  coordinacion: {
    'hoy.ver': true,
    'conversaciones.ver': true, 'conversaciones.responder': true, 'conversaciones.asignar': true,
    'clientes.ver': true, 'clientes.crear': true, 'clientes.editar': true, 'acuarios.editar': true,
    'tareas.ver': true, 'tareas.gestionar': true, 'relevo.escribir': true,
    'servicios.ver': true, 'servicios.agendar': true, 'servicios.disponibilidad': true,
    'servicios.reasignar': true, 'servicios.planes': true, 'servicios.encargos': true,
    'reportes.editar': true,
    'seguimientos.ver': true,
    'ofertas.ver': true, 'ofertas.aprobar': true,
    'resultados.servicios': true,
    'ajustes.ver': true, 'ajustes.horarios': true,
    'demo.usar': true,
  },
  tecnico: {
    'hoy.ver': true,
    'clientes.ver': 'propio', 'acuarios.editar': 'propio',
    'tareas.ver': 'propio', 'tareas.gestionar': 'propio',
    'servicios.ver': 'propio', 'servicios.disponibilidad': 'propio',
    'reportes.editar': 'propio',
    'tecnico.usar': true,
    'demo.usar': true,
  },
};

/**
 * Consulta simple de la matriz (sin comprobar el registro concreto).
 * @param {string|null|undefined} rol @param {string|null} accion
 * @returns {false|Alcance}
 */
export function alcance(rol, accion) {
  if (accion === null) return true;
  if (!rol) return false;
  if (accion === 'sesion') return true;
  return MATRIZ[/** @type {keyof typeof MATRIZ} */ (rol)]?.[accion] ?? false;
}
