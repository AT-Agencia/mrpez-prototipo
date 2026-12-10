// @ts-check
/**
 * Recurso `hoy` (PV-19): lo que cada rol necesita al empezar el día, en una sola consulta.
 *
 * `resumen` agrega, según los permisos del rol activo:
 * - `turno`, `relevo` (nota vigente) y `borradorRelevo` (propuesta del asistente para dejar la nota);
 * - `porResponder` (conversaciones esperando respuesta con su ventana de 24 h), `tareas {mias, equipo}`,
 *   `menciones` y `equipo` (para reasignar);
 * - `saleSolo` (lo que el producto hará hoy sin intervención y lo bloqueado esperando a una persona) y
 *   `loQueCorrioSolo` (lo que corrió solo desde el relevo);
 * - `oportunidades`, `cumpleanos`, `bonos`;
 * - coordinación: `citas` de hoy y `servicios` (por confirmar, solicitudes, direcciones, espera,
 *   reportes, encargos);
 * - administración: `negocio` (cuatro indicadores), `alertas` de conexiones, `ofertasPorAprobar`,
 *   `revisionPendiente` y `actividad` reciente.
 *
 * Las listas que enlazan a otra sección se calculan con la consulta de esa sección (mismos filtros),
 * así cada contador coincide con la lista a la que lleva. El resultado se memoriza por revisión del
 * almacén, instante y persona: se recalcula solo cuando algo cambia (los eventos invalidan la consulta).
 */
import { definirRecurso } from './base.js';
import tareasApi from './tareas.js';
import oportunidadesApi from './oportunidades.js';
import bonosApi from './bonos.js';
import revisionApi from './revision.js';
import esperaApi from './espera.js';
import reportesApi from './reportes.js';
import encargosApi from './encargos.js';
import { relevoVigente, turnoDe, claveAviso } from './relevo.js';
import { estadoVentana } from '../../nucleo/canal.js';
import {
  diaCivil, sumarDias, instante, compararInstantes, diferenciaMinutos, inicioDeSemana, sumarMinutos, horaCivil,
} from '../../nucleo/tiempo.js';
import { esDiaHabil, diaHabilSiguiente } from '../../nucleo/festivos.js';
import { ventasNetas, variacion, clientesNuevos, tasaEntrega, seriesSemanales } from '../../nucleo/indicadores.js';
import { ocupacion } from '../../nucleo/agenda.js';
import { redactarRelevo } from '../../nucleo/asistente.js';
import { fraseDeAccion } from '../../nucleo/actividad.js';
import { nombreDePila } from '../../nucleo/texto.js';
import { formatoHora, formatoFecha, pluralizar } from '../../nucleo/formato.js';

const ABIERTAS = ['abierta', 'en-curso'];
const PRIORIDAD = { alta: 0, media: 1, baja: 2 };
const MAX_LISTA = 40;

/** @type {WeakMap<any, {clave:string, datos:any}>} */
const memoria = new WeakMap();

/** @param {any} u */
const persona = (u) => (u ? { id: u.id, nombre: u.nombre, iniciales: u.iniciales ?? '', rol: u.rol } : null);
/** @param {any} c */
const resumenCliente = (c) => (c ? { id: c.id, nombre: c.nombre } : null);
/** Más reciente primero. @param {string} a @param {string} b */
const recienteA = (a, b) => compararInstantes(b, a);

/** Enlace al origen de una tarea. @param {any} t */
export function enlaceTarea(t) {
  const r = t.referencia;
  if (r?.coleccion === 'conversaciones') return `/conversaciones/${r.id}`;
  if (r?.coleccion === 'reportes') return `/servicios/reportes/${r.id}`;
  if (r?.coleccion === 'revision') return '/clientes/revisar';
  if (r?.coleccion === 'oportunidades') return '/ofertas/oportunidades';
  if (r?.coleccion === 'citas') return `/servicios/agenda?cita=${r.id}`;
  if (r?.coleccion === 'solicitudes') return '/servicios/solicitudes';
  if (r?.coleccion === 'inscripciones') return t.clienteId ? `/clientes/${t.clienteId}` : '/seguimientos';
  if (t.clienteId) return `/clientes/${t.cliente?.id ?? t.clienteId}`;
  return null;
}

/** Orden de urgencia: vencidas, prioridad, vencimiento. @param {any} a @param {any} b */
function urgencia(a, b) {
  return Number(b.vencida) - Number(a.vencida)
    || (PRIORIDAD[a.prioridad] ?? 1) - (PRIORIDAD[b.prioridad] ?? 1)
    || (a.venceEn && b.venceEn ? compararInstantes(a.venceEn, b.venceEn) : a.venceEn ? -1 : b.venceEn ? 1 : 0)
    || compararInstantes(a.creadoEn, b.creadoEn);
}

/** @param {any} x @param {string} hoy */
const tareaCompacta = (x, hoy) => ({
  id: x.id, version: x.version, tipo: x.tipo, titulo: x.titulo, detalle: x.detalle ?? null, prioridad: x.prioridad, estado: x.estado,
  venceEn: x.venceEn ?? null, vencida: !!x.vencida, venceHoy: !!x.venceEn && diaCivil(x.venceEn) === hoy, origen: x.origen,
  cliente: x.cliente?.id ? x.cliente : null, referencia: x.referencia ?? null, asignadaA: x.asignadaA ?? null, asignadaNombre: x.asignadaNombre ?? null,
  enlace: enlaceTarea(x), creadoEn: x.creadoEn,
});

// ─────────────────────────────────────────────────────────────────────────────
// Bloques
// ─────────────────────────────────────────────────────────────────────────────

