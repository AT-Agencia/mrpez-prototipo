// @ts-check
/**
 * `#/clientes/revisar` (PV-10): cola única «Revisión de datos». Ventas por asociar, coincidencias
 * dudosas, posibles duplicados y datos por corregir, con comparación lado a lado y las acciones
 * vincular, separar, fusionar (solo Administración) y descartar.
 *
 * Consulta del hash: grupo (ventas|coincidencias|duplicados|datos|resueltos), caso, cliente.
 */
import { html } from '../../app/html.js';
import { useState, useEffect } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { navegar, construir } from '../../app/enrutador.js';
import { usarEstilos } from '../../app/estilos.js';
import { formatoPesos, formatoFecha, formatoTelefono, formatoRelativo, pluralizar } from '../../nucleo/formato.js';
import { instante } from '../../app/api.js';
import {
  Boton, Campo, Selector, Pestanas, Chip, Aviso, Vacio, ErrorCarga, Esqueleto, Icono, Segmentado, notificar, confirmar,
} from '../../ui/index.js';
import { usarMovil, hrefDe, claseSi } from '../../ui/util.js';
import { Cabecera, NOMBRES_ETAPA, TEXTO_NIVEL, MESES, permite } from './comun.js';

const GRUPOS = {
  ventas: { etiqueta: 'Ventas por asociar', tipos: ['identidad-dudosa', 'venta-antigua'] },
  coincidencias: { etiqueta: 'Coincidencias dudosas', tipos: ['conversacion-sin-cliente', 'cumpleanos-sin-vincular'] },
  duplicados: { etiqueta: 'Posibles duplicados', tipos: ['duplicado'] },
  datos: { etiqueta: 'Datos por corregir', tipos: ['telefono-invalido', 'direccion-por-verificar', 'nota-credito-sin-factura', 'estructura-cambiada'] },
};
const ICONO_TIPO = {
  'identidad-dudosa': 'receipt', 'venta-antigua': 'receipt', 'conversacion-sin-cliente': 'message-square', 'cumpleanos-sin-vincular': 'cake',
  duplicado: 'copy', 'telefono-invalido': 'phone-missed', 'direccion-por-verificar': 'map-pin', 'nota-credito-sin-factura': 'file-x', 'estructura-cambiada': 'file-x',
};
const RESOLUCION = {
  vincular: 'Vinculado', 'crear-cliente': 'Cliente nuevo', 'venta-mostrador': 'Venta de mostrador', fusionar: 'Fichas fusionadas',
  separar: 'Personas distintas', corregir: 'Corregido', descartar: 'Descartado',
};

/** Título legible de un caso. @param {any} c */
function tituloDe(c) {
  const ref = c.referenciaDetalle || {};
  const nombre = ref.ficha?.nombre;
  switch (c.tipo) {
    case 'identidad-dudosa': return `¿De quién es la venta ${ref.documento ?? ''}?`;
    case 'venta-antigua': return `Venta anterior sin cliente ${ref.documento ?? ''}`;
    case 'duplicado': return `¿${nombre ?? 'Esta ficha'} y ${c.candidatosDetalle?.[0]?.ficha?.nombre ?? 'otra'} son la misma persona?`;
    case 'telefono-invalido': return `Celular sin WhatsApp${nombre ? ` de ${nombre}` : ''}`;
    case 'direccion-por-verificar': return `Dirección por verificar${nombre ? ` de ${nombre}` : ''}`;
    case 'cumpleanos-sin-vincular': return 'Cumpleaños que no coincide con ningún cliente';
    case 'conversacion-sin-cliente': return 'Conversación sin cliente identificado';
    case 'nota-credito-sin-factura': return 'Nota crédito sin su factura';
    default: return 'Dato por revisar';
  }
}

/** ¿El caso toca a este cliente? @param {any} c @param {string} id */
const tocaA = (c, id) => c.referencia?.id === id || c.referenciaDetalle?.ficha?.id === id || (c.candidatos || []).some((x) => x.clienteId === id);

