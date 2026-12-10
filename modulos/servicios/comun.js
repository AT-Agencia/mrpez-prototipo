// @ts-check
/**
 * Piezas compartidas de Servicios (PV-14): navegación de la sección, cabecera, nombres y tonos de
 * estado, permisos de la sesión, fechas de la semana y selector de cliente.
 */
import { html } from '../../app/html.js';
import { useState, useEffect } from 'preact/hooks';
import { sesion } from '../../app/acceso.js';
import { instante } from '../../app/api.js';
import { usarConsulta } from '../../app/api.js';
import { puede } from '../../nucleo/permisos.js';
import { sumarDias, inicioDeSemana, diaCivil } from '../../nucleo/tiempo.js';
import { formatoFecha, formatoHora, formatoTelefono } from '../../nucleo/formato.js';
import { Chip, Pestanas, Campo, Icono, Avatar, Esqueleto } from '../../ui/index.js';

/** ¿La sesión puede hacer esta acción? */
export const permite = (/** @type {string} */ accion, /** @type {any} */ registro) => puede(sesion.value ?? null, accion, registro);
export const rolActual = () => sesion.value?.rol ?? null;
export const usuarioActual = () => sesion.value?.usuario ?? null;

/** Hoy según el reloj del sistema. */
export const hoy = () => diaCivil(instante.value || new Date().toISOString());
export const ahora = () => instante.value || new Date().toISOString();

export const ESTADOS_CITA = {
  reservada: { texto: 'Por confirmar', tono: 'aviso', icono: 'hourglass' },
  confirmada: { texto: 'Confirmada', tono: 'info', icono: 'circle-check' },
  'en-camino': { texto: 'En camino', tono: 'info', icono: 'truck' },
  'en-curso': { texto: 'En curso', tono: 'info', icono: 'wrench' },
  realizada: { texto: 'Realizada', tono: 'exito', icono: 'check' },
  fallida: { texto: 'Fallida', tono: 'peligro', icono: 'circle-x' },
  cancelada: { texto: 'Cancelada', tono: 'neutro', icono: 'ban' },
};

/** @param {{estado: string}} p */
export function ChipCita({ estado }) {
  const e = ESTADOS_CITA[estado] ?? { texto: estado, tono: 'neutro', icono: 'circle' };
  return html`<${Chip} tono=${e.tono} icono=${e.icono}>${e.texto}</${Chip}>`;
}

export const ORIGEN_CITA = { enlace: 'Reservó el cliente con su enlace', equipo: 'Agendada por el equipo', plan: 'Propuesta del plan de mantenimiento', 'lista-espera': 'Cupo de la lista de espera' };
export const FINANCIACION = { incluida: 'Mantenimiento incluido por el kit', pagada: 'Servicio pagado', plan: 'Plan de mantenimiento' };

/** Motivos de cancelación que ofrece el diálogo. */
export const MOTIVOS_CANCELACION = [
  'El cliente pidió cancelar', 'El cliente no responde', 'El técnico no puede asistir', 'Cambio de dirección', 'Otro motivo',
];

/** Pestañas de la sección. */
const SECCIONES = [
  { id: 'agenda', etiqueta: 'Agenda', permiso: 'servicios.ver' },
  { id: 'solicitudes', etiqueta: 'Solicitudes', permiso: 'servicios.ver', noTecnico: true },
  { id: 'espera', etiqueta: 'Lista de espera', permiso: 'servicios.ver', noTecnico: true },
  { id: 'planes', etiqueta: 'Planes', permiso: 'servicios.ver', noTecnico: true },
  { id: 'encargos', etiqueta: 'Encargos', permiso: 'servicios.ver', noTecnico: true },
  { id: 'reportes', etiqueta: 'Reportes', permiso: 'servicios.ver' },
  { id: 'disponibilidad', etiqueta: 'Disponibilidad', permiso: 'servicios.ver' },
];

/** Navegación entre las vistas de Servicios. @param {{activa: string, contadores?: Record<string, number|undefined>}} p */
export function NavServicios({ activa, contadores = {} }) {
  const tecnico = rolActual() === 'tecnico';
  const pestanas = SECCIONES.filter((s) => permite(s.permiso) && !(tecnico && s.noTecnico))
    .map((s) => ({ id: s.id, etiqueta: s.etiqueta, enlace: `/servicios/${s.id}`, contador: contadores[s.id] }));
  return html`<div class="srv-nav"><${Pestanas} etiqueta="Vistas de Servicios" activa=${activa} pestanas=${pestanas} /></div>`;
}

