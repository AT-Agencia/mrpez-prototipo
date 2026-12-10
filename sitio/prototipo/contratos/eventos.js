// @ts-check
/**
 * Catálogo CERRADO de eventos del bus. ÚNICO ESCRITOR: coordinador (PV-00).
 * Un evento nuevo, o un campo nuevo en una carga, se pide al coordinador por escrito.
 *
 * Reglas
 * - Nombre `entidad.hecho` en pasado (`compra.registrada`). Se publican DESPUÉS de confirmar la
 *   transacción del almacén (`t.emitir(nombre, carga)` dentro de `almacen.tx`).
 * - Sobre: `{id, nombre, carga, instante, actorId, clave}`. `instante` es el del reloj simulado;
 *   `clave` (opcional) es la clave idempotente del efecto que lo produjo.
 * - `productor` es el paquete dueño del evento. Otro paquete solo lo emite si la descripción lo nombra
 *   expresamente (por ejemplo, PV-17 emite `cliente.creado` al crear clientes desde ventas), y siempre
 *   con la misma carga. Cualquiera puede escucharlo.
 * - Tipos de la carga: 'string', 'number', 'boolean', 'objeto', 'lista', con sufijo `?` si es opcional
 *   y `|null` si admite null.
 */

/**
 * @typedef {Object} SobreEvento
 * @property {string} id         `EVT-…` correlativo del bus.
 * @property {NombreEvento} nombre
 * @property {Record<string, any>} carga
 * @property {string} instante   Instante simulado.
 * @property {string|null} actorId  Usuario que causó el evento o null si fue automático.
 * @property {string|null} clave    Clave idempotente, si existe.
 */

/** @typedef {{carga: Record<string,string>, productor: string, descripcion: string}} DefEvento */

