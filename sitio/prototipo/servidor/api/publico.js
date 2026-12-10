// @ts-check
/**
 * Recurso `publico` (PV-16): las páginas que abre el cliente final desde el enlace personal que le
 * llegó por WhatsApp. No hay sesión: el token del enlace identifica al cliente y al recurso.
 *
 * Reglas de seguridad de todo el recurso:
 * - Cada método valida el token con `servicios.enlaces.validar(…, tipo)`: un token de reserva no sirve
 *   para un reporte ni para las preferencias (y al revés). Un token alterado da `inexistente`.
 * - Las consultas devuelven `{estado}` sin ningún dato cuando el enlace no es utilizable (vencido,
 *   usado sin visita, anulado o inexistente). Con el enlace vigente devuelven solo datos del dueño del
 *   enlace, ya recortados: nada de identificadores internos de otros clientes, notas ni costos.
 * - Los comandos corren en una transacción sin actor (`actorId: null`): lo hizo el cliente, no una
 *   persona del equipo, aunque en el navegador de la demostración haya una sesión abierta.
 *
 * Las reglas de agenda son de `servicios.agenda` (PV-14); los mensajes, de `servicios.mensajeria` y del
 * conector ATIA (PV-11); las tareas, de `servicios.tareas` (PV-10).
 */
import { definirRecurso } from './base.js';
import { nombreCorto, CAMBIABLES, ACTIVAS } from '../servicios/agenda.js';
import { estadoEnlace, urlEnlace, referenciaPropia } from '../servicios/enlaces.js';
import { compararInstantes, sumarDias, sumarMinutos, diaCivil, horaCivil, diferenciaMinutos } from '../../nucleo/tiempo.js';
import { formatoFecha, formatoPesos } from '../../nucleo/formato.js';
import { crearToken } from '../../nucleo/ids.js';
import { crearAzar } from '../../nucleo/azar.js';
import { estadoBono } from '../../nucleo/bonos.js';

const RESPUESTAS = ['excelente', 'bien', 'mejorable'];
const ORIGEN_PAGINA = 'pagina-preferencias';
/** Días que mira la página de reserva. */
const DIAS_RESERVA = 14;

const antes = (/** @type {string} */ a, /** @type {string} */ b) => compararInstantes(a, b) < 0;

// ─────────────────────────────────────────────────────────────────────────────
// Utilidades
// ─────────────────────────────────────────────────────────────────────────────

/** @param {any} ctx */
function servicio(ctx, nombre) {
  const s = ctx.servicios?.[nombre];
  if (!s) throw ctx.error('NO_DISPONIBLE', 'Esta página no está disponible en este momento. Inténtalo de nuevo en un rato.');
  return s;
}

/** Valida el token para un tipo de enlace. @param {any} ctx @param {any} origen @param {any} token @param {'reserva'|'reporte'|'preferencias'|'bono'} tipo */
function validar(ctx, origen, token, tipo) {
  const limpio = typeof token === 'string' ? token.trim() : '';
  if (!/^[a-z0-9]{6,40}$/i.test(limpio)) return { enlace: null, estado: 'inexistente' };
  const r = servicio(ctx, 'enlaces').validar(origen, limpio, ctx.ahora, tipo);
  if (!r.enlace) return { enlace: null, estado: 'inexistente' };
  const cliente = origen.obtener('clientes', r.enlace.clienteId);
  if (!cliente || cliente.fusionadoEn) return { enlace: null, estado: 'inexistente' };
  return { enlace: r.enlace, estado: r.estado, cliente };
}

/** Error de enlace para un comando. @param {any} ctx @param {string} estado */
function errorEnlace(ctx, estado) {
  if (estado === 'inexistente') return ctx.error('NO_ENCONTRADO', 'No encontramos este enlace. Revisa que esté completo o pídenos uno nuevo por WhatsApp.');
  return ctx.error('ENLACE_VENCIDO', 'Este enlace ya no está disponible. Escríbenos por WhatsApp y te enviamos uno nuevo.');
}

/** Transacción del cliente (sin actor del equipo). @param {any} ctx @param {(t:any) => any} fn */
const txCliente = (ctx, fn) => ctx.almacen.tx(fn, { actorId: null });

/** @param {any} origen @param {string|null} id */
function tecnicoPublico(origen, id) {
  const u = id ? origen.obtener('usuarios', id) : null;
  return u ? { nombre: String(u.nombre).split(' ')[0], iniciales: u.iniciales ?? String(u.nombre).slice(0, 1) } : null;
}

/** @param {any} a */
const acuarioPublico = (a) => (a ? { nombre: a.nombre, tipo: a.tipo, litros: a.litros } : null);

/** @param {any} cliente */
const direccionDe = (cliente) => [cliente?.direccion, cliente?.barrio].filter(Boolean).join(', ');

/** Franja de una hora para agrupar los cupos. @param {string} inicio @param {any} aj */
function franjaDe(inicio, aj) {
  const corte = aj['horarios.turnos']?.tarde?.inicio ?? '13:00';
  return horaCivil(inicio) < corte ? 'manana' : 'tarde';
}

