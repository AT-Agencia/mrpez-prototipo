// @ts-check
/**
 * `#/ajustes/catalogo` (PV-20): los productos de la tienda con su categoría. Aquí se marca qué es un kit
 * y de qué tipo, y cuántos días dura cada consumible. Edición en línea y en lote; filtros en el hash
 * (`?q=`, `?categoria=`, `?tipo=kits|consumibles|sin-duracion`, `?pagina=`).
 */
import { html } from '../../app/html.js';
import { useState, useEffect } from 'preact/hooks';
import { usarConsulta, api } from '../../app/api.js';
import { navegar, construir } from '../../app/enrutador.js';
import { formatoNumero, formatoPesos, pluralizar } from '../../nucleo/formato.js';
import {
  Boton, Campo, Selector, Segmentado, Chip, Tabla, Filtros, Dialogo, Aviso, Vacio, ErrorCarga, Esqueleto, notificar,
} from '../../ui/index.js';
import { MarcoAjustes, puedo } from './comun.js';

const POR_PAGINA = 50;
const KIT = [
  { valor: 'no', etiqueta: 'No es kit' },
  { valor: 'acuario', etiqueta: 'Kit de acuario' },
  { valor: 'pecera', etiqueta: 'Kit de pecera' },
  { valor: 'bettera', etiqueta: 'Kit de bettera' },
];
const TIPOS = [
  { valor: 'todos', etiqueta: 'Todos' },
  { valor: 'kits', etiqueta: 'Kits' },
  { valor: 'consumibles', etiqueta: 'Consumibles' },
  { valor: 'sin-duracion', etiqueta: 'Sin duración' },
];

/** @param {Record<string,string>} c */
function filtroDe(c) {
  return {
    ...(c.q ? { texto: c.q } : {}),
    ...(c.categoria ? { categoriaId: c.categoria } : {}),
    ...(c.tipo === 'kits' ? { esKit: true } : c.tipo === 'consumibles' ? { consumible: true } : c.tipo === 'sin-duracion' ? { sinDuracion: true } : {}),
  };
}

/** Duración en línea: se guarda al salir del campo o con Intro. @param {{producto:any, alGuardar:(dias:number|null)=>Promise<boolean>, deshabilitado:boolean}} p */
function CampoDuracion({ producto, alGuardar, deshabilitado }) {
  const [valor, setValor] = useState(producto.duracionConsumoDias);
  const [error, setError] = useState('');
  useEffect(() => { setValor(producto.duracionConsumoDias); setError(''); }, [producto.duracionConsumoDias, producto.version]);
  const confirmarValor = async () => {
    if ((valor ?? null) === (producto.duracionConsumoDias ?? null)) return;
    if (valor !== null && (!Number.isInteger(valor) || valor < 1 || valor > 365)) { setError('Entre 1 y 365'); return; }
    setError('');
    if (!(await alGuardar(valor))) setValor(producto.duracionConsumoDias);
  };
  return html`<${Campo} etiqueta=${`Días de reposición de ${producto.nombre}`} etiquetaOculta tipo="numero" valor=${valor ?? ''} sufijo="días"
    marcador="Sin dato" min="1" max="365" deshabilitado=${deshabilitado} error=${error || undefined} clase="aju-duracion"
    alCambiar=${(v) => { setValor(v === null || Number.isNaN(v) ? null : v); setError(''); }}
    onBlur=${confirmarValor} onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} />`;
}

