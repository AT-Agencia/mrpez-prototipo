// @ts-check
/**
 * `#/tecnico/calendario` «Mi calendario» (PV-15): la semana del técnico día por día, con sus visitas y
 * sus franjas de disponibilidad o bloqueos. Consulta del hash: `semana` (lunes AAAA-MM-DD).
 */
import { html } from '../../app/html.js';
import { usarConsulta } from '../../app/api.js';
import { construir } from '../../app/enrutador.js';
import { formatoFecha, formatoHora, pluralizar } from '../../nucleo/formato.js';
import { sumarDias, inicioDeSemana, diaCivil, diferenciaMinutos } from '../../nucleo/tiempo.js';
import { Boton, Icono, ErrorCarga, Esqueleto, Vacio } from '../../ui/index.js';
import { usarTecnico, precargarVistas, EstadoConexion, ChipVisita, estadoVisible, hoy } from './comun.js';
import { textoAcuarios } from './dia.js';

export default function Calendario({ consulta = {} }) {
  usarTecnico();
  precargarVistas();
  const lunes = inicioDeSemana(/^\d{4}-\d{2}-\d{2}$/.test(consulta.semana || '') ? consulta.semana : hoy());
  const sabado = sumarDias(lunes, 5);
  const datos = usarConsulta('tecnico.calendario', { desde: lunes, hasta: sabado });
  const d = datos.datos.value;
  const enlaceSemana = (/** @type {number} */ n) => '#' + construir('/tecnico/calendario', {}, { semana: sumarDias(lunes, 7 * n) });
  const rango = `${formatoFecha(lunes, 'dia')} al ${formatoFecha(sabado, 'dia')}`;

  const cabecera = html`<header class="tec-cabeza-calendario">
    <h1 class="tec-titulo">Semana del ${Number(lunes.slice(8, 10))} de ${formatoFecha(lunes, 'mes').split(' de ')[0]}</h1>
    <div class="tec-cabeza-calendario__nav">
      <${Boton} soloIcono=${true} etiqueta="Semana anterior" icono="chevron-left" href=${enlaceSemana(-1)} />
      <span class="tec-tenue">${rango}</span>
      <${Boton} soloIcono=${true} etiqueta="Semana siguiente" icono="chevron-right" href=${enlaceSemana(1)} />
    </div>
  </header>`;

  if (datos.estado.value === 'error' && !d) return html`<div class="tec-pagina">${cabecera}<${ErrorCarga} mensaje=${datos.error.value?.mensaje} alReintentar=${() => datos.recargar()} /></div>`;
  if (!d || d.desde !== lunes) return html`<div class="tec-pagina">${cabecera}<${Esqueleto} forma="lista" filas=${6} /></div>`;

  const dias = Array.from({ length: 6 }, (_, i) => sumarDias(lunes, i));
  const horas = d.disponibilidad.filter((x) => x.tipo === 'disponible').reduce((s, x) => s + diferenciaMinutos(x.inicio, x.fin), 0) / 60;
  const ocupadas = d.citas.reduce((s, c) => s + diferenciaMinutos(c.inicio, c.fin), 0) / 60;

  return html`<div class="tec-pagina">
    ${cabecera}
    <${EstadoConexion} compacto=${true} />
    <p class="tec-resumen-semana">
      <span><strong>${d.citas.length}</strong> ${d.citas.length === 1 ? 'visita' : 'visitas'}</span>
      <span><strong>${Math.round(ocupadas)}</strong> h de visitas</span>
      <span><strong>${Math.round(horas)}</strong> h disponibles</span>
    </p>
    ${d.citas.length === 0 && d.disponibilidad.length === 0 ? html`<${Vacio} ilustracion="burbujas" titulo="Semana sin agenda"
      texto="Todavía no hay disponibilidad cargada ni visitas para esta semana. Coordinación te avisa cuando la confirme."
      accion=${{ etiqueta: 'Volver a esta semana', href: '/tecnico/calendario' }} />` : html`
    <ol class="tec-calendario">
      ${dias.map((f) => {
        const citas = d.citas.filter((c) => diaCivil(c.inicio) === f);
        const franjas = d.disponibilidad.filter((x) => diaCivil(x.inicio) === f);
        const bloqueos = franjas.filter((x) => x.tipo === 'bloqueo');
        const libres = franjas.filter((x) => x.tipo === 'disponible');
        return html`<li key=${f} class=${`tec-dia${f === d.hoy ? ' es-hoy' : ''}${f < d.hoy ? ' es-pasado' : ''}`}>
          <div class="tec-dia__cabeza">
            <a href=${'#' + construir('/tecnico', {}, f === d.hoy ? {} : { fecha: f })} class="tec-dia__fecha">
              <strong>${formatoFecha(f, 'larga').replace(/^./, (c) => c.toUpperCase())}</strong>${f === d.hoy && html`<span class="tec-dia__hoy">Hoy</span>`}
            </a>
            <span class="tec-tenue">${libres.length ? libres.map((x) => `${formatoHora(x.inicio)} a ${formatoHora(x.fin)}`).join(' · ') : bloqueos.length ? '' : 'Sin disponibilidad'}</span>
          </div>
          ${bloqueos.map((x) => html`<p key=${x.id} class="tec-bloqueo"><${Icono} nombre="ban" tamano=${16} />${x.motivo || 'No disponible'} · ${formatoHora(x.inicio)} a ${formatoHora(x.fin)}</p>`)}
          ${citas.length ? html`<ul class="tec-dia__citas">${citas.map((c) => html`<li key=${c.id}>
            <a class="tec-cita" href=${`#/tecnico/visita/${c.id}`}>
              <span class="tec-cita__hora">${formatoHora(c.inicio)}</span>
              <span class="tec-cita__textos"><strong>${c.cliente?.nombre ?? 'Cliente'}</strong>
                <span class="tec-tenue">${c.cliente?.barrio ?? c.zona?.nombre ?? ''} · ${textoAcuarios(c.acuarios)}</span></span>
              <${ChipVisita} estado=${estadoVisible(c)} />
            </a>
          </li>`)}</ul>` : libres.length ? html`<p class="tec-tenue tec-dia__libre">${pluralizar(Math.round(libres.reduce((s, x) => s + diferenciaMinutos(x.inicio, x.fin), 0) / 60), 'hora libre', 'horas libres')}</p>` : null}
        </li>`;
      })}
    </ol>`}
  </div>`;
}
