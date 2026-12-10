// @ts-check
/**
 * Resumen semanal (PV-18): vista previa del resumen que recibe el dueño cada semana, su programación
 * (día, hora y canal: ajuste `resultados.resumenSemanal`) y los envíos anteriores. Las cifras salen del
 * núcleo (`resultados.resumenSemanal`); el asistente solo las redacta. El envío lo hace el planificador
 * (`resultados.resumenSemanal`) por la conexión de correo o de WhatsApp.
 */
import { html } from '../../app/html.js';
import { useState, useEffect } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { formatoFecha, formatoHora } from '../../nucleo/formato.js';
import { Panel, Boton, Interruptor, Selector, Campo, Segmentado, Chip, Icono, Esqueleto, ErrorCarga, notificar } from '../../ui/index.js';
import { permite } from './comun.js';

const DIAS = [
  { valor: 'lun', etiqueta: 'Lunes' }, { valor: 'mar', etiqueta: 'Martes' }, { valor: 'mie', etiqueta: 'Miércoles' },
  { valor: 'jue', etiqueta: 'Jueves' }, { valor: 'vie', etiqueta: 'Viernes' }, { valor: 'sab', etiqueta: 'Sábado' }, { valor: 'dom', etiqueta: 'Domingo' },
];
const CANALES = [{ valor: 'correo', etiqueta: 'Correo' }, { valor: 'whatsapp', etiqueta: 'WhatsApp' }];
const ESTADOS = { pendiente: ['info', 'Programado'], completada: ['exito', 'Enviado'], ejecutada: ['exito', 'Enviado'], fallida: ['peligro', 'Falló'], cancelada: ['neutro', 'Cancelado'] };

/** @param {{abierto: boolean, alCerrar: () => void}} p */
export function PanelSemanal({ abierto, alCerrar }) {
  return html`<${Panel} abierto=${abierto} titulo="Resumen semanal" alCerrar=${alCerrar} ancho=${560}>
    ${abierto && html`<${Contenido} />`}
  </${Panel}>`;
}

function Contenido() {
  const consulta = usarConsulta('resultados.resumenSemanal', {});
  const d = consulta.datos.value;
  if (consulta.estado.value === 'error' && !d) return html`<${ErrorCarga} mensaje=${consulta.error.value?.mensaje} alReintentar=${() => consulta.recargar()} />`;
  if (!d) return html`<${Esqueleto} forma="lista" filas=${5} />`;
  const p = d.cifras?.periodo;
  return html`<div class="res-semanal">
    <section class="res-semanal__vista" aria-labelledby="res-t-semanal">
      <p class="res-semanal__para">Semana del ${formatoFecha(p?.desde, 'larga')} al ${formatoFecha(p?.hasta, 'larga')}</p>
      <h3 id="res-t-semanal" class="res-semanal__titular">Así le fue a la tienda la semana pasada</h3>
      <ul class="res-semanal__frases">
        ${d.texto.map((/** @type {any} */ f, /** @type {number} */ i) => html`<li key=${i}>
          <span>${f.frase}</span>
          ${f.enlace && html`<a class="res-enlace res-semanal__ver" href=${'#' + f.enlace} aria-label=${`Ver el detalle: ${f.frase}`}>Ver<${Icono} nombre="arrow-right" tamano=${16} /></a>`}
        </li>`)}
      </ul>
      ${d.alertas?.length > 0 && html`<div class="res-semanal__alertas">
        <p class="res-semanal__subtitulo">Para revisar</p>
        <ul>${d.alertas.map((/** @type {any} */ a) => html`<li><a class="res-enlace" href=${'#' + a.enlace}>${a.titulo}</a></li>`)}</ul>
      </div>`}
      <p class="res-semanal__pie"><${Icono} nombre="sparkles" tamano=${16} />
        <span>Redacción sugerida por el asistente a partir de las cifras de los tableros; ninguna cifra la calcula el asistente.${d.basadoEnCorte ? ` ${d.basadoEnCorte.texto}.` : ''}</span></p>
    </section>
    ${permite('ajustes.editar') && html`<${Programacion} config=${d.programacion} envios=${d.envios} />`}
    <${Envios} envios=${d.envios} />
  </div>`;
}

