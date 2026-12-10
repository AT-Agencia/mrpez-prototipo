// @ts-check
/**
 * Ficha del cliente junto al hilo (PV-11): quién es, qué compró, sus acuarios, autorizaciones,
 * seguimientos (pausar o reanudar) y enlace a la hoja de vida. Si el contacto no está vinculado a un
 * cliente, permite buscarlo y vincularlo.
 */
import { html } from '../../app/html.js';
import { useState, useEffect } from 'preact/hooks';
import { api } from '../../app/api.js';
import { NOMBRES_SEGMENTO } from '../../contratos/entidades.js';
import { enlace } from '../../app/enrutador.js';
import { formatoPesos, formatoFecha, formatoTelefono, formatoRelativo } from '../../nucleo/formato.js';
import { Boton, Campo, Chip, Icono, ParesValor, notificar } from '../../ui/index.js';
import { CANALES, ESTADOS, puedo, ahora, momento } from './comun.js';

const ETAPAS = { prospecto: 'Prospecto', nuevo: 'Cliente nuevo', activo: 'Cliente activo', 'en-riesgo': 'Alejándose', inactivo: 'Inactivo', baja: 'De baja' };
const SEGMENTOS = NOMBRES_SEGMENTO;

/** @param {any} c consentimiento @param {string} finalidad */
function Autorizacion({ c, finalidad, baja }) {
  const estado = baja ? 'baja' : c?.estado ?? 'sin-registro';
  const t = {
    otorgado: { tono: 'exito', icono: 'circle-check', texto: 'Autorizado' },
    revocado: { tono: 'peligro', icono: 'circle-x', texto: 'Retiró la autorización' },
    baja: { tono: 'peligro', icono: 'bell-off', texto: 'Pidió la baja' },
    'sin-registro': { tono: 'neutro', icono: 'circle-help', texto: 'Sin registro' },
  }[estado] ?? { tono: 'neutro', icono: 'circle-help', texto: 'Sin registro' };
  return html`<li class="conv-ficha__autorizacion"><span>${finalidad}</span><${Chip} tono=${t.tono} icono=${t.icono}>${t.texto}</${Chip}></li>`;
}

/** Vincular el contacto con un cliente existente. @param {{conversacionId: string, alCambiar: () => void}} p */
function Vincular({ conversacionId, alCambiar }) {
  const [texto, setTexto] = useState('');
  const [resultados, setResultados] = useState(/** @type {any[]|null} */ (null));
  useEffect(() => {
    if (texto.trim().length < 2) { setResultados(null); return undefined; }
    const id = setTimeout(async () => {
      const r = await api.busqueda.buscar({ texto, limite: 6 });
      setResultados(r.ok ? (r.datos.grupos.find((g) => g.tipo === 'clientes')?.elementos ?? []) : []);
    }, 250);
    return () => clearTimeout(id);
  }, [texto]);
  const vincular = async (/** @type {any} */ c) => {
    const r = await api.conversaciones.vincularCliente({ conversacionId, clienteId: c.id });
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return; }
    notificar({ tono: 'exito', texto: `Conversación vinculada a ${c.titulo}.` });
    alCambiar();
  };
  return html`<div class="conv-ficha__vincular">
    <${Campo} etiqueta="Buscar cliente para vincular" tipo="buscar" valor=${texto} alCambiar=${setTexto} marcador="Nombre, teléfono o documento" />
    ${resultados && (resultados.length
      ? html`<ul class="conv-ficha__resultados">${resultados.map((c) => html`<li key=${c.id}>
          <button type="button" class="conv-ficha__resultado" onClick=${() => vincular(c)}>
            <span>${c.titulo}</span>${c.subtitulo && html`<span class="conv-ficha__sub">${c.subtitulo}</span>`}
          </button></li>`)}</ul>`
      : html`<p class="conv-ayuda">Ningún cliente coincide. Revisa el nombre o créalo desde Clientes.</p>`)}
  </div>`;
}

