// @ts-check
/**
 * `#/clientes/historico` (PV-10): expediente importado del tablero anterior. Solo consulta: nada de
 * lo que hay aquí envía mensajes ni reactiva seguimientos. Reanudar un expediente activo es una
 * decisión explícita de una persona con permiso, en un seguimiento actual.
 *
 * Consulta del hash: q, lista, estado, cliente, sinCliente, pagina, expediente (panel abierto).
 */
import { html } from '../../app/html.js';
import { useState, useEffect, useRef } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { navegar, construir } from '../../app/enrutador.js';
import { usarEstilos } from '../../app/estilos.js';
import { formatoFecha, formatoNumero } from '../../nucleo/formato.js';
import {
  Boton, Campo, Selector, Casilla, Tabla, Pestanas, Filtros, Panel, ParesValor, Chip, Aviso, Vacio, ErrorCarga, Esqueleto, Icono, notificar, confirmar,
} from '../../ui/index.js';
import { usarMovil, hrefDe } from '../../ui/util.js';
import { Cabecera, permite } from './comun.js';

const POR_PAGINA = 25;
const ESTADOS = { activa: 'Seguía activa', archivada: 'Archivada', terminada: 'Terminada', plantilla: 'Plantilla del tablero' };
const TONO_ESTADO = { activa: 'aviso', archivada: 'neutro', terminada: 'exito', plantilla: 'info' };