/** Conversaciones que esperan una respuesta del equipo. @param {any} ctx */
function porResponder(ctx) {
  const a = ctx.almacen;
  const rol = ctx.sesion.rol;
  const uid = ctx.sesion.usuario.id;
  const usuarios = new Map(a.consultar('usuarios').map((/** @type {any} */ u) => [u.id, u]));
  const lista = [];
  for (const c of a.consultar('conversaciones', { filtro: (/** @type {any} */ x) => x.estado !== 'cerrada' })) {
    if (rol !== 'administracion' && c.asignadaA && c.asignadaA !== uid && usuarios.get(c.asignadaA)?.rol === rol && c.estado === 'pendiente') continue;
    const visibles = a.consultar('mensajes', { indice: 'conversacionId', valor: c.id, filtro: (/** @type {any} */ m) => m.direccion !== 'interna' && m.estado !== 'cancelado', orden: 'creadoEn' });
    const ultimo = visibles[visibles.length - 1] ?? null;
    let ultimoEntrante = null;
    for (let i = visibles.length - 1; i >= 0; i -= 1) if (visibles[i].direccion === 'entrante') { ultimoEntrante = visibles[i]; break; }
    // «En curso» con nuestra respuesta como último mensaje: espera al cliente, no a nosotros.
    if (c.estado === 'pendiente' && ultimo?.direccion !== 'entrante') continue;
    if (!ultimoEntrante) continue;
    const cliente = c.clienteId ? a.obtener('clientes', c.clienteId) : null;
    const contacto = a.obtener('contactos', c.contactoId);
    const ventana = estadoVentana(c, ctx.ahora);
    lista.push({
      id: c.id, canal: c.canal, estado: c.estado, intencion: c.intencion ?? null, resumen: c.resumen ?? null, noLeidos: c.noLeidos ?? 0,
      cliente: resumenCliente(cliente), nombre: cliente?.nombre ?? contacto?.nombreVisible ?? contacto?.identificador ?? 'Contacto sin nombre',
      ultimo: { cuerpo: ultimoEntrante.cuerpo, creadoEn: ultimoEntrante.creadoEn },
      respondidoDespues: ultimo && ultimo.id !== ultimoEntrante.id && ultimo.direccion === 'saliente' && !ultimo.autorId,
      esperandoMin: Math.max(0, diferenciaMinutos(ultimoEntrante.creadoEn, ctx.ahora)),
      ventana, asignada: persona(c.asignadaA ? usuarios.get(c.asignadaA) : null), esMia: c.asignadaA === uid,
    });
  }
  lista.sort((x, y) => Number(y.ventana.abierta) - Number(x.ventana.abierta)
    || (x.ventana.abierta ? x.ventana.minutosRestantes - y.ventana.minutosRestantes : compararInstantes(y.ultimo.creadoEn, x.ultimo.creadoEn)));
  return lista;
}

/**
 * Tareas abiertas: las mías y las de la cola del rol (misma consulta que `tareas.listar`). Las de
 * «Tomar conversación» de una conversación que ya está en el bloque «Conversaciones» no se repiten
 * aquí: esa persona ya aparece arriba con su acción (responder).
 * @param {any} ctx @param {string} hoy @param {Set<string>} [yaEnConversaciones]
 */
async function tareasDelTurno(ctx, hoy, yaEnConversaciones = new Set()) {
  const pedir = (/** @type {string} */ alcance) => tareasApi.consultas.listar({ filtro: { alcance, estado: ABIERTAS }, porPagina: 200 }, ctx);
  const [mias, equipo] = await Promise.all([pedir('mias'), pedir('equipo')]);
  const repetida = (/** @type {any} */ x) => x.tipo === 'tomar-conversacion' && x.referencia?.coleccion === 'conversaciones' && yaEnConversaciones.has(x.referencia.id);
  const sinRepetir = (/** @type {any} */ p) => p.elementos.filter((/** @type {any} */ x) => !repetida(x));
  const ordenar = (/** @type {any[]} */ lista) => lista.map((/** @type {any} */ x) => tareaCompacta(x, hoy)).sort(urgencia);
  const m = ordenar(sinRepetir(mias));
  const e = ordenar(sinRepetir(equipo));
  return {
    mias: m.slice(0, MAX_LISTA), equipo: e.slice(0, MAX_LISTA),
    totalMias: mias.total - (mias.elementos.length - m.length), totalEquipo: equipo.total - (equipo.elementos.length - e.length),
    vencidas: m.filter((x) => x.vencida).length + e.filter((x) => x.vencida).length,
  };
}

/** Notas de la hoja de vida que mencionan a la persona (siete días). @param {any} ctx */
function menciones(ctx) {
  const a = ctx.almacen;
  const uid = ctx.sesion.usuario.id;
  const desde = sumarDias(diaCivil(ctx.ahora), -7);
  const usuarios = new Map(a.consultar('usuarios').map((/** @type {any} */ u) => [u.id, u]));
  return a.consultar('notas', { filtro: (/** @type {any} */ n) => (n.menciones ?? []).includes(uid) && n.creadoEn >= desde && n.creadoEn <= ctx.ahora })
    .sort((/** @type {any} */ x, /** @type {any} */ y) => recienteA(x.creadoEn, y.creadoEn))
    .slice(0, 6)
    .map((/** @type {any} */ n) => {
      const aviso = a.consultar('notificaciones', { filtro: (/** @type {any} */ x) => x.clave === `nota:${n.id}:${uid}`, limite: 1 })[0] ?? null;
      return {
        id: n.id, texto: n.texto, creadoEn: n.creadoEn, autor: persona(usuarios.get(n.autorId)),
        cliente: resumenCliente(a.obtener('clientes', n.clienteId)), notificacionId: aviso?.id ?? null, leida: !aviso || !!aviso.leidaEn,
      };
    });
}

