// @ts-check
/**
 * Responder sin salir de Hoy (PV-19): panel con los últimos mensajes de la conversación, la
 * sugerencia del asistente (que la persona acepta o edita) y el compositor de texto libre mientras
 * la ventana de 24 horas está abierta. Fuera de ella, lleva a la conversación para usar una plantilla.
 */
import { html } from '../../app/html.js';
import { useRef, useState, useEffect } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { Panel, Burbuja, Boton, Campo, Chip, Aviso, Esqueleto, ErrorCarga, Icono, notificar } from '../../ui/index.js';
import { ahora, cuentaAtras, permite } from './comun.js';

/** @param {{conversacionId: string|null, alCerrar: () => void}} p */
export function PanelConversacion({ conversacionId, alCerrar }) {
  const ultimo = useRef(/** @type {string|null} */ (null));
  if (conversacionId) ultimo.current = conversacionId;
  if (!ultimo.current) return null;
  return html`<${Contenido} id=${ultimo.current} abierto=${!!conversacionId} alCerrar=${alCerrar} />`;
}

/** @param {{id: string, abierto: boolean, alCerrar: () => void}} p */
function Contenido({ id, abierto, alCerrar }) {
  const conv = usarConsulta('conversaciones.obtener', { id });
  const mensajes = usarConsulta('conversaciones.mensajes', { conversacionId: id, limite: 8 });
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const hilo = useRef(/** @type {HTMLDivElement|null} */ (null));
  useEffect(() => { setTexto(''); }, [id]);
  const d = conv.datos.value?.conversacion?.id === id ? conv.datos.value : null;
  const lista = mensajes.datos.value ?? [];
  const nombre = d?.cliente?.nombre ?? d?.contacto?.nombreVisible ?? d?.contacto?.identificador ?? 'Conversación';
  const reloj = d ? cuentaAtras(d.ventana, ahora()) : null;
  const puedeResponder = permiteResponder(d);
  const sugerencia = d?.sugerencia?.texto ?? null;
  // Lo último que escribió el cliente es lo que importa: el hilo abre mostrando el final.
  useEffect(() => { if (abierto && d && lista.length) hilo.current?.lastElementChild?.scrollIntoView({ block: 'nearest' }); }, [abierto, !!d, lista.length, id]);

  const enviar = async () => {
    const limpio = texto.trim();
    if (!limpio) { notificar({ tono: 'error', texto: 'Escribe la respuesta.' }); return; }
    setEnviando(true);
    const r = await api.conversaciones.responder({ conversacionId: id, texto: limpio });
    setEnviando(false);
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return; }
    setTexto('');
    notificar({ tono: 'exito', texto: `Respuesta enviada a ${nombre}.` });
    alCerrar();
  };

  const cuerpo = () => {
    if (conv.estado.value === 'error') return html`<${ErrorCarga} mensaje=${conv.error.value?.mensaje} alReintentar=${() => conv.recargar()} />`;
    if (!d) return html`<${Esqueleto} forma="lista" filas=${4} />`;
    return html`<div class="hoy-panel-conv">
      <div class="hoy-panel-conv__estado">
        <${Chip} tono=${reloj.tono === 'neutro' ? (reloj.abierta ? 'info' : 'neutro') : reloj.tono} icono=${reloj.abierta ? 'timer' : 'lock'}>${reloj.texto}</${Chip}>
        ${d.conversacion.resumen && html`<p class="hoy-tenue">${d.conversacion.resumen}</p>`}
      </div>
      <div ref=${hilo} class="hoy-panel-conv__hilo" role="log" aria-label=${`Últimos mensajes con ${nombre}`}>
        ${lista.map((/** @type {any} */ m) => html`<${Burbuja} key=${m.id} mensaje=${m} vista="equipo" seguimientoNombre=${m.seguimientoNombre} autorNombre=${m.autorNombre} />`)}
      </div>
      ${reloj.abierta && puedeResponder && html`<div class="hoy-panel-conv__compositor">
        ${sugerencia && !texto && html`<div class="hoy-asistente hoy-asistente--compacto">
          <span class="hoy-asistente__icono"><${Icono} nombre="sparkles" tamano=${16} /></span>
          <div><p class="hoy-asistente__titulo">Sugerencia del asistente</p><p>${sugerencia}</p>
            <${Boton} tamano="sm" icono="pencil" alPulsar=${() => setTexto(sugerencia)}>Usar y editar</${Boton}></div>
        </div>`}
        <${Campo} etiqueta="Tu respuesta" tipo="area" filas=${3} valor=${texto} alCambiar=${setTexto} marcador="Escribe la respuesta" />
      </div>`}
      ${!reloj.abierta && html`<${Aviso} tono="info" accion=${{ etiqueta: 'Abrir conversación', href: `/conversaciones/${id}` }}>La ventana de 24 horas está cerrada: solo puedes escribir con una plantilla aprobada.</${Aviso}>`}
      ${reloj.abierta && !puedeResponder && html`<${Aviso} tono="info">Tu rol puede leer la conversación; la responde atención.</${Aviso}>`}
    </div>`;
  };

  return html`<${Panel} abierto=${abierto} titulo=${nombre} subtitulo=${d ? canalDe(d.conversacion.canal) : ''} alCerrar=${alCerrar} enlaceCompleto=${`/conversaciones/${id}`} ancho=${480}
    pie=${d && reloj?.abierta && puedeResponder ? html`<div class="hoy-fila-botones hoy-fila-botones--fin">
      <${Boton} variante="discreto" alPulsar=${alCerrar}>Cerrar</${Boton}>
      <${Boton} variante="principal" icono="send" cargando=${enviando} alPulsar=${enviar}>Enviar respuesta</${Boton}>
    </div>` : null}>
    ${cuerpo()}
  </${Panel}>`;
}

/** @param {string} canal */
const canalDe = (canal) => ({ whatsapp: 'WhatsApp', messenger: 'Messenger', instagram: 'Instagram' })[canal] ?? canal;

/** ¿Se puede escribir texto libre? (rol y reglas del canal) @param {any} d */
const permiteResponder = (d) => !!d && permite('conversaciones.responder') && d.decisiones?.texto?.resultado !== 'bloquear';
