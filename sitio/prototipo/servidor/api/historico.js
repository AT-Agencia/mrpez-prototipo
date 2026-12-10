// @ts-check
/**
 * Recurso `historico` (PV-10): expediente importado del tablero anterior. Solo consulta: no crea
 * tareas ni mensajes. Reanudar un seguimiento exige confirmación y lo hace el servicio de seguimientos.
 */
import { definirRecurso, paginar } from './base.js';
import { grupoDe, raizDe, puedeVerCliente } from './clientes.js';
import { coincideBusqueda } from '../../nucleo/texto.js';

export default definirRecurso('historico', {
  consultas: {
    async listar({ filtro = {}, pagina, porPagina } = {}, ctx) {
      const a = ctx.almacen;
      let ids = null;
      if (filtro.clienteId) {
        if (!a.obtener('clientes', filtro.clienteId)) throw ctx.error('NO_ENCONTRADO', 'No encontramos este cliente.');
        if (!puedeVerCliente(ctx, filtro.clienteId)) throw ctx.error('SIN_PERMISO');
        ids = new Set(grupoDe(a, raizDe(a, filtro.clienteId)));
      } else if (ctx.sesion?.rol === 'tecnico') throw ctx.error('SIN_PERMISO');
      const clientes = new Map();
      const nombre = (id) => {
        if (!id) return null;
        if (!clientes.has(id)) { const r = raizDe(a, id); clientes.set(id, { id: r, nombre: a.obtener('clientes', r)?.nombre ?? null }); }
        return clientes.get(id);
      };
      const lista = a.consultar('historico', {
        filtro: (h) => (!ids || ids.has(h.clienteId))
          && (!filtro.estadoOriginal || h.estadoOriginal === filtro.estadoOriginal)
          && (!filtro.lista || h.lista === filtro.lista)
          && (filtro.sinCliente ? !h.clienteId : true)
          && (!filtro.texto || coincideBusqueda(`${h.titulo} ${h.resumen} ${h.lista} ${h.etapa} ${nombre(h.clienteId)?.nombre ?? ''}`, filtro.texto)),
      }).sort((x, y) => y.fechaOriginal.localeCompare(x.fechaOriginal));
      const p = paginar(lista, { pagina, porPagina });
      const listas = {};
      for (const h of a.consultar('historico')) listas[h.lista] = (listas[h.lista] ?? 0) + 1;
      return { ...p, elementos: p.elementos.map((h) => ({ ...h, cliente: nombre(h.clienteId) })), listas };
    },
  },
  comandos: {
    async reanudar({ expedienteId, seguimientoId } = {}, ctx) {
      const inscribir = ctx.servicios?.seguimientos?.inscribir;
      if (!inscribir) throw ctx.error('NO_DISPONIBLE', 'Los seguimientos automáticos todavía no están disponibles para reanudar expedientes.');
      return ctx.tx((t) => {
        const h = t.obtener('historico', expedienteId);
        if (!h) throw ctx.error('NO_ENCONTRADO', 'No encontramos este expediente.');
        if (!h.clienteId) throw ctx.error('REGLA', 'Primero vincula el expediente a un cliente.');
        if (h.reanudado) throw ctx.error('REGLA', 'Este expediente ya se reanudó.');
        if (!t.obtener('seguimientos', seguimientoId)) throw ctx.error('VALIDACION', 'Elige el seguimiento en el que debe continuar.');
        const clienteId = raizDe(t, h.clienteId);
        const ins = inscribir(t, { seguimientoId, clienteId });
        t.actualizar('historico', h.id, { reanudado: true });
        t.emitir('historico.reanudado', { expedienteId: h.id, clienteId, seguimientoId });
        return ins;
      });
    },
  },
});
