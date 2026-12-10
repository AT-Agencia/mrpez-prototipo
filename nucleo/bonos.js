// @ts-check
/**
 * Cumpleaños y bonos de descuento.
 *
 * - La felicitación sale a `cumpleanos.horaEnvio`; si el cumpleaños cae en domingo o festivo, el día
 *   hábil anterior (o el siguiente, según `cumpleanos.diaNoHabil`). Es publicidad: sábado sí.
 * - El 29 de febrero se celebra el 28 de febrero (o el 1 de marzo) en años no bisiestos.
 * - El bono vale hasta fin de mes; si el cumpleaños cae en los últimos `ultimosDiasDelMes` días del
 *   mes, hasta el día `extenderHastaDia` del mes siguiente. Siempre a las 23:59.
 *
 * Dueño: PV-06.
 */
import { instante, diaSemana, sumarDias, finDeMes, diferenciaDias, esBisiesto, compararInstantes, sumarMesesAjustado } from './tiempo.js';
import { esFestivo } from './festivos.js';
import { porcentajeDe } from './dinero.js';

const dos = (/** @type {number} */ n) => String(n).padStart(2, '0');

/**
 * Fecha en que se celebra el cumpleaños ese año.
 * @param {{dia:number, mes:number}} cumple @param {number} anio @param {Record<string, any>} ajustes
 */
export function fechaCumpleanos({ dia, mes }, anio, ajustes) {
  if (mes === 2 && dia === 29 && !esBisiesto(anio)) {
    return ajustes['cumpleanos.29defebrero'] === '1-mar' ? `${anio}-03-01` : `${anio}-02-28`;
  }
  return `${anio}-${dos(mes)}-${dos(dia)}`;
}

/**
 * ¿Se puede enviar publicidad ese día? (ni domingo ni festivo).
 * @param {string} fecha @param {string[]|undefined} festivos  lista explícita; sin ella, la regla de `festivos.js`.
 */
export function esDiaHabilPublicidad(fecha, festivos) {
  if (diaSemana(fecha) === 'dom') return false;
  return festivos ? !festivos.includes(fecha) : !esFestivo(fecha);
}

/**
 * Instante de la felicitación de ese año.
 * @param {{dia:number, mes:number}} cumple @param {number} anio @param {Record<string, any>} ajustes @param {string[]} [festivos]
 */
export function envioCumpleanos(cumple, anio, ajustes, festivos) {
  let fecha = fechaCumpleanos(cumple, anio, ajustes);
  const paso = ajustes['cumpleanos.diaNoHabil'] === 'siguiente' ? 1 : -1;
  for (let i = 0; i < 14 && !esDiaHabilPublicidad(fecha, festivos); i += 1) fecha = sumarDias(fecha, paso);
  return instante(fecha, ajustes['cumpleanos.horaEnvio'] ?? '09:00');
}

/**
 * Último instante válido del bono de cumpleaños (23:59 del último día).
 * @param {string} fechaCumple FechaCivil en que se celebra @param {Record<string, any>} ajustes
 */
export function vigenciaBono(fechaCumple, ajustes) {
  const v = ajustes['cumpleanos.vigencia'] ?? { hastaFinDeMes: true, ultimosDiasDelMes: 7, extenderHastaDia: 7 };
  const fin = finDeMes(fechaCumple);
  let ultimo = fin;
  if (diferenciaDias(fechaCumple, fin) < (v.ultimosDiasDelMes ?? 7)) {
    const mesSiguiente = sumarMesesAjustado(`${fin.slice(0, 8)}01`, 1);
    ultimo = `${mesSiguiente.slice(0, 8)}${dos(v.extenderHastaDia ?? 7)}`;
  }
  return instante(ultimo, '23:59');
}

/**
 * Vigencia de un bono con plazo en días (ofertas o servicio): 23:59 del día `emitido + dias`.
 * @param {string} emitidoEn @param {number} dias
 */
export function vigenciaPorDias(emitidoEn, dias) {
  return instante(sumarDias(emitidoEn.slice(0, 10), dias), '23:59');
}

/**
 * Estado de un bono a un instante: el canje y la anulación mandan; si no, vence al pasar `validoHasta`.
 * @param {{estado?:string, validoHasta:string}} bono @param {string} ahora
 * @returns {'vigente'|'canjeado'|'vencido'|'anulado'}
 */
export function estadoBono(bono, ahora) {
  if (bono.estado === 'canjeado' || bono.estado === 'anulado') return bono.estado;
  return compararInstantes(ahora, bono.validoHasta) > 0 ? 'vencido' : 'vigente';
}

/**
 * Aplica el descuento del bono a un total (pesos enteros, redondeo al peso).
 * @param {number} total @param {{porcentaje:number}} bono
 * @returns {{descuento:number, total:number}}
 */
export function aplicarBono(total, bono) {
  if (!(total > 0)) return { descuento: 0, total: Math.max(0, total || 0) };
  const descuento = porcentajeDe(total, bono.porcentaje);
  return { descuento, total: total - descuento };
}
