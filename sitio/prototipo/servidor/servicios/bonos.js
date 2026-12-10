// @ts-check
/**
 * Servicio compartido `bonos` (PV-13): emitir, canjear, deshacer un canje y conciliar el bono con la
 * factura sincronizada. Se usa dentro de la transacción `t` de quien llama (seguimientos de PV-12 en
 * su paso «bono», ofertas con bono, emisión manual y canje en mostrador).
 *
 *   const bono = servicios.bonos.emitir(t, { clienteId, motivo: 'cumpleanos'|'oferta'|'servicio', porcentaje,
 *                                            validoHasta? | dias?, origenId? });
 *   servicios.bonos.canjear(t, { bonoId, documento, compraId? });   // → Bono (REGLA si no está vigente)
 *   servicios.bonos.deshacerCanje(t, { bonoId });                    // → Bono vigente otra vez (o vencido)
 *   servicios.bonos.conciliar(t, compra);                            // → Bono|null (vincula la compra)
 *
 * Reglas del núcleo: `estadoBono`, `vigenciaPorDias` (`nucleo/bonos.js`) y `crearCodigoBono` (`nucleo/ids.js`).
 */
import { estadoBono, vigenciaPorDias } from '../../nucleo/bonos.js';
import { crearCodigoBono } from '../../nucleo/ids.js';
import { crearAzar } from '../../nucleo/azar.js';
import { compararInstantes } from '../../nucleo/tiempo.js';
import { ErrorAlmacen } from '../almacen.js';

/** @param {string} codigo @param {string} mensaje */
function errorPublico(codigo, mensaje) {
  const e = new ErrorAlmacen(codigo, mensaje);
  /** @type {any} */ (e).publico = true;
  return e;
}

