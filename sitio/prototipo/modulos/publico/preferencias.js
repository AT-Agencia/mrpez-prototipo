// @ts-check
/**
 * `#/p/preferencias/:token` (PV-16): el cliente decide qué mensajes recibe por WhatsApp (cuidados y
 * servicio, promociones), se da de baja de promociones o de todo con una confirmación clara y vuelve a
 * suscribirse cuando quiera. Cada cambio queda con su finalidad, fecha y origen en la hoja de vida, y
 * las reglas de envío lo respetan al instante.
 */
import { html } from '../../app/html.js';
import { useState, useEffect } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { usarEstilos } from '../../app/estilos.js';
import { formatoFecha, formatoHora } from '../../nucleo/formato.js';
import { Boton, Icono, Aviso, Interruptor, confirmar, notificar } from '../../ui/index.js';
import { SegunEnlace, EnlaceNoDisponible, textoMomento, sinPuntoFinal } from './comun.js';

usarEstilos(import.meta.url, './publico.css');

const ORIGENES = {
  mostrador: 'en la tienda', whatsapp: 'por WhatsApp', 'pagina-preferencias': 'desde esta página',
  importacion: 'al registrarte como cliente', equipo: 'con nuestro equipo',
};

/** «Autorizado el 2 nov. 2024, en la tienda». @param {any} c */
function textoRegistro(c) {
  if (!c?.fecha) return 'Aún no nos has dado tu autorización.';
  const donde = ORIGENES[c.origen] ?? '';
  const cuando = `${formatoFecha(c.fecha)}, ${sinPuntoFinal(formatoHora(c.fecha))}`;
  return c.estado === 'otorgado' ? `Autorizado el ${cuando}${donde ? `, ${donde}` : ''}.` : `Desactivado el ${cuando}${donde ? `, ${donde}` : ''}.`;
}

/** @param {{params: {token: string}}} props */
export default function Preferencias({ params }) {
  const token = params.token;
  const consulta = usarConsulta('publico.preferencias', { token });
  return html`<${SegunEnlace} consulta=${consulta} titulo="Tus preferencias de contacto">
    ${(d) => (d.estado === 'vigente'
      ? html`<${PaginaPreferencias} token=${token} d=${d} consulta=${consulta} />`
      : html`<div class="pub-pagina"><${EnlaceNoDisponible} estado="inexistente" /></div>`)}
  </${SegunEnlace}>`;
}

