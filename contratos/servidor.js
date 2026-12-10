// @ts-check
/**
 * Firmas del servidor simulado. ÚNICO ESCRITOR: coordinador (PV-00). Implementa PV-02.
 *
 * Reglas para `servidor/` y `nucleo/`:
 * - Se importan en Node sin import map: NADA de especificadores desnudos (`'preact'`, `'@preact/signals'`).
 *   Si hace falta una señal, se importa por ruta relativa:
 *   `import { signal, computed, batch } from '../vendor/signals-core@1.14.5/signals-core.mjs';`
 *   (en el navegador es el mismo módulo que `@preact/signals-core` del import map).
 * - Sin DOM en `nucleo/`. En `servidor/`, el DOM solo en adaptadores marcados (IndexedDB, Web Locks),
 *   con alternativa en memoria para Node.
 * - El tiempo SIEMPRE sale de `reloj.ahora()`; nunca de `Date.now()` ni `new Date()` sin argumento.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Almacén transaccional — servidor/almacen.js
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @typedef {Object} OpcionesConsulta
 * @property {string} [indice]   Campo con índice declarado en `ESQUEMAS[col].indices`.
 * @property {any} [valor]       Valor exacto del índice.
 * @property {(e:any)=>boolean} [filtro]
 * @property {string|((a:any,b:any)=>number)} [orden]  Campo (prefijo `-` para descendente) o comparador.
 * @property {number} [limite]
 * @property {number} [desde]    Desplazamiento para paginar.
 */

/**
 * Transacción: acumula cambios y eventos; se confirman juntos o no se aplica nada.
 * Las lecturas dentro de la transacción ven sus propias escrituras.
 * @typedef {Object} Transaccion
 * @property {(col:string, id:string) => any|null} obtener
 * @property {(col:string, opciones?:OpcionesConsulta) => any[]} consultar
 * @property {(col:string, opciones?:OpcionesConsulta) => number} contar
 * @property {(col:string, datos:Record<string,any>) => any} insertar   Asigna `id` (si falta), `creadoEn`, `actualizadoEn`, `version: 1`; valida con `validarEntidad`.
 * @property {(col:string, id:string, parche:Record<string,any>, versionEsperada?:number) => any} actualizar  Sube `version`; lanza `ErrorAlmacen('CONFLICTO_VERSION')` si no coincide.
 * @property {(col:string, id:string) => void} eliminar
 * @property {(nombre:string, carga:Record<string,any>, opciones?:{clave?:string}) => void} emitir  Valida contra `contratos/eventos.js`; se publica tras confirmar.
 * @property {string} ahora   Instante simulado fijado al abrir la transacción.
 * @property {string|null} actorId
 */

/**
 * @typedef {Object} Almacen
 * @property {<T>(fn:(t:Transaccion)=>Promise<T>|T, opciones?:{actorId?:string|null}) => Promise<T>} tx
 *   Ejecuta `fn`; si lanza, revierte y relanza. Las transacciones se serializan.
 * @property {(col:string, id:string) => any|null} obtener          Lectura fuera de transacción.
 * @property {(col:string, opciones?:OpcionesConsulta) => any[]} consultar
 * @property {(col:string, opciones?:OpcionesConsulta) => number} contar
 * @property {import('../vendor/signals-core@1.14.5/signals-core.mjs').Signal<number>} revision  Sube en cada confirmación (para memoizar).
 * @property {() => Record<string, any[]>} instantanea
 * @property {(datos:Record<string, any[]>) => void} cargar
 */

/** Errores del almacén (`err.codigo`). El envoltorio de la API los traduce a `{ok:false}`. */
export const ERRORES_ALMACEN = ['CONFLICTO_VERSION', 'NO_ENCONTRADO', 'VALIDACION', 'DUPLICADO'];

// ─────────────────────────────────────────────────────────────────────────────
// Persistencia — servidor/persistencia.js
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @typedef {Object} Persistencia
 * @property {(clave:string) => Promise<Record<string, any[]>|null>} leer
 * @property {(clave:string, datos:Record<string, any[]>) => Promise<void>} guardar   Con retardo de 400 ms tras cada confirmación.
 * @property {(clave:string) => Promise<Blob|null>} leerBlob
 * @property {(clave:string, blob:Blob) => Promise<void>} guardarBlob
 * @property {() => Promise<void>} borrarTodo
 */
export const VERSION_ESQUEMA = 1;
/** Clave de la instantánea: `mrpez-v2/<versionEsquema>/<semilla>`. */
export const clavePersistencia = (semilla) => `mrpez-v2/${VERSION_ESQUEMA}/${semilla}`;

