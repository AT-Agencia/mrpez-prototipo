// @ts-check
/**
 * Conector simulado «Chat interno · Zoho Cliq» (PV-17).
 *
 * Copia opcional de los avisos internos: publica una tarjeta en un canal del equipo o la envía por
 * mensaje directo a una persona (bot «MR. PEZ Operaciones»). Las notificaciones del producto son la
 * fuente de verdad; si esta conexión falla, nada se pierde: la copia espera en la cola.
 *
 * También exporta las reglas por defecto y la función que decide los destinos de una notificación.
 */
import { definirConector } from './base.js';

/** Canales del equipo en Cliq (sintéticos). */
export const CANALES = [
  { valor: '#mantenimiento', etiqueta: '#mantenimiento', descripcion: 'Coordinación y técnicos' },
  { valor: '#atencion', etiqueta: '#atencion', descripcion: 'Atención y ventas' },
  { valor: '#administracion', etiqueta: '#administracion', descripcion: 'Administración' },
];

/** Qué avisos se copian y a dónde. `destino`: 'persona' | 'canal' | 'persona-y-canal'. */
export const REGLAS_POR_DEFECTO = [
  { id: 'alertas', tipo: 'alerta-conexion', etiqueta: 'Alertas de conexión', activa: true, destino: 'canal', canal: '#administracion' },
  { id: 'asignaciones', tipo: 'asignacion', etiqueta: 'Asignaciones y visitas nuevas', activa: true, destino: 'persona', canal: '#atencion' },
  { id: 'recordatorios', tipo: 'recordatorio', etiqueta: 'Recordatorios de visitas y solicitudes', activa: true, destino: 'persona-y-canal', canal: '#mantenimiento' },
];

/** @param {any} conector */
export const reglasDe = (conector) => (Array.isArray(conector?.config?.reglas) && conector.config.reglas.length ? conector.config.reglas : REGLAS_POR_DEFECTO);

/**
 * Destinos de la copia de una notificación según las reglas. Sin persona, va al canal de la regla.
 * @param {any} notificacion @param {any[]} reglas
 * @returns {{tipo:'canal'|'persona', canal?:string, usuarioId?:string}[]}
 */
export function destinosDe(notificacion, reglas) {
  const regla = reglas.find((r) => r.tipo === notificacion.tipo && r.activa);
  if (!regla) return [];
  /** @type {{tipo:'canal'|'persona', canal?:string, usuarioId?:string}[]} */
  const r = [];
  const persona = notificacion.usuarioId && regla.destino !== 'canal';
  if (persona) r.push({ tipo: 'persona', usuarioId: notificacion.usuarioId });
  if (regla.canal && (regla.destino !== 'persona' || !persona)) r.push({ tipo: 'canal', canal: regla.canal });
  return r;
}

/** Tarjeta de Cliq a partir de una notificación. @param {any} n */
export function tarjetaDe(n) {
  const titulos = { 'alerta-conexion': 'Alerta de conexión', asignacion: 'Asignación', recordatorio: 'Recordatorio', respuesta: 'Respuesta de cliente', 'error-envio': 'Mensaje no entregado', sistema: 'Aviso' };
  return { titulo: /** @type {any} */ (titulos)[n.tipo] ?? 'Aviso', texto: n.texto, enlace: n.enlace ?? null, notificacionId: n.id };
}

export default definirConector({
  id: 'chat-interno',
  operaciones: {
    /** @param {{canal:string, tarjeta:any}} entrada */
    async publicarEnCanal(entrada, ctx) {
      if (!CANALES.some((c) => c.valor === entrada?.canal)) ctx.fallar('destinatario-sin-usuario', `El canal ${entrada?.canal ?? ''} no existe en Zoho Cliq.`);
      return { referencia: `cliq-${entrada.canal.slice(1)}-${String(entrada.tarjeta?.notificacionId ?? '').replace(/\D/g, '') || 'msg'}`, datos: { canal: entrada.canal } };
    },
    /** @param {{usuarioId:string, tarjeta:any}} entrada */
    async mensajeDirecto(entrada, ctx) {
      const u = ctx.t.obtener('usuarios', entrada?.usuarioId);
      if (!u?.usuarioChatInterno) ctx.fallar('destinatario-sin-usuario', `${u?.nombre ?? 'La persona'} no tiene usuario en Zoho Cliq.`);
      return { referencia: `cliq-dm-${u.usuarioChatInterno}-${String(entrada.tarjeta?.notificacionId ?? '').replace(/\D/g, '') || 'msg'}`, datos: { usuario: u.usuarioChatInterno } };
    },
  },
  alRecibir: {
    /** Botón de una tarjeta («Ver cita», «Marcar como vista»). */
    async accion_boton(carga, ctx) {
      const id = carga?.notificacionId;
      if (id && carga?.accion === 'marcar-vista') {
        const n = ctx.t.obtener('notificaciones', id);
        if (n && !n.leidaEn) ctx.t.actualizar('notificaciones', id, { leidaEn: ctx.ahora });
      }
      return { accion: carga?.accion ?? null };
    },
  },
  /** Una copia que esperaba en la cola terminó. */
  async alResolver(elemento, recibo, ctx) {
    const id = elemento.entrada?.tarjeta?.notificacionId;
    if (!id) return;
    const n = ctx.t.obtener('notificaciones', id);
    if (!n) return;
    const pendientes = ctx.t.contar('tareasProgramadas', { indice: 'estado', valor: 'pendiente', filtro: (x) => x.tipo === 'conector.reintento' && x.datos?.entrada?.tarjeta?.notificacionId === id && x.datos?.clave !== elemento.clave });
    const estado = recibo.estado === 'completado' ? (pendientes ? 'en-cola' : 'enviada') : 'fallida';
    if (n.copiaChatInterno !== estado) ctx.t.actualizar('notificaciones', id, { copiaChatInterno: estado });
    if (estado !== 'en-cola') ctx.t.actualizar('conectores', 'chat-interno', { ultimaSincronizacion: ctx.ahora });
  },
});
