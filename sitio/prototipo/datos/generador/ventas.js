// @ts-check
/**
 * Ventas: perfiles de compra, facturas con líneas, kits que crean acuario y beneficio, notas
 * crédito, cortes de sincronización y estacionalidad (diciembre +45 %, mayo y junio +15 %, enero y
 * febrero −15 %, fines de semana +30 %, tendencia anual levemente positiva). Dueño: PV-03.
 */
import { beneficioPorCompra } from '../../nucleo/agenda.js';
import { inicioAcompanamiento } from '../../nucleo/seguimientos.js';
import { documentoCanonico } from '../../nucleo/conciliacion.js';
import { aplicarBono } from '../../nucleo/bonos.js';
import { VENDEDORES } from '../catalogos/personas.js';
import { iso, diaDe, ms, msDe, MIN, HORA, DIA, medianoche, diaSemanaNum, aSegundos, centenas, poisson } from './util.js';

/** Mezcla de categorías por perfil (pesos). */
const MEZCLAS = {
  alimento: { alimento: 70, acondicionador: 14, filtrante: 6, medicamentos: 4, accesorios: 3, plantas: 3 },
  acuarista: { alimento: 32, acondicionador: 14, filtrante: 10, peces: 16, plantas: 8, medicamentos: 6, decoracion: 4, filtros: 4, iluminacion: 2, calefaccion: 2, accesorios: 2 },
  grande: { alimento: 25, acondicionador: 12, filtrante: 10, peces: 20, plantas: 12, medicamentos: 6, decoracion: 5, filtros: 5, iluminacion: 3, calefaccion: 2 },
  pecera: { alimento: 55, bettas: 18, acondicionador: 18, decoracion: 5, plantas: 4 },
  ocasional: { peces: 22, bettas: 14, alimento: 26, decoracion: 10, accesorios: 10, acondicionador: 12, plantas: 6 },
  mostrador: { alimento: 34, peces: 18, bettas: 12, acondicionador: 14, decoracion: 8, accesorios: 8, plantas: 6 },
};

/** Ciclo medio entre compras (días), abandono por compra y líneas por factura. */
export const PERFILES = {
  alimento: { ciclo: 56, churn: 0.23, lineas: [1, 2] },
  acuarista: { ciclo: 62, churn: 0.22, lineas: [1, 4] },
  grande: { ciclo: 36, churn: 0.09, lineas: [2, 5] },
  pecera: { ciclo: 78, churn: 0.42, lineas: [1, 2] },
  ocasional: { ciclo: 170, churn: 0.8, lineas: [1, 3] },
};

const FACTOR_MES = [0.85, 0.85, 0.95, 0.97, 1.12, 1.15, 1.0, 0.98, 1.03, 0.98, 1.05, 1.45];
const PESO_DIA = [0.75, 0.85, 0.9, 0.95, 1.0, 1.1, 1.35]; // domingo … sábado
const SUBIDA_PRECIOS = msDe('2026-01-16');

