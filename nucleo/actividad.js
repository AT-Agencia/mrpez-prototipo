// @ts-check
/**
 * Frases naturales del registro de actividad: «Camilo agendó una visita», nunca «hizo un cambio en
 * telefono» ni «Clientes: registrar baja». Las usan Hoy (actividad del equipo) y Ajustes → Actividad.
 *
 * - fraseDeAccion(accion): verbo y complemento para cualquier comando de `contratos/api.js` (y las
 *   acciones especiales de auditoría como `ajuste.cambiar`); si llega una desconocida, una frase genérica
 *   con el área en palabras.
 * - nombreDeCampo(campo): etiqueta legible de un campo que cambió.
 */

/** Acción de auditoría (`recurso.metodo`) → frase en pasado, sin la persona. */
export const FRASES_ACCION = Object.freeze({
  // Sesión y demostración
  'sesion.entrar': 'entró a la aplicación', 'sesion.salir': 'salió de la aplicación', 'sesion.cambiarRol': 'cambió de rol', 'notificaciones.marcarLeidas': 'marcó sus avisos como leídos',
  // Clientes y datos
  'clientes.crear': 'creó un cliente', 'clientes.actualizar': 'actualizó los datos de un cliente',
  'clientes.registrarConsentimiento': 'registró la autorización de mensajes de un cliente', 'clientes.registrarBaja': 'registró una baja de mensajes',
  'clientes.vincularContacto': 'vinculó un contacto a un cliente', 'clientes.fusionar': 'unió dos registros del mismo cliente',
  'clientes.deshacerFusion': 'deshizo una unión de clientes', 'clientes.registrarVentaMostrador': 'registró una venta de mostrador',
  'clientes.descartarAccion': 'descartó una acción sugerida', 'acuarios.guardar': 'actualizó los datos de un acuario',
  'revision.resolver': 'resolvió un caso de revisión de datos', 'historico.reanudar': 'reanudó la carga del histórico',
  'tareas.crear': 'creó una tarea', 'tareas.actualizar': 'actualizó una tarea', 'notas.crear': 'dejó una nota en una hoja de vida',
  // Conversaciones y mensajes
  'conversaciones.asignar': 'tomó una conversación', 'conversaciones.cerrar': 'cerró una conversación', 'conversaciones.responder': 'respondió una conversación',
  'conversaciones.enviarPlantilla': 'envió una plantilla de WhatsApp', 'conversaciones.nota': 'dejó una nota interna en una conversación',
  'conversaciones.vincularCliente': 'vinculó una conversación a un cliente',
  'mensajes.reintentar': 'reintentó un mensaje', 'mensajes.cancelar': 'canceló un mensaje programado', 'mensajes.marcarEnviadoAsistido': 'marcó como enviado un mensaje asistido',
  'plantillas.guardar': 'guardó una plantilla', 'plantillas.enviarARevision': 'envió una plantilla a revisión',
  'telefono.escribir': 'escribió desde el teléfono simulado de un cliente', 'telefono.pulsarBoton': 'respondió con un botón desde el teléfono simulado',
  // Seguimientos, segmentos, ofertas y bonos
  'seguimientos.crear': 'creó un seguimiento', 'seguimientos.guardarBorrador': 'guardó el borrador de un seguimiento', 'seguimientos.publicar': 'publicó un seguimiento',
  'seguimientos.cambiarEstado': 'cambió el estado de un seguimiento', 'seguimientos.inscribir': 'inscribió a un cliente en un seguimiento',
  'seguimientos.intervenir': 'intervino el seguimiento de un cliente', 'segmentos.guardar': 'guardó un segmento',
  'ofertas.guardar': 'guardó una oferta', 'ofertas.enviarAAprobacion': 'envió una oferta a aprobación', 'ofertas.aprobar': 'aprobó una oferta',
  'ofertas.cancelar': 'canceló una oferta', 'ofertas.pausar': 'pausó una oferta', 'ofertas.reanudar': 'reanudó una oferta',
  'bonos.canjear': 'canjeó un bono', 'bonos.emitir': 'dio un bono', 'bonos.deshacerCanje': 'deshizo el canje de un bono',
  'oportunidades.actualizar': 'atendió una oportunidad de recompra', 'oportunidades.crearTareas': 'creó tareas desde oportunidades de recompra',
  // Servicios
  'agenda.reservar': 'agendó una visita', 'agenda.reprogramar': 'reprogramó una visita', 'agenda.cancelar': 'canceló una visita',
  'agenda.confirmar': 'confirmó una visita', 'agenda.guardarDisponibilidad': 'cambió la disponibilidad del equipo técnico',
  'solicitudes.crear': 'registró una solicitud de servicio', 'solicitudes.mover': 'movió una solicitud de servicio',
  'solicitudes.enviarEnlace': 'envió un enlace de reserva', 'solicitudes.verificarDireccion': 'verificó la dirección de una solicitud',
  'espera.agregar': 'anotó a un cliente en la lista de espera', 'espera.retirar': 'retiró a un cliente de la lista de espera',
  'planes.guardar': 'guardó un plan de mantenimiento', 'encargos.crear': 'registró un encargo de alimento vivo', 'encargos.registrarLlegada': 'registró la llegada de un encargo',
  'tecnico.marcarEstado': 'actualizó el estado de una visita', 'reportes.guardar': 'guardó un reporte de visita',
  'reportes.subirFoto': 'agregó una foto a un reporte de visita', 'reportes.enviar': 'envió un reporte de visita',
  // Páginas públicas (las hace el cliente con su enlace)
  'publico.reservar': 'reservó una visita con su enlace', 'publico.cambiarCita': 'cambió su visita con su enlace',
  'publico.unirseEspera': 'se anotó en la lista de espera', 'publico.responderEncuesta': 'respondió la encuesta de la visita',
  'publico.loQuiero': 'pidió un producto recomendado en su reporte', 'publico.guardarPreferencias': 'cambió sus preferencias de mensajes',
  // Conexiones, resultados y relevo
  'conexiones.probar': 'probó una conexión', 'conexiones.reconectar': 'reconectó una conexión', 'conexiones.desconectar': 'desconectó una conexión',
  'conexiones.sincronizar': 'pidió leer las ventas ahora', 'conexiones.cargarArchivos': 'cargó archivos de ventas', 'conexiones.configurar': 'cambió la configuración de una conexión',
  'conexiones.pausar': 'pausó una conexión', 'conexiones.reintentar': 'reintentó lo pendiente de una conexión',
  'resultados.exportar': 'exportó un tablero', 'relevo.publicar': 'dejó la nota de relevo', 'relevo.responder': 'respondió la nota de relevo',
  // Ajustes
  'ajustes.cambiar': 'cambió una regla', 'ajustes.restablecer': 'restableció una regla', 'usuarios.guardar': 'actualizó el equipo',
  'zonas.guardar': 'actualizó la cobertura', 'catalogo.guardarProducto': 'cambió un producto del catálogo',
  'catalogo.guardarCategoria': 'cambió una categoría del catálogo', 'catalogo.guardarServicio': 'cambió un tipo de servicio',
  // Acciones con detalle que registra el servidor
  'ajuste.cambiar': 'cambió la regla', 'ajuste.restablecer': 'restableció al valor recomendado',
  'usuario.invitar': 'invitó a', 'usuario.editar': 'cambió los datos de', 'usuario.activar': 'activó el acceso de', 'usuario.desactivar': 'desactivó el acceso de',
  'zona.crear': 'creó la zona', 'zona.editar': 'cambió la zona', 'producto.editar': 'cambió el producto', 'categoria.editar': 'cambió la categoría',
  'servicio.editar': 'cambió el servicio', 'cliente.baja': 'registró una baja de', 'cliente.vinculo': 'vinculó un contacto a',
  'oferta.aprobar': 'aprobó y programó una oferta', 'plantilla.pausar': 'pausó una plantilla',
});

