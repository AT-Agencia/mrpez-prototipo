// @ts-check
/**
 * Hoja de vida en panel lateral (PV-10). La usa la lista de clientes y puede montarla cualquier
 * sección que necesite ver un cliente sin salir de su pantalla:
 *
 *   import { PanelCliente } from '../clientes/panel-cliente.js';
 *   html`<${PanelCliente} clienteId=${id} abierto=${!!id} alCerrar=${() => …} />`
 */
import { html } from '../../app/html.js';
import { useRef } from 'preact/hooks';
import { usarConsulta } from '../../app/api.js';
import { usarEstilos } from '../../app/estilos.js';
import { formatoPesos, formatoFecha, formatoTelefono, pluralizar } from '../../nucleo/formato.js';
import { Panel, Boton, ParesValor, SegunConsulta, Esqueleto, Aviso, Icono, Vacio } from '../../ui/index.js';
import { ChipEtapa, ChipSegmento, ChipAutorizacion, permite } from './comun.js';
import { TIPOS_LINEA } from '../../ui/index.js';
import { hrefDe } from '../../ui/util.js';

/** @param {{clienteId: string|null|undefined, abierto: boolean, alCerrar: () => void}} p */
export function PanelCliente({ clienteId, abierto, alCerrar }) {
  usarEstilos(import.meta.url, './clientes.css');
  // Conserva el último cliente para que el panel se cierre con su animación y su contenido.
  const ultimo = useRef(/** @type {string|null} */ (null));
  if (clienteId) ultimo.current = clienteId;
  if (!ultimo.current) return null;
  return html`<${Contenido} clienteId=${ultimo.current} abierto=${abierto && !!clienteId} alCerrar=${alCerrar} />`;
}

