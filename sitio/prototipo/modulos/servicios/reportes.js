// @ts-check
/**
 * `#/servicios/reportes` y `#/servicios/reportes/:id` (PV-14): lista de reportes de visita con su
 * estado y alertas, y la lectura de un reporte (fotos antes y después, parámetros con tendencia,
 * checklist, recomendaciones, encuesta y mensajes enviados).
 *
 * Consulta del hash (lista): vista (todos|pendiente|atrasados|alerta), tecnico, q, pagina.
 */
import { html } from '../../app/html.js';
import { useState, useEffect, useRef } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { navegar, construir } from '../../app/enrutador.js';
import { usarEstilos } from '../../app/estilos.js';
import { formatoFecha, formatoHora, formatoPesos, formatoNumero, pluralizar } from '../../nucleo/formato.js';
import {
  Tabla, Pestanas, Chip, Boton, Campo, Selector, Tarjeta, ParesValor, Aviso, Vacio, ErrorCarga, Esqueleto, Icono,
  GraficoLineas, notificar, confirmar,
} from '../../ui/index.js';
import { NavServicios, Cabecera, permite, rolActual, textoCupo } from './comun.js';

const POR_PAGINA = 20;
/** Decimales justos: 7 · 7,3 · 0,04. @param {number} v */
const cifra = (v) => formatoNumero(v, Number.isInteger(v) ? 0 : Number.isInteger(Math.round(v * 1000) / 100) ? 1 : 2);
const ESTADOS = {
  borrador: { texto: 'En borrador', tono: 'aviso', icono: 'pencil' },
  'pendiente-subida': { texto: 'Por subir', tono: 'aviso', icono: 'cloud-upload' },
  enviado: { texto: 'Enviado', tono: 'info', icono: 'send' },
  entregado: { texto: 'Entregado', tono: 'exito', icono: 'check-check' },
};
const VISTAS = [
  { id: 'todos', etiqueta: 'Todos', conteo: 'todos' },
  { id: 'pendiente', etiqueta: 'Sin enviar', conteo: 'pendientes' },
  { id: 'atrasados', etiqueta: 'Atrasados', conteo: 'atrasados' },
  { id: 'alerta', etiqueta: 'Con alerta', conteo: 'conAlerta' },
];
/** Parámetros y rangos por defecto; los rangos vigentes llegan con el reporte (ajuste `reportes.rangosParametros`). */
const PARAMETROS = [
  { clave: 'ph', nombre: 'pH', min: 6.5, max: 8, unidad: '' },
  { clave: 'temperatura', nombre: 'Temperatura', min: 22, max: 28, unidad: ' °C' },
  { clave: 'amonio', nombre: 'Amonio', min: 0, max: 0.25, unidad: ' mg/L' },
  { clave: 'nitritos', nombre: 'Nitritos', min: 0, max: 0.25, unidad: ' mg/L' },
  { clave: 'nitratos', nombre: 'Nitratos', min: 0, max: 40, unidad: ' mg/L' },
  { clave: 'kh', nombre: 'KH', min: 3, max: 10, unidad: ' °dH' },
  { clave: 'gh', nombre: 'GH', min: 4, max: 14, unidad: ' °dH' },
];
const ENCUESTA = { excelente: { texto: 'Excelente', tono: 'exito', icono: 'smile' }, bien: { texto: 'Bien', tono: 'info', icono: 'thumbs-up' }, mejorable: { texto: 'Mejorable', tono: 'peligro', icono: 'frown' } };

export default function Reportes({ params = {}, consulta = {} }) {
  usarEstilos(import.meta.url, './servicios.css');
  return params.id ? html`<${LecturaReporte} id=${params.id} />` : html`<${ListaReportes} q=${consulta} />`;
}

