// @ts-check
/**
 * Pestañas del detalle de una conexión (PV-17): resumen, cola, historial, registro técnico y
 * configuración. Cada acción pasa por la API; las consultas se refrescan con sus eventos.
 */
import { html } from '../../app/html.js';
import { useState, useEffect } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { navegar } from '../../app/enrutador.js';
import { formatoNumero, formatoHora, formatoFecha, pluralizar } from '../../nucleo/formato.js';
import {
  Boton, Campo, Selector, Interruptor, Segmentado, Chip, Tarjeta, ParesValor, Tabla, Panel, Aviso, Vacio, Icono,
  Esqueleto, notificar, usarMovil,
} from '../../ui/index.js';
import {
  BarraSalud, ChipSinc, tituloSinc, nombreCorte, fechaHora, permite, aCsv, descargarTexto, presentacion,
} from './comun.js';

const NOMBRES_REVISION = {
  'identidad-dudosa': 'Mismo documento, otro nombre',
  'telefono-invalido': 'Teléfono que no sirve',
  'nota-credito-sin-factura': 'Nota crédito sin su factura',
  'estructura-cambiada': 'Informe con columnas distintas',
  'cumpleanos-sin-vincular': 'Cumpleaños sin cliente',
};

const ESTADOS_CORTE = {
  programado: { texto: 'Programado', tono: 'neutro', icono: 'clock' },
  pendiente: { texto: 'Esperando el informe', tono: 'info', icono: 'hourglass' },
  'en-pausa': { texto: 'En pausa', tono: 'neutro', icono: 'circle-pause' },
  completa: { texto: 'Leído', tono: 'exito', icono: 'circle-check' },
  'con-advertencias': { texto: 'Leído con avisos', tono: 'aviso', icono: 'triangle-alert' },
  reintentando: { texto: 'Se reintenta', tono: 'aviso', icono: 'history' },
  fallido: { texto: 'No se leyó', tono: 'peligro', icono: 'circle-x' },
  'en-curso': { texto: 'Leyendo', tono: 'info', icono: 'loader-circle' },
};

/** @param {{dato: any, alAbrirSinc: (id: string) => void}} p */
export function Resumen({ dato, alAbrirSinc }) {
  const { conector, detalle, metricas24h, credencial } = dato;
  const id = conector.id;
  return html`<div class="cnx-seccion">
    <div class="cnx-dos">
      <${Tarjeta} titulo="Últimas 24 horas" nivel=${2}>
        <${BarraSalud} salud=${metricas24h} />
        <${ParesValor} columnas=${2} pares=${[
          { etiqueta: 'Operaciones', valor: formatoNumero(metricas24h.operaciones) },
          { etiqueta: 'Con error', valor: formatoNumero(metricas24h.errores) },
          { etiqueta: 'Respuesta media', valor: metricas24h.latenciaMediaMs != null ? `${formatoNumero(metricas24h.latenciaMediaMs)} ms` : '—' },
          { etiqueta: 'En cola', valor: formatoNumero(conector.resumen.enCola) },
        ]} />
      </${Tarjeta}>
      <${Tarjeta} titulo="Cuenta enlazada" nivel=${2}>
        ${credencial
          ? html`<${ParesValor} pares=${[
            { etiqueta: 'Acceso', valor: credencial.tipo },
            { etiqueta: 'Cuenta', valor: credencial.cuenta },
            { etiqueta: 'Credencial', valor: html`<span class="cnx-mascara">${credencial.mascara}</span>${credencial.vencida ? html` <${Chip} tono="peligro" icono="key-round">Vencida</${Chip}>` : null}` },
            { etiqueta: 'Última sincronización', valor: fechaHora(conector.resumen.ultima) },
          ]} />`
          : html`<p class="cnx-texto-suave">Todavía no hay una cuenta enlazada. Configúrala en la pestaña Configuración.</p>`}
      </${Tarjeta}>
    </div>
    ${id === 'ventas' && html`<${ResumenVentas} detalle=${detalle} alAbrirSinc=${alAbrirSinc} />`}
    ${id === 'archivos' && html`<${ResumenArchivos} detalle=${detalle} />`}
    ${id === 'chat-interno' && html`<${ResumenChat} detalle=${detalle} />`}
    ${id === 'calendario' && html`<${ResumenCalendario} detalle=${detalle} conector=${conector} />`}
    ${id === 'atia' && html`<${ResumenAtia} detalle=${detalle} />`}
  </div>`;
}

