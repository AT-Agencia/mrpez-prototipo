// @ts-check
/**
 * Presentación y edición de reglas (PV-20). Cada regla: nombre, ayuda de una línea, control según su
 * tipo, validación por rango, «Restablecer recomendado» y quién la cambió. Las reglas fijas se muestran
 * con su explicación y sin control. Guardar pide confirmación, avisa que rige desde ahora y deja motivo.
 */
import { html } from '../../app/html.js';
import { useState, useEffect, useMemo } from 'preact/hooks';
import { usarConsulta, api, instante } from '../../app/api.js';
import { POR_CLAVE, validarAjuste } from '../../contratos/ajustes.js';
import { formatoFecha, formatoHora, formatoNumero } from '../../nucleo/formato.js';
import {
  Boton, Campo, Selector, Interruptor, Segmentado, Chip, Icono, Tarjeta, Aviso, Dialogo, Esqueleto, ErrorCarga,
  notificar, claseSi,
} from '../../ui/index.js';
import { PAGINAS_REGLAS, REGLAS_OCULTAS, DIAS_SEMANA, resumirValor, etiquetaCampo, unidadCampo, conUnidad } from './secciones.js';
import { puedo } from './comun.js';

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
/** @param {any} a @param {any} b */
export const iguales = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const clonar = (v) => (v !== null && typeof v === 'object' ? structuredClone(v) : v);

/** Reglas que se muestran con otro texto para el valor fijo. */
const FIJOS_LEGIBLES = {
  'tienda.zonaHoraria': 'Hora de Colombia (UTC −5), sin horario de verano',
  'whatsapp.ventanaHoras': '24 horas desde el último mensaje del cliente',
  'consentimiento.propositos': 'Mensajes de servicio y promociones, por separado',
  'consentimiento.nivelesBaja': 'Solo promociones, o todo',
};

// ─────────────────────────────────────────────────────────────────────────────
// Validación de un valor en edición (rango del contrato y campos compuestos)
// ─────────────────────────────────────────────────────────────────────────────

/** @param {any} v */
const vacioONoNumero = (v) => typeof v === 'number' && !Number.isFinite(v);

/**
 * Mensaje de error de un valor en edición, o `null`.
 * @param {string} clave @param {any} valor
 */
export function errorDe(clave, valor) {
  const def = POR_CLAVE.get(clave);
  if (!def) return null;
  if (['entero', 'porcentaje', 'pesos'].includes(def.tipo) && (valor === null || valor === undefined)) return 'Escribe un número.';
  const r = validarAjuste(clave, valor);
  if (!r.ok) {
    if (def.rango && /entre/.test(r.error)) return `Debe estar entre ${formatoNumero(def.rango.min)} y ${conUnidad(def.rango.max, def.unidad || (def.tipo === 'porcentaje' ? '%' : ''))}.`;
    return `${r.error}.`;
  }
  if (def.tipo === 'objeto') return errorObjeto(clave, valor);
  if (def.tipo === 'lista-hora' && !valor.length) return 'Añade al menos una hora.';
  return null;
}

