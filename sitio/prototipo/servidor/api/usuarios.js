// @ts-check
/**
 * Recurso `usuarios` (PV-20): equipo, rol, turno y estado.
 *
 * `guardar({usuario, version?})`:
 * - sin `id`: invita a una persona nueva. Queda «Invitación pendiente» (`activo: false`, `invitadoEn`)
 *   hasta que Administración la active. No se envía ningún correo real.
 * - con `id`: cambia nombre, rol, turno, correo, zonas, capacidad o estado (`activo`), con `version`.
 * Reglas: nadie se desactiva ni se quita el rol de Administración a sí mismo, y siempre queda al menos
 * una persona activa en Administración. Cada cambio deja el antes y el después en la auditoría.
 */
import { definirRecurso } from './base.js';
import { ROLES } from '../../contratos/entidades.js';
import { iniciales } from '../../nucleo/texto.js';
import { registrarCambio, iguales } from './auditoria.js';

const CAMPOS = ['nombre', 'rol', 'turno', 'correo', 'zonas', 'capacidadHorasDia', 'activo', 'usuarioChatInterno'];
const TURNOS = ['manana', 'tarde'];
const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** @param {any} a @param {any} b */
const porEstadoRolYNombre = (a, b) => (Number(b.activo !== false) - Number(a.activo !== false))
  || (ROLES.indexOf(a.rol) - ROLES.indexOf(b.rol)) || String(a.nombre).localeCompare(String(b.nombre), 'es');

/**
 * Normaliza y valida el parche. Lanza VALIDACION con un mensaje para la persona.
 * @param {any} u @param {any} ctx @param {any} t
 */
function limpiar(u, ctx, t) {
  /** @type {Record<string, any>} */
  const p = {};
  for (const c of CAMPOS) if (u[c] !== undefined) p[c] = u[c];
  if (p.nombre !== undefined) {
    p.nombre = String(p.nombre).trim().replace(/\s+/g, ' ');
    if (p.nombre.length < 3) throw ctx.error('VALIDACION', 'Escribe el nombre y el apellido de la persona.');
    p.iniciales = iniciales(p.nombre);
  }
  if (p.rol !== undefined && !ROLES.includes(p.rol)) throw ctx.error('VALIDACION', 'Elige un rol de la lista.');
  if (p.turno !== undefined && p.turno !== null && !TURNOS.includes(p.turno)) throw ctx.error('VALIDACION', 'Elige el turno de mañana o de tarde.');
  if (p.correo !== undefined) {
    p.correo = String(p.correo || '').trim().toLowerCase();
    if (!CORREO.test(p.correo)) throw ctx.error('VALIDACION', 'Escribe un correo válido, por ejemplo nombre@ejemplo.test.');
    const repetido = t.consultar('usuarios', { filtro: (x) => x.correo === p.correo && x.id !== u.id });
    if (repetido.length) throw ctx.error('VALIDACION', `Ese correo ya es de ${repetido[0].nombre}.`);
  }
  if (p.zonas !== undefined) {
    if (!Array.isArray(p.zonas)) throw ctx.error('VALIDACION', 'Las zonas deben ser una lista.');
    for (const z of p.zonas) if (!t.obtener('zonas', z)) throw ctx.error('VALIDACION', 'Una de las zonas elegidas ya no existe.');
  }
  if (p.capacidadHorasDia !== undefined && p.capacidadHorasDia !== null) {
    if (!Number.isInteger(p.capacidadHorasDia) || p.capacidadHorasDia < 2 || p.capacidadHorasDia > 10) throw ctx.error('VALIDACION', 'La capacidad diaria va de 2 a 10 horas.');
  }
  if (p.activo !== undefined) p.activo = !!p.activo;
  return p;
}

/** @param {any} u */
const resumen = (u) => Object.fromEntries(['nombre', 'rol', 'turno', 'correo', 'zonas', 'capacidadHorasDia', 'activo'].filter((k) => u[k] !== undefined).map((k) => [k, u[k]]));

