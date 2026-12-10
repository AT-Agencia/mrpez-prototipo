// @ts-check
/**
 * Preguntas a los datos (PV-18): caja con sugerencias que responde con un catálogo cerrado de cifras
 * (`asistente.preguntar`). Muestra la cifra, su comparación, la serie de 12 semanas y el enlace a la
 * lista. Si no entiende la pregunta, lo dice y propone otras. El asistente interpreta; la cifra sale del
 * núcleo de indicadores.
 */
import { html } from '../../app/html.js';
import { useState } from 'preact/hooks';
import { api } from '../../app/api.js';
import { navegar } from '../../app/enrutador.js';
import { Boton, Campo, Icono, Cifra, Esqueleto, GraficoLineas } from '../../ui/index.js';
import { formatoValor } from '../../ui/util.js';

const INICIALES = ['¿Cuánto vendimos el mes pasado?', '¿Cuánto vendió la postventa este mes?', '¿Cuántos clientes están en riesgo?', '¿Se están entregando los mensajes?'];

export function Preguntas() {
  const [texto, setTexto] = useState('');
  const [estado, setEstado] = useState(/** @type {'reposo'|'cargando'|'listo'|'error'} */ ('reposo'));
  const [r, setR] = useState(/** @type {any} */ (null));
  const [pregunta, setPregunta] = useState('');
  const preguntar = async (/** @type {string} */ t) => {
    const limpio = t.trim();
    if (!limpio) return;
    setTexto(limpio); setPregunta(limpio); setEstado('cargando');
    const res = await api.asistente.preguntar({ texto: limpio });
    if (!res.ok) { setR({ error: res.error.mensaje }); setEstado('error'); return; }
    setR(res.datos); setEstado('listo');
  };
  const sugerencias = r?.sinRespuesta ? (r.sugerencias ?? []) : INICIALES;
  return html`<section class="res-tarjeta res-preguntas" aria-labelledby="res-t-preguntas">
    <header class="res-tarjeta__cabecera">
      <h2 id="res-t-preguntas" class="res-tarjeta__titulo"><${Icono} nombre="message-circle" tamano=${20} />Pregúntale a tus datos</h2>
    </header>
    <form class="res-preguntas__forma" role="search" onSubmit=${(/** @type {Event} */ e) => { e.preventDefault(); preguntar(texto); }}>
      <div class="res-preguntas__campo"><${Campo} etiqueta="Tu pregunta" tipo="buscar" valor=${texto} alCambiar=${setTexto} marcador="Por ejemplo: ¿cuántos clientes nuevos llegaron este mes?" /></div>
      <${Boton} variante="principal" tipo="submit" cargando=${estado === 'cargando'} icono="arrow-right">Preguntar</${Boton}>
    </form>
    <div class="res-preguntas__sugerencias" aria-label="Preguntas sugeridas">
      ${sugerencias.map((/** @type {string} */ s) => html`<button key=${s} type="button" class="res-sugerencia" onClick=${() => preguntar(s)}>${s}</button>`)}
    </div>
    <div aria-live="polite" class="res-preguntas__respuesta">
      ${estado === 'cargando' && html`<${Esqueleto} forma="texto" filas=${3} />`}
      ${estado === 'error' && html`<p class="res-preguntas__no">${r?.error ?? 'No pude responder ahora.'} <button type="button" class="res-enlace-boton" onClick=${() => preguntar(pregunta)}>Reintentar</button></p>`}
      ${estado === 'listo' && r?.sinRespuesta && html`<p class="res-preguntas__no"><${Icono} nombre="circle-help" tamano=${20} /><span>${r.mensaje}</span></p>`}
      ${estado === 'listo' && !r?.sinRespuesta && r?.respuesta && html`<${Respuesta} r=${r} />`}
    </div>
  </section>`;
}

/** @param {{r: any}} p */
function Respuesta({ r }) {
  const res = r.respuesta;
  const v = res.comparacion?.variacion?.relativa;
  return html`<article class="res-respuesta">
    <div class="res-respuesta__cifras">
      <p class="res-respuesta__interpretacion">Entendí: <strong>${r.interpretacion.texto}</strong></p>
      <p class="res-respuesta__valor">${res.valor == null ? 'Sin datos' : html`<${Cifra} valor=${res.valor} formato=${res.formato} />`}</p>
      ${res.comparacion && html`<p class="res-respuesta__comparacion">${res.comparacion.texto}${v != null ? html` · <strong class=${v >= 0 ? 'es-sube' : 'es-baja'}>${v >= 0 ? '+' : '−'}${formatoValor(Math.abs(v), 'porcentaje')}</strong>` : ''}</p>`}
      <p class="res-respuesta__frase">${res.frase}</p>
      ${res.basadoEn && html`<p class="res-tenue res-respuesta__base">${res.basadoEn}</p>`}
      ${r.enlace && html`<${Boton} variante="secundario" tamano="sm" iconoFinal="arrow-right" alPulsar=${() => navegar(r.enlace)}>Ver la lista</${Boton}>`}
    </div>
    ${res.serie?.length > 1 && html`<div class="res-respuesta__grafico">
      <${GraficoLineas} titulo="Últimas 12 semanas" formato=${res.formato} alto=${180} area
        series=${[{ nombre: r.interpretacion.metrica, puntos: res.serie, estilo: 'principal' }]} />
    </div>`}
  </article>`;
}
