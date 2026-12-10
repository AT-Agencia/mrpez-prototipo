// @ts-check
/**
 * Contrato de la API interna del servidor simulado. ÚNICO ESCRITOR: coordinador (PV-00).
 *
 * Forma de uso (la implementa PV-02 en `servidor/api/`):
 *   const r = await api.clientes.obtener({ id: 'CLI-0042' });
 *   if (r.ok) usar(r.datos); else mostrar(r.error.mensaje);
 *
 * - Todo método es asíncrono y devuelve `Resultado`: `{ok:true, datos}` o `{ok:false, error:{codigo, mensaje, detalles?}}`.
 *   Nunca lanza excepciones hacia la interfaz.
 * - El envoltorio común (`servidor/api/base.js`, PV-02) añade latencia simulada (0 en modo prueba),
 *   errores inyectables desde el panel de demostración, comprobación de permiso con la sesión activa
 *   y registro en auditoría de todo comando.
 * - Consultas: no cambian datos. Declaran `invalidaCon`: eventos (admite comodín `cliente.*`) tras los
 *   cuales `usarConsulta` vuelve a pedirlas.
 * - Comandos: cambian datos dentro de UNA transacción del almacén y declaran los eventos que emiten.
 *   Los que modifican una entidad existente reciben `version` y fallan con `CONFLICTO_VERSION`.
 * - Listas: entrada `{filtro?, orden?, pagina?=1, porPagina?=50}`; salida `Pagina<T>`.
 * - `permiso`: acción de `contratos/permisos.js`; `null` = página pública por token; `'sesion'` = cualquier persona con sesión.
 * - `dueno`: paquete que implementa el recurso en `servidor/api/<recurso>.js`.
 * - Un método, recurso o campo nuevo se pide al coordinador.
 */

/**
 * @template T
 * @typedef {{ok:true, datos:T} | {ok:false, error:ErrorApi}} Resultado
 */
/** @typedef {{codigo: CodigoError, mensaje: string, detalles?: any}} ErrorApi */
/** @template T @typedef {{elementos:T[], total:number, pagina:number, porPagina:number}} Pagina */

/** @typedef {'VALIDACION'|'NO_ENCONTRADO'|'CONFLICTO_VERSION'|'SIN_PERMISO'|'SIN_SESION'|'REGLA'|'NO_DISPONIBLE'|'ENLACE_VENCIDO'|'INTERNO'} CodigoError */
export const CODIGOS_ERROR = {
  VALIDACION: 'Los datos no son válidos.',
  NO_ENCONTRADO: 'No encontramos lo que buscabas.',
  CONFLICTO_VERSION: 'Alguien cambió este registro mientras lo editabas. Recarga para ver la versión actual.',
  SIN_PERMISO: 'Tu rol no permite esta acción.',
  SIN_SESION: 'Tu sesión terminó. Vuelve a entrar.',
  REGLA: 'Una regla del negocio impide esta acción.',
  NO_DISPONIBLE: 'El servicio no respondió. Inténtalo de nuevo en un momento.',
  ENLACE_VENCIDO: 'Este enlace ya no es válido.',
  INTERNO: 'Algo salió mal. Inténtalo de nuevo.',
};

/** @template T @param {T} datos @returns {Resultado<T>} */
export const ok = (datos) => ({ ok: true, datos });
/** @param {CodigoError} codigo @param {string} [mensaje] @param {any} [detalles] @returns {Resultado<never>} */
export const fallo = (codigo, mensaje, detalles) => ({ ok: false, error: { codigo, mensaje: mensaje || CODIGOS_ERROR[codigo], ...(detalles === undefined ? {} : { detalles }) } });

/**
 * @typedef {{entrada:string, salida:string, permiso:string|null, permisoAlterno?:{permiso:string, gruposAjuste:string[]}, invalidaCon?:string[], emite?:string[], nota?:string}} DefMetodo
 *   `permisoAlterno`: otra acción que también autoriza el método cuando `entrada.clave` es un ajuste de
 *   uno de esos grupos de `contratos/ajustes.js` (lo comprueba el envoltorio de `servidor/api/base.js`).
 * @typedef {{dueno:string, descripcion:string, consultas:Record<string, DefMetodo>, comandos:Record<string, DefMetodo>}} DefRecurso
 */

const LISTA = '{filtro?, orden?, pagina?, porPagina?}';
/** Reglas que también puede cambiar quien tiene `ajustes.horarios` (Coordinación). */
const AJUSTES_HORARIOS = Object.freeze({ permiso: 'ajustes.horarios', gruposAjuste: ['horarios', 'servicios', 'agenda', 'reportes'] });

