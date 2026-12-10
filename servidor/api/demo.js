// @ts-check
/**
 * Recurso `demo`. Dueño: PV-02. Reloj simulado, reinicio del mundo, fallos de conectores y latencia.
 * Solo lo usa el panel de demostración (permiso `demo.usar`).
 */
import { esInstante } from '../../contratos/entidades.js';
import { definirRecurso } from './base.js';

const MAX_MINUTOS = 400 * 24 * 60;
const TIPOS_FALLO = ['caida', 'credencial-vencida', 'lento', 'tasa'];

export default definirRecurso('demo', {
  consultas: {
    async estado(_entrada, ctx) {
      return {
        ahora: ctx.reloj.ahora(),
        modoReloj: ctx.reloj.estadoModo.peek(),
        semilla: ctx.interno.semilla(),
        latencia: ctx.interno.latencia.activa(),
        fallos: ctx.conectores.fallos(),
      };
    },
  },
  comandos: {
    async avanzar(entrada = {}, ctx) {
      const { minutos, horas, dias, hasta } = entrada;
      if (hasta !== undefined) {
        if (!esInstante(hasta)) throw ctx.error('VALIDACION', 'La fecha de destino no es válida.');
        return ctx.reloj.avanzarHasta(hasta);
      }
      const total = (Number(minutos) || 0) + (Number(horas) || 0) * 60 + (Number(dias) || 0) * 1440;
      if (!(total > 0) || total > MAX_MINUTOS) throw ctx.error('VALIDACION', 'Indica cuánto tiempo avanzar (hasta 400 días).');
      return ctx.reloj.avanzar(total);
    },
    async modoReloj({ modo } = {}, ctx) {
      if (modo !== 'pausado' && modo !== 'acelerado') throw ctx.error('VALIDACION', 'Modo de reloj no válido.');
      if (modo === 'acelerado' && !ctx.reloj.acelerable) throw ctx.error('REGLA', 'El tiempo acelerado no está disponible en este modo.');
      ctx.reloj.modo(modo);
      return { modo };
    },
    async reiniciar({ semilla } = {}, ctx) {
      if (semilla !== undefined && (typeof semilla !== 'string' || !semilla.trim())) throw ctx.error('VALIDACION', 'La semilla no es válida.');
      await ctx.interno.reiniciar({ semilla: semilla?.trim() });
      return { semilla: ctx.interno.semilla(), ahora: ctx.reloj.ahora() };
    },
    async fallo(entrada = {}, ctx) {
      const { conectorId, tipo, activo, tasa } = entrada;
      if (!TIPOS_FALLO.includes(tipo)) throw ctx.error('VALIDACION', 'Tipo de fallo no válido.');
      if (typeof activo !== 'boolean') throw ctx.error('VALIDACION', 'Indica si el fallo se activa o se apaga.');
      if (!ctx.almacen.obtener('conectores', conectorId)) throw ctx.error('NO_ENCONTRADO', 'Esa conexión no existe.');
      await ctx.tx((t) => ctx.conectores.fijarFallo(t, { conectorId, tipo, activo, ...(tasa !== undefined ? { tasa } : {}) }));
      return {};
    },
    async latencia({ activa } = {}, ctx) {
      if (typeof activa !== 'boolean') throw ctx.error('VALIDACION', 'Indica si la latencia se activa.');
      ctx.interno.latencia.fijar(activa);
      return {};
    },
  },
});