/** Documento de venta normalizado para comparar: «fv 18 785» → «FV-18785». @param {any} texto */
export function normalizarFactura(texto) {
  const limpio = String(texto ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const m = limpio.match(/^([A-Z]*)(\d+)$/);
  if (!m) return limpio;
  return m[1] ? `${m[1]}-${Number(m[2])}` : String(Number(m[2]));
}

/** ¿La compra corresponde al documento escrito en caja? @param {any} compra @param {string|null|undefined} documento */
export function mismaFactura(compra, documento) {
  if (!compra || !documento) return false;
  const d = normalizarFactura(documento);
  const canonico = normalizarFactura(compra.documento?.canonico ?? '');
  return d === canonico || (!/[A-Z]/.test(d) && canonico.endsWith(`-${d}`));
}

/** @param {{ajuste?: (c:string) => any}} [deps] */
export default function crearBonos(deps = {}) {
  /**
   * Emite un bono con código único y emite `bono.emitido`.
   * @param {any} t @param {{clienteId:string, motivo:'cumpleanos'|'oferta'|'servicio', porcentaje:number, validoHasta?:string, dias?:number, origenId?:string|null}} d
   */
  function emitir(t, d) {
    if (!d?.clienteId || !t.obtener('clientes', d.clienteId)) throw errorPublico('VALIDACION', 'El cliente del bono no existe.');
    const porcentaje = Math.round(Number(d.porcentaje));
    if (!(porcentaje >= 1 && porcentaje <= 90)) throw errorPublico('VALIDACION', 'El descuento debe estar entre 1 % y 90 %.');
    if (!['cumpleanos', 'oferta', 'servicio'].includes(d.motivo)) throw errorPublico('VALIDACION', 'Motivo de bono no válido.');
    const validoHasta = d.validoHasta ?? vigenciaPorDias(t.ahora, Math.max(1, Math.round(Number(d.dias) || 14)));
    if (compararInstantes(validoHasta, t.ahora) <= 0) throw errorPublico('VALIDACION', 'La vigencia debe terminar después de hoy.');
    const azar = crearAzar(`bono|${d.clienteId}|${d.origenId ?? ''}|${t.ahora}|${t.contar('bonos', {})}`);
    let codigo = crearCodigoBono(azar);
    for (let i = 0; i < 20 && t.consultar('bonos', { indice: 'codigo', valor: codigo, limite: 1 }).length; i++) codigo = crearCodigoBono(azar);
    const bono = t.insertar('bonos', {
      codigo, clienteId: d.clienteId, motivo: d.motivo, origenId: d.origenId ?? null, porcentaje,
      emitidoEn: t.ahora, validoHasta, estado: 'vigente', canjeadoEn: null, compraId: null, documentoCanje: null,
    });
    t.emitir('bono.emitido', { bonoId: bono.id, clienteId: bono.clienteId, motivo: bono.motivo, validoHasta: bono.validoHasta });
    return bono;
  }

  /**
   * Marca el bono como usado con el documento de la venta. Si la factura ya llegó, queda vinculada.
   * @param {any} t @param {{bonoId:string, documento:string, compraId?:string|null, canjeadoPor?:string|null}} d
   */
  function canjear(t, d) {
    const bono = t.obtener('bonos', d?.bonoId);
    if (!bono) throw errorPublico('NO_ENCONTRADO', 'No encontramos ese bono.');
    const estado = estadoBono(bono, t.ahora);
    if (estado === 'canjeado') throw errorPublico('REGLA', `Este bono ya se usó${bono.documentoCanje ? ` en la factura ${bono.documentoCanje}` : ''}.`);
    if (estado === 'vencido') throw errorPublico('REGLA', 'Este bono ya venció.');
    if (estado === 'anulado') throw errorPublico('REGLA', 'Este bono fue anulado.');
    const documento = String(d.documento ?? '').trim().toUpperCase();
    if (!documento) throw errorPublico('VALIDACION', 'Escribe el número de la factura.');
    let compraId = d.compraId ?? null;
    if (!compraId) {
      const compra = t.consultar('compras', { indice: 'clienteId', valor: bono.clienteId }).find((c) => mismaFactura(c, documento));
      compraId = compra?.id ?? null;
    }
    const nuevo = t.actualizar('bonos', bono.id, { estado: 'canjeado', canjeadoEn: t.ahora, documentoCanje: documento, compraId, canjeadoPor: d.canjeadoPor ?? null });
    t.emitir('bono.canjeado', { bonoId: nuevo.id, clienteId: nuevo.clienteId, compraId, documento });
    return nuevo;
  }

  /**
   * Deshace un canje hecho por error: el bono vuelve a estar disponible (o vencido si ya pasó su fecha).
   * @param {any} t @param {{bonoId:string}} d
   */
  function deshacerCanje(t, d) {
    const bono = t.obtener('bonos', d?.bonoId);
    if (!bono) throw errorPublico('NO_ENCONTRADO', 'No encontramos ese bono.');
    if (bono.estado !== 'canjeado') throw errorPublico('REGLA', 'Este bono no está marcado como usado.');
    const base = { ...bono, estado: 'vigente' };
    const estado = estadoBono(base, t.ahora);
    const nuevo = t.actualizar('bonos', bono.id, { estado, canjeadoEn: null, documentoCanje: null, compraId: null, canjeDeshecho: { en: t.ahora, documento: bono.documentoCanje ?? null } });
    t.emitir('bono.canje-deshecho', { bonoId: nuevo.id, clienteId: nuevo.clienteId, estado });
    return nuevo;
  }

  /**
   * Concilia una compra sincronizada con su bono: la compra que trae `bonoId` canjea el bono si
   * seguía vigente; el canje de mostrador con el mismo documento queda vinculado a la factura.
   * @param {any} t @param {any} compra
   */
  function conciliar(t, compra) {
    if (!compra?.clienteId) return null;
    if (compra.bonoId) {
      const bono = t.obtener('bonos', compra.bonoId);
      if (bono && bono.estado !== 'canjeado' && bono.estado !== 'anulado') {
        const nuevo = t.actualizar('bonos', bono.id, { estado: 'canjeado', canjeadoEn: compra.fecha, compraId: compra.id, documentoCanje: compra.documento?.canonico ?? null });
        t.emitir('bono.canjeado', { bonoId: nuevo.id, clienteId: nuevo.clienteId, compraId: compra.id, documento: nuevo.documentoCanje });
        return nuevo;
      }
      if (bono && bono.estado === 'canjeado' && !bono.compraId) return t.actualizar('bonos', bono.id, { compraId: compra.id });
      return bono ?? null;
    }
    const pendiente = t.consultar('bonos', { indice: 'clienteId', valor: compra.clienteId })
      .find((b) => b.estado === 'canjeado' && !b.compraId && mismaFactura(compra, b.documentoCanje));
    return pendiente ? t.actualizar('bonos', pendiente.id, { compraId: compra.id }) : null;
  }

  /**
   * Marca como vencidos los bonos vigentes cuya fecha pasó y emite `bono.vencido` por cada uno.
   * @param {any} t
   */
  function vencer(t) {
    let n = 0;
    for (const b of t.consultar('bonos', { indice: 'estado', valor: 'vigente' })) {
      if (estadoBono(b, t.ahora) !== 'vencido') continue;
      t.actualizar('bonos', b.id, { estado: 'vencido' });
      t.emitir('bono.vencido', { bonoId: b.id, clienteId: b.clienteId });
      n += 1;
    }
    return n;
  }

  void deps;
  return { emitir, canjear, deshacerCanje, conciliar, vencer };
}
