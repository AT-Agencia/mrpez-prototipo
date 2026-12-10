// @ts-check
/**
 * Contrato de entidades del prototipo v2 de MR. PEZ.
 *
 * ÚNICO ESCRITOR: coordinador (PV-00). Un campo o colección nueva se pide por escrito en la entrega.
 * Sin importaciones: se carga igual en Node y en el navegador.
 *
 * Convenciones
 * - Identificadores con prefijo y número: `CLI-0042` (mínimo 4 dígitos; crecen si hace falta).
 *   Los conectores usan su nombre como id (`atia`, `ventas`…). Los ajustes se identifican por `clave`.
 * - Instantes en ISO 8601 con zona de Bogotá: `2026-12-07T08:30:00-05:00`.
 * - Fechas civiles `AAAA-MM-DD`; horas `HH:MM`.
 * - Dinero en pesos colombianos enteros (sin decimales).
 * - Toda entidad guardada lleva `creadoEn`, `actualizadoEn` y `version` (entero que sube en cada escritura).
 * - Los valores calculados (valor de 12 meses, segmento, etapa, recompra esperada) los calcula el núcleo
 *   (PV-06); si una colección los guarda como caché, lo dice el campo y se recalculan, no se editan.
 */

/** @typedef {string} Instante  ISO 8601 con desplazamiento `-05:00`. */
/** @typedef {string} FechaCivil  `AAAA-MM-DD`. */
/** @typedef {string} Hora  `HH:MM` en 24 horas. */
/** @typedef {number} Pesos  Entero en COP. */

/**
 * @typedef {Object} Base
 * @property {string} id
 * @property {Instante} creadoEn
 * @property {Instante} actualizadoEn
 * @property {number} version
 */

/** @typedef {'administracion'|'atencion'|'coordinacion'|'tecnico'} Rol */
export const ROLES = /** @type {const} */ (['administracion', 'atencion', 'coordinacion', 'tecnico']);
export const NOMBRES_ROL = {
  administracion: 'Administración',
  atencion: 'Atención y ventas',
  coordinacion: 'Coordinación de mantenimiento',
  tecnico: 'Técnico',
};

/**
 * Canales por los que un contacto escribe. ATIA Chat entrega WhatsApp, Messenger e Instagram.
 * @typedef {'whatsapp'|'messenger'|'instagram'|'telefono'|'correo'} Canal
 */
export const CANALES = /** @type {const} */ (['whatsapp', 'messenger', 'instagram', 'telefono', 'correo']);
export const NOMBRES_CANAL = {
  whatsapp: 'WhatsApp', messenger: 'Facebook Messenger', instagram: 'Instagram', telefono: 'Teléfono', correo: 'Correo',
};

/**
 * Dos autorizaciones por cliente: mensajes de servicio y promociones.
 * @typedef {'servicio'|'promociones'} Proposito
 */
export const PROPOSITOS = /** @type {const} */ (['servicio', 'promociones']);

/**
 * @typedef {Object} Consentimiento
 * @property {'otorgado'|'revocado'|'sin-registro'} estado
 * @property {Instante} [fecha]
 * @property {'mostrador'|'whatsapp'|'pagina-preferencias'|'importacion'|'equipo'} [origen]
 * @property {string} [evidencia]  Texto breve: «Casilla firmada en caja», «Respondió SÍ al mensaje»…
 */

/** Niveles de baja. `todo` mantiene los avisos de una cita o un reporte en curso. */
export const NIVELES_BAJA = /** @type {const} */ (['promociones', 'todo']);

/** Etapas del ciclo de vida (las calcula el núcleo). */
export const ETAPAS_CLIENTE = /** @type {const} */ (['prospecto', 'nuevo', 'activo', 'en-riesgo', 'inactivo', 'baja']);

/** Los siete segmentos del análisis 07 (umbrales en ajustes `segmentos.*`). */
export const SEGMENTOS_PREDEFINIDOS = /** @type {const} */ ([
  'recien-llegados', 'fieles', 'grandes-acuaristas', 'prometedores', 'en-riesgo', 'dormidos', 'ocasionales',
]);
export const NOMBRES_SEGMENTO = {
  'recien-llegados': 'Recién llegados', fieles: 'Fieles', 'grandes-acuaristas': 'Grandes acuaristas',
  prometedores: 'Prometedores', 'en-riesgo': 'En riesgo', dormidos: 'Dormidos', ocasionales: 'Ocasionales',
};

// ─────────────────────────────────────────────────────────────────────────────
// Typedefs por entidad
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @typedef {Base & {
 *   nombre: string, rol: Rol, iniciales: string, activo: boolean,
 *   turno?: 'manana'|'tarde', zonas?: string[], capacidadHorasDia?: number,
 *   usuarioChatInterno?: string|null, correo?: string,
 *   invitadoEn?: Instante|null, invitadoPor?: string|null, activadoEn?: Instante|null, desactivadoEn?: Instante|null
 * }} Usuario  Persona sintética. Sin contraseñas: el ingreso elige persona.
 */

/**
 * @typedef {Base & {
 *   nombre: string, tipo: 'persona'|'empresa',
 *   documento?: {tipo:'CC'|'NIT'|'CE'|'PAS', numero:string, normalizado:string}|null,
 *   cumpleanos?: {dia:number, mes:number}|null,
 *   direccion?: string|null, barrio?: string|null, zonaId?: string|null, direccionVerificada?: boolean,
 *   consentimientos: {servicio: Consentimiento, promociones: Consentimiento},
 *   baja: null|'promociones'|'todo',
 *   origen: 'ventas'|'mostrador'|'conversacion'|'historico'|'manual',
 *   etiquetas: string[], responsableId?: string|null, clienteDesde?: FechaCivil,
 *   etapa?: string, segmento?: string|null, fusionadoEn?: string|null,
 *   fusion?: {destinoId:string, en:Instante, deshacerHasta:Instante, por:string|null}|null,
 *   accionesDescartadas?: {accion:string, motivo:string, en:Instante, por:string|null}[]
 * }} Cliente  `fusionadoEn` guarda el id de la ficha que la absorbió; `fusion` el detalle para deshacerla.
 *   `accionesDescartadas`: próximas acciones sugeridas que la tienda descartó (vuelven si hay compra nueva).  «Consumidor final» NO es cliente: sus compras van con `clienteId: null`.
 */