function ListaReportes({ q }) {
  const vista = VISTAS.some((v) => v.id === q.vista) ? q.vista : 'todos';
  const pagina = Math.max(1, Number(q.pagina) || 1);
  const tecnico = rolActual() === 'tecnico';
  const filtro = { estado: vista === 'pendiente' ? 'pendiente' : null, atrasados: vista === 'atrasados', conAlerta: vista === 'alerta', tecnicoId: q.tecnico || null, texto: q.q || null };
  const lista = usarConsulta('reportes.listar', { filtro, pagina, porPagina: POR_PAGINA });
  const personas = usarConsulta('sesion.personas', {});
  const d = lista.datos.value;
  const [texto, setTexto] = useState(q.q || '');
  const ir = (cambios) => {
    const s = { ...q, ...cambios };
    if (!('pagina' in cambios)) delete s.pagina;
    for (const k of Object.keys(s)) if (s[k] === '' || s[k] == null) delete s[k];
    navegar(construir('/servicios/reportes', {}, s), { reemplazar: true });
  };
  const primera = useRef(true);
  useEffect(() => {
    if (primera.current) { primera.current = false; return undefined; }
    const t = setTimeout(() => { if ((q.q || '') !== texto.trim()) ir({ q: texto.trim() }); }, 300);
    return () => clearTimeout(t);
  }, [texto]);

  const columnas = [
    { clave: 'visita', titulo: 'Visita', render: (r) => (r.cita ? textoCupo(r.cita.inicio) : formatoFecha(r.creadoEn, 'corta')) },
    { clave: 'cliente', titulo: 'Cliente', principal: true, render: (r) => html`<span><a href=${`#/servicios/reportes/${r.id}`}>${r.cliente?.nombre ?? 'Cliente'}</a><br /><span class="srv-tenue">${r.acuario?.nombre ?? ''}${r.acuario?.litros ? ` · ${r.acuario.litros} L` : ''}</span></span>` },
    !tecnico && { clave: 'tecnico', titulo: 'Técnico', ocultarEnMovil: true, render: (r) => r.tecnico?.nombre ?? '—' },
    { clave: 'estado', titulo: 'Estado', render: (r) => { const e = ESTADOS[r.estado] ?? { texto: r.estado, tono: 'neutro' }; return html`<span class="srv-celda-estado"><${Chip} tono=${e.tono} icono=${e.icono}>${e.texto}</${Chip}>${r.atrasado && html`<${Chip} tono="peligro" icono="alarm-clock">Fuera de plazo</${Chip}>`}</span>`; } },
    { clave: 'alertas', titulo: 'Alertas', render: (r) => (r.alertas.length ? html`<span class="srv-celda-estado">${r.alertas.map((a) => html`<${Chip} tono="aviso" icono="triangle-alert">${a}</${Chip}>`)}</span>` : html`<span class="srv-tenue">Ninguna</span>`) },
  ].filter(Boolean);

  const cuerpo = () => {
    if (lista.estado.value === 'error' && !d) return html`<${ErrorCarga} mensaje=${lista.error.value?.mensaje} alReintentar=${() => lista.recargar()} />`;
    if (!d) return html`<${Esqueleto} forma="tabla" filas=${8} />`;
    return html`<${Tabla} etiqueta="Reportes de visita" columnas=${columnas} filas=${d.elementos} claveFila=${(r) => r.id}
      alPulsarFila=${(r) => navegar(`/servicios/reportes/${r.id}`)}
      pagina=${d.total > POR_PAGINA ? { pagina, porPagina: POR_PAGINA, total: d.total, alCambiar: (p) => ir({ pagina: String(p) }) } : undefined}
      vacio=${html`<${Vacio} ilustracion="pez-roca" titulo=${vista === 'atrasados' ? 'Ningún reporte atrasado' : vista === 'alerta' ? 'Ningún reporte con alerta' : 'No hay reportes con estos filtros'}
        texto=${vista === 'atrasados' ? 'Todos los reportes de visitas cerradas se enviaron a tiempo.' : 'Cuando el técnico cierra una visita, su reporte aparece aquí.'}
        accion=${q.q || q.tecnico || vista !== 'todos' ? { etiqueta: 'Ver todos', alPulsar: () => { setTexto(''); navegar('/servicios/reportes', { reemplazar: true }); } } : undefined} />`} />`;
  };

  const tecnicos = (personas.datos.value ?? []).filter((u) => u.rol === 'tecnico');
  return html`<div class="srv-pagina">
    <${Cabecera} titulo="Reportes de visita"
      descripcion=${d ? `${pluralizar(d.conteos.todos, 'reporte', 'reportes')} · ${d.conteos.pendientes} sin enviar` : 'Lo que el técnico hizo y encontró en cada visita'} />
    <${NavServicios} activa="reportes" />
    ${d?.conteos.atrasados > 0 && vista !== 'atrasados' && html`<${Aviso} tono="aviso" accion=${{ etiqueta: 'Ver atrasados', alPulsar: () => ir({ vista: 'atrasados' }) }}>
      ${pluralizar(d.conteos.atrasados, 'reporte lleva', 'reportes llevan')} más tiempo del acordado sin enviarse al cliente.
    </${Aviso}>`}
    <${Pestanas} etiqueta="Vistas de reportes" activa=${vista}
      pestanas=${VISTAS.map((v) => ({ id: v.id, etiqueta: v.etiqueta, contador: d?.conteos[v.conteo], enlace: construir('/servicios/reportes', {}, { ...q, vista: v.id === 'todos' ? '' : v.id, pagina: '' }) }))} />
    <div class="srv-filtros-fila">
      <${Campo} etiqueta="Buscar cliente" tipo="buscar" valor=${texto} alCambiar=${setTexto} marcador="Nombre del cliente" />
      ${!tecnico && html`<${Selector} etiqueta="Técnico" valor=${q.tecnico || ''} alCambiar=${(v) => ir({ tecnico: v })}
        opciones=${[{ valor: '', etiqueta: 'Todos' }, ...tecnicos.map((t) => ({ valor: t.id, etiqueta: t.nombre }))]} />`}
    </div>
    ${cuerpo()}
  </div>`;
}

function LecturaReporte({ id }) {
  const consulta = usarConsulta('reportes.obtener', { id });
  const d = consulta.datos.value;
  const [enviando, setEnviando] = useState(false);
  const volver = html`<a class="srv-enlace" href="#/servicios/reportes"><${Icono} nombre="arrow-left" tamano=${16} />Reportes</a>`;
  if (consulta.estado.value === 'error' && !d) {
    return html`<div class="srv-pagina">${volver}<h1 class="sr-only">Reporte de visita</h1>
      ${consulta.error.value?.codigo === 'NO_ENCONTRADO'
        ? html`<${Vacio} ilustracion="pez-roca" titulo="Este reporte no existe" texto="Puede que el enlace esté mal copiado." accion=${{ etiqueta: 'Ver los reportes', href: '/servicios/reportes' }} />`
        : html`<${ErrorCarga} mensaje=${consulta.error.value?.mensaje} alReintentar=${() => consulta.recargar()} />`}</div>`;
  }
  if (!d || d.reporte.id !== id) return html`<div class="srv-pagina">${volver}<h1 class="sr-only">Reporte de visita</h1><${Esqueleto} forma="tarjeta" filas=${3} /></div>`;
  const { reporte: r, cita, cliente, acuario, tecnico, fotos, serie, mensajes, enlace } = d;
  const e = ESTADOS[r.estado] ?? { texto: r.estado, tono: 'neutro' };
  const fechaPropia = serie.find((x) => x.id === r.id)?.fecha ?? (r.salidaEn ?? r.creadoEn).slice(0, 10);
  const anterior = serie.filter((x) => x.id !== r.id && x.fecha < fechaPropia).at(-1);
  const puedeEnviar = ['borrador', 'pendiente-subida'].includes(r.estado) && permite('reportes.editar', r);
  const antes = fotos.filter((f) => f.momento === 'antes');
  const despues = fotos.filter((f) => f.momento === 'despues');
  const enviar = async () => {
    const ok = await confirmar({ titulo: `¿Enviar el reporte a ${cliente?.nombre}?`, descripcion: 'Le llega por WhatsApp con su enlace para verlo y, al día siguiente, la encuesta de la visita.', confirmar: 'Enviar reporte' });
    if (!ok) return;
    setEnviando(true);
    const res = await api.reportes.enviar({ id: r.id, version: r.version });
    setEnviando(false);
    notificar(res.ok ? { tono: 'exito', texto: `Reporte enviado a ${cliente?.nombre}.` } : { tono: 'error', texto: res.error.mensaje });
  };
  const serieParametro = (clave) => serie.filter((x) => x.parametros?.[clave] != null).map((x) => ({ x: x.fecha, y: Number(x.parametros[clave]) }));
  const nitratos = serieParametro('nitratos');
  const ph = serieParametro('ph');

  return html`<div class="srv-pagina">
    ${volver}
    <${Cabecera} titulo=${`Reporte de ${cliente?.nombre ?? 'visita'}`}
      descripcion=${`${acuario?.nombre ?? ''}${acuario?.litros ? ` · ${acuario.litros} L` : ''} · ${cita ? `${formatoFecha(cita.inicio, 'completa')}, ${formatoHora(cita.inicio)}` : formatoFecha(r.creadoEn, 'corta')}`}
      acciones=${html`
        ${enlace && html`<${Boton} icono="external-link" href=${enlace.replace(/^\//, '')}>Ver como lo ve el cliente</${Boton}>`}
        ${puedeEnviar && html`<${Boton} variante="principal" icono="send" cargando=${enviando} alPulsar=${enviar}>Enviar al cliente</${Boton}>`}`} />
    <${NavServicios} activa="reportes" />
    <div class="srv-panel__estado">
      <${Chip} tono=${e.tono} icono=${e.icono}>${e.texto}</${Chip}>
      ${r.atrasado && html`<${Chip} tono="peligro" icono="alarm-clock">Fuera de plazo</${Chip}>`}
      ${r.resultado === 'fallido' && html`<${Chip} tono="peligro" icono="circle-x">Visita fallida</${Chip}>`}
      ${r.encuesta && html`<${Chip} tono=${ENCUESTA[r.encuesta.respuesta]?.tono} icono=${ENCUESTA[r.encuesta.respuesta]?.icono}>Encuesta: ${ENCUESTA[r.encuesta.respuesta]?.texto}</${Chip}>`}
    </div>
    ${r.alertas.length > 0 && html`<${Aviso} tono="aviso" titulo="Para revisar">${r.alertas.join('. ')}.</${Aviso}>`}
    <div class="srv-reporte">
      <div class="srv-reporte__columna">
        ${r.resultado === 'fallido' ? html`<${Tarjeta} titulo="Motivo de la visita fallida"><p>${r.motivoFallo || 'Sin motivo registrado.'}</p></${Tarjeta}>` : html`
        <${Tarjeta} titulo="Antes y después">
          ${fotos.length ? html`<div class="srv-fotos">
            ${[['Antes', antes], ['Después', despues]].map(([nombre, lista]) => html`<div>
              ${lista.length ? lista.slice(0, 2).map((f) => html`<figure class="srv-foto"><img src=${f.url} alt=${`${nombre} de la visita: ${acuario?.nombre ?? 'acuario'}`} loading="lazy" /><figcaption>${nombre}</figcaption></figure>`)
                : html`<p class="srv-tenue">Sin foto de ${String(nombre).toLowerCase()}.</p>`}
            </div>`)}
          </div>` : html`<p class="srv-tenue">El técnico no subió fotos en esta visita.</p>`}
        </${Tarjeta}>
        <${Tarjeta} titulo="Parámetros del agua" subtitulo=${anterior ? `Comparados con la visita del ${formatoFecha(anterior.fecha, 'corta')}` : undefined}>
          ${Object.keys(r.parametros || {}).length ? html`<ul class="srv-parametros">
            ${PARAMETROS.filter((p) => r.parametros[p.clave] != null).map((base) => {
              const p = { ...base, ...(d.rangos?.[base.clave] || {}) };
              const v = Number(r.parametros[p.clave]);
              const fuera = v < p.min || v > p.max;
              const previo = anterior?.parametros?.[p.clave];
              return html`<li key=${p.clave} class=${'srv-parametro' + (fuera ? ' es-fuera' : '')}>
                <span class="srv-tenue">${p.nombre}</span>
                <strong>${cifra(v)}${p.unidad}</strong>
                <span class="srv-tenue">${fuera ? 'Fuera de lo habitual' : 'En rango'}${previo != null ? ` · antes ${cifra(Number(previo))}` : ''}</span>
              </li>`;
            })}
          </ul>
          ${(nitratos.length >= 3 || ph.length >= 3) && html`<${GraficoLineas} titulo=${nitratos.length >= 3 ? 'Nitratos en las últimas visitas' : 'pH en las últimas visitas'}
            descripcion="Valor medido en cada visita a este acuario" formato="numero" decimales=${nitratos.length >= 3 ? 0 : 1} ejeX="fecha" alto=${180}
            series=${[{ nombre: nitratos.length >= 3 ? 'Nitratos (mg/L)' : 'pH', puntos: nitratos.length >= 3 ? nitratos : ph }]} />`}`
            : html`<p class="srv-tenue">No se midieron parámetros.</p>`}
        </${Tarjeta}>
        <${Tarjeta} titulo="Lo que se hizo">
          ${r.estadoInicial && html`<p><strong>Cómo lo encontró:</strong> ${r.estadoInicial}</p>`}
          ${r.actividades?.length ? html`<ul class="srv-lista-simple">${r.actividades.map((a) => html`<li>${a}</li>`)}</ul>` : html`<p class="srv-tenue">Sin actividades registradas.</p>`}
          ${r.checklist?.length > 0 && html`<ul class="srv-checklist" aria-label="Revisión">
            ${r.checklist.map((c) => html`<li class=${c.ok ? '' : 'es-observacion'}><${Icono} nombre=${c.ok ? 'circle-check' : 'triangle-alert'} tamano=${16} etiqueta=${c.ok ? 'Bien' : 'Con observación'} /><span>${c.item}${c.nota ? `: ${c.nota}` : ''}</span></li>`)}
          </ul>`}
        </${Tarjeta}>`}
        ${(r.recomendaciones || r.productos?.length) && html`<${Tarjeta} titulo="Recomendaciones">
          ${r.recomendaciones && html`<p>${r.recomendaciones}</p>`}
          ${r.productos?.length > 0 && html`<ul class="srv-lista-simple">${r.productos.map((p) => html`<li><strong>${p.nombre}</strong>${p.precio ? ` (${formatoPesos(p.precio)})` : ''}: ${p.motivo}</li>`)}</ul>`}
        </${Tarjeta}>`}
      </div>
      <div class="srv-reporte__columna">
        <${Tarjeta} titulo="Visita">
          <${ParesValor} pares=${[
            { etiqueta: 'Cliente', valor: html`<a href=${`#/clientes/${cliente?.id}`}>${cliente?.nombre}</a>` },
            { etiqueta: 'Acuario', valor: acuario ? html`<a href=${`#/clientes/${cliente?.id ?? acuario.clienteId}/acuarios?acuario=${acuario.id}`}>${acuario.nombre}${acuario.litros ? ` · ${acuario.litros} L` : ''}</a>` : '—' },
            { etiqueta: 'Servicio', valor: cita?.tipoServicio?.nombre ?? '—' },
            { etiqueta: 'Técnico', valor: tecnico?.nombre ?? '—' },
            { etiqueta: 'Llegada y salida', valor: r.llegadaEn ? `${formatoHora(r.llegadaEn)}${r.salidaEn ? ` a ${formatoHora(r.salidaEn)}` : ''}` : '—' },
            { etiqueta: 'Próximo mantenimiento', valor: r.frecuenciaRecomendadaDias ? `En ${r.frecuenciaRecomendadaDias} días` : '—' },
            { etiqueta: 'Conformidad', valor: r.conformidad ? `${r.conformidad.nombre}, ${formatoHora(r.conformidad.en)}` : 'Sin firma' },
          ]} />
          ${cita && html`<a class="srv-enlace" href=${'#' + construir('/servicios/agenda', {}, { semana: cita.inicio.slice(0, 10), cita: cita.id })}>Ver la visita en la agenda</a>`}
        </${Tarjeta}>
        <${Tarjeta} titulo="Mensajes al cliente">
          ${mensajes.length ? html`<ul class="srv-panel__mensajes">${mensajes.map((m) => html`<li key=${m.id} class="srv-panel__mensaje"><span>${m.cuerpo}</span>
            <span class="srv-tenue">${formatoFecha(m.programadoPara ?? m.creadoEn, 'dia')}, ${formatoHora(m.programadoPara ?? m.creadoEn)}</span></li>`)}</ul>`
            : html`<p class="srv-tenue">${puedeEnviar ? 'El reporte todavía no se ha enviado.' : 'No hay mensajes ligados a este reporte.'}</p>`}
        </${Tarjeta}>
      </div>
    </div>
  </div>`;
}