export default function RevisionDatos({ consulta = {} }) {
  usarEstilos(import.meta.url, './clientes.css');
  const movil = usarMovil();
  const grupo = consulta.grupo && (GRUPOS[consulta.grupo] || consulta.grupo === 'resueltos') ? consulta.grupo : 'todos';
  const lista = usarConsulta('revision.listar', { filtro: { estado: grupo === 'resueltos' ? 'todos' : 'abierto' }, porPagina: 200 });
  const ir = (cambios) => {
    const q = { ...consulta, ...cambios };
    navegar(construir('/clientes/revisar', {}, q), { reemplazar: true });
  };
  const datos = lista.datos.value;
  let casos = datos?.elementos || [];
  if (grupo === 'resueltos') casos = casos.filter((c) => c.estado !== 'abierto');
  const abiertos = (datos?.elementos || []).filter((c) => c.estado === 'abierto');
  if (consulta.cliente) casos = casos.filter((c) => tocaA(c, consulta.cliente));
  const visibles = grupo === 'todos' || grupo === 'resueltos' ? casos : casos.filter((c) => GRUPOS[grupo].tipos.includes(c.tipo));
  const seleccionado = visibles.find((c) => c.id === consulta.caso) || (!movil ? visibles[0] : null);
  const cuenta = (g) => abiertos.filter((c) => (!consulta.cliente || tocaA(c, consulta.cliente)) && GRUPOS[g].tipos.includes(c.tipo)).length;

  const pestanas = [
    { id: 'todos', etiqueta: 'Todos', contador: grupo === 'resueltos' ? undefined : abiertos.filter((c) => !consulta.cliente || tocaA(c, consulta.cliente)).length },
    ...Object.entries(GRUPOS).map(([id, g]) => ({ id, etiqueta: g.etiqueta, contador: datos && grupo !== 'resueltos' ? cuenta(id) : undefined })),
    { id: 'resueltos', etiqueta: 'Resueltos' },
  ].map((p) => ({ ...p, enlace: construir('/clientes/revisar', {}, { grupo: p.id === 'todos' ? '' : p.id, cliente: consulta.cliente }) }));

  const cuerpo = () => {
    if (lista.estado.value === 'error') return html`<${ErrorCarga} mensaje=${lista.error.value?.mensaje} alReintentar=${() => lista.recargar()} />`;
    if (!datos) return lista.lento.value ? html`<${Esqueleto} forma="lista" filas=${6} />` : html`<div class="ui-espera" aria-busy="true"></div>`;
    if (!visibles.length) {
      return html`<${Vacio} ilustracion="burbujas" titulo=${grupo === 'resueltos' ? 'Todavía no hay casos resueltos' : 'Todo al día'}
        texto=${grupo === 'resueltos' ? 'Aquí verás lo que el equipo ya revisó.' : 'No hay datos esperando revisión en esta bandeja. Llegan con cada sincronización de ventas y con los mensajes nuevos.'}
        accion=${consulta.cliente ? { etiqueta: 'Ver la cola completa', href: '/clientes/revisar' } : { etiqueta: 'Volver a Clientes', href: '/clientes' }} />`;
    }
    const mostrarLista = !movil || !consulta.caso;
    const mostrarDetalle = !movil || !!consulta.caso;
    return html`<div class="cli-revision">
      ${mostrarLista && html`<ul class="cli-casos" aria-label="Casos">
        ${visibles.map((c) => html`<li key=${c.id}>
          <a class=${claseSi('cli-casos__item', seleccionado?.id === c.id && 'es-activo')} aria-current=${seleccionado?.id === c.id ? 'true' : undefined}
            href=${hrefDe(construir('/clientes/revisar', {}, { ...consulta, caso: c.id }))}>
            <span class="cli-casos__icono"><${Icono} nombre=${ICONO_TIPO[c.tipo] || 'circle-help'} tamano=${20} /></span>
            <span class="cli-casos__textos">
              <span class="cli-casos__titulo">${tituloDe(c)}</span>
              <span class="cli-casos__impacto">${c.impacto}</span>
              <span class="cli-tenue">${c.estado === 'abierto' ? `Llegó ${formatoRelativo(c.creadoEn, instante.value ?? c.creadoEn)}` : `${RESOLUCION[c.resolucion] ?? 'Resuelto'}${c.resueltoPorNombre ? ` por ${c.resueltoPorNombre}` : ''}`}</span>
            </span>
          </a>
        </li>`)}
      </ul>`}
      ${mostrarDetalle && seleccionado && html`<${DetalleCaso} key=${seleccionado.id} caso=${seleccionado} volver=${movil ? () => ir({ caso: '' }) : null}
        alResolver=${() => ir({ caso: '' })} />`}
    </div>`;
  };

  return html`<div class="cli-pagina">
    <${Cabecera} titulo="Revisión de datos"
      antes=${html`<a class="cli-volver" href="#/clientes"><${Icono} nombre="arrow-left" tamano=${16} />Clientes</a>`}
      descripcion="Lo que la conciliación no pudo decidir sola. Compara, decide y sigue: cada decisión queda registrada." />
    ${consulta.cliente && html`<${Aviso} tono="info" accion=${{ etiqueta: 'Ver todos', href: construir('/clientes/revisar', {}, { grupo: consulta.grupo }) }}>
      Mostrando solo los casos de un cliente.
    </${Aviso}>`}
    <${Pestanas} etiqueta="Bandejas de revisión" activa=${grupo} pestanas=${pestanas} />
    ${cuerpo()}
  </div>`;
}