/** Área de un recurso, en palabras, para la frase genérica. */
const AREAS = Object.freeze({
  clientes: 'los clientes', acuarios: 'los acuarios', revision: 'la revisión de datos', tareas: 'las tareas', notas: 'las notas',
  conversaciones: 'las conversaciones', mensajes: 'los mensajes', plantillas: 'las plantillas', telefono: 'el teléfono simulado',
  seguimientos: 'los seguimientos', segmentos: 'los segmentos', ofertas: 'las ofertas', bonos: 'los bonos', oportunidades: 'las oportunidades',
  agenda: 'la agenda', solicitudes: 'las solicitudes de servicio', espera: 'la lista de espera', planes: 'los planes de mantenimiento',
  encargos: 'los encargos', tecnico: 'una visita', reportes: 'los reportes de visita', conexiones: 'las conexiones', resultados: 'los resultados',
  relevo: 'la nota de relevo', ajustes: 'las reglas', usuarios: 'el equipo', zonas: 'la cobertura', catalogo: 'el catálogo',
});

/**
 * Frase natural de una acción, sin la persona: «agendó una visita».
 * @param {string} accion `recurso.metodo` @returns {string}
 */
export function fraseDeAccion(accion) {
  const a = String(accion ?? '');
  const exacta = /** @type {Record<string, string>} */ (FRASES_ACCION)[a];
  if (exacta) return exacta;
  // `seguimientos.intervenir.pausar` y similares: la frase del método base.
  const base = a.split('.').slice(0, 2).join('.');
  const delBase = /** @type {Record<string, string>} */ (FRASES_ACCION)[base];
  if (delBase) return delBase;
  const area = /** @type {Record<string, string>} */ (AREAS)[a.split('.')[0]];
  return area ? `actualizó ${area}` : 'hizo un cambio';
}

