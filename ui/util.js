// @ts-check
/**
 * Utilidades del kit de interfaz (PV-04): clases, formato de cifras para el kit, identificadores,
 * consultas de medios, movimiento y presencia (montar/desmontar con animación).
 *
 * Formato: delega en `nucleo/formato.js` (PV-01); añade solo las variantes compactas de ejes,
 * la fecha 'breve' y el guion «—» para valores ausentes.
 */
import { useCallback, useEffect, useRef, useState, useId as useIdPreact } from 'preact/hooks';
import { modo } from '../app/modo.js';
import * as F from '../nucleo/formato.js';

/**
 * Une clases ignorando valores falsos.
 * @param {...(string|false|null|undefined|0)} entradas
 */
export function claseSi(...entradas) {
  return entradas.filter(Boolean).join(' ');
}

// ── Formato es-CO: fuente común `nucleo/formato.js` (PV-01) ─────────────────
const NBSP = '\u00a0';

/** @param {number} n @param {number} [decimales] */
export const formatoNumero = (n, decimales = 0) => (n == null || !Number.isFinite(n) ? '—' : F.formatoNumero(n, decimales));
/** `$ 45.900` @param {number} n */
export const formatoPesos = (n) => (n == null || !Number.isFinite(n) ? '—' : F.formatoPesos(n));

/** `$ 12,4 M` para ejes y etiquetas cortas. @param {number} n */
export function formatoPesosCompacto(n) {
  if (n == null || !Number.isFinite(n)) return '—';
  const a = Math.abs(n);
  const signo = n < 0 ? '−' : '';
  if (a >= 1e9) return `${signo}$${NBSP}${formatoNumero(a / 1e9, a >= 1e10 ? 0 : 1)}${NBSP}mil M`;
  if (a >= 1e6) return `${signo}$${NBSP}${formatoNumero(a / 1e6, a >= 1e7 ? 0 : 1)}${NBSP}M`;
  if (a >= 1e3) return `${signo}$${NBSP}${formatoNumero(a / 1e3, 0)}${NBSP}mil`;
  return formatoPesos(n);
}

/** `12 %` @param {number} fraccion @param {number} [decimales] */
export const formatoPorcentaje = (fraccion, decimales = 0) => (fraccion == null || !Number.isFinite(fraccion) ? '—' : F.formatoPorcentaje(fraccion, decimales));

/**
 * Formatea una cifra según el formato de los contratos del kit.
 * @param {number|null|undefined} v
 * @param {'pesos'|'numero'|'porcentaje'} formato
 * @param {{compacto?: boolean, decimales?: number}} [op]
 */
export function formatoValor(v, formato, op = {}) {
  if (v == null || !Number.isFinite(v)) return '—';
  if (formato === 'pesos') return op.compacto ? formatoPesosCompacto(v) : formatoPesos(v);
  if (formato === 'porcentaje') return formatoPorcentaje(v, op.decimales ?? 0);
  if (op.compacto && Math.abs(v) >= 10000) return `${formatoNumero(v / 1000, Math.abs(v) >= 100000 ? 0 : 1)}${NBSP}mil`;
  return formatoNumero(v, op.decimales ?? 0);
}