export default function ExpedienteAnterior({ consulta = {} }) {
  usarEstilos(import.meta.url, './clientes.css');
  const movil = usarMovil();
  const q = consulta;
  const pagina = Math.max(1, Number(q.pagina) || 1);
  const filtro = { texto: q.q || undefined, lista: q.lista || undefined, estadoOriginal: q.estado || undefined, clienteId: q.cliente || undefined, sinCliente: q.sinCliente === '1' || undefined };
  const c = usarConsulta('historico.listar', { filtro, pagina, porPagina: POR_PAGINA });
  const [texto, setTexto] = useState(q.q || '');
  const ir = (cambios, conservar = false) => {
    const s = { ...q, ...cambios };
    if (!conservar && !('pagina' in cambios)) delete s.pagina;
    navegar(construir('/clientes/historico', {}, s), { reemplazar: true });
  };
  const primera = useRef(true);
  useEffect(() => {
    if (primera.current) { primera.current = false; return undefined; }
    const t = setTimeout(() => { if ((q.q || '') !== texto.trim()) ir({ q: texto.trim() }); }, 300);
    return () => clearTimeout(t);
  }, [texto]);

  const d = c.datos.value;
  const listas = d ? Object.entries(d.listas) : [];
  const total = listas.reduce((s, [, n]) => s + n, 0);
  const elegido = d?.elementos.find((h) => h.id === q.expediente);
  const aplicados = [
    q.q && { clave: 'q', etiqueta: `Busca «${q.q}»` },
    q.estado && { clave: 'estado', etiqueta: ESTADOS[q.estado] ?? q.estado },
    q.cliente && { clave: 'cliente', etiqueta: d?.elementos[0]?.cliente?.nombre ? `De ${d.elementos[0].cliente.nombre}` : 'De un cliente' },
    q.sinCliente === '1' && { clave: 'sinCliente', etiqueta: 'Sin cliente asociado' },
  ].filter(Boolean);

  const columnas = [
    { clave: 'titulo', titulo: 'Expediente', principal: true, render: (h) => html`<span class="cli-celda-hist">
      <strong>${h.titulo}</strong><span class="cli-tenue cli-recorte">${h.resumen}</span></span>` },
    { clave: 'cliente', titulo: 'Cliente', render: (h) => (h.cliente ? html`<a href=${hrefDe(`/clientes/${h.cliente.id}`)}>${h.cliente.nombre}</a>` : html`<span class="cli-tenue">Sin asociar</span>`) },
    { clave: 'lista', titulo: 'Tablero', ocultarEnMovil: true, render: (h) => html`${h.lista}<span class="cli-tenue"> · ${h.etapa}</span>` },
    { clave: 'fechaOriginal', titulo: 'Fecha', render: (h) => formatoFecha(h.fechaOriginal, 'corta') },
    { clave: 'estadoOriginal', titulo: 'Estado original', render: (h) => html`<${Chip} tono=${TONO_ESTADO[h.estadoOriginal] ?? 'neutro'}>${ESTADOS[h.estadoOriginal] ?? h.estadoOriginal}</${Chip}>${h.reanudado ? html` <${Chip} tono="exito" icono="play">Reanudado</${Chip}>` : ''}` },
  ];

  return html`<div class="cli-pagina">
    <${Cabecera} titulo="Expediente anterior"
      antes=${html`<a class="cli-volver" href="#/clientes"><${Icono} nombre="arrow-left" tamano=${16} />Clientes</a>`}
      descripcion="Lo que se llevaba en el tablero anterior, importado para consultar. Nada de esto envía mensajes ni vuelve a activar seguimientos por sí solo." />
    <${Pestanas} etiqueta="Tableros importados" activa=${q.lista || 'todas'}
      pestanas=${[{ id: 'todas', etiqueta: 'Todos', contador: d ? total : undefined, enlace: construir('/clientes/historico', {}, { ...q, lista: '', pagina: '', expediente: '' }) },
        ...listas.map(([nombre, n]) => ({ id: nombre, etiqueta: nombre, contador: n, enlace: construir('/clientes/historico', {}, { ...q, lista: nombre, pagina: '', expediente: '' }) }))]} />
    <div class="cli-barra">
      <div class="cli-barra__busqueda"><${Campo} tipo="buscar" etiqueta="Buscar en el expediente" etiquetaOculta valor=${texto} alCambiar=${setTexto} marcador="Cliente, acuario o etapa" /></div>
      <div class="cli-barra__controles">
        <${Selector} etiqueta="Estado original" valor=${q.estado || ''} alCambiar=${(v) => ir({ estado: v })}
          opciones=${[{ valor: '', etiqueta: 'Todos' }, ...Object.entries(ESTADOS).map(([valor, etiqueta]) => ({ valor, etiqueta }))]} />
        <div class="cli-filtros__casilla"><${Casilla} etiqueta="Sin cliente asociado" marcado=${q.sinCliente === '1'} alCambiar=${(v) => ir({ sinCliente: v ? '1' : '' })} /></div>
      </div>
    </div>
    ${aplicados.length > 0 && html`<${Filtros} aplicados=${aplicados} alQuitar=${(k) => { if (k === 'q') setTexto(''); ir({ [k]: '' }); }}
      alLimpiar=${() => { setTexto(''); navegar(construir('/clientes/historico', {}, q.lista ? { lista: q.lista } : {}), { reemplazar: true }); }} />`}
    ${c.estado.value === 'error' ? html`<${ErrorCarga} mensaje=${c.error.value?.mensaje} alReintentar=${() => c.recargar()} />`
      : !d ? (c.lento.value ? html`<${Esqueleto} forma=${movil ? 'lista' : 'tabla'} filas=${8} />` : html`<div class="ui-espera" aria-busy="true"></div>`)
      : html`<p class="cli-resultado" aria-live="polite">${d.total === 1 ? '1 expediente' : `${formatoNumero(d.total)} expedientes`}</p>
        <${Tabla} etiqueta="Expedientes" columnas=${columnas} filas=${d.elementos} claveFila=${(h) => h.id}
          alPulsarFila=${(h) => ir({ expediente: h.id }, true)}
          pagina=${d.total > POR_PAGINA ? { pagina, porPagina: POR_PAGINA, total: d.total, alCambiar: (p) => ir({ pagina: String(p) }) } : undefined}
          vacio=${html`<${Vacio} ilustracion="pez-roca" titulo="Ningún expediente coincide" texto="Prueba con otro nombre o quita los filtros."
            accion=${aplicados.length ? { etiqueta: 'Quitar filtros', alPulsar: () => { setTexto(''); navegar('/clientes/historico', { reemplazar: true }); } } : undefined} />`} />`}
    <${DetalleExpediente} expediente=${elegido} alCerrar=${() => ir({ expediente: '' }, true)} />
  </div>`;
}