/** @param {{d: any, alCambiar: () => void}} props */
export function Contexto({ d, alCambiar }) {
  const cl = d.cliente;
  const contacto = d.contacto;
  const [enCurso, setEnCurso] = useState('');
  const intervenir = async (/** @type {any} */ i, /** @type {'pausar'|'reanudar'} */ accion) => {
    setEnCurso(i.id);
    const r = await api.seguimientos.intervenir({ inscripcionId: i.id, accion, motivo: accion === 'pausar' ? 'Pausado desde la conversación' : undefined });
    setEnCurso('');
    if (!r.ok) { notificar({ tono: 'error', texto: r.error?.codigo === 'NO_DISPONIBLE' ? 'Los seguimientos no están disponibles en este momento.' : r.error.mensaje }); return; }
    notificar({ tono: 'exito', texto: accion === 'pausar' ? `Seguimiento «${i.seguimiento}» en pausa.` : `Seguimiento «${i.seguimiento}» reanudado.` });
    alCambiar();
  };

  const datosContacto = html`<section class="conv-ficha__bloque">
    <h3 class="conv-ficha__titulo">Contacto</h3>
    <${ParesValor} pares=${[
      { etiqueta: 'Canal', valor: CANALES[contacto?.canal]?.etiqueta ?? '—' },
      { etiqueta: contacto?.telefono ? 'Teléfono' : 'Usuario', valor: contacto?.telefono ? formatoTelefono(contacto.telefono) : contacto?.nombreVisible ?? contacto?.identificador ?? '—' },
    ]} />
    ${contacto?.sinWhatsapp && html`<p class="conv-ayuda es-aviso"><${Icono} nombre="circle-alert" tamano=${16} />Este número no tiene WhatsApp.</p>`}
  </section>`;

  if (!cl) {
    return html`<div class="conv-ficha__cuerpo">
      <section class="conv-ficha__bloque">
        <h3 class="conv-ficha__titulo">Sin cliente vinculado</h3>
        <p class="conv-ayuda">Este contacto todavía no está asociado a un cliente de la tienda. Vincúlalo para ver sus compras y seguimientos.</p>
        ${puedo('conversaciones.asignar') && html`<${Vincular} conversacionId=${d.conversacion.id} alCambiar=${alCambiar} />`}
      </section>
      ${datosContacto}
    </div>`;
  }

  const pares = [
    { etiqueta: 'Cliente desde', valor: cl.clienteDesde ? formatoFecha(cl.clienteDesde) : '—' },
    { etiqueta: 'Compras en 12 meses', valor: String(cl.compras12m ?? 0) },
    ...(cl.valor12m != null ? [{ etiqueta: 'Valor en 12 meses', valor: formatoPesos(cl.valor12m) }] : []),
    ...(cl.barrio ? [{ etiqueta: 'Barrio', valor: cl.barrio }] : []),
  ];
  return html`<div class="conv-ficha__cuerpo">
    <section class="conv-ficha__bloque">
      <p class="conv-ficha__nombre">${cl.nombre}</p>
      <p class="conv-ficha__marcas">
        ${cl.etapa && html`<${Chip} tono="info">${ETAPAS[cl.etapa] ?? cl.etapa}</${Chip}>`}
        ${cl.segmento && html`<${Chip}>${SEGMENTOS[cl.segmento] ?? cl.segmento}</${Chip}>`}
      </p>
      <${ParesValor} pares=${pares} />
      <a class="conv-ficha__enlace" href=${enlace(`/clientes/${cl.id}`)}><${Icono} nombre="external-link" tamano=${16} />Ver hoja de vida</a>
    </section>

    ${cl.ultimaCompra && html`<section class="conv-ficha__bloque">
      <h3 class="conv-ficha__titulo">Última compra</h3>
      <p>${formatoFecha(cl.ultimaCompra.fecha)}${cl.ultimaCompra.total != null ? ` · ${formatoPesos(cl.ultimaCompra.total)}` : ''}</p>
      ${cl.ultimaCompra.productos?.length > 0 && html`<p class="conv-ficha__sub">${cl.ultimaCompra.productos.join(', ')}</p>`}
    </section>`}

    ${(cl.acuarios?.length > 0 || cl.proximaCita) && html`<section class="conv-ficha__bloque">
      <h3 class="conv-ficha__titulo">Acuarios y visitas</h3>
      ${cl.acuarios?.length > 0 && html`<ul class="conv-ficha__lista">${cl.acuarios.map((a) => html`<li key=${a.id}><${Icono} nombre="fish" tamano=${16} />${a.nombre}${a.litros ? ` · ${a.litros} L` : ''}</li>`)}</ul>`}
      ${cl.proximaCita && html`<p class="conv-ficha__sub"><${Icono} nombre="calendar-clock" tamano=${16} />${cl.proximaCita.servicio} ${momento(cl.proximaCita.inicio)}</p>`}
    </section>`}

    <section class="conv-ficha__bloque">
      <h3 class="conv-ficha__titulo">Autorizaciones</h3>
      <ul class="conv-ficha__autorizaciones">
        <${Autorizacion} finalidad="Mensajes de servicio" c=${cl.consentimientos?.servicio} baja=${cl.baja === 'todo'} />
        <${Autorizacion} finalidad="Promociones" c=${cl.consentimientos?.promociones} baja=${cl.baja === 'todo' || cl.baja === 'promociones'} />
      </ul>
    </section>

    <section class="conv-ficha__bloque">
      <h3 class="conv-ficha__titulo">Seguimientos</h3>
      ${cl.inscripciones?.length
        ? html`<ul class="conv-ficha__seguimientos">${cl.inscripciones.map((i) => html`<li key=${i.id} class="conv-ficha__seguimiento">
            <span class="conv-ficha__seg-textos">
              <span>${i.seguimiento}</span>
              <span class="conv-ficha__sub">${i.estado === 'pausada'
                ? (i.pausadaPor === 'respuesta' ? 'En pausa porque el cliente respondió' : 'En pausa')
                : i.proximoPasoEn ? `Próximo mensaje ${momento(i.proximoPasoEn)}` : 'Activo'}</span>
            </span>
            ${puedo('seguimientos.intervenir') && html`<${Boton} tamano="sm" variante="secundario" icono=${i.estado === 'pausada' ? 'circle-play' : 'circle-pause'}
              cargando=${enCurso === i.id} alPulsar=${() => intervenir(i, i.estado === 'pausada' ? 'reanudar' : 'pausar')}>${i.estado === 'pausada' ? 'Reanudar' : 'Pausar'}</${Boton}>`}
          </li>`)}</ul>`
        : html`<p class="conv-ayuda">No está en ningún seguimiento activo.</p>`}
    </section>

    ${datosContacto}

    ${d.otrasConversaciones?.length > 0 && html`<section class="conv-ficha__bloque">
      <h3 class="conv-ficha__titulo">Otras conversaciones</h3>
      <ul class="conv-ficha__lista">${d.otrasConversaciones.slice(0, 5).map((o) => html`<li key=${o.id}>
        <a href=${enlace(`/conversaciones/${o.id}`)}><${Icono} nombre=${CANALES[o.canal]?.icono ?? 'message-circle'} tamano=${16} />${CANALES[o.canal]?.etiqueta ?? 'Mensaje'}</a>
        <span class="conv-ficha__sub">${ESTADOS[o.estado]?.etiqueta ?? ''} · ${formatoRelativo(o.ultimoMensajeEn, ahora())}</span>
      </li>`)}</ul>
    </section>`}
  </div>`;
}
