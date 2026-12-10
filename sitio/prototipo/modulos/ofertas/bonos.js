// @ts-check
/**
 * `#/ofertas/bonos` (PV-13): bonos de descuento con su estado (vigente, canjeado, vencido), filtros por
 * estado, motivo y oferta de origen, el resumen de canje y la emisión manual de un bono a un cliente.
 *
 * Consulta del hash: estado, motivo, oferta (origen), q (texto), pagina.
 */
import { html } from '../../app/html.js';
import { useState, useEffect } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { navegar, construir } from '../../app/enrutador.js';
import { usarEstilos } from '../../app/estilos.js';
import { formatoFecha, formatoNumero, formatoPesos, formatoTelefono, pluralizar } from '../../nucleo/formato.js';
import { Tabla, Boton, Segmentado, Selector, Indicador, Campo, Dialogo, Vacio, Esqueleto, Aviso, notificar } from '../../ui/index.js';
import { NavOfertas, Cabecera, ChipBono, ErrorConsulta, MOTIVOS_BONO, permite } from './comun.js';

const ESTADOS = [
  { valor: 'vigente', etiqueta: 'Vigentes' },
  { valor: 'canjeado', etiqueta: 'Canjeados' },
  { valor: 'vencido', etiqueta: 'Vencidos' },
  { valor: '', etiqueta: 'Todos' },
];

