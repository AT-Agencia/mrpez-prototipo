// @ts-check
/**
 * `#/ofertas/oportunidades` (PV-13): oportunidades de recompra priorizadas — reposición de
 * consumibles por el ciclo del cliente, reactivación, mantenimiento incluido sin usar y productos
 * sugeridos por el técnico — con la razón, el producto probable y las acciones: enviar el recordatorio
 * por plantilla, crear una tarea, posponer o descartar.
 *
 * Consulta del hash: estado, tipo, categoria, semana ('1'), pagina.
 */
import { html } from '../../app/html.js';
import { useState } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { navegar, construir } from '../../app/enrutador.js';
import { usarEstilos } from '../../app/estilos.js';
import { sumarDias } from '../../nucleo/tiempo.js';
import { formatoFecha, formatoPesos, pluralizar } from '../../nucleo/formato.js';
import {
  Tabla, Boton, Segmentado, Selector, Interruptor, Campo, Dialogo, Panel, Menu, Chip, Vacio, Esqueleto, Aviso, notificar,
} from '../../ui/index.js';
import { NavOfertas, Cabecera, ErrorConsulta, permite, fechaHora, hoy } from './comun.js';

export const TIPOS_OPORTUNIDAD = {
  reposicion: { texto: 'Reposición', icono: 'package', tono: 'info' },
  reactivacion: { texto: 'Reactivación', icono: 'rotate-ccw', tono: 'aviso' },
  'incluido-sin-usar': { texto: 'Mantenimiento incluido', icono: 'gift', tono: 'exito' },
  'producto-sugerido': { texto: 'Sugerido por el técnico', icono: 'sparkles', tono: 'info' },
};
const ESTADOS = [
  { valor: 'por-atender', etiqueta: 'Por atender' },
  { valor: 'contactada', etiqueta: 'Contactadas' },
  { valor: 'pospuesta', etiqueta: 'Pospuestas' },
  { valor: 'cerradas', etiqueta: 'Cerradas' },
];
const POR_PAGINA = 20;

export default function Oportunidades({ consulta = {} }) {
  usarEstilos(import.meta.url, './ofertas.css');
  if (!permite('oportunidades.gestionar')) {
    return html`<div class="ofe-pagina"><${Cabecera} titulo="Oportunidades de recompra" />
      <${Vacio} ilustracion="pez-roca" titulo="Tu rol no tiene acceso a esta parte" texto="Si la necesitas, pídele acceso a Administración." /></div>`;
  }
  return html`<${Lista} consulta=${consulta} />`;
}