/**
 * Identidad de contacto = canal + identificador. El teléfono es opcional: WhatsApp admite
 * nombre de usuario y ATIA entrega un identificador propio por contacto.
 * @typedef {Base & {
 *   clienteId: string|null, canal: Canal, identificador: string,
 *   telefono?: string|null, nombreVisible?: string, principal: boolean,
 *   compartido: boolean, sinWhatsapp?: boolean, verificado: boolean
 * }} Contacto
 */

/**
 * Cola única «Revisión de datos».
 * @typedef {Base & {
 *   tipo: 'identidad-dudosa'|'telefono-invalido'|'nota-credito-sin-factura'|'estructura-cambiada'|'duplicado'|'cumpleanos-sin-vincular'|'direccion-por-verificar'|'conversacion-sin-cliente'|'venta-antigua',
 *   estado: 'abierto'|'resuelto'|'descartado',
 *   referencia: {coleccion:string, id:string},
 *   candidatos: {clienteId:string, puntaje:number, evidencia:string[]}[],
 *   impacto?: string, resolucion?: 'vincular'|'crear-cliente'|'venta-mostrador'|'fusionar'|'separar'|'descartar'|'corregir',
 *   fila?: {nombre:string, dia:number, mes:number, documento?:string|null}|null,
 *   resueltoPor?: string|null, resueltoEn?: Instante|null
 * }} CasoRevision
 */

/**
 * @typedef {Base & {
 *   clienteId: string, nombre: string, tipo: 'acuario'|'pecera'|'bettera', litros: number,
 *   medidas?: {alto:number, ancho:number, fondo:number, verificadas:boolean}|null,
 *   montadoEn?: FechaCivil|null, kitProductoId?: string|null, compraId?: string|null,
 *   filtracion?: string, frecuenciaMantenimientoDias?: number|null, notas?: string, activo: boolean
 * }} Acuario
 */

/**
 * Documento de venta. Las líneas van dentro del documento.
 * @typedef {Base & {
 *   documento: {prefijo:string, numero:string, canonico:string},
 *   tipoDocumento: 'factura'|'nota-credito'|'devolucion',
 *   fecha: Instante, clienteId: string|null, ventaMostrador: boolean, vendedor?: string,
 *   lineas: {productoId:string, cantidad:number, precio:Pesos, descuento:Pesos, total:Pesos}[],
 *   subtotal: Pesos, descuento: Pesos, impuesto: Pesos, total: Pesos,
 *   bonoId?: string|null, referenciaId?: string|null,
 *   origen: 'sincronizacion'|'carga-manual'|'mostrador', sincronizacionId?: string|null, corte?: Hora|null
 * }} Compra
 */

/**
 * @typedef {Base & {
 *   codigoOrigen: string, nombre: string, categoriaId: string, precio: Pesos,
 *   esKit: boolean, familiaKit?: 'acuario'|'pecera'|'bettera'|null, incluyeMantenimiento: boolean,
 *   duracionConsumoDias?: number|null, sugerible: boolean, activo: boolean
 * }} Producto
 */

/** @typedef {Base & {nombre:string, consumible:boolean, cicloDias?:number|null}} Categoria */

/**
 * @typedef {Base & {
 *   clienteId: string|null, contactoId: string, canal: Canal,
 *   estado: 'abierta'|'pendiente'|'cerrada', asignadaA: string|null,
 *   ventanaHasta: Instante|null, intencion?: 'pregunta'|'problema'|'compra'|'servicio'|'baja'|'otro'|null,
 *   resumen?: string|null, etiquetas: string[], ultimoMensajeEn: Instante, noLeidos: number
 * }} Conversacion
 */

/** Estados del mensaje saliente (cola de salida) y del entrante. */
export const ESTADOS_MENSAJE = /** @type {const} */ ([
  'programado', 'retenido', 'en-cola', 'aceptado', 'enviado', 'entregado', 'leido',
  'fallido', 'fallido-definitivo', 'cancelado', 'envio-asistido', 'recibido',
]);

/**
 * @typedef {Base & {
 *   conversacionId: string|null, clienteId: string|null, contactoId: string, canal: Canal,
 *   direccion: 'entrante'|'saliente'|'interna',
 *   tipo: 'texto'|'plantilla'|'imagen'|'documento'|'nota'|'respuesta-boton',
 *   plantillaId?: string|null, variables?: Record<string,string>, cuerpo: string,
 *   botones?: {tipo:'respuesta'|'enlace', texto:string, valor?:string}[],
 *   estado: typeof ESTADOS_MENSAJE[number], motivoRetencion?: string|null, codigoError?: string|null,
 *   intentos: number, categoriaCobro: 'marketing'|'utilidad'|'servicio'|null, costoEstimado: Pesos,
 *   origen: 'manual'|'seguimiento'|'oferta'|'servicio'|'asistente'|'cliente'|'sistema', origenId?: string|null,
 *   autorId?: string|null, claveEvento: string,
 *   programadoPara?: Instante|null, enviadoEn?: Instante|null, entregadoEn?: Instante|null, leidoEn?: Instante|null,
 *   referenciaExterna?: string|null,
 *   via?: 'pagina'  (entrante hecho desde una página del cliente, p. ej. «Lo quiero»: no abre la ventana de 24 h)
 * }} Mensaje  `claveEvento` impide duplicados: el mismo efecto nunca crea dos mensajes.
 */

