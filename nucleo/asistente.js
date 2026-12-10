// @ts-check
/**
 * Asistente determinista: simula las ayudas de inteligencia artificial con reglas, sin llamadas
 * externas. Solo sugiere: nada se envía sin que una persona lo confirme, y nunca inventa cifras ni
 * datos que no estén en la entrada.
 *
 * - clasificarIntencion: palabras clave por intención, con prioridad baja > problema > servicio >
 *   compra > pregunta.
 * - resumirConversacion: una frase con lo que dijo el cliente.
 * - sugerirRespuesta: texto libre si la ventana está abierta; si no, una plantilla aprobada.
 * - respuestaFrecuente: horarios, ubicación y domicilios con los datos de la tienda que se pasen.
 * - siguienteMejorAccion: la de mayor puntaje entre las acciones posibles (ver `segmentos.proximaAccion`).
 * - redactarRecomendaciones: borrador de las recomendaciones del reporte de visita con lo que registró
 *   el técnico (medidas fuera de rango, observaciones y frecuencia); no inventa cifras.
 * - redactarResumen: frases del resumen semanal a partir de cifras ya calculadas por los tableros.
 * - interpretarPregunta: qué cifra y qué periodo pide una pregunta a los datos (catálogo cerrado); el
 *   cálculo lo hace el servidor con el núcleo de indicadores.
 * - redactarRelevo: puntos propuestos para la nota de relevo con lo que queda abierto en el turno.
 *
 * Dueño: PV-06.
 */
import { normalizarTexto, nombreDePila } from './texto.js';
import { pluralizar, formatoPesos, formatoPorcentaje, formatoNumero, formatoFecha, formatoHora } from './formato.js';
import { diaCivil, sumarDias, inicioDeSemana, finDeMes } from './tiempo.js';
import { variacion, ORIGENES_VENTA } from './indicadores.js';

/** @typedef {'pregunta'|'problema'|'compra'|'servicio'|'baja'|'otro'} Intencion */

/** Palabras y expresiones por intención (sin tildes). El orden de la lista es la prioridad. */
const REGLAS = /** @type {[Intencion, string[]][]} */ ([
  ['baja', ['de baja', 'stop', 'no me escriban', 'no quiero recibir', 'dejen de escribir', 'no me manden', 'no mas mensajes', 'no mas promociones', 'no recibir promociones']],
  ['problema', ['turbia', 'turbio', 'murio', 'murieron', 'muerto', 'muertos', 'enfermo', 'enferma', 'manchas', 'hongo', 'hongos', 'no funciona', 'no sirve', 'se dano', 'danado', 'dano', 'ruido', 'mal olor', 'huele', 'agua verde', 'espuma', 'no come', 'flota', 'boqueando', 'puntos blancos', 'problema', 'urgente', 'reclamo', 'queja']],
  ['servicio', ['mantenimiento', 'cita', 'agendar', 'agenda', 'visita', 'tecnico', 'limpieza', 'reprogramar', 'cambiar la cita', 'cancelar la cita', 'instalacion', 'instalar', 'domicilio para limpiar']],
  ['compra', ['precio', 'cuanto cuesta', 'cuanto vale', 'cuanto sale', 'valor', 'comprar', 'quiero', 'tienen', 'hay disponible', 'disponible', 'pedido', 'apartar', 'separar', 'lo quiero', 'cotizacion', 'promocion', 'descuento', 'bono']],
  ['pregunta', ['?', 'como', 'cada cuanto', 'cuando', 'donde', 'horario', 'abren', 'cierran', 'direccion', 'ubicacion', 'que debo', 'se puede', 'puedo']],
]);

/**
 * @param {string} t texto normalizado @param {string} clave
 */
