// @ts-check
/**
 * `#/conversaciones` y `#/conversaciones/:id` (PV-11): bandeja omnicanal de ATIA Chat.
 *
 * Escritorio: lista de conversaciones, hilo y ficha del cliente en tres columnas (la ficha pasa a un panel
 * por debajo de 1200 px). Móvil: lista o hilo, con vuelta a la lista. Los filtros viven en la dirección
 * (`?estado=&alcance=&canal=&intencion=&q=`) para que abrir una conversación no los pierda.
 */
import { html } from '../../app/html.js';
import { useState, useEffect } from 'preact/hooks';
import { usarConsulta } from '../../app/api.js';
import { usarEstilos } from '../../app/estilos.js';
import { enlace, construir, navegar } from '../../app/enrutador.js';
import { formatoRelativo, formatoNumero } from '../../nucleo/formato.js';
import {
  Boton, Campo, Selector, Segmentado, Chip, Avatar, Icono, Vacio, Esqueleto, ErrorCarga, claseSi, usarMovil,
} from '../../ui/index.js';
import { CANALES, INTENCIONES, ESTADOS, nombreDe, ventanaDe, extracto, ahora, yo } from './comun.js';
import { Hilo } from './hilo.js';
import { PanelAsistente } from './asistente.js';

usarEstilos(import.meta.url, './conversaciones.css');

const FILTRO_ESTADO = [
  { valor: 'por-atender', etiqueta: 'Por atender' },
  { valor: 'en-curso', etiqueta: 'En curso' },
  { valor: 'resuelta', etiqueta: 'Resueltas' },
  { valor: 'todas', etiqueta: 'Todas' },
];
const POR_PAGINA = 30;

/** Filtros de la dirección con sus valores por defecto. @param {Record<string,string>} c */
function filtrosDe(c = {}) {
  return {
    estado: FILTRO_ESTADO.some((o) => o.valor === c.estado) ? c.estado : 'por-atender',
    alcance: ['mias', 'sin-asignar'].includes(c.alcance) ? c.alcance : 'todas',
    canal: c.canal in CANALES ? c.canal : '',
    intencion: c.intencion in INTENCIONES ? c.intencion : '',
    q: c.q ?? '',
  };
}

/** Consulta de la dirección sin los valores por defecto. @param {ReturnType<typeof filtrosDe>} f */
const consultaDe = (f) => ({
  estado: f.estado === 'por-atender' ? undefined : f.estado,
  alcance: f.alcance === 'todas' ? undefined : f.alcance,
  canal: f.canal || undefined, intencion: f.intencion || undefined, q: f.q || undefined,
});

/** Fila de la bandeja. @param {{c: any, activa: boolean, href: string}} p */
function Fila({ c, activa, href }) {
  const nombre = nombreDe(c);
  const canal = CANALES[c.canal] ?? CANALES.whatsapp;
  const intencion = c.intencion ? INTENCIONES[c.intencion] : null;
  const estado = ESTADOS[c.estado] ?? ESTADOS.abierta;
  const v = ventanaDe(c.ventanaHasta);
  const entrante = c.ultimoMensaje?.direccion === 'entrante';
  return html`<li class="conv-lista__elemento">
    <a class=${claseSi('conv-fila', activa && 'es-activa', c.noLeidos > 0 && 'es-nueva')} href=${href} aria-current=${activa ? 'page' : undefined}>
      <span class="conv-fila__avatar">
        <${Avatar} nombre=${nombre} tamano=${40} tono=${c.cliente ? 'laguna' : 'neutro'} />
        <span class=${`conv-fila__canal conv-fila__canal--${c.canal}`}><${Icono} nombre=${canal.icono} tamano=${16} etiqueta=${canal.etiqueta} /></span>
      </span>
      <span class="conv-fila__cuerpo">
        <span class="conv-fila__linea">
          <span class="conv-fila__nombre">${nombre}</span>
          <time class="conv-fila__hora" datetime=${c.ultimoMensajeEn}>${formatoRelativo(c.ultimoMensajeEn, ahora())}</time>
        </span>
        <span class="conv-fila__linea">
          <span class=${claseSi('conv-fila__extracto', entrante && 'es-cliente')}>${extracto(c.ultimoMensaje)}</span>
          ${c.noLeidos > 0 && html`<span class="conv-fila__noleidos" aria-label=${`${c.noLeidos} sin leer`}>${c.noLeidos}</span>`}
        </span>
        <span class="conv-fila__marcas">
          <${Chip} tono=${estado.tono} icono=${estado.icono}>${estado.etiqueta}</${Chip}>
          ${intencion && html`<${Chip} icono=${intencion.icono}>${intencion.etiqueta}</${Chip}>`}
          ${c.estado !== 'cerrada' && html`<span class=${claseSi('conv-ventana', v.abierta && 'es-abierta', v.abierta && v.minutos < 120 && 'es-corta')}>
            <${Icono} nombre="clock" tamano=${16} />${v.abierta ? v.corta : 'Ventana cerrada'}
          </span>`}
          <span class="conv-fila__responsable">
            ${c.asignada
              ? html`<${Avatar} nombre=${c.asignada.nombre} tamano=${24} tono="coral" /><span class="sr-only">Responsable: ${c.asignada.nombre}</span>`
              : html`<span class="conv-fila__sin-asignar">Sin asignar</span>`}
          </span>
        </span>
      </span>
    </a>
  </li>`;
}

