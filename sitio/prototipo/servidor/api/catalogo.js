// @ts-check
/**
 * Recurso `catalogo` (PV-20): productos, categorías y tipos de servicio.
 *
 * Aquí se marca qué producto es un kit y de qué familia (dispara el acompañamiento y el mantenimiento
 * incluido) y cuántos días dura cada consumible (calcula la reposición). Los cambios rigen para las
 * compras que entren desde ahora; las inscripciones y oportunidades ya creadas no se recalculan.
 *
 * `productos` acepta, además del filtro del contrato (`texto`, `categoriaId`, `esKit`), `familiaKit`,
 * `consumible` (categorías consumibles) y `sinDuracion` (consumibles sin duración de reposición), y
 * `orden: {clave: 'nombre'|'precio'|'duracionConsumoDias'|'categoria', sentido}`.
 */
import { definirRecurso } from './base.js';
import { coincideBusqueda } from '../../nucleo/texto.js';
import { registrarCambio, iguales } from './auditoria.js';

const FAMILIAS = ['acuario', 'pecera', 'bettera'];
const TIPOS_SERVICIO = ['mantenimiento', 'instalacion', 'asesoria'];

/** @param {any} ctx */
function categoriasPorId(ctx) {
  return new Map(ctx.almacen.consultar('categorias', {}).map((c) => [c.id, c]));
}

/**
 * Deja en la auditoría solo los campos que cambiaron.
 * @param {any} t @param {any} ctx @param {string} accion @param {string} entidad @param {any} antes @param {any} despues @param {string[]} campos
 */
function auditar(t, ctx, accion, entidad, antes, despues, campos) {
  t.emitir('catalogo.cambiado', { entidad: accion.split('.')[0], id: despues.id });
  registrarCambio(t, ctx, {
    accion, entidad, entidadId: despues.id,
    antes: Object.fromEntries(campos.map((k) => [k, antes[k] ?? null])),
    despues: Object.fromEntries(campos.map((k) => [k, despues[k] ?? null])),
    nombre: despues.nombre,
  });
}

/** @param {any} v @param {number} min @param {number} max */
const enteroEn = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

