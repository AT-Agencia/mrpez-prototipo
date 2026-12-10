// @ts-check
/**
 * Seguimientos automáticos: definiciones predefinidas y motor que decide el siguiente paso.
 *
 * Modelo (contrato `Seguimiento` y `PasoSeguimiento` de `contratos/entidades.js`):
 * - Un disparador y una lista vertical de pasos: esperar, enviar, tarea, bono, condición y salida.
 * - `esperar` cuenta desde el paso anterior; con `desdeInicio: true` cuenta desde el día cero de la
 *   inscripción (así «día 3, 12 y 24» o «mes 4» no se desplazan al encadenarse). Sin `hora`, conserva
 *   la hora del día cero; la decisión de envío (`canal.js`) retiene lo que caiga fuera de horario.
 * - `condicion` tiene dos salidas fijas: si se cumple aplica `entonces` (continuar, saltar el paso
 *   siguiente o terminar); si no se cumple, continúa, salvo que `entonces` sea «continuar», en cuyo
 *   caso termina (sirve para «sigue solo si tiene autorización»).
 * - Versiones: editar publica una versión nueva; las inscripciones terminan en la versión con la que
 *   empezaron (`seguimiento.versiones`, ver `pasosDeVersion`).
 * - Una respuesta del cliente pausa la inscripción (`efectoRespuesta`).
 * - Si dos seguimientos coinciden el mismo día, sale el de mayor prioridad (`resolverConcurrencia`).
 *
 * Las plantillas de los seguimientos predefinidos se nombran por su `clave` (`PLANTILLAS_BASE`);
 * quien crea el mundo sustituye la clave por el id real con `vincularPlantillas`.
 *
 * Funciones puras: reciben el instante y los ajustes; no leen el reloj ni el almacén. Dueño: PV-06.
 */
import { sumarDias, sumarMesesAjustado, instante, diaCivil, compararInstantes, diferenciaDias } from './tiempo.js';
import { normalizarTexto } from './texto.js';
import { nivelConsentimiento } from './canal.js';
import { vigenciaBono } from './bonos.js';

// ── Plantillas base ────────────────────────────────────────────────────────

/**
 * Textos de ejemplo de las plantillas que usan los seguimientos predefinidos. Son borradores de
 * demostración: WhatsApp debe aprobarlos y la tienda puede editarlos.
 * @type {{clave:string, nombre:string, categoria:'marketing'|'utilidad', proposito:'servicio'|'promociones', cuerpo:string, variables:string[], botones:{tipo:'respuesta'|'enlace', texto:string, valor?:string}[]}[]}
 */
