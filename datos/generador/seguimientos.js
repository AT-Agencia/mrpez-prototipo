// @ts-check
/**
 * Inscripciones y pasos de los seguimientos con el motor de `nucleo/seguimientos.js`
 * (`debeInscribir`, `siguienteAccion`): acompañamientos de kit, invitaciones al mantenimiento
 * incluido y a repetir, y cumpleaños con bono. Cada acción deja su paso ejecutado. Dueño: PV-03.
 */
import { debeInscribir, siguienteAccion } from '../../nucleo/seguimientos.js';
import { fechaCumpleanos, envioCumpleanos, vigenciaBono } from '../../nucleo/bonos.js';
import { estadoBeneficio } from '../../nucleo/agenda.js';
import { crearCodigoBono, crearToken } from '../../nucleo/ids.js';
import { formatoFecha } from '../../nucleo/formato.js';
import { DUDAS_SEGUIMIENTO, RESPUESTAS_DUDA, AGRADECIMIENTOS_EQUIPO } from '../catalogos/textos.js';
import { iso, ms, MIN, HORA, DIA, aSegundos } from './util.js';

/** Probabilidad de que el cliente responda según la plantilla. */
const RESPUESTA = {
  'bienvenida-pecera': 0.14, 'bienvenida-acuario': 0.16, 'cuidado-pecera-1': 0.2, 'cuidado-pecera-2': 0.12, 'cuidado-pecera-3': 0.18,
  'cuidado-acuario-1': 0.2, 'cuidado-acuario-2': 0.12, 'cuidado-acuario-3': 0.18, 'cuidado-acuario-mes-1': 0.1,
  'oferta-mensual': 0.06, 'aniversario-acuario': 0.08, cumpleanos: 0.22,
};