export default definirRecurso('usuarios', {
  consultas: {
    async listar(_entrada, ctx) {
      return ctx.almacen.consultar('usuarios', { orden: porEstadoRolYNombre });
    },
  },
  comandos: {
    async guardar({ usuario, version } = {}, ctx) {
      if (!usuario || typeof usuario !== 'object') throw ctx.error('VALIDACION', 'Faltan los datos de la persona.');
      const yo = ctx.sesion?.usuario?.id ?? null;
      return ctx.tx((t) => {
        if (!usuario.id) {
          const p = limpiar(usuario, ctx, t);
          if (!p.nombre) throw ctx.error('VALIDACION', 'Escribe el nombre y el apellido de la persona.');
          if (!p.correo) throw ctx.error('VALIDACION', 'Escribe el correo al que llegará la invitación.');
          if (!p.rol) throw ctx.error('VALIDACION', 'Elige el rol de la persona.');
          const nuevo = t.insertar('usuarios', {
            turno: 'manana', usuarioChatInterno: null, ...p,
            ...(p.rol === 'tecnico' ? { zonas: p.zonas ?? [], capacidadHorasDia: p.capacidadHorasDia ?? 8 } : {}),
            activo: false, invitadoEn: t.ahora, invitadoPor: yo,
          });
          t.emitir('usuario.guardado', { usuarioId: nuevo.id, accion: 'invitar' });
          registrarCambio(t, ctx, { accion: 'usuario.invitar', entidad: 'usuarios', entidadId: nuevo.id, antes: null, despues: resumen(nuevo), nombre: nuevo.nombre });
          return nuevo;
        }
        const actual = t.obtener('usuarios', usuario.id);
        if (!actual) throw ctx.error('NO_ENCONTRADO', 'Esa persona ya no está en el equipo.');
        const p = limpiar(usuario, ctx, t);
        if (usuario.id === yo && p.activo === false) throw ctx.error('REGLA', 'No puedes desactivar tu propio acceso. Pídeselo a otra persona de Administración.');
        if (usuario.id === yo && p.rol && p.rol !== actual.rol && actual.rol === 'administracion') throw ctx.error('REGLA', 'No puedes quitarte el rol de Administración. Pídeselo a otra persona de Administración.');
        const quedaAdmin = (p.activo ?? actual.activo) !== false && (p.rol ?? actual.rol) === 'administracion';
        if (actual.rol === 'administracion' && actual.activo !== false && !quedaAdmin) {
          const otros = t.contar('usuarios', { filtro: (x) => x.id !== actual.id && x.rol === 'administracion' && x.activo !== false });
          if (!otros) throw ctx.error('REGLA', 'Debe quedar al menos una persona activa en Administración.');
        }
        const cambios = Object.fromEntries(Object.entries(p).filter(([k, v]) => !iguales(actual[k], v)));
        if (!Object.keys(cambios).length) return actual;
        if (cambios.activo === true && actual.invitadoEn && !actual.activadoEn) cambios.activadoEn = t.ahora;
        if (cambios.activo === false) cambios.desactivadoEn = t.ahora;
        if (cambios.activo === true) cambios.desactivadoEn = null;
        if (cambios.rol === 'tecnico') { cambios.zonas = p.zonas ?? actual.zonas ?? []; cambios.capacidadHorasDia = p.capacidadHorasDia ?? actual.capacidadHorasDia ?? 8; }
        const nuevo = t.actualizar('usuarios', actual.id, cambios, version ?? actual.version);
        const antes = Object.fromEntries(Object.keys(cambios).filter((k) => k in resumen({ ...actual, ...cambios })).map((k) => [k, actual[k] ?? null]));
        const despues = Object.fromEntries(Object.keys(antes).map((k) => [k, nuevo[k] ?? null]));
        const accion = cambios.activo === false ? 'usuario.desactivar' : cambios.activo === true ? 'usuario.activar' : 'usuario.editar';
        t.emitir('usuario.guardado', { usuarioId: actual.id, accion: accion.split('.')[1] });
        registrarCambio(t, ctx, { accion, entidad: 'usuarios', entidadId: actual.id, antes, despues, nombre: nuevo.nombre });
        return nuevo;
      });
    },
  },
});
