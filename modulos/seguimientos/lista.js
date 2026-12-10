// @ts-check
/**
 * `#/seguimientos` (PV-12): los seguimientos automáticos como tarjetas con su estado, personas en
 * curso, mensajes enviados y respondidos, recompras asociadas y la tendencia de envíos de las últimas
 * ocho semanas. Con `?vista=actividad` muestra la actividad de todos los seguimientos.
 */
import { html } from '../../app/html.js';
import { useState } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { navegar } from '../../app/enrutador.js';
import { usarEstilos } from '../../app/estilos.js';
import { formatoNumero, formatoPesos, formatoPorcentaje, pluralizar } from '../../nucleo/formato.js';
import {
  Boton, Icono, Indicador, Interruptor, Minigrafico, Vacio, ErrorCarga, Esqueleto, Dialogo, Segmentado, Selector, Aviso, notificar, claseSi,
} from '../../ui/index.js';
import { Cabecera, NavSeguimientos, ChipSeguimiento, iconoDisparador, permite } from './comun.js';
import { ActividadSeguimientos } from './actividad.js';

/** Plantillas de seguimiento que ofrece «Nuevo seguimiento». */
const PLANTILLAS = [
  { valor: 'acompanamiento-pecera-bettera', etiqueta: 'Pecera y bettera', descripcion: 'Bienvenida, días 3, 12 y 24 y producto del mes' },
  { valor: 'acompanamiento-acuario', etiqueta: 'Acuario', descripcion: 'Bienvenida, semanas 1 a 3, mes 1, producto del mes y aniversario' },
  { valor: 'invitacion-incluido', etiqueta: 'Invitación al mantenimiento incluido', descripcion: 'Invitación, recordatorio y llamada' },
  { valor: 'invitacion-repetir', etiqueta: 'Invitación a repetir el mantenimiento', descripcion: 'Tras cada visita, según la frecuencia del técnico' },
  { valor: 'cumpleanos', etiqueta: 'Cumpleaños con bono', descripcion: 'Felicitación, bono y recordatorio en mostrador' },
  { valor: 'reposicion', etiqueta: 'Reposición', descripcion: 'Recordatorio cuando se acaba un consumible' },
  { valor: 'reactivacion', etiqueta: 'Reactivación', descripcion: 'Mensaje y llamada a quien no ha vuelto' },
];

export default function ListaSeguimientos({ consulta = {} }) {
  usarEstilos(import.meta.url, './seguimientos.css');
  if (consulta.vista === 'actividad') {
    return html`<div class="seg-pagina">
      <${Cabecera} titulo="Actividad de los seguimientos" descripcion="Qué salió, qué está programado y qué frenó una regla, en todos los seguimientos." />
      <${NavSeguimientos} activa="actividad" />
      <${ActividadSeguimientos} consulta=${consulta} />
    </div>`;
  }
  return html`<${Lista} />`;
}

