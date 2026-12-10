// @ts-check
// Estados de contenido (PV-04): vacío ilustrado, esqueleto, error con «Reintentar», SegunConsulta,
// aviso en línea o banner y barra de nivel de agua.
import { html } from '../../app/html.js';
import { claseSi, hrefDe, formatoPorcentaje } from '../util.js';
import { Icono } from '../iconos.js';
import { Boton } from './boton.js';
import { Ilustracion } from './ilustraciones.js';

/** @typedef {{etiqueta: string, alPulsar?: () => void, href?: string}} Accion */

/**
 * @param {{ilustracion: 'pecera'|'burbujas'|'pez-roca'|'manguera', titulo: string, texto?: any, accion?: Accion,
 *   accionSecundaria?: Accion, compacto?: boolean}} props
 */
export function Vacio({ ilustracion = 'pecera', titulo, texto, accion, accionSecundaria, compacto }) {
  return html`<div class=${claseSi('ui-vacio', compacto && 'ui-vacio--compacto')}>
    <${Ilustracion} nombre=${ilustracion} />
    <p class="ui-vacio__titulo">${titulo}</p>
    ${texto && html`<p class="ui-vacio__texto">${texto}</p>`}
    ${(accion || accionSecundaria) && html`<div class="ui-vacio__acciones">
      ${accion && html`<${Boton} variante="principal" href=${accion.href} alPulsar=${accion.alPulsar}>${accion.etiqueta}</${Boton}>`}
      ${accionSecundaria && html`<${Boton} variante="discreto" href=${accionSecundaria.href} alPulsar=${accionSecundaria.alPulsar}>${accionSecundaria.etiqueta}</${Boton}>`}
    </div>`}
  </div>`;
}

const anchos = ['72%', '54%', '86%', '63%', '78%', '48%', '69%', '58%'];

/**
 * @param {{forma: 'texto'|'tabla'|'tarjeta'|'lista'|'indicadores'|'grafico', filas?: number}} props
 */
export function Esqueleto({ forma = 'texto', filas = 3 }) {
  const n = Array.from({ length: filas }, (_, i) => i);
  const linea = (i, clase = 'ui-esqueleto--texto') => html`<span class=${'ui-esqueleto ' + clase} style=${`width:${anchos[i % anchos.length]}`}></span>`;
  let cuerpo;
  if (forma === 'tabla') {
    cuerpo = html`<div class="ui-esq-tabla">
      <div class="ui-esq-tabla__cabecera">${[0, 1, 2, 3].map((i) => html`<span class="ui-esqueleto ui-esqueleto--texto" style=${`width:${[30, 22, 18, 14][i]}%`}></span>`)}</div>
      ${n.map((i) => html`<div class="ui-esq-tabla__fila">
        <span class="ui-esqueleto ui-esqueleto--circulo"></span>${linea(i)}${linea(i + 3)}${linea(i + 5)}
      </div>`)}
    </div>`;
  } else if (forma === 'lista') {
    cuerpo = html`<div class="ui-esq-lista">${n.map((i) => html`<div class="ui-esq-lista__fila">
      <span class="ui-esqueleto ui-esqueleto--circulo"></span><span class="ui-esq-lista__textos">${linea(i)}${linea(i + 4, 'ui-esqueleto--fino')}</span>
    </div>`)}</div>`;
  } else if (forma === 'indicadores') {
    cuerpo = html`<div class="ui-esq-indicadores">${[0, 1, 2, 3].map(() => html`<div class="ui-indicador es-cargando">
      <span class="ui-esqueleto ui-esqueleto--texto" style="width:45%"></span><span class="ui-esqueleto ui-esqueleto--cifra"></span><span class="ui-esqueleto ui-esqueleto--texto" style="width:70%"></span>
    </div>`)}</div>`;
  } else if (forma === 'grafico') {
    cuerpo = html`<div class="ui-esq-grafico">
      ${linea(1)}
      <div class="ui-esq-grafico__barras">${[46, 62, 38, 74, 58, 86, 66, 52, 80, 70].map((h) => html`<span class="ui-esqueleto" style=${`height:${h}%`}></span>`)}</div>
    </div>`;
  } else if (forma === 'tarjeta') {
    cuerpo = html`<div class="ui-esq-tarjeta">${linea(5)}<span class="ui-esqueleto ui-esqueleto--bloque"></span>${n.map((i) => linea(i))}</div>`;
  } else {
    cuerpo = html`<div class="ui-esq-texto">${n.map((i) => linea(i))}</div>`;
  }
  return html`<div class="ui-esqueleto-grupo" aria-busy="true" aria-live="polite"><span class="sr-only">Cargando</span>${cuerpo}</div>`;
}

/** Error de carga con causa y salida. @param {{mensaje?: string, alReintentar?: () => void, titulo?: string}} props */
export function ErrorCarga({ mensaje, alReintentar, titulo = 'No se pudo cargar esta información' }) {
  return html`<div class="ui-error-carga" role="alert">
    <span class="ui-error-carga__icono"><${Icono} nombre="cloud-off" tamano=${24} /></span>
    <div class="ui-error-carga__textos">
      <p class="ui-error-carga__titulo">${titulo}</p>
      ${mensaje && html`<p class="ui-error-carga__texto">${mensaje}</p>`}
    </div>
    ${alReintentar && html`<${Boton} icono="refresh-cw" alPulsar=${alReintentar}>Reintentar</${Boton}>`}
  </div>`;
}