export const PLANTILLAS_BASE = [
  { clave: 'bienvenida-pecera', nombre: 'Bienvenida · pecera y bettera', categoria: 'utilidad', proposito: 'servicio', cuerpo: 'Hola {{nombre}}, gracias por llevar tu {{producto}}. Aquí tienes la guía de cuidados para los primeros días. Si tienes dudas, escríbenos por aquí.', variables: ['nombre', 'producto'], botones: [{ tipo: 'enlace', texto: 'Ver la guía', valor: '{{enlace}}' }] },
  { clave: 'cuidado-pecera-1', nombre: 'Cuidados · pecera día 3', categoria: 'utilidad', proposito: 'servicio', cuerpo: 'Hola {{nombre}}, ¿cómo va tu pez? En estos días no le des más comida de la que termina en dos minutos.', variables: ['nombre'], botones: [{ tipo: 'respuesta', texto: 'Todo bien' }, { tipo: 'respuesta', texto: 'Tengo una duda' }] },
  { clave: 'cuidado-pecera-2', nombre: 'Cuidados · pecera día 12', categoria: 'utilidad', proposito: 'servicio', cuerpo: 'Hola {{nombre}}, es buen momento para el primer cambio parcial de agua. Usa siempre agua tratada.', variables: ['nombre'], botones: [{ tipo: 'respuesta', texto: 'Listo' }, { tipo: 'respuesta', texto: 'Tengo una duda' }] },
  { clave: 'cuidado-pecera-3', nombre: 'Cuidados · pecera día 24', categoria: 'utilidad', proposito: 'servicio', cuerpo: 'Hola {{nombre}}, ya llevas casi un mes. Cuéntanos cómo se ve el agua y si tu pez come bien.', variables: ['nombre'], botones: [{ tipo: 'respuesta', texto: 'Todo bien' }, { tipo: 'respuesta', texto: 'Algo no va bien' }] },
  { clave: 'bienvenida-acuario', nombre: 'Bienvenida · acuario', categoria: 'utilidad', proposito: 'servicio', cuerpo: 'Hola {{nombre}}, gracias por confiar en nosotros para tu acuario. Aquí tienes la guía para las primeras semanas. Escríbenos por aquí cuando lo necesites.', variables: ['nombre'], botones: [{ tipo: 'enlace', texto: 'Ver la guía', valor: '{{enlace}}' }] },
  { clave: 'cuidado-acuario-1', nombre: 'Cuidados · acuario semana 1', categoria: 'utilidad', proposito: 'servicio', cuerpo: 'Hola {{nombre}}, primera semana: el agua puede verse turbia mientras madura el filtro. Es normal; no lo laves todavía.', variables: ['nombre'], botones: [{ tipo: 'respuesta', texto: 'Todo bien' }, { tipo: 'respuesta', texto: 'Tengo una duda' }] },
  { clave: 'cuidado-acuario-2', nombre: 'Cuidados · acuario semana 2', categoria: 'utilidad', proposito: 'servicio', cuerpo: 'Hola {{nombre}}, segunda semana: revisa la temperatura y haz un cambio parcial de agua pequeño.', variables: ['nombre'], botones: [{ tipo: 'respuesta', texto: 'Listo' }, { tipo: 'respuesta', texto: 'Tengo una duda' }] },
  { clave: 'cuidado-acuario-3', nombre: 'Cuidados · acuario semana 3', categoria: 'utilidad', proposito: 'servicio', cuerpo: 'Hola {{nombre}}, tercera semana: ¿cómo se ven tus peces? Si notas algo raro, mándanos una foto por aquí.', variables: ['nombre'], botones: [{ tipo: 'respuesta', texto: 'Todo bien' }, { tipo: 'respuesta', texto: 'Algo no va bien' }] },
  { clave: 'cuidado-acuario-mes-1', nombre: 'Cuidados · acuario mes 1', categoria: 'utilidad', proposito: 'servicio', cuerpo: 'Hola {{nombre}}, tu acuario cumple un mes. Ya puedes limpiar suavemente la esponja del filtro con agua del mismo acuario.', variables: ['nombre'], botones: [{ tipo: 'respuesta', texto: 'Gracias' }, { tipo: 'respuesta', texto: 'Tengo una duda' }] },
  { clave: 'oferta-mensual', nombre: 'Producto del mes', categoria: 'marketing', proposito: 'promociones', cuerpo: 'Hola {{nombre}}, este mes tu acuario agradecerá {{categoria}}. Pásate por la tienda o pídelo por aquí.', variables: ['nombre', 'categoria'], botones: [{ tipo: 'respuesta', texto: 'Lo quiero' }, { tipo: 'respuesta', texto: 'No recibir promociones' }] },
  { clave: 'aniversario-acuario', nombre: 'Aniversario del acuario', categoria: 'marketing', proposito: 'promociones', cuerpo: 'Hola {{nombre}}, ¡tu acuario cumple un año! Es buen momento para un mantenimiento completo. Elige el día que te sirva.', variables: ['nombre'], botones: [{ tipo: 'enlace', texto: 'Elegir fecha', valor: '{{enlace}}' }, { tipo: 'respuesta', texto: 'No recibir promociones' }] },
  { clave: 'cumpleanos', nombre: 'Felicitación de cumpleaños', categoria: 'marketing', proposito: 'promociones', cuerpo: '¡Feliz cumpleaños, {{nombre}}! Te regalamos {{porcentaje}} de descuento en una compra con el código {{codigo}}. Vale hasta el {{vence}}.', variables: ['nombre', 'porcentaje', 'codigo', 'vence'], botones: [{ tipo: 'enlace', texto: 'Ver mi bono', valor: '{{enlace}}' }, { tipo: 'respuesta', texto: 'Gracias' }, { tipo: 'respuesta', texto: 'No recibir promociones' }] },
  { clave: 'invitacion-incluido', nombre: 'Invitación al mantenimiento incluido', categoria: 'utilidad', proposito: 'promociones', cuerpo: 'Hola {{nombre}}, tu kit incluye un mantenimiento a domicilio. Elige el día y la hora que te sirvan.', variables: ['nombre'], botones: [{ tipo: 'enlace', texto: 'Elegir fecha', valor: '{{enlace}}' }] },
  { clave: 'invitacion-incluido-recordatorio', nombre: 'Recordatorio · mantenimiento incluido', categoria: 'utilidad', proposito: 'promociones', cuerpo: 'Hola {{nombre}}, recuerda que tu mantenimiento incluido sigue disponible hasta el {{vence}}.', variables: ['nombre', 'vence'], botones: [{ tipo: 'enlace', texto: 'Elegir fecha', valor: '{{enlace}}' }] },
  { clave: 'invitacion-repetir', nombre: 'Invitación a repetir el mantenimiento', categoria: 'marketing', proposito: 'promociones', cuerpo: 'Hola {{nombre}}, ya es tiempo del próximo mantenimiento de {{acuario}}. Reserva en un toque.', variables: ['nombre', 'acuario'], botones: [{ tipo: 'enlace', texto: 'Elegir fecha', valor: '{{enlace}}' }, { tipo: 'respuesta', texto: 'No recibir promociones' }] },
  { clave: 'invitacion-repetir-recordatorio', nombre: 'Recordatorio · repetir mantenimiento', categoria: 'marketing', proposito: 'promociones', cuerpo: 'Hola {{nombre}}, seguimos guardándote un espacio para el mantenimiento de {{acuario}}.', variables: ['nombre', 'acuario'], botones: [{ tipo: 'enlace', texto: 'Elegir fecha', valor: '{{enlace}}' }, { tipo: 'respuesta', texto: 'No recibir promociones' }] },
  { clave: 'reposicion', nombre: 'Recordatorio de reposición', categoria: 'marketing', proposito: 'promociones', cuerpo: 'Hola {{nombre}}, por la fecha de tu última compra, tu {{categoria}} debe estar por acabarse. ¿Te lo apartamos?', variables: ['nombre', 'categoria'], botones: [{ tipo: 'respuesta', texto: 'Sí, apártenlo' }, { tipo: 'respuesta', texto: 'No recibir promociones' }] },
  { clave: 'reactivacion', nombre: 'Te extrañamos', categoria: 'marketing', proposito: 'promociones', cuerpo: 'Hola {{nombre}}, hace tiempo no te vemos. ¿Cómo sigue tu acuario? Tenemos novedades que te pueden servir.', variables: ['nombre'], botones: [{ tipo: 'respuesta', texto: 'Cuéntenme' }, { tipo: 'respuesta', texto: 'No recibir promociones' }] },
];

/** Categorías que rotan en el producto del mes, en orden. */
const ROTACION_CATEGORIAS = ['acondicionador', 'alimento', 'filtrante'];

// ── Calendarios y seguimientos predefinidos ────────────────────────────────

/** @typedef {{id:string, tipo:'esperar'|'enviar'|'tarea'|'bono'|'condicion'|'salida', titulo:string, config:Record<string, any>}} Paso */

