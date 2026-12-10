// @ts-check
/**
 * Tableros por área de Resultados (PV-18): Clientes, Seguimientos, Mensajes, Ofertas y bonos, Servicios
 * y Equipo. Todos comparten cabecera, indicadores, bloques con «Ver como tabla» y «Descargar CSV», y el
 * panel con la lista de cada cifra. Las cifras llegan de `resultados.area`; aquí solo se presentan.
 */
import { html } from '../../app/html.js';
import { usarConsulta } from '../../app/api.js';
import { navegar } from '../../app/enrutador.js';
import { usarEstilos } from '../../app/estilos.js';
import { formatoFecha, formatoNumero, formatoPesos, formatoPorcentaje } from '../../nucleo/formato.js';
import {
  Icono, Chip, Tabla, Vacio, GraficoLineas, GraficoBarras, GraficoApilado, GraficoEmbudo, GraficoCohortes, GraficoAnillo,
} from '../../ui/index.js';
import { Cabecera, Indicadores, BloqueGrafico, PanelLista, ErrorConsulta, Notas, periodoDe, conPeriodo, celda, permite } from './comun.js';

/** Permiso de cada área (el servidor también lo comprueba). */
const PERMISOS = {
  clientes: 'resultados.clientes', seguimientos: 'resultados.postventa', mensajes: 'resultados.postventa',
  ofertas: 'resultados.postventa', servicios: 'resultados.servicios', equipo: 'resultados.resumen',
};

/**
 * Tablero de un área.
 * @param {{area: string, activa: string, titulo: string, camino: string, q: Record<string, string>}} p
 */
export function TableroArea({ area, activa, titulo, camino, q }) {
  usarEstilos(import.meta.url, './resultados.css');
  const { periodo, comparacion, consulta: qPeriodo } = periodoDe(q);
  const permitido = permite(/** @type {any} */ (PERMISOS)[area]);
  const consulta = usarConsulta('resultados.area', permitido ? { area, periodo, comparacion } : { area: null });
  const d = permitido ? consulta.datos.value : null;
  const cargando = consulta.estado.value === 'cargando';
  const cabecera = html`<${Cabecera} titulo=${titulo} activa=${activa} q=${q} camino=${camino} periodo=${d?.periodo} comparacion=${d?.comparacion} corte=${d?.corte} />`;
  if (!permitido) {
    return html`<div class="res-pagina">${cabecera}<${Vacio} ilustracion="pez-roca" titulo="Tu rol no tiene acceso a este tablero" texto="Si lo necesitas, pídele acceso a Administración." /></div>`;
  }
  if (consulta.estado.value === 'error' && !d) return html`<div class="res-pagina">${cabecera}<${ErrorConsulta} consulta=${consulta} /></div>`;
  const Cuerpo = /** @type {any} */ (CUERPOS)[area];
  const columnas = (d?.indicadores?.length ?? (area === 'equipo' ? 4 : 5)) <= 4 ? 4 : 5;
  return html`<div class=${'res-pagina' + (cargando && d ? ' es-actualizando' : '')} aria-busy=${cargando ? 'true' : 'false'}>
    ${cabecera}
    <section class="res-seccion" aria-label="Indicadores del tablero">
      <${Indicadores} indicadores=${d?.indicadores} qPeriodo=${qPeriodo} cargando=${!d} columnas=${columnas} />
    </section>
    ${d ? html`<${Cuerpo} d=${d} qPeriodo=${qPeriodo} camino=${camino} />` : html`<div class="res-rejilla res-rejilla--2">
      <${BloqueGrafico} tabla=${{ titulo: '', columnas: [], filas: [] }}><${GraficoBarras} titulo="Cargando" cargando datos=${[]} /></${BloqueGrafico}>
      <${BloqueGrafico} tabla=${{ titulo: '', columnas: [], filas: [] }}><${GraficoBarras} titulo="Cargando" cargando datos=${[]} /></${BloqueGrafico}>
    </div>`}
    <${Notas} notas=${d?.notas} />
    <${PanelLista} q=${q} camino=${camino} />
  </div>`;
}

/** Enlace interno con el periodo cuando apunta a una lista de Resultados. @param {string} enlace @param {Record<string,string>} qPeriodo */
const ir = (enlace, qPeriodo) => (enlace?.startsWith('/resultados') && !enlace.includes('periodo=') ? conPeriodo(enlace, qPeriodo) : enlace);
const tasa = (/** @type {number} */ a, /** @type {number} */ b) => (b ? a / b : null);

/**
 * Tabla compacta con enlaces en la primera columna.
 * @param {{titulo: string, columnas: {clave: string, titulo: string, formato?: string}[], filas: any[], qPeriodo: Record<string,string>, vacio?: string}} p
 */