/**
 * Resuelve carga, error y vacío de una consulta de `usarConsulta` de forma uniforme.
 * @param {{consulta: any, vacio?: any, esVacio?: (d: any) => boolean, esqueleto?: any, children: (datos: any) => any}} props
 */
export function SegunConsulta({ consulta, vacio, esVacio, esqueleto, children }) {
  const estado = consulta?.estado?.value ?? 'cargando';
  const datos = consulta?.datos?.value;
  if (estado === 'error') {
    const e = consulta.error?.value;
    return html`<${ErrorCarga} mensaje=${e?.mensaje} alReintentar=${() => consulta.recargar?.()} />`;
  }
  if (estado === 'cargando' && datos == null) {
    if (!consulta?.lento?.value) return html`<div class="ui-espera" aria-busy="true"></div>`;
    return esqueleto || html`<${Esqueleto} forma="lista" filas=${4} />`;
  }
  const vacia = esVacio ? esVacio(datos)
    : datos == null || (Array.isArray(datos) && !datos.length) || (Array.isArray(datos?.elementos) && !datos.elementos.length);
  if (vacia && vacio) return vacio;
  const hijo = Array.isArray(children) ? children[0] : children;
  return typeof hijo === 'function' ? hijo(datos) : hijo;
}

/**
 * @param {{tono: 'info'|'exito'|'aviso'|'peligro', variante?: 'linea'|'banner', titulo?: any, children?: any,
 *   accion?: Accion, alCerrar?: () => void}} props
 */
export function Aviso({ tono = 'info', variante = 'linea', titulo, children, accion, alCerrar }) {
  const icono = { info: 'info', exito: 'circle-check', aviso: 'triangle-alert', peligro: 'octagon-alert' }[tono];
  const urgente = tono === 'peligro' || tono === 'aviso';
  return html`<div class=${claseSi('ui-aviso', `ui-aviso--${tono}`, `ui-aviso--${variante}`)} role=${urgente ? 'alert' : 'status'}>
    <${Icono} nombre=${icono} tamano=${20} clase="ui-aviso__icono" />
    <div class="ui-aviso__textos">
      ${titulo && html`<p class="ui-aviso__titulo">${titulo}</p>`}
      ${children && html`<div class="ui-aviso__texto">${children}</div>`}
    </div>
    ${accion && html`<${Boton} tamano="sm" variante=${variante === 'banner' ? 'secundario' : 'discreto'} href=${accion.href} alPulsar=${accion.alPulsar} clase="ui-aviso__accion">${accion.etiqueta}</${Boton}>`}
    ${alCerrar && html`<button type="button" class="ui-aviso__cerrar" aria-label="Cerrar aviso" onClick=${alCerrar}><${Icono} nombre="x" tamano=${16} /></button>`}
  </div>`;
}

/**
 * Barra de nivel de agua: el borde de avance es una onda. Determinada (0..1), indeterminada (null) o fallo.
 * `enCurso` mueve la onda mientras un trabajo avanza (sincronización, envío); en reposo queda quieta.
 * @param {{valor: number|null, estado?: 'normal'|'fallo', etiqueta: string, texto?: any, tamano?: 'sm'|'md', enCurso?: boolean}} props
 */
export function NivelAgua({ valor, estado = 'normal', etiqueta, texto, tamano = 'md', enCurso }) {
  const indeterminado = valor == null;
  const v = indeterminado ? 0 : Math.max(0, Math.min(1, valor));
  const porcentaje = formatoPorcentaje(v);
  return html`<div class=${claseSi('ui-nivel', `ui-nivel--${tamano}`, indeterminado && 'es-indeterminado', enCurso && estado !== 'fallo' && 'en-curso', estado === 'fallo' && 'es-fallo', !indeterminado && v >= 1 && 'esta-lleno')}>
    <div class="ui-nivel__cabecera">
      <span class="ui-nivel__etiqueta">${etiqueta}</span>
      ${estado === 'fallo'
        ? html`<span class="ui-nivel__valor ui-nivel__valor--fallo"><${Icono} nombre="circle-x" tamano=${16} />Detenido</span>`
        : !indeterminado && html`<span class="ui-nivel__valor">${porcentaje}</span>`}
    </div>
    <div class="ui-nivel__pista" role="progressbar" aria-label=${etiqueta}
      aria-valuemin=${indeterminado ? undefined : 0} aria-valuemax=${indeterminado ? undefined : 100}
      aria-valuenow=${indeterminado ? undefined : Math.round(v * 100)} aria-valuetext=${estado === 'fallo' ? `Detenido en ${porcentaje}` : indeterminado ? 'En curso' : porcentaje}>
      <div class="ui-nivel__agua" style=${indeterminado ? undefined : `--ui-nivel:${v}`}>
        <span class="ui-nivel__onda" aria-hidden="true"></span>
      </div>
    </div>
    ${texto && html`<p class="ui-nivel__texto" aria-live="polite">${texto}</p>`}
  </div>`;
}