/** @param {import('./contexto.js').Contexto} M */
export function crearSeguimientos(M) {
  const az = M.az.seg;
  const { ajustes } = M;

  /**
   * @param {{clave:string, R:any, compra?:any, acuario?:any, beneficio?:any, en:number, inicio:number, cumple?:{fecha:string}}} o
   */
  function inscribir(o) {
    const seg = M.seg.get(o.clave);
    const activas = o.R.ins.filter((/** @type {any} */ i) => ['activa', 'pausada'].includes(i.estado));
    const d = debeInscribir({ seguimiento: seg, cliente: o.R.e, compra: o.compra, inscripcionesActivas: activas, ahora: iso(o.en), ajustes, productos: M.prod, beneficio: o.beneficio, acuarioId: o.acuario?.id ?? null });
    if (!d.inscribir) {
      M.h.noInscrito?.(o, d);
      return null;
    }
    const ins = M.F.nueva('inscripciones', {
      seguimientoId: seg.id, seguimientoVersion: seg.versionPublicada, clienteId: o.R.e.id, acuarioId: o.acuario?.id ?? null, compraId: o.compra?.id ?? null,
      estado: 'activa', pasoActual: 0, proximoPasoEn: iso(Math.max(o.inicio, o.en)), iniciadaEn: iso(o.inicio), pausadaPor: null, salidaMotivo: null, historica: false,
    }, o.en);
    const rt = { ins, seg, R: o.R, clave: o.clave, respondio: false, reservo: false, bono: null, beneficio: o.beneficio ?? null, acuario: o.acuario ?? null, compra: o.compra ?? null, enlace: null, cumple: o.cumple ?? null, ultimoEvento: 0 };
    o.R.ins.push(ins);
    M.insRt.set(ins.id, rt);
    programar(rt, Math.max(o.inicio, o.en));
    return rt;
  }

  /** @param {any} rt @param {number} t */
  function programar(rt, t) {
    rt.ins.proximoPasoEn = iso(t);
    rt.ultimoEvento = t;
    M.en(t, paso, { rt, t });
  }

  /** @param {any} rt @param {number} t */
  function contexto(rt, t) {
    const b = rt.beneficio;
    return {
      ahora: iso(t), ajustes, cliente: rt.R.e, respondio: rt.respondio, reservo: rt.reservo,
      bonoCanjeado: rt.bono?.estado === 'canjeado', beneficioDisponible: !!b && estadoBeneficio(b, iso(t)) === 'disponible',
      categoriasCompradas: rt.R.ultCat, bonoValidoHasta: rt.bono?.validoHasta ?? null,
    };
  }

  /** @param {any} rt @param {any} paso @param {number} t @param {string} resultado @param {string|null} [motivo] @param {string|null} [mensajeId] */
  function registrarPaso(rt, paso, t, resultado, motivo = null, mensajeId = null) {
    M.F.nueva('pasosEjecutados', { inscripcionId: rt.ins.id, pasoId: paso.id, programadoPara: iso(Math.min(t, rt.ultimoEvento || t)), ejecutadoEn: iso(t), resultado, motivo, mensajeId }, t);
  }

  /** @param {number} t @param {{rt:any, t:number}} d */
  function paso(t, d) {
    const rt = d.rt;
    if (rt.ultimoEvento !== d.t) return; // reprogramada
    if (rt.ins.estado !== 'activa') return;
    for (let guarda = 0; guarda < 80; guarda += 1) {
      const acc = siguienteAccion({ inscripcion: rt.ins, seguimiento: rt.seg, contexto: contexto(rt, t) });
      const ins = rt.ins;
      if (acc.accion === 'esperar') {
        if (acc.proximoEn) { ins.pasoActual = acc.siguienteIndice ?? ins.pasoActual; programar(rt, ms(acc.proximoEn)); M.F.tocar(ins, t); }
        return;
      }
      if (acc.accion === 'terminar') { terminar(rt, t, /** @type {any} */ (acc.estadoFinal ?? 'completada'), acc.motivo ?? null, acc.paso); return; }
      const p = /** @type {any} */ (acc.paso);
      if (acc.accion === 'omitir') registrarPaso(rt, p, t, 'omitido', acc.motivo ?? null);
      else if (acc.accion === 'enviar') ejecutarEnvio(rt, p, t, acc.proposito ?? 'servicio');
      else if (acc.accion === 'tarea') {
        const tarea = M.h.tarea({ tipo: p.config.tipo ?? 'general', titulo: p.config.titulo ?? p.titulo, clienteId: rt.R.e.id, rolDestino: p.config.rolDestino ?? 'atencion', referencia: { coleccion: 'inscripciones', id: ins.id }, en: t, prioridad: p.config.tipo === 'llamar' ? 'media' : 'baja', rt });
        registrarPaso(rt, p, t, 'tarea-creada', tarea?.titulo ?? null);
      } else if (acc.accion === 'bono') {
        emitirBonoCumple(rt, p, t);
        registrarPaso(rt, p, t, 'bono-emitido');
      }
      ins.pasoActual = acc.siguienteIndice ?? ins.pasoActual + 1;
      M.F.tocar(ins, t);
    }
  }

  /** @param {any} rt @param {number} t @param {string} estado @param {string|null} motivo @param {any} [p] */
  function terminar(rt, t, estado, motivo, p) {
    const ins = rt.ins;
    if (p && p.tipo === 'condicion') registrarPaso(rt, p, t, estado === 'interrumpida' ? 'condicion-no-cumplida' : 'condicion-cumplida', motivo);
    ins.estado = estado;
    ins.salidaMotivo = motivo;
    ins.proximoPasoEn = null;
    ins.pausadaPor = null;
    rt.ultimoEvento = -1;
    M.F.tocar(ins, t);
    rt.R.ins = rt.R.ins.filter((/** @type {any} */ i) => i !== ins);
  }

  /** @param {any} rt @param {any} p @param {number} t */
  function emitirBonoCumple(rt, p, t) {
    const anio = Number(iso(t).slice(0, 4));
    const fc = rt.cumple?.fecha ?? fechaCumpleanos(rt.R.e.cumpleanos, anio, ajustes);
    const bono = M.F.nueva('bonos', {
      codigo: crearCodigoBono(M.az.tok), clienteId: rt.R.e.id, motivo: 'cumpleanos', origenId: rt.ins.id, porcentaje: p.config.porcentaje ?? 15,
      emitidoEn: iso(t), validoHasta: vigenciaBono(fc, ajustes), estado: 'vigente', canjeadoEn: null, compraId: null, documentoCanje: null,
    }, t);
    rt.bono = bono;
    rt.R.bonos.push(bono);
  }

  /** Variables de la plantilla según el paso. @param {any} rt @param {any} p @param {number} t */
  function variables(rt, p, t) {
    const R = rt.R;
    /** @type {Record<string, string>} */
    const v = { nombre: R.pila };
    const clave = p.config.plantillaClave;
    if (p.config.variables) Object.assign(v, p.config.variables);
    if (clave === 'bienvenida-pecera' && rt.compra) v.producto = M.prod.get(rt.compra.lineas[0].productoId).nombre.replace(/^Kit /, '').toLowerCase();
    if (clave === 'cumpleanos' && rt.bono) {
      Object.assign(v, { porcentaje: `${rt.bono.porcentaje} %`, codigo: rt.bono.codigo, vence: formatoFecha(rt.bono.validoHasta, 'larga') });
      // Página personal del bono: vale 30 días más que el bono para poder decir que venció.
      // Flujo de azar propio: los tokens de bono no mueven los del resto de enlaces.
      M.azTokBono ??= M.az.tok.derivar('bono');
      rt.enlaceBono ??= M.srv.enlace('bono', rt.R, rt.bono.id, t, ms(rt.bono.validoHasta) + 30 * DIA, crearToken(M.azTokBono, 12));
      v.enlace = `/#/p/bono/${rt.enlaceBono.token}`;
    }
    if (clave?.startsWith('invitacion-')) {
      const enlace = M.h.enlaceReserva(rt, t);
      v.enlace = `/#/p/reserva/${enlace.token}`;
      v.acuario = rt.acuario?.nombre?.toLowerCase() ?? 'tu acuario';
      if (rt.beneficio) v.vence = formatoFecha(rt.beneficio.validoHasta, 'larga');
    }
    if (clave === 'aniversario-acuario' || clave === 'bienvenida-pecera' || clave === 'bienvenida-acuario') v.enlace ??= clave === 'aniversario-acuario' ? `/#/p/reserva/${M.h.enlaceReserva(rt, t).token}` : '/#/guia';
    return v;
  }

  /** @param {any} rt @param {any} p @param {number} t @param {'servicio'|'promociones'} proposito */
  function ejecutarEnvio(rt, p, t, proposito) {
    const clave = p.config.plantillaClave;
    const r = M.msj.enviar({ R: rt.R, plantilla: clave, variables: variables(rt, p, t), proposito, origen: 'seguimiento', origenId: rt.ins.id, claveEvento: `seguimiento:${rt.ins.id}:${p.id}`, en: t });
    if (!r.mensaje) { registrarPaso(rt, p, t, 'omitido', r.motivo ?? null); return; }
    const m = r.mensaje;
    const res = m.estado === 'retenido' ? 'retenido' : m.estado.startsWith('fallido') ? 'fallido' : m.estado === 'programado' ? 'pendiente' : 'enviado';
    registrarPaso(rt, p, t, res, m.motivoRetencion ?? (m.codigoError ? 'El mensaje no se pudo entregar.' : null), m.id);
    if (!r.entregadoMs) return;
    reaccion(rt, clave, r, t);
  }

  /** Reacciones del cliente a un mensaje entregado. @param {any} rt @param {string} clave @param {any} r @param {number} t */
  function reaccion(rt, clave, r, t) {
    const R = rt.R;
    const base = r.leidoMs ?? r.entregadoMs;
    if (clave.startsWith('invitacion-')) { M.h.reaccionInvitacion(rt, clave, r); return; }
    if (clave === 'oferta-mensual') M.ventas.estimulo(R, base, 0.09);
    if (clave === 'aniversario-acuario' && az.bernoulli(0.25)) M.h.reaccionInvitacion(rt, 'invitacion-repetir', r);
    if (clave === 'cumpleanos' && rt.bono) M.ventas.estimulo(R, base, 0.24, { bono: rt.bono });
    const p = /** @type {any} */ (RESPUESTA)[clave] ?? 0.05;
    if (!r.leidoMs || !az.bernoulli(p)) return;
    const plantilla = M.plantillas.get(clave);
    const botones = (plantilla.botones || []).filter((/** @type {any} */ b) => b.tipo === 'respuesta');
    const cuando = aSegundos(r.leidoMs + Math.round(Math.exp(az.normal(Math.log(12 * MIN), 1)) / 1000) * 1000);
    if (cuando > M.AHORA) return;
    let boton = botones.length ? az.elegirPonderado(botones, botones.map((/** @type {any} */ b) => (/promociones/.test(b.texto) ? 0.06 : 1))) : null;
    M.en(cuando, () => responderCliente(rt, boton?.texto ?? 'Gracias', cuando, r.mensaje));
  }

  /** El cliente responde a un mensaje automático: pausa, tarea «Tomar conversación» y atención. @param {any} rt @param {string} texto @param {number} t @param {any} mensaje */
  function responderCliente(rt, texto, t, mensaje) {
    const R = rt.R;
    if (!R.contacto) return;
    const { cr } = M.msj.entrante({ R, contacto: R.contacto, en: t, texto, tipo: 'respuesta-boton' });
    if (/No recibir promociones/.test(texto)) { M.h.baja(R, t, 'promociones', 'Tocó «No recibir promociones»'); M.h.atenderSimple(cr, t, null); return; }
    rt.respondio = true;
    const duda = /duda|no va bien/i.test(texto);
    if (rt.ins.estado === 'activa' && rt.seg.proposito === 'servicio') {
      rt.ins.estado = 'pausada';
      rt.ins.pausadaPor = 'respuesta';
      rt.ultimoEvento = -2;
      M.F.tocar(rt.ins, t);
    }
    const tarea = M.h.tarea({ tipo: 'tomar-conversacion', titulo: `Responder a ${R.e.nombre}`, clienteId: R.e.id, rolDestino: 'atencion', referencia: { coleccion: 'conversaciones', id: cr.e.id }, en: t, prioridad: duda ? 'alta' : 'media' });
    let fin = t;
    let pregunta = null;
    if (duda) {
      const i = az.entero(0, DUDAS_SEGUIMIENTO.length - 1);
      pregunta = { i, en: t + az.entero(1, 4) * MIN };
      fin = pregunta.en;
      if (fin > M.AHORA) return;
      M.msj.entrante({ R, contacto: R.contacto, en: fin, texto: DUDAS_SEGUIMIENTO[i] });
    }
    const atiende = M.msj.atencion(fin + az.entero(4, 70) * MIN);
    if (atiende > M.AHORA) return;
    M.en(atiende, () => {
      const texto2 = pregunta ? RESPUESTAS_DUDA[pregunta.i] : az.elegir(AGRADECIMIENTOS_EQUIPO);
      const resp = M.msj.responder(cr, atiende, texto2, { cerrar: !pregunta });
      M.h.cerrarTarea(tarea, atiende, 'hecha');
      const cierre = pregunta ? atiende + az.entero(5, 90) * MIN : atiende;
      if (cierre > M.AHORA) return;
      M.en(cierre, () => {
        if (pregunta) {
          if (az.bernoulli(0.6)) M.msj.entrante({ R, contacto: R.contacto, en: cierre, texto: az.elegir(['Gracias', 'Listo, muchas gracias', 'Perfecto']) });
          M.msj.cerrar(cr, cierre + MIN);
        }
        reanudar(rt, cierre + MIN);
      });
      return resp;
    });
  }

  /** La conversación se cerró: el seguimiento sigue. @param {any} rt @param {number} t */
  function reanudar(rt, t) {
    if (rt.ins.estado !== 'pausada') return;
    rt.ins.estado = 'activa';
    rt.ins.pausadaPor = null;
    M.F.tocar(rt.ins, t);
    programar(rt, t);
  }

  // ── Cumpleaños ───────────────────────────────────────────────────────────

  /** Programa las felicitaciones futuras de un cliente desde `desde`. @param {any} R @param {number} desde */
  function programarCumpleanos(R, desde) {
    const c = R.e.cumpleanos;
    if (!c) return;
    for (const anio of [2025, 2026]) {
      const envio = ms(envioCumpleanos(c, anio, ajustes, M.festivos));
      const lectura = envio - 15 * HORA; // la lectura del listado de la víspera a las 18:30
      if (lectura <= desde || envio < M.INICIO) continue;
      M.en(lectura, () => inscribir({ clave: 'cumpleanos', R, en: lectura, inicio: envio, cumple: { fecha: fechaCumpleanos(c, anio, ajustes) } }));
    }
  }

  return { inscribir, reanudar, programarCumpleanos, terminar, programar };
}