/** @param {{clienteId: string, abierto: boolean, alCerrar: () => void}} p */
function Contenido({ clienteId, abierto, alCerrar }) {
  const ficha = usarConsulta('clientes.obtener', { id: clienteId });
  const linea = usarConsulta('clientes.lineaDeTiempo', { id: clienteId, porPagina: 4 });
  const d = ficha.datos.value;
  const verValor = permite('clientes.ver-valor');
  const titulo = d?.cliente?.nombre ?? 'Cliente';
  return html`<${Panel} abierto=${abierto} titulo=${titulo} alCerrar=${alCerrar}
    subtitulo=${d?.telefono ? formatoTelefono(d.telefono) : undefined}
    enlaceCompleto=${`/clientes/${clienteId}`}
    pie=${d?.cliente && !d.fusionadaEn && html`<div class="cli-panel__pie">
      <${Boton} variante="secundario" soloIcono icono="message-circle" etiqueta="Escribir" href=${d.conversaciones?.[0] ? `/conversaciones/${d.conversaciones[0].id}` : '/conversaciones'} />
      <${Boton} variante="secundario" soloIcono icono="calendar-plus" etiqueta="Agendar" href=${`/servicios/agenda?cliente=${clienteId}`} />
      <${Boton} variante="principal" iconoFinal="arrow-right" href=${`/clientes/${clienteId}`} clase="cli-panel__principal">Ver hoja de vida</${Boton}>
    </div>`}>
    ${html`<${SegunConsulta} consulta=${ficha} esqueleto=${html`<${Esqueleto} forma="tarjeta" filas=${5} />`}>
      ${(datos) => datos.fusionadaEn
        ? html`<${Vacio} compacto ilustracion="burbujas" titulo="Esta ficha se unió a otra"
            texto=${`Ahora su información está en la hoja de vida de ${datos.fusionadaEn.nombre}.`}
            accion=${{ etiqueta: 'Abrir esa hoja de vida', href: `/clientes/${datos.fusionadaEn.id}` }} />`
        : html`<div class="cli-panel">
          <div class="cli-chips">
            <${ChipEtapa} etapa=${datos.resumen.etapa} />
            ${verValor && html`<${ChipSegmento} segmento=${datos.resumen.segmento} />`}
          </div>
          <div class="cli-chips">
            <${ChipAutorizacion} proposito="servicio" nivel=${datos.consentimiento.servicio} />
            <${ChipAutorizacion} proposito="promociones" nivel=${datos.consentimiento.promociones} />
          </div>
          ${datos.proximaAccion && html`<section class="cli-sugerencia cli-sugerencia--compacta" aria-label="Próxima acción sugerida">
            <span class="cli-sugerencia__icono"><${Icono} nombre="sparkles" tamano=${20} /></span>
            <div class="cli-sugerencia__textos">
              <p class="cli-sugerencia__titulo">Próxima acción sugerida</p>
              <p class="cli-sugerencia__texto">${datos.proximaAccion.texto}</p>
              ${datos.proximaAccion.accion?.ruta && html`<a class="cli-enlace" href=${hrefDe(datos.proximaAccion.accion.ruta)}>${datos.proximaAccion.accion.etiqueta}</a>`}
            </div>
          </section>`}
          <${ParesValor} columnas=${2} pares=${[
            { etiqueta: 'Última compra', valor: datos.resumen.ultimaCompra ? formatoFecha(datos.resumen.ultimaCompra, 'corta') : 'Sin compras' },
            verValor ? { etiqueta: 'Valor 12 meses', valor: html`<span class="cli-cifra">${formatoPesos(datos.resumen.valor12m)}</span>` } : { etiqueta: 'Compras 12 meses', valor: datos.resumen.compras12m },
            { etiqueta: 'Acuarios', valor: datos.acuarios.length ? datos.acuarios.map((a) => `${a.nombre} (${a.litros} L)`).join(', ') : 'Ninguno registrado' },
            { etiqueta: 'Barrio', valor: datos.cliente.barrio ?? 'Sin dato' },
            { etiqueta: 'Responsable', valor: datos.responsable?.nombre ?? 'Sin responsable' },
            { etiqueta: 'Mensajes', valor: datos.mensajesTotal ? `${datos.mensajesTotal} en total` : 'Sin mensajes' },
          ]} />
          ${datos.inscripcionesActivas.length > 0 && html`<p class="cli-panel__dato"><${Icono} nombre="git-branch" tamano=${16} />
            En ${datos.inscripcionesActivas.map((i) => i.seguimiento?.nombre).filter(Boolean).join(', ')}</p>`}
          ${datos.bonosVigentes.length > 0 && html`<p class="cli-panel__dato"><${Icono} nombre="ticket-percent" tamano=${16} />
            ${pluralizar(datos.bonosVigentes.length, 'bono vigente', 'bonos vigentes')}: ${datos.bonosVigentes.map((b) => `${b.porcentaje} % hasta el ${formatoFecha(b.validoHasta, 'corta')}`).join(' · ')}</p>`}
          <section class="cli-panel__seccion" aria-labelledby="cli-panel-reciente">
            <h3 id="cli-panel-reciente" class="cli-panel__subtitulo">Lo más reciente</h3>
            ${linea.estado.value === 'error' ? html`<p class="cli-tenue">No pudimos traer la actividad reciente.</p>`
              : !linea.datos.value ? html`<${Esqueleto} forma="lista" filas=${3} />`
              : linea.datos.value.elementos.length === 0 ? html`<p class="cli-tenue">Todavía no hay actividad registrada.</p>`
              : html`<ul class="cli-reciente">${linea.datos.value.elementos.map((e, i) => html`<li key=${i} class="cli-reciente__item">
                  <span class="cli-reciente__icono"><${Icono} nombre=${TIPOS_LINEA[e.tipo]?.icono || 'circle'} tamano=${16} /></span>
                  <span class="cli-reciente__textos">
                    ${e.enlace ? html`<a href=${hrefDe(e.enlace)}>${e.titulo}</a>` : html`<span>${e.titulo}</span>`}
                    <span class="cli-tenue">${formatoFecha(e.instante, 'corta')}</span>
                  </span>
                </li>`)}</ul>`}
          </section>
        </div>`}
    </${SegunConsulta}>`}
  </${Panel}>`;
}

export default PanelCliente;
