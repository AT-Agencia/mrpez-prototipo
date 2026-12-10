// @ts-check
/**
 * Recurso `agenda` (PV-14): semana por técnico, cupos calculados, detalle de la cita, reservas y
 * disponibilidad. Las reglas viven en `nucleo/agenda.js` y las escrituras en el servicio `agenda`.
 *
 * Además de lo que fija el contrato, `semana` devuelve `resumen` (indicadores de la cabecera),
 * `porAgendar` (bandeja lateral), `festivos`, `jornada` y `zonas`; `cita` añade el tipo de servicio,
 * la zona, el historial de los acuarios, el beneficio, el plan, la solicitud y el enlace vigente.
 */
import { definirRecurso } from './base.js';
import { ocupacion, haySolape, estadoBeneficio, puedeCambiarCliente } from '../../nucleo/agenda.js';
import { instante, diaCivil, sumarDias, inicioDeSemana, compararInstantes, diferenciaMinutos, diferenciaDias } from '../../nucleo/tiempo.js';
import { esFechaCivil as esFecha } from '../../contratos/entidades.js';
import { nombreFestivo } from '../../nucleo/festivos.js';
import { ACTIVAS } from '../servicios/agenda.js';
import { urlEnlace, estadoEnlace } from '../servicios/enlaces.js';

const antes = (/** @type {string} */ a, /** @type {string} */ b) => compararInstantes(a, b) < 0;

/** Servicio de agenda del contexto. @param {any} ctx */
export function servicioAgenda(ctx) {
  const s = ctx.servicios?.agenda;
  if (!s) throw ctx.error('NO_DISPONIBLE', 'La agenda no está disponible en este momento.');
  return s;
}

/** ¿La sesión solo ve lo propio (técnico)? @param {any} ctx */
export const soloPropio = (ctx) => ctx.sesion?.rol === 'tecnico';

/** @param {any} u */
export const resumenUsuario = (u) => (u ? { id: u.id, nombre: u.nombre, iniciales: u.iniciales, zonas: u.zonas ?? [], turno: u.turno ?? null } : null);

/** @param {any} c */
export const resumenCliente = (c) => (c ? {
  id: c.id, nombre: c.nombre, tipo: c.tipo, direccion: c.direccion ?? null, barrio: c.barrio ?? null, zonaId: c.zonaId ?? null,
  direccionVerificada: !!c.direccionVerificada, baja: c.baja ?? null, consentimientos: c.consentimientos,
} : null);

/** @param {any} a */
export const resumenAcuario = (a) => (a ? { id: a.id, nombre: a.nombre, tipo: a.tipo, litros: a.litros, filtracion: a.filtracion ?? null, frecuenciaMantenimientoDias: a.frecuenciaMantenimientoDias ?? null } : null);

/**
 * Cita con lo necesario para pintarla en la agenda.
 * @param {any} origen @param {any} c
 */
export function citaParaAgenda(origen, c) {
  const cliente = origen.obtener('clientes', c.clienteId);
  const tipo = origen.obtener('tiposServicio', c.tipoServicioId);
  const zona = c.zonaId ? origen.obtener('zonas', c.zonaId) : null;
  return {
    ...c,
    cliente: cliente ? { id: cliente.id, nombre: cliente.nombre, barrio: cliente.barrio ?? null } : null,
    tipoServicio: tipo ? { id: tipo.id, nombre: tipo.nombre, tipo: tipo.tipo } : null,
    zona: zona ? { id: zona.id, nombre: zona.nombre } : null,
    acuarios: (c.acuarioIds || []).map((/** @type {string} */ id) => resumenAcuario(origen.obtener('acuarios', id))).filter(Boolean),
  };
}

