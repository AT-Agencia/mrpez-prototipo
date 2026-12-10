// @ts-check
/**
 * `#/p/bono/:token` (PV-16): el bono personal que llega con la felicitación de cumpleaños. Lo primero
 * es el código, grande y fácil de copiar o mostrar en caja; después la vigencia, cómo usarlo en la tienda
 * y sus condiciones. Si ya se usó o venció, lo dice con la fecha y sin mostrar el código como válido.
 */
import { html } from '../../app/html.js';
import { useState } from 'preact/hooks';
import { usarConsulta, instante } from '../../app/api.js';
import { usarEstilos } from '../../app/estilos.js';
import { formatoFecha, formatoHora, formatoPorcentaje, pluralizar } from '../../nucleo/formato.js';
import { diferenciaDias, diaCivil } from '../../nucleo/tiempo.js';
import { Boton, Icono, Aviso, notificar, claseSi } from '../../ui/index.js';
import { SegunEnlace, EnlaceNoDisponible, EscribenosPorWhatsApp } from './comun.js';

usarEstilos(import.meta.url, './publico.css');

const MOTIVOS = { cumpleanos: 'Tu bono de cumpleaños', oferta: 'Tu bono de descuento', servicio: 'Tu bono de descuento' };

/** @param {{params: {token: string}}} props */
export default function Bono({ params }) {
  const consulta = usarConsulta('publico.bono', { token: params.token });
  return html`<${SegunEnlace} consulta=${consulta} titulo="Tu bono">
    ${(d) => (d.estado === 'vigente' && d.bono
      ? html`<${PaginaBono} d=${d} />`
      : html`<div class="pub-pagina"><${EnlaceNoDisponible} estado="inexistente" /></div>`)}
  </${SegunEnlace}>`;
}

/** «A1B2 C3D4» o «PEZ PRS 9BZ»: grupos para leerlo en voz alta. @param {string} codigo */
const agrupado = (codigo) => {
  const limpio = String(codigo).replace(/[^A-Z0-9]/gi, '');
  // Grupos parejos: de cuatro si encajan, si no de tres (nunca una letra suelta al final).
  const n = limpio.length % 4 === 0 || limpio.length % 3 !== 0 ? 4 : 3;
  return limpio.replace(new RegExp(`(.{${n}})(?=.)`, 'g'), '$1 ');
};