/** @param {{detalle: any, alAbrirSinc: (id: string) => void}} p */
function ResumenVentas({ detalle, alAbrirSinc }) {
  const mes = detalle.mes ?? {};
  const revisar = Object.entries(detalle.porRevisar ?? {});
  const cumple = detalle.cumpleanos;
  return html`
    <${Tarjeta} titulo="Cortes de hoy" subtitulo="El sistema de ventas deja sus informes en la carpeta compartida en cada corte; se leen unos minutos después." nivel=${2}>
      <ol class="cnx-cortes">
        ${(detalle.cortesHoy ?? []).map((c, i) => {
          const e = /** @type {any} */ (ESTADOS_CORTE)[c.estado] ?? ESTADOS_CORTE.programado;
          return html`<li class="cnx-corte">
            <div class="cnx-corte__hora"><strong>${formatoHora(c.corte)}</strong><span>${i === 0 ? 'Primer corte' : 'Segundo corte'}</span></div>
            <div class="cnx-corte__estado"><${Chip} tono=${e.tono} icono=${e.icono}>${e.texto}</${Chip}></div>
            <p class="cnx-corte__texto">
              ${c.estado === 'programado' && `Se leerá a las ${formatoHora(c.esperadoEn)}`}
              ${c.estado === 'pendiente' && 'El informe aún no aparece en la carpeta.'}
              ${c.estado === 'en-pausa' && 'Se leerá al reanudar la conexión.'}
              ${(c.estado === 'completa' || c.estado === 'con-advertencias') && `${pluralizar(c.documentos ?? 0, 'documento')} · recibido a las ${formatoHora(c.recibidoEn)}`}
              ${c.estado === 'reintentando' && `${c.causa ?? 'No se pudo leer.'} ${c.reintentoEn ? `Nuevo intento a las ${formatoHora(c.reintentoEn)}` : 'Espera a que vuelva la conexión.'}`}
              ${c.estado === 'fallido' && (c.causa ?? 'No se pudo leer.')}
            </p>
            ${c.sincronizacionId && html`<${Boton} variante="discreto" tamano="sm" alPulsar=${() => alAbrirSinc(c.sincronizacionId)}>Ver lectura</${Boton}>`}
          </li>`;
        })}
      </ol>
    </${Tarjeta}>
    <div class="cnx-dos">
      <${Tarjeta} titulo="Últimos 30 días" nivel=${2}>
        <${ParesValor} columnas=${2} pares=${[
          { etiqueta: 'Lecturas', valor: formatoNumero(mes.lecturas) },
          { etiqueta: 'Con avisos', valor: formatoNumero(mes.conAvisos) },
          { etiqueta: 'No leídas', valor: formatoNumero(mes.fallidas) },
          { etiqueta: 'Documentos', valor: formatoNumero(mes.documentos) },
          { etiqueta: 'Clientes nuevos', valor: formatoNumero(mes.clientesNuevos) },
          { etiqueta: 'Cumpleaños', valor: cumple ? `${formatoFecha(cumple.inicio, 'dia')} · ${pluralizar(cumple.leidos ?? 0, 'fila')}` : '—' },
        ]} />
      </${Tarjeta}>
      <${Tarjeta} titulo="Para revisar" nivel=${2} accion=${revisar.length ? html`<${Boton} variante="discreto" tamano="sm" iconoFinal="arrow-right" href="/clientes/revisar">Abrir revisión</${Boton}>` : null}>
        ${revisar.length
          ? html`<ul class="cnx-lista-simple">${revisar.map(([tipo, n]) => html`<li><span>${/** @type {any} */ (NOMBRES_REVISION)[tipo] ?? tipo}</span><strong>${formatoNumero(n)}</strong></li>`)}</ul>`
          : html`<p class="cnx-texto-suave">Las ventas leídas coinciden con la cartera. Nada que revisar.</p>`}
      </${Tarjeta}>
    </div>`;
}

/** @param {{detalle: any}} p */
function ResumenArchivos({ detalle }) {
  const informes = detalle.informes ?? [];
  return html`<${Tarjeta} titulo="Informes recientes en la carpeta" nivel=${2} subtitulo=${`${pluralizar(detalle.fotos?.total ?? 0, 'foto')} de reportes de servicio guardadas.`}>
    ${informes.length
      ? html`<ul class="cnx-lista-simple">${informes.map((a) => html`<li><span class="cnx-archivo"><${Icono} nombre="file-spreadsheet" tamano=${16} />${a.nombre}</span><span class="cnx-texto-suave">${fechaHora(a.creadoEn)}</span></li>`)}</ul>`
      : html`<p class="cnx-texto-suave">La carpeta aún no tiene informes. Aparecerán tras el próximo corte de ventas.</p>`}
  </${Tarjeta}>`;
}

const ESTADO_COPIA = { enviada: ['Copiado', 'exito'], 'en-cola': ['En cola', 'aviso'], fallida: ['No se copió', 'peligro'] };

/** @param {{detalle: any}} p */
function ResumenChat({ detalle }) {
  return html`<div class="cnx-dos">
    <${Tarjeta} titulo="Últimos avisos copiados" nivel=${2}>
      ${detalle.copias?.length
        ? html`<ul class="cnx-lista-simple">${detalle.copias.map((n) => {
          const [t, tono] = /** @type {any} */ (ESTADO_COPIA)[n.estado] ?? ['—', 'neutro'];
          return html`<li><span class="cnx-recorte">${n.texto}</span><${Chip} tono=${tono}>${t}</${Chip}></li>`;
        })}</ul>`
        : html`<p class="cnx-texto-suave">Aún no se ha copiado ningún aviso a Zoho Cliq.</p>`}
    </${Tarjeta}>
    <${Tarjeta} titulo="Personas sin usuario en el chat" nivel=${2} subtitulo="Sus avisos se copian al canal de la regla.">
      ${detalle.sinUsuario?.length
        ? html`<ul class="cnx-lista-simple">${detalle.sinUsuario.map((u) => html`<li><span>${u.nombre}</span></li>`)}</ul>`
        : html`<p class="cnx-texto-suave">Todo el equipo tiene usuario en el chat.</p>`}
    </${Tarjeta}>
  </div>`;
}