/** Visitas de hoy con su estado. @param {any} ctx @param {string} hoy */
function citasDeHoy(ctx, hoy) {
  const a = ctx.almacen;
  return a.consultar('citas', { filtro: (/** @type {any} */ c) => diaCivil(c.inicio) === hoy && c.estado !== 'cancelada' && ctx.puede('servicios.ver', c) })
    .sort((/** @type {any} */ x, /** @type {any} */ y) => compararInstantes(x.inicio, y.inicio) || String(x.tecnicoId).localeCompare(String(y.tecnicoId)))
    .map((/** @type {any} */ c) => {
      const cliente = a.obtener('clientes', c.clienteId);
      const tecnico = c.tecnicoId ? a.obtener('usuarios', c.tecnicoId) : null;
      const tipo = a.obtener('tiposServicio', c.tipoServicioId);
      const zona = c.zonaId ? a.obtener('zonas', c.zonaId) : null;
      const litros = (c.acuarioIds ?? []).map((/** @type {string} */ id) => a.obtener('acuarios', id)?.litros).filter(Boolean);
      const reporte = a.consultar('reportes', { indice: 'citaId', valor: c.id, limite: 1 })[0] ?? null;
      return {
        id: c.id, version: c.version, inicio: c.inicio, fin: c.fin, estado: c.estado, financiacion: c.financiacion,
        cliente: resumenCliente(cliente), barrio: cliente?.barrio ?? null, tecnico: persona(tecnico),
        tipoServicio: tipo?.nombre ?? null, zona: zona?.nombre ?? null, litros, reporte: reporte ? { id: reporte.id, estado: reporte.estado } : null,
        ahora: compararInstantes(c.inicio, ctx.ahora) <= 0 && compararInstantes(ctx.ahora, c.fin) < 0,
      };
    });
}

/** Pendientes de servicios para coordinación. @param {any} ctx @param {string} hoy */
async function pendientesServicios(ctx, hoy) {
  const a = ctx.almacen;
  const hasta = sumarDias(hoy, 7);
  const porConfirmar = a.consultar('citas', { indice: 'estado', valor: 'reservada', filtro: (/** @type {any} */ c) => compararInstantes(c.inicio, ctx.ahora) > 0 && diaCivil(c.inicio) <= hasta })
    .sort((/** @type {any} */ x, /** @type {any} */ y) => compararInstantes(x.inicio, y.inicio))
    .map((/** @type {any} */ c) => ({ id: c.id, inicio: c.inicio, cliente: resumenCliente(a.obtener('clientes', c.clienteId)), tecnico: persona(c.tecnicoId ? a.obtener('usuarios', c.tecnicoId) : null) }));
  const verificar = ctx.ajuste('servicios.verificarDireccion') !== false;
  const solicitudes = a.consultar('solicitudes', { filtro: (/** @type {any} */ s) => s.etapa === 'nueva' || s.etapa === 'por-agendar' })
    .sort((/** @type {any} */ x, /** @type {any} */ y) => compararInstantes(x.creadoEn, y.creadoEn))
    .map((/** @type {any} */ s) => {
      const c = a.obtener('clientes', s.clienteId);
      return { id: s.id, etapa: s.etapa, creadoEn: s.creadoEn, cliente: resumenCliente(c), direccionPorVerificar: verificar && !!c && !c.direccionVerificada };
    });
  const direcciones = solicitudes.filter((/** @type {any} */ s) => s.direccionPorVerificar);
  const espera = (await esperaApi.consultas.listar({}, ctx)).filter((/** @type {any} */ e) => e.estado === 'esperando' || e.estado === 'ofrecida')
    .map((/** @type {any} */ e, /** @type {number} */ i) => ({ id: e.id, posicion: i + 1, estado: e.estado, cliente: resumenCliente(e.cliente), esperaDias: e.esperaDias ?? 0, zona: e.zona?.nombre ?? null, ofertaHasta: e.ofertaHasta ?? null }));
  const rep = await reportesApi.consultas.listar({ filtro: { estado: 'pendiente' }, porPagina: 20 }, ctx);
  const reportes = rep.elementos.map((/** @type {any} */ r) => ({ id: r.id, estado: r.estado, atrasado: r.atrasado, cliente: r.cliente, tecnico: r.tecnico, visita: r.cita?.inicio ?? null }))
    .sort((/** @type {any} */ x, /** @type {any} */ y) => Number(y.atrasado) - Number(x.atrasado));
  const enc = await encargosApi.consultas.semana({}, ctx);
  const vivos = enc.encargos.filter((/** @type {any} */ e) => e.estado !== 'cancelado');
  /** @type {Record<string, number>} */
  const porEstado = {};
  for (const e of vivos) porEstado[e.estado] = (porEstado[e.estado] ?? 0) + e.cantidad;
  return {
    porConfirmar: { total: porConfirmar.length, elementos: porConfirmar.slice(0, 5) },
    solicitudes: { total: solicitudes.length, elementos: solicitudes.slice(0, 5) },
    direcciones: { total: direcciones.length, elementos: direcciones.slice(0, 5) },
    espera: { total: espera.length, elementos: espera.slice(0, 4) },
    reportes: { total: rep.conteos.pendientes, atrasados: rep.conteos.atrasados, elementos: reportes.slice(0, 5) },
    encargos: {
      semana: enc.semana, cierreEn: enc.cierreEn, cerrado: enc.cerrado, pedidos: vivos.length,
      porciones: vivos.reduce((s, e) => s + e.cantidad, 0), porEstado,
      clientes: vivos.slice(0, 4).map((/** @type {any} */ e) => ({ id: e.id, cliente: e.cliente, producto: e.producto?.nombre ?? null, cantidad: e.cantidad, aDomicilio: e.aDomicilio })),
    },
  };
}

/** Oportunidades de recompra por atender esta semana (misma consulta que su lista). @param {any} ctx */
async function oportunidades(ctx) {
  const p = await oportunidadesApi.consultas.listar({ filtro: { estado: 'por-atender', semana: true }, porPagina: 5 }, ctx);
  return {
    total: p.total,
    elementos: p.elementos.map((/** @type {any} */ o) => ({
      id: o.id, version: o.version, tipo: o.tipo, motivo: o.motivo, valorEstimado: o.valorEstimado ?? null, enRiesgo: !!o.enRiesgo,
      cliente: o.cliente, categoria: o.categoria?.nombre ?? null, producto: o.producto?.nombre ?? null, diasParaRecompra: o.diasParaRecompra ?? null,
    })),
  };
}

