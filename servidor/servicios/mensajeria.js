// @ts-check
/**
 * Servicio compartido `mensajeria` (PV-11). Es la ÚNICA puerta de salida de mensajes al cliente:
 * Seguimientos, Ofertas, Servicios, Conversaciones y el asistente envían por aquí, y toda decisión
 * de envío pasa por `nucleo/canal.js` (ventana de 24 horas, autorizaciones, bajas, horario legal,
 * topes). El envío real lo hace el conector simulado `atia` (ATIA Chat), que entrega a WhatsApp,
 * Messenger e Instagram.
 *
 * Interfaz para los demás módulos (todas reciben la transacción `t` de quien llama):
 *
 *   await servicios.mensajeria.enviar(t, {
 *     clienteId?, contactoId?, conversacionId?, plantillaId? (id o clave de plantilla), texto?, variables?,
 *     proposito: 'servicio'|'promociones', origen: 'seguimiento'|'oferta'|'servicio'|'manual'|'asistente'|'sistema',
 *     origenId?, claveEvento, programadoPara?, autorId?, esAutomatico?, avisoEnCurso?,
 *   }) → Promise<Mensaje & {bloqueado?: boolean, motivo?: string, codigo?: string}>
 *     Deja el mensaje `en-cola` → `enviado` (o `en-cola` si el conector falla y reintenta), `programado`
 *     (con hora y motivo), `retenido` (plantilla en revisión o pausada) o `envio-asistido` (modo asistido).
 *     Si una regla lo bloquea, queda `cancelado` con `motivoRetencion` legible y `bloqueado: true`.
 *     La misma `claveEvento` devuelve siempre el mensaje existente (nunca duplica).
 *
 *   servicios.mensajeria.decidir(t, solicitud) → {resultado, motivo?, codigo?, retenerHasta?, categoriaCobro, costo, esPublicidad}
 *     Lo mismo sin crear nada (para previsualizar y para calcular audiencias).
 *
 *   servicios.mensajeria.estimarCosto(t, {plantillaId, destinatarios, dentroDeVentana?}) → {costo, porMensaje, categoria}
 *   servicios.mensajeria.ventana(t, {clienteId?|contactoId?}) → {abierta, hasta, minutosRestantes}
 *
 * Internas (las usan el conector `atia`, los manejadores y la API de PV-11): `despachar`, `aplicarRecibo`,
 * `acuse`, `recibir`, `botonPulsado`, `actualizarPlantilla`, `liberarRetenidos`, `configAsistente`…
 */
import { decidirEnvio, estadoVentana, ventanaHasta, costoEstimado, esPublicidad, esPalabraBaja, categoriaCobro, mesDe } from '../../nucleo/canal.js';
import { rellenarVariables, normalizarTexto, nombreDePila } from '../../nucleo/texto.js';
import { clasificarIntencion, resumirConversacion, respuestaFrecuente } from '../../nucleo/asistente.js';
import { conciliarContacto } from '../../nucleo/conciliacion.js';
import { diaCivil, compararInstantes, enFranja, sumarMinutos } from '../../nucleo/tiempo.js';
import { CODIGOS_FALLO } from '../../contratos/conectores.js';
import { ErrorAlmacen } from '../almacen.js';
import { leerAjuste } from '../ajustes.js';

/** Orígenes que cuentan como mensaje automático (tope diario y horario). */
const ORIGENES_AUTOMATICOS = new Set(['seguimiento', 'oferta', 'sistema']);
/** Estados de salida que ya no cuentan para los topes. */
const NO_CUENTAN = new Set(['cancelado', 'fallido-definitivo', 'retenido']);
/** Estados de salida aún no aceptados por el canal. */
export const PENDIENTES_DE_SALIDA = new Set(['programado', 'retenido', 'en-cola', 'envio-asistido']);
/** Botones que, pulsados, cierran el tema sin necesitar a una persona. */
const BOTONES_DE_CIERRE = new Set(['todo bien', 'listo', 'gracias', 'confirmo', 'excelente', 'bien', 'ya lo resolvi', 'paso hoy', 'mejor manana']);
/** Botón y textos que registran la baja de promociones. */
const BOTON_BAJA = 'no recibir promociones';
/** Expresiones con las que el cliente pide hablar con una persona. */
const PIDE_PERSONA = /(con una persona|con alguien|asesor|asesora|humano|hablar con)/;

/** Motivos propios del canal que `nucleo/canal.js` no cubre. */
const MOTIVOS_CANAL = {
  'canal-sin-plantillas': 'Instagram y Messenger no admiten plantillas: fuera de la ventana de 24 horas escríbele por WhatsApp.',
};

/** Configuración por defecto de los asistentes (se guarda en `conectores.atia.config.asistente`). */
/**
 * Modo del canal: «asistido» si lo dice la regla `whatsapp.modoCanal` o la configuración del conector
 * ATIA (`config.modo`, que edita Conexiones); si no, «atia».
 * @param {any} t
 */
export function modoDelCanal(t) {
  if (t.obtener('conectores', 'atia')?.config?.modo === 'asistido') return 'asistido';
  return leerAjuste(t, 'whatsapp.modoCanal') === 'asistido' ? 'asistido' : 'atia';
}

export const ASISTENTE_POR_DEFECTO = Object.freeze({
  clasificar: true,
  resumir: true,
  sugerir: true,
  respuestas: Object.freeze({ horario: true, ubicacion: true, domicilios: false }),
  cuando: 'siempre',
  escalar: Object.freeze({ problema: true, compra: true, servicio: true, baja: true, pregunta: false, otro: true }),
});

/** @param {any} t */
export function configAsistente(t) {
  const guardada = t.obtener('conectores', 'atia')?.config?.asistente || {};
  return {
    ...ASISTENTE_POR_DEFECTO,
    ...guardada,
    respuestas: { ...ASISTENTE_POR_DEFECTO.respuestas, ...(guardada.respuestas || {}) },
    escalar: { ...ASISTENTE_POR_DEFECTO.escalar, ...(guardada.escalar || {}) },
  };
}

/** @param {string} codigo @param {string} [mensaje] @param {any} [detalles] */
function errorPublico(codigo, mensaje, detalles) {
  const e = new ErrorAlmacen(codigo, mensaje || codigo, detalles);
  /** @type {any} */ (e).publico = true;
  return e;
}

/** @param {string} a @param {string} b */
const masReciente = (a, b) => (a < b ? 1 : a > b ? -1 : 0);