/** @param {{config: any, envios: any[]}} p */
function Programacion({ config, envios }) {
  const base = config ?? { activo: true, dia: 'lun', hora: '07:00', canal: 'correo' };
  const [forma, setForma] = useState(base);
  const [guardando, setGuardando] = useState(false);
  useEffect(() => { setForma(base); }, [JSON.stringify(base)]);
  const cambiado = JSON.stringify(forma) !== JSON.stringify(base);
  const proximo = (envios ?? []).filter((e) => e.estado === 'pendiente').sort((a, b) => (a.ejecutarEn < b.ejecutarEn ? -1 : 1))[0];
  const guardar = async () => {
    setGuardando(true);
    const r = await api.ajustes.cambiar({ clave: 'resultados.resumenSemanal', valor: forma, motivo: 'Programación del resumen semanal' });
    setGuardando(false);
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return; }
    notificar({ tono: 'exito', texto: forma.activo ? `Listo: el resumen llegará los ${DIAS.find((x) => x.valor === forma.dia)?.etiqueta.toLowerCase()} a las ${forma.hora} por ${forma.canal === 'whatsapp' ? 'WhatsApp' : 'correo'}.` : 'Pausaste el resumen semanal.' });
  };
  return html`<section class="res-semanal__programa" aria-labelledby="res-t-programa">
    <h3 id="res-t-programa" class="res-semanal__subtitulo">Cuándo llega</h3>
    <${Interruptor} etiqueta="Enviarme el resumen cada semana" activo=${forma.activo !== false} alCambiar=${(/** @type {boolean} */ v) => setForma({ ...forma, activo: v })} />
    <div class="res-semanal__campos">
      <${Selector} etiqueta="Día" opciones=${DIAS} valor=${forma.dia} alCambiar=${(/** @type {string} */ v) => setForma({ ...forma, dia: v })} deshabilitado=${forma.activo === false} />
      <${Campo} etiqueta="Hora" tipo="hora" valor=${forma.hora} alCambiar=${(/** @type {string} */ v) => setForma({ ...forma, hora: v })} deshabilitado=${forma.activo === false} />
    </div>
    <${Segmentado} etiqueta="Canal" opciones=${CANALES} valor=${forma.canal} alCambiar=${(/** @type {string} */ v) => setForma({ ...forma, canal: v })} />
    <div class="res-semanal__guardar">
      <p class="res-tenue">${proximo && base.activo !== false ? `Próximo: ${formatoFecha(proximo.ejecutarEn, 'larga')}, ${formatoHora(proximo.ejecutarEn)}` : base.activo === false ? 'Pausado.' : ''}</p>
      <${Boton} variante="principal" cargando=${guardando} deshabilitado=${!cambiado} alPulsar=${guardar}>Guardar</${Boton}>
    </div>
  </section>`;
}

/** @param {{envios: any[]}} p */
function Envios({ envios }) {
  const hechos = (envios ?? []).filter((e) => e.estado !== 'pendiente').slice(0, 8);
  return html`<section class="res-semanal__historial" aria-labelledby="res-t-historial">
    <h3 id="res-t-historial" class="res-semanal__subtitulo">Envíos anteriores</h3>
    ${!hechos.length ? html`<p class="res-tenue">Aún no se ha enviado ningún resumen. El primero sale en la próxima fecha programada.</p>`
      : html`<ul class="res-semanal__envios">${hechos.map((e) => {
        const [tono, texto] = /** @type {any} */ (ESTADOS)[e.estado] ?? ['neutro', e.estado];
        return html`<li key=${e.id}>
          <div><strong>${formatoFecha(e.ejecutarEn, 'dia')}, ${formatoHora(e.ejecutarEn)}</strong>
            <span class="res-tenue">${e.titular ?? 'Resumen de la semana'}${e.canal ? ` · ${e.canal === 'whatsapp' ? 'WhatsApp' : 'correo'}` : ''}</span></div>
          <${Chip} tono=${tono}>${texto}</${Chip}>
        </li>`;
      })}</ul>`}
  </section>`;
}