/** Clientes que cumplen años hoy, con su bono. @param {any} ctx @param {string} hoy @param {any[]} programadas */
function cumpleanosDeHoy(ctx, hoy, programadas) {
  const a = ctx.almacen;
  const [, mes, dia] = hoy.split('-').map(Number);
  const desde = sumarDias(hoy, -30);
  return a.consultar('clientes', { filtro: (/** @type {any} */ c) => !c.fusionadoEn && c.cumpleanos?.mes === mes && c.cumpleanos?.dia === dia })
    .map((/** @type {any} */ c) => {
      const bono = a.consultar('bonos', { indice: 'clienteId', valor: c.id, filtro: (/** @type {any} */ b) => b.motivo === 'cumpleanos' && diaCivil(b.emitidoEn) >= desde, limite: 1 })[0] ?? null;
      const salida = programadas.find((t) => t.clienteId === c.id && t.grupo === 'cumpleanos');
      return { cliente: resumenCliente(c), bono: bono ? { codigo: bono.codigo, estado: bono.estado, validoHasta: bono.validoHasta, porcentaje: bono.porcentaje } : null, saleA: salida?.instante ?? null };
    });
}

/** Bonos vigentes que vencen pronto (misma consulta que su lista). @param {any} ctx */
async function bonosPorVencer(ctx) {
  const dias = Number(ctx.ajuste('cumpleanos.recordatorioAntesDeVencer')) || 5;
  const p = await bonosApi.consultas.listar({ filtro: { estado: 'vigente', venceEnDias: dias }, porPagina: 4 }, ctx);
  const vigentes = (await bonosApi.consultas.listar({ filtro: { estado: 'vigente' }, porPagina: 1 }, ctx)).total;
  return { dias, total: p.total, vigentes, elementos: p.elementos.map((/** @type {any} */ b) => ({ id: b.id, codigo: b.codigo, motivo: b.motivo, porcentaje: b.porcentaje, validoHasta: b.validoHasta, cliente: b.cliente ? resumenCliente(b.cliente) : null })) };
}

/** Paso que se ejecutará tras una espera (o el mismo). @param {any} seg @param {string} pasoId */
function pasoEfectivo(seg, pasoId) {
  const pasos = seg?.pasos ?? [];
  const i = pasos.findIndex((/** @type {any} */ p) => p.id === pasoId);
  if (i < 0) return null;
  for (let k = i; k < pasos.length; k += 1) if (['enviar', 'tarea', 'bono'].includes(pasos[k].tipo)) return pasos[k];
  return null;
}

const SEGUIMIENTO_CUMPLEANOS = /cumplea/i;

/**
 * Lo que el producto hará hoy sin intervención y lo que espera a una persona.
 * @param {any} ctx @param {string} hoy
 */