// ─────────────────────────────────────────────────────────────────────────────
// Bus — servidor/bus.js
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @typedef {Object} Bus
 * @property {(patron:string, fn:(evento:import('./eventos.js').SobreEvento)=>void|Promise<void>) => () => void} escuchar
 *   `patron` exacto o con comodín (`mensaje.*`, `*`). Devuelve la función para dejar de escuchar.
 * @property {(eventos:import('./eventos.js').SobreEvento[]) => Promise<void>} publicar  Lo llama el almacén al confirmar.
 * @property {(n?:number) => import('./eventos.js').SobreEvento[]} recientes  Últimos eventos (registro de demostración).
 *
 * Los manejadores de negocio (`servidor/manejadores/<modulo>.js`) se suscriben así y, si cambian datos,
 * abren su propia transacción. Un error en un manejador se registra y no rompe a los demás.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Reloj y planificador — servidor/reloj.js, servidor/planificador.js
// ─────────────────────────────────────────────────────────────────────────────

/** «Hoy» de la demostración: lunes 07/12/2026, 08:30, hora de Bogotá. */
export const INSTANTE_INICIAL = '2026-12-07T08:30:00-05:00';
export const INICIO_HISTORIA = '2025-07-01T00:00:00-05:00';
export const SEMILLA = 'mrpez-v2';
export const LIMITE_TAREAS_POR_AVANCE = 5000;
/**
 * Tipos de tarea de módulos que aún no están construidos. Si llega su hora y no hay manejador, la tarea
 * no falla: queda `pendiente` (en espera, sin error) y corre en el primer avance tras registrarse su
 * manejador. Cualquier otro tipo sin manejador se marca `fallida` con `NO_DISPONIBLE`. El coordinador
 * quita los tipos de esta lista cuando integra el módulo.
 */
export const TAREAS_EN_ESPERA_DE_MODULO = Object.freeze(['resultados.resumenSemanal']);

/**
 * @typedef {Object} Reloj
 * @property {() => string} ahora                          Instante simulado ISO con `-05:00`.
 * @property {import('../vendor/signals-core@1.14.5/signals-core.mjs').Signal<string>} senal  Para la interfaz (barra superior, panel de demo).
 * @property {(destino:string) => Promise<{desde:string, hasta:string, tareasEjecutadas:number}>} avanzarHasta  Ejecuta en orden las tareas debidas; nunca retrocede.
 * @property {(minutos:number) => Promise<{desde:string, hasta:string, tareasEjecutadas:number}>} avanzar
 * @property {(modo:'pausado'|'acelerado') => void} modo   Acelerado: 1 s real = 1 min simulado (desactivado en modo prueba).
 * @property {import('../vendor/signals-core@1.14.5/signals-core.mjs').Signal<'pausado'|'acelerado'>} estadoModo
 * @property {() => Promise<void>} esperar   Espera a que terminen los avances en curso.
 * Internos de PV-02 (no los usan los módulos): `mover`, `fijar`, `acelerable`, `conectarPlanificador`, `alAvanzar`, `detener`.
 */

/**
 * @typedef {Object} SolicitudTarea
 * @property {string} tipo        Nombre registrado (`seguimientos.paso`, `whatsapp.estado`, `ventas.corte`…).
 * @property {string} ejecutarEn  Instante.
 * @property {string} clave       Idempotencia: programar dos veces la misma clave no duplica (devuelve la existente).
 * @property {any} [datos]
 */

/**
 * @typedef {Object} Planificador
 * @property {(t:Transaccion, solicitud:SolicitudTarea) => import('./entidades.js').TareaProgramada} programar  Dentro de una transacción.
 * @property {(t:Transaccion, clave:string) => boolean} cancelar
 * @property {(tipo:string, manejador:(tarea:import('./entidades.js').TareaProgramada, ctx:{t:Transaccion, ahora:string, programar:(s:SolicitudTarea)=>any})=>void|Promise<void>) => void} registrarManejador
 *   Cada tarea se ejecuta en su propia transacción; si falla, se marca `fallida` con el error y el avance sigue.
 * @property {(hasta:string) => Promise<number>} ejecutarHasta  Lo usa el reloj. Límite: LIMITE_TAREAS_POR_AVANCE.
 * @property {(filtro?:{tipo?:string, estado?:string}) => import('./entidades.js').TareaProgramada[]} listar
 * @property {() => string[]} tipos      Tipos de tarea con manejador registrado.
 * @property {() => any[]} errores       Tareas que fallaron (diagnóstico).
 *
 * Regla: NO llames a `almacen.tx` dentro de otra transacción (las transacciones se serializan y la
 * interior esperaría a la exterior para siempre). Dentro de una tarea o de un comando usa la `t` recibida.
 */