function TablaDatos({ titulo, columnas, filas, qPeriodo, vacio }) {
  const cols = columnas.map((c, i) => ({
    clave: c.clave, titulo: c.titulo, alinear: c.formato && c.formato !== 'fecha' ? 'der' : 'izq',
    render: (/** @type {any} */ f) => (i === 0 && f.enlace
      ? html`<a class="res-enlace" href=${'#' + ir(f.enlace, qPeriodo)} onClick=${(/** @type {Event} */ e) => e.stopPropagation()}>${f[c.clave]}</a>`
      : celda(f[c.clave], c.formato)),
  }));
  return html`<${Tabla} etiqueta=${titulo} columnas=${cols} filas=${filas} claveFila=${(/** @type {any} */ f) => f.id ?? f[columnas[0].clave]}
    alPulsarFila=${(/** @type {any} */ f) => f.enlace && navegar(ir(f.enlace, qPeriodo))}
    vacio=${html`<${Vacio} compacto ilustracion="burbujas" titulo=${vacio ?? 'Sin datos en este periodo'} />`} />`;
}

/** Tarjeta con título para una tabla. @param {{titulo: string, descripcion?: string, tabla: any, children: any, clase?: string}} p */
function BloqueTabla({ titulo, descripcion, tabla, children, clase }) {
  return html`<${BloqueGrafico} tabla=${tabla} clase=${clase}>
    <div class="res-bloque__cabecera"><h2 class="res-bloque__titulo">${titulo}</h2>${descripcion && html`<p class="res-bloque__descripcion">${descripcion}</p>`}</div>
    ${children}
  </${BloqueGrafico}>`;
}

/** Filas CSV a partir de objetos. @param {any[]} filas @param {string[]} claves */
const csv = (filas, claves) => filas.map((f) => claves.map((k) => f[k] ?? ''));

// ─────────────────────────────────────────────────────────────────────────────
// Clientes
// ─────────────────────────────────────────────────────────────────────────────

