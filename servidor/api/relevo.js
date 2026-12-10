// @ts-check
/**
 * Recurso `relevo` (PV-19): nota de cambio de turno.
 *
 * - `ultimo`: la nota vigente (la más reciente que no es una respuesta) con su autor, si la persona
 *   activa ya la vio, sus respuestas y el historial de las anteriores.
 * - `publicar({puntos, respuestaA?})`: deja una nota nueva para el siguiente turno o, con `respuestaA`,
 *   responde a una nota. Avisa por notificación a cada persona de atención y coordinación (una por
 *   persona, así «vista» es de cada quien) o, si es respuesta, a quien escribió la nota.
 *
 * Marcar como vista = marcar leída la notificación de la nota (`notificaciones.marcarLeidas`); su
 * identificador llega en `notificacionId`.
 */
import { definirRecurso } from './base.js';
import { horaCivil, compararInstantes } from '../../nucleo/tiempo.js';
import { nombreDePila } from '../../nucleo/texto.js';
import { pluralizar } from '../../nucleo/formato.js';

const ESTADOS_PUNTO = ['abierto', 'esperando-cliente', 'urgente'];
const MAX_PUNTOS = 8;
const MAX_TEXTO = 280;
const HISTORIAL = 6;
/** Roles que reciben la nota de relevo. */
const DESTINATARIOS = ['atencion', 'coordinacion'];

/** Turnos por defecto si el ajuste no responde (los mismos de `contratos/ajustes.js`). */
const TURNOS_DEFECTO = { manana: { inicio: '08:00', fin: '13:30' }, tarde: { inicio: '13:30', fin: '19:00' } };

/**
 * Turno al que pertenece un instante. Antes del inicio de la tarde es la mañana; después, la tarde.
 * @param {string} ahora @param {any} turnos
 * @returns {{clave:'manana'|'tarde', inicio:string, fin:string, siguiente:'manana'|'tarde'}}
 */
export function turnoDe(ahora, turnos) {
  const t = turnos && turnos.manana && turnos.tarde ? turnos : TURNOS_DEFECTO;
  const h = horaCivil(ahora);
  const clave = h < t.tarde.inicio ? 'manana' : 'tarde';
  return { clave, inicio: t[clave].inicio, fin: t[clave].fin, siguiente: clave === 'manana' ? 'tarde' : 'manana' };
}

/** @param {any} u */
const persona = (u) => (u ? { id: u.id, nombre: u.nombre, iniciales: u.iniciales ?? '', rol: u.rol, turno: u.turno ?? null } : null);

/** Clave de la notificación de una nota para una persona. @param {string} relevoId @param {string} usuarioId */
export const claveAviso = (relevoId, usuarioId) => `relevo:${relevoId}:${usuarioId}`;

/**
 * Nota vigente con lo que pinta «Hoy». La usan `relevo.ultimo` y `hoy.resumen`.
 * @param {any} almacen @param {{usuario:any, rol:string}|null} sesion
 */
export function relevoVigente(almacen, sesion) {
  const todas = almacen.consultar('relevos', { orden: (/** @type {any} */ a, /** @type {any} */ b) => compararInstantes(b.creadoEn, a.creadoEn) });
  const notas = todas.filter((/** @type {any} */ r) => !r.respuestaA);
  const nota = notas[0];
  if (!nota) return null;
  const uid = sesion?.usuario?.id ?? null;
  const usuarios = new Map(almacen.consultar('usuarios').map((/** @type {any} */ u) => [u.id, u]));
  const aviso = uid ? almacen.consultar('notificaciones', { filtro: (/** @type {any} */ n) => n.clave === claveAviso(nota.id, uid), limite: 1 })[0] ?? null : null;
  const esMia = nota.autorId === uid;
  const respuestas = todas.filter((/** @type {any} */ r) => r.respuestaA === nota.id)
    .sort((/** @type {any} */ a, /** @type {any} */ b) => compararInstantes(a.creadoEn, b.creadoEn))
    .map((/** @type {any} */ r) => ({ id: r.id, autor: persona(usuarios.get(r.autorId)), creadoEn: r.creadoEn, texto: r.puntos.map((/** @type {any} */ p) => p.texto).join(' ') }));
  return {
    ...nota,
    autor: persona(usuarios.get(nota.autorId)),
    esMia,
    notificacionId: aviso?.id ?? null,
    // Sin aviso propio (quien la escribió, administración) cuenta como vista.
    vista: esMia || !aviso || !!aviso.leidaEn,
    vistaEn: aviso?.leidaEn ?? null,
    respuestas,
    historial: notas.slice(1, 1 + HISTORIAL).map((/** @type {any} */ r) => ({
      id: r.id, turno: r.turno, creadoEn: r.creadoEn, autor: persona(usuarios.get(r.autorId)), puntos: r.puntos,
      respuestas: todas.filter((/** @type {any} */ x) => x.respuestaA === r.id).length,
    })),
  };
}