/** @param {{consulta: any}} p */
function Lista({ consulta }) {
  const estado = consulta.estado ?? 'por-atender';
  const pagina = Number(consulta.pagina) || 1;
  const filtro = { estado, tipo: consulta.tipo || undefined, categoriaId: consulta.categoria || undefined, semana: consulta.semana === '1' || undefined };
  const lista = usarConsulta('oportunidades.listar', { filtro, pagina, porPagina: POR_PAGINA });
  const [seleccion, setSeleccion] = useState(/** @type {string[]} */ ([]));
  const [abierta, setAbierta] = useState(/** @type {any} */ (null));
  const [accion, setAccion] = useState(/** @type {{tipo: 'posponer'|'descartar', o: any}|null} */ (null));
  const [ocupado, setOcupado] = useState(/** @type {string|null} */ (null));
  const datos = lista.datos.value;
  const ir = (/** @type {Record<string, any>} */ cambios) => {
    const q = { estado: consulta.estado, tipo: consulta.tipo, categoria: consulta.categoria, semana: consulta.semana, ...cambios };
    if (!('pagina' in cambios)) delete q.pagina;
    for (const k of Object.keys(q)) if (q[k] === '' || q[k] == null) delete q[k];
    if (q.estado === 'por-atender') delete q.estado;
    setSeleccion([]);
    navegar(construir('/ofertas/oportunidades', {}, q), { reemplazar: true });
  };

  /** @param {any} o */
  const enviarRecordatorio = async (o) => {
    setOcupado(o.id);
    const r = await api.oportunidades.actualizar(/** @type {any} */ ({ id: o.id, estado: 'contactada', recordatorio: { plantillaId: o.recordatorio?.plantillaId }, version: o.version }));
    setOcupado(null);
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return; }
    const m = /** @type {any} */ (r.datos).mensaje;
    setAbierta(null);
    notificar({
      tono: 'exito',
      texto: m?.estado === 'programado' ? `Recordatorio programado para ${fechaHora(m.programadoPara)}: ahora no es horario de publicidad.` : `Recordatorio enviado a ${o.cliente?.nombre}.`,
      accion: { etiqueta: 'Ver mensajes', alPulsar: () => navegar(`/clientes/${o.clienteId}/mensajes`) },
    });
  };
  /** @param {string[]} ids */
  const crearTareas = async (ids) => {
    setOcupado('tareas');
    const r = await api.oportunidades.crearTareas({ ids });
    setOcupado(null);
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return; }
    setSeleccion([]);
    notificar({ tono: 'exito', texto: r.datos.tareas ? `${pluralizar(r.datos.tareas, 'tarea creada', 'tareas creadas')} para Atención.` : 'Esas oportunidades ya tenían tarea.', accion: { etiqueta: 'Ver en Hoy', alPulsar: () => navegar('/hoy') } });
  };
  /** @param {any} o */
  const reabrir = async (o) => {
    const r = await api.oportunidades.actualizar({ id: o.id, estado: 'nueva', version: o.version });
    if (!r.ok) notificar({ tono: 'error', texto: r.error.mensaje });
    else notificar({ tono: 'info', texto: 'La oportunidad vuelve a estar por atender.' });
  };

  const acciones = (/** @type {any} */ o) => {
    const abiertaEstado = ['nueva', 'contactada', 'pospuesta'].includes(o.estado);
    if (!abiertaEstado) return html`<${Boton} variante="discreto" tamano="sm" icono="rotate-ccw" alPulsar=${() => reabrir(o)}>Reabrir</${Boton}>`;
    const puedeEnviar = o.recordatorio && o.recordatorio.resultado !== 'bloquear';
    return html`<div class="ofe-acciones-fila" onClick=${(/** @type {Event} */ e) => e.stopPropagation()}>
      ${o.estado !== 'contactada' && (!o.recordatorio
        ? html`<${Boton} variante="secundario" tamano="sm" icono="list-checks" cargando=${ocupado === 'tareas'} alPulsar=${() => crearTareas([o.id])}>Crear tarea</${Boton}>`
        : puedeEnviar
          ? html`<${Boton} variante="secundario" tamano="sm" icono="send" cargando=${ocupado === o.id} alPulsar=${() => setAbierta(o)}>Recordar</${Boton}>`
          : html`<${Boton} variante="discreto" tamano="sm" icono="info" alPulsar=${() => setAbierta(o)}>Sin WhatsApp</${Boton}>`)}
      <${Menu} etiqueta=${`Más acciones para ${o.cliente?.nombre ?? 'esta oportunidad'}`}
        disparador=${html`<${Boton} variante="discreto" tamano="sm" soloIcono icono="ellipsis" etiqueta=${`Más acciones para ${o.cliente?.nombre ?? ''}`} />`}
        elementos=${[
          { etiqueta: 'Crear tarea', icono: 'list-checks', alPulsar: () => crearTareas([o.id]) },
          { etiqueta: 'Posponer', icono: 'clock', alPulsar: () => setAccion({ tipo: 'posponer', o }) },
          { etiqueta: 'Descartar', icono: 'x', alPulsar: () => setAccion({ tipo: 'descartar', o }) },
        ]} />
    </div>`;
  };

  const columnas = [
    {
      clave: 'cliente', titulo: 'Cliente', principal: true, render: (/** @type {any} */ o) => html`<span class="ofe-celda-oferta">
        <a class="ofe-enlace ofe-celda-oferta__nombre" href=${`#/clientes/${o.clienteId}`} onClick=${(/** @type {Event} */ e) => e.stopPropagation()}>${o.cliente?.nombre ?? o.clienteId}</a>
        <span class="ofe-tenue">${[o.cliente?.barrio, o.ultimaCompra && `Última compra ${formatoFecha(o.ultimaCompra.fecha)}`].filter(Boolean).join(' · ')}</span>
      </span>`,
    },
    {
      clave: 'motivo', titulo: 'Por qué ahora', render: (/** @type {any} */ o) => html`<span class="ofe-celda-motivo">
        <${ChipTipo} tipo=${o.tipo} />${o.enRiesgo && html` <${Chip} tono="peligro" icono="triangle-alert">Se le está pasando</${Chip}>`}
        <span>${o.motivo}</span>
      </span>`,
    },
    {
      clave: 'producto', titulo: 'Producto probable', ocultarEnMovil: true, render: (/** @type {any} */ o) => (o.producto
        ? html`<span class="ofe-celda-oferta"><span>${o.producto.nombre}</span><span class="ofe-tenue">${formatoPesos(o.producto.precio)}${o.producto.veces ? ` · lo compró ${pluralizar(o.producto.veces, 'vez', 'veces')}` : ''}</span></span>`
        : o.categoria ? html`<span>${o.categoria.nombre}</span>` : html`<span class="ofe-tenue">—</span>`),
    },
    {
      clave: 'estado', titulo: 'Estado', ocultarEnMovil: true, render: (/** @type {any} */ o) => html`<${EstadoOportunidad} o=${o} />`,
    },
    { clave: 'acciones', titulo: 'Acciones', alinear: 'der', render: acciones },
  ];

  let cuerpo;
  if (lista.estado.value === 'error' && !datos) cuerpo = html`<${ErrorConsulta} consulta=${lista} />`;
  else if (!datos) cuerpo = html`<${Esqueleto} forma="tabla" filas=${8} />`;
  else if (!datos.elementos.length) {
    cuerpo = html`<${Vacio} ilustracion="pecera" titulo=${estado === 'por-atender' ? 'No hay oportunidades por atender' : 'No hay oportunidades aquí'}
      texto=${estado === 'por-atender' ? 'Cada día se revisan los ciclos de compra: cuando a alguien le toque reponer, aparece aquí.' : 'Cambia el filtro para ver otras.'}
      accion=${consulta.tipo || consulta.categoria || consulta.semana ? { etiqueta: 'Quitar filtros', alPulsar: () => ir({ tipo: null, categoria: null, semana: null }) } : undefined} />`;
  } else {
    cuerpo = html`<${Tabla} etiqueta="Oportunidades de recompra" columnas=${columnas} filas=${datos.elementos} claveFila=${(/** @type {any} */ o) => o.id}
      seleccionables=${estado !== 'cerradas'} seleccion=${seleccion} alSeleccionar=${setSeleccion}
      accionesLote=${html`<${Boton} variante="secundario" tamano="sm" icono="list-checks" cargando=${ocupado === 'tareas'} alPulsar=${() => crearTareas(seleccion)}>Crear tareas</${Boton}>`}
      alPulsarFila=${(/** @type {any} */ o) => setAbierta(o)}
      pagina=${{ pagina, porPagina: POR_PAGINA, total: datos.total, alCambiar: (/** @type {number} */ p) => ir({ pagina: p > 1 ? p : null }) }} />`;
  }

  const conteos = datos?.conteos;
  return html`<div class="ofe-pagina">
    <${Cabecera} titulo="Oportunidades de recompra"
      descripcion="Clientes a quienes probablemente se les está acabando un consumible, que dejaron de comprar o que tienen algo pendiente. Las primeras son las más urgentes." />
    <${NavOfertas} activa="oportunidades" />
    <div class="ofe-barra ofe-barra--filtros">
      <${Segmentado} etiqueta="Estado de las oportunidades" tamano="sm" valor=${estado} alCambiar=${(/** @type {string} */ v) => ir({ estado: v })}
        opciones=${ESTADOS.map((e) => ({ valor: e.valor, etiqueta: conteos ? `${e.etiqueta} · ${conteos[e.valor] ?? 0}` : e.etiqueta }))} />
      <div class="ofe-barra__controles">
        <${Selector} etiqueta="Tipo" etiquetaOculta valor=${consulta.tipo ?? ''} alCambiar=${(/** @type {string} */ v) => ir({ tipo: v || null })}
          opciones=${[{ valor: '', etiqueta: 'Todos los tipos' }, ...Object.entries(TIPOS_OPORTUNIDAD).map(([valor, t]) => ({ valor, etiqueta: t.texto }))]} />
        <${Selector} etiqueta="Categoría" etiquetaOculta valor=${consulta.categoria ?? ''} alCambiar=${(/** @type {string} */ v) => ir({ categoria: v || null })}
          opciones=${[{ valor: '', etiqueta: 'Todas las categorías' }, ...(datos?.categorias ?? []).map((/** @type {any} */ c) => ({ valor: c.id, etiqueta: c.nombre }))]} />
        <${Interruptor} etiqueta="Solo esta semana" activo=${consulta.semana === '1'} alCambiar=${(/** @type {boolean} */ v) => ir({ semana: v ? '1' : null })} />
      </div>
    </div>
    ${cuerpo}
    <${PanelOportunidad} o=${abierta} alCerrar=${() => setAbierta(null)} alEnviar=${enviarRecordatorio} ocupado=${ocupado}
      alTarea=${(/** @type {any} */ o) => { setAbierta(null); crearTareas([o.id]); }} alAccion=${(/** @type {any} */ a) => { setAbierta(null); setAccion(a); }} />
    <${DialogoCierre} accion=${accion} alCerrar=${() => setAccion(null)} />
  </div>`;
}

/** @param {{tipo: string}} p */
function ChipTipo({ tipo }) {
  const t = /** @type {any} */ (TIPOS_OPORTUNIDAD)[tipo] ?? { texto: tipo, icono: 'circle', tono: 'neutro' };
  return html`<${Chip} tono=${t.tono} icono=${t.icono}>${t.texto}</${Chip}>`;
}

/** @param {{o: any}} p */
function EstadoOportunidad({ o }) {
  if (o.estado === 'contactada') {
    const r = o.ultimoRecordatorio;
    return html`<span class="ofe-celda-oferta"><${Chip} tono="info" icono="send">Contactada</${Chip}>${r && html`<span class="ofe-tenue">${r.estado === 'programado' ? `Sale ${fechaHora(r.programadoPara)}` : `Recordatorio ${formatoFecha(r.en)}`}</span>`}</span>`;
  }
  if (o.estado === 'pospuesta') return html`<span class="ofe-celda-oferta"><${Chip} tono="neutro" icono="clock">Pospuesta</${Chip}><span class="ofe-tenue">Hasta ${formatoFecha(o.posponerHasta)}</span></span>`;
  if (o.estado === 'convertida') return html`<${Chip} tono="exito" icono="check">Compró</${Chip}>`;
  if (o.estado === 'descartada') return html`<span class="ofe-celda-oferta"><${Chip} tono="neutro" icono="x">Descartada</${Chip}>${o.motivoCierre && html`<span class="ofe-tenue">${o.motivoCierre}</span>`}</span>`;
  return o.fechaEsperada
    ? html`<span class="ofe-celda-oferta"><span>${o.diasParaRecompra < 0 ? `Debió reponer hace ${pluralizar(-o.diasParaRecompra, 'día', 'días')}` : o.diasParaRecompra === 0 ? 'Le toca hoy' : `Le toca en ${pluralizar(o.diasParaRecompra, 'día', 'días')}`}</span><span class="ofe-tenue">${formatoFecha(o.fechaEsperada)}</span></span>`
    : html`<${Chip} tono="aviso" icono="bell">Por atender</${Chip}>`;
}

/**
 * Detalle de una oportunidad con la vista previa del recordatorio y la decisión del canal.
 * @param {{o: any, alCerrar: () => void, alEnviar: (o: any) => void, alTarea: (o: any) => void, alAccion: (a: any) => void, ocupado: string|null}} p
 */
function PanelOportunidad({ o, alCerrar, alEnviar, alTarea, alAccion, ocupado }) {
  const r = o?.recordatorio;
  const abiertaEstado = o && ['nueva', 'pospuesta'].includes(o.estado);
  return html`<${Panel} abierto=${!!o} titulo=${o?.cliente?.nombre ?? 'Oportunidad'} subtitulo=${o ? (/** @type {any} */ (TIPOS_OPORTUNIDAD)[o.tipo]?.texto ?? '') : ''} alCerrar=${alCerrar}
    pie=${o && abiertaEstado && html`<div class="ofe-panel-pie">
      <${Boton} variante="discreto" icono="list-checks" alPulsar=${() => alTarea(o)}>Crear tarea</${Boton}>
      <${Boton} variante="principal" icono="send" deshabilitado=${!r || r.resultado === 'bloquear'} cargando=${ocupado === o.id} alPulsar=${() => alEnviar(o)}>
        ${r?.resultado === 'retener' ? 'Programar recordatorio' : 'Enviar recordatorio'}</${Boton}>
    </div>`}>
    ${o && html`<div class="ofe-panel">
      <p class="ofe-panel__regla">${o.motivo}</p>
      <dl class="ofe-resumen__datos">
        ${o.producto && html`<div><dt>Producto probable</dt><dd>${o.producto.nombre} · ${formatoPesos(o.producto.precio)}</dd></div>`}
        ${o.ciclo && html`<div><dt>Ciclo de compra</dt><dd>Cada ${pluralizar(o.ciclo.dias, 'día', 'días')}${!o.ciclo.personal ? ' (el típico de la categoría)' : ''}</dd></div>`}
        ${o.ultimaCompra && html`<div><dt>Última compra</dt><dd>${formatoFecha(o.ultimaCompra.fecha)} · ${formatoPesos(o.ultimaCompra.total)}</dd></div>`}
        ${o.valor12m != null && html`<div><dt>Compró en 12 meses</dt><dd>${formatoPesos(o.valor12m)}</dd></div>`}
      </dl>
      ${abiertaEstado && html`<section class="ofe-panel__bloque">
        <h3 class="ofe-subtitulo">Recordatorio por WhatsApp</h3>
        ${!r ? html`<p class="ofe-tenue">No hay plantilla de recordatorio para este tipo. Crea una tarea para llamarle.</p>` : html`
          <p class="ofe-tenue">Plantilla «${r.plantilla}»</p>
          <div class="ofe-telefono ofe-telefono--bajo"><div class="ofe-telefono__pantalla"><div class="ofe-burbuja-previa">${r.cuerpo}</div></div></div>
          ${r.resultado === 'bloquear' && html`<${Aviso} tono="aviso" titulo="No se le puede escribir">${r.motivo}</${Aviso}>`}
          ${r.resultado === 'retener' && html`<${Aviso} tono="info">${r.motivo}${r.retenerHasta ? ` Saldría el ${fechaHora(r.retenerHasta)}.` : ''}</${Aviso}>`}
          ${r.resultado === 'enviar' && r.costo > 0 && html`<p class="ofe-tenue">Costo del mensaje: ${formatoPesos(r.costo)}.</p>`}`}
        <div class="ofe-panel__acciones">
          <${Boton} variante="discreto" tamano="sm" icono="clock" alPulsar=${() => alAccion({ tipo: 'posponer', o })}>Posponer</${Boton}>
          <${Boton} variante="discreto" tamano="sm" icono="x" alPulsar=${() => alAccion({ tipo: 'descartar', o })}>Descartar</${Boton}>
        </div>
      </section>`}
      ${!abiertaEstado && html`<${EstadoOportunidad} o=${o} />`}
    </div>`}
  </${Panel}>`;
}

/**
 * Posponer (fecha) o descartar (motivo).
 * @param {{accion: {tipo: 'posponer'|'descartar', o: any}|null, alCerrar: () => void}} p
 */
function DialogoCierre({ accion, alCerrar }) {
  const [fecha, setFecha] = useState(sumarDias(hoy(), 14));
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState(/** @type {string|null} */ (null));
  const [guardando, setGuardando] = useState(false);
  const posponer = accion?.tipo === 'posponer';
  const guardar = async () => {
    if (!accion) return;
    if (posponer && !(fecha > hoy())) { setError('Elige una fecha posterior a hoy.'); return; }
    if (!posponer && !motivo.trim()) { setError('Cuéntanos por qué: ayuda a afinar las próximas.'); return; }
    setGuardando(true); setError(null);
    const r = await api.oportunidades.actualizar(posponer
      ? { id: accion.o.id, estado: 'pospuesta', posponerHasta: fecha, version: accion.o.version }
      : { id: accion.o.id, estado: 'descartada', motivo: motivo.trim(), version: accion.o.version });
    setGuardando(false);
    if (!r.ok) { setError(r.error.mensaje); return; }
    notificar({ tono: 'exito', texto: posponer ? `Pospuesta hasta el ${formatoFecha(fecha)}.` : 'Oportunidad descartada.' });
    setMotivo('');
    alCerrar();
  };
  return html`<${Dialogo} abierto=${!!accion} titulo=${posponer ? 'Posponer la oportunidad' : 'Descartar la oportunidad'}
    descripcion=${accion ? `${accion.o.cliente?.nombre ?? ''}: ${accion.o.motivo}` : ''} alCerrar=${alCerrar}
    acciones=${[{ etiqueta: 'Cancelar', alPulsar: alCerrar }, { etiqueta: posponer ? 'Posponer' : 'Descartar', variante: 'principal', cargando: guardando, alPulsar: guardar }]}>
    ${posponer
      ? html`<${Campo} etiqueta="Volver a mostrarla el" tipo="fecha" valor=${fecha} alCambiar=${setFecha} error=${error} />`
      : html`<div class="ofe-formulario">
        <div class="ofe-sugerencias" role="group" aria-label="Motivos frecuentes">
          ${['Ya compró en otro lado', 'Ya no tiene el acuario', 'No le interesa por ahora'].map((m) => html`<${Boton} key=${m} variante="secundario" tamano="sm" alPulsar=${() => setMotivo(m)}>${m}</${Boton}>`)}
        </div>
        <${Campo} etiqueta="Motivo" tipo="area" filas=${2} valor=${motivo} alCambiar=${setMotivo} error=${error} requerido />
      </div>`}
  </${Dialogo}>`;
}