// ─────────────────────────────────────────────────────────────────────────────
// API base — servidor/api/base.js
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Cada archivo `servidor/api/<recurso>.js` exporta por defecto la implementación de su recurso,
 * con exactamente los métodos declarados en `contratos/api.js`:
 *
 *   import { definirRecurso } from './base.js';
 *   export default definirRecurso('clientes', {
 *     consultas: { async listar(entrada, ctx) { … return paginar(…); } },
 *     comandos:  { async crear(entrada, ctx) { return ctx.tx((t) => { … t.emitir('cliente.creado', {…}); return cliente; }); } },
 *   });
 *
 * El envoltorio comprueba que los nombres coinciden con el contrato, el permiso, añade latencia y
 * errores inyectados, convierte excepciones en `{ok:false}` y registra auditoría de comandos.
 *
 * @typedef {Object} ContextoApi
 * @property {Almacen} almacen
 * @property {<T>(fn:(t:Transaccion)=>T|Promise<T>) => Promise<T>} tx   Con `actorId` de la sesión.
 * @property {Reloj} reloj
 * @property {Planificador} planificador
 * @property {Bus} bus
 * @property {{usuario:any, rol:import('./entidades.js').Rol}|null} sesion
 * @property {(clave:string) => any} ajuste                 Valor vigente (guardado o por defecto).
 * @property {(accion:string, registro?:any) => boolean} puede   Usa `nucleo/permisos.js` (alcance propio).
 * @property {any} conectores                             `ejecutar(id, operacion, entrada, {clave})`.
 * @property {any} servicios                              Servicios compartidos entre módulos (ver abajo).
 * @property {string} ahora                               Instante simulado al empezar la llamada.
 * @property {() => Record<string, any>} ajustes          Todos los ajustes vigentes (para pasarlos al núcleo).
 * @property {(codigo:string, mensaje?:string, detalles?:any) => Error} error   Error de API: `throw ctx.error('NO_ENCONTRADO')`.
 */

