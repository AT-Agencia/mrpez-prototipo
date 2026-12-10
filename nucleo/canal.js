// @ts-check
/**
 * Reglas del canal de mensajería (WhatsApp, Messenger e Instagram a través de ATIA Chat).
 *
 * Responde a una sola pregunta, sin leer el reloj ni el almacén: «¿puedo enviar ahora este mensaje
 * a este contacto?». Si no, dice por qué (texto legible) y, si es cuestión de esperar, cuándo.
 *
 * Reglas que aplica (valores en `contratos/ajustes.js`):
 * - Ventana de atención: tras un mensaje del cliente se puede escribir texto libre durante
 *   `whatsapp.ventanaHoras`; fuera de ella solo plantillas aprobadas.
 * - Dos autorizaciones (servicio y promociones) y dos niveles de baja (promociones y todo).
 *   La baja total mantiene los avisos de una cita o un reporte en curso y las respuestas de la
 *   persona del equipo dentro de una conversación abierta por el cliente.
 * - Publicidad (ofertas, cumpleaños, invitaciones a reservar y toda plantilla de marketing):
 *   horario legal `horarios.publicidad`, nunca en domingo ni festivo, y tope mensual
 *   `mensajeria.maxPublicidadPorMes`.
 * - Mensajes de servicio automáticos: franja `horarios.servicio` cualquier día.
 * - Tope diario de automáticos `mensajeria.maxAutomaticosPorDia` (los avisos de una cita en curso
 *   no cuentan ni se frenan por él).
 *
 * Dueño: PV-06.
 */
import { sumarMinutos, diferenciaMinutos, compararInstantes, enHorarioSemanal, siguienteMomentoPermitido, instante, diaCivil, sumarDias, finDeMes } from './tiempo.js';
import { normalizarTexto } from './texto.js';
import { CODIGOS_FALLO } from '../contratos/conectores.js';

/**
 * @typedef {{resultado:'enviar'|'retener'|'bloquear', motivo?:string, codigo?:string, retenerHasta?:string|null, requierePlantilla?:boolean, esPublicidad:boolean, categoriaCobro:'marketing'|'utilidad'|'servicio'|null}} DecisionEnvio
 */

/** Mensajes legibles por código de decisión. Los muestran la cola de salida y Conversaciones. */
export const MOTIVOS_ENVIO = {
  'sin-contacto': 'El cliente no tiene un contacto donde escribirle.',
  'sin-whatsapp': 'El número no tiene WhatsApp.',
  'baja-todo': 'El cliente pidió no recibir ningún mensaje.',
  'baja-promociones': 'El cliente pidió no recibir promociones.',
  'servicio-revocado': 'El cliente retiró la autorización de mensajes de servicio.',
  'promociones-revocado': 'El cliente retiró la autorización de promociones.',
  'promociones-sin-registro': 'El cliente no ha autorizado recibir promociones.',
  'fuera-de-ventana': 'Fuera de la ventana de 24 horas solo se puede enviar una plantilla aprobada.',
  'sin-contenido': 'El mensaje no tiene texto ni plantilla.',
  'plantilla-no-aprobada': 'La plantilla no está aprobada por WhatsApp.',
  'plantilla-en-espera': 'La plantilla está en revisión o pausada; el envío queda en espera.',
  'tope-mensual': 'El cliente ya recibió el máximo de mensajes de publicidad de este mes.',
  'tope-diario': 'El cliente ya recibió el máximo de mensajes automáticos de hoy; sale mañana.',
  'horario-publicidad': 'La publicidad solo sale de lunes a viernes de 7:00 a 19:00 y los sábados de 8:00 a 15:00, nunca en domingo ni festivo.',
  'horario-servicio': 'Fuera del horario de mensajes de servicio.',
  'sin-horario': 'No hay ningún horario permitido configurado para este tipo de mensaje.',
};

/** @param {keyof typeof MOTIVOS_ENVIO} codigo */
const motivo = (codigo) => MOTIVOS_ENVIO[codigo];

// ── Ventana de atención ────────────────────────────────────────────────────

/**
 * Hasta cuándo se puede responder con texto libre tras un mensaje entrante.
 * @param {string} instanteEntrante @param {Record<string, any>} ajustes
 */
