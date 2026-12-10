// @ts-check
/**
 * Recurso `solicitudes` (PV-14): tablero de solicitudes de servicio, enlace personal de reserva y
 * verificación de la dirección antes de habilitar la reserva.
 */
import { definirRecurso } from './base.js';
import { solicitudParaTablero, servicioAgenda } from './agenda.js';
import { urlEnlace } from '../servicios/enlaces.js';
import { nombreCorto } from '../servicios/agenda.js';
import { coberturaDe } from '../../nucleo/agenda.js';
import { sumarDias, diferenciaDias } from '../../nucleo/tiempo.js';
import { formatoFecha } from '../../nucleo/formato.js';

export const ETAPAS = ['nueva', 'por-agendar', 'agendada', 'en-espera', 'cerrada'];
/** Las cerradas se muestran durante este número de días. */
const DIAS_CERRADAS = 30;

/** @param {any} ctx @param {string} id */
function exigirSolicitud(ctx, id) {
  const s = id ? ctx.almacen.obtener('solicitudes', id) : null;
  if (!s) throw ctx.error('NO_ENCONTRADO', 'Esa solicitud no existe.');
  return s;
}

export default definirRecurso('solicitudes', {
  consultas: {
    async tablero({ filtro = {} } = {}, ctx) {
      const aj = ctx.ajustes();
      const { motivo = null, antiguedadDias = null, origen = null, texto = null } = filtro || {};
      const q = texto ? String(texto).toLowerCase() : null;
      /** @type {Record<string, any[]>} */
      const tablero = Object.fromEntries(ETAPAS.map((e) => [e, []]));
      const lista = ctx.almacen.consultar('solicitudes', {
        filtro: (s) => {
          if (s.etapa === 'cerrada' && diferenciaDias(s.actualizadoEn, ctx.ahora) > DIAS_CERRADAS) return false;
          if (motivo && s.motivoCierre !== motivo) return false;
          if (origen && s.origen !== origen) return false;
          if (antiguedadDias != null && diferenciaDias(s.creadoEn, ctx.ahora) < Number(antiguedadDias)) return false;
          return true;
        },
        orden: 'creadoEn',
      });
      for (const s of lista) {
        const item = solicitudParaTablero(ctx.almacen, s, ctx.ahora, aj);
        if (q && !String(item.cliente?.nombre ?? '').toLowerCase().includes(q)) continue;
        tablero[s.etapa]?.push(item);
      }
      tablero.cerrada.reverse();
      return tablero;
    },
  },

  comandos: {
    async crear({ clienteId, acuarioIds = [], tipoServicioId, origen = 'equipo' } = {}, ctx) {
      const cliente = clienteId ? ctx.almacen.obtener('clientes', clienteId) : null;
      if (!cliente) throw ctx.error('NO_ENCONTRADO', 'Ese cliente no existe.');
      const tipo = tipoServicioId ? ctx.almacen.obtener('tiposServicio', tipoServicioId) : null;
      if (!tipo) throw ctx.error('VALIDACION', 'Elige el tipo de servicio.');
      if (tipo.tipo === 'mantenimiento' && !acuarioIds.length) throw ctx.error('VALIDACION', 'Elige al menos un acuario.');
      for (const a of acuarioIds) if (ctx.almacen.obtener('acuarios', a)?.clienteId !== cliente.id) throw ctx.error('VALIDACION', 'Ese acuario no es de este cliente.');
      const o = ['seguimiento', 'equipo', 'cliente', 'plan'].includes(origen) ? origen : 'equipo';
      return ctx.tx((t) => {
        const abierta = t.consultar('solicitudes', { indice: 'clienteId', valor: cliente.id, filtro: (s) => ['nueva', 'por-agendar', 'en-espera'].includes(s.etapa) && s.tipoServicioId === tipo.id && (!acuarioIds.length || s.acuarioIds.some((/** @type {string} */ a) => acuarioIds.includes(a))), limite: 1 })[0];
        if (abierta) throw ctx.error('REGLA', `${cliente.nombre} ya tiene una solicitud abierta para ese servicio.`, { solicitudId: abierta.id });
        const s = t.insertar('solicitudes', { clienteId: cliente.id, acuarioIds, tipoServicioId: tipo.id, etapa: o === 'equipo' ? 'por-agendar' : 'nueva', motivoCierre: null, origen: o, invitadaEn: null, citaId: null });
        t.emitir('solicitud.creada', { solicitudId: s.id, clienteId: cliente.id, origen: o });
        return s;
      });
    },

    async mover({ id, etapa, motivo = null } = {}, ctx) {
      if (!ETAPAS.includes(etapa)) throw ctx.error('VALIDACION', 'Columna no válida.');
      const s = exigirSolicitud(ctx, id);
      if (s.etapa === etapa) return s;
      if (etapa === 'agendada') throw ctx.error('REGLA', 'Para pasarla a «Agendada», elige un cupo en la agenda.');
      if (etapa === 'cerrada' && !String(motivo || '').trim()) throw ctx.error('VALIDACION', 'Elige el motivo del cierre.');
      if (s.etapa === 'agendada' && s.citaId) {
        const cita = ctx.almacen.obtener('citas', s.citaId);
        if (cita && ['reservada', 'confirmada'].includes(cita.estado)) throw ctx.error('REGLA', 'Tiene una visita reservada: cancélala primero desde la agenda.');
      }
      return ctx.tx((t) => {
        const hecha = t.actualizar('solicitudes', s.id, { etapa, motivoCierre: etapa === 'cerrada' ? String(motivo).trim() : null, ...(etapa !== 'agendada' && s.etapa === 'agendada' ? { citaId: null } : {}) });
        t.emitir('solicitud.movida', { solicitudId: s.id, de: s.etapa, a: etapa, motivo: motivo ? String(motivo) : null });
        if (etapa === 'en-espera') {
          const ya = t.consultar('espera', { filtro: (e) => e.clienteId === s.clienteId && e.tipoServicioId === s.tipoServicioId && ['esperando', 'ofrecida'].includes(e.estado), limite: 1 })[0];
          if (!ya) {
            const cliente = t.obtener('clientes', s.clienteId);
            const e = t.insertar('espera', { clienteId: s.clienteId, tipoServicioId: s.tipoServicioId, acuarioIds: s.acuarioIds, preferencia: { dias: [], franja: null, zonaId: cliente?.zonaId ?? null }, estado: 'esperando', ofertaHasta: null });
            t.emitir('espera.actualizada', { esperaId: e.id, estado: 'esperando', citaId: null });
          }
        }
        return hecha;
      });
    },

    async enviarEnlace({ solicitudId } = {}, ctx) {
      const agenda = servicioAgenda(ctx);
      const s = exigirSolicitud(ctx, solicitudId);
      if (!['nueva', 'por-agendar', 'en-espera'].includes(s.etapa)) throw ctx.error('REGLA', 'Esta solicitud ya no está por agendar.');
      const aj = ctx.ajustes();
      const cliente = ctx.almacen.obtener('clientes', s.clienteId);
      if (!cliente) throw ctx.error('NO_ENCONTRADO', 'El cliente de la solicitud no existe.');
      if (cliente.baja === 'todo') throw ctx.error('REGLA', `${cliente.nombre} pidió no recibir mensajes.`);
      const zona = cliente.zonaId ? ctx.almacen.obtener('zonas', cliente.zonaId) : null;
      if (zona?.estado === 'fuera') throw ctx.error('REGLA', `La dirección de ${cliente.nombre} está fuera de la zona de cobertura.`);
      if (aj['servicios.verificarDireccion'] !== false && !cliente.direccionVerificada) {
        throw ctx.error('REGLA', `Verifica la dirección de ${cliente.nombre} antes de enviar el enlace.`, { motivo: 'direccion-sin-verificar' });
      }
      return ctx.tx(async (t) => {
        const validoHasta = `${sumarDias(t.ahora.slice(0, 10), aj['servicios.enlaceVigenciaDias'] ?? 14)}T23:59:00-05:00`;
        const enlace = ctx.servicios.enlaces.emitir(t, { tipo: 'reserva', clienteId: cliente.id, referenciaId: s.id, validoHasta, reutilizar: true });
        const tipo = t.obtener('tiposServicio', s.tipoServicioId);
        const url = urlEnlace(enlace);
        // Con la conversación abierta va como mensaje de servicio. Fuera de la ventana de 24 horas
        // necesita plantilla: responder a una visita que el cliente pidió (él, su plan o el equipo a su
        // nombre) o invitar al mantenimiento que ya trae su kit es servicio. Solo la invitación que nace
        // de un seguimiento para vender otra visita es publicidad y exige autorización de promociones.
        const ventana = ctx.servicios.mensajeria?.ventana ? ctx.servicios.mensajeria.ventana(t, { clienteId: cliente.id }) : null;
        const incluido = t.consultar('beneficios', { indice: 'clienteId', valor: cliente.id, filtro: (b) => b.estado === 'disponible' && s.acuarioIds.includes(b.acuarioId), limite: 1 }).length > 0;
        const publicidad = s.origen === 'seguimiento' && !incluido;
        const acuario = s.acuarioIds[0] ? t.obtener('acuarios', s.acuarioIds[0]) : null;
        const servicio = String(tipo?.nombre ?? 'visita').toLowerCase();
        const mensaje = await agenda.avisar(t, {
          clienteId: cliente.id,
          ...(ventana?.abierta ? {} : {
            plantillaClave: incluido ? 'invitacion-incluido' : publicidad ? 'invitacion-repetir' : 'enlace-reserva',
            proposito: publicidad ? 'promociones' : 'servicio',
            variables: { nombre: nombreCorto(cliente), acuario: String(acuario?.nombre ?? 'tu acuario').toLowerCase(), servicio, vence: formatoFecha(validoHasta, 'larga'), enlace: url },
          }),
          texto: `Hola ${nombreCorto(cliente)}, aquí tienes tu enlace personal para elegir el día y la hora de tu ${servicio}: ${url}. Vale hasta el ${formatoFecha(validoHasta, 'larga')}.`,
          claveEvento: `solicitud:${s.id}:enlace:${enlace.id}:${t.ahora}`, origenId: s.id,
        });
        const etapa = s.etapa === 'nueva' ? 'por-agendar' : s.etapa;
        t.actualizar('solicitudes', s.id, { invitadaEn: t.ahora, etapa });
        if (etapa !== s.etapa) t.emitir('solicitud.movida', { solicitudId: s.id, de: s.etapa, a: etapa, motivo: 'Enlace enviado' });
        return { enlace, mensaje, url };
      });
    },

    async verificarDireccion({ clienteId, zonaId, direccion, barrio } = {}, ctx) {
      const cliente = clienteId ? ctx.almacen.obtener('clientes', clienteId) : null;
      if (!cliente) throw ctx.error('NO_ENCONTRADO', 'Ese cliente no existe.');
      const texto = String(direccion || '').trim();
      if (texto.length < 6) throw ctx.error('VALIDACION', 'Escribe la dirección completa.');
      const zonas = ctx.almacen.consultar('zonas');
      const zona = zonaId ? zonas.find((z) => z.id === zonaId) : null;
      const deducida = coberturaDe(barrio ?? cliente.barrio, zonas);
      const final = zona ?? (deducida.zonaId ? zonas.find((z) => z.id === deducida.zonaId) : null);
      if (!final) throw ctx.error('VALIDACION', 'Elige la zona de la dirección.');
      if (final.estado === 'fuera') throw ctx.error('REGLA', `${final.nombre} está fuera de la zona de cobertura. La dirección no se puede verificar para visitas.`);
      return ctx.tx((t) => {
        const campos = ['direccion', 'zonaId', 'direccionVerificada'];
        const parche = { direccion: texto, zonaId: final.id, direccionVerificada: true };
        if (barrio) { /** @type {any} */ (parche).barrio = String(barrio).trim(); campos.push('barrio'); }
        const hecho = t.actualizar('clientes', cliente.id, parche);
        t.emitir('cliente.actualizado', { clienteId: cliente.id, campos });
        for (const caso of t.consultar('revision', { indice: 'estado', valor: 'abierto', filtro: (r) => r.tipo === 'direccion-por-verificar' && (r.referencia?.id === cliente.id || r.candidatos?.some((/** @type {any} */ c) => c.clienteId === cliente.id)) })) {
          t.actualizar('revision', caso.id, { estado: 'resuelto', resolucion: 'corregir', resueltoPor: ctx.sesion?.usuario?.id ?? null, resueltoEn: t.ahora });
          t.emitir('revision.resuelta', { casoId: caso.id, resolucion: 'corregir' });
        }
        return hecho;
      });
    },
  },
});