/** Columna de la lista con filtros. @param {{filtros: any, activa?: string, cambiar: (p: any) => void}} p */
function Lista({ filtros, activa, cambiar }) {
  const [porPagina, setPorPagina] = useState(POR_PAGINA);
  const [texto, setTexto] = useState(filtros.q);
  const [abiertos, setAbiertos] = useState(!!(filtros.canal || filtros.intencion || filtros.alcance !== 'todas'));
  useEffect(() => { setPorPagina(POR_PAGINA); }, [filtros.estado, filtros.alcance, filtros.canal, filtros.intencion, filtros.q]);
  useEffect(() => {
    if (texto === filtros.q) return undefined;
    const id = setTimeout(() => cambiar({ q: texto.trim() }), 250);
    return () => clearTimeout(id);
  }, [texto]);

  const consulta = usarConsulta('conversaciones.listar', {
    filtro: {
      estado: filtros.estado === 'todas' ? undefined : filtros.estado,
      alcance: filtros.alcance, canal: filtros.canal || undefined, intencion: filtros.intencion || undefined, texto: filtros.q || undefined,
    },
    porPagina,
  });
  const extra = [filtros.alcance !== 'todas', !!filtros.canal, !!filtros.intencion].filter(Boolean).length;
  const datos = consulta.datos.value;
  const qs = consultaDe(filtros);

  const limpiar = () => { setTexto(''); cambiar({ alcance: 'todas', canal: '', intencion: '', q: '' }); };

  let cuerpo;
  if (consulta.estado.value === 'error') {
    cuerpo = html`<${ErrorCarga} mensaje=${consulta.error.value?.mensaje} alReintentar=${() => consulta.recargar()} />`;
  } else if (!datos) {
    cuerpo = html`<div class="conv-lista__espera" aria-busy="true"><${Esqueleto} forma="lista" filas=${7} /></div>`;
  } else if (!datos.elementos.length) {
    const hayFiltros = extra > 0 || !!filtros.q;
    cuerpo = hayFiltros
      ? html`<${Vacio} compacto ilustracion="burbujas" titulo="Ninguna conversación coincide" texto="Prueba con otro nombre o quita algún filtro." accion=${{ etiqueta: 'Quitar filtros', alPulsar: limpiar }} />`
      : filtros.estado === 'por-atender'
        ? html`<${Vacio} compacto ilustracion="pecera" titulo="Nada por atender" texto="Cuando un cliente escriba por WhatsApp, Messenger o Instagram aparecerá aquí." accion=${{ etiqueta: 'Ver conversaciones en curso', alPulsar: () => cambiar({ estado: 'en-curso' }) }} />`
        : html`<${Vacio} compacto ilustracion="burbujas" titulo="No hay conversaciones en este estado" texto="Revisa las que están por atender." accion=${{ etiqueta: 'Ver por atender', alPulsar: () => cambiar({ estado: 'por-atender' }) }} />`;
  } else {
    cuerpo = html`<ul class="conv-lista__filas" aria-label="Conversaciones">
        ${datos.elementos.map((c) => html`<${Fila} key=${c.id} c=${c} activa=${c.id === activa} href=${enlace(construir('/conversaciones/:id', { id: c.id }, qs))} />`)}
      </ul>
      ${datos.total > datos.elementos.length && html`<div class="conv-lista__mas">
        <${Boton} variante="secundario" tamano="sm" alPulsar=${() => setPorPagina((n) => n + POR_PAGINA)}>
          Ver ${formatoNumero(Math.min(POR_PAGINA, datos.total - datos.elementos.length))} más de ${formatoNumero(datos.total)}
        </${Boton}>
      </div>`}`;
  }

  return html`<section class="conv-lista" aria-label="Lista de conversaciones">
    <div class="conv-lista__filtros">
      <${Segmentado} etiqueta="Estado de la conversación" tamano="sm" opciones=${FILTRO_ESTADO} valor=${filtros.estado} alCambiar=${(v) => cambiar({ estado: v })} />
      <div class="conv-lista__busqueda">
        <${Campo} etiqueta="Buscar conversación" etiquetaOculta tipo="buscar" valor=${texto} alCambiar=${setTexto} marcador="Nombre o teléfono" />
        <${Boton} variante=${abiertos ? 'secundario' : 'discreto'} icono="sliders-horizontal" alPulsar=${() => setAbiertos(!abiertos)} aria-expanded=${abiertos} aria-controls="conv-mas-filtros">
          Filtros${extra ? ` (${extra})` : ''}
        </${Boton}>
      </div>
      ${abiertos && html`<div class="conv-lista__mas-filtros" id="conv-mas-filtros">
        <${Selector} etiqueta="Responsable" valor=${filtros.alcance} alCambiar=${(v) => cambiar({ alcance: v })}
          opciones=${[{ valor: 'todas', etiqueta: 'Todo el equipo' }, { valor: 'mias', etiqueta: 'Asignadas a mí' }, { valor: 'sin-asignar', etiqueta: 'Sin asignar' }]} />
        <${Selector} etiqueta="Canal" valor=${filtros.canal} alCambiar=${(v) => cambiar({ canal: v })}
          opciones=${[{ valor: '', etiqueta: 'Todos los canales' }, ...Object.entries(CANALES).map(([valor, c]) => ({ valor, etiqueta: c.etiqueta }))]} />
        <${Selector} etiqueta="Intención" valor=${filtros.intencion} alCambiar=${(v) => cambiar({ intencion: v })}
          opciones=${[{ valor: '', etiqueta: 'Cualquiera' }, ...Object.entries(INTENCIONES).map(([valor, i]) => ({ valor, etiqueta: i.etiqueta }))]} />
      </div>`}
      ${datos && html`<p class="conv-lista__total" aria-live="polite">${datos.total === 1 ? '1 conversación' : `${formatoNumero(datos.total)} conversaciones`}</p>`}
    </div>
    <div class="conv-lista__contenido">${cuerpo}</div>
  </section>`;
}