function saleSolo(ctx, hoy) {
  const a = ctx.almacen;
  const fin = instante(sumarDias(hoy, 1));
  /** @type {any[]} */
  const crudos = [];
  for (const t of a.consultar('tareasProgramadas', { indice: 'estado', valor: 'pendiente', filtro: (/** @type {any} */ x) => compararInstantes(x.ejecutarEn, ctx.ahora) >= 0 && compararInstantes(x.ejecutarEn, fin) < 0 })) {
    const d = t.datos ?? {};
    if (t.tipo === 'seguimientos.paso') {
      const ins = a.obtener('inscripciones', d.inscripcionId);
      if (!ins || ins.estado !== 'activa') continue;
      const seg = a.obtener('seguimientos', ins.seguimientoId);
      if (!seg || seg.estado === 'pausado') continue;
      const paso = pasoEfectivo(seg, d.pasoId);
      if (!paso) continue;
      const cumple = SEGUIMIENTO_CUMPLEANOS.test(seg.nombre);
      crudos.push({
        instante: t.ejecutarEn, tipo: 'seguimiento', grupo: cumple ? 'cumpleanos' : seg.id, clienteId: ins.clienteId,
        titulo: paso.tipo === 'bono' ? 'Bono de cumpleaños' : paso.tipo === 'tarea' ? `Tarea: ${paso.titulo}` : paso.titulo,
        detalle: seg.nombre, accion: paso.tipo, enlace: `/seguimientos/${seg.id}`,
        cliente: resumenCliente(a.obtener('clientes', ins.clienteId)),
      });
    } else if (t.tipo === 'servicios.recordatorio') {
      const cita = a.obtener('citas', d.citaId);
      if (!cita || ['cancelada', 'realizada', 'fallida'].includes(cita.estado)) continue;
      const tecnico = d.tipo === 'tecnico-antes';
      crudos.push({
        instante: t.ejecutarEn, tipo: 'recordatorio', grupo: tecnico ? 'recordatorio-tecnico' : 'recordatorio-cliente', clienteId: cita.clienteId,
        titulo: tecnico ? 'Aviso al técnico antes de la visita' : 'Recordatorio de la visita al cliente',
        detalle: `Visita de las ${formatoHora(cita.inicio)}`, enlace: `/servicios/agenda?cita=${cita.id}`,
        cliente: resumenCliente(a.obtener('clientes', cita.clienteId)),
      });
    } else if (t.tipo === 'ventas.corte') {
      crudos.push({ instante: t.ejecutarEn, tipo: 'ventas', grupo: `corte:${d.corte}`, titulo: `Lectura de ventas del corte de ${formatoHora(t.ejecutarEn)}`, detalle: 'Facturas, clientes y coincidencias', enlace: '/conexiones/ventas' });
    } else if (t.tipo === 'cumpleanos.lectura') {
      crudos.push({ instante: t.ejecutarEn, tipo: 'ventas', grupo: 'cumpleanos-lectura', titulo: 'Lectura del informe de cumpleaños', detalle: 'Cumpleaños del día siguiente', enlace: '/conexiones/ventas' });
    } else if (t.tipo === 'ofertas.envio') {
      const o = a.obtener('ofertas', d.ofertaId);
      if (!o || !['programada', 'enviando'].includes(o.estado)) continue;
      crudos.push({ instante: t.ejecutarEn, tipo: 'oferta', grupo: `oferta:${o.id}`, titulo: `Oferta «${o.nombre}»`, detalle: o.audiencia?.destinatarios ? pluralizar(o.audiencia.destinatarios, 'destinatario') : 'Envío programado', enlace: `/ofertas/${o.id}` });
    } else if (t.tipo === 'mensajeria.envio') {
      const m = a.obtener('mensajes', d.mensajeId);
      if (!m || !['programado', 'retenido'].includes(m.estado)) continue;
      crudos.push({ instante: t.ejecutarEn, tipo: 'mensaje', grupo: `mensaje:${m.origen}`, clienteId: m.clienteId, titulo: 'Mensaje programado', detalle: m.cuerpo?.slice(0, 80) ?? '', enlace: m.conversacionId ? `/conversaciones/${m.conversacionId}` : null, cliente: resumenCliente(m.clienteId ? a.obtener('clientes', m.clienteId) : null) });
    } else if (t.tipo === 'servicios.encargosCierre') {
      crudos.push({ instante: t.ejecutarEn, tipo: 'servicios', grupo: 'encargos', titulo: 'Cierre de los encargos de alimento vivo', detalle: 'Se envía el pedido de la semana', enlace: '/servicios/encargos' });
    } else if (t.tipo === 'servicios.planPropuesta') {
      crudos.push({ instante: t.ejecutarEn, tipo: 'servicios', grupo: 'planes', titulo: 'Propuesta de visita del plan de mantenimiento', detalle: 'Se agenda y se avisa al cliente', enlace: '/servicios/planes' });
    } else if (t.tipo === 'resultados.resumenSemanal') {
      crudos.push({ instante: t.ejecutarEn, tipo: 'resultados', grupo: 'resumen', titulo: 'Resumen semanal del negocio', detalle: 'Para administración', enlace: '/resultados' });
    }
  }
  crudos.sort((x, y) => compararInstantes(x.instante, y.instante));

  // Agrupa lo que sale a la misma hora por el mismo motivo («9:00 a. m. · 3 bonos de cumpleaños»).
  /** @type {Map<string, any>} */
  const grupos = new Map();
  for (const c of crudos) {
    const clave = `${horaCivil(c.instante)}|${c.grupo}|${c.titulo}`;
    const g = grupos.get(clave);
    if (g) { g.cantidad += 1; if (c.cliente && g.clientes.length < 3) g.clientes.push(c.cliente); continue; }
    grupos.set(clave, { ...c, cantidad: 1, clientes: c.cliente ? [c.cliente] : [] });
  }
  const pendientes = [...grupos.values()].map(({ cliente, clienteId, grupo, ...g }) => g);

  /** @type {any[]} */
  const bloqueados = [];
  const asistidos = a.contar('mensajes', { filtro: (/** @type {any} */ m) => m.estado === 'envio-asistido' });
  if (asistidos) bloqueados.push({ clave: 'asistidos', titulo: `${pluralizar(asistidos, 'mensaje espera', 'mensajes esperan')} que alguien los envíe a mano`, detalle: 'WhatsApp está en modo asistido', enlace: '/conexiones/atia', tono: 'aviso' });
  const retenidos = a.consultar('mensajes', { filtro: (/** @type {any} */ m) => m.estado === 'retenido' && !m.programadoPara });
  if (retenidos.length) bloqueados.push({ clave: 'retenidos', titulo: `${pluralizar(retenidos.length, 'mensaje retenido', 'mensajes retenidos')} por una regla`, detalle: retenidos[0].motivoRetencion ?? 'Revisa la plantilla o el consentimiento', enlace: '/conexiones/atia', tono: 'aviso' });
  const ofertas = a.consultar('ofertas', { filtro: (/** @type {any} */ o) => o.estado === 'por-aprobar' });
  if (ofertas.length) bloqueados.push({ clave: 'ofertas', titulo: ofertas.length === 1 ? `La oferta «${ofertas[0].nombre}» espera aprobación` : `${pluralizar(ofertas.length, 'oferta espera', 'ofertas esperan')} aprobación`, detalle: 'No sale hasta que administración la apruebe', enlace: ofertas.length === 1 ? `/ofertas/${ofertas[0].id}` : '/ofertas?estado=por-aprobar', tono: 'info' });
  const pausadas = a.contar('inscripciones', { filtro: (/** @type {any} */ i) => i.estado === 'pausada' });
  if (pausadas) bloqueados.push({ clave: 'pausadas', titulo: `${pluralizar(pausadas, 'cliente tiene', 'clientes tienen')} su seguimiento en pausa`, detalle: 'Esperan que alguien lo reanude', enlace: '/seguimientos', tono: 'info' });
  if (ctx.ajuste('servicios.verificarDireccion') !== false) {
    const reservas = a.contar('solicitudes', { filtro: (/** @type {any} */ s) => (s.etapa === 'nueva' || s.etapa === 'por-agendar') && !a.obtener('clientes', s.clienteId)?.direccionVerificada });
    if (reservas) bloqueados.push({ clave: 'direcciones', titulo: `${pluralizar(reservas, 'reserva espera', 'reservas esperan')} que se verifique la dirección`, detalle: 'El enlace de reserva no muestra cupos hasta verificarla', enlace: '/servicios/solicitudes', tono: 'aviso' });
  }
  const espera = (ctx.conectores?.cola?.('atia') ?? []).filter((/** @type {any} */ e) => e.enEsperaDeReconexion).length;
  if (espera) bloqueados.push({ clave: 'cola', titulo: `${pluralizar(espera, 'mensaje espera', 'mensajes esperan')} que se reconecte WhatsApp`, detalle: 'La conexión está caída', enlace: '/conexiones/atia', tono: 'peligro' });
  return { pendientes, bloqueados, crudos };
}

