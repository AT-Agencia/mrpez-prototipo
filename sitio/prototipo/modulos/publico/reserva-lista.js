// @ts-check
/**
 * `#/p/reserva/:token/listo` (PV-16): confirmación de la reserva con el resumen, el botón para añadir
 * la visita al calendario (archivo .ics generado en el navegador) y el acceso para cambiarla o
 * cancelarla con el mismo enlace. Si todavía no hay visita, invita a elegirla.
 */
import { html } from '../../app/html.js';
import { usarConsulta } from '../../app/api.js';
import { Boton } from '../../ui/index.js';
import { usarEstilos } from '../../app/estilos.js';
import { SegunEnlace, EnlaceNoDisponible, Ilustracion } from './comun.js';
import { MiVisita } from './reserva.js';

usarEstilos(import.meta.url, './publico.css');

/** Todavía no hay visita con este enlace: lleva a elegirla. @param {{d:any, token:string}} props */
function SinReserva({ d, token }) {
  return html`<div class="pub-pagina">
    <section class="pub-estado" aria-labelledby="pub-estado-titulo">
      <${Ilustracion} nombre="pecera" tamano=${120} />
      <p class="pub-hero__saludo">Hola, ${d.nombre}</p>
      <h1 id="pub-estado-titulo" class="pub-estado__titulo">${d.estado === 'cancelada' ? 'Esta visita se canceló' : 'Aún no has elegido tu visita'}</h1>
      <p class="pub-estado__texto">${d.estado === 'cancelada' ? 'Puedes ver el detalle en tu enlace.' : 'Elige el día y la hora que mejor te queden; toma menos de un minuto.'}</p>
      <${Boton} variante="principal" tamano="lg" href=${`/p/reserva/${token}`}>${d.estado === 'cancelada' ? 'Ver mi visita' : 'Elegir fecha'}</${Boton}>
    </section>
  </div>`;
}

/** @param {{params: {token: string}}} props */
export default function ReservaLista({ params }) {
  const token = params.token;
  const consulta = usarConsulta('publico.reserva', { token });
  return html`<${SegunEnlace} consulta=${consulta} titulo="Visita reservada">
    ${(d) => {
      if (d.estado === 'reservada') return html`<${MiVisita} token=${token} d=${d} consulta=${consulta} recienReservada=${true} />`;
      if (d.estado === 'vigente' || d.estado === 'direccion-en-revision' || d.estado === 'cancelada' || d.estado === 'realizada') return html`<${SinReserva} d=${d} token=${token} />`;
      return html`<div class="pub-pagina"><${EnlaceNoDisponible} estado="inexistente" /></div>`;
    }}
  </${SegunEnlace}>`;
}