export default definirRecurso('catalogo', {
  consultas: {
    async productos(entrada = {}, ctx) {
      const f = entrada.filtro || {};
      const cats = categoriasPorId(ctx);
      let lista = ctx.almacen.consultar('productos', {}).filter((p) => {
        if (f.texto && !coincideBusqueda([p.nombre, p.codigoOrigen], f.texto)) return false;
        if (f.categoriaId && p.categoriaId !== f.categoriaId) return false;
        if (typeof f.esKit === 'boolean' && p.esKit !== f.esKit) return false;
        if (f.familiaKit && p.familiaKit !== f.familiaKit) return false;
        const consumible = !!cats.get(p.categoriaId)?.consumible;
        if (typeof f.consumible === 'boolean' && consumible !== f.consumible) return false;
        if (f.sinDuracion && !(consumible && !p.duracionConsumoDias)) return false;
        return true;
      });
      const o = entrada.orden || { clave: 'nombre', sentido: 'asc' };
      const signo = o.sentido === 'desc' ? -1 : 1;
      /** @param {any} p */
      const valor = (p) => (o.clave === 'categoria' ? cats.get(p.categoriaId)?.nombre ?? ''
        : o.clave === 'precio' ? p.precio
          : o.clave === 'duracionConsumoDias' ? (p.duracionConsumoDias ?? Infinity)
            : p.nombre);
      lista = lista.sort((a, b) => {
        const va = valor(a); const vb = valor(b);
        const c = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'es', { numeric: true });
        return c * signo || String(a.nombre).localeCompare(String(b.nombre), 'es', { numeric: true });
      });
      return ctx.paginar(lista, entrada);
    },
    async categorias(_entrada, ctx) {
      const productos = ctx.almacen.consultar('productos', {});
      return ctx.almacen.consultar('categorias', {}).map((c) => {
        const suyos = productos.filter((p) => p.categoriaId === c.id);
        return { ...c, productos: suyos.length, sinDuracion: c.consumible ? suyos.filter((p) => !p.duracionConsumoDias).length : 0 };
      });
    },
    async servicios(_entrada, ctx) {
      return ctx.almacen.consultar('tiposServicio', {});
    },
  },
  comandos: {
    async guardarProducto({ producto, version } = {}, ctx) {
      if (!producto?.id) throw ctx.error('VALIDACION', 'Indica qué producto quieres cambiar.');
      return ctx.tx((t) => {
        const actual = t.obtener('productos', producto.id);
        if (!actual) throw ctx.error('NO_ENCONTRADO', 'Ese producto ya no está en el catálogo.');
        /** @type {Record<string, any>} */
        const p = {};
        for (const k of ['esKit', 'familiaKit', 'incluyeMantenimiento', 'duracionConsumoDias', 'sugerible', 'activo', 'categoriaId']) if (producto[k] !== undefined) p[k] = producto[k];
        const final = { ...actual, ...p };
        if (p.categoriaId !== undefined && !t.obtener('categorias', p.categoriaId)) throw ctx.error('VALIDACION', 'Elige una categoría del catálogo.');
        if (final.esKit) {
          if (!FAMILIAS.includes(final.familiaKit)) throw ctx.error('VALIDACION', `Elige si «${actual.nombre}» es un kit de acuario, de pecera o de bettera.`);
        } else {
          final.familiaKit = null; p.familiaKit = null;
        }
        if (final.familiaKit !== 'acuario' && final.incluyeMantenimiento) { final.incluyeMantenimiento = false; p.incluyeMantenimiento = false; }
        if (p.esKit === true && p.incluyeMantenimiento === undefined && final.familiaKit === 'acuario' && !actual.esKit) { final.incluyeMantenimiento = true; p.incluyeMantenimiento = true; }
        const categoria = t.obtener('categorias', final.categoriaId);
        if (final.duracionConsumoDias != null) {
          if (!categoria?.consumible) throw ctx.error('REGLA', `«${actual.nombre}» no es un consumible: solo los consumibles tienen duración de reposición.`);
          if (!enteroEn(final.duracionConsumoDias, 1, 365)) throw ctx.error('VALIDACION', 'La duración de reposición va de 1 a 365 días.');
        }
        const campos = Object.keys(p).filter((k) => !iguales(actual[k] ?? null, p[k] ?? null));
        if (!campos.length) return actual;
        const nuevo = t.actualizar('productos', actual.id, Object.fromEntries(campos.map((k) => [k, p[k]])), version ?? actual.version);
        auditar(t, ctx, 'producto.editar', 'productos', actual, nuevo, campos);
        return nuevo;
      });
    },
    async guardarCategoria({ categoria, version } = {}, ctx) {
      if (!categoria?.id) throw ctx.error('VALIDACION', 'Indica qué categoría quieres cambiar.');
      return ctx.tx((t) => {
        const actual = t.obtener('categorias', categoria.id);
        if (!actual) throw ctx.error('NO_ENCONTRADO', 'Esa categoría ya no existe.');
        /** @type {Record<string, any>} */
        const p = {};
        if (categoria.nombre !== undefined) {
          p.nombre = String(categoria.nombre).trim();
          if (p.nombre.length < 3) throw ctx.error('VALIDACION', 'El nombre de la categoría necesita al menos 3 letras.');
        }
        if (categoria.consumible !== undefined) p.consumible = !!categoria.consumible;
        if (categoria.cicloDias !== undefined) {
          if (categoria.cicloDias !== null && !enteroEn(categoria.cicloDias, 1, 365)) throw ctx.error('VALIDACION', 'El ciclo de recompra va de 1 a 365 días.');
          p.cicloDias = categoria.cicloDias;
        }
        if (p.consumible === false) p.cicloDias = null;
        const campos = Object.keys(p).filter((k) => !iguales(actual[k] ?? null, p[k] ?? null));
        if (!campos.length) return actual;
        const nueva = t.actualizar('categorias', actual.id, Object.fromEntries(campos.map((k) => [k, p[k]])), version ?? actual.version);
        auditar(t, ctx, 'categoria.editar', 'categorias', actual, nueva, campos);
        return nueva;
      });
    },
    async guardarServicio({ servicio, version } = {}, ctx) {
      if (!servicio?.id) throw ctx.error('VALIDACION', 'Indica qué servicio quieres cambiar.');
      return ctx.tx((t) => {
        const actual = t.obtener('tiposServicio', servicio.id);
        if (!actual) throw ctx.error('NO_ENCONTRADO', 'Ese servicio ya no existe.');
        /** @type {Record<string, any>} */
        const p = {};
        if (servicio.nombre !== undefined) p.nombre = String(servicio.nombre).trim();
        if (servicio.tipo !== undefined && !TIPOS_SERVICIO.includes(servicio.tipo)) throw ctx.error('VALIDACION', 'Tipo de servicio no válido.');
        if (servicio.duracionMin !== undefined) {
          if (!enteroEn(servicio.duracionMin, 15, 600)) throw ctx.error('VALIDACION', 'La duración va de 15 a 600 minutos.');
          p.duracionMin = servicio.duracionMin;
        }
        if (servicio.tarifas !== undefined) {
          if (!Array.isArray(servicio.tarifas) || !servicio.tarifas.length
            || !servicio.tarifas.every((x) => (x.hastaLitros === null || enteroEn(x.hastaLitros, 1, 10000)) && (x.precio === null || enteroEn(x.precio, 0, 10000000)))) {
            throw ctx.error('VALIDACION', 'Revisa las tarifas: cada tramo lleva litros y precio en pesos, o «a cotizar».');
          }
          p.tarifas = servicio.tarifas;
        }
        for (const k of ['incluidoPorKit', 'activo']) if (servicio[k] !== undefined) p[k] = !!servicio[k];
        const campos = Object.keys(p).filter((k) => !iguales(actual[k] ?? null, p[k] ?? null));
        if (!campos.length) return actual;
        const nuevo = t.actualizar('tiposServicio', actual.id, Object.fromEntries(campos.map((k) => [k, p[k]])), version ?? actual.version);
        auditar(t, ctx, 'servicio.editar', 'tiposServicio', actual, nuevo, campos);
        return nuevo;
      });
    },
  },
});
