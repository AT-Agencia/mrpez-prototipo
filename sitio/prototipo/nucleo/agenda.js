// @ts-check
/**
 * Agenda de servicios a domicilio: duración y valor de una visita, cupos calculados por técnico,
 * solapes con traslado, ocupación, cambios del cliente, recordatorios, invitación a repetir,
 * lista de espera, cobertura por barrio y mantenimiento incluido por kit.
 *
 * Reglas (valores en `contratos/ajustes.js`):
 * - Duración: `agenda.visitaMin` para mantenimiento y `agenda.duracionPorTipo` para instalación y
 *   asesoría, más `agenda.ajustePorLitros` según el acuario (no en asesoría). Cada acuario adicional
 *   en la misma visita suma la mitad de su duración, redondeada al bloque `agenda.cupoCadaMin`.
 * - Cada visita ocupa al técnico desde su inicio hasta su fin más el traslado (`agenda.trasladoMin`).
 *   Dos visitas del mismo técnico no se solapan ni dejan menos traslado entre ellas.
 * - Los cupos empiezan cada `agenda.cupoCadaMin` minutos, dentro de la disponibilidad del técnico,
 *   fuera de sus bloqueos y con la anticipación mínima `servicios.anticipacionMinHoras`.
 *
 * Dueño: PV-06.
 */
import { instante, diaCivil, horaCivil, diaSemana, sumarMinutos, sumarDias, diferenciaMinutos, diferenciaDias, compararInstantes } from './tiempo.js';
import { normalizarTexto } from './texto.js';
import { porcentajeDe } from './dinero.js';

/** Estados de cita que ya no ocupan la agenda. */
const LIBERAN = ['cancelada'];
/** Estados en los que el cliente todavía puede cambiar la cita. */
const CAMBIABLES = ['reservada', 'confirmada'];

/** @param {string} a @param {string} b */
const antes = (a, b) => compararInstantes(a, b) < 0;
/** @param {string} a @param {string} b */
const maximo = (a, b) => (compararInstantes(a, b) >= 0 ? a : b);
/** @param {string} a @param {string} b */
const minimo = (a, b) => (compararInstantes(a, b) <= 0 ? a : b);
/** @param {string} f instante o fecha → instante */
const comoInstante = (f) => (f.length === 10 ? instante(f) : f);

// ── Duración y valor ───────────────────────────────────────────────────────

/** @param {any} tipoServicio */
const tipoDe = (tipoServicio) => (typeof tipoServicio === 'string' ? tipoServicio : tipoServicio?.tipo ?? 'mantenimiento');

/**
 * Minutos que se suman o restan por los litros del acuario.
 * @param {number} litros @param {Record<string, any>} ajustes
 */
export function ajustePorLitros(litros, ajustes) {
  const tramos = [...(ajustes['agenda.ajustePorLitros'] || [])].sort((a, b) => (a.hastaLitros ?? Infinity) - (b.hastaLitros ?? Infinity));
  const tramo = tramos.find((t) => t.hastaLitros == null || (litros ?? 0) <= t.hastaLitros);
  return tramo?.minutos ?? 0;
}

/**
 * Duración de una visita en minutos (sin traslado).
 * @param {any} tipoServicio TipoServicio o su tipo @param {{litros:number}[]} acuarios @param {Record<string, any>} ajustes
 */
export function duracionVisita(tipoServicio, acuarios, ajustes) {
  const tipo = tipoDe(tipoServicio);
  const porTipo = ajustes['agenda.duracionPorTipo'] || {};
  const base = tipo === 'mantenimiento'
    ? (ajustes['agenda.visitaMin'] ?? porTipo.mantenimiento ?? tipoServicio?.duracionMin)
    : (porTipo[tipo] ?? tipoServicio?.duracionMin ?? ajustes['agenda.visitaMin']);
  const bloque = ajustes['agenda.cupoCadaMin'] ?? 30;
  const lista = acuarios || [];
  if (!lista.length || tipo === 'asesoria') return Math.max(bloque, base);
  const duraciones = lista.map((a) => Math.max(bloque, base + ajustePorLitros(a.litros, ajustes))).sort((a, b) => b - a);
  const adicionales = duraciones.slice(1).reduce((s, d) => s + Math.ceil(d / 2 / bloque) * bloque, 0);
  return duraciones[0] + adicionales;
}

/**
 * Tarifa de un acuario según los tramos de litros del tipo de servicio. `null` = a cotizar.
 * @param {any} tipoServicio @param {number} litros @returns {number|null}
 */