/** Lo que corrió solo desde el relevo (o desde el inicio del día). @param {any} ctx @param {string} desde */
function loQueCorrioSolo(ctx, desde) {
  const a = ctx.almacen;
  const enVentana = (/** @type {string|null|undefined} */ x) => !!x && compararInstantes(x, desde) >= 0 && compararInstantes(x, ctx.ahora) <= 0;
  /** @type {Record<string, number>} */
  const porOrigen = {};
  let fallidos = 0;
  let recibidos = 0;
  for (const m of a.consultar('mensajes', { filtro: (/** @type {any} */ x) => enVentana(x.enviadoEn ?? x.creadoEn) })) {
    if (m.direccion === 'entrante') { recibidos += 1; continue; }
    if (m.direccion !== 'saliente' || m.autorId) continue;
    if (m.estado === 'fallido' || m.estado === 'fallido-definitivo') { fallidos += 1; continue; }
    if (!m.enviadoEn) continue;
    porOrigen[m.origen] = (porOrigen[m.origen] ?? 0) + 1;
  }
  const sinc = a.consultar('sincronizaciones', { filtro: (/** @type {any} */ s) => enVentana(s.fin ?? s.inicio) && s.estado !== 'en-curso' });
  const documentos = sinc.reduce((s, x) => s + (x.creados ?? 0), 0);
  const reservas = a.contar('citas', { filtro: (/** @type {any} */ c) => c.origen === 'enlace' && enVentana(c.creadoEn) });
  const bonos = a.contar('bonos', { filtro: (/** @type {any} */ b) => enVentana(b.emitidoEn) });
  const omitidos = a.contar('pasosEjecutados', { filtro: (/** @type {any} */ p) => enVentana(p.ejecutadoEn) && p.resultado === 'omitido' });
  const items = [];
  const nombres = { seguimiento: ['mensaje de seguimiento', 'mensajes de seguimiento'], servicio: ['aviso de servicio', 'avisos de servicio'], oferta: ['mensaje de oferta', 'mensajes de oferta'], sistema: ['mensaje automático', 'mensajes automáticos'], asistente: ['respuesta del asistente', 'respuestas del asistente'] };
  for (const [origen, n] of Object.entries(porOrigen)) {
    const [s, p] = /** @type {any} */ (nombres)[origen] ?? ['mensaje automático', 'mensajes automáticos'];
    items.push({ clave: `mensajes-${origen}`, cantidad: n, texto: n === 1 ? s : p, enlace: origen === 'seguimiento' ? '/seguimientos' : origen === 'oferta' ? '/ofertas' : '/conexiones/atia', tono: 'normal' });
  }
  items.sort((x, y) => y.cantidad - x.cantidad);
  if (bonos) items.push({ clave: 'bonos', cantidad: bonos, texto: bonos === 1 ? 'bono emitido' : 'bonos emitidos', enlace: '/ofertas/bonos', tono: 'normal' });
  if (reservas) items.push({ clave: 'reservas', cantidad: reservas, texto: reservas === 1 ? 'visita reservada por el cliente' : 'visitas reservadas por los clientes', enlace: '/servicios/agenda', tono: 'normal' });
  if (sinc.length) items.push({ clave: 'ventas', cantidad: documentos, texto: documentos === 1 ? 'documento de venta leído' : 'documentos de venta leídos', enlace: '/conexiones/ventas', tono: 'normal' });
  if (recibidos) items.push({ clave: 'recibidos', cantidad: recibidos, texto: recibidos === 1 ? 'mensaje recibido de clientes' : 'mensajes recibidos de clientes', enlace: '/conversaciones', tono: 'normal' });
  if (omitidos) items.push({ clave: 'omitidos', cantidad: omitidos, texto: omitidos === 1 ? 'envío omitido por una regla' : 'envíos omitidos por una regla', enlace: '/seguimientos', tono: 'neutro' });
  if (fallidos) items.push({ clave: 'fallidos', cantidad: fallidos, texto: fallidos === 1 ? 'envío fallido' : 'envíos fallidos', enlace: '/conexiones/atia', tono: 'peligro' });
  const enviados = Object.values(porOrigen).reduce((s, n) => s + n, 0);
  return { desde, enviados, items };
}

/** Avisos de las conexiones (corte faltante, conexión caída, cola detenida). @param {any} ctx @param {string} hoy */
function alertasConexiones(ctx, hoy) {
  const a = ctx.almacen;
  const lista = [];
  for (const c of a.consultar('conectores')) {
    if (c.estado === 'configurando') continue;
    const p = c.perfilFallos ?? {};
    const cola = ctx.conectores?.cola?.(c.id) ?? [];
    const nombre = c.nombre.split(' · ')[0];
    if (c.estado === 'desconectado' || p.caidaForzada || p.credencialVencida) {
      lista.push({ clave: `caida:${c.id}`, tono: 'peligro', titulo: `${nombre}: ${p.credencialVencida ? 'la credencial venció' : 'la conexión está caída'}`, detalle: cola.length ? `${pluralizar(cola.length, 'elemento espera', 'elementos esperan')} en la cola` : 'Lo automático espera la reconexión', enlace: `/conexiones/${c.id}` });
    } else if (c.config?.pausada) {
      lista.push({ clave: `pausa:${c.id}`, tono: 'aviso', titulo: `${nombre} está en pausa`, detalle: 'Lo automático espera hasta que la reanudes', enlace: `/conexiones/${c.id}` });
    } else if (cola.length >= 3) {
      lista.push({ clave: `cola:${c.id}`, tono: 'aviso', titulo: `${nombre}: ${pluralizar(cola.length, 'elemento se reintenta', 'elementos se reintentan')}`, detalle: 'Se reintentan solos; revisa si no bajan', enlace: `/conexiones/${c.id}` });
    }
  }
  const ventas = a.obtener('conectores', 'ventas');
  if (ventas && ventas.estado !== 'configurando') {
    const cortes = /** @type {string[]} */ (ctx.ajuste('ventas.cortes') ?? []);
    const retraso = Number(ctx.ajuste('ventas.retrasoLecturaMin') ?? 5);
    const margen = Number(ctx.ajuste('ventas.alertaCorteFaltanteMin') ?? 45);
    for (const h of esDiaHabil(hoy) ? cortes : cortes.slice(0, 1)) {
      const esperado = sumarMinutos(instante(hoy, h), retraso);
      if (compararInstantes(ctx.ahora, sumarMinutos(esperado, margen)) < 0) continue;
      const s = a.consultar('sincronizaciones', { indice: 'conectorId', valor: 'ventas', filtro: (/** @type {any} */ x) => x.tipo !== 'cumpleanos' && (x.clave === `corte:${hoy}:${h}` || (x.corte === h && diaCivil(x.inicio) === hoy)), limite: 1 })[0];
      if (s && s.estado !== 'fallida') continue;
      // Un corte fallido que una lectura posterior ya cubrió (el siguiente corte lee la ventana
      // acumulada) no es una alerta: esas ventas ya llegaron.
      if (s?.ventana && a.consultar('sincronizaciones', { indice: 'conectorId', valor: 'ventas', limite: 1, filtro: (/** @type {any} */ x) => x.id !== s.id && x.tipo !== 'cumpleanos' && !['fallida', 'en-curso'].includes(x.estado) && x.ventana && compararInstantes(x.ventana.desde, s.ventana.desde) <= 0 && compararInstantes(x.ventana.hasta, s.ventana.hasta) >= 0 }).length) continue;
      const detalle = !s ? `Debía estar a las ${formatoHora(esperado)}` : s.enEspera || s.reintentoEn ? 'La lectura falló; se reintenta sola' : 'La lectura falló; el siguiente corte lee esas ventas acumuladas';
      lista.push({ clave: `corte:${h}`, tono: 'peligro', titulo: `No llegó el corte de ventas de las ${formatoHora(instante(hoy, h))}`, detalle, enlace: '/conexiones/ventas' });
    }
  }
  return lista;
}

