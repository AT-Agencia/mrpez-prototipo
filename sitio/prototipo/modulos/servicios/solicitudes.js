// @ts-check
/**
 * `#/servicios/solicitudes` (PV-14): tablero de solicitudes por etapa con enlace personal de reserva,
 * verificación de la dirección, paso a lista de espera y cierre con motivo.
 *
 * Consulta del hash: q (cliente), origen, antiguedad (días), etapa (pestaña en móvil).
 */
import { html } from '../../app/html.js';
import { useState, useEffect, useRef } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { navegar, construir } from '../../app/enrutador.js';
import { usarEstilos } from '../../app/estilos.js';
import { formatoFecha, formatoHora, pluralizar } from '../../nucleo/formato.js';
import {
  Boton, Campo, Selector, Chip, Menu, Pestanas, Dialogo, Aviso, Vacio, Esqueleto, ErrorCarga, notificar,
} from '../../ui/index.js';
import { usarMovil } from '../../ui/util.js';
import { NavServicios, Cabecera, permite, textoAcuarios, TEXTO_SOLO_LECTURA } from './comun.js';
import { DialogoAgendar, DialogoVerificar, VistaMensaje, nombreCorto } from './dialogos.js';

const COLUMNAS = [
  { id: 'nueva', titulo: 'Nuevas', vacio: 'Las solicitudes que llegan de seguimientos o del cliente aparecen aquí.' },
  { id: 'por-agendar', titulo: 'Por agendar', vacio: 'Nada pendiente de agendar.' },
  { id: 'agendada', titulo: 'Agendadas', vacio: 'Ninguna solicitud tiene visita reservada.' },
  { id: 'en-espera', titulo: 'En lista de espera', vacio: 'Nadie espera un cupo.' },
  { id: 'cerrada', titulo: 'Cerradas (30 días)', vacio: 'No se ha cerrado ninguna este mes.' },
];
const ORIGENES = { seguimiento: 'Seguimiento', equipo: 'Equipo', cliente: 'Cliente', plan: 'Plan' };
const MOTIVOS_CIERRE = ['Ya no le interesa', 'Lo atendimos de otra forma', 'No responde', 'Fuera de cobertura', 'Otro motivo'];
const ABIERTAS = ['nueva', 'por-agendar', 'en-espera'];