/** Campo → etiqueta legible. */
export const NOMBRES_CAMPO = Object.freeze({
  valor: 'Valor', estado: 'Estado', resolucion: 'Resolución', baja: 'Baja', estadoAprobacion: 'Aprobación', activo: 'Acceso', rol: 'Rol',
  turno: 'Turno', nombre: 'Nombre', correo: 'Correo', zonas: 'Zonas', capacidadHorasDia: 'Capacidad diaria', barrios: 'Barrios',
  duracionConsumoDias: 'Reposición', esKit: 'Es kit', familiaKit: 'Tipo de kit', incluyeMantenimiento: 'Mantenimiento incluido',
  categoriaId: 'Categoría', cicloDias: 'Ciclo de recompra', consumible: 'Consumible', duracionMin: 'Duración', tarifas: 'Tarifas',
  sugerible: 'Se sugiere', activa: 'Activa', telefono: 'Teléfono', celular: 'Celular', direccion: 'Dirección', barrio: 'Barrio',
  barrioId: 'Barrio', zonaId: 'Zona', documento: 'Documento', cumpleanos: 'Cumpleaños', consentimientos: 'Autorizaciones',
  etiquetas: 'Etiquetas', notas: 'Notas', asignadaA: 'Responsable', prioridad: 'Prioridad', venceEn: 'Vence', titulo: 'Título',
  inicio: 'Hora de inicio', fin: 'Hora de fin', tecnicoId: 'Técnico', litros: 'Litros', tipo: 'Tipo', origen: 'Origen',
});

/**
 * Etiqueta de un campo; si no está en la lista, separa las palabras («ultimaVisita» → «Ultima visita»).
 * @param {string} campo
 */
export function nombreDeCampo(campo) {
  const conocido = /** @type {Record<string, string>} */ (NOMBRES_CAMPO)[campo];
  if (conocido) return conocido;
  const palabras = String(campo).replace(/Id$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return palabras.charAt(0).toUpperCase() + palabras.slice(1);
}
