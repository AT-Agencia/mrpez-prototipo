// @ts-check
/**
 * Servicio compartido `enlaces` (PV-14): enlaces personales para las páginas del cliente.
 *
 *   servicios.enlaces.emitir(t, {tipo, clienteId, referenciaId, validoHasta, reutilizar?}) → EnlacePublico
 *   servicios.enlaces.validar(origen, token, ahora, tipo?) → {enlace, estado: 'vigente'|'vencido'|'usado'|'anulado'|'inexistente'}
 *   servicios.enlaces.marcarUsado(t, enlaceId)
 *   servicios.enlaces.anular(t, {clienteId, tipo, referenciaId})
 *   servicios.enlaces.url(enlace) → '/#/p/reserva/<token>'
 *
 * El token es aleatorio con semilla (12 caracteres sin ambigüedades) y único en la colección.
 * Emite `enlace.emitido` (PV-14 emite los de reserva; PV-15 y PV-10 usan esta misma función para
 * los de reporte y preferencias).
 */
import { crearAzar } from '../../nucleo/azar.js';
import { crearToken } from '../../nucleo/ids.js';
import { compararInstantes } from '../../nucleo/tiempo.js';

const RUTA = { reserva: 'reserva', reporte: 'reporte', preferencias: 'preferencias', bono: 'bono' };
/** Colección de cada prefijo de referencia (la del recurso al que apunta el enlace). */
const COLECCION_REF = { 'CIT-': 'citas', 'SOL-': 'solicitudes', 'ESP-': 'espera', 'ACU-': 'acuarios', 'BON-': 'bonos' };

/**
 * Titular de la referencia de un enlace: el cliente del recurso al que apunta. Un reporte pertenece
 * al cliente de su cita. `undefined` si la referencia no existe o no se reconoce.
 * @param {{obtener:Function}} origen @param {string|null|undefined} referenciaId @returns {string|null|undefined}
 */
export function titularDeReferencia(origen, referenciaId) {
  const ref = String(referenciaId || '');
  if (ref.startsWith('REP-')) {
    const r = origen.obtener('reportes', ref);
    return r ? origen.obtener('citas', r.citaId)?.clienteId ?? null : undefined;
  }
  const prefijo = Object.keys(COLECCION_REF).find((p) => ref.startsWith(p));
  if (!prefijo) return undefined;
  const doc = origen.obtener(/** @type {any} */ (COLECCION_REF)[prefijo], ref);
  return doc ? doc.clienteId ?? null : undefined;
}

/**
 * Recurso de la referencia del enlace solo si pertenece al titular del enlace (nunca el de otro cliente).
 * @param {{obtener:Function}} origen @param {any} enlace @param {string} coleccion
 */
export function referenciaPropia(origen, enlace, coleccion) {
  const doc = enlace?.referenciaId ? origen.obtener(coleccion, enlace.referenciaId) : null;
  return doc && doc.clienteId === enlace.clienteId ? doc : null;
}

/** @param {any} enlace @returns {string} */
export function urlEnlace(enlace) {
  return `/#/p/${RUTA[enlace.tipo] ?? enlace.tipo}/${enlace.token}`;
}

/**
 * Estado efectivo de un enlace a un instante (el vigente vence al pasar `validoHasta`).
 * @param {any} enlace @param {string} ahora
 */
export function estadoEnlace(enlace, ahora) {
  if (!enlace) return 'inexistente';
  if (enlace.estado === 'vigente' && enlace.validoHasta && compararInstantes(ahora, enlace.validoHasta) > 0) return 'vencido';
  return enlace.estado;
}

/**
 * @param {import('../../contratos/servidor.js').Transaccion} t
 * @param {{tipo:'reserva'|'reporte'|'preferencias'|'bono', clienteId:string, referenciaId?:string|null, validoHasta?:string|null, reutilizar?:boolean}} datos
 *   `reutilizar`: si ya hay un enlace vigente del mismo tipo y referencia, lo devuelve (y amplía su vigencia).
 */
function emitir(t, datos) {
  const { tipo, clienteId, referenciaId = null, validoHasta = null, reutilizar = false } = datos;
  if (!RUTA[tipo]) throw Object.assign(new Error(`Tipo de enlace desconocido: ${tipo}`), { codigo: 'VALIDACION' });
  if (!clienteId) throw Object.assign(new Error('El enlace necesita un cliente.'), { codigo: 'VALIDACION' });
  // Un enlace personal nunca apunta a un recurso de otra persona.
  const titular = referenciaId ? titularDeReferencia(t, referenciaId) : undefined;
  if (titular !== undefined && titular !== clienteId) throw Object.assign(new Error('La referencia del enlace pertenece a otro cliente.'), { codigo: 'VALIDACION' });
  if (reutilizar) {
    const previo = t.consultar('enlaces', {
      indice: 'clienteId', valor: clienteId,
      filtro: (e) => e.tipo === tipo && (e.referenciaId ?? null) === referenciaId && estadoEnlace(e, t.ahora) === 'vigente',
      limite: 1,
    })[0];
    if (previo) {
      if (validoHasta && (!previo.validoHasta || compararInstantes(validoHasta, previo.validoHasta) > 0)) {
        return t.actualizar('enlaces', previo.id, { validoHasta });
      }
      return previo;
    }
  }
  let token = '';
  for (let intento = 0; intento < 20; intento += 1) {
    const total = t.contar('enlaces');
    token = crearToken(crearAzar(`enlace|${tipo}|${clienteId}|${referenciaId}|${t.ahora}|${total}|${intento}`));
    if (!t.consultar('enlaces', { indice: 'token', valor: token, limite: 1 }).length) break;
  }
  const enlace = t.insertar('enlaces', { token, tipo, clienteId, referenciaId, emitidoEn: t.ahora, validoHasta, estado: 'vigente' });
  t.emitir('enlace.emitido', { enlaceId: enlace.id, token, tipo, clienteId, validoHasta });
  return enlace;
}

/**
 * @param {{consultar:Function, obtener?:Function}} origen Transacción o almacén.
 * @param {string} token @param {string} ahora @param {string} [tipo]
 */
function validar(origen, token, ahora, tipo) {
  const enlace = token ? origen.consultar('enlaces', { indice: 'token', valor: token, limite: 1 })[0] : null;
  if (!enlace || (tipo && enlace.tipo !== tipo)) return { enlace: null, estado: 'inexistente' };
  return { enlace, estado: estadoEnlace(enlace, ahora) };
}

/** @param {import('../../contratos/servidor.js').Transaccion} t @param {string} enlaceId */
function marcarUsado(t, enlaceId) {
  const e = t.obtener('enlaces', enlaceId);
  if (!e || e.estado !== 'vigente') return e;
  return t.actualizar('enlaces', enlaceId, { estado: 'usado' });
}

/**
 * Anula los enlaces vigentes de un cliente para una referencia (p. ej. al cancelar la cita).
 * @param {import('../../contratos/servidor.js').Transaccion} t @param {{clienteId:string, tipo:string, referenciaId:string}} q
 */
function anular(t, { clienteId, tipo, referenciaId }) {
  const lista = t.consultar('enlaces', { indice: 'clienteId', valor: clienteId, filtro: (e) => e.tipo === tipo && e.referenciaId === referenciaId && e.estado === 'vigente' });
  for (const e of lista) t.actualizar('enlaces', e.id, { estado: 'anulado' });
  return lista.length;
}

export default { emitir, validar, marcarUsado, anular, url: urlEnlace, estado: estadoEnlace, titular: titularDeReferencia };