/** @param {string} clave @param {any} v @returns {string|null} */
function errorObjeto(clave, v) {
  const visitar = (x, campo = '') => {
    if (x === null) return campo === 'hastaLitros' ? null : 'Completa todos los campos.';
    if (typeof x === 'number') return Number.isInteger(x) && x >= (campo === 'minutos' ? -600 : 0) ? null : 'Usa números enteros sin decimales.';
    if (typeof x === 'string') return x.trim() ? null : 'Completa todos los campos.';
    if (Array.isArray(x)) return x.length ? x.map((y) => visitar(y, campo)).find(Boolean) ?? null : 'Añade al menos un valor.';
    if (typeof x === 'object') return Object.entries(x).map(([k, y]) => visitar(y, k)).find(Boolean) ?? null;
    return null;
  };
  const e = visitar(v);
  if (e) return e;
  if (v && typeof v === 'object' && 'inicio' in v && 'fin' in v && v.inicio >= v.fin) return 'La hora final debe ser posterior a la inicial.';
  if (clave === 'horarios.turnos' && (v.manana.inicio >= v.manana.fin || v.tarde.inicio >= v.tarde.fin)) return 'Cada turno debe terminar después de empezar.';
  if (clave === 'segmentos.inactividadDias' && v.activo >= v.inactivo) return '«Inactivo desde» debe ser mayor que «Activo hasta».';
  if (clave === 'agenda.ajustePorLitros') {
    const tramos = v.filter((t) => t.hastaLitros != null).map((t) => t.hastaLitros);
    if (tramos.some((l, i) => i && l <= tramos[i - 1])) return 'Ordena los tramos de menor a mayor tamaño.';
    if (v[v.length - 1].hastaLitros != null) return 'El último tramo debe cubrir los acuarios más grandes.';
  }
  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Editores por tipo
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Lista editable de textos, horas o números como fichas con «Quitar» y un campo para añadir.
 * @param {{etiqueta:string, valores:any[], tipo:'texto'|'hora'|'entero', unidad?:string, alCambiar:(v:any[])=>void, deshabilitado?:boolean}} p
 */
function EditorLista({ etiqueta, valores = [], tipo, unidad, alCambiar, deshabilitado }) {
  const [nuevo, setNuevo] = useState(tipo === 'hora' ? '' : '');
  const [aviso, setAviso] = useState('');
  const mostrar = (v) => (tipo === 'hora' ? formatoHora(v) : tipo === 'entero' ? (unidad ? conUnidad(v, unidad) : formatoNumero(v)) : v);
  const anadir = () => {
    let v = tipo === 'entero' ? Number(nuevo) : String(nuevo).trim();
    if (tipo === 'texto' && etiqueta.toLowerCase().includes('palabras')) v = String(v).toUpperCase();
    if (tipo === 'entero' && (!Number.isInteger(v) || v < 0)) { setAviso('Escribe un número entero.'); return; }
    if (tipo === 'hora' && !HORA.test(String(v))) { setAviso('Elige una hora.'); return; }
    if (tipo === 'texto' && !v) return;
    if (valores.some((x) => String(x).toLowerCase() === String(v).toLowerCase())) { setAviso('Ya está en la lista.'); return; }
    const lista = [...valores, v];
    if (tipo !== 'texto') lista.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    alCambiar(lista);
    setNuevo('');
    setAviso('');
  };
  return html`<div class="aju-lista">
    <ul class="aju-lista__fichas" aria-label=${etiqueta}>
      ${valores.map((v, i) => html`<li class="aju-ficha" key=${String(v) + i}>
        <span>${mostrar(v)}</span>
        ${!deshabilitado && html`<button type="button" class="aju-ficha__quitar" aria-label=${`Quitar ${mostrar(v)}`}
          onClick=${() => alCambiar(valores.filter((_, j) => j !== i))}><${Icono} nombre="x" tamano=${16} /></button>`}
      </li>`)}
      ${!valores.length && html`<li class="aju-lista__vacia">Sin elementos</li>`}
    </ul>
    ${!deshabilitado && html`<div class="aju-lista__anadir" onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); anadir(); } }}>
      <${Campo} etiqueta=${`Añadir a ${etiqueta.toLowerCase()}`} etiquetaOculta tipo=${tipo === 'hora' ? 'hora' : tipo === 'entero' ? 'numero' : 'texto'}
        valor=${nuevo} alCambiar=${(v) => { setNuevo(v ?? ''); setAviso(''); }} marcador=${tipo === 'texto' ? 'Escribe y pulsa Añadir' : undefined}
        sufijo=${tipo === 'entero' ? unidad : undefined} error=${aviso || undefined} />
      <${Boton} icono="plus" tamano="md" alPulsar=${anadir}>Añadir</${Boton}>
    </div>`}
  </div>`;
}

/**
 * Número con unidad. Con un rango de hasta cuatro valores se elige con un control segmentado.
 * @param {{etiqueta:string, valor:any, unidad?:string, rango?:{min:number,max:number}, alCambiar:(v:any)=>void, deshabilitado?:boolean, error?:string|null, moneda?:boolean, minimo?:number}} p
 */
function EditorNumero({ etiqueta, valor, unidad = '', rango, alCambiar, deshabilitado, error, moneda, minimo }) {
  if (rango && rango.max - rango.min <= 3 && rango.max > rango.min) {
    const opciones = [];
    for (let n = rango.min; n <= rango.max; n++) opciones.push({ valor: n, etiqueta: formatoNumero(n) });
    return html`<div class="aju-segmentado">
      <${Segmentado} etiqueta=${etiqueta} opciones=${opciones} valor=${valor} alCambiar=${alCambiar} deshabilitado=${deshabilitado} />
      ${unidad && html`<span class="aju-unidad">${unidad}</span>`}
    </div>`;
  }
  const ayuda = rango ? `Entre ${formatoNumero(rango.min)} y ${conUnidad(rango.max, unidad === 'pesos' ? 'pesos' : unidad)}` : undefined;
  return html`<${Campo} etiqueta=${etiqueta} etiquetaOculta tipo=${moneda ? 'moneda' : 'numero'} valor=${valor}
    alCambiar=${(v) => alCambiar(v === null || v === '' ? null : vacioONoNumero(Number(v)) ? null : Number(v))}
    sufijo=${moneda ? undefined : unidad || undefined} deshabilitado=${deshabilitado} error=${error || undefined} ayuda=${ayuda}
    min=${rango?.min ?? minimo} max=${rango?.max} step="1" clase="aju-numero" />`;
}