/** @param {string} id @param {string} titulo @param {string} plantilla @param {Record<string, any>} [extra] @returns {Paso} */
const enviar = (id, titulo, plantilla, extra = {}) => ({ id, tipo: 'enviar', titulo, config: { plantillaId: plantilla, ...extra } });
/** @param {string} id @param {string} titulo @param {Record<string, any>} config @returns {Paso} */
const esperar = (id, titulo, config) => ({ id, tipo: 'esperar', titulo, config });
/** @param {string} id @param {string} titulo @param {Record<string, any>} config @returns {Paso} */
const condicion = (id, titulo, config) => ({ id, tipo: 'condicion', titulo, config });
/** @param {string} id @param {string} titulo @param {Record<string, any>} config @returns {Paso} */
const tarea = (id, titulo, config) => ({ id, tipo: 'tarea', titulo, config });
/** @param {string} motivo @param {string} [estado] @returns {Paso} */
const salida = (motivo, estado = 'completada') => ({ id: 'salida', tipo: 'salida', titulo: 'Fin del seguimiento', config: { motivo, estado } });

/**
 * Pasos de oferta mensual con la condición «se omite si compró la categoría en los últimos 30 días».
 * @param {number} mes @param {number} i
 * @returns {Paso[]}
 */
function pasosOfertaMes(mes, i) {
  const categoria = ROTACION_CATEGORIAS[i % ROTACION_CATEGORIAS.length];
  return [
    esperar(`mes-${mes}-espera`, `Mes ${mes}`, { meses: mes, desdeInicio: true }),
    condicion(`mes-${mes}-compro`, `¿Ya compró ${categoria}?`, { si: 'compro-categoria', valor: categoria, dias: 30, entonces: 'saltar' }),
    enviar(`mes-${mes}`, `Producto del mes ${mes}: ${categoria}`, 'oferta-mensual', { variables: { categoria }, proposito: 'promociones' }),
  ];
}

/**
 * Calendario de acompañamiento por familia de kit, según los ajustes.
 * @param {'acuario'|'pecera'|'bettera'} familia @param {Record<string, any>} ajustes
 * @returns {Paso[]}
 */
export function calendarioPredefinido(familia, ajustes) {
  /** @type {Paso[]} */
  const pasos = [];
  if (familia === 'acuario') {
    const cal = ajustes['seguimientos.calendarioAcuario'] ?? { semanas: [1, 2, 3], meses: [1], aniversarioMes: 12 };
    pasos.push(enviar('bienvenida', 'Bienvenida', 'bienvenida-acuario'));
    (cal.semanas || []).forEach((s, i) => {
      pasos.push(esperar(`semana-${s}-espera`, `Semana ${s}`, { semanas: s, desdeInicio: true }));
      pasos.push(enviar(`semana-${s}`, `Cuidados semana ${s}`, `cuidado-acuario-${Math.min(i + 1, 3)}`));
    });
    let oferta = 0;
    for (const m of cal.meses || []) {
      if (m === cal.aniversarioMes) continue;
      if (m === 1) {
        pasos.push(esperar('mes-1-espera', 'Mes 1', { meses: 1, desdeInicio: true }));
        pasos.push(enviar('mes-1', 'Cuidados del primer mes', 'cuidado-acuario-mes-1'));
      } else {
        pasos.push(...pasosOfertaMes(m, oferta));
        oferta += 1;
      }
    }
    if (cal.aniversarioMes) {
      pasos.push(esperar('aniversario-espera', 'Aniversario', { meses: cal.aniversarioMes, desdeInicio: true }));
      pasos.push(enviar('aniversario', 'Tu acuario cumple un año', 'aniversario-acuario', { proposito: 'promociones' }));
    }
    pasos.push(salida('Completó el acompañamiento del acuario'));
    return pasos;
  }
  const cal = ajustes['seguimientos.calendarioPeceraBettera'] ?? { dias: [3, 12, 24], meses: [2, 3, 4] };
  pasos.push(enviar('bienvenida', 'Bienvenida', 'bienvenida-pecera'));
  (cal.dias || []).forEach((d, i) => {
    pasos.push(esperar(`dia-${d}-espera`, `Día ${d}`, { dias: d, desdeInicio: true }));
    pasos.push(enviar(`dia-${d}`, `Cuidados día ${d}`, `cuidado-pecera-${Math.min(i + 1, 3)}`));
  });
  (cal.meses || []).forEach((m, i) => pasos.push(...pasosOfertaMes(m, i)));
  pasos.push(salida('Completó el acompañamiento de pecera o bettera'));
  return pasos;
}

/**
 * Pasos de invitación con un reintento y tarea de llamada, sin mensaje si ya reservó.
 * @param {string} prefijo @param {string} plantilla @param {string} recordatorio @param {number} reintentoDias @param {string} tituloTarea
 * @returns {Paso[]}
 */
function pasosInvitacion(prefijo, plantilla, recordatorio, reintentoDias, tituloTarea) {
  const reservo = (/** @type {string} */ id) => condicion(id, '¿Ya reservó?', { si: 'reservo', entonces: 'terminar' });
  /** @type {Paso[]} */
  const pasos = [
    reservo(`${prefijo}-reservo-0`),
    enviar(`${prefijo}-invitacion`, 'Invitación a reservar', plantilla, { proposito: 'promociones' }),
  ];
  if (reintentoDias > 0) {
    pasos.push(esperar(`${prefijo}-reintento-espera`, `Sin respuesta en ${reintentoDias} días`, { dias: reintentoDias }));
    pasos.push(reservo(`${prefijo}-reservo-1`));
    pasos.push(enviar(`${prefijo}-reintento`, 'Recordatorio de la invitación', recordatorio, { proposito: 'promociones' }));
    pasos.push(esperar(`${prefijo}-llamada-espera`, `Sin respuesta en ${reintentoDias} días`, { dias: reintentoDias }));
  }
  pasos.push(reservo(`${prefijo}-reservo-2`));
  pasos.push(tarea(`${prefijo}-llamar`, 'Llamar para agendar', { tipo: 'llamar', titulo: tituloTarea, rolDestino: 'atencion' }));
  return pasos;
}

