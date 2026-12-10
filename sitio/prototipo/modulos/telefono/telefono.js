// @ts-check
/**
 * Teléfono simulado del cliente (PV-11). Lo monta el panel de demostración (`app/demo/panel.js`).
 *
 * Es un cliente más del conector ATIA: lo que se escribe entra como mensaje del cliente por WhatsApp
 * (`telefono.escribir`) y los botones de respuesta rápida como `telefono.pulsarBoton`. Solo muestra lo
 * que ya fue entregado al teléfono; los botones de enlace abren la página pública (`#/p/...`).
 */
import { html } from '../../app/html.js';
import { useState, useEffect, useRef } from 'preact/hooks';
import { usarConsulta, api } from '../../app/api.js';
import { usarEstilos } from '../../app/estilos.js';
import { navegar } from '../../app/enrutador.js';
import { formatoTelefono, formatoFecha } from '../../nucleo/formato.js';
import { diaCivil } from '../../nucleo/tiempo.js';
import { Boton, Selector, Icono, Burbuja, Esqueleto, ErrorCarga, Vacio, notificar } from '../../ui/index.js';

usarEstilos(import.meta.url, './telefono.css');

/** Destino interno de un botón de enlace (`/#/p/reporte/x` → `/p/reporte/x`). @param {string} valor */
const destinoDe = (valor) => String(valor || '').replace(/^\/?#/, '');

/** @param {{contactoId: string}} props */
function Hilo({ contactoId }) {
  const consulta = usarConsulta('telefono.hilo', { contactoId });
  const caja = useRef(/** @type {HTMLDivElement|null} */ (null));
  const lista = consulta.datos.value;
  const ultimo = lista?.[lista.length - 1];
  useEffect(() => { const el = caja.current; if (el) el.scrollTop = el.scrollHeight; }, [ultimo?.id, ultimo?.estado]);

  const pulsar = async (/** @type {any} */ m, /** @type {any} */ b) => {
    if (b.tipo === 'enlace') {
      const destino = destinoDe(b.valor);
      if (destino.startsWith('/')) navegar(destino);
      return;
    }
    const r = await api.telefono.pulsarBoton({ mensajeId: m.id, boton: b.texto });
    if (!r.ok) notificar({ tono: 'error', texto: r.error.mensaje });
  };

  if (consulta.estado.value === 'error') return html`<div class="tel-hilo"><${ErrorCarga} mensaje=${consulta.error.value?.mensaje} alReintentar=${() => consulta.recargar()} /></div>`;
  if (!lista) return html`<div class="tel-hilo" aria-busy="true"><${Esqueleto} forma="lista" filas=${4} /></div>`;
  if (!lista.length) return html`<div class="tel-hilo"><${Vacio} compacto ilustracion="burbujas" titulo="Sin mensajes" texto="Escribe como si fueras el cliente." /></div>`;
  let dia = '';
  return html`<div class="tel-hilo" ref=${caja} role="log" aria-label="Mensajes en el teléfono" tabindex="0">
    ${lista.map((m) => {
      const d = diaCivil(m.vistoEn);
      const sep = d !== dia;
      dia = d;
      return html`<div class="tel-mensaje" key=${m.id}>
        ${sep && html`<p class="tel-dia"><span>${formatoFecha(m.vistoEn, 'dia')}</span></p>`}
        <${Burbuja} mensaje=${m} vista="cliente" alPulsarBoton=${(b) => pulsar(m, b)} />
      </div>`;
    })}
  </div>`;
}

/** @param {{alCerrar: () => void}} props */
export default function Telefono({ alCerrar }) {
  const contactos = usarConsulta('telefono.contactos', {});
  const [contactoId, setContactoId] = useState('');
  const [texto, setTexto] = useState('');
  const [enCurso, setEnCurso] = useState(false);
  const lista = contactos.datos.value;
  useEffect(() => { if (!contactoId && lista?.length) setContactoId(lista[0].contactoId); }, [lista]);
  const actual = lista?.find((c) => c.contactoId === contactoId) ?? null;

  const enviar = async () => {
    const limpio = texto.trim();
    if (!limpio || !contactoId) return;
    setEnCurso(true);
    const r = await api.telefono.escribir({ contactoId, texto: limpio });
    setEnCurso(false);
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return; }
    setTexto('');
  };

  return html`<div class="tel">
    <header class="tel-cabecera">
      <div class="tel-cabecera__fila">
        <span class="tel-cabecera__titulo"><${Icono} nombre="smartphone" tamano=${20} />Teléfono del cliente</span>
        <span class="tel-simulado">simulado</span>
        <${Boton} variante="discreto" tamano="sm" soloIcono icono="x" etiqueta="Cerrar el teléfono" alPulsar=${alCerrar} />
      </div>
      ${lista && lista.length > 0 && html`<${Selector} etiqueta="Cliente que escribe" etiquetaOculta buscable valor=${contactoId} alCambiar=${setContactoId}
        opciones=${lista.map((c) => ({ valor: c.contactoId, etiqueta: c.nombre, descripcion: c.telefono ? formatoTelefono(c.telefono) : undefined }))} />`}
    </header>
    ${contactos.estado.value === 'error'
      ? html`<div class="tel-hilo"><${ErrorCarga} mensaje=${contactos.error.value?.mensaje} alReintentar=${() => contactos.recargar()} /></div>`
      : !lista
        ? html`<div class="tel-hilo" aria-busy="true"><${Esqueleto} forma="lista" filas=${4} /></div>`
        : !lista.length
          ? html`<div class="tel-hilo"><${Vacio} compacto ilustracion="burbujas" titulo="No hay clientes con WhatsApp" texto="Cuando un cliente tenga una conversación por WhatsApp podrás escribir desde su teléfono." /></div>`
          : contactoId && html`<${Hilo} key=${contactoId} contactoId=${contactoId} />`}
    <form class="tel-redactor" onSubmit=${(e) => { e.preventDefault(); enviar(); }}>
      <label class="sr-only" for="tel-texto">Mensaje como ${actual?.nombre ?? 'cliente'}</label>
      <input id="tel-texto" class="tel-redactor__campo" type="text" value=${texto} onInput=${(e) => setTexto(e.currentTarget.value)}
        placeholder="Escribe como el cliente" autocomplete="off" disabled=${!contactoId} maxlength="1000" />
      <button type="submit" class="tel-redactor__enviar" disabled=${!texto.trim() || enCurso} aria-label="Enviar">
        <${Icono} nombre="send" tamano=${20} />
      </button>
    </form>
    <p class="tel-pie">Para pedir la baja escribe BAJA.</p>
  </div>`;
}
