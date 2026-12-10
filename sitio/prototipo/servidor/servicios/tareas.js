// @ts-check
/**
 * Servicio compartido `tareas` (PV-10). Todos los módulos crean tareas internas con él.
 *   servicios.tareas.crear(t, {tipo, titulo, detalle?, clienteId?, referencia?, asignadaA?, rolDestino?, venceEn?,
 *     prioridad?, origen?}) → Tarea
 *
 * - Sin `asignadaA` la tarea queda en la cola compartida del rol (`rolDestino`).
 * - Con `referencia`, no se duplica: si ya hay una tarea abierta del mismo tipo y referencia, se devuelve esa.
 * - Si se asigna a otra persona, le llega una notificación.
 */
const TIPOS = ['tomar-conversacion', 'llamar', 'revisar-datos', 'verificar-direccion', 'reporte-atrasado', 'oportunidad', 'encuesta-baja', 'reanudar-seguimiento', 'general'];
const PRIORIDADES = ['alta', 'media', 'baja'];

/** @param {string} mensaje */
const errorValidacion = (mensaje) => Object.assign(new Error(mensaje), { codigo: 'VALIDACION' });

/** @param {{servicios?: any}} [dependencias] */
export default function crearServicioTareas(dependencias = {}) {
  /**
   * @param {import('../../contratos/servidor.js').Transaccion} t
   * @param {any} datos
   */
  function crear(t, datos = {}) {
    const tipo = TIPOS.includes(datos.tipo) ? datos.tipo : 'general';
    const titulo = String(datos.titulo ?? '').trim();
    if (titulo.length < 3) throw errorValidacion('La tarea necesita un título.');
    const referencia = datos.referencia && datos.referencia.coleccion && datos.referencia.id ? { coleccion: datos.referencia.coleccion, id: datos.referencia.id } : null;
    if (referencia) {
      const previa = t.consultar('tareas', { filtro: (x) => x.tipo === tipo && (x.estado === 'abierta' || x.estado === 'en-curso')
        && x.referencia?.coleccion === referencia.coleccion && x.referencia?.id === referencia.id, limite: 1 })[0];
      if (previa) return previa;
    }
    const asignadaA = datos.asignadaA || null;
    if (asignadaA && !t.obtener('usuarios', asignadaA)) throw errorValidacion('Esa persona no está en el equipo.');
    const tarea = t.insertar('tareas', {
      tipo, titulo: titulo.slice(0, 160), detalle: datos.detalle ? String(datos.detalle).slice(0, 600) : null,
      clienteId: datos.clienteId || null, referencia, asignadaA, rolDestino: datos.rolDestino || null,
      venceEn: datos.venceEn || null, prioridad: PRIORIDADES.includes(datos.prioridad) ? datos.prioridad : 'media',
      estado: 'abierta', origen: datos.origen === 'automatica' || (!datos.origen && !t.actorId) ? 'automatica' : 'persona',
      creadaPor: t.actorId ?? null,
    });
    t.emitir('tarea.creada', { tareaId: tarea.id, tipo, asignadaA, clienteId: tarea.clienteId });
    const notificaciones = dependencias.servicios?.notificaciones;
    if (asignadaA && asignadaA !== t.actorId && notificaciones) {
      const autor = t.actorId ? t.obtener('usuarios', t.actorId)?.nombre : null;
      notificaciones.crear(t, {
        usuarioId: asignadaA, tipo: 'asignacion', clave: `tarea:${tarea.id}:asignada:${asignadaA}`,
        texto: `${autor ? `${autor} te asignó` : 'Tienes'} una tarea: ${tarea.titulo}`,
        enlace: tarea.clienteId ? `/clientes/${tarea.clienteId}` : '/hoy',
      });
    }
    return tarea;
  }
  return { crear };
}
