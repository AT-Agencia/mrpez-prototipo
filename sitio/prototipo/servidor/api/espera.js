// @ts-check
/**
 * Recurso `espera` (PV-14): lista de espera de cupos. Al cancelarse una visita, el servicio de agenda
 * ofrece el cupo liberado al primero compatible (ver `servidor/servicios/agenda.js`).
 */
import { definirRecurso } from './base.js';
import { servicioAgenda, resumenCliente, resumenAcuario, resumenUsuario } from './agenda.js';
import { diferenciaDias } from '../../nucleo/tiempo.js';

export default definirRecurso('espera', {
  consultas: {
    async listar({ estado } = {}, ctx) {
      const lista = ctx.almacen.consultar('espera', { filtro: (e) => (estado ? e.estado === estado : true), orden: 'creadoEn' });
      return lista.map((e, i) => {
        const cliente = ctx.almacen.obtener('clientes', e.clienteId);
        const tipo = ctx.almacen.obtener('tiposServicio', e.tipoServicioId);
        const zona = e.preferencia?.zonaId ? ctx.almacen.obtener('zonas', e.preferencia.zonaId) : null;
        const cita = e.estado === 'asignada' ? ctx.almacen.consultar('citas', { indice: 'clienteId', valor: e.clienteId, filtro: (c) => c.tipoServicioId === e.tipoServicioId && c.origen === 'lista-espera', orden: '-creadoEn', limite: 1 })[0] : null;
        return {
          ...e,
          posicion: i + 1,
          cliente: resumenCliente(cliente),
          acuarios: (e.acuarioIds || []).map((/** @type {string} */ id) => resumenAcuario(ctx.almacen.obtener('acuarios', id))).filter(Boolean),
          tipoServicio: tipo ? { id: tipo.id, nombre: tipo.nombre, tipo: tipo.tipo } : null,
          zona: zona ? { id: zona.id, nombre: zona.nombre } : null,
          tecnicoOfrecido: e.cupoOfrecido?.tecnicoId ? resumenUsuario(ctx.almacen.obtener('usuarios', e.cupoOfrecido.tecnicoId)) : null,
          esperaDias: Math.max(0, diferenciaDias(e.creadoEn, ctx.ahora)),
          cita: cita ? { id: cita.id, inicio: cita.inicio, estado: cita.estado } : null,
        };
      });
    },
  },
  comandos: {
    async agregar({ clienteId, tipoServicioId, acuarioIds = [], preferencia = {} } = {}, ctx) {
      const agenda = servicioAgenda(ctx);
      return ctx.tx((t) => agenda.agregarEspera(t, { clienteId, tipoServicioId, acuarioIds, preferencia }));
    },
    async retirar({ id } = {}, ctx) {
      const agenda = servicioAgenda(ctx);
      return ctx.tx((t) => agenda.retirarEspera(t, { id }));
    },
  },
});