/** @param {{etiqueta:string, valor:{inicio:string, fin:string}, alCambiar:(v:any)=>void, deshabilitado?:boolean}} p */
function EditorFranja({ etiqueta, valor, alCambiar, deshabilitado }) {
  return html`<div class="aju-franja" role="group" aria-label=${etiqueta}>
    <${Campo} etiqueta="Desde" tipo="hora" valor=${valor?.inicio} alCambiar=${(v) => alCambiar({ ...valor, inicio: v })} deshabilitado=${deshabilitado} />
    <span class="aju-franja__a" aria-hidden="true">a</span>
    <${Campo} etiqueta="Hasta" tipo="hora" valor=${valor?.fin} alCambiar=${(v) => alCambiar({ ...valor, fin: v })} deshabilitado=${deshabilitado} />
  </div>`;
}

const INICIO_DIA = 6 * 60;
const FIN_DIA = 21 * 60;
const minutos = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
const posicion = (h) => Math.max(0, Math.min(1, (minutos(h) - INICIO_DIA) / (FIN_DIA - INICIO_DIA))) * 100;

/**
 * Semana visual de 6:00 a. m. a 9:00 p. m.: cada día con sus franjas. Domingos y días sin franja, «sin envío».
 * @param {{valor:any, etiqueta:string, vacio?:string, festivos?:boolean}} p
 */
export function LineaSemanal({ valor, etiqueta, vacio = 'Sin envíos', festivos }) {
  const marcas = [6, 9, 12, 15, 18, 21];
  return html`<figure class="aju-semana" aria-label=${etiqueta}>
    <div class="aju-semana__regla" aria-hidden="true">
      <span></span>
      <div class="aju-semana__marcas">${marcas.map((h) => html`<span style=${`left:${((h * 60 - INICIO_DIA) / (FIN_DIA - INICIO_DIA)) * 100}%`}>${h === 12 ? '12 m.' : `${h % 12 || 12} ${h < 12 ? 'a. m.' : 'p. m.'}`}</span>`)}</div>
    </div>
    <ul class="aju-semana__dias">
      ${DIAS_SEMANA.map((d) => {
        const tramos = valor?.[d.valor] || [];
        const texto = tramos.length ? tramos.map(([a, b]) => `${formatoHora(a)} a ${formatoHora(b)}`).join(' y ') : vacio;
        return html`<li class=${claseSi('aju-semana__dia', !tramos.length && 'es-cerrado')} key=${d.valor}>
          <span class="aju-semana__nombre">${d.corto}</span>
          <span class="aju-semana__pista">
            ${tramos.map(([a, b]) => html`<span class="aju-semana__tramo" style=${`left:${posicion(a)}%;width:${posicion(b) - posicion(a)}%`}></span>`)}
            ${!tramos.length && html`<span class="aju-semana__sin">${vacio}</span>`}
          </span>
          <span class="sr-only">${d.largo}: ${texto}</span>
        </li>`;
      })}
    </ul>
    ${festivos && html`<figcaption class="aju-semana__nota"><${Icono} nombre="calendar-x" tamano=${16} />En los festivos de Colombia tampoco sale publicidad.</figcaption>`}
  </figure>`;
}

/** Editor de un horario semanal con tramos por día. @param {{valor:any, alCambiar:(v:any)=>void, deshabilitado?:boolean}} p */
function EditorSemana({ valor, alCambiar, deshabilitado }) {
  const cambiarDia = (dia, tramos) => alCambiar({ ...valor, [dia]: tramos });
  return html`<div class="aju-editor-semana">
    <${LineaSemanal} valor=${valor} etiqueta="Vista de la semana" vacio="Sin jornada" />
    <ul class="aju-editor-semana__dias">
      ${DIAS_SEMANA.map((d) => {
        const tramos = valor?.[d.valor] || [];
        return html`<li class="aju-editor-semana__dia" key=${d.valor}>
          <span class="aju-editor-semana__nombre">${d.largo}</span>
          <div class="aju-editor-semana__tramos">
            ${tramos.map(([a, b], i) => html`<div class="aju-editor-semana__tramo" key=${i}>
              <${Campo} etiqueta=${`Inicio ${d.largo} tramo ${i + 1}`} etiquetaOculta tipo="hora" valor=${a} deshabilitado=${deshabilitado}
                alCambiar=${(v) => cambiarDia(d.valor, tramos.map((t, j) => (j === i ? [v, t[1]] : t)))} />
              <span aria-hidden="true">a</span>
              <${Campo} etiqueta=${`Fin ${d.largo} tramo ${i + 1}`} etiquetaOculta tipo="hora" valor=${b} deshabilitado=${deshabilitado}
                alCambiar=${(v) => cambiarDia(d.valor, tramos.map((t, j) => (j === i ? [t[0], v] : t)))} />
              ${!deshabilitado && html`<${Boton} variante="discreto" tamano="sm" soloIcono icono="x" etiqueta=${`Quitar tramo ${i + 1} del ${d.largo}`}
                alPulsar=${() => cambiarDia(d.valor, tramos.filter((_, j) => j !== i))} />`}
            </div>`)}
            ${!tramos.length && html`<span class="aju-editor-semana__libre">Sin jornada</span>`}
          </div>
          ${!deshabilitado && tramos.length < 3 && html`<${Boton} variante="discreto" tamano="sm" icono="plus"
            alPulsar=${() => cambiarDia(d.valor, [...tramos, tramos.length ? [tramos[tramos.length - 1][1] < '18:00' ? '14:00' : '08:00', '18:00'] : ['08:00', '12:00']])}>Tramo</${Boton}>`}
        </li>`;
      })}
    </ul>
  </div>`;
}

