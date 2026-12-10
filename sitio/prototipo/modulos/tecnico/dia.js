// @ts-check
/**
 * `#/tecnico` «Mi día» (PV-15): la ruta del técnico en orden, con la próxima visita destacada, los
 * días de la semana, la conexión y lo que falta por enviar. Consulta del hash: `fecha` (AAAA-MM-DD).
 */
import { html } from '../../app/html.js';
import { usarConsulta } from '../../app/api.js';
import { navegar, construir } from '../../app/enrutador.js';
import { formatoFecha, formatoHora, formatoRelativo, pluralizar } from '../../nucleo/formato.js';
import { diaSemana, diferenciaMinutos } from '../../nucleo/tiempo.js';
import { Boton, Icono, Vacio, ErrorCarga, Esqueleto, notificar, Aviso } from '../../ui/index.js';
import {
  usarTecnico, precargarVistas, EstadoConexion, ChipVisita, estadoVisible, enlaceMapa, enlaceTel, nombreCorto, TERMINADAS, ahora,
} from './comun.js';
import { marcar, local, enLinea } from './sincronia.js';
import { precargarGaleria } from './fotos.js';

const DIAS_CORTOS = { lun: 'lun.', mar: 'mar.', mie: 'mié.', jue: 'jue.', vie: 'vie.', sab: 'sáb.', dom: 'dom.' };

/** Saludo según la hora simulada. */
function saludo() {
  const h = Number(ahora().slice(11, 13));
  return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
}

/** Tamaño del acuario en texto. @param {any[]} acuarios */
export function textoAcuarios(acuarios) {
  if (!acuarios?.length) return 'Sin acuario';
  if (acuarios.length > 1) return `${acuarios.length} acuarios · ${acuarios.reduce((s, a) => s + (a.litros || 0), 0)} L en total`;
  const a = acuarios[0];
  return `${a.tipo === 'pecera' ? 'Pecera' : a.tipo === 'bettera' ? 'Bettera' : 'Acuario'} de ${a.litros} L`;
}

/** Acción principal según el estado visible. @param {any} v @param {string} estado */
export function accionPrincipal(v, estado) {
  const cliente = nombreCorto(v.cliente);
  const base = { cliente: v.cliente?.nombre, reporte: null };
  if (['reservada', 'confirmada'].includes(estado)) {
    return { etiqueta: 'Voy en camino', icono: 'truck', alPulsar: () => {
      marcar(v.id, 'en-camino', base);
      if (!enLinea.value) notificar({ tono: 'info', texto: `Sin conexión: el aviso a ${cliente} sale apenas vuelva la señal.` });
    } };
  }
  if (estado === 'en-camino') {
    return { etiqueta: 'Llegué', icono: 'map-pin', alPulsar: () => { marcar(v.id, 'en-curso', base); navegar(`/tecnico/visita/${v.id}/reporte`); } };
  }
  if (estado === 'en-curso') return { etiqueta: 'Seguir con el reporte', icono: 'clipboard-list', href: `/tecnico/visita/${v.id}/reporte` };
  return null;
}