/**
 * @typedef {Base & {
 *   nombre: string, categoria: 'marketing'|'utilidad', proposito: Proposito, idioma: 'es_CO',
 *   encabezado?: {tipo:'texto'|'imagen'|'documento', valor:string}|null, cuerpo: string, pie?: string|null,
 *   variables: string[], botones: {tipo:'respuesta'|'enlace', texto:string, valor?:string}[],
 *   estadoAprobacion: 'borrador'|'en-revision'|'aprobada'|'rechazada'|'recategorizada'|'pausada',
 *   motivoRechazo?: string|null, calidad: 'alta'|'media'|'baja'|'sin-datos',
 *   clave?: string
 * }} Plantilla  Cuerpo con variables `{{nombre}}`. `clave` estable de las plantillas base (`PLANTILLAS_BASE` de
 *   `nucleo/seguimientos.js`); con ella los seguimientos predefinidos encuentran su plantilla.
 */

/**
 * Seguimiento automático (recorrido). Editar publica versión nueva; las inscripciones vivas
 * terminan en la versión con la que empezaron.
 * @typedef {Base & {
 *   nombre: string, descripcion: string, proposito: Proposito, prioridad: number,
 *   disparador: {tipo:'compra-kit'|'compra-categoria'|'servicio-realizado'|'fecha-anual'|'inactividad'|'manual'|'segmento', config: Record<string, any>},
 *   pasos: PasoSeguimiento[], estado: 'activo'|'pausado'|'borrador', versionPublicada: number,
 *   predefinido: boolean, clave?: string,
 *   versiones?: {version:number, pasos:PasoSeguimiento[], publicadaEn?:Instante}[],
 *   borrador?: {nombre?:string, descripcion?:string, pasos?:PasoSeguimiento[], guardadoEn:Instante, autorId:string|null}|null
 * }} Seguimiento  `clave` estable de los predefinidos (`acompanamiento-acuario`, `cumpleanos`…). `versiones`
 *   guarda los pasos de cada versión publicada (`publicarVersion`, `pasosDeVersion` de `nucleo/seguimientos.js`).
 */

/**
 * @typedef {{id:string, tipo:'esperar'|'enviar'|'tarea'|'bono'|'condicion'|'salida', titulo:string, config: Record<string, any>}} PasoSeguimiento
 * - esperar: {dias?:number, semanas?:number, meses?:number, hora?:Hora, desdeInicio?:boolean, antesDeVencerBono?:number}
 * - enviar: {plantillaId:string, variables?:Record<string,string>, proposito?:Proposito} (en los predefinidos, `plantillaId`
 *   lleva la `clave` de la plantilla hasta que `vincularPlantillas` la cambia por el id real)
 * - tarea: {tipo:string, titulo:string, rolDestino?:Rol}
 * - bono: {porcentaje:number, vigencia:'cumpleanos'|{dias:number}}
 * - condicion: {si:'respondio'|'compro-categoria'|'tiene-consentimiento'|'abrio-enlace'|'reservo'|'bono-canjeado'|'beneficio-disponible', valor?:string, dias?:number, entonces:'continuar'|'saltar'|'terminar'}
 * - salida: {motivo:string}
 */

/**
 * @typedef {Base & {
 *   seguimientoId: string, seguimientoVersion: number, clienteId: string,
 *   acuarioId?: string|null, compraId?: string|null,
 *   estado: 'activa'|'pausada'|'completada'|'objetivo-cumplido'|'baja'|'interrumpida',
 *   pasoActual: number, proximoPasoEn: Instante|null, iniciadaEn: Instante,
 *   pausadaPor?: 'respuesta'|'persona'|'seguimiento-pausado'|null, salidaMotivo?: string|null,
 *   historica: boolean, esAcompanamiento?: boolean,
 *   manual?: boolean, pausaMotivo?: string|null, pausadaEn?: Instante|null, terminadaEn?: Instante|null, categoriaId?: string|null
 * }} Inscripcion  `historica` = importada del tablero anterior; no se reactiva sin confirmación.
 *   `esAcompanamiento` marca el acompañamiento de compra aunque no tenga `compraId` (cuenta para la etapa «nuevo»).
 *   `manual`: inscrita a mano por una persona. `categoriaId`: categoría de la reposición (`compra-categoria`).
 */

/**
 * @typedef {Base & {
 *   inscripcionId: string, pasoId: string, programadoPara: Instante, ejecutadoEn: Instante|null,
 *   resultado: 'pendiente'|'enviado'|'omitido'|'retenido'|'fallido'|'tarea-creada'|'bono-emitido'|'condicion-cumplida'|'condicion-no-cumplida',
 *   motivo?: string|null, mensajeId?: string|null, seguimientoId?: string, clienteId?: string
 * }} PasoEjecutado  `seguimientoId` y `clienteId` se copian de la inscripción para listar la actividad sin cruzar.
 */

/**
 * Regla: árbol `{y:[…]}` / `{o:[…]}` / hoja `{campo, operador, valor}`.
 * @typedef {{y: Condicion[]}|{o: Condicion[]}|{campo:string, operador:'='|'!='|'>'|'>='|'<'|'<='|'en'|'no-en'|'existe'|'no-existe', valor?:any}} Condicion
 */
/** @typedef {Base & {nombre:string, descripcion:string, regla:Condicion, predefinido:boolean, accionSugerida?:string, tamano?:number|null, calculadoEn?:Instante|null}} Segmento */

