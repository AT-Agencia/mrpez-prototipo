// @ts-check
/**
 * Recurso `encargos` (PV-14): encargos semanales de alimento vivo. El pedido al proveedor se cierra
 * cada semana (`servicios.encargosCierre`) y el aviso al cliente sale al registrar la llegada.
 */
import { definirRecurso } from './base.js';
import { servicioAgenda, resumenCliente } from './agenda.js';
import { nombreCorto } from '../servicios/agenda.js';
import { cierreEncargos } from '../manejadores/servicios.js';
import { inicioDeSemana, diaCivil, compararInstantes, sumarDias } from '../../nucleo/tiempo.js';
import { esFechaCivil } from '../../contratos/entidades.js';

export default definirRecurso('encargos', {
  consultas: {
    async semana({ semana } = {}, ctx) {
      const lunes = inicioDeSemana(semana && esFechaCivil(semana) ? semana : diaCivil(ctx.ahora));
      const cierreEn = cierreEncargos(lunes, ctx.ajuste('servicios.encargosCierre'));
      const encargos = ctx.almacen.consultar('encargos', { indice: 'semana', valor: lunes, orden: 'creadoEn' }).map((e) => {
        const p = ctx.almacen.obtener('productos', e.productoId);
        return { ...e, cliente: resumenCliente(ctx.almacen.obtener('clientes', e.clienteId)), producto: p ? { id: p.id, nombre: p.nombre, precio: p.precio } : null };
      });
      const vivos = ctx.almacen.consultar('productos', { filtro: (p) => p.alimentoVivo && p.activo !== false, orden: 'nombre' }).map((p) => ({ id: p.id, nombre: p.nombre, precio: p.precio }));
      const cerrado = compararInstantes(ctx.ahora, cierreEn) >= 0 || encargos.some((e) => e.estado !== 'pedido' && e.estado !== 'cancelado');
      return { semana: lunes, encargos, cerrado, cierreEn, productos: vivos };
    },
  },
  comandos: {
    async crear({ clienteId, productoId, cantidad = 1, aDomicilio = false } = {}, ctx) {
      const cliente = clienteId ? ctx.almacen.obtener('clientes', clienteId) : null;
      if (!cliente) throw ctx.error('VALIDACION', 'Elige el cliente.');
      const producto = productoId ? ctx.almacen.obtener('productos', productoId) : null;
      if (!producto || !producto.alimentoVivo) throw ctx.error('VALIDACION', 'Elige un alimento vivo del catálogo.');
      const n = Math.trunc(Number(cantidad));
      if (!(n >= 1 && n <= 20)) throw ctx.error('VALIDACION', 'La cantidad va de 1 a 20 porciones.');
      const lunes = inicioDeSemana(diaCivil(ctx.ahora));
      const cierre = cierreEncargos(lunes, ctx.ajuste('servicios.encargosCierre'));
      const cerrada = compararInstantes(ctx.ahora, cierre) >= 0;
      // Después del cierre, el encargo entra al pedido de la semana siguiente.
      const semana = cerrada ? sumarDias(lunes, 7) : lunes;
      return ctx.tx((t) => {
        const e = t.insertar('encargos', { clienteId: cliente.id, productoId: producto.id, cantidad: n, semana, aDomicilio: !!aDomicilio, estado: 'pedido', avisadoEn: null });
        t.emitir('encargo.actualizado', { encargoId: e.id, clienteId: cliente.id, estado: 'pedido' });
        return e;
      });
    },
    async registrarLlegada({ ids = [], parcial = false } = {}, ctx) {
      const agenda = servicioAgenda(ctx);
      if (!Array.isArray(ids) || !ids.length) throw ctx.error('VALIDACION', 'Elige los encargos que llegaron.');
      return ctx.tx(async (t) => {
        let avisados = 0;
        for (const id of ids) {
          const e = t.obtener('encargos', id);
          if (!e) throw ctx.error('NO_ENCONTRADO', 'Uno de los encargos ya no existe.');
          if (!['pedido', 'cerrado', 'llego-parcial'].includes(e.estado)) continue;
          const estado = parcial ? 'llego-parcial' : 'llego';
          const cliente = t.obtener('clientes', e.clienteId);
          const producto = t.obtener('productos', e.productoId);
          const nombreProducto = String(producto?.nombre ?? 'alimento vivo').replace(/\s*\(porción\)/i, '').toLowerCase();
          const m = await agenda.avisar(t, e.aDomicilio
            ? { clienteId: e.clienteId, texto: `Hola ${nombreCorto(cliente)}, ya llegó tu encargo de ${nombreProducto}${parcial ? ' (llegó una parte; te avisamos cuando entre el resto)' : ''}. Hoy te lo llevamos a domicilio.`, claveEvento: `encargo:${e.id}:${estado}`, origenId: e.id }
            : { clienteId: e.clienteId, plantillaClave: parcial ? undefined : 'encargo-llego', variables: { nombre: nombreCorto(cliente), producto: nombreProducto }, texto: `Hola ${nombreCorto(cliente)}, ya llegó ${parcial ? 'una parte de ' : ''}tu encargo de ${nombreProducto}. Puedes recogerlo en la tienda hoy o mañana.`, claveEvento: `encargo:${e.id}:${estado}`, origenId: e.id });
          if (m) avisados += 1;
          t.actualizar('encargos', e.id, { estado, avisadoEn: t.ahora });
          t.emitir('encargo.actualizado', { encargoId: e.id, clienteId: e.clienteId, estado });
        }
        return { avisados };
      });
    },
  },
});