/**
 * Servicios compartidos del servidor (funciones con transacción, usadas por manejadores de varios
 * módulos). Cada uno lo implementa el paquete dueño en `servidor/servicios/<nombre>.js` (export default
 * con las funciones) y el coordinador lo registra en `servidor/servicios.js`.
 *
 * Estado tras O3 (registrados en `servidor/servicios.js`: notificaciones, enlaces, agenda, mensajeria,
 * tareas, revision). Firmas exactas y ejemplos en CONTRATOS.md, «Servicios disponibles tras O3».
 *
 * - `mensajeria` (PV-11, fábrica):
 *   `enviar(t, {clienteId?|contactoId?|conversacionId?, plantillaId? (id o clave), texto?, variables?,
 *     proposito: 'servicio'|'promociones', origen: 'seguimiento'|'oferta'|'servicio'|'manual'|'asistente'|'sistema',
 *     origenId?, claveEvento, programadoPara?, autorId?, esAutomatico?, avisoEnCurso?})
 *     → Promise<Mensaje & {bloqueado?, motivo?, codigo?}>`. Aplica ventana, consentimiento, baja, horario,
 *   topes y modo del canal; deja el mensaje `en-cola`/`enviado`, `programado`, `retenido`, `envio-asistido`
 *   o `cancelado` (bloqueado, con `motivoRetencion`). La misma `claveEvento` devuelve el existente.
 *   `decidir(t, solicitud)` (lo mismo sin crear), `estimarCosto(t, {plantillaId, destinatarios, dentroDeVentana?})`,
 *   `ventana(t, {clienteId?|contactoId?})`. El resultado posterior llega por eventos `mensaje.*` con `origenId`.
 * - `tareas.crear(t, {tipo, titulo, detalle?, clienteId?, referencia?, asignadaA?, rolDestino?, venceEn?, prioridad?, origen?}) → Tarea`
 *   (PV-10). Con `referencia` no duplica una tarea abierta del mismo tipo.
 * - `revision.abrir(t, {tipo, referencia:{coleccion, id}, candidatos?, impacto?, fila?}) → CasoRevision` (PV-10). Idempotente.
 * - `notificaciones.crear(t, {usuarioId?, rol?, tipo, texto, enlace?, clave?}) → Notificacion` (PV-05); copia al chat
 *   interno si el ajuste lo pide (PV-17 escucha). Con `clave`, repetir la llamada devuelve la notificación existente.
 * - `enlaces` (PV-14): `emitir(t, {tipo: 'reserva'|'reporte'|'preferencias'|'bono', clienteId, referenciaId, validoHasta, reutilizar?}) → EnlacePublico`,
 *   `validar(origen, token, ahora, tipo?) → {enlace, estado}`, `marcarUsado(t, enlaceId)`, `anular(t, {clienteId, tipo, referenciaId})`,
 *   `url(enlace) → '/#/p/<tipo>/<token>'`.
 * - `agenda` (PV-14, fábrica): reserva y cambios (`cupos`, `reservar`, `reprogramar`, `cancelar`, `confirmar`),
 *   visita (`marcarEstado`, `iniciarVisita`, `cerrarVisita`, `guardarReporte`, `enviarReporte`, `faltantesReporte`),
 *   enlace personal (`porEnlace`, `reservarPorEnlace`, `cambiarPorEnlace`, `unirseEsperaPorEnlace`), espera
 *   (`agregarEspera`, `retirarEspera`, `ofrecerCupo`, `vencerOferta`), recordatorios y planes, y `avisar(t, …)`.
 * - Pendientes de su oleada: `bonos.emitir(t, datos) → Bono` (PV-13) y `seguimientos.inscribir(t, …) → Inscripcion` (PV-12).
 *
 * Tipos de tarea del planificador registrados tras O3 (`tipo` → `datos`):
 *   `ventas.corte` {corte} · `ventas.lectura` {dia, corte} (lee el corte tras `ventas.retrasoLecturaMin`) ·
 *   `ventas.verificarCorte` {dia, corte} (alerta si no llegó tras `ventas.alertaCorteFaltanteMin`) ·
 *   `cumpleanos.lectura` {fecha} · `conector.reintento` (ElementoCola) · `mensajeria.envio` {mensajeId} ·
 *   `mensajeria.acuse` {referencia, estado, pricing?} · `mensajeria.revisionPlantilla` {plantillaId, edicion} ·
 *   `servicios.recordatorio` {citaId, tipo: 'cliente-anterior'|'cliente-dia'|'tecnico-antes', inicio} ·
 *   `servicios.esperaVence` {esperaId, inicio} · `servicios.planPropuesta` {planId, fase?: 'liberar', citaId?} ·
 *   `servicios.encargosCierre` {semana} · `reportes.plazo` {reporteId}.
 *   Tras O4: `seguimientos.paso` {inscripcionId, paso} · `ofertas.envio` {ofertaId, lote?}.
 *   En espera de su módulo (no fallan; ver `TAREAS_EN_ESPERA_DE_MODULO`): `resultados.resumenSemanal`.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Cliente de la API para la interfaz — app/api.js (PV-02; única excepción de PV-02 dentro de app/)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Lo que importan las vistas y el marco:
 *
 *   import { api, usarConsulta, usarComando } from '../../app/api.js';
 *
 *   const clientes = usarConsulta('clientes.listar', { filtro: { segmento } });   // se vuelve a pedir si cambia la entrada
 *   // clientes.estado.value: 'cargando'|'listo'|'error'; clientes.datos.value; clientes.error.value; clientes.recargar()
 *   // clientes.lento.value: true si la carga supera 300 ms (para mostrar Esqueleto)
 *
 *   const guardar = usarComando('clientes.actualizar');
 *   const r = await guardar.ejecutar({ id, version, parche });   // guardar.enCurso.value mientras corre
 *   if (!r.ok) notificar({ tono: 'error', texto: r.error.mensaje });
 *
 *   await api.conversaciones.responder({ conversacionId, texto });   // llamada directa, mismo Resultado
 *
 * Otras exportaciones de `app/api.js`: `crearConsulta`/`crearComando` (lo mismo fuera de un componente),
 * `escucharEventos(patron, fn) → dejar`, `servidorListo` (promesa), `conectado` e `instante` (señales),
 * `pestanaActiva` (señal: `false` si otra pestaña tiene el mundo abierto y esta no guarda) y
 * `usarAqui() → Promise<boolean>` (recupera esta pestaña como activa). `servidorActual()` y
 * `conectarServidor(s)` son del arranque y del panel de demostración.
 *
 * - `usarConsulta` se invalida sola con los eventos de `invalidaCon` del contrato.
 * - Antes de que el servidor esté listo, `api` responde `NO_DISPONIBLE` y `usarConsulta` queda en 'cargando'.
 *
 * @typedef {Object} Consulta
 * @property {import('../vendor/signals-core@1.14.5/signals-core.mjs').Signal<'cargando'|'listo'|'error'>} estado
 * @property {import('../vendor/signals-core@1.14.5/signals-core.mjs').Signal<any>} datos
 * @property {import('../vendor/signals-core@1.14.5/signals-core.mjs').Signal<import('./api.js').ErrorApi|null>} error
 * @property {import('../vendor/signals-core@1.14.5/signals-core.mjs').Signal<boolean>} lento
 * @property {() => Promise<void>} recargar
 */