/** @param {{d:any}} props */
function PaginaBono({ d }) {
  const b = d.bono;
  const [copiado, setCopiado] = useState(false);
  const vigente = b.estado === 'vigente';
  const hoy = diaCivil(instante.value ?? b.emitidoEn);
  const quedan = vigente ? Math.max(0, diferenciaDias(hoy, diaCivil(b.validoHasta))) : 0;
  const porcentaje = formatoPorcentaje(b.porcentaje / 100);

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(b.codigo);
      setCopiado(true);
      notificar({ tono: 'exito', texto: 'Copiamos el código. Muéstralo en caja antes de pagar.' });
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      notificar({ tono: 'info', texto: `Tu código es ${b.codigo}. Muéstralo en caja antes de pagar.` });
    }
  };

  return html`<div class="pub-pagina pub-bono">
    <header class="pub-hero">
      <p class="pub-hero__saludo">${b.motivo === 'cumpleanos' ? `¡Feliz cumpleaños, ${d.nombre}!` : `Hola, ${d.nombre}`}</p>
      <h1 class="pub-titulo">${MOTIVOS[b.motivo] ?? 'Tu bono'}</h1>
      <p class="pub-hero__texto">${vigente
        ? `Un regalo de ${d.tienda}: ${porcentaje} de descuento en una compra en la tienda.`
        : b.estado === 'canjeado' ? 'Este bono ya se usó. ¡Gracias por pasar por la tienda!' : 'Este bono ya no se puede usar.'}</p>
    </header>

    <article class=${claseSi('pub-cupon', !vigente && 'pub-cupon--inactivo')} aria-labelledby="pub-cupon-codigo">
      <div class="pub-cupon__valor">
        <span class="pub-cupon__porcentaje">${porcentaje}</span>
        <span class="pub-cupon__leyenda">de descuento en una compra</span>
      </div>
      <div class="pub-cupon__corte" aria-hidden="true"></div>
      <div class="pub-cupon__codigo-caja">
        <p class="pub-cupon__rotulo" id="pub-cupon-codigo">Tu código</p>
        <p class=${claseSi('pub-cupon__codigo', !vigente && 'pub-cupon__codigo--tachado')} aria-label=${`Código ${b.codigo.split('').join(' ')}`}>${agrupado(b.codigo)}</p>
        ${vigente && html`<${Boton} variante=${copiado ? 'secundario' : 'principal'} tamano="lg" icono=${copiado ? 'check' : 'copy'} alPulsar=${copiar} clase="pub-boton-ancho">${copiado ? 'Código copiado' : 'Copiar código'}</${Boton}>`}
      </div>
      <p class="pub-cupon__vigencia">
        <${Icono} nombre=${vigente ? 'calendar-clock' : b.estado === 'canjeado' ? 'circle-check' : 'calendar-x'} tamano=${16} />
        ${vigente
          ? html`<span>Vale hasta el <strong>${formatoFecha(b.validoHasta, 'larga')}</strong> a las ${formatoHora(b.validoHasta)}${quedan <= 7 ? html` · <strong class="pub-cupon__quedan">${quedan === 0 ? 'vence hoy' : `quedan ${pluralizar(quedan, 'día')}`}</strong>` : ''}</span>`
          : b.estado === 'canjeado'
            ? html`<span>Lo usaste el ${formatoFecha(b.canjeadoEn ?? b.validoHasta, 'larga')}.</span>`
            : html`<span>${b.estado === 'anulado' ? 'Este bono se anuló.' : `Venció el ${formatoFecha(b.validoHasta, 'larga')}.`}</span>`}
      </p>
    </article>

    ${vigente ? html`
      <section class="pub-seccion" aria-labelledby="pub-bono-como">
        <h2 id="pub-bono-como" class="pub-seccion__titulo">Cómo usarlo</h2>
        <ol class="pub-pasos-bono">
          <li><span class="pub-paso__numero" aria-hidden="true">1</span><span>Visita la tienda${d.ciudad ? ` en ${d.ciudad}` : ''} antes de que venza.</span></li>
          <li><span class="pub-paso__numero" aria-hidden="true">2</span><span>Antes de pagar, muestra esta página o di tu código en caja.</span></li>
          <li><span class="pub-paso__numero" aria-hidden="true">3</span><span>Te aplicamos el ${porcentaje} de descuento en esa compra.</span></li>
        </ol>
      </section>
      <section class="pub-seccion" aria-labelledby="pub-bono-condiciones">
        <h2 id="pub-bono-condiciones" class="pub-seccion__titulo">Condiciones</h2>
        <ul class="pub-hechos">
          <li><${Icono} nombre="user-round" tamano=${16} /><span>Es personal: está a tu nombre.</span></li>
          <li><${Icono} nombre="receipt" tamano=${16} /><span>Sirve para una sola compra en la tienda.</span></li>
          <li><${Icono} nombre="calendar-check" tamano=${16} /><span>Vale hasta el ${formatoFecha(b.validoHasta, 'larga')} a las ${formatoHora(b.validoHasta)}</span></li>
        </ul>
      </section>`
    : html`<${Aviso} tono="info" titulo=${b.estado === 'canjeado' ? 'Ya lo usaste' : 'Ya no está vigente'}>
        Si crees que hay un error, escríbenos y lo revisamos contigo.
      </${Aviso}>`}

    <${EscribenosPorWhatsApp} texto="¿Dudas con tu bono? Escríbenos por WhatsApp al mismo número desde el que te llegó este enlace." />
  </div>`;
}