/**
 * Cupos agrupados por día, un cupo por hora (prefiere el técnico con visitas cerca del cliente).
 * Nunca expone a qué cita está cerca: solo que lo está.
 * @param {{inicio:string, fin:string, tecnicoId:string, cercaDe?:string|null}[]} cupos @param {any} origen @param {any} aj
 */
function agruparCupos(cupos, origen, aj) {
  /** @type {Map<string, any>} */
  const porInicio = new Map();
  for (const c of cupos) {
    const previo = porInicio.get(c.inicio);
    if (!previo || (!previo.cercaDe && c.cercaDe)) porInicio.set(c.inicio, c);
  }
  /** @type {Map<string, any>} */
  const dias = new Map();
  for (const c of [...porInicio.values()].sort((x, y) => compararInstantes(x.inicio, y.inicio))) {
    const fecha = diaCivil(c.inicio);
    if (!dias.has(fecha)) dias.set(fecha, { fecha, cerca: false, cupos: [] });
    const d = dias.get(fecha);
    d.cerca = d.cerca || !!c.cercaDe;
    d.cupos.push({ inicio: c.inicio, fin: c.fin, tecnicoId: c.tecnicoId, tecnico: tecnicoPublico(origen, c.tecnicoId)?.nombre ?? null, franja: franjaDe(c.inicio, aj), cerca: !!c.cercaDe });
  }
  return [...dias.values()];
}

/** @param {any} valor @param {any} tipo */
function valorPublico(valor, tipo) {
  if (!valor) return null;
  return {
    financiacion: valor.financiacion,
    valor: valor.valor ?? 0,
    aCotizar: !!valor.aCotizar,
    detalle: (valor.detalle || []).map((/** @type {any} */ d) => ({ concepto: d.concepto, valor: d.valor })),
    tarifas: (tipo?.tarifas || []).filter((/** @type {any} */ x) => x.precio != null).map((/** @type {any} */ x) => ({ hastaLitros: x.hastaLitros, precio: x.precio })),
  };
}

/**
 * Visita ligada a un enlace de reserva. `porEnlace` la encuentra si el enlace apunta a la cita o a la
 * solicitud; si apuntaba a un acuario o a la lista de espera, es la que nació de ese enlace.
 * @param {any} origen @param {any} enlace @param {any} info
 */
function citaDelEnlace(origen, enlace, info) {
  if (info.cita) return info.cita;
  const ref = String(enlace.referenciaId || '');
  if (ref.startsWith('CIT-')) return referenciaPropia(origen, enlace, 'citas');
  if (enlace.estado !== 'usado') return null;
  // La visita que se reservó con este mismo enlace (la cita guarda el enlace con que nació).
  const propia = origen.consultar('citas', { indice: 'clienteId', valor: enlace.clienteId, filtro: (c) => c.enlaceId === enlace.id, orden: '-creadoEn', limite: 1 })[0];
  if (propia) return propia;
  // Citas anteriores a esa marca: la PRIMERA reservada por enlace tras emitirlo (no una visita posterior).
  const acuarios = new Set((info.acuarios || []).map((/** @type {any} */ a) => a.id));
  return origen.consultar('citas', {
    indice: 'clienteId', valor: enlace.clienteId,
    filtro: (c) => !c.enlaceId && ['enlace', 'lista-espera'].includes(c.origen) && compararInstantes(c.creadoEn, enlace.emitidoEn) >= 0
      && (!acuarios.size || c.acuarioIds.some((/** @type {string} */ a) => acuarios.has(a))),
    orden: 'creadoEn', limite: 1,
  })[0] ?? null;
}

/**
 * Token con el que se gestiona la cita: el del propio enlace si el servicio de agenda la reconoce; si
 * no, el enlace «Mi cita» que se emitió al confirmarla (mismo cliente, misma visita).
 * @param {any} origen @param {any} enlace @param {any} info @param {any} cita
 */
function tokenGestion(origen, enlace, info, cita) {
  if (info.cita && info.cita.id === cita.id) return enlace.token;
  const mia = origen.consultar('enlaces', { indice: 'clienteId', valor: enlace.clienteId, filtro: (e) => e.tipo === 'reserva' && e.referenciaId === cita.id && e.estado === 'vigente', orden: '-emitidoEn', limite: 1 })[0];
  return mia?.token ?? null;
}

/** @param {any} origen @param {any} cita @param {any} aj @param {string} ahora */
function citaPublica(origen, cita, aj, ahora) {
  const tipo = origen.obtener('tiposServicio', cita.tipoServicioId);
  const cliente = origen.obtener('clientes', cita.clienteId);
  const horas = aj['servicios.cambioHastaHoras'] ?? 24;
  const limite = sumarMinutos(cita.inicio, -horas * 60);
  const cambiable = CAMBIABLES.includes(cita.estado);
  return {
    inicio: cita.inicio, fin: cita.fin, estado: cita.estado, duracionMin: diferenciaMinutos(cita.inicio, cita.fin),
    servicio: tipo ? { nombre: tipo.nombre, tipo: tipo.tipo } : null,
    acuarios: (cita.acuarioIds || []).map((/** @type {string} */ id) => acuarioPublico(origen.obtener('acuarios', id))).filter(Boolean),
    tecnico: tecnicoPublico(origen, cita.tecnicoId),
    direccion: cita.direccion || direccionDe(cliente), notasAcceso: cita.notasAcceso ?? null,
    financiacion: cita.financiacion, valor: cita.valor ?? 0, motivo: cita.estado === 'cancelada' ? (cita.motivo ?? null) : null,
    cambiarHasta: cambiable ? limite : null,
    puedeCambiar: cambiable && antes(ahora, limite),
  };
}