// ─────────────────────────────────────────────────────────────────────────────
// Arranque — servidor/index.js
// ─────────────────────────────────────────────────────────────────────────────

/**
 * `iniciarServidor(opciones) → Promise<Servidor>` (PV-02). Lo llama `app/arranque.js` (coordinador).
 *
 * Generador del mundo (PV-03): el coordinador lo pasa como `iniciarServidor({generarMundo})`, con firma
 * `({semilla, inicio, ahora}) → {colecciones: Record<coleccion, entidad[]>, ahora?: Instante}` (síncrona o
 * promesa; también se acepta devolver directamente las colecciones). Sin generador, `mundoMinimo`
 * (cuatro personas, una por rol, y las conexiones del contrato).
 *
 * @typedef {{modo?:'normal'|'prueba', semilla?:string, persistencia?:'indexeddb'|'memoria',
 *   generarMundo?: (o:{semilla:string, inicio:string, ahora:string}) => any,
 *   latencia?: boolean, guardadoAutomatico?: boolean, sesionInicial?: string|null,
 *   recursos?: any[], manejadores?: any[], conectores?: any[], servicios?: Record<string, any>,
 *   alErrorInterno?: (e:any, donde:string) => void}} OpcionesServidor  Las listas sustituyen a los registros (pruebas).
 * @typedef {Object} Servidor
 * @property {'normal'|'prueba'} modo
 * @property {Record<string, Record<string, (entrada?:any)=>Promise<import('./api.js').Resultado<any>>>>} api
 * @property {Almacen} almacen
 * @property {Bus} bus
 * @property {Reloj} reloj
 * @property {Planificador} planificador
 * @property {any} ajustes        Servicio de ajustes (`leer`, `todos`…).
 * @property {any} conectores
 * @property {any} servicios
 * @property {any} sesion
 * @property {(opciones?:{semilla?:string}) => Promise<void>} reiniciar   Regenera el mundo (PV-03) y vuelve al instante inicial.
 * @property {() => string} semilla
 * @property {() => 'restaurado'|'generado'} origenMundo
 * @property {{activa: import('../vendor/signals-core@1.14.5/signals-core.mjs').Signal<boolean>, usarAqui: () => Promise<boolean>}} pestana
 *   Pestaña activa (Web Lock): con `activa = false` esta pestaña no guarda; `usarAqui()` la recupera y recarga el mundo.
 * @property {() => Promise<void>} persistir      Guarda ya la instantánea pendiente.
 * @property {(clave:string, codigo:string, opciones?:{veces?:number, mensaje?:string}) => void} inyectarFallo   Fallos de API (pruebas y panel de demostración); `clave` = 'recurso.metodo'.
 * @property {() => void} limpiarFallos
 * @property {() => any} diagnostico
 * @property {() => Promise<void>} detener
 */

// ─────────────────────────────────────────────────────────────────────────────
// Modo de prueba — window.__mrpez (solo con `?modo=prueba`)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Lo crea `app/modo.js` (coordinador). PV-02 y PV-05 añaden piezas con `exponerEnPrueba({...})`.
 * @typedef {Object} GanchoPrueba
 * @property {() => Promise<true>} listo          Resuelve cuando la vista inicial terminó de pintarse (y el servidor arrancó, cuando exista).
 * @property {() => boolean} estaListo          Versión síncrona de `listo()`: las pruebas la sondean con `waitForFunction`.
 * @property {(ruta:string) => Promise<void>} navegar  Cambia de ruta y espera a que se pinte.
 * @property {() => number} navegando            Navegaciones pedidas con `navegar` que aún no se pintan (0 = quieto).
 * @property {() => {camino:string, patron:string|null}} rutaActual
 * @property {() => {patron:string, ejemplo:string, marco:string}[]} rutas  Todas las rutas registradas con un ejemplo navegable.
 * @property {Reloj|null} reloj                  Lo expone PV-02.
 * @property {Servidor['api']|null} api          Lo expone PV-02.
 * @property {(() => Promise<void>)|null} reiniciar  Lo expone PV-02.
 */
export {};
