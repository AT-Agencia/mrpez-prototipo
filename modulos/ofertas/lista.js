// @ts-check
/**
 * `#/ofertas` (PV-13): las ofertas de la tienda con su resultado y, con `?vista=segmentos`, los
 * segmentos guardados (crear, editar, ver quiénes entran y cómo cambian mes a mes).
 *
 * Consulta del hash: vista (ofertas|segmentos), estado (filtro de ofertas), segmento (abre su panel).
 */
import { html } from '../../app/html.js';
import { useState, useEffect } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { navegar, construir } from '../../app/enrutador.js';
import { usarEstilos } from '../../app/estilos.js';
import { formatoPesos, formatoNumero, formatoFecha, formatoPorcentaje, pluralizar } from '../../nucleo/formato.js';
import {
  Tabla, Boton, Segmentado, Indicador, Aviso, Vacio, Esqueleto, NivelAgua, Panel, Dialogo, Campo, Chip, Icono,
  GraficoLineas, notificar,
} from '../../ui/index.js';
import { NavOfertas, Cabecera, ChipOferta, ErrorConsulta, permite, fechaHora, tasa, textoRetorno, EXCLUSIONES } from './comun.js';
import { Condiciones, usarCatalogos, describirRegla, condicionesDe, condicionCompleta } from './condiciones.js';

const FILTROS = [
  { valor: 'activas', etiqueta: 'En curso' },
  { valor: 'por-aprobar', etiqueta: 'Por aprobar' },
  { valor: 'programada', etiqueta: 'Programadas' },
  { valor: 'finalizada', etiqueta: 'Enviadas' },
  { valor: 'borrador', etiqueta: 'Borradores' },
  { valor: '', etiqueta: 'Todas' },
];

