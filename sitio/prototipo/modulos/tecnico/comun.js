// @ts-check
/**
 * Piezas compartidas de la vista del técnico (PV-15): preparación del dispositivo, indicador de
 * conexión con la cola, estados de visita, enlaces de mapa y llamada, parámetros del agua, frases
 * frecuentes y la ayuda de redacción de recomendaciones.
 */
import { html } from '../../app/html.js';
import { usarEstilos } from '../../app/estilos.js';
import { instante } from '../../app/api.js';
import { sesion } from '../../app/acceso.js';
import { diaCivil } from '../../nucleo/tiempo.js';
import { formatoNumero, pluralizar } from '../../nucleo/formato.js';
import { Chip, Icono } from '../../ui/index.js';
import {
  enLinea, sincronizando, problema, local, prepararDispositivo, escucharConexion, vaciar,
} from './sincronia.js';

/** Prepara estilos, dispositivo y escucha de conexión. Llamar al inicio de cada vista. */
export function usarTecnico() {
  usarEstilos(import.meta.url, './tecnico.css');
  escucharConexion();
  prepararDispositivo();
  return sesion.value?.usuario ?? null;
}

/** Las demás vistas del técnico se cargan mientras hay conexión, para abrirlas sin señal. */
let precargado = false;
export function precargarVistas() {
  if (precargado) return;
  precargado = true;
  setTimeout(() => {
    import('./dia.js'); import('./visita.js'); import('./reporte.js'); import('./calendario.js');
  }, 0);
}

export const ahora = () => instante.value || new Date().toISOString();
export const hoy = () => diaCivil(ahora());

export const ESTADOS_VISITA = {
  reservada: { texto: 'Por confirmar', tono: 'aviso', icono: 'hourglass' },
  confirmada: { texto: 'Confirmada', tono: 'info', icono: 'circle-check' },
  'en-camino': { texto: 'En camino', tono: 'info', icono: 'truck' },
  'en-curso': { texto: 'En curso', tono: 'info', icono: 'wrench' },
  realizada: { texto: 'Realizada', tono: 'exito', icono: 'check' },
  fallida: { texto: 'No realizada', tono: 'peligro', icono: 'circle-x' },
  cancelada: { texto: 'Cancelada', tono: 'neutro', icono: 'ban' },
};
export const TERMINADAS = ['realizada', 'fallida', 'cancelada'];

/** @param {{estado: string}} p */
export function ChipVisita({ estado }) {
  const e = ESTADOS_VISITA[estado] ?? { texto: estado, tono: 'neutro', icono: 'circle' };
  return html`<${Chip} tono=${e.tono} icono=${e.icono}>${e.texto}</${Chip}>`;
}

/**
 * Estado que ve el técnico: lo que hizo en el teléfono manda mientras no se haya sincronizado.
 * @param {any} cita
 */
export function estadoVisible(cita) {
  const b = local.value.borradores[cita.id];
  if (!b) return cita.estado;
  if (b.fallida) return 'fallida';
  if (b.enviarSolicitado) return 'realizada';
  const orden = ['reservada', 'confirmada', 'en-camino', 'en-curso', 'realizada', 'fallida'];
  if (b.estadoLocal && orden.indexOf(b.estadoLocal) > orden.indexOf(cita.estado)) return b.estadoLocal;
  return cita.estado;
}

/** Enlace a la app de mapas del teléfono (no carga nada en la página). @param {string} direccion */
export const enlaceMapa = (direccion) => `geo:0,0?q=${encodeURIComponent(`${direccion}, Santa Marta, Magdalena`)}`;
/** @param {string|null|undefined} telefono */
export const enlaceTel = (telefono) => (telefono ? `tel:${telefono.replace(/[^\d+]/g, '')}` : null);

/** Nombre de pila (o el de la empresa). @param {any} cliente */
export const nombreCorto = (cliente) => (!cliente ? 'el cliente' : cliente.tipo === 'empresa' ? cliente.nombre : String(cliente.nombre).split(' ')[0]);

/** Decimales justos: 7 · 7,3 · 0,04. @param {number} v */
export const cifra = (v) => formatoNumero(v, Number.isInteger(v) ? 0 : Math.abs(v * 10 - Math.round(v * 10)) < 1e-9 ? 1 : 2);

/** Parámetros del agua que se capturan en la visita (rangos por defecto; los vigentes llegan del servidor). */
export const PARAMETROS = [
  { clave: 'ph', nombre: 'pH', unidad: '', paso: 0.1, min: 6.5, max: 8, ayuda: 'Prueba de gotas o tira' },
  { clave: 'amonio', nombre: 'Amoníaco', unidad: 'mg/L', paso: 0.05, min: 0, max: 0.25, ayuda: 'NH₃/NH₄⁺' },
  { clave: 'nitritos', nombre: 'Nitritos', unidad: 'mg/L', paso: 0.05, min: 0, max: 0.25, ayuda: 'NO₂⁻' },
  { clave: 'nitratos', nombre: 'Nitratos', unidad: 'mg/L', paso: 5, min: 0, max: 40, ayuda: 'NO₃⁻' },
  { clave: 'temperatura', nombre: 'Temperatura', unidad: '°C', paso: 0.5, min: 22, max: 28, ayuda: 'Termómetro del acuario' },
];

/** Parámetros con los rangos vigentes. @param {any} rangos */
export const parametrosCon = (rangos) => PARAMETROS.map((p) => ({ ...p, ...(rangos?.[p.clave] ? { min: rangos[p.clave].min, max: rangos[p.clave].max } : {}) }));

