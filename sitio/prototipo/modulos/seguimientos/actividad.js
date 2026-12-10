// @ts-check
/**
 * Actividad de los seguimientos (PV-12): qué salió, qué está programado y qué se bloqueó y por qué
 * regla (horario legal, tope de mensajes, sin autorización, ventana de 24 horas).
 *
 * - `#/seguimientos/:id/actividad`: la de un seguimiento (vista por defecto de este archivo).
 * - `ActividadSeguimientos` se usa también en `#/seguimientos?vista=actividad` (todos los seguimientos).
 *
 * Consulta del hash: `categoria` (salio|programado|bloqueado), `regla`, `periodo` (hoy|semana|todo), `pagina`.
 */
import { html } from '../../app/html.js';
import { usarConsulta } from '../../app/api.js';
import { navegar, construir } from '../../app/enrutador.js';
import { usarEstilos } from '../../app/estilos.js';
import { formatoNumero, pluralizar } from '../../nucleo/formato.js';
import { Tabla, Segmentado, Selector, Indicador, Icono, ErrorCarga, Esqueleto, Vacio, Tarjeta } from '../../ui/index.js';
import { Cabecera, ChipResultado, cuandoCorto, TIPOS_PASO } from './comun.js';

const CATEGORIAS = [
  { valor: 'todo', etiqueta: 'Todo' }, { valor: 'salio', etiqueta: 'Salió' },
  { valor: 'programado', etiqueta: 'Programado' }, { valor: 'bloqueado', etiqueta: 'Bloqueado' },
];
const PERIODOS = [{ valor: 'hoy', etiqueta: 'Hoy' }, { valor: 'semana', etiqueta: 'Últimos 7 días' }, { valor: 'todo', etiqueta: 'Todo el historial' }];
const ICONO_REGLA = { horario: 'clock', tope: 'gauge', autorizacion: 'shield-alert', ventana: 'message-square', plantilla: 'file-x', contacto: 'phone-missed', pausa: 'circle-pause', otra: 'circle-help' };

