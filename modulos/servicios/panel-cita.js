// @ts-check
/**
 * Panel lateral de una visita (PV-14): cliente, acuarios, dirección verificada, estado, mensajes,
 * historial y acciones confirmar, reprogramar y cancelar con motivo.
 */
import { html } from '../../app/html.js';
import { useState } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { diferenciaMinutos } from '../../nucleo/tiempo.js';
import { formatoFecha, formatoHora, formatoPesos } from '../../nucleo/formato.js';
import {
  Panel, Boton, ParesValor, Aviso, Esqueleto, ErrorCarga, Chip, Icono, LineaDeTiempo, notificar,
} from '../../ui/index.js';
import { ChipCita, ORIGEN_CITA, FINANCIACION, permite, textoDuracion } from './comun.js';
import { DialogoReprogramar, DialogoCancelar } from './dialogos.js';

const CAMBIABLES = ['reservada', 'confirmada'];
const ESTADO_MENSAJE = {
  programado: 'Programado', retenido: 'Retenido', 'en-cola': 'En cola', aceptado: 'Aceptado', enviado: 'Enviado', entregado: 'Entregado', leido: 'Leído',
  fallido: 'No se pudo enviar', 'fallido-definitivo': 'No se pudo enviar', cancelado: 'No se envió', 'envio-asistido': 'Envío asistido', recibido: 'Recibido',
};

