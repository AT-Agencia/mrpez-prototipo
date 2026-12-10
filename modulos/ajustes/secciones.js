// @ts-check
/**
 * Ajustes (PV-20): navegación secundaria, reparto de las reglas por página y presentación de valores.
 * Sin Preact: se prueba en Node (cada regla del contrato aparece en una página).
 */
import { POR_CLAVE } from '../../contratos/ajustes.js';
import { formatoHora, formatoNumero, formatoPesos } from '../../nucleo/formato.js';

/**
 * Navegación secundaria. `permiso` coincide con el de la ruta en `app/rutas.js`.
 * @type {{titulo:string, elementos:{id:string, etiqueta:string, camino:string, permiso:string, icono:string}[]}[]}
 */
export const NAVEGACION = [
  {
    titulo: 'Negocio',
    elementos: [
      { id: 'tienda', etiqueta: 'Tienda', camino: '/ajustes/tienda', permiso: 'ajustes.editar', icono: 'store' },
      { id: 'equipo', etiqueta: 'Equipo', camino: '/ajustes/equipo', permiso: 'usuarios.gestionar', icono: 'users' },
      { id: 'permisos', etiqueta: 'Permisos por rol', camino: '/ajustes/permisos', permiso: 'usuarios.gestionar', icono: 'shield-check' },
    ],
  },
  {
    titulo: 'Reglas',
    elementos: [
      { id: 'mensajes', etiqueta: 'Reglas de mensajes', camino: '/ajustes/reglas', permiso: 'ajustes.editar', icono: 'message-square-text' },
      { id: 'seguimiento', etiqueta: 'Seguimiento y cumpleaños', camino: '/ajustes/reglas?grupo=seguimiento', permiso: 'ajustes.editar', icono: 'cake' },
      { id: 'servicios', etiqueta: 'Servicios y agenda', camino: '/ajustes/horarios', permiso: 'ajustes.horarios', icono: 'calendar-clock' },
      { id: 'avanzadas', etiqueta: 'Ventas, ofertas y alertas', camino: '/ajustes/reglas?grupo=avanzadas', permiso: 'ajustes.editar', icono: 'sliders-horizontal' },
    ],
  },
  {
    titulo: 'Datos',
    elementos: [
      { id: 'cobertura', etiqueta: 'Cobertura', camino: '/ajustes/cobertura', permiso: 'ajustes.horarios', icono: 'map-pin' },
      { id: 'catalogo', etiqueta: 'Catálogo de productos', camino: '/ajustes/catalogo', permiso: 'ajustes.editar', icono: 'package' },
      { id: 'plantillas', etiqueta: 'Plantillas de WhatsApp', camino: '/ajustes/plantillas', permiso: 'plantillas.ver', icono: 'message-circle' },
      { id: 'actividad', etiqueta: 'Registro de actividad', camino: '/ajustes/actividad', permiso: 'auditoria.ver', icono: 'history' },
    ],
  },
];

/**
 * Páginas de reglas: título, entrada y tarjetas con sus claves (en orden de lectura).
 * @type {Record<string, {titulo:string, descripcion:string, tarjetas:{titulo:string, descripcion?:string, claves:string[]}[]}>}
 */