/** Cuatro indicadores del negocio con su variación. @param {any} ctx @param {string} hoy */
function negocio(ctx, hoy) {
  const a = ctx.almacen;
  const compras = a.consultar('compras');
  const p = { desde: sumarDias(hoy, -7), hasta: sumarDias(hoy, -1) };
  const q = { desde: sumarDias(hoy, -14), hasta: sumarDias(hoy, -8) };
  const ventas = ventasNetas(compras, p);
  const ventasAnt = ventasNetas(compras, q);
  const serie = seriesSemanales(compras, { desde: sumarDias(hoy, -63), hasta: sumarDias(hoy, -1) }).map((s) => s.total);
  const productos = a.consultar('productos');
  const nuevos = clientesNuevos(compras, p, productos);
  const nuevosAnt = clientesNuevos(compras, q, productos);
  const mensajes = a.consultar('mensajes', { filtro: (/** @type {any} */ m) => m.direccion === 'saliente' && (m.enviadoEn ?? m.creadoEn) >= sumarDias(hoy, -14) });
  // Misma ventana que «Mensajes entregados (7 días)» del Resumen: los 7 días que terminan hoy.
  const p7 = { desde: sumarDias(hoy, -6), hasta: hoy };
  const q7 = { desde: sumarDias(hoy, -13), hasta: sumarDias(hoy, -7) };
  const entrega = tasaEntrega(mensajes, p7);
  const entregaAnt = tasaEntrega(mensajes, q7);
  const lunes = inicioDeSemana(hoy);
  const disp = a.consultar('disponibilidad');
  const citas = a.consultar('citas', { filtro: (/** @type {any} */ c) => c.inicio >= sumarDias(lunes, -7) && c.inicio < sumarDias(lunes, 7) });
  const ocup = ocupacion(disp, citas, lunes, sumarDias(lunes, 6));
  const ocupAnt = ocupacion(disp, citas, sumarDias(lunes, -7), sumarDias(lunes, -1));
  const texto = (/** @type {number} */ act, /** @type {number} */ ant, /** @type {string} */ que) => {
    const v = variacion(act, ant);
    return { relativa: v.relativa, absoluta: v.absoluta, texto: que };
  };
  return {
    periodo: p,
    indicadores: [
      { clave: 'ventas', etiqueta: 'Ventas netas, últimos 7 días', valor: ventas.total, formato: 'pesos', variacion: texto(ventas.total, ventasAnt.total, 'frente a los 7 días anteriores'), serie, enlace: '/resultados' },
      { clave: 'nuevos', etiqueta: 'Clientes nuevos, últimos 7 días', valor: nuevos.total, formato: 'numero', variacion: texto(nuevos.total, nuevosAnt.total, `${nuevos.conKit} con kit · frente a ${nuevosAnt.total} la semana anterior`), enlace: '/resultados/clientes' },
      { clave: 'entrega', etiqueta: 'Mensajes entregados (7 días)', valor: entrega, formato: 'porcentaje', variacion: { relativa: entregaAnt ? (entrega - entregaAnt) / entregaAnt : null, absoluta: entrega - entregaAnt, texto: 'frente a los 7 días anteriores' }, enlace: '/resultados/mensajes' },
      { clave: 'ocupacion', etiqueta: 'Ocupación del equipo esta semana', valor: ocup, formato: 'porcentaje', variacion: { relativa: ocupAnt ? (ocup - ocupAnt) / ocupAnt : null, absoluta: ocup - ocupAnt, texto: 'frente a la semana pasada' }, enlace: '/resultados/servicios' },
    ],
  };
}


/** Nombre legible del registro afectado. @param {any} a @param {any} e */
function nombreRegistro(a, e) {
  if (e.nombreRegistro) return e.nombreRegistro;
  const id = e.entidadId;
  if (!id) return null;
  const col = { tareas: 'tareas', ofertas: 'ofertas', clientes: 'clientes', cliente: 'clientes', oferta: 'ofertas', conversaciones: 'conversaciones', agenda: 'citas', notas: 'notas' }[String(e.entidad)];
  const r = col ? a.obtener(col, id) : null;
  if (!r) return null;
  if (col === 'tareas') return r.titulo;
  if (col === 'conversaciones' || col === 'citas' || col === 'notas') return a.obtener('clientes', r.clienteId)?.nombre ?? null;
  return r.nombre ?? null;
}

