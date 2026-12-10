// @ts-check
/**
 * Piezas compartidas de Hoy (PV-19): reloj de la sesión, saludo, cuenta atrás de la ventana de
 * WhatsApp, cabecera de bloque, «Todo al día» y filas nuevas resaltadas.
 */
import { html } from '../../app/html.js';
import { useRef } from 'preact/hooks';
import { instante } from '../../app/api.js';
import { sesion } from '../../app/acceso.js';
import { puede } from '../../nucleo/permisos.js';
import { diferenciaMinutos, horaCivil } from '../../nucleo/tiempo.js';
import { Icono } from '../../ui/index.js';
import { claseSi } from '../../ui/util.js';

/** ¿La sesión puede hacer esta acción? */
export const permite = (/** @type {string} */ accion, /** @type {any} */ registro) => puede(sesion.value ?? null, accion, registro);

/** Instante simulado vigente (se mueve con el reloj). @param {string} [respaldo] */
export const ahora = (respaldo) => instante.value || respaldo || new Date().toISOString();

/** «Buenos días» / «Buenas tardes» / «Buenas noches». @param {string} inst */
export function saludo(inst) {
  const h = horaCivil(inst);
  if (h < '12:00') return 'Buenos días';
  if (h < '19:00') return 'Buenas tardes';
  return 'Buenas noches';
}

/** Duración corta: «45 min», «3 h 14 min», «2 días». @param {number} minutos */
export function duracionCorta(minutos) {
  const m = Math.max(0, Math.round(minutos));
  if (m < 60) return `${m} min`;
  if (m < 24 * 60) {
    const h = Math.floor(m / 60);
    const r = m % 60;
    return r ? `${h} h ${r} min` : `${h} h`;
  }
  const d = Math.floor(m / (24 * 60));
  return d === 1 ? '1 día' : `${d} días`;
}

/**
 * Cuenta atrás de la ventana de 24 horas.
 * @param {{abierta:boolean, hasta:string|null}} ventana @param {string} inst
 * @returns {{abierta:boolean, minutos:number, texto:string, tono:'neutro'|'aviso'|'peligro'}}
 */
export function cuentaAtras(ventana, inst) {
  const minutos = ventana?.hasta ? diferenciaMinutos(inst, ventana.hasta) : 0;
  if (!ventana?.hasta || minutos <= 0) return { abierta: false, minutos: 0, texto: 'Ventana cerrada', tono: 'neutro' };
  return { abierta: true, minutos, texto: `Cierra en ${duracionCorta(minutos)}`, tono: minutos <= 30 ? 'peligro' : minutos <= 120 ? 'aviso' : 'neutro' };
}

/**
 * Cabecera de un bloque: título (h2), contador opcional y acción a la derecha.
 * @param {{titulo: any, contador?: number|null, detalle?: any, accion?: any, icono?: string, id?: string}} p
 */
export function CabeceraBloque({ titulo, contador, detalle, accion, icono, id }) {
  return html`<header class="hoy-bloque__cabecera">
    <div class="hoy-bloque__titulos">
      <h2 class="hoy-bloque__titulo" id=${id}>
        ${icono && html`<${Icono} nombre=${icono} tamano=${20} />`}
        <span>${titulo}</span>
        ${contador != null && contador > 0 && html`<span class="hoy-contador">${contador}</span>`}
      </h2>
      ${detalle && html`<p class="hoy-bloque__detalle">${detalle}</p>`}
    </div>
    ${accion && html`<div class="hoy-bloque__accion">${accion}</div>`}
  </header>`;
}

/** Logro breve cuando no hay nada pendiente. @param {{children: any, icono?: string}} p */
export function AlDia({ children, icono = 'circle-check' }) {
  return html`<p class="hoy-aldia"><span class="hoy-aldia__icono"><${Icono} nombre=${icono} tamano=${16} /></span><span>${children}</span></p>`;
}

/**
 * Recuerda los identificadores ya pintados y marca como nuevos los que llegan después de la primera
 * carga (entrada resaltada sobria). Devuelve una función `esNueva(id)`.
 * @param {string[]|null} ids @param {string} ambito
 */
export function usarNuevas(ids, ambito) {
  const vistos = useRef(/** @type {Set<string>|null} */ (null));
  const nuevas = useRef(/** @type {Set<string>} */ (new Set()));
  const firma = useRef('');
  if (ids) {
    const f = ids.join('|');
    if (vistos.current === null) vistos.current = new Set(ids);
    else if (f !== firma.current) {
      nuevas.current = new Set(ids.filter((id) => !vistos.current?.has(id)));
      for (const id of ids) vistos.current.add(id);
    }
    firma.current = f;
  }
  return (/** @type {string} */ id) => nuevas.current.has(`${id}`) ? `hoy-nueva hoy-nueva--${ambito}` : '';
}

/** Clase de prioridad. @param {string} p */
export const PRIORIDADES = {
  alta: { texto: 'Prioridad alta', tono: 'peligro' },
  media: { texto: 'Prioridad media', tono: 'neutro' },
  baja: { texto: 'Prioridad baja', tono: 'neutro' },
};

export const TIPOS_TAREA = {
  'tomar-conversacion': { icono: 'message-square-text', verbo: 'Responder' },
  llamar: { icono: 'phone', verbo: 'Llamar' },
  'revisar-datos': { icono: 'user-search', verbo: 'Revisar' },
  'verificar-direccion': { icono: 'map-pin', verbo: 'Verificar' },
  'reporte-atrasado': { icono: 'clipboard-list', verbo: 'Abrir reporte' },
  oportunidad: { icono: 'shopping-bag', verbo: 'Ofrecer' },
  'encuesta-baja': { icono: 'frown', verbo: 'Llamar' },
  'reanudar-seguimiento': { icono: 'workflow', verbo: 'Revisar' },
  general: { icono: 'list-todo', verbo: 'Abrir' },
};

export const ESTADOS_PUNTO = {
  urgente: { texto: 'Urgente', tono: 'peligro', icono: 'triangle-alert' },
  'esperando-cliente': { texto: 'Esperando al cliente', tono: 'info', icono: 'hourglass' },
  abierto: { texto: 'Abierto', tono: 'neutro', icono: 'circle-dot' },
};

export const NOMBRE_TURNO = { manana: 'la mañana', tarde: 'la tarde' };

/** @param {...(string|false|null|undefined)} c */
export const clases = (...c) => claseSi(...c);
