// @ts-check
/**
 * Piezas compartidas de Resultados (PV-18): periodo en la consulta del hash, cabecera con selector de
 * periodo y pestañas de los tableros, tarjeta de indicador con su «¿cómo se calcula?», bloque de
 * gráfico con descarga en CSV y el panel con la lista que explica cada cifra.
 *
 * Ninguna cifra se calcula aquí: todo llega de `resultados.*` (servidor), que usa el núcleo.
 */
import { html } from '../../app/html.js';
import { useState, useEffect } from 'preact/hooks';
import { api, usarConsulta, instante } from '../../app/api.js';
import { navegar, construir, ubicacion } from '../../app/enrutador.js';
import { sesion } from '../../app/acceso.js';
import { puede } from '../../nucleo/permisos.js';
import { diaCivil, sumarDias } from '../../nucleo/tiempo.js';
import { formatoFecha, formatoHora } from '../../nucleo/formato.js';
import {
  Boton, Campo, Selector, Segmentado, Pestanas, Indicador, Tabla, Panel, Dialogo, Chip, Icono, Vacio, ErrorCarga, notificar,
} from '../../ui/index.js';
import { formatoValor } from '../../ui/util.js';

export const permite = (/** @type {string} */ accion) => puede(sesion.value ?? null, accion);
const hoy = () => diaCivil(instante.value || new Date().toISOString());

// ─────────────────────────────────────────────────────────────────────────────
// Periodo
// ─────────────────────────────────────────────────────────────────────────────

export const OPCIONES_PERIODO = [
  { valor: 'mes', etiqueta: 'Este mes' },
  { valor: 'mes-pasado', etiqueta: 'Mes pasado' },
  { valor: '30d', etiqueta: 'Últimos 30 días' },
  { valor: '90d', etiqueta: 'Últimos 90 días' },
  { valor: '12m', etiqueta: 'Últimos 12 meses' },
  { valor: 'personalizado', etiqueta: 'Personalizado…' },
];
const COMPARACIONES = [{ valor: 'anterior', etiqueta: 'Periodo anterior' }, { valor: 'anio-anterior', etiqueta: 'Año anterior' }];
const CLAVE_LOCAL = 'mrpez.resultados.periodo';

/** Último periodo usado (preferencia de la interfaz, no dato del negocio). */
function recordado() {
  try { return JSON.parse(globalThis.localStorage?.getItem(CLAVE_LOCAL) || 'null'); } catch { return null; }
}

/**
 * Periodo elegido según la consulta del hash (o el último usado).
 * @param {Record<string, string>} q
 * @returns {{periodo: any, comparacion: string, consulta: Record<string, string>}}
 */
export function periodoDe(q) {
  const r = recordado() || {};
  const id = q.periodo || r.periodo || 'mes';
  const comparacion = q.comparar || r.comparar || 'anterior';
  if (id === 'personalizado') {
    const desde = q.desde || r.desde; const hasta = q.hasta || r.hasta;
    if (desde && hasta) return { periodo: { desde, hasta }, comparacion, consulta: { periodo: 'personalizado', desde, hasta, ...(comparacion !== 'anterior' ? { comparar: comparacion } : {}) } };
  }
  const valido = OPCIONES_PERIODO.some((o) => o.valor === id && id !== 'personalizado') ? id : 'mes';
  return { periodo: valido, comparacion, consulta: { periodo: valido, ...(comparacion !== 'anterior' ? { comparar: comparacion } : {}) } };
}

/** Lleva la consulta de periodo a un enlace. @param {string} camino @param {Record<string, string>} qPeriodo @param {Record<string, any>} [extra] */
export const conPeriodo = (camino, qPeriodo, extra = {}) => {
  const [base, query] = camino.split('?');
  const propios = Object.fromEntries(new URLSearchParams(query || ''));
  return construir(base, {}, { ...propios, ...qPeriodo, ...extra });
};

/**
 * Selector de periodo y comparación. Cambia la consulta del hash (filtro compartible) y lo recuerda.
 * @param {{q: Record<string, string>, camino: string}} p
 */
