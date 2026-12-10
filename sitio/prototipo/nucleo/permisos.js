// @ts-check
/**
 * Permisos por rol con alcance «propio» (matriz en `contratos/permisos.js`).
 *
 * - Acción `null`: página pública, sin sesión. Acción `'sesion'`: cualquier persona con sesión.
 * - Alcance `true`: permitido. Alcance `'propio'`: permitido sobre registros ligados a la persona.
 *   Sin registro (por ejemplo, para mostrar una sección del menú) se permite; el servidor filtra.
 *   Con registro, se considera propio si la persona figura en `tecnicoId`, `tecnicoIds`, `asignadaA`,
 *   `autorId`, `creadaPor` o `usuarioId`, o si el registro es la propia persona.
 *
 * Dueño: PV-06.
 */
import { alcance, MATRIZ } from '../contratos/permisos.js';

/** Campos de un registro que lo ligan a una persona. */
const CAMPOS_PROPIOS = ['tecnicoId', 'asignadaA', 'autorId', 'creadaPor', 'usuarioId'];

/** @param {any} sesion @returns {string|null} */
const idUsuario = (sesion) => (typeof sesion?.usuario === 'string' ? sesion.usuario : sesion?.usuario?.id ?? null);

/**
 * ¿El registro está ligado a la persona?
 * @param {any} registro @param {string|null} usuarioId
 */
export function esPropio(registro, usuarioId) {
  if (!usuarioId || !registro) return false;
  if (registro.id === usuarioId) return true;
  if (CAMPOS_PROPIOS.some((c) => registro[c] === usuarioId)) return true;
  return Array.isArray(registro.tecnicoIds) && registro.tecnicoIds.includes(usuarioId);
}

/**
 * @param {{usuario:any, rol:string}|null} sesion @param {string|null} accion @param {any} [registro]
 */
export function puede(sesion, accion, registro) {
  if (accion === null) return true;
  if (!sesion || !sesion.rol) return false;
  const a = alcance(sesion.rol, accion);
  if (a === true) return true;
  if (a === 'propio') return registro == null ? true : esPropio(registro, idUsuario(sesion));
  return false;
}

/**
 * Pantalla de inicio por rol: Administración entra al resumen del negocio, el técnico a su día y
 * Atención y Coordinación a Hoy.
 * @param {string} rol @returns {'/hoy'|'/tecnico'|'/resultados'}
 */
export function rutaInicial(rol) {
  if (rol === 'administracion') return '/resultados';
  if (rol === 'tecnico') return '/tecnico';
  return '/hoy';
}

/** @param {string} rol @returns {string[]} */
export function accionesDe(rol) {
  return Object.keys(MATRIZ[/** @type {keyof typeof MATRIZ} */ (rol)] || {});
}
