// @ts-check
/**
 * Contrato común de los conectores simulados. ÚNICO ESCRITOR: coordinador (PV-00).
 *
 * Todo corre en el navegador: ningún conector sale a internet. PV-02 implementa la base
 * (`servidor/conectores/base.js`: estado, cola de salida, reintentos, perfil de fallos, registro técnico);
 * cada conector concreto la usa y solo define sus operaciones y eventos entrantes.
 *
 * Registro de un conector (en su archivo `servidor/conectores/<id>.js`):
 *
 *   import { definirConector } from './base.js';
 *   export default definirConector({
 *     id: 'ventas',
 *     operaciones: {
 *       async listarNovedades(entrada, ctx) { … return { referencia, datos }; },
 *     },
 *     alRecibir: { archivo_creado: async (carga, ctx) => { … ctx.emitir('sincronizacion.iniciada', …) } },
 *   });
 *
 * y el coordinador lo añade a `servidor/conectores/index.js` (lista de conectores activos).
 *
 * `ctx` (lo da la base): `{ reloj, azar, ajustes, tx, emitir, registrar, programar }`.
 * Llamar a una operación: `await conectores.ejecutar(id, operacion, entrada, {clave})` → `Recibo`.
 * Si el conector está desconectado o la operación falla, el elemento queda en la cola de salida
 * y se reintenta con espera creciente; la `clave` impide ejecutar dos veces el mismo efecto.
 */

/** @typedef {'conectado'|'degradado'|'desconectado'|'configurando'} EstadoConector */
export const ESTADOS_CONECTOR = /** @type {const} */ (['conectado', 'degradado', 'desconectado', 'configurando']);
export const NOMBRES_ESTADO_CONECTOR = {
  conectado: 'Conectado', degradado: 'Con advertencias', desconectado: 'Desconectado', configurando: 'Sin configurar',
};

/**
 * Recibo de una operación aceptada.
 * @typedef {{referencia: string, estado: 'aceptado'|'completado'|'en-cola'|'fallido', ocurridoEn: string, datos?: any, error?: {codigo:string, mensaje:string, definitivo:boolean}}} Recibo
 */

/**
 * Elemento de la cola de salida (se guarda en `tareasProgramadas` con tipo `conector.reintento`).
 * @typedef {{conectorId:string, operacion:string, entrada:any, clave:string, intento:number, proximoIntentoEn:string, ultimoError?:string}} ElementoCola
 */

/**
 * Perfil de fallos simulados (editable desde el panel de demostración).
 * @typedef {{
 *   tasaTransitoria: number, tasaDefinitiva: number, latenciaMs: [number, number],
 *   caidaForzada: boolean, credencialVencida: boolean,
 *   interrupcionProgramada?: {desde:string, hasta:string}|null,
 *   especificos?: Record<string, number>
 * }} PerfilFallos  Tasas entre 0 y 1; `especificos` usa los códigos de `CODIGOS_FALLO`.
 */

/**
 * Conector tal como se guarda en la colección `conectores` y se muestra en Conexiones.
 * @typedef {{
 *   id: IdConector, nombre: string, descripcion: string, categoria: 'mensajeria'|'ventas'|'archivos'|'chat'|'calendario',
 *   estado: EstadoConector, config: Record<string, any>,
 *   credencial: {mascara:string, cuenta:string, caducaEn:string|null}|null,
 *   capacidades: string[], perfilFallos: PerfilFallos,
 *   metricas: {enviados:number, entregados:number, fallidos:number, enCola:number, latenciaMediaMs:number},
 *   ultimaSincronizacion?: string|null, proximaSincronizacion?: string|null,
 *   falloDemo?: {tipo:'caida'|'credencial-vencida'|'lento'|'tasa', tasa?:number}|null,
 *   lectura?: {hasta:string, pendientes?: {desde:string, hasta:string, sincronizacionId:string}[]}|null,
 *   creadoEn: string, actualizadoEn: string, version: number
 * }} Conector  `config` por conector: ver `conexiones.configurar` en `contratos/api.js` (incluye `pausada`,
 *   y en ATIA `modo`, `asistente` y `calidad`). `lectura.hasta`: hasta dónde leyó ventas (PV-17);
 *   `lectura.pendientes`: franjas que fallaron cuando otro corte ya había empezado (se recuperan en el siguiente).
 */

