// @ts-check
/**
 * Recurso `tareas` (PV-10): tareas internas en cola compartida o asignadas. Crear pasa por el
 * servicio compartido `tareas` (el mismo que usan los manejadores de los demás módulos).
 */
import { definirRecurso, paginar } from './base.js';
import { grupoDe, raizDe } from './clientes.js';
import crearServicioTareas from '../servicios/tareas.js';
import { compararInstantes, diaCivil, sumarDias, instante } from '../../nucleo/tiempo.js';
import { diaHabilSiguiente } from '../../nucleo/festivos.js';

const ABIERTAS = ['abierta', 'en-curso'];

/** @param {any} ctx */
const servicio = (ctx) => ctx.servicios?.tareas ?? crearServicioTareas({ servicios: ctx.servicios });

/** @param {any} ctx @param {any} tarea */
const puedeTocar = (ctx, tarea) => ctx.puede('tareas.gestionar', tarea);

export default definirRecurso('tareas', {
  consultas: {
    async listar({ filtro = {}, pagina, porPagina } = {}, ctx) {
      const a = ctx.almacen;
      const uid = ctx.sesion?.usuario?.id;
      const rol = ctx.sesion?.rol;
      const alcance = filtro.alcance ?? 'todas';
      const ids = filtro.clienteId ? new Set(grupoDe(a, raizDe(a, filtro.clienteId))) : null;
      const estados = filtro.estado ? [].concat(filtro.estado) : null;
      const lista = a.consultar('tareas', {
        filtro: (x) => (!ids || ids.has(x.clienteId))
          && (!estados || estados.includes(x.estado))
          && (!filtro.tipo || x.tipo === filtro.tipo)
          && ctx.puede('tareas.ver', x)
          && (alcance === 'todas' || (alcance === 'mias' ? x.asignadaA === uid : !x.asignadaA && (!x.rolDestino || x.rolDestino === rol))),
      }).sort((x, y) => Number(ABIERTAS.includes(y.estado)) - Number(ABIERTAS.includes(x.estado))
        || (x.venceEn && y.venceEn ? compararInstantes(x.venceEn, y.venceEn) : x.venceEn ? -1 : y.venceEn ? 1 : 0)
        || compararInstantes(y.creadoEn, x.creadoEn));
      const p = paginar(lista, { pagina, porPagina });
      const usuarios = new Map(a.consultar('usuarios').map((u) => [u.id, u.nombre]));
      return {
        ...p,
        elementos: p.elementos.map((x) => ({
          ...x,
          asignadaNombre: x.asignadaA ? usuarios.get(x.asignadaA) ?? null : null,
          creadaPorNombre: x.creadaPor ? usuarios.get(x.creadaPor) ?? null : null,
          cliente: x.clienteId ? { id: raizDe(a, x.clienteId), nombre: a.obtener('clientes', raizDe(a, x.clienteId))?.nombre ?? null } : null,
          vencida: !!x.venceEn && ABIERTAS.includes(x.estado) && compararInstantes(x.venceEn, ctx.ahora) < 0,
        })),
      };
    },
  },
  comandos: {
    async crear(entrada = {}, ctx) {
      return ctx.tx((t) => {
        if (entrada.clienteId && !t.obtener('clientes', entrada.clienteId)) throw ctx.error('NO_ENCONTRADO', 'No encontramos este cliente.');
        const asignadaA = ctx.sesion?.rol === 'tecnico' ? ctx.sesion.usuario.id : entrada.asignadaA;
        try {
          return servicio(ctx).crear(t, { ...entrada, clienteId: entrada.clienteId ? raizDe(t, entrada.clienteId) : null, asignadaA, origen: 'persona' });
        } catch (e) {
          if (/** @type {any} */ (e)?.codigo === 'VALIDACION') throw ctx.error('VALIDACION', /** @type {any} */ (e).message);
          throw e;
        }
      });
    },
    async actualizar({ id, version, accion, usuarioId, nota, hasta } = {}, ctx) {
      return ctx.tx((t) => {
        const tarea = t.obtener('tareas', id);
        if (!tarea) throw ctx.error('NO_ENCONTRADO', 'Esta tarea ya no existe.');
        if (version !== undefined && tarea.version !== version) throw ctx.error('CONFLICTO_VERSION');
        const uid = ctx.sesion?.usuario?.id ?? null;
        if (!puedeTocar(ctx, tarea) && !(accion === 'tomar' && !tarea.asignadaA && ctx.puede('tareas.gestionar'))) throw ctx.error('SIN_PERMISO');
        /** @type {Record<string, any>} */
        let cambios;
        switch (accion) {
          case 'tomar': cambios = { asignadaA: uid, estado: 'en-curso' }; break;
          case 'asignar': {
            if (usuarioId && !t.obtener('usuarios', usuarioId)) throw ctx.error('VALIDACION', 'Esa persona no está en el equipo.');
            cambios = { asignadaA: usuarioId || null, estado: usuarioId ? tarea.estado : 'abierta' };
            break;
          }
          case 'completar': cambios = { estado: 'hecha' }; break;
          case 'descartar': cambios = { estado: 'descartada' }; break;
          case 'reabrir': cambios = { estado: 'abierta' }; break;
          case 'posponer': {
            // Sin fecha: el siguiente día hábil a las 9:00 a. m. La tarea sigue abierta y con su responsable.
            if (!ABIERTAS.includes(tarea.estado)) throw ctx.error('REGLA', 'Solo se pospone una tarea abierta.');
            const dia = hasta ? String(hasta).slice(0, 10) : diaHabilSiguiente(sumarDias(diaCivil(ctx.ahora), 1));
            if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || dia <= diaCivil(ctx.ahora)) throw ctx.error('VALIDACION', 'Elige un día después de hoy.');
            cambios = { venceEn: instante(dia, '09:00') };
            break;
          }
          default: throw ctx.error('VALIDACION', 'Acción de tarea desconocida.');
        }
        if (nota) cambios.detalle = `${tarea.detalle ? `${tarea.detalle}\n` : ''}${String(nota).slice(0, 300)}`;
        const nueva = t.actualizar('tareas', id, cambios);
        t.emitir('tarea.actualizada', { tareaId: id, estado: nueva.estado, asignadaA: nueva.asignadaA ?? null });
        const notificaciones = ctx.servicios?.notificaciones;
        if (accion === 'asignar' && usuarioId && usuarioId !== uid && notificaciones) {
          notificaciones.crear(t, { usuarioId, tipo: 'asignacion', clave: `tarea:${id}:asignada:${usuarioId}:${nueva.version}`, texto: `${ctx.sesion?.usuario?.nombre ?? 'Alguien'} te asignó una tarea: ${tarea.titulo}`, enlace: tarea.clienteId ? `/clientes/${tarea.clienteId}` : '/hoy' });
        }
        return nueva;
      });
    },
  },
});