/** @param {any} ctx @param {any} puntos */
function validarPuntos(ctx, puntos) {
  if (!Array.isArray(puntos)) throw ctx.error('VALIDACION', 'La nota necesita al menos un punto.');
  const limpios = puntos
    .map((p) => ({ texto: String(p?.texto ?? '').replace(/\s+/g, ' ').trim(), estado: ESTADOS_PUNTO.includes(p?.estado) ? p.estado : 'abierto', referencia: p?.referencia?.coleccion && p?.referencia?.id ? { coleccion: String(p.referencia.coleccion), id: String(p.referencia.id) } : null }))
    .filter((p) => p.texto);
  if (!limpios.length) throw ctx.error('VALIDACION', 'Escribe al menos un punto para el siguiente turno.');
  if (limpios.length > MAX_PUNTOS) throw ctx.error('VALIDACION', `Una nota de relevo lleva hasta ${MAX_PUNTOS} puntos. Agrupa los demás.`);
  const largo = limpios.find((p) => p.texto.length > MAX_TEXTO);
  if (largo) throw ctx.error('VALIDACION', `Cada punto admite hasta ${MAX_TEXTO} caracteres.`);
  const corto = limpios.find((p) => p.texto.length < 3);
  if (corto) throw ctx.error('VALIDACION', 'Hay un punto demasiado corto.');
  return limpios;
}

const NOMBRE_TURNO = { manana: 'de la mañana', tarde: 'de la tarde' };

export default definirRecurso('relevo', {
  consultas: {
    async ultimo(_entrada, ctx) {
      return relevoVigente(ctx.almacen, ctx.sesion);
    },
  },
  comandos: {
    async publicar({ puntos, respuestaA } = {}, ctx) {
      const limpios = validarPuntos(ctx, puntos);
      const autor = ctx.sesion?.usuario;
      const turno = turnoDe(ctx.ahora, ctx.ajuste('horarios.turnos')).clave;
      return ctx.tx((/** @type {any} */ t) => {
        let original = null;
        if (respuestaA) {
          original = t.obtener('relevos', respuestaA);
          if (!original || original.respuestaA) throw ctx.error('NO_ENCONTRADO', 'Esa nota de relevo ya no existe.');
        }
        const nota = t.insertar('relevos', { autorId: autor.id, turno, puntos: limpios, ...(original ? { respuestaA: original.id } : {}) });
        t.emitir('relevo.publicado', { relevoId: nota.id, autorId: autor.id, turno });
        const notificaciones = ctx.servicios?.notificaciones;
        const pila = nombreDePila(autor.nombre);
        if (notificaciones && original) {
          if (original.autorId !== autor.id) {
            notificaciones.crear(t, {
              usuarioId: original.autorId, tipo: 'respuesta', clave: `relevo-respuesta:${nota.id}`, enlace: '/hoy',
              texto: `${pila} respondió a tu nota de relevo: «${limpios[0].texto.slice(0, 90)}${limpios[0].texto.length > 90 ? '…' : ''}»`,
            });
          }
        } else if (notificaciones) {
          const urgentes = limpios.filter((p) => p.estado === 'urgente').length;
          const texto = `${pila} dejó la nota de relevo del turno ${NOMBRE_TURNO[turno]}: ${pluralizar(limpios.length, 'punto', 'puntos')}${urgentes ? `, ${urgentes === 1 ? 'uno urgente' : `${urgentes} urgentes`}` : ''}.`;
          const destino = t.consultar('usuarios', { filtro: (/** @type {any} */ u) => u.activo !== false && DESTINATARIOS.includes(u.rol) && u.id !== autor.id });
          for (const u of destino) notificaciones.crear(t, { usuarioId: u.id, tipo: 'recordatorio', clave: claveAviso(nota.id, u.id), texto, enlace: '/hoy' });
        }
        ctx.auditar({ accion: original ? 'relevo.responder' : 'relevo.publicar', entidad: 'relevos', entidadId: nota.id, despues: { turno, puntos: limpios.length, ...(original ? { respuestaA: original.id } : {}) }, nombre: original ? 'Respuesta a la nota de relevo' : `Nota de relevo del turno ${NOMBRE_TURNO[turno]}` });
        return nota;
      });
    },
  },
});