/**
 * Los siete seguimientos predefinidos (sin campos base). Cada uno lleva `clave` estable y
 * `versiones` con su versión 1.
 * @param {Record<string, any>} ajustes
 */
export function seguimientosPredefinidos(ajustes) {
  const reintento = ajustes['mensajeria.reintentoSinRespuestaDias'] ?? 3;
  const recordatorioBono = ajustes['cumpleanos.recordatorioAntesDeVencer'] ?? 5;
  const trasVisita = ajustes['servicios.invitacionTrasVisitaDias'] ?? 28;
  const segundoSemanas = ajustes['servicios.segundoRecordatorioSemanas'] ?? 8;

  /** @type {Paso[]} */
  const cumple = [
    { id: 'bono', tipo: 'bono', titulo: 'Emitir bono de cumpleaños', config: { porcentaje: ajustes['cumpleanos.bonoPorcentaje'] ?? 15, vigencia: 'cumpleanos' } },
    enviar('felicitacion', 'Felicitación con el bono', 'cumpleanos', { proposito: 'promociones' }),
  ];
  if (recordatorioBono > 0) {
    cumple.push(esperar('antes-de-vencer', `${recordatorioBono} días antes de vencer`, { antesDeVencerBono: recordatorioBono }));
    cumple.push(condicion('canjeado', '¿Ya usó el bono?', { si: 'bono-canjeado', entonces: 'terminar' }));
    cumple.push(tarea('recordar-mostrador', 'Recordar el bono en mostrador', { tipo: 'general', titulo: 'Recordar el bono de cumpleaños si visita la tienda', rolDestino: 'atencion' }));
  }
  cumple.push(salida('Terminó la vigencia del bono'));

  const incluido = [
    esperar('cuarta-semana', 'Cuarta semana tras la compra', { semanas: 4 }),
    condicion('beneficio', '¿Sigue disponible el incluido?', { si: 'beneficio-disponible', entonces: 'continuar' }),
    ...pasosInvitacion('incluido', 'invitacion-incluido', 'invitacion-incluido-recordatorio', reintento, 'Llamar para agendar el mantenimiento incluido'),
    salida('Terminó la invitación al mantenimiento incluido'),
  ];

  const repetir = [
    ...pasosInvitacion('repetir', 'invitacion-repetir', 'invitacion-repetir-recordatorio', reintento, 'Llamar para agendar el próximo mantenimiento'),
  ];
  const segundoDias = segundoSemanas * 7 - trasVisita;
  if (segundoSemanas > 0 && segundoDias > 2 * reintento) {
    repetir.push(esperar('segundo-espera', `Semana ${segundoSemanas} desde la visita`, { dias: segundoDias, desdeInicio: true }));
    repetir.push(condicion('repetir-reservo-3', '¿Ya reservó?', { si: 'reservo', entonces: 'terminar' }));
    repetir.push(enviar('segundo-recordatorio', 'Segundo recordatorio', 'invitacion-repetir-recordatorio', { proposito: 'promociones' }));
  }
  repetir.push(salida('Terminó la invitación a repetir el mantenimiento'));

  const atribucion = ajustes['ventas.atribucionDias'] ?? 14;
  const inactividad = ajustes['segmentos.inactividadDias'] ?? { activo: 90, inactivo: 180 };

  const base = (/** @type {Record<string, any>} */ s) => ({ estado: 'activo', versionPublicada: 1, predefinido: true, ...s, versiones: [{ version: 1, pasos: s.pasos }] });
  return [
    base({ clave: 'acompanamiento-acuario', nombre: 'Acuario', descripcion: 'Acompañamiento de quien compra un kit de acuario: bienvenida, tres semanas de cuidados, primer mes, producto del mes y aniversario.', proposito: 'servicio', prioridad: 50, disparador: { tipo: 'compra-kit', config: { familias: ['acuario'] } }, pasos: calendarioPredefinido('acuario', ajustes) }),
    base({ clave: 'acompanamiento-pecera-bettera', nombre: 'Pecera y bettera', descripcion: 'Acompañamiento de quien compra una pecera o una bettera: bienvenida, días 3, 12 y 24 y producto del mes del 2 al 4.', proposito: 'servicio', prioridad: 50, disparador: { tipo: 'compra-kit', config: { familias: ['pecera', 'bettera'] } }, pasos: calendarioPredefinido('pecera', ajustes) }),
    base({ clave: 'invitacion-incluido', nombre: 'Invitación al mantenimiento incluido', descripcion: 'Invita a reservar el mantenimiento que viene con el kit de acuario, con un recordatorio y una llamada si no responde.', proposito: 'promociones', prioridad: 45, disparador: { tipo: 'compra-kit', config: { familias: ['acuario'], requiereBeneficio: true } }, pasos: incluido }),
    base({ clave: 'invitacion-repetir', nombre: 'Invitación a repetir el mantenimiento', descripcion: 'Tras una visita, invita a reservar la siguiente según la frecuencia que recomendó el técnico para ese acuario.', proposito: 'promociones', prioridad: 40, disparador: { tipo: 'servicio-realizado', config: { tipoServicio: 'mantenimiento' } }, pasos: repetir }),
    base({ clave: 'cumpleanos', nombre: 'Cumpleaños', descripcion: 'Felicitación con bono de descuento y recordatorio en mostrador antes de que venza.', proposito: 'promociones', prioridad: 30, disparador: { tipo: 'fecha-anual', config: { campo: 'cumpleanos' } }, pasos: cumple }),
    base({ clave: 'reposicion', nombre: 'Reposición', descripcion: 'Recuerda la recompra de un consumible cuando se cumple su ciclo. Por defecto el equipo llama; el mensaje automático lo activa la tienda.', proposito: 'promociones', prioridad: 20, estado: 'pausado', disparador: { tipo: 'compra-categoria', config: { categorias: [...ROTACION_CATEGORIAS], momento: 'recompra-esperada' } }, pasos: [
      condicion('consentimiento', '¿Autorizó promociones?', { si: 'tiene-consentimiento', valor: 'promociones', entonces: 'continuar' }),
      enviar('recordatorio', 'Recordatorio de reposición', 'reposicion', { proposito: 'promociones' }),
      salida('Recordatorio enviado'),
    ] }),
    base({ clave: 'reactivacion', nombre: 'Reactivación', descripcion: 'Escribe a quien lleva mucho tiempo sin comprar y, si no vuelve, deja una llamada al equipo.', proposito: 'promociones', prioridad: 10, estado: 'pausado', disparador: { tipo: 'inactividad', config: { dias: inactividad.inactivo } }, pasos: [
      condicion('consentimiento', '¿Autorizó promociones?', { si: 'tiene-consentimiento', valor: 'promociones', entonces: 'continuar' }),
      enviar('mensaje', 'Te extrañamos', 'reactivacion', { proposito: 'promociones' }),
      esperar('espera', `${atribucion} días`, { dias: atribucion }),
      condicion('volvio', '¿Volvió a comprar?', { si: 'compro-categoria', valor: '*', entonces: 'terminar' }),
      tarea('llamar', 'Llamar', { tipo: 'llamar', titulo: 'Llamar a un cliente que no ha vuelto', rolDestino: 'atencion' }),
      salida('Terminó la reactivación'),
    ] }),
  ];
}

