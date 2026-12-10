// @ts-check
/**
 * Reglas configurables con su valor por defecto. ÚNICO ESCRITOR: coordinador (PV-00).
 *
 * Las reglas abiertas no se muestran como «decisiones»: cada una tiene aquí un valor por defecto
 * razonable que se edita en Ajustes (PV-20). Rige la sección 6 del plan maestro; donde no dice nada,
 * el análisis 02 §7 y, en su defecto, el análisis temático indicado en `procedencia`.
 * `procedencia: 'coordinador'` marca valores que ningún análisis fijaba y decidió PV-00.
 * Todo es propuesta del equipo; nada está aprobado por el cliente.
 *
 * Uso en el servidor: `leerAjuste(t, clave)` (PV-02) devuelve el valor guardado o el defecto.
 * Un cambio solo afecta a lo que se programe después (`vigenteDesde`).
 */

/**
 * @typedef {'entero'|'porcentaje'|'pesos'|'booleano'|'hora'|'texto'|'opcion'|'lista-texto'|'lista-hora'|'lista-entero'|'franja'|'horario-semanal'|'objeto'} TipoAjuste
 * @typedef {{
 *   clave: string, grupo: string, etiqueta: string, tipo: TipoAjuste, defecto: any,
 *   rango?: {min:number, max:number}, opciones?: {valor:string, etiqueta:string}[], unidad?: string,
 *   ayuda: string, editable: boolean, procedencia: string
 * }} DefAjuste
 */

export const GRUPOS_AJUSTE = {
  tienda: 'Tienda',
  horarios: 'Horarios de envío',
  mensajeria: 'Mensajes automáticos',
  consentimiento: 'Autorizaciones y bajas',
  seguimientos: 'Seguimientos',
  cumpleanos: 'Cumpleaños',
  ventas: 'Ventas y conciliación',
  servicios: 'Servicios a domicilio',
  agenda: 'Agenda',
  reportes: 'Reporte de visita',
  ofertas: 'Ofertas',
  segmentos: 'Segmentos y recompra',
  alertas: 'Alertas',
  whatsapp: 'WhatsApp',
  resultados: 'Resultados',
  equipo: 'Equipo y acceso',
};

