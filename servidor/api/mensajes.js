// @ts-check
/**
 * Recurso `mensajes` (PV-11): cola de salida y acciones sobre un mensaje (reintentar, cancelar,
 * marcar un envío asistido). Las reglas del canal se aplican siempre con `servicios.mensajeria`.
 */
import { definirRecurso, paginar } from './base.js';
import { lector } from './conversaciones.js';
import { PENDIENTES_DE_SALIDA } from '../servicios/mensajeria.js';
import { diaCivil, sumarDias } from '../../nucleo/tiempo.js';

const FALLIDOS = new Set(['fallido', 'fallido-definitivo']);
/** Días que un fallo sigue a la vista en la cola por defecto (después solo con el filtro de estado). */
const DIAS_FALLOS_RECIENTES = 7;

/** @param {any} ctx @param {string} id */
function mensajeExistente(ctx, id) {
  const m = ctx.almacen.obtener('mensajes', id);
  if (!m) throw ctx.error('NO_ENCONTRADO', 'El mensaje no existe.');
  return m;
}

/** Cancela las tareas pendientes ligadas al mensaje (envío programado y reintentos del conector). @param {any} ctx @param {any} t @param {string} id */
function cancelarTareas(ctx, t, id) {
  const pendientes = t.consultar('tareasProgramadas', {
    indice: 'estado', valor: 'pendiente',
    filtro: (/** @type {any} */ x) => (x.tipo === 'mensajeria.envio' && x.datos?.mensajeId === id) || (x.tipo === 'conector.reintento' && x.datos?.entrada?.mensajeId === id),
  });
  for (const x of pendientes) ctx.planificador.cancelar(t, x.clave);
}

export default definirRecurso('mensajes', {
  consultas: {
    async cola(entrada = {}, ctx) {
      const f = entrada.filtro || {};
      // Por defecto, lo que aún no sale y los fallos de la última semana (para actuar sobre ellos). Un
      // fallo antiguo ya no es trabajo pendiente: se consulta pidiendo su estado.
      const desdeFallos = sumarDias(diaCivil(ctx.ahora), -DIAS_FALLOS_RECIENTES);
      const entra = (/** @type {any} */ m) => (f.estado ? m.estado === f.estado
        : PENDIENTES_DE_SALIDA.has(m.estado) || (FALLIDOS.has(m.estado) && diaCivil(m.enviadoEn ?? m.actualizadoEn ?? m.creadoEn) >= desdeFallos));
      const lista = ctx.almacen.consultar('mensajes', {
        filtro: (/** @type {any} */ m) => m.direccion === 'saliente' && entra(m)
          && (!f.origen || m.origen === f.origen) && (!f.canal || m.canal === f.canal),
        orden: (/** @type {any} */ a, /** @type {any} */ b) => ((a.programadoPara || a.creadoEn) < (b.programadoPara || b.creadoEn) ? -1 : 1),
      });
      const pagina = paginar(lista, entrada);
      return {
        ...pagina,
        elementos: pagina.elementos.map((/** @type {any} */ m) => {
          const c = m.clienteId ? ctx.almacen.obtener('clientes', m.clienteId) : null;
          return { ...m, cliente: c ? { id: c.id, nombre: c.nombre } : null };
        }),
      };
    },
    async estimarCosto(entrada = {}, ctx) {
      return ctx.servicios.mensajeria.estimarCosto(lector(ctx), entrada);
    },
  },
  comandos: {
    async reintentar({ mensajeId } = {}, ctx) {
      const m = mensajeExistente(ctx, mensajeId);
      if (!['fallido', 'fallido-definitivo', 'en-cola'].includes(m.estado)) throw ctx.error('REGLA', 'Solo se reintenta un mensaje que no salió.');
      if (m.codigoError === 'numero-sin-whatsapp') throw ctx.error('REGLA', 'El número no tiene WhatsApp. Corrige el contacto antes de reintentar.');
      return ctx.tx(async (/** @type {any} */ t) => {
        cancelarTareas(ctx, t, m.id);
        t.actualizar('mensajes', m.id, { estado: 'programado', programadoPara: t.ahora, ronda: (m.ronda ?? 0) + 1, codigoError: null, motivoRetencion: null });
        t.emitir('mensaje.programado', { mensajeId: m.id, clienteId: m.clienteId ?? null, origen: m.origen, programadoPara: t.ahora });
        const r = await ctx.servicios.mensajeria.reprocesar(t, m.id);
        if (r?.estado === 'cancelado') throw ctx.error('REGLA', r.motivoRetencion ?? 'Una regla del canal impide reenviarlo.');
        return r;
      });
    },
    async cancelar({ mensajeId, motivo } = {}, ctx) {
      const m = mensajeExistente(ctx, mensajeId);
      if (!PENDIENTES_DE_SALIDA.has(m.estado)) throw ctx.error('REGLA', 'El mensaje ya salió; no se puede cancelar.');
      return ctx.tx((/** @type {any} */ t) => {
        cancelarTareas(ctx, t, m.id);
        return t.actualizar('mensajes', m.id, { estado: 'cancelado', motivoRetencion: typeof motivo === 'string' && motivo.trim() ? motivo.trim() : 'Cancelado por el equipo.' });
      });
    },
    async marcarEnviadoAsistido({ mensajeId } = {}, ctx) {
      const m = mensajeExistente(ctx, mensajeId);
      if (m.estado !== 'envio-asistido') throw ctx.error('REGLA', 'Este mensaje no está esperando un envío asistido.');
      const yo = ctx.sesion?.usuario?.id ?? null;
      return ctx.tx((/** @type {any} */ t) => {
        const r = t.actualizar('mensajes', m.id, { estado: 'enviado', enviadoEn: t.ahora, intentos: (m.intentos ?? 0) + 1, autorId: m.autorId ?? yo, referenciaExterna: `asistido.${m.id}` });
        t.emitir('mensaje.enviado', { mensajeId: m.id, clienteId: m.clienteId ?? null, origen: m.origen, origenId: m.origenId ?? null });
        return r;
      });
    },
  },
});