/**
 * Sustituye la clave de plantilla de cada paso «enviar» por su id real.
 * @template {{pasos: Paso[], versiones?: {version:number, pasos: Paso[]}[]}} S
 * @param {S} seguimiento @param {Record<string, string>} idsPorClave
 * @returns {S}
 */
export function vincularPlantillas(seguimiento, idsPorClave) {
  const cambiar = (/** @type {Paso[]} */ pasos) => pasos.map((p) => (p.tipo === 'enviar' && idsPorClave[p.config.plantillaId]
    ? { ...p, config: { ...p.config, plantillaClave: p.config.plantillaId, plantillaId: idsPorClave[p.config.plantillaId] } }
    : p));
  return { ...seguimiento, pasos: cambiar(seguimiento.pasos), ...(seguimiento.versiones ? { versiones: seguimiento.versiones.map((v) => ({ ...v, pasos: cambiar(v.pasos) })) } : {}) };
}

// ── Versiones ──────────────────────────────────────────────────────────────

/**
 * Pasos de una versión concreta. Si el seguimiento no guarda historial, usa sus pasos actuales.
 * @param {any} seguimiento @param {number} [version]
 * @returns {Paso[]}
 */
export function pasosDeVersion(seguimiento, version) {
  if (Array.isArray(seguimiento)) return seguimiento;
  if (version == null || version === seguimiento.versionPublicada) return seguimiento.pasos;
  const v = (seguimiento.versiones || []).find((/** @type {any} */ x) => x.version === version);
  return v ? v.pasos : seguimiento.pasos;
}

/**
 * Publica una versión nueva con otros pasos; las inscripciones vivas siguen en la suya.
 * @param {any} seguimiento @param {Paso[]} pasos @param {string} [publicadaEn]
 */
export function publicarVersion(seguimiento, pasos, publicadaEn) {
  const version = (seguimiento.versionPublicada || 0) + 1;
  const previas = seguimiento.versiones?.length ? seguimiento.versiones : [{ version: seguimiento.versionPublicada || 1, pasos: seguimiento.pasos }];
  return { ...seguimiento, pasos, versionPublicada: version, versiones: [...previas, { version, pasos, ...(publicadaEn ? { publicadaEn } : {}) }] };
}

// ── Inicio e inscripción ───────────────────────────────────────────────────

/**
 * Día cero del acompañamiento: la fecha de la factura o, si hay instalación agendada y el ajuste lo
 * pide, el final de la instalación.
 * @param {{fecha:string}} compra @param {{inicio:string, fin?:string, estado?:string}|null} instalacion @param {Record<string, any>} ajustes
 */
export function inicioAcompanamiento(compra, instalacion, ajustes) {
  const usarInstalacion = (ajustes['seguimientos.inicioAcompanamiento'] ?? 'instalacion-si-agendada') === 'instalacion-si-agendada';
  if (usarInstalacion && instalacion && !['cancelada', 'fallida'].includes(instalacion.estado ?? '')) return instalacion.fin || instalacion.inicio;
  return compra.fecha;
}

/**
 * Familias de kit que trae una compra.
 * @param {any} compra @param {any} [productos] lista o mapa id → Producto
 * @returns {string[]}
 */
export function familiasDeCompra(compra, productos) {
  if (!compra) return [];
  if (Array.isArray(compra.familiasKit)) return compra.familiasKit;
  const porId = productos instanceof Map ? productos : new Map((Array.isArray(productos) ? productos : Object.values(productos || {})).map((p) => [p.id, p]));
  const familias = new Set();
  for (const l of compra.lineas || []) {
    if (!(l.cantidad > 0)) continue;
    const p = porId.get(l.productoId);
    const familia = l.familiaKit ?? (p?.esKit ? p.familiaKit : null);
    if (familia) familias.add(familia);
  }
  return [...familias];
}

const ACTIVAS = ['activa', 'pausada'];

/**
 * ¿Hay que inscribir al cliente en el seguimiento?
 * Campos opcionales además del contrato: `productos` (o `compra.familiasKit`), `beneficio`
 * (mantenimiento incluido disponible), `acuarioId`, `atributos` (para inactividad).
 * @param {{seguimiento:any, cliente:any, compra?:any, inscripcionesActivas?:any[], ahora:string, ajustes:Record<string, any>,
 *   productos?:any, beneficio?:any, acuarioId?:string|null, atributos?:any}} p
 * @returns {{inscribir:boolean, motivo?:string, codigo?:string}}
 */
