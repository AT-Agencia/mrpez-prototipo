// @ts-check
/**
 * Conversaciones que inicia la gente: clientes con preguntas, compras, servicios y problemas;
 * prospectos que escriben por primera vez y contactos sin ficha. Se atienden en horario del equipo;
 * lo que llegó cerca de «hoy» queda sin responder. Dueño: PV-03.
 */
import { ENTRANTES, RESPUESTAS_EQUIPO, CIERRES_CLIENTE } from '../catalogos/textos.js';
import { MIN, HORA, DIA, SEG, aSegundos, ms } from './util.js';

const INTENCIONES = ['pregunta', 'compra', 'servicio', 'problema'];
const SEGUNDOS = {
  pregunta: ['¿Y el sábado hasta qué hora?', 'Gracias, ¿y tienen parqueadero?', 'Ok, ¿y eso aplica también para peceras pequeñas?'],
  compra: ['¿Me lo pueden apartar hasta mañana?', '¿Aceptan transferencia?', '¿Y hacen envío?'],
  servicio: ['Puede ser en la mañana', 'Vivo en el edificio del frente al parque', 'Es un acuario de 150 litros más o menos'],
  problema: ['Te mando la foto', 'Le cambié el agua hace una semana', 'Ya le apagué la luz como me dijeron'],
};

/** @param {import('./contexto.js').Contexto} M */
export function crearConversaciones(M) {
  const az = M.az.conv;

  /** Hora del mensaje (más de día, algo de noche). @param {number} dia */
  function hora(dia) {
    const h = az.bernoulli(0.88) ? 7.5 + az.siguiente() * 12.5 : 20 + az.siguiente() * 2.5;
    return aSegundos(dia + Math.round(h * 3600) * SEG);
  }

  /** Conversaciones del día. @param {number} dia medianoche @param {number} lambda @param {Function} poisson */
  function delDia(dia, lambda, poisson) {
    const n = poisson(az, lambda);
    for (let i = 0; i < n; i += 1) {
      const t = hora(dia);
      if (t > M.AHORA) continue;
      M.en(t, iniciar);
    }
  }

  /** @param {number} t */
  function iniciar(t) {
    const u = az.siguiente();
    const intencion = az.elegirPonderado(INTENCIONES, [34, 30, 15, 21]);
    let R = null;
    let contacto = null;
    if (u < 0.5) {
      // Cliente con ficha (de preferencia con compras).
      const lista = M.clientesOrden;
      for (let k = 0; k < 6 && !R; k += 1) {
        const c = lista[az.entero(0, lista.length - 1)];
        if (ms(c.e.creadoEn) <= t && c.contacto && !c.e.fusionadoEn && (c.compras.length || az.bernoulli(0.3))) R = c;
      }
      if (!R) return;
      const otros = R.contactos.filter((/** @type {any} */ x) => x.canal !== 'whatsapp');
      contacto = otros.length && az.bernoulli(0.25) ? otros[0] : R.contacto;
    } else if (u < 0.84) {
      // Prospecto nuevo: queda con ficha.
      R = M.cl.nuevo({ en: t, origen: 'conversacion', perfil: az.elegirPonderado(['pecera', 'acuarista', 'ocasional', 'alimento'], [30, 20, 35, 15]) });
      contacto = R.contactos.find((/** @type {any} */ x) => x.canal !== 'whatsapp' && az.bernoulli(0.5)) ?? R.contacto ?? R.contactos[0];
      if (!contacto) return;
    } else {
      contacto = M.cl.contactoDesconocido(az.elegirPonderado(['whatsapp', 'instagram', 'messenger'], [70, 20, 10]), t);
    }
    conversar({ R, contacto, intencion, t });
  }

  /**
   * Guion de una conversación.
   * @param {{R:any, contacto:any, intencion:string, t:number}} o
   */
  function conversar(o) {
    const { R, contacto, intencion } = o;
    let t = o.t;
    const textos = /** @type {any} */ (ENTRANTES)[intencion];
    const { cr } = M.msj.entrante({ R, contacto, en: t, texto: az.elegir(textos) });
    if (az.bernoulli(0.3)) {
      t += az.entero(1, 6) * MIN;
      if (t > M.AHORA) return;
      M.msj.entrante({ R, contacto, en: t, texto: az.elegir(/** @type {any} */ (SEGUNDOS)[intencion]) });
    }
    const espera = Math.round(Math.min(10 * HORA, Math.exp(az.normal(Math.log(18 * MIN), 0.9))) / MIN) * MIN;
    let resp = M.msj.atencion(t + espera);
    if (resp > t + espera) resp += az.entero(0, 150) * MIN; // cola acumulada al abrir
    if (resp > M.AHORA) return; // sin responder a la hora de «hoy»
    M.en(resp, () => {
      const r = M.msj.responder(cr, resp, az.elegir(/** @type {any} */ (RESPUESTAS_EQUIPO)[intencion]));
      if (!r.mensaje) return;
      const cierre = resp + Math.round(Math.exp(az.normal(Math.log(15 * MIN), 1)) / MIN) * MIN;
      if (cierre > M.AHORA) return;
      M.en(cierre, () => {
        if (az.bernoulli(0.62)) M.msj.entrante({ R, contacto, en: cierre, texto: az.elegir(CIERRES_CLIENTE) });
        const fin = cierre + az.entero(2, 40) * MIN;
        if (fin > M.AHORA) return;
        M.en(fin, () => M.msj.cerrar(cr, fin));
        desenlace(R, intencion, cierre);
      });
    });
  }

  /** Lo que pasa después: compra, solicitud de servicio o nada. @param {any} R @param {string} intencion @param {number} t */
  function desenlace(R, intencion, t) {
    if (!R) return;
    if (intencion === 'compra' && az.bernoulli(0.38)) {
      const cuando = M.ventas.momento(t + az.entero(0, 3) * DIA);
      if (cuando > M.AHORA) return;
      M.en(cuando, () => {
        const primera = !R.compras.length;
        const kit = primera && az.bernoulli(0.3) ? az.elegirPonderado(['pecera', 'bettera', 'acuario'], [45, 30, 25]) : undefined;
        M.ventas.compraCliente(R, cuando, { kit });
        if (primera || !R.proxCompra) M.ventas.siguiente(R, cuando);
      });
    } else if (intencion === 'servicio' && (R.acuarios.length ? az.bernoulli(0.6) : az.bernoulli(0.25))) {
      M.srv.solicitudCliente(R, t);
    } else if (intencion === 'problema' && az.bernoulli(0.25)) {
      M.ventas.estimulo(R, t, 0.7);
    }
  }

  return { delDia, iniciar, conversar };
}