/** @param {{detalle: any, conector: any}} p */
function ResumenCalendario({ detalle, conector }) {
  if (conector.estado === 'configurando') {
    return html`<${Vacio} ilustracion="burbujas" titulo="El calendario aún no está conectado"
      texto=${`Al conectarlo, cada visita aparece en el calendario de su técnico. Hay ${pluralizar(detalle.proximas ?? 0, 'visita')} en los próximos 14 días.`}
      accion=${permite('conexiones.gestionar') ? { etiqueta: 'Configurar calendario', href: `#/conexiones/calendario?pestana=configuracion` } : undefined} />`;
  }
  return html`<${Tarjeta} titulo="Visitas de los próximos 14 días" nivel=${2} subtitulo=${`${formatoNumero(detalle.publicadas)} de ${formatoNumero(detalle.proximas)} publicadas`}>
    <ul class="cnx-lista-simple">${(detalle.tecnicos ?? []).map((u) => html`<li><span>${u.nombre}</span><strong>${pluralizar(u.citas, 'visita')}</strong></li>`)}</ul>
  </${Tarjeta}>`;
}

const NOMBRE_PLANTILLA = { aprobada: 'Aprobadas', 'en-revision': 'En revisión', rechazada: 'Rechazadas', borrador: 'Borradores', recategorizada: 'Recategorizadas' };
const NOMBRE_CANAL = { whatsapp: 'WhatsApp', messenger: 'Messenger', instagram: 'Instagram' };

/** @param {{detalle: any}} p */
function ResumenAtia({ detalle }) {
  return html`<div class="cnx-dos">
    <${Tarjeta} titulo="Plantillas" nivel=${2} accion=${html`<${Boton} variante="discreto" tamano="sm" iconoFinal="arrow-right" href="/ajustes/plantillas">Ver plantillas</${Boton}>`}>
      <ul class="cnx-lista-simple">${Object.entries(detalle.plantillas ?? {}).map(([k, n]) => html`<li><span>${/** @type {any} */ (NOMBRE_PLANTILLA)[k] ?? k}</span><strong>${formatoNumero(n)}</strong></li>`)}</ul>
    </${Tarjeta}>
    <${Tarjeta} titulo="Conversaciones por canal" nivel=${2} subtitulo=${`${pluralizar(detalle.conversaciones ?? 0, 'conversación abierta', 'conversaciones abiertas')} · ${detalle.modo === 'asistido' ? 'envío asistido' : 'envío automático'}`}>
      <ul class="cnx-lista-simple">${Object.entries(detalle.canales ?? {}).map(([k, n]) => html`<li><span>${/** @type {any} */ (NOMBRE_CANAL)[k] ?? k}</span><strong>${formatoNumero(n)}</strong></li>`)}</ul>
    </${Tarjeta}>
  </div>`;
}

// ── Cola de salida ───────────────────────────────────────────────────────────

/** @param {{dato: any, alHecho: () => void}} p */
export function Cola({ dato, alHecho }) {
  const [enCurso, setEnCurso] = useState(/** @type {string|null} */ (null));
  const { conector, cola } = dato;
  const caida = conector.resumen.estado === 'desconectada';
  const gestiona = permite('conexiones.gestionar');
  async function reintentar(/** @type {any} */ el) {
    setEnCurso(el.tareaId);
    const r = await api.conexiones.sincronizar({ id: conector.id, elemento: el.tareaId });
    setEnCurso(null);
    if (!r.ok) { notificar({ tono: 'error', texto: r.error?.mensaje || 'No se pudo reintentar.' }); return; }
    const ok = r.datos?.recibo?.estado === 'completado';
    notificar({ tono: ok ? 'exito' : 'error', texto: ok ? `Listo: ${el.descripcion}` : `Volvió a fallar: ${r.datos?.recibo?.error?.mensaje ?? 'sin respuesta'}` });
    alHecho();
  }
  if (!cola.length) {
    return html`<${Vacio} ilustracion="burbujas" titulo="La cola está vacía" texto="Todo lo que salió por esta conexión se entregó. Si algo falla, queda aquí con su motivo y se reintenta solo." />`;
  }
  return html`<div class="cnx-seccion">
    ${caida && html`<${Aviso} tono="aviso" titulo="Nada sale mientras la conexión esté caída">Al reconectar, la cola se vacía sola en el orden en que llegó.</${Aviso}>`}
    <${Tabla} etiqueta="Elementos en cola" claveFila=${(f) => f.tareaId} filas=${cola} columnas=${[
      { clave: 'descripcion', titulo: 'Elemento', principal: true, render: (f) => html`<span class="cnx-recorte">${f.descripcion}</span>` },
      { clave: 'creadoEn', titulo: 'En cola desde', ocultarEnMovil: true, render: (f) => fechaHora(f.creadoEn) },
      { clave: 'intento', titulo: 'Intentos', alinear: 'der', render: (f) => formatoNumero(f.intento) },
      { clave: 'mensajeError', titulo: 'Motivo', render: (f) => f.mensajeError ?? '—' },
      { clave: 'proximoIntentoEn', titulo: 'Próximo intento', render: (f) => (f.enEsperaDeReconexion ? 'Al reconectar' : f.proximoIntentoEn ? formatoHora(f.proximoIntentoEn) : '—') },
      ...(gestiona ? [{ clave: 'accion', titulo: 'Acción', alinear: /** @type {'der'} */ ('der'), render: (f) => html`<${Boton} tamano="sm" variante="secundario" icono="rotate-cw"
        cargando=${enCurso === f.tareaId} deshabilitado=${caida} title=${caida ? 'Reconecta antes de reintentar' : undefined}
        alPulsar=${() => reintentar(f)} aria-label=${`Reintentar ahora: ${f.descripcion}`}>Reintentar ahora</${Boton}>` }] : []),
    ]} />
  </div>`;
}