export function ventanaHasta(instanteEntrante, ajustes) {
  return sumarMinutos(instanteEntrante, (ajustes['whatsapp.ventanaHoras'] ?? 24) * 60);
}

/**
 * Estado de la ventana de una conversación (usa `conversacion.ventanaHasta`).
 * @param {{ventanaHasta?: string|null}|null} conversacion @param {string} ahora
 * @returns {{abierta: boolean, hasta: string|null, minutosRestantes: number}}
 */
export function estadoVentana(conversacion, ahora) {
  const hasta = conversacion?.ventanaHasta ?? null;
  if (!hasta || compararInstantes(ahora, hasta) >= 0) return { abierta: false, hasta, minutosRestantes: 0 };
  return { abierta: true, hasta, minutosRestantes: Math.floor(diferenciaMinutos(ahora, hasta)) };
}

// ── Consentimiento y bajas ─────────────────────────────────────────────────

/**
 * Nivel de autorización de un cliente para una finalidad.
 * - `baja`: el cliente pidió la baja que cubre esa finalidad (promociones o todo).
 * - `revocado`: retiró la autorización.
 * - `sin-registro`: nunca la dio (base histórica). Para servicio se permite; para promociones no.
 * @param {any} cliente @param {'servicio'|'promociones'} proposito
 * @returns {'permitido'|'sin-registro'|'revocado'|'baja'}
 */
export function nivelConsentimiento(cliente, proposito) {
  if (!cliente) return 'sin-registro';
  if (cliente.baja === 'todo') return 'baja';
  if (proposito === 'promociones' && cliente.baja === 'promociones') return 'baja';
  const estado = cliente.consentimientos?.[proposito]?.estado;
  if (estado === 'otorgado') return 'permitido';
  if (estado === 'revocado') return 'revocado';
  return 'sin-registro';
}

/**
 * ¿El texto entrante es una palabra de baja? Compara el mensaje completo (sin tildes, mayúsculas
 * ni signos) con `consentimiento.palabrasBaja`, para no confundir «no más peces muertos» con una baja.
 * @param {string} texto @param {Record<string, any>} ajustes
 */
export function esPalabraBaja(texto, ajustes) {
  const limpio = (/** @type {any} */ t) => normalizarTexto(t).replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
  const t = limpio(texto);
  if (!t) return false;
  return (ajustes['consentimiento.palabrasBaja'] || []).some((/** @type {string} */ p) => limpio(p) === t);
}

// ── Cobro ──────────────────────────────────────────────────────────────────

/**
 * Categoría de cobro de WhatsApp. Texto libre en ventana abierta = `servicio`. Una plantilla de
 * utilidad dentro de la ventana abierta no se cobra y por eso también cuenta como `servicio`.
 * Una plantilla recategorizada por WhatsApp se cobra como marketing.
 * @param {any} plantilla @param {boolean} ventanaAbierta
 * @returns {'marketing'|'utilidad'|'servicio'|null}  null = no se puede enviar (texto fuera de ventana).
 */
export function categoriaCobro(plantilla, ventanaAbierta) {
  if (!plantilla) return ventanaAbierta ? 'servicio' : null;
  if (plantilla.categoria === 'marketing' || plantilla.estadoAprobacion === 'recategorizada') return 'marketing';
  return ventanaAbierta ? 'servicio' : 'utilidad';
}

/**
 * Costo de referencia por mensaje según `whatsapp.tarifas` (pesos, editable; no es la tarifa vigente).
 * @param {'marketing'|'utilidad'|'servicio'|null} categoria @param {Record<string, any>} ajustes
 */
export function costoEstimado(categoria, ajustes) {
  if (!categoria) return 0;
  return Math.round(ajustes['whatsapp.tarifas']?.[categoria] ?? 0);
}

// ── Reintentos ─────────────────────────────────────────────────────────────

/**
 * Política de reintento tras un fallo del proveedor.
 * `intento` es el número de intentos ya hechos (1 tras el primer fallo).
 * - creciente: espera `whatsapp.reintentosMin[intento-1]`; al agotar la lista, definitivo.
 * - una-vez-24h (límite de publicidad por usuario): un solo reintento tras `whatsapp.reintentoLimiteUsuarioHoras`.
 * - no: sin reintento; `definitivo` según el código (una credencial vencida espera a reconectar).
 * @param {string} codigo @param {number} intento @param {Record<string, any>} ajustes
 * @returns {{reintentarEnMin: number|null, definitivo: boolean}}
 */