export const PAGINAS_REGLAS = {
  tienda: {
    titulo: 'Tienda',
    descripcion: 'Datos con los que la tienda aparece ante sus clientes y el horario en que atiende el equipo.',
    tarjetas: [
      { titulo: 'Datos de la tienda', claves: ['tienda.nombre', 'tienda.ciudad', 'tienda.zonaHoraria'] },
      { titulo: 'Horario de atención', descripcion: 'Los turnos ordenan la nota de relevo y el reparto de pendientes.', claves: ['horarios.turnos'] },
    ],
  },
  mensajes: {
    titulo: 'Reglas de mensajes',
    descripcion: 'Cuándo y cuántos mensajes recibe cada cliente, cómo se respeta su baja y qué pasa si un envío falla.',
    tarjetas: [
      { titulo: 'Horarios de envío', claves: ['horarios.publicidad', 'horarios.servicio'] },
      { titulo: 'Topes por cliente', claves: ['mensajeria.maxAutomaticosPorDia', 'mensajeria.maxPublicidadPorMes', 'mensajeria.invitacionesSonPublicidad'] },
      { titulo: 'Ventas asociadas', claves: ['ventas.atribucionDias'] },
      { titulo: 'Autorizaciones y bajas', claves: ['consentimiento.nivelesBaja', 'consentimiento.palabrasBaja', 'consentimiento.propositos', 'consentimiento.baseHistorica'] },
      { titulo: 'Respuestas y reintentos', claves: ['mensajeria.respuestaPausaSeguimiento', 'mensajeria.reintentoSinRespuestaDias', 'whatsapp.reintentosMin', 'whatsapp.reintentoLimiteUsuarioHoras'] },
      { titulo: 'WhatsApp', claves: ['whatsapp.modoCanal', 'whatsapp.ventanaHoras', 'whatsapp.limiteDiario', 'whatsapp.tarifas', 'whatsapp.copiaChatInterno'] },
    ],
  },
  seguimiento: {
    titulo: 'Seguimiento y cumpleaños',
    descripcion: 'Cómo arranca el acompañamiento después de una compra y cómo se felicita a cada cliente.',
    tarjetas: [
      { titulo: 'Acompañamiento de compra', claves: ['seguimientos.inicioAcompanamiento', 'seguimientos.calendarioPeceraBettera', 'seguimientos.calendarioAcuario', 'seguimientos.unaInscripcionPorFamilia', 'seguimientos.ventaAntiguaDias', 'seguimientos.invitacionesSonPasos'] },
      { titulo: 'Cumpleaños', claves: ['cumpleanos.horaEnvio', 'cumpleanos.diaNoHabil', 'cumpleanos.bonoPorcentaje', 'cumpleanos.vigencia', 'cumpleanos.recordatorioAntesDeVencer', 'cumpleanos.29defebrero', 'cumpleanos.horaLectura'] },
    ],
  },
  servicios: {
    titulo: 'Servicios y agenda',
    descripcion: 'Duración de las visitas, traslados, reservas por enlace, mantenimiento incluido y recordatorios.',
    tarjetas: [
      { titulo: 'Duración de las visitas', claves: ['agenda.visitaMin', 'agenda.duracionPorTipo', 'agenda.ajustePorLitros'] },
      { titulo: 'Traslados', claves: ['agenda.trasladoMin', 'agenda.trasladoEntreZonasMin'] },
      { titulo: 'Reservas por enlace', claves: ['servicios.enlaceVigenciaDias', 'servicios.anticipacionMinHoras', 'servicios.cambioHastaHoras', 'servicios.verificarDireccion'] },
      { titulo: 'Mantenimiento incluido', claves: ['servicios.incluidosPorKit', 'servicios.incluidoVigenciaDias', 'servicios.descuentoAcuarioAdicional'] },
      { titulo: 'Recordatorios e invitaciones', claves: ['agenda.recordatorioDiaAnteriorHora', 'agenda.recordatorioClienteHora', 'agenda.avisoTecnicoAntesMin', 'servicios.invitacionTrasVisitaDias', 'servicios.invitacionMinDiasTrasVisita', 'servicios.segundoRecordatorioSemanas'] },
      { titulo: 'Jornada y cupos', claves: ['agenda.jornada', 'agenda.cupoCadaMin', 'agenda.capacidadHorasDia', 'agenda.sobrecargaPct', 'agenda.disponibilidadLimite', 'agenda.esperaOfertaHoras', 'agenda.inasistencia'] },
      { titulo: 'Planes y encargos', claves: ['servicios.planesFrecuenciasDias', 'servicios.planes', 'servicios.encargosCierre'] },
      { titulo: 'Reporte de visita', claves: ['reportes.items', 'reportes.plazoHoras', 'reportes.edicionHoras', 'reportes.encuesta', 'reportes.rangosParametros'] },
    ],
  },
  avanzadas: {
    titulo: 'Ventas, ofertas y alertas',
    descripcion: 'Lectura de las ventas, aprobación de ofertas, segmentos, alertas y tableros.',
    tarjetas: [
      { titulo: 'Lectura de ventas', claves: ['ventas.cortes', 'ventas.retrasoLecturaMin', 'ventas.reintento', 'ventas.alertaCorteFaltanteMin', 'ventas.tercerosGenericos', 'ventas.equivalenciasSerie', 'ventas.deshacerFusionDias', 'ventas.vinculoAutomatico', 'ventas.historicoSoloConsulta'] },
      { titulo: 'Ofertas', claves: ['ofertas.requiereAprobacion', 'ofertas.grupoControlPct'] },
      { titulo: 'Segmentos y recompra', claves: ['segmentos.inactividadDias', 'segmentos.recienLlegadosDias', 'segmentos.rfm', 'recompra.cicloPorCategoria', 'recompra.comprasParaCicloPersonal', 'recompra.respaldo', 'recompra.avisoDias', 'recompra.riesgoPctCiclo', 'recompra.ventanaReactivacionDias'] },
      { titulo: 'Alertas', claves: ['alertas.respuestaSinAtenderHoras', 'alertas.entregas', 'alertas.incluidoSinAgendarDias', 'alertas.bonosVencenDias', 'alertas.anomalia'] },
      { titulo: 'Resultados', claves: ['resultados.resumenSemanal', 'resultados.periodo', 'resultados.asistente'] },
    ],
  },
  equipo: {
    titulo: 'Equipo',
    descripcion: '',
    tarjetas: [{ titulo: 'Reparto del trabajo', claves: ['equipo.colaCompartida', 'equipo.acceso'] }],
  },
};