// ─────────────────────────────────────────────────────────────────────────────
// Lecturas comunes
// ─────────────────────────────────────────────────────────────────────────────

/** Plantilla por id (`PLA-0001`) o por clave estable (`bienvenida-pecera`). @param {any} t @param {string|null|undefined} ref */
export function plantillaDe(t, ref) {
  if (!ref) return null;
  return t.obtener('plantillas', ref) ?? t.consultar('plantillas', { filtro: (p) => p.clave === ref, limite: 1 })[0] ?? null;
}

/**
 * Contacto al que escribir a un cliente: el de WhatsApp principal que tenga WhatsApp; si no, el principal;
 * si no, el primero.
 * @param {any} t @param {string} clienteId
 */
export function contactoPrincipal(t, clienteId) {
  const lista = t.consultar('contactos', { indice: 'clienteId', valor: clienteId, orden: 'id' });
  return lista.find((c) => c.canal === 'whatsapp' && c.principal && !c.sinWhatsapp)
    ?? lista.find((c) => c.canal === 'whatsapp' && !c.sinWhatsapp)
    ?? lista.find((c) => c.principal)
    ?? lista[0] ?? null;
}

/** Conversación más reciente de un contacto. @param {any} t @param {string} contactoId */
export function conversacionDeContacto(t, contactoId) {
  return t.consultar('conversaciones', { indice: 'contactoId', valor: contactoId, orden: (a, b) => masReciente(a.ultimoMensajeEn, b.ultimoMensajeEn), limite: 1 })[0] ?? null;
}

/** ¿El mensaje es publicidad? Usa la marca guardada o la plantilla. @param {any} m @param {(id:string)=>any} plantilla */
function mensajeEsPublicidad(m, plantilla) {
  if (typeof m.esPublicidad === 'boolean') return m.esPublicidad;
  if (m.origen === 'oferta') return true;
  const p = m.plantillaId ? plantilla(m.plantillaId) : null;
  return esPublicidad(p?.proposito ?? 'servicio', p);
}

/**
 * Mensajes automáticos del día y publicidad del mes del cliente (sin contar el que se decide).
 * Los programados cuentan como cupo reservado; `excluirId` es el mensaje que se está volviendo a
 * decidir, que no puede ocupar su propio cupo.
 * @param {any} t @param {string|null} clienteId @param {string} momento @param {string|null} [excluirId]
 */
export function conteosCliente(t, clienteId, momento, excluirId = null) {
  if (!clienteId) return { enviadosHoyAuto: 0, publicidadMes: 0 };
  const dia = diaCivil(momento);
  const mes = mesDe(momento);
  /** @type {Map<string, any>} */
  const cache = new Map();
  const plantilla = (/** @type {string} */ id) => { if (!cache.has(id)) cache.set(id, t.obtener('plantillas', id)); return cache.get(id); };
  let enviadosHoyAuto = 0;
  let publicidadMes = 0;
  for (const m of t.consultar('mensajes', { indice: 'clienteId', valor: clienteId })) {
    if (m.direccion !== 'saliente' || NO_CUENTAN.has(m.estado) || m.id === excluirId) continue;
    const cuando = m.programadoPara || m.enviadoEn || m.creadoEn;
    const automatico = typeof m.automatico === 'boolean' ? m.automatico && !m.avisoEnCurso : ORIGENES_AUTOMATICOS.has(m.origen);
    if (automatico && diaCivil(cuando) === dia) enviadosHoyAuto += 1;
    if (cuando >= mes.desde && cuando <= mes.hasta && mensajeEsPublicidad(m, plantilla)) publicidadMes += 1;
  }
  return { enviadosHoyAuto, publicidadMes };
}

// ─────────────────────────────────────────────────────────────────────────────
// Servicio
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @param {{almacen:any, planificador:any, bus:any, reloj:any, ajustes:any, ajuste:(c:string)=>any, conectores:any, servicios:Record<string, any>}} deps
 */