// ── Historial de sincronizaciones ────────────────────────────────────────────

const POR_PAGINA = 15;
const FILTROS_SINC = [
  { valor: '', etiqueta: 'Todas' }, { valor: 'completa', etiqueta: 'Completas' }, { valor: 'con-advertencias', etiqueta: 'Con avisos' }, { valor: 'fallida', etiqueta: 'Fallidas' },
];

/** @param {{id: string, consulta: Record<string,string>}} p */
export function Historial({ id, consulta }) {
  const movil = usarMovil();
  const pagina = Math.max(1, Number(consulta.pagina) || 1);
  const filtro = consulta.estado ? { estado: consulta.estado } : {};
  const q = usarConsulta('conexiones.sincronizaciones', { conectorId: id, filtro, pagina, porPagina: POR_PAGINA });
  const ir = (/** @type {Record<string, any>} */ cambios) => {
    const s = new URLSearchParams({ ...consulta, pestana: 'historial', ...cambios });
    for (const [k, v] of [...s.entries()]) if (v === '' || v === 'undefined') s.delete(k);
    navegar(`/conexiones/${id}?${s}`, { reemplazar: true });
  };
  const datos = q.datos.value;
  return html`<div class="cnx-seccion">
    <div class="cnx-filtros">
      ${movil
        ? html`<${Selector} etiqueta="Resultado" opciones=${FILTROS_SINC} valor=${consulta.estado ?? ''} alCambiar=${(v) => ir({ estado: v, pagina: '' })} />`
        : html`<${Segmentado} etiqueta="Filtrar por resultado" valor=${consulta.estado ?? ''} alCambiar=${(v) => ir({ estado: v, pagina: '' })} opciones=${FILTROS_SINC} />`}
    </div>
    <${Tabla} etiqueta="Historial de sincronizaciones" claveFila=${(f) => f.id} filas=${datos?.elementos ?? []}
      cargando=${q.estado.value === 'cargando' && !datos} error=${q.estado.value === 'error' ? q.error.value?.mensaje ?? 'No se pudo cargar el historial.' : undefined}
      alReintentar=${() => q.recargar()} alPulsarFila=${(f) => ir({ sinc: f.id })}
      vacio=${html`<${Vacio} compacto ilustracion="pecera" titulo=${consulta.estado ? 'Ninguna sincronización con ese resultado' : 'Aún no hay sincronizaciones'} texto="Aquí queda cada lectura con lo leído, lo creado y lo rechazado." />`}
      pagina=${datos ? { pagina, porPagina: POR_PAGINA, total: datos.total, alCambiar: (p) => ir({ pagina: String(p) }) } : undefined}
      columnas=${[
        { clave: 'inicio', titulo: 'Inicio', render: (f) => fechaHora(f.inicio) },
        { clave: 'titulo', titulo: 'Lectura', principal: true, render: (f) => html`${tituloSinc(f)}` },
        { clave: 'estado', titulo: 'Resultado', render: (f) => html`<${ChipSinc} sinc=${f} />` },
        { clave: 'leidos', titulo: 'Leídos', alinear: 'der', ocultarEnMovil: true, render: (f) => formatoNumero(f.leidos) },
        { clave: 'creados', titulo: 'Creados', alinear: 'der', render: (f) => formatoNumero(f.creados) },
        { clave: 'actualizados', titulo: 'Actualizados', alinear: 'der', ocultarEnMovil: true, render: (f) => formatoNumero(f.actualizados) },
        { clave: 'rechazados', titulo: 'Rechazados', alinear: 'der', ocultarEnMovil: true, render: (f) => formatoNumero(f.rechazados?.length ?? 0) },
      ]} />
    <${DetalleSinc} id=${consulta.sinc} conectorId=${id} alCerrar=${() => ir({ sinc: '' })} />
  </div>`;
}