/** ¿Fuera de rango? @param {any} p @param {number|null|undefined} v */
export const fueraDeRango = (p, v) => v != null && Number.isFinite(Number(v)) && (Number(v) < p.min || Number(v) > p.max);

/** Texto del rango. @param {any} p */
export const textoRango = (p) => `${cifra(p.min)} a ${cifra(p.max)}${p.unidad ? ` ${p.unidad}` : ''}`;

export const FRASES_ESTADO = [
  'Agua clara; vidrios con algo de alga verde.', 'Agua ligeramente turbia y filtro con poco caudal.', 'Peces activos; sustrato con restos de comida.',
  'Plantas con hojas amarillas y algas en la decoración.', 'Buen estado general; solo mantenimiento de rutina.', 'Evaporación notoria; nivel del agua bajo.',
];

export const ACTIVIDADES = [
  'Cambio parcial de agua del 30 %', 'Limpieza de vidrios por dentro y por fuera', 'Sifonado del sustrato', 'Lavado del material filtrante con agua del acuario',
  'Poda de plantas', 'Medición de parámetros del agua', 'Revisión del calentador', 'Limpieza de la tapa y la lámpara', 'Reacomodo de la decoración',
];

/** Frases para la nota de un ítem con observación. */
export const FRASES_OBSERVACION = {
  'Calidad del agua': ['Agua turbia al llegar.', 'Parámetros fuera de rango.', 'Olor fuerte en el agua.'],
  Filtración: ['Poco caudal en el filtro.', 'Material filtrante saturado.', 'Ruido en el motor del filtro.'],
  Alimentación: ['Restos de comida en el fondo.', 'Se está dando comida de más.', 'El alimento está vencido.'],
  'Salud de los peces': ['Un pez con aletas dañadas.', 'Puntos blancos en algunos peces.', 'Peces poco activos.'],
  'Limpieza y decoración': ['Algas en la decoración.', 'Plantas con hojas en mal estado.', 'Vidrios rayados.'],
};
export const FRASES_OBSERVACION_GENERAL = ['Requiere seguimiento en la próxima visita.', 'Se le explicó al cliente.'];

export const FRASES_RECOMENDACION = [
  'Reducir la comida a una vez al día y no dejar restos.', 'Mantener la luz encendida máximo 8 horas para controlar las algas.',
  'Agregar bacterias activadoras después de cada cambio de agua.', 'Hacer un cambio parcial de agua del 20 % cada semana.',
  'Revisar la temperatura en las noches frescas.', 'Fertilizar las plantas una vez por semana.',
];

export const MOTIVOS_FALLIDA = [
  'Cliente ausente', 'No había quién abriera', 'Dirección incorrecta', 'El cliente pidió dejarla para otro día', 'Sin acceso al edificio',
];

/** Texto de una frecuencia en días. @param {number} dias */
export function textoFrecuencia(dias) {
  if (dias % 7 === 0 && dias <= 56) return dias === 7 ? 'Cada semana' : `Cada ${dias / 7} semanas`;
  if (dias === 30) return 'Cada mes';
  if (dias % 30 === 0) return `Cada ${dias / 30} meses`;
  return `Cada ${pluralizar(dias, 'día')}`;
}

/** Indicador de conexión y cola de subida. */
export function EstadoConexion({ compacto = false }) {
  const cola = local.value.cola;
  const borradores = Object.values(local.value.borradores);
  const visitas = new Set(cola.map((o) => o.citaId));
  const fotos = cola.filter((o) => o.tipo === 'foto').length;
  const envios = cola.filter((o) => o.tipo === 'enviar' || o.tipo === 'fallida').length;
  let tono = 'exito';
  let icono = 'wifi';
  let titulo = 'En línea';
  let texto = borradores.length ? 'Lo que registres se guarda en el teléfono y se envía al instante.' : 'Todo está enviado.';
  if (!enLinea.value) {
    tono = 'aviso'; icono = 'wifi-off'; titulo = 'Sin conexión';
    texto = cola.length ? `${pluralizar(cola.length, 'cambio guardado', 'cambios guardados')} en el teléfono. Se envían solos al volver la señal.` : 'Puedes seguir trabajando: todo se guarda en el teléfono.';
  } else if (problema.value) {
    tono = 'aviso'; icono = 'cloud-off'; titulo = 'Envío en espera'; texto = problema.value;
  } else if (sincronizando.value || cola.length) {
    tono = 'info'; icono = 'cloud-upload'; titulo = 'Enviando'; texto = `${pluralizar(cola.length, 'cambio pendiente', 'cambios pendientes')}…`;
  }
  const detalle = [];
  if (envios) detalle.push(pluralizar(envios, 'reporte por enviar', 'reportes por enviar'));
  if (fotos) detalle.push(pluralizar(fotos, 'foto por subir', 'fotos por subir'));
  return html`<div class=${`tec-conexion tec-conexion--${tono}${compacto ? ' tec-conexion--compacto' : ''}`} role="status" aria-live="polite" data-estado=${enLinea.value ? (cola.length ? 'pendiente' : 'en-linea') : 'sin-conexion'}>
    <span class="tec-conexion__icono"><${Icono} nombre=${icono} tamano=${20} /></span>
    <span class="tec-conexion__texto"><strong>${titulo}</strong>${!compacto || cola.length || !enLinea.value ? html` · ${texto}` : ''}
      ${detalle.length > 0 && html`<span class="tec-conexion__cola">${detalle.join(' · ')}${visitas.size > 1 ? ` en ${visitas.size} visitas` : ''}</span>`}
    </span>
    ${enLinea.value && problema.value && html`<button type="button" class="tec-enlace-boton" onClick=${() => { problema.value = null; vaciar(); }}>Reintentar</button>`}
  </div>`;
}
