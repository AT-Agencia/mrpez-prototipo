// @ts-check
/**
 * Pesos colombianos como enteros (sin centavos). Dueño: PV-01.
 * Los porcentajes de los ajustes van de 0 a 100 (`15` = 15 %).
 */

/** ¿Es un monto válido en pesos (entero seguro, puede ser negativo en notas crédito)? @param {any} n */
export function esPesos(n) {
  return Number.isSafeInteger(n);
}

/** Redondeo «comercial» a la centena más cercana, simétrico para negativos. @param {number} n */
export function redondearCentenas(n) {
  const r = Math.sign(n) * Math.round(Math.abs(n) / 100) * 100;
  return r === 0 ? 0 : r;
}

/**
 * Porcentaje de un total, redondeado al peso.
 * @param {number} total @param {number} pct 0..100
 */
export function porcentajeDe(total, pct) {
  const r = Math.sign(total * pct) * Math.round(Math.abs(total * pct) / 100);
  return r === 0 ? 0 : r;
}

/** Suma de pesos; ignora valores nulos. @param {(number|null|undefined)[]} lista */
export function sumar(lista) {
  let total = 0;
  for (const n of lista || []) if (n != null) total += n;
  return Math.round(total);
}
