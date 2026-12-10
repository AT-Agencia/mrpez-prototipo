// @ts-check
/**
 * Piezas compartidas de Conexiones (PV-17): nombres visibles, estados, barra de salud,
 * cabecera de página y descarga de archivos de texto.
 */
import { html } from '../../app/html.js';
import { sesion } from '../../app/acceso.js';
import { puede } from '../../nucleo/permisos.js';
import { formatoNumero, formatoHora, formatoFecha } from '../../nucleo/formato.js';
import { Chip, Icono } from '../../ui/index.js';

export const permite = (/** @type {string} */ accion) => puede(sesion.value ?? null, accion);

/** Cómo se presenta cada conexión al equipo. */
export const PRESENTACION = {
  atia: { nombre: 'WhatsApp, Messenger e Instagram', via: 'vía ATIA Chat', icono: 'messages-square', breve: 'Mensajería' },
  ventas: { nombre: 'Sistema de ventas', via: 'informes en la carpeta compartida', icono: 'receipt-text', breve: 'Ventas' },
  archivos: { nombre: 'Zoho WorkDrive', via: 'carpeta de informes y fotos', icono: 'folder-open', breve: 'Archivos' },
  'chat-interno': { nombre: 'Zoho Cliq', via: 'copia de avisos al chat del equipo', icono: 'message-square-text', breve: 'Zoho Cliq' },
  calendario: { nombre: 'Calendario del equipo técnico', via: 'visitas en el calendario de cada técnico', icono: 'calendar-days', breve: 'Calendario' },
};
/** @param {string} id */
export const presentacion = (id) => /** @type {any} */ (PRESENTACION)[id] ?? { nombre: id, via: '', icono: 'plug', breve: id };

export const ESTADOS = {
  conectada: { texto: 'Conectada', tono: 'exito', icono: 'circle-check' },
  sincronizando: { texto: 'Sincronizando', tono: 'info', icono: 'refresh-cw' },
  'con-avisos': { texto: 'Con avisos', tono: 'aviso', icono: 'triangle-alert' },
  desconectada: { texto: 'Desconectada', tono: 'peligro', icono: 'unplug' },
  'en-pausa': { texto: 'En pausa', tono: 'neutro', icono: 'circle-pause' },
  'sin-configurar': { texto: 'Sin configurar', tono: 'neutro', icono: 'settings' },
};

/** @param {{estado: string}} p */
export function ChipEstado({ estado }) {
  const e = /** @type {any} */ (ESTADOS)[estado] ?? ESTADOS.conectada;
  return html`<${Chip} tono=${e.tono} icono=${e.icono}>${e.texto}</${Chip}>`;
}

export const ESTADOS_SINC = {
  'en-curso': { texto: 'En curso', tono: 'info', icono: 'loader-circle' },
  completa: { texto: 'Completa', tono: 'exito', icono: 'circle-check' },
  'con-advertencias': { texto: 'Con avisos', tono: 'aviso', icono: 'triangle-alert' },
  fallida: { texto: 'Fallida', tono: 'peligro', icono: 'circle-x' },
};
/** @param {{sinc: any}} p */
export function ChipSinc({ sinc }) {
  const reintento = sinc.estado === 'fallida' && (sinc.enEspera || sinc.reintentoEn);
  const e = reintento ? { texto: sinc.enEspera ? 'Espera reconexión' : 'Se reintenta', tono: 'aviso', icono: 'history' } : /** @type {any} */ (ESTADOS_SINC)[sinc.estado] ?? ESTADOS_SINC.completa;
  return html`<${Chip} tono=${e.tono} icono=${e.icono}>${e.texto}</${Chip}>`;
}

export const TIPOS_SINC = {
  ventas: 'Ventas', cumpleanos: 'Cumpleaños', avisos: 'Avisos al chat', calendario: 'Visitas', archivos: 'Carpeta', plantillas: 'Plantillas',
};

/** «corte de la 1:30 p. m.» @param {string|null|undefined} corte */
export function nombreCorte(corte) {
  if (!corte) return 'lectura a pedido';
  return `corte de la${corte.startsWith('01:') || corte.startsWith('13:') ? '' : 's'} ${formatoHora(corte)}`;
}

/** Título de una sincronización en historial. @param {any} s */
export function tituloSinc(s) {
  if (s.tipo === 'cumpleanos') return 'Cumpleaños del día';
  if (s.carga) return `Carga manual de ${s.tipo === 'terceros' ? 'terceros' : 'informes'}`;
  if (s.tipo === 'ventas' || (!s.tipo && s.conectorId === 'ventas')) return s.corte ? `Ventas · ${nombreCorte(s.corte)}` : 'Ventas · lectura a pedido';
  return /** @type {any} */ (TIPOS_SINC)[s.tipo] ?? 'Sincronización';
}

/** Fecha y hora compacta: «lun 7 dic, 1:30 p. m.». @param {string|null|undefined} i */
export const fechaHora = (i) => (i ? `${formatoFecha(i, 'dia')}, ${formatoHora(i)}` : '—');