/** Reglas que no se muestran: describen cómo se entra en esta versión, no una regla de la tienda. */
export const REGLAS_OCULTAS = new Set(['equipo.acceso']);

export const DIAS_SEMANA = [
  { valor: 'lun', corto: 'Lun', largo: 'lunes' }, { valor: 'mar', corto: 'Mar', largo: 'martes' },
  { valor: 'mie', corto: 'Mié', largo: 'miércoles' }, { valor: 'jue', corto: 'Jue', largo: 'jueves' },
  { valor: 'vie', corto: 'Vie', largo: 'viernes' }, { valor: 'sab', corto: 'Sáb', largo: 'sábado' },
  { valor: 'dom', corto: 'Dom', largo: 'domingo' },
];

/** Etiquetas de los campos de las reglas compuestas. Las de una clave concreta mandan sobre las comunes. */
const CAMPOS_COMUNES = {
  dias: 'Días', meses: 'Meses', semanas: 'Semanas', aniversarioMes: 'Aniversario en el mes',
  hastaFinDeMes: 'Vale hasta fin de mes', ultimosDiasDelMes: 'Últimos días del mes', extenderHastaDia: 'Extender hasta el día',
  cadaMin: 'Cada', duranteMin: 'Durante', de: 'Prefijo', a: 'Equivale a', activa: 'Activa',
  proponerAntesDias: 'Proponer el cupo antes', retenerCupoHoras: 'Retener el cupo', dia: 'Día', hora: 'Hora',
  hastaLitros: 'Hasta', minutos: 'Minutos', mantenimiento: 'Mantenimiento', instalacion: 'Instalación', asesoria: 'Asesoría',
  esperaMin: 'El técnico espera', ausenciasParaConfirmar: 'Ausencias para pedir confirmación', ventanaMeses: 'En un periodo de',
  opciones: 'Respuestas', alertaSi: 'Crea tarea con', envioTrasReporteHoras: 'Se envía tras el reporte',
  manana: 'Turno de la mañana', tarde: 'Turno de la tarde', inicio: 'Desde', fin: 'Hasta',
  recenciaDias: 'Recencia', frecuencia12m: 'Compras en 12 meses', monto: 'Monto',
  alimento: 'Alimento', acondicionador: 'Acondicionador', filtrante: 'Filtrante',
  diasSinAlimento: 'Días sin comprar alimento', comprasMinimas: 'Compras mínimas de alimento',
  minimoPct: 'Entrega mínima', fallosSeguidosPlantilla: 'Fallos seguidos de una plantilla',
  desviaciones: 'Desviaciones', marketing: 'Publicidad', utilidad: 'Utilidad', servicio: 'Servicio', canal: 'Canal', activo: 'Activo',
};
/** @type {Record<string, Record<string, string>>} */
const CAMPOS_POR_CLAVE = {
  'segmentos.inactividadDias': { activo: 'Activo hasta', inactivo: 'Inactivo desde' },
  'alertas.anomalia': { semanas: 'Semanas de comparación' },
  'resultados.resumenSemanal': { activo: 'Enviar el resumen' },
  'whatsapp.copiaChatInterno': { activa: 'Enviar copia', canal: 'Canal de Zoho Cliq' },
  'ventas.reintento': { cadaMin: 'Reintentar cada', duranteMin: 'Durante' },
};
/** Unidad de un campo compuesto, por su nombre. */
const UNIDADES = {
  dias: 'días', meses: 'meses', semanas: 'semanas', ultimosDiasDelMes: 'días', cadaMin: 'min', duranteMin: 'min',
  proponerAntesDias: 'días', retenerCupoHoras: 'horas', hastaLitros: 'L', minutos: 'min', mantenimiento: 'min', instalacion: 'min',
  asesoria: 'min', esperaMin: 'min', ventanaMeses: 'meses', envioTrasReporteHoras: 'horas', recenciaDias: 'días',
  alimento: 'días', acondicionador: 'días', filtrante: 'días', diasSinAlimento: 'días', minimoPct: '%',
};
/** @type {Record<string, Record<string, string>>} */
const UNIDADES_POR_CLAVE = {
  'segmentos.inactividadDias': { activo: 'días', inactivo: 'días' },
  'alertas.anomalia': { semanas: 'semanas' },
  'whatsapp.tarifas': { marketing: 'pesos', utilidad: 'pesos', servicio: 'pesos' },
};