/**
 * Campaña de oferta (sección Ofertas).
 * @typedef {Base & {
 *   nombre: string, segmentoId?: string|null, regla?: Condicion|null, plantillaId: string,
 *   variables?: Record<string,string>, programadaPara?: Instante|null,
 *   estado: 'borrador'|'por-aprobar'|'programada'|'enviando'|'finalizada'|'cancelada',
 *   creadaPor: string, aprobadaPor?: string|null, grupoControlPct: number, bonoPorcentaje?: number|null,
 *   audiencia: {total:number, destinatarios:number, control:number, excluidos:{sinConsentimiento:number, baja:number, tope:number, sinCanal:number}},
 *   costoEstimado: Pesos,
 *   metricas: {enviados:number, entregados:number, leidos:number, respondidos:number, bajas:number, compradores:number, ventasAsociadas:Pesos},
 *   controlIds?: string[], destinatariosIds?: string[],
 *   lotes?: {numero:number, programadoPara:Instante, cantidad:number, enviadoEn:Instante|null, enviados?:number}[],
 *   pausada?: boolean, pausadaEn?: Instante|null, pausadaPor?: string|null, reanudaciones?: number, claveEnvio?: string
 * }} Oferta  `controlIds`: grupo de control (no recibe la oferta; sirve para comparar compras). `lotes`: reparto diario
 *   del envío según el límite de la conexión. `pausada`: el envío espera hasta reanudarse. `claveEnvio`: base de la clave
 *   idempotente de cada mensaje (`oferta:<id>:<cliente>`).
 */

/**
 * @typedef {Base & {
 *   codigo: string, clienteId: string, motivo: 'cumpleanos'|'oferta'|'servicio', origenId?: string|null,
 *   porcentaje: number, emitidoEn: Instante, validoHasta: Instante,
 *   estado: 'vigente'|'canjeado'|'vencido'|'anulado', canjeadoEn?: Instante|null, compraId?: string|null, documentoCanje?: string|null,
 *   manual?: boolean, emitidoPor?: string|null, nota?: string|null, canjeDeshecho?: {en:Instante, documento:string|null}|null
 * }} Bono
 */

/**
 * @typedef {Base & {
 *   clienteId: string, tipo: 'reposicion'|'reactivacion'|'incluido-sin-usar'|'producto-sugerido',
 *   categoriaId?: string|null, productoId?: string|null, motivo: string, valorEstimado?: Pesos|null,
 *   estado: 'nueva'|'contactada'|'convertida'|'descartada'|'pospuesta', asignadaA?: string|null, posponerHasta?: FechaCivil|null
 * }} Oportunidad
 */

/**
 * Catálogo de servicios.
 * @typedef {Base & {
 *   nombre: string, tipo: 'mantenimiento'|'instalacion'|'asesoria', duracionMin: number,
 *   tarifas: {hastaLitros:number|null, precio:Pesos|null}[], incluidoPorKit: boolean, activo: boolean
 * }} TipoServicio  `precio: null` = «a cotizar».
 */

/** @typedef {Base & {nombre:string, barrios:string[], estado:'cubierta'|'revisar'|'fuera'}} Zona */

/** @typedef {Base & {tecnicoId:string, inicio:Instante, fin:Instante, tipo:'disponible'|'bloqueo', motivo?:string|null}} Disponibilidad */

/**
 * @typedef {Base & {
 *   clienteId: string, acuarioIds: string[], tipoServicioId: string, tecnicoId: string|null,
 *   inicio: Instante, fin: Instante, trasladoMin: number,
 *   estado: 'reservada'|'confirmada'|'en-camino'|'en-curso'|'realizada'|'fallida'|'cancelada',
 *   motivo?: string|null, origen: 'enlace'|'equipo'|'plan'|'lista-espera',
 *   financiacion: 'incluida'|'pagada'|'plan', valor: Pesos, direccion: string, zonaId: string|null,
 *   beneficioId?: string|null, planId?: string|null, solicitudId?: string|null, notasAcceso?: string|null,
 *   enlaceId?: string|null  (enlace personal con el que el cliente la reservó)
 * }} Cita  `notasAcceso`: indicaciones que deja el cliente al reservar por su enlace (portería, parqueo).
 */

/**
 * Tablero de solicitudes de Servicios.
 * @typedef {Base & {
 *   clienteId: string, acuarioIds: string[], tipoServicioId: string,
 *   etapa: 'nueva'|'por-agendar'|'agendada'|'en-espera'|'cerrada', motivoCierre?: string|null,
 *   origen: 'seguimiento'|'equipo'|'cliente'|'plan', invitadaEn?: Instante|null, citaId?: string|null
 * }} Solicitud
 */

/** @typedef {Base & {clienteId:string, acuarioId:string, compraId:string, validoHasta:Instante, estado:'disponible'|'reservado'|'usado'|'vencido'}} Beneficio  Mantenimiento incluido por kit de acuario. */

/**
 * Enlace personal para páginas del cliente.
 * @typedef {Base & {
 *   token: string, tipo: 'reserva'|'reporte'|'preferencias'|'bono', clienteId: string, referenciaId?: string|null,
 *   emitidoEn: Instante, validoHasta: Instante|null, estado: 'vigente'|'usado'|'vencido'|'anulado'
 * }} EnlacePublico
 */

/** @typedef {Base & {clienteId:string, tipoServicioId:string, acuarioIds:string[], preferencia:{dias?:number[], franja?:'manana'|'tarde'|null, zonaId?:string|null}, estado:'esperando'|'ofrecida'|'asignada'|'retirada', ofertaHasta?:Instante|null, cupoOfrecido?:{inicio:Instante, tecnicoId:string}|null}} EnEspera */

/** @typedef {Base & {clienteId:string, acuarioId:string, frecuenciaDias:number, precio:Pesos, estado:'activo'|'pausado'|'en-riesgo'|'terminado', proximaVisita?:FechaCivil|null, cupoRetenidoHasta?:Instante|null}} PlanMantenimiento */

/** @typedef {Base & {clienteId:string, productoId:string, cantidad:number, semana:FechaCivil, aDomicilio:boolean, estado:'pedido'|'cerrado'|'llego-parcial'|'llego'|'entregado'|'cancelado', avisadoEn?:Instante|null}} EncargoAlimento  `semana` = lunes de la semana del pedido. */