function Lista() {
  const lista = usarConsulta('seguimientos.listar', {});
  const datos = lista.datos.value;
  const puedeEditar = permite('seguimientos.editar');
  const [nuevo, setNuevo] = useState(false);

  const total = (/** @type {string} */ k) => (datos ?? []).reduce((s, x) => s + (x[k] || 0), 0);
  const enviados = total('enviados');
  const respondidos = total('respondidos');

  const cuerpo = () => {
    if (lista.estado.value === 'error' && !datos) return html`<${ErrorCarga} mensaje=${lista.error.value?.mensaje} alReintentar=${() => lista.recargar()} />`;
    if (!datos) return html`<div class="seg-tarjetas">${[0, 1, 2, 3].map(() => html`<${Esqueleto} forma="tarjeta" />`)}</div>`;
    if (!datos.length) {
      return html`<${Vacio} ilustracion="burbujas" titulo="Aún no hay seguimientos"
        texto="Un seguimiento escribe solo a cada cliente en el momento justo: después de comprar un kit, en su cumpleaños o tras una visita."
        accion=${puedeEditar ? { etiqueta: 'Empieza con una plantilla', alPulsar: () => setNuevo(true) } : undefined} />`;
    }
    return html`<ul class="seg-tarjetas" aria-label="Seguimientos automáticos">
      ${datos.map((s) => html`<li key=${s.id}><${TarjetaSeguimiento} s=${s} puedeEditar=${puedeEditar} /></li>`)}
    </ul>`;
  };

  return html`<div class="seg-pagina">
    <${Cabecera} titulo="Seguimientos"
      descripcion=${datos ? `${pluralizar(total('inscritosActivos'), 'persona en curso', 'personas en curso')} en ${pluralizar(datos.filter((s) => s.estado === 'activo').length, 'seguimiento activo', 'seguimientos activos')}` : 'Mensajes automáticos después de cada compra, visita y cumpleaños'}
      acciones=${puedeEditar && html`<${Boton} variante="principal" icono="plus" alPulsar=${() => setNuevo(true)}>Nuevo seguimiento</${Boton}>`} />
    <${NavSeguimientos} activa="lista" />
    ${datos?.length > 0 && html`<section class="seg-indicadores" aria-label="Resumen de los seguimientos">
      <${Indicador} etiqueta="Personas en curso" valor=${total('inscritosActivos')} formato="numero" enlace="/seguimientos?vista=actividad" />
      <${Indicador} etiqueta="Mensajes enviados" valor=${enviados} formato="numero" />
      <${Indicador} etiqueta="Tasa de respuesta" valor=${enviados ? respondidos / enviados : null} formato="porcentaje" sinDatos="Sin envíos todavía" />
      <${Indicador} etiqueta="Ventas en recompras asociadas" valor=${total('ventasAsociadas')} formato="pesos" />
    </section>`}
    ${cuerpo()}
    ${nuevo && html`<${DialogoNuevo} seguimientos=${datos ?? []} alCerrar=${() => setNuevo(false)} />`}
  </div>`;
}

/** Tarjeta de un seguimiento. @param {{s: any, puedeEditar: boolean}} p */
function TarjetaSeguimiento({ s, puedeEditar }) {
  const [cambiando, setCambiando] = useState(false);
  const alternar = async (activo) => {
    setCambiando(true);
    const r = await api.seguimientos.cambiarEstado({ id: s.id, estado: activo ? 'activo' : 'pausado' });
    setCambiando(false);
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return; }
    notificar({ tono: 'exito', texto: activo ? `«${s.nombre}» está activo.` : `«${s.nombre}» quedó en pausa: nadie recibe sus mensajes hasta reanudarlo.` });
  };
  const href = `#/seguimientos/${s.id}`;
  return html`<article class=${claseSi('seg-tarjeta', s.estado !== 'activo' && 'es-inactiva')} aria-labelledby=${`seg-t-${s.id}`}>
    <header class="seg-tarjeta__cabecera">
      <span class="seg-tarjeta__icono" aria-hidden="true"><${Icono} nombre=${iconoDisparador(s.disparador)} tamano=${20} /></span>
      <div class="seg-tarjeta__titulos">
        <h2 class="seg-tarjeta__titulo" id=${`seg-t-${s.id}`}><a href=${href} class="seg-tarjeta__enlace">${s.nombre}</a></h2>
        <p class="seg-tarjeta__disparador">${s.disparadorTexto}</p>
      </div>
      <${ChipSeguimiento} estado=${s.estado} />
    </header>
    <dl class="seg-tarjeta__cifras">
      <div><dt>En curso</dt><dd>${formatoNumero(s.inscritosActivos)}${s.pausadas ? html`<span class="seg-tenue seg-tarjeta__nota"> · ${formatoNumero(s.pausadas)} en pausa</span>` : ''}</dd></div>
      <div><dt>Enviados</dt><dd>${formatoNumero(s.enviados)}</dd></div>
      <div><dt>Respondidos</dt><dd>${formatoNumero(s.respondidos)}${s.tasaRespuesta != null ? html`<span class="seg-tenue seg-tarjeta__nota"> · ${formatoPorcentaje(s.tasaRespuesta)}</span>` : ''}</dd></div>
      <div><dt>Recompras asociadas</dt><dd>${formatoNumero(s.recompras)}${s.ventasAsociadas ? html`<span class="seg-tenue seg-tarjeta__nota"> · ${formatoPesos(s.ventasAsociadas)}</span>` : ''}</dd></div>
    </dl>
    <div class="seg-tarjeta__tendencia">
      ${s.enviados > 0
        ? html`<${Minigrafico} serie=${s.serie} tono=${s.estado === 'activo' ? 'laguna' : 'aviso'} ancho=${120} alto=${32} etiqueta=${`Envíos por semana, últimas ocho semanas: ${s.serie.join(', ')}`} />
          <span class="seg-tenue">Envíos por semana</span>`
        : html`<span class="seg-tenue">${s.estado === 'pausado' ? 'En pausa desde su creación: la tienda decide cuándo activarlo.' : 'Todavía no ha enviado mensajes.'}</span>`}
    </div>
    ${s.tieneCambios && s.estado !== 'borrador' && html`<p class="seg-tarjeta__aviso"><${Icono} nombre="pencil" tamano=${16} />Cambios sin publicar</p>`}
    <footer class="seg-tarjeta__pie">
      ${puedeEditar && s.estado !== 'borrador'
        ? html`<${Interruptor} etiqueta=${s.estado === 'activo' ? 'Activo' : 'En pausa'} activo=${s.estado === 'activo'} deshabilitado=${cambiando} alCambiar=${alternar} />`
        : html`<span class="seg-tenue">${s.estado === 'borrador' ? 'Sin publicar' : `Versión ${s.versionPublicada}`}</span>`}
      <${Boton} tamano="sm" variante="discreto" iconoFinal="chevron-right" href=${href}>${s.estado === 'borrador' ? 'Revisar' : 'Ver recorrido'}</${Boton}>
    </footer>
  </article>`;
}

