// @ts-check
/**
 * Servicio compartido `notificaciones` (PV-05).
 *   servicios.notificaciones.crear(t, {usuarioId?, rol?, tipo, texto, enlace?}) → Notificacion
 *
 * Destinatario: una persona (`usuarioId`), un rol (`rol`) o todo el equipo (ambos null).
 * Emite `notificacion.creada`. Si el ajuste `whatsapp.copiaChatInterno` está activo, las asignaciones,
 * recordatorios y alertas quedan marcadas `copiaChatInterno: 'en-cola'` para que el conector del chat
 * interno (PV-17) envíe la copia; las notificaciones propias funcionan siempre.
 */
import { leerAjuste } from '../ajustes.js';

const TIPOS = ['asignacion', 'respuesta', 'alerta-conexion', 'recordatorio', 'error-envio', 'sistema'];
const COPIABLES = new Set(['asignacion', 'recordatorio', 'alerta-conexion']);

/**
 * @param {import('../../contratos/servidor.js').Transaccion} t
 * @param {{usuarioId?: string|null, rol?: string|null, tipo: string, texto: string, enlace?: string|null, clave?: string}} datos
 *   `clave` opcional: evita duplicar el mismo aviso (p. ej. al repetir un evento).
 */
function crear(t, datos) {
  const { usuarioId = null, rol = null, tipo, texto, enlace = null, clave } = datos;
  if (!TIPOS.includes(tipo)) throw Object.assign(new Error(`Tipo de notificación desconocido: ${tipo}`), { codigo: 'VALIDACION' });
  if (!texto) throw Object.assign(new Error('La notificación necesita un texto.'), { codigo: 'VALIDACION' });
  if (clave) {
    const previa = t.consultar('notificaciones', { filtro: (n) => n.clave === clave, limite: 1 })[0];
    if (previa) return previa;
  }
  let copia = 'no';
  if (COPIABLES.has(tipo)) {
    try { copia = leerAjuste(t, 'whatsapp.copiaChatInterno')?.activa ? 'en-cola' : 'no'; } catch { copia = 'no'; }
  }
  const n = t.insertar('notificaciones', {
    usuarioId, rol, tipo, texto, enlace, leidaEn: null, copiaChatInterno: copia, ...(clave ? { clave } : {}),
  });
  t.emitir('notificacion.creada', { notificacionId: n.id, usuarioId, rol, tipo });
  return n;
}

/**
 * ¿La notificación es para esta sesión? `mias`: dirigida a la persona o a su rol.
 * `todas`: además, los avisos generales; administración ve también los de los demás roles.
 * @param {any} n @param {{usuario:any, rol:string}|null} sesion @param {'mias'|'todas'} alcance
 */
export function esPara(n, sesion, alcance = 'mias') {
  if (!sesion) return false;
  const mia = n.usuarioId === sesion.usuario?.id || (!n.usuarioId && n.rol === sesion.rol);
  if (alcance === 'mias') return mia;
  if (mia || (!n.usuarioId && !n.rol)) return true;
  return sesion.rol === 'administracion';
}

export default { crear };
