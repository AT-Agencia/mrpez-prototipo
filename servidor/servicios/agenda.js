// @ts-check
/**
 * Servicio compartido `agenda` (PV-14). Toda escritura sobre citas, reportes, solicitudes, lista de
 * espera, planes y beneficios pasa por aquí, para que la API del equipo (PV-14), la vista del técnico
 * (PV-15) y las páginas del cliente (PV-16) apliquen las mismas reglas de `nucleo/agenda.js`.
 *
 * Fábrica: recibe `{almacen, planificador, ajustes, servicios}` y devuelve funciones `(t, datos)`.
 *
 * Reserva y cambios
 *   cupos(origen, {tipoServicioId, acuarioIds, zonaId?, desde, hasta, tecnicoId?, excluirCitaId?, anticipacionMin?, ahora})
 *     → {cupos: {inicio, fin, tecnicoId, cercaDe}[], duracionMin}
 *   reservar(t, {clienteId, acuarioIds, tipoServicioId, inicio, tecnicoId?, origen, solicitudId?, planId?, estado?,
 *     porCliente?, enlaceId?, avisar?}) → Cita
 *   reprogramar(t, {citaId, version?, inicio, tecnicoId?, porCliente?}) → {cita, avisos}
 *   cancelar(t, {citaId, version?, motivo, porCliente?, avisar?}) → Cita       (ofrece el cupo a la lista de espera)
 *   confirmar(t, {citaId}) → Cita
 * Visita (PV-15)
 *   marcarEstado(t, {citaId, estado: 'en-camino'|'en-curso'|'realizada'|'fallida', motivo?}) → Cita
 *   iniciarVisita(t, {citaId}) → {cita, reporte}      (en curso + borrador del reporte)
 *   cerrarVisita(t, {citaId, resultado: 'realizado'|'fallido', motivo?}) → {cita, reporte}   (programa el plazo)
 *   guardarReporte(t, {reporte, version?}) → Reporte
 *   enviarReporte(t, {id, version?}) → Reporte        (enlace público, mensaje y encuesta)
 * Enlace personal (PV-16)
 *   porEnlace(origen, token, ahora) → {estado, enlace, cliente, acuarios, tipoServicio, valor, incluido, cupos, direccionEnRevision, cita?, espera?}
 *   reservarPorEnlace(t, {token, inicio, tecnicoId}) → {cita, mensaje}
 *   cambiarPorEnlace(t, {token, accion: 'reprogramar'|'cancelar', inicio?}) → Cita
 *   unirseEsperaPorEnlace(t, {token, preferencia}) → EnEspera
 * Lista de espera y recordatorios
 *   ofrecerCupo(t, {inicio, tecnicoId, tipoServicioId, zonaId}, excluir?) → EnEspera|null
 *   programarRecordatorios(t, cita) · cancelarRecordatorios(t, cita)
 *
 * Mensajes al cliente: `servicios.mensajeria.enviar` (PV-11). Si el servicio no está registrado, la
 * acción se completa igual y el mensaje no se crea (los eventos de la cita sí se emiten).
 */
import {
  duracionVisita, valorServicio, cuposDisponibles, puedeCambiarCliente, recordatoriosCita,
  siguienteEnEspera, estadoBeneficio, coberturaDe,
} from '../../nucleo/agenda.js';
import { instante, diaCivil, horaCivil, sumarMinutos, sumarDias, compararInstantes, diferenciaMinutos } from '../../nucleo/tiempo.js';
import { formatoFecha, formatoHora } from '../../nucleo/formato.js';
import { errorApi } from '../api/base.js';
import enlacesPropios, { urlEnlace, referenciaPropia } from './enlaces.js';

/** Estados en los que la cita todavía puede moverse. */
export const CAMBIABLES = ['reservada', 'confirmada'];
/** Estados que ocupan la agenda. */
export const ACTIVAS = ['reservada', 'confirmada', 'en-camino', 'en-curso'];
/** Hora del recordatorio del día anterior si el ajuste `agenda.recordatorioDiaAnteriorHora` no la trae. */
export const HORA_RECORDATORIO_ANTERIOR = '18:00';

const antes = (/** @type {string} */ a, /** @type {string} */ b) => compararInstantes(a, b) < 0;
const igual = (/** @type {string} */ a, /** @type {string} */ b) => compararInstantes(a, b) === 0;

/** Nombre de pila para el saludo. @param {any} cliente */
/** «8:00 a. m..» → «8:00 a. m.» cuando una hora cierra la frase. @param {string} texto */
export const sinDoblePunto = (texto) => String(texto ?? '').replace(/([ap])\. m\.\./g, '$1. m.');

export function nombreCorto(cliente) {
  if (!cliente) return '';
  return cliente.tipo === 'empresa' ? cliente.nombre : String(cliente.nombre).split(' ')[0];
}

/** @param {any} tipo */
const nombreServicio = (tipo) => String(tipo?.nombre ?? 'visita').toLowerCase();

/**
 * @param {{almacen:any, planificador:any, ajustes:any, servicios:any}} deps
 */