export function tarifaPorLitros(tipoServicio, litros) {
  const tramos = [...(tipoServicio?.tarifas || [])].sort((a, b) => (a.hastaLitros ?? Infinity) - (b.hastaLitros ?? Infinity));
  const tramo = tramos.find((t) => t.hastaLitros == null || (litros ?? 0) <= t.hastaLitros);
  return tramo ? tramo.precio : null;
}

/**
 * Valor de una visita. El mantenimiento incluido cubre el acuario del kit; un plan cobra su precio;
 * cada acuario pagado después del primero de la visita lleva `servicios.descuentoAcuarioAdicional`.
 * @param {any} tipoServicio @param {{id?:string, litros:number, nombre?:string}[]} acuarios
 * @param {any} beneficio Beneficio (incluido), PlanMantenimiento o null @param {Record<string, any>} ajustes
 * @returns {{valor:number, financiacion:'incluida'|'pagada'|'plan', detalle:{acuarioId:string|null, concepto:string, valor:number|null}[], aCotizar:boolean}}
 */
export function valorServicio(tipoServicio, acuarios, beneficio, ajustes) {
  const lista = acuarios?.length ? acuarios : [{ id: undefined, litros: 0 }];
  if (beneficio && beneficio.frecuenciaDias != null && beneficio.precio != null) {
    return { valor: beneficio.precio, financiacion: 'plan', detalle: [{ acuarioId: beneficio.acuarioId ?? null, concepto: 'Plan de mantenimiento', valor: beneficio.precio }], aCotizar: false };
  }
  const incluidoVigente = beneficio && ['disponible', 'reservado'].includes(beneficio.estado ?? 'disponible');
  const idIncluido = incluidoVigente ? (lista.find((a) => a.id === beneficio.acuarioId)?.id ?? lista[0].id ?? null) : undefined;
  const pct = ajustes['servicios.descuentoAcuarioAdicional'] ?? 0;
  /** @type {{acuarioId:string|null, concepto:string, valor:number|null}[]} */
  const detalle = [];
  let total = 0;
  let aCotizar = false;
  let cuenta = 0;
  if (incluidoVigente) {
    detalle.push({ acuarioId: idIncluido ?? null, concepto: 'Mantenimiento incluido con el kit', valor: 0 });
    cuenta = 1;
  }
  const pagados = lista.filter((a, i) => !(incluidoVigente && (a.id === idIncluido || (idIncluido == null && i === 0))))
    .map((a) => ({ a, precio: tarifaPorLitros(tipoServicio, a.litros) }))
    .sort((x, y) => (y.precio ?? -1) - (x.precio ?? -1));
  for (const { a, precio } of pagados) {
    if (precio == null) {
      aCotizar = true;
      detalle.push({ acuarioId: a.id ?? null, concepto: 'A cotizar', valor: null });
    } else {
      const descuento = cuenta >= 1 ? porcentajeDe(precio, pct) : 0;
      const valor = precio - descuento;
      total += valor;
      detalle.push({ acuarioId: a.id ?? null, concepto: descuento ? `Acuario adicional (−${pct} %)` : 'Tarifa por tamaño', valor });
    }
    cuenta += 1;
  }
  return { valor: total, financiacion: pagados.length ? 'pagada' : 'incluida', detalle, aCotizar };
}

// ── Solapes, cupos y ocupación ─────────────────────────────────────────────

/**
 * ¿La propuesta se cruza con otra visita del mismo técnico, contando el traslado después de cada una?
 * Se ignoran las citas canceladas y la propia (mismo `id`, al reprogramar).
 * @param {{id?:string, tecnicoId:string|null, inicio:string, fin:string}} propuesta @param {any[]} citas @param {number} trasladoMin
 * @returns {{solapa:boolean, con?:string}}
 */
export function haySolape(propuesta, citas, trasladoMin) {
  for (const c of citas || []) {
    if (c.tecnicoId !== propuesta.tecnicoId || LIBERAN.includes(c.estado) || (propuesta.id && c.id === propuesta.id)) continue;
    const finOcupado = sumarMinutos(c.fin, c.trasladoMin ?? trasladoMin);
    const finPropuesta = sumarMinutos(propuesta.fin, trasladoMin);
    if (antes(propuesta.inicio, finOcupado) && antes(c.inicio, finPropuesta)) return { solapa: true, con: c.id };
  }
  return { solapa: false };
}

