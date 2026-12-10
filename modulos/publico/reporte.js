// @ts-check
/**
 * `#/p/reporte/:token` (PV-16): el reporte de la visita para el cliente. Lo primero es el antes y el
 * después; luego lo que se hizo, cómo está el agua (en lenguaje sencillo y con su evolución), las
 * recomendaciones del técnico, el producto sugerido con «Lo quiero», la próxima visita y la encuesta
 * de un toque (con invitación a dejar una reseña si le gustó).
 */
import { html } from '../../app/html.js';
import { useState, useEffect } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { usarEstilos } from '../../app/estilos.js';
import { formatoFecha, formatoPesos, pluralizar } from '../../nucleo/formato.js';
import { Boton, Icono, Aviso, Chip, Campo, Dialogo, Minigrafico, GraficoLineas, notificar, claseSi } from '../../ui/index.js';
import {
  SegunEnlace, EnlaceNoDisponible, EscribenosPorWhatsApp, PARAMETROS, formatoParametro, lecturaParametro, enFrase, textoMomento,
} from './comun.js';

usarEstilos(import.meta.url, './publico.css');

const ORDEN = ['ph', 'temperatura', 'amonio', 'nitritos', 'nitratos', 'kh', 'gh'];
const RESPUESTAS = [
  { valor: 'excelente', etiqueta: 'Excelente', icono: 'star' },
  { valor: 'bien', etiqueta: 'Bien', icono: 'smile' },
  { valor: 'mejorable', etiqueta: 'Mejorable', icono: 'meh' },
];

/** @param {{params: {token: string}}} props */
export default function Reporte({ params }) {
  const token = params.token;
  const consulta = usarConsulta('publico.reporte', { token });
  return html`<${SegunEnlace} consulta=${consulta} titulo="Reporte de tu visita">
    ${(d) => (d.estado === 'vigente'
      ? html`<${PaginaReporte} token=${token} d=${d} consulta=${consulta} />`
      : html`<div class="pub-pagina"><${EnlaceNoDisponible} estado="inexistente" /></div>`)}
  </${SegunEnlace}>`;
}

/** @param {{token:string, d:any, consulta:any}} props */
function PaginaReporte({ token, d, consulta }) {
  const fallida = d.resultado === 'fallido';
  return html`<div class="pub-pagina pub-reporte">
    <header class="pub-hero">
      <p class="pub-hero__saludo">Hola, ${d.nombre}</p>
      <h1 class="pub-titulo">${fallida ? 'No pudimos hacer tu visita' : `Así quedó tu ${enFrase(d.acuario?.nombre ?? 'acuario')}`}</h1>
      <p class="pub-hero__texto">${d.servicio?.nombre ?? 'Visita'} del ${formatoFecha(d.fecha, 'larga')}${d.tecnico ? ` con ${d.tecnico.nombre}` : ''}.</p>
    </header>

    ${fallida ? html`<${Aviso} tono="aviso" titulo="La visita no se completó">${d.motivoFallo ?? 'Te contactamos para reprogramarla.'}</${Aviso}>
      <${EscribenosPorWhatsApp} texto="Escríbenos por WhatsApp y buscamos una nueva fecha contigo." />`
    : html`
      <${Fotos} fotos=${d.fotos} acuario=${d.acuario} />
      <${QueHicimos} d=${d} />
      <${Agua} d=${d} />
      ${d.recomendaciones && html`<section class="pub-seccion" aria-labelledby="pub-rec">
        <h2 id="pub-rec" class="pub-seccion__titulo">Recomendaciones de ${d.tecnico?.nombre ?? 'tu técnico'}</h2>
        <figure class="pub-cita">
          <blockquote><p>${d.recomendaciones}</p></blockquote>
          ${d.tecnico && html`<figcaption><span class="pub-inicial" aria-hidden="true">${d.tecnico.iniciales}</span>${d.tecnico.nombre}, técnico de MR. PEZ</figcaption>`}
        </figure>
      </section>`}
      ${d.productos.length > 0 && html`<${Productos} token=${token} d=${d} consulta=${consulta} />`}
      <${ProximaVisita} d=${d} />`}

    <${Encuesta} token=${token} d=${d} consulta=${consulta} />
    ${d.conformidad && html`<p class="pub-nota pub-nota--centro">Recibido a conformidad por ${d.conformidad.nombre}.</p>`}
  </div>`;
}

// ── Antes y después ────────────────────────────────────────────────────────

