// @ts-check
/**
 * `#/conexiones` (PV-17): centro de conexiones. Una tarjeta por conexión con su estado, la última y
 * la próxima sincronización, la salud de las últimas 24 horas y la acción principal.
 */
import { html } from '../../app/html.js';
import { useState } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { navegar } from '../../app/enrutador.js';
import { usarEstilos } from '../../app/estilos.js';
import { usarAhora } from '../../app/demo/reloj.js';
import { formatoNumero, formatoRelativo, formatoHora, formatoPorcentaje } from '../../nucleo/formato.js';
import { Boton, Tarjeta, Aviso, Esqueleto, ErrorCarga, Vacio, Icono, notificar } from '../../ui/index.js';
import { BarraSalud, ChipEstado, presentacion, permite, fechaHora } from './comun.js';

/** Acción principal según el estado. @param {any} c */
function accionPrincipal(c) {
  const e = c.resumen.estado;
  if (e === 'desconectada') return { clave: 'reconectar', etiqueta: 'Reconectar', icono: 'plug-zap', variante: 'principal' };
  if (e === 'sin-configurar') return { clave: 'configurar', etiqueta: 'Configurar', icono: 'settings', variante: 'secundario' };
  if (e === 'en-pausa') return { clave: 'reanudar', etiqueta: 'Reanudar', icono: 'play', variante: 'secundario' };
  if (e === 'con-avisos' && c.id === 'ventas') return { clave: 'revisar', etiqueta: 'Ver qué pasó', icono: 'history', variante: 'secundario' };
  return { clave: 'sincronizar', etiqueta: 'Sincronizar ahora', icono: 'refresh-cw', variante: 'secundario' };
}

/** @param {number|null} v @param {string|undefined} formato */
const cifra = (v, formato) => (v == null ? '—' : formato === 'porcentaje' ? formatoPorcentaje(v) : formatoNumero(v));

/** @param {{c: any, ahora: string|null, alHecho: () => void}} p */
function TarjetaConexion({ c, ahora, alHecho }) {
  const [enCurso, setEnCurso] = useState(false);
  const p = presentacion(c.id);
  const r = c.resumen;
  const accion = accionPrincipal(c);
  const gestiona = permite('conexiones.gestionar');
  const enlace = `/conexiones/${c.id}`;

  async function ejecutar() {
    if (accion.clave === 'configurar') { navegar(`${enlace}?pestana=configuracion`); return; }
    if (accion.clave === 'revisar') { navegar(`${enlace}?pestana=historial`); return; }
    setEnCurso(true);
    const res = accion.clave === 'reconectar' ? await api.conexiones.reconectar({ id: c.id })
      : accion.clave === 'reanudar' ? await api.conexiones.configurar({ id: c.id, config: { pausada: false } })
        : await api.conexiones.sincronizar({ id: c.id });
    setEnCurso(false);
    if (!res.ok) { notificar({ tono: 'error', texto: res.error?.mensaje || 'No se pudo completar la acción.' }); return; }
    const textos = {
      reconectar: `${p.nombre} quedó conectada.`,
      reanudar: `${p.nombre} se reanudó.`,
      sincronizar: res.datos?.estado === 'fallida' ? `La sincronización no se completó: ${res.datos?.causa ?? 'sin respuesta'}` : `${p.nombre} quedó al día.`,
    };
    notificar({ tono: res.datos?.estado === 'fallida' ? 'error' : 'exito', texto: /** @type {any} */ (textos)[accion.clave] });
    alHecho();
  }

  return html`<${Tarjeta} clase=${`cnx-tarjeta cnx-tarjeta--${r.estado}`} nivel=${2} enlace=${enlace}
    titulo=${html`<span class="cnx-tarjeta__nombre"><span class="cnx-icono" aria-hidden="true"><${Icono} nombre=${p.icono} tamano=${20} /></span>${p.nombre}</span>`}
    subtitulo=${p.via} accion=${html`<${ChipEstado} estado=${r.estado} />`}>
    <p class="cnx-tarjeta__linea">${r.linea}</p>
    ${r.alerta && html`<p class="cnx-tarjeta__alerta"><${Icono} nombre="info" tamano=${16} />${r.alerta}</p>`}
    <dl class="cnx-cifras">
      ${r.cifras.map((x) => html`<div class="cnx-cifras__par"><dt>${x.etiqueta}</dt><dd>${cifra(x.valor, x.formato)}</dd></div>`)}
    </dl>
    <${BarraSalud} salud=${r.salud} compacta />
    <footer class="cnx-tarjeta__pie">
      <dl class="cnx-tiempos">
        <div><dt>Última</dt><dd>${r.ultima ? html`<time datetime=${r.ultima} title=${fechaHora(r.ultima)}>${ahora ? formatoRelativo(r.ultima, ahora) : fechaHora(r.ultima)}</time>` : 'Sin sincronizar'}</dd></div>
        ${r.proxima && html`<div><dt>Próxima</dt><dd><time datetime=${r.proxima}>${formatoHora(r.proxima)}</time></dd></div>`}
        ${r.enCola > 0 && html`<div><dt>En cola</dt><dd>${formatoNumero(r.enCola)}</dd></div>`}
      </dl>
      ${gestiona && html`<${Boton} variante=${accion.variante} icono=${accion.icono} cargando=${enCurso} alPulsar=${ejecutar}
        aria-label=${`${accion.etiqueta}: ${p.nombre}`}>${accion.etiqueta}</${Boton}>`}
    </footer>
  </${Tarjeta}>`;
}