/** Cifras de la cabecera. */
function Cifras() {
  const c = usarConsulta('conversaciones.contar', {});
  const d = c.datos.value;
  if (!d) return null;
  return html`<p class="conv-cifras">
    <span><strong>${formatoNumero(d.sinResponder)}</strong> por atender</span>
    <span><strong>${formatoNumero(d.sinAsignar)}</strong> sin asignar</span>
    ${yo() && html`<span><strong>${formatoNumero(d.mias)}</strong> asignadas a ti</span>`}
  </p>`;
}

/** @param {{params?: {id?: string}, consulta?: Record<string,string>}} props */
export default function Bandeja({ params = {}, consulta = {} }) {
  const movil = usarMovil();
  const filtros = filtrosDe(consulta);
  const id = params.id;
  const [asistente, setAsistente] = useState(false);

  /** @param {any} parche */
  const cambiar = (parche) => {
    const f = { ...filtros, ...parche };
    navegar(construir(id ? '/conversaciones/:id' : '/conversaciones', id ? { id } : {}, consultaDe(f)), { reemplazar: true });
  };
  const volver = enlace(construir('/conversaciones', {}, consultaDe(filtros)));

  return html`<div class=${claseSi('conv', id ? 'conv--con-hilo' : 'conv--sin-hilo')}>
    <header class=${claseSi('conv-cabecera', movil && id && 'sr-only')}>
      <div class="conv-cabecera__textos">
        <h1>Conversaciones</h1>
        <${Cifras} />
      </div>
      <${Boton} variante="secundario" icono="bot" alPulsar=${() => setAsistente(true)}>Asistente</${Boton}>
    </header>
    <div class="conv-columnas">
      ${(!movil || !id) && html`<${Lista} filtros=${filtros} activa=${id} cambiar=${cambiar} />`}
      ${id
        ? html`<${Hilo} key=${id} id=${id} volver=${volver} />`
        : !movil && html`<section class="conv-hilo conv-hilo--vacio" aria-label="Conversación">
            <${Vacio} ilustracion="burbujas" titulo="Elige una conversación"
              texto="Verás los mensajes con su canal, lo que respondió el asistente y la ficha del cliente para responder con contexto." />
          </section>`}
    </div>
    ${asistente && html`<${PanelAsistente} alCerrar=${() => setAsistente(false)} />`}
  </div>`;
}

