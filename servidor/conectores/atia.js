// @ts-check
/**
 * Conector simulado de ATIA Chat (PV-11): la plataforma de la tienda que concentra WhatsApp,
 * Facebook Messenger e Instagram. Recibe todos los mensajes entrantes y envía los salientes por API.
 *
 * Nada sale a internet. Sigue el contrato común de `contratos/conectores.js`; el contrato real de la
 * API de ATIA está por confirmar, así que aquí solo se simula el comportamiento observable:
 * - Operaciones: `enviarPlantilla`, `enviarTexto` (solo con la ventana de 24 h abierta),
 *   `consultarPlantillas`, `enlaceConversacion`.
 * - Tiempos simulados tras aceptar: entregado a los 2–20 s (8 % tarda de 10 min a 6 h); leído entre
 *   5 min y 8 h (55 %; 62 % en mensajes de servicio). Cada acuse llega como webhook `estado_mensaje`
 *   (tarea `mensajeria.acuse`) y queda en el registro técnico.
 * - Entrantes: `estado_mensaje`, `mensaje_entrante`, `respuesta_boton`, `actualizacion_plantilla`,
 *   `cambio_calidad`. Todos delegan en el servicio `mensajeria`, que aplica las reglas.
 * La cola de salida, los reintentos y el perfil de fallos los pone la base (`./base.js`).
 */
import { definirConector } from './base.js';
import { estadoVentana, proximoMomentoPermitido, esPublicidad } from '../../nucleo/canal.js';
import { crearToken } from '../../nucleo/ids.js';
import { sumarMinutos } from '../../nucleo/tiempo.js';

/** Prefijo de la referencia externa por canal (forma semejante a la real). */
const PREFIJO = { whatsapp: 'wamid', messenger: 'm_mid', instagram: 'ig_mid' };

/**
 * Programa los acuses simulados de entrega y lectura.
 * @param {any} ctx @param {string} referencia @param {any} mensaje
 */
function programarAcuses(ctx, referencia, mensaje) {
  const az = ctx.azar.derivar('acuses');
  const lento = az.bernoulli(0.08);
  const segundos = lento ? az.entero(10 * 60, 6 * 3600) : az.entero(2, 20);
  const entregado = sumarMinutos(ctx.ahora, segundos / 60);
  const categoria = mensaje?.categoriaCobro ?? 'servicio';
  ctx.programar({ tipo: 'mensajeria.acuse', ejecutarEn: entregado, clave: `acuse:${referencia}:delivered`, datos: { referencia, estado: 'delivered', pricing: { categoria } } });
  const pLectura = categoria === 'marketing' ? 0.5 : 0.62;
  if (az.bernoulli(pLectura)) {
    const minutos = Math.round(Math.min(8 * 60, Math.max(5, Math.exp(az.normal(Math.log(25), 1.2)))));
    ctx.programar({ tipo: 'mensajeria.acuse', ejecutarEn: sumarMinutos(entregado, minutos), clave: `acuse:${referencia}:read`, datos: { referencia, estado: 'read' } });
  }
}

/** @param {any} ctx @param {any} entrada */
function contactoValido(ctx, entrada) {
  const contacto = ctx.t.obtener('contactos', entrada.contactoId);
  if (!contacto) ctx.fallar('numero-sin-whatsapp', 'El contacto no existe en ATIA.');
  if (contacto.sinWhatsapp && contacto.canal === 'whatsapp') ctx.fallar('numero-sin-whatsapp');
  return contacto;
}

/** @param {any} ctx @param {any} contacto */
function referencia(ctx, contacto) {
  return `${PREFIJO[/** @type {keyof typeof PREFIJO} */ (contacto.canal)] ?? 'atia'}.${crearToken(ctx.azar.derivar('ref'), 16)}`;
}