/**
 * @typedef {Base & {
 *   citaId: string, acuarioId: string, tecnicoId: string, resultado: 'realizado'|'fallido', motivoFallo?: string|null,
 *   llegadaEn?: Instante|null, salidaEn?: Instante|null, estadoInicial?: string,
 *   parametros: {ph?:number, temperatura?:number, amonio?:number, nitritos?:number, nitratos?:number, kh?:number, gh?:number},
 *   checklist: {item:string, ok:boolean, nota?:string}[], actividades: string[],
 *   fotos: {antes:string[], despues:string[]}, recomendaciones: string,
 *   productosSugeridos: {productoId:string, motivo:string}[], frecuenciaRecomendadaDias: number|null,
 *   conformidad?: {nombre:string, en:Instante}|null,
 *   estado: 'borrador'|'pendiente-subida'|'enviado'|'entregado', tokenPublico?: string|null,
 *   encuesta?: {respuesta:'excelente'|'bien'|'mejorable', en:Instante, comentario?:string|null, origen?:'pagina'|'whatsapp'}|null,
 *   productosPedidos?: {productoId:string, en:Instante, mensajeId:string|null}[]
 * }} Reporte  `fotos` guarda ids de Archivo.
 */

/** @typedef {Base & {nombre:string, tipo:string, tamano:number, clave:string, estado:'subiendo'|'listo'|'fallido', referencia?:{coleccion:string, id:string}|null}} Archivo  `clave` apunta al Blob en la persistencia. */

/**
 * @typedef {Base & {
 *   tipo: 'tomar-conversacion'|'llamar'|'revisar-datos'|'verificar-direccion'|'reporte-atrasado'|'oportunidad'|'encuesta-baja'|'reanudar-seguimiento'|'general',
 *   titulo: string, detalle?: string, clienteId?: string|null, referencia?: {coleccion:string, id:string}|null,
 *   asignadaA: string|null, rolDestino?: Rol|null, venceEn?: Instante|null,
 *   prioridad: 'alta'|'media'|'baja', estado: 'abierta'|'en-curso'|'hecha'|'descartada',
 *   origen: 'automatica'|'persona', creadaPor?: string|null, productoId?: string|null
 * }} Tarea  `asignadaA: null` = cola compartida del rol.
 */

/** @typedef {Base & {autorId:string, turno:'manana'|'tarde', puntos:{texto:string, estado:'abierto'|'esperando-cliente'|'urgente', referencia?:{coleccion:string, id:string}|null}[], respuestaA?:string}} NotaRelevo  `respuestaA`: id de la nota a la que responde (las respuestas no son notas vigentes). */
/** @typedef {Base & {clienteId:string, autorId:string, texto:string, menciones:string[]}} Nota */
/** @typedef {Base & {clienteId:string|null, lista:string, etapa:string, titulo:string, resumen:string, fechaOriginal:FechaCivil, estadoOriginal:'activa'|'terminada'|'archivada'|'plantilla', reanudado:boolean}} ExpedienteHistorico  Importado del tablero anterior; solo consulta. */

/**
 * @typedef {Base & {
 *   usuarioId: string|null, rol: Rol|null,
 *   tipo: 'asignacion'|'respuesta'|'alerta-conexion'|'recordatorio'|'error-envio'|'sistema',
 *   texto: string, enlace: string|null, leidaEn: Instante|null, copiaChatInterno?: 'no'|'en-cola'|'enviada'|'fallida',
 *   clave?: string
 * }} Notificacion  `clave` opcional evita duplicados: crear dos veces con la misma clave devuelve la existente.
 */

/** @typedef {Base & {instante:Instante, actorId:string|null, rol:Rol|null, accion:string, entidad:string, entidadId:string|null, antes?:any, despues?:any, motivo?:string|null, nombreRegistro?:string|null, actorNombre?:string|null}} EventoAuditoria  Una fila por comando (API base); `nombreRegistro`: nombre legible de la persona, zona o producto cambiado. `actorNombre`: actor sin usuario («Cliente (enlace personal)» en las páginas públicas, con `actorId: null`). */

/** Conector: ver `contratos/conectores.js`. Se guarda en la colección `conectores` con id = nombre del conector. */

/** @typedef {Base & {conectorId:string, instante:Instante, direccion:'saliente'|'entrante', operacion:string, estadoHttp:number, latenciaMs:number, correlacion:string, intento:number, carga:any, referencia?:{coleccion:string, id:string}|null}} RegistroConector */

/**
 * @typedef {Base & {
 *   conectorId: string, corte: Hora|null, inicio: Instante, fin: Instante|null,
 *   estado: 'en-curso'|'completa'|'con-advertencias'|'fallida',
 *   archivos: {nombre:string, filas:number, estado:'leido'|'faltante'|'tardio'|'repetido'|'invalido'}[],
 *   leidos: number, creados: number, actualizados: number, repetidos: number,
 *   rechazados: {fila:number, causa:string, archivo?:string}[], manual: boolean,
 *   tipo?: 'ventas'|'cumpleanos'|'avisos'|'calendario'|'archivos'|'plantillas', clave?: string,
 *   ventana?: {desde:Instante|FechaCivil, hasta:Instante|FechaCivil}|null, intentos?: number, carga?: boolean,
 *   causa?: string|null, codigo?: string|null, reintentoEn?: Instante|null, enEspera?: boolean,
 *   clientesNuevos?: number, casos?: string[], compraIds?: string[], recuperaDe?: string
 * }} Sincronizacion  Los campos opcionales los pone Conexiones (PV-17): `clave` idempotente del corte,
 *   `ventana` leída, `enEspera` (aguarda la reconexión) o `reintentoEn`, y los casos de revisión abiertos.
 *   `recuperaDe`: la lectura vuelve a leer la franja de esa sincronización, que falló cuando el corte
 *   siguiente ya había empezado (la franja quedó en `Conector.lectura.pendientes` de `ventas`).
 */