export default function Bonos({ consulta = {} }) {
  usarEstilos(import.meta.url, './ofertas.css');
  const estado = consulta.estado ?? 'vigente';
  const pagina = Number(consulta.pagina) || 1;
  const [texto, setTexto] = useState(consulta.q ?? '');
  const [emitir, setEmitir] = useState(false);
  const vence = consulta.vence ? Number(consulta.vence) : null;
  const filtro = { estado: estado || undefined, motivo: consulta.motivo || undefined, origenId: consulta.oferta || undefined, texto: consulta.q || undefined, venceEnDias: vence ?? undefined };
  const lista = usarConsulta('bonos.listar', { filtro, pagina, porPagina: 25 });
  const oferta = usarConsulta('ofertas.listar', { porPagina: 200 });
  const datos = lista.datos.value;
  const ir = (/** @type {Record<string, any>} */ cambios) => {
    const q = { estado, motivo: consulta.motivo, oferta: consulta.oferta, q: consulta.q, vence: consulta.vence, ...cambios };
    if (!('pagina' in cambios)) delete q.pagina;
    for (const k of Object.keys(q)) if (q[k] === '' || q[k] == null) delete q[k];
    if (q.estado === 'vigente') delete q.estado;
    if (cambios.estado === '') q.estado = 'todos';
    navegar(construir('/ofertas/bonos', {}, q), { reemplazar: true });
  };
  // El texto se aplica al dejar de escribir.
  useEffect(() => {
    if ((consulta.q ?? '') === texto) return undefined;
    const t = setTimeout(() => ir({ q: texto.trim() || null }), 350);
    return () => clearTimeout(t);
  }, [texto]);
  const estadoValor = consulta.estado === 'todos' ? '' : estado;
  const ofertasConBono = (/** @type {any[]} */ (oferta.datos.value?.elementos ?? [])).filter((o) => o.bonoPorcentaje || o.bonos);
  const nombreOferta = (/** @type {string} */ id) => (/** @type {any[]} */ (oferta.datos.value?.elementos ?? [])).find((o) => o.id === id)?.nombre ?? id;

  const columnas = [
    {
      clave: 'codigo', titulo: 'Bono', principal: true, render: (/** @type {any} */ b) => html`<span class="ofe-celda-bono">
        <span class="ofe-codigo">${b.codigo}</span>
        <span class="ofe-tenue">${b.porcentaje} % · ${b.origen?.tipo === 'oferta' ? html`<a class="ofe-enlace" href=${`#/ofertas/${b.origen.id}`}>${b.origen.nombre}</a>` : b.origen?.nombre ?? MOTIVOS_BONO[b.motivo]}</span>
      </span>`,
    },
    {
      clave: 'cliente', titulo: 'Cliente', render: (/** @type {any} */ b) => (b.cliente ? html`<span class="ofe-celda-oferta">
        <a class="ofe-enlace" href=${`#/clientes/${b.cliente.id}`}>${b.cliente.nombre}</a>
        ${b.cliente.telefono && html`<span class="ofe-tenue">${formatoTelefono(b.cliente.telefono)}</span>`}
      </span>` : '—'),
    },
    { clave: 'estado', titulo: 'Estado', render: (/** @type {any} */ b) => html`<${ChipBono} estado=${b.estado} />` },
    {
      clave: 'validoHasta', titulo: 'Vigencia', ocultarEnMovil: true, render: (/** @type {any} */ b) => (b.estado === 'vigente'
        ? html`<span class=${b.diasParaVencer <= 7 ? 'ofe-urgente' : ''}>${b.diasParaVencer === 0 ? 'Vence hoy' : `Vence en ${pluralizar(b.diasParaVencer, 'día', 'días')}`}<br /><span class="ofe-tenue">${formatoFecha(b.validoHasta)}</span></span>`
        : b.estado === 'canjeado' ? html`<span>Usado el ${formatoFecha(b.canjeadoEn)}${b.compra?.documento || b.documentoCanje ? html`<br /><span class="ofe-tenue">Factura ${b.compra?.documento ?? b.documentoCanje}</span>` : ''}</span>`
          : html`<span class="ofe-tenue">Venció el ${formatoFecha(b.validoHasta)}</span>`),
    },
    {
      clave: 'compra', titulo: 'Compra', alinear: 'der', ocultarEnMovil: true, render: (/** @type {any} */ b) => (b.compra
        ? html`<span>${formatoPesos(b.compra.total)}${b.compra.descuento ? html`<br /><span class="ofe-tenue">Descuento ${formatoPesos(b.compra.descuento)}</span>` : ''}</span>` : '—'),
    },
  ];

  let cuerpo;
  if (lista.estado.value === 'error' && !datos) cuerpo = html`<${ErrorConsulta} consulta=${lista} />`;
  else if (!datos) cuerpo = html`<${Esqueleto} forma="tabla" filas=${8} />`;
  else if (!datos.elementos.length) {
    cuerpo = html`<${Vacio} ilustracion="pez-roca" titulo=${consulta.q ? 'Ningún bono coincide con la búsqueda' : 'No hay bonos en este estado'}
      texto="Los bonos se crean con las ofertas que llevan descuento, por cumpleaños o a mano."
      accion=${consulta.q || consulta.motivo || consulta.oferta ? { etiqueta: 'Quitar filtros', alPulsar: () => { setTexto(''); navegar('/ofertas/bonos', { reemplazar: true }); } } : undefined} />`;
  } else {
    cuerpo = html`<${Tabla} etiqueta="Bonos" columnas=${columnas} filas=${datos.elementos} claveFila=${(/** @type {any} */ b) => b.id}
      pagina=${{ pagina, porPagina: 25, total: datos.total, alCambiar: (/** @type {number} */ p) => ir({ pagina: p > 1 ? p : null }) }} />`;
  }

  const r = datos?.resumen;
  return html`<div class="ofe-pagina">
    <${Cabecera} titulo="Bonos"
      descripcion="Descuentos personales para una compra: llegan con las ofertas, por cumpleaños o se dan a mano. Se canjean en el mostrador."
      acciones=${html`
        ${permite('bonos.canjear') && html`<${Boton} variante="secundario" icono="scan-line" href="#/ofertas/canje">Canjear un bono</${Boton}>`}
        ${permite('bonos.canjear') && html`<${Boton} variante="principal" icono="plus" alPulsar=${() => setEmitir(true)}>Dar un bono</${Boton}>`}`} />
    <${NavOfertas} activa="bonos" />
    <section class="ofe-indicadores" aria-label="Resumen de bonos">
      <${Indicador} etiqueta="Vigentes" valor=${r?.vigentes ?? null} formato="numero" cargando=${!r} />
      <${Indicador} etiqueta=${`Vencen en ${r?.diasAviso ?? 5} días`} valor=${r?.porVencer ?? null} formato="numero" cargando=${!r}
        enlace=${r?.porVencer ? `/ofertas/bonos?vence=${r.diasAviso}` : undefined}
        variacion=${r?.porVencer ? { relativa: null, texto: 'Buen momento para recordarles' } : undefined} />
      <${Indicador} etiqueta="Canjeados este mes" valor=${r?.canjeadosMes ?? null} formato="numero" cargando=${!r} />
      <${Indicador} etiqueta="Tasa de canje" valor=${r ? r.tasaCanje : null} formato="porcentaje" cargando=${!r}
        variacion=${r ? { relativa: null, texto: 'De los bonos ya cerrados, cuántos se usaron' } : undefined} />
    </section>
    <div class="ofe-barra ofe-barra--filtros">
      <${Segmentado} etiqueta="Estado de los bonos" tamano="sm" valor=${estadoValor} alCambiar=${(/** @type {string} */ v) => ir({ estado: v })}
        opciones=${ESTADOS.map((e) => ({ valor: e.valor, etiqueta: r && e.valor ? `${e.etiqueta} · ${formatoNumero(r.porEstado[e.valor] ?? 0)}` : e.etiqueta }))} />
      <div class="ofe-barra__controles">
        <${Campo} etiqueta="Buscar bono" etiquetaOculta tipo="buscar" marcador="Código, celular o nombre" valor=${texto} alCambiar=${setTexto} />
        <${Selector} etiqueta="Motivo" etiquetaOculta valor=${consulta.motivo ?? ''} alCambiar=${(/** @type {string} */ v) => ir({ motivo: v || null, oferta: v === 'oferta' ? consulta.oferta : null })}
          opciones=${[{ valor: '', etiqueta: 'Todos los motivos' }, ...Object.entries(MOTIVOS_BONO).map(([valor, etiqueta]) => ({ valor, etiqueta }))]} />
        ${(consulta.motivo === 'oferta' || consulta.oferta) && html`<${Selector} etiqueta="Oferta" etiquetaOculta buscable valor=${consulta.oferta ?? ''} alCambiar=${(/** @type {string} */ v) => ir({ oferta: v || null, motivo: 'oferta' })}
          opciones=${[{ valor: '', etiqueta: 'Todas las ofertas' }, ...ofertasConBono.map((o) => ({ valor: o.id, etiqueta: o.nombre }))]} />`}
      </div>
    </div>
    ${consulta.oferta && html`<p class="ofe-tenue">Bonos de la oferta «${nombreOferta(consulta.oferta)}».</p>`}
    ${vence != null && html`<p class="ofe-tenue">Solo los vigentes que vencen en los próximos ${vence} días.
      <${Boton} variante="discreto" tamano="sm" alPulsar=${() => ir({ vence: null })}>Ver todos</${Boton}></p>`}
    ${cuerpo}
    <${DialogoEmitir} abierto=${emitir} alCerrar=${() => setEmitir(false)} />
  </div>`;
}

/**
 * Emisión manual: buscar al cliente, porcentaje, vigencia y nota.
 * @param {{abierto: boolean, alCerrar: () => void}} p
 */
function DialogoEmitir({ abierto, alCerrar }) {
  const [busqueda, setBusqueda] = useState('');
  const [cliente, setCliente] = useState(/** @type {any} */ (null));
  const [porcentaje, setPorcentaje] = useState(10);
  const [dias, setDias] = useState(30);
  const [motivo, setMotivo] = useState('servicio');
  const [nota, setNota] = useState('');
  const [error, setError] = useState(/** @type {Record<string, string>} */ ({}));
  const [guardando, setGuardando] = useState(false);
  const [q, setQ] = useState('');
  useEffect(() => { const t = setTimeout(() => setQ(busqueda.trim()), 300); return () => clearTimeout(t); }, [busqueda]);
  const resultados = usarConsulta('clientes.listar', { filtro: { texto: q || '___' }, porPagina: 6 });
  useEffect(() => { if (!abierto) { setBusqueda(''); setCliente(null); setNota(''); setError({}); } }, [abierto]);
  const candidatos = q.length >= 2 ? (/** @type {any[]} */ (resultados.datos.value?.elementos ?? [])) : [];

  const guardar = async () => {
    /** @type {Record<string, string>} */
    const e = {};
    if (!cliente) e.cliente = 'Elige el cliente.';
    if (!(porcentaje >= 1 && porcentaje <= 90)) e.porcentaje = 'Entre 1 % y 90 %.';
    if (!(dias >= 1 && dias <= 90)) e.dias = 'Entre 1 y 90 días.';
    if (!nota.trim()) e.nota = 'Cuenta por qué se da: queda en el historial.';
    setError(e);
    if (Object.keys(e).length) return;
    setGuardando(true);
    const r = await api.bonos.canjear(/** @type {any} */ ({ accion: 'emitir', clienteId: cliente.id, porcentaje, dias, motivo, nota }));
    setGuardando(false);
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return; }
    notificar({ tono: 'exito', texto: `Bono ${r.datos.codigo} del ${r.datos.porcentaje} % para ${cliente.nombre}, válido hasta el ${formatoFecha(r.datos.validoHasta)}.` });
    alCerrar();
  };

  return html`<${Dialogo} abierto=${abierto} titulo="Dar un bono" descripcion="Para compensar un inconveniente o agradecer. El cliente lo usa en su próxima compra."
    alCerrar=${alCerrar} acciones=${[{ etiqueta: 'Cancelar', alPulsar: alCerrar }, { etiqueta: 'Crear bono', variante: 'principal', cargando: guardando, alPulsar: guardar }]}>
    <div class="ofe-formulario">
      ${cliente ? html`<div class="ofe-cliente-elegido">
        <span><strong>${cliente.nombre}</strong><span class="ofe-tenue">${cliente.telefono ? formatoTelefono(cliente.telefono) : 'Sin celular'}</span></span>
        <${Boton} variante="discreto" tamano="sm" alPulsar=${() => setCliente(null)}>Cambiar</${Boton}>
      </div>` : html`<div>
        <${Campo} etiqueta="Cliente" marcador="Nombre, celular o documento" valor=${busqueda} alCambiar=${setBusqueda} error=${error.cliente} requerido />
        ${candidatos.length > 0 && html`<ul class="ofe-candidatos" aria-label="Clientes encontrados">
          ${candidatos.map((c) => html`<li key=${c.id}><button type="button" class="ofe-candidato" onClick=${() => setCliente(c)}>
            <strong>${c.nombre}</strong><span class="ofe-tenue">${[c.telefono && formatoTelefono(c.telefono), c.barrio].filter(Boolean).join(' · ')}</span>
          </button></li>`)}
        </ul>`}
        ${q.length >= 2 && resultados.datos.value && !candidatos.length && html`<p class="ofe-tenue">Ningún cliente coincide.</p>`}
      </div>`}
      <div class="ofe-aprobar__fecha">
        <${Campo} etiqueta="Descuento" tipo="numero" sufijo="%" valor=${porcentaje} alCambiar=${(/** @type {any} */ v) => setPorcentaje(Math.round(Number(v) || 0))} error=${error.porcentaje} />
        <${Campo} etiqueta="Válido por" tipo="numero" sufijo="días" valor=${dias} alCambiar=${(/** @type {any} */ v) => setDias(Math.round(Number(v) || 0))} error=${error.dias} />
      </div>
      <${Segmentado} etiqueta="Motivo" tamano="sm" valor=${motivo} alCambiar=${setMotivo}
        opciones=${[{ valor: 'servicio', etiqueta: 'Servicio o cortesía' }, { valor: 'cumpleanos', etiqueta: 'Cumpleaños' }]} />
      <${Campo} etiqueta="Por qué se da" tipo="area" filas=${2} valor=${nota} alCambiar=${setNota} error=${error.nota} requerido />
      <${Aviso} tono="info">El bono queda en la ficha del cliente. Avisarle es aparte: desde su conversación.</${Aviso}>
    </div>
  </${Dialogo}>`;
}