export default definirConector({
  id: 'atia',
  operaciones: {
    async enviarPlantilla(entrada, ctx) {
      const contacto = contactoValido(ctx, entrada);
      const plantilla = ctx.t.obtener('plantillas', entrada.plantillaId);
      if (!plantilla || !['aprobada', 'recategorizada'].includes(plantilla.estadoAprobacion)) ctx.fallar('plantilla-no-aprobada');
      const ref = referencia(ctx, contacto);
      programarAcuses(ctx, ref, entrada.mensajeId ? ctx.t.obtener('mensajes', entrada.mensajeId) : null);
      return { referencia: ref, datos: { aceptadoEn: ctx.ahora, canal: contacto.canal } };
    },
    async enviarTexto(entrada, ctx) {
      const contacto = contactoValido(ctx, entrada);
      const conv = ctx.t.consultar('conversaciones', { indice: 'contactoId', valor: contacto.id, orden: '-ultimoMensajeEn', limite: 1 })[0] ?? null;
      if (!estadoVentana(conv, ctx.ahora).abierta) ctx.fallar('fuera-de-ventana');
      const ref = referencia(ctx, contacto);
      programarAcuses(ctx, ref, entrada.mensajeId ? ctx.t.obtener('mensajes', entrada.mensajeId) : null);
      return { referencia: ref, datos: { aceptadoEn: ctx.ahora, canal: contacto.canal } };
    },
    async consultarPlantillas(_entrada, ctx) {
      const lista = ctx.t.consultar('plantillas', { orden: 'id' }).map((/** @type {any} */ p) => ({ plantillaId: p.id, estado: p.estadoAprobacion, calidad: p.calidad ?? 'sin-datos' }));
      return { referencia: `plantillas.${crearToken(ctx.azar, 8)}`, datos: lista };
    },
    async enlaceConversacion(entrada, ctx) {
      const conv = ctx.t.consultar('conversaciones', { indice: 'contactoId', valor: entrada.contactoId, orden: '-ultimoMensajeEn', limite: 1 })[0];
      return { referencia: `enlace.${entrada.contactoId}`, datos: { url: conv ? `#/conversaciones/${conv.id}` : null } };
    },
  },
  alRecibir: {
    estado_mensaje: (carga, ctx) => ctx.servicios.mensajeria.acuse(ctx.t, carga),
    mensaje_entrante: (carga, ctx) => ctx.servicios.mensajeria.recibir(ctx.t, carga),
    respuesta_boton: (carga, ctx) => ctx.servicios.mensajeria.botonPulsado(ctx.t, carga),
    actualizacion_plantilla: (carga, ctx) => ctx.servicios.mensajeria.actualizarPlantilla(ctx.t, carga),
    cambio_calidad: (carga, ctx) => {
      const doc = ctx.t.obtener('conectores', 'atia');
      return ctx.t.actualizar('conectores', 'atia', { config: { ...(doc?.config || {}), calidad: carga.calidad } });
    },
  },
  /**
   * Fallos simulados que dependen de la operación y de la categoría del mensaje:
   * - `limite-publicidad-usuario`: solo plantillas de marketing (nunca texto libre ni servicio).
   * - `numero-sin-whatsapp`: solo plantillas por WhatsApp (quien escribe en la ventana sí lo tiene).
   */
  /**
   * Un reintento nunca sale fuera de horario: la publicidad (por su finalidad o por ser plantilla de
   * marketing) espera a su franja, sin domingos ni festivos de cualquier año; lo automático, al
   * horario de servicio; la respuesta de una persona no espera. Es solo la hora propuesta: al
   * llegar, `antesDeIntentar` vuelve a decidir todo.
   */
  ajustarReintento(propuesto, elemento, ctx) {
    const e = /** @type {any} */ (elemento.entrada) || {};
    const mensaje = e.mensajeId ? ctx.t.obtener('mensajes', e.mensajeId) : null;
    if (!mensaje) return propuesto;
    const plantilla = mensaje.plantillaId ? ctx.t.obtener('plantillas', mensaje.plantillaId) : null;
    const publicidad = typeof mensaje.esPublicidad === 'boolean' ? mensaje.esPublicidad : esPublicidad(mensaje.proposito ?? 'servicio', plantilla);
    if (!publicidad && !mensaje.automatico) return propuesto;
    return proximoMomentoPermitido(propuesto, publicidad, ctx.ajustes) ?? propuesto;
  },

  /**
   * Antes de cada intento que sale de la cola (reintento, reconexión o reintento manual), mensajería
   * vuelve a aplicar la decisión de envío al instante real: baja, autorización, horario y topes.
   */
  antesDeIntentar(elemento, ctx) {
    const id = /** @type {any} */ (elemento.entrada)?.mensajeId;
    if (!id || !ctx.servicios.mensajeria?.revalidarSalida) return true;
    return ctx.servicios.mensajeria.revalidarSalida(ctx.t, id);
  },

  aplicaFallo(codigo, elemento, t) {
    if (codigo !== 'limite-publicidad-usuario' && codigo !== 'numero-sin-whatsapp') return true;
    if (elemento.operacion !== 'enviarPlantilla') return false;
    const e = /** @type {any} */ (elemento.entrada) || {};
    if (codigo === 'numero-sin-whatsapp') {
      const contacto = e.contactoId ? t.obtener('contactos', e.contactoId) : null;
      return !contacto || contacto.canal === 'whatsapp';
    }
    const mensaje = e.mensajeId ? t.obtener('mensajes', e.mensajeId) : null;
    const plantilla = e.plantillaId ? t.obtener('plantillas', e.plantillaId) : null;
    return (mensaje?.categoriaCobro ?? plantilla?.categoria) === 'marketing';
  },
  /** Un envío que esperó en la cola de salida terminó: se refleja en el mensaje. */
  async alResolver(elemento, recibo, ctx) {
    const id = elemento.entrada?.mensajeId;
    if (!id) return;
    ctx.servicios.mensajeria.aplicarRecibo(ctx.t, id, recibo);
  },
});
