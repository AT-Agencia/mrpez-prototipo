// @ts-check
/**
 * Recurso `notificaciones` (PV-05): centro de notificaciones de la persona activa.
 */
import { definirRecurso } from './base.js';
import { esPara } from '../servicios/notificaciones.js';

const POR_PAGINA = 30;

/** Más recientes primero. */
const reciente = (a, b) => (a.creadoEn < b.creadoEn ? 1 : a.creadoEn > b.creadoEn ? -1 : 0);

export default definirRecurso('notificaciones', {
  consultas: {
    async listar({ alcance = 'mias', pagina = 1 } = {}, ctx) {
      const alc = alcance === 'todas' ? 'todas' : 'mias';
      const todas = ctx.almacen.consultar('notificaciones', { filtro: (n) => esPara(n, ctx.sesion, alc), orden: reciente });
      const p = Math.max(1, Number(pagina) || 1);
      return { elementos: todas.slice((p - 1) * POR_PAGINA, p * POR_PAGINA), total: todas.length, pagina: p, porPagina: POR_PAGINA };
    },
    async contar(_entrada, ctx) {
      return { noLeidas: ctx.almacen.contar('notificaciones', { filtro: (n) => !n.leidaEn && esPara(n, ctx.sesion, 'mias') }) };
    },
  },
  comandos: {
    async marcarLeidas({ ids } = {}, ctx) {
      return ctx.tx((t) => {
        const pedidas = Array.isArray(ids) ? new Set(ids) : null;
        const pendientes = t.consultar('notificaciones', {
          filtro: (n) => !n.leidaEn && (pedidas ? pedidas.has(n.id) && esPara(n, ctx.sesion, 'todas') : esPara(n, ctx.sesion, 'mias')),
        });
        for (const n of pendientes) t.actualizar('notificaciones', n.id, { leidaEn: t.ahora });
        return { marcadas: pendientes.length };
      });
    },
  },
});