export default function crearMensajeria(deps) {
  const { planificador, conectores, servicios } = deps;
  const ajustesTodos = () => deps.ajustes.todos();

  /**
   * Resuelve cliente, contacto, plantilla, conversación y ventana de una solicitud.
   * @param {any} t @param {any} s
   */
  function preparar(t, s) {
    const plantilla = s.plantillaId ? plantillaDe(t, s.plantillaId) : null;
    if (s.plantillaId && !plantilla) throw errorPublico('VALIDACION', 'La plantilla no existe.');
    let conversacion = s.conversacionId ? t.obtener('conversaciones', s.conversacionId) : null;
    if (s.conversacionId && !conversacion) throw errorPublico('NO_ENCONTRADO', 'La conversación no existe.');
    let contacto = s.contactoId ? t.obtener('contactos', s.contactoId) : null;
    if (!contacto && conversacion) contacto = t.obtener('contactos', conversacion.contactoId);
    const clienteId = s.clienteId ?? contacto?.clienteId ?? conversacion?.clienteId ?? null;
    // La autorización, los topes y el destino tienen que ser de la misma persona: nunca se usa el
    // consentimiento de un cliente para escribirle al contacto o a la conversación de otro.
    if (s.clienteId && contacto?.clienteId && contacto.clienteId !== s.clienteId) throw errorPublico('VALIDACION', 'El contacto no pertenece a ese cliente.');
    if (s.clienteId && conversacion?.clienteId && conversacion.clienteId !== s.clienteId) throw errorPublico('VALIDACION', 'La conversación no pertenece a ese cliente.');
    if (contacto && conversacion && s.contactoId && conversacion.contactoId !== contacto.id) throw errorPublico('VALIDACION', 'La conversación no es de ese contacto.');
    const cliente = clienteId ? t.obtener('clientes', clienteId) : null;
    if (!contacto && cliente) contacto = contactoPrincipal(t, cliente.id);
    if (contacto && (!conversacion || conversacion.contactoId !== contacto.id)) conversacion = conversacionDeContacto(t, contacto.id);
    const ventana = estadoVentana(conversacion, t.ahora);
    return { plantilla, conversacion, contacto, cliente, ventana };
  }

  /**
   * Decisión del canal sin crear nada.
   * @param {any} t @param {any} s @param {ReturnType<typeof preparar>} [p]
   */
  function decidir(t, s, p = preparar(t, s)) {
    const ajustes = ajustesTodos();
    const esAutomatico = s.esAutomatico ?? ORIGENES_AUTOMATICOS.has(s.origen);
    const avisoEnCurso = s.avisoEnCurso ?? s.origen === 'servicio';
    const momento = s.programadoPara && compararInstantes(s.programadoPara, t.ahora) > 0 ? s.programadoPara : t.ahora;
    const ventanaAbierta = !!p.conversacion && estadoVentana(p.conversacion, momento).abierta;
    const conteos = conteosCliente(t, p.cliente?.id ?? null, momento, s.mensajeId ?? null);
    const proposito = s.proposito ?? p.plantilla?.proposito ?? 'servicio';
    let dec;
    if (p.plantilla && p.contacto && p.contacto.canal !== 'whatsapp' && !ventanaAbierta) {
      dec = { resultado: 'bloquear', codigo: 'canal-sin-plantillas', motivo: MOTIVOS_CANAL['canal-sin-plantillas'], esPublicidad: esPublicidad(proposito, p.plantilla), categoriaCobro: null };
    } else {
      dec = decidirEnvio({
        cliente: p.cliente, contacto: p.contacto, proposito, plantilla: p.plantilla, texto: s.texto ?? null,
        ventanaAbierta, ahora: momento, ajustes, esAutomatico, avisoEnCurso, ...conteos,
      });
    }
    return { ...dec, costo: costoEstimado(dec.categoriaCobro, ajustes), esAutomatico, avisoEnCurso, ventanaAbierta, momento, proposito };
  }

  /** Inserta una conversación nueva. @param {any} t @param {any} contacto @param {string} estado */
  function crearConversacion(t, contacto, estado) {
    const c = t.insertar('conversaciones', {
      clienteId: contacto.clienteId ?? null, contactoId: contacto.id, canal: contacto.canal, estado, asignadaA: null,
      ventanaHasta: null, intencion: null, resumen: null, etiquetas: [], ultimoMensajeEn: t.ahora, noLeidos: 0,
    });
    t.emitir('conversacion.creada', { conversacionId: c.id, clienteId: c.clienteId, canal: c.canal });
    return c;
  }

  /**
   * Envía (o deja programado, retenido o bloqueado) un mensaje al cliente.
   * @param {any} t @param {any} s
   */
  async function enviar(t, s) {
    if (!s || typeof s.claveEvento !== 'string' || !s.claveEvento) throw errorPublico('VALIDACION', 'Falta la clave del envío.');
    const previo = t.consultar('mensajes', { indice: 'claveEvento', valor: s.claveEvento, limite: 1 })[0];
    if (previo) return previo;
    if (!s.plantillaId && !(typeof s.texto === 'string' && s.texto.trim())) throw errorPublico('VALIDACION', 'El mensaje no tiene texto ni plantilla.');
    const p = preparar(t, s);
    const dec = decidir(t, s, p);
    const variables = { ...(s.variables || {}) };
    // Una hora al final de la frase no deja «a. m..».
    const cuerpo = (p.plantilla ? rellenarVariables(p.plantilla.cuerpo, variables).texto : String(s.texto).trim()).replace(/([ap])\. m\.\./g, '$1. m.');
    const botones = p.plantilla?.botones?.length
      ? p.plantilla.botones.map((/** @type {any} */ b) => (b.valor ? { ...b, valor: rellenarVariables(b.valor, variables).texto } : { ...b }))
      : undefined;
    const contacto = p.contacto;
    const bloqueado = dec.resultado === 'bloquear' || !contacto;

    let conversacion = p.conversacion;
    if (!bloqueado && !conversacion) conversacion = crearConversacion(t, contacto, s.origen === 'manual' ? 'pendiente' : 'cerrada');

    const modoCanal = modoDelCanal(t);
    const futuro = s.programadoPara && compararInstantes(s.programadoPara, t.ahora) > 0;
    /** @type {string} */
    let estado;
    let programadoPara = null;
    let motivo = null;
    if (bloqueado) { estado = 'cancelado'; motivo = dec.motivo ?? 'El cliente no tiene un contacto donde escribirle.'; }
    else if (dec.resultado === 'retener' && dec.retenerHasta) { estado = 'programado'; programadoPara = dec.retenerHasta; motivo = dec.motivo; }
    else if (dec.resultado === 'retener') { estado = 'retenido'; motivo = dec.motivo; }
    else if (futuro) { estado = 'programado'; programadoPara = s.programadoPara; }
    else if (modoCanal === 'asistido') { estado = 'envio-asistido'; }
    else estado = 'en-cola';

    const m = t.insertar('mensajes', {
      conversacionId: conversacion?.id ?? null, clienteId: p.cliente?.id ?? null, contactoId: contacto?.id ?? s.contactoId ?? 'sin-contacto',
      canal: contacto?.canal ?? 'whatsapp', direccion: 'saliente', tipo: p.plantilla ? 'plantilla' : 'texto',
      plantillaId: p.plantilla?.id ?? null, ...(p.plantilla ? { variables } : {}), cuerpo, ...(botones ? { botones } : {}),
      estado, motivoRetencion: motivo, codigoError: bloqueado ? (dec.codigo ?? 'sin-contacto') : null, intentos: 0,
      categoriaCobro: dec.categoriaCobro ?? null, costoEstimado: bloqueado ? 0 : dec.costo,
      origen: s.origen ?? 'sistema', origenId: s.origenId ?? null, autorId: s.autorId ?? null, claveEvento: s.claveEvento,
      programadoPara, enviadoEn: null, entregadoEn: null, leidoEn: null, referenciaExterna: null,
      automatico: dec.esAutomatico, avisoEnCurso: dec.avisoEnCurso, esPublicidad: dec.esPublicidad, proposito: dec.proposito, ronda: 0,
    });
    if (bloqueado) return { ...m, bloqueado: true, motivo, codigo: m.codigoError };

    t.emitir('mensaje.programado', { mensajeId: m.id, clienteId: m.clienteId, origen: m.origen, programadoPara: programadoPara ?? t.ahora });
    if (estado === 'programado') {
      planificador.programar(t, { tipo: 'mensajeria.envio', ejecutarEn: programadoPara, clave: `envio:${m.id}`, datos: { mensajeId: m.id } });
      if (motivo) t.emitir('mensaje.retenido', { mensajeId: m.id, motivo, liberarEn: programadoPara });
      return t.obtener('mensajes', m.id);
    }
    if (estado === 'retenido') {
      t.emitir('mensaje.retenido', { mensajeId: m.id, motivo: motivo ?? '', liberarEn: null });
      return t.obtener('mensajes', m.id);
    }
    tocarConversacion(t, conversacion.id, { ultimoMensajeEn: t.ahora });
    if (estado === 'envio-asistido') return t.obtener('mensajes', m.id);
    return despachar(t, m.id);
  }

  /** @param {any} t @param {string} id @param {Record<string, any>} parche */
  function tocarConversacion(t, id, parche) {
    const c = t.obtener('conversaciones', id);
    if (!c) return null;
    const final = { ...parche };
    if (final.ultimoMensajeEn && c.ultimoMensajeEn > final.ultimoMensajeEn) delete final.ultimoMensajeEn;
    return Object.keys(final).length ? t.actualizar('conversaciones', id, final) : c;
  }

  /**
   * Entrega el mensaje al conector ATIA. Si el conector falla, la base lo deja en su cola de salida
   * y reintenta; `aplicarRecibo` refleja el resultado en el mensaje.
   * @param {any} t @param {string} mensajeId
   */
  async function despachar(t, mensajeId) {
    const m = t.obtener('mensajes', mensajeId);
    if (!m) return null;
    if (m.estado !== 'en-cola') t.actualizar('mensajes', m.id, { estado: 'en-cola', programadoPara: m.programadoPara });
    const operacion = m.tipo === 'plantilla' ? 'enviarPlantilla' : 'enviarTexto';
    const entrada = { mensajeId: m.id, contactoId: m.contactoId, claveEvento: m.claveEvento, ...(m.tipo === 'plantilla' ? { plantillaId: m.plantillaId, variables: m.variables ?? {} } : { texto: m.cuerpo }) };
    const recibo = await conectores.ejecutar('atia', operacion, entrada, { clave: `${m.claveEvento}#${m.ronda ?? 0}`, t });
    return aplicarRecibo(t, m.id, recibo);
  }

  /**
   * Refleja un recibo del conector en el mensaje y emite sus eventos.
   * @param {any} t @param {string} mensajeId @param {import('../../contratos/conectores.js').Recibo} recibo
   */
  function aplicarRecibo(t, mensajeId, recibo) {
    const m = t.obtener('mensajes', mensajeId);
    if (!m || m.estado === 'cancelado') return m;
    // El conector retiró el envío porque la regla ya no lo deja salir: mensajería ya lo reprogramó.
    if (recibo.error?.codigo === 'retirado') return m;
    const intentos = (m.intentos ?? 0) + 1;
    if (recibo.estado === 'completado' || recibo.estado === 'aceptado') {
      if (['enviado', 'entregado', 'leido'].includes(m.estado)) return m;
      const nuevo = t.actualizar('mensajes', m.id, {
        estado: 'enviado', enviadoEn: t.ahora, referenciaExterna: recibo.referencia, intentos, codigoError: null, motivoRetencion: null,
      });
      if (m.conversacionId) tocarConversacion(t, m.conversacionId, { ultimoMensajeEn: t.ahora });
      t.emitir('mensaje.enviado', { mensajeId: m.id, clienteId: m.clienteId, origen: m.origen, origenId: m.origenId ?? null });
      return nuevo;
    }
    const codigo = recibo.error?.codigo ?? 'proveedor-no-disponible';
    const def = /** @type {any} */ (CODIGOS_FALLO)[codigo];
    const texto = recibo.error?.mensaje || def?.mensaje || 'WhatsApp no aceptó el mensaje.';
    if (recibo.estado === 'en-cola') {
      const nuevo = t.actualizar('mensajes', m.id, { estado: 'en-cola', codigoError: codigo, motivoRetencion: texto, intentos });
      const siguiente = t.consultar('tareasProgramadas', { indice: 'estado', valor: 'pendiente', filtro: (e) => e.tipo === 'conector.reintento' && e.datos?.entrada?.mensajeId === m.id, limite: 1 })[0];
      const reintentoEn = siguiente && !siguiente.ejecutarEn.startsWith('9999') ? siguiente.ejecutarEn : null;
      t.emitir('mensaje.fallido', { mensajeId: m.id, codigo, definitivo: false, reintentoEn });
      return nuevo;
    }
    const definitivo = def ? def.definitivo !== false || def.reintento === 'no' : true;
    const nuevo = t.actualizar('mensajes', m.id, { estado: definitivo ? 'fallido-definitivo' : 'fallido', codigoError: codigo, motivoRetencion: texto, intentos });
    t.emitir('mensaje.fallido', { mensajeId: m.id, codigo, definitivo: true, reintentoEn: null });
    if (codigo === 'numero-sin-whatsapp') marcarSinWhatsapp(t, m);
    return nuevo;
  }

  /** El número no tiene WhatsApp: se marca el contacto y se pide verificarlo. @param {any} t @param {any} m */
  function marcarSinWhatsapp(t, m) {
    const c = t.obtener('contactos', m.contactoId);
    if (c && !c.sinWhatsapp) t.actualizar('contactos', c.id, { sinWhatsapp: true, verificado: false });
    const cliente = m.clienteId ? t.obtener('clientes', m.clienteId) : null;
    crearTarea(t, {
      tipo: 'revisar-datos', titulo: `Verificar el teléfono de ${cliente?.nombre ?? 'un contacto'}`,
      detalle: 'WhatsApp informó que el número no tiene cuenta. Confirma otro número o un canal distinto.',
      clienteId: m.clienteId, referencia: { coleccion: 'contactos', id: m.contactoId }, rolDestino: 'atencion', prioridad: 'media',
    });
  }

  /**
   * Tarea interna. Usa el servicio de PV-10 si está registrado; si no, la crea con la forma del contrato.
   * No duplica una tarea abierta del mismo tipo sobre la misma referencia.
   * @param {any} t @param {any} datos
   */
  function crearTarea(t, datos) {
    const ref = datos.referencia;
    if (ref) {
      const abierta = t.consultar('tareas', { indice: 'estado', valor: 'abierta', filtro: (x) => x.tipo === datos.tipo && x.referencia?.id === ref.id, limite: 1 })[0];
      if (abierta) return abierta;
    }
    if (servicios.tareas?.crear) return servicios.tareas.crear(t, { origen: 'automatica', ...datos });
    const tarea = t.insertar('tareas', {
      tipo: datos.tipo, titulo: datos.titulo, detalle: datos.detalle ?? null, clienteId: datos.clienteId ?? null,
      referencia: ref ?? null, asignadaA: datos.asignadaA ?? null, rolDestino: datos.rolDestino ?? 'atencion',
      venceEn: datos.venceEn ?? sumarMinutos(t.ahora, 120), prioridad: datos.prioridad ?? 'media', estado: 'abierta',
      origen: 'automatica', creadaPor: null,
    });
    t.emitir('tarea.creada', { tareaId: tarea.id, tipo: tarea.tipo, asignadaA: tarea.asignadaA, clienteId: tarea.clienteId });
    return tarea;
  }

  /** Aviso en el centro de notificaciones (no falla si el servicio no está). @param {any} t @param {any} datos */
  function notificar(t, datos) {
    try { return servicios.notificaciones?.crear?.(t, datos) ?? null; } catch { return null; }
  }

  // ── Acuses de entrega (webhook `estado_mensaje`) ───────────────────────────

  const ORDEN_ESTADO = { 'en-cola': 0, aceptado: 1, enviado: 1, entregado: 2, leido: 3 };

  /** @param {any} t @param {{referencia:string, estado:string, codigo?:string}} carga */
  function acuse(t, carga) {
    const m = t.consultar('mensajes', { filtro: (x) => x.referenciaExterna === carga.referencia, limite: 1 })[0];
    if (!m) return null;
    const actual = /** @type {any} */ (ORDEN_ESTADO)[m.estado] ?? -1;
    if (carga.estado === 'delivered' && actual < 2) {
      const r = t.actualizar('mensajes', m.id, { estado: 'entregado', entregadoEn: t.ahora });
      t.emitir('mensaje.entregado', { mensajeId: m.id, clienteId: m.clienteId, origen: m.origen, origenId: m.origenId ?? null });
      return r;
    }
    if (carga.estado === 'read' && actual < 3 && actual >= 0) return marcarLeido(t, m);
    if (carga.estado === 'failed' && actual < 2) {
      return aplicarRecibo(t, m.id, { referencia: carga.referencia, estado: 'fallido', ocurridoEn: t.ahora, error: { codigo: carga.codigo ?? 'proveedor-no-disponible', mensaje: '', definitivo: true } });
    }
    return m;
  }

  /** @param {any} t @param {any} m */
  function marcarLeido(t, m) {
    const parche = { estado: 'leido', leidoEn: t.ahora, ...(m.entregadoEn ? {} : { entregadoEn: t.ahora }) };
    const r = t.actualizar('mensajes', m.id, parche);
    if (!m.entregadoEn) t.emitir('mensaje.entregado', { mensajeId: m.id, clienteId: m.clienteId, origen: m.origen, origenId: m.origenId ?? null });
    t.emitir('mensaje.leido', { mensajeId: m.id, clienteId: m.clienteId });
    return r;
  }

  // ── Entrantes ──────────────────────────────────────────────────────────────

  /**
   * Contacto por canal e identificador; si no existe, contacto sin ficha.
   * @param {any} t @param {{canal:string, identificador:string, nombreVisible?:string, telefono?:string}} carga
   */
  function contactoEntrante(t, carga) {
    const mismos = t.consultar('contactos', { indice: 'identificador', valor: carga.identificador, filtro: (c) => c.canal === carga.canal, orden: 'id' });
    if (mismos.length) {
      // El núcleo decide a quién pertenece: si el identificador es de una sola ficha, a ella; si es
      // compartido o de varias, nadie lo asigna solo (queda sin ficha hasta que alguien lo confirme).
      const c = conciliarContacto(carga, mismos);
      if (c.modo === 'automatica') return mismos.find((x) => x.clienteId === c.clienteId) ?? mismos[0];
      const sinFicha = mismos.find((x) => !x.clienteId);
      if (sinFicha) return sinFicha;
      if (mismos.every((x) => !x.clienteId)) return mismos[0];
    }
    return t.insertar('contactos', {
      clienteId: null, canal: carga.canal, identificador: carga.identificador, telefono: carga.telefono ?? null,
      nombreVisible: carga.nombreVisible ?? carga.identificador, principal: false, compartido: false, sinWhatsapp: false, verificado: false,
    });
  }

  /**
   * Registra el mensaje del cliente: abre la ventana, reabre la conversación, clasifica y resume.
   * Lo que llega desde una página del cliente (`via: 'pagina'`, p. ej. «Lo quiero») entra a la bandeja
   * pero NO abre la ventana de 24 horas: WhatsApp solo la abre con un mensaje real del cliente.
   * @param {any} t @param {any} contacto @param {{texto:string, tipo?:string, referencia?:string|null, via?:string}} datos
   */
  function registrarEntrante(t, contacto, datos) {
    const ajustes = ajustesTodos();
    const config = configAsistente(t);
    let conv = conversacionDeContacto(t, contacto.id);
    if (!conv) conv = crearConversacion(t, contacto, 'abierta');
    const n = t.contar('mensajes', { indice: 'conversacionId', valor: conv.id });
    const m = t.insertar('mensajes', {
      conversacionId: conv.id, clienteId: contacto.clienteId ?? null, contactoId: contacto.id, canal: contacto.canal, direccion: 'entrante',
      tipo: datos.tipo ?? 'texto', cuerpo: datos.texto, estado: 'recibido', motivoRetencion: null, codigoError: null, intentos: 0,
      categoriaCobro: null, costoEstimado: 0, origen: 'cliente', origenId: null, autorId: null,
      claveEvento: `entrante:${conv.id}:${n + 1}:${t.ahora}`, programadoPara: null, enviadoEn: null, entregadoEn: null, leidoEn: null,
      referenciaExterna: datos.referencia ?? null, ...(datos.via ? { via: datos.via } : {}),
    });
    const abreVentana = datos.via !== 'pagina';
    // Responder implica haber leído lo anterior.
    const previos = t.consultar('mensajes', { indice: 'conversacionId', valor: conv.id, filtro: (x) => x.direccion === 'saliente' && (x.estado === 'enviado' || x.estado === 'entregado') });
    for (const x of previos) marcarLeido(t, x);

    const recientes = t.consultar('mensajes', { indice: 'conversacionId', valor: conv.id, orden: 'creadoEn' }).filter((x) => x.direccion !== 'interna').slice(-12);
    const { intencion } = clasificarIntencion(datos.texto);
    const parche = {
      estado: 'abierta',
      ...(abreVentana ? { ventanaHasta: ventanaHasta(t.ahora, ajustes) } : {}), ultimoMensajeEn: t.ahora, noLeidos: (conv.noLeidos ?? 0) + 1,
      etiquetas: (conv.etiquetas || []).filter((/** @type {string} */ e) => e !== 'asistente'),
      ...(config.clasificar && (intencion !== 'otro' || !conv.intencion || conv.estado === 'cerrada') ? { intencion } : {}),
      ...(config.resumir ? { resumen: resumirConversacion(recientes) } : {}),
    };
    conv = t.actualizar('conversaciones', conv.id, parche);
    if (config.clasificar || config.resumir) {
      t.emitir('conversacion.clasificada', { conversacionId: conv.id, intencion: conv.intencion ?? 'otro', resumen: conv.resumen ?? '' });
    }
    t.emitir('mensaje.recibido', { mensajeId: m.id, conversacionId: conv.id, clienteId: m.clienteId, canal: m.canal });
    return { mensaje: m, conversacion: conv, intencion };
  }

  /**
   * Baja de promociones pedida por WhatsApp (palabra o botón). Actualiza la ficha, emite los eventos
   * y confirma al cliente dentro de la ventana.
   * @param {any} t @param {any} conv @param {string} evidencia
   */
  async function registrarBaja(t, conv, evidencia) {
    const cliente = conv.clienteId ? t.obtener('clientes', conv.clienteId) : null;
    if (cliente && cliente.baja !== 'todo') {
      const consentimientos = { ...cliente.consentimientos, promociones: { estado: 'revocado', fecha: t.ahora, origen: 'whatsapp', evidencia } };
      if (cliente.baja !== 'promociones' || cliente.consentimientos?.promociones?.estado !== 'revocado') {
        t.actualizar('clientes', cliente.id, { baja: 'promociones', consentimientos });
        t.emitir('baja.registrada', { clienteId: cliente.id, nivel: 'promociones', origen: 'whatsapp' });
        t.emitir('consentimiento.cambiado', { clienteId: cliente.id, proposito: 'promociones', estado: 'revocado', origen: 'whatsapp' });
      }
    }
    const nombre = nombreDePila(cliente?.nombre ?? '') || 'hola';
    const plantilla = plantillaDe(t, 'baja-confirmada');
    await enviar(t, {
      conversacionId: conv.id, clienteId: conv.clienteId, contactoId: conv.contactoId,
      ...(plantilla && plantilla.estadoAprobacion === 'aprobada' ? { plantillaId: plantilla.id, variables: { nombre } } : { texto: `Listo, ${nombre}: no te enviaremos más promociones. Los avisos de tus citas los seguirás recibiendo.` }),
      proposito: 'servicio', origen: 'sistema', esAutomatico: false, avisoEnCurso: true, claveEvento: `baja-confirmada:${conv.id}:${t.ahora}`,
    });
    t.actualizar('conversaciones', conv.id, { estado: 'cerrada', noLeidos: 0, etiquetas: [...new Set([...(conv.etiquetas || []), 'baja'])] });
    t.emitir('conversacion.cerrada', { conversacionId: conv.id, clienteId: conv.clienteId ?? null });
  }

  /**
   * Respuesta del cliente que necesita a una persona: pausa sus seguimientos, crea la tarea
   * «Tomar conversación» y avisa.
   * @param {any} t @param {any} conv @param {{prioridad?: 'alta'|'media', texto?: string}} [op]
   */
  function pasarAPersona(t, conv, op = {}) {
    const cliente = conv.clienteId ? t.obtener('clientes', conv.clienteId) : null;
    const contacto = t.obtener('contactos', conv.contactoId);
    const nombre = cliente?.nombre ?? contacto?.nombreVisible ?? 'Un contacto nuevo';
    if (leerAjuste(t, 'mensajeria.respuestaPausaSeguimiento')) pausarSeguimientos(t, conv.clienteId);
    crearTarea(t, {
      tipo: 'tomar-conversacion', titulo: `Tomar conversación con ${nombre}`, detalle: op.texto ? `Escribió: «${op.texto.slice(0, 140)}»` : null,
      clienteId: conv.clienteId ?? null, referencia: { coleccion: 'conversaciones', id: conv.id },
      asignadaA: conv.asignadaA ?? null, rolDestino: 'atencion', prioridad: op.prioridad ?? 'media',
    });
    if (!conv.asignadaA) {
      notificar(t, { rol: 'atencion', tipo: 'respuesta', texto: `${nombre} escribió y espera respuesta.`, enlace: `/conversaciones/${conv.id}`, clave: `respuesta:${conv.id}:${t.ahora}` });
    }
  }

  /**
   * Pausa los seguimientos activos del cliente por su respuesta. Si el módulo de Seguimientos (PV-12)
   * registró su servicio con `pausarPorRespuesta`, lo usa; si no, aplica `efectoRespuesta`.
   * @param {any} t @param {string|null} clienteId
   */
  function pausarSeguimientos(t, clienteId) {
    if (!clienteId) return;
    if (servicios.seguimientos?.pausarPorRespuesta) { servicios.seguimientos.pausarPorRespuesta(t, { clienteId }); return; }
    if (servicios.seguimientos) return; // PV-12 escucha `mensaje.recibido` por su cuenta.
    for (const ins of t.consultar('inscripciones', { indice: 'clienteId', valor: clienteId, filtro: (i) => i.estado === 'activa' })) {
      t.actualizar('inscripciones', ins.id, { estado: 'pausada', pausadaPor: 'respuesta' });
      t.emitir('inscripcion.pausada', { inscripcionId: ins.id, clienteId, motivo: 'respuesta' });
    }
  }

  /**
   * Reanuda los seguimientos pausados por respuesta al cerrar la conversación (si PV-12 no lo hace).
   * @param {any} t @param {string|null} clienteId
   */
  function reanudarSeguimientos(t, clienteId) {
    if (!clienteId || servicios.seguimientos) return;
    for (const ins of t.consultar('inscripciones', { indice: 'clienteId', valor: clienteId, filtro: (i) => i.estado === 'pausada' && i.pausadaPor === 'respuesta' })) {
      t.actualizar('inscripciones', ins.id, { estado: 'activa', pausadaPor: null });
      t.emitir('inscripcion.reanudada', { inscripcionId: ins.id, clienteId });
    }
  }

  /** Tema de una respuesta frecuente (para respetar qué responde solo el asistente). @param {string} respuesta */
  function temaRespuesta(respuesta) {
    if (/domicilio/i.test(respuesta)) return 'domicilios';
    if (/atendemos/i.test(respuesta)) return 'horario';
    return 'ubicacion';
  }

  /**
   * Mensaje libre del cliente (webhook `mensaje_entrante`).
   * @param {any} t @param {{canal:string, identificador:string, nombreVisible?:string, telefono?:string, texto:string, referencia?:string}} carga
   */
  async function recibir(t, carga) {
    const texto = String(carga.texto ?? '').trim();
    if (!texto) throw errorPublico('VALIDACION', 'El mensaje está vacío.');
    // Un webhook repetido (mismo canal y mismo id del evento) no vuelve a registrar ni a responder.
    if (carga.referencia) {
      const repetido = t.consultar('mensajes', { filtro: (x) => x.direccion === 'entrante' && x.referenciaExterna === carga.referencia && x.canal === carga.canal, limite: 1 })[0];
      if (repetido) return { mensaje: repetido, conversacion: repetido.conversacionId ? t.obtener('conversaciones', repetido.conversacionId) : null, resultado: 'repetido' };
    }
    const contacto = contactoEntrante(t, carga);
    const esperabaPersona = conversacionDeContacto(t, contacto.id)?.estado === 'abierta';
    const { mensaje, conversacion, intencion } = registrarEntrante(t, contacto, { texto, referencia: carga.referencia ?? null, via: carga.via });
    const ajustes = ajustesTodos();

    if (esPalabraBaja(texto, ajustes)) {
      await registrarBaja(t, conversacion, `Escribió «${texto}» por ${contacto.canal === 'whatsapp' ? 'WhatsApp' : contacto.canal}`);
      return { mensaje, conversacion: t.obtener('conversaciones', conversacion.id), resultado: 'baja' };
    }

    const config = configAsistente(t);
    const normal = normalizarTexto(texto);
    const pidePersona = PIDE_PERSONA.test(normal);
    let respondio = false;
    const turnos = ajustes['horarios.turnos'];
    const enTurno = turnos?.manana?.inicio && turnos?.tarde?.fin ? enFranja(t.ahora, { inicio: turnos.manana.inicio, fin: turnos.tarde.fin }) : true;
    const puedeResponder = !pidePersona && (config.cuando !== 'fuera-de-turno' || !enTurno);
    const frecuente = puedeResponder ? respuestaFrecuente(texto, ajustes) : null;
    if (frecuente && config.respuestas?.[temaRespuesta(frecuente)]) {
      const r = await enviar(t, {
        conversacionId: conversacion.id, contactoId: contacto.id, clienteId: contacto.clienteId ?? null, texto: frecuente,
        proposito: 'servicio', origen: 'asistente', esAutomatico: false, claveEvento: `asistente:${mensaje.id}`,
      });
      respondio = !r.bloqueado;
    }
    const escalar = esperabaPersona || pidePersona || !respondio || !!config.escalar?.[intencion];
    if (escalar) {
      pasarAPersona(t, t.obtener('conversaciones', conversacion.id), { prioridad: intencion === 'problema' ? 'alta' : 'media', texto });
    } else {
      const c = t.obtener('conversaciones', conversacion.id);
      t.actualizar('conversaciones', c.id, { estado: 'pendiente', etiquetas: [...new Set([...(c.etiquetas || []), 'asistente'])] });
    }
    return { mensaje, conversacion: t.obtener('conversaciones', conversacion.id), resultado: escalar ? 'persona' : 'asistente' };
  }

  /**
   * Botón de respuesta rápida pulsado (webhook `respuesta_boton`).
   * @param {any} t @param {{referencia:string, boton:string, valor?:string|null}} carga
   */
  async function botonPulsado(t, carga) {
    const original = t.consultar('mensajes', { filtro: (x) => x.referenciaExterna === carga.referencia, limite: 1 })[0];
    if (!original) throw errorPublico('NO_ENCONTRADO', 'El mensaje del botón no existe.');
    const contacto = t.obtener('contactos', original.contactoId);
    if (!contacto) throw errorPublico('NO_ENCONTRADO', 'El contacto no existe.');
    const { mensaje, conversacion } = registrarEntrante(t, contacto, { texto: carga.boton, tipo: 'respuesta-boton', referencia: null });
    t.emitir('mensaje.boton-pulsado', { mensajeId: original.id, clienteId: original.clienteId ?? null, boton: carga.boton, valor: carga.valor ?? null });
    const clave = normalizarTexto(carga.boton).replace(/[^a-z0-9 ]/g, '').trim();
    if (clave === BOTON_BAJA) {
      await registrarBaja(t, conversacion, 'Tocó «No recibir promociones» en WhatsApp');
      return { mensaje, resultado: 'baja' };
    }
    if (BOTONES_DE_CIERRE.has(clave)) {
      const c = t.obtener('conversaciones', conversacion.id);
      if (c.estado !== 'cerrada' && !c.asignadaA) t.actualizar('conversaciones', c.id, { estado: 'cerrada', noLeidos: 0 });
      return { mensaje, resultado: 'cierre' };
    }
    pasarAPersona(t, t.obtener('conversaciones', conversacion.id), { prioridad: /duda|no va bien|cambiar/i.test(carga.boton) ? 'alta' : 'media', texto: carga.boton });
    return { mensaje, resultado: 'persona' };
  }

  // ── Plantillas ─────────────────────────────────────────────────────────────

  /**
   * Resultado de la revisión simulada de WhatsApp (webhook `actualizacion_plantilla`).
   * @param {any} t @param {{plantillaId:string, estado:string, motivo?:string|null}} carga
   */
  function actualizarPlantilla(t, carga) {
    const p = t.obtener('plantillas', carga.plantillaId);
    if (!p || p.estadoAprobacion === carga.estado) return p;
    const nueva = t.actualizar('plantillas', p.id, {
      estadoAprobacion: carga.estado, motivoRechazo: carga.motivo ?? null,
      ...(carga.estado === 'aprobada' || carga.estado === 'recategorizada' ? { calidad: p.calidad === 'sin-datos' || !p.calidad ? 'sin-datos' : p.calidad, revisadaEn: t.ahora } : {}),
    });
    t.emitir('plantilla.estado-cambiado', { plantillaId: p.id, de: p.estadoAprobacion, a: carga.estado, motivo: carga.motivo ?? null });
    return nueva;
  }

  /**
   * Vuelve a decidir los mensajes retenidos de una plantilla (al aprobarse sale lo que esperaba).
   * @param {any} t @param {string} plantillaId
   */
  async function liberarRetenidos(t, plantillaId) {
    const retenidos = t.consultar('mensajes', { indice: 'estado', valor: 'retenido', filtro: (m) => m.plantillaId === plantillaId, orden: 'creadoEn' });
    for (const m of retenidos) await reprocesar(t, m.id);
    return retenidos.length;
  }

  /** Solicitud equivalente a un mensaje ya creado, para volver a decidirlo. @param {any} m */
  function solicitudDe(m) {
    return {
      mensajeId: m.id, clienteId: m.clienteId, contactoId: m.contactoId, conversacionId: m.conversacionId, plantillaId: m.plantillaId, texto: m.tipo === 'texto' ? m.cuerpo : null,
      proposito: m.proposito ?? undefined, origen: m.origen, esAutomatico: m.automatico ?? undefined, avisoEnCurso: m.avisoEnCurso ?? undefined,
    };
  }

  /**
   * Aplica una decisión que no deja salir el mensaje ahora: lo cancela, lo reprograma o lo retiene.
   * @param {any} t @param {any} m @param {any} dec @param {Record<string, any>} [extra]
   */
  function noSaleAhora(t, m, dec, extra = {}) {
    if (dec.resultado === 'bloquear') {
      return t.actualizar('mensajes', m.id, { estado: 'cancelado', motivoRetencion: dec.motivo ?? null, codigoError: dec.codigo ?? null, ...extra });
    }
    if (dec.retenerHasta) {
      const r = t.actualizar('mensajes', m.id, { estado: 'programado', programadoPara: dec.retenerHasta, motivoRetencion: dec.motivo ?? null, ...extra });
      planificador.programar(t, { tipo: 'mensajeria.envio', ejecutarEn: dec.retenerHasta, clave: `envio:${m.id}:${dec.retenerHasta}`, datos: { mensajeId: m.id } });
      t.emitir('mensaje.retenido', { mensajeId: m.id, motivo: dec.motivo ?? '', liberarEn: dec.retenerHasta });
      return r;
    }
    return t.actualizar('mensajes', m.id, { estado: 'retenido', motivoRetencion: dec.motivo ?? null, ...extra });
  }

  /**
   * Justo antes de que el conector reintente un envío que esperaba en su cola: vuelve a aplicar la
   * decisión completa (baja, autorización, ventana, tope mensual, horario y tope diario) al instante
   * real del intento. `true`: sale. `false`: el mensaje vuelve a mensajería (cancelado, programado
   * para su próximo momento permitido o retenido) y el conector retira el elemento de su cola.
   * @param {any} t @param {string} mensajeId
   */
  function revalidarSalida(t, mensajeId) {
    const m = t.obtener('mensajes', mensajeId);
    if (!m || m.estado !== 'en-cola') return false;
    const s = solicitudDe(m);
    const dec = decidir(t, s, preparar(t, s));
    if (dec.resultado === 'enviar') return true;
    // Nueva ronda: cuando vuelva a salir, el conector lo trata como un envío nuevo.
    noSaleAhora(t, m, dec, { ronda: (m.ronda ?? 0) + 1 });
    if (dec.resultado === 'bloquear') t.emitir('mensaje.fallido', { mensajeId: m.id, codigo: dec.codigo ?? 'bloqueado', definitivo: true, reintentoEn: null });
    return false;
  }

  /**
   * Vuelve a aplicar las reglas a un mensaje programado o retenido y lo envía si ya puede salir.
   * @param {any} t @param {string} mensajeId
   */
  async function reprocesar(t, mensajeId) {
    const m = t.obtener('mensajes', mensajeId);
    if (!m || !['programado', 'retenido'].includes(m.estado)) return m;
    const s = solicitudDe(m);
    const p = preparar(t, s);
    const dec = decidir(t, s, p);
    if (dec.resultado !== 'enviar') return noSaleAhora(t, m, dec);
    let conv = m.conversacionId ? t.obtener('conversaciones', m.conversacionId) : null;
    if (!conv && p.contacto) {
      conv = p.conversacion ?? crearConversacion(t, p.contacto, 'cerrada');
      t.actualizar('mensajes', m.id, { conversacionId: conv.id });
    }
    t.actualizar('mensajes', m.id, { categoriaCobro: dec.categoriaCobro, costoEstimado: dec.costo });
    if (modoDelCanal(t) === 'asistido') return t.actualizar('mensajes', m.id, { estado: 'envio-asistido', motivoRetencion: null });
    if (conv) tocarConversacion(t, conv.id, { ultimoMensajeEn: t.ahora });
    return despachar(t, m.id);
  }

  /**
   * Costo estimado de enviar una plantilla a N destinatarios (los de ventana abierta pagan como servicio).
   * @param {any} t @param {{plantillaId:string, destinatarios:number, dentroDeVentana?:number}} e
   */
  function estimarCosto(t, { plantillaId, destinatarios, dentroDeVentana = 0 }) {
    const p = plantillaDe(t, plantillaId);
    if (!p) throw errorPublico('VALIDACION', 'La plantilla no existe.');
    const ajustes = ajustesTodos();
    const total = Math.max(0, Math.trunc(Number(destinatarios) || 0));
    const dentro = Math.min(total, Math.max(0, Math.trunc(Number(dentroDeVentana) || 0)));
    const categoria = categoriaCobro(p, false);
    const porMensaje = costoEstimado(categoria, ajustes);
    const dentroCosto = costoEstimado(categoriaCobro(p, true), ajustes);
    return { costo: porMensaje * (total - dentro) + dentroCosto * dentro, porMensaje, categoria };
  }

  /** @param {any} t @param {{clienteId?:string, contactoId?:string}} e */
  function ventana(t, e) {
    const p = preparar(t, e);
    return estadoVentana(p.conversacion, t.ahora);
  }

  return {
    enviar, decidir, estimarCosto, ventana,
    despachar, aplicarRecibo, acuse, recibir, botonPulsado, actualizarPlantilla, liberarRetenidos, reprocesar, revalidarSalida,
    preparar, pasarAPersona, reanudarSeguimientos, crearTarea, configAsistente,
  };
}
