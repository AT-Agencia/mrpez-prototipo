// @ts-check
/**
 * `#/conexiones/:id` (PV-17): detalle de una conexión. Cabecera con estado y acciones (sincronizar,
 * pausar o reanudar, probar, desconectar o reconectar, carga manual) y pestañas por `?pestana=`:
 * resumen, cola, historial (`&sinc=` abre una lectura), registro y configuración.
 */
import { html } from '../../app/html.js';
import { useState } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { usarEstilos } from '../../app/estilos.js';
import { usarAhora } from '../../app/demo/reloj.js';
import { formatoRelativo } from '../../nucleo/formato.js';
import { Boton, Menu, Pestanas, Aviso, Vacio, Esqueleto, ErrorCarga, Icono, notificar, confirmar } from '../../ui/index.js';
import { ChipEstado, presentacion, permite, fechaHora } from './comun.js';
import { Resumen, Cola, Historial, Registro, Configuracion } from './secciones.js';
import { PanelCarga } from './carga.js';

const PESTANAS = ['resumen', 'cola', 'historial', 'registro', 'configuracion'];

/** @param {{params?: {id?: string}, consulta?: Record<string, string>}} p */
export default function DetalleConexion({ params = {}, consulta = {} }) {
  usarEstilos(import.meta.url, './conexiones.css');
  const id = params.id ?? '';
  const pestana = PESTANAS.includes(consulta.pestana) ? consulta.pestana : 'resumen';
  const q = usarConsulta('conexiones.obtener', { id });
  const ahora = usarAhora();
  const [ocupado, setOcupado] = useState(/** @type {string|null} */ (null));
  const [carga, setCarga] = useState(false);
  const p = presentacion(id);
  const dato = q.datos.value;
  const gestiona = permite('conexiones.gestionar');

  const volver = html`<a class="cnx-volver" href="#/conexiones"><${Icono} nombre="arrow-left" tamano=${16} />Conexiones</a>`;

  if (q.estado.value === 'error' && !dato) {
    const e = q.error.value;
    const cuerpo = e?.codigo === 'NO_ENCONTRADO'
      ? html`<${Vacio} ilustracion="pez-roca" titulo="Esa conexión no existe" texto="Puede que el enlace esté incompleto." accion=${{ etiqueta: 'Ver todas las conexiones', href: '#/conexiones' }} />`
      : e?.codigo === 'SIN_PERMISO'
        ? html`<${Vacio} ilustracion="pez-roca" titulo="Esta sección es de Administración" texto="Pide a Administración que revise el estado de esta conexión." />`
        : html`<${ErrorCarga} mensaje=${e?.mensaje} alReintentar=${() => q.recargar()} />`;
    return html`<div class="cnx">${volver}<h1 class="cnx-titulo-solo">${p.nombre}</h1>${cuerpo}</div>`;
  }
  if (!dato) {
    return html`<div class="cnx" aria-busy="true">${volver}<h1 class="cnx-titulo-solo">${p.nombre}</h1>
      <${Esqueleto} forma="indicadores" /><${Esqueleto} forma="tarjeta" /></div>`;
  }

  const { conector, cola } = dato;
  const r = conector.resumen;
  const pausada = !!conector.config?.pausada;
  const sinConfigurar = conector.estado === 'configurando';
  const caida = r.estado === 'desconectada';

  /** @param {string} clave @param {() => Promise<any>} fn @param {(d:any) => {tono:'exito'|'error'|'info', texto:string}} mensaje */
  async function hacer(clave, fn, mensaje) {
    setOcupado(clave);
    const res = await fn();
    setOcupado(null);
    if (!res.ok) { notificar({ tono: 'error', texto: res.error?.mensaje || 'No se pudo completar la acción.' }); return; }
    notificar(mensaje(res.datos));
    q.recargar();
  }

  const sincronizar = () => hacer('sincronizar', () => api.conexiones.sincronizar({ id }), (d) => (d?.estado === 'fallida'
    ? { tono: 'error', texto: `No se completó: ${d.causa ?? 'sin respuesta'}${d.enEspera ? ' Se leerá al reconectar.' : d.reintentoEn ? ' Se reintentará sola.' : ''}` }
    : { tono: 'exito', texto: id === 'ventas' ? `Ventas al día: ${d?.creados ?? 0} ${d?.creados === 1 ? 'documento nuevo' : 'documentos nuevos'}.` : `${p.nombre} quedó al día.` }));
  const reconectar = () => hacer('reconectar', () => api.conexiones.reconectar({ id }), () => ({ tono: 'exito', texto: cola.length ? `${p.nombre} quedó conectada y la cola se está vaciando.` : `${p.nombre} quedó conectada.` }));
  const probar = () => hacer('probar', () => api.conexiones.probar({ id }), (d) => ({ tono: d.ok ? 'exito' : 'error', texto: d.ok ? `Prueba correcta. ${d.detalle}` : `La prueba falló. ${d.detalle}` }));
  const pausar = (/** @type {boolean} */ v) => hacer('pausar', () => api.conexiones.configurar({ id, config: { pausada: v } }), () => ({ tono: 'info', texto: v ? `${p.nombre} quedó en pausa.` : `${p.nombre} se reanudó.` }));
  async function desconectar() {
    const si = await confirmar({
      titulo: `¿Desconectar ${p.nombre}?`,
      descripcion: 'Lo que deba salir por esta conexión quedará en la cola y se avisará a Administración. Al reconectar, la cola se vacía sola.',
      confirmar: 'Desconectar', destructivo: true,
    });
    if (si) hacer('desconectar', () => api.conexiones.desconectar({ id }), () => ({ tono: 'info', texto: `${p.nombre} quedó desconectada.` }));
  }

  // Acción principal y secundarias según el estado.
  let principal = null;
  if (gestiona) {
    if (sinConfigurar) principal = html`<${Boton} variante="principal" icono="settings" href=${`/conexiones/${id}?pestana=configuracion`}>Configurar</${Boton}>`;
    else if (caida) principal = html`<${Boton} variante="principal" icono="plug-zap" cargando=${ocupado === 'reconectar'} alPulsar=${reconectar}>Reconectar</${Boton}>`;
    else if (pausada) principal = html`<${Boton} variante="principal" icono="play" cargando=${ocupado === 'pausar'} alPulsar=${() => pausar(false)}>Reanudar</${Boton}>`;
    else principal = html`<${Boton} variante="principal" icono="refresh-cw" cargando=${ocupado === 'sincronizar'} alPulsar=${sincronizar}>Sincronizar ahora</${Boton}>`;
  }
  const secundarias = [
    { etiqueta: 'Probar conexión', icono: 'activity', alPulsar: probar, deshabilitado: sinConfigurar },
    ...(!sinConfigurar && !caida ? [{ etiqueta: pausada ? 'Reanudar' : 'Pausar', icono: pausada ? 'play' : 'pause', alPulsar: () => pausar(!pausada) }] : []),
    ...(!sinConfigurar ? [caida
      ? { etiqueta: 'Reconectar', icono: 'plug-zap', alPulsar: reconectar }
      : { etiqueta: 'Desconectar', icono: 'unplug', alPulsar: desconectar, peligro: true }] : []),
  ].filter((x) => !(caida && x.etiqueta === 'Reconectar'));

  const pestanas = [
    { id: 'resumen', etiqueta: 'Resumen', icono: 'gauge' },
    { id: 'cola', etiqueta: 'Cola', icono: 'list-ordered', contador: cola.length || undefined },
    { id: 'historial', etiqueta: 'Historial', icono: 'history' },
    { id: 'registro', etiqueta: 'Registro técnico', icono: 'list' },
    { id: 'configuracion', etiqueta: 'Configuración', icono: 'settings' },
  ].map((x) => ({ ...x, enlace: `/conexiones/${id}${x.id === 'resumen' ? '' : `?pestana=${x.id}`}` }));

  const abrirSinc = (/** @type {string} */ s) => { location.hash = `#/conexiones/${id}?pestana=historial&sinc=${s}`; };

  return html`<div class="cnx">
    ${volver}
    <header class="cnx-cabecera cnx-cabecera--detalle">
      <div class="cnx-cabecera__identidad">
        <span class="cnx-icono cnx-icono--grande" aria-hidden="true"><${Icono} nombre=${p.icono} tamano=${24} /></span>
        <div>
          <div class="cnx-cabecera__titulo"><h1>${p.nombre}</h1><${ChipEstado} estado=${r.estado} /></div>
          <p class="cnx-cabecera__descripcion">${p.via}${r.ultima ? ` · última sincronización ${ahora ? formatoRelativo(r.ultima, ahora) : fechaHora(r.ultima)}` : ''}${r.proxima ? ` · próxima lectura ${fechaHora(r.proxima)}` : ''}</p>
        </div>
      </div>
      ${gestiona && html`<div class="cnx-cabecera__acciones">
        ${id === 'ventas' && !sinConfigurar && html`<${Boton} variante="secundario" icono="upload" alPulsar=${() => setCarga(true)}>Cargar a mano</${Boton}>`}
        ${principal}
        <${Menu} etiqueta="Más acciones" alinear="fin" elementos=${secundarias}
          disparador=${html`<${Boton} variante="secundario" soloIcono icono="ellipsis" etiqueta="Más acciones" cargando=${ocupado === 'probar' || ocupado === 'desconectar'} />`} />
      </div>`}
    </header>
    ${r.alerta && html`<${Aviso} tono=${caida ? 'peligro' : 'aviso'} variante="banner" titulo=${caida ? 'Conexión caída' : pausada ? 'Conexión en pausa' : 'Necesita atención'}
      accion=${gestiona && caida ? { etiqueta: 'Reconectar', alPulsar: reconectar } : cola.length && pestana !== 'cola' ? { etiqueta: 'Ver la cola', href: `#/conexiones/${id}?pestana=cola` } : undefined}>${r.alerta}</${Aviso}>`}
    <${Pestanas} etiqueta="Secciones de la conexión" activa=${pestana} pestanas=${pestanas} />
    <div class="cnx-contenido">
      ${pestana === 'resumen' && html`<${Resumen} dato=${dato} alAbrirSinc=${abrirSinc} />`}
      ${pestana === 'cola' && html`<${Cola} dato=${dato} alHecho=${() => q.recargar()} />`}
      ${pestana === 'historial' && html`<${Historial} id=${id} consulta=${consulta} />`}
      ${pestana === 'registro' && html`<${Registro} id=${id} />`}
      ${pestana === 'configuracion' && html`<${Configuracion} key=${`${id}:${conector.version}`} dato=${dato} alHecho=${() => q.recargar()} />`}
    </div>
    ${id === 'ventas' && html`<${PanelCarga} abierto=${carga} alCerrar=${() => setCarga(false)} informes=${dato.detalle?.informes ?? {}} />`}
  </div>`;
}