const MESES = ['ene.', 'feb.', 'mar.', 'abr.', 'may.', 'jun.', 'jul.', 'ago.', 'sept.', 'oct.', 'nov.', 'dic.'];
const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const DIAS_LARGOS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** Partes civiles (zona de Bogotá) de una FechaCivil o un Instante ISO con -05:00. @param {string} v */
function partes(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(String(v));
  if (!m) return null;
  const [anio, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const semana = new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay();
  return { anio, mes, dia, semana, hora: m[4] != null ? Number(m[4]) : null, minuto: m[5] != null ? Number(m[5]) : null };
}

/**
 * `7 dic. 2026` (corta) · `lunes 7 de diciembre` (larga) · `lun 7 dic` (dia) · `dic. 2026` (mes) · `7 dic` (breve)
 * @param {string} v @param {'corta'|'larga'|'dia'|'mes'|'breve'} [estilo]
 */
export function formatoFecha(v, estilo = 'corta') {
  const p = partes(v);
  if (!p) return '';
  if (estilo !== 'breve') return F.formatoFecha(v, estilo);
  if (estilo === 'larga') return `${DIAS_LARGOS[p.semana]} ${p.dia} de ${MESES_LARGOS[p.mes - 1]}`;
  if (estilo === 'dia') return `${DIAS[p.semana]} ${p.dia} ${MESES[p.mes - 1].replace('.', '')}`;
  if (estilo === 'mes') return `${MESES[p.mes - 1]} ${p.anio}`;
  if (estilo === 'breve') return `${p.dia} ${MESES[p.mes - 1].replace('.', '')}`;
  return `${p.dia} ${MESES[p.mes - 1]} ${p.anio}`;
}

/** `1:30 p. m.` @param {string} instante */
export const formatoHora = (instante) => (instante ? F.formatoHora(instante) : '');

/** Iniciales de un nombre: «Laura Gómez Ríos» → «LG». @param {string} nombre */
export function iniciales(nombre = '') {
  const p = String(nombre).trim().split(/\s+/).filter((x) => /^[\p{L}\d]/u.test(x));
  if (!p.length) return '?';
  return ((p[0][0] || '') + (p.length > 1 ? p[1][0] : '')).toUpperCase();
}

// ── Identificadores y medios ───────────────────────────────────────────────
let contador = 0;
/** Identificador estable por componente. @param {string} [prefijo] */
export function usarId(prefijo = 'ui') {
  const id = typeof useIdPreact === 'function' ? useIdPreact() : null;
  const ref = useRef(/** @type {string|null} */ (null));
  if (!ref.current) ref.current = `${prefijo}-${id ? String(id).replace(/[^a-zA-Z0-9_-]/g, '') : ++contador}`;
  return ref.current;
}

/** Suscribe a una consulta de medios. @param {string} consulta */
export function usarMedia(consulta) {
  const mm = globalThis.matchMedia?.(consulta);
  const [coincide, setCoincide] = useState(!!mm?.matches);
  useEffect(() => {
    if (!mm) return undefined;
    const f = () => setCoincide(mm.matches);
    f();
    mm.addEventListener('change', f);
    return () => mm.removeEventListener('change', f);
  }, [consulta]);
  return coincide;
}

/** Móvil según el análisis 08: menos de 768 px. */
export const usarMovil = () => usarMedia('(max-width: 767px)');

/** ¿Se deben omitir animaciones? (modo prueba, movimiento reducido o clase `sin-animaciones`) */
export function sinMovimiento() {
  if (!modo.animaciones) return true;
  if (globalThis.document?.documentElement.classList.contains('sin-animaciones')) return true;
  return !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** Duración de un token de movimiento en ms (0 si no hay movimiento). @param {1|2|3|4|5} n */
export function duracion(n) {
  if (sinMovimiento()) return 0;
  const v = globalThis.getComputedStyle?.(document.documentElement).getPropertyValue(`--dur-${n}`).trim();
  const ms = parseFloat(v || '0');
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Mantiene montado un elemento mientras sale. Devuelve `{montado, estado}` con
 * estado 'entrando'|'abierto'|'saliendo'.
 * @param {boolean} abierto @param {1|2|3|4} [token]
 */
export function usarPresencia(abierto, token = 4) {
  const [montado, setMontado] = useState(abierto);
  const [estado, setEstado] = useState(abierto ? 'abierto' : 'cerrado');
  useEffect(() => {
    if (abierto) {
      setMontado(true);
      setEstado('abierto');
      return undefined;
    }
    if (!montado) return undefined;
    const ms = Math.round(duracion(token) * 0.7);
    if (!ms) { setMontado(false); setEstado('cerrado'); return undefined; }
    setEstado('saliendo');
    const t = setTimeout(() => { setMontado(false); setEstado('cerrado'); }, ms);
    return () => clearTimeout(t);
  }, [abierto]);
  return { montado: montado || abierto, estado: abierto ? 'abierto' : estado };
}

/** Ancho observado de un elemento (para gráficos que dibujan a tamaño real). Devuelve [refCallback, ancho]. */
export function usarAncho(inicial = 600) {
  const [ancho, setAncho] = useState(inicial);
  const observador = useRef(/** @type {ResizeObserver|null} */ (null));
  const ref = useCallback((/** @type {HTMLElement|null} */ el) => {
    observador.current?.disconnect();
    observador.current = null;
    if (!el) return;
    const medir = () => { const w = Math.floor(el.getBoundingClientRect().width); if (w > 0) setAncho(w); };
    medir();
    if (typeof ResizeObserver !== 'undefined') {
      observador.current = new ResizeObserver(medir);
      observador.current.observe(el);
    }
  }, []);
  useEffect(() => () => observador.current?.disconnect(), []);
  return /** @type {[(el: HTMLElement|null) => void, number]} */ ([ref, ancho]);
}

/** Elementos enfocables dentro de un contenedor. @param {HTMLElement} raiz */
export function enfocables(raiz) {
  return /** @type {HTMLElement[]} */ ([...raiz.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')])
    .filter((el) => !el.hasAttribute('hidden') && el.getAttribute('aria-hidden') !== 'true');
}

/** Atrapa Tab dentro de `raiz`. @param {KeyboardEvent} e @param {HTMLElement|null} raiz */
export function atraparFoco(e, raiz) {
  if (e.key !== 'Tab' || !raiz) return;
  const lista = enfocables(raiz);
  if (!lista.length) { e.preventDefault(); return; }
  const primero = lista[0];
  const ultimo = lista[lista.length - 1];
  if (e.shiftKey && document.activeElement === primero) { e.preventDefault(); ultimo.focus(); }
  else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primero.focus(); }
}

/** Convierte un camino interno (`/clientes`) en href de hash; deja intactos los que ya son `#…`. @param {string} [destino] */
export function hrefDe(destino) {
  if (!destino) return undefined;
  if (destino.startsWith('#') || /^[a-z]+:/i.test(destino)) return destino;
  return '#' + (destino.startsWith('/') ? destino : '/' + destino);
}