/** Cabecera de página: único h1, descripción y acciones. @param {{titulo: any, descripcion?: any, acciones?: any}} p */
export function Cabecera({ titulo, descripcion, acciones }) {
  return html`<header class="srv-cabecera">
    <div class="srv-cabecera__textos">
      <h1 class="srv-cabecera__titulo">${titulo}</h1>
      ${descripcion && html`<p class="srv-cabecera__descripcion">${descripcion}</p>`}
    </div>
    ${acciones && html`<div class="srv-cabecera__acciones">${acciones}</div>`}
  </header>`;
}

/** Mensaje uniforme para quien no tiene permiso de hacer algo dentro de una vista que sí puede ver. */
export const TEXTO_SOLO_LECTURA = 'Puedes consultar esta información; los cambios los hace coordinación o atención.';

/** Semana: lunes y los siete días. @param {string} fecha */
export function semanaDe(fecha) {
  const lunes = inicioDeSemana(fecha);
  return { lunes, dias: Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i)) };
}

/** «7 al 13 de diciembre» o «29 de diciembre al 4 de enero». @param {string} lunes */
export function textoSemana(lunes) {
  const domingo = sumarDias(lunes, 6);
  const a = formatoFecha(lunes, 'larga').split(' ');
  const b = formatoFecha(domingo, 'larga').split(' ');
  // a = ['lunes', '7', 'de', 'diciembre']
  return a[3] === b[3] ? `${a[1]} al ${b[1]} de ${b[3]}` : `${a[1]} de ${a[3]} al ${b[1]} de ${b[3]}`;
}

/** «Mar 9 dic, 10:30 a. m.» @param {string} inst */
export const textoCupo = (inst) => `${formatoFecha(inst, 'dia')}, ${formatoHora(inst)}`;

/** Duración legible. @param {number} min */
export function textoDuracion(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Acuarios en una línea: «Pecera sala (120 L), Estanque (300 L)». @param {any[]} acuarios */
export const textoAcuarios = (acuarios = []) => acuarios.map((a) => `${a.nombre}${a.litros ? ` (${a.litros} L)` : ''}`).join(', ');

/** Preferencia de la lista de espera en texto. */
const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
/** @param {any} p */
export function textoPreferencia(p) {
  const partes = [];
  if (p?.dias?.length) partes.push(p.dias.map((/** @type {number} */ d) => DIAS_SEMANA[d]).join(', '));
  if (p?.franja) partes.push(p.franja === 'manana' ? 'en la mañana' : 'en la tarde');
  const texto = partes.join(', ');
  return texto ? texto[0].toUpperCase() + texto.slice(1) : 'Cualquier día y hora';
}

/**
 * Buscador de clientes para diálogos: escribe y elige. Usa `clientes.listar` (PV-10).
 * @param {{valor: any, alCambiar: (c: any) => void, etiqueta?: string}} p
 */
export function BuscarCliente({ valor, alCambiar, etiqueta = 'Cliente' }) {
  const [texto, setTexto] = useState('');
  const [buscado, setBuscado] = useState('');
  useEffect(() => { const t = setTimeout(() => setBuscado(texto.trim()), 250); return () => clearTimeout(t); }, [texto]);
  const lista = usarConsulta(buscado.length >= 2 ? 'clientes.listar' : 'sesion.personas', buscado.length >= 2 ? { filtro: { texto: buscado }, porPagina: 6 } : {});
  if (valor) {
    return html`<div class="srv-cliente-elegido">
      <${Avatar} nombre=${valor.nombre} tamano=${32} />
      <span class="srv-cliente-elegido__textos"><strong>${valor.nombre}</strong>
        <span class="srv-tenue">${valor.telefono ? formatoTelefono(valor.telefono) : ''}${valor.barrio ? ` · ${valor.barrio}` : ''}</span></span>
      <button type="button" class="srv-enlace-boton" onClick=${() => alCambiar(null)}>Cambiar</button>
    </div>`;
  }
  const elementos = buscado.length >= 2 && lista.estado.value === 'listo' ? lista.datos.value?.elementos ?? [] : [];
  return html`<div class="srv-buscar-cliente">
    <${Campo} etiqueta=${etiqueta} tipo="buscar" valor=${texto} alCambiar=${setTexto} marcador="Nombre, celular o documento" />
    ${buscado.length >= 2 && html`<ul class="srv-buscar-cliente__lista" aria-label="Clientes encontrados">
      ${lista.estado.value === 'cargando' && !elementos.length ? html`<li><${Esqueleto} forma="lista" filas=${2} /></li>`
        : !elementos.length ? html`<li class="srv-tenue srv-buscar-cliente__nada">Nadie coincide con «${buscado}».</li>`
          : elementos.map((c) => html`<li key=${c.id}>
            <button type="button" class="srv-buscar-cliente__opcion" onClick=${() => alCambiar(c)}>
              <${Avatar} nombre=${c.nombre} tamano=${24} />
              <span>${c.nombre}</span>
              <${Icono} nombre="chevron-right" tamano=${16} />
            </button></li>`)}
    </ul>`}
  </div>`;
}