/** @type {Record<string, DefEvento>} */
export const EVENTOS = {
  // ── Sesión, reloj y mundo ────────────────────────────────────────────────
  'sesion.iniciada': { carga: { usuarioId: 'string', rol: 'string' }, productor: 'PV-02', descripcion: 'Una persona entró o cambió de rol desde el menú de usuario.' },
  'reloj.avanzado': { carga: { desde: 'string', hasta: 'string', tareasEjecutadas: 'number' }, productor: 'PV-02', descripcion: 'El reloj simulado avanzó y ejecutó las tareas debidas.' },
  'mundo.reiniciado': { carga: { semilla: 'string' }, productor: 'PV-02', descripcion: 'Se regeneró o restauró el mundo sintético.' },
  'usuario.guardado': { carga: { usuarioId: 'string', accion: 'string' }, productor: 'PV-20', descripcion: 'Alta (invitación), cambio, activación o desactivación de una persona del equipo.' },
  'zona.guardada': { carga: { zonaId: 'string' }, productor: 'PV-20', descripcion: 'Zona de cobertura creada o cambiada (también la que pierde un barrio).' },
  'catalogo.cambiado': { carga: { entidad: 'string', id: 'string' }, productor: 'PV-20', descripcion: 'Cambió un producto, una categoría o un tipo de servicio (`entidad`: "producto"|"categoria"|"servicio").' },
  'auditoria.registrada': { carga: { accion: 'string', entidad: 'string', entidadId: 'string|null' }, productor: 'PV-02', descripcion: 'La API base dejó en el registro de actividad la fila de un comando (una por comando).' },
  'ajuste.cambiado': { carga: { clave: 'string', anterior: 'any', nuevo: 'any', vigenteDesde: 'string' }, productor: 'PV-20', descripcion: 'Una regla cambió; afecta solo a lo que se programe desde `vigenteDesde`.' },

  // ── Ventas y clientes ────────────────────────────────────────────────────
  'sincronizacion.iniciada': { carga: { sincronizacionId: 'string', conectorId: 'string', corte: 'string|null', manual: 'boolean' }, productor: 'PV-17', descripcion: 'Empezó la lectura de un corte de ventas o cumpleaños.' },
  'sincronizacion.completada': { carga: { sincronizacionId: 'string', conectorId: 'string', creados: 'number', actualizados: 'number', rechazados: 'number' }, productor: 'PV-17', descripcion: 'Terminó una sincronización, con o sin advertencias.' },
  'sincronizacion.fallida': { carga: { sincronizacionId: 'string', conectorId: 'string', causa: 'string', reintentoEn: 'string|null' }, productor: 'PV-17', descripcion: 'Una sincronización falló; puede programar reintento.' },
  'compra.registrada': { carga: { compraId: 'string', clienteId: 'string|null', ventaMostrador: 'boolean', productosKit: 'lista', total: 'number', origen: 'string' }, productor: 'PV-17', descripcion: 'Entró una factura (sincronizada, cargada a mano o registrada en mostrador por PV-10). Dispara seguimientos, beneficios y atribución.' },
  'compra.ajustada': { carga: { compraId: 'string', referenciaId: 'string|null', tipoDocumento: 'string', total: 'number' }, productor: 'PV-17', descripcion: 'Entró una nota crédito o devolución; ajusta, no dispara.' },
  'cliente.creado': { carga: { clienteId: 'string', origen: 'string' }, productor: 'PV-10', descripcion: 'Alta de cliente (también la emite PV-17 al crear clientes desde ventas).' },
  'cliente.actualizado': { carga: { clienteId: 'string', campos: 'lista' }, productor: 'PV-10', descripcion: 'Cambió un dato de la ficha.' },
  'cliente.fusionado': { carga: { origenId: 'string', destinoId: 'string', deshacerHasta: 'string' }, productor: 'PV-10', descripcion: 'Dos fichas se fusionaron (reversible).' },
  'cliente.fusion-deshecha': { carga: { origenId: 'string', destinoId: 'string' }, productor: 'PV-10', descripcion: 'Se deshizo una fusión.' },
  'consentimiento.cambiado': { carga: { clienteId: 'string', proposito: 'string', estado: 'string', origen: 'string' }, productor: 'PV-10', descripcion: 'Cambió una autorización (mostrador, ficha, página de preferencias o respuesta por WhatsApp).' },
  'baja.registrada': { carga: { clienteId: 'string', nivel: 'string', origen: 'string' }, productor: 'PV-10', descripcion: 'El cliente pidió no recibir promociones o nada. PV-11 la emite si llega por palabra clave o botón; PV-16 desde preferencias.' },
  'identidad.vinculada': { carga: { clienteId: 'string', contactoId: 'string?', compraId: 'string?', modo: 'string' }, productor: 'PV-10', descripcion: 'Un contacto o una compra quedó ligado a un cliente (automático o manual).' },
  'revision.creada': { carga: { casoId: 'string', tipo: 'string' }, productor: 'PV-10', descripcion: 'Nuevo caso en «Revisión de datos» (cualquier manejador lo crea con la función de PV-10).' },
  'revision.resuelta': { carga: { casoId: 'string', resolucion: 'string' }, productor: 'PV-10', descripcion: 'Se resolvió o descartó un caso.' },
  'acuario.guardado': { carga: { acuarioId: 'string', clienteId: 'string', nuevo: 'boolean' }, productor: 'PV-10', descripcion: 'Alta o cambio de un acuario (también PV-15 al corregir medidas).' },
  'nota.creada': { carga: { notaId: 'string', clienteId: 'string', menciones: 'lista' }, productor: 'PV-10', descripcion: 'Nota interna en la ficha.' },
  'historico.reanudado': { carga: { expedienteId: 'string', clienteId: 'string', seguimientoId: 'string' }, productor: 'PV-10', descripcion: 'Una persona confirmó reanudar un seguimiento importado del tablero anterior.' },

  // ── Mensajería ───────────────────────────────────────────────────────────
  'conversacion.creada': { carga: { conversacionId: 'string', clienteId: 'string|null', canal: 'string' }, productor: 'PV-11', descripcion: 'Primer mensaje de un contacto o primera salida hacia él.' },
  'conversacion.asignada': { carga: { conversacionId: 'string', usuarioId: 'string|null' }, productor: 'PV-11', descripcion: 'Se tomó, reasignó o devolvió a la cola.' },
  'conversacion.clasificada': { carga: { conversacionId: 'string', intencion: 'string', resumen: 'string' }, productor: 'PV-11', descripcion: 'El asistente clasificó y resumió.' },
  'conversacion.anotada': { carga: { conversacionId: 'string', mensajeId: 'string' }, productor: 'PV-11', descripcion: 'Nota interna en el hilo (no sale al cliente).' },
  'conversacion.cerrada': { carga: { conversacionId: 'string', clienteId: 'string|null' }, productor: 'PV-11', descripcion: 'Se cerró; reanuda los seguimientos pausados por respuesta.' },
  'mensaje.programado': { carga: { mensajeId: 'string', clienteId: 'string|null', origen: 'string', programadoPara: 'string' }, productor: 'PV-11', descripcion: 'Un mensaje entró a la cola de salida (lo pide cualquier módulo con `mensajeria.enviar`).' },
  'mensaje.retenido': { carga: { mensajeId: 'string', motivo: 'string', liberarEn: 'string|null' }, productor: 'PV-11', descripcion: 'Retenido por horario, tope, consentimiento, ventana o plantilla no aprobada.' },
  'mensaje.enviado': { carga: { mensajeId: 'string', clienteId: 'string|null', origen: 'string', origenId: 'string|null' }, productor: 'PV-11', descripcion: 'El proveedor lo aceptó y salió (estado `enviado`; no es entrega).' },
  'mensaje.entregado': { carga: { mensajeId: 'string', clienteId: 'string|null', origen: 'string', origenId: 'string|null' }, productor: 'PV-11', descripcion: 'Acuse de entrega. Abre la ventana de atribución de ventas.' },
  'mensaje.leido': { carga: { mensajeId: 'string', clienteId: 'string|null' }, productor: 'PV-11', descripcion: 'Acuse de lectura.' },
  'mensaje.fallido': { carga: { mensajeId: 'string', codigo: 'string', definitivo: 'boolean', reintentoEn: 'string|null' }, productor: 'PV-11', descripcion: 'Fallo de envío con su política de reintento.' },
  'mensaje.recibido': { carga: { mensajeId: 'string', conversacionId: 'string', clienteId: 'string|null', canal: 'string' }, productor: 'PV-11', descripcion: 'Entró un mensaje del cliente (teléfono simulado o ATIA). Abre la ventana de 24 h y pausa sus seguimientos.' },
  'mensaje.boton-pulsado': { carga: { mensajeId: 'string', clienteId: 'string|null', boton: 'string', valor: 'string|null' }, productor: 'PV-11', descripcion: 'Respuesta rápida pulsada («Elegir fecha», «No recibir promociones», encuesta…).' },
  'plantilla.estado-cambiado': { carga: { plantillaId: 'string', de: 'string', a: 'string', motivo: 'string|null' }, productor: 'PV-11', descripcion: 'Revisión simulada: en revisión, aprobada, rechazada, recategorizada o pausada.' },

  // ── Seguimientos ─────────────────────────────────────────────────────────
  'seguimiento.publicado': { carga: { seguimientoId: 'string', version: 'number' }, productor: 'PV-12', descripcion: 'Nueva versión publicada.' },
  'seguimiento.estado-cambiado': { carga: { seguimientoId: 'string', estado: 'string' }, productor: 'PV-12', descripcion: 'Activado o pausado entero.' },
  'inscripcion.creada': { carga: { inscripcionId: 'string', seguimientoId: 'string', clienteId: 'string', compraId: 'string|null' }, productor: 'PV-12', descripcion: 'Un cliente entró a un seguimiento.' },
  'inscripcion.pausada': { carga: { inscripcionId: 'string', clienteId: 'string', motivo: 'string' }, productor: 'PV-12', descripcion: 'Pausa por respuesta, persona o seguimiento pausado.' },
  'inscripcion.reanudada': { carga: { inscripcionId: 'string', clienteId: 'string' }, productor: 'PV-12', descripcion: 'Se reanudó.' },
  'inscripcion.terminada': { carga: { inscripcionId: 'string', clienteId: 'string', estado: 'string', motivo: 'string|null' }, productor: 'PV-12', descripcion: 'Completada, objetivo cumplido, baja o interrumpida.' },
  'paso.ejecutado': { carga: { pasoEjecutadoId: 'string', inscripcionId: 'string', pasoId: 'string', resultado: 'string' }, productor: 'PV-12', descripcion: 'Se ejecutó, omitió o retuvo un paso.' },

  // ── Ofertas, bonos y oportunidades ───────────────────────────────────────
  'oferta.guardada': { carga: { ofertaId: 'string', estado: 'string' }, productor: 'PV-13', descripcion: 'Borrador creado o editado, o enviado a aprobación.' },
  'oferta.aprobada': { carga: { ofertaId: 'string', aprobadaPor: 'string' }, productor: 'PV-13', descripcion: 'Administración aprobó.' },
  'oferta.programada': { carga: { ofertaId: 'string', programadaPara: 'string', destinatarios: 'number' }, productor: 'PV-13', descripcion: 'Quedó programada.' },
  'oferta.enviada': { carga: { ofertaId: 'string', enviados: 'number' }, productor: 'PV-13', descripcion: 'Terminó de poner en cola sus mensajes.' },
  'oferta.cancelada': { carga: { ofertaId: 'string', motivo: 'string|null' }, productor: 'PV-13', descripcion: 'Cancelada antes del envío.' },
  'bono.emitido': { carga: { bonoId: 'string', clienteId: 'string', motivo: 'string', validoHasta: 'string' }, productor: 'PV-13', descripcion: 'Bono emitido (cumpleaños, oferta o servicio). PV-12 lo emite con la función de PV-13 en su paso «bono».' },
  'bono.canjeado': { carga: { bonoId: 'string', clienteId: 'string', compraId: 'string|null', documento: 'string|null' }, productor: 'PV-13', descripcion: 'Canje en mostrador.' },
  'bono.canje-deshecho': { carga: { bonoId: 'string', clienteId: 'string', estado: 'string' }, productor: 'PV-13', descripcion: 'Se deshizo un canje marcado por error; el bono vuelve a vigente (o vencido si ya pasó su fecha).' },
  'segmento.guardado': { carga: { segmentoId: 'string' }, productor: 'PV-13', descripcion: 'Segmento creado o editado en Ofertas.' },
  'bono.vencido': { carga: { bonoId: 'string', clienteId: 'string' }, productor: 'PV-13', descripcion: 'Venció sin canje.' },
  'oportunidad.creada': { carga: { oportunidadId: 'string', clienteId: 'string', tipo: 'string' }, productor: 'PV-13', descripcion: 'Reposición, reactivación, incluido sin usar o producto sugerido.' },
  'oportunidad.actualizada': { carga: { oportunidadId: 'string', estado: 'string' }, productor: 'PV-13', descripcion: 'Contactada, convertida, pospuesta o descartada.' },

  // ── Servicios ────────────────────────────────────────────────────────────
  'solicitud.creada': { carga: { solicitudId: 'string', clienteId: 'string', origen: 'string' }, productor: 'PV-14', descripcion: 'Nueva tarjeta en el tablero de solicitudes.' },
  'solicitud.movida': { carga: { solicitudId: 'string', de: 'string', a: 'string', motivo: 'string|null' }, productor: 'PV-14', descripcion: 'Cambio de columna del tablero.' },
  'beneficio.creado': { carga: { beneficioId: 'string', clienteId: 'string', acuarioId: 'string', validoHasta: 'string' }, productor: 'PV-14', descripcion: 'Mantenimiento incluido por la compra de un kit de acuario.' },
  'beneficio.actualizado': { carga: { beneficioId: 'string', estado: 'string' }, productor: 'PV-14', descripcion: 'Reservado, usado o vencido.' },
  'enlace.emitido': { carga: { enlaceId: 'string', token: 'string', tipo: 'string', clienteId: 'string', validoHasta: 'string|null' }, productor: 'PV-14', descripcion: 'Enlace personal de reserva (PV-15 emite los de reporte; PV-10 los de preferencias; PV-12 los de bono de cumpleaños).' },
  'cita.reservada': { carga: { citaId: 'string', clienteId: 'string', tecnicoId: 'string|null', inicio: 'string', origen: 'string' }, productor: 'PV-14', descripcion: 'Reserva desde el equipo, el enlace público (PV-16 llama al comando de PV-14), el plan o la lista de espera.' },
  'cita.reprogramada': { carga: { citaId: 'string', inicioAnterior: 'string', inicio: 'string', tecnicoId: 'string|null' }, productor: 'PV-14', descripcion: 'Cambio de hora o técnico; anula y reprograma los avisos.' },
  'cita.cancelada': { carga: { citaId: 'string', clienteId: 'string', motivo: 'string|null', inicio: 'string' }, productor: 'PV-14', descripcion: 'Cancelada; libera el cupo para la lista de espera.' },
  'cita.estado-cambiado': { carga: { citaId: 'string', de: 'string', a: 'string' }, productor: 'PV-15', descripcion: 'El técnico marca «en camino», «en curso», realizada o fallida (PV-14 marca «confirmada»).' },
  'disponibilidad.guardada': { carga: { tecnicoId: 'string', desde: 'string', hasta: 'string' }, productor: 'PV-14', descripcion: 'Se guardó la disponibilidad o un bloqueo de un técnico para un periodo (PV-15 usa el mismo comando).' },
  'espera.actualizada': { carga: { esperaId: 'string', estado: 'string', citaId: 'string|null' }, productor: 'PV-14', descripcion: 'Entrada a la lista, cupo ofrecido, asignado o retirado.' },
  'plan.actualizado': { carga: { planId: 'string', clienteId: 'string', estado: 'string' }, productor: 'PV-14', descripcion: 'Alta o cambio de un plan de mantenimiento.' },
  'encargo.actualizado': { carga: { encargoId: 'string', clienteId: 'string', estado: 'string' }, productor: 'PV-14', descripcion: 'Encargo de alimento vivo pedido, cerrado o con llegada registrada.' },
  'reporte.guardado': { carga: { reporteId: 'string', citaId: 'string', estado: 'string' }, productor: 'PV-15', descripcion: 'Borrador o pendiente de subida (sin conexión).' },
  'reporte.enviado': { carga: { reporteId: 'string', citaId: 'string', clienteId: 'string', acuarioId: 'string', resultado: 'string', frecuenciaRecomendadaDias: 'number|null' }, productor: 'PV-15', descripcion: 'Reporte completo enviado; dispara invitación a reservar y encuesta.' },
  'encuesta.respondida': { carga: { reporteId: 'string', clienteId: 'string', respuesta: 'string' }, productor: 'PV-16', descripcion: 'Encuesta de un toque (página del reporte o botón de WhatsApp vía PV-11).' },
  'producto.solicitado': { carga: { reporteId: 'string', clienteId: 'string', productoId: 'string' }, productor: 'PV-16', descripcion: '«Lo quiero» en el reporte público.' },

  // ── Trabajo interno ──────────────────────────────────────────────────────
  'tarea.creada': { carga: { tareaId: 'string', tipo: 'string', asignadaA: 'string|null', clienteId: 'string|null' }, productor: 'PV-10', descripcion: 'Tarea creada por una persona o un manejador (todos usan la función de PV-10).' },
  'tarea.actualizada': { carga: { tareaId: 'string', estado: 'string', asignadaA: 'string|null' }, productor: 'PV-10', descripcion: 'Tomada, reasignada, hecha o descartada (PV-19 también, desde Hoy, con el mismo comando).' },
  'relevo.publicado': { carga: { relevoId: 'string', autorId: 'string', turno: 'string' }, productor: 'PV-19', descripcion: 'Nota de cambio de turno.' },
  'notificacion.creada': { carga: { notificacionId: 'string', usuarioId: 'string|null', rol: 'string|null', tipo: 'string' }, productor: 'PV-05', descripcion: 'Aviso en el centro de notificaciones.' },

  // ── Conexiones ───────────────────────────────────────────────────────────
  'conector.estado-cambiado': { carga: { conectorId: 'string', de: 'string', a: 'string', causa: 'string|null' }, productor: 'PV-02', descripcion: 'Conectado, degradado, desconectado o configurando (lo emite el conector base).' },
  'conector.fallo': { carga: { conectorId: 'string', operacion: 'string', codigo: 'string', intento: 'number', definitivo: 'boolean' }, productor: 'PV-02', descripcion: 'Una operación falló tras reintentos o de forma definitiva; crea alerta.' },
  'conector.cola-vaciada': { carga: { conectorId: 'string', procesados: 'number' }, productor: 'PV-02', descripcion: 'Al reconectar se vació la cola de salida.' },
  'archivo.subido': { carga: { archivoId: 'string', referencia: 'objeto|null' }, productor: 'PV-17', descripcion: 'Foto u otro archivo guardado por el conector de archivos.' },

  // ── Resultados ───────────────────────────────────────────────────────────
  'resumen.generado': { carga: { semana: 'string', destinatarios: 'lista' }, productor: 'PV-18', descripcion: 'Resumen semanal al dueño generado (bandeja simulada).' },
  'exportacion.realizada': { carga: { recurso: 'string', filas: 'number', formato: 'string' }, productor: 'PV-18', descripcion: 'Exportación con datos personales; queda en auditoría.' },
};

