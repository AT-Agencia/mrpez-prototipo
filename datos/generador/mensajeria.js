// @ts-check
/**
 * Mensajería simulada sobre `nucleo/canal.js`: cada envío pasa por `decidirEnvio` con los conteos
 * reales del cliente (automáticos del día y publicidad del mes), la ventana de 24 horas de su
 * conversación, sus autorizaciones y el horario legal. Lo retenido sale en el siguiente momento
 * permitido; lo bloqueado no se crea. Estados enviado → entregado → leído con tiempos simulados.
 * Dueño: PV-03.
 */
import { decidirEnvio, costoEstimado, ventanaHasta } from '../../nucleo/canal.js';
import { rellenarVariables } from '../../nucleo/texto.js';
import { clasificarIntencion } from '../../nucleo/asistente.js';
import { crearToken } from '../../nucleo/ids.js';
import { iso, diaDe, mesDe, ms, MIN, HORA, DIA, SEG, aSegundos, minutoDelDia, diaSemanaNum, medianoche } from './util.js';

/** @param {import('./contexto.js').Contexto} M */
export function crearMensajeria(M) {
  const az = M.az.msg;
  const { ajustes } = M;
  let entrantes = 0;

  /** @param {any} contacto @param {number} en @param {any} [R] */
  function conv(contacto, en, R) {
    let cr = M.convPorContacto.get(contacto.id);
    if (!cr) {
      const e = M.F.nueva('conversaciones', {
        clienteId: contacto.clienteId ?? null, contactoId: contacto.id, canal: contacto.canal, estado: 'cerrada', asignadaA: null,
        ventanaHasta: null, intencion: null, resumen: null, etiquetas: [], ultimoMensajeEn: iso(en), noLeidos: 0,
      }, en);
      cr = { e, contacto, R: R ?? (contacto.clienteId ? M.cli.get(contacto.clienteId) : null), ventanaMs: 0, pendientes: /** @type {any[]} */ ([]), entrantes: /** @type {any[]} */ ([]), ultimoMs: en };
      M.convPorContacto.set(contacto.id, cr);
    }
    return cr;
  }

  /** @param {any} cr @param {number} en */
  function tocarConv(cr, en) {
    if (en > cr.ultimoMs) { cr.ultimoMs = en; cr.e.ultimoMensajeEn = iso(en); }
    M.F.tocar(cr.e, en);
  }

  /** Persona de atención según el turno. @param {number} t */
  function agente(t) {
    return minutoDelDia(t) < 13 * 60 + 30 ? M.u.atencionM.id : M.u.atencionT.id;
  }

  /** Próximo momento en que el equipo atiende (lunes a sábado 8:00–19:00; domingo y festivo 9:00–13:00). @param {number} t */
  function atencion(t) {
    for (let i = 0; i < 10; i += 1) {
      const dia = medianoche(t) + i * DIA;
      const corto = M.noHabil(dia + 12 * HORA);
      const ini = dia + (corto ? 9 : 8) * HORA;
      const fin = dia + (corto ? 13 : 19) * HORA;
      if (i === 0 && t >= fin) continue;
      return Math.max(t, ini);
    }
    return t;
  }

  /** @param {any} R @param {number} t */
  const autoDia = (R, t) => R?.autoDia.get(diaDe(t)) ?? 0;
  /** @param {any} R @param {number} t */
  const pubMes = (R, t) => R?.pubMes.get(mesDe(t)) ?? 0;

  /**
   * Estados de entrega simulados desde el instante de envío.
   * @param {number} t @param {'marketing'|'utilidad'|'servicio'|null} cat @param {any} contacto
   */
  function entrega(t, cat, contacto) {
    const degradada = t >= M.semanaDegradada.desde && t < M.semanaDegradada.hasta;
    const r = az.siguiente();
    const pDef = degradada ? 0.05 : 0.008;
    const pTrans = degradada ? 0.12 : 0.02;
    let enviado = aSegundos(t + az.entero(1, 3) * SEG);
    let intentos = 1;
    if (contacto._sinWa === true && contacto.canal === 'whatsapp') {
      return { estado: 'fallido-definitivo', codigoError: 'numero-sin-whatsapp', enviado, entregado: null, leido: null, intentos: 1 };
    }
    if (degradada && az.bernoulli(0.08)) {
      return { estado: 'fallido', codigoError: 'proveedor-no-disponible', enviado: aSegundos(t + 36 * MIN + az.entero(1, 9) * SEG), entregado: null, leido: null, intentos: 3 };
    }
    if (r < pDef && cat === 'marketing') {
      return { estado: 'fallido-definitivo', codigoError: 'limite-publicidad-usuario', enviado, entregado: null, leido: null, intentos: 2 };
    }
    if (r < pDef + pTrans) { intentos = az.entero(2, 3); enviado = aSegundos(t + (intentos === 2 ? 1 : 6) * MIN + az.entero(1, 9) * SEG); }
    let entregado = null;
    let leido = null;
    if (az.bernoulli(degradada ? 0.86 : 0.965)) {
      entregado = enviado + (az.bernoulli(0.08) ? az.entero(10, 360) * MIN : az.entero(2, 20) * SEG);
      if (az.bernoulli(cat === 'marketing' ? 0.62 : 0.76)) leido = entregado + Math.round(Math.min(8 * HORA, Math.exp(az.normal(Math.log(25 * MIN), 1.3))) / SEG) * SEG;
    }
    if (entregado && entregado > M.AHORA) { entregado = null; leido = null; }
    if (leido && leido > M.AHORA) leido = null;
    const estado = leido ? 'leido' : entregado ? 'entregado' : 'enviado';
    return { estado, codigoError: null, enviado, entregado, leido, intentos };
  }

  /**
   * Envío con las reglas del canal. Devuelve el mensaje creado o el motivo del bloqueo.
   * @param {{R:any, contacto?:any, plantilla?:string|null, texto?:string|null, variables?:Record<string,string>, proposito:'servicio'|'promociones',
   *   origen:string, origenId?:string|null, claveEvento:string, en:number, esAutomatico?:boolean, avisoEnCurso?:boolean, autorId?:string|null}} o
   * @returns {{mensaje:any|null, motivo?:string, codigo?:string, enviadoMs?:number, entregadoMs?:number|null, leidoMs?:number|null}}
   */
  function enviar(o) {
    const R = o.R;
    const contacto = o.contacto ?? R?.contacto ?? null;
    const plantilla = o.plantilla ? M.plantillas.get(o.plantilla) : null;
    const esAutomatico = o.esAutomatico ?? true;
    const avisoEnCurso = o.avisoEnCurso ?? false;
    let t = o.en;
    let motivoRetencion = null;
    /** @type {any} */
    let dec = null;
    for (let i = 0; i < 10; i += 1) {
      const cr = contacto ? M.convPorContacto.get(contacto.id) : null;
      const ventanaAbierta = !!cr && cr.ventanaMs > t;
      dec = decidirEnvio({
        cliente: R?.e ?? null, contacto, proposito: o.proposito, plantilla, texto: o.texto ?? null, ventanaAbierta, ahora: iso(t), ajustes,
        festivos: M.festivos, enviadosHoyAuto: autoDia(R, t), publicidadMes: pubMes(R, t), esAutomatico, avisoEnCurso,
      });
      if (dec.resultado !== 'retener') break;
      motivoRetencion = dec.motivo;
      if (!dec.retenerHasta) break;
      t = ms(dec.retenerHasta);
    }
    if (dec.resultado === 'bloquear') return { mensaje: null, motivo: dec.motivo, codigo: dec.codigo };
    const cr = conv(contacto, Math.min(o.en, t), R);
    const variables = o.variables ?? {};
    const cuerpo = plantilla ? rellenarVariables(plantilla.cuerpo, variables).texto : String(o.texto);
    const base = {
      conversacionId: cr.e.id, clienteId: R?.e.id ?? null, contactoId: contacto.id, canal: contacto.canal, direccion: 'saliente',
      tipo: plantilla ? 'plantilla' : 'texto', plantillaId: plantilla?.id ?? null, variables: plantilla ? variables : undefined, cuerpo,
      botones: plantilla?.botones?.length ? plantilla.botones.map((/** @type {any} */ b) => (b.valor ? { ...b, valor: rellenarVariables(b.valor, variables).texto } : { ...b })) : undefined,
      categoriaCobro: dec.categoriaCobro, costoEstimado: costoEstimado(dec.categoriaCobro, ajustes),
      origen: o.origen, origenId: o.origenId ?? null, autorId: o.autorId ?? null, claveEvento: o.claveEvento,
    };
    if (base.variables === undefined) delete base.variables;
    if (base.botones === undefined) delete base.botones;
    // Retenido sin fecha (plantilla en revisión o pausada) o programado para después de «hoy».
    if (dec.resultado === 'retener' || t > M.AHORA) {
      const m = M.F.nueva('mensajes', {
        ...base, estado: dec.resultado === 'retener' ? 'retenido' : 'programado', motivoRetencion, codigoError: null, intentos: 0,
        programadoPara: dec.resultado === 'retener' ? null : iso(t), enviadoEn: null, entregadoEn: null, leidoEn: null, referenciaExterna: null,
      }, Math.min(o.en, M.AHORA));
      if (dec.resultado !== 'retener') contar(R, t, dec, esAutomatico, avisoEnCurso);
      return { mensaje: m };
    }
    contar(R, t, dec, esAutomatico, avisoEnCurso);
    const s = entrega(t, dec.categoriaCobro, contacto);
    const m = M.F.nueva('mensajes', {
      ...base, estado: s.estado, motivoRetencion: t !== o.en ? motivoRetencion : null, codigoError: s.codigoError, intentos: s.intentos,
      programadoPara: t !== o.en ? iso(t) : null, enviadoEn: iso(s.enviado), entregadoEn: s.entregado ? iso(s.entregado) : null, leidoEn: s.leido ? iso(s.leido) : null,
      referenciaExterna: `wamid.${crearToken(M.az.tok, 16)}`,
    }, o.en);
    const ultimo = s.leido ?? s.entregado ?? s.enviado;
    if (ultimo !== o.en) M.F.tocar(m, ultimo);
    if (s.estado !== 'enviado') M.F.tocar(m, ultimo);
    tocarConv(cr, s.enviado);
    if (s.codigoError === 'numero-sin-whatsapp' && !contacto.sinWhatsapp) {
      contacto.sinWhatsapp = true;
      contacto.verificado = false;
      M.F.tocar(contacto, s.enviado);
      M.h.sinWhatsapp?.(R, contacto, s.enviado);
    }
    return { mensaje: m, enviadoMs: s.enviado, entregadoMs: s.entregado, leidoMs: s.leido };
  }

  /** @param {any} R @param {number} t @param {any} dec @param {boolean} esAutomatico @param {boolean} avisoEnCurso */
  function contar(R, t, dec, esAutomatico, avisoEnCurso) {
    if (!R) return;
    if (esAutomatico && !avisoEnCurso) R.autoDia.set(diaDe(t), autoDia(R, t) + 1);
    if (dec.esPublicidad) R.pubMes.set(mesDe(t), pubMes(R, t) + 1);
  }

  /**
   * Mensaje que escribe el cliente (o un contacto sin ficha). Abre la ventana de 24 horas.
   * @param {{R:any, contacto:any, en:number, texto:string, tipo?:'texto'|'respuesta-boton'}} o
   */
  function entrante(o) {
    const cr = conv(o.contacto, o.en, o.R);
    const t = aSegundos(o.en);
    cr.ventanaMs = ms(ventanaHasta(iso(t), ajustes));
    cr.e.ventanaHasta = iso(cr.ventanaMs);
    const m = M.F.nueva('mensajes', {
      conversacionId: cr.e.id, clienteId: o.contacto.clienteId ?? null, contactoId: o.contacto.id, canal: o.contacto.canal, direccion: 'entrante',
      tipo: o.tipo ?? 'texto', cuerpo: o.texto, estado: 'recibido', motivoRetencion: null, codigoError: null, intentos: 0, categoriaCobro: null, costoEstimado: 0,
      origen: 'cliente', origenId: null, autorId: null, claveEvento: `entrante:${o.contacto.id}:${++entrantes}`, programadoPara: null,
      enviadoEn: null, entregadoEn: null, leidoEn: null, referenciaExterna: o.contacto.canal === 'whatsapp' ? `wamid.${crearToken(M.az.tok, 16)}` : `${o.contacto.canal}.${crearToken(M.az.tok, 12)}`,
    }, t);
    cr.pendientes.push(m);
    cr.entrantes.push(m);
    if (cr.entrantes.length > 6) cr.entrantes.shift();
    cr.e.estado = 'abierta';
    const intencion = clasificarIntencion(o.texto).intencion;
    if (intencion !== 'otro' || !cr.e.intencion) cr.e.intencion = intencion;
    tocarConv(cr, t);
    return { mensaje: m, cr };
  }

  /**
   * Respuesta de una persona del equipo. Fuera de la ventana usa la plantilla «Retomar una conversación».
   * @param {any} cr @param {number} en @param {string} texto @param {{autorId?:string, origen?:string, cerrar?:boolean}} [op]
   */
  function responder(cr, en, texto, op = {}) {
    const autorId = op.autorId ?? agente(en);
    const t = aSegundos(en);
    const nombre = cr.R?.pila ?? cr.contacto.nombreVisible ?? '';
    const cuerpo = texto.replace(' {nombre}', nombre ? ` ${nombre}` : '').replace('{nombre}', nombre);
    let r = enviar({ R: cr.R, contacto: cr.contacto, texto: cuerpo, proposito: 'servicio', origen: op.origen ?? 'manual', claveEvento: `respuesta:${cr.e.id}:${t}`, en: t, esAutomatico: false, autorId });
    if (!r.mensaje && r.codigo === 'fuera-de-ventana' && cr.contacto.canal === 'whatsapp') {
      r = enviar({ R: cr.R, contacto: cr.contacto, plantilla: 'retomar-conversacion', variables: { nombre: nombre || 'hola' }, proposito: 'servicio', origen: 'manual', claveEvento: `retomar:${cr.e.id}:${t}`, en: t, esAutomatico: false, autorId });
    }
    if (r.mensaje) {
      cr.pendientes = [];
      cr.e.asignadaA = autorId;
      cr.e.estado = op.cerrar ? 'cerrada' : 'pendiente';
      M.F.tocar(cr.e, t);
    }
    return r;
  }

  /** @param {any} cr @param {number} en */
  function cerrar(cr, en) {
    cr.e.estado = 'cerrada';
    cr.pendientes = [];
    M.F.tocar(cr.e, en);
  }

  return { conv, enviar, entrante, responder, cerrar, agente, atencion };
}