export function debeInscribir(p) {
  const { seguimiento, cliente, compra, ahora, ajustes } = p;
  const activas = (p.inscripcionesActivas || []).filter((i) => ACTIVAS.includes(i.estado));
  const no = (/** @type {string} */ codigo, /** @type {string} */ motivo) => ({ inscribir: false, codigo, motivo });
  if (!seguimiento || seguimiento.estado !== 'activo') return no('seguimiento-inactivo', 'El seguimiento no está activo.');
  if (compra && (compra.ventaMostrador || !compra.clienteId)) return no('venta-mostrador', 'Venta de mostrador: no tiene cliente al que acompañar.');
  if (!cliente) return no('sin-cliente', 'Sin cliente identificado.');
  if (cliente.baja === 'todo') return no('baja', 'El cliente pidió no recibir mensajes.');
  if (seguimiento.proposito === 'promociones' && cliente.baja === 'promociones') return no('baja', 'El cliente pidió no recibir promociones.');

  const { tipo, config = {} } = seguimiento.disparador || {};
  if (compra) {
    const tipoDoc = compra.tipoDocumento ?? 'factura';
    if (tipoDoc !== 'factura') return no('no-es-factura', 'Las notas crédito y devoluciones no inician seguimientos.');
    const antiguedad = diferenciaDias(compra.fecha, ahora);
    if (antiguedad > (ajustes['seguimientos.ventaAntiguaDias'] ?? 3)) return no('venta-antigua', `La venta llegó con ${antiguedad} días de antigüedad: pasa a «Revisión de datos».`);
    if (activas.some((i) => i.seguimientoId === seguimiento.id && i.compraId === compra.id)) return no('ya-inscrito', 'Esta compra ya inició el seguimiento.');
  }
  if (tipo === 'compra-kit') {
    const familias = familiasDeCompra(compra, p.productos);
    if (!familias.some((f) => (config.familias || []).includes(f))) return no('sin-kit', 'La compra no trae un kit de esta familia.');
    if (config.requiereBeneficio && !(p.beneficio && (p.beneficio === true || ['disponible', undefined].includes(p.beneficio.estado)))) return no('sin-beneficio', 'La compra no trae mantenimiento incluido.');
    if ((ajustes['seguimientos.unaInscripcionPorFamilia'] ?? true) && activas.some((i) => i.seguimientoId === seguimiento.id)) {
      return no('ya-en-acompanamiento', 'El cliente ya está en este acompañamiento: no se reinscribe y se avisa al equipo.');
    }
  } else if (tipo === 'fecha-anual') {
    if (!cliente.cumpleanos) return no('sin-fecha', 'El cliente no tiene fecha de cumpleaños.');
    if (nivelConsentimiento(cliente, 'promociones') !== 'permitido') return no('sin-consentimiento', 'El cliente no ha autorizado promociones.');
    if (activas.some((i) => i.seguimientoId === seguimiento.id)) return no('ya-inscrito', 'Ya tiene en curso la felicitación de este año.');
  } else if (tipo === 'inactividad') {
    const dias = p.atributos?.diasDesdeUltimaCompra;
    if (dias == null || dias < (config.dias ?? 0)) return no('activo', 'El cliente no lleva suficiente tiempo sin comprar.');
    if (nivelConsentimiento(cliente, 'promociones') !== 'permitido') return no('sin-consentimiento', 'El cliente no ha autorizado promociones.');
    if (activas.some((i) => i.seguimientoId === seguimiento.id)) return no('ya-inscrito', 'Ya está en este seguimiento.');
  } else if (tipo === 'compra-categoria') {
    if (nivelConsentimiento(cliente, 'promociones') !== 'permitido') return no('sin-consentimiento', 'El cliente no ha autorizado promociones.');
    if (activas.some((i) => i.seguimientoId === seguimiento.id)) return no('ya-inscrito', 'Ya está en este seguimiento.');
  } else if (activas.some((i) => i.seguimientoId === seguimiento.id && (p.acuarioId == null || i.acuarioId === p.acuarioId))) {
    return no('ya-inscrito', 'Ya está en este seguimiento.');
  }
  return { inscribir: true };
}

// ── Calendario de una inscripción ──────────────────────────────────────────

/** @param {string} a @param {string} b */
const masTarde = (a, b) => (compararInstantes(a, b) >= 0 ? a : b);

/**
 * Instante de cada paso de una inscripción a partir de su día cero. Los pasos «esperar» llevan el
 * instante en que termina la espera; el resto, el instante en que se ejecutan.
 * `contexto.bonoValidoHasta` resuelve la espera «N días antes de vencer el bono» (sin él, se estima).
 * @param {any} seguimiento seguimiento o lista de pasos @param {string} inicio @param {Record<string, any>} [ajustes]
 * @param {{bonoValidoHasta?: string|null, version?: number}} [contexto]
 * @returns {{pasoId:string, instante:string, tipo:string, indice:number}[]}
 */
export function programarPasos(seguimiento, inicio, ajustes = {}, contexto = {}) {
  const pasos = pasosDeVersion(seguimiento, contexto.version);
  let ancla = inicio;
  return pasos.map((paso, indice) => {
    if (paso.tipo === 'esperar') {
      const c = paso.config || {};
      let t = c.desdeInicio ? inicio : ancla;
      if (c.antesDeVencerBono != null) {
        // Sin el bono a mano, se estima su vencimiento con el día del envío.
        const vence = contexto.bonoValidoHasta ?? vigenciaBono(diaCivil(inicio), ajustes);
        t = instante(sumarDias(diaCivil(vence), -c.antesDeVencerBono), inicio.slice(11, 16));
      } else {
        if (c.meses) t = sumarMesesAjustado(t, c.meses);
        if (c.semanas) t = sumarDias(t, 7 * c.semanas);
        if (c.dias) t = sumarDias(t, c.dias);
      }
      if (c.hora) t = instante(diaCivil(t), c.hora);
      ancla = masTarde(t, ancla);
    }
    return { pasoId: paso.id, instante: ancla, tipo: paso.tipo, indice };
  });
}