export default function Solicitudes({ consulta = {} }) {
  usarEstilos(import.meta.url, './servicios.css');
  const movil = usarMovil();
  const q = consulta;
  const filtro = { texto: q.q || null, origen: q.origen || null, antiguedadDias: q.antiguedad ? Number(q.antiguedad) : null };
  const tablero = usarConsulta('solicitudes.tablero', { filtro });
  const datos = tablero.datos.value;
  const puedeAgendar = permite('servicios.agendar');
  const [texto, setTexto] = useState(q.q || '');
  const [agendar, setAgendar] = useState(/** @type {any} */ (null));
  const [enlace, setEnlace] = useState(/** @type {any} */ (null));
  const [verificar, setVerificar] = useState(/** @type {any} */ (null));
  const [cerrar, setCerrar] = useState(/** @type {any} */ (null));

  const ir = (cambios) => {
    const s = { ...q, ...cambios };
    for (const k of Object.keys(s)) if (s[k] === '' || s[k] == null) delete s[k];
    navegar(construir('/servicios/solicitudes', {}, s), { reemplazar: true });
  };
  const primera = useRef(true);
  useEffect(() => {
    if (primera.current) { primera.current = false; return undefined; }
    const t = setTimeout(() => { if ((q.q || '') !== texto.trim()) ir({ q: texto.trim() }); }, 300);
    return () => clearTimeout(t);
  }, [texto]);

  const mover = async (s, etapa) => {
    const r = await api.solicitudes.mover({ id: s.id, etapa });
    notificar(r.ok ? { tono: 'exito', texto: etapa === 'en-espera' ? `${s.cliente?.nombre} quedó en la lista de espera.` : `Solicitud de ${s.cliente?.nombre} movida.` } : { tono: 'error', texto: r.error.mensaje });
  };

  const Tarjeta = (s) => {
    const abierta = ABIERTAS.includes(s.etapa);
    const elegible = s.elegibilidad.estado === 'elegible';
    const menu = [
      s.etapa !== 'en-espera' && abierta && { etiqueta: 'Pasar a lista de espera', icono: 'hourglass', alPulsar: () => mover(s, 'en-espera') },
      s.etapa === 'nueva' && { etiqueta: 'Pasar a por agendar', icono: 'arrow-right', alPulsar: () => mover(s, 'por-agendar') },
      s.etapa === 'en-espera' && { etiqueta: 'Volver a por agendar', icono: 'arrow-left', alPulsar: () => mover(s, 'por-agendar') },
      abierta && { etiqueta: 'Cerrar solicitud', icono: 'circle-x', peligro: true, alPulsar: () => setCerrar(s) },
    ].filter(Boolean);
    return html`<li key=${s.id} class="srv-tarjeta-sol">
      <div class="srv-tarjeta-sol__cabecera">
        <a class="srv-tarjeta-sol__nombre" href=${`#/clientes/${s.clienteId}`}>${s.cliente?.nombre ?? 'Cliente'}</a>
        ${puedeAgendar && menu.length > 0 && html`<${Menu} etiqueta=${`Más acciones para ${s.cliente?.nombre}`} elementos=${menu}
          disparador=${html`<${Boton} variante="discreto" tamano="sm" soloIcono icono="ellipsis" etiqueta=${`Más acciones para ${s.cliente?.nombre}`} />`} />`}
      </div>
      <p class="srv-tarjeta-sol__detalle">${s.tipoServicio?.nombre}${s.acuarios.length ? ` · ${textoAcuarios(s.acuarios)}` : ''}</p>
      <div class="srv-tarjeta-sol__chips">
        ${abierta && html`<${Chip} tono=${elegible ? 'exito' : s.elegibilidad.estado === 'fuera' ? 'peligro' : 'aviso'} icono=${elegible ? 'map-pinned' : 'map-pin'}>${s.elegibilidad.texto}</${Chip}>`}
        ${s.beneficio && html`<${Chip} tono="exito" icono="gift">Incluido por el kit</${Chip}>`}
        <${Chip} icono="inbox">${ORIGENES[s.origen] ?? s.origen}</${Chip}>
      </div>
      <p class="srv-tarjeta-sol__detalle">
        ${s.etapa === 'agendada' && s.cita ? `Visita el ${formatoFecha(s.cita.inicio, 'larga')}, ${formatoHora(s.cita.inicio)}`
          : s.etapa === 'cerrada' ? `Cerrada: ${s.motivoCierre ?? 'sin motivo'}`
            : `${s.antiguedad === 0 ? 'Llegó hoy' : `Hace ${pluralizar(s.antiguedad, 'día', 'días')}`}${s.invitadaHace != null ? ` · enlace enviado ${s.invitadaHace === 0 ? 'hoy' : `hace ${pluralizar(s.invitadaHace, 'día', 'días')}`}` : ''}${s.enlace && s.enlace.estado !== 'vigente' && s.invitadaHace != null ? ` (${s.enlace.estado === 'vencido' ? 'vencido' : s.enlace.estado})` : ''}`}
      </p>
      ${puedeAgendar && abierta && html`<div class="srv-tarjeta-sol__acciones">
        ${elegible ? html`
          <${Boton} tamano="sm" variante="principal" icono="calendar-plus" alPulsar=${() => setAgendar(s)}>Agendar</${Boton}>
          <${Boton} tamano="sm" icono="send" alPulsar=${() => setEnlace(s)}>${s.invitadaEn ? 'Reenviar enlace' : 'Enviar enlace'}</${Boton}>`
          : s.elegibilidad.estado === 'revisar' && html`<${Boton} tamano="sm" icono="map-pin" alPulsar=${() => setVerificar(s)}>Verificar dirección</${Boton}>`}
      </div>`}
      ${s.etapa === 'agendada' && s.cita && html`<a class="srv-enlace" href=${'#' + construir('/servicios/agenda', {}, { semana: s.cita.inicio.slice(0, 10), cita: s.cita.id })}>Ver en la agenda</a>`}
    </li>`;
  };

  const etapaMovil = q.etapa && COLUMNAS.some((c) => c.id === q.etapa) ? q.etapa : 'por-agendar';
  const cuerpo = () => {
    if (tablero.estado.value === 'error' && !datos) return html`<${ErrorCarga} mensaje=${tablero.error.value?.mensaje} alReintentar=${() => tablero.recargar()} />`;
    if (!datos) return html`<${Esqueleto} forma="tarjeta" filas=${4} />`;
    const total = COLUMNAS.reduce((n, c) => n + datos[c.id].length, 0);
    if (!total) {
      return html`<${Vacio} ilustracion="burbujas" titulo=${q.q || q.origen || q.antiguedad ? 'Ninguna solicitud con estos filtros' : 'Sin solicitudes de servicio'}
        texto=${q.q || q.origen || q.antiguedad ? 'Quita algún filtro para ver más.' : 'Cuando un cliente pida una visita o un seguimiento la sugiera, aparecerá aquí.'}
        accion=${q.q || q.origen || q.antiguedad ? { etiqueta: 'Quitar filtros', alPulsar: () => { setTexto(''); navegar('/servicios/solicitudes', { reemplazar: true }); } } : undefined} />`;
    }
    const columnas = movil ? COLUMNAS.filter((c) => c.id === etapaMovil) : COLUMNAS;
    return html`
      ${movil && html`<${Pestanas} etiqueta="Etapas" activa=${etapaMovil} alCambiar=${(id) => ir({ etapa: id })}
        pestanas=${COLUMNAS.map((c) => ({ id: c.id, etiqueta: c.titulo, contador: datos[c.id].length }))} />`}
      <div class="srv-tablero">
        ${columnas.map((c) => html`<section key=${c.id} class="srv-tablero__columna" aria-labelledby=${`srv-col-${c.id}`}>
          ${!movil && html`<h2 id=${`srv-col-${c.id}`} class="srv-tablero__titulo">${c.titulo}<span class="srv-tenue">${datos[c.id].length}</span></h2>`}
          ${movil && html`<h2 id=${`srv-col-${c.id}`} class="sr-only">${c.titulo}</h2>`}
          ${datos[c.id].length ? html`<ul class="srv-tablero__lista">${datos[c.id].map(Tarjeta)}</ul>`
            : html`<p class="srv-tenue">${c.vacio}</p>`}
        </section>`)}
      </div>`;
  };

  return html`<div class="srv-pagina">
    <${Cabecera} titulo="Solicitudes"
      descripcion=${datos ? `${pluralizar(datos['por-agendar'].length + datos.nueva.length, 'solicitud por agendar', 'solicitudes por agendar')} · ${datos['en-espera'].length} en lista de espera` : 'Pedidos de visita y su avance'} />
    <${NavServicios} activa="solicitudes" contadores=${{ solicitudes: datos ? datos['por-agendar'].length + datos.nueva.length : undefined }} />
    ${!puedeAgendar && html`<${Aviso} tono="info">${TEXTO_SOLO_LECTURA}</${Aviso}>`}
    <div class="srv-filtros-fila">
      <${Campo} etiqueta="Buscar cliente" tipo="buscar" valor=${texto} alCambiar=${setTexto} marcador="Nombre del cliente" />
      <${Selector} etiqueta="Origen" valor=${q.origen || ''} alCambiar=${(v) => ir({ origen: v })}
        opciones=${[{ valor: '', etiqueta: 'Todos' }, ...Object.entries(ORIGENES).map(([valor, etiqueta]) => ({ valor, etiqueta }))]} />
      <${Selector} etiqueta="Antigüedad" valor=${q.antiguedad || ''} alCambiar=${(v) => ir({ antiguedad: v })}
        opciones=${[{ valor: '', etiqueta: 'Cualquiera' }, { valor: '7', etiqueta: 'Más de 7 días' }, { valor: '30', etiqueta: 'Más de 30 días' }]} />
    </div>
    ${cuerpo()}
    ${agendar && html`<${DialogoAgendar} abierto=${true} solicitud=${agendar} alCerrar=${() => setAgendar(null)} />`}
    ${enlace && html`<${DialogoEnlace} solicitud=${enlace} alCerrar=${() => setEnlace(null)} />`}
    ${verificar && html`<${DialogoVerificar} abierto=${true} clienteId=${verificar.clienteId} alCerrar=${() => setVerificar(null)} />`}
    ${cerrar && html`<${DialogoCerrar} solicitud=${cerrar} alCerrar=${() => setCerrar(null)} />`}
  </div>`;
}

/** Enviar el enlace personal de reserva, con la vista previa del mensaje. */
function DialogoEnlace({ solicitud, alCerrar }) {
  const [enCurso, setEnCurso] = useState(false);
  const [error, setError] = useState(/** @type {string|null} */ (null));
  const enviar = async () => {
    setEnCurso(true);
    const r = await api.solicitudes.enviarEnlace({ solicitudId: solicitud.id });
    setEnCurso(false);
    if (!r.ok) { setError(r.error.mensaje); return; }
    const m = r.datos.mensaje;
    notificar(m && ['cancelado', 'retenido', 'fallido', 'fallido-definitivo'].includes(m.estado)
      ? { tono: 'error', texto: `El enlace quedó listo, pero el mensaje no salió: ${String(m.motivoRetencion ?? 'revisa la conversación').replace(/\.+$/, '')}.` }
      : { tono: 'exito', texto: `Enlace enviado a ${solicitud.cliente?.nombre}.` });
    alCerrar();
  };
  return html`<${Dialogo} abierto=${true} titulo="Enviar enlace de reserva" descripcion=${`${solicitud.cliente?.nombre} elegirá el día y la hora entre los horarios libres.`}
    alCerrar=${alCerrar}
    acciones=${[{ etiqueta: 'Cancelar', variante: 'discreto', alPulsar: alCerrar }, { etiqueta: 'Enviar enlace', variante: 'principal', cargando: enCurso, alPulsar: enviar }]}>
    <div class="srv-dialogo-agendar">
      <${VistaMensaje} texto=${`Hola ${nombreCorto(solicitud.cliente)}, aquí tienes tu enlace personal para elegir el día y la hora de tu ${String(solicitud.tipoServicio?.nombre ?? 'visita').toLowerCase()}.`}
        boton="Elegir horario" nota="Si la conversación lleva más de 24 horas cerrada, sale con una plantilla aprobada: de servicio si el cliente pidió la visita o la trae su kit, y de publicidad, con su autorización, si la invitó un seguimiento. El enlace vence a los 14 días." />
      ${error && html`<${Aviso} tono="peligro">${error}</${Aviso}>`}
    </div>
  </${Dialogo}>`;
}

function DialogoCerrar({ solicitud, alCerrar }) {
  const [motivo, setMotivo] = useState('');
  const [detalle, setDetalle] = useState('');
  const [enCurso, setEnCurso] = useState(false);
  const [error, setError] = useState(/** @type {string|null} */ (null));
  const texto = motivo === 'Otro motivo' ? detalle.trim() : motivo;
  const cerrar = async () => {
    if (!texto) { setError('Elige el motivo del cierre.'); return; }
    setEnCurso(true);
    const r = await api.solicitudes.mover({ id: solicitud.id, etapa: 'cerrada', motivo: texto });
    setEnCurso(false);
    if (!r.ok) { setError(r.error.mensaje); return; }
    notificar({ tono: 'exito', texto: `Solicitud de ${solicitud.cliente?.nombre} cerrada.` });
    alCerrar();
  };
  return html`<${Dialogo} abierto=${true} destructivo titulo="¿Cerrar esta solicitud?" descripcion=${`${solicitud.cliente?.nombre} · ${solicitud.tipoServicio?.nombre}`}
    alCerrar=${alCerrar}
    acciones=${[{ etiqueta: 'Volver', alPulsar: alCerrar }, { etiqueta: 'Cerrar solicitud', variante: 'peligro', cargando: enCurso, alPulsar: cerrar }]}>
    <div class="srv-dialogo-agendar">
      <${Selector} etiqueta="Motivo" valor=${motivo} alCambiar=${setMotivo} opciones=${MOTIVOS_CIERRE.map((m) => ({ valor: m, etiqueta: m }))} requerido />
      ${motivo === 'Otro motivo' && html`<${Campo} etiqueta="Cuéntanos el motivo" tipo="area" valor=${detalle} alCambiar=${setDetalle} />`}
      ${error && html`<${Aviso} tono="peligro">${error}</${Aviso}>`}
    </div>
  </${Dialogo}>`;
}