/** @param {{fotos:{antes:any[], despues:any[]}, acuario:any}} props */
function Fotos({ fotos, acuario }) {
  const pares = Math.min(fotos.antes.length, fotos.despues.length);
  const [indice, setIndice] = useState(0);
  if (!fotos.antes.length && !fotos.despues.length) return null;
  if (!pares) {
    const lista = fotos.antes.length ? fotos.antes : fotos.despues;
    return html`<section class="pub-fotos" aria-label="Fotos de la visita">
      <div class="pub-galeria">${lista.map((f, i) => html`<img src=${f.url} alt=${`Foto ${i + 1} de ${acuario?.nombre ?? 'tu acuario'}`} loading="lazy" />`)}</div>
    </section>`;
  }
  return html`<section class="pub-fotos" aria-label="Antes y después">
    <${Comparador} antes=${fotos.antes[indice]} despues=${fotos.despues[indice]} nombre=${acuario?.nombre ?? 'tu acuario'} />
    ${pares > 1 && html`<div class="pub-miniaturas" role="group" aria-label="Otras fotos">
      ${Array.from({ length: pares }, (_, i) => html`<button type="button" class=${claseSi('pub-miniatura', i === indice && 'esta-activa')}
        aria-pressed=${i === indice ? 'true' : 'false'} aria-label=${`Ver la comparación ${i + 1} de ${pares}`} onClick=${() => setIndice(i)}>
        <img src=${fotos.despues[i].url} alt="" loading="lazy" />
      </button>`)}
    </div>`}
  </section>`;
}

/**
 * Comparador deslizante: a la izquierda el antes, a la derecha el después. Se maneja con el dedo, el
 * ratón o las flechas del teclado (es un control de rango nativo).
 * @param {{antes:any, despues:any, nombre:string}} props
 */
function Comparador({ antes, despues, nombre }) {
  const [pos, setPos] = useState(50);
  return html`<div class="pub-comparador" style=${{ '--pos': `${pos}%` }}>
    <img class="pub-comparador__img" src=${despues.url} alt=${`${nombre} después de la visita`} />
    <img class="pub-comparador__img pub-comparador__antes" src=${antes.url} alt=${`${nombre} antes de la visita`} />
    <span class="pub-comparador__rotulo pub-comparador__rotulo--antes" aria-hidden="true">Antes</span>
    <span class="pub-comparador__rotulo pub-comparador__rotulo--despues" aria-hidden="true">Después</span>
    <span class="pub-comparador__linea" aria-hidden="true"><span class="pub-comparador__asa"><${Icono} nombre="chevrons-left" tamano=${16} /><${Icono} nombre="chevrons-right" tamano=${16} /></span></span>
    <input class="pub-comparador__control" type="range" min="0" max="100" step="1" value=${pos}
      aria-label="Desliza para comparar el antes y el después" aria-valuetext=${`${100 - pos} % del después a la vista`}
      onInput=${(e) => setPos(Number(e.currentTarget.value))} />
  </div>`;
}

// ── Qué hicimos ────────────────────────────────────────────────────────────

/** @param {{d:any}} props */
function QueHicimos({ d }) {
  const bien = d.checklist.filter((c) => c.ok).length;
  return html`<section class="pub-seccion" aria-labelledby="pub-hicimos">
    <h2 id="pub-hicimos" class="pub-seccion__titulo">Qué hicimos</h2>
    ${d.estadoInicial && html`<p class="pub-encontramos"><strong>Cómo lo encontramos:</strong> ${d.estadoInicial}</p>`}
    <ul class="pub-hechos">
      ${d.actividades.map((a) => html`<li><${Icono} nombre="check" tamano=${20} /><span>${a}</span></li>`)}
    </ul>
    ${d.checklist.length > 0 && html`<div class="pub-revision">
      <p class="pub-revision__titulo">Revisión general: ${bien} de ${d.checklist.length} en orden</p>
      <ul class="pub-revision__lista">
        ${d.checklist.map((c) => html`<li class=${claseSi('pub-revision__item', !c.ok && 'tiene-nota')}>
          <${Icono} nombre=${c.ok ? 'circle-check' : 'circle-alert'} tamano=${20} />
          <span><span class="pub-revision__nombre">${c.item}</span>
            <span class="sr-only">${c.ok ? ': en orden' : ': con observación'}</span>
            ${c.nota && html`<span class="pub-revision__nota">${c.nota}</span>`}</span>
        </li>`)}
      </ul>
    </div>`}
  </section>`;
}

// ── El agua ────────────────────────────────────────────────────────────────