export const meta = { titulo: () => 'Revisión de datos' };

// ─────────────────────────────────────────────────────────────────────────────
// Detalle con comparación lado a lado
// ─────────────────────────────────────────────────────────────────────────────

const FILAS_FICHA = [
  { clave: 'documento', etiqueta: 'Documento', valor: (f) => f.documento },
  { clave: 'telefono', etiqueta: 'Celular', valor: (f) => (f.telefono ? formatoTelefono(f.telefono) : null) },
  { clave: 'barrio', etiqueta: 'Barrio', valor: (f) => f.barrio },
  { clave: 'direccion', etiqueta: 'Dirección', valor: (f) => f.direccion },
  { clave: 'clienteDesde', etiqueta: 'Cliente desde', valor: (f) => (f.clienteDesde ? formatoFecha(f.clienteDesde, 'corta') : null), comparar: false },
  { clave: 'compras', etiqueta: 'Compras', valor: (f) => String(f.compras), comparar: false },
  { clave: 'ultimaCompra', etiqueta: 'Última compra', valor: (f) => (f.ultimaCompra ? formatoFecha(f.ultimaCompra, 'corta') : null), comparar: false },
  { clave: 'valor12m', etiqueta: 'Valor 12 meses', valor: (f) => (f.valor12m === undefined ? undefined : formatoPesos(f.valor12m)), comparar: false },
  { clave: 'acuarios', etiqueta: 'Acuarios', valor: (f) => String(f.acuarios), comparar: false },
  { clave: 'etapa', etiqueta: 'Etapa', valor: (f) => NOMBRES_ETAPA[f.etapa] ?? null, comparar: false },
  { clave: 'autorizacion', etiqueta: 'Autorizaciones', valor: (f) => `Servicio: ${TEXTO_NIVEL[f.consentimientos.servicio]} · Promos: ${TEXTO_NIVEL[f.consentimientos.promociones]}`, comparar: false },
];

/** Columna de una ficha para comparar. @param {{ficha: any, rotulo: string, base?: any, pie?: any, evidencia?: string[], puntaje?: number}} p */
function ColumnaFicha({ ficha, rotulo, base, pie, evidencia, puntaje }) {
  return html`<section class="cli-comparar__columna" aria-label=${`${rotulo}: ${ficha.nombre}`}>
    <p class="cli-comparar__rotulo">${rotulo}${puntaje != null && html` <span class="cli-tenue">· coincide ${Math.round(puntaje * 100)} %</span>`}</p>
    <h3 class="cli-comparar__nombre"><a href=${hrefDe(`/clientes/${ficha.id}`)}>${ficha.nombre}</a></h3>
    ${evidencia?.length > 0 && html`<div class="cli-chips">${evidencia.map((e) => html`<${Chip} tono="info" icono="check">${e}</${Chip}>`)}</div>`}
    <dl class="cli-comparar__datos">
      ${FILAS_FICHA.map((r) => {
        const v = r.valor(ficha);
        if (v === undefined) return null;
        const igual = base && r.comparar !== false && v && r.valor(base) === v;
        return html`<div class=${claseSi('cli-comparar__par', igual && 'es-igual')}>
          <dt>${r.etiqueta}</dt><dd>${v ?? html`<span class="cli-tenue">Sin dato</span>`}${igual && html`<span class="sr-only"> (igual)</span>`}</dd>
        </div>`;
      })}
    </dl>
    ${pie && html`<div class="cli-comparar__pie">${pie}</div>`}
  </section>`;
}