/** @typedef {Base & {tipo:string, ejecutarEn:Instante, clave:string, datos:any, estado:'pendiente'|'ejecutada'|'fallida'|'cancelada', intentos:number, ultimoError?:string|null}} TareaProgramada */

/** @typedef {{clave:string, valor:any, version:number, cambiadoPor:string|null, cambiadoEn:Instante, vigenteDesde:Instante}} Ajuste  Solo guarda lo que difiere del valor por defecto de `contratos/ajustes.js`. */

// ─────────────────────────────────────────────────────────────────────────────
// Esquemas: colección, prefijo, requeridos, enumeraciones e índices secundarios.
// El almacén (PV-02) crea los índices declarados aquí; el generador (PV-03) y las
// pruebas validan con `validarEntidad`.
// ─────────────────────────────────────────────────────────────────────────────

const ESTADO_CONSENTIMIENTO = ['otorgado', 'revocado', 'sin-registro'];

/**
 * @typedef {{prefijo:string|null, requeridos:string[], enums?:Record<string, readonly string[]>, indices?:string[], idLibre?:boolean}} Esquema
 * @type {Record<string, Esquema>}
 */
export const ESQUEMAS = {
  usuarios: { prefijo: 'USR', requeridos: ['nombre', 'rol', 'activo'], enums: { rol: ROLES }, indices: ['rol'] },
  clientes: {
    prefijo: 'CLI', requeridos: ['nombre', 'tipo', 'consentimientos', 'origen', 'etiquetas'],
    enums: { tipo: ['persona', 'empresa'], origen: ['ventas', 'mostrador', 'conversacion', 'historico', 'manual'] },
    indices: ['zonaId', 'segmento', 'etapa'],
  },
  contactos: {
    prefijo: 'CON', requeridos: ['canal', 'identificador', 'principal', 'compartido', 'verificado'],
    enums: { canal: CANALES }, indices: ['clienteId', 'telefono', 'identificador'],
  },
  revision: {
    prefijo: 'REV', requeridos: ['tipo', 'estado', 'referencia', 'candidatos'],
    enums: {
      tipo: ['identidad-dudosa', 'telefono-invalido', 'nota-credito-sin-factura', 'estructura-cambiada', 'duplicado', 'cumpleanos-sin-vincular', 'direccion-por-verificar', 'conversacion-sin-cliente', 'venta-antigua'],
      estado: ['abierto', 'resuelto', 'descartado'],
    },
    indices: ['estado', 'tipo'],
  },
  acuarios: { prefijo: 'ACU', requeridos: ['clienteId', 'nombre', 'tipo', 'litros', 'activo'], enums: { tipo: ['acuario', 'pecera', 'bettera'] }, indices: ['clienteId'] },
  compras: {
    prefijo: 'VEN', requeridos: ['documento', 'tipoDocumento', 'fecha', 'ventaMostrador', 'lineas', 'total', 'origen'],
    enums: { tipoDocumento: ['factura', 'nota-credito', 'devolucion'], origen: ['sincronizacion', 'carga-manual', 'mostrador'] },
    indices: ['clienteId', 'fecha', 'sincronizacionId'],
  },
  productos: { prefijo: 'PRO', requeridos: ['codigoOrigen', 'nombre', 'categoriaId', 'precio', 'esKit', 'incluyeMantenimiento', 'sugerible', 'activo'], indices: ['categoriaId'] },
  categorias: { prefijo: 'CAT', requeridos: ['nombre', 'consumible'] },
  conversaciones: {
    prefijo: 'CNV', requeridos: ['contactoId', 'canal', 'estado', 'ultimoMensajeEn', 'etiquetas', 'noLeidos'],
    enums: { canal: CANALES, estado: ['abierta', 'pendiente', 'cerrada'] },
    indices: ['clienteId', 'contactoId', 'estado', 'asignadaA'],
  },
  mensajes: {
    prefijo: 'MSG', requeridos: ['contactoId', 'canal', 'direccion', 'tipo', 'cuerpo', 'estado', 'intentos', 'costoEstimado', 'origen', 'claveEvento'],
    enums: {
      direccion: ['entrante', 'saliente', 'interna'], tipo: ['texto', 'plantilla', 'imagen', 'documento', 'nota', 'respuesta-boton'],
      estado: ESTADOS_MENSAJE, origen: ['manual', 'seguimiento', 'oferta', 'servicio', 'asistente', 'cliente', 'sistema'],
    },
    indices: ['conversacionId', 'clienteId', 'estado', 'claveEvento', 'origenId'],
  },
  plantillas: {
    prefijo: 'PLA', requeridos: ['nombre', 'categoria', 'proposito', 'cuerpo', 'variables', 'botones', 'estadoAprobacion'],
    enums: { categoria: ['marketing', 'utilidad'], proposito: PROPOSITOS, estadoAprobacion: ['borrador', 'en-revision', 'aprobada', 'rechazada', 'recategorizada', 'pausada'] },
    indices: ['estadoAprobacion'],
  },
  seguimientos: {
    prefijo: 'SEG', requeridos: ['nombre', 'proposito', 'disparador', 'pasos', 'estado', 'versionPublicada', 'predefinido'],
    enums: { estado: ['activo', 'pausado', 'borrador'], proposito: PROPOSITOS },
  },
  inscripciones: {
    prefijo: 'INS', requeridos: ['seguimientoId', 'seguimientoVersion', 'clienteId', 'estado', 'pasoActual', 'iniciadaEn', 'historica'],
    enums: { estado: ['activa', 'pausada', 'completada', 'objetivo-cumplido', 'baja', 'interrumpida'] },
    indices: ['seguimientoId', 'clienteId', 'estado'],
  },
  pasosEjecutados: { prefijo: 'PEJ', requeridos: ['inscripcionId', 'pasoId', 'programadoPara', 'resultado'], indices: ['inscripcionId'] },
  segmentos: { prefijo: 'SGM', requeridos: ['nombre', 'regla', 'predefinido'] },
  ofertas: {
    prefijo: 'OFE', requeridos: ['nombre', 'plantillaId', 'estado', 'creadaPor', 'grupoControlPct', 'audiencia', 'costoEstimado', 'metricas'],
    enums: { estado: ['borrador', 'por-aprobar', 'programada', 'enviando', 'finalizada', 'cancelada'] },
    indices: ['estado'],
  },
  bonos: {
    prefijo: 'BON', requeridos: ['codigo', 'clienteId', 'motivo', 'porcentaje', 'emitidoEn', 'validoHasta', 'estado'],
    enums: { motivo: ['cumpleanos', 'oferta', 'servicio'], estado: ['vigente', 'canjeado', 'vencido', 'anulado'] },
    indices: ['clienteId', 'codigo', 'estado'],
  },
  oportunidades: {
    prefijo: 'OPO', requeridos: ['clienteId', 'tipo', 'motivo', 'estado'],
    enums: { tipo: ['reposicion', 'reactivacion', 'incluido-sin-usar', 'producto-sugerido'], estado: ['nueva', 'contactada', 'convertida', 'descartada', 'pospuesta'] },
    indices: ['clienteId', 'estado'],
  },
  tiposServicio: { prefijo: 'SRV', requeridos: ['nombre', 'tipo', 'duracionMin', 'tarifas', 'incluidoPorKit', 'activo'], enums: { tipo: ['mantenimiento', 'instalacion', 'asesoria'] } },
  zonas: { prefijo: 'ZON', requeridos: ['nombre', 'barrios', 'estado'], enums: { estado: ['cubierta', 'revisar', 'fuera'] } },
  disponibilidad: { prefijo: 'DIS', requeridos: ['tecnicoId', 'inicio', 'fin', 'tipo'], enums: { tipo: ['disponible', 'bloqueo'] }, indices: ['tecnicoId', 'inicio'] },
  citas: {
    prefijo: 'CIT', requeridos: ['clienteId', 'acuarioIds', 'tipoServicioId', 'inicio', 'fin', 'trasladoMin', 'estado', 'origen', 'financiacion', 'valor', 'direccion'],
    enums: {
      estado: ['reservada', 'confirmada', 'en-camino', 'en-curso', 'realizada', 'fallida', 'cancelada'],
      origen: ['enlace', 'equipo', 'plan', 'lista-espera'], financiacion: ['incluida', 'pagada', 'plan'],
    },
    indices: ['clienteId', 'tecnicoId', 'inicio', 'estado'],
  },
  solicitudes: {
    prefijo: 'SOL', requeridos: ['clienteId', 'acuarioIds', 'tipoServicioId', 'etapa', 'origen'],
    enums: { etapa: ['nueva', 'por-agendar', 'agendada', 'en-espera', 'cerrada'], origen: ['seguimiento', 'equipo', 'cliente', 'plan'] },
    indices: ['clienteId', 'etapa'],
  },
  beneficios: { prefijo: 'BEN', requeridos: ['clienteId', 'acuarioId', 'compraId', 'validoHasta', 'estado'], enums: { estado: ['disponible', 'reservado', 'usado', 'vencido'] }, indices: ['clienteId', 'estado'] },
  enlaces: {
    prefijo: 'ENL', requeridos: ['token', 'tipo', 'clienteId', 'emitidoEn', 'estado'],
    enums: { tipo: ['reserva', 'reporte', 'preferencias', 'bono'], estado: ['vigente', 'usado', 'vencido', 'anulado'] },
    indices: ['token', 'clienteId'],
  },
  espera: { prefijo: 'ESP', requeridos: ['clienteId', 'tipoServicioId', 'acuarioIds', 'preferencia', 'estado'], enums: { estado: ['esperando', 'ofrecida', 'asignada', 'retirada'] }, indices: ['estado'] },
  planes: { prefijo: 'PLN', requeridos: ['clienteId', 'acuarioId', 'frecuenciaDias', 'precio', 'estado'], enums: { estado: ['activo', 'pausado', 'en-riesgo', 'terminado'] }, indices: ['clienteId'] },
  encargos: {
    prefijo: 'ENC', requeridos: ['clienteId', 'productoId', 'cantidad', 'semana', 'aDomicilio', 'estado'],
    enums: { estado: ['pedido', 'cerrado', 'llego-parcial', 'llego', 'entregado', 'cancelado'] }, indices: ['semana', 'clienteId'],
  },
  reportes: {
    prefijo: 'REP', requeridos: ['citaId', 'acuarioId', 'tecnicoId', 'resultado', 'parametros', 'checklist', 'actividades', 'fotos', 'recomendaciones', 'productosSugeridos', 'estado'],
    enums: { resultado: ['realizado', 'fallido'], estado: ['borrador', 'pendiente-subida', 'enviado', 'entregado'] },
    indices: ['citaId', 'acuarioId', 'tecnicoId', 'estado'],
  },
  archivos: { prefijo: 'ARC', requeridos: ['nombre', 'tipo', 'tamano', 'clave', 'estado'], enums: { estado: ['subiendo', 'listo', 'fallido'] } },
  tareas: {
    prefijo: 'TAR', requeridos: ['tipo', 'titulo', 'prioridad', 'estado', 'origen'],
    enums: {
      tipo: ['tomar-conversacion', 'llamar', 'revisar-datos', 'verificar-direccion', 'reporte-atrasado', 'oportunidad', 'encuesta-baja', 'reanudar-seguimiento', 'general'],
      prioridad: ['alta', 'media', 'baja'], estado: ['abierta', 'en-curso', 'hecha', 'descartada'], origen: ['automatica', 'persona'],
    },
    indices: ['clienteId', 'asignadaA', 'estado'],
  },
  relevos: { prefijo: 'NRE', requeridos: ['autorId', 'turno', 'puntos'], enums: { turno: ['manana', 'tarde'] } },
  notas: { prefijo: 'NOT', requeridos: ['clienteId', 'autorId', 'texto', 'menciones'], indices: ['clienteId'] },
  historico: { prefijo: 'HIS', requeridos: ['lista', 'etapa', 'titulo', 'fechaOriginal', 'estadoOriginal', 'reanudado'], indices: ['clienteId'] },
  notificaciones: {
    prefijo: 'NTF', requeridos: ['tipo', 'texto'],
    enums: { tipo: ['asignacion', 'respuesta', 'alerta-conexion', 'recordatorio', 'error-envio', 'sistema'] },
    indices: ['usuarioId', 'rol'],
  },
  auditoria: { prefijo: 'AUD', requeridos: ['instante', 'accion', 'entidad'], indices: ['entidad', 'actorId'] },
  conectores: { prefijo: null, idLibre: true, requeridos: ['nombre', 'categoria', 'estado', 'config', 'perfilFallos', 'metricas', 'capacidades'] },
  registroConectores: { prefijo: 'LOG', requeridos: ['conectorId', 'instante', 'direccion', 'operacion', 'estadoHttp', 'latenciaMs', 'correlacion', 'intento'], indices: ['conectorId', 'instante'] },
  sincronizaciones: {
    prefijo: 'SIN', requeridos: ['conectorId', 'inicio', 'estado', 'archivos', 'leidos', 'creados', 'actualizados', 'repetidos', 'rechazados', 'manual'],
    enums: { estado: ['en-curso', 'completa', 'con-advertencias', 'fallida'] }, indices: ['conectorId'],
  },
  tareasProgramadas: {
    prefijo: 'TPR', requeridos: ['tipo', 'ejecutarEn', 'clave', 'estado', 'intentos'],
    enums: { estado: ['pendiente', 'ejecutada', 'fallida', 'cancelada'] }, indices: ['clave', 'estado', 'ejecutarEn'],
  },
  ajustes: { prefijo: null, idLibre: true, requeridos: ['clave', 'valor', 'version', 'cambiadoEn', 'vigenteDesde'] },
};

