// @ts-check
// Campo de formulario (PV-04): texto, área, número, fecha, hora, teléfono (+57), moneda (COP), buscar y correo.
import { html } from '../../app/html.js';
import { useRef } from 'preact/hooks';
import { claseSi, usarId, formatoNumero } from '../util.js';
import { Icono } from '../iconos.js';

const TIPOS_HTML = { texto: 'text', numero: 'number', fecha: 'date', hora: 'time', telefono: 'tel', moneda: 'text', buscar: 'search', correo: 'email' };

/**
 * Envoltorio común de etiqueta, ayuda y error.
 * @param {{id: string, etiqueta: any, ayuda?: any, error?: any, requerido?: boolean, children: any, clase?: string, etiquetaOculta?: boolean}} p
 */
export function EnvoltorioCampo({ id, etiqueta, ayuda, error, requerido, children, clase, etiquetaOculta }) {
  return html`<div class=${claseSi('ui-campo', error && 'tiene-error', clase)}>
    <label class=${claseSi('ui-campo__etiqueta', etiquetaOculta && 'sr-only')} for=${id}>
      ${etiqueta}${requerido && html`<span class="ui-campo__requerido" aria-hidden="true"> *</span>`}
    </label>
    ${children}
    ${error
      ? html`<p class="ui-campo__error" id=${id + '-error'}><${Icono} nombre="circle-alert" tamano=${16} />${error}</p>`
      : ayuda && html`<p class="ui-campo__ayuda" id=${id + '-ayuda'}>${ayuda}</p>`}
  </div>`;
}

/**
 * @param {{etiqueta: any, tipo?: 'texto'|'area'|'numero'|'fecha'|'hora'|'telefono'|'moneda'|'buscar'|'correo',
 *   valor?: any, alCambiar?: (v: any) => void, ayuda?: any, error?: any, requerido?: boolean, deshabilitado?: boolean,
 *   marcador?: string, prefijo?: any, sufijo?: any, id?: string, etiquetaOculta?: boolean, filas?: number, clase?: string,
 *   [k: string]: any}} props
 */
export function Campo({
  etiqueta, tipo = 'texto', valor, alCambiar, ayuda, error, requerido, deshabilitado, marcador, prefijo, sufijo, id,
  etiquetaOculta, filas = 3, clase, ...resto
}) {
  const propio = usarId('campo');
  const cid = id || propio;
  const entrada = useRef(/** @type {HTMLInputElement|null} */ (null));
  const describe = error ? cid + '-error' : ayuda ? cid + '-ayuda' : undefined;
  const comunes = {
    id: cid, disabled: deshabilitado, required: requerido, placeholder: marcador,
    'aria-invalid': error ? 'true' : undefined, 'aria-describedby': describe,
  };

  if (tipo === 'area') {
    return html`<${EnvoltorioCampo} id=${cid} etiqueta=${etiqueta} ayuda=${ayuda} error=${error} requerido=${requerido} etiquetaOculta=${etiquetaOculta} clase=${clase}>
      <textarea class="ui-entrada ui-entrada--area" rows=${filas} ...${comunes} value=${valor ?? ''}
        onInput=${(e) => alCambiar?.(e.currentTarget.value)} ...${resto}></textarea>
    </${EnvoltorioCampo}>`;
  }

  let mostrado = valor ?? '';
  let pre = prefijo;
  let manejar = (e) => alCambiar?.(e.currentTarget.value);
  let extra = {};
  if (tipo === 'moneda') {
    pre = prefijo ?? '$';
    mostrado = valor == null || valor === '' ? '' : formatoNumero(Number(valor));
    extra = { inputmode: 'numeric', autocomplete: 'off' };
    manejar = (e) => {
      const el = e.currentTarget;
      const digitos = el.value.replace(/\D/g, '');
      const n = digitos ? Number(digitos) : null;
      el.value = n == null ? '' : formatoNumero(n);
      alCambiar?.(n);
    };
  } else if (tipo === 'telefono') {
    pre = prefijo ?? '+57';
    extra = { inputmode: 'tel', autocomplete: 'tel-national' };
    manejar = (e) => alCambiar?.(e.currentTarget.value.replace(/[^\d ]/g, ''));
  } else if (tipo === 'numero') {
    extra = { inputmode: 'decimal' };
    manejar = (e) => { const v = e.currentTarget.value; alCambiar?.(v === '' ? null : Number(v)); };
  }
  const buscar = tipo === 'buscar';
  return html`<${EnvoltorioCampo} id=${cid} etiqueta=${etiqueta} ayuda=${ayuda} error=${error} requerido=${requerido} etiquetaOculta=${etiquetaOculta} clase=${clase}>
    <div class=${claseSi('ui-entrada', 'ui-entrada--compuesta', deshabilitado && 'es-deshabilitado', buscar && 'ui-entrada--buscar')}>
      ${buscar && html`<span class="ui-entrada__adorno" aria-hidden="true"><${Icono} nombre="search" tamano=${16} /></span>`}
      ${pre != null && html`<span class="ui-entrada__adorno ui-entrada__prefijo" aria-hidden=${tipo === 'moneda' || tipo === 'telefono' ? 'true' : undefined}>${pre}</span>`}
      <input ref=${entrada} class="ui-entrada__control" type=${TIPOS_HTML[tipo] || 'text'} ...${comunes} ...${extra}
        value=${mostrado} onInput=${manejar} ...${resto} />
      ${buscar && valor && !deshabilitado && html`<button type="button" class="ui-entrada__limpiar" aria-label="Borrar búsqueda"
        onClick=${() => { alCambiar?.(''); entrada.current?.focus(); }}><${Icono} nombre="x" tamano=${16} /></button>`}
      ${sufijo != null && html`<span class="ui-entrada__adorno ui-entrada__sufijo">${sufijo}</span>`}
    </div>
  </${EnvoltorioCampo}>`;
}