/** Primer múltiplo de `paso` minutos del día civil en o después de `t`. @param {string} t @param {number} paso */
function alinear(t, paso) {
  const cero = instante(diaCivil(t));
  const m = diferenciaMinutos(cero, t);
  return sumarMinutos(cero, Math.ceil(m / paso - 1e-9) * paso);
}

/**
 * Cupos libres: por cada bloque «disponible» de cada técnico, inicios cada `agenda.cupoCadaMin`
 * donde cabe la visita sin pisar bloqueos ni otras citas (con traslado). `cercaDe` es el id de una
 * cita del mismo técnico ese día en la zona pedida (para destacar días con visitas cerca).
 * Opcional: `anticipacionMin` (por defecto `servicios.anticipacionMinHoras`; el equipo puede pasar 0).
 * @param {{disponibilidad:any[], citas:any[], duracionMin:number, trasladoMin?:number, desde:string, hasta:string,
 *   zonaId?:string|null, ahora:string, ajustes:Record<string, any>, anticipacionMin?:number, tecnicoId?:string}} p
 * @returns {{inicio:string, fin:string, tecnicoId:string, cercaDe:string|null}[]}
 */
export function cuposDisponibles(p) {
  const { disponibilidad = [], citas = [], duracionMin, ajustes, zonaId = null } = p;
  const traslado = p.trasladoMin ?? ajustes['agenda.trasladoMin'] ?? 0;
  const paso = ajustes['agenda.cupoCadaMin'] ?? 30;
  const anticipacion = p.anticipacionMin ?? (ajustes['servicios.anticipacionMinHoras'] ?? 0) * 60;
  const minimoInicio = maximo(comoInstante(p.desde), sumarMinutos(p.ahora, anticipacion));
  const limite = comoInstante(p.hasta);
  const bloqueos = disponibilidad.filter((d) => d.tipo === 'bloqueo');
  const vistos = new Set();
  /** @type {{inicio:string, fin:string, tecnicoId:string, cercaDe:string|null}[]} */
  const cupos = [];
  for (const bloque of disponibilidad) {
    if (bloque.tipo !== 'disponible' || (p.tecnicoId && bloque.tecnicoId !== p.tecnicoId)) continue;
    let s = alinear(maximo(bloque.inicio, minimoInicio), paso);
    for (let guarda = 0; guarda < 2000 && antes(s, limite); guarda += 1, s = sumarMinutos(s, paso)) {
      const e = sumarMinutos(s, duracionMin);
      if (compararInstantes(e, bloque.fin) > 0) break;
      const clave = `${bloque.tecnicoId}|${s}`;
      if (vistos.has(clave)) continue;
      if (bloqueos.some((b) => b.tecnicoId === bloque.tecnicoId && antes(s, b.fin) && antes(b.inicio, e))) continue;
      if (haySolape({ tecnicoId: bloque.tecnicoId, inicio: s, fin: e }, citas, traslado).solapa) continue;
      vistos.add(clave);
      const dia = diaCivil(s);
      const cerca = zonaId ? citas.find((c) => c.tecnicoId === bloque.tecnicoId && !LIBERAN.includes(c.estado) && c.zonaId === zonaId && diaCivil(c.inicio) === dia) : null;
      cupos.push({ inicio: s, fin: e, tecnicoId: bloque.tecnicoId, cercaDe: cerca?.id ?? null });
    }
  }
  return cupos.sort((a, b) => compararInstantes(a.inicio, b.inicio) || String(a.tecnicoId).localeCompare(String(b.tecnicoId)));
}

/** Minutos de solape entre [a1, a2) y [b1, b2). */
const solapeMin = (/** @type {string} */ a1, /** @type {string} */ a2, /** @type {string} */ b1, /** @type {string} */ b2) => {
  const i = maximo(a1, b1);
  const f = minimo(a2, b2);
  return antes(i, f) ? diferenciaMinutos(i, f) : 0;
};

/**
 * Ocupación: horas reservadas / horas disponibles en el periodo (0..1). Las citas de técnicos sin
 * disponibilidad en el periodo no cuentan; los bloqueos restan disponibilidad.
 * @param {any[]} disponibilidad @param {any[]} citas @param {string} desde @param {string} hasta
 */