/** Panel lateral con una sincronización. @param {{id?: string, conectorId: string, alCerrar: () => void}} p */
function DetalleSinc({ id, conectorId, alCerrar }) {
  const q = usarConsulta('conexiones.sincronizaciones', { conectorId, filtro: {}, pagina: 1, porPagina: 200 });
  const s = id ? q.datos.value?.elementos?.find((x) => x.id === id) : null;
  return html`<${Panel} abierto=${!!id} titulo=${s ? tituloSinc(s) : 'Sincronización'} subtitulo=${s ? fechaHora(s.inicio) : ''} alCerrar=${alCerrar}>
    ${!s ? (q.estado.value === 'cargando' ? html`<${Esqueleto} forma="lista" filas=${4} />` : html`<p class="cnx-texto-suave">Esa sincronización ya no está en el historial.</p>`) : html`
      <div class="cnx-panel">
        <div><${ChipSinc} sinc=${s} /></div>
        ${s.estado === 'fallida' && html`<${Aviso} tono=${s.enEspera || s.reintentoEn ? 'aviso' : 'peligro'} titulo=${s.causa ?? 'No se completó.'}>
          ${s.enEspera ? 'Se leerá apenas vuelva la conexión.' : s.reintentoEn ? `Nuevo intento a las ${formatoHora(s.reintentoEn)}` : 'Lo no leído entra en la siguiente lectura.'}</${Aviso}>`}
        <${ParesValor} columnas=${2} pares=${[
          { etiqueta: 'Leídos', valor: formatoNumero(s.leidos) },
          { etiqueta: 'Creados', valor: formatoNumero(s.creados) },
          { etiqueta: 'Actualizados', valor: formatoNumero(s.actualizados) },
          { etiqueta: 'Repetidos', valor: formatoNumero(s.repetidos ?? 0) },
          { etiqueta: 'Intentos', valor: formatoNumero(s.intentos ?? 1) },
          { etiqueta: 'Terminó', valor: s.fin ? formatoHora(s.fin) : '—' },
          ...(s.ventana ? [{ etiqueta: 'Ventas desde', valor: fechaHora(s.ventana.desde) }, { etiqueta: 'Hasta', valor: fechaHora(s.ventana.hasta) }] : []),
        ]} />
        ${s.archivos?.length > 0 && html`<section><h3 class="cnx-subtitulo">Archivos</h3>
          <ul class="cnx-lista-simple">${s.archivos.map((a) => html`<li><span class="cnx-archivo"><${Icono} nombre="file-spreadsheet" tamano=${16} />${a.nombre}</span><span class="cnx-texto-suave">${a.estado === 'faltante' ? 'No apareció' : pluralizar(a.filas ?? 0, 'fila')}</span></li>`)}</ul></section>`}
        ${s.rechazados?.length > 0 && html`<section><h3 class="cnx-subtitulo">Rechazados</h3>
          <ul class="cnx-lista-simple cnx-lista-simple--rechazos">${s.rechazados.map((r) => html`<li><span>${r.fila ? `Fila ${r.fila}` : 'General'}</span><span>${r.causa}</span></li>`)}</ul></section>`}
        ${s.casos?.length > 0 && html`<${Aviso} tono="info" titulo=${`${pluralizar(s.casos.length, 'dato quedó', 'datos quedaron')} para revisar`}
          accion=${{ etiqueta: 'Abrir revisión', href: '#/clientes/revisar' }}>Nadie pierde la venta: la compra quedó registrada y el dato espera confirmación.</${Aviso}>`}
        ${s.clientesNuevos?.length > 0 && html`<p class="cnx-texto-suave">${pluralizar(s.clientesNuevos.length, 'cliente nuevo', 'clientes nuevos')} en la cartera.</p>`}
      </div>`}
  </${Panel}>`;
}

// ── Registro técnico ─────────────────────────────────────────────────────────

const POR_PAGINA_REG = 25;
const DIRECCIONES = [{ valor: '', etiqueta: 'Ambas direcciones' }, { valor: 'saliente', etiqueta: 'Salientes' }, { valor: 'entrante', etiqueta: 'Entrantes' }];
const RESULTADOS = [{ valor: '', etiqueta: 'Todos' }, { valor: 'ok', etiqueta: 'Bien' }, { valor: 'error', etiqueta: 'Con error' }];