/** @param {{d:any}} props */
function Agua({ d }) {
  const claves = ORDEN.filter((k) => d.parametros?.[k] != null);
  if (!claves.length) return null;
  const fuera = claves.filter((k) => lecturaParametro(d.parametros[k], d.rangos[k]) !== 'bien');
  const serieDe = (k) => d.serie.map((s) => s.parametros?.[k]).filter((v) => v != null);
  const nitratos = d.serie.filter((s) => s.parametros?.nitratos != null);
  const maxNitratos = d.rangos.nitratos?.max;
  let tituloGrafico = '';
  if (nitratos.length >= 2) {
    const ant = nitratos[nitratos.length - 2].parametros.nitratos;
    const act = nitratos[nitratos.length - 1].parametros.nitratos;
    tituloGrafico = act < ant ? 'Los nitratos bajaron desde la visita anterior' : act > ant ? 'Los nitratos subieron desde la visita anterior' : 'Los nitratos se mantienen estables';
  }
  return html`<section class="pub-seccion" aria-labelledby="pub-agua">
    <h2 id="pub-agua" class="pub-seccion__titulo">Cómo está el agua</h2>
    <p class="pub-seccion__intro">${fuera.length
      ? `${pluralizar(claves.length - fuera.length, 'medición está', 'mediciones están')} en su punto y ${pluralizar(fuera.length, 'necesita', 'necesitan')} atención.`
      : 'Todas las mediciones están en su punto. Tus peces están en buen ambiente.'}</p>
    <ul class="pub-parametros">
      ${claves.map((k) => {
        const p = PARAMETROS[k];
        const valor = d.parametros[k];
        const lectura = lecturaParametro(valor, d.rangos[k]);
        const serie = serieDe(k);
        const rango = d.rangos[k];
        return html`<li class=${claseSi('pub-parametro', lectura !== 'bien' && 'pub-parametro--atencion')}>
          <div class="pub-parametro__cabeza">
            <span class="pub-parametro__nombre">${p.nombre}</span>
            <span class="pub-parametro__valor">${formatoParametro(valor, k)}</span>
          </div>
          <p class="pub-parametro__que">${p.que}</p>
          <div class="pub-parametro__pie">
            <${Chip} tono=${lectura === 'bien' ? 'exito' : 'aviso'} icono=${lectura === 'bien' ? 'circle-check' : 'triangle-alert'}>${lectura === 'bien' ? 'En su punto' : lectura === 'alto' ? 'Por encima de lo ideal' : 'Por debajo de lo ideal'}</${Chip}>
            ${serie.length > 1 && html`<${Minigrafico} serie=${serie} tono=${lectura === 'bien' ? 'laguna' : 'aviso'} ancho=${88} alto=${28} />`}
          </div>
          <p class="pub-parametro__lectura">${p[lectura]}${rango ? html` <span class="pub-tenue">Ideal: ${formatoParametro(rango.min, k)} a ${formatoParametro(rango.max, k)}.</span>` : ''}</p>
        </li>`;
      })}
    </ul>
    ${tituloGrafico && html`<div class="pub-grafico">
      <${GraficoLineas} titulo=${tituloGrafico} descripcion=${`Nitratos en las últimas ${nitratos.length} visitas, en mg/L. Se bajan con los cambios parciales de agua.`}
        alto=${200} series=${[
          { nombre: 'Nitratos (mg/L)', puntos: nitratos.map((s) => ({ x: s.fecha, y: s.parametros.nitratos })) },
          ...(maxNitratos != null ? [{ nombre: 'Máximo recomendado', estilo: 'comparacion', puntos: nitratos.map((s) => ({ x: s.fecha, y: maxNitratos })) }] : []),
        ]} />
    </div>`}
    ${d.serie.length > 1 && html`<details class="pub-historial">
      <summary>Ver las mediciones de las últimas ${d.serie.length} visitas</summary>
      <div class="pub-historial__tabla" tabindex="0" role="region" aria-label="Mediciones anteriores">
        <table>
          <thead><tr><th scope="col">Visita</th>${claves.map((k) => html`<th scope="col">${PARAMETROS[k].nombre.replace(/ \(.*\)/, '')}</th>`)}</tr></thead>
          <tbody>${[...d.serie].reverse().map((s) => html`<tr>
            <th scope="row">${formatoFecha(s.fecha)}</th>
            ${claves.map((k) => html`<td>${formatoParametro(s.parametros?.[k], k)}</td>`)}
          </tr>`)}</tbody>
        </table>
      </div>
    </details>`}
  </section>`;
}

// ── Productos ──────────────────────────────────────────────────────────────