/** @type {Record<string, DefRecurso>} */
export const API = {
  // ── Infraestructura (PV-02) ──────────────────────────────────────────────
  sesion: {
    dueno: 'PV-02', descripcion: 'Persona sintética activa y cambio de rol. Sin contraseñas.',
    consultas: {
      actual: { entrada: '{}', salida: '{usuario: Usuario, rol: Rol} | null', permiso: null, invalidaCon: ['sesion.iniciada'] },
      personas: { entrada: '{}', salida: 'Usuario[] (una o más por rol)', permiso: null },
    },
    comandos: {
      entrar: { entrada: '{usuarioId}', salida: '{usuario, rol, inicio: string (ruta inicial del rol)}', permiso: null, emite: ['sesion.iniciada'] },
      salir: { entrada: '{}', salida: '{}', permiso: 'sesion' },
    },
  },
  demo: {
    dueno: 'PV-02', descripcion: 'Reloj simulado, reinicio y fallos. Solo lo usa el panel de demostración.',
    consultas: {
      estado: { entrada: '{}', salida: '{ahora, modoReloj:"pausado"|"acelerado", semilla, latencia:boolean, fallos: Record<conectorId,{activo, tipo}>}', permiso: 'demo.usar', invalidaCon: ['reloj.avanzado', 'mundo.reiniciado', 'conector.estado-cambiado'] },
    },
    comandos: {
      avanzar: { entrada: '{minutos?|horas?|dias?|hasta?: Instante}', salida: '{desde, hasta, tareasEjecutadas}', permiso: 'demo.usar', emite: ['reloj.avanzado'] },
      modoReloj: { entrada: '{modo: "pausado"|"acelerado"}', salida: '{modo}', permiso: 'demo.usar' },
      reiniciar: { entrada: '{semilla?}', salida: '{semilla, ahora}', permiso: 'demo.usar', emite: ['mundo.reiniciado'] },
      fallo: { entrada: '{conectorId, tipo: "caida"|"credencial-vencida"|"lento"|"tasa", activo:boolean, tasa?:number}', salida: '{}', permiso: 'demo.usar', emite: ['conector.estado-cambiado'] },
      latencia: { entrada: '{activa:boolean}', salida: '{}', permiso: 'demo.usar' },
    },
  },

  // ── Marco (PV-05) ────────────────────────────────────────────────────────
  busqueda: {
    dueno: 'PV-05', descripcion: 'Paleta de comandos: clientes por nombre, teléfono o cédula; conversaciones, visitas y acciones.',
    consultas: {
      buscar: { entrada: '{texto, limite?=8}', salida: '{grupos: {tipo:"clientes"|"conversaciones"|"visitas"|"acciones", elementos:{id, titulo, subtitulo, enlace}[]}[]}', permiso: 'sesion' },
    },
    comandos: {},
  },
  notificaciones: {
    dueno: 'PV-05', descripcion: 'Centro de notificaciones.',
    consultas: {
      listar: { entrada: '{alcance: "mias"|"todas", pagina?}', salida: 'Pagina<Notificacion>', permiso: 'sesion', invalidaCon: ['notificacion.creada'] },
      contar: { entrada: '{}', salida: '{noLeidas}', permiso: 'sesion', invalidaCon: ['notificacion.creada'] },
    },
    comandos: {
      marcarLeidas: { entrada: '{ids?: string[]} (sin ids = todas las mías)', salida: '{marcadas}', permiso: 'sesion' },
    },
  },

  // ── Clientes (PV-10) ─────────────────────────────────────────────────────
  clientes: {
    dueno: 'PV-10', descripcion: 'Directorio, ficha 360, consentimientos, bajas, fusiones y venta de mostrador.',
    consultas: {
      listar: { entrada: `${LISTA} filtro: {texto?, segmento? ("sin-segmento" = sin segmento), etapa?, consentimiento?: "promociones"|"solo-servicio"|"sin-registro"|"baja", conKit?: boolean|"si"|"no", sinDocumento?, cumpleanosMes?: number|"actual", kitEsteMes?: boolean} orden: {clave: "nombre"|"ultimaCompra"|"valor12m"|…, sentido: "asc"|"desc"}`, salida: 'Pagina<{id, nombre, tipo, etapa, segmento, ultimaCompra, valor12m?, compras12m, canalContactable, consentimientos, telefono, barrio, acuarios, seguimiento, responsableId, responsable, cumpleanos, sinDocumento}> & {conteos: {cartera, porEtapa, porSegmento?, cumplenMes, kitMes, mes}}', nota: 'Sin clientes.ver-valor se ignora el filtro de segmento y no llegan valor12m ni porSegmento. El técnico solo ve sus clientes.', permiso: 'clientes.ver', invalidaCon: ['cliente.*', 'compra.*', 'consentimiento.cambiado', 'baja.registrada'] },
      obtener: { entrada: '{id}', salida: '{cliente, contactos, acuarios, resumen:{valor12m?, compras12m, ultimaCompra, etapa, segmento?, clienteDesde}, proximaAccion, tareasAbiertas, inscripcionesActivas, bonosVigentes, beneficios, consentimiento, canalContactable, telefono, responsable, conversaciones, mensajesTotal, comprasRecientes, fusionadas, casosAbiertos, accionesDescartadas}', permiso: 'clientes.ver', invalidaCon: ['cliente.*', 'compra.*', 'acuario.guardado', 'consentimiento.cambiado', 'baja.registrada', 'inscripcion.*', 'bono.*', 'tarea.*', 'identidad.vinculada'] },
      lineaDeTiempo: { entrada: '{id, tipos?: ("compra"|"mensaje"|"visita"|"reporte"|"bono"|"etapa"|"nota"|"vinculo"|"historico")[], pagina?}', salida: 'Pagina<{instante, tipo, titulo, detalle, origen:"persona"|"automatica"|"importado", enlace?}> & {porTipo: Record<tipo, number>}', permiso: 'clientes.ver', invalidaCon: ['compra.*', 'mensaje.*', 'cita.*', 'reporte.enviado', 'bono.*', 'nota.creada', 'identidad.vinculada'] },
    },
    comandos: {
      crear: { entrada: '{nombre, tipo, documento?, telefono?, canal?, cumpleanos?, consentimientos?}', salida: 'Cliente', permiso: 'clientes.crear', emite: ['cliente.creado'] },
      actualizar: { entrada: '{id, version, parche}', salida: 'Cliente', permiso: 'clientes.editar', emite: ['cliente.actualizado'] },
      registrarConsentimiento: { entrada: '{clienteId, proposito, estado, origen, evidencia?}', salida: 'Cliente', permiso: 'clientes.editar', emite: ['consentimiento.cambiado'] },
      registrarBaja: { entrada: '{clienteId, nivel: "promociones"|"todo", origen}', salida: 'Cliente', permiso: 'clientes.editar', emite: ['baja.registrada', 'consentimiento.cambiado'] },
      vincularContacto: { entrada: '{contactoId, clienteId}', salida: 'Contacto', permiso: 'clientes.editar', emite: ['identidad.vinculada'] },
      fusionar: { entrada: '{origenId, destinoId}', salida: '{destino: Cliente, deshacerHasta}', permiso: 'clientes.fusionar', emite: ['cliente.fusionado'], nota: 'La ficha de origen queda con fusionadoEn y fusion {destinoId, en, deshacerHasta, por}.' },
      deshacerFusion: { entrada: '{origenId, destinoId}', salida: '{}', permiso: 'clientes.fusionar', emite: ['cliente.fusion-deshecha'] },
      registrarVentaMostrador: { entrada: '{clienteId? | cliente:{nombre, telefono, documento?}, productos:{productoId, cantidad}[], consentimientos?}', salida: '{compra, cliente}', permiso: 'clientes.crear', emite: ['compra.registrada', 'cliente.creado', 'consentimiento.cambiado'], nota: 'Alta manual en mostrador para enviar la bienvenida en el momento; la sincronización posterior no la duplica (clave canónica del documento).' },
      descartarAccion: { entrada: '{clienteId, accion, motivo}', salida: '{}', permiso: 'clientes.editar', nota: 'Se guarda en Cliente.accionesDescartadas; la acción vuelve a sugerirse si hay una compra posterior.' },
    },
  },
  acuarios: {
    dueno: 'PV-10', descripcion: 'Acuarios del cliente (PV-15 corrige medidas con alcance propio).',
    consultas: {
      listar: { entrada: '{clienteId}', salida: 'Acuario[] con {ultimoMantenimiento, proximoMantenimiento, beneficio?}', permiso: 'clientes.ver', invalidaCon: ['acuario.guardado', 'reporte.enviado', 'cita.*'] },
      obtener: { entrada: '{id}', salida: '{acuario, parametros: serie por fecha, reportes, citas, kit, compra, seguimiento}', permiso: 'clientes.ver', invalidaCon: ['acuario.guardado', 'reporte.enviado'] },
    },
    comandos: {
      guardar: { entrada: '{acuario: Partial<Acuario>, version?}', salida: 'Acuario', permiso: 'acuarios.editar', emite: ['acuario.guardado'] },
    },
  },
  compras: {
    dueno: 'PV-10', descripcion: 'Documentos de venta.',
    consultas: {
      listar: { entrada: `${LISTA} filtro: {clienteId?, desde?, hasta?, ventaMostrador?}`, salida: 'Pagina<Compra & {resumen, unidades, conKit}> & {totalNeto}', permiso: 'clientes.ver', invalidaCon: ['compra.*'] },
      obtener: { entrada: '{id}', salida: '{compra, productos, notasCredito, referencia?, bono?, cliente?, sincronizacion?}', permiso: 'clientes.ver', invalidaCon: ['compra.*'] },
    },
    comandos: {},
  },
  revision: {
    dueno: 'PV-10', descripcion: 'Cola única «Revisión de datos».',
    consultas: {
      listar: { entrada: `${LISTA} filtro: {tipo?, estado?="abierto"|"resuelto"|"descartado"|"todos"}`, salida: 'Pagina<CasoRevision & {candidatosDetalle, referenciaDetalle, acciones: string[], resueltoPorNombre}>', permiso: 'revision.ver', invalidaCon: ['revision.*'], nota: '`referenciaDetalle.tipo`: compra|cliente|contacto|sincronizacion|conversacion. Los casos de cumpleaños traen `fila` {nombre, dia, mes}.' },
      contar: { entrada: '{}', salida: '{abiertos, porTipo: Record<tipo, number>}', permiso: 'revision.ver', invalidaCon: ['revision.*'] },
    },
    comandos: {
      resolver: { entrada: '{casoId, resolucion: "vincular"|"crear-cliente"|"venta-mostrador"|"fusionar"|"separar"|"corregir"|"descartar", clienteId?, datos?}', salida: 'CasoRevision & {clienteCreado?}', permiso: 'revision.resolver', nota: 'fusionar exige además clientes.fusionar. separar: un posible duplicado son dos personas distintas.', emite: ['revision.resuelta', 'identidad.vinculada', 'cliente.creado'] },
    },
  },
  historico: {
    dueno: 'PV-10', descripcion: 'Expediente importado del tablero anterior; solo consulta.',
    consultas: {
      listar: { entrada: `${LISTA} filtro: {clienteId?, estadoOriginal?}`, salida: 'Pagina<ExpedienteHistorico & {cliente}> & {listas}', permiso: 'clientes.ver', invalidaCon: ['historico.reanudado'] },
    },
    comandos: {
      reanudar: { entrada: '{expedienteId, seguimientoId}', salida: 'Inscripcion', permiso: 'seguimientos.intervenir', emite: ['historico.reanudado', 'inscripcion.creada'] },
    },
  },
  tareas: {
    dueno: 'PV-10', descripcion: 'Tareas internas en cola compartida o asignadas.',
    consultas: {
      listar: { entrada: `${LISTA} filtro: {alcance?: "mias"|"equipo"|"todas", estado?, clienteId?, tipo?}`, salida: 'Pagina<Tarea & {asignadaNombre, creadaPorNombre, cliente, vencida}>', permiso: 'tareas.ver', invalidaCon: ['tarea.*'] },
    },
    comandos: {
      crear: { entrada: '{tipo, titulo, detalle?, clienteId?, referencia?, asignadaA?, venceEn?, prioridad?}', salida: 'Tarea', permiso: 'tareas.gestionar', emite: ['tarea.creada'] },
      actualizar: { entrada: '{id, version, accion: "tomar"|"asignar"|"completar"|"descartar"|"reabrir"|"posponer", usuarioId?, nota?, hasta?: FechaCivil}', salida: 'Tarea', permiso: 'tareas.gestionar', emite: ['tarea.actualizada'], nota: 'posponer: mueve el vencimiento a `hasta` (por defecto el siguiente día hábil) a las 9:00 a. m.; la tarea sigue abierta.' },
    },
  },
  notas: {
    dueno: 'PV-10', descripcion: 'Notas internas de la ficha con menciones.',
    consultas: { listar: { entrada: '{clienteId}', salida: '(Nota & {autor, mencionados})[]', permiso: 'clientes.ver', invalidaCon: ['nota.creada'] } },
    comandos: { crear: { entrada: '{clienteId, texto, menciones?}', salida: 'Nota', permiso: 'clientes.editar', emite: ['nota.creada', 'notificacion.creada'] } },
  },

  // ── Conversaciones y WhatsApp (PV-11) ────────────────────────────────────
  conversaciones: {
    dueno: 'PV-11', descripcion: 'Bandeja omnicanal de ATIA Chat con asistentes simulados.',
    consultas: {
      listar: { entrada: `${LISTA} filtro: {estado?, alcance?: "mias"|"sin-asignar"|"todas", canal?, intencion?, texto?}`, salida: 'Pagina<Conversacion & {cliente?, ultimoMensaje}>', permiso: 'conversaciones.ver', invalidaCon: ['conversacion.*', 'mensaje.recibido', 'mensaje.enviado'] },
      obtener: { entrada: '{id}', salida: '{conversacion, cliente?, contacto, ventana:{abierta, hasta}, sugerencia?: {texto, base, plantillaId?, plantilla?}, modoCanal: "atia"|"asistido", asistente, plantillas, decisiones, variables, otrasConversaciones, equipo, tarea?, whatsappDelCliente?}', permiso: 'conversaciones.ver', invalidaCon: ['conversacion.*', 'mensaje.*'] },
      mensajes: { entrada: '{conversacionId, antesDe?, limite?=50}', salida: '(Mensaje & {autorNombre, seguimientoNombre})[] (más recientes al final; el primero trae hayAnteriores)', permiso: 'conversaciones.ver', invalidaCon: ['mensaje.*', 'conversacion.anotada'] },
      contar: { entrada: '{}', salida: '{sinAsignar, mias, sinResponder}', permiso: 'conversaciones.ver', invalidaCon: ['conversacion.*', 'mensaje.recibido'] },
    },
    comandos: {
      asignar: { entrada: '{id, usuarioId: string|null} (usuario actual = tomar)', salida: 'Conversacion', permiso: 'conversaciones.asignar', emite: ['conversacion.asignada'] },
      cerrar: { entrada: '{id}', salida: 'Conversacion', permiso: 'conversaciones.asignar', emite: ['conversacion.cerrada'] },
      responder: { entrada: '{conversacionId, texto}', salida: 'Mensaje', permiso: 'conversaciones.responder', emite: ['mensaje.programado'], nota: 'Solo con ventana de 24 h abierta; si no, REGLA con motivo.' },
      enviarPlantilla: { entrada: '{conversacionId? | clienteId?, plantillaId, variables}', salida: 'Mensaje', permiso: 'conversaciones.responder', emite: ['mensaje.programado', 'conversacion.creada'] },
      nota: { entrada: '{conversacionId, texto}', salida: 'Mensaje (direccion "interna")', permiso: 'conversaciones.ver', emite: ['conversacion.anotada'] },
      vincularCliente: { entrada: '{conversacionId, clienteId}', salida: 'Conversacion', permiso: 'conversaciones.asignar', emite: ['identidad.vinculada'] },
    },
  },
  mensajes: {
    dueno: 'PV-11', descripcion: 'Cola de salida y acciones sobre mensajes.',
    consultas: {
      cola: { entrada: `${LISTA} filtro: {estado?, origen?, canal?}`, salida: 'Pagina<Mensaje & {cliente}>', permiso: 'conversaciones.ver', invalidaCon: ['mensaje.*'], nota: 'Sin estado: lo que aún no sale y los fallos de los últimos 7 días; un fallo más antiguo solo con filtro.estado.' },
      estimarCosto: { entrada: '{plantillaId, destinatarios: number, dentroDeVentana?: number}', salida: '{costo: Pesos, porMensaje: Pesos, categoria}', permiso: 'sesion' },
    },
    comandos: {
      reintentar: { entrada: '{mensajeId}', salida: 'Mensaje', permiso: 'conversaciones.responder', emite: ['mensaje.programado'] },
      cancelar: { entrada: '{mensajeId, motivo?}', salida: 'Mensaje', permiso: 'conversaciones.responder' },
      marcarEnviadoAsistido: { entrada: '{mensajeId}', salida: 'Mensaje', permiso: 'conversaciones.responder', emite: ['mensaje.enviado'] },
    },
  },
  plantillas: {
    dueno: 'PV-11', descripcion: 'Plantillas de WhatsApp con revisión simulada.',
    consultas: {
      listar: { entrada: `${LISTA} filtro: {estado?, categoria?, proposito?}`, salida: 'Pagina<Plantilla & {edicion, usos, ultimoUso}>', permiso: 'plantillas.ver', invalidaCon: ['plantilla.estado-cambiado'] },
      obtener: { entrada: '{id}', salida: 'Plantilla & {edicion, usos, ultimoUso, respuestaEsperadaEn}', permiso: 'plantillas.ver', invalidaCon: ['plantilla.estado-cambiado'] },
    },
    comandos: {
      guardar: { entrada: '{plantilla: Partial<Plantilla>, version?}', salida: 'Plantilla (vuelve a borrador si cambia el texto)', permiso: 'plantillas.editar' },
      enviarARevision: { entrada: '{id}', salida: 'Plantilla', permiso: 'plantillas.editar', emite: ['plantilla.estado-cambiado'] },
    },
  },
  telefono: {
    dueno: 'PV-11', descripcion: 'Teléfono simulado del cliente: cliente del conector ATIA, no una vista privilegiada.',
    consultas: {
      contactos: { entrada: '{}', salida: '{contactoId, nombre, canal, telefono, identificador, ultimoMensajeEn}[]', permiso: 'demo.usar' },
      hilo: { entrada: '{contactoId}', salida: 'Mensaje[] vistos desde el teléfono (con palomitas)', permiso: 'demo.usar', invalidaCon: ['mensaje.*'] },
    },
    comandos: {
      escribir: { entrada: '{contactoId, texto}', salida: '{mensajeId}', permiso: 'demo.usar', emite: ['mensaje.recibido'] },
      pulsarBoton: { entrada: '{mensajeId, boton}', salida: '{}', permiso: 'demo.usar', emite: ['mensaje.boton-pulsado'] },
    },
  },

  // ── Seguimientos (PV-12) ─────────────────────────────────────────────────
  seguimientos: {
    dueno: 'PV-12', descripcion: 'Secuencias automáticas y sus inscripciones.',
    consultas: {
      listar: { entrada: '{}', salida: '(Seguimiento & {inscritosActivos, tasaRespuesta, ventasAsociadas})[]', permiso: 'seguimientos.ver', invalidaCon: ['seguimiento.*', 'inscripcion.*'] },
      obtener: { entrada: '{id}', salida: '{seguimiento, pasos: (PasoSeguimiento & {clientes, enviados, respondidos})[], versiones}', permiso: 'seguimientos.ver', invalidaCon: ['seguimiento.*', 'paso.ejecutado'] },
      actividad: { entrada: `{id: string|"todos", ${LISTA} filtro?: {texto?, categoria?}}`, salida: 'Pagina<PasoEjecutado & {cliente}>', permiso: 'seguimientos.ver', invalidaCon: ['paso.ejecutado', 'inscripcion.*'], nota: 'id «todos» lista la actividad de todos los seguimientos.' },
      inscripciones: { entrada: `${LISTA} filtro: {seguimientoId?, clienteId?, id?, texto?, estado?: Inscripcion.estado|"vivas"|"terminadas"}`, salida: 'Pagina<Inscripcion & {cliente, seguimiento, proximoPaso}>', permiso: 'seguimientos.ver', invalidaCon: ['inscripcion.*', 'paso.ejecutado'] },
      probar: { entrada: '{seguimiento: Seguimiento (borrador), clienteId}', salida: '{instante, paso, burbuja?, omitidoPor?}[]', permiso: 'seguimientos.ver' },
    },
    comandos: {
      crear: { entrada: '{desde: "plantilla"|"duplicar", base}', salida: 'Seguimiento (borrador)', permiso: 'seguimientos.editar' },
      guardarBorrador: { entrada: '{id, version, cambios}', salida: 'Seguimiento', permiso: 'seguimientos.editar' },
      publicar: { entrada: '{id, version}', salida: 'Seguimiento', permiso: 'seguimientos.editar', emite: ['seguimiento.publicado'] },
      cambiarEstado: { entrada: '{id, estado: "activo"|"pausado"}', salida: 'Seguimiento', permiso: 'seguimientos.editar', emite: ['seguimiento.estado-cambiado'] },
      inscribir: { entrada: '{seguimientoId, clienteId, acuarioId?}', salida: 'Inscripcion', permiso: 'seguimientos.intervenir', emite: ['inscripcion.creada'] },
      intervenir: { entrada: '{inscripcionId, accion: "pausar"|"reanudar"|"terminar"|"saltar-paso", motivo?}', salida: 'Inscripcion', permiso: 'seguimientos.intervenir', emite: ['inscripcion.pausada', 'inscripcion.reanudada', 'inscripcion.terminada', 'paso.ejecutado'] },
    },
  },

  // ── Ofertas (PV-13) ──────────────────────────────────────────────────────
  segmentos: {
    dueno: 'PV-13', descripcion: 'Segmentos predefinidos y guardados.',
    consultas: {
      listar: { entrada: '{}', salida: '(Segmento & {tamano, variacionMes})[]', permiso: 'clientes.ver', invalidaCon: ['compra.*', 'cliente.*', 'reloj.avanzado', 'segmento.guardado'] },
      evaluar: { entrada: '{regla: Condicion}', salida: '{total, muestra: {id, nombre}[], excluidos: {sinConsentimiento, baja, tope, sinCanal, enConversacion}}', permiso: 'clientes.ver' },
    },
    comandos: {
      guardar: { entrada: '{segmento: Partial<Segmento>}', salida: 'Segmento', permiso: 'ofertas.crear', emite: ['segmento.guardado'] },
    },
  },
  ofertas: {
    dueno: 'PV-13', descripcion: 'Campañas de oferta por segmento con aprobación.',
    consultas: {
      listar: { entrada: `${LISTA} filtro: {estado?}`, salida: 'Pagina<Oferta>', permiso: 'ofertas.ver', invalidaCon: ['oferta.*', 'mensaje.entregado', 'compra.registrada'] },
      obtener: { entrada: '{id}', salida: '{oferta, embudo, fallos: {causa, cantidad}[], comparacionControl?}', permiso: 'ofertas.ver', invalidaCon: ['oferta.*', 'mensaje.*', 'compra.registrada'] },
      estimar: { entrada: '{segmentoId? | regla?, plantillaId, programadaPara?, grupoControlPct?}', salida: '{audiencia: {total, destinatarios, control, excluidos: {sinConsentimiento, baja, tope, sinCanal, enConversacion}}, costoEstimado, muestra: {cliente, burbuja}[], avisos: string[]}', permiso: 'ofertas.crear' },
    },
    comandos: {
      guardar: { entrada: '{oferta: Partial<Oferta>, version?}', salida: 'Oferta', permiso: 'ofertas.crear', emite: ['oferta.guardada'] },
      enviarAAprobacion: { entrada: '{id, version}', salida: 'Oferta', permiso: 'ofertas.crear', emite: ['oferta.guardada'] },
      aprobar: { entrada: '{id, version, programadaPara}', salida: 'Oferta', permiso: 'ofertas.aprobar', emite: ['oferta.aprobada', 'oferta.programada'] },
      cancelar: { entrada: '{id, motivo?}', salida: 'Oferta', permiso: 'ofertas.crear', emite: ['oferta.cancelada'] },
      pausar: { entrada: '{id, version?}', salida: 'Oferta', permiso: 'ofertas.aprobar', emite: ['oferta.guardada'], nota: 'Alias de guardar({oferta:{id, pausada:true}}); solo ofertas programadas o enviándose. Los lotes esperan.' },
      reanudar: { entrada: '{id, version?}', salida: 'Oferta', permiso: 'ofertas.aprobar', emite: ['oferta.guardada'], nota: 'Alias de guardar({oferta:{id, pausada:false}}); reprograma los lotes pendientes.' },
    },
  },
  bonos: {
    dueno: 'PV-13', descripcion: 'Bonos con código único y canje en mostrador.',
    consultas: {
      listar: { entrada: `${LISTA} filtro: {estado?, motivo?, venceEnDias?, clienteId?}`, salida: 'Pagina<Bono & {cliente}>', permiso: 'bonos.ver', invalidaCon: ['bono.*'] },
      buscar: { entrada: '{codigo? | telefono?}', salida: '{bono, cliente, estado: "valido"|"usado"|"vencido"} | null', permiso: 'bonos.canjear' },
    },
    comandos: {
      canjear: { entrada: '{bonoId, documento} | {accion: "emitir"|"deshacer", ...}', salida: 'Bono', permiso: 'bonos.canjear', emite: ['bono.canjeado'] },
      emitir: { entrada: '{clienteId, porcentaje, dias, motivo?: "servicio"|"cumpleanos"|"oferta", nota?}', salida: 'Bono & {cliente}', permiso: 'bonos.canjear', emite: ['bono.emitido'], nota: 'Bono manual (manual:true, emitidoPor, nota). Alias de canjear({accion:"emitir"}).' },
      deshacerCanje: { entrada: '{bonoId, motivo?}', salida: 'Bono & {cliente}', permiso: 'bonos.canjear', emite: ['bono.canje-deshecho'], nota: 'Alias de canjear({accion:"deshacer"}); guarda canjeDeshecho {en, documento}.' },
    },
  },
  oportunidades: {
    dueno: 'PV-13', descripcion: 'Reposición, reactivación, incluido sin usar y producto sugerido.',
    consultas: {
      listar: { entrada: `${LISTA} filtro: {tipo?, estado?, categoriaId?}`, salida: 'Pagina<Oportunidad & {cliente, ultimaCompra}>', permiso: 'oportunidades.gestionar', invalidaCon: ['oportunidad.*', 'compra.registrada'] },
      contar: { entrada: '{}', salida: '{nuevas, porTipo}', permiso: 'oportunidades.gestionar', invalidaCon: ['oportunidad.*'] },
    },
    comandos: {
      actualizar: { entrada: '{id, estado, motivo?, posponerHasta?}', salida: 'Oportunidad', permiso: 'oportunidades.gestionar', emite: ['oportunidad.actualizada'] },
      crearTareas: { entrada: '{ids}', salida: '{tareas: number}', permiso: 'oportunidades.gestionar', emite: ['tarea.creada'] },
    },
  },

  // ── Servicios (PV-14) ────────────────────────────────────────────────────
  agenda: {
    dueno: 'PV-14', descripcion: 'Agenda por técnico, cupos calculados y reservas.',
    consultas: {
      semana: { entrada: '{desde: FechaCivil, tecnicoId?}', salida: '{desde, hasta, tecnicos, disponibilidad, citas, ocupacion: Record<tecnicoId, number>, conflictos, resumen: {ocupacion, ocupacionAnterior, sobrecarga, umbralSobrecarga, horasReservadas, horasDisponibles, citas, porConfirmar, realizadas, canceladas, porAgendar}, porAgendar, sinCargar: {tecnicoId, dias}[], festivos, jornada, cupoCadaMin, zonas, tipos}', permiso: 'servicios.ver', invalidaCon: ['cita.*', 'reloj.avanzado', 'disponibilidad.guardada', 'solicitud.*'] },
      cupos: { entrada: '{tipoServicioId, acuarioIds, zonaId?, desde, hasta, tecnicoId?} | {citaId, desde, hasta, tecnicoId?}', salida: '{inicio, fin, tecnicoId, cercaDe: boolean}[]', permiso: 'servicios.ver', invalidaCon: ['cita.*', 'disponibilidad.guardada'], nota: 'Con citaId: cupos para mover esa visita (misma duración, sin contarse a sí misma).' },
      cita: { entrada: '{id}', salida: '{cita, cliente, acuarios, tecnico, mensajes, reporte?, historial, elegibilidad, beneficio?, plan?, solicitud?, enlace?: {url, estado}, cambioCliente, conflictos}', permiso: 'servicios.ver', invalidaCon: ['cita.*', 'mensaje.*', 'reporte.*'] },
    },
    comandos: {
      reservar: { entrada: '{clienteId, acuarioIds, tipoServicioId, inicio, tecnicoId?, origen, solicitudId?}', salida: 'Cita', permiso: 'servicios.agendar', emite: ['cita.reservada', 'mensaje.programado', 'beneficio.actualizado', 'solicitud.movida'] },
      reprogramar: { entrada: '{citaId, version, inicio, tecnicoId?}', salida: '{cita, avisos: Mensaje[]}', permiso: 'servicios.agendar', emite: ['cita.reprogramada', 'mensaje.programado'] },
      cancelar: { entrada: '{citaId, version, motivo}', salida: 'Cita', permiso: 'servicios.agendar', emite: ['cita.cancelada', 'espera.actualizada'] },
      confirmar: { entrada: '{citaId}', salida: 'Cita', permiso: 'servicios.agendar', emite: ['cita.estado-cambiado'] },
      guardarDisponibilidad: { entrada: '{tecnicoId, desde, hasta, bloques: {inicio, fin, tipo, motivo?}[]}', salida: 'Disponibilidad[]', permiso: 'servicios.disponibilidad', emite: ['disponibilidad.guardada'], nota: 'Sustituye las franjas del periodo; REGLA si deja fuera una visita reservada. El técnico solo la suya.' },
    },
  },
  solicitudes: {
    dueno: 'PV-14', descripcion: 'Tablero de solicitudes, enlace de reserva y verificación de dirección.',
    consultas: {
      tablero: { entrada: '{filtro?: {motivo?, antiguedadDias?}}', salida: 'Record<etapa, (Solicitud & {cliente, antiguedad})[]>', permiso: 'servicios.ver', invalidaCon: ['solicitud.*', 'cita.*'] },
    },
    comandos: {
      crear: { entrada: '{clienteId, acuarioIds, tipoServicioId, origen}', salida: 'Solicitud', permiso: 'servicios.agendar', emite: ['solicitud.creada'] },
      mover: { entrada: '{id, etapa, motivo?}', salida: 'Solicitud', permiso: 'servicios.agendar', emite: ['solicitud.movida'] },
      enviarEnlace: { entrada: '{solicitudId}', salida: '{enlace: EnlacePublico, mensaje: Mensaje, url: string}', permiso: 'servicios.agendar', emite: ['enlace.emitido', 'mensaje.programado'] },
      verificarDireccion: { entrada: '{clienteId, zonaId, direccion}', salida: 'Cliente', permiso: 'servicios.agendar', emite: ['cliente.actualizado', 'revision.resuelta'] },
    },
  },
  espera: {
    dueno: 'PV-14', descripcion: 'Lista de espera de cupos.',
    consultas: { listar: { entrada: '{estado?}', salida: '(EnEspera & {posicion, cliente, acuarios, tipoServicio, zona, tecnicoOfrecido, esperaDias, cita})[]', permiso: 'servicios.ver', invalidaCon: ['espera.actualizada'], nota: 'Una entrada «ofrecida» trae cupoOfrecido {inicio, tecnicoId} y ofertaHasta.' } },
    comandos: {
      agregar: { entrada: '{clienteId, tipoServicioId, acuarioIds, preferencia}', salida: 'EnEspera', permiso: 'servicios.agendar', emite: ['espera.actualizada'] },
      retirar: { entrada: '{id}', salida: 'EnEspera', permiso: 'servicios.agendar', emite: ['espera.actualizada'] },
    },
  },
  planes: {
    dueno: 'PV-14', descripcion: 'Planes de mantenimiento recurrente.',
    consultas: { listar: { entrada: '{estado?}', salida: '(PlanMantenimiento & {cliente, acuario, ultimaVisita, citaPropuesta, visitasRealizadas, tarifaSuelta, frecuencias})[]', permiso: 'servicios.ver', invalidaCon: ['plan.actualizado', 'cita.*'] } },
    comandos: { guardar: { entrada: '{plan: Partial<PlanMantenimiento>, version?}', salida: 'PlanMantenimiento', permiso: 'servicios.planes', emite: ['plan.actualizado'] } },
  },
  encargos: {
    dueno: 'PV-14', descripcion: 'Encargos semanales de alimento vivo.',
    consultas: { semana: { entrada: '{semana: FechaCivil}', salida: '{semana, encargos: (EncargoAlimento & {cliente, producto})[], cerrado: boolean, cierreEn, productos}', permiso: 'servicios.ver', invalidaCon: ['encargo.actualizado'] } },
    comandos: {
      crear: { entrada: '{clienteId, productoId, cantidad, aDomicilio}', salida: 'EncargoAlimento', permiso: 'servicios.encargos', emite: ['encargo.actualizado'] },
      registrarLlegada: { entrada: '{ids, parcial: boolean}', salida: '{avisados}', permiso: 'servicios.encargos', emite: ['encargo.actualizado', 'mensaje.programado'] },
    },
  },

  // ── Técnico (PV-15) ──────────────────────────────────────────────────────
  tecnico: {
    dueno: 'PV-15', descripcion: 'Vista móvil del técnico (alcance propio).',
    consultas: {
      dia: { entrada: '{fecha?: FechaCivil}', salida: '{fecha, hoy, tecnico: {id, nombre}, visitas: (Cita & {cliente, acuarios, zona})[], pendientesDeSubir, proxima: string|null, semana: {fecha, visitas, pendientes}[]}', permiso: 'tecnico.usar', invalidaCon: ['cita.*', 'reporte.*'] },
      visita: { entrada: '{citaId}', salida: '{cita, cliente: {nombre, direccion, telefono}, acuarios, historialParametros, compras, notas, productos, diasDesdeUltima, reporte?, rangos, items, frecuencias, frecuenciaBase, edicionHoras}', permiso: 'tecnico.usar', invalidaCon: ['cita.*', 'reporte.*'] },
      calendario: { entrada: '{desde, hasta}', salida: '{citas, disponibilidad}', permiso: 'tecnico.usar', invalidaCon: ['cita.*'] },
    },
    comandos: {
      marcarEstado: { entrada: '{citaId, estado: "en-camino"|"en-curso"|"realizada"|"fallida", motivo?}', salida: 'Cita & {aviso?: {estado, motivo}|null, reporteId?: string|null}', nota: 'en-camino devuelve el aviso al cliente (plantilla «técnico en camino»); en-curso, realizada y fallida devuelven el reporteId del borrador.', permiso: 'tecnico.usar', emite: ['cita.estado-cambiado', 'mensaje.programado'] },
    },
  },
  reportes: {
    dueno: 'PV-15', descripcion: 'Reportes de visita (borrador sin conexión, envío y entrega).',
    consultas: {
      listar: { entrada: `${LISTA} filtro: {estado?, tecnicoId?, atrasados?, conAlerta?}`, salida: 'Pagina<Reporte & {cliente, cita, acuario, tecnico, alertas, atrasado}> & {conteos}', permiso: 'servicios.ver', invalidaCon: ['reporte.*', 'encuesta.respondida'] },
      obtener: { entrada: '{id}', salida: '{reporte: Reporte & {alertas, atrasado, productos}, cita, cliente, acuario, tecnico, fotos: {id, url, momento}[], serie, rangos, mensajes, enlace}', permiso: 'servicios.ver', invalidaCon: ['reporte.*', 'encuesta.respondida'] },
    },
    comandos: {
      guardar: { entrada: '{reporte: Partial<Reporte>, version?}', salida: 'Reporte', permiso: 'reportes.editar', emite: ['reporte.guardado'] },
      subirFoto: { entrada: '{reporteId, momento: "antes"|"despues", archivo: {src, nombre?, tipo?}, idLocal?, intento?}', salida: 'Archivo', permiso: 'reportes.editar', emite: ['archivo.subido'] },
      enviar: { entrada: '{id, version}', salida: 'Reporte', permiso: 'reportes.editar', emite: ['reporte.enviado', 'enlace.emitido', 'mensaje.programado'] },
    },
  },

  // ── Páginas del cliente (PV-16) ──────────────────────────────────────────
  publico: {
    dueno: 'PV-16', descripcion: 'Páginas por enlace personal. Sin sesión; validan el token.',
    consultas: {
      reserva: { entrada: '{token}', salida: '{estado: "vigente"|"vencido"|"usado", nombre, acuarios, valor, incluido: boolean, cupos, direccionEnRevision: boolean, cita?}', permiso: null, invalidaCon: ['cita.*'] },
      reporte: { entrada: '{token}', salida: '{reporte público sin datos internos, fotos, productosSugeridos, encuestaRespondida}', permiso: null, invalidaCon: ['reporte.*', 'encuesta.respondida', 'producto.solicitado'] },
      preferencias: { entrada: '{token}', salida: '{nombre, consentimientos, baja}', permiso: null, invalidaCon: ['consentimiento.cambiado', 'baja.registrada'] },
      bono: { entrada: '{token}', salida: '{estado: "vigente"|"vencido"|"anulado"|"inexistente", tienda, ciudad?, nombre?, bono?: {codigo, porcentaje, motivo, emitidoEn, validoHasta, estado: "vigente"|"canjeado"|"vencido"|"anulado", canjeadoEn}}', permiso: null, invalidaCon: ['bono.*'], nota: 'Enlace de tipo «bono» (referenciaId = id del bono); vale hasta 30 días después de la vigencia del bono para poder decir que venció.' },
    },
    comandos: {
      reservar: { entrada: '{token, inicio, tecnicoId, notas?}', salida: '{cita, mensaje}', permiso: null, emite: ['cita.reservada', 'enlace.emitido', 'mensaje.programado'] },
      cambiarCita: { entrada: '{token, accion: "reprogramar"|"cancelar", inicio?}', salida: 'Cita', permiso: null, emite: ['cita.reprogramada', 'cita.cancelada'] },
      unirseEspera: { entrada: '{token, preferencia}', salida: 'EnEspera', permiso: null, emite: ['espera.actualizada'] },
      responderEncuesta: { entrada: '{token, respuesta}', salida: '{}', permiso: null, emite: ['encuesta.respondida'] },
      loQuiero: { entrada: '{token, productoId}', salida: '{}', permiso: null, emite: ['producto.solicitado'] },
      guardarPreferencias: { entrada: '{token, servicio: boolean, promociones: boolean, bajaTotal?: boolean}', salida: '{}', permiso: null, emite: ['consentimiento.cambiado', 'baja.registrada'] },
    },
  },

  // ── Conexiones (PV-17) ───────────────────────────────────────────────────
  conexiones: {
    dueno: 'PV-17', descripcion: 'Estado, historial, registro técnico y acciones de cada conector.',
    consultas: {
      listar: { entrada: '{}', salida: '(Conector & {resumen})[]', permiso: 'sesion', invalidaCon: ['conector.*', 'sincronizacion.*'], nota: 'Todas las personas ven el estado resumido (barra superior); el detalle exige conexiones.ver.' },
      obtener: { entrada: '{id}', salida: '{conector, metricas24h, cola, credencial, detalle, notas}', permiso: 'conexiones.ver', invalidaCon: ['conector.*', 'sincronizacion.*', 'mensaje.*'] },
      registro: { entrada: `{conectorId, ${LISTA}}`, salida: 'Pagina<RegistroConector> & {operaciones}', permiso: 'conexiones.ver', invalidaCon: ['conector.*', 'mensaje.*', 'sincronizacion.*'] },
      sincronizaciones: { entrada: `{conectorId, ${LISTA}}`, salida: 'Pagina<Sincronizacion>', permiso: 'conexiones.ver', invalidaCon: ['sincronizacion.*'] },
    },
    comandos: {
      probar: { entrada: '{id}', salida: '{ok: boolean, latenciaMs, detalle}', permiso: 'conexiones.gestionar' },
      reconectar: { entrada: '{id}', salida: 'Conector', permiso: 'conexiones.gestionar', emite: ['conector.estado-cambiado', 'conector.cola-vaciada'] },
      desconectar: { entrada: '{id}', salida: 'Conector', permiso: 'conexiones.gestionar', emite: ['conector.estado-cambiado'] },
      sincronizar: { entrada: '{id, elemento?}', salida: 'Sincronizacion (con elemento: & {recibo})', permiso: 'conexiones.gestionar', emite: ['sincronizacion.iniciada', 'sincronizacion.completada', 'sincronizacion.fallida', 'compra.registrada', 'cliente.creado', 'revision.creada'] },
      cargarArchivos: { entrada: '{archivos: {nombre, contenido}[]}', salida: 'Sincronizacion', permiso: 'conexiones.gestionar', emite: ['sincronizacion.iniciada', 'sincronizacion.completada', 'compra.registrada'], nota: 'Carga manual de respaldo.' },
      configurar: { entrada: '{id, config}', salida: 'Conector', permiso: 'conexiones.gestionar', nota: 'config por conector: todos `pausada`; ventas `carpeta`, `sistema`; archivos `carpeta`; chat-interno `reglas`; calendario `proveedor`, `diasAdelante`; atia `modo` ("atia"|"asistido") y `asistente` ({clasificar, resumir, sugerir, respuestas:{horario, ubicacion, domicilios}, cuando:"siempre"|"fuera-de-turno", escalar:{problema, compra, servicio, baja, pregunta, otro}}).' },
      pausar: { entrada: '{id, pausada?=true}', salida: 'Conector', permiso: 'conexiones.gestionar', nota: 'Atajo de configurar({id, config:{pausada}}). Al reanudar, ventas lee lo acumulado hasta el último corte.' },
      reintentar: { entrada: '{id, elemento: tareaId de la cola}', salida: 'Sincronizacion & {recibo}', permiso: 'conexiones.gestionar', nota: 'Atajo de sincronizar({id, elemento}).' },
    },
  },

  // ── Resultados (PV-18) ───────────────────────────────────────────────────
  resultados: {
    dueno: 'PV-18', descripcion: 'Indicadores calculados con reglas fijas; cada cifra abre su lista.',
    consultas: {
      resumen: { entrada: '{periodo?: Periodo = "mes", comparacion?: "anterior"|"anio-anterior" = "anterior"}', salida: '{indicadores: Indicador[], ventasPorSemana, clientesPorSegmento, alertas: Alerta[], oportunidades}', permiso: 'resultados.resumen', invalidaCon: ['compra.*', 'mensaje.entregado', 'cita.*', 'bono.*', 'oportunidad.*', 'reloj.avanzado'], nota: 'Periodo = "semana"|"mes"|"mes-pasado"|"30d"|"90d"|"trimestre"|"12m"|{desde, hasta}. Una variación sin periodo comparable completo devuelve relativa null y texto «sin periodo comparable».' },
      area: { entrada: '{area: "clientes"|"seguimientos"|"mensajes"|"ofertas"|"servicios"|"equipo", periodo?: Periodo, comparacion?}', salida: '{area, titulo, periodo, comparacion, corte, indicadores, graficos: Record<string, any>, tablas: Record<string, any[]>}', permiso: 'sesion', invalidaCon: ['compra.*', 'mensaje.*', 'cita.*', 'inscripcion.*', 'bono.*', 'oferta.*', 'reporte.enviado', 'reloj.avanzado'], nota: 'Comprueba el permiso del área: clientes → resultados.clientes; seguimientos, mensajes y ofertas → resultados.postventa; servicios → resultados.servicios; equipo → resultados.resumen.' },
      lista: { entrada: `{indicador, periodo, ${LISTA}}`, salida: 'Pagina<{cliente|cita|mensaje}> con el filtro aplicado y visible', permiso: 'sesion', invalidaCon: ['compra.*', 'mensaje.*', 'cita.*', 'inscripcion.*', 'bono.*', 'cliente.*', 'reloj.avanzado'] },
      resumenSemanal: { entrada: '{semana?: FechaCivil}', salida: '{texto: {frase, enlace}[], cifras, alertas, basadoEnCorte}', permiso: 'resultados.exportar', invalidaCon: ['resumen.generado'] },
    },
    comandos: {
      exportar: { entrada: '{recurso, filtro, formato: "csv"}', salida: '{nombreArchivo, contenido: string}', permiso: 'resultados.exportar', emite: ['exportacion.realizada'] },
    },
  },
  asistente: {
    dueno: 'PV-18', descripcion: 'Asistente simulado: interpreta preguntas a un catálogo cerrado y redacta. Nunca inventa cifras ni envía.',
    consultas: {
      preguntar: { entrada: '{texto}', salida: '{interpretacion, respuesta, enlace} | {sinRespuesta: true, sugerencias: string[]}', permiso: 'sesion' },
      redactar: { entrada: '{tipo: "plantilla"|"respuesta", contexto}', salida: '{borrador, avisos: string[]}', permiso: 'sesion' },
    },
    comandos: {},
  },

  // ── Hoy (PV-19) ──────────────────────────────────────────────────────────
  hoy: {
    dueno: 'PV-19', descripcion: 'Lo que requiere atención según el rol.',
    consultas: {
      resumen: { entrada: '{}', salida: 'ResumenHoy', permiso: 'hoy.ver', invalidaCon: ['tarea.*', 'conversacion.*', 'mensaje.recibido', 'cita.*', 'conector.*', 'sincronizacion.*', 'oportunidad.*', 'bono.*', 'relevo.publicado', 'revision.*', 'reloj.avanzado'], nota: 'Claves de ResumenHoy: ahora, hoy, rol, usuario, turno {clave, inicio, fin, siguiente}, relevo (RelevoVigente|null), habil; técnico: solo redirigir:"/tecnico". Resto: porResponder[], tareas {mias, equipo, totalMias, totalEquipo, vencidas}, menciones[], equipo[], saleSolo {pendientes, bloqueados}, loQueCorrioSolo[], oportunidades {total, elementos}|null, cumpleanos[], bonos {dias, total, vigentes, elementos}|null, revisionPendiente:number|null, tecnicos[], citas[] (coordinación y administración), servicios|null (coordinación), alertas[] y negocio|null y actividad[] (administración), ofertasPorAprobar[], borradorRelevo {texto, estado, referencia}[] (nucleo/asistente.redactarRelevo), avisoRelevo: string|null. Un bloque sin permiso llega vacío o null.' },
    },
    comandos: {},
  },
  relevo: {
    dueno: 'PV-19', descripcion: 'Nota de cambio de turno.',
    consultas: { ultimo: { entrada: '{}', salida: 'RelevoVigente | null', permiso: 'hoy.ver', invalidaCon: ['relevo.publicado', 'notificacion.*'], nota: 'RelevoVigente = NotaRelevo & {autor: Persona, esMia, notificacionId: string|null, vista: boolean, vistaEn: Instante|null, respuestas: {id, autor, creadoEn, texto}[], historial: {id, turno, creadoEn, autor, puntos, respuestas: number}[]}. Marcar vista = notificaciones.marcarLeidas con notificacionId.' } },
    comandos: { publicar: { entrada: '{puntos: {texto (3–280), estado?: "abierto"|"esperando-cliente"|"urgente", referencia?: {coleccion, id}}[] (1–8), respuestaA?: IdRelevo}', salida: 'NotaRelevo', permiso: 'relevo.escribir', emite: ['relevo.publicado', 'notificacion.creada'], nota: 'Con respuestaA responde a una nota (auditoría relevo.responder) y avisa solo a su autor.' } },
  },

  // ── Ajustes (PV-20) ──────────────────────────────────────────────────────
  ajustes: {
    dueno: 'PV-20', descripcion: 'Reglas con valor por defecto (contratos/ajustes.js) y cambios auditados.',
    consultas: {
      listar: { entrada: '{grupo?}', salida: '{definicion: DefAjuste, valor, porDefecto: boolean, cambiadoPor?, cambiadoEn?}[]', permiso: 'ajustes.ver', invalidaCon: ['ajuste.cambiado'] },
    },
    comandos: {
      cambiar: { entrada: '{clave, valor, motivo?}', salida: 'Ajuste', permiso: 'ajustes.editar', permisoAlterno: AJUSTES_HORARIOS, emite: ['ajuste.cambiado'], nota: 'Las claves de los grupos horarios, servicios, agenda y reportes también con ajustes.horarios. Auditoría: una fila con el antes y el después.' },
      restablecer: { entrada: '{clave}', salida: 'Ajuste', permiso: 'ajustes.editar', permisoAlterno: AJUSTES_HORARIOS, emite: ['ajuste.cambiado'] },
    },
  },
  usuarios: {
    dueno: 'PV-20', descripcion: 'Equipo y roles.',
    consultas: { listar: { entrada: '{}', salida: 'Usuario[] (con invitadoEn, activadoEn, desactivadoEn)', permiso: 'sesion', invalidaCon: ['usuario.guardado'] } },
    comandos: { guardar: { entrada: '{usuario: Partial<Usuario>, version?}', salida: 'Usuario', permiso: 'usuarios.gestionar', emite: ['usuario.guardado'], nota: 'Sin id invita (queda inactiva hasta activarla). Debe quedar una persona activa en Administración.' } },
  },
  zonas: {
    dueno: 'PV-20', descripcion: 'Cobertura por barrios.',
    consultas: { listar: { entrada: '{}', salida: 'Zona[]', permiso: 'sesion', invalidaCon: ['zona.guardada'] } },
    comandos: { guardar: { entrada: '{zona: Partial<Zona>, version?}', salida: 'Zona', permiso: 'ajustes.horarios', emite: ['zona.guardada'], nota: 'Un barrio vive en una sola zona: se retira de las demás.' } },
  },
  catalogo: {
    dueno: 'PV-20', descripcion: 'Productos (qué es un kit, cuánto dura cada consumible), categorías y tipos de servicio con tarifas.',
    consultas: {
      productos: { entrada: `${LISTA} filtro: {texto?, categoriaId?, esKit?: boolean, familiaKit?, consumible?: boolean, sinDuracion?: boolean} orden: {clave: "nombre"|"categoria"|"precio"|"duracionConsumoDias", sentido: "asc"|"desc"}`, salida: 'Pagina<Producto>', permiso: 'sesion', invalidaCon: ['catalogo.cambiado'] },
      categorias: { entrada: '{}', salida: '(Categoria & {productos, sinDuracion})[]', permiso: 'sesion', invalidaCon: ['catalogo.cambiado'] },
      servicios: { entrada: '{}', salida: 'TipoServicio[]', permiso: 'sesion', invalidaCon: ['catalogo.cambiado'] },
    },
    comandos: {
      guardarProducto: { entrada: '{producto: Partial<Producto>, version}', salida: 'Producto', permiso: 'ajustes.editar', emite: ['catalogo.cambiado'] },
      guardarCategoria: { entrada: '{categoria: Partial<Categoria>, version}', salida: 'Categoria', permiso: 'ajustes.editar', emite: ['catalogo.cambiado'] },
      guardarServicio: { entrada: '{servicio: Partial<TipoServicio>, version}', salida: 'TipoServicio', permiso: 'ajustes.editar', emite: ['catalogo.cambiado'] },
    },
  },
  auditoria: {
    dueno: 'PV-20', descripcion: 'Registro de actividad.',
    consultas: { listar: { entrada: `${LISTA} filtro: {entidad?: string|string[] ("ajustes:mensajes"|"ajustes:servicios"|"ajustes:reglas" separan las reglas por área), actorId?: string|string[] ("sistema" = automático), desde?: FechaCivil, hasta?: FechaCivil}`, salida: 'Pagina<EventoAuditoria & {actor: {id, nombre, rol, iniciales}|null}>', permiso: 'auditoria.ver', invalidaCon: ['auditoria.registrada'] } },
    comandos: {},
  },
};

/**
 * Comprueba si un nombre de evento encaja con un patrón (`mensaje.*` o nombre exacto).
 * @param {string} patron @param {string} nombre
 */
export function encajaEvento(patron, nombre) {
  return patron.endsWith('.*') ? nombre.startsWith(patron.slice(0, -1)) : patron === nombre;
}
