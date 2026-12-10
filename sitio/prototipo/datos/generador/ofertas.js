// @ts-check
/**
 * Segmentación a una fecha (`nucleo/segmentos.js`) y campañas de ofertas: audiencia por segmento
 * con exclusiones explicadas (baja, sin autorización, tope mensual, sin canal), grupo de control,
 * bonos de oferta y reacciones. Las campañas programadas y por aprobar quedan sin envíos. Dueño: PV-03.
 */
import { atributosCliente, tercilesMonto, puntajeRFM, segmentoDe, etapaDe } from '../../nucleo/segmentos.js';
import { nivelConsentimiento, costoEstimado } from '../../nucleo/canal.js';
import { vigenciaPorDias } from '../../nucleo/bonos.js';
import { crearCodigoBono } from '../../nucleo/ids.js';
import { formatoFecha } from '../../nucleo/formato.js';
import { CAMPANAS } from '../catalogos/textos.js';
import { iso, ms, msDe, mesDe, MIN, SEG, HORA, DIA, aSegundos } from './util.js';

/** @param {import('./contexto.js').Contexto} M */
export function crearOfertas(M) {
  const az = M.az.ofe;
  const { ajustes } = M;
  const extraDe = (/** @type {any} */ R) => ({ productos: M.prod, categorias: M.catPorId, acuarios: R.acuarios });

  /**
   * Atributos, puntajes y segmento de toda la base a un instante.
   * @param {number} t @returns {Map<any, {atr:any, rfm:any, segmento:string|null, etapa:string}>}
   */
  function segmentar(t) {
    const ahora = iso(t);
    const filas = [];
    for (const R of M.clientesOrden) {
      if (ms(R.e.creadoEn) > t || R.e.fusionadoEn) continue;
      const atr = atributosCliente(R.e, R.compras, ahora, ajustes, extraDe(R));
      filas.push({ R, atr });
    }
    const terciles = tercilesMonto(filas.map((f) => f.atr.monto12m));
    const res = new Map();
    for (const { R, atr } of filas) {
      const rfm = puntajeRFM(atr, ajustes, terciles);
      const segmento = segmentoDe(atr, rfm, ajustes);
      const etapa = etapaDe(R.e, atr, { inscripcionesActivas: R.ins.map((/** @type {any} */ i) => (M.insRt.get(i.id)?.clave?.startsWith('acompanamiento') ? { ...i, esAcompanamiento: true } : i)) }, ajustes);
      res.set(R, { atr: { ...atr, segmento }, rfm, segmento, etapa });
    }
    return res;
  }

  /** Audiencia con exclusiones. @param {any[]} candidatos @param {number} t @param {number} controlPct */
  function audiencia(candidatos, t, controlPct) {
    const excluidos = { sinConsentimiento: 0, baja: 0, tope: 0, sinCanal: 0 };
    const destinatarios = [];
    const control = [];
    for (const R of candidatos) {
      const nivel = nivelConsentimiento(R.e, 'promociones');
      if (nivel === 'baja') { excluidos.baja += 1; continue; }
      if (nivel !== 'permitido') { excluidos.sinConsentimiento += 1; continue; }
      if (!R.contacto || R.contacto.sinWhatsapp || R.contacto.canal !== 'whatsapp') { excluidos.sinCanal += 1; continue; }
      if ((R.pubMes.get(mesDe(t)) ?? 0) >= ajustes['mensajeria.maxPublicidadPorMes']) { excluidos.tope += 1; continue; }
      if (controlPct && az.bernoulli(controlPct / 100)) control.push(R);
      else destinatarios.push(R);
    }
    return { total: candidatos.length, destinatarios, control, excluidos };
  }

  /** @param {any} c @param {Map<any, any>} seg */
  function candidatos(c, seg) {
    return [...seg].filter(([, s]) => (c.segmentos ? c.segmentos.includes(s.segmento) : s.atr.frecuenciaTotal > 0 && (s.atr.diasDesdeUltimaCompra < 240 || az.bernoulli(0.5)))).map(([R]) => R);
  }

  /** Lanza una campaña finalizada en su fecha. @param {any} c @param {number} t */
  function lanzar(c, t) {
    const seg = segmentar(t);
    const cand = candidatos(c, seg);
    const controlPct = c.control ?? ajustes['ofertas.grupoControlPct'];
    const aud = audiencia(cand, t, controlPct);
    const plantilla = M.plantillas.get(c.clave);
    const oferta = M.F.nueva('ofertas', {
      nombre: c.nombre, segmentoId: c.segmentos?.length === 1 ? M.segPorClave?.get(c.segmentos[0])?.id ?? null : null,
      regla: c.segmentos ? { campo: 'segmento', operador: 'en', valor: [...c.segmentos] } : null,
      plantillaId: plantilla.id, variables: {}, programadaPara: iso(t), estado: 'finalizada', creadaPor: M.u.coord.id, aprobadaPor: M.u.admin.id,
      grupoControlPct: controlPct, bonoPorcentaje: c.bono ?? null,
      audiencia: { total: aud.total, destinatarios: aud.destinatarios.length, control: aud.control.length, excluidos: aud.excluidos },
      controlIds: aud.control.map((/** @type {any} */ R) => R.e.id),
      costoEstimado: aud.destinatarios.length * costoEstimado('marketing', ajustes),
      metricas: { enviados: 0, entregados: 0, leidos: 0, respondidos: 0, bajas: 0, compradores: 0, ventasAsociadas: 0 },
    }, t - 3 * DIA);
    oferta._destinatarios = aud.destinatarios;
    oferta._control = aud.control;
    oferta._clave = c.clave;
    let k = 0;
    for (const R of aud.destinatarios) {
      const en = aSegundos(t + k * 2 * SEG);
      k += 1;
      let bono = null;
      /** @type {Record<string, string>} */
      const variables = { nombre: R.pila };
      if (c.bono) {
        bono = M.F.nueva('bonos', { codigo: crearCodigoBono(M.az.tok), clienteId: R.e.id, motivo: 'oferta', origenId: oferta.id, porcentaje: c.bono, emitidoEn: iso(en), validoHasta: vigenciaPorDias(iso(en), c.vigencia ?? 14), estado: 'vigente', canjeadoEn: null, compraId: null, documentoCanje: null }, en);
        R.bonos.push(bono);
        Object.assign(variables, { porcentaje: `${c.bono} %`, codigo: bono.codigo, vence: formatoFecha(bono.validoHasta, 'larga') });
      }
      const r = M.msj.enviar({ R, plantilla: c.clave, variables, proposito: 'promociones', origen: 'oferta', origenId: oferta.id, claveEvento: `oferta:${oferta.id}:${R.e.id}`, en });
      if (!r.mensaje) { if (bono) { bono.estado = 'anulado'; M.F.tocar(bono, en); } continue; }
      if (!r.entregadoMs) continue;
      reaccionar(R, r, bono, c, oferta);
    }
    // Las compras del grupo de control siguen su ritmo normal: sirven de comparación.
    M.F.tocar(oferta, t + Math.max(1, k) * 2 * SEG);
  }

  /** @param {any} R @param {any} r @param {any} bono @param {any} c @param {any} oferta */
  function reaccionar(R, r, bono, c, oferta) {
    const base = r.leidoMs ?? r.entregadoMs;
    M.ventas.estimulo(R, base, bono ? 0.09 : 0.05, bono ? { bono } : {});
    if (!r.leidoMs) return;
    const u = az.siguiente();
    const cuando = aSegundos(r.leidoMs + Math.round(Math.exp(az.normal(Math.log(20 * MIN), 1.1)) / SEG) * SEG);
    if (cuando > M.AHORA) return;
    if (u < 0.007) {
      M.en(cuando, () => {
        const { cr } = M.msj.entrante({ R, contacto: R.contacto, en: cuando, texto: 'No recibir promociones', tipo: 'respuesta-boton' });
        M.h.baja(R, cuando, 'promociones', `Tocó «No recibir promociones» en la oferta «${c.nombre}»`);
        M.h.atenderSimple(cr, cuando, null);
      });
    } else if (u < 0.05) {
      M.en(cuando, () => {
        const boton = c.bono ? 'Lo quiero' : 'Me interesa';
        const { cr } = M.msj.entrante({ R, contacto: R.contacto, en: cuando, texto: boton, tipo: 'respuesta-boton' });
        M.h.atenderSimple(cr, cuando, 'compra');
        M.ventas.estimulo(R, cuando, 0.5, bono && bono.estado === 'vigente' ? { bono } : {});
      });
    }
  }

  /** Métricas de las campañas con los mensajes y compras simulados. */
  function metricas() {
    const atribucion = ajustes['ventas.atribucionDias'];
    const mensajes = M.F.lista('mensajes');
    const porOferta = new Map();
    for (const m of mensajes) if (m.origen === 'oferta' && m.origenId) (porOferta.get(m.origenId) ?? porOferta.set(m.origenId, []).get(m.origenId)).push(m);
    const entrantes = new Map();
    for (const m of mensajes) if (m.direccion === 'entrante' && m.tipo === 'respuesta-boton' && /Me interesa|Lo quiero|No recibir promociones/.test(m.cuerpo)) (entrantes.get(m.clienteId) ?? entrantes.set(m.clienteId, []).get(m.clienteId)).push(m);
    for (const o of M.F.lista('ofertas')) {
      if (o.estado !== 'finalizada') continue;
      const lista = porOferta.get(o.id) ?? [];
      const mt = o.metricas;
      let compradores = 0;
      let ventas = 0;
      for (const m of lista) {
        if (m.enviadoEn) mt.enviados += 1;
        if (m.entregadoEn) mt.entregados += 1;
        if (m.leidoEn) mt.leidos += 1;
        const resp = (entrantes.get(m.clienteId) ?? []).filter((x) => m.leidoEn && x.creadoEn >= m.leidoEn && ms(x.creadoEn) - ms(m.leidoEn) < 3 * DIA);
        if (resp.length) mt.respondidos += 1;
        if (resp.some((x) => /No recibir/.test(x.cuerpo))) mt.bajas += 1;
        if (!m.entregadoEn) continue;
        const R = M.cli.get(m.clienteId);
        const desde = ms(m.entregadoEn);
        const hasta = desde + atribucion * DIA;
        const suyas = R.compras.filter((/** @type {any} */ c) => c.tipoDocumento === 'factura' && ms(c.fecha) >= desde && ms(c.fecha) <= hasta);
        if (suyas.length) { compradores += 1; ventas += suyas.reduce((/** @type {number} */ s, /** @type {any} */ c) => s + c.total, 0); }
      }
      mt.compradores = compradores;
      mt.ventasAsociadas = ventas;
      const fin = ms(o.programadaPara) + atribucion * DIA;
      M.F.tocar(o, Math.min(M.AHORA, fin));
    }
  }

  /** Campañas programadas y por aprobar: audiencia calculada «hoy», sin envíos. */
  function pendientes() {
    const t = M.AHORA - 2 * HORA;
    const seg = segmentar(t);
    const res = [];
    for (const c of CAMPANAS) {
      if (c.estado === 'finalizada') continue;
      const cand = candidatos(c, seg);
      const aud = audiencia(cand, ms(`${c.fecha ?? '2027-01-04'}T10:00:00-05:00`), c.control ?? 0);
      const plantilla = M.plantillas.get(c.clave);
      const programadaPara = c.fecha ? iso(msDe(c.fecha, c.hora)) : null;
      const o = M.F.nueva('ofertas', {
        nombre: c.nombre, segmentoId: null, regla: { campo: 'segmento', operador: 'en', valor: [...(c.segmentos ?? [])] },
        plantillaId: plantilla.id, variables: {}, programadaPara, estado: c.estado, creadaPor: M.u.coord.id, aprobadaPor: c.estado === 'programada' ? M.u.admin.id : null,
        grupoControlPct: c.control ?? 0, bonoPorcentaje: c.bono ?? null,
        audiencia: { total: aud.total, destinatarios: aud.destinatarios.length, control: aud.control.length, excluidos: aud.excluidos },
        costoEstimado: aud.destinatarios.length * costoEstimado('marketing', ajustes),
        metricas: { enviados: 0, entregados: 0, leidos: 0, respondidos: 0, bajas: 0, compradores: 0, ventasAsociadas: 0 },
      }, c.estado === 'programada' ? t - az.entero(1, 4) * DIA : t - 5 * HORA);
      o._clave = c.clave;
      res.push(o);
    }
    return { segmentacion: seg, ofertas: res };
  }

  /** Programa las campañas finalizadas. */
  function programar() {
    for (const c of CAMPANAS) {
      if (c.estado !== 'finalizada' || !c.fecha) continue;
      const t = msDe(c.fecha, c.hora);
      if (t < M.INICIO || t > M.AHORA) continue;
      M.en(t, () => lanzar(c, t));
    }
  }

  return { segmentar, audiencia, programar, metricas, pendientes };
}