// ── Condiciones ────────────────────────────────────────────────────────────

/**
 * Evalúa la condición de un paso.
 * - respondio: `contexto.respondio`.
 * - compro-categoria: `contexto.categoriasCompradas[valor]` = última compra de esa categoría
 *   (clave por id o por nombre; `'*'` = cualquier compra), dentro de `dias` antes de `ahora` o, sin
 *   `dias`, desde `contexto.desde` (día cero de la inscripción).
 * - tiene-consentimiento: autorización `valor` (por defecto promociones) del `contexto.cliente`.
 * - abrio-enlace, reservo, bono-canjeado, beneficio-disponible: banderas del contexto.
 * @param {{si:string, valor?:any, dias?:number}} cond @param {Record<string, any>} contexto
 */
export function evaluarCondicion(cond, contexto = {}) {
  switch (cond?.si) {
    case 'respondio': return contexto.respondio === true;
    case 'abrio-enlace': return contexto.abrioEnlace === true;
    case 'reservo': return contexto.reservo === true;
    case 'bono-canjeado': return contexto.bonoCanjeado === true;
    case 'beneficio-disponible': return contexto.beneficioDisponible === true;
    case 'tiene-consentimiento': return nivelConsentimiento(contexto.cliente, cond.valor ?? 'promociones') === 'permitido';
    case 'compro-categoria': {
      const compradas = contexto.categoriasCompradas || {};
      /** @type {string[]} */
      let fechas;
      if (cond.valor === '*' || cond.valor == null) fechas = Object.values(compradas);
      else {
        const buscada = normalizarTexto(cond.valor);
        fechas = Object.entries(compradas).filter(([k]) => k === cond.valor || normalizarTexto(k) === buscada).map(([, v]) => v);
      }
      const ahora = contexto.ahora;
      return fechas.filter(Boolean).some((f) => {
        if (ahora && compararInstantes(f.length === 10 ? instante(f) : f, ahora) > 0) return false;
        if (cond.dias != null && ahora) return diferenciaDias(f, ahora) <= cond.dias;
        if (contexto.desde) return diferenciaDias(contexto.desde, f) >= 0;
        return true;
      });
    }
    default: return false;
  }
}

const TEXTO_CONDICION = {
  respondio: 'El cliente respondió.',
  'compro-categoria': 'El cliente volvió a comprar.',
  reservo: 'El cliente reservó la visita.',
  'bono-canjeado': 'El cliente usó el bono.',
  'abrio-enlace': 'El cliente abrió el enlace.',
  'tiene-consentimiento': 'El cliente no ha autorizado promociones.',
  'beneficio-disponible': 'El mantenimiento incluido ya no está disponible.',
};
const OBJETIVOS = ['respondio', 'compro-categoria', 'reservo', 'bono-canjeado', 'abrio-enlace'];

// ── Motor ──────────────────────────────────────────────────────────────────

/**
 * @typedef {{accion:'enviar'|'tarea'|'bono'|'esperar'|'terminar'|'omitir', paso:Paso|null, motivo?:string,
 *   proximoEn?:string|null, indice?:number, siguienteIndice?:number, proposito?:'servicio'|'promociones',
 *   estadoFinal?:'completada'|'objetivo-cumplido'|'baja'|'interrumpida'}} Accion
 */

/**
 * Decide qué toca hacer con una inscripción. Recorre desde `pasoActual`: consume las esperas
 * vencidas y evalúa las condiciones cuya hora llegó, y devuelve la primera acción pendiente.
 * Quien llama ejecuta la acción y guarda `pasoActual = siguienteIndice` (y `proximoPasoEn = proximoEn`
 * cuando la acción es «esperar»).
 *
 * Un paso de envío que se quedó atrás (por una pausa) y cuya siguiente espera también venció se
 * omite, para no enviar de golpe varios mensajes viejos.
 *
 * `contexto`: `{ahora, ajustes?, cliente?, respondio?, reservo?, bonoCanjeado?, beneficioDisponible?,
 * abrioEnlace?, categoriasCompradas?, bonoValidoHasta?}`.
 * @param {{inscripcion:any, seguimiento:any, contexto:Record<string, any>}} p
 * @returns {Accion}
 */