/** @param {{d: any, qPeriodo: Record<string,string>, camino: string}} p */
function CuerpoClientes({ d, qPeriodo, camino }) {
  const g = d.graficos;
  const segs = g.segmentos.filter((/** @type {any} */ s) => s.valor);
  const mayorValor = [...segs].sort((a, b) => b.valor12m - a.valor12m)[0];
  const cohortes = g.cohortes.map((/** @type {any} */ c) => ({ etiqueta: c.etiqueta, tamano: c.tamano, retencion: c.retencion, mes: c.mes }));
  const ultimaConDato = g.cohortes.filter((/** @type {any} */ c) => c.retencion[3] != null).slice(-1)[0];
  const tituloCohortes = ultimaConDato ? `De los que llegaron en ${ultimaConDato.etiqueta}, ${formatoPorcentaje(ultimaConDato.retencion[3])} volvió a comprar al tercer mes` : 'Cuántos clientes vuelven a comprar mes a mes';
  const ciclosLargos = g.ciclos.filter((/** @type {any} */ c) => c.observado && c.configurado && c.observado > c.configurado * 1.2);
  return html`
    <div class="res-rejilla res-rejilla--2">
      <${BloqueGrafico} tabla=${{ titulo: 'Clientes por segmento', columnas: ['Segmento', 'Clientes', 'Compras de los últimos 12 meses'], filas: csv(segs, ['nombre', 'valor', 'valor12m']) }}>
        <${GraficoBarras} csv="resultados-clientes-por-segmento" titulo=${mayorValor ? `«${mayorValor.nombre}» concentra más compras en el año (${formatoPesos(mayorValor.valor12m)})` : 'Clientes por segmento'}
          descripcion="Clientes en cada segmento hoy. Pulsa un segmento para abrir su lista en Clientes."
          orientacion="horizontal" datos=${segs.map((/** @type {any} */ s) => ({ etiqueta: s.nombre, valor: s.valor, enlace: s.enlace }))} nombreSerie="Clientes" />
      </${BloqueGrafico}>
      <${BloqueGrafico} tabla=${{ titulo: 'Evolución de segmentos', columnas: ['Mes', ...g.evolucion.series.map((/** @type {any} */ s) => s.nombre)], filas: g.evolucion.categorias.map((/** @type {string} */ c, /** @type {number} */ i) => [c, ...g.evolucion.series.map((/** @type {any} */ s) => s.valores[i])]) }}>
        <${GraficoApilado} csv="resultados-cartera-12-meses" titulo="Cómo cambió la cartera en los últimos 12 meses" descripcion="Clientes de cada segmento al cierre de cada mes."
          categorias=${g.evolucion.categorias} series=${seriesPrincipales(g.evolucion.series)} />
      </${BloqueGrafico}>
    </div>
    <${BloqueGrafico} tabla=${{ titulo: 'Cohortes de clientes nuevos', columnas: ['Cohorte', 'Clientes', ...(cohortes[0]?.retencion ?? []).map((/** @type {any} */ _, /** @type {number} */ i) => `Mes ${i}`)], filas: cohortes.map((/** @type {any} */ c) => [c.etiqueta, c.tamano, ...c.retencion.map((/** @type {any} */ v) => v ?? '')]) }}
      nota="Cada fila son los clientes cuya primera compra fue ese mes; cada celda, qué parte volvió a comprar ese mes. Pulsa una celda para ver quiénes.">
      <${GraficoCohortes} csv="resultados-cohortes" titulo=${tituloCohortes} descripcion="Retención por mes de llegada." cohortes=${cohortes}
        alPulsarCelda=${(/** @type {any} */ c, /** @type {number} */ k) => navegar(conPeriodo(camino, qPeriodo, { lista: 'cohorte', mes: c.mes, k: String(k) }))} />
    </${BloqueGrafico}>
    <div class="res-rejilla res-rejilla--2">
      <${BloqueTabla} titulo="Lo que deja un cliente nuevo" descripcion="Compras acumuladas por cliente a los 6 y a los 12 meses de su primera compra."
        tabla=${{ titulo: 'Valor por cohorte', columnas: ['Cohorte', 'Clientes', 'A 6 meses', 'A 12 meses'], filas: csv(g.valorCohorte, ['etiqueta', 'clientes', 'a6', 'a12']) }}>
        <${TablaDatos} titulo="Valor por cohorte" qPeriodo=${qPeriodo} filas=${g.valorCohorte.map((/** @type {any} */ c) => ({ ...c, id: c.mes }))}
          columnas=${[{ clave: 'etiqueta', titulo: 'Cohorte' }, { clave: 'clientes', titulo: 'Clientes', formato: 'numero' }, { clave: 'a6', titulo: 'A 6 meses', formato: 'pesos' }, { clave: 'a12', titulo: 'A 12 meses', formato: 'pesos' }]} />
      </${BloqueTabla}>
      <${BloqueGrafico} tabla=${{ titulo: 'Ciclos de recompra', columnas: ['Categoría', 'Ciclo configurado (días)', 'Ciclo observado (días)', 'Clientes'], filas: csv(g.ciclos, ['nombre', 'configurado', 'observado', 'clientes']) }}
        nota=${ciclosLargos.length ? `En ${ciclosLargos.map((/** @type {any} */ c) => c.nombre.toLowerCase()).join(', ')} los clientes tardan más de lo configurado: conviene revisar el ciclo en Ajustes.` : 'Los ciclos observados están cerca de los configurados.'}>
        <${GraficoBarras} csv="resultados-ciclo-por-categoria" titulo="Cada cuánto vuelven a comprar, por categoría" descripcion="Mediana de días entre compras de la misma categoría frente al ciclo configurado."
          orientacion="horizontal" datos=${g.ciclos.map((/** @type {any} */ c) => ({ etiqueta: c.nombre, valor: c.observado ?? 0 }))}
          comparacion=${g.ciclos.map((/** @type {any} */ c) => c.configurado ?? 0)} nombreSerie="Observado (días)" nombreComparacion="Configurado (días)" />
      </${BloqueGrafico}>
    </div>
    <${BloqueGrafico} tabla=${{ titulo: 'Calidad de los datos', columnas: ['Mes', 'Ventas identificadas', 'Ventas de mostrador'], filas: csv(g.calidad, ['etiqueta', 'identificadas', 'mostrador']) }}
      nota=${html`<span class="res-calidad">${(d.tablas?.calidadResumen ?? []).map((/** @type {any} */ x) => html`<a class="res-enlace" href=${'#' + x.enlace}>${formatoNumero(x.valor)} ${x.etiqueta.toLowerCase()}</a>`)}</span>`}>
      <${GraficoApilado} csv="resultados-ventas-identificadas" titulo="Qué parte de las ventas tiene cliente identificado" descripcion="Facturas con cliente frente a ventas de mostrador sin datos, por mes. Las de mostrador no entran a seguimientos."
        categorias=${g.calidad.map((/** @type {any} */ c) => c.etiqueta)} series=${[{ nombre: 'Con cliente', valores: g.calidad.map((/** @type {any} */ c) => c.identificadas) }, { nombre: 'Mostrador', valores: g.calidad.map((/** @type {any} */ c) => c.mostrador) }]} normalizado />
    </${BloqueGrafico}>`;
}

/** Máximo cuatro series: las tres mayores y «Otros». @param {{nombre: string, valores: number[]}[]} series */
function seriesPrincipales(series) {
  if (series.length <= 4) return series;
  const orden = [...series].sort((a, b) => b.valores.reduce((s, v) => s + v, 0) - a.valores.reduce((s, v) => s + v, 0));
  const resto = orden.slice(3);
  return [...orden.slice(0, 3), { nombre: 'Otros', valores: orden[0].valores.map((_, i) => resto.reduce((s, x) => s + (x.valores[i] ?? 0), 0)) }];
}