/** @param {{token:string, d:any, consulta:any}} props */
function Productos({ token, d, consulta }) {
  const [enCurso, setEnCurso] = useState('');
  const [recien, setRecien] = useState('');
  // El botón desaparece al pedir: el foco pasa a la confirmación para no perderse.
  useEffect(() => {
    if (!recien) return;
    const el = /** @type {HTMLElement|null} */ (document.querySelector(`.pub-producto__pedido[data-producto="${recien}"]`));
    if (el) { el.focus({ preventScroll: true }); setRecien(''); }
  });
  const pedir = async (/** @type {any} */ p) => {
    setEnCurso(p.id);
    const r = await api.publico.loQuiero({ token, productoId: p.id });
    setEnCurso('');
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return; }
    notificar({ tono: 'exito', texto: `Listo: te escribimos por WhatsApp para coordinar ${p.nombre}.` });
    setRecien(p.id);
    consulta.recargar();
  };
  return html`<section class="pub-seccion" aria-labelledby="pub-productos">
    <h2 id="pub-productos" class="pub-seccion__titulo">Lo que te recomendamos para tu acuario</h2>
    <ul class="pub-productos">
      ${d.productos.map((p) => html`<li class="pub-producto">
        <span class="pub-producto__icono" aria-hidden="true"><${Icono} nombre="package" tamano=${24} /></span>
        <div class="pub-producto__textos">
          <p class="pub-producto__nombre">${p.nombre}</p>
          <p class="pub-producto__motivo">${p.motivo}</p>
          ${p.precio != null && html`<p class="pub-producto__precio">${formatoPesos(p.precio)}</p>`}
        </div>
        ${p.pedido
          ? html`<p class="pub-producto__pedido" role="status" tabindex="-1" data-producto=${p.id}><${Icono} nombre="circle-check" tamano=${20} />Lo pediste. Te escribimos por WhatsApp.</p>`
          : html`<${Boton} variante="principal" icono="shopping-bag" cargando=${enCurso === p.id} alPulsar=${() => pedir(p)} clase="pub-producto__boton">Lo quiero</${Boton}>`}
      </li>`)}
    </ul>
    <p class="pub-nota">Sin pagos en línea: te confirmamos disponibilidad y lo llevas en la tienda o te lo enviamos.</p>
  </section>`;
}

// ── Próxima visita ─────────────────────────────────────────────────────────