/** @typedef {keyof typeof EVENTOS} NombreEvento */
export const NOMBRES_EVENTO = Object.freeze(Object.keys(EVENTOS));

/**
 * Valida nombre y carga contra el catálogo.
 * @param {string} nombre @param {Record<string, any>} carga
 * @returns {{ok:true}|{ok:false, errores:string[]}}
 */
export function validarEvento(nombre, carga) {
  const def = EVENTOS[nombre];
  if (!def) return { ok: false, errores: [`Evento fuera del catálogo: ${nombre}`] };
  const errores = [];
  for (const [campo, tipo] of Object.entries(def.carga)) {
    const opcional = tipo.endsWith('?');
    const admiteNulo = tipo.includes('|null');
    const base = tipo.replace('?', '').replace('|null', '');
    const v = carga?.[campo];
    if (v === undefined) { if (!opcional) errores.push(`Falta ${campo}`); continue; }
    if (v === null) { if (!admiteNulo && !opcional) errores.push(`${campo} no admite null`); continue; }
    if (base === 'any') continue;
    if (base === 'lista' && !Array.isArray(v)) errores.push(`${campo} debe ser lista`);
    else if (base === 'objeto' && (typeof v !== 'object' || Array.isArray(v))) errores.push(`${campo} debe ser objeto`);
    else if (['string', 'number', 'boolean'].includes(base) && typeof v !== base) errores.push(`${campo} debe ser ${base}`);
  }
  for (const campo of Object.keys(carga || {})) if (!(campo in def.carga)) errores.push(`Campo no declarado en ${nombre}: ${campo}`);
  return errores.length ? { ok: false, errores } : { ok: true };
}