function contiene(t, clave) {
  if (clave === '?') return t.includes('?');
  return new RegExp(`(^|[^a-z0-9])${clave.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(t);
}

/** Mensajes que, solos, son una baja. */
const BAJA_EXACTA = ['baja', 'stop', 'parar', 'no mas'];

/**
 * Clasifica la intención de un mensaje entrante.
 * @param {string} texto
 * @returns {{intencion: Intencion, confianza: number}}
 */
export function clasificarIntencion(texto) {
  const t = normalizarTexto(texto);
  if (!t) return { intencion: 'otro', confianza: 0.3 };
  if (BAJA_EXACTA.includes(t.replace(/[^a-z0-9 ]/g, '').trim())) return { intencion: 'baja', confianza: 0.95 };
  for (const [intencion, claves] of REGLAS) {
    const aciertos = claves.filter((c) => contiene(t, c)).length;
    if (aciertos) return { intencion, confianza: Math.min(0.95, Math.round((0.55 + 0.15 * aciertos) * 100) / 100) };
  }
  return { intencion: 'otro', confianza: 0.3 };
}

const DESCRIPCION = {
  pregunta: 'hace una pregunta',
  problema: 'reporta un problema',
  compra: 'muestra interés de compra',
  servicio: 'pide un servicio',
  baja: 'pide no recibir más mensajes',
  otro: 'escribió',
};

/** Recorta una cita a `max` caracteres sin cortar palabras. @param {string} texto @param {number} max */
function recortar(texto, max) {
  const limpio = String(texto).replace(/\s+/g, ' ').trim();
  if (limpio.length <= max) return limpio;
  const corte = limpio.slice(0, max);
  return `${corte.slice(0, Math.max(corte.lastIndexOf(' '), max - 15)).trim()}…`;
}

/**
 * Resume en una frase lo que dijo el cliente, sin añadir datos que no estén en los mensajes.
 * @param {{direccion:string, cuerpo:string, creadoEn?:string}[]} mensajes
 */
export function resumirConversacion(mensajes) {
  const entrantes = (mensajes || []).filter((m) => m.direccion === 'entrante' && m.cuerpo && String(m.cuerpo).trim());
  if (!entrantes.length) return 'El cliente todavía no ha escrito.';
  const ultimo = entrantes[entrantes.length - 1];
  const { intencion } = clasificarIntencion(entrantes.map((m) => m.cuerpo).join(' \n '));
  const cuantos = entrantes.length === 1 ? 'un mensaje' : `${entrantes.length} mensajes`;
  return `El cliente ${DESCRIPCION[intencion]} en ${cuantos}; el último dice: «${recortar(ultimo.cuerpo, 90)}».`;
}

/** Respuestas base dentro de la ventana, por intención. `{nombre}` se sustituye. */
const BASES = {
  problema: 'Hola {nombre}, lamentamos lo que pasa con tu acuario. ¿Nos envías una foto y nos cuentas desde cuándo lo notas? Así te decimos qué hacer.',
  servicio: 'Hola {nombre}, con gusto te ayudamos con el servicio. ¿Qué día y franja te sirven? Te confirmamos el cupo por aquí.',
  compra: 'Hola {nombre}, gracias por escribirnos. Te confirmamos disponibilidad y precio en un momento.',
  pregunta: 'Hola {nombre}, gracias por tu pregunta. Te respondemos en un momento.',
  baja: 'Hola {nombre}, listo: no te enviaremos más promociones. Los avisos de tus citas los seguirás recibiendo.',
  otro: 'Hola {nombre}, gracias por escribirnos. ¿En qué te podemos ayudar?',
};

/**
 * Sugiere una respuesta. Con la ventana abierta, texto libre editable; cerrada, la mejor plantilla
 * aprobada de servicio (utilidad) o, si no hay, ninguna.
 * @param {{intencion?: Intencion|null, cliente?: any, ventanaAbierta: boolean, plantillas?: any[]}} p
 * @returns {{texto?: string, plantillaId?: string, base: string}}
 */
export function sugerirRespuesta({ intencion, cliente, ventanaAbierta, plantillas = [] }) {
  const tipo = /** @type {Intencion} */ (intencion && intencion in BASES ? intencion : 'otro');
  if (ventanaAbierta) {
    const nombre = nombreDePila(cliente?.nombre ?? '');
    const texto = BASES[tipo].replace(nombre ? '{nombre}' : ' {nombre}', nombre);
    return { texto, base: `Sugerencia para un mensaje que ${DESCRIPCION[tipo]}; revísala antes de enviar.` };
  }
  const aprobadas = plantillas.filter((p) => p.estadoAprobacion === 'aprobada');
  const elegida = aprobadas.find((p) => p.proposito === 'servicio' && p.categoria === 'utilidad') ?? aprobadas.find((p) => p.proposito === 'servicio');
  if (elegida) return { plantillaId: elegida.id, base: 'La ventana de 24 horas está cerrada: solo se puede responder con una plantilla aprobada.' };
  return { base: 'La ventana de 24 horas está cerrada y no hay una plantilla de servicio aprobada.' };
}

/**
 * Respuesta automática a una pregunta frecuente (horarios, ubicación, domicilios) o null.
 * El segundo parámetro, opcional, trae los ajustes (`tienda.nombre`, `tienda.ciudad`,
 * `horarios.turnos`) para no inventar datos.
 * @param {string} texto @param {Record<string, any>} [ajustes]
 * @returns {string|null}
 */
export function respuestaFrecuente(texto, ajustes = {}) {
  const t = normalizarTexto(texto);
  if (!t) return null;
  const tienda = ajustes['tienda.nombre'] ?? 'la tienda';
  const ciudad = ajustes['tienda.ciudad'] ?? 'la ciudad';
  const turnos = ajustes['horarios.turnos'];
  if (/(domicilio|domicilios|envian|envio|llevan|a casa)/.test(t)) {
    return `Sí hacemos domicilios en ${ciudad}. Dinos tu barrio y te confirmamos si está en nuestra zona.`;
  }
  if (/(horario|a que hora|abren|cierran|atienden|hora de atencion)/.test(t)) {
    if (turnos?.manana?.inicio && turnos?.tarde?.fin) return `En ${tienda} atendemos por este medio de ${turnos.manana.inicio} a ${turnos.tarde.fin}.`;
    return null;
  }
  if (/(direccion|donde (estan|quedan|queda)|ubicacion|ubicados|como llego)/.test(t)) {
    return `Estamos en ${ciudad}. Una persona del equipo te comparte la ubicación exacta por aquí.`;
  }
  return null;
}

/**
 * Siguiente mejor acción entre varias candidatas con puntaje (la de mayor puntaje; a igualdad, la
 * primera). Sirve para ordenar sugerencias de varias fuentes.
 * @template {{puntaje:number}} A
 * @param {A[]} candidatas @returns {A|null}
 */
export function siguienteMejorAccion(candidatas) {
  let mejor = null;
  for (const c of candidatas || []) if (!mejor || c.puntaje > mejor.puntaje) mejor = c;
  return mejor;
}

// ── Recomendaciones del reporte de visita ───────────────────────────────────

/** «Cada 2 semanas», «Cada mes», «Cada 45 días». @param {number} dias */
function textoFrecuencia(dias) {
  if (dias % 7 === 0 && dias <= 56) return dias === 7 ? 'Cada semana' : `Cada ${dias / 7} semanas`;
  if (dias === 30) return 'Cada mes';
  if (dias % 30 === 0) return `Cada ${dias / 30} meses`;
  return `Cada ${pluralizar(dias, 'día')}`;
}

/**
 * Ayuda de redacción de las recomendaciones del reporte: arma un borrador con lo que el técnico
 * registró. Solo nombra las medidas fuera de su rango (`rangos`, de `reportes.rangosParametros`), las
 * observaciones marcadas y la frecuencia recomendada; nunca inventa cifras. Es una sugerencia que la
 * persona acepta o edita.
 * @param {{parametros?: Record<string, any>, rangos?: Record<string, {min:number, max:number}>, checklist?: {item:string, ok:boolean}[],
 *   frecuencia?: number|null, acuario?: {nombre?:string}|null}} d
 * @returns {string}
 */
export function redactarRecomendaciones({ parametros = {}, rangos = {}, checklist = [], frecuencia = null, acuario = null } = {}) {
  /** @type {string[]} */
  const frases = [];
  const valor = (/** @type {string} */ c) => {
    const v = parametros?.[c];
    return v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null;
  };
  const alto = (/** @type {string} */ c) => { const v = valor(c); return v != null && rangos?.[c] != null && v > rangos[c].max; };
  const bajo = (/** @type {string} */ c) => { const v = valor(c); return v != null && rangos?.[c] != null && v < rangos[c].min; };
  if (alto('amonio') || alto('nitritos')) frases.push('Encontramos amoníaco o nitritos por encima de lo recomendado: reduce la comida a una vez al día durante una semana y agrega bacterias activadoras después del cambio de agua.');
  if (alto('nitratos')) frases.push('Los nitratos están altos: haz un cambio parcial de agua del 20 % cada semana hasta la próxima visita.');
  if (alto('ph') || bajo('ph')) frases.push('El pH está fuera del rango ideal: evita cambios bruscos y usa acondicionador en cada cambio de agua.');
  if (alto('temperatura') || bajo('temperatura')) frases.push('La temperatura no está en el rango de tus peces: revisa el calentador y la ubicación del acuario lejos del sol directo.');
  const obs = (checklist || []).filter((c) => c && c.ok === false).map((c) => String(c.item).toLowerCase());
  if (obs.includes('filtración')) frases.push('Revisa que el filtro mantenga buen caudal y no laves el material filtrante con agua de la llave.');
  if (obs.includes('alimentación')) frases.push('Da solo la comida que se coman en dos minutos.');
  if (obs.includes('salud de los peces')) frases.push('Observa a los peces los próximos días; si notas manchas o poca actividad, escríbenos por WhatsApp.');
  if (obs.includes('limpieza y decoración')) frases.push('Mantén la luz encendida máximo 8 horas para controlar las algas.');
  if (!frases.length) frases.push(`${acuario?.nombre ? `${acuario.nombre} quedó` : 'El acuario quedó'} en buen estado. Sigue con la rutina de alimentación y haz un cambio parcial de agua cada dos semanas.`);
  if (frecuencia) frases.push(`Te recomendamos el próximo mantenimiento ${textoFrecuencia(frecuencia).toLowerCase()}.`);
  return frases.join(' ');
}

// ─────────────────────────────────────────────────────────────────────────────
// Resumen semanal (redacción a partir de cifras ya calculadas)
// ─────────────────────────────────────────────────────────────────────────────

/** «12 % más que» / «8 % menos que» / «prácticamente lo mismo que». @param {number} actual @param {number} anterior */
function cambio(actual, anterior) {
  const v = variacion(actual, anterior);
  if (v.relativa == null) return null;
  if (Math.abs(v.relativa) < 0.005) return 'prácticamente lo mismo que';
  return `${formatoPorcentaje(Math.abs(v.relativa))} ${v.relativa > 0 ? 'más' : 'menos'} que`;
}

/**
 * Redacta el resumen del lunes: 5 a 7 frases, cada una con su enlace a la lista que la respalda.
 * No calcula: recibe las cifras de los tableros (`cifrasSemana` del servidor).
 * @param {any} c @param {{titulo:string, enlace:string}[]} [alertas]
 * @returns {{frase:string, enlace:string|null}[]}
 */
export function redactarResumen(c, alertas = []) {
  /** @type {{frase:string, enlace:string|null}[]} */
  const frases = [];
  const comp = cambio(c.ventas.valor, c.ventas.anterior);
  frases.push({
    frase: `Del ${formatoFecha(c.periodo.desde, 'larga')} al ${formatoFecha(c.periodo.hasta, 'larga')} vendiste ${formatoPesos(c.ventas.valor)} en ${pluralizar(c.ventas.facturas, 'factura', 'facturas')}${comp ? `, ${comp} la semana anterior (${formatoPesos(c.ventas.anterior)})` : ''}.`,
    enlace: c.ventas.enlace,
  });
  if (c.asociadas.valor > 0) {
    const [origen] = Object.entries(c.asociadas.porOrigen).sort((a, b) => Number(b[1]) - Number(a[1]));
    frases.push({
      frase: `${formatoPesos(c.asociadas.valor)} de esas ventas (${formatoPorcentaje(c.asociadas.porcentaje)} de lo vendido a clientes identificados) llegaron después de un mensaje o con un bono${origen ? `; la mayor parte, por ${/** @type {any} */ (ORIGENES_VENTA)[origen[0]]?.toLowerCase() ?? origen[0]}` : ''}. Son ventas asociadas: algunas habrían llegado igual.`,
      enlace: c.asociadas.enlace,
    });
  } else {
    frases.push({ frase: 'Esta semana ninguna venta quedó asociada a un mensaje de postventa ni a un bono.', enlace: c.asociadas.enlace });
  }
  frases.push({
    frase: c.nuevos.valor
      ? `Llegaron ${pluralizar(c.nuevos.valor, 'cliente nuevo', 'clientes nuevos')}${c.nuevos.conKit ? `; ${formatoNumero(c.nuevos.conKit)} con kit, que ya están en su acompañamiento` : ''}.`
      : 'No llegaron clientes nuevos identificados esta semana.',
    enlace: c.nuevos.enlace,
  });
  frases.push({
    frase: `El equipo técnico hizo ${pluralizar(c.servicios.valor, 'visita', 'visitas')}, con la agenda ocupada al ${formatoPorcentaje(c.servicios.ocupacion)}.`,
    enlace: c.servicios.enlace,
  });
  const dRiesgo = c.riesgo.valor - c.riesgo.anterior;
  frases.push({
    frase: `Hoy hay ${pluralizar(c.riesgo.valor, 'cliente', 'clientes')} en riesgo${dRiesgo ? ` (${formatoNumero(Math.abs(dRiesgo))} ${dRiesgo > 0 ? 'más' : 'menos'} que al cierre de la semana)` : ''}: compraban seguido y llevan tiempo sin volver.`,
    enlace: c.riesgo.enlace,
  });
  frases.push({ frase: `Se entregó el ${formatoPorcentaje(c.entrega.valor)} de los mensajes que salieron.`, enlace: c.entrega.enlace });
  if (alertas[0]) frases.push({ frase: `Lo más urgente: ${alertas[0].titulo.charAt(0).toLowerCase()}${alertas[0].titulo.slice(1)}.`, enlace: alertas[0].enlace });
  return frases;
}

// ─────────────────────────────────────────────────────────────────────────────
// Preguntas a los datos: catálogo cerrado
// ─────────────────────────────────────────────────────────────────────────────

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/**
 * Cifras que el asistente sabe responder. `claves`: frases (sin tildes) que la identifican; el orden
 * decide cuál gana si varias coinciden («satisfechos con las visitas» es satisfacción, no visitas). El
 * cálculo de cada `id` vive en el servidor.
 */
export const METRICAS_PREGUNTA = Object.freeze([
  { id: 'ticket', nombre: 'Ticket promedio', claves: ['ticket', 'compra promedio', 'gasto promedio', 'promedio por factura'], ejemplo: '¿Cuál es el ticket promedio este mes?' },
  { id: 'mostrador', nombre: 'Ventas sin cliente identificado', claves: ['mostrador', 'consumidor final', 'sin identificar', 'anonim'], ejemplo: '¿Qué parte de las ventas es de mostrador?' },
  { id: 'asociadas', nombre: 'Ventas asociadas a la postventa', claves: ['postventa', 'asociad', 'seguimientos vend', 'mensajes vend', 'gracias a los mensajes', 'ofertas vend', 'retorno'], ejemplo: '¿Cuánto vendió la postventa el mes pasado?' },
  { id: 'facturas', nombre: 'Facturas', claves: ['cuantas facturas', 'numero de facturas', 'cantidad de facturas', 'cuantas ventas'], ejemplo: '¿Cuántas facturas hicimos esta semana?' },
  { id: 'ventas', nombre: 'Ventas netas', claves: ['venta', 'vendi', 'vendimos', 'factur', 'ingreso', 'cuanta plata', 'cuanto dinero', 'cuanto hicimos'], ejemplo: '¿Cuánto vendimos el mes pasado?' },
  { id: 'nuevos', nombre: 'Clientes nuevos', claves: ['clientes nuevos', 'nuevos clientes', 'cliente nuevo', 'llegaron', 'primera compra'], ejemplo: '¿Cuántos clientes nuevos llegaron este mes?' },
  { id: 'activos', nombre: 'Clientes activos', claves: ['clientes activos', 'activos', 'cuantos clientes tenemos', 'cuantos clientes hay'], ejemplo: '¿Cuántos clientes activos tenemos?' },
  { id: 'recompra', nombre: 'Recompra a 90 días', claves: ['recompra', 'volvieron', 'vuelven a comprar', 'regresan', 'repiten compra', 'fidelidad'], ejemplo: '¿Qué tanto vuelven a comprar los clientes?' },
  { id: 'riesgo', nombre: 'Clientes en riesgo', claves: ['en riesgo', 'riesgo', 'dejaron de venir', 'dejaron de comprar', 'perdiendo', 'se fueron'], ejemplo: '¿Cuántos clientes están en riesgo?' },
  { id: 'satisfaccion', nombre: 'Satisfacción con las visitas', claves: ['satisfaccion', 'satisfechos', 'encuesta', 'calificaron', 'contentos'], ejemplo: '¿Qué tan satisfechos quedan con las visitas?' },
  { id: 'servicios', nombre: 'Visitas realizadas', claves: ['mantenimiento', 'visitas', 'servicios realizados', 'servicios hicimos', 'cuantos servicios', 'tecnicos hicieron'], ejemplo: '¿Cuántos mantenimientos hicimos el mes pasado?' },
  { id: 'ocupacion', nombre: 'Ocupación de la agenda', claves: ['ocupacion', 'agenda llena', 'que tan llena', 'capacidad'], ejemplo: '¿Qué tan llena está la agenda esta semana?' },
  { id: 'entrega', nombre: 'Mensajes entregados', claves: ['entreg', 'llegan los mensajes', 'fallan los mensajes', 'mensajes fallidos', 'whatsapp funciona'], ejemplo: '¿Se están entregando los mensajes?' },
  { id: 'mensajes', nombre: 'Mensajes enviados', claves: ['mensajes enviados', 'cuantos mensajes', 'mensajes salieron', 'enviamos'], ejemplo: '¿Cuántos mensajes enviamos esta semana?' },
  { id: 'bonos', nombre: 'Bonos canjeados', claves: ['bono', 'canje', 'canjearon', 'cupon'], ejemplo: '¿Cuántos bonos se canjearon este mes?' },
  { id: 'cumpleanos', nombre: 'Cumpleaños del mes', claves: ['cumple', 'cumpleanos'], ejemplo: '¿Quiénes cumplen años este mes?' },
]);

/** Temas que el producto no puede responder con honestidad. */
const NO_CALCULABLE = [
  { claves: ['margen', 'ganancia', 'utilidad neta', 'rentab', 'costo de venta'], texto: 'No tengo los costos de compra de los productos, así que no puedo calcular margen, ganancia ni rentabilidad. Si el sistema contable exporta el costo por referencia, se podrá.' },
  { claves: ['inventario', 'existencias', 'stock', 'rotacion'], texto: 'El sistema no recibe el inventario: no puedo decir existencias ni rotación.' },
  { claves: ['pronostic', 'proximo mes vamos', 'cuanto vamos a vender', 'prediccion'], texto: 'No hago pronósticos de ventas: con 17 meses de historia no serían confiables.' },
];

export const SUGERENCIAS = ['¿Cuánto vendimos el mes pasado?', '¿Cuánto vendió la postventa este mes?', '¿Cuántos clientes nuevos llegaron este mes?', '¿Cuántos clientes están en riesgo?', '¿Qué tanto vuelven a comprar los clientes?', '¿Cuántos mantenimientos hicimos el mes pasado?', '¿Se están entregando los mensajes?', '¿Cuántos bonos se canjearon este mes?', '¿Qué parte de las ventas es de mostrador?'];

/**
 * Periodo mencionado en la pregunta (o «este mes»). `periodo` es un id de periodo o `{desde, hasta}`.
 * @param {string} t texto normalizado @param {string} ahora
 * @returns {{periodo: string|{desde:string, hasta:string}, nombre: string}}
 */
export function periodoDePregunta(t, ahora) {
  const hoy = diaCivil(ahora);
  if (/\bhoy\b/.test(t)) return { periodo: { desde: hoy, hasta: hoy }, nombre: 'hoy' };
  if (/\bayer\b/.test(t)) return { periodo: { desde: sumarDias(hoy, -1), hasta: sumarDias(hoy, -1) }, nombre: 'ayer' };
  if (/semana (pasada|anterior)/.test(t)) { const l = sumarDias(inicioDeSemana(hoy), -7); return { periodo: { desde: l, hasta: sumarDias(l, 6) }, nombre: 'la semana pasada' }; }
  if (/(esta )?semana/.test(t)) return { periodo: 'semana', nombre: 'esta semana' };
  if (/mes (pasado|anterior)/.test(t)) return { periodo: 'mes-pasado', nombre: 'el mes pasado' };
  if (/(30|treinta) dias/.test(t)) return { periodo: '30d', nombre: 'los últimos 30 días' };
  if (/(90|noventa) dias|tres meses|trimestre/.test(t)) return { periodo: '90d', nombre: 'los últimos 90 días' };
  if (/(12|doce) meses|ultimo ano|este ano|\bano\b|anual/.test(t)) return { periodo: '12m', nombre: 'los últimos 12 meses' };
  for (let i = 0; i < 12; i++) {
    if (new RegExp(`\\b${MESES[i]}\\b`).test(t)) {
      const mm = String(i + 1).padStart(2, '0');
      let anio = Number(hoy.slice(0, 4));
      if (`${anio}-${mm}` > hoy.slice(0, 7)) anio -= 1;
      const desde = `${anio}-${mm}-01`;
      return { periodo: { desde, hasta: finDeMes(desde) }, nombre: `${MESES[i]} de ${anio}` };
    }
  }
  return { periodo: 'mes', nombre: 'este mes' };
}

/**
 * Interpreta una pregunta a los datos. Devuelve la cifra pedida y el periodo, o por qué no responde
 * (con sugerencias). No calcula nada.
 * @param {string} texto @param {string} ahora
 * @returns {{sinRespuesta: true, mensaje: string, sugerencias: string[]} | {metrica: {id:string, nombre:string}, periodo: any, nombrePeriodo: string}}
 */
export function interpretarPregunta(texto, ahora) {
  const t = normalizarTexto(texto ?? '').replace(/[¿?¡!.,;:]/g, ' ').replace(/\s+/g, ' ').trim();
  if (t.length < 3) return { sinRespuesta: true, mensaje: 'Escribe una pregunta sobre ventas, clientes, mensajes o servicios.', sugerencias: SUGERENCIAS.slice(0, 4) };
  for (const n of NO_CALCULABLE) if (n.claves.some((c) => t.includes(c))) return { sinRespuesta: true, mensaje: n.texto, sugerencias: SUGERENCIAS.slice(0, 3) };
  const metrica = METRICAS_PREGUNTA.find((m) => m.claves.some((c) => t.includes(c)));
  if (!metrica) {
    const palabras = t.split(' ').filter((w) => w.length > 3);
    const cercanas = METRICAS_PREGUNTA.map((m) => ({ m, puntos: palabras.filter((w) => normalizarTexto(`${m.nombre} ${m.ejemplo}`).includes(w)).length }))
      .filter((x) => x.puntos).sort((a, b) => b.puntos - a.puntos).slice(0, 3).map((x) => x.m.ejemplo);
    return { sinRespuesta: true, mensaje: 'Todavía no sé responder eso. Respondo preguntas sobre un grupo cerrado de cifras del negocio; prueba con una de estas:', sugerencias: cercanas.length ? cercanas : SUGERENCIAS.slice(0, 4) };
  }
  const p = periodoDePregunta(t, ahora);
  return { metrica: { id: metrica.id, nombre: metrica.nombre }, periodo: p.periodo, nombrePeriodo: p.nombre };
}

// ─────────────────────────────────────────────────────────────────────────────
// Nota de relevo
// ─────────────────────────────────────────────────────────────────────────────

const SOBRE = { servicio: 'un servicio', compra: 'una compra', problema: 'un problema con su acuario' };

/**
 * Puntos propuestos para la nota de relevo (máximo 6), con lo que queda abierto. Solo usa lo que recibe.
 * @param {{hoy: string,
 *   porResponder?: {id:string, nombre:string, intencion:string|null, ventana:{abierta:boolean, hasta:string, minutosRestantes:number}}[],
 *   tareas?: {id:string, titulo:string, vencida?:boolean, venceHoy?:boolean, prioridad?:string}[],
 *   visitasSiguiente?: {dia:string, total:number, sinConfirmar:number}|null}} entrada
 * @returns {{texto:string, estado:'urgente'|'abierto'|'esperando-cliente', referencia:{coleccion:string, id:string}|null}[]}
 */
export function redactarRelevo({ hoy, porResponder = [], tareas = [], visitasSiguiente = null }) {
  /** @type {{texto:string, estado:'urgente'|'abierto'|'esperando-cliente', referencia:{coleccion:string, id:string}|null}[]} */
  const puntos = [];
  for (const c of porResponder.filter((x) => x.ventana.abierta).slice(0, 3)) {
    const sobre = /** @type {any} */ (SOBRE)[c.intencion ?? ''] ?? 'su consulta';
    puntos.push({
      texto: `${nombreDePila(c.nombre)} espera respuesta sobre ${sobre}; la ventana de WhatsApp cierra ${diaCivil(c.ventana.hasta) === hoy ? 'hoy' : 'mañana'} a las ${formatoHora(c.ventana.hasta).replace(/\.$/, '')}.`,
      estado: c.ventana.minutosRestantes < 180 ? 'urgente' : 'abierto',
      referencia: { coleccion: 'conversaciones', id: c.id },
    });
  }
  // Una tarea de responder a alguien que ya aparece arriba no se repite: es el mismo pendiente.
  const nombrados = porResponder.filter((x) => x.ventana.abierta).slice(0, 3);
  const yaNombrada = (/** @type {any} */ t) => nombrados.some((c) => (t.conversacionId && t.conversacionId === c.id)
    || ((t.clienteId ?? t.cliente?.id) && (t.clienteId ?? t.cliente?.id) === (c.clienteId ?? c.cliente?.id))
    || (c.nombre && String(t.titulo ?? '').includes(c.nombre)));
  for (const t of tareas.filter((x) => (x.vencida || x.prioridad === 'alta' || x.venceHoy) && !yaNombrada(x)).slice(0, 3)) {
    puntos.push({ texto: `Queda pendiente: ${t.titulo.replace(/\.$/, '')}${t.vencida ? ' (vencida)' : ''}.`, estado: t.prioridad === 'alta' || t.vencida ? 'urgente' : 'abierto', referencia: { coleccion: 'tareas', id: t.id } });
  }
  if (visitasSiguiente?.total) {
    const { dia, total, sinConfirmar } = visitasSiguiente;
    puntos.push({
      texto: `${dia === sumarDias(hoy, 1) ? 'Mañana' : `El ${formatoFecha(dia, 'dia')}`} hay ${pluralizar(total, 'visita', 'visitas')}${sinConfirmar ? `; ${sinConfirmar === 1 ? 'una sigue' : `${sinConfirmar} siguen`} sin confirmar` : ', todas confirmadas'}.`,
      estado: sinConfirmar ? 'esperando-cliente' : 'abierto',
      referencia: null,
    });
  }
  return puntos.slice(0, 6);
}
