// @ts-check
/**
 * `#/resultados` (PV-18): Resumen del negocio. Primero lo que cambió (ocho indicadores con su variación)
 * y lo que pide acción (alertas y oportunidades); después el detalle de ventas, de dónde vienen las
 * ventas asociadas y cómo se reparte la cartera; al final, las preguntas a los datos.
 *
 * Consulta del hash: periodo, comparar, desde, hasta (periodo) · lista (+ filtros) abre el panel con la
 * lista de una cifra · resumen=1 abre el resumen semanal · tablero=equipo redirige a `/resultados/equipo`.
 * Ninguna cifra se calcula aquí: llegan de `resultados.resumen` (núcleo de indicadores).
 */
import { html } from '../../app/html.js';
import { useEffect } from 'preact/hooks';
import { usarConsulta } from '../../app/api.js';
import { navegar, construir } from '../../app/enrutador.js';
import { usarEstilos } from '../../app/estilos.js';
import { formatoFecha, formatoPesos, formatoPorcentaje } from '../../nucleo/formato.js';
import { Boton, Icono, Aviso, Cifra, GraficoLineas, GraficoBarras, existeIcono } from '../../ui/index.js';
import {
  Cabecera, Indicadores, BloqueGrafico, PanelLista, ErrorConsulta, periodoDe, conPeriodo, permite,
} from './comun.js';
import { PanelSemanal } from './semanal.js';
import { Preguntas } from './preguntas.js';

const CAMINO = '/resultados';
const icono = (/** @type {string} */ n, otro = 'info') => (n && existeIcono(n) ? n : otro);

/** @param {{consulta?: Record<string, string>}} p */
export default function Resumen({ consulta = {} }) {
  usarEstilos(import.meta.url, './resultados.css');
  // Enlaces antiguos con `?tablero=equipo`: el tablero de Equipo tiene ruta propia.
  const antiguo = consulta.tablero === 'equipo';
  useEffect(() => {
    if (!antiguo) return;
    const { tablero, ...resto } = consulta;
    navegar(construir('/resultados/equipo', {}, resto), { reemplazar: true });
  }, [antiguo]);
  if (antiguo) return null;
  return html`<${ResumenNegocio} q=${consulta} />`;
}