/** Tramos de duración por tamaño del acuario. @param {{clave:string, valor:any[], alCambiar:(v:any)=>void, deshabilitado?:boolean}} p */
function EditorTramosLitros({ valor, alCambiar, deshabilitado }) {
  const cambiar = (i, campo, v) => alCambiar(valor.map((t, j) => (j === i ? { ...t, [campo]: v } : t)));
  return html`<table class="aju-tramos">
    <thead><tr><th scope="col">Tamaño del acuario</th><th scope="col">Ajuste a la duración</th></tr></thead>
    <tbody>
      ${valor.map((t, i) => html`<tr key=${i}>
        <td>${t.hastaLitros == null
          ? html`<span class="aju-tramos__fijo">Más de ${formatoNumero(valor[i - 1]?.hastaLitros ?? 0)} L</span>`
          : html`<${Campo} etiqueta=${`Hasta cuántos litros, tramo ${i + 1}`} etiquetaOculta tipo="numero" valor=${t.hastaLitros} prefijo="Hasta" sufijo="L"
              deshabilitado=${deshabilitado} alCambiar=${(v) => cambiar(i, 'hastaLitros', v)} min="1" />`}</td>
        <td><${Campo} etiqueta=${`Minutos que se suman o restan, tramo ${i + 1}`} etiquetaOculta tipo="numero" valor=${t.minutos} sufijo="min"
          deshabilitado=${deshabilitado} alCambiar=${(v) => cambiar(i, 'minutos', v)} step="5" /></td>
      </tr>`)}
    </tbody>
  </table>`;
}

/**
 * Editor genérico de reglas compuestas: un campo por propiedad con su etiqueta y unidad.
 * @param {{clave:string, valor:any, alCambiar:(v:any)=>void, deshabilitado?:boolean}} p
 */