export default function ListaConexiones() {
  usarEstilos(import.meta.url, './conexiones.css');
  const lista = usarConsulta('conexiones.listar', {});
  const ahora = usarAhora();
  const estado = lista.estado.value;
  const datos = /** @type {any[]|null} */ (lista.datos.value);

  let cuerpo;
  if (estado === 'error') {
    const e = lista.error.value;
    cuerpo = e?.codigo === 'SIN_PERMISO'
      ? html`<${Vacio} ilustracion="pez-roca" titulo="Esta sección es de Administración" texto="Pide a Administración que revise el estado de las conexiones." />`
      : html`<${ErrorCarga} mensaje=${e?.mensaje} alReintentar=${() => lista.recargar()} />`;
  } else if (!datos) {
    cuerpo = html`<div class="cnx-rejilla">${[0, 1, 2, 3].map(() => html`<div class="cnx-tarjeta-esqueleto"><${Esqueleto} forma="tarjeta" /></div>`)}</div>`;
  } else if (!datos.length) {
    cuerpo = html`<${Vacio} ilustracion="manguera" titulo="No hay conexiones" texto="Cuando la tienda enlace sus herramientas aparecerán aquí con su estado." />`;
  } else {
    const alertas = datos.filter((c) => c.resumen.estado === 'desconectada');
    const total = datos.length;
    const bien = datos.filter((c) => c.resumen.estado === 'conectada' || c.resumen.estado === 'sincronizando').length;
    cuerpo = html`
      ${alertas.map((c) => html`<${Aviso} tono="peligro" variante="banner" titulo=${`${presentacion(c.id).nombre} está desconectada`}
        accion=${{ etiqueta: 'Ver la conexión', href: `#/conexiones/${c.id}` }}>${c.resumen.alerta}</${Aviso}>`)}
      <p class="cnx-resumen" aria-live="polite">${bien === total ? 'Todas las conexiones funcionan.' : `${formatoNumero(bien)} de ${formatoNumero(total)} conexiones funcionan sin avisos.`}</p>
      <div class="cnx-rejilla">${datos.map((c) => html`<${TarjetaConexion} key=${c.id} c=${c} ahora=${ahora} alHecho=${() => lista.recargar()} />`)}</div>`;
  }

  return html`<div class="cnx">
    <header class="cnx-cabecera">
      <div>
        <h1>Conexiones</h1>
        <p class="cnx-cabecera__descripcion">Mensajería, ventas, carpeta compartida, chat del equipo y calendario: qué está al día y qué necesita atención.</p>
      </div>
    </header>
    ${cuerpo}
  </div>`;
}