export default function crearAgenda(deps) {
  const { planificador } = deps;
  const ajustes = () => deps.ajustes.todos();
  const enlaces = () => deps.servicios?.enlaces ?? enlacesPropios;

  // ── Utilidades ───────────────────────────────────────────────────────────

  /** @param {any} origen @param {string} col @param {string} id @param {string} [que] */
  function exigir(origen, col, id, que = 'El registro') {
    const r = id ? origen.obtener(col, id) : null;
    if (!r) throw errorApi('NO_ENCONTRADO', `${que} no existe o fue eliminado.`);
    return r;
  }

  /** Plantilla por clave, si WhatsApp la admite (aprobada o recategorizada). @param {any} t @param {string} clave */
  function plantilla(t, clave) {
    const p = t.consultar('plantillas', { filtro: (x) => x.clave === clave, limite: 1 })[0];
    return p && ['aprobada', 'recategorizada'].includes(p.estadoAprobacion) ? p : null;
  }

  /**
   * Mensaje al cliente con la mensajería de PV-11: plantilla aprobada si existe; si no, texto.
   * @param {any} t
   * @param {{clienteId:string, plantillaClave?:string, variables?:Record<string,any>, texto:string, claveEvento:string,
   *   origenId?:string|null, programadoPara?:string|null, proposito?:'servicio'|'promociones'}} m
   */
  async function avisar(t, m) {
    const mensajeria = deps.servicios?.mensajeria;
    if (!mensajeria?.enviar) return null;
    const p = m.plantillaClave ? plantilla(t, m.plantillaClave) : null;
    return (await mensajeria.enviar(t, {
      clienteId: m.clienteId,
      ...(p ? { plantillaId: p.id, variables: m.variables || {} } : { texto: sinDoblePunto(m.texto) }),
      proposito: m.proposito ?? 'servicio',
      origen: 'servicio',
      origenId: m.origenId ?? null,
      claveEvento: m.claveEvento,
      ...(m.programadoPara ? { programadoPara: m.programadoPara } : {}),
    })) ?? null;
  }

  /** Aviso interno. @param {any} t @param {any} datos */
  function notificar(t, datos) {
    const n = deps.servicios?.notificaciones;
    return n?.crear ? n.crear(t, datos) : null;
  }

  /** Técnicos activos. @param {any} origen */
  const tecnicos = (origen) => origen.consultar('usuarios', { indice: 'rol', valor: 'tecnico', filtro: (u) => u.activo !== false });

  /** Acuarios pedidos (deben ser del cliente). @param {any} origen @param {string[]} ids @param {string} [clienteId] */
  function acuariosDe(origen, ids, clienteId) {
    return (ids || []).map((id) => {
      const a = exigir(origen, 'acuarios', id, 'El acuario');
      if (clienteId && a.clienteId !== clienteId) throw errorApi('VALIDACION', 'Ese acuario no es de este cliente.');
      return a;
    });
  }

  /**
   * Minutos de traslado adicionales entre zonas (ajuste `agenda.trasladoEntreZonasMin`): con valor
   * mayor que cero, descarta los cupos que dejan menos margen frente a una visita de otra zona.
   * @param {{inicio:string, fin:string, tecnicoId:string}[]} cupos @param {any[]} citas @param {string|null} zonaId @param {Record<string,any>} aj
   */
  function filtrarEntreZonas(cupos, citas, zonaId, aj) {
    const extra = aj['agenda.trasladoEntreZonasMin'] ?? 0;
    if (!extra || !zonaId) return cupos;
    const base = aj['agenda.trasladoMin'] ?? 0;
    return cupos.filter((c) => !citas.some((x) => {
      if (x.tecnicoId !== c.tecnicoId || !x.zonaId || x.zonaId === zonaId || !ACTIVAS.includes(x.estado)) return false;
      const margen = base + extra;
      const despues = diferenciaMinutos(x.fin, c.inicio); // la nueva va después de x
      const antesDe = diferenciaMinutos(c.fin, x.inicio); // la nueva va antes de x
      return (despues >= 0 && despues < margen) || (antesDe >= 0 && antesDe < margen);
    }));
  }

  /**
   * Cupos libres para una visita.
   * @param {any} origen Transacción o almacén.
   * @param {{tipoServicioId:string, acuarioIds?:string[], zonaId?:string|null, desde:string, hasta:string, tecnicoId?:string|null,
   *   excluirCitaId?:string|null, anticipacionMin?:number, ahora:string, duracionMin?:number}} p
   */
  function cupos(origen, p) {
    const aj = ajustes();
    const tipo = exigir(origen, 'tiposServicio', p.tipoServicioId, 'El tipo de servicio');
    const acuarios = acuariosDe(origen, p.acuarioIds || []);
    const duracionMin = p.duracionMin ?? duracionVisita(tipo, acuarios, aj);
    const desde = p.desde.length === 10 ? instante(p.desde) : p.desde;
    const hasta = p.hasta.length === 10 ? instante(sumarDias(p.hasta, 1)) : p.hasta;
    const ids = new Set(tecnicos(origen).map((u) => u.id));
    const disponibilidad = origen.consultar('disponibilidad', {
      filtro: (d) => ids.has(d.tecnicoId) && antes(d.inicio, hasta) && antes(desde, d.fin),
    });
    const margen = sumarDias(desde, -1);
    const tope = sumarDias(hasta, 1);
    const citas = origen.consultar('citas', {
      filtro: (c) => c.id !== p.excluirCitaId && c.estado !== 'cancelada' && antes(c.inicio, tope) && antes(margen, c.fin),
    });
    let lista = cuposDisponibles({
      disponibilidad, citas, duracionMin, desde, hasta, zonaId: p.zonaId ?? null, ahora: p.ahora, ajustes: aj,
      ...(p.anticipacionMin !== undefined ? { anticipacionMin: p.anticipacionMin } : {}),
      ...(p.tecnicoId ? { tecnicoId: p.tecnicoId } : {}),
    });
    lista = filtrarEntreZonas(lista, citas, p.zonaId ?? null, aj);
    return { cupos: lista, duracionMin };
  }

  /** @param {any} t @param {any} cliente */
  function verificarCobertura(t, cliente) {
    const aj = ajustes();
    const zona = cliente.zonaId ? t.obtener('zonas', cliente.zonaId) : null;
    if (zona?.estado === 'fuera') throw errorApi('REGLA', `La dirección de ${cliente.nombre} está fuera de la zona de cobertura.`);
    if (aj['servicios.verificarDireccion'] !== false && !cliente.direccionVerificada) {
      throw errorApi('REGLA', `Verifica la dirección de ${cliente.nombre} antes de agendar la visita.`, { motivo: 'direccion-sin-verificar' });
    }
    return zona;
  }

  /** Beneficio de mantenimiento incluido vigente para los acuarios. @param {any} t @param {any} tipo @param {string} clienteId @param {string[]} acuarioIds */
  function beneficioPara(t, tipo, clienteId, acuarioIds) {
    if (tipo.tipo !== 'mantenimiento' || !tipo.incluidoPorKit) return null;
    return t.consultar('beneficios', {
      indice: 'clienteId', valor: clienteId,
      filtro: (b) => b.estado === 'disponible' && estadoBeneficio(b, t.ahora) === 'disponible' && acuarioIds.includes(b.acuarioId),
      orden: 'validoHasta', limite: 1,
    })[0] ?? null;
  }

  /** Plan activo de alguno de los acuarios. @param {any} t @param {string} clienteId @param {string[]} acuarioIds @param {string|null} [planId] */
  function planPara(t, clienteId, acuarioIds, planId) {
    if (planId) return t.obtener('planes', planId);
    return t.consultar('planes', { indice: 'clienteId', valor: clienteId, filtro: (p) => p.estado === 'activo' && acuarioIds.includes(p.acuarioId), limite: 1 })[0] ?? null;
  }

  // ── Recordatorios ────────────────────────────────────────────────────────

  /** Claves de los recordatorios de una cita para su inicio actual. @param {any} cita */
  function clavesRecordatorio(cita) {
    const sufijo = cita.inicio;
    return {
      'cliente-anterior': `recordatorio:${cita.id}:anterior:${sufijo}`,
      'cliente-dia': `recordatorio:${cita.id}:dia:${sufijo}`,
      'tecnico-antes': `recordatorio:${cita.id}:tecnico:${sufijo}`,
    };
  }

  /** Recordatorios de la cita: día anterior (`agenda.recordatorioDiaAnteriorHora`), mismo día y aviso al técnico. @param {any} cita */
  function recordatoriosDe(cita) {
    const aj = ajustes();
    const lista = recordatoriosCita(cita, aj).map((r) => ({ tipo: /** @type {string} */ (r.tipo), instante: r.instante }));
    const anterior = instante(sumarDias(diaCivil(cita.inicio), -1), aj['agenda.recordatorioDiaAnteriorHora'] ?? HORA_RECORDATORIO_ANTERIOR);
    if (CAMBIABLES.includes(cita.estado)) lista.unshift({ tipo: 'cliente-anterior', instante: anterior });
    return lista;
  }

  /** @param {any} t @param {any} cita */
  function programarRecordatorios(t, cita) {
    const claves = clavesRecordatorio(cita);
    const hechas = [];
    for (const r of recordatoriosDe(cita)) {
      if (!antes(t.ahora, r.instante)) continue;
      hechas.push(planificador.programar(t, { tipo: 'servicios.recordatorio', ejecutarEn: r.instante, clave: claves[r.tipo], datos: { citaId: cita.id, tipo: r.tipo, inicio: cita.inicio } }));
    }
    return hechas;
  }

  /** Anula los recordatorios pendientes (también los heredados del mundo generado). @param {any} t @param {any} cita */
  function cancelarRecordatorios(t, cita) {
    let n = 0;
    for (const clave of Object.values(clavesRecordatorio(cita))) if (planificador.cancelar(t, clave)) n += 1;
    for (const clave of [`recordatorio:${cita.id}:dia`, `recordatorio:${cita.id}:tecnico`]) if (planificador.cancelar(t, clave)) n += 1;
    return n;
  }

  // ── Mensajes de la cita ─────────────────────────────────────────────────

  /** Enlace «Mi cita» (reprogramar o cancelar) válido hasta el inicio. @param {any} t @param {any} cita */
  function enlaceCita(t, cita) {
    return enlaces().emitir(t, { tipo: 'reserva', clienteId: cita.clienteId, referenciaId: cita.id, validoHasta: cita.inicio, reutilizar: true });
  }

  /** @param {any} t @param {any} cita */
  function variablesCita(t, cita) {
    const cliente = t.obtener('clientes', cita.clienteId);
    const tipo = t.obtener('tiposServicio', cita.tipoServicioId);
    const tecnico = cita.tecnicoId ? t.obtener('usuarios', cita.tecnicoId) : null;
    return {
      cliente, tipo, tecnico,
      v: { nombre: nombreCorto(cliente), servicio: nombreServicio(tipo), fecha: formatoFecha(cita.inicio, 'larga'), hora: formatoHora(cita.inicio), tecnico: tecnico ? String(tecnico.nombre).split(' ')[0] : 'nuestro técnico' },
    };
  }

  /** Confirmación de la reserva con el enlace «Mi cita». @param {any} t @param {any} cita */
  async function avisarConfirmacion(t, cita) {
    const { v } = variablesCita(t, cita);
    const enlace = enlaceCita(t, cita);
    const url = urlEnlace(enlace);
    return avisar(t, {
      clienteId: cita.clienteId, plantillaClave: 'confirmacion-cita', variables: { ...v, enlace: url },
      texto: `Hola ${v.nombre}, quedó agendada tu visita de ${v.servicio} a las ${v.hora} del ${v.fecha}. Si necesitas cambiarla, hazlo desde este enlace: ${url}`,
      claveEvento: `cita:${cita.id}:confirmacion:${cita.inicio}`, origenId: cita.id,
    });
  }

  // ── Reservar ─────────────────────────────────────────────────────────────

  /**
   * @param {any} t
   * @param {{clienteId:string, acuarioIds?:string[], tipoServicioId:string, inicio:string, tecnicoId?:string|null,
   *   origen:'enlace'|'equipo'|'plan'|'lista-espera', solicitudId?:string|null, planId?:string|null,
   *   estado?:'reservada'|'confirmada', porCliente?:boolean, enlaceId?:string|null, avisar?:boolean}} d
   */
  async function reservar(t, d) {
    if (!d?.clienteId || !d.tipoServicioId || !d.inicio) throw errorApi('VALIDACION', 'Elige el cliente, el servicio y la hora de la visita.');
    if (!['enlace', 'equipo', 'plan', 'lista-espera'].includes(d.origen)) throw errorApi('VALIDACION', 'Origen de la reserva no válido.');
    const aj = ajustes();
    const cliente = exigir(t, 'clientes', d.clienteId, 'El cliente');
    const tipo = exigir(t, 'tiposServicio', d.tipoServicioId, 'El tipo de servicio');
    if (tipo.activo === false) throw errorApi('REGLA', 'Ese tipo de servicio no está activo.');
    const acuarioIds = d.acuarioIds || [];
    if (tipo.tipo === 'mantenimiento' && !acuarioIds.length) throw errorApi('VALIDACION', 'Elige al menos un acuario para el mantenimiento.');
    const acuarios = acuariosDe(t, acuarioIds, cliente.id);
    const zona = verificarCobertura(t, cliente);

    // La agenda ya tiene una visita activa del mismo cliente para esos acuarios.
    const repetida = t.consultar('citas', {
      indice: 'clienteId', valor: cliente.id,
      filtro: (c) => CAMBIABLES.includes(c.estado) && c.tipoServicioId === tipo.id && c.acuarioIds.some((/** @type {string} */ a) => acuarioIds.includes(a)) && antes(t.ahora, c.inicio),
      limite: 1,
    })[0];
    if (repetida && d.origen !== 'plan') {
      throw errorApi('REGLA', `${cliente.nombre} ya tiene una visita agendada para ese acuario el ${formatoFecha(repetida.inicio, 'larga')}. Reprográmala en lugar de crear otra.`, { citaId: repetida.id });
    }

    const anticipacionMin = d.porCliente ? (aj['servicios.anticipacionMinHoras'] ?? 0) * 60 : 0;
    const { cupos: libres, duracionMin } = cupos(t, {
      tipoServicioId: tipo.id, acuarioIds, zonaId: cliente.zonaId ?? null,
      desde: d.inicio, hasta: sumarMinutos(d.inicio, 1), tecnicoId: d.tecnicoId ?? null, anticipacionMin, ahora: t.ahora,
    });
    const enHora = libres.filter((c) => igual(c.inicio, d.inicio));
    const preferidos = enHora.filter((c) => {
      const u = t.obtener('usuarios', c.tecnicoId);
      return !cliente.zonaId || !u?.zonas?.length || u.zonas.includes(cliente.zonaId);
    });
    const cupo = preferidos[0] ?? enHora[0];
    if (!cupo) {
      const siguiente = cupos(t, {
        tipoServicioId: tipo.id, acuarioIds, zonaId: cliente.zonaId ?? null, desde: d.inicio, hasta: sumarDias(d.inicio, 7),
        tecnicoId: d.tecnicoId ?? null, anticipacionMin, ahora: t.ahora,
      }).cupos[0] ?? null;
      throw errorApi('REGLA', 'Ese horario ya no está disponible.', { motivo: 'cupo-ocupado', siguiente });
    }

    const plan = tipo.tipo === 'mantenimiento' ? planPara(t, cliente.id, acuarioIds, d.planId) : null;
    const beneficio = plan ? null : beneficioPara(t, tipo, cliente.id, acuarioIds);
    const valor = valorServicio(tipo, acuarios, plan || beneficio, aj);
    const estado = d.estado ?? (d.origen === 'equipo' || d.origen === 'lista-espera' ? 'confirmada' : 'reservada');
    const cita = t.insertar('citas', {
      clienteId: cliente.id, acuarioIds, tipoServicioId: tipo.id, tecnicoId: cupo.tecnicoId,
      inicio: cupo.inicio, fin: sumarMinutos(cupo.inicio, duracionMin), trasladoMin: aj['agenda.trasladoMin'] ?? 0,
      estado, motivo: null, origen: d.origen, financiacion: valor.financiacion, valor: valor.valor,
      direccion: [cliente.direccion, cliente.barrio].filter(Boolean).join(', ') || 'Dirección por confirmar',
      zonaId: cliente.zonaId ?? zona?.id ?? null, beneficioId: beneficio?.id ?? null, planId: plan?.id ?? null,
      solicitudId: d.solicitudId ?? null, enlaceId: d.enlaceId ?? null,
    });
    t.emitir('cita.reservada', { citaId: cita.id, clienteId: cliente.id, tecnicoId: cita.tecnicoId, inicio: cita.inicio, origen: d.origen });

    if (beneficio) {
      t.actualizar('beneficios', beneficio.id, { estado: 'reservado' });
      t.emitir('beneficio.actualizado', { beneficioId: beneficio.id, estado: 'reservado' });
    }

    // Solicitud: la indicada o la abierta del mismo cliente y acuario.
    const solicitud = d.solicitudId
      ? exigir(t, 'solicitudes', d.solicitudId, 'La solicitud')
      : t.consultar('solicitudes', { indice: 'clienteId', valor: cliente.id, filtro: (s) => ['nueva', 'por-agendar', 'en-espera'].includes(s.etapa) && s.tipoServicioId === tipo.id && (!acuarioIds.length || s.acuarioIds.some((/** @type {string} */ a) => acuarioIds.includes(a))), limite: 1 })[0];
    if (solicitud && solicitud.etapa !== 'agendada') {
      t.actualizar('solicitudes', solicitud.id, { etapa: 'agendada', citaId: cita.id });
      t.emitir('solicitud.movida', { solicitudId: solicitud.id, de: solicitud.etapa, a: 'agendada', motivo: null });
      if (!d.solicitudId) t.actualizar('citas', cita.id, { solicitudId: solicitud.id });
    }

    // Lista de espera: quien estaba esperando ese servicio queda asignado.
    for (const e of t.consultar('espera', { filtro: (x) => x.clienteId === cliente.id && x.tipoServicioId === tipo.id && ['esperando', 'ofrecida'].includes(x.estado) })) {
      t.actualizar('espera', e.id, { estado: 'asignada', ofertaHasta: null, cupoOfrecido: null });
      t.emitir('espera.actualizada', { esperaId: e.id, estado: 'asignada', citaId: cita.id });
      planificador.cancelar(t, `espera:${e.id}:vence`);
    }

    if (d.enlaceId) enlaces().marcarUsado(t, d.enlaceId);
    programarRecordatorios(t, cita);
    if (d.avisar !== false) await avisarConfirmacion(t, cita);
    return t.obtener('citas', cita.id);
  }

  // ── Reprogramar, cancelar, confirmar ─────────────────────────────────────

  /**
   * @param {any} t @param {{citaId:string, version?:number, inicio:string, tecnicoId?:string|null, porCliente?:boolean}} d
   */
  async function reprogramar(t, d) {
    const cita = exigir(t, 'citas', d.citaId, 'La visita');
    if (d.version !== undefined && d.version !== cita.version) throw errorApi('CONFLICTO_VERSION');
    if (!CAMBIABLES.includes(cita.estado)) throw errorApi('REGLA', 'Esta visita ya no se puede mover.');
    const aj = ajustes();
    if (d.porCliente) {
      const p = puedeCambiarCliente(cita, t.ahora, aj);
      if (!p.permitido) throw errorApi('REGLA', p.motivo);
    }
    const tecnicoId = d.tecnicoId ?? cita.tecnicoId;
    if (igual(d.inicio, cita.inicio) && tecnicoId === cita.tecnicoId) return { cita, avisos: [] };
    const duracionMin = diferenciaMinutos(cita.inicio, cita.fin);
    const anticipacionMin = d.porCliente ? (aj['servicios.anticipacionMinHoras'] ?? 0) * 60 : 0;
    const { cupos: libres } = cupos(t, {
      tipoServicioId: cita.tipoServicioId, acuarioIds: cita.acuarioIds, zonaId: cita.zonaId, desde: d.inicio, hasta: sumarMinutos(d.inicio, 1),
      tecnicoId, excluirCitaId: cita.id, anticipacionMin, ahora: t.ahora, duracionMin,
    });
    if (!libres.some((c) => igual(c.inicio, d.inicio))) {
      const u = tecnicoId ? t.obtener('usuarios', tecnicoId) : null;
      throw errorApi('REGLA', `${u ? String(u.nombre).split(' ')[0] : 'El técnico'} no tiene disponibilidad libre el ${formatoFecha(d.inicio, 'dia')}, ${formatoHora(d.inicio)}`, { motivo: 'cupo-ocupado' });
    }
    cancelarRecordatorios(t, cita);
    const anterior = cita.inicio;
    const tecnicoAnterior = cita.tecnicoId;
    const nueva = t.actualizar('citas', cita.id, { inicio: d.inicio, fin: sumarMinutos(d.inicio, duracionMin), tecnicoId }, cita.version);
    t.emitir('cita.reprogramada', { citaId: cita.id, inicioAnterior: anterior, inicio: nueva.inicio, tecnicoId: nueva.tecnicoId });
    programarRecordatorios(t, nueva);
    // El enlace «Mi cita» se amplía hasta el nuevo inicio.
    const enlace = enlaceCita(t, nueva);
    const { v, cliente } = variablesCita(t, nueva);
    const avisos = [];
    const m = await avisar(t, {
      clienteId: nueva.clienteId, plantillaClave: 'cita-reprogramada', variables: { ...v, enlace: urlEnlace(enlace) },
      texto: d.porCliente
        ? `Listo, ${v.nombre}: tu visita de ${v.servicio} quedó para el ${v.fecha} a las ${v.hora}.`
        : `Hola ${v.nombre}, movimos tu visita de ${v.servicio} al ${v.fecha} a las ${v.hora}. Si no te sirve, escríbenos por aquí o cámbiala desde tu enlace: ${urlEnlace(enlace)}`,
      claveEvento: `cita:${cita.id}:reprogramada:${nueva.inicio}`, origenId: cita.id,
    });
    if (m) avisos.push(m);
    if (tecnicoAnterior && tecnicoAnterior !== nueva.tecnicoId) {
      notificar(t, { usuarioId: tecnicoAnterior, tipo: 'asignacion', texto: `La visita a ${cliente?.nombre} (${formatoFecha(anterior, 'dia')}) pasó a otro técnico.`, enlace: '/tecnico', clave: `reasignada:${cita.id}:${nueva.inicio}:de` });
      notificar(t, { usuarioId: nueva.tecnicoId, tipo: 'asignacion', texto: `Te asignaron la visita a ${cliente?.nombre} (${formatoFecha(nueva.inicio, 'dia')}, ${formatoHora(nueva.inicio)})`, enlace: `/tecnico/visita/${cita.id}`, clave: `reasignada:${cita.id}:${nueva.inicio}:a` });
    } else if (nueva.tecnicoId) {
      notificar(t, { usuarioId: nueva.tecnicoId, tipo: 'asignacion', texto: `La visita a ${cliente?.nombre} cambió de hora: ${formatoFecha(nueva.inicio, 'dia')}, ${formatoHora(nueva.inicio)}`, enlace: `/tecnico/visita/${cita.id}`, clave: `reprogramada:${cita.id}:${nueva.inicio}` });
    }
    return { cita: t.obtener('citas', cita.id), avisos };
  }

  /**
   * @param {any} t @param {{citaId:string, version?:number, motivo?:string|null, porCliente?:boolean, avisar?:boolean, ofrecer?:boolean}} d
   */
  async function cancelar(t, d) {
    const cita = exigir(t, 'citas', d.citaId, 'La visita');
    if (d.version !== undefined && d.version !== cita.version) throw errorApi('CONFLICTO_VERSION');
    if (!CAMBIABLES.includes(cita.estado)) throw errorApi('REGLA', 'Esta visita ya no se puede cancelar.');
    if (d.porCliente) {
      const p = puedeCambiarCliente(cita, t.ahora, ajustes());
      if (!p.permitido) throw errorApi('REGLA', p.motivo);
    } else if (!d.motivo || !String(d.motivo).trim()) {
      throw errorApi('VALIDACION', 'Escribe el motivo de la cancelación.');
    }
    const motivo = d.motivo ? String(d.motivo).trim() : 'El cliente canceló desde su enlace';
    cancelarRecordatorios(t, cita);
    const hecha = t.actualizar('citas', cita.id, { estado: 'cancelada', motivo }, cita.version);
    t.emitir('cita.cancelada', { citaId: cita.id, clienteId: cita.clienteId, motivo, inicio: cita.inicio });
    if (cita.beneficioId) {
      const b = t.obtener('beneficios', cita.beneficioId);
      if (b?.estado === 'reservado') {
        const estado = estadoBeneficio({ ...b, estado: 'disponible' }, t.ahora);
        t.actualizar('beneficios', b.id, { estado });
        t.emitir('beneficio.actualizado', { beneficioId: b.id, estado });
      }
    }
    if (cita.solicitudId) {
      const s = t.obtener('solicitudes', cita.solicitudId);
      if (s && s.etapa === 'agendada' && s.citaId === cita.id) {
        t.actualizar('solicitudes', s.id, { etapa: 'por-agendar', citaId: null });
        t.emitir('solicitud.movida', { solicitudId: s.id, de: 'agendada', a: 'por-agendar', motivo });
      }
    }
    enlaces().anular(t, { clienteId: cita.clienteId, tipo: 'reserva', referenciaId: cita.id });
    if (d.avisar !== false) {
      const { v } = variablesCita(t, cita);
      await avisar(t, {
        clienteId: cita.clienteId, plantillaClave: 'cita-cancelada', variables: { nombre: v.nombre, servicio: v.servicio, fecha: v.fecha },
        texto: d.porCliente
          ? `Listo, ${v.nombre}: cancelamos tu visita del ${v.fecha}. Cuando quieras otra fecha, escríbenos por aquí.`
          : `Hola ${v.nombre}, tuvimos que cancelar tu visita de ${v.servicio} del ${v.fecha}. Escríbenos por aquí y te ayudamos a elegir otra fecha.`,
        claveEvento: `cita:${cita.id}:cancelada`, origenId: cita.id,
      });
    }
    if (cita.tecnicoId) {
      const cliente = t.obtener('clientes', cita.clienteId);
      notificar(t, { usuarioId: cita.tecnicoId, tipo: 'asignacion', texto: `Se canceló la visita a ${cliente?.nombre} (${formatoFecha(cita.inicio, 'dia')}, ${formatoHora(cita.inicio)})`, enlace: '/tecnico', clave: `cancelada:${cita.id}` });
    }
    if (d.ofrecer !== false) await ofrecerCupo(t, { inicio: cita.inicio, tecnicoId: cita.tecnicoId, tipoServicioId: cita.tipoServicioId, zonaId: cita.zonaId });
    return hecha;
  }

  /** @param {any} t @param {{citaId:string}} d */
  function confirmar(t, d) {
    const cita = exigir(t, 'citas', d.citaId, 'La visita');
    if (cita.estado === 'confirmada') return cita;
    if (cita.estado !== 'reservada') throw errorApi('REGLA', 'Solo se confirman las visitas por confirmar.');
    const hecha = t.actualizar('citas', cita.id, { estado: 'confirmada' });
    t.emitir('cita.estado-cambiado', { citaId: cita.id, de: 'reservada', a: 'confirmada' });
    if (cita.planId) {
      const plan = t.obtener('planes', cita.planId);
      if (plan?.cupoRetenidoHasta) {
        t.actualizar('planes', plan.id, { cupoRetenidoHasta: null });
        t.emitir('plan.actualizado', { planId: plan.id, clienteId: plan.clienteId, estado: plan.estado });
        planificador.cancelar(t, `plan:${plan.id}:${plan.proximaVisita}:liberar`);
      }
    }
    return hecha;
  }

  // ── Lista de espera ──────────────────────────────────────────────────────

  /**
   * Ofrece un cupo liberado al primero compatible de la lista de espera.
   * @param {any} t @param {{inicio:string, tecnicoId:string|null, tipoServicioId:string, zonaId:string|null}} cupo
   * @param {string[]} [excluir] ids de espera que ya lo rechazaron o dejaron vencer
   */
  async function ofrecerCupo(t, cupo, excluir = []) {
    const aj = ajustes();
    if (!antes(sumarMinutos(t.ahora, 60), cupo.inicio)) return null;
    let lista = t.consultar('espera', { indice: 'estado', valor: 'esperando', filtro: (e) => !excluir.includes(e.id) });
    for (let intento = 0; intento < 5 && lista.length; intento += 1) {
      const candidato = siguienteEnEspera(lista, cupo);
      if (!candidato) return null;
      lista = lista.filter((e) => e.id !== candidato.id);
      const cliente = t.obtener('clientes', candidato.clienteId);
      if (!cliente || cliente.baja === 'todo') continue;
      const zona = cliente.zonaId ? t.obtener('zonas', cliente.zonaId) : null;
      if (zona?.estado === 'fuera' || (aj['servicios.verificarDireccion'] !== false && !cliente.direccionVerificada)) continue;
      const dia = diaCivil(cupo.inicio);
      const { cupos: libres } = cupos(t, {
        tipoServicioId: candidato.tipoServicioId, acuarioIds: candidato.acuarioIds, zonaId: cliente.zonaId ?? null,
        desde: cupo.inicio, hasta: instante(sumarDias(dia, 1)), tecnicoId: cupo.tecnicoId, anticipacionMin: 60, ahora: t.ahora,
      });
      const elegido = libres.find((c) => igual(c.inicio, cupo.inicio)) ?? libres[0];
      if (!elegido) continue;
      const ofertaHasta = sumarMinutos(t.ahora, (aj['agenda.esperaOfertaHoras'] ?? 2) * 60);
      const oferta = t.actualizar('espera', candidato.id, { estado: 'ofrecida', ofertaHasta, cupoOfrecido: { inicio: elegido.inicio, tecnicoId: elegido.tecnicoId } });
      t.emitir('espera.actualizada', { esperaId: candidato.id, estado: 'ofrecida', citaId: null });
      const enlace = enlaces().emitir(t, { tipo: 'reserva', clienteId: candidato.clienteId, referenciaId: candidato.id, validoHasta: ofertaHasta });
      const tipo = t.obtener('tiposServicio', candidato.tipoServicioId);
      await avisar(t, {
        clienteId: candidato.clienteId, plantillaClave: 'cupo-liberado',
        variables: { nombre: nombreCorto(cliente), servicio: nombreServicio(tipo), hora: formatoHora(elegido.inicio), fecha: formatoFecha(elegido.inicio, 'larga'), limite: formatoHora(ofertaHasta), enlace: urlEnlace(enlace) },
        texto: `Hola ${nombreCorto(cliente)}, se liberó un cupo para tu ${nombreServicio(tipo)} el ${formatoFecha(elegido.inicio, 'larga')} a las ${formatoHora(elegido.inicio)}. Si lo quieres, resérvalo antes de las ${formatoHora(ofertaHasta)}: ${urlEnlace(enlace)}`,
        claveEvento: `espera:${candidato.id}:oferta:${elegido.inicio}`, origenId: candidato.id,
      });
      planificador.cancelar(t, `espera:${candidato.id}:vence`);
      planificador.programar(t, { tipo: 'servicios.esperaVence', ejecutarEn: ofertaHasta, clave: `espera:${candidato.id}:vence`, datos: { esperaId: candidato.id, inicio: elegido.inicio } });
      return oferta;
    }
    return null;
  }

  /** La oferta venció sin reserva: vuelve a esperar y el cupo pasa al siguiente. @param {any} t @param {{esperaId:string, inicio:string}} d */
  async function vencerOferta(t, d) {
    const e = t.obtener('espera', d.esperaId);
    if (!e || e.estado !== 'ofrecida' || !e.cupoOfrecido || !igual(e.cupoOfrecido.inicio, d.inicio)) return null;
    const cupo = { inicio: e.cupoOfrecido.inicio, tecnicoId: e.cupoOfrecido.tecnicoId, tipoServicioId: e.tipoServicioId, zonaId: e.preferencia?.zonaId ?? null };
    t.actualizar('espera', e.id, { estado: 'esperando', ofertaHasta: null, cupoOfrecido: null });
    t.emitir('espera.actualizada', { esperaId: e.id, estado: 'esperando', citaId: null });
    enlaces().anular(t, { clienteId: e.clienteId, tipo: 'reserva', referenciaId: e.id });
    return ofrecerCupo(t, cupo, [e.id]);
  }

  // ── Visita (PV-15) ───────────────────────────────────────────────────────

  const TRANSICIONES = {
    'en-camino': ['reservada', 'confirmada'],
    'en-curso': ['reservada', 'confirmada', 'en-camino'],
    realizada: ['en-curso'],
    fallida: ['reservada', 'confirmada', 'en-camino', 'en-curso'],
  };

  /** @param {any} t @param {{citaId:string, estado:'en-camino'|'en-curso'|'realizada'|'fallida', motivo?:string|null}} d */
  async function marcarEstado(t, d) {
    const cita = exigir(t, 'citas', d.citaId, 'La visita');
    const desde = TRANSICIONES[d.estado];
    if (!desde) throw errorApi('VALIDACION', 'Estado de visita no válido.');
    if (cita.estado === d.estado) return cita;
    if (!desde.includes(cita.estado)) throw errorApi('REGLA', 'La visita no está en un estado que permita ese cambio.');
    if (d.estado === 'fallida' && !d.motivo) throw errorApi('VALIDACION', 'Indica por qué no se pudo realizar la visita.');
    const hecha = t.actualizar('citas', cita.id, { estado: d.estado, ...(d.estado === 'fallida' ? { motivo: d.motivo } : {}) });
    t.emitir('cita.estado-cambiado', { citaId: cita.id, de: cita.estado, a: d.estado });
    if (d.estado === 'en-camino') {
      const { v } = variablesCita(t, cita);
      await avisar(t, {
        clienteId: cita.clienteId, plantillaClave: 'tecnico-en-camino', variables: { nombre: v.nombre, tecnico: v.tecnico, servicio: v.servicio, minutos: String(cita.trasladoMin || 30) },
        texto: `Hola ${v.nombre}, ${v.tecnico} va en camino para tu visita de ${v.servicio}. Llega en unos ${cita.trasladoMin || 30} minutos.`,
        claveEvento: `cita:${cita.id}:en-camino`, origenId: cita.id,
      });
    }
    if (d.estado === 'fallida' && cita.beneficioId) {
      const b = t.obtener('beneficios', cita.beneficioId);
      if (b?.estado === 'reservado') {
        t.actualizar('beneficios', b.id, { estado: 'disponible' });
        t.emitir('beneficio.actualizado', { beneficioId: b.id, estado: 'disponible' });
      }
    }
    if (d.estado === 'realizada' && cita.beneficioId) {
      const b = t.obtener('beneficios', cita.beneficioId);
      if (b && b.estado !== 'usado') {
        t.actualizar('beneficios', b.id, { estado: 'usado' });
        t.emitir('beneficio.actualizado', { beneficioId: b.id, estado: 'usado' });
      }
    }
    return hecha;
  }

  /** Reporte de la cita (el primero de sus acuarios). @param {any} t @param {string} citaId */
  const reporteDe = (t, citaId) => t.consultar('reportes', { indice: 'citaId', valor: citaId, limite: 1 })[0] ?? null;

  /** @param {any} t @param {{citaId:string}} d */
  async function iniciarVisita(t, d) {
    const cita = await marcarEstado(t, { citaId: d.citaId, estado: 'en-curso' });
    let reporte = reporteDe(t, cita.id);
    if (!reporte) {
      const items = ajustes()['reportes.items'] || [];
      reporte = t.insertar('reportes', {
        citaId: cita.id, acuarioId: cita.acuarioIds[0] ?? null, tecnicoId: cita.tecnicoId, resultado: 'realizado', motivoFallo: null,
        llegadaEn: t.ahora, salidaEn: null, estadoInicial: '', parametros: {}, checklist: items.map((/** @type {string} */ item) => ({ item, ok: true })),
        actividades: [], fotos: { antes: [], despues: [] }, recomendaciones: '', productosSugeridos: [], frecuenciaRecomendadaDias: null,
        conformidad: null, estado: 'borrador', tokenPublico: null, encuesta: null,
      });
      t.emitir('reporte.guardado', { reporteId: reporte.id, citaId: cita.id, estado: 'borrador' });
    }
    return { cita, reporte };
  }

  /** @param {any} t @param {{citaId:string, resultado:'realizado'|'fallido', motivo?:string|null}} d */
  async function cerrarVisita(t, d) {
    const cita = await marcarEstado(t, { citaId: d.citaId, estado: d.resultado === 'fallido' ? 'fallida' : 'realizada', motivo: d.motivo ?? null });
    let reporte = reporteDe(t, cita.id);
    if (reporte && reporte.estado === 'borrador') {
      reporte = t.actualizar('reportes', reporte.id, { salidaEn: t.ahora, resultado: d.resultado, motivoFallo: d.resultado === 'fallido' ? (d.motivo ?? null) : null });
      t.emitir('reporte.guardado', { reporteId: reporte.id, citaId: cita.id, estado: reporte.estado });
      const horas = ajustes()['reportes.plazoHoras'] ?? 24;
      planificador.programar(t, { tipo: 'reportes.plazo', ejecutarEn: sumarMinutos(t.ahora, horas * 60), clave: `plazo:${reporte.id}`, datos: { reporteId: reporte.id } });
    }
    return { cita, reporte };
  }

  /** @param {any} t @param {{reporte:any, version?:number}} d */
  function guardarReporte(t, d) {
    const entrada = d?.reporte;
    if (!entrada?.id && !entrada?.citaId) throw errorApi('VALIDACION', 'Falta la visita del reporte.');
    const permitidos = ['resultado', 'motivoFallo', 'llegadaEn', 'salidaEn', 'estadoInicial', 'parametros', 'checklist', 'actividades', 'fotos', 'recomendaciones', 'productosSugeridos', 'frecuenciaRecomendadaDias', 'conformidad', 'estado', 'acuarioId'];
    const parche = Object.fromEntries(Object.entries(entrada).filter(([k]) => permitidos.includes(k)));
    if (parche.estado && !['borrador', 'pendiente-subida'].includes(parche.estado)) delete parche.estado;
    let reporte;
    if (entrada.id) {
      const actual = exigir(t, 'reportes', entrada.id, 'El reporte');
      if (d.version !== undefined && d.version !== actual.version) throw errorApi('CONFLICTO_VERSION');
      if (['enviado', 'entregado'].includes(actual.estado)) {
        const horas = ajustes()['reportes.edicionHoras'] ?? 24;
        if (!antes(t.ahora, sumarMinutos(actual.actualizadoEn, horas * 60))) throw errorApi('REGLA', `El reporte solo se corrige durante ${horas} horas después de enviarlo.`);
        delete parche.estado;
      }
      reporte = t.actualizar('reportes', actual.id, parche);
    } else {
      const cita = exigir(t, 'citas', entrada.citaId, 'La visita');
      const previo = reporteDe(t, cita.id);
      if (previo) return guardarReporte(t, { reporte: { ...entrada, id: previo.id } });
      reporte = t.insertar('reportes', {
        citaId: cita.id, acuarioId: cita.acuarioIds[0] ?? null, tecnicoId: cita.tecnicoId, resultado: 'realizado', motivoFallo: null,
        parametros: {}, checklist: [], actividades: [], fotos: { antes: [], despues: [] }, recomendaciones: '', productosSugeridos: [],
        frecuenciaRecomendadaDias: null, estado: 'borrador', tokenPublico: null, encuesta: null, ...parche,
      });
    }
    t.emitir('reporte.guardado', { reporteId: reporte.id, citaId: reporte.citaId, estado: reporte.estado });
    return reporte;
  }

  /** Lo que falta para poder enviar el reporte. @param {any} r @returns {string[]} */
  function faltantesReporte(r) {
    const faltan = [];
    if (r.resultado === 'fallido') return r.motivoFallo ? [] : ['el motivo de la visita fallida'];
    if (!r.fotos?.antes?.length) faltan.push('una foto de antes');
    if (!r.fotos?.despues?.length) faltan.push('una foto de después');
    if (!r.estadoInicial) faltan.push('el estado inicial');
    if (!r.actividades?.length) faltan.push('las actividades realizadas');
    if (!r.checklist?.length) faltan.push('la lista de verificación');
    if ((r.checklist || []).some((/** @type {any} */ c) => !c.ok && !c.nota)) faltan.push('la nota de cada ítem con observación');
    if (r.frecuenciaRecomendadaDias == null) faltan.push('la frecuencia recomendada');
    return faltan;
  }

  /** @param {any} t @param {{id:string, version?:number}} d */
  async function enviarReporte(t, d) {
    const reporte = exigir(t, 'reportes', d.id, 'El reporte');
    if (d.version !== undefined && d.version !== reporte.version) throw errorApi('CONFLICTO_VERSION');
    if (['enviado', 'entregado'].includes(reporte.estado)) return reporte;
    const faltan = faltantesReporte(reporte);
    if (faltan.length) throw errorApi('VALIDACION', `Antes de enviar, completa ${faltan.join(', ')}.`, { faltan });
    const cita = exigir(t, 'citas', reporte.citaId, 'La visita');
    const enlace = enlaces().emitir(t, { tipo: 'reporte', clienteId: cita.clienteId, referenciaId: reporte.id, validoHasta: null, reutilizar: true });
    const enviado = t.actualizar('reportes', reporte.id, { estado: 'enviado', tokenPublico: enlace.token, salidaEn: reporte.salidaEn ?? t.ahora });
    t.emitir('reporte.enviado', {
      reporteId: reporte.id, citaId: cita.id, clienteId: cita.clienteId, acuarioId: reporte.acuarioId,
      resultado: reporte.resultado, frecuenciaRecomendadaDias: reporte.frecuenciaRecomendadaDias ?? null,
    });
    planificador.cancelar(t, `plazo:${reporte.id}`);
    if (reporte.resultado === 'realizado') {
      const cliente = t.obtener('clientes', cita.clienteId);
      const acuario = reporte.acuarioId ? t.obtener('acuarios', reporte.acuarioId) : null;
      const url = urlEnlace(enlace);
      await avisar(t, {
        clienteId: cita.clienteId, plantillaClave: 'reporte-listo', variables: { nombre: nombreCorto(cliente), acuario: acuario?.nombre?.toLowerCase() ?? 'tu acuario', enlace: url },
        texto: `Hola ${nombreCorto(cliente)}, ya está el reporte de la visita: parámetros del agua, fotos y recomendaciones del técnico. ${url}`,
        claveEvento: `reporte:${reporte.id}:listo`, origenId: reporte.id,
      });
      const encuesta = ajustes()['reportes.encuesta'];
      await avisar(t, {
        clienteId: cita.clienteId, plantillaClave: 'encuesta-visita', variables: { nombre: nombreCorto(cliente) },
        texto: `¿Cómo te pareció la visita, ${nombreCorto(cliente)}? Responde Excelente, Bien o Mejorable.`,
        claveEvento: `reporte:${reporte.id}:encuesta`, origenId: reporte.id,
        programadoPara: sumarMinutos(t.ahora, (encuesta?.envioTrasReporteHoras ?? 2) * 60),
      });
    }
    return enviado;
  }

  // ── Enlace personal (PV-16) ──────────────────────────────────────────────

  /**
   * Lo que ve el cliente al abrir su enlace de reserva.
   * @param {any} origen Transacción o almacén. @param {string} token @param {string} ahora
   */
  function porEnlace(origen, token, ahora) {
    const { enlace, estado } = enlaces().validar(origen, token, ahora, 'reserva');
    if (!enlace) return { estado: 'inexistente' };
    const aj = ajustes();
    const cliente = origen.obtener('clientes', enlace.clienteId);
    const ref = enlace.referenciaId || '';
    /** @type {any} */ let cita = null;
    /** @type {any} */ let espera = null;
    let tipoServicioId = null;
    /** @type {string[]} */ let acuarioIds = [];
    // Cada recurso se resuelve solo si es del titular del enlace: nunca se lee ni se cambia el de otro.
    const propio = (/** @type {string} */ col) => referenciaPropia(origen, enlace, col);
    if (ref.startsWith('CIT-')) {
      cita = propio('citas');
      tipoServicioId = cita?.tipoServicioId; acuarioIds = cita?.acuarioIds ?? [];
    } else if (ref.startsWith('SOL-')) {
      const s = propio('solicitudes');
      tipoServicioId = s?.tipoServicioId; acuarioIds = s?.acuarioIds ?? [];
      const deLaSolicitud = s?.citaId ? origen.obtener('citas', s.citaId) : null;
      if (deLaSolicitud?.clienteId === enlace.clienteId) cita = deLaSolicitud;
    } else if (ref.startsWith('ESP-')) {
      espera = propio('espera');
      tipoServicioId = espera?.tipoServicioId; acuarioIds = espera?.acuarioIds ?? [];
    } else if (ref.startsWith('ACU-')) {
      acuarioIds = propio('acuarios') ? [ref] : [];
    }
    if (!tipoServicioId) tipoServicioId = origen.consultar('tiposServicio', { filtro: (x) => x.tipo === 'mantenimiento' && x.activo !== false, limite: 1 })[0]?.id ?? null;
    const tipo = tipoServicioId ? origen.obtener('tiposServicio', tipoServicioId) : null;
    const acuarios = acuarioIds.map((id) => origen.obtener('acuarios', id)).filter((a) => a && a.clienteId === enlace.clienteId);
    const plan = tipo?.tipo === 'mantenimiento' ? origen.consultar('planes', { indice: 'clienteId', valor: enlace.clienteId, filtro: (p) => p.estado === 'activo' && acuarioIds.includes(p.acuarioId), limite: 1 })[0] : null;
    const beneficio = !plan && tipo?.tipo === 'mantenimiento' && tipo.incluidoPorKit
      ? origen.consultar('beneficios', { indice: 'clienteId', valor: enlace.clienteId, filtro: (b) => b.estado === 'disponible' && estadoBeneficio(b, ahora) === 'disponible' && acuarioIds.includes(b.acuarioId), limite: 1 })[0]
      : null;
    const valor = tipo ? valorServicio(tipo, acuarios, plan || beneficio || null, aj) : null;
    const direccionEnRevision = aj['servicios.verificarDireccion'] !== false && !cliente?.direccionVerificada;
    let libres = [];
    if (estado === 'vigente' && tipo && !direccionEnRevision && (!cita || cita.estado === 'cancelada')) {
      const desde = sumarDias(diaCivil(ahora), 0);
      libres = cupos(origen, { tipoServicioId: tipo.id, acuarioIds, zonaId: cliente?.zonaId ?? null, desde, hasta: sumarDias(desde, 14), ahora }).cupos;
      if (espera?.estado === 'ofrecida' && espera.cupoOfrecido) libres = libres.filter((c) => igual(c.inicio, espera.cupoOfrecido.inicio) && c.tecnicoId === espera.cupoOfrecido.tecnicoId);
    }
    let estadoFinal = estado;
    if (estado === 'vigente' && cita && CAMBIABLES.includes(cita.estado)) estadoFinal = 'vigente';
    return {
      estado: estadoFinal, enlace, cliente, nombre: cliente?.nombre ?? '', acuarios, tipoServicio: tipo,
      valor, incluido: valor?.financiacion === 'incluida', cupos: libres, direccionEnRevision,
      cita: cita && cita.estado !== 'cancelada' ? cita : null, espera,
      puedeCambiar: cita ? puedeCambiarCliente(cita, ahora, aj) : null,
    };
  }

  /** @param {any} t @param {{token:string, inicio:string, tecnicoId?:string|null}} d */
  async function reservarPorEnlace(t, d) {
    const info = porEnlace(t, d.token, t.ahora);
    if (info.estado === 'inexistente') throw errorApi('NO_ENCONTRADO', 'No encontramos este enlace.');
    if (info.estado !== 'vigente') throw errorApi('ENLACE_VENCIDO');
    if (info.direccionEnRevision) throw errorApi('REGLA', 'Estamos revisando tu dirección; te escribiremos apenas quede lista.');
    if (info.cita) throw errorApi('REGLA', 'Ya tienes una visita reservada con este enlace.');
    const ref = info.enlace.referenciaId || '';
    const cita = await reservar(t, {
      clienteId: info.enlace.clienteId, acuarioIds: info.acuarios.map((/** @type {any} */ a) => a.id), tipoServicioId: info.tipoServicio.id,
      inicio: d.inicio, tecnicoId: d.tecnicoId ?? null, origen: ref.startsWith('ESP-') ? 'lista-espera' : 'enlace',
      solicitudId: ref.startsWith('SOL-') ? ref : null, porCliente: true, enlaceId: info.enlace.id,
    });
    const mensaje = t.consultar('mensajes', { filtro: (m) => m.origenId === cita.id, orden: '-creadoEn', limite: 1 })[0] ?? null;
    return { cita, mensaje };
  }

  /** @param {any} t @param {{token:string, accion:'reprogramar'|'cancelar', inicio?:string}} d */
  async function cambiarPorEnlace(t, d) {
    const info = porEnlace(t, d.token, t.ahora);
    if (info.estado === 'inexistente') throw errorApi('NO_ENCONTRADO', 'No encontramos este enlace.');
    if (!info.cita) throw errorApi('REGLA', 'No hay una visita reservada con este enlace.');
    if (d.accion === 'cancelar') return cancelar(t, { citaId: info.cita.id, porCliente: true });
    if (!d.inicio) throw errorApi('VALIDACION', 'Elige la nueva hora.');
    return (await reprogramar(t, { citaId: info.cita.id, inicio: d.inicio, porCliente: true })).cita;
  }

  /** @param {any} t @param {{token:string, preferencia?:any}} d */
  function unirseEsperaPorEnlace(t, d) {
    const info = porEnlace(t, d.token, t.ahora);
    if (info.estado !== 'vigente') throw errorApi('ENLACE_VENCIDO');
    return agregarEspera(t, { clienteId: info.enlace.clienteId, tipoServicioId: info.tipoServicio.id, acuarioIds: info.acuarios.map((/** @type {any} */ a) => a.id), preferencia: d.preferencia || {} });
  }

  /** @param {any} t @param {{clienteId:string, tipoServicioId:string, acuarioIds?:string[], preferencia?:any}} d */
  function agregarEspera(t, d) {
    const cliente = exigir(t, 'clientes', d.clienteId, 'El cliente');
    exigir(t, 'tiposServicio', d.tipoServicioId, 'El tipo de servicio');
    acuariosDe(t, d.acuarioIds || [], cliente.id);
    const previa = t.consultar('espera', { filtro: (e) => e.clienteId === cliente.id && e.tipoServicioId === d.tipoServicioId && ['esperando', 'ofrecida'].includes(e.estado), limite: 1 })[0];
    if (previa) throw errorApi('REGLA', `${cliente.nombre} ya está en la lista de espera para ese servicio.`);
    const pref = d.preferencia || {};
    const e = t.insertar('espera', {
      clienteId: cliente.id, tipoServicioId: d.tipoServicioId, acuarioIds: d.acuarioIds || [],
      preferencia: { dias: Array.isArray(pref.dias) ? pref.dias : [], franja: pref.franja ?? null, zonaId: pref.zonaId ?? cliente.zonaId ?? null },
      estado: 'esperando', ofertaHasta: null,
    });
    t.emitir('espera.actualizada', { esperaId: e.id, estado: 'esperando', citaId: null });
    const s = t.consultar('solicitudes', { indice: 'clienteId', valor: cliente.id, filtro: (x) => ['nueva', 'por-agendar'].includes(x.etapa) && x.tipoServicioId === d.tipoServicioId, limite: 1 })[0];
    if (s) {
      t.actualizar('solicitudes', s.id, { etapa: 'en-espera' });
      t.emitir('solicitud.movida', { solicitudId: s.id, de: s.etapa, a: 'en-espera', motivo: 'Lista de espera' });
    }
    return e;
  }

  /** @param {any} t @param {{id:string}} d */
  function retirarEspera(t, d) {
    const e = exigir(t, 'espera', d.id, 'La entrada de la lista de espera');
    if (e.estado === 'retirada' || e.estado === 'asignada') return e;
    const hecha = t.actualizar('espera', e.id, { estado: 'retirada', ofertaHasta: null, cupoOfrecido: null });
    t.emitir('espera.actualizada', { esperaId: e.id, estado: 'retirada', citaId: null });
    planificador.cancelar(t, `espera:${e.id}:vence`);
    enlaces().anular(t, { clienteId: e.clienteId, tipo: 'reserva', referenciaId: e.id });
    const s = t.consultar('solicitudes', { indice: 'clienteId', valor: e.clienteId, filtro: (x) => x.etapa === 'en-espera' && x.tipoServicioId === e.tipoServicioId, limite: 1 })[0];
    if (s) {
      t.actualizar('solicitudes', s.id, { etapa: 'por-agendar' });
      t.emitir('solicitud.movida', { solicitudId: s.id, de: 'en-espera', a: 'por-agendar', motivo: 'Salió de la lista de espera' });
    }
    return hecha;
  }

  // ── Planes ───────────────────────────────────────────────────────────────

  /** Instante en que se propone la próxima visita del plan. @param {any} plan */
  function momentoPropuesta(plan) {
    const dias = ajustes()['servicios.planes']?.proponerAntesDias ?? 7;
    return instante(sumarDias(plan.proximaVisita, -dias), '10:00');
  }

  /** @param {any} t @param {any} plan */
  function programarPropuesta(t, plan) {
    if (plan.estado !== 'activo' || !plan.proximaVisita) return null;
    const cuando = momentoPropuesta(plan);
    return planificador.programar(t, { tipo: 'servicios.planPropuesta', ejecutarEn: antes(t.ahora, cuando) ? cuando : sumarMinutos(t.ahora, 1), clave: `plan:${plan.id}:${plan.proximaVisita}`, datos: { planId: plan.id } });
  }

  /**
   * Propone y retiene la próxima visita del plan (cita «por confirmar» que el cliente confirma).
   * @param {any} t @param {{planId:string}} d
   */
  async function proponerPlan(t, d) {
    const plan = t.obtener('planes', d.planId);
    if (!plan || plan.estado !== 'activo' || !plan.proximaVisita) return null;
    const ya = t.consultar('citas', { indice: 'clienteId', valor: plan.clienteId, filtro: (c) => ACTIVAS.includes(c.estado) && c.acuarioIds.includes(plan.acuarioId) && Math.abs(diferenciaMinutos(instante(plan.proximaVisita), c.inicio)) < 10 * 24 * 60, limite: 1 })[0];
    if (ya) return ya;
    const cliente = t.obtener('clientes', plan.clienteId);
    const tipo = t.consultar('tiposServicio', { filtro: (x) => x.tipo === 'mantenimiento' && x.activo !== false, limite: 1 })[0];
    if (!cliente || !tipo) return null;
    const aj = ajustes();
    const ultima = t.consultar('citas', { indice: 'clienteId', valor: plan.clienteId, filtro: (c) => c.estado === 'realizada' && c.acuarioIds.includes(plan.acuarioId), orden: '-inicio', limite: 1 })[0];
    const hora = ultima ? horaCivil(ultima.inicio) : null;
    /** @type {any} */ let elegido = null;
    for (const desplazamiento of [0, 1, -1, 2, -2, 3, 4, 5]) {
      const dia = sumarDias(plan.proximaVisita, desplazamiento);
      const { cupos: libres } = cupos(t, { tipoServicioId: tipo.id, acuarioIds: [plan.acuarioId], zonaId: cliente.zonaId ?? null, desde: dia, hasta: dia, ahora: t.ahora, anticipacionMin: 24 * 60 });
      if (!libres.length) continue;
      elegido = libres.find((c) => c.tecnicoId === ultima?.tecnicoId && horaCivil(c.inicio) === hora) ?? libres.find((c) => c.tecnicoId === ultima?.tecnicoId) ?? libres[0];
      break;
    }
    let cita = null;
    if (elegido && (aj['servicios.verificarDireccion'] === false || cliente.direccionVerificada)) {
      try {
        cita = await reservar(t, { clienteId: cliente.id, acuarioIds: [plan.acuarioId], tipoServicioId: tipo.id, inicio: elegido.inicio, tecnicoId: elegido.tecnicoId, origen: 'plan', planId: plan.id, estado: 'reservada', avisar: false });
      } catch { cita = null; }
    }
    if (!cita) {
      const s = t.insertar('solicitudes', { clienteId: cliente.id, acuarioIds: [plan.acuarioId], tipoServicioId: tipo.id, etapa: 'por-agendar', motivoCierre: null, origen: 'plan', invitadaEn: null, citaId: null });
      t.emitir('solicitud.creada', { solicitudId: s.id, clienteId: cliente.id, origen: 'plan' });
      notificar(t, { rol: 'coordinacion', tipo: 'recordatorio', texto: `No hubo cupo para proponer la visita del plan de ${cliente.nombre}. Quedó en Solicitudes por agendar.`, enlace: '/servicios/solicitudes', clave: `plan:${plan.id}:${plan.proximaVisita}:sin-cupo` });
      return null;
    }
    const retener = aj['servicios.planes']?.retenerCupoHoras ?? 48;
    const hasta = sumarMinutos(t.ahora, retener * 60);
    t.actualizar('planes', plan.id, { cupoRetenidoHasta: hasta });
    t.emitir('plan.actualizado', { planId: plan.id, clienteId: plan.clienteId, estado: plan.estado });
    const enlace = enlaces().emitir(t, { tipo: 'reserva', clienteId: cliente.id, referenciaId: cita.id, validoHasta: cita.inicio, reutilizar: true });
    const acuario = t.obtener('acuarios', plan.acuarioId);
    await avisar(t, {
      clienteId: cliente.id, plantillaClave: 'propuesta-plan',
      variables: { nombre: nombreCorto(cliente), hora: formatoHora(cita.inicio), fecha: formatoFecha(cita.inicio, 'larga'), acuario: acuario?.nombre?.toLowerCase() ?? 'tu acuario', limite: formatoFecha(hasta, 'larga'), enlace: urlEnlace(enlace) },
      texto: `Hola ${nombreCorto(cliente)}, según tu plan de mantenimiento te apartamos el ${formatoFecha(cita.inicio, 'larga')} a las ${formatoHora(cita.inicio)} para ${acuario?.nombre?.toLowerCase() ?? 'tu acuario'}. Confírmalo antes del ${formatoFecha(hasta, 'larga')} o elige otra hora: ${urlEnlace(enlace)}`,
      claveEvento: `plan:${plan.id}:${plan.proximaVisita}:propuesta`, origenId: cita.id,
    });
    planificador.programar(t, { tipo: 'servicios.planPropuesta', ejecutarEn: hasta, clave: `plan:${plan.id}:${plan.proximaVisita}:liberar`, datos: { planId: plan.id, fase: 'liberar', citaId: cita.id } });
    return cita;
  }

  /** Sin confirmación dentro del plazo, se libera el cupo retenido. @param {any} t @param {{planId:string, citaId:string}} d */
  async function liberarPlan(t, d) {
    const plan = t.obtener('planes', d.planId);
    const cita = d.citaId ? t.obtener('citas', d.citaId) : null;
    if (!plan || !cita || cita.estado !== 'reservada') return null;
    await cancelar(t, { citaId: cita.id, motivo: 'El cliente no confirmó la propuesta del plan a tiempo', avisar: false });
    t.actualizar('planes', plan.id, { cupoRetenidoHasta: null });
    t.emitir('plan.actualizado', { planId: plan.id, clienteId: plan.clienteId, estado: plan.estado });
    const s = cita.solicitudId ? t.obtener('solicitudes', cita.solicitudId) : null;
    if (!s) {
      const nueva = t.insertar('solicitudes', { clienteId: plan.clienteId, acuarioIds: [plan.acuarioId], tipoServicioId: cita.tipoServicioId, etapa: 'por-agendar', motivoCierre: null, origen: 'plan', invitadaEn: t.ahora, citaId: null });
      t.emitir('solicitud.creada', { solicitudId: nueva.id, clienteId: plan.clienteId, origen: 'plan' });
    }
    return plan;
  }

  return {
    cupos, reservar, reprogramar, cancelar, confirmar, ofrecerCupo, vencerOferta,
    marcarEstado, iniciarVisita, cerrarVisita, guardarReporte, enviarReporte, faltantesReporte,
    porEnlace, reservarPorEnlace, cambiarPorEnlace, unirseEsperaPorEnlace, agregarEspera, retirarEspera,
    programarRecordatorios, cancelarRecordatorios, recordatoriosDe, programarPropuesta, proponerPlan, liberarPlan,
    avisar, notificar, verificarCobertura, beneficioPara, planPara, coberturaDe,
  };
}
