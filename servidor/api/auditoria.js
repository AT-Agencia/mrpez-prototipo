// @ts-check
/**
 * Recurso `auditoria` (PV-20): registro de actividad consultable.
 *
 * La API base (`base.js`) deja una fila por cada comando que termina bien. Los comandos de Ajustes
 * le pasan el antes y el después con `registrarCambio` (que usa `ctx.auditar`), así que hay una sola
 * fila por cambio. Al listar se sigue ocultando una fila genérica que duplique a una detallada (mismo
 * instante, persona y registro), por si un mundo guardado antes de unificarlas las trae.
 */
import { definirRecurso } from './base.js';
import { areaDeAjuste } from '../../contratos/ajustes.js';

/** @param {any} a @param {any} b */
export const iguales = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Pasa a la auditoría del comando el antes y el después de un cambio (`ctx.auditar` de la API base:
 * una sola fila por comando). Fuera de la API (sin `ctx.auditar`) inserta la fila directamente.
 * @param {any} t @param {any} ctx
 * @param {{accion:string, entidad:string, entidadId:string|null, antes?:any, despues?:any, motivo?:string|null, nombre?:string|null}} datos
 *   `nombre`: cómo se llama el registro (persona, zona, producto) para leerlo sin buscarlo.
 */
export function registrarCambio(t, ctx, datos) {
  if (typeof ctx?.auditar === 'function') return ctx.auditar(datos);
  return t.insertar('auditoria', {
    instante: t.ahora,
    actorId: t.actorId ?? ctx.sesion?.usuario?.id ?? null,
    rol: ctx.sesion?.rol ?? null,
    accion: datos.accion,
    entidad: datos.entidad,
    entidadId: datos.entidadId ?? null,
    antes: datos.antes ?? null,
    despues: datos.despues ?? null,
    motivo: datos.motivo ?? null,
    ...(datos.nombre ? { nombreRegistro: datos.nombre } : {}),
  });
}

/** @param {any} e */
const detallada = (e) => (e.antes != null || e.despues != null);
/** @param {any} e */
const huella = (e) => `${String(e.instante).slice(0, 16)}|${e.actorId ?? ''}|${e.entidadId ?? ''}`;

/** Más recientes primero; a igual instante, la última registrada primero. */
const reciente = (a, b) => (a.instante < b.instante ? 1 : a.instante > b.instante ? -1 : a.id < b.id ? 1 : -1);

/**
 * Filas de la auditoría sin duplicados genéricos, más recientes primero.
 * @param {any} almacen
 */
export function filasAuditoria(almacen) {
  const todas = almacen.consultar('auditoria', {});
  const conDetalle = new Set(todas.filter(detallada).map(huella));
  return todas.filter((e) => detallada(e) || !conDetalle.has(huella(e))).sort(reciente);
}

/** @param {any} v */
const lista = (v) => (Array.isArray(v) ? v : v ? [v] : []);

export default definirRecurso('auditoria', {
  consultas: {
    async listar(entrada = {}, ctx) {
      const filtro = entrada.filtro || {};
      const entidades = new Set(lista(filtro.entidad));
      const actores = new Set(lista(filtro.actorId));
      const desde = typeof filtro.desde === 'string' ? filtro.desde.slice(0, 10) : null;
      const hasta = typeof filtro.hasta === 'string' ? filtro.hasta.slice(0, 10) : null;
      const usuarios = new Map(ctx.almacen.consultar('usuarios', {}).map((u) => [u.id, u]));
      const filas = filasAuditoria(ctx.almacen).filter((e) => {
        // `ajustes:mensajes`, `ajustes:servicios` y `ajustes:reglas` separan las reglas por área.
        if (entidades.size && !entidades.has(e.entidad) && !(e.entidad === 'ajustes' && entidades.has(`ajustes:${areaDeAjuste(e.entidadId)}`))) return false;
        if (actores.size && !actores.has(e.actorId ?? 'sistema')) return false;
        const dia = String(e.instante).slice(0, 10);
        if (desde && dia < desde) return false;
        if (hasta && dia > hasta) return false;
        return true;
      });
      const pagina = ctx.paginar(filas, entrada);
      return {
        ...pagina,
        elementos: pagina.elementos.map((e) => {
          const u = e.actorId ? usuarios.get(e.actorId) : null;
          return { ...e, actor: u ? { id: u.id, nombre: u.nombre, rol: u.rol, iniciales: u.iniciales } : e.actorNombre ? { id: null, nombre: e.actorNombre, rol: null, iniciales: null, externo: true } : null };
        }),
      };
    },
  },
});