/** @param {{citaId: string|null, alCerrar: () => void, tecnicos: any[]}} p */
export function PanelCita({ citaId, alCerrar, tecnicos }) {
  const consulta = usarConsulta(citaId ? 'agenda.cita' : 'sesion.personas', citaId ? { id: citaId } : {});
  const [dialogo, setDialogo] = useState(/** @type {null|'reprogramar'|'cancelar'} */ (null));
  const [confirmando, setConfirmando] = useState(false);
  const d = citaId ? consulta.datos.value : null;
  const cita = d?.cita?.id === citaId ? d.cita : null;
  const agendar = cita && permite('servicios.agendar', cita);

  const confirmar = async () => {
    setConfirmando(true);
    const r = await api.agenda.confirmar({ citaId: cita.id });
    setConfirmando(false);
    notificar(r.ok ? { tono: 'exito', texto: `Visita de ${cita.cliente?.nombre} confirmada.` } : { tono: 'error', texto: r.error.mensaje });
  };

  const cuerpo = () => {
    if (consulta.estado.value === 'error') return html`<${ErrorCarga} mensaje=${consulta.error.value?.mensaje} alReintentar=${() => consulta.recargar()} />`;
    if (!cita) return html`<${Esqueleto} forma="texto" filas=${6} />`;
    const { cliente, acuarios, tecnico, mensajes, reporte, historial, elegibilidad, beneficio, plan, enlace, conflictos, cambioCliente } = d;
    return html`<div class="srv-panel">
      <div class="srv-panel__estado">
        <${ChipCita} estado=${cita.estado} />
        <span class="srv-tenue">${ORIGEN_CITA[cita.origen] ?? ''}</span>
      </div>
      <p class="srv-panel__cuando">
        <strong>${formatoFecha(cita.inicio, 'larga')}</strong>
        <span>${formatoHora(cita.inicio)} a ${formatoHora(cita.fin)} · ${textoDuracion(diferenciaMinutos(cita.inicio, cita.fin))}</span>
      </p>
      ${conflictos?.map((c) => html`<${Aviso} tono="aviso">${c.texto}</${Aviso}>`)}
      ${cita.estado === 'cancelada' && cita.motivo && html`<${Aviso} tono="info" titulo="Motivo de la cancelación">${cita.motivo}</${Aviso}>`}
      ${cita.estado === 'fallida' && html`<${Aviso} tono="peligro" titulo="Visita fallida">${cita.motivo || 'Sin motivo registrado'}</${Aviso}>`}
      <${ParesValor} pares=${[
        { etiqueta: 'Servicio', valor: cita.tipoServicio?.nombre ?? '—' },
        { etiqueta: 'Técnico', valor: tecnico?.nombre ?? 'Sin asignar' },
        { etiqueta: 'Cliente', valor: html`<a href=${`#/clientes/${cliente?.id}`}>${cliente?.nombre}</a>` },
        { etiqueta: 'Dirección', valor: html`<span class="srv-direccion">${cita.direccion || cliente?.direccion || 'Sin dirección'}
          <${Chip} tono=${elegibilidad.estado === 'elegible' ? 'exito' : 'aviso'} icono=${elegibilidad.estado === 'elegible' ? 'map-pinned' : 'map-pin'}>${elegibilidad.texto}</${Chip}></span>` },
        { etiqueta: 'Zona', valor: cita.zona?.nombre ?? '—' },
        { etiqueta: 'Cobro', valor: cita.financiacion === 'pagada' ? `${formatoPesos(cita.valor)} · ${FINANCIACION.pagada}` : FINANCIACION[cita.financiacion] ?? '—' },
      ]} />
      <section class="srv-panel__seccion" aria-labelledby="srv-panel-acuarios">
        <h3 id="srv-panel-acuarios" class="srv-panel__subtitulo">${acuarios.length === 1 ? 'Acuario' : 'Acuarios'}</h3>
        ${acuarios.length ? html`<ul class="srv-panel__acuarios">${acuarios.map((a) => html`<li key=${a.id}>
          <${Icono} nombre="fish" tamano=${16} /><span><a href=${`#/clientes/${cliente?.id}/acuarios`}><strong>${a.nombre}</strong></a> · ${a.litros ? `${a.litros} L` : 'sin medida'}${a.filtracion ? ` · ${a.filtracion}` : ''}</span></li>`)}</ul>`
          : html`<p class="srv-tenue">Visita sin acuario asociado.</p>`}
        ${beneficio && html`<p class="srv-tenue">Mantenimiento incluido por el kit (vence el ${formatoFecha(beneficio.validoHasta, 'larga')}).</p>`}
        ${plan && html`<p class="srv-tenue">Plan cada ${plan.frecuenciaDias} días.${plan.cupoRetenidoHasta ? ` Cupo apartado hasta las ${formatoHora(plan.cupoRetenidoHasta)} del ${formatoFecha(plan.cupoRetenidoHasta, 'larga')}.` : ''}</p>`}
      </section>
      ${CAMBIABLES.includes(cita.estado) && html`<p class="srv-tenue srv-panel__nota">
        <${Icono} nombre="link" tamano=${16} /> ${enlace?.estado === 'vigente' ? 'El cliente tiene su enlace «Mi cita».' : 'El cliente no tiene enlace vigente.'}
        ${cambioCliente?.permitido ? ' Puede cambiarla él mismo.' : cambioCliente?.motivo ? ` ${cambioCliente.motivo}` : ''}
      </p>`}
      <section class="srv-panel__seccion" aria-labelledby="srv-panel-mensajes">
        <h3 id="srv-panel-mensajes" class="srv-panel__subtitulo">Mensajes de esta visita</h3>
        ${mensajes.length ? html`<ul class="srv-panel__mensajes">${mensajes.map((m) => html`<li key=${m.id} class=${'srv-panel__mensaje' + (['cancelado', 'fallido', 'fallido-definitivo'].includes(m.estado) ? ' es-fallido' : '')}>
          <span class="srv-panel__mensaje-texto">${m.cuerpo}</span>
          <span class="srv-tenue">${ESTADO_MENSAJE[m.estado] ?? m.estado} · ${formatoFecha(m.programadoPara ?? m.creadoEn, 'dia')}, ${formatoHora(m.programadoPara ?? m.creadoEn)}${m.motivoRetencion ? ` · ${m.motivoRetencion}` : ''}</span>
        </li>`)}</ul>` : html`<p class="srv-tenue">Todavía no hay mensajes para esta visita.</p>`}
      </section>
      <section class="srv-panel__seccion" aria-labelledby="srv-panel-historial">
        <h3 id="srv-panel-historial" class="srv-panel__subtitulo">Visitas anteriores a este acuario</h3>
        <${LineaDeTiempo} elementos=${historial.map((h) => ({
          instante: h.inicio, tipo: 'visita', origen: 'persona',
          titulo: h.estado === 'realizada' ? `Visita realizada${h.tecnico ? ` por ${h.tecnico.split(' ')[0]}` : ''}` : `Visita fallida${h.motivo ? `: ${h.motivo}` : ''}`,
          detalle: h.encuesta ? `Encuesta: ${h.encuesta === 'mejorable' ? 'Mejorable' : h.encuesta === 'bien' ? 'Bien' : 'Excelente'}` : undefined,
          enlace: h.reporteId ? `/servicios/reportes/${h.reporteId}` : undefined,
        }))} vacio=${html`<p class="srv-tenue">Es la primera visita a este acuario.</p>`} />
      </section>
      ${reporte && html`<p><a href=${`#/servicios/reportes/${reporte.id}`} class="srv-enlace"><${Icono} nombre="file-text" tamano=${16} />Ver el reporte de esta visita</a></p>`}
    </div>`;
  };

  const pie = cita && agendar && CAMBIABLES.includes(cita.estado) ? html`<div class="srv-panel__pie">
    ${cita.estado === 'reservada' && html`<${Boton} variante="principal" icono="circle-check" cargando=${confirmando} alPulsar=${confirmar}>Confirmar</${Boton}>`}
    <${Boton} variante=${cita.estado === 'reservada' ? 'secundario' : 'principal'} icono="calendar-range" alPulsar=${() => setDialogo('reprogramar')}>Reprogramar</${Boton}>
    <${Boton} variante="discreto" icono="calendar-x" alPulsar=${() => setDialogo('cancelar')}>Cancelar visita</${Boton}>
  </div>` : null;

  return html`
    <${Panel} abierto=${!!citaId} titulo=${cita?.cliente?.nombre ?? 'Visita'} subtitulo=${cita ? cita.tipoServicio?.nombre : undefined} alCerrar=${alCerrar} pie=${pie}>
      ${citaId && cuerpo()}
    </${Panel}>
    ${cita && dialogo === 'reprogramar' && html`<${DialogoReprogramar} abierto=${true} cita=${cita} tecnicos=${tecnicos} alCerrar=${() => setDialogo(null)} />`}
    ${cita && dialogo === 'cancelar' && html`<${DialogoCancelar} abierto=${true} cita=${cita} alCerrar=${(hecho) => { setDialogo(null); if (hecho) alCerrar(); }} />`}`;
}
