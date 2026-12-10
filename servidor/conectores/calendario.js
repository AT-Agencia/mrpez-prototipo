// @ts-check
/**
 * Conector simulado «Calendario del equipo técnico» (PV-17).
 *
 * Publica cada cita en el calendario del técnico asignado y la anula si se cancela. Viene sin
 * configurar: hasta que Administración lo conecta, no se publica nada.
 */
import { definirConector } from './base.js';

/** Calendarios compatibles (simulados). */
export const PROVEEDORES_CALENDARIO = [
  { valor: 'google', etiqueta: 'Google Calendar', descripcion: 'Una agenda por técnico, con su correo.' },
  { valor: 'ical', etiqueta: 'Suscripción iCal', descripcion: 'Enlace privado que el técnico agrega a su teléfono.' },
];

/** Clave idempotente de una publicación. @param {any} cita */
export const clavePublicacion = (cita) => `cal:${cita.id}:${cita.inicio}:${cita.tecnicoId ?? 'sin'}`;

export default definirConector({
  id: 'calendario',
  operaciones: {
    /** @param {{tecnicoId:string, citaId:string, inicio:string, fin:string, titulo:string, direccion:string}} entrada */
    async publicarCita(entrada, ctx) {
      const tec = ctx.t.obtener('usuarios', entrada?.tecnicoId);
      if (!tec?.correo) ctx.fallar('destinatario-sin-usuario', 'El técnico no tiene calendario configurado.');
      return { referencia: `evt-${String(entrada.citaId).toLowerCase()}`, datos: { calendario: tec.correo } };
    },
    /** @param {{citaId:string}} entrada */
    async anularCita(entrada) {
      return { referencia: `evt-${String(entrada?.citaId ?? '').toLowerCase()}-anulado`, datos: {} };
    },
  },
  alRecibir: {},
  async alResolver(_elemento, recibo, ctx) {
    if (recibo.estado === 'completado') ctx.t.actualizar('conectores', 'calendario', { ultimaSincronizacion: ctx.ahora });
  },
});