/** @param {string} clave @param {string} campo */
export const etiquetaCampo = (clave, campo) => CAMPOS_POR_CLAVE[clave]?.[campo] ?? CAMPOS_COMUNES[campo] ?? campo;
/** @param {string} clave @param {string} campo */
export const unidadCampo = (clave, campo) => UNIDADES_POR_CLAVE[clave]?.[campo] ?? UNIDADES[campo] ?? '';

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const diaLargo = (v) => DIAS_SEMANA.find((d) => d.valor === v)?.largo;

/** `3 días`, `1 día`, `30 min`. @param {number} n @param {string} unidad */
export function conUnidad(n, unidad) {
  if (unidad === 'pesos') return formatoPesos(n);
  if (!unidad) return formatoNumero(n);
  if (unidad === '%' || unidad.startsWith('% ')) return `${formatoNumero(n)} ${unidad}`;
  const singular = { días: 'día', minutos: 'minuto', horas: 'hora', semanas: 'semana', meses: 'mes', 'horas antes': 'hora antes', 'horas laborales': 'hora laboral' }[unidad];
  return `${formatoNumero(n)} ${n === 1 && singular ? singular : unidad}`;
}

/** Resumen de un horario semanal: «lun a vie 7:00 a. m. – 7:00 p. m.; sáb 8:00 a. m. – 3:00 p. m.; dom sin envío». @param {any} h */
export function resumirSemana(h, cerrado = 'cerrado') {
  const texto = (d) => (h?.[d]?.length ? h[d].map(([a, b]) => `${formatoHora(a)} – ${formatoHora(b)}`).join(' y ') : cerrado);
  const partes = [];
  let i = 0;
  while (i < DIAS_SEMANA.length) {
    let j = i;
    while (j + 1 < DIAS_SEMANA.length && texto(DIAS_SEMANA[j + 1].valor) === texto(DIAS_SEMANA[i].valor)) j++;
    const nombre = i === j ? DIAS_SEMANA[i].corto.toLowerCase() : `${DIAS_SEMANA[i].corto.toLowerCase()} a ${DIAS_SEMANA[j].corto.toLowerCase()}`;
    partes.push(`${nombre} ${texto(DIAS_SEMANA[i].valor)}`);
    i = j + 1;
  }
  return partes.join('; ');
}