/** Anota en la hoja de vida un cambio de autorización hecho por el cliente. @param {any} t */
function anotarHojaDeVida(t, accion, clienteId, antesDe, despues, motivo) {
  t.insertar('auditoria', { instante: t.ahora, actorId: null, rol: null, accion, entidad: 'clientes', entidadId: clienteId, antes: antesDe, despues, motivo });
}

// ─────────────────────────────────────────────────────────────────────────────
// Reserva
// ─────────────────────────────────────────────────────────────────────────────

/** @param {any} ctx @param {any} origen @param {string} token */
function datosReserva(ctx, origen, token) {
  const v = validar(ctx, origen, token, 'reserva');
  if (!v.enlace) return { estado: 'inexistente' };
  const agenda = servicio(ctx, 'agenda');
  const aj = ctx.ajustes();
  const info = agenda.porEnlace(origen, v.enlace.token, ctx.ahora);
  const cita = citaDelEnlace(origen, v.enlace, info);
  const cliente = v.cliente;
  const tienda = aj['tienda.nombre'] ?? 'MR. PEZ';

  // Sin datos si el enlace no sirve y no hay visita que mostrar.
  const hayCita = cita && (ACTIVAS.includes(cita.estado) || cita.estado === 'cancelada' || cita.estado === 'realizada');
  if (v.estado !== 'vigente' && !(hayCita && v.estado !== 'vencido')) {
    return { estado: v.estado === 'anulado' ? 'anulado' : v.estado, tienda };
  }

  const base = {
    tienda,
    nombre: nombreCorto(cliente),
    servicio: info.tipoServicio ? { nombre: info.tipoServicio.nombre, tipo: info.tipoServicio.tipo } : null,
    acuarios: (info.acuarios || []).map(acuarioPublico),
    direccion: { texto: direccionDe(cliente), verificada: !!cliente.direccionVerificada },
    cambioHastaHoras: aj['servicios.cambioHastaHoras'] ?? 24,
  };

  if (hayCita) {
    const publica = citaPublica(origen, cita, aj, ctx.ahora);
    // Dirección e indicaciones solo mientras la visita está por hacerse y el enlace no fue anulado:
    // un enlace viejo (visita cancelada o realizada) ya no las revela.
    if (v.estado === 'anulado' || !ACTIVAS.includes(cita.estado)) {
      publica.direccion = null; publica.notasAcceso = null;
      base.direccion = { texto: null, verificada: !!cliente.direccionVerificada };
    }
    const gestion = publica.puedeCambiar ? tokenGestion(origen, v.enlace, info, cita) : null;
    let dias = [];
    if (gestion) {
      const anticipacionMin = (aj['servicios.anticipacionMinHoras'] ?? 0) * 60;
      const hoy = diaCivil(ctx.ahora);
      const { cupos } = agenda.cupos(origen, {
        tipoServicioId: cita.tipoServicioId, acuarioIds: cita.acuarioIds, zonaId: cita.zonaId ?? null, desde: hoy, hasta: sumarDias(hoy, DIAS_RESERVA),
        tecnicoId: cita.tecnicoId, excluirCitaId: cita.id, anticipacionMin, ahora: ctx.ahora, duracionMin: diferenciaMinutos(cita.inicio, cita.fin),
      });
      dias = agruparCupos(cupos.filter((c) => c.inicio !== cita.inicio), origen, aj);
    }
    const estado = cita.estado === 'cancelada' ? 'cancelada' : cita.estado === 'realizada' ? 'realizada' : 'reservada';
    return { ...base, estado, cita: { ...publica, puedeCambiar: publica.puedeCambiar && !!gestion }, dias, valor: null, espera: null };
  }

  const espera = info.espera && ['esperando', 'ofrecida'].includes(info.espera.estado) ? info.espera
    : origen.consultar('espera', { filtro: (e) => e.clienteId === cliente.id && e.tipoServicioId === info.tipoServicio?.id && ['esperando', 'ofrecida'].includes(e.estado), limite: 1 })[0] ?? null;
  return {
    ...base,
    estado: info.direccionEnRevision ? 'direccion-en-revision' : 'vigente',
    vigenteHasta: v.enlace.validoHasta ?? null,
    duracionMin: info.cupos?.[0] ? diferenciaMinutos(info.cupos[0].inicio, info.cupos[0].fin) : null,
    valor: valorPublico(info.valor, info.tipoServicio),
    incluido: !!info.incluido,
    dias: agruparCupos(info.cupos || [], origen, aj),
    espera: espera ? { estado: espera.estado, preferencia: espera.preferencia, ofertaHasta: espera.ofertaHasta ?? null } : null,
    cita: null,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Reporte
// ─────────────────────────────────────────────────────────────────────────────

/** @param {any} origen @param {string[]} ids */
function fotosDe(origen, ids) {
  return (ids || []).map((id) => origen.obtener('archivos', id)).filter((a) => a && a.estado !== 'fallido' && a.clave)
    .map((a) => ({ url: a.clave, nombre: a.nombre }));
}

/** @param {any} ctx @param {any} origen @param {string} token */
function datosReporte(ctx, origen, token) {
  const v = validar(ctx, origen, token, 'reporte');
  const aj = ctx.ajustes();
  const tienda = aj['tienda.nombre'] ?? 'MR. PEZ';
  if (!v.enlace) return { estado: 'inexistente', tienda };
  if (v.estado !== 'vigente') return { estado: v.estado, tienda };
  const r = v.enlace.referenciaId ? origen.obtener('reportes', v.enlace.referenciaId) : null;
  const cita = r ? origen.obtener('citas', r.citaId) : null;
  if (!r || !cita || cita.clienteId !== v.enlace.clienteId || !['enviado', 'entregado'].includes(r.estado)) return { estado: 'inexistente', tienda };
  const cliente = v.cliente;
  const acuario = r.acuarioId ? origen.obtener('acuarios', r.acuarioId) : null;
  const tipo = origen.obtener('tiposServicio', cita.tipoServicioId);
  const fecha = r.llegadaEn ?? cita.inicio;

  // Evolución del agua de este acuario hasta esta visita (las últimas ocho mediciones).
  const serie = r.acuarioId ? origen.consultar('reportes', {
    indice: 'acuarioId', valor: r.acuarioId,
    filtro: (x) => x.resultado === 'realizado' && x.parametros && Object.keys(x.parametros).length && ['enviado', 'entregado'].includes(x.estado) && compararInstantes(x.llegadaEn ?? x.creadoEn, fecha) <= 0,
  }).map((x) => ({ fecha: diaCivil(x.llegadaEn ?? x.creadoEn), parametros: x.parametros }))
    .sort((a, b) => a.fecha.localeCompare(b.fecha)).slice(-8) : [];

  const pedidos = new Set((r.productosPedidos || []).map((/** @type {any} */ p) => p.productoId));
  const productos = (r.productosSugeridos || []).map((/** @type {any} */ p) => {
    const prod = origen.obtener('productos', p.productoId);
    return prod && prod.activo !== false ? { id: prod.id, nombre: prod.nombre, precio: prod.precio ?? null, motivo: p.motivo, pedido: pedidos.has(prod.id) } : null;
  }).filter(Boolean);

  // Próxima visita: la que ya está agendada, el enlace para elegirla o la fecha sugerida.
  const proximaFecha = r.frecuenciaRecomendadaDias ? sumarDias(diaCivil(r.salidaEn ?? fecha), r.frecuenciaRecomendadaDias) : null;
  const agendada = r.acuarioId ? origen.consultar('citas', {
    indice: 'clienteId', valor: cliente.id,
    filtro: (c) => c.id !== cita.id && CAMBIABLES.includes(c.estado) && c.acuarioIds.includes(r.acuarioId) && antes(ctx.ahora, c.inicio),
    orden: 'inicio', limite: 1,
  })[0] : null;
  let urlReserva = null;
  if (!agendada && r.resultado === 'realizado' && r.acuarioId) {
    const enlace = origen.consultar('enlaces', {
      indice: 'clienteId', valor: cliente.id,
      filtro: (e) => {
        if (e.tipo !== 'reserva' || estadoEnlace(e, ctx.ahora) !== 'vigente') return false;
        const ref = String(e.referenciaId || '');
        if (ref === r.acuarioId) return true;
        if (ref.startsWith('SOL-')) return !!origen.obtener('solicitudes', ref)?.acuarioIds?.includes(r.acuarioId);
        if (ref.startsWith('ESP-')) return !!origen.obtener('espera', ref)?.acuarioIds?.includes(r.acuarioId);
        return false;
      },
      orden: '-emitidoEn', limite: 1,
    })[0];
    if (enlace) urlReserva = urlEnlace(enlace);
  }
  const miCita = agendada ? origen.consultar('enlaces', { indice: 'clienteId', valor: cliente.id, filtro: (e) => e.tipo === 'reserva' && e.referenciaId === agendada.id && estadoEnlace(e, ctx.ahora) === 'vigente', limite: 1 })[0] : null;

  return {
    estado: 'vigente',
    tienda,
    nombre: nombreCorto(cliente),
    fecha,
    servicio: tipo ? { nombre: tipo.nombre, tipo: tipo.tipo } : null,
    tecnico: tecnicoPublico(origen, r.tecnicoId),
    acuario: acuarioPublico(acuario),
    resultado: r.resultado,
    motivoFallo: r.resultado === 'fallido' ? (r.motivoFallo ?? null) : null,
    estadoInicial: r.estadoInicial || null,
    actividades: r.actividades || [],
    checklist: (r.checklist || []).map((/** @type {any} */ c) => ({ item: c.item, ok: !!c.ok, nota: c.nota ?? null })),
    parametros: r.parametros || {},
    rangos: aj['reportes.rangosParametros'] ?? {},
    serie,
    recomendaciones: r.recomendaciones || null,
    productos,
    fotos: { antes: fotosDe(origen, r.fotos?.antes), despues: fotosDe(origen, r.fotos?.despues) },
    frecuenciaRecomendadaDias: r.frecuenciaRecomendadaDias ?? null,
    proxima: {
      fechaSugerida: proximaFecha,
      agendada: agendada ? { inicio: agendada.inicio, url: miCita ? urlEnlace(miCita) : null } : null,
      urlReserva,
    },
    conformidad: r.conformidad ? { nombre: r.conformidad.nombre } : null,
    encuesta: r.encuesta ? { respuesta: r.encuesta.respuesta, comentario: r.encuesta.comentario ?? null, en: r.encuesta.en } : null,
    opcionesEncuesta: aj['reportes.encuesta']?.opciones ?? ['Excelente', 'Bien', 'Mejorable'],
  };
}

/** Reporte del enlace para un comando. @param {any} ctx @param {any} t @param {string} token */
function reporteParaComando(ctx, t, token) {
  const v = validar(ctx, t, token, 'reporte');
  if (!v.enlace || v.estado !== 'vigente') throw errorEnlace(ctx, v.estado);
  const r = v.enlace.referenciaId ? t.obtener('reportes', v.enlace.referenciaId) : null;
  const cita = r ? t.obtener('citas', r.citaId) : null;
  if (!r || !cita || cita.clienteId !== v.enlace.clienteId) throw errorEnlace(ctx, 'inexistente');
  return { reporte: r, cita, cliente: v.cliente, enlace: v.enlace };
}

// ─────────────────────────────────────────────────────────────────────────────
// Preferencias
// ─────────────────────────────────────────────────────────────────────────────

/** @param {any} c */
const consentimientoPublico = (c) => ({ estado: c?.estado ?? 'sin-registro', fecha: c?.fecha ?? null, origen: c?.origen ?? null });

/** @param {any} ctx @param {any} origen @param {string} token */
function datosPreferencias(ctx, origen, token) {
  const v = validar(ctx, origen, token, 'preferencias');
  const tienda = ctx.ajuste('tienda.nombre') ?? 'MR. PEZ';
  if (!v.enlace) return { estado: 'inexistente', tienda };
  if (v.estado !== 'vigente') return { estado: v.estado, tienda };
  const c = v.cliente;
  const citaEnCurso = origen.consultar('citas', { indice: 'clienteId', valor: c.id, filtro: (x) => ACTIVAS.includes(x.estado) && antes(ctx.ahora, x.fin), orden: 'inicio', limite: 1 })[0];
  return {
    estado: 'vigente',
    tienda,
    nombre: nombreCorto(c),
    servicio: consentimientoPublico(c.consentimientos?.servicio),
    promociones: consentimientoPublico(c.consentimientos?.promociones),
    baja: c.baja ?? null,
    citaEnCurso: citaEnCurso ? { inicio: citaEnCurso.inicio } : null,
    maxPromocionesMes: ctx.ajuste('mensajeria.maxPublicidadPorMes') ?? null,
  };
}

/**
 * Bono personal (de cumpleaños u otro) por su enlace. Con el enlace vigente devuelve el código, el
 * porcentaje y la vigencia; el estado del bono lo decide el núcleo (`estadoBono`).
 * @param {any} ctx @param {any} origen @param {any} token
 */
function datosBono(ctx, origen, token) {
  const v = validar(ctx, origen, token, 'bono');
  const tienda = ctx.ajuste('tienda.nombre') ?? 'MR. PEZ';
  if (!v.enlace) return { estado: 'inexistente', tienda };
  if (v.estado !== 'vigente') return { estado: v.estado === 'usado' ? 'vigente' : v.estado, tienda };
  const b = v.enlace.referenciaId ? origen.obtener('bonos', v.enlace.referenciaId) : null;
  if (!b || b.clienteId !== v.cliente.id) return { estado: 'inexistente', tienda };
  return {
    estado: 'vigente',
    tienda,
    ciudad: ctx.ajuste('tienda.ciudad') ?? null,
    nombre: nombreCorto(v.cliente),
    bono: {
      codigo: b.codigo, porcentaje: b.porcentaje, motivo: b.motivo, emitidoEn: b.emitidoEn, validoHasta: b.validoHasta,
      estado: estadoBono(b, ctx.ahora), canjeadoEn: b.estado === 'canjeado' ? (b.canjeadoEn ?? null) : null,
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Recurso
// ─────────────────────────────────────────────────────────────────────────────

export default definirRecurso('publico', {
  consultas: {
    async reserva({ token } = {}, ctx) {
      return datosReserva(ctx, ctx.almacen, token);
    },
    async reporte({ token } = {}, ctx) {
      return datosReporte(ctx, ctx.almacen, token);
    },
    async preferencias({ token } = {}, ctx) {
      return datosPreferencias(ctx, ctx.almacen, token);
    },
    async bono({ token } = {}, ctx) {
      return datosBono(ctx, ctx.almacen, token);
    },
  },

  comandos: {
    async reservar({ token, inicio, tecnicoId, notas } = {}, ctx) {
      if (!inicio || typeof inicio !== 'string') throw ctx.error('VALIDACION', 'Elige el día y la hora de tu visita.');
      const agenda = servicio(ctx, 'agenda');
      return txCliente(ctx, async (/** @type {any} */ t) => {
        const v = validar(ctx, t, token, 'reserva');
        if (!v.enlace) throw errorEnlace(ctx, 'inexistente');
        const { cita } = await agenda.reservarPorEnlace(t, { token: v.enlace.token, inicio, tecnicoId: tecnicoId ?? null });
        const texto = typeof notas === 'string' ? notas.trim().slice(0, 280) : '';
        const final = texto ? t.actualizar('citas', cita.id, { notasAcceso: texto }) : cita;
        ctx.auditar({ accion: 'publico.reservar', entidad: 'citas', entidadId: cita.id, despues: { inicio: final.inicio }, motivo: 'Reservó desde su enlace personal', nombre: v.cliente.nombre });
        const mensaje = t.consultar('mensajes', { filtro: (m) => m.origenId === cita.id, orden: '-creadoEn', limite: 1 })[0] ?? null;
        return { cita: citaPublica(t, final, ctx.ajustes(), t.ahora), mensaje: mensaje ? { estado: mensaje.estado } : null };
      });
    },

    async cambiarCita({ token, accion, inicio } = {}, ctx) {
      if (!['reprogramar', 'cancelar'].includes(accion)) throw ctx.error('VALIDACION', 'Elige si quieres cambiar la fecha o cancelar la visita.');
      if (accion === 'reprogramar' && (!inicio || typeof inicio !== 'string')) throw ctx.error('VALIDACION', 'Elige la nueva fecha y hora.');
      const agenda = servicio(ctx, 'agenda');
      return txCliente(ctx, async (/** @type {any} */ t) => {
        const v = validar(ctx, t, token, 'reserva');
        if (!v.enlace || !['vigente', 'usado'].includes(v.estado)) throw errorEnlace(ctx, v.estado);
        const info = agenda.porEnlace(t, v.enlace.token, t.ahora);
        const cita = citaDelEnlace(t, v.enlace, info);
        if (!cita || !CAMBIABLES.includes(cita.estado)) throw ctx.error('REGLA', 'No hay una visita por cambiar con este enlace.');
        const gestion = tokenGestion(t, v.enlace, info, cita);
        if (!gestion) throw ctx.error('REGLA', 'Esta visita ya no se puede cambiar desde aquí. Escríbenos por WhatsApp y te ayudamos.');
        const hecha = await agenda.cambiarPorEnlace(t, { token: gestion, accion, inicio });
        const final = t.obtener('citas', hecha.id ?? cita.id);
        ctx.auditar({
          accion: accion === 'cancelar' ? 'publico.cancelar' : 'publico.reprogramar', entidad: 'citas', entidadId: cita.id,
          antes: { inicio: cita.inicio, estado: cita.estado }, despues: { inicio: final.inicio, estado: final.estado },
          motivo: accion === 'cancelar' ? 'Canceló desde su enlace personal' : 'Cambió la fecha desde su enlace personal', nombre: v.cliente.nombre,
        });
        return citaPublica(t, final, ctx.ajustes(), t.ahora);
      });
    },

    async unirseEspera({ token, preferencia } = {}, ctx) {
      const agenda = servicio(ctx, 'agenda');
      const pref = preferencia && typeof preferencia === 'object' ? preferencia : {};
      const limpia = {
        dias: Array.isArray(pref.dias) ? [...new Set(pref.dias.map(Number).filter((d) => d >= 1 && d <= 6))].sort() : [],
        franja: ['manana', 'tarde'].includes(pref.franja) ? pref.franja : null,
      };
      return txCliente(ctx, (/** @type {any} */ t) => {
        const v = validar(ctx, t, token, 'reserva');
        if (!v.enlace || v.estado !== 'vigente') throw errorEnlace(ctx, v.estado);
        const e = agenda.unirseEsperaPorEnlace(t, { token: v.enlace.token, preferencia: limpia });
        ctx.auditar({ accion: 'publico.unirseEspera', entidad: 'espera', entidadId: e.id, despues: { preferencia: e.preferencia }, motivo: 'Se unió a la lista de espera desde su enlace', nombre: v.cliente.nombre });
        return { estado: e.estado, preferencia: e.preferencia };
      });
    },

    async responderEncuesta({ token, respuesta, comentario } = {}, ctx) {
      if (!RESPUESTAS.includes(respuesta)) throw ctx.error('VALIDACION', 'Elige una de las tres opciones.');
      const texto = typeof comentario === 'string' ? comentario.trim().slice(0, 500) : '';
      return txCliente(ctx, (/** @type {any} */ t) => {
        const { reporte, cliente } = reporteParaComando(ctx, t, token);
        const previa = reporte.encuesta ?? null;
        const encuesta = { respuesta, en: t.ahora, comentario: texto || (previa?.respuesta === respuesta ? previa?.comentario ?? null : null), origen: 'pagina' };
        t.actualizar('reportes', reporte.id, { encuesta });
        if (previa?.respuesta !== respuesta) t.emitir('encuesta.respondida', { reporteId: reporte.id, clienteId: cliente.id, respuesta });
        const alerta = String(ctx.ajuste('reportes.encuesta')?.alertaSi ?? 'Mejorable').toLowerCase();
        if (respuesta === alerta) {
          const tareas = ctx.servicios?.tareas;
          tareas?.crear(t, {
            tipo: 'encuesta-baja', titulo: `${cliente.nombre} calificó la visita como «Mejorable»`,
            detalle: encuesta.comentario ? `Comentó: «${encuesta.comentario}»` : 'No dejó comentario. Llámalo para saber qué pasó.',
            clienteId: cliente.id, referencia: { coleccion: 'reportes', id: reporte.id }, rolDestino: 'coordinacion', prioridad: 'alta',
            venceEn: sumarDias(t.ahora, 1), origen: 'automatica',
          });
          ctx.servicios?.notificaciones?.crear(t, {
            rol: 'coordinacion', tipo: 'respuesta', texto: `${cliente.nombre} calificó su visita como «Mejorable».`,
            enlace: `/servicios/reportes/${reporte.id}`, clave: `encuesta:${reporte.id}:mejorable`,
          });
        }
        ctx.auditar({ accion: 'publico.responderEncuesta', entidad: 'reportes', entidadId: reporte.id, antes: previa ? { respuesta: previa.respuesta } : null, despues: { respuesta }, motivo: 'Respondió la encuesta del reporte', nombre: cliente.nombre });
        return { respuesta, comentario: encuesta.comentario };
      });
    },

    async loQuiero({ token, productoId } = {}, ctx) {
      return txCliente(ctx, async (/** @type {any} */ t) => {
        const { reporte, cliente } = reporteParaComando(ctx, t, token);
        const sugerido = (reporte.productosSugeridos || []).find((/** @type {any} */ p) => p.productoId === productoId);
        const producto = sugerido ? t.obtener('productos', productoId) : null;
        if (!producto) throw ctx.error('VALIDACION', 'Ese producto no está entre las recomendaciones de tu visita.');
        const pedidos = reporte.productosPedidos || [];
        if (pedidos.some((/** @type {any} */ p) => p.productoId === productoId)) return { pedido: true, repetido: true };

        const tecnico = tecnicoPublico(t, reporte.tecnicoId)?.nombre ?? 'el técnico';
        const texto = `Hola, quiero ${producto.nombre} que me recomendó ${tecnico} en el reporte de la visita.`;
        // El pedido entra a la bandeja en la conversación de WhatsApp del cliente, marcado como hecho
        // desde la página: NO es un mensaje de WhatsApp, así que no abre la ventana de 24 horas (para
        // contestarle hace falta una plantilla o que el cliente escriba).
        let mensaje = null;
        const contacto = t.consultar('contactos', { indice: 'clienteId', valor: cliente.id, filtro: (c) => c.canal === 'whatsapp' && !c.sinWhatsapp })
          .sort((/** @type {any} */ a, /** @type {any} */ b) => Number(b.principal) - Number(a.principal))[0];
        if (contacto && ctx.servicios?.mensajeria?.recibir) {
          try {
            const referencia = `pagina.${crearToken(crearAzar(`publico|${reporte.id}|${productoId}|${t.ahora}`), 16)}`;
            const r = await ctx.servicios.mensajeria.recibir(t, {
              canal: contacto.canal, identificador: contacto.identificador, nombreVisible: contacto.nombreVisible ?? undefined,
              telefono: contacto.telefono ?? undefined, texto, referencia, via: 'pagina',
            });
            mensaje = r?.mensaje ?? null;
          } catch { mensaje = null; }
        }
        const fecha = formatoFecha(reporte.llegadaEn ?? reporte.creadoEn, 'dia');
        // UNA sola tarea para atención: la de tomar la conversación, enlazada a la conversación y al
        // producto. Sin conversación (cliente sin WhatsApp), una tarea de oportunidad sobre el reporte.
        const titulo = `${cliente.nombre} quiere ${producto.nombre}`;
        const detalle = `Lo pidió con «Lo quiero» en el reporte de la visita del ${fecha}${producto.precio ? ` (${formatoPesos(producto.precio)})` : ''}. Motivo del técnico: ${sugerido.motivo} Confírmale disponibilidad y cómo se lo entregamos.`;
        const conversacionId = mensaje?.conversacionId ?? null;
        const abierta = conversacionId ? t.consultar('tareas', { filtro: (/** @type {any} */ x) => x.tipo === 'tomar-conversacion' && x.referencia?.id === conversacionId && (x.estado === 'abierta' || x.estado === 'en-curso'), limite: 1 })[0] : null;
        if (abierta) {
          t.actualizar('tareas', abierta.id, { titulo, detalle, productoId, venceEn: abierta.venceEn ?? sumarDias(t.ahora, 1) });
          t.emitir('tarea.actualizada', { tareaId: abierta.id, estado: abierta.estado, asignadaA: abierta.asignadaA ?? null });
        } else {
          const tarea = ctx.servicios?.tareas?.crear(t, {
            tipo: conversacionId ? 'tomar-conversacion' : 'oportunidad', titulo, detalle, clienteId: cliente.id,
            referencia: conversacionId ? { coleccion: 'conversaciones', id: conversacionId } : { coleccion: 'reportes', id: reporte.id },
            rolDestino: 'atencion', prioridad: 'media', venceEn: sumarDias(t.ahora, 1), origen: 'automatica',
          });
          if (tarea) t.actualizar('tareas', tarea.id, { productoId });
        }
        t.actualizar('reportes', reporte.id, { productosPedidos: [...pedidos, { productoId, en: t.ahora, mensajeId: mensaje?.id ?? null }] });
        t.emitir('producto.solicitado', { reporteId: reporte.id, clienteId: cliente.id, productoId });
        ctx.auditar({ accion: 'publico.loQuiero', entidad: 'reportes', entidadId: reporte.id, despues: { productoId }, motivo: `Pidió ${producto.nombre} desde el reporte`, nombre: cliente.nombre });
        return { pedido: true, repetido: false };
      });
    },

    async guardarPreferencias({ token, servicio: quiereServicio, promociones, bajaTotal } = {}, ctx) {
      if (typeof quiereServicio !== 'boolean' && !bajaTotal) throw ctx.error('VALIDACION', 'Indica qué mensajes quieres recibir.');
      return txCliente(ctx, (/** @type {any} */ t) => {
        const v = validar(ctx, t, token, 'preferencias');
        if (!v.enlace || v.estado !== 'vigente') throw errorEnlace(ctx, v.estado);
        const c = t.obtener('clientes', v.cliente.id);
        const todo = !!bajaTotal || (!quiereServicio && !promociones);
        const quiere = { servicio: todo ? false : !!quiereServicio, promociones: todo ? false : !!promociones };
        const consentimientos = { ...c.consentimientos };
        /** @type {{proposito:string, estado:string}[]} */
        const cambios = [];
        for (const p of /** @type {const} */ (['servicio', 'promociones'])) {
          const estado = quiere[p] ? 'otorgado' : 'revocado';
          const actual = consentimientos[p]?.estado ?? 'sin-registro';
          if (actual === estado) continue;
          const evidencia = quiere[p]
            ? (p === 'servicio' ? 'Activó los mensajes de cuidados y servicio en su página de preferencias' : 'Activó las promociones en su página de preferencias')
            : (p === 'servicio' ? 'Desactivó los mensajes de cuidados y servicio en su página de preferencias' : 'Desactivó las promociones en su página de preferencias');
          consentimientos[p] = { estado, fecha: t.ahora, origen: ORIGEN_PAGINA, evidencia };
          cambios.push({ proposito: p, estado });
        }
        const baja = todo ? 'todo' : !quiere.promociones ? 'promociones' : null;
        const bajaAntes = c.baja ?? null;
        if (!cambios.length && baja === bajaAntes) return { cambios: 0, baja, servicio: quiere.servicio, promociones: quiere.promociones };
        t.actualizar('clientes', c.id, { consentimientos, baja });
        for (const ch of cambios) {
          anotarHojaDeVida(t, 'cliente.consentimiento', c.id, { proposito: ch.proposito, estado: c.consentimientos?.[ch.proposito]?.estado ?? 'sin-registro' },
            { proposito: ch.proposito, estado: ch.estado, origen: ORIGEN_PAGINA, evidencia: consentimientos[ch.proposito].evidencia }, 'Desde su página de preferencias');
          t.emitir('consentimiento.cambiado', { clienteId: c.id, proposito: ch.proposito, estado: ch.estado, origen: ORIGEN_PAGINA });
        }
        if (baja && baja !== bajaAntes) {
          const evidencia = baja === 'todo' ? 'Pidió no recibir ningún mensaje desde su página de preferencias' : 'Pidió no recibir promociones desde su página de preferencias';
          anotarHojaDeVida(t, 'cliente.baja', c.id, { baja: bajaAntes }, { baja, evidencia }, evidencia);
          t.emitir('baja.registrada', { clienteId: c.id, nivel: baja, origen: ORIGEN_PAGINA });
        }
        ctx.auditar({ accion: 'publico.guardarPreferencias', entidad: 'clientes', entidadId: c.id, antes: { baja: bajaAntes }, despues: { baja, ...quiere }, motivo: 'Cambió sus preferencias de contacto', nombre: c.nombre });
        return { cambios: cambios.length, baja, servicio: quiere.servicio, promociones: quiere.promociones };
      });
    },
  },
});