/** @typedef {'atia'|'ventas'|'archivos'|'chat-interno'|'calendario'} IdConector */

/**
 * Política de reintento por código. `reintento`: 'creciente' usa `whatsapp.reintentosMin`;
 * 'una-vez-24h' usa `whatsapp.reintentoLimiteUsuarioHoras`; 'no' es definitivo.
 */
export const CODIGOS_FALLO = {
  'proveedor-no-disponible': { mensaje: 'El proveedor no respondió.', reintento: 'creciente', definitivo: false },
  'conexion-caida': { mensaje: 'La conexión está caída.', reintento: 'creciente', definitivo: false },
  'credencial-vencida': { mensaje: 'La credencial venció; hay que reconectar.', reintento: 'no', definitivo: false },
  'limite-publicidad-usuario': { mensaje: 'WhatsApp no entregó la publicidad: el cliente recibió demasiada. Se reintenta en 24 horas.', reintento: 'una-vez-24h', definitivo: false },
  'fuera-de-ventana': { mensaje: 'Fuera de la ventana de 24 horas: solo se puede enviar una plantilla aprobada.', reintento: 'no', definitivo: true },
  'numero-sin-whatsapp': { mensaje: 'El número no tiene WhatsApp. Se creó una tarea para verificarlo.', reintento: 'no', definitivo: true },
  'plantilla-no-aprobada': { mensaje: 'La plantilla está pausada o rechazada; los envíos quedan retenidos.', reintento: 'no', definitivo: true },
  'archivo-faltante': { mensaje: 'Falta un informe en la carpeta.', reintento: 'creciente', definitivo: false },
  'estructura-invalida': { mensaje: 'El informe cambió de estructura y no se pudo leer.', reintento: 'no', definitivo: true },
  'subida-interrumpida': { mensaje: 'La subida se interrumpió; se reanuda sola.', reintento: 'creciente', definitivo: false },
  'destinatario-sin-usuario': { mensaje: 'La persona no tiene usuario en Zoho Cliq.', reintento: 'no', definitivo: true },
};

/**
 * Conectores previstos. Operaciones y eventos entrantes con su entrada; latencias en ms reales
 * (0 en modo prueba) y tiempos de negocio en minutos simulados.
 * @type {Record<IdConector, {
 *   nombre: string, descripcion: string, categoria: Conector['categoria'], dueno: string,
 *   operaciones: Record<string, string>, entrantes: Record<string, string>, capacidades: string[],
 *   estadoInicial: EstadoConector, perfilFallos: PerfilFallos, notas?: string
 * }>}
 */