export function siguienteAccion({ inscripcion, seguimiento, contexto }) {
  const ahora = contexto.ahora;
  const cliente = contexto.cliente;
  const pasos = pasosDeVersion(seguimiento, inscripcion.seguimientoVersion);
  const actual = pasos[inscripcion.pasoActual] ?? null;

  if (!ACTIVAS.includes(inscripcion.estado)) {
    return { accion: 'terminar', paso: null, motivo: 'La inscripción ya terminó.', estadoFinal: inscripcion.estado, indice: inscripcion.pasoActual };
  }
  if (cliente?.baja === 'todo') return { accion: 'terminar', paso: actual, motivo: 'El cliente pidió no recibir mensajes.', estadoFinal: 'baja', indice: inscripcion.pasoActual };
  if (cliente?.baja === 'promociones' && seguimiento.proposito === 'promociones') {
    return { accion: 'terminar', paso: actual, motivo: 'El cliente pidió no recibir promociones.', estadoFinal: 'baja', indice: inscripcion.pasoActual };
  }
  if (inscripcion.estado === 'pausada') {
    const motivo = inscripcion.pausadaPor === 'respuesta' ? 'En pausa: el cliente respondió y la conversación sigue abierta.'
      : inscripcion.pausadaPor === 'seguimiento-pausado' ? 'En pausa: el seguimiento está pausado.' : 'En pausa por una persona del equipo.';
    return { accion: 'esperar', paso: actual, motivo, proximoEn: null, indice: inscripcion.pasoActual, siguienteIndice: inscripcion.pasoActual };
  }
  if (!Array.isArray(seguimiento) && seguimiento.estado === 'pausado') {
    return { accion: 'esperar', paso: actual, motivo: 'En pausa: el seguimiento está pausado.', proximoEn: null, indice: inscripcion.pasoActual, siguienteIndice: inscripcion.pasoActual };
  }

  const plan = programarPasos(pasos, inscripcion.iniciadaEn, contexto.ajustes, { bonoValidoHasta: contexto.bonoValidoHasta });
  const ctx = { ...contexto, desde: contexto.desde ?? inscripcion.iniciadaEn };
  let i = inscripcion.pasoActual ?? 0;
  while (i < pasos.length) {
    const paso = pasos[i];
    const cuando = plan[i].instante;
    if (compararInstantes(ahora, cuando) < 0) return { accion: 'esperar', paso, proximoEn: cuando, indice: i, siguienteIndice: i };
    const c = paso.config || {};
    if (paso.tipo === 'esperar') { i += 1; continue; }
    if (paso.tipo === 'condicion') {
      const cumple = evaluarCondicion(/** @type {any} */ (c), ctx);
      const efecto = cumple ? c.entonces : (c.entonces === 'continuar' ? 'terminar' : 'continuar');
      if (efecto === 'continuar') { i += 1; continue; }
      if (efecto === 'saltar') { i += 2; continue; }
      const objetivo = cumple && OBJETIVOS.includes(c.si);
      return {
        accion: 'terminar', paso, indice: i, siguienteIndice: i + 1,
        motivo: TEXTO_CONDICION[/** @type {keyof typeof TEXTO_CONDICION} */ (c.si)] ?? 'Se cumplió la condición de salida.',
        estadoFinal: objetivo ? 'objetivo-cumplido' : cumple ? 'completada' : 'interrumpida',
      };
    }
    if (paso.tipo === 'salida') {
      return { accion: 'terminar', paso, indice: i, siguienteIndice: i + 1, motivo: c.motivo ?? 'Fin del seguimiento.', estadoFinal: c.estado ?? 'completada' };
    }
    if (paso.tipo === 'enviar') {
      const siguiente = pasos[i + 1];
      if (siguiente?.tipo === 'esperar' && compararInstantes(plan[i + 1].instante, ahora) <= 0) {
        return { accion: 'omitir', paso, indice: i, siguienteIndice: i + 1, motivo: 'Se pasó su fecha mientras el seguimiento estaba en pausa.' };
      }
      /** @type {'servicio'|'promociones'} */
      const proposito = c.proposito ?? (Array.isArray(seguimiento) ? 'servicio' : seguimiento.proposito) ?? 'servicio';
      if (cliente) {
        const nivel = nivelConsentimiento(cliente, proposito);
        const permitido = proposito === 'promociones' ? nivel === 'permitido' : nivel === 'permitido' || nivel === 'sin-registro';
        if (!permitido) {
          const motivo = nivel === 'baja' ? 'El cliente pidió no recibir promociones.' : proposito === 'promociones' ? 'El cliente no ha autorizado promociones.' : 'El cliente retiró la autorización de mensajes de servicio.';
          return { accion: 'omitir', paso, indice: i, siguienteIndice: i + 1, motivo, proposito };
        }
      }
      return { accion: 'enviar', paso, indice: i, siguienteIndice: i + 1, proposito };
    }
    if (paso.tipo === 'tarea') return { accion: 'tarea', paso, indice: i, siguienteIndice: i + 1 };
    if (paso.tipo === 'bono') return { accion: 'bono', paso, indice: i, siguienteIndice: i + 1 };
    i += 1;
  }
  return { accion: 'terminar', paso: null, motivo: 'Completó todos los pasos.', estadoFinal: 'completada', indice: i, siguienteIndice: i };
}

/**
 * Si varios seguimientos quieren escribir al mismo cliente el mismo día, sale el de mayor prioridad
 * (a igualdad, servicio antes que promociones y la inscripción más antigua); el resto pasa al día
 * siguiente. Con `mensajeria.maxAutomaticosPorDia` > 1 salen varios (`elegidos`).
 * @template {{inscripcion:any, prioridad:number, proposito:string}} C
 * @param {C[]} candidatos @param {Record<string, any>} ajustes
 * @returns {{elegido: C|null, aplazados: C[], elegidos: C[]}}
 */
export function resolverConcurrencia(candidatos, ajustes) {
  const orden = [...(candidatos || [])].sort((a, b) =>
    (b.prioridad ?? 0) - (a.prioridad ?? 0)
    || (a.proposito === 'servicio' ? 0 : 1) - (b.proposito === 'servicio' ? 0 : 1)
    || String(a.inscripcion?.iniciadaEn ?? '').localeCompare(String(b.inscripcion?.iniciadaEn ?? ''))
    || String(a.inscripcion?.id ?? '').localeCompare(String(b.inscripcion?.id ?? '')));
  const max = Math.max(1, ajustes['mensajeria.maxAutomaticosPorDia'] ?? 1);
  const elegidos = orden.slice(0, max);
  return { elegido: elegidos[0] ?? null, aplazados: orden.slice(max), elegidos };
}

/**
 * Efecto de una respuesta del cliente sobre su inscripción: pausa (y el servidor crea la tarea
 * «Tomar conversación»). Una inscripción que no estaba activa no cambia.
 * @param {{estado:string, pausadaPor?:string|null}} inscripcion
 */
export function efectoRespuesta(inscripcion) {
  if (inscripcion?.estado !== 'activa') return { estado: inscripcion?.estado, pausadaPor: inscripcion?.pausadaPor ?? null };
  return { estado: 'pausada', pausadaPor: 'respuesta' };
}