/** @param {{token:string, d:any, consulta:any}} props */
function PaginaPreferencias({ token, d, consulta }) {
  const activoServicio = d.baja !== 'todo' && d.servicio.estado === 'otorgado';
  const activoPromos = !d.baja && d.promociones.estado === 'otorgado';
  const [servicio, setServicio] = useState(activoServicio);
  const [promociones, setPromociones] = useState(activoPromos);
  const [guardando, setGuardando] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { setServicio(activoServicio); setPromociones(activoPromos); }, [activoServicio, activoPromos]);
  const cambiado = servicio !== activoServicio || promociones !== activoPromos;

  const enviar = async (/** @type {any} */ entrada, /** @type {string} */ que, /** @type {string} */ exito) => {
    setGuardando(que);
    setError('');
    const r = await api.publico.guardarPreferencias({ token, ...entrada });
    setGuardando('');
    if (!r.ok) { setError(r.error.mensaje); return; }
    notificar({ tono: 'exito', texto: exito });
    consulta.recargar();
  };

  const guardar = async () => {
    if (!servicio && !promociones) return bajaTotal();
    if (activoPromos && !promociones) {
      const ok = await confirmar({
        titulo: '¿Dejar de recibir promociones?',
        descripcion: `Ya no te enviaremos ofertas, novedades ni tu bono de cumpleaños. ${servicio ? 'Seguirás recibiendo los recordatorios y avisos de tus visitas.' : ''}`,
        confirmar: 'Sí, no quiero promociones', cancelar: 'Seguir recibiéndolas',
      });
      if (!ok) return;
    }
    if (activoServicio && !servicio) {
      const ok = await confirmar({
        titulo: '¿Dejar de recibir cuidados y servicio?',
        descripcion: 'Ya no te recordaremos los mantenimientos ni te enviaremos consejos. Si tienes una visita agendada, igual te avisaremos de ella.',
        confirmar: 'Sí, desactivarlos', cancelar: 'Mantenerlos',
      });
      if (!ok) return;
    }
    await enviar({ servicio, promociones }, 'guardar', 'Guardamos tus preferencias.');
  };

  const bajaTotal = async () => {
    const ok = await confirmar({
      titulo: '¿No recibir ningún mensaje de MR. PEZ?',
      descripcion: `Dejaremos de escribirte por WhatsApp: ni recordatorios, ni consejos, ni promociones.${d.citaEnCurso ? ` Como tienes una visita el ${textoMomento(d.citaEnCurso.inicio)}, te avisaremos solo lo necesario sobre ella.` : ''} Puedes volver a suscribirte cuando quieras desde esta página.`,
      confirmar: 'Sí, no recibir nada', cancelar: 'Cancelar', destructivo: true,
    });
    if (!ok) return;
    await enviar({ bajaTotal: true, servicio: false, promociones: false }, 'baja', 'Listo: no te enviaremos más mensajes.');
  };

  const volver = () => enviar({ servicio: true, promociones: false }, 'volver', '¡Qué bueno tenerte de vuelta! Volverás a recibir tus recordatorios.');

  return html`<div class="pub-pagina">
    <header class="pub-hero">
      <p class="pub-hero__saludo">Hola, ${d.nombre}</p>
      <h1 class="pub-titulo">Tus mensajes de ${d.tienda}</h1>
      <p class="pub-hero__texto">Elige qué quieres recibir por WhatsApp. Puedes cambiarlo cuando quieras.</p>
    </header>

    ${d.baja === 'todo' ? html`<section class="pub-baja" aria-labelledby="pub-baja-titulo">
      <span class="pub-baja__icono" aria-hidden="true"><${Icono} nombre="bell-off" tamano=${24} /></span>
      <h2 id="pub-baja-titulo" class="pub-seccion__titulo">No te estamos enviando mensajes</h2>
      <p>${textoRegistro(d.servicio)}${d.citaEnCurso ? ` Solo te escribiremos lo necesario sobre tu visita del ${sinPuntoFinal(textoMomento(d.citaEnCurso.inicio))}.` : ''}</p>
      <${Boton} variante="principal" tamano="lg" icono="bell-ring" cargando=${guardando === 'volver'} alPulsar=${volver} clase="pub-boton-ancho">Volver a recibir mensajes</${Boton}>
      <p class="pub-nota pub-nota--centro">Empezarás por los recordatorios y avisos de tus visitas. Las promociones las activas tú si quieres.</p>
    </section>` : html`
      <section class="pub-preferencias" aria-label="Qué mensajes quieres recibir">
        <div class="pub-preferencia">
          <span class="pub-preferencia__icono" aria-hidden="true"><${Icono} nombre="droplets" tamano=${24} /></span>
          <div class="pub-preferencia__cuerpo">
            <${Interruptor} etiqueta="Cuidados y servicio" activo=${servicio} alCambiar=${setServicio}
              descripcion="Recordatorios de mantenimiento, confirmación de tus visitas, reportes y consejos para tu acuario." />
            <p class="pub-preferencia__registro">${textoRegistro(d.servicio)}</p>
          </div>
        </div>
        <div class="pub-preferencia">
          <span class="pub-preferencia__icono pub-preferencia__icono--calido" aria-hidden="true"><${Icono} nombre="gift" tamano=${24} /></span>
          <div class="pub-preferencia__cuerpo">
            <${Interruptor} etiqueta="Promociones" activo=${promociones} alCambiar=${setPromociones}
              descripcion=${`Ofertas, novedades de la tienda y tu bono de cumpleaños.${d.maxPromocionesMes ? ` Máximo ${d.maxPromocionesMes} al mes.` : ''}`} />
            <p class="pub-preferencia__registro">${d.baja === 'promociones' ? 'Pediste no recibir promociones. ' : ''}${textoRegistro(d.promociones)}</p>
          </div>
        </div>
      </section>
      ${error && html`<${Aviso} tono="peligro">${error}</${Aviso}>`}
      <div class="pub-acciones">
        <${Boton} variante="principal" tamano="lg" deshabilitado=${!cambiado} cargando=${guardando === 'guardar'} alPulsar=${guardar} clase="pub-boton-ancho">Guardar preferencias</${Boton}>
      </div>
      <section class="pub-salida" aria-labelledby="pub-salida-titulo">
        <h2 id="pub-salida-titulo" class="pub-salida__titulo">¿Prefieres que no te escribamos?</h2>
        <p class="pub-nota">Dejas de recibir todo: recordatorios, consejos y promociones.</p>
        <${Boton} variante="discreto" icono="bell-off" cargando=${guardando === 'baja'} alPulsar=${bajaTotal} clase="pub-boton-cancelar">No quiero recibir ningún mensaje</${Boton}>
      </section>`}

    <p class="pub-nota pub-nota--centro"><${Icono} nombre="shield-check" tamano=${16} /> Usamos tu número solo para escribirte desde ${d.tienda}. Guardamos cada cambio con su fecha.</p>
  </div>`;
}