export const CONECTORES = {
  atia: {
    nombre: 'WhatsApp, Messenger e Instagram · vía ATIA Chat',
    descripcion: 'Plataforma omnicanal que entrega los mensajes entrantes de WhatsApp, Facebook Messenger e Instagram y envía los salientes por API.',
    categoria: 'mensajeria', dueno: 'PV-11',
    operaciones: {
      enviarPlantilla: '{contactoId, plantillaId, variables, claveEvento} → Recibo con referencia externa',
      enviarTexto: '{contactoId, texto, claveEvento} → Recibo (solo con ventana de 24 h abierta)',
      consultarPlantillas: '{} → {plantillaId, estado, calidad}[]',
      enlaceConversacion: '{contactoId} → {url interna simulada}',
    },
    entrantes: {
      estado_mensaje: '{referencia, estado: "sent"|"delivered"|"read"|"failed", codigo?, pricing?: {categoria}}',
      mensaje_entrante: '{canal, identificador, nombreVisible?, telefono?, texto, adjunto?}',
      respuesta_boton: '{referencia, boton, valor}',
      actualizacion_plantilla: '{plantillaId, estado, motivo?}',
      cambio_calidad: '{calidad: "alta"|"media"|"baja"}',
    },
    capacidades: ['enviaPlantillas', 'recibeEstados', 'recibeEntrantes', 'enlaceConversacion', 'ventana24h', 'canalesMultiples'],
    estadoInicial: 'conectado',
    perfilFallos: { tasaTransitoria: 0.03, tasaDefinitiva: 0.01, latenciaMs: [300, 900], caidaForzada: false, credencialVencida: false, interrupcionProgramada: null, especificos: { 'limite-publicidad-usuario': 0.02, 'numero-sin-whatsapp': 0.01 } },
    notas: 'Tiempos simulados: enviado 1–3 s; entregado 2–20 s (8 % queda en enviado hasta 6 h); leído 5 min–8 h (55 %). Capacidad informada por el responsable; el contrato real de la API está por confirmar.',
  },
  ventas: {
    nombre: 'Sistema de facturación · carpeta de informes',
    descripcion: 'Lee los informes de ventas, terceros y cumpleaños que el sistema de facturación deja en la carpeta compartida en cada corte.',
    categoria: 'ventas', dueno: 'PV-17',
    operaciones: {
      listarNovedades: '{desde} → {archivos: {nombre, tipo: "ventas"|"terceros"|"cumpleanos", creadoEn}[]}',
      descargar: '{archivo} → {filas: any[]}',
    },
    entrantes: { archivo_creado: '{nombre, tipo, corte}' },
    capacidades: ['porArchivos', 'cortesProgramados', 'cargaManual'],
    estadoInicial: 'conectado',
    perfilFallos: { tasaTransitoria: 0.05, tasaDefinitiva: 0.02, latenciaMs: [1000, 3000], caidaForzada: false, credencialVencida: false, interrupcionProgramada: null, especificos: { 'archivo-faltante': 0.05, 'estructura-invalida': 0.02 } },
    notas: 'El proveedor de facturación no consta; se trabaja por archivos. Detección 1–4 min simulados tras el corte.',
  },
  archivos: {
    nombre: 'Archivos · Zoho WorkDrive',
    descripcion: 'Carpeta de donde se leen los informes y almacenamiento de las fotos de los reportes.',
    categoria: 'archivos', dueno: 'PV-17',
    operaciones: {
      subir: '{nombre, tipo, blob, referencia?} → Recibo con archivoId (reanudable)',
      obtener: '{archivoId} → {url: blob local}',
    },
    entrantes: {},
    capacidades: ['subidaReanudable', 'soloLecturaInformes'],
    estadoInicial: 'conectado',
    perfilFallos: { tasaTransitoria: 0.03, tasaDefinitiva: 0, latenciaMs: [1000, 5000], caidaForzada: false, credencialVencida: false, interrupcionProgramada: null, especificos: { 'subida-interrumpida': 0.03 } },
    notas: 'Acceso real sin confirmar. Las fotos se guardan como Blob en la persistencia local.',
  },
  'chat-interno': {
    nombre: 'Zoho Cliq',
    descripcion: 'Copia opcional de avisos internos al canal del equipo y mensajes directos al técnico.',
    categoria: 'chat', dueno: 'PV-17',
    operaciones: {
      publicarEnCanal: '{canal, tarjeta: {titulo, texto, enlace?}} → Recibo',
      mensajeDirecto: '{usuarioId, tarjeta} → Recibo',
    },
    entrantes: { accion_boton: '{referencia, accion}' },
    capacidades: ['canales', 'mensajesDirectos'],
    estadoInicial: 'conectado',
    perfilFallos: { tasaTransitoria: 0.01, tasaDefinitiva: 0, latenciaMs: [200, 600], caidaForzada: false, credencialVencida: false, interrupcionProgramada: null, especificos: { 'destinatario-sin-usuario': 0 } },
    notas: 'Acceso real sin confirmar. Las notificaciones propias funcionan aunque esta conexión esté caída.',
  },
  calendario: {
    nombre: 'Calendario del equipo técnico',
    descripcion: 'Publica las citas en el calendario de cada técnico.',
    categoria: 'calendario', dueno: 'PV-17',
    operaciones: {
      publicarCita: '{tecnicoId, citaId, inicio, fin, titulo, direccion} → Recibo',
      anularCita: '{citaId} → Recibo',
    },
    entrantes: {},
    capacidades: ['publicarCitas'],
    estadoInicial: 'configurando',
    perfilFallos: { tasaTransitoria: 0.01, tasaDefinitiva: 0, latenciaMs: [500, 2000], caidaForzada: false, credencialVencida: false, interrupcionProgramada: null },
    notas: 'Propuesto por el equipo; sin configurar por defecto.',
  },
};

export const IDS_CONECTOR = /** @type {IdConector[]} */ (Object.keys(CONECTORES));