/** Elegibilidad para agendar: dirección verificada y cobertura. @param {any} origen @param {any} cliente @param {Record<string,any>} ajustes */
export function elegibilidad(origen, cliente, ajustes) {
  const zona = cliente?.zonaId ? origen.obtener('zonas', cliente.zonaId) : null;
  if (zona?.estado === 'fuera') return { estado: 'fuera', texto: 'Fuera de cobertura', zona };
  if (ajustes['servicios.verificarDireccion'] !== false && !cliente?.direccionVerificada) return { estado: 'revisar', texto: 'Dirección por verificar', zona };
  return { estado: 'elegible', texto: 'Dirección verificada', zona };
}

/**
 * Solicitudes «por agendar» con el cliente y los acuarios (bandeja lateral de la agenda y tablero).
 * @param {any} origen @param {any} s @param {string} ahora @param {Record<string,any>} ajustes
 */
export function solicitudParaTablero(origen, s, ahora, ajustes) {
  const cliente = origen.obtener('clientes', s.clienteId);
  const tipo = origen.obtener('tiposServicio', s.tipoServicioId);
  const beneficio = origen.consultar('beneficios', { indice: 'clienteId', valor: s.clienteId, filtro: (b) => s.acuarioIds.includes(b.acuarioId) && ['disponible', 'reservado'].includes(estadoBeneficio(b, ahora)), limite: 1 })[0] ?? null;
  const cita = s.citaId ? origen.obtener('citas', s.citaId) : null;
  const enlace = origen.consultar('enlaces', { indice: 'clienteId', valor: s.clienteId, filtro: (e) => e.tipo === 'reserva' && e.referenciaId === s.id, orden: '-emitidoEn', limite: 1 })[0] ?? null;
  return {
    ...s,
    cliente: resumenCliente(cliente),
    acuarios: (s.acuarioIds || []).map((/** @type {string} */ id) => resumenAcuario(origen.obtener('acuarios', id))).filter(Boolean),
    tipoServicio: tipo ? { id: tipo.id, nombre: tipo.nombre, tipo: tipo.tipo } : null,
    antiguedad: Math.max(0, diferenciaDias(s.creadoEn, ahora)),
    invitadaHace: s.invitadaEn ? Math.max(0, diferenciaDias(s.invitadaEn, ahora)) : null,
    elegibilidad: elegibilidad(origen, cliente, ajustes),
    beneficio: beneficio ? { id: beneficio.id, validoHasta: beneficio.validoHasta, estado: estadoBeneficio(beneficio, ahora) } : null,
    cita: cita ? { id: cita.id, inicio: cita.inicio, estado: cita.estado, tecnicoId: cita.tecnicoId } : null,
    enlace: enlace ? { id: enlace.id, url: urlEnlace(enlace), estado: estadoEnlace(enlace, ahora), validoHasta: enlace.validoHasta } : null,
  };
}

/**
 * Conflictos de la semana: solapes y visitas fuera de la disponibilidad o dentro de un bloqueo.
 * @param {any[]} citas @param {any[]} disponibilidad @param {number} traslado
 */
export function conflictosDe(citas, disponibilidad, traslado) {
  const lista = [];
  const activas = citas.filter((c) => ACTIVAS.includes(c.estado));
  for (const c of activas) {
    const s = haySolape(c, activas.filter((x) => x.id !== c.id && compararInstantes(x.inicio, c.inicio) <= 0), traslado);
    if (s.solapa) lista.push({ citaId: c.id, tipo: 'solape', con: s.con, texto: 'Se cruza con otra visita del mismo técnico, contando el traslado.' });
    const propia = disponibilidad.filter((d) => d.tecnicoId === c.tecnicoId);
    if (propia.some((d) => d.tipo === 'bloqueo' && antes(d.inicio, c.fin) && antes(c.inicio, d.fin))) {
      lista.push({ citaId: c.id, tipo: 'bloqueo', con: null, texto: 'Cae en un bloqueo del técnico.' });
    } else if (!propia.some((d) => d.tipo === 'disponible' && compararInstantes(d.inicio, c.inicio) <= 0 && compararInstantes(c.fin, d.fin) <= 0)) {
      lista.push({ citaId: c.id, tipo: 'sin-disponibilidad', con: null, texto: 'Está fuera de la disponibilidad cargada del técnico.' });
    }
  }
  return lista;
}

