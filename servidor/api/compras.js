// @ts-check
/**
 * Recurso `compras` (PV-10): documentos de venta con su detalle, notas crédito y bono.
 * Las compras de una ficha fusionada se listan con la ficha de destino.
 */
import { definirRecurso, paginar } from './base.js';
import { grupoDe, raizDe, puedeVerCliente } from './clientes.js';
import { compararInstantes, diaCivil } from '../../nucleo/tiempo.js';

/** @param {any} a */
const mapaProductos = (a) => new Map(a.consultar('productos').map((p) => [p.id, p]));

/** @param {any} v @param {Map<string, any>} productos */
function conResumen(v, productos) {
  const nombres = (v.lineas || []).map((l) => productos.get(l.productoId)?.nombre).filter(Boolean);
  return {
    ...v,
    resumen: nombres.slice(0, 2).join(', ') + (nombres.length > 2 ? ` y ${nombres.length - 2} más` : ''),
    unidades: (v.lineas || []).reduce((s, l) => s + (l.cantidad || 0), 0),
    conKit: (v.lineas || []).some((l) => productos.get(l.productoId)?.esKit),
  };
}

export default definirRecurso('compras', {
  consultas: {
    async listar({ filtro = {}, orden, pagina, porPagina } = {}, ctx) {
      const a = ctx.almacen;
      let ids = null;
      if (filtro.clienteId) {
        if (!a.obtener('clientes', filtro.clienteId)) throw ctx.error('NO_ENCONTRADO', 'No encontramos este cliente.');
        if (!puedeVerCliente(ctx, filtro.clienteId)) throw ctx.error('SIN_PERMISO', 'Solo puedes ver los clientes de tus visitas.');
        ids = new Set(grupoDe(a, raizDe(a, filtro.clienteId)));
      } else if (ctx.sesion?.rol === 'tecnico') throw ctx.error('SIN_PERMISO');
      const lista = a.consultar('compras', {
        filtro: (v) => (!ids || ids.has(v.clienteId))
          && compararInstantes(v.fecha, ctx.ahora) <= 0
          && (!filtro.desde || diaCivil(v.fecha) >= filtro.desde)
          && (!filtro.hasta || diaCivil(v.fecha) <= filtro.hasta)
          && (filtro.ventaMostrador === undefined || filtro.ventaMostrador === null || v.ventaMostrador === !!filtro.ventaMostrador),
      });
      const sentido = orden?.sentido === 'asc' ? 1 : -1;
      if (orden?.clave === 'total') lista.sort((x, y) => sentido * (x.total - y.total));
      else lista.sort((x, y) => sentido * compararInstantes(x.fecha, y.fecha));
      const p = paginar(lista, { pagina, porPagina });
      const productos = mapaProductos(a);
      const totales = lista.reduce((s, v) => s + (v.tipoDocumento === 'factura' ? v.total : -Math.abs(v.total)), 0);
      return { ...p, elementos: p.elementos.map((v) => conResumen(v, productos)), totalNeto: totales };
    },

    async obtener({ id } = {}, ctx) {
      const a = ctx.almacen;
      const compra = id ? a.obtener('compras', id) : null;
      if (!compra) throw ctx.error('NO_ENCONTRADO', 'No encontramos esta compra.');
      if (compra.clienteId ? !puedeVerCliente(ctx, compra.clienteId) : ctx.sesion?.rol === 'tecnico') throw ctx.error('SIN_PERMISO');
      const productos = mapaProductos(a);
      const categorias = new Map(a.consultar('categorias').map((c) => [c.id, c.nombre]));
      const usados = (compra.lineas || []).map((l) => productos.get(l.productoId)).filter(Boolean)
        .map((p) => ({ id: p.id, nombre: p.nombre, codigoOrigen: p.codigoOrigen, categoria: categorias.get(p.categoriaId) ?? null, esKit: p.esKit, incluyeMantenimiento: p.incluyeMantenimiento }));
      const notasCredito = a.consultar('compras', { filtro: (v) => v.referenciaId === id }).map((v) => conResumen(v, productos));
      const referencia = compra.referenciaId ? a.obtener('compras', compra.referenciaId) : null;
      const bono = compra.bonoId ? a.obtener('bonos', compra.bonoId) : null;
      const cliente = compra.clienteId ? a.obtener('clientes', raizDe(a, compra.clienteId)) : null;
      const sincronizacion = compra.sincronizacionId ? a.obtener('sincronizaciones', compra.sincronizacionId) : null;
      return {
        compra: conResumen(compra, productos),
        productos: usados,
        notasCredito,
        referencia: referencia ? { id: referencia.id, documento: referencia.documento.canonico, fecha: referencia.fecha, total: referencia.total } : null,
        bono: bono ? { id: bono.id, codigo: bono.codigo, porcentaje: bono.porcentaje, motivo: bono.motivo } : null,
        cliente: cliente ? { id: cliente.id, nombre: cliente.nombre } : null,
        sincronizacion: sincronizacion ? { id: sincronizacion.id, corte: sincronizacion.corte, inicio: sincronizacion.inicio } : null,
      };
    },
  },
  comandos: {},
});