// ─────────────────────────────────────────────────────────────────────────────
// Seguimientos
// ─────────────────────────────────────────────────────────────────────────────

const PASOS_EMBUDO = [['enviados', 'Enviados'], ['entregados', 'Entregados'], ['leidos', 'Leídos (mínimo)'], ['respondidos', 'Respondidos'], ['compradores', 'Compraron']];
/** @param {any} e */
const pasosEmbudo = (e) => PASOS_EMBUDO.map(([k, etiqueta]) => ({ etiqueta, valor: e?.[k] ?? 0 }));
const tablaEmbudo = (/** @type {string} */ titulo, /** @type {any} */ e) => ({ titulo, columnas: ['Paso', 'Mensajes'], filas: PASOS_EMBUDO.map(([k, t]) => [t, e?.[k] ?? 0]) });

/** @param {{d: any, qPeriodo: Record<string,string>}} p */
function CuerpoSeguimientos({ d, qPeriodo }) {
  const g = d.graficos;
  const lectura = tasa(g.embudo.leidos, g.embudo.entregados);
  const segs = g.porSeguimiento.map((/** @type {any} */ s) => ({ ...s, tasaLectura: tasa(s.leidos, s.entregados), tasaRespuesta: tasa(s.respondidos, s.entregados) }));
  const pasos = g.porPaso.map((/** @type {any} */ p) => ({ ...p, tasaLectura: tasa(p.leidos, p.entregados) }));
  const flojo = pasos.filter((/** @type {any} */ p) => p.entregados >= 3 && p.tasaLectura != null).sort((/** @type {any} */ a, /** @type {any} */ b) => a.tasaLectura - b.tasaLectura)[0];
  return html`
    <div class="res-rejilla res-rejilla--embudo">
      <${BloqueGrafico} tabla=${tablaEmbudo('Embudo de seguimientos', g.embudo)}>
        <${GraficoEmbudo} csv="resultados-embudo-seguimientos" titulo=${lectura != null ? `Se leyó al menos el ${formatoPorcentaje(lectura)} de lo entregado` : 'Embudo de los mensajes de seguimiento'}
          descripcion="Mensajes automáticos de seguimiento en el periodo, de enviados a compras dentro de la ventana." pasos=${pasosEmbudo(g.embudo)} />
      </${BloqueGrafico}>
      <${BloqueTabla} titulo="Resultados por seguimiento" descripcion="Pulsa uno para abrir su detalle."
        tabla=${{ titulo: 'Resultados por seguimiento', columnas: ['Seguimiento', 'Estado', 'Altas', 'Activos', 'Enviados', 'Entregados', 'Leídos', 'Respondidos', 'Compraron', 'Ventas asociadas'], filas: csv(segs, ['nombre', 'estado', 'altas', 'activos', 'enviados', 'entregados', 'leidos', 'respondidos', 'compradores', 'ventasAsociadas']) }}>
        <${TablaDatos} titulo="Resultados por seguimiento" qPeriodo=${qPeriodo} filas=${segs} columnas=${[
          { clave: 'nombre', titulo: 'Seguimiento' }, { clave: 'activos', titulo: 'Clientes activos', formato: 'numero' },
          { clave: 'enviados', titulo: 'Enviados', formato: 'numero' }, { clave: 'tasaLectura', titulo: 'Leídos', formato: 'porcentaje' },
          { clave: 'tasaRespuesta', titulo: 'Respondieron', formato: 'porcentaje' }, { clave: 'ventasAsociadas', titulo: 'Ventas asociadas', formato: 'pesos' },
        ]} />
      </${BloqueTabla}>
    </div>
    <${BloqueTabla} titulo=${`Paso a paso: ${g.principal?.nombre ?? 'seguimiento principal'}`}
      descripcion=${flojo ? `«${flojo.nombre}» es el paso con menos lectura (${formatoPorcentaje(flojo.tasaLectura)}): revisa su texto o su momento.` : 'Cómo responde cada paso del seguimiento con más actividad.'}
      tabla=${{ titulo: 'Paso a paso', columnas: ['Paso', 'Corridos', 'Bloqueados', 'Enviados', 'Entregados', 'Leídos', 'Respondidos', 'Compraron'], filas: csv(pasos, ['nombre', 'corridos', 'bloqueados', 'enviados', 'entregados', 'leidos', 'respondidos', 'compradores']) }}>
      <${TablaDatos} titulo="Paso a paso" qPeriodo=${qPeriodo} filas=${pasos} columnas=${[
        { clave: 'nombre', titulo: 'Paso' }, { clave: 'corridos', titulo: 'Corridos', formato: 'numero' }, { clave: 'bloqueados', titulo: 'Bloqueados', formato: 'numero' },
        { clave: 'entregados', titulo: 'Entregados', formato: 'numero' }, { clave: 'tasaLectura', titulo: 'Leídos', formato: 'porcentaje' },
        { clave: 'respondidos', titulo: 'Respondieron', formato: 'numero' }, { clave: 'compradores', titulo: 'Compraron', formato: 'numero' },
      ]} />
    </${BloqueTabla}>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Mensajes
// ─────────────────────────────────────────────────────────────────────────────

/** @param {{d: any, qPeriodo: Record<string,string>}} p */
function CuerpoMensajes({ d, qPeriodo }) {
  const g = d.graficos;
  const cat = g.porCategoria.map((/** @type {any} */ c) => ({ ...c, tasaLectura: tasa(c.leidos, c.entregados), tasaEntrega: tasa(c.entregados, c.enviados) }));
  const canal = g.porCanal.map((/** @type {any} */ c) => ({ ...c, tasaEntrega: tasa(c.entregados, c.enviados), tasaLectura: tasa(c.leidos, c.entregados) }));
  const cx = g.conexion;
  return html`
    <div class="res-rejilla res-rejilla--embudo">
      <${BloqueGrafico} tabla=${tablaEmbudo('Embudo de mensajes', g.embudo)}>
        <${GraficoEmbudo} csv="resultados-embudo-mensajes" titulo=${`De ${formatoNumero(g.embudo.enviados)} mensajes, ${formatoNumero(g.embudo.compradores)} terminaron en compra`}
          descripcion="Mensajes hacia clientes en el periodo, de cualquier origen." pasos=${pasosEmbudo(g.embudo)} />
      </${BloqueGrafico}>
      <${BloqueGrafico} tabla=${{ titulo: 'Mensajes por semana', columnas: ['Semana desde', 'Enviados', 'Entregados', 'Leídos'], filas: g.porSemana.map((/** @type {any} */ s) => [formatoFecha(s.x), s.enviados, s.entregados, s.leidos]) }}>
        <${GraficoLineas} csv="resultados-mensajes-12-semanas" titulo="Mensajes de las últimas 12 semanas" descripcion="Enviados, entregados y leídos por semana."
          series=${[
            { nombre: 'Enviados', puntos: g.porSemana.map((/** @type {any} */ s) => ({ x: s.x, y: s.enviados })), estilo: 'principal' },
            { nombre: 'Entregados', puntos: g.porSemana.map((/** @type {any} */ s) => ({ x: s.x, y: s.entregados })) },
            { nombre: 'Leídos (mínimo)', puntos: g.porSemana.map((/** @type {any} */ s) => ({ x: s.x, y: s.leidos })) },
          ]} />
      </${BloqueGrafico}>
    </div>
    <div class="res-rejilla res-rejilla--2">
      <${BloqueTabla} titulo="Por canal" descripcion="Pulsa un canal para ver sus mensajes."
        tabla=${{ titulo: 'Mensajes por canal', columnas: ['Canal', 'Enviados', 'Entregados', 'Leídos', 'Respondidos', 'Compraron'], filas: csv(canal, ['nombre', 'enviados', 'entregados', 'leidos', 'respondidos', 'compradores']) }}>
        <${TablaDatos} titulo="Mensajes por canal" qPeriodo=${qPeriodo} filas=${canal} columnas=${[
          { clave: 'nombre', titulo: 'Canal' }, { clave: 'enviados', titulo: 'Enviados', formato: 'numero' },
          { clave: 'tasaEntrega', titulo: 'Entregados', formato: 'porcentaje' }, { clave: 'tasaLectura', titulo: 'Leídos', formato: 'porcentaje' },
          { clave: 'compradores', titulo: 'Compraron', formato: 'numero' },
        ]} />
      </${BloqueTabla}>
      <${BloqueTabla} titulo="Por tipo de mensaje" descripcion="La categoría de la plantilla define su tarifa y sus reglas."
        tabla=${{ titulo: 'Mensajes por categoría', columnas: ['Categoría', 'Enviados', 'Entregados', 'Leídos', 'Respondidos', 'Compraron'], filas: csv(cat, ['nombre', 'enviados', 'entregados', 'leidos', 'respondidos', 'compradores']) }}>
        <${TablaDatos} titulo="Mensajes por categoría" qPeriodo=${qPeriodo} filas=${cat} columnas=${[
          { clave: 'nombre', titulo: 'Categoría' }, { clave: 'enviados', titulo: 'Enviados', formato: 'numero' },
          { clave: 'tasaEntrega', titulo: 'Entregados', formato: 'porcentaje' }, { clave: 'tasaLectura', titulo: 'Leídos', formato: 'porcentaje' },
          { clave: 'compradores', titulo: 'Compraron', formato: 'numero' },
        ]} />
      </${BloqueTabla}>
    </div>
    <div class="res-rejilla res-rejilla--3">
      <${BloqueGrafico} tabla=${{ titulo: 'Mensajes por origen', columnas: ['Origen', 'Mensajes'], filas: g.porOrigen.map((/** @type {any} */ o) => [o.nombre, o.valor]) }}>
        <${GraficoBarras} csv="resultados-mensajes-por-origen" titulo="Quién los envió" descripcion="Origen de los mensajes del periodo." orientacion="horizontal" nombreSerie="Mensajes"
          datos=${g.porOrigen.map((/** @type {any} */ o) => ({ etiqueta: o.nombre, valor: o.valor, enlace: ir(o.enlace, qPeriodo) }))} />
      </${BloqueGrafico}>
      <${BloqueGrafico} tabla=${{ titulo: 'Costo estimado por categoría', columnas: ['Categoría', 'Costo estimado'], filas: g.costoPorCategoria.map((/** @type {any} */ c) => [c.etiqueta, c.valor]) }}
        nota="Con tarifas de referencia editables en Ajustes.">
        <${GraficoBarras} csv="resultados-costo-whatsapp" titulo="Costo estimado de WhatsApp" descripcion="Por categoría de plantilla." formato="pesos" orientacion="horizontal" nombreSerie="Costo" datos=${g.costoPorCategoria} />
      </${BloqueGrafico}>
      <${BloqueGrafico} tabla=${{ titulo: 'Mensajes que no salieron', columnas: ['Causa', 'Mensajes'], filas: [...g.bloqueos, ...g.causas].map((/** @type {any} */ c) => [c.etiqueta, c.valor]) }}>
        <${GraficoBarras} csv="resultados-mensajes-no-salieron" titulo="Por qué no salieron o fallaron" descripcion="Bloqueos por regla y fallos del proveedor." orientacion="horizontal" nombreSerie="Mensajes"
          datos=${[...g.bloqueos, ...g.causas].map((/** @type {any} */ c) => ({ etiqueta: c.etiqueta, valor: c.valor, enlace: ir(c.enlace, qPeriodo) }))} sinDatos="Ningún mensaje se bloqueó ni falló en este periodo." />
      </${BloqueGrafico}>
    </div>
    ${cx && html`<a class="res-conexion" href=${'#' + cx.enlace}>
      <span class="res-conexion__icono" aria-hidden="true"><${Icono} nombre="plug" tamano=${20} /></span>
      <span class="res-conexion__textos"><strong>${cx.nombre}</strong>
        <span>Entrega de los últimos 7 días: ${cx.entrega7d == null ? 'sin envíos' : formatoPorcentaje(cx.entrega7d)} · ${cx.enCola ? `${formatoNumero(cx.enCola)} en cola` : 'sin cola'}${cx.latencia ? ` · responde en ${formatoNumero(cx.latencia)} ms` : ''}</span></span>
      <${Chip} tono=${cx.estado === 'conectado' ? 'exito' : 'aviso'} icono=${cx.estado === 'conectado' ? 'circle-check' : 'triangle-alert'}>${cx.estado === 'conectado' ? 'Conectado' : 'Con problemas'}</${Chip}>
    </a>`}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Ofertas y bonos
// ─────────────────────────────────────────────────────────────────────────────

/** @param {{d: any, qPeriodo: Record<string,string>}} p */
function CuerpoOfertas({ d, qPeriodo }) {
  const g = d.graficos;
  const ofertas = g.resultados.map((/** @type {any} */ o) => ({ ...o, tasaLectura: tasa(o.leidos, o.entregados), conversion: tasa(o.compradores, o.entregados) }));
  const mejor = [...ofertas].filter((o) => o.entregados >= 20).sort((a, b) => (b.conversion ?? 0) - (a.conversion ?? 0))[0];
  const bpm = g.bonosPorMes;
  return html`
    <${BloqueTabla} titulo=${mejor ? `«${mejor.nombre}» es la oferta que más compras dejó por mensaje (${formatoPorcentaje(mejor.conversion)})` : 'Resultados por oferta'}
      descripcion="Ofertas enviadas en los últimos 12 meses. Ventas asociadas: compras dentro de la ventana después del mensaje o con el bono."
      tabla=${{ titulo: 'Resultados por oferta', columnas: ['Oferta', 'Fecha', 'Enviados', 'Entregados', 'Leídos', 'Respondidos', 'Bajas', 'Compraron', 'Ventas asociadas', 'Costo estimado'], filas: ofertas.map((/** @type {any} */ o) => [o.nombre, formatoFecha(o.fecha), o.enviados, o.entregados, o.leidos, o.respondidos, o.bajas, o.compradores, o.ventasAsociadas, o.costo]) }}>
      <${TablaDatos} titulo="Resultados por oferta" qPeriodo=${qPeriodo} filas=${ofertas} vacio="Aún no se ha enviado ninguna oferta" columnas=${[
        { clave: 'nombre', titulo: 'Oferta' }, { clave: 'fecha', titulo: 'Enviada', formato: 'fecha' }, { clave: 'entregados', titulo: 'Entregados', formato: 'numero' },
        { clave: 'tasaLectura', titulo: 'Leídos', formato: 'porcentaje' }, { clave: 'compradores', titulo: 'Compraron', formato: 'numero' },
        { clave: 'ventasAsociadas', titulo: 'Ventas asociadas', formato: 'pesos' }, { clave: 'costo', titulo: 'Costo estimado', formato: 'pesos' },
      ]} />
    </${BloqueTabla}>
    <div class="res-rejilla res-rejilla--2">
      <${BloqueGrafico} tabla=${{ titulo: 'Bonos por mes', columnas: ['Mes', ...bpm.series.map((/** @type {any} */ s) => s.nombre)], filas: bpm.categorias.map((/** @type {string} */ c, /** @type {number} */ i) => [c, ...bpm.series.map((/** @type {any} */ s) => s.valores[i])]) }}>
        <${GraficoLineas} csv="resultados-bonos-por-mes" titulo="Bonos emitidos y canjeados por mes" descripcion="Últimos 12 meses." ejeX="numero" formatoX=${(/** @type {number} */ x) => bpm.categorias[x] ?? ''}
          series=${bpm.series.map((/** @type {any} */ s, /** @type {number} */ i) => ({ nombre: s.nombre, puntos: s.valores.map((/** @type {number} */ y, /** @type {number} */ x) => ({ x, y })), estilo: i === 0 ? 'principal' : undefined }))} />
      </${BloqueGrafico}>
      <${BloqueTabla} titulo="Canje por motivo" descripcion=${`En el periodo: ${formatoNumero(g.emitidos)} emitidos, ${formatoNumero(g.canjeados)} canjeados, ${formatoNumero(g.vencidos)} vencidos.`}
        tabla=${{ titulo: 'Canje por motivo', columnas: ['Motivo', 'Emitidos', 'Canjeados', 'Tasa de canje'], filas: csv(g.porMotivo, ['nombre', 'emitidos', 'canjeados', 'tasa']) }}>
        <${TablaDatos} titulo="Canje por motivo" qPeriodo=${qPeriodo} filas=${g.porMotivo} columnas=${[
          { clave: 'nombre', titulo: 'Motivo' }, { clave: 'emitidos', titulo: 'Emitidos', formato: 'numero' },
          { clave: 'canjeados', titulo: 'Canjeados', formato: 'numero' }, { clave: 'tasa', titulo: 'Tasa de canje', formato: 'porcentaje' },
        ]} />
      </${BloqueTabla}>
    </div>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Servicios
// ─────────────────────────────────────────────────────────────────────────────

/** @param {{d: any, qPeriodo: Record<string,string>}} p */
function CuerpoServicios({ d }) {
  const g = d.graficos;
  const vps = g.visitasPorSemana;
  const tecnicos = g.porTecnico.map((/** @type {any} */ t) => ({ etiqueta: t.nombre, valor: t.ocupacion ?? 0, enlace: '/servicios/agenda' }));
  const libre = g.porTecnico.filter((/** @type {any} */ t) => (t.ocupacion ?? 0) < 0.3);
  return html`
    <div class="res-rejilla res-rejilla--2">
      <${BloqueGrafico} tabla=${{ titulo: 'Visitas por semana', columnas: ['Semana', ...vps.series.map((/** @type {any} */ s) => s.nombre)], filas: vps.categorias.map((/** @type {string} */ c, /** @type {number} */ i) => [c, ...vps.series.map((/** @type {any} */ s) => s.valores[i])]) }}>
        <${GraficoApilado} csv="resultados-visitas-por-semana" titulo="Visitas técnicas por semana" descripcion="Realizadas y fallidas (cliente ausente, sin acceso u otra causa)." categorias=${vps.categorias} series=${vps.series} />
      </${BloqueGrafico}>
      <${BloqueGrafico} tabla=${{ titulo: 'Ocupación por técnico', columnas: ['Técnico', 'Ocupación', 'Visitas'], filas: g.porTecnico.map((/** @type {any} */ t) => [t.nombre, t.ocupacion ?? '', t.visitas]) }}
        nota=${libre.length ? `${libre.map((/** @type {any} */ t) => t.nombre.split(' ')[0]).join(' y ')} ${libre.length === 1 ? 'tiene' : 'tienen'} la agenda por debajo del 30 %: hay cupo para invitar a quienes tienen mantenimiento incluido (${formatoNumero(g.incluidas)} sin usar).` : 'La agenda está repartida dentro de lo normal.'}>
        <${GraficoBarras} csv="resultados-ocupacion-por-tecnico" titulo="Ocupación de la agenda por técnico" descripcion="Horas reservadas sobre horas disponibles en el periodo. Pulsa para abrir la agenda."
          formato="porcentaje" orientacion="horizontal" datos=${tecnicos} nombreSerie="Ocupación" />
      </${BloqueGrafico}>
    </div>
    <div class="res-rejilla res-rejilla--3">
      <${BloqueGrafico} tabla=${{ titulo: 'Satisfacción', columnas: ['Respuesta', 'Clientes'], filas: g.satisfaccion.map((/** @type {any} */ s) => [s.nombre, s.valor]) }}
        nota=${`${formatoNumero(g.encuestas)} ${g.encuestas === 1 ? 'respuesta' : 'respuestas'} a la encuesta de ${formatoNumero(g.reportesEnviados)} ${g.reportesEnviados === 1 ? 'reporte enviado' : 'reportes enviados'}.`}>
        <${GraficoBarras} csv="resultados-encuesta-visitas" titulo="Cómo calificaron la visita" descripcion="Encuesta de un toque al final del reporte." orientacion="horizontal" nombreSerie="Clientes"
          datos=${g.satisfaccion.map((/** @type {any} */ s) => ({ etiqueta: s.nombre, valor: s.valor, enlace: '/servicios/reportes' }))} sinDatos="Nadie respondió la encuesta en este periodo." />
      </${BloqueGrafico}>
      <${BloqueGrafico} tabla=${{ titulo: 'Ingresos por tipo de servicio', columnas: ['Tipo', 'Ingresos'], filas: g.ingresosPorTipo.map((/** @type {any} */ s) => [s.etiqueta, s.valor]) }}>
        <${GraficoBarras} csv="resultados-ingresos-por-servicio" titulo="Ingresos por tipo de servicio" descripcion="Valor de las visitas pagadas del periodo." formato="pesos" orientacion="horizontal" nombreSerie="Ingresos" datos=${g.ingresosPorTipo} />
      </${BloqueGrafico}>
      <${BloqueGrafico} tabla=${{ titulo: 'Mantenimientos incluidos', columnas: ['Estado', 'Clientes'], filas: [['Sin agendar', g.incluidas], ['Invitados', g.invitaciones], ['Reservados', g.reservadas]] }}>
        <${GraficoAnillo} csv="resultados-mantenimientos-incluidos" titulo="Mantenimientos incluidos por la compra de un kit" descripcion="Cuántos se invitaron y cuántos se reservaron."
          partes=${[{ nombre: 'Reservados', valor: g.reservadas }, { nombre: 'Invitados sin reservar', valor: Math.max(0, g.invitaciones - g.reservadas) }, { nombre: 'Sin invitar', valor: Math.max(0, g.incluidas - g.invitaciones) }]} />
      </${BloqueGrafico}>
    </div>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Equipo
// ─────────────────────────────────────────────────────────────────────────────

const ROLES = { administracion: 'Administración', atencion: 'Atención', coordinacion: 'Coordinación', tecnico: 'Técnico' };

/** @param {{d: any, qPeriodo: Record<string,string>}} p */
function CuerpoEquipo({ d, qPeriodo }) {
  const filas = d.graficos.porPersona.map((/** @type {any} */ p) => ({ ...p, rolTexto: /** @type {any} */ (ROLES)[p.rol] ?? p.rol }));
  return html`<${BloqueTabla} titulo="Carga por persona" descripcion="Para repartir el trabajo pendiente. Ordenado por nombre."
    tabla=${{ titulo: 'Carga por persona', columnas: ['Persona', 'Rol', 'Conversaciones atendidas', 'Tareas abiertas', 'Tareas vencidas', 'Respuestas', 'Mediana de respuesta (min)'], filas: csv(filas, ['nombre', 'rolTexto', 'atendidas', 'abiertas', 'vencidas', 'respuestas', 'medianaRespuestaMin']) }}>
    <${TablaDatos} titulo="Carga por persona" qPeriodo=${qPeriodo} filas=${filas} columnas=${[
      { clave: 'nombre', titulo: 'Persona' }, { clave: 'rolTexto', titulo: 'Rol' }, { clave: 'atendidas', titulo: 'Conversaciones atendidas', formato: 'numero' },
      { clave: 'abiertas', titulo: 'Tareas abiertas', formato: 'numero' }, { clave: 'vencidas', titulo: 'Vencidas', formato: 'numero' },
      { clave: 'medianaRespuestaMin', titulo: 'Mediana de respuesta (min)', formato: 'numero' },
    ]} />
  </${BloqueTabla}>`;
}

const CUERPOS = { clientes: CuerpoClientes, seguimientos: CuerpoSeguimientos, mensajes: CuerpoMensajes, ofertas: CuerpoOfertas, servicios: CuerpoServicios, equipo: CuerpoEquipo };