/** @param {{id: string}} p */
export function Registro({ id }) {
  const [filtro, setFiltro] = useState({ direccion: '', resultado: '', operacion: '', texto: '' });
  const [texto, setTexto] = useState('');
  const [pagina, setPagina] = useState(1);
  const [abierto, setAbierto] = useState(/** @type {any} */ (null));
  const [descargando, setDescargando] = useState(false);
  useEffect(() => { const t = setTimeout(() => { setFiltro((f) => ({ ...f, texto })); setPagina(1); }, 250); return () => clearTimeout(t); }, [texto]);
  const limpio = Object.fromEntries(Object.entries(filtro).filter(([, v]) => v));
  const q = usarConsulta('conexiones.registro', { conectorId: id, filtro: limpio, pagina, porPagina: POR_PAGINA_REG });
  const datos = q.datos.value;
  const cambiar = (/** @type {string} */ k, /** @type {string} */ v) => { setFiltro((f) => ({ ...f, [k]: v })); setPagina(1); };

  async function descargar() {
    setDescargando(true);
    /** @type {any[]} */
    const todos = [];
    for (let p = 1; p <= 10; p += 1) {
      const r = await api.conexiones.registro({ conectorId: id, filtro: limpio, pagina: p, porPagina: 200 });
      if (!r.ok) { setDescargando(false); notificar({ tono: 'error', texto: r.error?.mensaje || 'No se pudo descargar el registro.' }); return; }
      todos.push(...r.datos.elementos);
      if (todos.length >= r.datos.total) break;
    }
    const filas = todos.map((x) => ({ ...x, carga: x.carga ?? '' }));
    descargarTexto(`registro-${id}.csv`, aCsv(['instante', 'direccion', 'operacion', 'estadoHttp', 'latenciaMs', 'intento', 'correlacion', 'carga'], filas));
    setDescargando(false);
    notificar({ tono: 'exito', texto: `Registro descargado: ${pluralizar(todos.length, 'evento')}.` });
  }

  return html`<div class="cnx-seccion">
    <div class="cnx-filtros cnx-filtros--registro">
      <${Campo} tipo="buscar" etiqueta="Buscar en el registro" etiquetaOculta marcador="Documento, archivo, operación…" valor=${texto} alCambiar=${setTexto} />
      <${Selector} etiqueta="Dirección" etiquetaOculta opciones=${DIRECCIONES} valor=${filtro.direccion} alCambiar=${(v) => cambiar('direccion', v)} />
      <${Selector} etiqueta="Resultado" etiquetaOculta opciones=${RESULTADOS} valor=${filtro.resultado} alCambiar=${(v) => cambiar('resultado', v)} />
      <${Selector} etiqueta="Operación" etiquetaOculta opciones=${[{ valor: '', etiqueta: 'Todas las operaciones' }, ...(datos?.operaciones ?? []).map((o) => ({ valor: o, etiqueta: o }))]}
        valor=${filtro.operacion} alCambiar=${(v) => cambiar('operacion', v)} />
      <${Boton} variante="secundario" icono="download" cargando=${descargando} alPulsar=${descargar}>Descargar registro</${Boton}>
    </div>
    <${Tabla} etiqueta="Registro técnico" claveFila=${(f) => f.id} filas=${datos?.elementos ?? []}
      cargando=${q.estado.value === 'cargando' && !datos} error=${q.estado.value === 'error' ? q.error.value?.mensaje ?? 'No se pudo cargar el registro.' : undefined}
      alReintentar=${() => q.recargar()} alPulsarFila=${(f) => setAbierto(f)}
      vacio=${html`<${Vacio} compacto ilustracion="pez-roca" titulo="Ningún evento con esos filtros" texto="Quita algún filtro para ver más actividad." />`}
      pagina=${datos ? { pagina, porPagina: POR_PAGINA_REG, total: datos.total, alCambiar: setPagina } : undefined}
      columnas=${[
        { clave: 'instante', titulo: 'Momento', render: (f) => fechaHora(f.instante) },
        { clave: 'operacion', titulo: 'Operación', principal: true, render: (f) => html`<span class="cnx-codigo">${f.operacion}</span>` },
        { clave: 'direccion', titulo: 'Dirección', ocultarEnMovil: true, render: (f) => html`<${Icono} nombre=${f.direccion === 'entrante' ? 'arrow-down' : 'arrow-up'} tamano=${16} /> ${f.direccion === 'entrante' ? 'Entrante' : 'Saliente'}` },
        { clave: 'estadoHttp', titulo: 'Resultado', render: (f) => html`<${Chip} tono=${f.estadoHttp >= 400 ? 'peligro' : 'exito'}>${f.estadoHttp >= 400 ? `Error ${f.estadoHttp}` : `Bien ${f.estadoHttp}`}</${Chip}>` },
        { clave: 'latenciaMs', titulo: 'Tiempo', alinear: 'der', ocultarEnMovil: true, render: (f) => (f.latenciaMs ? `${formatoNumero(f.latenciaMs)} ms` : '—') },
        { clave: 'intento', titulo: 'Intento', alinear: 'der', ocultarEnMovil: true, render: (f) => formatoNumero(f.intento) },
      ]} />
    <${Panel} abierto=${!!abierto} titulo=${abierto ? abierto.operacion : 'Evento'} subtitulo=${abierto ? fechaHora(abierto.instante) : ''} alCerrar=${() => setAbierto(null)}>
      ${abierto && html`<div class="cnx-panel">
        <${ParesValor} columnas=${2} pares=${[
          { etiqueta: 'Resultado', valor: String(abierto.estadoHttp) },
          { etiqueta: 'Dirección', valor: abierto.direccion === 'entrante' ? 'Entrante' : 'Saliente' },
          { etiqueta: 'Intento', valor: formatoNumero(abierto.intento) },
          { etiqueta: 'Tiempo', valor: abierto.latenciaMs ? `${formatoNumero(abierto.latenciaMs)} ms` : '—' },
        ]} />
        <section><h3 class="cnx-subtitulo">Correlación</h3><p class="cnx-codigo">${abierto.correlacion || '—'}</p></section>
        <section><h3 class="cnx-subtitulo">Contenido</h3><pre class="cnx-json">${JSON.stringify(abierto.carga ?? {}, null, 2)}</pre></section>
      </div>`}
    </${Panel}>
  </div>`;
}