/** @param {{d:any}} props */
function ProximaVisita({ d }) {
  const p = d.proxima ?? {};
  if (!p.agendada && !p.fechaSugerida && !p.urlReserva) return null;
  return html`<section class="pub-seccion pub-proxima" aria-labelledby="pub-proxima">
    <span class="pub-proxima__icono" aria-hidden="true"><${Icono} nombre="calendar-clock" tamano=${24} /></span>
    <div class="pub-proxima__textos">
      <h2 id="pub-proxima" class="pub-seccion__titulo">Tu próxima visita</h2>
      ${p.agendada
        ? html`<p>Ya está agendada para el <strong>${textoMomento(p.agendada.inicio)}</strong>.</p>`
        : html`<p>${d.tecnico?.nombre ?? 'El técnico'} recomienda volver ${d.frecuenciaRecomendadaDias ? `cada ${pluralizar(d.frecuenciaRecomendadaDias, 'día')}` : 'pronto'}${p.fechaSugerida ? html`: hacia el <strong>${formatoFecha(p.fechaSugerida, 'larga')}</strong>` : ''}.</p>`}
      ${p.agendada?.url ? html`<${Boton} variante="secundario" icono="calendar-check" href=${p.agendada.url.replace(/^\/#/, '')}>Ver mi visita</${Boton}>`
        : !p.agendada && p.urlReserva ? html`<${Boton} variante="principal" icono="calendar-plus" href=${p.urlReserva.replace(/^\/#/, '')}>Elegir fecha</${Boton}>`
        : !p.agendada ? html`<p class="pub-nota">Unos días antes te escribimos por WhatsApp para que elijas la hora.</p>` : null}
    </div>
  </section>`;
}

// ── Encuesta ───────────────────────────────────────────────────────────────

/** @param {{token:string, d:any, consulta:any}} props */
function Encuesta({ token, d, consulta }) {
  const [enviando, setEnviando] = useState('');
  const [comentario, setComentario] = useState('');
  const [resena, setResena] = useState(false);
  const respuesta = d.encuesta?.respuesta ?? null;

  const responder = async (/** @type {string} */ valor, /** @type {string} */ texto = '') => {
    setEnviando(texto ? 'comentario' : valor);
    const r = await api.publico.responderEncuesta({ token, respuesta: valor, comentario: texto });
    setEnviando('');
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return; }
    if (texto) { setComentario(''); notificar({ tono: 'exito', texto: '¡Gracias! Le pasamos tu comentario al equipo.' }); }
    consulta.recargar();
  };

  const buena = respuesta === 'excelente' || respuesta === 'bien';
  return html`<section class="pub-seccion pub-encuesta" aria-labelledby="pub-encuesta">
    <h2 id="pub-encuesta" class="pub-seccion__titulo">${respuesta ? '¡Gracias por contarnos!' : '¿Cómo te pareció la visita?'}</h2>
    <p class="pub-seccion__intro">${respuesta ? 'Puedes cambiar tu respuesta cuando quieras.' : 'Un toque basta. Nos ayuda a cuidar mejor tu acuario.'}</p>
    <div class="pub-encuesta__opciones" role="group" aria-label="Califica la visita">
      ${RESPUESTAS.map((o) => html`<button type="button" class=${claseSi('pub-opcion', respuesta === o.valor && 'esta-elegida', `pub-opcion--${o.valor}`)}
        aria-pressed=${respuesta === o.valor ? 'true' : 'false'} disabled=${!!enviando} onClick=${() => responder(o.valor)}>
        <${Icono} nombre=${o.icono} tamano=${24} /><span>${o.etiqueta}</span>
      </button>`)}
    </div>
    ${respuesta && html`<div class="pub-encuesta__comentario">
      ${d.encuesta?.comentario
        ? html`<p class="pub-nota">Tu comentario: «${d.encuesta.comentario}»</p>`
        : html`<${Campo} etiqueta=${respuesta === 'mejorable' ? '¿Qué podemos mejorar?' : '¿Quieres contarnos algo más? (opcional)'} tipo="area" valor=${comentario} alCambiar=${setComentario} />
          <${Boton} variante="secundario" deshabilitado=${!comentario.trim()} cargando=${enviando === 'comentario'} alPulsar=${() => responder(respuesta, comentario.trim())}>Enviar comentario</${Boton}>`}
      ${respuesta === 'mejorable' && html`<p class="pub-nota">Lo revisa la coordinación de servicios y te escribimos para resolverlo.</p>`}
    </div>`}
    ${buena && html`<div class="pub-resena">
      <${Icono} nombre="heart" tamano=${24} />
      <div>
        <p class="pub-resena__titulo">¿Nos ayudas con una reseña?</p>
        <p class="pub-nota">Tu opinión ayuda a otras familias acuaristas de Santa Marta a encontrarnos.</p>
      </div>
      <${Boton} variante="secundario" icono="star" alPulsar=${() => setResena(true)}>Dejar una reseña</${Boton}>
    </div>`}
    <${DialogoResena} abierto=${resena} alCerrar=${() => setResena(false)} tienda=${d.tienda} />
  </section>`;
}

/** Reseña en la ficha pública de la tienda (enlace simulado: no sale a internet). @param {{abierto:boolean, alCerrar:() => void, tienda:string}} props */
function DialogoResena({ abierto, alCerrar, tienda }) {
  const [estrellas, setEstrellas] = useState(5);
  const [texto, setTexto] = useState('');
  const publicar = () => {
    alCerrar();
    notificar({ tono: 'exito', texto: '¡Gracias! Tu reseña quedó publicada.' });
  };
  return html`<${Dialogo} abierto=${abierto} titulo=${`Reseña de ${tienda}`} descripcion="Cuéntales a otros acuaristas cómo te fue." alCerrar=${alCerrar}
    acciones=${[{ etiqueta: 'Ahora no', variante: 'secundario', alPulsar: alCerrar }, { etiqueta: 'Publicar reseña', variante: 'principal', alPulsar: publicar }]}>
    <div class="pub-estrellas" role="radiogroup" aria-label="Calificación">
      ${[1, 2, 3, 4, 5].map((n) => html`<button type="button" role="radio" aria-checked=${estrellas === n ? 'true' : 'false'} aria-label=${pluralizar(n, 'estrella')}
        class=${claseSi('pub-estrella', n <= estrellas && 'esta-llena')} onClick=${() => setEstrellas(n)}><${Icono} nombre="star" tamano=${24} /></button>`)}
    </div>
    <${Campo} etiqueta="Tu reseña (opcional)" tipo="area" valor=${texto} alCambiar=${setTexto} marcador="Puntuales, amables y el acuario quedó impecable…" />
  </${Dialogo}>`;
}