const SEMANA = ['lun', 'mar', 'mie', 'jue', 'vie', 'sab', 'dom'];
const DIAS = SEMANA.map((d, i) => ({ valor: d, etiqueta: ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'][i] }));

/** @type {DefAjuste[]} */
export const AJUSTES = [
  // ── Tienda ───────────────────────────────────────────────────────────────
  { clave: 'tienda.nombre', grupo: 'tienda', etiqueta: 'Nombre comercial', tipo: 'texto', defecto: 'MR. PEZ', ayuda: 'Aparece en las páginas del cliente y en las plantillas.', editable: true, procedencia: 'coordinador' },
  { clave: 'tienda.ciudad', grupo: 'tienda', etiqueta: 'Ciudad', tipo: 'texto', defecto: 'Santa Marta', ayuda: 'Ciudad de la tienda y de la cobertura a domicilio.', editable: true, procedencia: 'plan §8' },
  { clave: 'tienda.zonaHoraria', grupo: 'tienda', etiqueta: 'Zona horaria', tipo: 'texto', defecto: 'America/Bogota', ayuda: 'Todas las horas se calculan en hora de Colombia, sin horario de verano.', editable: false, procedencia: 'análisis 09' },

  // ── Horarios de envío ────────────────────────────────────────────────────
  { clave: 'horarios.publicidad', grupo: 'horarios', etiqueta: 'Horario legal para publicidad', tipo: 'horario-semanal', defecto: { lun: [['07:00', '19:00']], mar: [['07:00', '19:00']], mie: [['07:00', '19:00']], jue: [['07:00', '19:00']], vie: [['07:00', '19:00']], sab: [['08:00', '15:00']], dom: [] }, ayuda: 'Ofertas, cumpleaños e invitaciones solo salen en este horario y nunca en domingo ni festivo (Ley 2300 de 2023). Lo que caiga fuera espera a la siguiente hora permitida.', editable: false, procedencia: 'plan §6' },
  { clave: 'horarios.servicio', grupo: 'horarios', etiqueta: 'Horario de mensajes de servicio', tipo: 'franja', defecto: { inicio: '07:00', fin: '19:00' }, ayuda: 'Bienvenidas, confirmaciones, recordatorios y reportes salen en esta franja cualquier día.', editable: true, procedencia: 'plan §6' },
  { clave: 'horarios.turnos', grupo: 'horarios', etiqueta: 'Turnos de atención', tipo: 'objeto', defecto: { manana: { inicio: '08:00', fin: '13:30' }, tarde: { inicio: '13:30', fin: '19:00' } }, ayuda: 'Sirve para la nota de relevo y para repartir la cola compartida.', editable: true, procedencia: 'coordinador' },

  // ── Mensajes automáticos ─────────────────────────────────────────────────
  { clave: 'mensajeria.maxAutomaticosPorDia', grupo: 'mensajeria', etiqueta: 'Mensajes automáticos por cliente al día', tipo: 'entero', defecto: 1, rango: { min: 1, max: 3 }, ayuda: 'Si dos seguimientos coinciden, sale el de mayor prioridad y el otro pasa al día siguiente.', editable: true, procedencia: 'plan §6' },
  { clave: 'mensajeria.maxPublicidadPorMes', grupo: 'mensajeria', etiqueta: 'Mensajes de publicidad por cliente al mes', tipo: 'entero', defecto: 4, rango: { min: 0, max: 8 }, ayuda: 'Incluye el cumpleaños, las ofertas y las invitaciones a reservar.', editable: true, procedencia: 'plan §6' },
  { clave: 'mensajeria.invitacionesSonPublicidad', grupo: 'mensajeria', etiqueta: 'Las invitaciones a reservar cuentan como publicidad', tipo: 'booleano', defecto: true, ayuda: 'Exigen autorización de promociones, cuentan para el tope y respetan el horario legal.', editable: false, procedencia: 'plan §6' },
  { clave: 'mensajeria.respuestaPausaSeguimiento', grupo: 'mensajeria', etiqueta: 'Una respuesta del cliente pausa su seguimiento', tipo: 'booleano', defecto: true, ayuda: 'Además crea la tarea «Tomar conversación». El seguimiento se reanuda al cerrar la conversación.', editable: false, procedencia: 'plan §6' },
  { clave: 'mensajeria.reintentoSinRespuestaDias', grupo: 'mensajeria', etiqueta: 'Reintento si no responde a una invitación', tipo: 'entero', defecto: 3, rango: { min: 0, max: 14 }, unidad: 'días', ayuda: 'Un solo reintento; después se crea una tarea de llamada. 0 desactiva el reintento.', editable: true, procedencia: 'análisis 02' },

  // ── Autorizaciones y bajas ───────────────────────────────────────────────
  { clave: 'consentimiento.propositos', grupo: 'consentimiento', etiqueta: 'Autorizaciones por cliente', tipo: 'lista-texto', defecto: ['servicio', 'promociones'], ayuda: 'Mensajes de servicio y promociones se autorizan por separado, con fecha y origen.', editable: false, procedencia: 'plan §6' },
  { clave: 'consentimiento.baseHistorica', grupo: 'consentimiento', etiqueta: 'Clientes de la base histórica', tipo: 'opcion', defecto: 'sin-promociones', opciones: [{ valor: 'sin-promociones', etiqueta: 'Sin autorización de promociones hasta que la den' }], ayuda: 'Los clientes importados reciben mensajes de servicio, pero no publicidad, hasta que autoricen.', editable: false, procedencia: 'plan §6' },
  { clave: 'consentimiento.nivelesBaja', grupo: 'consentimiento', etiqueta: 'Niveles de baja', tipo: 'lista-texto', defecto: ['promociones', 'todo'], ayuda: '«Promociones» corta ofertas, cumpleaños e invitaciones. «Todo» corta también el acompañamiento; los avisos de una cita o un reporte en curso se mantienen.', editable: false, procedencia: 'plan §6' },
  { clave: 'consentimiento.palabrasBaja', grupo: 'consentimiento', etiqueta: 'Palabras que registran una baja', tipo: 'lista-texto', defecto: ['BAJA', 'NO MAS', 'NO MÁS', 'PARAR', 'STOP'], ayuda: 'Si el cliente escribe una de estas palabras, se registra la baja de promociones y se le confirma.', editable: true, procedencia: 'análisis 04' },

  // ── Seguimientos ─────────────────────────────────────────────────────────
  { clave: 'seguimientos.inicioAcompanamiento', grupo: 'seguimientos', etiqueta: 'Inicio del acompañamiento', tipo: 'opcion', defecto: 'instalacion-si-agendada', opciones: [{ valor: 'instalacion-si-agendada', etiqueta: 'Fecha de la factura o, si hay instalación agendada, fecha de la instalación' }, { valor: 'factura', etiqueta: 'Siempre la fecha de la factura' }], ayuda: 'Marca el día cero del calendario de mensajes.', editable: true, procedencia: 'plan §6' },
  { clave: 'seguimientos.calendarioPeceraBettera', grupo: 'seguimientos', etiqueta: 'Calendario «Pecera y bettera»', tipo: 'objeto', defecto: { dias: [3, 12, 24], meses: [2, 3, 4] }, ayuda: 'Bienvenida, días 3, 12 y 24, y un producto por mes del 2 al 4.', editable: true, procedencia: 'análisis 02' },
  { clave: 'seguimientos.calendarioAcuario', grupo: 'seguimientos', etiqueta: 'Calendario «Acuario»', tipo: 'objeto', defecto: { semanas: [1, 2, 3], meses: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], aniversarioMes: 12 }, ayuda: 'Bienvenida, semanas 1 a 3, mes 1 y un producto por mes hasta el 12; al año, aniversario con invitación al mantenimiento.', editable: true, procedencia: 'análisis 04' },
  { clave: 'seguimientos.unaInscripcionPorFamilia', grupo: 'seguimientos', etiqueta: 'Un acompañamiento activo por familia de kit', tipo: 'booleano', defecto: true, ayuda: 'Si el cliente ya está en el acompañamiento de esa familia, no se reinscribe y se avisa al equipo.', editable: true, procedencia: 'análisis 04' },
  { clave: 'seguimientos.ventaAntiguaDias', grupo: 'seguimientos', etiqueta: 'Antigüedad máxima de una venta para inscribir', tipo: 'entero', defecto: 3, rango: { min: 1, max: 30 }, unidad: 'días', ayuda: 'Una venta que llega con más antigüedad pasa a «Revisión de datos» en lugar de disparar la bienvenida.', editable: true, procedencia: 'análisis 04' },
  { clave: 'seguimientos.invitacionesSonPasos', grupo: 'seguimientos', etiqueta: 'Las invitaciones a mantenimiento son pasos de seguimiento', tipo: 'booleano', defecto: true, ayuda: 'Servicios aporta la elegibilidad y el enlace; el envío lo hace el seguimiento, así ninguna invitación sale dos veces.', editable: false, procedencia: 'plan §6' },

  // ── Cumpleaños ───────────────────────────────────────────────────────────
  { clave: 'cumpleanos.horaEnvio', grupo: 'cumpleanos', etiqueta: 'Hora de la felicitación', tipo: 'hora', defecto: '09:00', ayuda: 'Solo a clientes con autorización de promociones.', editable: true, procedencia: 'plan §6' },
  { clave: 'cumpleanos.diaNoHabil', grupo: 'cumpleanos', etiqueta: 'Si cae en domingo o festivo', tipo: 'opcion', defecto: 'anterior', opciones: [{ valor: 'anterior', etiqueta: 'Enviar el día hábil anterior' }, { valor: 'siguiente', etiqueta: 'Enviar el día hábil siguiente' }], ayuda: 'La publicidad no puede salir en domingo ni festivo.', editable: true, procedencia: 'plan §6' },
  { clave: 'cumpleanos.bonoPorcentaje', grupo: 'cumpleanos', etiqueta: 'Descuento del bono de cumpleaños', tipo: 'porcentaje', defecto: 15, rango: { min: 5, max: 30 }, unidad: '%', ayuda: 'Bono con código único para una compra.', editable: true, procedencia: 'análisis 02' },
  { clave: 'cumpleanos.vigencia', grupo: 'cumpleanos', etiqueta: 'Vigencia del bono', tipo: 'objeto', defecto: { hastaFinDeMes: true, ultimosDiasDelMes: 7, extenderHastaDia: 7 }, ayuda: 'Vale hasta fin de mes; si el cumpleaños cae en los últimos 7 días del mes, hasta el día 7 del mes siguiente a las 23:59.', editable: true, procedencia: 'plan §6' },
  { clave: 'cumpleanos.29defebrero', grupo: 'cumpleanos', etiqueta: 'Cumpleaños del 29 de febrero', tipo: 'opcion', defecto: '28-feb', opciones: [{ valor: '28-feb', etiqueta: 'Celebrar el 28 de febrero en años no bisiestos' }, { valor: '1-mar', etiqueta: 'Celebrar el 1 de marzo' }], ayuda: 'Solo aplica en años no bisiestos.', editable: true, procedencia: 'análisis 02' },
  { clave: 'cumpleanos.recordatorioAntesDeVencer', grupo: 'cumpleanos', etiqueta: 'Recordatorio antes de vencer el bono', tipo: 'entero', defecto: 5, rango: { min: 0, max: 14 }, unidad: 'días', ayuda: 'Aviso interno en Hoy para recordarlo en mostrador. 0 lo desactiva.', editable: true, procedencia: 'análisis 04' },
  { clave: 'cumpleanos.horaLectura', grupo: 'cumpleanos', etiqueta: 'Lectura diaria del listado de cumpleaños', tipo: 'hora', defecto: '18:30', ayuda: 'Se lee de la carpeta de informes; las filas sin un único candidato van a «Revisión de datos».', editable: true, procedencia: 'análisis 02' },

  // ── Ventas y conciliación ────────────────────────────────────────────────
  { clave: 'ventas.cortes', grupo: 'ventas', etiqueta: 'Cortes de ventas', tipo: 'lista-hora', defecto: ['13:30', '18:30'], ayuda: 'Horas a las que el sistema de facturación deja los informes en la carpeta.', editable: true, procedencia: 'análisis 03' },
  { clave: 'ventas.retrasoLecturaMin', grupo: 'ventas', etiqueta: 'Espera tras el corte antes de leer', tipo: 'entero', defecto: 5, rango: { min: 0, max: 60 }, unidad: 'minutos', ayuda: 'Margen para que los archivos terminen de copiarse.', editable: true, procedencia: 'análisis 03' },
  { clave: 'ventas.reintento', grupo: 'ventas', etiqueta: 'Reintentos si falta un informe', tipo: 'objeto', defecto: { cadaMin: 30, duranteMin: 120 }, ayuda: 'Se reintenta cada 30 minutos durante 2 horas y después queda una alerta.', editable: true, procedencia: 'análisis 03' },
  { clave: 'ventas.alertaCorteFaltanteMin', grupo: 'ventas', etiqueta: 'Alerta si un corte no llega', tipo: 'entero', defecto: 45, rango: { min: 15, max: 240 }, unidad: 'minutos', ayuda: 'Minutos después del corte para avisar en Hoy y en Conexiones.', editable: true, procedencia: 'análisis 07' },
  { clave: 'ventas.tercerosGenericos', grupo: 'ventas', etiqueta: 'Compradores genéricos', tipo: 'lista-texto', defecto: ['CONSUMIDOR FINAL'], ayuda: 'Ventas de mostrador: suman en ventas, pero no crean cliente ni reciben mensajes.', editable: true, procedencia: 'plan §6' },
  { clave: 'ventas.atribucionDias', grupo: 'ventas', etiqueta: 'Ventana de ventas asociadas', tipo: 'entero', defecto: 14, rango: { min: 3, max: 30 }, unidad: 'días', ayuda: 'Una compra cuenta como asociada si llega en estos días tras un mensaje entregado. Los bonos canjeados siempre cuentan.', editable: true, procedencia: 'plan §6' },
  { clave: 'ventas.vinculoAutomatico', grupo: 'ventas', etiqueta: 'Vinculación automática de compradores', tipo: 'opcion', defecto: 'documento', opciones: [{ valor: 'documento', etiqueta: 'Solo por número de documento con un único candidato' }], ayuda: 'Por nombre nunca se vincula solo: el caso va a «Revisión de datos».', editable: false, procedencia: 'análisis 02' },
  { clave: 'ventas.equivalenciasSerie', grupo: 'ventas', etiqueta: 'Equivalencias de serie', tipo: 'objeto', defecto: [{ de: 'FV', a: 'FEV', activa: false }, { de: 'NCCL', a: 'NCCL', activa: false }], ayuda: 'Prefijos que el sistema de facturación usa para el mismo documento. Las activa Administración.', editable: true, procedencia: 'análisis 03' },
  { clave: 'ventas.deshacerFusionDias', grupo: 'ventas', etiqueta: 'Plazo para deshacer una fusión', tipo: 'entero', defecto: 30, rango: { min: 1, max: 90 }, unidad: 'días', ayuda: 'Durante este plazo se puede separar de nuevo dos fichas fusionadas.', editable: true, procedencia: 'análisis 03' },
  { clave: 'ventas.historicoSoloConsulta', grupo: 'ventas', etiqueta: 'Expediente del tablero anterior', tipo: 'booleano', defecto: true, ayuda: 'Se importa solo como consulta: no crea tareas ni envía mensajes. Reanudar un seguimiento exige confirmación.', editable: false, procedencia: 'análisis 02' },

  // ── Servicios a domicilio ────────────────────────────────────────────────
  { clave: 'servicios.incluidosPorKit', grupo: 'servicios', etiqueta: 'Mantenimientos incluidos por kit de acuario', tipo: 'entero', defecto: 1, rango: { min: 0, max: 3 }, ayuda: 'No aplica a peceras ni betteras.', editable: true, procedencia: 'plan §6' },
  { clave: 'servicios.incluidoVigenciaDias', grupo: 'servicios', etiqueta: 'Vigencia del mantenimiento incluido', tipo: 'entero', defecto: 90, rango: { min: 30, max: 365 }, unidad: 'días', ayuda: 'Desde la compra del kit.', editable: true, procedencia: 'plan §6' },
  { clave: 'servicios.enlaceVigenciaDias', grupo: 'servicios', etiqueta: 'Vigencia del enlace de reserva', tipo: 'entero', defecto: 14, rango: { min: 1, max: 30 }, unidad: 'días', ayuda: 'El enlace es personal y deja de servir al reservar o al vencer.', editable: true, procedencia: 'plan §6' },
  { clave: 'servicios.verificarDireccion', grupo: 'servicios', etiqueta: 'Verificar la dirección antes de enviar el enlace', tipo: 'booleano', defecto: true, ayuda: 'Una dirección nueva o fuera de zona pasa a «Revisión de datos» para proteger al técnico.', editable: true, procedencia: 'plan §6' },
  { clave: 'servicios.cambioHastaHoras', grupo: 'servicios', etiqueta: 'El cliente puede reprogramar o cancelar hasta', tipo: 'entero', defecto: 24, rango: { min: 2, max: 72 }, unidad: 'horas antes', ayuda: 'Después debe escribir a la tienda.', editable: true, procedencia: 'análisis 02' },
  { clave: 'servicios.anticipacionMinHoras', grupo: 'servicios', etiqueta: 'Anticipación mínima para reservar por enlace', tipo: 'entero', defecto: 2, rango: { min: 0, max: 48 }, unidad: 'horas', ayuda: 'Con menos anticipación solo reserva el equipo.', editable: true, procedencia: 'análisis 05' },
  { clave: 'servicios.invitacionTrasVisitaDias', grupo: 'servicios', etiqueta: 'Invitación a repetir tras una visita', tipo: 'entero', defecto: 28, rango: { min: 7, max: 120 }, unidad: 'días', ayuda: 'Valor por defecto; el técnico recomienda la frecuencia de cada acuario y esa manda.', editable: true, procedencia: 'plan §4' },
  { clave: 'servicios.segundoRecordatorioSemanas', grupo: 'servicios', etiqueta: 'Segundo recordatorio si no reservó', tipo: 'entero', defecto: 8, rango: { min: 0, max: 16 }, unidad: 'semanas', ayuda: 'Desde la visita. 0 lo desactiva.', editable: true, procedencia: 'análisis 02' },
  { clave: 'servicios.invitacionMinDiasTrasVisita', grupo: 'servicios', etiqueta: 'Mínimo entre visita e invitación', tipo: 'entero', defecto: 7, rango: { min: 1, max: 30 }, unidad: 'días', ayuda: 'Si el reporte llega tarde, la invitación sale al día siguiente del reporte y nunca antes de este plazo.', editable: true, procedencia: 'análisis 05' },
  { clave: 'servicios.descuentoAcuarioAdicional', grupo: 'servicios', etiqueta: 'Descuento por acuario adicional en la misma visita', tipo: 'porcentaje', defecto: 10, rango: { min: 0, max: 50 }, unidad: '%', ayuda: 'Valor de demostración.', editable: true, procedencia: 'análisis 05' },
  { clave: 'servicios.planesFrecuenciasDias', grupo: 'servicios', etiqueta: 'Frecuencias de los planes', tipo: 'lista-entero', defecto: [30, 42, 60], ayuda: 'Mensual, cada 6 semanas o bimestral.', editable: true, procedencia: 'análisis 05' },
  { clave: 'servicios.planes', grupo: 'servicios', etiqueta: 'Propuesta de cupo del plan', tipo: 'objeto', defecto: { proponerAntesDias: 7, retenerCupoHoras: 48 }, ayuda: 'Siete días antes se propone y retiene un cupo durante 48 horas; sin respuesta, se libera.', editable: true, procedencia: 'análisis 05' },
  { clave: 'servicios.encargosCierre', grupo: 'servicios', etiqueta: 'Cierre semanal de encargos de alimento vivo', tipo: 'objeto', defecto: { dia: 'vie', hora: '17:00' }, ayuda: 'El aviso al cliente sale al registrar la llegada.', editable: true, procedencia: 'análisis 05' },

  // ── Agenda ───────────────────────────────────────────────────────────────
  { clave: 'agenda.visitaMin', grupo: 'agenda', etiqueta: 'Duración base de un mantenimiento', tipo: 'entero', defecto: 120, rango: { min: 30, max: 300 }, unidad: 'minutos', ayuda: 'Se ajusta por tipo de servicio y tamaño del acuario.', editable: true, procedencia: 'plan §6' },
  { clave: 'agenda.trasladoMin', grupo: 'agenda', etiqueta: 'Traslado entre visitas', tipo: 'entero', defecto: 30, rango: { min: 0, max: 120 }, unidad: 'minutos', ayuda: 'Se suma a cada visita al calcular los cupos.', editable: true, procedencia: 'plan §6' },
  { clave: 'agenda.trasladoEntreZonasMin', grupo: 'agenda', etiqueta: 'Traslado adicional entre zonas', tipo: 'entero', defecto: 0, rango: { min: 0, max: 120 }, unidad: 'minutos', ayuda: 'Minutos que se suman al traslado cuando dos visitas seguidas están en zonas distintas. Con 0, todas las visitas usan el mismo traslado.', editable: true, procedencia: 'coordinador' },
  { clave: 'agenda.ajustePorLitros', grupo: 'agenda', etiqueta: 'Ajuste de duración por tamaño', tipo: 'objeto', defecto: [{ hastaLitros: 60, minutos: -30 }, { hastaLitros: 150, minutos: 0 }, { hastaLitros: 300, minutos: 30 }, { hastaLitros: null, minutos: 60 }], ayuda: 'Minutos que se suman o restan a la duración base según los litros.', editable: true, procedencia: 'coordinador' },
  { clave: 'agenda.duracionPorTipo', grupo: 'agenda', etiqueta: 'Duración por tipo de servicio', tipo: 'objeto', defecto: { mantenimiento: 120, instalacion: 180, asesoria: 60 }, ayuda: 'La instalación usa la misma agenda con mayor duración.', editable: true, procedencia: 'análisis 05' },
  { clave: 'agenda.jornada', grupo: 'agenda', etiqueta: 'Jornada del equipo técnico', tipo: 'horario-semanal', defecto: { lun: [['08:00', '12:00'], ['14:00', '18:00']], mar: [['08:00', '12:00'], ['14:00', '18:00']], mie: [['08:00', '12:00'], ['14:00', '18:00']], jue: [['08:00', '12:00'], ['14:00', '18:00']], vie: [['08:00', '12:00'], ['14:00', '18:00']], sab: [['08:00', '12:00'], ['14:00', '18:00']], dom: [] }, ayuda: 'Base de la disponibilidad; cada técnico la ajusta en Servicios › Disponibilidad.', editable: true, procedencia: 'análisis 05' },
  { clave: 'agenda.cupoCadaMin', grupo: 'agenda', etiqueta: 'Inicio de cupos cada', tipo: 'entero', defecto: 30, rango: { min: 15, max: 120 }, unidad: 'minutos', ayuda: 'Granularidad de las horas que se ofrecen al cliente.', editable: true, procedencia: 'análisis 05' },
  { clave: 'agenda.capacidadHorasDia', grupo: 'agenda', etiqueta: 'Capacidad diaria por técnico', tipo: 'entero', defecto: 8, rango: { min: 2, max: 10 }, unidad: 'horas', ayuda: 'Para calcular la ocupación.', editable: true, procedencia: 'análisis 07' },
  { clave: 'agenda.sobrecargaPct', grupo: 'agenda', etiqueta: 'Alerta de sobrecarga', tipo: 'porcentaje', defecto: 90, rango: { min: 50, max: 100 }, unidad: '%', ayuda: 'Ocupación semanal a partir de la cual se avisa a coordinación.', editable: true, procedencia: 'análisis 07' },
  { clave: 'agenda.disponibilidadLimite', grupo: 'agenda', etiqueta: 'Disponibilidad de la semana siguiente cargada antes del', tipo: 'opcion', defecto: 'vie', opciones: DIAS, ayuda: 'Si falta, Hoy avisa a coordinación.', editable: true, procedencia: 'análisis 02' },
  { clave: 'agenda.esperaOfertaHoras', grupo: 'agenda', etiqueta: 'Tiempo para tomar un cupo liberado', tipo: 'entero', defecto: 2, rango: { min: 1, max: 24 }, unidad: 'horas', ayuda: 'El cupo cancelado se ofrece al primero de la lista de espera durante este tiempo.', editable: true, procedencia: 'análisis 05' },
  { clave: 'agenda.inasistencia', grupo: 'agenda', etiqueta: 'Cliente ausente', tipo: 'objeto', defecto: { esperaMin: 15, ausenciasParaConfirmar: 2, ventanaMeses: 6 }, ayuda: 'El técnico espera 15 minutos. A la segunda ausencia en 6 meses, la siguiente reserva la confirma Atención.', editable: true, procedencia: 'análisis 05' },
  { clave: 'agenda.recordatorioClienteHora', grupo: 'agenda', etiqueta: 'Recordatorio al cliente el día de la cita', tipo: 'hora', defecto: '07:30', ayuda: 'Mensaje de servicio con botones para confirmar o reprogramar.', editable: true, procedencia: 'plan §6' },
  { clave: 'agenda.recordatorioDiaAnteriorHora', grupo: 'agenda', etiqueta: 'Recordatorio al cliente el día anterior', tipo: 'hora', defecto: '18:00', ayuda: 'Mensaje de servicio la víspera de la visita, con botones para confirmar o pedir un cambio.', editable: true, procedencia: 'análisis 05' },
  { clave: 'agenda.avisoTecnicoAntesMin', grupo: 'agenda', etiqueta: 'Aviso al técnico antes de la visita', tipo: 'entero', defecto: 120, rango: { min: 15, max: 480 }, unidad: 'minutos', ayuda: 'Notificación en su vista móvil (y copia por chat interno si está activa).', editable: true, procedencia: 'análisis 02' },

  // ── Reporte de visita ────────────────────────────────────────────────────
  { clave: 'reportes.items', grupo: 'reportes', etiqueta: 'Lista de verificación', tipo: 'lista-texto', defecto: ['Calidad del agua', 'Filtración', 'Alimentación', 'Salud de los peces', 'Limpieza y decoración'], ayuda: 'Cada ítem se marca como correcto o con observación.', editable: true, procedencia: 'análisis 02' },
  { clave: 'reportes.plazoHoras', grupo: 'reportes', etiqueta: 'Plazo para enviar el reporte', tipo: 'entero', defecto: 24, rango: { min: 2, max: 72 }, unidad: 'horas', ayuda: 'Pasado el plazo, coordinación recibe una alerta.', editable: true, procedencia: 'análisis 02' },
  { clave: 'reportes.edicionHoras', grupo: 'reportes', etiqueta: 'El técnico puede corregir su reporte durante', tipo: 'entero', defecto: 24, rango: { min: 0, max: 72 }, unidad: 'horas', ayuda: 'Cada corrección guarda versión.', editable: true, procedencia: 'análisis 05' },
  { clave: 'reportes.rangosParametros', grupo: 'reportes', etiqueta: 'Rangos recomendados del agua', tipo: 'objeto', defecto: { ph: { min: 6.5, max: 8 }, temperatura: { min: 22, max: 28 }, amonio: { min: 0, max: 0.25 }, nitritos: { min: 0, max: 0.25 }, nitratos: { min: 0, max: 40 }, kh: { min: 3, max: 10 }, gh: { min: 4, max: 14 } }, ayuda: 'Un parámetro fuera de su rango se resalta en el reporte y en la hoja de vida del acuario.', editable: true, procedencia: 'análisis 05' },
  { clave: 'reportes.encuesta', grupo: 'reportes', etiqueta: 'Encuesta de satisfacción', tipo: 'objeto', defecto: { opciones: ['Excelente', 'Bien', 'Mejorable'], alertaSi: 'Mejorable', envioTrasReporteHoras: 2 }, ayuda: 'Un toque, tres opciones. «Mejorable» crea una tarea para coordinación.', editable: true, procedencia: 'plan §6' },

  // ── Ofertas ──────────────────────────────────────────────────────────────
  { clave: 'ofertas.requiereAprobacion', grupo: 'ofertas', etiqueta: 'Las ofertas requieren aprobación', tipo: 'booleano', defecto: true, ayuda: 'Atención crea borradores; Administración aprueba y programa.', editable: true, procedencia: 'análisis 04' },
  { clave: 'ofertas.grupoControlPct', grupo: 'ofertas', etiqueta: 'Grupo de control', tipo: 'porcentaje', defecto: 0, rango: { min: 0, max: 20 }, unidad: '%', ayuda: 'Parte de la audiencia que no recibe la oferta, para medir su efecto real. 0 lo desactiva.', editable: true, procedencia: 'análisis 07' },

  // ── Segmentos y recompra ─────────────────────────────────────────────────
  { clave: 'segmentos.inactividadDias', grupo: 'segmentos', etiqueta: 'Inactividad', tipo: 'objeto', defecto: { activo: 90, inactivo: 180 }, ayuda: 'Activo: compra en los últimos 90 días. En riesgo: entre 91 y 180. Inactivo: más de 180.', editable: true, procedencia: 'plan §6' },
  { clave: 'segmentos.recienLlegadosDias', grupo: 'segmentos', etiqueta: 'Recién llegados', tipo: 'entero', defecto: 60, rango: { min: 15, max: 180 }, unidad: 'días', ayuda: 'Primera compra dentro de este plazo.', editable: true, procedencia: 'análisis 07' },
  { clave: 'segmentos.rfm', grupo: 'segmentos', etiqueta: 'Umbrales de recencia y frecuencia', tipo: 'objeto', defecto: { recenciaDias: [30, 60, 90, 180], frecuencia12m: [8, 5, 3, 2], monto: 'terciles' }, ayuda: 'Puntos de corte fijos (no quintiles) porque la base es pequeña. Excluye ventas de mostrador.', editable: true, procedencia: 'análisis 07' },
  { clave: 'recompra.cicloPorCategoria', grupo: 'segmentos', etiqueta: 'Ciclo de recompra por categoría', tipo: 'objeto', defecto: { alimento: 35, acondicionador: 45, filtrante: 60 }, ayuda: 'Días estimados entre compras. Con tres compras o más de la categoría se usa el ciclo propio del cliente.', editable: true, procedencia: 'análisis 07' },
  { clave: 'recompra.comprasParaCicloPersonal', grupo: 'segmentos', etiqueta: 'Compras para calcular el ciclo propio', tipo: 'entero', defecto: 3, rango: { min: 2, max: 6 }, ayuda: 'Mediana de días entre compras de la misma categoría.', editable: true, procedencia: 'análisis 04' },
  { clave: 'recompra.respaldo', grupo: 'segmentos', etiqueta: 'Alerta de respaldo sin ciclo', tipo: 'objeto', defecto: { diasSinAlimento: 60, comprasMinimas: 2 }, ayuda: 'Si no hay ciclo calculable: oportunidad a los 60 días sin comprar alimento, solo para clientes con al menos dos compras de alimento.', editable: true, procedencia: 'análisis 02' },
  { clave: 'recompra.avisoDias', grupo: 'segmentos', etiqueta: '«Deberían recomprar» con antelación de', tipo: 'entero', defecto: 7, rango: { min: 0, max: 21 }, unidad: 'días', ayuda: 'Lista de clientes cuya recompra esperada cae en este plazo.', editable: true, procedencia: 'análisis 07' },
  { clave: 'recompra.riesgoPctCiclo', grupo: 'segmentos', etiqueta: 'Cliente en riesgo cuando su recompra se pasa', tipo: 'porcentaje', defecto: 50, rango: { min: 10, max: 200 }, unidad: '% del ciclo', ayuda: 'Vencida en más de este porcentaje de su ciclo.', editable: true, procedencia: 'análisis 07' },
  { clave: 'recompra.ventanaReactivacionDias', grupo: 'segmentos', etiqueta: 'Oportunidad de reactivación durante', tipo: 'entero', defecto: 30, rango: { min: 7, max: 90 }, unidad: 'días', ayuda: 'Días después de dejar de ser cliente activo en que se propone llamarlo. Pasado ese plazo queda en su segmento (en riesgo o dormido), no en la lista de oportunidades.', editable: true, procedencia: 'coordinador' },

  // ── Alertas ──────────────────────────────────────────────────────────────
  { clave: 'alertas.respuestaSinAtenderHoras', grupo: 'alertas', etiqueta: 'Respuesta sin atender', tipo: 'entero', defecto: 2, rango: { min: 1, max: 24 }, unidad: 'horas laborales', ayuda: 'Un mensaje del cliente sin respuesta del equipo pasa a «Requiere atención».', editable: true, procedencia: 'análisis 07' },
  { clave: 'alertas.entregas', grupo: 'alertas', etiqueta: 'Caída de entregas', tipo: 'objeto', defecto: { minimoPct: 90, fallosSeguidosPlantilla: 3 }, ayuda: 'Alerta si se entrega menos del 90 % en 24 horas o una plantilla falla 3 veces seguidas.', editable: true, procedencia: 'análisis 07' },
  { clave: 'alertas.incluidoSinAgendarDias', grupo: 'alertas', etiqueta: 'Mantenimiento incluido sin agendar', tipo: 'entero', defecto: 21, rango: { min: 7, max: 90 }, unidad: 'días', ayuda: 'Desde la compra del kit sin cita reservada.', editable: true, procedencia: 'análisis 07' },
  { clave: 'alertas.bonosVencenDias', grupo: 'alertas', etiqueta: 'Bonos que vencen', tipo: 'entero', defecto: 7, rango: { min: 1, max: 30 }, unidad: 'días', ayuda: 'Bonos vigentes que vencen dentro de este plazo.', editable: true, procedencia: 'análisis 07' },
  { clave: 'alertas.anomalia', grupo: 'alertas', etiqueta: 'Ventas fuera de lo normal', tipo: 'objeto', defecto: { desviaciones: 2, semanas: 8 }, ayuda: 'Aviso si las ventas de la semana se salen de dos desviaciones del promedio de las 8 anteriores.', editable: true, procedencia: 'análisis 07' },

  // ── WhatsApp ─────────────────────────────────────────────────────────────
  { clave: 'whatsapp.modoCanal', grupo: 'whatsapp', etiqueta: 'Cómo se envían los mensajes', tipo: 'opcion', defecto: 'atia', opciones: [{ valor: 'atia', etiqueta: 'Automático a través de ATIA Chat' }, { valor: 'asistido', etiqueta: 'Envío asistido: la aplicación prepara y la persona envía' }], ayuda: 'El envío asistido es el respaldo si ATIA no permite automatizar o la conexión cae.', editable: true, procedencia: 'plan §5' },
  { clave: 'whatsapp.ventanaHoras', grupo: 'whatsapp', etiqueta: 'Ventana de atención', tipo: 'entero', defecto: 24, rango: { min: 24, max: 24 }, unidad: 'horas', ayuda: 'Tras un mensaje del cliente se puede responder con texto libre durante 24 horas; fuera de ella solo con plantillas aprobadas.', editable: false, procedencia: 'análisis 06' },
  { clave: 'whatsapp.tarifas', grupo: 'whatsapp', etiqueta: 'Tarifa de referencia por mensaje', tipo: 'objeto', defecto: { marketing: 300, utilidad: 50, servicio: 0 }, unidad: 'COP', ayuda: 'Tarifa de referencia editable para estimar costos; no es la tarifa vigente. La utilidad dentro de la ventana abierta no se cobra.', editable: true, procedencia: 'coordinador' },
  { clave: 'whatsapp.reintentosMin', grupo: 'whatsapp', etiqueta: 'Reintentos ante fallos transitorios', tipo: 'lista-entero', defecto: [1, 5, 30], unidad: 'minutos', ayuda: 'Espera creciente; al agotarse, alerta en Hoy y en Conexiones.', editable: true, procedencia: 'análisis 06' },
  { clave: 'whatsapp.reintentoLimiteUsuarioHoras', grupo: 'whatsapp', etiqueta: 'Espera si el cliente recibió demasiada publicidad', tipo: 'entero', defecto: 24, rango: { min: 24, max: 72 }, unidad: 'horas', ayuda: 'WhatsApp no entrega más publicidad a esa persona por ahora; se reintenta una sola vez.', editable: true, procedencia: 'análisis 06' },
  { clave: 'whatsapp.limiteDiario', grupo: 'whatsapp', etiqueta: 'Límite diario de clientes contactados fuera de ventana', tipo: 'entero', defecto: 250, rango: { min: 250, max: 100000 }, ayuda: 'Nivel de mensajería de la cuenta; las ofertas grandes se escalonan.', editable: true, procedencia: 'análisis 06' },
  { clave: 'whatsapp.copiaChatInterno', grupo: 'whatsapp', etiqueta: 'Copia de avisos a Zoho Cliq', tipo: 'objeto', defecto: { activa: true, canal: 'mantenimiento' }, ayuda: 'Copia opcional de asignaciones y avisos de visitas en Zoho Cliq. Las notificaciones propias siempre funcionan.', editable: true, procedencia: 'plan §4' },

  // ── Resultados ───────────────────────────────────────────────────────────
  { clave: 'resultados.resumenSemanal', grupo: 'resultados', etiqueta: 'Resumen semanal al dueño', tipo: 'objeto', defecto: { activo: true, dia: 'lun', hora: '07:00', canal: 'correo' }, ayuda: 'Ocho cifras, un resumen redactado y tres alertas.', editable: true, procedencia: 'análisis 07' },
  { clave: 'resultados.periodo', grupo: 'resultados', etiqueta: 'Periodo por defecto de los tableros', tipo: 'opcion', defecto: 'mes', opciones: [{ valor: 'semana', etiqueta: 'Semana' }, { valor: 'mes', etiqueta: 'Mes' }, { valor: 'trimestre', etiqueta: 'Trimestre' }, { valor: '12m', etiqueta: '12 meses' }], ayuda: 'Se compara con el periodo anterior de igual duración.', editable: true, procedencia: 'análisis 07' },
  { clave: 'resultados.asistente', grupo: 'resultados', etiqueta: 'Asistente de redacción y preguntas', tipo: 'booleano', defecto: true, ayuda: 'Solo redacta e interpreta; las cifras se calculan siempre con reglas fijas y nada se envía sin confirmación.', editable: true, procedencia: 'plan §4' },

  // ── Equipo y acceso ──────────────────────────────────────────────────────
  { clave: 'equipo.colaCompartida', grupo: 'equipo', etiqueta: 'Pendientes en cola compartida', tipo: 'booleano', defecto: true, ayuda: 'Las tareas y conversaciones nuevas van a la cola del rol; cualquiera las toma.', editable: true, procedencia: 'análisis 02' },
  { clave: 'equipo.acceso', grupo: 'equipo', etiqueta: 'Ingreso', tipo: 'opcion', defecto: 'personas', opciones: [{ valor: 'personas', etiqueta: 'Elegir persona por rol, sin contraseña' }], ayuda: 'En el prototipo se entra eligiendo una persona ficticia de cada rol.', editable: false, procedencia: 'plan §6' },
];

/** @type {Map<string, DefAjuste>} */
export const POR_CLAVE = new Map(AJUSTES.map((a) => [a.clave, a]));

/** Áreas del registro de actividad: qué grupos de reglas son «de mensajes» y cuáles «de servicios y agenda». */
const AREAS_AJUSTE = {
  mensajes: ['mensajeria', 'whatsapp', 'consentimiento', 'seguimientos', 'cumpleanos', 'horarios'],
  servicios: ['agenda', 'servicios', 'reportes'],
};
/** «mensajes» | «servicios» | «reglas» (el resto). @param {string|null|undefined} clave */
export function areaDeAjuste(clave) {
  const grupo = POR_CLAVE.get(String(clave ?? ''))?.grupo ?? String(clave ?? '').split('.')[0];
  if (AREAS_AJUSTE.mensajes.includes(grupo)) return 'mensajes';
  if (AREAS_AJUSTE.servicios.includes(grupo)) return 'servicios';
  return 'reglas';
}

/** Valores por defecto como objeto plano `{clave: valor}` (copia profunda). */
export function valoresPorDefecto() {
  return Object.fromEntries(AJUSTES.map((a) => [a.clave, structuredClone(a.defecto)]));
}

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Valida un valor contra su definición.
 * @param {string} clave @param {any} valor
 * @returns {{ok:true}|{ok:false, error:string}}
 */
export function validarAjuste(clave, valor) {
  const def = POR_CLAVE.get(clave);
  if (!def) return { ok: false, error: `Ajuste desconocido: ${clave}` };
  const enRango = (n) => !def.rango || (n >= def.rango.min && n <= def.rango.max);
  const fallo = (error) => ({ ok: /** @type {false} */ (false), error });
  switch (def.tipo) {
    case 'entero': case 'porcentaje': case 'pesos':
      if (!Number.isInteger(valor)) return fallo('Debe ser un número entero');
      if (!enRango(valor)) return fallo(`Debe estar entre ${def.rango?.min} y ${def.rango?.max}`);
      if (def.tipo === 'porcentaje' && (valor < 0 || valor > 100)) return fallo('Debe estar entre 0 y 100');
      return { ok: true };
    case 'booleano': return typeof valor === 'boolean' ? { ok: true } : fallo('Debe ser sí o no');
    case 'hora': return typeof valor === 'string' && HORA.test(valor) ? { ok: true } : fallo('Hora inválida (HH:MM)');
    case 'texto': return typeof valor === 'string' && valor.trim() ? { ok: true } : fallo('No puede quedar vacío');
    case 'opcion': return def.opciones?.some((o) => o.valor === valor) ? { ok: true } : fallo('Opción no válida');
    case 'lista-texto': return Array.isArray(valor) && valor.every((v) => typeof v === 'string') ? { ok: true } : fallo('Debe ser una lista de textos');
    case 'lista-hora': return Array.isArray(valor) && valor.every((v) => HORA.test(v)) ? { ok: true } : fallo('Debe ser una lista de horas');
    case 'lista-entero': return Array.isArray(valor) && valor.every((v) => Number.isInteger(v) && v >= 0) ? { ok: true } : fallo('Debe ser una lista de números');
    case 'franja': return valor && HORA.test(valor.inicio) && HORA.test(valor.fin) && valor.inicio < valor.fin ? { ok: true } : fallo('Franja inválida');
    case 'horario-semanal':
      if (!valor || typeof valor !== 'object') return fallo('Horario inválido');
      for (const d of SEMANA) {
        const tramos = valor[d];
        if (!Array.isArray(tramos) || !tramos.every((t) => Array.isArray(t) && HORA.test(t[0]) && HORA.test(t[1]) && t[0] < t[1])) return fallo(`Horario inválido para ${d}`);
      }
      return { ok: true };
    case 'objeto': return valor !== null && typeof valor === 'object' ? { ok: true } : fallo('Valor inválido');
    default: return fallo('Tipo desconocido');
  }
}