export function ocupacion(disponibilidad, citas, desde, hasta) {
  const d = comoInstante(desde);
  const h = hasta.length === 10 ? instante(sumarDias(hasta, 1)) : hasta;
  let libre = 0;
  const tecnicos = new Set();
  for (const b of disponibilidad || []) {
    const m = solapeMin(b.inicio, b.fin, d, h);
    if (!m) continue;
    if (b.tipo === 'disponible') { libre += m; tecnicos.add(b.tecnicoId); } else libre -= m;
  }
  if (libre <= 0) return 0;
  let ocupado = 0;
  for (const c of citas || []) {
    if (LIBERAN.includes(c.estado) || !tecnicos.has(c.tecnicoId)) continue;
    ocupado += solapeMin(c.inicio, c.fin, d, h);
  }
  return Math.min(1, Math.max(0, ocupado / libre));
}

// ── Cambios, recordatorios e invitaciones ──────────────────────────────────

/**
 * ¿El cliente puede reprogramar o cancelar desde su enlace? Hasta `servicios.cambioHastaHoras` antes.
 * @param {any} cita @param {string} ahora @param {Record<string, any>} ajustes
 * @returns {{permitido:boolean, motivo?:string}}
 */
export function puedeCambiarCliente(cita, ahora, ajustes) {
  if (!CAMBIABLES.includes(cita.estado)) return { permitido: false, motivo: 'Esta visita ya no se puede cambiar.' };
  const horas = ajustes['servicios.cambioHastaHoras'] ?? 24;
  if (diferenciaMinutos(ahora, cita.inicio) < horas * 60) {
    return { permitido: false, motivo: `Faltan menos de ${horas} horas para la visita: escríbenos para cambiarla.` };
  }
  return { permitido: true };
}

/**
 * Recordatorios de una cita: al cliente el mismo día a `agenda.recordatorioClienteHora` (si es antes
 * de la visita) y al técnico `agenda.avisoTecnicoAntesMin` antes.
 * @param {any} cita @param {Record<string, any>} ajustes
 * @returns {{tipo:'cliente-dia'|'tecnico-antes', instante:string}[]}
 */
export function recordatoriosCita(cita, ajustes) {
  if (!CAMBIABLES.includes(cita.estado) && cita.estado !== 'en-camino') return [];
  /** @type {{tipo:'cliente-dia'|'tecnico-antes', instante:string}[]} */
  const lista = [];
  const cliente = instante(diaCivil(cita.inicio), ajustes['agenda.recordatorioClienteHora'] ?? '07:30');
  if (antes(cliente, cita.inicio)) lista.push({ tipo: 'cliente-dia', instante: cliente });
  if (cita.tecnicoId) lista.push({ tipo: 'tecnico-antes', instante: sumarMinutos(cita.inicio, -(ajustes['agenda.avisoTecnicoAntesMin'] ?? 120)) });
  return lista;
}

/**
 * Cuándo invitar a repetir el mantenimiento: la visita más la frecuencia del acuario (o
 * `servicios.invitacionTrasVisitaDias`). Si el reporte llega después de esa fecha, el día siguiente
 * al reporte; nunca antes de `servicios.invitacionMinDiasTrasVisita` días tras la visita.
 * @param {{visitaEn:string, reporteEnviadoEn?:string|null, frecuenciaDias?:number|null}} datos @param {Record<string, any>} ajustes
 */
export function fechaInvitacion({ visitaEn, reporteEnviadoEn, frecuenciaDias }, ajustes) {
  const dias = frecuenciaDias || ajustes['servicios.invitacionTrasVisitaDias'] || 28;
  let fecha = sumarDias(visitaEn, dias);
  if (reporteEnviadoEn && compararInstantes(reporteEnviadoEn, fecha) >= 0) fecha = sumarDias(reporteEnviadoEn, 1);
  const minimo = sumarDias(visitaEn, ajustes['servicios.invitacionMinDiasTrasVisita'] ?? 7);
  return maximo(fecha, minimo);
}

// ── Lista de espera y cobertura ────────────────────────────────────────────

const NUMERO_DIA = { lun: 1, mar: 2, mie: 3, jue: 4, vie: 5, sab: 6, dom: 7 };

/**
 * Primera persona de la lista de espera a la que se ofrece un cupo liberado: en orden de llegada,
 * esperando, del mismo tipo de servicio y compatible con sus preferencias (días 1 = lunes … 7 = domingo,
 * también 0 = domingo; franja mañana = antes de mediodía; zona).
 * @param {any[]} lista @param {{inicio:string, tipoServicioId?:string, zonaId?:string|null}} cupo
 * @returns {any|null}
 */