/** @param {{q: Record<string, string>}} p */
function ResumenNegocio({ q }) {
  const { periodo, comparacion, consulta: qPeriodo } = periodoDe(q);
  const resumen = usarConsulta('resultados.resumen', { periodo, comparacion });
  const d = resumen.datos.value;
  const cargando = resumen.estado.value === 'cargando';
  const semanal = permite('resultados.exportar');
  const abrirSemanal = () => navegar(construir(CAMINO, {}, { ...q, resumen: '1' }), { reemplazar: true });

  const cabecera = html`<${Cabecera} titulo="Resumen del negocio" activa="resumen" q=${q} camino=${CAMINO}
    periodo=${d?.periodo} comparacion=${d?.comparacion} corte=${d?.corte}
    acciones=${semanal && html`<${Boton} variante="secundario" icono="mail" alPulsar=${abrirSemanal}>Resumen semanal</${Boton}>`} />`;

  if (resumen.estado.value === 'error' && !d) {
    return html`<div class="res-pagina">${cabecera}<${ErrorConsulta} consulta=${resumen} /></div>`;
  }

  return html`<div class=${'res-pagina' + (cargando && d ? ' es-actualizando' : '')} aria-busy=${cargando ? 'true' : 'false'}>
    ${cabecera}
    ${d?.avisos?.length > 0 && html`<${Aviso} tono="info" titulo="Sobre estos datos">${d.avisos.join(' ')}</${Aviso}>`}

    <${Atencion} alertas=${d?.alertas} cargando=${!d} />

    <section aria-labelledby="res-t-ind" class="res-seccion">
      <h2 id="res-t-ind" class="sr-only">Indicadores del periodo</h2>
      <${Indicadores} indicadores=${d?.indicadores} qPeriodo=${qPeriodo} cargando=${!d} columnas=${4} />
    </section>

    <div class="res-principal">
      <div class="res-principal__grafico">
        <${GraficoVentas} d=${d} qPeriodo=${qPeriodo} />
        <${AsociadasPorOrigen} d=${d} />
      </div>
      <aside class="res-principal__lateral" aria-label="Oportunidades de esta semana">
        <${Oportunidades} oportunidades=${d?.oportunidades} cargando=${!d} />
      </aside>
    </div>

    <div class="res-rejilla res-rejilla--2">
      <${CarteraPorSegmento} d=${d} />
      <${Preguntas} />
    </div>

    <${PanelLista} q=${q} camino=${CAMINO} />
    ${semanal && html`<${PanelSemanal} abierto=${q.resumen === '1'} alCerrar=${() => { const r = { ...q }; delete r.resumen; navegar(construir(CAMINO, {}, r), { reemplazar: true }); }} />`}
  </div>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Gráfico principal
// ─────────────────────────────────────────────────────────────────────────────

/** @param {{d: any, qPeriodo: Record<string, string>}} p */
function GraficoVentas({ d, qPeriodo }) {
  const v = d?.ventasPorSemana;
  const puntos = v?.puntos ?? [];
  const porDia = v?.granularidad === 'dia';
  const ventas = d?.indicadores?.find((/** @type {any} */ i) => i.id === 'ventas');
  const asociadas = d?.indicadores?.find((/** @type {any} */ i) => i.id === 'asociadas');
  const parte = ventas?.valor ? (asociadas?.valor ?? 0) / ventas.valor : null;
  const titulo = !d ? 'Ventas del periodo'
    : parte != null ? `${formatoPorcentaje(parte)} de lo vendido llegó después de un mensaje o con un bono`
      : 'Ventas del periodo';
  const series = [
    { nombre: 'Ventas netas', puntos: puntos.map((/** @type {any} */ x) => ({ x: x.x, y: x.ventas })), estilo: 'principal' },
    { nombre: 'Asociadas a postventa', puntos: puntos.map((/** @type {any} */ x) => ({ x: x.x, y: x.asociadas })) },
    ...(puntos.some((/** @type {any} */ x) => x.comparacion) ? [{ nombre: d?.comparacion?.modo === 'anio-anterior' ? 'Mismo periodo, año anterior' : 'Periodo anterior', puntos: puntos.map((/** @type {any} */ x) => ({ x: x.x, y: x.comparacion ?? 0 })), estilo: 'comparacion' }] : []),
  ];
  const tabla = {
    titulo: 'Ventas del periodo',
    columnas: [porDia ? 'Día' : 'Semana desde', 'Ventas netas', 'Asociadas a postventa', 'Comparación'],
    filas: puntos.map((/** @type {any} */ x) => [formatoFecha(x.x), x.ventas, x.asociadas, x.comparacion ?? '']),
  };
  const dias = d?.atribucionDias ?? 14;
  const abrirDia = (/** @type {any} */ dato) => {
    if (!dato?.x) return;
    const desde = String(dato.x);
    const hasta = porDia ? desde : (() => { const f = new Date(`${desde}T12:00:00Z`); f.setUTCDate(f.getUTCDate() + 6); const h = f.toISOString().slice(0, 10); return h > d.periodo.hasta ? d.periodo.hasta : h; })();
    navegar(construir(CAMINO, {}, { ...qPeriodo, lista: 'ventas', ldesde: desde, lhasta: hasta }));
  };
  return html`<${BloqueGrafico} clase="res-bloque--principal" tabla=${tabla}
    nota=${html`Asociadas: compras dentro de los ${dias} días siguientes a un mensaje entregado o con un bono canjeado. No prueban que el mensaje causó la compra. <a class="res-enlace" href=${'#' + conPeriodo('/resultados', qPeriodo, { lista: 'asociadas' })}>Ver las compras asociadas</a>`}>
    <${GraficoLineas} csv="resultados-ventas-por-semana" titulo=${titulo}
      descripcion=${porDia ? 'Ventas netas por día, hasta el último corte. Pulsa un día para ver sus facturas.' : 'Ventas netas por semana. Pulsa una semana para ver sus facturas.'}
      formato="pesos" alto=${280} area cargando=${!d} series=${series} alPulsar=${abrirDia}
      sinDatos="No hay ventas registradas en este periodo." />
  </${BloqueGrafico}>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Atención y oportunidades
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Franja «Lo que requiere tu atención», arriba de todo: lo urgente antes que las cifras. Sin alertas,
 * una línea discreta que confirma que todo está en orden.
 * @param {{alertas?: any[], cargando?: boolean}} p
 */
function Atencion({ alertas, cargando }) {
  if (cargando) return html`<div class="res-atencion res-atencion--cargando" aria-hidden="true"><span class="ui-esqueleto ui-esqueleto--texto"></span></div>`;
  if (!alertas?.length) {
    return html`<section class="res-atencion res-atencion--en-orden" aria-labelledby="res-t-atencion">
      <h2 id="res-t-atencion" class="sr-only">Lo que requiere tu atención</h2>
      <p class="res-en-orden"><${Icono} nombre="circle-check" tamano=${20} /><span><strong>Nada urgente.</strong> Entregas de mensajes, cortes de ventas, agenda y ofertas dentro de lo normal.</span></p>
    </section>`;
  }
  return html`<section class="res-atencion" aria-labelledby="res-t-atencion">
    <header class="res-atencion__cabecera">
      <h2 id="res-t-atencion" class="res-tarjeta__titulo">Lo que requiere tu atención</h2>
      <span class="res-contador" aria-label=${`${alertas.length} ${alertas.length === 1 ? 'aviso' : 'avisos'}`}>${alertas.length}</span>
    </header>
    <ul class="res-avisos">${alertas.map((a, i) => html`<li key=${a.id} class=${`res-aviso res-aviso--${a.tono ?? 'aviso'}`} style=${`--i:${i}`}>
      <span class="res-aviso__icono" aria-hidden="true"><${Icono} nombre=${icono(a.icono, 'triangle-alert')} tamano=${20} /></span>
      <div class="res-aviso__textos">
        <p class="res-aviso__titulo"><span class="sr-only">${a.tono === 'peligro' ? 'Urgente: ' : 'Aviso: '}</span>${a.titulo}</p>
        ${a.detalle && html`<p class="res-aviso__detalle">${a.detalle}</p>`}
        ${a.accion && html`<a class="res-accion" href=${'#' + a.accion.enlace}>${a.accion.etiqueta}<${Icono} nombre="arrow-right" tamano=${16} /></a>`}
      </div>
    </li>`)}</ul>
  </section>`;
}

/** @param {{oportunidades?: any[], cargando?: boolean}} p */
function Oportunidades({ oportunidades, cargando }) {
  const lista = (oportunidades ?? []).filter((o) => o.cifra);
  return html`<section class="res-tarjeta res-oportunidades" aria-labelledby="res-t-oport">
    <header class="res-tarjeta__cabecera"><h2 id="res-t-oport" class="res-tarjeta__titulo">Oportunidades de esta semana</h2></header>
    ${cargando ? html`<div class="res-esq-lista" aria-hidden="true">${[0, 1, 2].map((i) => html`<span key=${i} class="ui-esqueleto ui-esqueleto--texto"></span>`)}</div>`
      : !lista.length ? html`<p class="res-tenue">No hay oportunidades nuevas esta semana.</p>`
        : html`<ul class="res-oport">${lista.map((o, i) => html`<li key=${o.id} class="res-oport__fila" style=${`--i:${i}`}>
          <span class="res-oport__icono" aria-hidden="true"><${Icono} nombre=${icono(o.icono, 'sparkles')} tamano=${20} /></span>
          <div class="res-oport__textos">
            <a class="res-oport__cifra" href=${'#' + o.enlace} aria-label=${`${o.titulo}: ${o.cifra}. Ver la lista`}>
              <${Cifra} valor=${o.cifra} formato=${o.formato ?? 'numero'} /><span class="res-oport__titulo">${o.titulo}</span>
            </a>
            ${o.detalle && html`<p class="res-oport__detalle">${o.detalle}</p>`}
            ${o.accion && html`<a class="res-accion" href=${'#' + o.accion.enlace}>${o.accion.etiqueta}<${Icono} nombre="arrow-right" tamano=${16} /></a>`}
          </div>
        </li>`)}</ul>`}
  </section>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Asociadas por origen y cartera por segmento
// ─────────────────────────────────────────────────────────────────────────────

/** @param {{d: any}} p */
function AsociadasPorOrigen({ d }) {
  const datos = (d?.asociadasPorOrigen ?? []).filter((/** @type {any} */ o) => o.valor > 0).map((/** @type {any} */ o) => ({ etiqueta: o.nombre, valor: o.valor, enlace: o.enlace }));
  const mayor = [...datos].sort((a, b) => b.valor - a.valor)[0];
  const total = datos.reduce((s, x) => s + x.valor, 0);
  const titulo = !d ? 'Ventas asociadas por origen' : total ? `La mayor parte de lo asociado vino de ${mayor.etiqueta.toLowerCase()}` : 'Sin ventas asociadas en este periodo';
  return html`<${BloqueGrafico} tabla=${{ titulo: 'Ventas asociadas por origen', columnas: ['Origen', 'Ventas asociadas'], filas: datos.map((x) => [x.etiqueta, x.valor]) }}>
    <${GraficoBarras} csv="resultados-ventas-asociadas-por-origen" titulo=${titulo} descripcion=${`Total asociado: ${formatoPesos(total)}. Cada compra cuenta una sola vez, con el último contacto antes de comprar. Pulsa una barra para ver sus compras.`}
      formato="pesos" orientacion="horizontal" datos=${datos} cargando=${!d} nombreSerie="Ventas asociadas"
      sinDatos="No hubo compras después de un mensaje o con bono en este periodo." />
  </${BloqueGrafico}>`;
}

/** @param {{d: any}} p */
function CarteraPorSegmento({ d }) {
  const segs = (d?.clientesPorSegmento ?? []).filter((/** @type {any} */ s) => s.valor || s.anterior);
  const datos = segs.map((/** @type {any} */ s) => ({ etiqueta: s.nombre, valor: s.valor, enlace: s.enlace }));
  const riesgo = segs.find((/** @type {any} */ s) => s.id === 'en-riesgo');
  const titulo = !d ? 'Clientes por segmento' : riesgo ? `${riesgo.valor} ${riesgo.valor === 1 ? 'cliente está' : 'clientes están'} en riesgo de no volver` : 'Clientes por segmento';
  return html`<${BloqueGrafico} tabla=${{ titulo: 'Clientes por segmento', columnas: ['Segmento', 'Clientes al cierre', 'Al cierre anterior'], filas: segs.map((/** @type {any} */ s) => [s.nombre, s.valor, s.anterior ?? '']) }}>
    <${GraficoBarras} csv="resultados-clientes-por-segmento" titulo=${titulo} descripcion="Clientes de cada segmento al cierre del periodo frente al cierre del periodo de comparación. Pulsa uno para abrir la lista en Clientes."
      formato="numero" orientacion="horizontal" datos=${datos} comparacion=${segs.map((/** @type {any} */ s) => s.anterior ?? 0)}
      nombreSerie="Al cierre" nombreComparacion="Cierre anterior" cargando=${!d} sinDatos="Aún no hay clientes con compras." />
  </${BloqueGrafico}>`;
}