/** @param {import('./contexto.js').Contexto} M */
export function crearVentas(M) {
  const az = M.az.compras;
  const { ajustes } = M;
  /** Cortes que no llegaron (archivo faltante o estructura cambiada): sus ventas se cargan a mano. @type {Map<number, {tipo:string, manual:number}>} */
  const cortesFallidos = new Map();
  /** Ventas por corte (instante de lectura). @type {Map<number, any[]>} */
  const porCorte = new Map();

  /** Factor de temporada y tendencia. @param {number} t */
  function estacion(t) {
    const d = diaDe(t);
    const mes = Number(d.slice(5, 7));
    let f = FACTOR_MES[mes - 1];
    if (mes === 12 && Number(d.slice(8, 10)) >= 14) f *= 1.15;
    return f * (1 + 0.08 * ((t - M.INICIO) / (365 * DIA)));
  }
  /** @param {number} t */
  function pesoDia(t) {
    if (M.festSet.has(diaDe(t))) return 0.7;
    return PESO_DIA[diaSemanaNum(t)];
  }

  /** Instante de compra en horario de tienda a partir de un día. @param {number} desde */
  function momento(desde) {
    let d = medianoche(desde);
    for (let i = 0; i < 10; i += 1) {
      if (az.siguiente() < pesoDia(d + 12 * HORA) / 1.35) break;
      d += DIA;
    }
    const corto = M.noHabil(d + 12 * HORA);
    let h;
    if (corto) h = 9 + az.siguiente() * 3.9;
    else h = Math.min(18.9, Math.max(9, az.bernoulli(0.45) ? az.normal(11.3, 1.3) : az.normal(16.4, 1.4)));
    const t = d + Math.round(h * 60) * MIN;
    return t < desde ? momento(desde + DIA) : t;
  }

  /** Corte que lee una venta (o la carga manual que lo sustituye). @param {number} t */
  function corteDe(t) {
    for (let i = 0; i < 10; i += 1) {
      const dia = medianoche(t) + i * DIA;
      const horas = M.noHabil(dia + 12 * HORA) ? ['13:30'] : ['13:30', '18:30'];
      for (const h of horas) {
        const c = dia + (Number(h.slice(0, 2)) * 60 + Number(h.slice(3))) * MIN;
        if (c <= t) continue;
        const fallo = cortesFallidos.get(c);
        return fallo ? fallo.manual : c;
      }
    }
    return t + DIA;
  }

  /** @param {any} p @param {number} t */
  const precio = (p, t) => (t < SUBIDA_PRECIOS && p._cat !== 'servicios' ? centenas(p.precio * 0.94) : p.precio);

  /** @param {any} R @param {string} cat */
  function producto(R, cat) {
    const lista = /** @type {any[]} */ (M.prodPorCat.get(cat)).filter((p) => !p.alimentoVivo);
    if (R && cat !== 'peces' && cat !== 'plantas' && cat !== 'decoracion') {
      const fav = R.favorito[cat];
      if (fav && az.bernoulli(0.75)) return M.prod.get(fav);
      const p = az.elegirPonderado(lista, lista.map((x) => x._peso));
      R.favorito[cat] = p.id;
      return p;
    }
    return az.elegirPonderado(lista, lista.map((x) => x._peso));
  }

  /** @param {any} p @param {number} t @param {number} [cantidad] */
  function linea(p, t, cantidad) {
    const c = cantidad ?? (p._cat === 'peces' ? az.entero(2, 8) : p._cat === 'plantas' ? az.entero(1, 3) : az.bernoulli(0.15) ? 2 : 1);
    const pr = precio(p, t);
    return { productoId: p.id, cantidad: c, precio: pr, descuento: 0, total: pr * c };
  }

  /** Líneas de una compra habitual. @param {any} R @param {string} perfil @param {number} t */
  function lineasHabituales(R, perfil, t) {
    const mezcla = /** @type {any} */ (MEZCLAS)[perfil] ?? MEZCLAS.ocasional;
    const cats = Object.keys(mezcla);
    const [a, b] = /** @type {any} */ (PERFILES)[perfil]?.lineas ?? [1, 2];
    const n = az.entero(a, b);
    const vistos = new Set();
    const lineas = [];
    for (let i = 0; i < n * 2 && lineas.length < n; i += 1) {
      const cat = az.elegirPonderado(cats, cats.map((c) => mezcla[c]));
      const p = producto(R, cat);
      if (vistos.has(p.id)) continue;
      vistos.add(p.id);
      lineas.push(linea(p, t, perfil === 'grande' && p._cat === 'peces' ? az.entero(4, 12) : undefined));
    }
    return lineas;
  }

  /** @param {'acuario'|'pecera'|'bettera'} familia */
  function elegirKit(familia) {
    const lista = M.kits[familia];
    const pesos = familia === 'acuario' ? [25, 25, 22, 14, 9, 5] : familia === 'pecera' ? [30, 30, 25, 15] : [30, 25, 25, 20];
    return az.elegirPonderado(lista, pesos);
  }

  /** Líneas de una compra de kit. @param {any} kit @param {number} t */
  function lineasKit(kit, t) {
    const lineas = [linea(kit, t, 1)];
    const aco = M.prodPorCat.get('acondicionador');
    const ali = M.prodPorCat.get('alimento');
    if (kit.familiaKit === 'bettera') {
      lineas.push(linea(az.elegir(M.prodPorCat.get('bettas').slice(0, 10)), t, 1));
      lineas.push(linea(ali[5], t, 1));
      if (az.bernoulli(0.5)) lineas.push(linea(aco[12], t, 1));
    } else if (kit.familiaKit === 'pecera') {
      const peces = M.prodPorCat.get('peces');
      lineas.push(linea(az.elegir([peces[30], peces[31], peces[2], peces[4]]), t, az.entero(2, 4)));
      lineas.push(linea(ali[8], t, 1));
      lineas.push(linea(aco[0], t, 1));
    } else {
      const peces = M.prodPorCat.get('peces').filter((p) => p.precio <= 25000);
      const especies = az.barajar(peces).slice(0, az.entero(2, 3));
      for (const p of especies) lineas.push(linea(p, t, az.entero(4, 10)));
      lineas.push(linea(ali[az.elegir([0, 1, 3])], t, 1));
      lineas.push(linea(aco[az.elegir([0, 3])], t, 1));
      if (az.bernoulli(0.5)) lineas.push(linea(az.elegir(M.prodPorCat.get('plantas')), t, az.entero(2, 4)));
      if (az.bernoulli(0.35)) lineas.push(linea(az.elegir(M.prodPorCat.get('decoracion')), t, 1));
    }
    return lineas;
  }

  /**
   * Crea la factura y la deja en el corte que la leerá.
   * @param {{R:any|null, t:number, lineas:any[], bono?:any, origen?:'sincronizacion'|'carga-manual'|'mostrador', tipoDocumento?:'factura'|'nota-credito'|'devolucion', referenciaId?:string|null, corteForzado?:number}} o
   */
  function registrar(o) {
    const tipoDocumento = o.tipoDocumento ?? 'factura';
    const subtotal = o.lineas.reduce((s, l) => s + l.total, 0);
    let descuento = 0;
    if (o.bono) descuento = aplicarBono(subtotal, o.bono).descuento;
    const total = subtotal - descuento;
    const prefijo = tipoDocumento === 'nota-credito' ? 'NCCL' : tipoDocumento === 'devolucion' ? 'DEV' : o.t < msDe('2025-09-01') ? 'FV' : 'FEV';
    const numero = String(tipoDocumento === 'nota-credito' ? ++M.num.nota : tipoDocumento === 'devolucion' ? ++M.num.devolucion : ++M.num.factura);
    let origen = o.origen ?? 'sincronizacion';
    let corte = null;
    let conocida = o.t;
    if (origen !== 'mostrador') {
      const c = o.corteForzado ?? corteDe(o.t);
      conocida = c;
      const esManual = [...cortesFallidos.values()].some((f) => f.manual === c);
      if (esManual) origen = 'carga-manual';
      corte = esManual ? null : `${String(Math.floor(((c - medianoche(c)) / MIN) / 60)).padStart(2, '0')}:${String(((c - medianoche(c)) / MIN) % 60).padStart(2, '0')}`;
      if (!porCorte.has(c)) porCorte.set(c, []);
    }
    const compra = M.F.nueva('compras', {
      documento: { prefijo, numero, canonico: documentoCanonico(prefijo, numero, ajustes['ventas.equivalenciasSerie']) },
      tipoDocumento, fecha: iso(o.t), clienteId: o.R ? o.R.e.id : null, ventaMostrador: !o.R, vendedor: az.elegir(VENDEDORES),
      lineas: o.lineas, subtotal, descuento, impuesto: Math.round((total * 19) / 119), total,
      bonoId: o.bono?.id ?? null, referenciaId: o.referenciaId ?? null, origen, sincronizacionId: null, corte,
    }, conocida);
    if (origen !== 'mostrador') /** @type {any[]} */ (porCorte.get(conocida)).push(compra);
    compra._conocida = conocida;
    if (o.R && tipoDocumento === 'factura') {
      const R = o.R;
      R.compras.push(compra);
      if (R.primeraCompra == null) R.primeraCompra = o.t;
      const f = iso(o.t);
      R.ultCat['*'] = f;
      for (const l of o.lineas) {
        const p = M.prod.get(l.productoId);
        R.ultCat[M.catPorId.get(p.categoriaId).nombre] = f;
      }
      if (o.bono) {
        o.bono.estado = 'canjeado';
        o.bono.canjeadoEn = f;
        o.bono.compraId = compra.id;
        o.bono.documentoCanje = compra.documento.canonico;
        M.F.tocar(o.bono, o.t);
      }
    } else if (o.R) o.R.compras.push(compra);
    return compra;
  }

  /** Probabilidad de nota crédito por pez muerto o producto defectuoso. @param {any} compra @param {any} R */
  function quizasNota(compra, R) {
    if (!az.bernoulli(0.016)) return;
    const l = az.elegir(compra.lineas);
    const t = ms(compra.fecha) + az.entero(1, 8) * DIA;
    if (t > M.AHORA) return;
    const cantidad = Math.max(1, Math.min(l.cantidad, az.entero(1, 2)));
    const tipo = az.bernoulli(0.2) ? 'devolucion' : 'nota-credito';
    M.en(momento(t), () => registrar({ R, t: momento(t), lineas: [{ ...l, cantidad, total: l.precio * cantidad }], tipoDocumento: tipo, referenciaId: compra.id }));
  }

  /** Lo que pasa cuando el sistema conoce una compra de kit. @param {any} compra @param {any} R @param {any[]} kits */
  function alConocerKit(compra, R, kits) {
    const t = compra._conocida;
    const beneficio = beneficioPorCompra(compra, M.prod, ajustes);
    for (const kit of kits) {
      const acuario = M.h.crearAcuario(R, { tipo: kit.familiaKit, litros: kit.litros, montadoEn: diaDe(ms(compra.fecha)), kitProductoId: kit.id, compraId: compra.id }, t);
      let benef = null;
      if (beneficio && kit.familiaKit === 'acuario') {
        benef = M.F.nueva('beneficios', { clienteId: R.e.id, acuarioId: acuario.id, compraId: compra.id, validoHasta: beneficio.validoHasta, estado: 'disponible' }, t);
        R.beneficios.push(benef);
      }
      let instalacion = null;
      if (kit.familiaKit === 'acuario' && kit.litros >= 100 && az.bernoulli(0.45)) {
        instalacion = M.h.reservar({ R, acuarios: [acuario], tipo: 'instalacion', desde: t + 20 * HORA, origen: 'equipo', en: t, diasMax: 10 });
      }
      const familia = kit.familiaKit === 'acuario' ? 'acompanamiento-acuario' : 'acompanamiento-pecera-bettera';
      const inicio = ms(inicioAcompanamiento(compra, instalacion, ajustes));
      M.h.inscribir({ clave: familia, R, compra, acuario, en: t, inicio });
      if (benef) M.h.inscribir({ clave: 'invitacion-incluido', R, compra, acuario, beneficio: benef, en: t, inicio: ms(compra.fecha) });
    }
  }

  /**
   * Compra de un cliente identificado.
   * @param {any} R @param {number} t @param {{kit?:'acuario'|'pecera'|'bettera', bono?:any, origen?:any, corteForzado?:number, extra?:any[]}} [op]
   */
  function compraCliente(R, t, op = {}) {
    const kits = [];
    let lineas;
    if (op.kit) {
      const kit = elegirKit(op.kit);
      kits.push(kit);
      lineas = lineasKit(kit, t);
    } else {
      lineas = lineasHabituales(R, R.perfil, t);
    }
    if (op.extra) lineas.push(...op.extra);
    let bono = op.bono ?? null;
    if (!bono) {
      const vigente = R.bonos.find((b) => b.estado === 'vigente' && ms(b.validoHasta) >= t && ms(b.emitidoEn) <= t);
      if (vigente && az.bernoulli(0.5)) bono = vigente;
    }
    const origen = op.origen ?? (op.kit && az.bernoulli(0.3) ? 'mostrador' : 'sincronizacion');
    const compra = registrar({ R, t, lineas, bono, origen, corteForzado: op.corteForzado });
    M.h.alComprar?.(R, compra, t);
    if (kits.length) M.en(compra._conocida, () => alConocerKit(compra, R, kits));
    quizasNota(compra, R);
    return compra;
  }

  /** Venta de mostrador («consumidor final»). @param {number} t */
  function compraMostrador(t) {
    const kit = az.bernoulli(0.02) ? elegirKit(az.elegir(['pecera', 'bettera'])) : null;
    const lineas = kit ? lineasKit(kit, t) : lineasHabituales(null, 'mostrador', t);
    return registrar({ R: null, t, lineas });
  }

  // ── Ritmo de compra de cada cliente ──────────────────────────────────────

  /** Programa la siguiente compra según el perfil. @param {any} R @param {number} desde @param {{forzar?:boolean, dias?:number}} [op] */
  function siguiente(R, desde, op = {}) {
    const p = /** @type {any} */ (PERFILES)[R.perfil] ?? PERFILES.ocasional;
    R.tok += 1;
    if (!op.forzar && az.bernoulli(p.churn)) { R.proxCompra = null; return; }
    let dias = op.dias ?? p.ciclo * Math.exp(az.normal(0, 0.28));
    if (!op.dias) dias /= Math.max(0.7, estacion(desde + dias * DIA));
    const t = momento(desde + Math.max(1, Math.round(dias)) * DIA);
    R.proxCompra = t;
    M.en(t, evCompra, { R, tok: R.tok });
  }

  /** @param {number} t @param {{R:any, tok:number}} d */
  function evCompra(t, d) {
    if (d.R.tok !== d.tok) return;
    compraCliente(d.R, t);
    siguiente(d.R, t);
  }

  /**
   * Estímulo de un mensaje entregado: adelanta (o revive) la próxima compra.
   * @param {any} R @param {number} t @param {number} p @param {{bono?:any, kit?:any}} [op]
   */
  function estimulo(R, t, p, op = {}) {
    if (!R || !az.bernoulli(p)) return false;
    if (R.proxCompra && R.proxCompra - t < 6 * DIA && !op.bono) return false;
    const fin = op.bono ? Math.min(ms(op.bono.validoHasta), t + 12 * DIA) : t + 10 * DIA;
    const cuando = momento(t + az.entero(0, Math.max(1, Math.floor((fin - t) / DIA) - 1)) * DIA + HORA);
    if (cuando > fin && op.bono) return false;
    R.tok += 1;
    const tok = R.tok;
    M.en(cuando, (/** @type {number} */ tt) => {
      if (R.tok !== tok) return;
      compraCliente(R, tt, { bono: op.bono && op.bono.estado === 'vigente' && ms(op.bono.validoHasta) >= tt ? op.bono : undefined, kit: op.kit });
      siguiente(R, tt, { forzar: R.perfil !== 'ocasional' });
    });
    return true;
  }

  return { estacion, pesoDia, momento, corteDe, compraCliente, compraMostrador, siguiente, estimulo, registrar, linea, cortesFallidos, porCorte, elegirKit };
}
