// @ts-check
/**
 * `#/clientes` (PV-10): cartera con búsqueda, vistas rápidas, segmentos y filtros compartibles en
 * el hash, selección con acciones en lote y hoja de vida en panel lateral.
 *
 * Consulta del hash: q, vista (acompanamiento|en-riesgo|cumplen|kit), segmento, etapa,
 * autorizacion, sinDocumento, orden, sentido, pagina, cliente (panel abierto).
 */
import { html } from '../../app/html.js';
import { useState, useEffect, useRef } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { navegar, construir } from '../../app/enrutador.js';
import { usarEstilos } from '../../app/estilos.js';
import { formatoPesos, formatoFecha, formatoTelefono, formatoNumero, pluralizar } from '../../nucleo/formato.js';
import { DEFINICIONES_SEGMENTO } from '../../nucleo/segmentos.js';
import {
  Boton, Campo, Selector, Casilla, Tabla, Pestanas, Filtros, Avatar, Menu, Vacio, ErrorCarga, Esqueleto, Icono, notificar,
} from '../../ui/index.js';
import { usarMovil } from '../../ui/util.js';
import {
  Cabecera, ChipEtapa, ChipSegmento, NOMBRES_ETAPA, NOMBRES_SEGMENTO, SEGMENTOS_PREDEFINIDOS, TEXTO_NIVEL, permite,
} from './comun.js';
import { PanelCliente } from './panel-cliente.js';
import { DialogoNuevoCliente, DialogoTarea } from './formularios.js';

const POR_PAGINA = 25;

const VISTAS = [
  { id: 'todos', etiqueta: 'Todos' },
  { id: 'acompanamiento', etiqueta: 'En acompañamiento' },
  { id: 'en-riesgo', etiqueta: 'En riesgo' },
  { id: 'cumplen', etiqueta: 'Cumplen este mes' },
  { id: 'kit', etiqueta: 'Compraron kit este mes' },
];

const AUTORIZACIONES = [
  { valor: '', etiqueta: 'Cualquiera' },
  { valor: 'promociones', etiqueta: 'Acepta promociones' },
  { valor: 'solo-servicio', etiqueta: 'Solo avisos de servicio' },
  { valor: 'sin-registro', etiqueta: 'Sin autorización registrada' },
  { valor: 'baja', etiqueta: 'Pidió la baja' },
];

/** Traduce la consulta del hash al filtro de `clientes.listar`. @param {Record<string,string>} q */
function filtroDe(q) {
  /** @type {Record<string, any>} */
  const f = {};
  if (q.q) f.texto = q.q;
  if (q.vista === 'acompanamiento') f.etapa = 'nuevo';
  // «En riesgo» es el mismo grupo que la cifra de Hoy y Resultados: el segmento RFM «En riesgo».
  if (q.vista === 'en-riesgo') f.segmento = 'en-riesgo';
  if (q.vista === 'cumplen') f.cumpleanosMes = 'actual';
  if (q.vista === 'kit') f.kitEsteMes = true;
  if (q.etapa) f.etapa = q.etapa;
  if (q.segmento) f.segmento = q.segmento;
  if (q.autorizacion) f.consentimiento = q.autorizacion;
  if (q.sinDocumento === '1') f.sinDocumento = true;
  return f;
}