/** @param {{consulta?: Record<string, string>}} props */
export default function Catalogo({ consulta = {} }) {
  const [texto, setTexto] = useState(consulta.q || '');
  const [seleccion, setSeleccion] = useState(/** @type {string[]} */ ([]));
  const [lote, setLote] = useState(/** @type {null|'duracion'|'kit'} */ (null));
  const [loteValor, setLoteValor] = useState(/** @type {any} */ (30));
  const [aplicando, setAplicando] = useState(false);
  const [orden, setOrden] = useState({ clave: 'nombre', sentido: /** @type {'asc'|'desc'} */ ('asc') });
  const editable = puedo('ajustes.editar');
  const pagina = Math.max(1, Number(consulta.pagina) || 1);
  const filtro = filtroDe(consulta);
  const productos = usarConsulta('catalogo.productos', { filtro, orden, pagina, porPagina: POR_PAGINA });
  const categorias = usarConsulta('catalogo.categorias', {});
  const cats = categorias.datos.value || [];
  const catPorId = new Map(cats.map((c) => [c.id, c]));

  /** @param {Record<string, any>} cambios */
  const ir = (cambios) => {
    const c = { ...consulta, ...cambios };
    if (!('pagina' in cambios)) delete c.pagina;
    navegar(construir('/ajustes/catalogo', {}, Object.fromEntries(Object.entries(c).filter(([, v]) => v !== '' && v != null && v !== 'todos'))), { reemplazar: true });
  };
  // Búsqueda con espera corta para no pedir en cada tecla.
  useEffect(() => {
    if ((consulta.q || '') === texto) return undefined;
    const t = setTimeout(() => ir({ q: texto }), 250);
    return () => clearTimeout(t);
  }, [texto]);

  const recargar = () => { productos.recargar(); categorias.recargar(); };
  /** @param {any} p @param {any} parche */
  const guardar = async (p, parche, silencioso = false) => {
    const r = await api.catalogo.guardarProducto({ producto: { id: p.id, ...parche }, version: p.version });
    if (!r.ok) { if (!silencioso) notificar({ tono: 'error', texto: r.error.mensaje }); return r; }
    if (!silencioso) {
      recargar();
      const que = 'duracionConsumoDias' in parche
        ? (parche.duracionConsumoDias ? `${p.nombre}: reposición cada ${pluralizar(parche.duracionConsumoDias, 'día')}` : `${p.nombre}: sin duración de reposición`)
        : `${p.nombre}: ${parche.esKit ? KIT.find((k) => k.valor === parche.familiaKit)?.etiqueta.toLowerCase() : 'ya no es kit'}`;
      notificar({ tono: 'exito', texto: `${que}. Rige para las compras desde ahora.` });
    }
    return r;
  };

  const aplicarLote = async () => {
    setAplicando(true);
    const lista = (productos.datos.value?.elementos || []).filter((p) => seleccion.includes(p.id));
    let hechos = 0; let omitidos = 0;
    for (const p of lista) {
      const consumible = catPorId.get(p.categoriaId)?.consumible;
      if (lote === 'duracion' && !consumible) { omitidos++; continue; }
      const parche = lote === 'duracion' ? { duracionConsumoDias: loteValor } : loteValor === 'no' ? { esKit: false } : { esKit: true, familiaKit: loteValor };
      const r = await guardar(p, parche, true);
      if (r.ok) hechos++; else omitidos++;
    }
    setAplicando(false);
    setLote(null);
    setSeleccion([]);
    recargar();
    notificar({ tono: hechos ? 'exito' : 'error', texto: `${pluralizar(hechos, 'producto actualizado', 'productos actualizados')}${omitidos ? `; ${pluralizar(omitidos, 'omitido', 'omitidos')} porque no ${omitidos === 1 ? 'es consumible' : 'son consumibles'}` : ''}.` });
  };

  const columnas = [
    {
      clave: 'nombre', titulo: 'Producto', ordenable: true, principal: true,
      render: (p) => html`<span class="aju-producto"><span class="aju-producto__nombre">${p.nombre}</span><span class="aju-producto__codigo">${p.codigoOrigen}</span></span>`,
    },
    { clave: 'categoria', titulo: 'Categoría', ordenable: true, render: (p) => catPorId.get(p.categoriaId)?.nombre ?? '—' },
    { clave: 'precio', titulo: 'Precio', alinear: 'der', ordenable: true, render: (p) => formatoPesos(p.precio) },
    {
      clave: 'kit', titulo: 'Kit', ancho: 190,
      render: (p) => html`<div class="aju-celda-kit">
        <${Selector} etiqueta=${`Tipo de kit de ${p.nombre}`} etiquetaOculta opciones=${KIT} valor=${p.esKit ? p.familiaKit : 'no'} deshabilitado=${!editable}
          alCambiar=${(v) => guardar(p, v === 'no' ? { esKit: false } : { esKit: true, familiaKit: v })} />
        ${p.esKit && p.incluyeMantenimiento && html`<${Chip} tono="info" icono="wrench">Mantenimiento incluido</${Chip}>`}
      </div>`,
    },
    {
      clave: 'duracionConsumoDias', titulo: 'Reposición', ordenable: true, ancho: 160,
      render: (p) => (catPorId.get(p.categoriaId)?.consumible
        ? html`<${CampoDuracion} producto=${p} deshabilitado=${!editable} alGuardar=${async (d) => (await guardar(p, { duracionConsumoDias: d })).ok} />`
        : html`<span class="aju-no-aplica">No es consumible</span>`),
    },
  ];

  const aplicados = [
    consulta.q && { clave: 'q', etiqueta: `«${consulta.q}»` },
    consulta.categoria && { clave: 'categoria', etiqueta: catPorId.get(consulta.categoria)?.nombre ?? 'Categoría' },
    consulta.tipo && consulta.tipo !== 'todos' && { clave: 'tipo', etiqueta: TIPOS.find((t) => t.valor === consulta.tipo)?.etiqueta ?? '' },
  ].filter(Boolean);
  const sinDuracion = cats.reduce((n, c) => n + (c.sinDuracion || 0), 0);
  const consumibles = cats.filter((c) => c.consumible).reduce((n, c) => n + c.productos, 0);
  const totalProductos = cats.reduce((n, c) => n + c.productos, 0);
  const datos = productos.datos.value;

  return html`<${MarcoAjustes} activa="catalogo" titulo="Catálogo de productos" ancho="amplio"
    descripcion="Marca qué productos son kits (inician el acompañamiento y, en acuarios, el mantenimiento incluido) y cuánto dura cada consumible para avisar a tiempo la reposición.">
    ${cats.length > 0 && html`<div class="aju-cifras" aria-label="Resumen del catálogo">
      <div class="aju-cifra"><span class="aju-cifra__valor">${formatoNumero(totalProductos)}</span><span class="aju-cifra__etiqueta">productos en ${pluralizar(cats.length, 'categoría')}</span></div>
      <div class="aju-cifra"><span class="aju-cifra__valor">${formatoNumero(cats.find((c) => c.nombre.startsWith('Kits'))?.productos ?? 0)}</span><span class="aju-cifra__etiqueta">kits</span></div>
      <div class="aju-cifra"><span class="aju-cifra__valor">${formatoNumero(consumibles - sinDuracion)} de ${formatoNumero(consumibles)}</span><span class="aju-cifra__etiqueta">consumibles con duración</span></div>
    </div>`}
    ${sinDuracion > 0 && consulta.tipo !== 'sin-duracion' && html`<${Aviso} tono="aviso" titulo=${`${pluralizar(sinDuracion, 'consumible')} sin duración de reposición`}
      accion=${{ etiqueta: 'Ver cuáles', alPulsar: () => ir({ tipo: 'sin-duracion' }) }}>
      Sin este dato no se calcula cuándo le toca comprar al cliente; se usa el ciclo de la categoría.
    </${Aviso}>`}

    <${Filtros} aplicados=${aplicados} alQuitar=${(k) => { if (k === 'q') setTexto(''); ir({ [k]: '' }); }} alLimpiar=${() => { setTexto(''); navegar('/ajustes/catalogo', { reemplazar: true }); }}>
      <${Campo} etiqueta="Buscar producto" tipo="buscar" valor=${texto} alCambiar=${setTexto} marcador="Nombre o código" clase="aju-filtro-buscar" />
      <${Selector} etiqueta="Categoría" valor=${consulta.categoria || ''} alCambiar=${(v) => ir({ categoria: v })} buscable
        opciones=${[{ valor: '', etiqueta: 'Todas las categorías' }, ...cats.map((c) => ({ valor: c.id, etiqueta: c.nombre, descripcion: pluralizar(c.productos, 'producto') }))]} />
      <div class="aju-filtro-tipo"><p class="aju-formulario__etiqueta">Mostrar</p>
        <${Segmentado} etiqueta="Tipo de producto" tamano="sm" opciones=${TIPOS} valor=${consulta.tipo || 'todos'} alCambiar=${(v) => ir({ tipo: v })} />
      </div>
    </${Filtros}>

    ${productos.estado.value === 'error'
      ? html`<${ErrorCarga} mensaje=${productos.error.value?.mensaje} alReintentar=${() => productos.recargar()} />`
      : !datos
        ? (productos.lento.value ? html`<${Esqueleto} forma="tabla" filas=${8} />` : html`<div class="ui-espera" aria-busy="true"></div>`)
        : html`<${Tabla} etiqueta="Productos del catálogo" columnas=${columnas} filas=${datos.elementos} claveFila=${(p) => p.id}
            orden=${orden} alOrdenar=${(o) => { setOrden(o); ir({ pagina: '' }); }}
            seleccionables=${editable} seleccion=${seleccion} alSeleccionar=${setSeleccion}
            accionesLote=${html`
              <${Boton} tamano="sm" icono="timer" alPulsar=${() => { setLoteValor(30); setLote('duracion'); }}>Poner duración</${Boton}>
              <${Boton} tamano="sm" icono="package" alPulsar=${() => { setLoteValor('acuario'); setLote('kit'); }}>Marcar tipo de kit</${Boton}>`}
            pagina=${{ pagina: datos.pagina, porPagina: datos.porPagina, total: datos.total, alCambiar: (n) => { setSeleccion([]); ir({ pagina: n > 1 ? String(n) : '' }); } }}
            vacio=${html`<${Vacio} ilustracion="pez-roca" titulo="Ningún producto coincide" texto="Prueba con otro nombre o quita algún filtro."
              accion=${{ etiqueta: 'Quitar filtros', alPulsar: () => { setTexto(''); navegar('/ajustes/catalogo', { reemplazar: true }); } }} />`} />`}

    <${Dialogo} abierto=${lote !== null} titulo=${lote === 'duracion' ? `Duración de reposición para ${pluralizar(seleccion.length, 'producto')}` : `Tipo de kit para ${pluralizar(seleccion.length, 'producto')}`}
      descripcion=${lote === 'duracion' ? 'Solo se aplica a los consumibles de la selección. Rige para las compras desde ahora.' : 'Un kit inicia el acompañamiento de compra. Los kits de acuario incluyen un mantenimiento. Rige para las compras desde ahora.'}
      alCerrar=${() => !aplicando && setLote(null)}
      acciones=${[{ etiqueta: 'Cancelar', variante: 'discreto', alPulsar: () => setLote(null) }, { etiqueta: aplicando ? 'Aplicando…' : 'Aplicar', variante: 'principal', alPulsar: aplicarLote }]}>
      ${lote === 'duracion'
        ? html`<${Campo} etiqueta="Días que dura" tipo="numero" valor=${loteValor} sufijo="días" min="1" max="365" alCambiar=${setLoteValor}
            error=${!Number.isInteger(loteValor) || loteValor < 1 || loteValor > 365 ? 'Entre 1 y 365 días' : undefined} />`
        : html`<${Selector} etiqueta="Tipo de kit" opciones=${KIT} valor=${loteValor} alCambiar=${setLoteValor} />`}
    </${Dialogo}>
  </${MarcoAjustes}>`;
}