function EditorObjeto({ clave, valor, alCambiar, deshabilitado }) {
  if (clave === 'agenda.ajustePorLitros') return html`<${EditorTramosLitros} clave=${clave} valor=${valor} alCambiar=${alCambiar} deshabilitado=${deshabilitado} />`;
  if (Array.isArray(valor)) {
    // Lista de objetos (equivalencias de serie): una fila por elemento.
    return html`<div class="aju-filas">${valor.map((fila, i) => html`<div class="aju-filas__fila" key=${i}>
      <${EditorObjeto} clave=${clave} valor=${fila} deshabilitado=${deshabilitado} alCambiar=${(v) => alCambiar(valor.map((x, j) => (j === i ? v : x)))} />
    </div>`)}</div>`;
  }
  if ('inicio' in valor && 'fin' in valor && Object.keys(valor).length === 2) {
    return html`<${EditorFranja} etiqueta="Franja" valor=${valor} alCambiar=${alCambiar} deshabilitado=${deshabilitado} />`;
  }
  const campos = Object.entries(valor);
  const cambiar = (k, v) => alCambiar({ ...valor, [k]: v });
  return html`<div class="aju-campos">
    ${campos.map(([k, v]) => {
      const etiqueta = etiquetaCampo(clave, k);
      const unidad = unidadCampo(clave, k);
      if (typeof v === 'boolean') return html`<div class="aju-campos__campo aju-campos__campo--interruptor" key=${k}><${Interruptor} etiqueta=${etiqueta} activo=${v} alCambiar=${(x) => cambiar(k, x)} deshabilitado=${deshabilitado} /></div>`;
      if (typeof v === 'number' || v === null) {
        return html`<div class="aju-campos__campo" key=${k}>
          <${Campo} etiqueta=${etiqueta} tipo=${unidad === 'pesos' ? 'moneda' : 'numero'} valor=${v} sufijo=${unidad && unidad !== 'pesos' ? unidad : undefined}
            deshabilitado=${deshabilitado} min="0" step="1" alCambiar=${(x) => cambiar(k, x === null || x === '' ? null : Number(x))} />
        </div>`;
      }
      if (typeof v === 'string' && HORA.test(v)) return html`<div class="aju-campos__campo" key=${k}><${Campo} etiqueta=${etiqueta} tipo="hora" valor=${v} deshabilitado=${deshabilitado} alCambiar=${(x) => cambiar(k, x)} /></div>`;
      if (typeof v === 'string' && DIAS_SEMANA.some((d) => d.valor === v)) {
        return html`<div class="aju-campos__campo" key=${k}><${Selector} etiqueta=${etiqueta} valor=${v} deshabilitado=${deshabilitado}
          opciones=${DIAS_SEMANA.map((d) => ({ valor: d.valor, etiqueta: d.largo.charAt(0).toUpperCase() + d.largo.slice(1) }))} alCambiar=${(x) => cambiar(k, x)} /></div>`;
      }
      if (clave === 'reportes.encuesta' && k === 'alertaSi') {
        return html`<div class="aju-campos__campo" key=${k}><${Selector} etiqueta=${etiqueta} valor=${v} deshabilitado=${deshabilitado}
          opciones=${valor.opciones.map((o) => ({ valor: o, etiqueta: o }))} alCambiar=${(x) => cambiar(k, x)} /></div>`;
      }
      if (clave === 'segmentos.rfm' && k === 'monto') return html`<div class="aju-campos__campo" key=${k}><p class="aju-campos__fijo"><span>${etiqueta}</span>Por terciles del gasto de 12 meses</p></div>`;
      if (clave === 'resultados.resumenSemanal' && k === 'canal') return html`<div class="aju-campos__campo" key=${k}><p class="aju-campos__fijo"><span>${etiqueta}</span>Correo de la tienda</p></div>`;
      if (typeof v === 'string') return html`<div class="aju-campos__campo" key=${k}><${Campo} etiqueta=${etiqueta} valor=${v} deshabilitado=${deshabilitado} alCambiar=${(x) => cambiar(k, x)} /></div>`;
      if (Array.isArray(v)) {
        const tipo = v.every((x) => typeof x === 'number') ? 'entero' : 'texto';
        return html`<div class="aju-campos__campo aju-campos__campo--ancho" key=${k}>
          <p class="aju-campos__etiqueta">${etiqueta}</p>
          <${EditorLista} etiqueta=${etiqueta} valores=${v} tipo=${tipo} unidad=${unidad} deshabilitado=${deshabilitado} alCambiar=${(x) => cambiar(k, x)} />
        </div>`;
      }
      if (v && typeof v === 'object') {
        return html`<fieldset class="aju-campos__grupo" key=${k}><legend>${etiqueta}</legend>
          <${EditorObjeto} clave=${clave} valor=${v} deshabilitado=${deshabilitado} alCambiar=${(x) => cambiar(k, x)} />
        </fieldset>`;
      }
      return null;
    })}
  </div>`;
}

/** Opciones como tarjetas de radio (para textos largos). @param {{nombre:string, etiqueta:string, opciones:{valor:string, etiqueta:string}[], valor:string, alCambiar:(v:string)=>void, deshabilitado?:boolean}} p */
function EditorOpciones({ nombre, etiqueta, opciones, valor, alCambiar, deshabilitado }) {
  if (opciones.length > 4) {
    return html`<${Selector} etiqueta=${etiqueta} etiquetaOculta opciones=${opciones} valor=${valor} alCambiar=${alCambiar} deshabilitado=${deshabilitado} />`;
  }
  return html`<fieldset class="aju-opciones"><legend class="sr-only">${etiqueta}</legend>
    ${opciones.map((o) => html`<label class=${claseSi('aju-opcion', o.valor === valor && 'esta-elegida')} key=${o.valor}>
      <input type="radio" name=${nombre} value=${o.valor} checked=${o.valor === valor} disabled=${deshabilitado} onChange=${() => alCambiar(o.valor)} />
      <span>${o.etiqueta}</span>
    </label>`)}
  </fieldset>`;
}

/**
 * Control adecuado al tipo de la regla.
 * @param {{clave:string, valor:any, alCambiar:(v:any)=>void, deshabilitado?:boolean, error?:string|null}} p
 */