/**
 * Texto corto de un valor de regla, para la confirmación, la vista de solo lectura y el registro.
 * @param {string} clave @param {any} valor
 */
export function resumirValor(clave, valor) {
  const def = POR_CLAVE.get(clave);
  if (!def) return resumirLibre(clave, valor);
  switch (def.tipo) {
    case 'entero': case 'porcentaje': case 'pesos':
      return typeof valor === 'number' ? conUnidad(valor, def.tipo === 'pesos' ? 'pesos' : def.unidad || (def.tipo === 'porcentaje' ? '%' : '')) : '—';
    case 'booleano': return valor ? 'Sí' : 'No';
    case 'hora': return formatoHora(valor);
    case 'texto': return String(valor ?? '—');
    case 'opcion': return def.opciones?.find((o) => o.valor === valor)?.etiqueta ?? String(valor);
    case 'lista-texto': return Array.isArray(valor) && valor.length ? valor.join(', ') : 'Ninguno';
    case 'lista-hora': return Array.isArray(valor) && valor.length ? valor.map(formatoHora).join(', ') : 'Ninguna';
    case 'lista-entero': return Array.isArray(valor) && valor.length ? `${valor.map((n) => formatoNumero(n)).join(', ')}${def.unidad ? ' ' + def.unidad : ''}` : 'Ninguno';
    case 'franja': return valor ? `${formatoHora(valor.inicio)} – ${formatoHora(valor.fin)}` : '—';
    case 'horario-semanal': return resumirSemana(valor);
    case 'objeto': return resumirLibre(clave, valor);
    default: return String(valor);
  }
}

/** @param {string} clave @param {any} valor @param {string} [campo] @returns {string} */
function resumirLibre(clave, valor, campo = '') {
  if (valor === null || valor === undefined) return campo === 'hastaLitros' ? 'en adelante' : '—';
  if (typeof valor === 'boolean') return valor ? 'sí' : 'no';
  if (typeof valor === 'number') return campo ? conUnidad(valor, unidadCampo(clave, campo)) : formatoNumero(valor);
  if (typeof valor === 'string') return HORA.test(valor) ? formatoHora(valor) : diaLargo(valor) ?? valor;
  if (Array.isArray(valor)) {
    if (valor.every((v) => typeof v !== 'object' || v === null)) {
      const u = unidadCampo(clave, campo);
      return valor.map((v) => (typeof v === 'number' ? formatoNumero(v) : resumirLibre(clave, v))).join(', ') + (u && valor.every((v) => typeof v === 'number') ? ` ${u}` : '');
    }
    return valor.map((v) => resumirLibre(clave, v)).join(' · ');
  }
  if (typeof valor === 'object') {
    if ('inicio' in valor && 'fin' in valor && Object.keys(valor).length === 2) return `${formatoHora(valor.inicio)} – ${formatoHora(valor.fin)}`;
    if (clave === 'agenda.ajustePorLitros' || 'hastaLitros' in valor) {
      const m = valor.minutos;
      return `${valor.hastaLitros == null ? 'más grandes' : `hasta ${formatoNumero(valor.hastaLitros)} L`}: ${m > 0 ? '+' : m < 0 ? '−' : ''}${formatoNumero(Math.abs(m ?? 0))} min`;
    }
    if ('de' in valor && 'a' in valor) return `${valor.de} = ${valor.a}${valor.activa ? '' : ' (inactiva)'}`;
    return Object.entries(valor).map(([k, v]) => `${etiquetaCampo(clave, k)}: ${resumirLibre(clave, v, k)}`).join('; ');
  }
  return String(valor);
}