export default function ActividadDeSeguimiento({ params = {}, consulta = {} }) {
  usarEstilos(import.meta.url, './seguimientos.css');
  const seg = usarConsulta('seguimientos.obtener', { id: params.id });
  const nombre = seg.datos.value?.seguimiento?.nombre;
  if (seg.estado.value === 'error' && !seg.datos.value) {
    return html`<div class="seg-pagina"><${Cabecera} titulo="Actividad del seguimiento" volver=${{ href: '#/seguimientos', texto: 'Seguimientos' }} />
      <${ErrorCarga} mensaje=${seg.error.value?.mensaje} alReintentar=${() => seg.recargar()} /></div>`;
  }
  return html`<div class="seg-pagina">
    <${Cabecera} titulo=${nombre ? `Actividad · ${nombre}` : 'Actividad del seguimiento'}
      volver=${{ href: `#/seguimientos/${params.id}`, texto: nombre ?? 'Seguimiento' }}
      descripcion="Cada paso que corrió para cada persona, con lo que lo frenó cuando no salió." />
    <${ActividadSeguimientos} consulta=${consulta} seguimientoId=${params.id} ruta=${`/seguimientos/${params.id}/actividad`} />
  </div>`;
}

/**
 * @param {{consulta?: any, seguimientoId?: string, ruta?: string, compacta?: boolean}} p
 */
export function ActividadSeguimientos({ consulta = {}, seguimientoId, ruta = '/seguimientos', compacta = false }) {
  usarEstilos(import.meta.url, './seguimientos.css');
  const global = !seguimientoId;
  const categoria = CATEGORIAS.some((c) => c.valor === consulta.categoria) ? consulta.categoria : 'todo';
  const periodo = PERIODOS.some((c) => c.valor === consulta.periodo) ? consulta.periodo : (compacta ? 'todo' : 'semana');
  const regla = consulta.regla || '';
  const pagina = Number(consulta.pagina) || 1;
  const porPagina = compacta ? 8 : 25;
  const act = usarConsulta('seguimientos.actividad', {
    id: seguimientoId ?? 'todos', pagina, porPagina,
    filtro: { categoria, ...(regla ? { regla } : {}), ...(periodo !== 'todo' ? { dia: periodo } : {}) },
  });
  const datos = act.datos.value;
  const ir = (/** @type {Record<string, any>} */ cambios) => {
    const q = { ...(global ? { vista: 'actividad' } : {}), categoria, periodo, regla, ...cambios };
    for (const k of Object.keys(q)) if (q[k] === '' || q[k] == null || (k === 'categoria' && q[k] === 'todo') || (k === 'pagina' && q[k] === 1)) delete q[k];
    navegar(construir(ruta, {}, q), { reemplazar: true });
  };

  const columnas = [
    { clave: 'cuando', titulo: 'Cuándo', ancho: 150, render: (f) => html`<span class="seg-celda-cuando">${cuandoCorto(f.cuando)}</span>` },
    {
      clave: 'cliente', titulo: 'Cliente', principal: true,
      render: (f) => html`<span class="seg-celda-cliente"><a href=${`#/clientes/${f.cliente?.id}`}>${f.cliente?.nombre ?? 'Cliente'}</a>
        <span class="seg-tenue">${global && f.seguimiento ? html`<a class="seg-enlace-sutil" href=${`#/seguimientos/${f.seguimiento.id}`}>${f.seguimiento.nombre}</a> · ` : ''}${f.paso?.titulo}</span></span>`,
    },
    { clave: 'resultado', titulo: 'Resultado', render: (f) => html`<${ChipResultado} resultado=${f.resultado} />` },
    {
      clave: 'motivo', titulo: 'Detalle', ocultarEnMovil: false,
      render: (f) => {
        if (f.regla) {
          return html`<span class="seg-celda-motivo"><span class="seg-regla"><${Icono} nombre=${ICONO_REGLA[f.regla] ?? 'circle-help'} tamano=${16} />${f.reglaTexto}</span>
            <span class="seg-tenue">${f.mensaje?.programadoPara && f.categoria === 'programado' ? `Sale ${cuandoCorto(f.mensaje.programadoPara).toLowerCase()}. ` : ''}${f.motivo ?? f.mensaje?.motivoRetencion ?? ''}</span></span>`;
        }
        if (f.mensaje?.conversacionId) return html`<a class="seg-enlace-sutil" href=${`#/conversaciones/${f.mensaje.conversacionId}`}>Ver en la conversación</a>`;
        return html`<span class="seg-tenue">${f.motivo ?? '—'}</span>`;
      },
    },
  ];

  const r = datos?.resumen;
  const reglas = r ? Object.entries(r.porRegla).sort((a, b) => b[1] - a[1]) : [];

  const tabla = () => {
    if (act.estado.value === 'error' && !datos) return html`<${ErrorCarga} mensaje=${act.error.value?.mensaje} alReintentar=${() => act.recargar()} />`;
    if (!datos) return html`<${Esqueleto} forma="tabla" filas=${6} />`;
    return html`<${Tabla} etiqueta="Actividad de los seguimientos" columnas=${columnas} filas=${datos.elementos} claveFila=${(f) => f.id}
      vacio=${html`<${Vacio} ilustracion="burbujas" titulo=${categoria === 'bloqueado' ? 'Nada bloqueado en este periodo' : 'Sin actividad en este periodo'}
        texto="Los pasos aparecen aquí a medida que el reloj avanza y cada seguimiento escribe, programa o frena un mensaje."
        accion=${periodo !== 'todo' ? { etiqueta: 'Ver todo el historial', alPulsar: () => ir({ periodo: 'todo', pagina: 1 }) } : undefined} />`}
      pagina=${datos.total > porPagina ? { pagina: datos.pagina, porPagina: datos.porPagina, total: datos.total, alCambiar: (n) => ir({ pagina: n }) } : undefined} />`;
  };

  if (compacta) return tabla();

  return html`<div class="seg-actividad">
    ${r ? html`<section class="seg-indicadores" aria-label="Hoy en los seguimientos">
      <${Indicador} etiqueta="Salieron hoy" valor=${r.salio} formato="numero" />
      <${Indicador} etiqueta="Programados, próximos 7 días" valor=${datos.totalProximos} formato="numero" />
      <${Indicador} etiqueta="Frenados hoy por una regla" valor=${r.bloqueado + r.programado} formato="numero" tono=${r.bloqueado ? 'aviso' : 'normal'} />
      <div class="seg-reglas" aria-label="Reglas que frenaron mensajes hoy">
        <span class="seg-reglas__titulo">Por regla, hoy</span>
        ${reglas.length ? html`<ul class="seg-reglas__lista">${reglas.map(([k, n]) => html`<li key=${k}>
          <button type="button" class=${'seg-reglas__boton' + (regla === k ? ' es-activa' : '')} aria-pressed=${regla === k ? 'true' : 'false'} onClick=${() => ir({ regla: regla === k ? '' : k, pagina: 1 })}>
            <${Icono} nombre=${ICONO_REGLA[k] ?? 'circle-help'} tamano=${16} /><span>${datos.reglas[k]}</span><strong>${formatoNumero(n)}</strong>
          </button></li>`)}</ul>`
          : html`<p class="seg-tenue">Ninguna regla frenó mensajes hoy.</p>`}
      </div>
    </section>` : html`<${Esqueleto} forma="indicadores" />`}
    <div class="seg-actividad__cuerpo">
      <section class="seg-actividad__registro" aria-label="Registro de pasos">
        <div class="seg-filtros">
          <${Segmentado} etiqueta="Qué mostrar" valor=${categoria} opciones=${CATEGORIAS} alCambiar=${(v) => ir({ categoria: v, pagina: 1 })} />
          <div class="seg-filtros__selectores">
            <${Selector} etiqueta="Periodo" etiquetaOculta=${true} valor=${periodo} opciones=${PERIODOS} alCambiar=${(v) => ir({ periodo: v, pagina: 1 })} />
            <${Selector} etiqueta="Regla" etiquetaOculta=${true} valor=${regla} marcador="Todas las reglas"
              opciones=${[{ valor: '', etiqueta: 'Todas las reglas' }, ...Object.entries(datos?.reglas ?? {}).map(([valor, etiqueta]) => ({ valor, etiqueta }))]}
              alCambiar=${(v) => ir({ regla: v, pagina: 1 })} />
          </div>
        </div>
        ${tabla()}
      </section>
      <${Tarjeta} titulo="Programado" subtitulo="Próximos pasos de los próximos 7 días" clase="seg-proximos">
        ${!datos ? html`<${Esqueleto} forma="lista" filas=${5} />`
          : !datos.proximos.length ? html`<p class="seg-tenue">No hay pasos programados en los próximos 7 días.</p>`
            : html`<ol class="seg-proximos__lista">${datos.proximos.slice(0, 12).map((p) => html`<li key=${p.inscripcionId} class="seg-proximos__elemento">
              <span class="seg-proximos__icono" aria-hidden="true"><${Icono} nombre=${TIPOS_PASO[p.paso.tipo]?.icono ?? 'circle'} tamano=${16} /></span>
              <span class="seg-proximos__textos">
                <a href=${`#/clientes/${p.cliente?.id}`}>${p.cliente?.nombre}</a>
                <span class="seg-tenue">${global ? `${p.seguimiento.nombre} · ` : ''}${p.paso.titulo}</span>
              </span>
              <span class="seg-proximos__cuando">${cuandoCorto(p.paso.instante)}</span>
            </li>`)}</ol>
            ${datos.totalProximos > 12 && html`<p class="seg-tenue seg-proximos__mas">y ${pluralizar(datos.totalProximos - 12, 'paso más', 'pasos más')} en la semana.</p>`}`}
      </${Tarjeta}>
    </div>
  </div>`;
}