/**
 * Salud de las últimas 24 horas en 12 franjas de 2 horas. El color no es la única señal:
 * cada franja lleva su texto accesible y el resumen se escribe debajo.
 * @param {{salud: {bins: {desde:string, ok:number, error:number}[], operaciones:number, errores:number}, compacta?: boolean}} p
 */
export function BarraSalud({ salud, compacta = false }) {
  if (!salud) return null;
  const max = Math.max(1, ...salud.bins.map((b) => b.ok + b.error));
  const texto = salud.operaciones
    ? `${formatoNumero(salud.operaciones)} ${salud.operaciones === 1 ? 'operación' : 'operaciones'} en 24 h${salud.errores ? ` · ${formatoNumero(salud.errores)} con error` : ' · sin errores'}`
    : 'Sin actividad en 24 h';
  return html`<figure class=${`cnx-salud${compacta ? ' cnx-salud--compacta' : ''}`}>
    <ol class="cnx-salud__barras" aria-label="Actividad por franjas de dos horas">
      ${salud.bins.map((b) => {
        const total = b.ok + b.error;
        const alto = total ? Math.max(18, Math.round((total / max) * 100)) : 8;
        const estado = !total ? 'vacia' : b.error && !b.ok ? 'error' : b.error ? 'mixta' : 'ok';
        return html`<li class=${`cnx-salud__franja es-${estado}`} style=${`--cnx-alto:${alto}%`}
          title=${`${formatoHora(b.desde)}: ${total ? `${b.ok} bien, ${b.error} con error` : 'sin actividad'}`}>
          <span class="sr-only">${formatoHora(b.desde)}: ${total ? `${b.ok} bien, ${b.error} con error` : 'sin actividad'}</span>
        </li>`;
      })}
    </ol>
    <figcaption class="cnx-salud__texto">${salud.errores ? html`<${Icono} nombre="triangle-alert" tamano=${14} />` : null}${texto}</figcaption>
  </figure>`;
}

/** Descarga un texto como archivo (registro técnico, plantilla de ejemplo). @param {string} nombre @param {string} contenido @param {string} [tipo] */
export function descargarTexto(nombre, contenido, tipo = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob(['﻿', contenido], { type: tipo }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Campo CSV con comillas cuando hace falta. @param {any} v */
const celda = (v) => {
  const s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** @param {string[]} columnas @param {any[]} filas */
export const aCsv = (columnas, filas) => [columnas.join(';'), ...filas.map((f) => columnas.map((c) => celda(f[c])).join(';'))].join('\n');

/**
 * Lee un CSV sencillo (separador «;» o «,», comillas dobles) en el navegador para la vista previa.
 * La validación definitiva la hace el servidor.
 * @param {string} texto
 */
export function leerCsv(texto) {
  const limpio = String(texto ?? '').replace(/^﻿/, '');
  const primera = limpio.split(/\r?\n/, 1)[0] ?? '';
  const sep = (primera.match(/;/g)?.length ?? 0) >= (primera.match(/,/g)?.length ?? 0) ? ';' : ',';
  /** @type {string[][]} */
  const filas = [];
  let fila = [];
  let campo = '';
  let comillas = false;
  for (let i = 0; i < limpio.length; i += 1) {
    const c = limpio[i];
    if (comillas) {
      if (c === '"' && limpio[i + 1] === '"') { campo += '"'; i += 1; } else if (c === '"') comillas = false; else campo += c;
    } else if (c === '"') comillas = true;
    else if (c === sep) { fila.push(campo); campo = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && limpio[i + 1] === '\n') i += 1;
      fila.push(campo); campo = '';
      if (fila.some((x) => x.trim() !== '')) filas.push(fila);
      fila = [];
    } else campo += c;
  }
  fila.push(campo);
  if (fila.some((x) => x.trim() !== '')) filas.push(fila);
  const norm = (/** @type {string} */ h) => h.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const encabezados = (filas.shift() ?? []).map(norm);
  return { encabezados, filas: filas.map((f) => Object.fromEntries(encabezados.map((h, i) => [h, (f[i] ?? '').trim()]))) };
}

/**
 * Reconoce un informe por sus columnas con la definición que entrega el servidor.
 * @param {string[]} encabezados @param {Record<string, {nombre:string, requeridas:string[]}>} informes
 */
export function reconocer(encabezados, informes) {
  let mejor = null;
  for (const [tipo, def] of Object.entries(informes ?? {})) {
    const faltantes = def.requeridas.filter((c) => !encabezados.includes(c));
    const presentes = def.requeridas.length - faltantes.length;
    if (!mejor || presentes / def.requeridas.length > mejor.puntaje) mejor = { tipo, nombre: def.nombre, faltantes, puntaje: presentes / def.requeridas.length };
  }
  return mejor && mejor.puntaje >= 0.5 ? mejor : null;
}