/** Actividad reciente del equipo (personas, no procesos). @param {any} ctx */
function actividad(ctx) {
  const a = ctx.almacen;
  const usuarios = new Map(a.consultar('usuarios').map((/** @type {any} */ u) => [u.id, u]));
  return a.consultar('auditoria', { filtro: (/** @type {any} */ e) => !!e.actorId && usuarios.has(e.actorId) && !String(e.accion).startsWith('sesion.') && !String(e.accion).startsWith('demo.') && !String(e.accion).startsWith('notificaciones.') })
    .sort((/** @type {any} */ x, /** @type {any} */ y) => recienteA(x.instante, y.instante))
    .slice(0, 8)
    .map((/** @type {any} */ e) => ({
      id: e.id, instante: e.instante, actor: persona(usuarios.get(e.actorId)),
      texto: fraseDeAccion(e.accion),
      registro: nombreRegistro(a, e),
    }));
}

/**
 * Propuesta del asistente para la nota de relevo: el servidor reúne lo abierto y la redacción vive en
 * `nucleo/asistente.js` (`redactarRelevo`). @param {any} ctx @param {any} datos @param {string} hoy
 */
function borradorRelevo(ctx, datos, hoy) {
  const manana = diaHabilSiguiente(sumarDias(hoy, 1));
  const citas = ctx.almacen.consultar('citas', { filtro: (/** @type {any} */ c) => diaCivil(c.inicio) === manana && c.estado !== 'cancelada' });
  return redactarRelevo({
    hoy,
    porResponder: datos.porResponder ?? [],
    tareas: datos.tareas?.mias ?? [],
    visitasSiguiente: { dia: manana, total: citas.length, sinConfirmar: citas.filter((/** @type {any} */ c) => c.estado === 'reservada').length },
  });
}

// ─────────────────────────────────────────────────────────────────────────────

/** @param {any} ctx */
async function calcular(ctx) {
  const ses = ctx.sesion;
  const rol = ses.rol;
  const uid = ses.usuario.id;
  const hoy = diaCivil(ctx.ahora);
  const a = ctx.almacen;
  const turno = turnoDe(ctx.ahora, ctx.ajuste('horarios.turnos'));
  const relevo = relevoVigente(a, ses);
  /** @type {Record<string, any>} */
  const datos = { ahora: ctx.ahora, hoy, rol, usuario: persona(ses.usuario), turno, relevo, habil: esDiaHabil(hoy) };
  if (rol === 'tecnico') return { ...datos, redirigir: '/tecnico' };

  datos.porResponder = ctx.puede('conversaciones.ver') ? porResponder(ctx) : [];
  datos.tareas = ctx.puede('tareas.ver') ? await tareasDelTurno(ctx, hoy, new Set(datos.porResponder.map((/** @type {any} */ c) => c.id))) : { mias: [], equipo: [], totalMias: 0, totalEquipo: 0, vencidas: 0 };
  datos.menciones = ctx.puede('clientes.ver') ? menciones(ctx) : [];
  datos.equipo = a.consultar('usuarios', { filtro: (/** @type {any} */ u) => u.activo !== false && u.rol !== 'tecnico', orden: 'nombre' }).map(persona);

  const sale = saleSolo(ctx, hoy);
  datos.saleSolo = { pendientes: sale.pendientes, bloqueados: sale.bloqueados };
  const tope = sumarMinutos(ctx.ahora, -72 * 60);
  const desde = relevo && !relevo.esMia && compararInstantes(relevo.creadoEn, tope) > 0 && compararInstantes(relevo.creadoEn, ctx.ahora) < 0 ? relevo.creadoEn : instante(hoy);
  datos.loQueCorrioSolo = loQueCorrioSolo(ctx, desde);

  datos.oportunidades = ctx.puede('oportunidades.gestionar') ? await oportunidades(ctx) : null;
  datos.cumpleanos = ctx.puede('clientes.ver') ? cumpleanosDeHoy(ctx, hoy, sale.crudos) : [];
  datos.bonos = ctx.puede('bonos.ver') ? await bonosPorVencer(ctx) : null;
  datos.revisionPendiente = ctx.puede('revision.ver') ? (await revisionApi.consultas.contar({}, ctx)).abiertos : null;

  datos.tecnicos = a.consultar('usuarios', { filtro: (/** @type {any} */ u) => u.rol === 'tecnico' && u.activo !== false, orden: 'nombre' }).map(persona);
  datos.citas = (rol === 'coordinacion' || rol === 'administracion') && ctx.puede('servicios.ver') ? citasDeHoy(ctx, hoy) : [];
  datos.servicios = rol === 'coordinacion' ? await pendientesServicios(ctx, hoy) : null;

  datos.alertas = rol === 'administracion' ? alertasConexiones(ctx, hoy) : [];
  datos.negocio = rol === 'administracion' && ctx.puede('resultados.resumen') ? negocio(ctx, hoy) : null;
  datos.ofertasPorAprobar = ctx.puede('ofertas.aprobar')
    ? a.consultar('ofertas', { filtro: (/** @type {any} */ o) => o.estado === 'por-aprobar' }).map((/** @type {any} */ o) => ({ id: o.id, nombre: o.nombre, creadoEn: o.creadoEn, creadaPor: persona(o.creadaPor ? a.obtener('usuarios', o.creadaPor) : null), destinatarios: o.audiencia?.destinatarios ?? null }))
    : [];
  datos.actividad = rol === 'administracion' && ctx.puede('auditoria.ver') ? actividad(ctx) : [];
  datos.borradorRelevo = ctx.puede('relevo.escribir') ? borradorRelevo(ctx, datos, hoy) : [];
  datos.avisoRelevo = relevo?.notificacionId && !relevo.vista ? claveAviso(relevo.id, uid) : null;
  return datos;
}

export default definirRecurso('hoy', {
  consultas: {
    async resumen(_entrada, ctx) {
      const a = ctx.almacen;
      const clave = `${a.revision?.peek?.() ?? ''}|${ctx.ahora}|${ctx.sesion.usuario.id}|${ctx.sesion.rol}`;
      const previa = memoria.get(a);
      if (previa && previa.clave === clave) return previa.datos;
      const datos = await calcular(ctx);
      memoria.set(a, { clave, datos });
      return datos;
    },
  },
});