export function EditorValor({ clave, valor, alCambiar, deshabilitado, error }) {
  const def = /** @type {any} */ (POR_CLAVE.get(clave));
  switch (def.tipo) {
    case 'entero': case 'porcentaje': case 'pesos':
      return html`<${EditorNumero} etiqueta=${def.etiqueta} valor=${valor} unidad=${def.tipo === 'pesos' ? 'pesos' : def.unidad || (def.tipo === 'porcentaje' ? '%' : '')}
        rango=${def.rango} alCambiar=${alCambiar} deshabilitado=${deshabilitado} error=${error} moneda=${def.tipo === 'pesos'} />`;
    case 'hora': return html`<${Campo} etiqueta=${def.etiqueta} etiquetaOculta tipo="hora" valor=${valor} alCambiar=${alCambiar} deshabilitado=${deshabilitado} error=${error || undefined} clase="aju-hora" />`;
    case 'texto': return html`<${Campo} etiqueta=${def.etiqueta} etiquetaOculta valor=${valor} alCambiar=${alCambiar} deshabilitado=${deshabilitado} error=${error || undefined} />`;
    case 'opcion': return html`<${EditorOpciones} nombre=${'opcion-' + clave} etiqueta=${def.etiqueta} opciones=${def.opciones} valor=${valor} alCambiar=${alCambiar} deshabilitado=${deshabilitado} />`;
    case 'lista-texto': return html`<${EditorLista} etiqueta=${def.etiqueta} valores=${valor} tipo="texto" alCambiar=${alCambiar} deshabilitado=${deshabilitado} />`;
    case 'lista-hora': return html`<${EditorLista} etiqueta=${def.etiqueta} valores=${valor} tipo="hora" alCambiar=${alCambiar} deshabilitado=${deshabilitado} />`;
    case 'lista-entero': return html`<${EditorLista} etiqueta=${def.etiqueta} valores=${valor} tipo="entero" unidad=${def.unidad || (clave.endsWith('Dias') ? 'días' : '')} alCambiar=${alCambiar} deshabilitado=${deshabilitado} />`;
    case 'franja': return html`<${EditorFranja} etiqueta=${def.etiqueta} valor=${valor} alCambiar=${alCambiar} deshabilitado=${deshabilitado} />`;
    case 'horario-semanal': return html`<${EditorSemana} valor=${valor} alCambiar=${alCambiar} deshabilitado=${deshabilitado} />`;
    case 'objeto': return html`<${EditorObjeto} clave=${clave} valor=${valor} alCambiar=${alCambiar} deshabilitado=${deshabilitado} />`;
    default: return html`<span>${resumirValor(clave, valor)}</span>`;
  }
}

/** Tipos que ocupan todo el ancho bajo el nombre de la regla. */
const ANCHOS = new Set(['horario-semanal', 'objeto', 'lista-texto', 'lista-entero', 'lista-hora', 'opcion']);

// ─────────────────────────────────────────────────────────────────────────────
// Fila de una regla
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @param {{entrada:any, valor:any, alCambiar:(v:any)=>void, puedeEditar:boolean, nombres:Map<string,string>, error?:string|null, resaltada?:boolean}} p
 */
