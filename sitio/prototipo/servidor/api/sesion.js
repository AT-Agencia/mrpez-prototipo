// @ts-check
/**
 * Recurso `sesion`. Dueño: PV-02. Persona sintética activa y cambio de rol; sin contraseñas.
 * La sesión vive en el servidor (`ctx.interno.sesion`) y se guarda con la instantánea del mundo.
 */
import { ROLES } from '../../contratos/entidades.js';
import { rutaInicial } from '../../nucleo/permisos.js';
import { definirRecurso } from './base.js';

/** @param {any} a @param {any} b */
const porRolYNombre = (a, b) => (ROLES.indexOf(a.rol) - ROLES.indexOf(b.rol)) || String(a.nombre).localeCompare(String(b.nombre), 'es');

export default definirRecurso('sesion', {
  consultas: {
    async actual(_entrada, ctx) {
      if (!ctx.sesion) return null;
      const usuario = ctx.almacen.obtener('usuarios', ctx.sesion.usuario.id) ?? ctx.sesion.usuario;
      return { usuario, rol: usuario.rol };
    },
    async personas(_entrada, ctx) {
      return ctx.almacen.consultar('usuarios', { filtro: (u) => u.activo !== false, orden: porRolYNombre });
    },
  },
  comandos: {
    async entrar({ usuarioId } = {}, ctx) {
      if (typeof usuarioId !== 'string' || !usuarioId) throw ctx.error('VALIDACION', 'Elige una persona para entrar.');
      const usuario = ctx.almacen.obtener('usuarios', usuarioId);
      if (!usuario || usuario.activo === false) throw ctx.error('NO_ENCONTRADO', 'Esa persona no está en el equipo.');
      ctx.interno.sesion.fijar(usuario);
      await ctx.almacen.tx((t) => { t.emitir('sesion.iniciada', { usuarioId: usuario.id, rol: usuario.rol }); }, { actorId: usuario.id });
      return { usuario, rol: usuario.rol, inicio: rutaInicial(usuario.rol) };
    },
    async salir(_entrada, ctx) {
      ctx.interno.sesion.limpiar();
      return {};
    },
  },
});