export function SelectorPeriodo({ q, camino }) {
  const actual = periodoDe(q);
  const id = typeof actual.periodo === 'string' ? actual.periodo : 'personalizado';
  const [editando, setEditando] = useState(false);
  const [desde, setDesde] = useState(typeof actual.periodo === 'object' ? actual.periodo.desde : sumarDias(hoy(), -29));
  const [hasta, setHasta] = useState(typeof actual.periodo === 'object' ? actual.periodo.hasta : hoy());
  const ir = (/** @type {Record<string, string|null>} */ cambios) => {
    const siguiente = { ...q, ...cambios };
    for (const k of Object.keys(siguiente)) if (siguiente[k] == null || siguiente[k] === '') delete siguiente[k];
    if (siguiente.comparar === 'anterior') delete siguiente.comparar;
    try { globalThis.localStorage?.setItem(CLAVE_LOCAL, JSON.stringify({ periodo: siguiente.periodo, comparar: siguiente.comparar, desde: siguiente.desde, hasta: siguiente.hasta })); } catch { /* sin almacenamiento */ }
    delete siguiente.lista; delete siguiente.pagina;
    navegar(construir(camino, {}, siguiente), { reemplazar: true });
  };
  const elegir = (/** @type {string} */ v) => {
    if (v === 'personalizado') { setEditando(true); return; }
    setEditando(false);
    ir({ periodo: v, desde: null, hasta: null });
  };
  const aplicar = () => {
    if (!desde || !hasta || desde > hasta) { notificar({ tono: 'error', texto: 'La fecha de inicio debe ser anterior a la de fin.' }); return; }
    setEditando(false);
    ir({ periodo: 'personalizado', desde, hasta: hasta > hoy() ? hoy() : hasta });
  };
  return html`<div class="res-periodo">
    <div class="res-periodo__fila">
      <div class="res-periodo__selector"><${Selector} etiqueta="Periodo" etiquetaOculta opciones=${OPCIONES_PERIODO} valor=${editando ? 'personalizado' : id} alCambiar=${elegir} /></div>
      <${Segmentado} etiqueta="Comparar con" tamano="sm" opciones=${COMPARACIONES} valor=${actual.comparacion} alCambiar=${(/** @type {string} */ v) => ir({ comparar: v })} />
    </div>
    ${editando && html`<div class="res-periodo__fechas" role="group" aria-label="Periodo personalizado">
      <${Campo} etiqueta="Desde" tipo="fecha" valor=${desde} alCambiar=${setDesde} max=${hoy()} />
      <${Campo} etiqueta="Hasta" tipo="fecha" valor=${hasta} alCambiar=${setHasta} max=${hoy()} />
      <div class="res-periodo__aplicar">
        <${Boton} variante="principal" tamano="sm" alPulsar=${aplicar}>Aplicar</${Boton}>
        <${Boton} variante="discreto" tamano="sm" alPulsar=${() => setEditando(false)}>Cancelar</${Boton}>
      </div>
    </div>`}
  </div>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Cabecera y pestañas
// ─────────────────────────────────────────────────────────────────────────────

/** Tableros, cada uno con su ruta. Solo se muestran las pestañas que el rol puede abrir. */
export const TABLEROS = [
  { id: 'resumen', etiqueta: 'Resumen', camino: '/resultados', permiso: 'resultados.resumen' },
  { id: 'clientes', etiqueta: 'Clientes', camino: '/resultados/clientes', permiso: 'resultados.clientes' },
  { id: 'seguimientos', etiqueta: 'Seguimientos', camino: '/resultados/seguimientos', permiso: 'resultados.postventa' },
  { id: 'mensajes', etiqueta: 'Mensajes', camino: '/resultados/mensajes', permiso: 'resultados.postventa' },
  { id: 'ofertas', etiqueta: 'Ofertas y bonos', camino: '/resultados/ofertas', permiso: 'resultados.postventa' },
  { id: 'servicios', etiqueta: 'Servicios', camino: '/resultados/servicios', permiso: 'resultados.servicios' },
  { id: 'equipo', etiqueta: 'Equipo', camino: '/resultados/equipo', permiso: 'resultados.resumen' },
];

/**
 * Cabecera común: título (único h1), qué periodo se mira, frescura de los datos, selector y pestañas.
 * @param {{titulo: string, activa: string, q: Record<string, string>, camino: string, periodo?: any, comparacion?: any, corte?: any, acciones?: any}} p
 */
export function Cabecera({ titulo, activa, q, camino, periodo, comparacion, corte, acciones }) {
  const { consulta } = periodoDe(q);
  const pestanas = TABLEROS.filter((t) => permite(t.permiso)).map((t) => ({ id: t.id, etiqueta: t.etiqueta, enlace: conPeriodo(t.camino, consulta) }));
  return html`<header class="res-cabecera">
    <div class="res-cabecera__fila">
      <div class="res-cabecera__textos">
        <h1 class="res-cabecera__titulo">${titulo}</h1>
        <p class="res-cabecera__meta">
          ${periodo ? html`<span><strong>${periodo.texto}</strong>${comparacion ? html` frente a ${comparacion.texto}` : ''}</span>` : html`<span class="res-cabecera__meta-esq"></span>`}
          ${corte && html`<span class="res-cabecera__corte"><${Icono} nombre="clock" tamano=${16} />${corte.texto}</span>`}
        </p>
      </div>
      <div class="res-cabecera__acciones">
        <${SelectorPeriodo} q=${q} camino=${camino} />
        ${acciones}
      </div>
    </div>
    ${pestanas.length > 1 && html`<nav class="res-pestanas" aria-label="Tableros de resultados"><${Pestanas} etiqueta="Tableros de resultados" activa=${activa} pestanas=${pestanas} /></nav>`}
  </header>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Indicadores
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Tarjeta de indicador: cifra con conteo y variación (kit), detalle y «¿cómo se calcula?».
 * @param {{ind: any, qPeriodo: Record<string, string>, compacta?: boolean}} p
 */
export function TarjetaIndicador({ ind, qPeriodo, compacta }) {
  const [abierto, setAbierto] = useState(false);
  const enlace = ind.enlace ? (ind.enlace.startsWith('/resultados') ? conPeriodo(ind.enlace, ind.enlace.includes('periodo=') ? {} : qPeriodo) : ind.enlace) : undefined;
  const valor = ind.valor == null ? null : ind.unidad === 'min' ? Math.round(ind.valor) : ind.valor;
  return html`<div class=${'res-ind' + (compacta ? ' res-ind--compacta' : '')} data-indicador=${ind.id}>
    <${Indicador} etiqueta=${ind.unidad === 'min' ? `${ind.etiqueta} (min)` : ind.etiqueta} valor=${valor} formato=${ind.formato} favorable=${ind.favorable ?? 'subir'}
      variacion=${ind.variacion ? { relativa: ind.variacion.relativa, texto: ind.variacion.texto } : undefined}
      serie=${ind.serie} enlace=${enlace} tono=${ind.tono === 'aviso' ? 'aviso' : 'normal'} sinDatos=${ind.sinDatos} />
    <div class="res-ind__pie">
      ${ind.detalle && html`<span class="res-ind__detalle">${ind.detalle}</span>`}
      ${ind.explicacion && html`<button type="button" class="res-ind__como" onClick=${() => setAbierto(true)} aria-haspopup="dialog">
        <${Icono} nombre="circle-help" tamano=${16} />¿Cómo se calcula?</button>`}
    </div>
    ${ind.explicacion && html`<${Dialogo} abierto=${abierto} titulo=${ind.etiqueta} alCerrar=${() => setAbierto(false)}
      acciones=${[
        ...(enlace ? [{ etiqueta: 'Ver la lista', variante: 'secundario', alPulsar: () => { setAbierto(false); navegar(enlace); } }] : []),
        { etiqueta: 'Entendido', variante: 'principal', alPulsar: () => setAbierto(false) },
      ]}>
      <p class="res-explicacion">${ind.explicacion}</p>
    </${Dialogo}>`}
  </div>`;
}

/** Rejilla de indicadores con esqueleto. @param {{indicadores?: any[], qPeriodo: Record<string,string>, cargando?: boolean, columnas?: number}} p */
export function Indicadores({ indicadores, qPeriodo, cargando, columnas = 4 }) {
  if (cargando || !indicadores) {
    return html`<div class=${`res-indicadores res-indicadores--${columnas}`} aria-busy="true">
      ${Array.from({ length: columnas === 5 ? 5 : columnas * 2 > 8 ? 8 : columnas }, (_, i) => html`<div class="res-ind" key=${i}><${Indicador} etiqueta="" valor=${0} formato="numero" cargando /></div>`)}
    </div>`;
  }
  return html`<div class=${`res-indicadores res-indicadores--${columnas}`}>
    ${indicadores.map((ind) => html`<${TarjetaIndicador} key=${ind.id} ind=${ind} qPeriodo=${qPeriodo} />`)}
  </div>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Bloque de gráfico con descarga en CSV
// ─────────────────────────────────────────────────────────────────────────────

/** Descarga un texto como archivo, sin salir del navegador. @param {string} nombre @param {string} contenido */
export function descargar(nombre, contenido) {
  const blob = new Blob([contenido], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = nombre; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Exporta por la API (queda en el registro de actividad) y descarga. @param {any} entrada */
export async function exportar(entrada) {
  const r = await api.resultados.exportar({ ...entrada, formato: 'csv' });
  if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return false; }
  descargar(r.datos.nombreArchivo, r.datos.contenido);
  notificar({ tono: 'exito', texto: `Descargaste ${r.datos.nombreArchivo}.` });
  return true;
}

/**
 * Envoltorio de un gráfico del kit con «Descargar CSV» de la tabla equivalente.
 * @param {{tabla: {titulo: string, columnas: string[], filas: any[][]}, children: any, clase?: string, nota?: any}} p
 */
export function BloqueGrafico({ tabla, children, clase, nota }) {
  const [ocupado, setOcupado] = useState(false);
  const bajar = async () => { setOcupado(true); try { await exportar({ recurso: 'tabla', filtro: tabla }); } finally { setOcupado(false); } };
  return html`<section class=${'res-bloque' + (clase ? ` ${clase}` : '')}>
    ${children}
    <footer class="res-bloque__pie">
      ${nota ? html`<p class="res-nota">${nota}</p>` : html`<span></span>`}
      <${Boton} variante="discreto" tamano="sm" icono="download" cargando=${ocupado} alPulsar=${bajar} deshabilitado=${!tabla.filas.length}>Descargar CSV</${Boton}>
    </footer>
  </section>`;
}

/** Valor con el formato de la columna. @param {any} v @param {string} [formato] */
export function celda(v, formato) {
  if (v == null || v === '') return '—';
  if (formato === 'fecha') return String(v).length > 10 ? `${formatoFecha(v)}, ${formatoHora(v)}` : formatoFecha(v);
  if (formato === 'pesos' || formato === 'numero' || formato === 'porcentaje') return formatoValor(v, formato);
  return String(v);
}

// ─────────────────────────────────────────────────────────────────────────────
// Panel con la lista de una cifra
// ─────────────────────────────────────────────────────────────────────────────

const CLAVES_LISTA = ['lista', 'dias', 'origen', 'canal', 'categoria', 'estado', 'conKit', 'mes', 'k', 'pagina', 'ldesde', 'lhasta'];

/**
 * Panel lateral con la lista que explica una cifra. Se abre con `?lista=` en el hash (compartible).
 * @param {{q: Record<string, string>, camino: string}} p
 */
export function PanelLista({ q, camino }) {
  if (!q.lista) return html`<${Panel} abierto=${false} titulo="Lista" alCerrar=${() => {}} />`;
  return html`<${ListaAbierta} q=${q} camino=${camino} />`;
}

/** @param {{q: Record<string, string>, camino: string}} p */
function ListaAbierta({ q, camino }) {
  const abierto = true;
  const pagina = Math.max(1, Number(q.pagina) || 1);
  const entrada = abierto ? {
    indicador: q.lista, periodo: q.periodo === 'personalizado' ? 'personalizado' : q.periodo,
    filtro: { desde: q.ldesde || (q.periodo === 'personalizado' ? q.desde : undefined), hasta: q.lhasta || (q.periodo === 'personalizado' ? q.hasta : undefined), dias: q.dias, origen: q.origen, canal: q.canal, categoria: q.categoria, estado: q.estado, conKit: q.conKit, mes: q.mes, k: q.k },
    desde: q.desde, hasta: q.hasta, pagina, porPagina: 25,
  } : { indicador: null };
  const consulta = usarConsulta('resultados.lista', entrada);
  const [ocupado, setOcupado] = useState(false);
  const cerrar = () => {
    const resto = { ...q };
    for (const k of CLAVES_LISTA) delete resto[k];
    if (resto.periodo === undefined) { delete resto.desde; delete resto.hasta; }
    navegar(construir(camino, {}, resto), { reemplazar: true });
  };
  const ir = (/** @type {number} */ n) => navegar(construir(camino, {}, { ...q, pagina: n > 1 ? n : null }), { reemplazar: true });
  const d = abierto ? consulta.datos.value : null;
  const bajar = async () => {
    setOcupado(true);
    try { await exportar({ recurso: 'lista', filtro: { ...entrada, ...entrada.filtro, pagina: undefined } }); } finally { setOcupado(false); }
  };
  let cuerpo = null;
  if (abierto && consulta.estado.value === 'error') {
    cuerpo = consulta.error.value?.codigo === 'SIN_PERMISO'
      ? html`<${Vacio} ilustracion="pez-roca" titulo="Tu rol no tiene acceso a esta lista" texto="Si la necesitas, pídele acceso a Administración." />`
      : html`<${ErrorCarga} mensaje=${consulta.error.value?.mensaje} alReintentar=${() => consulta.recargar()} />`;
  } else if (abierto) {
    const columnas = (d?.columnas ?? []).map((/** @type {any} */ c) => ({
      clave: c.clave, titulo: c.titulo, alinear: c.alinear ?? (['pesos', 'numero', 'porcentaje'].includes(c.formato) ? 'der' : 'izq'),
      render: (/** @type {any} */ f) => (c.clave === 'cliente' && f.enlace ? html`<a class="res-enlace" href=${'#' + f.enlace} onClick=${(/** @type {Event} */ e) => e.stopPropagation()}>${f.cliente}</a>` : celda(f[c.clave], c.formato)),
    }));
    cuerpo = html`<div class="res-lista">
      ${d && html`<div class="res-lista__filtros" aria-label="Filtro aplicado">${d.filtros.map((/** @type {string} */ t) => html`<${Chip} tono="info" icono="filter">${t}</${Chip}>`)}</div>`}
      ${d?.resumen && html`<p class="res-lista__resumen"><strong>${d.total}</strong> ${d.total === 1 ? 'fila' : 'filas'} · ${d.resumen}</p>`}
      ${d && !d.resumen && html`<p class="res-lista__resumen"><strong>${d.total}</strong> ${d.total === 1 ? 'fila' : 'filas'} con este filtro.</p>`}
      ${d?.nota && html`<p class="res-nota">${d.nota}</p>`}
      <${Tabla} etiqueta=${d?.titulo ?? 'Lista'} columnas=${columnas} filas=${d?.elementos ?? []} claveFila=${(/** @type {any} */ f) => f.id}
        cargando=${consulta.estado.value === 'cargando' && !d}
        alPulsarFila=${(/** @type {any} */ f) => f.enlace && navegar(f.enlace)}
        vacio=${html`<${Vacio} compacto ilustracion="burbujas" titulo="No hay filas con este filtro" texto="Prueba con un periodo más largo." />`}
        pagina=${d && d.total > d.porPagina ? { pagina: d.pagina, porPagina: d.porPagina, total: d.total, alCambiar: ir } : undefined} />
    </div>`;
  }
  return html`<${Panel} abierto=${abierto} titulo=${d?.titulo ?? 'Lista'} alCerrar=${cerrar} ancho=${720}
    pie=${abierto && html`<div class="res-lista__pie">
      <${Boton} variante="secundario" icono="download" cargando=${ocupado} deshabilitado=${!d?.total} alPulsar=${bajar}>Descargar CSV</${Boton}>
      <${Boton} variante="discreto" alPulsar=${cerrar}>Cerrar</${Boton}>
    </div>`}>
    ${cuerpo}
  </${Panel}>`;
}

/** Error de una consulta con «sin permiso». @param {{consulta: any}} p */
export function ErrorConsulta({ consulta }) {
  const e = consulta.error.value;
  if (e?.codigo === 'SIN_PERMISO') return html`<${Vacio} ilustracion="pez-roca" titulo="Tu rol no tiene acceso a este tablero" texto="Si lo necesitas, pídele acceso a Administración." />`;
  return html`<${ErrorCarga} mensaje=${e?.mensaje} alReintentar=${() => consulta.recargar()} />`;
}

/** Notas de honestidad del tablero. @param {{notas?: string[]}} p */
export function Notas({ notas }) {
  if (!notas?.length) return null;
  return html`<ul class="res-notas" aria-label="Cómo leer este tablero">${notas.map((n) => html`<li><${Icono} nombre="info" tamano=${16} /><span>${n}</span></li>`)}</ul>`;
}

/** Ubicación actual (para construir enlaces de vuelta). */
export const caminoActual = () => ubicacion.value.camino || '/resultados';

/** Mantiene el efecto de un valor en el tiempo (ayuda para animaciones de entrada sobrias). */
export function usarMontado() {
  const [m, setM] = useState(false);
  useEffect(() => { const id = requestAnimationFrame(() => setM(true)); return () => cancelAnimationFrame(id); }, []);
  return m;
}
