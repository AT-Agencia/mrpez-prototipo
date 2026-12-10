// @ts-check
/**
 * Recurso `notas` (PV-10): notas internas de la hoja de vida con menciones (@usuario). Cada persona
 * mencionada recibe una notificación con enlace a la ficha.
 */
import { definirRecurso } from './base.js';
import { grupoDe, raizDe, puedeVerCliente } from './clientes.js';
import { compararInstantes } from '../../nucleo/tiempo.js';
import { normalizarTexto } from '../../nucleo/texto.js';

/**
 * Menciones del texto: `@usuario.chat` o `@Nombre` (primer nombre) de una persona activa.
 * @param {string} texto @param {any[]} usuarios
 */
export function mencionesDe(texto, usuarios) {
  const ids = new Set();
  for (const m of String(texto).matchAll(/@([\p{L}][\p{L}.\-_]*)/gu)) {
    const clave = normalizarTexto(m[1]).replace(/[.\-_]+$/, '');
    const u = usuarios.find((x) => x.activo !== false && (normalizarTexto(x.usuarioChatInterno ?? '') === clave || normalizarTexto(x.nombre.split(' ')[0]) === clave || normalizarTexto(x.nombre).replace(/\s+/g, '.') === clave));
    if (u) ids.add(u.id);
  }
  return [...ids];
}

export default definirRecurso('notas', {
  consultas: {
    async listar({ clienteId } = {}, ctx) {
      const a = ctx.almacen;
      if (!clienteId || !a.obtener('clientes', clienteId)) throw ctx.error('NO_ENCONTRADO', 'No encontramos este cliente.');
      if (!puedeVerCliente(ctx, clienteId)) throw ctx.error('SIN_PERMISO');
      const ids = new Set(grupoDe(a, raizDe(a, clienteId)));
      const usuarios = new Map(a.consultar('usuarios').map((u) => [u.id, u]));
      return a.consultar('notas', { filtro: (n) => ids.has(n.clienteId) && compararInstantes(n.creadoEn, ctx.ahora) <= 0 })
        .sort((x, y) => compararInstantes(y.creadoEn, x.creadoEn))
        .map((n) => ({ ...n, autor: usuarios.get(n.autorId)?.nombre ?? null, mencionados: n.menciones.map((id) => usuarios.get(id)?.nombre).filter(Boolean) }));
    },
  },
  comandos: {
    async crear({ clienteId, texto, menciones } = {}, ctx) {
      const limpio = String(texto ?? '').trim();
      if (limpio.length < 2) throw ctx.error('VALIDACION', 'Escribe la nota antes de guardarla.', { campo: 'texto' });
      return ctx.tx((t) => {
        const cliente = clienteId ? t.obtener('clientes', raizDe(t, clienteId)) : null;
        if (!cliente) throw ctx.error('NO_ENCONTRADO', 'No encontramos este cliente.');
        const usuarios = t.consultar('usuarios');
        const ids = [...new Set([...(Array.isArray(menciones) ? menciones.filter((id) => usuarios.some((u) => u.id === id)) : []), ...mencionesDe(limpio, usuarios)])];
        const autorId = t.actorId ?? ctx.sesion?.usuario?.id;
        const nota = t.insertar('notas', { clienteId: cliente.id, autorId, texto: limpio.slice(0, 1000), menciones: ids });
        t.emitir('nota.creada', { notaId: nota.id, clienteId: cliente.id, menciones: ids });
        const autor = usuarios.find((u) => u.id === autorId)?.nombre ?? 'Alguien del equipo';
        const notificaciones = ctx.servicios?.notificaciones;
        if (notificaciones) {
          for (const id of ids) {
            if (id === autorId) continue;
            notificaciones.crear(t, { usuarioId: id, tipo: 'asignacion', clave: `nota:${nota.id}:${id}`, texto: `${autor} te mencionó en la hoja de vida de ${cliente.nombre}`, enlace: `/clientes/${cliente.id}` });
          }
        }
        return nota;
      });
    },
  },
});