export function politicaReintento(codigo, intento, ajustes) {
  const def = CODIGOS_FALLO[/** @type {keyof typeof CODIGOS_FALLO} */ (codigo)] ?? { reintento: 'creciente', definitivo: false };
  const n = Math.max(1, Math.floor(intento || 1));
  if (def.reintento === 'creciente') {
    const lista = ajustes['whatsapp.reintentosMin'] || [];
    return n <= lista.length ? { reintentarEnMin: lista[n - 1], definitivo: false } : { reintentarEnMin: null, definitivo: true };
  }
  if (def.reintento === 'una-vez-24h') {
    return n === 1 ? { reintentarEnMin: (ajustes['whatsapp.reintentoLimiteUsuarioHoras'] ?? 24) * 60, definitivo: false } : { reintentarEnMin: null, definitivo: true };
  }
  return { reintentarEnMin: null, definitivo: def.definitivo };
}

// ── Decisión de envío ──────────────────────────────────────────────────────

/** Horario de servicio como franja diaria (vale también en festivos). @param {Record<string, any>} ajustes */
const horarioServicio = (ajustes) => ajustes['horarios.servicio'] ?? { inicio: '07:00', fin: '19:00' };

/**
 * ¿El mensaje es publicidad? Lo es si su finalidad es promociones o si la plantilla es de marketing
 * (o WhatsApp la recategorizó): la ley y el tope miran el contenido, no la intención de quien envía.
 * @param {string} proposito @param {any} plantilla
 */
export function esPublicidad(proposito, plantilla) {
  return proposito === 'promociones' || plantilla?.categoria === 'marketing' || plantilla?.estadoAprobacion === 'recategorizada';
}

/**
 * Primer momento permitido por el horario que corresponde al tipo de mensaje.
 * @param {string} desde @param {boolean} publicidad @param {Record<string, any>} ajustes @param {string[]|undefined} festivos
 * @returns {string|null}
 */
export function proximoMomentoPermitido(desde, publicidad, ajustes, festivos) {
  return publicidad
    ? siguienteMomentoPermitido(desde, ajustes['horarios.publicidad'], festivos)
    : siguienteMomentoPermitido(desde, horarioServicio(ajustes), []);
}

/**
 * Decide si un mensaje sale ahora, espera o no sale.
 *
 * Orden de las reglas: contacto → baja y autorización → plantilla y ventana → tope mensual de
 * publicidad (bloquea: la oferta se omite, no se aplaza al mes siguiente) → horario (retiene hasta el
 * próximo momento permitido) → tope diario de automáticos (retiene hasta el día siguiente).
 *
 * Campos adicionales a la firma del contrato (opcionales):
 * - `avisoEnCurso`: aviso de una cita o un reporte en curso (se mantiene con baja total y no cuenta
 *   para el tope diario).
 *
 * El conteo `enviadosHoyAuto` y `publicidadMes` lo hace quien llama sobre los mensajes ya enviados o
 * programados del cliente, sin contar el que se está decidiendo.
 *
 * @param {{cliente:any, contacto:any, proposito:'servicio'|'promociones', plantilla?:any, texto?:string|null,
 *   ventanaAbierta:boolean, ahora:string, ajustes:Record<string, any>, festivos?:string[],
 *   enviadosHoyAuto?:number, publicidadMes?:number, esAutomatico?:boolean, avisoEnCurso?:boolean}} p
 * @returns {DecisionEnvio}
 */
