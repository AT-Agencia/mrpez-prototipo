// @ts-check
/**
 * Recurso `planes` (PV-14): planes de mantenimiento recurrente. Siete días antes de la próxima visita
 * el planificador propone y retiene un cupo que el cliente confirma (`servicios.planPropuesta`).
 */
import { definirRecurso } from './base.js';
import { servicioAgenda, resumenCliente, resumenAcuario } from './agenda.js';
import { tarifaPorLitros } from '../../nucleo/agenda.js';
import { diaCivil, sumarDias, compararInstantes, instante } from '../../nucleo/tiempo.js';
import { esFechaCivil } from '../../contratos/entidades.js';

const ESTADOS = ['activo', 'pausado', 'en-riesgo', 'terminado'];

export default definirRecurso('planes', {
  consultas: {
    async listar({ estado } = {}, ctx) {
      const aj = ctx.ajustes();
      return ctx.almacen.consultar('planes', { filtro: (p) => (estado ? p.estado === estado : true), orden: 'creadoEn' }).map((p) => {
        const cliente = ctx.almacen.obtener('clientes', p.clienteId);
        const acuario = ctx.almacen.obtener('acuarios', p.acuarioId);
        const citas = ctx.almacen.consultar('citas', { indice: 'clienteId', valor: p.clienteId, filtro: (c) => c.acuarioIds.includes(p.acuarioId) && c.tipoServicioId && c.estado !== 'cancelada', orden: '-inicio' });
        const ultima = citas.find((c) => c.estado === 'realizada') ?? null;
        const proxima = citas.filter((c) => ['reservada', 'confirmada', 'en-camino', 'en-curso'].includes(c.estado)).at(-1) ?? null;
        const tipo = ctx.almacen.consultar('tiposServicio', { filtro: (x) => x.tipo === 'mantenimiento', limite: 1 })[0];
        return {
          ...p,
          cliente: resumenCliente(cliente),
          acuario: resumenAcuario(acuario),
          ultimaVisita: ultima ? { id: ultima.id, inicio: ultima.inicio } : null,
          citaPropuesta: proxima ? { id: proxima.id, inicio: proxima.inicio, estado: proxima.estado, tecnicoId: proxima.tecnicoId } : null,
          visitasRealizadas: citas.filter((c) => c.estado === 'realizada' && c.planId === p.id).length,
          tarifaSuelta: tipo && acuario ? tarifaPorLitros(tipo, acuario.litros) : null,
          frecuencias: aj['servicios.planesFrecuenciasDias'] ?? [30, 42, 60],
        };
      });
    },
  },
  comandos: {
    async guardar({ plan = {}, version } = {}, ctx) {
      const agenda = servicioAgenda(ctx);
      const aj = ctx.ajustes();
      const frecuencias = aj['servicios.planesFrecuenciasDias'] ?? [30, 42, 60];
      const actual = plan.id ? ctx.almacen.obtener('planes', plan.id) : null;
      if (plan.id && !actual) throw ctx.error('NO_ENCONTRADO', 'Ese plan no existe.');
      const datos = { ...(actual || {}), ...plan };
      if (!datos.clienteId || !ctx.almacen.obtener('clientes', datos.clienteId)) throw ctx.error('VALIDACION', 'Elige el cliente.');
      const acuario = datos.acuarioId ? ctx.almacen.obtener('acuarios', datos.acuarioId) : null;
      if (!acuario || acuario.clienteId !== datos.clienteId) throw ctx.error('VALIDACION', 'Elige un acuario del cliente.');
      if (!frecuencias.includes(Number(datos.frecuenciaDias))) throw ctx.error('VALIDACION', 'Elige una de las frecuencias del plan.');
      if (!ESTADOS.includes(datos.estado ?? 'activo')) throw ctx.error('VALIDACION', 'Estado del plan no válido.');
      if (datos.proximaVisita && !esFechaCivil(datos.proximaVisita)) throw ctx.error('VALIDACION', 'La próxima visita no es una fecha válida.');
      if (datos.proximaVisita && compararInstantes(instante(datos.proximaVisita), instante(diaCivil(ctx.ahora))) < 0) throw ctx.error('VALIDACION', 'La próxima visita no puede quedar en el pasado.');
      const tipo = ctx.almacen.consultar('tiposServicio', { filtro: (x) => x.tipo === 'mantenimiento', limite: 1 })[0];
      const tarifa = tipo ? tarifaPorLitros(tipo, acuario.litros) : null;
      const precio = datos.precio != null ? Math.round(Number(datos.precio)) : tarifa;
      if (!Number.isInteger(precio) || precio <= 0) throw ctx.error('VALIDACION', 'Escribe el precio acordado del plan.');
      return ctx.tx((t) => {
        if (!actual) {
          const otro = t.consultar('planes', { indice: 'clienteId', valor: datos.clienteId, filtro: (p) => p.acuarioId === acuario.id && ['activo', 'pausado', 'en-riesgo'].includes(p.estado), limite: 1 })[0];
          if (otro) throw ctx.error('REGLA', 'Ese acuario ya tiene un plan vigente.');
        }
        const campos = {
          clienteId: datos.clienteId, acuarioId: acuario.id, frecuenciaDias: Number(datos.frecuenciaDias), precio,
          estado: datos.estado ?? 'activo', proximaVisita: datos.estado === 'terminado' ? null : (datos.proximaVisita ?? sumarDias(diaCivil(t.ahora), Number(datos.frecuenciaDias))),
          cupoRetenidoHasta: datos.cupoRetenidoHasta ?? null,
        };
        const guardado = actual ? t.actualizar('planes', actual.id, campos, version) : t.insertar('planes', campos);
        t.emitir('plan.actualizado', { planId: guardado.id, clienteId: guardado.clienteId, estado: guardado.estado });
        if (actual && actual.proximaVisita && actual.proximaVisita !== guardado.proximaVisita) ctx.planificador.cancelar(t, `plan:${actual.id}:${actual.proximaVisita}`);
        if (guardado.estado === 'activo') agenda.programarPropuesta(t, guardado);
        else if (actual?.proximaVisita) ctx.planificador.cancelar(t, `plan:${actual.id}:${actual.proximaVisita}`);
        return guardado;
      });
    },
  },
});