// ── Configuración ────────────────────────────────────────────────────────────

/** @param {{dato: any, alHecho: () => void}} p */
export function Configuracion({ dato, alHecho }) {
  const { conector, detalle } = dato;
  const gestiona = permite('conexiones.gestionar');
  const [guardando, setGuardando] = useState(false);
  async function guardar(/** @type {any} */ config, /** @type {string} */ exito) {
    setGuardando(true);
    const r = await api.conexiones.configurar({ id: conector.id, config });
    setGuardando(false);
    if (!r.ok) { notificar({ tono: 'error', texto: r.error?.mensaje || 'No se pudo guardar.' }); return false; }
    notificar({ tono: 'exito', texto: exito });
    alHecho();
    return true;
  }
  const props = { conector, detalle, gestiona, guardando, guardar };
  return html`<div class="cnx-seccion">
    ${!gestiona && html`<${Aviso} tono="info">Solo Administración puede cambiar la configuración.</${Aviso}>`}
    ${conector.id === 'ventas' && html`<${ConfigVentas} ...${props} />`}
    ${conector.id === 'archivos' && html`<${ConfigArchivos} ...${props} />`}
    ${conector.id === 'chat-interno' && html`<${ConfigChat} ...${props} />`}
    ${conector.id === 'calendario' && html`<${ConfigCalendario} ...${props} />`}
    ${conector.id === 'atia' && html`<${ConfigAtia} ...${props} />`}
  </div>`;
}

/** @param {any} p */
function ConfigVentas({ conector, detalle, gestiona, guardando, guardar }) {
  const [carpeta, setCarpeta] = useState(conector.config?.carpeta ?? 'Ventas/Informes diarios');
  const [sistema, setSistema] = useState(conector.config?.sistema ?? 'Sistema de facturación de la tienda');
  return html`
    <${Tarjeta} titulo="Origen de los informes" nivel=${2}>
      <div class="cnx-formulario">
        <${Campo} etiqueta="Sistema de facturación" valor=${sistema} alCambiar=${setSistema} deshabilitado=${!gestiona} />
        <${Campo} etiqueta="Carpeta de Zoho WorkDrive" valor=${carpeta} alCambiar=${setCarpeta} deshabilitado=${!gestiona} ayuda="Donde el sistema deja los informes de cada corte." />
        ${gestiona && html`<div class="cnx-formulario__pie"><${Boton} variante="principal" cargando=${guardando} alPulsar=${() => guardar({ carpeta, sistema }, 'Origen de los informes guardado.')}>Guardar origen</${Boton}></div>`}
      </div>
    </${Tarjeta}>
    <${Tarjeta} titulo="Horario de corte" nivel=${2} subtitulo="Lunes a sábado en ambos cortes; domingos y festivos, solo el primero."
      accion=${html`<${Boton} variante="discreto" tamano="sm" iconoFinal="arrow-right" href="/ajustes/reglas">Cambiar en Ajustes</${Boton}>`}>
      <ul class="cnx-lista-simple">${(detalle.cortes ?? []).map((c) => html`<li><span>${nombreCorte(c).replace(/^corte/, 'Corte')}</span><strong>${formatoHora(c)}</strong></li>`)}</ul>
      ${detalle.leidoHasta && html`<p class="cnx-texto-suave">Ventas leídas hasta ${fechaHora(detalle.leidoHasta)}.</p>`}
    </${Tarjeta}>
    <${Tarjeta} titulo="Informes que se esperan" nivel=${2} subtitulo="Columnas obligatorias de cada archivo. Si cambian, la lectura se detiene y se abre un caso para revisar.">
      <div class="cnx-informes">
        ${Object.entries(detalle.informes ?? {}).map(([k, v]) => html`<section class="cnx-informe">
          <h3 class="cnx-subtitulo">${/** @type {any} */ (v).nombre}</h3>
          <p class="cnx-columnas">${/** @type {any} */ (v).columnas.map((c) => html`<span class=${`cnx-codigo${/** @type {any} */ (v).requeridas.includes(c) ? '' : ' cnx-codigo--opcional'}`}>${c}</span>`)}</p>
        </section>`)}
      </div>
    </${Tarjeta}>`;
}

/** @param {any} p */
function ConfigArchivos({ conector, gestiona, guardando, guardar }) {
  const [carpeta, setCarpeta] = useState(conector.config?.carpeta ?? 'Mr. Pez/Equipo');
  return html`<${Tarjeta} titulo="Carpeta compartida" nivel=${2}>
    <div class="cnx-formulario">
      <${Campo} etiqueta="Carpeta raíz" valor=${carpeta} alCambiar=${setCarpeta} deshabilitado=${!gestiona} ayuda="Aquí se leen los informes de ventas y se guardan las fotos de los reportes de servicio." />
      ${gestiona && html`<div class="cnx-formulario__pie"><${Boton} variante="principal" cargando=${guardando} alPulsar=${() => guardar({ carpeta }, 'Carpeta guardada.')}>Guardar carpeta</${Boton}></div>`}
    </div>
  </${Tarjeta}>`;
}