export default function ListaOfertas({ consulta = {} }) {
  usarEstilos(import.meta.url, './ofertas.css');
  if (consulta.vista === 'segmentos') return html`<${Segmentos} consulta=${consulta} />`;
  return html`<${Ofertas} consulta=${consulta} />`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Ofertas
// ─────────────────────────────────────────────────────────────────────────────

/** @param {{consulta: any}} p */
function Ofertas({ consulta }) {
  const estado = consulta.estado ?? '';
  const lista = usarConsulta('ofertas.listar', { filtro: { estado: estado || undefined }, porPagina: 50 });
  const todas = usarConsulta('ofertas.listar', { porPagina: 200 });
  const catalogos = usarCatalogos();
  const datos = lista.datos.value;
  const conteos = datos?.conteos ?? todas.datos.value?.conteos;
  const filtrar = (/** @type {string} */ v) => navegar(construir('/ofertas', {}, v ? { estado: v } : {}), { reemplazar: true });

  const enviadas = (/** @type {any[]} */ (todas.datos.value?.elementos ?? [])).filter((o) => o.estado === 'finalizada' || o.estado === 'enviando');
  const ventas = enviadas.reduce((s, o) => s + (o.metricas?.ventasAsociadas ?? 0), 0);
  const costo = enviadas.reduce((s, o) => s + (o.costoReal || o.costoEstimado || 0), 0);
  const compradores = enviadas.reduce((s, o) => s + (o.metricas?.compradores ?? 0), 0);
  const entregados = enviadas.reduce((s, o) => s + (o.metricas?.entregados ?? 0), 0);
  const porAprobar = conteos?.['por-aprobar'] ?? 0;

  const columnas = [
    {
      clave: 'nombre', titulo: 'Oferta', principal: true, render: (/** @type {any} */ o) => html`<span class="ofe-celda-oferta">
        <a class="ofe-celda-oferta__nombre" href=${`#/ofertas/${o.id}`}>${o.nombre}</a>
        <span class="ofe-tenue">${o.segmento?.nombre ?? describirRegla(o.regla, catalogos.nombreCategoria)}</span>
      </span>`,
    },
    {
      clave: 'estado', titulo: 'Estado', render: (/** @type {any} */ o) => html`<span class="ofe-celda-estado">
        <${ChipOferta} oferta=${o} />
        <span class="ofe-tenue">${o.estado === 'finalizada' ? formatoFecha(o.enviadaEn ?? o.programadaPara, 'corta')
          : o.estado === 'enviando' ? `${formatoPorcentaje(o.progreso ?? 0)} enviado`
            : o.programadaPara ? fechaHora(o.programadaPara) : o.estado === 'por-aprobar' ? 'Espera a Administración' : ''}</span>
      </span>`,
    },
    { clave: 'audiencia', titulo: 'Destinatarios', alinear: 'der', render: (/** @type {any} */ o) => formatoNumero(o.audiencia?.destinatarios ?? 0) },
    { clave: 'leidos', titulo: 'Leídos', alinear: 'der', ocultarEnMovil: true, render: (/** @type {any} */ o) => (o.metricas?.enviados ? html`${formatoNumero(o.metricas.leidos)} <span class="ofe-tenue">${formatoPorcentaje(tasa(o.metricas.leidos, o.metricas.enviados))}</span>` : '—') },
    { clave: 'respondidos', titulo: 'Respondieron', alinear: 'der', ocultarEnMovil: true, render: (/** @type {any} */ o) => (o.metricas?.enviados ? formatoNumero(o.metricas.respondidos) : '—') },
    { clave: 'ventas', titulo: 'Ventas asociadas', alinear: 'der', render: (/** @type {any} */ o) => (o.metricas?.enviados ? html`<strong>${formatoPesos(o.metricas.ventasAsociadas)}</strong>` : '—') },
    { clave: 'costo', titulo: 'Costo', alinear: 'der', ocultarEnMovil: true, render: (/** @type {any} */ o) => html`${formatoPesos(o.metricas?.enviados ? o.costoReal || o.costoEstimado : o.costoEstimado)}${!o.metricas?.enviados ? html` <span class="ofe-tenue">estimado</span>` : ''}` },
  ];

  let cuerpo;
  if (lista.estado.value === 'error' && !datos) cuerpo = html`<${ErrorConsulta} consulta=${lista} />`;
  else if (!datos) cuerpo = html`<${Esqueleto} forma="tabla" filas=${8} />`;
  else if (!datos.elementos.length) {
    cuerpo = html`<${Vacio} ilustracion="burbujas" titulo=${estado ? 'No hay ofertas en este estado' : 'Aún no hay ofertas'}
      texto="Una oferta llega por WhatsApp a un grupo de clientes con autorización de promociones, dentro del horario legal."
      accion=${permite('ofertas.crear') ? { etiqueta: 'Crear una oferta', href: '#/ofertas/nueva' } : estado ? { etiqueta: 'Ver todas', alPulsar: () => filtrar('') } : undefined} />`;
  } else {
    const enCurso = datos.elementos.filter((/** @type {any} */ o) => o.estado === 'enviando');
    cuerpo = html`
      ${enCurso.map((/** @type {any} */ o) => html`<div class="ofe-progreso" key=${o.id}>
        <${NivelAgua} etiqueta=${`Enviando «${o.nombre}»`} valor=${o.progreso ?? 0} enCurso=${!o.pausada}
          texto=${o.pausada ? 'Pausada: no sale ningún mensaje hasta que se reanude.' : o.proximoLote ? `El resto sale el ${fechaHora(o.proximoLote.programadoPara)} por el límite diario de la conexión.` : 'Poniendo en cola los mensajes.'} />
      </div>`)}
      <${Tabla} columnas=${columnas} filas=${datos.elementos} claveFila=${(/** @type {any} */ o) => o.id}
        alPulsarFila=${(/** @type {any} */ o) => navegar(`/ofertas/${o.id}`)} />`;
  }

  return html`<div class="ofe-pagina">
    <${Cabecera} titulo="Ofertas"
      descripcion="Mensajes de publicidad a grupos de clientes, con lo que pasó después: quién la leyó, quién respondió y qué compró en los días siguientes."
      acciones=${permite('ofertas.crear') && html`<${Boton} variante="principal" icono="plus" href="#/ofertas/nueva">Nueva oferta</${Boton}>`} />
    <${NavOfertas} activa="ofertas" />
    ${porAprobar > 0 && permite('ofertas.aprobar') && html`<${Aviso} tono="aviso" titulo=${porAprobar === 1 ? 'Una oferta espera tu aprobación' : `${porAprobar} ofertas esperan tu aprobación`}
      accion=${{ etiqueta: 'Revisar', alPulsar: () => filtrar('por-aprobar') }}>Nada sale hasta que la apruebes y quede programada.</${Aviso}>`}
    <section class="ofe-indicadores" aria-label="Resultado de las ofertas enviadas">
      <${Indicador} etiqueta="Ventas asociadas a ofertas" valor=${todas.datos.value ? ventas : null} formato="pesos" cargando=${!todas.datos.value} />
      <${Indicador} etiqueta="Clientes que compraron" valor=${todas.datos.value ? compradores : null} formato="numero" cargando=${!todas.datos.value}
        variacion=${entregados ? { relativa: null, texto: `${formatoPorcentaje(tasa(compradores, entregados))} de quienes la recibieron` } : undefined} />
      <${Indicador} etiqueta="Costo de mensajería" valor=${todas.datos.value ? costo : null} formato="pesos" favorable="bajar" cargando=${!todas.datos.value}
        variacion=${costo ? { relativa: null, texto: `Retorno ${textoRetorno(ventas, costo)}` } : undefined} />
    </section>
    <div class="ofe-barra">
      <${Segmentado} etiqueta="Estado de las ofertas" tamano="sm" valor=${estado} alCambiar=${filtrar}
        opciones=${FILTROS.map((f) => ({ valor: f.valor, etiqueta: conteos && f.valor && f.valor !== 'activas' ? `${f.etiqueta} · ${conteos[f.valor] ?? 0}` : f.etiqueta }))} />
    </div>
    ${cuerpo}
  </div>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Segmentos
// ─────────────────────────────────────────────────────────────────────────────

/** @param {{consulta: any}} p */
function Segmentos({ consulta }) {
  const lista = usarConsulta('segmentos.listar', {});
  const catalogos = usarCatalogos();
  const [editando, setEditando] = useState(/** @type {any} */ (null));
  const abierto = consulta.segmento ?? null;
  const abrir = (/** @type {string|null} */ id) => navegar(construir('/ofertas', {}, id ? { vista: 'segmentos', segmento: id } : { vista: 'segmentos' }), { reemplazar: true });
  const datos = /** @type {any[]|null} */ (lista.datos.value);
  const elegido = datos?.find((s) => s.id === abierto) ?? null;

  const columnas = [
    {
      clave: 'nombre', titulo: 'Segmento', principal: true, render: (/** @type {any} */ s) => html`<span class="ofe-celda-oferta">
        <button type="button" class="ofe-enlace-boton ofe-celda-oferta__nombre" onClick=${(/** @type {Event} */ e) => { e.stopPropagation(); abrir(s.id); }}>${s.nombre}</button>
        <span class="ofe-tenue">${s.predefinido ? s.descripcion : s.descripcion || describirRegla(s.regla, catalogos.nombreCategoria)}</span>
      </span>`,
    },
    { clave: 'tipo', titulo: 'Tipo', ocultarEnMovil: true, render: (/** @type {any} */ s) => html`<${Chip} tono=${s.predefinido ? 'neutro' : 'info'}>${s.predefinido ? 'De la tienda' : 'Guardado'}</${Chip}>` },
    { clave: 'tamano', titulo: 'Clientes', alinear: 'der', render: (/** @type {any} */ s) => html`<strong>${formatoNumero(s.tamano)}</strong>` },
    {
      clave: 'variacion', titulo: 'Último mes', alinear: 'der', render: (/** @type {any} */ s) => html`<span class=${`ofe-variacion ${s.variacionMes > 0 ? 'es-sube' : s.variacionMes < 0 ? 'es-baja' : ''}`}>
        <${Icono} nombre=${s.variacionMes > 0 ? 'trending-up' : s.variacionMes < 0 ? 'trending-down' : 'minus'} tamano=${16} />
        ${s.variacionMes > 0 ? '+' : s.variacionMes < 0 ? '−' : ''}${formatoNumero(Math.abs(s.variacionMes))}</span>`,
    },
    { clave: 'accion', titulo: 'Acción sugerida', ocultarEnMovil: true, render: (/** @type {any} */ s) => html`<span class="ofe-tenue">${s.accionSugerida ?? '—'}</span>` },
  ];

  let cuerpo;
  if (lista.estado.value === 'error' && !datos) cuerpo = html`<${ErrorConsulta} consulta=${lista} />`;
  else if (!datos) cuerpo = html`<${Esqueleto} forma="tabla" filas=${8} />`;
  else if (!datos.length) cuerpo = html`<${Vacio} ilustracion="pez-roca" titulo="No hay segmentos" texto="Guarda un grupo de clientes para usarlo en tus ofertas." accion=${permite('ofertas.crear') ? { etiqueta: 'Crear segmento', alPulsar: () => setEditando({}) } : undefined} />`;
  else cuerpo = html`<${Tabla} columnas=${columnas} filas=${datos} claveFila=${(/** @type {any} */ s) => s.id} alPulsarFila=${(/** @type {any} */ s) => abrir(s.id)} />`;

  return html`<div class="ofe-pagina">
    <${Cabecera} titulo="Segmentos"
      descripcion="Grupos de clientes que se recalculan solos con cada compra. Los de la tienda siguen las reglas de Ajustes; los guardados los arma el equipo."
      acciones=${permite('ofertas.crear') && html`<${Boton} variante="principal" icono="plus" alPulsar=${() => setEditando({})}>Nuevo segmento</${Boton}>`} />
    <${NavOfertas} activa="segmentos" />
    ${cuerpo}
    <${PanelSegmento} segmento=${elegido} alCerrar=${() => abrir(null)} alEditar=${(/** @type {any} */ s) => setEditando(s)} catalogos=${catalogos} />
    ${editando && html`<${EditorSegmento} segmento=${editando} catalogos=${catalogos} alCerrar=${() => setEditando(null)}
      alGuardar=${(/** @type {any} */ s) => { setEditando(null); lista.recargar(); abrir(s.id); }} />`}
  </div>`;
}

/** @param {{segmento: any, alCerrar: () => void, alEditar: (s: any) => void, catalogos: any}} p */
function PanelSegmento({ segmento, alCerrar, alEditar, catalogos }) {
  return html`<${Panel} abierto=${!!segmento} titulo=${segmento?.nombre ?? ''} alCerrar=${alCerrar} ancho=${480}
    pie=${segmento && html`<div class="ofe-panel-pie">
      ${!segmento.predefinido && permite('ofertas.crear') && html`<${Boton} variante="secundario" icono="pencil" alPulsar=${() => alEditar(segmento)}>Editar</${Boton}>`}
      ${permite('ofertas.crear') && html`<${Boton} variante="principal" icono="megaphone" href=${`#/ofertas/nueva?segmento=${segmento.id}`}>Crear oferta para este grupo</${Boton}>`}
    </div>`}>
    ${segmento && html`<${ContenidoSegmento} key=${`${segmento.id}:${segmento.version}`} segmento=${segmento} catalogos=${catalogos} />`}
  </${Panel}>`;
}

/** @param {{segmento: any, catalogos: any}} p */
function ContenidoSegmento({ segmento, catalogos }) {
  const ev = usarConsulta('segmentos.evaluar', { segmentoId: segmento.id, evolucion: true, muestra: 12 });
  const d = ev.datos.value;
  return html`<div class="ofe-panel">
      <p class="ofe-panel__regla">${segmento.descripcion || describirRegla(segmento.regla, catalogos.nombreCategoria)}</p>
      ${segmento.accionSugerida && html`<p class="ofe-panel__sugerencia"><${Icono} nombre="info" tamano=${16} />${segmento.accionSugerida}</p>`}
      ${ev.estado.value === 'error' ? html`<${ErrorConsulta} consulta=${ev} />` : !d?.evolucion ? html`<${Esqueleto} forma="grafico" /><${Esqueleto} forma="lista" filas=${5} />` : html`
        <div class="ofe-panel__cifras">
          <div><strong>${formatoNumero(d.total)}</strong><span>clientes hoy</span></div>
          <div><strong>${formatoNumero(d.destinatarios)}</strong><span>pueden recibir una oferta</span></div>
        </div>
        <${GraficoLineas} titulo=${tituloEvolucion(d.evolucion)} descripcion="Clientes en el segmento al cierre de cada mes" formato="numero" alto=${180} area ejeX="fecha"
          series=${[{ nombre: 'Clientes', puntos: d.evolucion.map((/** @type {any} */ p) => ({ x: p.fecha, y: p.total })) }]} />
        <div class="ofe-panel__bloque">
          <h3 class="ofe-subtitulo">Por qué no les llegaría</h3>
          <ul class="ofe-exclusiones">
            ${EXCLUSIONES.filter((x) => d.excluidos[x.clave]).map((x) => html`<li key=${x.clave}><span>${x.texto}</span><strong>${formatoNumero(d.excluidos[x.clave])}</strong></li>`)}
            ${!EXCLUSIONES.some((x) => d.excluidos[x.clave]) && html`<li><span>Todos pueden recibirla</span><strong>0</strong></li>`}
          </ul>
        </div>
        <div class="ofe-panel__bloque">
          <h3 class="ofe-subtitulo">Quiénes entran${d.total > d.muestra.length ? html` <span class="ofe-tenue">(los ${d.muestra.length} de mayor valor)</span>` : ''}</h3>
          <ul class="ofe-personas">
            ${d.muestra.map((/** @type {any} */ c) => html`<li key=${c.id}>
              <a href=${`#/clientes/${c.id}`}>${c.nombre}</a>
              <span class="ofe-tenue">${[c.barrio, c.ultimaCompra ? `compró el ${formatoFecha(c.ultimaCompra, 'corta')}` : 'sin compras', c.valor12m != null ? formatoPesos(c.valor12m) : null].filter(Boolean).join(' · ')}</span>
              ${c.excluido && html`<span class="ofe-personas__excluido">${c.excluido}</span>`}
            </li>`)}
          </ul>
          ${segmento.predefinido && html`<a class="ofe-enlace" href=${`#/clientes?segmento=${segmento.regla.valor}`}>Ver todos en Clientes <${Icono} nombre="chevron-right" tamano=${16} /></a>`}
        </div>`}
    </div>`;
}

/** @param {{fecha:string, total:number}[]} ev */
function tituloEvolucion(ev) {
  if (!ev?.length) return 'Evolución del segmento';
  const primero = ev[0].total;
  const ultimo = ev[ev.length - 1].total;
  if (ultimo === primero) return 'El segmento se mantiene estable';
  const dif = ultimo - primero;
  return `${dif > 0 ? 'Creció' : 'Bajó'} ${pluralizar(Math.abs(dif), 'cliente', 'clientes')} en seis meses`;
}

/** @param {{segmento: any, catalogos: any, alCerrar: () => void, alGuardar: (s: any) => void}} p */
function EditorSegmento({ segmento, catalogos, alCerrar, alGuardar }) {
  const [nombre, setNombre] = useState(segmento.nombre ?? '');
  const [descripcion, setDescripcion] = useState(segmento.descripcion ?? '');
  const [regla, setRegla] = useState(segmento.regla ?? { y: [] });
  const [error, setError] = useState(/** @type {string|null} */ (null));
  const [guardando, setGuardando] = useState(false);
  const completas = { y: condicionesDe(regla).filter(condicionCompleta) };
  const [conteo, setConteo] = useState(/** @type {any} */ (null));
  const clave = JSON.stringify(completas);
  useEffect(() => {
    if (!completas.y.length) { setConteo(null); return undefined; }
    let vivo = true;
    const t = setTimeout(async () => { const r = await api.segmentos.evaluar({ regla: completas }); if (vivo && r.ok) setConteo(r.datos); }, 250);
    return () => { vivo = false; clearTimeout(t); };
  }, [clave]);
  const guardar = async () => {
    setGuardando(true);
    const r = await api.segmentos.guardar({ segmento: { id: segmento.id, version: segmento.version, nombre, descripcion, regla: completas } });
    setGuardando(false);
    if (!r.ok) { setError(r.error.mensaje); return; }
    notificar({ tono: 'exito', texto: `Segmento «${r.datos.nombre}» guardado: ${pluralizar(r.datos.tamano, 'cliente', 'clientes')}.` });
    alGuardar(r.datos);
  };
  return html`<${Dialogo} abierto titulo=${segmento.id ? 'Editar segmento' : 'Nuevo segmento'} alCerrar=${alCerrar}
    acciones=${[{ etiqueta: 'Cancelar', alPulsar: alCerrar }, { etiqueta: guardando ? 'Guardando…' : 'Guardar segmento', variante: 'principal', alPulsar: guardar }]}>
    <div class="ofe-editor-segmento">
      <${Campo} etiqueta="Nombre" valor=${nombre} alCambiar=${setNombre} requerido marcador="Ej.: Bettas sin alimento hace 45 días" />
      <${Campo} etiqueta="Para qué sirve" tipo="area" valor=${descripcion} alCambiar=${setDescripcion} marcador="Una frase que explique a quién reúne" />
      <${Condiciones} regla=${regla} alCambiar=${setRegla} catalogos=${catalogos} />
      <p class="ofe-conteo-vivo" aria-live="polite">${conteo ? html`<strong>${pluralizar(conteo.total, 'cliente', 'clientes')}</strong> cumplen hoy · ${formatoNumero(conteo.destinatarios)} pueden recibir ofertas` : 'Agrega condiciones para ver cuántos clientes entran.'}</p>
      ${error && html`<${Aviso} tono="peligro">${error}</${Aviso}>`}
    </div>
  </${Dialogo}>`;
}