/** Nombres de colección válidos. */
export const COLECCIONES = Object.keys(ESQUEMAS);

const PATRON_INSTANTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const PATRON_FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** @param {unknown} v */
export const esInstante = (v) => typeof v === 'string' && PATRON_INSTANTE.test(v);
/** @param {unknown} v */
export const esFechaCivil = (v) => typeof v === 'string' && PATRON_FECHA.test(v);
/** @param {unknown} v */
export const esPesos = (v) => Number.isInteger(v);

/**
 * Comprueba si un id tiene el prefijo de su colección.
 * @param {string} coleccion @param {unknown} id
 */
export function idValido(coleccion, id) {
  const esq = ESQUEMAS[coleccion];
  if (!esq || typeof id !== 'string' || !id) return false;
  if (esq.idLibre) return true;
  return new RegExp(`^${esq.prefijo}-\\d{4,}$`).test(id);
}

/**
 * Validador mínimo: colección conocida, id con prefijo, campos base, requeridos y enumeraciones.
 * No sustituye las reglas del núcleo; sirve para el almacén, el generador y las pruebas.
 * @param {string} coleccion
 * @param {Record<string, any>} entidad
 * @param {{nueva?: boolean}} [opciones]  `nueva: true` omite los campos base que pone el almacén.
 * @returns {{ok: true} | {ok: false, errores: string[]}}
 */