/** @param {string} desde @param {string} hasta */
function festivosEntre(desde, hasta) {
  const lista = [];
  for (let d = desde; compararInstantes(instante(d), instante(hasta)) <= 0; d = sumarDias(d, 1)) {
    const nombre = nombreFestivo(d);
    if (nombre) lista.push({ fecha: d, nombre });
  }
  return lista;
}

export default definirRecurso('agenda', {
  consultas: {
    async semana({ desde, tecnicoId } = {}, ctx) {
      const aj = ctx.ajustes();
      const lunes = inicioDeSemana(desde && esFecha(desde) ? desde : diaCivil(ctx.ahora));
      const domingo = sumarDias(lunes, 6);
      const ini = instante(lunes);
      const fin = instante(sumarDias(lunes, 7));
      const propio = soloPropio(ctx) ? ctx.sesion.usuario.id : null;
      const todos = ctx.almacen.consultar('usuarios', { indice: 'rol', valor: 'tecnico', filtro: (u) => u.activo !== false, orden: 'nombre' });
      const visibles = todos.filter((u) => (!propio || u.id === propio) && (!tecnicoId || u.id === tecnicoId));
      const ids = new Set(visibles.map((u) => u.id));
      const disponibilidad = ctx.almacen.consultar('disponibilidad', { filtro: (d) => ids.has(d.tecnicoId) && antes(d.inicio, fin) && antes(ini, d.fin), orden: 'inicio' });
      const crudas = ctx.almacen.consultar('citas', { filtro: (c) => (c.tecnicoId ? ids.has(c.tecnicoId) : !propio) && antes(c.inicio, fin) && antes(ini, c.fin), orden: 'inicio' });
      const citas = crudas.filter((c) => c.estado !== 'cancelada').map((c) => citaParaAgenda(ctx.almacen, c));
      /** @type {Record<string, number>} */
      const porTecnico = {};
      for (const u of visibles) {
        porTecnico[u.id] = ocupacion(disponibilidad.filter((d) => d.tecnicoId === u.id), crudas.filter((c) => c.tecnicoId === u.id), lunes, domingo);
      }
      const total = ocupacion(disponibilidad, crudas, lunes, domingo);
      // Semana anterior, para la variación del indicador.
      const iniAnt = instante(sumarDias(lunes, -7));
      const dispAnt = ctx.almacen.consultar('disponibilidad', { filtro: (d) => ids.has(d.tecnicoId) && antes(d.inicio, ini) && antes(iniAnt, d.fin) });
      const citasAnt = ctx.almacen.consultar('citas', { filtro: (c) => ids.has(c.tecnicoId) && antes(c.inicio, ini) && antes(iniAnt, c.fin) });
      const anterior = ocupacion(dispAnt, citasAnt, sumarDias(lunes, -7), sumarDias(lunes, -1));
      let horasDisponibles = 0;
      for (const d of disponibilidad) {
        const m = Math.max(0, diferenciaMinutos(antes(d.inicio, ini) ? ini : d.inicio, antes(fin, d.fin) ? fin : d.fin));
        horasDisponibles += d.tipo === 'disponible' ? m : -m;
      }
      const horasReservadas = citas.filter((c) => ACTIVAS.includes(c.estado) || c.estado === 'realizada').reduce((s, c) => s + diferenciaMinutos(c.inicio, c.fin), 0);
      const porAgendarTodas = propio ? [] : ctx.almacen.consultar('solicitudes', { filtro: (s) => s.etapa === 'por-agendar' || s.etapa === 'nueva', orden: 'creadoEn' });
      const sobrecarga = (aj['agenda.sobrecargaPct'] ?? 90) / 100;
      // Disponibilidad pendiente de cargar: técnicos sin bloques en días hábiles de la semana.
      const sinCargar = [];
      for (const u of visibles) {
        const dias = [];
        for (let i = 0; i < 6; i += 1) {
          const dia = sumarDias(lunes, i);
          if (nombreFestivo(dia)) continue;
          const jornada = aj['agenda.jornada']?.[['lun', 'mar', 'mie', 'jue', 'vie', 'sab'][i]] ?? [];
          if (!jornada.length) continue;
          if (!disponibilidad.some((d) => d.tecnicoId === u.id && diaCivil(d.inicio) === dia)) dias.push(dia);
        }
        if (dias.length) sinCargar.push({ tecnicoId: u.id, dias });
      }
      return {
        desde: lunes, hasta: domingo,
        tecnicos: visibles.map(resumenUsuario),
        disponibilidad, citas,
        ocupacion: porTecnico,
        conflictos: conflictosDe(crudas, disponibilidad, aj['agenda.trasladoMin'] ?? 0),
        resumen: {
          ocupacion: total, ocupacionAnterior: anterior, sobrecarga: total >= sobrecarga,
          umbralSobrecarga: sobrecarga,
          horasReservadas: Math.round(horasReservadas / 60 * 10) / 10, horasDisponibles: Math.round(Math.max(0, horasDisponibles) / 60 * 10) / 10,
          citas: citas.length,
          porConfirmar: citas.filter((c) => c.estado === 'reservada').length,
          realizadas: citas.filter((c) => c.estado === 'realizada').length,
          canceladas: crudas.filter((c) => c.estado === 'cancelada').length,
          porAgendar: porAgendarTodas.length,
        },
        porAgendar: porAgendarTodas.slice(0, 30).map((s) => solicitudParaTablero(ctx.almacen, s, ctx.ahora, aj)),
        sinCargar,
        festivos: festivosEntre(lunes, domingo),
        jornada: aj['agenda.jornada'],
        cupoCadaMin: aj['agenda.cupoCadaMin'] ?? 30,
        zonas: ctx.almacen.consultar('zonas', { orden: 'nombre' }).map((z) => ({ id: z.id, nombre: z.nombre, estado: z.estado })),
        tipos: ctx.almacen.consultar('tiposServicio', { filtro: (x) => x.activo !== false }).map((x) => ({ id: x.id, nombre: x.nombre, tipo: x.tipo })),
      };
    },

    async cupos({ tipoServicioId, acuarioIds = [], zonaId = null, desde, hasta, tecnicoId = null, citaId = null } = {}, ctx) {
      const agenda = servicioAgenda(ctx);
      if (!desde || !hasta) throw ctx.error('VALIDACION', 'Indica el periodo de búsqueda.');
      if (citaId) {
        const cita = ctx.almacen.obtener('citas', citaId);
        if (!cita) throw ctx.error('NO_ENCONTRADO', 'La visita no existe.');
        return agenda.cupos(ctx.almacen, {
          tipoServicioId: cita.tipoServicioId, acuarioIds: cita.acuarioIds, zonaId: cita.zonaId, desde, hasta, tecnicoId,
          excluirCitaId: cita.id, anticipacionMin: 0, ahora: ctx.ahora, duracionMin: diferenciaMinutos(cita.inicio, cita.fin),
        }).cupos;
      }
      if (!tipoServicioId) throw ctx.error('VALIDACION', 'Elige el tipo de servicio.');
      return agenda.cupos(ctx.almacen, { tipoServicioId, acuarioIds, zonaId, desde, hasta, tecnicoId, anticipacionMin: 0, ahora: ctx.ahora }).cupos;
    },

    async cita({ id } = {}, ctx) {
      const c = id ? ctx.almacen.obtener('citas', id) : null;
      if (!c) throw ctx.error('NO_ENCONTRADO', 'Esta visita no existe o fue eliminada.');
      if (!ctx.puede('servicios.ver', c)) throw ctx.error('SIN_PERMISO');
      const aj = ctx.ajustes();
      const cliente = ctx.almacen.obtener('clientes', c.clienteId);
      const acuarios = (c.acuarioIds || []).map((/** @type {string} */ a) => ctx.almacen.obtener('acuarios', a)).filter(Boolean);
      const mensajes = ctx.almacen.consultar('mensajes', { indice: 'origenId', valor: c.id, orden: 'creadoEn' });
      const reporte = ctx.almacen.consultar('reportes', { indice: 'citaId', valor: c.id, limite: 1 })[0] ?? null;
      const historial = ctx.almacen.consultar('citas', {
        indice: 'clienteId', valor: c.clienteId,
        filtro: (x) => x.id !== c.id && ['realizada', 'fallida'].includes(x.estado) && x.acuarioIds.some((/** @type {string} */ a) => c.acuarioIds.includes(a)),
        orden: '-inicio', limite: 6,
      }).map((x) => {
        const r = ctx.almacen.consultar('reportes', { indice: 'citaId', valor: x.id, limite: 1 })[0];
        const t = ctx.almacen.obtener('usuarios', x.tecnicoId);
        return { id: x.id, inicio: x.inicio, estado: x.estado, motivo: x.motivo ?? null, tecnico: t?.nombre ?? null, reporteId: r?.id ?? null, encuesta: r?.encuesta?.respuesta ?? null };
      });
      const beneficio = c.beneficioId ? ctx.almacen.obtener('beneficios', c.beneficioId) : null;
      const plan = c.planId ? ctx.almacen.obtener('planes', c.planId) : null;
      const enlace = ctx.almacen.consultar('enlaces', { indice: 'clienteId', valor: c.clienteId, filtro: (e) => e.tipo === 'reserva' && e.referenciaId === c.id, orden: '-emitidoEn', limite: 1 })[0] ?? null;
      return {
        cita: citaParaAgenda(ctx.almacen, c),
        cliente: resumenCliente(cliente),
        acuarios: acuarios.map(resumenAcuario),
        tecnico: resumenUsuario(c.tecnicoId ? ctx.almacen.obtener('usuarios', c.tecnicoId) : null),
        mensajes,
        reporte,
        historial,
        elegibilidad: elegibilidad(ctx.almacen, cliente, aj),
        beneficio: beneficio ? { ...beneficio, estado: estadoBeneficio(beneficio, ctx.ahora) } : null,
        plan,
        solicitud: c.solicitudId ? ctx.almacen.obtener('solicitudes', c.solicitudId) : null,
        enlace: enlace ? { url: urlEnlace(enlace), estado: estadoEnlace(enlace, ctx.ahora) } : null,
        cambioCliente: puedeCambiarCliente(c, ctx.ahora, aj),
        conflictos: conflictosDe([c, ...ctx.almacen.consultar('citas', { indice: 'tecnicoId', valor: c.tecnicoId, filtro: (x) => x.id !== c.id && diaCivil(x.inicio) === diaCivil(c.inicio) })], ctx.almacen.consultar('disponibilidad', { indice: 'tecnicoId', valor: c.tecnicoId, filtro: (d) => diaCivil(d.inicio) === diaCivil(c.inicio) }), aj['agenda.trasladoMin'] ?? 0).filter((x) => x.citaId === c.id),
      };
    },
  },

  comandos: {
    async reservar(entrada = {}, ctx) {
      const agenda = servicioAgenda(ctx);
      const origen = ['equipo', 'plan', 'lista-espera'].includes(entrada.origen) ? entrada.origen : 'equipo';
      return ctx.tx((t) => agenda.reservar(t, {
        clienteId: entrada.clienteId, acuarioIds: entrada.acuarioIds || [], tipoServicioId: entrada.tipoServicioId, inicio: entrada.inicio,
        tecnicoId: entrada.tecnicoId ?? null, origen, solicitudId: entrada.solicitudId ?? null,
      }));
    },
    async reprogramar({ citaId, version, inicio, tecnicoId } = {}, ctx) {
      const agenda = servicioAgenda(ctx);
      if (!citaId || !inicio) throw ctx.error('VALIDACION', 'Elige la nueva hora de la visita.');
      const actual = ctx.almacen.obtener('citas', citaId);
      if (actual && tecnicoId && tecnicoId !== actual.tecnicoId && !ctx.puede('servicios.reasignar') && ctx.sesion?.rol !== 'atencion') {
        throw ctx.error('SIN_PERMISO', 'Tu rol no permite pasar la visita a otro técnico.');
      }
      return ctx.tx((t) => agenda.reprogramar(t, { citaId, version, inicio, tecnicoId: tecnicoId ?? null }));
    },
    async cancelar({ citaId, version, motivo } = {}, ctx) {
      const agenda = servicioAgenda(ctx);
      return ctx.tx((t) => agenda.cancelar(t, { citaId, version, motivo }));
    },
    async confirmar({ citaId } = {}, ctx) {
      const agenda = servicioAgenda(ctx);
      return ctx.tx((t) => agenda.confirmar(t, { citaId }));
    },
    async guardarDisponibilidad({ tecnicoId, desde, hasta, bloques = [] } = {}, ctx) {
      const tecnico = tecnicoId ? ctx.almacen.obtener('usuarios', tecnicoId) : null;
      if (!tecnico || tecnico.rol !== 'tecnico') throw ctx.error('NO_ENCONTRADO', 'Ese técnico no existe.');
      if (!ctx.puede('servicios.disponibilidad', { tecnicoId })) throw ctx.error('SIN_PERMISO', 'Solo puedes cambiar tu propia disponibilidad.');
      if (!esFecha(desde) || !esFecha(hasta) || compararInstantes(instante(hasta), instante(desde)) < 0) throw ctx.error('VALIDACION', 'El periodo no es válido.');
      const ini = instante(desde);
      const fin = instante(sumarDias(hasta, 1));
      const limpios = [];
      for (const b of Array.isArray(bloques) ? bloques : []) {
        if (!b?.inicio || !b?.fin || !['disponible', 'bloqueo'].includes(b.tipo)) throw ctx.error('VALIDACION', 'Cada franja necesita inicio, fin y tipo.');
        if (!antes(b.inicio, b.fin)) throw ctx.error('VALIDACION', 'Una franja termina antes de empezar.');
        if (antes(b.inicio, ini) || antes(fin, b.fin)) throw ctx.error('VALIDACION', 'Una franja está fuera del periodo.');
        if (b.tipo === 'bloqueo' && !String(b.motivo || '').trim()) throw ctx.error('VALIDACION', 'Escribe el motivo del bloqueo.');
        limpios.push({ tecnicoId, inicio: b.inicio, fin: b.fin, tipo: b.tipo, motivo: b.tipo === 'bloqueo' ? String(b.motivo).trim() : null });
      }
      return ctx.tx((t) => {
        const activas = t.consultar('citas', { indice: 'tecnicoId', valor: tecnicoId, filtro: (c) => ACTIVAS.includes(c.estado) && antes(c.inicio, fin) && antes(ini, c.fin) && antes(t.ahora, c.fin) });
        const afectadas = activas.filter((c) => limpios.some((b) => b.tipo === 'bloqueo' && antes(b.inicio, c.fin) && antes(c.inicio, b.fin))
          || !limpios.some((b) => b.tipo === 'disponible' && compararInstantes(b.inicio, c.inicio) <= 0 && compararInstantes(c.fin, b.fin) <= 0));
        if (afectadas.length) {
          throw ctx.error('REGLA', afectadas.length === 1
            ? 'Hay una visita reservada en ese horario. Reprográmala antes de quitar la disponibilidad.'
            : `Hay ${afectadas.length} visitas reservadas en esos horarios. Reprográmalas antes de quitar la disponibilidad.`, { citas: afectadas.map((c) => c.id) });
        }
        for (const d of t.consultar('disponibilidad', { indice: 'tecnicoId', valor: tecnicoId, filtro: (x) => !antes(x.inicio, ini) && antes(x.inicio, fin) })) t.eliminar('disponibilidad', d.id);
        const guardadas = limpios.map((b) => t.insertar('disponibilidad', b));
        t.emitir('disponibilidad.guardada', { tecnicoId, desde, hasta });
        return guardadas;
      });
    },
  },
});
