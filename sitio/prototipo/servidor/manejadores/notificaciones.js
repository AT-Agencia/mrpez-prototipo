// @ts-check
/**
 * Manejadores de notificaciones (PV-05): convierten eventos del negocio en avisos para quien debe actuar.
 * Cada aviso usa una clave derivada del evento, así repetir un evento no duplica la notificación.
 */
import servicioPropio from '../servicios/notificaciones.js';
import { CONECTORES, CODIGOS_FALLO } from '../../contratos/conectores.js';
import { formatoFecha, formatoHora } from '../../nucleo/formato.js';

const nombreConector = (id) => CONECTORES[id]?.nombre?.split(' · ')[0] ?? id;

/** @param {{bus: any, almacen: any, servicios?: any}} deps */
export default function registrar({ bus, almacen, servicios }) {
  const servicio = servicios?.notificaciones ?? servicioPropio;
  /** @param {any} datos */
  const avisar = (datos) => almacen.tx((t) => servicio.crear(t, datos));
  const cliente = (id) => (id ? almacen.obtener('clientes', id) : null);

  bus.escuchar('conector.fallo', async ({ carga, id }) => {
    if (!carga.definitivo) return;
    const causa = CODIGOS_FALLO[carga.codigo]?.mensaje ?? 'La operación no se completó.';
    await avisar({ rol: 'administracion', tipo: 'alerta-conexion', texto: `${nombreConector(carga.conectorId)}: ${causa}`, enlace: `/conexiones/${carga.conectorId}`, clave: `evt:${id}` });
  });

  bus.escuchar('conector.estado-cambiado', async ({ carga, id }) => {
    if (carga.a !== 'desconectado' && carga.a !== 'degradado') return;
    const texto = carga.a === 'desconectado'
      ? `${nombreConector(carga.conectorId)} se desconectó. Los envíos quedan en cola hasta que vuelva.`
      : `${nombreConector(carga.conectorId)} funciona con advertencias.`;
    await avisar({ rol: 'administracion', tipo: 'alerta-conexion', texto, enlace: `/conexiones/${carga.conectorId}`, clave: `evt:${id}` });
  });

  bus.escuchar('sincronizacion.fallida', async ({ carga, id }) => {
    await avisar({ rol: 'administracion', tipo: 'alerta-conexion', texto: `No se pudieron leer las ventas: ${carga.causa}`, enlace: `/conexiones/${carga.conectorId}`, clave: `evt:${id}` });
  });

  bus.escuchar('conversacion.asignada', async ({ carga, id, actorId }) => {
    if (!carga.usuarioId || carga.usuarioId === actorId) return;
    const conv = almacen.obtener('conversaciones', carga.conversacionId);
    const nombre = cliente(conv?.clienteId)?.nombre;
    await avisar({ usuarioId: carga.usuarioId, tipo: 'asignacion', texto: nombre ? `Te asignaron la conversación con ${nombre}.` : 'Te asignaron una conversación.', enlace: `/conversaciones/${carga.conversacionId}`, clave: `evt:${id}` });
  });

  bus.escuchar('mensaje.recibido', async ({ carga, id }) => {
    const conv = almacen.obtener('conversaciones', carga.conversacionId);
    if (!conv?.asignadaA) return;
    const nombre = cliente(carga.clienteId)?.nombre ?? 'Un cliente';
    await avisar({ usuarioId: conv.asignadaA, tipo: 'respuesta', texto: `${nombre} respondió en una conversación tuya.`, enlace: `/conversaciones/${carga.conversacionId}`, clave: `evt:${id}` });
  });

  bus.escuchar('mensaje.fallido', async ({ carga, id }) => {
    if (!carga.definitivo) return;
    const msg = almacen.obtener('mensajes', carga.mensajeId);
    const nombre = cliente(carga.clienteId ?? msg?.clienteId)?.nombre;
    const causa = CODIGOS_FALLO[carga.codigo]?.mensaje ?? 'WhatsApp no aceptó el mensaje.';
    await avisar({
      rol: 'atencion', tipo: 'error-envio',
      texto: nombre ? `No se pudo enviar el mensaje a ${nombre}. ${causa}` : `No se pudo enviar un mensaje. ${causa}`,
      enlace: msg?.conversacionId ? `/conversaciones/${msg.conversacionId}` : (msg?.clienteId ? `/clientes/${msg.clienteId}/mensajes` : null),
      clave: `evt:${id}`,
    });
  });

  bus.escuchar('cita.reservada', async ({ carga, id }) => {
    if (!carga.tecnicoId) return;
    const nombre = cliente(carga.clienteId)?.nombre ?? 'un cliente';
    await avisar({ usuarioId: carga.tecnicoId, tipo: 'asignacion', texto: `Nueva visita a ${nombre}: ${formatoFecha(carga.inicio, 'dia')}, ${formatoHora(carga.inicio)}.`, enlace: `/tecnico/visita/${carga.citaId}`, clave: `evt:${id}` });
  });

  bus.escuchar('solicitud.creada', async ({ carga, id }) => {
    if (carga.origen !== 'cliente' && carga.origen !== 'seguimiento') return;
    const nombre = cliente(carga.clienteId)?.nombre ?? 'Un cliente';
    await avisar({ rol: 'coordinacion', tipo: 'recordatorio', texto: `${nombre} pidió un servicio. Está en Solicitudes por agendar.`, enlace: '/servicios/solicitudes', clave: `evt:${id}` });
  });
}