export function siguienteEnEspera(lista, cupo) {
  const dia = NUMERO_DIA[diaSemana(cupo.inicio)];
  const manana = horaCivil(cupo.inicio) < '12:00';
  const candidatos = (lista || []).filter((e) => {
    if (e.estado !== 'esperando') return false;
    if (cupo.tipoServicioId && e.tipoServicioId && e.tipoServicioId !== cupo.tipoServicioId) return false;
    const pref = e.preferencia || {};
    if (pref.dias?.length && !pref.dias.some((/** @type {number} */ d) => d === dia || (d === 0 && dia === 7))) return false;
    if (pref.franja === 'manana' && !manana) return false;
    if (pref.franja === 'tarde' && manana) return false;
    if (pref.zonaId && cupo.zonaId && pref.zonaId !== cupo.zonaId) return false;
    return true;
  });
  candidatos.sort((a, b) => String(a.creadoEn ?? '').localeCompare(String(b.creadoEn ?? '')) || String(a.id).localeCompare(String(b.id)));
  return candidatos[0] ?? null;
}

/**
 * Zona de un barrio. Un barrio que no está en ninguna zona queda «por revisar» (dirección nueva).
 * @param {string|null|undefined} barrio @param {{id:string, barrios:string[], estado:'cubierta'|'revisar'|'fuera'}[]} zonas
 * @returns {{zonaId:string|null, estado:'cubierta'|'revisar'|'fuera'}}
 */
export function coberturaDe(barrio, zonas) {
  const b = normalizarTexto(barrio);
  if (!b) return { zonaId: null, estado: 'revisar' };
  const zona = (zonas || []).find((z) => (z.barrios || []).some((x) => normalizarTexto(x) === b));
  return zona ? { zonaId: zona.id, estado: zona.estado } : { zonaId: null, estado: 'revisar' };
}

// ── Mantenimiento incluido ─────────────────────────────────────────────────

/**
 * Mantenimiento incluido que genera una compra: solo kits de acuario (no peceras ni betteras),
 * `servicios.incluidosPorKit` por kit, válido `servicios.incluidoVigenciaDias` días desde la compra
 * hasta las 23:59. Las ventas de mostrador no generan beneficio (no hay cliente).
 * @param {any} compra @param {any} productos lista o mapa id → Producto @param {Record<string, any>} ajustes
 * `cantidad` = kits × `servicios.incluidosPorKit`: cada unidad es un mantenimiento incluido aparte;
 * `kits` dice cuántos acuarios distintos los respaldan (uno por kit).
 * @returns {{acuarioFamilia:'acuario', validoHasta:string, cantidad:number, kits:number, porKit:number, productoId:string}|null}
 */
export function beneficioPorCompra(compra, productos, ajustes) {
  const porKit = ajustes['servicios.incluidosPorKit'] ?? 1;
  if (!compra || porKit <= 0 || compra.ventaMostrador || !compra.clienteId) return null;
  if ((compra.tipoDocumento ?? 'factura') !== 'factura') return null;
  const porId = productos instanceof Map ? productos : new Map((Array.isArray(productos) ? productos : Object.values(productos || {})).map((x) => [x.id, x]));
  let kits = 0;
  let productoId = '';
  for (const l of compra.lineas || []) {
    const prod = porId.get(l.productoId);
    if (prod?.esKit && prod.familiaKit === 'acuario' && prod.incluyeMantenimiento !== false && l.cantidad > 0) {
      kits += l.cantidad;
      productoId ||= prod.id;
    }
  }
  if (!kits) return null;
  const validoHasta = instante(sumarDias(diaCivil(compra.fecha), ajustes['servicios.incluidoVigenciaDias'] ?? 90), '23:59');
  return { acuarioFamilia: 'acuario', validoHasta, cantidad: kits * porKit, kits, porKit, productoId };
}

/**
 * Estado de un beneficio a un instante: el disponible vence al pasar `validoHasta`.
 * @param {{estado:string, validoHasta:string}} beneficio @param {string} ahora
 */
export function estadoBeneficio(beneficio, ahora) {
  if (beneficio.estado === 'disponible' && compararInstantes(ahora, beneficio.validoHasta) > 0) return 'vencido';
  return beneficio.estado;
}

/**
 * Días que faltan para que venza un beneficio (negativo si ya venció).
 * @param {{validoHasta:string}} beneficio @param {string} ahora
 */
export function diasParaVencer(beneficio, ahora) {
  return diferenciaDias(ahora, beneficio.validoHasta);
}