export default function MiDia({ consulta = {} }) {
  const usuario = usarTecnico();
  precargarVistas();
  precargarGaleria();
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(consulta.fecha || '') ? consulta.fecha : undefined;
  const dia = usarConsulta('tecnico.dia', fecha ? { fecha } : {});
  const d = dia.datos.value;

  if (dia.estado.value === 'error' && !d) {
    return html`<div class="tec-pagina"><h1 class="sr-only">Mi día</h1>
      <${ErrorCarga} mensaje=${dia.error.value?.mensaje} alReintentar=${() => dia.recargar()} /></div>`;
  }
  if (!d) {
    return html`<div class="tec-pagina"><h1 class="sr-only">Mi día</h1><${Esqueleto} forma="tarjeta" filas=${2} /><${Esqueleto} forma="lista" filas=${4} /></div>`;
  }
  const esHoy = d.fecha === d.hoy;
  const visitas = d.visitas.map((v) => ({ ...v, estadoVisible: estadoVisible(v) }));
  const proxima = esHoy ? visitas.find((v) => !TERMINADAS.includes(v.estadoVisible)) : null;
  const hechas = visitas.filter((v) => TERMINADAS.includes(v.estadoVisible)).length;
  const porEnviar = d.pendientesDeSubir.filter((p) => !local.value.borradores[p.citaId]?.enviarSolicitado && ['realizada', 'fallida', 'en-curso'].includes(p.citaEstado) && p.citaId !== proxima?.id);
  const enTelefono = Object.values(local.value.borradores).filter((b) => b.enviarSolicitado || b.fallida);

  return html`<div class="tec-pagina">
    <header class="tec-saludo">
      <p class="tec-saludo__hola">${saludo()}, ${String(usuario?.nombre ?? d.tecnico.nombre).split(' ')[0]}</p>
      <h1 class="tec-titulo">${esHoy ? `Hoy, ${formatoFecha(d.fecha, 'larga')}` : formatoFecha(d.fecha, 'larga').replace(/^./, (c) => c.toUpperCase())}</h1>
      <p class="tec-tenue">${visitas.length ? `${pluralizar(visitas.length, 'visita')}${hechas ? ` · ${hechas} ${hechas === 1 ? 'terminada' : 'terminadas'}` : ''}` : 'Sin visitas agendadas'}</p>
    </header>

    <${EstadoConexion} compacto=${true} />

    <nav class="tec-semana" aria-label="Días de la semana">
      ${d.semana.map((s) => html`<a key=${s.fecha} class=${`tec-semana__dia${s.fecha === d.fecha ? ' es-activo' : ''}${s.fecha === d.hoy ? ' es-hoy' : ''}`}
        href=${'#' + construir('/tecnico', {}, s.fecha === d.hoy ? {} : { fecha: s.fecha })} aria-current=${s.fecha === d.fecha ? 'date' : undefined}
        aria-label=${`${formatoFecha(s.fecha, 'larga')}: ${pluralizar(s.visitas, 'visita')}`}>
        <span>${DIAS_CORTOS[diaSemana(s.fecha)]}</span>
        <strong>${Number(s.fecha.slice(8, 10))}</strong>
        <span class="tec-semana__puntos" aria-hidden="true">${Array.from({ length: Math.min(s.visitas, 4) }, (_, i) => html`<i key=${i}></i>`)}</span>
      </a>`)}
    </nav>

    ${proxima && html`<${Proxima} v=${proxima} />`}

    ${visitas.length ? html`<section class="tec-ruta" aria-labelledby="tec-ruta-titulo">
      <h2 id="tec-ruta-titulo" class="tec-subtitulo">Ruta ${esHoy ? 'de hoy' : 'del día'}</h2>
      <ol class="tec-ruta__lista">
        ${visitas.map((v, i) => html`<${Parada} key=${v.id} v=${v} numero=${i + 1} esProxima=${v.id === proxima?.id} />`)}
      </ol>
    </section>` : html`<${Vacio} ilustracion="pecera" titulo=${esHoy ? 'Hoy no tienes visitas' : 'Sin visitas este día'}
      texto="Cuando coordinación te agende una visita, aparece aquí con la dirección y el acuario."
      accion=${{ etiqueta: 'Ver mi calendario', href: '/tecnico/calendario' }} />`}

    ${(porEnviar.length > 0 || enTelefono.length > 0) && html`<section class="tec-pendientes" aria-labelledby="tec-pend-titulo">
      <h2 id="tec-pend-titulo" class="tec-subtitulo">Reportes por enviar</h2>
      ${enTelefono.length > 0 && html`<${Aviso} tono=${enLinea.value ? 'info' : 'aviso'}>
        ${pluralizar(enTelefono.length, 'reporte está guardado', 'reportes están guardados')} en el teléfono y ${enLinea.value ? 'se están enviando' : 'se envían al volver la conexión'}.
      </${Aviso}>`}
      <ul class="tec-pendientes__lista">
        ${enTelefono.map((b) => html`<li key=${b.citaId}><a href=${`#/tecnico/visita/${b.citaId}/reporte`}>
          <${Icono} nombre="smartphone" /><span><strong>${b.cliente ?? 'Visita'}</strong><span class="tec-tenue">${b.fallida ? `No realizada: ${b.fallida.motivo}` : 'Reporte completo, esperando conexión'}</span></span></a></li>`)}
        ${porEnviar.map((p) => html`<li key=${p.id}><a href=${`#/tecnico/visita/${p.citaId}/reporte`}>
          <${Icono} nombre="clipboard-list" /><span><strong>${p.cliente ?? 'Visita'}</strong><span class="tec-tenue">${p.inicio ? `Visita del ${formatoFecha(p.inicio, 'dia')}` : ''} · falta enviarlo</span></span></a></li>`)}
      </ul>
    </section>`}
  </div>`;
}

/** Tarjeta de la próxima visita. @param {{v: any}} p */
function Proxima({ v }) {
  const estado = v.estadoVisible;
  const accion = accionPrincipal(v, estado);
  const minutos = diferenciaMinutos(ahora(), v.inicio);
  const cuando = estado === 'en-curso' ? `Hasta las ${formatoHora(v.fin)}` : minutos > 0 ? formatoRelativo(v.inicio, ahora()) : 'Ya debería haber empezado';
  const tel = enlaceTel(v.cliente?.telefono);
  return html`<section class="tec-proxima" aria-labelledby="tec-proxima-titulo">
    <div class="tec-proxima__cabeza">
      <span class="tec-proxima__etiqueta">${estado === 'en-curso' ? 'Visita actual' : 'Siguiente visita'}</span>
      <${ChipVisita} estado=${estado} />
    </div>
    <p class="tec-proxima__hora"><strong>${formatoHora(v.inicio)}</strong><span>${cuando}</span></p>
    <h2 id="tec-proxima-titulo" class="tec-proxima__cliente"><a href=${`#/tecnico/visita/${v.id}`}>${v.cliente?.nombre ?? 'Cliente'}</a></h2>
    <p class="tec-proxima__lugar"><${Icono} nombre="map-pin" tamano=${16} />${v.direccion}${v.cliente?.barrio && !String(v.direccion).includes(v.cliente.barrio) ? ` · ${v.cliente.barrio}` : ''}</p>
    <p class="tec-proxima__lugar"><${Icono} nombre="pecera" tamano=${16} />${v.tipoServicio?.nombre ?? 'Visita'} · ${textoAcuarios(v.acuarios)}</p>
    <div class="tec-proxima__acciones">
      <${Boton} tamano="lg" icono="navigation" href=${enlaceMapa(v.direccion)}>Cómo llegar</${Boton}>
      ${tel ? html`<${Boton} tamano="lg" icono="phone" href=${tel}>Llamar</${Boton}>` : html`<${Boton} tamano="lg" icono="info" href=${`/tecnico/visita/${v.id}`}>Detalle</${Boton}>`}
      ${accion && html`<${Boton} clase="tec-proxima__principal" variante="principal" tamano="lg" icono=${accion.icono} href=${accion.href} alPulsar=${accion.alPulsar}>${accion.etiqueta}</${Boton}>`}
    </div>
  </section>`;
}

/** Una parada de la ruta. @param {{v: any, numero: number, esProxima: boolean}} p */
function Parada({ v, numero, esProxima }) {
  const terminada = TERMINADAS.includes(v.estadoVisible);
  return html`<li class=${`tec-parada${terminada ? ' es-terminada' : ''}${esProxima ? ' es-proxima' : ''}`}>
    <span class="tec-parada__numero" aria-hidden="true">${terminada && v.estadoVisible === 'realizada' ? html`<${Icono} nombre="check" tamano=${16} />` : numero}</span>
    <a class="tec-parada__cuerpo" href=${`#/tecnico/visita/${v.id}`}>
      <span class="tec-parada__hora">${formatoHora(v.inicio)} a ${formatoHora(v.fin)}</span>
      <strong class="tec-parada__cliente">${v.cliente?.nombre ?? 'Cliente'}</strong>
      <span class="tec-tenue">${v.cliente?.barrio ?? v.zona?.nombre ?? ''}${v.zona?.nombre && v.cliente?.barrio ? ` · ${v.zona.nombre}` : ''}</span>
      <span class="tec-tenue">${v.tipoServicio?.nombre ?? 'Visita'} · ${textoAcuarios(v.acuarios)}</span>
    </a>
    <span class="tec-parada__estado"><${ChipVisita} estado=${v.estadoVisible} /></span>
  </li>`;
}