/** Buscador de cliente para vincular. @param {{alElegir: (c: any) => void, elegido: any}} p */
function BuscadorCliente({ alElegir, elegido }) {
  const [texto, setTexto] = useState('');
  const [busqueda, setBusqueda] = useState('');
  useEffect(() => { const t = setTimeout(() => setBusqueda(texto.trim()), 250); return () => clearTimeout(t); }, [texto]);
  const r = usarConsulta('clientes.listar', { filtro: { texto: busqueda || '·sin·' }, porPagina: 5 });
  const lista = busqueda ? r.datos.value?.elementos || [] : [];
  return html`<div class="cli-buscador">
    <${Campo} tipo="buscar" etiqueta="Buscar el cliente" valor=${texto} alCambiar=${setTexto} marcador="Nombre, celular o documento" />
    ${lista.length > 0 && html`<ul class="cli-buscador__lista">${lista.map((c) => html`<li key=${c.id}>
      <button type="button" class=${claseSi('cli-buscador__opcion', elegido?.id === c.id && 'es-activo')} aria-pressed=${elegido?.id === c.id} onClick=${() => alElegir(c)}>
        <strong>${c.nombre}</strong><span class="cli-tenue">${c.telefono ? formatoTelefono(c.telefono) : 'Sin celular'}${c.barrio ? ` · ${c.barrio}` : ''}</span>
      </button></li>`)}</ul>`}
    ${busqueda && r.datos.value && lista.length === 0 && html`<p class="cli-tenue">Nadie coincide con «${busqueda}».</p>`}
  </div>`;
}