export default function ListaClientes({ consulta = {} }) {
  usarEstilos(import.meta.url, './clientes.css');
  const movil = usarMovil();
  const q = consulta;
  const verValor = permite('clientes.ver-valor');
  const puedeCrear = permite('clientes.crear');
  const puedeEditar = permite('clientes.editar');
  const pagina = Math.max(1, Number(q.pagina) || 1);
  const orden = q.orden ? { clave: q.orden, sentido: q.sentido === 'asc' ? 'asc' : 'desc' } : { clave: 'ultimaCompra', sentido: 'desc' };
  const lista = usarConsulta('clientes.listar', { filtro: filtroDe(q), orden, pagina, porPagina: POR_PAGINA });
  const revision = usarConsulta('revision.contar', {});
  const [texto, setTexto] = useState(q.q || '');
  const [seleccion, setSeleccion] = useState(/** @type {string[]} */ ([]));
  const [nuevo, setNuevo] = useState(false);
  const [tareaPara, setTareaPara] = useState(/** @type {any[]|null} */ (null));
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false);
  const personas = usarConsulta('sesion.personas', {});

  /** Cambia la consulta del hash (filtros compartibles). */
  const ir = (cambios, { conservarPagina = false } = {}) => {
    const siguiente = { ...q, ...cambios };
    if (!conservarPagina && !('pagina' in cambios)) delete siguiente.pagina;
    for (const k of Object.keys(siguiente)) if (siguiente[k] === '' || siguiente[k] == null) delete siguiente[k];
    navegar(construir('/clientes', {}, siguiente), { reemplazar: true });
  };

  // Búsqueda con espera breve para no pedir en cada tecla.
  const primera = useRef(true);
  useEffect(() => {
    if (primera.current) { primera.current = false; return undefined; }
    const t = setTimeout(() => { if ((q.q || '') !== texto.trim()) ir({ q: texto.trim() }); }, 300);
    return () => clearTimeout(t);
  }, [texto]);
  useEffect(() => { if ((q.q || '') !== texto.trim()) setTexto(q.q || ''); }, [q.q]);

  const datos = lista.datos.value;
  const conteos = datos?.conteos;
  const vista = q.vista || 'todos';
  const filas = datos?.elementos || [];
  const elegidos = () => filas.filter((f) => seleccion.includes(f.id));

  const aplicados = [
    q.q && { clave: 'q', etiqueta: `Busca «${q.q}»` },
    q.segmento && { clave: 'segmento', etiqueta: q.segmento === 'sin-segmento' ? 'Sin segmento' : `Segmento: ${NOMBRES_SEGMENTO[q.segmento] ?? q.segmento}` },
    q.etapa && { clave: 'etapa', etiqueta: `Etapa: ${NOMBRES_ETAPA[q.etapa] ?? q.etapa}` },
    q.autorizacion && { clave: 'autorizacion', etiqueta: AUTORIZACIONES.find((a) => a.valor === q.autorizacion)?.etiqueta ?? q.autorizacion },
    q.sinDocumento === '1' && { clave: 'sinDocumento', etiqueta: 'Sin documento' },
  ].filter(Boolean);

  const asignar = async (usuario) => {
    const ids = [...seleccion];
    let hechos = 0;
    for (const id of ids) {
      const r = await api.clientes.actualizar({ id, parche: { responsableId: usuario?.id ?? null } });
      if (r.ok) hechos += 1;
    }
    setSeleccion([]);
    notificar({ tono: hechos ? 'exito' : 'error', texto: hechos ? `${pluralizar(hechos, 'cliente quedó', 'clientes quedaron')} ${usuario ? `a cargo de ${usuario.nombre}` : 'sin responsable'}.` : 'No pudimos asignar el responsable.' });
  };

  const columnas = [
    {
      clave: 'nombre', titulo: 'Cliente', ordenable: true, principal: true,
      render: (f) => html`<span class="cli-celda-cliente">
        <${Avatar} nombre=${f.nombre} tamano=${32} />
        <span class="cli-celda-cliente__textos">
          ${movil ? html`<span class="cli-celda-cliente__nombre">${f.nombre}</span>` : html`<a class="cli-celda-cliente__nombre" href=${'#' + `/clientes/${f.id}`}>${f.nombre}</a>`}
          <span class="cli-tenue">${f.telefono ? formatoTelefono(f.telefono) : 'Sin celular'}${f.barrio ? ` · ${f.barrio}` : ''}</span>
        </span>
      </span>`,
    },
    { clave: 'etapa', titulo: 'Etapa', render: (f) => html`<${ChipEtapa} etapa=${f.etapa} />` },
    verValor && { clave: 'segmento', titulo: 'Segmento', render: (f) => (f.segmento ? html`<${ChipSegmento} segmento=${f.segmento} />` : html`<span class="cli-tenue">—</span>`) },
    { clave: 'ultimaCompra', titulo: 'Última compra', ordenable: true, render: (f) => (f.ultimaCompra ? formatoFecha(f.ultimaCompra, 'corta') : html`<span class="cli-tenue">Sin compras</span>`) },
    verValor && { clave: 'valor12m', titulo: 'Valor 12 meses', alinear: 'der', ordenable: true, render: (f) => html`<span class="cli-cifra">${formatoPesos(f.valor12m)}</span>` },
    { clave: 'acuarios', titulo: 'Acuarios', alinear: 'der', ordenable: true, ocultarEnMovil: true, render: (f) => (f.acuarios ? formatoNumero(f.acuarios) : html`<span class="cli-tenue">0</span>`) },
    {
      clave: 'autorizacion', titulo: 'Mensajes', ocultarEnMovil: true,
      render: (f) => html`<span class="cli-permisos" title=${`Servicio: ${TEXTO_NIVEL[f.consentimientos.servicio]}. Promociones: ${TEXTO_NIVEL[f.consentimientos.promociones]}.`}>
        <span class=${'cli-permiso cli-permiso--' + f.consentimientos.servicio}><${Icono} nombre="wrench" tamano=${14} /><span class="sr-only">Servicio: ${TEXTO_NIVEL[f.consentimientos.servicio]}</span></span>
        <span class=${'cli-permiso cli-permiso--' + f.consentimientos.promociones}><${Icono} nombre="megaphone" tamano=${14} /><span class="sr-only">Promociones: ${TEXTO_NIVEL[f.consentimientos.promociones]}</span></span>
      </span>`,
    },
  ].filter(Boolean);

  const segmentoActual = q.segmento ? DEFINICIONES_SEGMENTO.find((s) => s.id === q.segmento) : null;
  const contadorVista = (id) => (!conteos ? undefined : id === 'todos' ? conteos.cartera : id === 'acompanamiento' ? conteos.porEtapa.nuevo ?? 0
    : id === 'en-riesgo' ? conteos.porSegmento?.['en-riesgo'] ?? 0 : id === 'cumplen' ? conteos.cumplenMes : conteos.kitMes);

  const controles = html`
    <${Selector} etiqueta="Etapa" valor=${q.etapa || ''} alCambiar=${(v) => ir({ etapa: v, vista: v && ['acompanamiento', 'en-riesgo'].includes(q.vista) ? '' : q.vista })}
      opciones=${[{ valor: '', etiqueta: 'Todas' }, ...Object.entries(NOMBRES_ETAPA).map(([valor, etiqueta]) => ({ valor, etiqueta }))]} />
    ${verValor && html`<${Selector} etiqueta="Segmento" valor=${q.segmento || ''} alCambiar=${(v) => ir({ segmento: v })}
      opciones=${[{ valor: '', etiqueta: 'Todos' }, ...SEGMENTOS_PREDEFINIDOS.map((s) => ({ valor: s, etiqueta: NOMBRES_SEGMENTO[s] })), { valor: 'sin-segmento', etiqueta: 'Sin segmento' }]} />`}
    <${Selector} etiqueta="Autorización de mensajes" valor=${q.autorizacion || ''} alCambiar=${(v) => ir({ autorizacion: v })} opciones=${AUTORIZACIONES} />
    <div class="cli-filtros__casilla"><${Casilla} etiqueta="Sin documento" marcado=${q.sinDocumento === '1'} alCambiar=${(v) => ir({ sinDocumento: v ? '1' : '' })} /></div>`;

  const cuerpo = () => {
    if (lista.estado.value === 'error') return html`<${ErrorCarga} mensaje=${lista.error.value?.mensaje} alReintentar=${() => lista.recargar()} />`;
    if (!datos) return lista.lento.value ? html`<${Esqueleto} forma=${movil ? 'lista' : 'tabla'} filas=${8} />` : html`<div class="ui-espera" aria-busy="true"></div>`;
    return html`<${Tabla} etiqueta="Clientes" columnas=${columnas} filas=${filas} claveFila=${(f) => f.id}
      orden=${orden} alOrdenar=${(o) => ir({ orden: o.clave, sentido: o.sentido })}
      seleccionables=${puedeEditar} seleccion=${seleccion} alSeleccionar=${setSeleccion}
      accionesLote=${html`
        <${Boton} tamano="sm" variante="secundario" icono="phone" alPulsar=${() => setTareaPara(elegidos())}>Crear tareas de llamada</${Boton}>
        <${Menu} etiqueta="Asignar responsable" alinear="fin"
          disparador=${html`<${Boton} tamano="sm" variante="secundario" icono="user-check" iconoFinal="chevron-down">Asignar responsable</${Boton}>`}
          elementos=${[
            ...(personas.datos.value || []).filter((u) => u.activo !== false && u.rol !== 'tecnico').map((u) => ({ etiqueta: u.nombre, icono: 'user', alPulsar: () => asignar(u) })),
            { etiqueta: 'Quitar responsable', icono: 'user-x', alPulsar: () => asignar(null) },
          ]} />`}
      alPulsarFila=${(f) => ir({ cliente: f.id }, { conservarPagina: true })}
      pagina=${datos.total > POR_PAGINA ? { pagina, porPagina: POR_PAGINA, total: datos.total, alCambiar: (p) => ir({ pagina: String(p) }) } : undefined}
      vacio=${html`<${Vacio} ilustracion="pez-roca" titulo=${q.q ? `Nadie coincide con «${q.q}»` : 'No hay clientes en esta vista'}
        texto=${q.q ? 'Prueba con el celular sin espacios, el documento o solo el primer apellido.' : 'Ningún cliente cumple estos filtros por ahora. Quita alguno para ver más.'}
        accion=${aplicados.length || vista !== 'todos' ? { etiqueta: 'Quitar filtros', alPulsar: () => { setTexto(''); navegar('/clientes', { reemplazar: true }); } } : undefined}
        accionSecundaria=${puedeCrear ? { etiqueta: 'Registrar cliente', alPulsar: () => setNuevo(true) } : undefined} />`} />`;
  };

  const pendientes = revision.datos.value?.abiertos ?? 0;
  return html`<div class="cli-pagina">
    <${Cabecera} titulo="Clientes"
      descripcion=${conteos ? `${formatoNumero(conteos.cartera)} clientes en la cartera: ${formatoNumero(conteos.cartera - (conteos.porEtapa?.prospecto ?? 0))} con compras y ${formatoNumero(conteos.porEtapa?.prospecto ?? 0)} prospectos. Busca por nombre, celular o documento.` : 'Busca por nombre, celular o documento.'}
      acciones=${html`
        ${permite('revision.ver') && html`<${Boton} variante="secundario" icono="user-search" href="/clientes/revisar">
          Revisión de datos${pendientes > 0 && html` <span class="cli-insignia">${pendientes}</span>`}
        </${Boton}>`}
        <${Boton} variante="discreto" icono="archive" href="/clientes/historico">Expediente anterior</${Boton}>
        ${puedeCrear && html`<${Boton} variante="principal" icono="user-plus" alPulsar=${() => setNuevo(true)}>Nuevo cliente</${Boton}>`}`} />

    <div class="cli-vistas">
      <${Pestanas} etiqueta="Vistas rápidas" activa=${vista}
        pestanas=${VISTAS.map((v) => ({ id: v.id, etiqueta: v.etiqueta, contador: contadorVista(v.id),
          enlace: construir('/clientes', {}, { ...q, vista: v.id === 'todos' ? '' : v.id, pagina: '', cliente: '', etapa: ['acompanamiento', 'en-riesgo'].includes(v.id) ? '' : q.etapa }) }))} />
    </div>

    ${verValor && conteos?.porSegmento && html`<nav class="cli-segmentos" aria-label="Segmentos">
      ${SEGMENTOS_PREDEFINIDOS.map((s) => html`<a key=${s} data-segmento=${s} aria-current=${q.segmento === s ? 'true' : undefined}
        class=${'cli-segmentos__item' + (q.segmento === s ? ' es-activo' : '')}
        href=${'#' + construir('/clientes', {}, { ...q, segmento: q.segmento === s ? '' : s, pagina: '', cliente: '' })}>
        <span class="cli-segmentos__nombre">${NOMBRES_SEGMENTO[s]}</span>
        <span class="cli-segmentos__cuenta">${formatoNumero(conteos.porSegmento[s] ?? 0)}</span>
      </a>`)}
    </nav>`}

    ${segmentoActual && html`<div class="cli-definicion">
      <${Icono} nombre="info" tamano=${16} />
      <p><strong>${NOMBRES_SEGMENTO[segmentoActual.id]}:</strong> ${segmentoActual.texto} <span class="cli-tenue">Qué hacer: ${segmentoActual.accionSugerida}</span></p>
    </div>`}

    <div class="cli-barra">
      <div class="cli-barra__busqueda">
        <${Campo} tipo="buscar" etiqueta="Buscar clientes" etiquetaOculta valor=${texto} alCambiar=${setTexto} marcador="Nombre, celular, documento o barrio" />
      </div>
      ${movil
        ? html`<${Boton} variante="secundario" icono="sliders-horizontal" alPulsar=${() => setFiltrosAbiertos(!filtrosAbiertos)} aria-expanded=${filtrosAbiertos}>
            Filtros${aplicados.length > (q.q ? 1 : 0) ? ` (${aplicados.length - (q.q ? 1 : 0)})` : ''}</${Boton}>`
        : html`<div class="cli-barra__controles">${controles}</div>`}
    </div>
    ${movil && filtrosAbiertos && html`<div class="cli-barra__controles cli-barra__controles--movil">${controles}</div>`}
    ${aplicados.length > 0 && html`<${Filtros} aplicados=${aplicados} alQuitar=${(k) => { if (k === 'q') setTexto(''); ir({ [k]: '' }); }}
      alLimpiar=${() => { setTexto(''); navegar(construir('/clientes', {}, q.vista ? { vista: q.vista } : {}), { reemplazar: true }); }} />`}

    ${datos && html`<p class="cli-resultado" aria-live="polite">${datos.total === 0 ? 'Sin resultados' : `${formatoNumero(datos.total)} ${datos.total === 1 ? 'cliente' : 'clientes'}`}</p>`}
    ${cuerpo()}

    <${PanelCliente} clienteId=${q.cliente} abierto=${!!q.cliente} alCerrar=${() => ir({ cliente: '' }, { conservarPagina: true })} />
    <${DialogoNuevoCliente} abierto=${nuevo} alCerrar=${() => setNuevo(false)} />
    ${tareaPara && html`<${DialogoTarea} abierto=${!!tareaPara} clientes=${tareaPara} alCerrar=${() => setTareaPara(null)} alCrear=${() => setSeleccion([])} />`}
  </div>`;
}

export const meta = { titulo: () => 'Clientes' };