const DESTINOS = [
  { valor: 'persona', etiqueta: 'A la persona' },
  { valor: 'canal', etiqueta: 'Al canal' },
  { valor: 'persona-y-canal', etiqueta: 'A la persona y al canal' },
];

/** @param {any} p */
function ConfigChat({ detalle, gestiona, guardando, guardar }) {
  const [reglas, setReglas] = useState(/** @type {any[]} */ (detalle.reglas ?? []));
  const cambiar = (/** @type {number} */ i, /** @type {any} */ parche) => setReglas((rs) => rs.map((r, j) => (j === i ? { ...r, ...parche } : r)));
  const canales = (detalle.canales ?? []).map((c) => ({ valor: c.valor, etiqueta: c.etiqueta, descripcion: c.descripcion }));
  return html`<${Tarjeta} titulo="Qué avisos se copian a Zoho Cliq" nivel=${2} subtitulo="Las notificaciones de la aplicación siguen llegando igual; esto solo añade una copia en Zoho Cliq.">
    <ul class="cnx-reglas">
      ${reglas.map((r, i) => html`<li class="cnx-regla">
        <${Interruptor} etiqueta=${r.etiqueta} activo=${r.activa} deshabilitado=${!gestiona} alCambiar=${(v) => cambiar(i, { activa: v })} />
        <div class="cnx-regla__controles">
          <${Selector} etiqueta="Destino" opciones=${DESTINOS} valor=${r.destino} deshabilitado=${!gestiona || !r.activa} alCambiar=${(v) => cambiar(i, { destino: v })} />
          <${Selector} etiqueta="Canal" opciones=${canales} valor=${r.canal} deshabilitado=${!gestiona || !r.activa} alCambiar=${(v) => cambiar(i, { canal: v })} />
        </div>
      </li>`)}
    </ul>
    ${gestiona && html`<div class="cnx-formulario__pie"><${Boton} variante="principal" cargando=${guardando} alPulsar=${() => guardar({ reglas }, 'Reglas del chat guardadas.')}>Guardar reglas</${Boton}></div>`}
  </${Tarjeta}>`;
}

/** @param {any} p */
function ConfigCalendario({ conector, detalle, gestiona, guardando, guardar }) {
  const sinConfigurar = conector.estado === 'configurando';
  const [proveedor, setProveedor] = useState(conector.config?.proveedor ?? 'google');
  const [dias, setDias] = useState(String(conector.config?.diasAdelante ?? 14));
  const error = !(Number(dias) >= 1 && Number(dias) <= 60) ? 'Elige entre 1 y 60 días.' : null;
  return html`<${Tarjeta} titulo=${sinConfigurar ? 'Conectar el calendario' : 'Calendario del equipo técnico'} nivel=${2}
    subtitulo="Cada visita asignada aparece en el calendario del técnico con la dirección y el cliente; si se reprograma o se cancela, el calendario se actualiza.">
    <div class="cnx-formulario">
      <${Selector} etiqueta="Calendario" opciones=${detalle.proveedores ?? []} valor=${proveedor} alCambiar=${setProveedor} deshabilitado=${!gestiona} />
      <${Campo} tipo="numero" etiqueta="Días que se publican por adelantado" valor=${dias} alCambiar=${setDias} error=${error} deshabilitado=${!gestiona} />
      ${gestiona && html`<div class="cnx-formulario__pie"><${Boton} variante="principal" icono=${sinConfigurar ? 'plug-zap' : undefined} cargando=${guardando} deshabilitado=${!!error}
        alPulsar=${() => guardar({ proveedor, diasAdelante: Number(dias) }, sinConfigurar ? 'Calendario conectado. Las visitas se están publicando.' : 'Calendario guardado.')}>
        ${sinConfigurar ? 'Conectar calendario' : 'Guardar calendario'}</${Boton}></div>`}
    </div>
  </${Tarjeta}>`;
}

/** @param {any} p */
function ConfigAtia({ conector, gestiona, guardando, guardar }) {
  const [modo, setModo] = useState(conector.config?.modo ?? 'atia');
  return html`<${Tarjeta} titulo="Cómo salen los mensajes" nivel=${2}
    subtitulo="Con envío asistido, la aplicación prepara cada mensaje y la persona lo envía desde ATIA Chat y lo marca como enviado. Úsalo si la conexión falla por mucho tiempo.">
    <div class="cnx-formulario">
      <${Segmentado} etiqueta="Modo de envío" valor=${modo} alCambiar=${setModo} deshabilitado=${!gestiona} opciones=${[
        { valor: 'atia', etiqueta: 'Envío automático', icono: 'send' }, { valor: 'asistido', etiqueta: 'Envío asistido', icono: 'hand' },
      ]} />
      ${gestiona && html`<div class="cnx-formulario__pie"><${Boton} variante="principal" cargando=${guardando} alPulsar=${() => guardar({ modo }, modo === 'asistido' ? 'Envío asistido activado.' : 'Envío automático activado.')}>Guardar modo</${Boton}></div>`}
    </div>
  </${Tarjeta}>`;
}

export { presentacion };