/** @param {{caso: any, volver: (() => void)|null, alResolver: () => void}} p */
function DetalleCaso({ caso, volver, alResolver }) {
  const [enCurso, setEnCurso] = useState(/** @type {string|null} */ (null));
  const [error, setError] = useState(/** @type {string|null} */ (null));
  const [conservar, setConservar] = useState('candidato');
  const [telefono, setTelefono] = useState('');
  const [direccion, setDireccion] = useState(caso.referenciaDetalle?.ficha?.direccion ?? '');
  const [elegido, setElegido] = useState(/** @type {any} */ (null));
  // La fila del informe de cumpleaños trae la fecha: se propone tal cual.
  const [dia, setDia] = useState(caso.fila?.dia ? String(caso.fila.dia) : '');
  const [mes, setMes] = useState(caso.fila?.mes ? String(caso.fila.mes) : '');
  const [nuevo, setNuevo] = useState({ nombre: '', telefono: '' });
  const [creando, setCreando] = useState(false);
  const puedeResolver = permite('revision.resolver') && caso.estado === 'abierto';
  const ref = caso.referenciaDetalle || {};
  const candidatos = caso.candidatosDetalle || [];
  const acciones = (caso.acciones || []).filter((a) => a !== 'fusionar' || permite('clientes.fusionar'));

  const resolver = async (resolucion, extra = {}, mensaje = 'Listo.') => {
    setEnCurso(resolucion); setError(null);
    const r = await api.revision.resolver({ casoId: caso.id, resolucion, ...extra });
    setEnCurso(null);
    if (!r.ok) { setError(r.error.mensaje); return null; }
    notificar({ tono: 'exito', texto: mensaje });
    alResolver();
    return r.datos;
  };

  const fusionar = async () => {
    const otra = candidatos[0]?.ficha;
    const base = ref.ficha;
    if (!otra || !base) return;
    const [origen, destino] = conservar === 'referencia' ? [otra, base] : [base, otra];
    const ok = await confirmar({
      titulo: `¿Unir la ficha de ${origen.nombre} en la de ${destino.nombre}?`,
      descripcion: `Las compras, mensajes y acuarios de ${origen.nombre} pasan a verse en la hoja de vida de ${destino.nombre}. Puedes separarlas de nuevo desde Datos durante el plazo configurado.`,
      confirmar: 'Fusionar fichas',
    });
    if (!ok) return;
    setEnCurso('fusionar'); setError(null);
    const r = await api.revision.resolver({ casoId: caso.id, resolucion: 'fusionar', clienteId: otra.id, datos: { conservar } });
    setEnCurso(null);
    if (!r.ok) { setError(r.error.mensaje); return; }
    notificar({
      tono: 'exito', texto: `Fichas unidas en ${destino.nombre}.`,
      deshacer: async () => {
        const d = await api.clientes.deshacerFusion({ origenId: origen.id, destinoId: destino.id });
        notificar({ tono: d.ok ? 'info' : 'error', texto: d.ok ? 'Fusión deshecha: vuelven a ser dos fichas.' : d.error.mensaje });
      },
    });
    alResolver();
  };

  const descartar = async () => {
    const ok = await confirmar({ titulo: 'Descartar este caso', descripcion: 'No se cambia ningún dato. El caso queda en Resueltos como descartado.', confirmar: 'Descartar' });
    if (ok) resolver('descartar', {}, 'Caso descartado.');
  };

  const boton = (id, etiqueta, alPulsar, variante = 'secundario', icono) => html`<${Boton} variante=${variante} icono=${icono} cargando=${enCurso === id}
    deshabilitado=${!!enCurso && enCurso !== id} alPulsar=${alPulsar}>${etiqueta}</${Boton}>`;

  // Columna de la referencia.
  let columnaReferencia = null;
  if (ref.tipo === 'compra') {
    columnaReferencia = html`<section class="cli-comparar__columna cli-comparar__columna--ref" aria-label="Venta">
      <p class="cli-comparar__rotulo">Venta del ${formatoFecha(ref.fecha, 'corta')}</p>
      <h3 class="cli-comparar__nombre">${ref.documento}</h3>
      <dl class="cli-comparar__datos">
        <div class="cli-comparar__par"><dt>Total</dt><dd class="cli-cifra">${formatoPesos(ref.total)}</dd></div>
        <div class="cli-comparar__par"><dt>Vendió</dt><dd>${ref.vendedor ?? 'Sin dato'}</dd></div>
        <div class="cli-comparar__par"><dt>Asociada hoy a</dt><dd>${ref.clienteActual?.nombre ?? 'Nadie'}</dd></div>
        <div class="cli-comparar__par"><dt>Productos</dt><dd><ul class="cli-lista-simple">${ref.productos.map((p) => html`<li>${p}</li>`)}</ul></dd></div>
      </dl>
    </section>`;
  } else if (ref.ficha) {
    columnaReferencia = html`<${ColumnaFicha} ficha=${ref.ficha} rotulo=${caso.tipo === 'duplicado' ? 'Ficha nueva' : 'Cliente'}
      pie=${puedeResolver && caso.tipo === 'duplicado' && acciones.includes('fusionar') ? html`<label class="cli-radio">
        <input type="radio" name=${'conservar-' + caso.id} checked=${conservar === 'referencia'} onChange=${() => setConservar('referencia')} />Conservar esta</label>` : null} />`;
  } else if (ref.tipo === 'sincronizacion') {
    columnaReferencia = html`<section class="cli-comparar__columna cli-comparar__columna--ref" aria-label="Origen">
      <p class="cli-comparar__rotulo">Llegó con la sincronización</p>
      <h3 class="cli-comparar__nombre">${formatoFecha(ref.inicio, 'corta')} · corte de las ${ref.corte}</h3>
      <ul class="cli-lista-simple">${(ref.archivos || []).map((a) => html`<li>${a.nombre} · ${pluralizar(a.filas, 'fila', 'filas')}</li>`)}</ul>
      <a class="cli-enlace" href=${hrefDe(ref.conectorId ? `/conexiones/${ref.conectorId}?pestana=historial&sinc=${ref.id}` : '/conexiones')}>Ver la sincronización en Conexiones</a>
    </section>`;
  } else if (ref.tipo === 'conversacion') {
    columnaReferencia = html`<section class="cli-comparar__columna cli-comparar__columna--ref" aria-label="Conversación">
      <p class="cli-comparar__rotulo">Conversación</p>
      <h3 class="cli-comparar__nombre">${ref.contacto?.nombreVisible ?? ref.contacto?.identificador ?? 'Contacto sin nombre'}</h3>
      ${ref.resumen && html`<p>${ref.resumen}</p>`}
      <a class="cli-enlace" href=${hrefDe(`/conversaciones/${ref.id}`)}>Abrir conversación</a>
    </section>`;
  }

  const contacto = ref.tipo === 'contacto' ? ref : null;
  return html`<article class="cli-caso" aria-labelledby=${'caso-' + caso.id}>
    ${volver && html`<${Boton} variante="discreto" icono="arrow-left" alPulsar=${volver}>Todos los casos</${Boton}>`}
    <header class="cli-caso__cabecera">
      <span class="cli-casos__icono"><${Icono} nombre=${ICONO_TIPO[caso.tipo] || 'circle-help'} tamano=${20} /></span>
      <div>
        <h2 id=${'caso-' + caso.id} class="cli-caso__titulo">${tituloDe(caso)}</h2>
        <p class="cli-tenue">${caso.impacto}</p>
      </div>
      ${caso.estado !== 'abierto' && html`<${Chip} tono=${caso.estado === 'descartado' ? 'neutro' : 'exito'}>${RESOLUCION[caso.resolucion] ?? 'Resuelto'}</${Chip}>`}
    </header>
    ${error && html`<${Aviso} tono="peligro">${error}</${Aviso}>`}

    ${contacto ? html`<div class="cli-comparar">
        ${contacto.ficha && html`<${ColumnaFicha} ficha=${contacto.ficha} rotulo="Cliente" />`}
        <section class="cli-comparar__columna cli-comparar__columna--ref" aria-label="Número con problema">
          <p class="cli-comparar__rotulo">Número con problema</p>
          <h3 class="cli-comparar__nombre">${contacto.telefono ? formatoTelefono(contacto.telefono) : contacto.identificador}</h3>
          <p class="cli-tenue">${contacto.sinWhatsapp ? 'WhatsApp respondió que este número no tiene cuenta.' : 'El número no tiene un formato válido.'}</p>
          ${puedeResolver && acciones.includes('corregir') && html`<form class="cli-form" onSubmit=${(e) => { e.preventDefault(); resolver('corregir', { datos: { telefono } }, 'Celular corregido.'); }}>
            <${Campo} etiqueta="Celular correcto" tipo="telefono" valor=${telefono} alCambiar=${setTelefono} ayuda="Pregúntalo al cliente o búscalo en la factura." />
            ${boton('corregir', 'Guardar celular', () => resolver('corregir', { datos: { telefono } }, 'Celular corregido.'), 'principal', 'check')}
          </form>`}
        </section>
      </div>`
      : html`<div class=${claseSi('cli-comparar', candidatos.length + (columnaReferencia ? 1 : 0) > 2 && 'cli-comparar--tres')}>
        ${columnaReferencia}
        ${candidatos.map((cand) => cand.ficha && html`<${ColumnaFicha} key=${cand.clienteId} ficha=${cand.ficha} base=${ref.ficha}
          rotulo=${caso.tipo === 'duplicado' ? 'Ficha existente' : 'Posible cliente'} evidencia=${cand.evidencia} puntaje=${cand.puntaje}
          pie=${!puedeResolver ? null : caso.tipo === 'duplicado' && acciones.includes('fusionar')
            ? html`<label class="cli-radio"><input type="radio" name=${'conservar-' + caso.id} checked=${conservar === 'candidato'} onChange=${() => setConservar('candidato')} />Conservar esta</label>`
            : acciones.includes('vincular') && caso.tipo === 'cumpleanos-sin-vincular' && caso.fila
              ? boton('vincular-' + cand.clienteId, 'Es este cliente', () => resolver('vincular', { clienteId: cand.clienteId, datos: { dia: caso.fila.dia, mes: caso.fila.mes } }, `Cumpleaños guardado en la ficha de ${cand.ficha.nombre}.`), 'principal', 'cake')
            : acciones.includes('vincular') && ref.tipo === 'compra'
              ? boton('vincular-' + cand.clienteId, 'Es este cliente', async () => {
                  setEnCurso('vincular-' + cand.clienteId);
                  const r = await api.revision.resolver({ casoId: caso.id, resolucion: 'vincular', clienteId: cand.clienteId });
                  setEnCurso(null);
                  if (!r.ok) { setError(r.error.mensaje); return; }
                  notificar({ tono: 'exito', texto: `Venta asociada a ${cand.ficha.nombre}.` });
                  alResolver();
                }, 'principal', 'link')
              : null} />`)}
      </div>`}

    ${puedeResolver && caso.tipo === 'direccion-por-verificar' && html`<form class="cli-caso__bloque cli-form" onSubmit=${(e) => { e.preventDefault(); resolver('corregir', { datos: { direccion } }, 'Dirección verificada.'); }}>
      <${Campo} etiqueta="Dirección confirmada" valor=${direccion} alCambiar=${setDireccion} ayuda="Confírmala con el cliente o con el técnico que lo visitó." />
      ${boton('corregir', 'Marcar como verificada', () => resolver('corregir', { datos: { direccion } }, 'Dirección verificada.'), 'principal', 'map-pinned')}
    </form>`}

    ${puedeResolver && caso.tipo === 'cumpleanos-sin-vincular' && html`<div class="cli-caso__bloque">
      <p class="cli-tenue">Busca a quién corresponde el cumpleaños y escribe la fecha que trae el informe.</p>
      <${BuscadorCliente} alElegir=${setElegido} elegido=${elegido} />
      <div class="cli-form__cumple">
        <${Campo} etiqueta="Día" tipo="numero" min="1" max="31" valor=${dia} alCambiar=${setDia} />
        <${Selector} etiqueta="Mes" opciones=${[{ valor: '', etiqueta: 'Elige' }, ...MESES.map((m, i) => ({ valor: String(i + 1), etiqueta: m }))]} valor=${mes} alCambiar=${setMes} />
      </div>
      ${boton('vincular', elegido ? `Guardar el cumpleaños de ${elegido.nombre}` : 'Guardar cumpleaños', () => {
        if (!elegido || !dia || !mes) { setError('Elige el cliente y la fecha.'); return; }
        resolver('vincular', { clienteId: elegido.id, datos: { dia: Number(dia), mes: Number(mes) } }, `Cumpleaños guardado en la ficha de ${elegido.nombre}.`);
      }, 'principal', 'cake')}
    </div>`}

    ${puedeResolver && ref.tipo === 'compra' && acciones.includes('vincular') && html`<details class="cli-caso__bloque">
      <summary>No es ninguno de estos</summary>
      <${BuscadorCliente} alElegir=${setElegido} elegido=${elegido} />
      ${elegido && boton('vincular', `Asociar a ${elegido.nombre}`, () => resolver('vincular', { clienteId: elegido.id }, `Venta asociada a ${elegido.nombre}.`), 'principal', 'link')}
    </details>`}

    ${puedeResolver && html`<div class="cli-caso__acciones">
      ${caso.tipo === 'duplicado' && acciones.includes('fusionar') && boton('fusionar', 'Fusionar fichas', fusionar, 'principal', 'link-2')}
      ${caso.tipo === 'duplicado' && !acciones.includes('fusionar') && html`<p class="cli-tenue cli-caso__nota"><${Icono} nombre="lock" tamano=${16} />Solo Administración puede fusionar fichas.</p>`}
      ${acciones.includes('separar') && boton('separar', 'Son personas distintas', () => resolver('separar', {}, 'Marcadas como personas distintas. El celular queda como compartido.'), 'secundario', 'unlink')}
      ${acciones.includes('crear-cliente') && boton('crear-cliente', 'Es un cliente nuevo', () => setCreando(!creando), 'secundario', 'user-plus')}
      ${acciones.includes('venta-mostrador') && boton('venta-mostrador', 'Dejar como venta de mostrador', () => resolver('venta-mostrador', {}, 'Quedó como venta de mostrador, sin cliente.'), 'secundario', 'store')}
      ${boton('descartar', 'Descartar', descartar, 'discreto', 'x')}
    </div>`}

    ${creando && puedeResolver && html`<form class="cli-caso__bloque cli-form" onSubmit=${(e) => { e.preventDefault(); resolver('crear-cliente', { datos: nuevo }, `${nuevo.nombre} quedó registrado.`); }}>
      <div class="cli-form__fila">
        <${Campo} etiqueta="Nombre y apellido" valor=${nuevo.nombre} alCambiar=${(v) => setNuevo({ ...nuevo, nombre: v })} requerido />
        <${Campo} etiqueta="Celular" tipo="telefono" valor=${nuevo.telefono} alCambiar=${(v) => setNuevo({ ...nuevo, telefono: v })} />
      </div>
      ${boton('crear-cliente', 'Crear y asociar', () => resolver('crear-cliente', { datos: nuevo }, `${nuevo.nombre} quedó registrado.`), 'principal', 'check')}
    </form>`}
  </article>`;
}