export const meta = { titulo: () => 'Expediente anterior' };

/** @param {{expediente: any, alCerrar: () => void}} p */
function DetalleExpediente({ expediente: h, alCerrar }) {
  const [seguimiento, setSeguimiento] = useState('');
  const [enCurso, setEnCurso] = useState(false);
  const puedeReanudar = permite('seguimientos.intervenir');
  const seguimientos = usarConsulta('seguimientos.listar', {});
  const opciones = (seguimientos.datos.value?.elementos || seguimientos.datos.value || []).filter?.((s) => s.estado === 'activo').map((s) => ({ valor: s.id, etiqueta: s.nombre })) ?? [];
  const reanudar = async () => {
    const ok = await confirmar({
      titulo: `¿Reanudar «${h.titulo}» en un seguimiento actual?`,
      descripcion: 'El cliente entra al seguimiento elegido desde su primer paso y recibirá los mensajes que este tenga, según sus autorizaciones.',
      confirmar: 'Reanudar',
    });
    if (!ok) return;
    setEnCurso(true);
    const r = await api.historico.reanudar({ expedienteId: h.id, seguimientoId: seguimiento });
    setEnCurso(false);
    notificar({ tono: r.ok ? 'exito' : 'error', texto: r.ok ? 'Expediente reanudado en el seguimiento elegido.' : r.error.mensaje });
  };
  return html`<${Panel} abierto=${!!h} titulo=${h?.titulo ?? 'Expediente'} subtitulo=${h ? `${h.lista} · ${h.etapa}` : undefined} alCerrar=${alCerrar}
    enlaceCompleto=${h?.cliente ? `/clientes/${h.cliente.id}/historial?tipos=historico` : undefined}>
    ${h && html`<div class="cli-panel">
      <${Aviso} tono="info">Registro importado: solo consulta. No envía mensajes ni reactiva nada.</${Aviso}>
      <p>${h.resumen}</p>
      <${ParesValor} columnas=${2} pares=${[
        { etiqueta: 'Cliente', valor: h.cliente ? html`<a href=${hrefDe(`/clientes/${h.cliente.id}`)}>${h.cliente.nombre}</a>` : 'Sin asociar' },
        { etiqueta: 'Fecha en el tablero', valor: formatoFecha(h.fechaOriginal, 'larga') },
        { etiqueta: 'Estado original', valor: ESTADOS[h.estadoOriginal] ?? h.estadoOriginal },
        { etiqueta: 'Reanudado', valor: h.reanudado ? 'Sí' : 'No' },
      ]} />
      ${h.estadoOriginal === 'activa' && !h.reanudado && h.clienteId && puedeReanudar && html`<section class="cli-panel__seccion">
        <h3 class="cli-panel__subtitulo">Reanudar en un seguimiento actual</h3>
        <p class="cli-tenue">Seguía activo cuando se importó. Si el cliente lo necesita, inscríbelo en un seguimiento de hoy.</p>
        ${opciones.length
          ? html`<${Selector} etiqueta="Seguimiento" valor=${seguimiento} alCambiar=${setSeguimiento} opciones=${[{ valor: '', etiqueta: 'Elige un seguimiento' }, ...opciones]} />
            <${Boton} variante="secundario" icono="play" deshabilitado=${!seguimiento} cargando=${enCurso} alPulsar=${reanudar}>Reanudar</${Boton}>`
          : html`<p class="cli-tenue"><${Icono} nombre="clock" tamano=${16} /> Los seguimientos actuales todavía no están disponibles para reanudar.</p>`}
      </section>`}
    </div>`}
  </${Panel}>`;
}