/** Crear un seguimiento desde una plantilla o duplicando otro. @param {{seguimientos: any[], alCerrar: () => void}} p */
function DialogoNuevo({ seguimientos, alCerrar }) {
  const [desde, setDesde] = useState('plantilla');
  const [plantilla, setPlantilla] = useState(PLANTILLAS[0].valor);
  const [base, setBase] = useState(seguimientos[0]?.id ?? '');
  const [enCurso, setEnCurso] = useState(false);
  const [error, setError] = useState(/** @type {string|null} */ (null));
  const crear = async () => {
    setEnCurso(true);
    const r = await api.seguimientos.crear({ desde, base: desde === 'plantilla' ? plantilla : base });
    setEnCurso(false);
    if (!r.ok) { setError(r.error.mensaje); return; }
    notificar({ tono: 'exito', texto: `Borrador «${r.datos.nombre}» creado. Revísalo y publícalo cuando esté listo.` });
    alCerrar();
    navegar(`/seguimientos/${r.datos.id}/editar`);
  };
  return html`<${Dialogo} abierto=${true} titulo="Nuevo seguimiento" descripcion="Queda como borrador: no escribe a nadie hasta que lo publiques."
    alCerrar=${alCerrar}
    acciones=${[{ etiqueta: 'Cancelar', variante: 'discreto', alPulsar: alCerrar }, { etiqueta: 'Crear borrador', variante: 'principal', cargando: enCurso, alPulsar: crear }]}>
    <div class="seg-dialogo">
      <${Segmentado} etiqueta="Cómo empezar" valor=${desde} alCambiar=${setDesde}
        opciones=${[{ valor: 'plantilla', etiqueta: 'Desde una plantilla', icono: 'layout-list' }, { valor: 'duplicar', etiqueta: 'Duplicar uno', icono: 'copy' }]} />
      ${desde === 'plantilla'
        ? html`<${Selector} etiqueta="Plantilla" valor=${plantilla} alCambiar=${setPlantilla} opciones=${PLANTILLAS} />`
        : html`<${Selector} etiqueta="Seguimiento a duplicar" valor=${base} alCambiar=${setBase} opciones=${seguimientos.map((s) => ({ valor: s.id, etiqueta: s.nombre, descripcion: s.disparadorTexto }))} />`}
      ${error && html`<${Aviso} tono="peligro">${error}</${Aviso}>`}
    </div>
  </${Dialogo}>`;
}