export function validarEntidad(coleccion, entidad, opciones = {}) {
  const errores = [];
  const esq = ESQUEMAS[coleccion];
  if (!esq) return { ok: false, errores: [`Colección desconocida: ${coleccion}`] };
  if (!entidad || typeof entidad !== 'object') return { ok: false, errores: ['La entidad no es un objeto'] };
  if (coleccion === 'ajustes') {
    if (typeof entidad.clave !== 'string') errores.push('Falta clave');
  } else if (!opciones.nueva || entidad.id !== undefined) {
    if (!idValido(coleccion, entidad.id)) errores.push(`Identificador inválido para ${coleccion}: ${entidad.id}`);
  }
  if (!opciones.nueva && coleccion !== 'ajustes') {
    for (const campo of ['creadoEn', 'actualizadoEn']) if (!esInstante(entidad[campo])) errores.push(`Falta o es inválido ${campo}`);
    if (!Number.isInteger(entidad.version)) errores.push('Falta version');
  }
  for (const campo of esq.requeridos) {
    if (entidad[campo] === undefined) errores.push(`Falta ${campo}`);
  }
  for (const [campo, valores] of Object.entries(esq.enums || {})) {
    if (entidad[campo] !== undefined && entidad[campo] !== null && !valores.includes(entidad[campo])) {
      errores.push(`Valor no permitido en ${campo}: ${entidad[campo]}`);
    }
  }
  if (coleccion === 'clientes' && entidad.consentimientos) {
    for (const p of PROPOSITOS) {
      const c = entidad.consentimientos[p];
      if (!c || !ESTADO_CONSENTIMIENTO.includes(c.estado)) errores.push(`Consentimiento de ${p} ausente o inválido`);
    }
    if (entidad.baja !== undefined && entidad.baja !== null && !NIVELES_BAJA.includes(entidad.baja)) errores.push('Nivel de baja inválido');
  }
  if (coleccion === 'contactos' && typeof entidad.identificador === 'string' && !entidad.identificador.trim()) {
    errores.push('El identificador del contacto está vacío');
  }
  if (coleccion === 'compras' && entidad.ventaMostrador === true && entidad.clienteId) {
    errores.push('Una venta de mostrador no lleva cliente');
  }
  for (const campo of ['total', 'subtotal', 'precio', 'valor', 'costoEstimado']) {
    if (coleccion === 'ajustes') break;
    if (entidad[campo] !== undefined && entidad[campo] !== null && !esPesos(entidad[campo])) errores.push(`${campo} debe ser pesos enteros`);
  }
  return errores.length ? { ok: false, errores } : { ok: true };
}