export function decidirEnvio(p) {
  const { cliente, contacto, proposito, plantilla = null, texto = null, ventanaAbierta, ahora, ajustes, festivos } = p;
  const esAutomatico = p.esAutomatico ?? true;
  const avisoEnCurso = p.avisoEnCurso === true;
  const publicidad = esPublicidad(proposito, plantilla);
  const cat = categoriaCobro(plantilla, ventanaAbierta);
  /** @param {'enviar'|'retener'|'bloquear'} resultado @param {keyof typeof MOTIVOS_ENVIO|null} codigo @param {Record<string, any>} [extra] @returns {DecisionEnvio} */
  const decision = (resultado, codigo, extra = {}) => ({
    resultado,
    ...(codigo ? { motivo: motivo(codigo), codigo } : {}),
    ...extra,
    esPublicidad: publicidad,
    categoriaCobro: resultado === 'bloquear' ? null : cat,
  });

  // 1. Contacto
  if (!contacto) return decision('bloquear', 'sin-contacto');
  if (contacto.sinWhatsapp && (contacto.canal ?? 'whatsapp') === 'whatsapp') return decision('bloquear', 'sin-whatsapp');

  // 2. Baja y autorización
  const respuestaHumana = !esAutomatico && ventanaAbierta && !publicidad;
  if (publicidad) {
    const nivel = nivelConsentimiento(cliente, 'promociones');
    if (nivel === 'baja') return decision('bloquear', cliente?.baja === 'todo' ? 'baja-todo' : 'baja-promociones');
    if (nivel === 'revocado') return decision('bloquear', 'promociones-revocado');
    if (nivel === 'sin-registro') return decision('bloquear', 'promociones-sin-registro');
  } else if (!avisoEnCurso && !respuestaHumana) {
    const nivel = nivelConsentimiento(cliente, 'servicio');
    if (nivel === 'baja') return decision('bloquear', 'baja-todo');
    if (nivel === 'revocado') return decision('bloquear', 'servicio-revocado');
  }

  // 3. Plantilla y ventana de 24 horas
  if (plantilla) {
    const estado = plantilla.estadoAprobacion;
    if (estado === 'en-revision' || estado === 'pausada') return decision('retener', 'plantilla-en-espera', { retenerHasta: null });
    if (estado !== 'aprobada' && estado !== 'recategorizada') return decision('bloquear', 'plantilla-no-aprobada');
  } else {
    if (!texto || !String(texto).trim()) return decision('bloquear', 'sin-contenido');
    if (!ventanaAbierta) return decision('bloquear', 'fuera-de-ventana', { requierePlantilla: true });
  }

  // 4. Tope mensual de publicidad
  if (publicidad && (p.publicidadMes ?? 0) >= (ajustes['mensajeria.maxPublicidadPorMes'] ?? 4)) {
    return decision('bloquear', 'tope-mensual');
  }

  // 5. Horario (la respuesta de una persona dentro de la ventana no espera)
  const aplicaHorario = publicidad || (esAutomatico && !respuestaHumana);
  let momento = ahora;
  if (aplicaHorario) {
    const siguiente = proximoMomentoPermitido(ahora, publicidad, ajustes, festivos);
    if (!siguiente) return decision('bloquear', 'sin-horario');
    if (compararInstantes(siguiente, ahora) > 0) momento = siguiente;
  }

  // 6. Tope diario de automáticos (solo si sale hoy; si el horario ya lo pasó a otro día, no aplica)
  const cuentaTopeDiario = esAutomatico && !avisoEnCurso;
  if (cuentaTopeDiario && diaCivil(momento) === diaCivil(ahora) && (p.enviadosHoyAuto ?? 0) >= (ajustes['mensajeria.maxAutomaticosPorDia'] ?? 1)) {
    const manana = instante(sumarDias(diaCivil(ahora), 1), '00:00');
    const siguiente = aplicaHorario ? proximoMomentoPermitido(manana, publicidad, ajustes, festivos) : manana;
    if (!siguiente) return decision('bloquear', 'sin-horario');
    // El tope mensual se cuenta por mes: si el día siguiente cae en otro mes, sigue valiendo retener.
    return decision('retener', 'tope-diario', { retenerHasta: siguiente });
  }

  if (momento !== ahora) return decision('retener', publicidad ? 'horario-publicidad' : 'horario-servicio', { retenerHasta: momento });
  return decision('enviar', null);
}

/**
 * Último instante del mes civil del instante dado (útil para contar la publicidad del mes).
 * @param {string} ahora @returns {{desde: string, hasta: string}}
 */
export function mesDe(ahora) {
  const dia = diaCivil(ahora);
  return { desde: instante(`${dia.slice(0, 8)}01`, '00:00'), hasta: sumarMinutos(instante(sumarDias(finDeMes(dia), 1), '00:00'), -1) };
}