export function FilaRegla({ entrada, valor, alCambiar, puedeEditar, nombres, error, resaltada }) {
  const def = entrada.definicion;
  const modificada = !iguales(valor, entrada.valor);
  const esRecomendado = iguales(valor, def.defecto);
  const fija = !def.editable;
  const ancha = ANCHOS.has(def.tipo) && !(def.tipo === 'opcion' && def.opciones.length > 4);
  const id = `regla-${def.clave.replace(/\./g, '-')}`;
  const quien = entrada.cambiadoPor ? nombres.get(entrada.cambiadoPor) : null;
  const meta = fija ? null
    : !entrada.porDefecto
      ? html`<span>Cambiada${quien ? ` por ${quien}` : ''}${entrada.cambiadoEn ? ` el ${formatoFecha(entrada.cambiadoEn)}` : ''}</span><span>Recomendado: ${resumirValor(def.clave, def.defecto)}</span>`
      : html`<span class="aju-regla__recomendado"><${Icono} nombre="circle-check" tamano=${16} />Valor recomendado</span>`;

  if (def.tipo === 'booleano' && !fija) {
    return html`<div id=${id} class=${claseSi('aju-regla', 'aju-regla--interruptor', modificada && 'es-modificada', resaltada && 'es-resaltada')}>
      <${Interruptor} etiqueta=${def.etiqueta} descripcion=${def.ayuda} activo=${!!valor} alCambiar=${alCambiar} deshabilitado=${!puedeEditar} />
      <div class="aju-regla__pie">
        <p class="aju-regla__meta">${modificada ? html`<span class="aju-regla__sin-guardar">Sin guardar</span>` : meta}</p>
        ${puedeEditar && !esRecomendado && html`<${Boton} variante="discreto" tamano="sm" icono="rotate-ccw" alPulsar=${() => alCambiar(clonar(def.defecto))}>Restablecer recomendado</${Boton}>`}
      </div>
    </div>`;
  }

  return html`<div id=${id} class=${claseSi('aju-regla', ancha && 'aju-regla--ancha', fija && 'es-fija', modificada && 'es-modificada', resaltada && 'es-resaltada')}>
    <div class="aju-regla__texto">
      <p class="aju-regla__nombre">${def.etiqueta}${fija && html`<${Chip} icono="lock" tono="neutro">Regla fija</${Chip}>`}</p>
      <p class="aju-regla__ayuda">${def.ayuda}</p>
    </div>
    <div class="aju-regla__control">
      ${fija
        ? (def.clave === 'horarios.publicidad'
          ? html`<${LineaSemanal} valor=${valor} etiqueta="Horario legal para publicidad" festivos />`
          : html`<p class="aju-regla__fijo">${FIJOS_LEGIBLES[def.clave] ?? resumirValor(def.clave, valor)}</p>`)
        : html`<${EditorValor} clave=${def.clave} valor=${valor} alCambiar=${alCambiar} deshabilitado=${!puedeEditar} error=${error} />`}
      ${error && !['entero', 'porcentaje', 'pesos', 'hora', 'texto'].includes(def.tipo) && html`<p class="aju-regla__error" role="alert"><${Icono} nombre="circle-alert" tamano=${16} />${error}</p>`}
    </div>
    ${!fija && html`<div class="aju-regla__pie">
      <p class="aju-regla__meta">${modificada ? html`<span class="aju-regla__sin-guardar">Sin guardar</span>` : meta}</p>
      ${puedeEditar && !esRecomendado && html`<${Boton} variante="discreto" tamano="sm" icono="rotate-ccw" alPulsar=${() => alCambiar(clonar(def.defecto))}>Restablecer recomendado</${Boton}>`}
    </div>`}
  </div>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Bloque de reglas con borrador, barra de guardado y confirmación
// ─────────────────────────────────────────────────────────────────────────────

/** «lunes 7 de diciembre, 8:30 a. m.» del reloj simulado. */
export function textoAhora() {
  const a = instante.value;
  return a ? `${formatoFecha(a, 'larga')}, ${formatoHora(a)}` : 'este momento';
}

/**
 * Reglas de una página (o de un subconjunto de tarjetas) con edición en borrador.
 * @param {{pagina:string, permiso?:string, resaltar?:string|null, soloTarjetas?:string[]}} p
 */
export function BloqueReglas({ pagina, permiso = 'ajustes.editar', resaltar = null, soloTarjetas }) {
  const def = PAGINAS_REGLAS[pagina];
  const consulta = usarConsulta('ajustes.listar', {});
  const usuarios = usarConsulta('usuarios.listar', {});
  const [borrador, setBorrador] = useState(/** @type {Record<string, any>} */ ({}));
  const [abierto, setAbierto] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [erroresServidor, setErroresServidor] = useState(/** @type {Record<string, string>} */ ({}));
  // Con `ajustes.horarios`, el servidor acepta las reglas de horarios, servicios, agenda y reportes.
  const puedeEditar = puedo(permiso);
  const tarjetas = def.tarjetas.filter((t) => !soloTarjetas || soloTarjetas.includes(t.titulo));

  const lista = consulta.datos.value;
  const porClave = useMemo(() => new Map((lista || []).map((a) => [a.definicion.clave, a])), [lista]);
  const nombres = useMemo(() => new Map((usuarios.datos.value || []).map((u) => [u.id, u.nombre])), [usuarios.datos.value]);

  useEffect(() => {
    if (!resaltar || !lista) return;
    const el = document.getElementById(`regla-${resaltar.replace(/\./g, '-')}`);
    el?.scrollIntoView({ block: 'center' });
  }, [resaltar, !!lista]);

  if (consulta.estado.value === 'error') return html`<${ErrorCarga} mensaje=${consulta.error.value?.mensaje} alReintentar=${() => consulta.recargar()} />`;
  if (!lista) return consulta.lento.value ? html`<${Esqueleto} forma="tarjeta" filas=${6} />` : html`<div class="ui-espera" aria-busy="true"></div>`;

  const claves = tarjetas.flatMap((t) => t.claves);
  const pendientes = claves.filter((c) => c in borrador && !iguales(borrador[c], porClave.get(c)?.valor));
  const errores = Object.fromEntries(pendientes.map((c) => [c, errorDe(c, borrador[c])]).filter(([, e]) => e));
  const valorDe = (c) => (c in borrador ? borrador[c] : porClave.get(c)?.valor);
  const cambiar = (c, v) => { setBorrador((b) => ({ ...b, [c]: v })); setErroresServidor((e) => { const n = { ...e }; delete n[c]; return n; }); };
  const descartar = () => { setBorrador({}); setErroresServidor({}); };

  const guardar = async () => {
    setGuardando(true);
    const fallidas = {};
    let hechas = 0;
    for (const c of pendientes) {
      const nuevo = borrador[c];
      const r = iguales(nuevo, POR_CLAVE.get(c)?.defecto)
        ? await api.ajustes.restablecer({ clave: c })
        : await api.ajustes.cambiar({ clave: c, valor: nuevo, motivo: motivo.trim() || undefined });
      if (r.ok) hechas++;
      else fallidas[c] = r.error.mensaje;
    }
    setGuardando(false);
    setAbierto(false);
    setMotivo('');
    setErroresServidor(fallidas);
    setBorrador((b) => Object.fromEntries(Object.entries(b).filter(([c]) => c in fallidas)));
    if (hechas) notificar({ tono: 'exito', texto: `${hechas === 1 ? 'Regla actualizada' : `${hechas} reglas actualizadas`}. Rige${hechas === 1 ? '' : 'n'} para lo que se programe desde ahora.` });
    if (Object.keys(fallidas).length) notificar({ tono: 'error', texto: Object.values(fallidas)[0] });
  };

  return html`<div class="aju-reglas">
    ${!puedeEditar && html`<${Aviso} tono="info" titulo="Solo lectura">Estas reglas las cambia Administración. Aquí puedes consultar cómo está configurada la tienda.</${Aviso}>`}
    ${tarjetas.map((t) => html`<${Tarjeta} titulo=${t.titulo} subtitulo=${t.descripcion} clase="aju-tarjeta" key=${t.titulo}>
      <div class="aju-tarjeta__reglas">
        ${t.claves.map((c) => porClave.get(c) && !REGLAS_OCULTAS.has(c) && html`<${FilaRegla} key=${c} entrada=${porClave.get(c)} valor=${valorDe(c)} nombres=${nombres}
          puedeEditar=${puedeEditar} alCambiar=${(v) => cambiar(c, v)} error=${errores[c] || erroresServidor[c] || null} resaltada=${resaltar === c} />`)}
      </div>
    </${Tarjeta}>`)}

    ${pendientes.length > 0 && html`<div class="aju-guardar" role="region" aria-label="Cambios sin guardar">
      <div class="aju-guardar__textos">
        <p class="aju-guardar__cuenta">${pendientes.length === 1 ? '1 cambio sin guardar' : `${pendientes.length} cambios sin guardar`}</p>
        <p class="aju-guardar__nota">${Object.keys(errores).length ? 'Corrige los campos marcados para poder guardar.' : 'Rige para lo que se programe desde ahora; lo ya programado no cambia.'}</p>
      </div>
      <div class="aju-guardar__acciones">
        <${Boton} variante="discreto" alPulsar=${descartar}>Descartar</${Boton}>
        <${Boton} variante="principal" icono="check" deshabilitado=${Object.keys(errores).length > 0} alPulsar=${() => setAbierto(true)}>Guardar cambios</${Boton}>
      </div>
    </div>`}

    <${Dialogo} abierto=${abierto} titulo=${pendientes.length === 1 ? 'Guardar 1 cambio' : `Guardar ${pendientes.length} cambios`}
      descripcion=${`Rige para lo que se programe desde ${textoAhora().replace(/\.$/, "")}. Los mensajes, citas y bonos ya programados se mantienen como estaban.`}
      alCerrar=${() => !guardando && setAbierto(false)}
      acciones=${[
        { etiqueta: 'Seguir editando', variante: 'discreto', alPulsar: () => setAbierto(false) },
        { etiqueta: guardando ? 'Guardando…' : 'Guardar cambios', variante: 'principal', alPulsar: guardar },
      ]}>
      <ul class="aju-resumen-cambios">
        ${pendientes.map((c) => html`<li key=${c}>
          <p class="aju-resumen-cambios__nombre">${POR_CLAVE.get(c)?.etiqueta}</p>
          <p class="aju-resumen-cambios__valores">
            <span class="aju-antes">${resumirValor(c, porClave.get(c)?.valor)}</span>
            <${Icono} nombre="arrow-right" tamano=${16} etiqueta="pasa a" />
            <span class="aju-despues">${resumirValor(c, borrador[c])}</span>
          </p>
        </li>`)}
      </ul>
      <${Campo} etiqueta="Motivo del cambio (opcional)" tipo="area" filas=${2} valor=${motivo} alCambiar=${setMotivo}
        marcador="Por ejemplo: menos mensajes en temporada alta" ayuda="Queda en el registro de actividad junto al cambio." />
    </${Dialogo}>
  </div>`;
}

