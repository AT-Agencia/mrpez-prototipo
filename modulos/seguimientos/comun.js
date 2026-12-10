// @ts-check
/**
 * Piezas compartidas de Seguimientos (PV-12): permisos, cabecera, navegación de la sección, nombres y
 * tonos de estado, descripción legible de cada paso y buscador de clientes.
 */
import { html } from '../../app/html.js';
import { useState, useEffect } from 'preact/hooks';
import { sesion } from '../../app/acceso.js';
import { usarConsulta, instante } from '../../app/api.js';
import { puede } from '../../nucleo/permisos.js';
import { formatoFecha, formatoHora, pluralizar } from '../../nucleo/formato.js';
import { diaCivil, sumarDias } from '../../nucleo/tiempo.js';
import { Chip, Pestanas, Campo, Icono, Avatar, Esqueleto } from '../../ui/index.js';

/** ¿La sesión puede hacer esta acción? */
export const permite = (/** @type {string} */ accion, /** @type {any} */ registro) => puede(sesion.value ?? null, accion, registro);
export const ahora = () => instante.value || new Date().toISOString();

export const ESTADOS_SEGUIMIENTO = {
  activo: { texto: 'Activo', tono: 'exito', icono: 'circle-play' },
  pausado: { texto: 'En pausa', tono: 'neutro', icono: 'circle-pause' },
  borrador: { texto: 'Borrador', tono: 'aviso', icono: 'pencil' },
};

export const ESTADOS_INSCRIPCION = {
  activa: { texto: 'En curso', tono: 'info', icono: 'circle-play' },
  pausada: { texto: 'En pausa', tono: 'aviso', icono: 'circle-pause' },
  completada: { texto: 'Completó', tono: 'exito', icono: 'circle-check' },
  'objetivo-cumplido': { texto: 'Objetivo cumplido', tono: 'exito', icono: 'trophy' },
  baja: { texto: 'Baja', tono: 'peligro', icono: 'ban' },
  interrumpida: { texto: 'Salió', tono: 'neutro', icono: 'circle-x' },
};

export const PAUSA = {
  respuesta: 'El cliente respondió; sigue cuando se cierre la conversación',
  persona: 'Pausado por el equipo',
  'seguimiento-pausado': 'El seguimiento está en pausa',
};

/** Resultado de un paso ejecutado. */
export const RESULTADOS = {
  enviado: { texto: 'Enviado', tono: 'exito', icono: 'send' },
  retenido: { texto: 'Programado', tono: 'info', icono: 'calendar-clock' },
  pendiente: { texto: 'Programado', tono: 'info', icono: 'calendar-clock' },
  omitido: { texto: 'Bloqueado', tono: 'aviso', icono: 'ban' },
  fallido: { texto: 'No se entregó', tono: 'peligro', icono: 'circle-x' },
  'tarea-creada': { texto: 'Tarea creada', tono: 'info', icono: 'list-todo' },
  'bono-emitido': { texto: 'Bono emitido', tono: 'exito', icono: 'ticket-percent' },
  'condicion-cumplida': { texto: 'Salió por condición', tono: 'neutro', icono: 'git-branch' },
  'condicion-no-cumplida': { texto: 'No cumplió la condición', tono: 'neutro', icono: 'git-branch' },
};

/** Tipos de paso: icono, nombre y ayuda. */
export const TIPOS_PASO = {
  esperar: { nombre: 'Esperar', icono: 'hourglass', ayuda: 'Días, semanas o meses antes del siguiente paso.' },
  enviar: { nombre: 'Enviar mensaje', icono: 'send', ayuda: 'Una plantilla aprobada de WhatsApp.' },
  condicion: { nombre: 'Condición', icono: 'git-branch', ayuda: 'Comprueba algo y sigue, salta o termina.' },
  tarea: { nombre: 'Tarea para el equipo', icono: 'list-todo', ayuda: 'Llamar, revisar o recordar algo en mostrador.' },
  bono: { nombre: 'Emitir bono', icono: 'ticket-percent', ayuda: 'Un descuento con código para el cliente.' },
  salida: { nombre: 'Fin del seguimiento', icono: 'flag', ayuda: 'Cierra el recorrido con un motivo.' },
};

export const CONDICIONES = {
  respondio: 'El cliente respondió',
  'compro-categoria': 'Compró una categoría',
  'tiene-consentimiento': 'Autorizó promociones',
  'abrio-enlace': 'Abrió el enlace',
  reservo: 'Reservó la visita',
  'bono-canjeado': 'Usó el bono',
  'beneficio-disponible': 'Tiene el mantenimiento incluido disponible',
};
export const ENTONCES = { continuar: 'Sigue; si no, termina', saltar: 'Salta el paso siguiente', terminar: 'Termina el seguimiento' };
export const TIPOS_TAREA = { llamar: 'Llamar', general: 'Recordatorio', 'revisar-datos': 'Revisar datos', oportunidad: 'Oportunidad de venta' };
export const ROLES_TAREA = { atencion: 'Atención y ventas', coordinacion: 'Coordinación de mantenimiento', administracion: 'Administración' };

/** «3 días», «1 semana», «mes 4». @param {any} c */
export function textoEspera(c = {}) {
  if (c.antesDeVencerBono != null) return `${pluralizar(c.antesDeVencerBono, 'día', 'días')} antes de que venza el bono`;
  const partes = [];
  if (c.meses) partes.push(pluralizar(c.meses, 'mes', 'meses'));
  if (c.semanas) partes.push(pluralizar(c.semanas, 'semana', 'semanas'));
  if (c.dias) partes.push(pluralizar(c.dias, 'día', 'días'));
  const base = partes.join(' y ') || 'Sin espera';
  const desde = c.desdeInicio ? ' desde el inicio' : '';
  return `${base}${desde}${c.hora ? `, a las ${formatoHora(c.hora)}` : ''}`;
}

/**
 * Una línea que explica el paso. @param {any} paso @param {Record<string, any>} [plantillas] id → plantilla
 */
export function describirPaso(paso, plantillas = {}) {
  const c = paso?.config ?? {};
  switch (paso?.tipo) {
    case 'esperar': return `Espera ${textoEspera(c)}`;
    case 'enviar': {
      const pl = plantillas[c.plantillaId];
      return pl ? `Plantilla «${pl.nombre}»` : 'Sin plantilla elegida';
    }
    case 'condicion': {
      const que = CONDICIONES[c.si] ?? 'Sin condición';
      const valor = c.si === 'compro-categoria' && c.valor ? ` ${c.valor === '*' ? 'cualquiera' : c.valor}${c.dias ? ` en los últimos ${c.dias} días` : ''}` : '';
      return `Si: ${que.toLowerCase()}${valor} → ${(ENTONCES[c.entonces] ?? '').toLowerCase()}`;
    }
    case 'tarea': return `${TIPOS_TAREA[c.tipo] ?? 'Tarea'} · ${ROLES_TAREA[c.rolDestino] ?? 'Equipo'}`;
    case 'bono': return `Bono del ${c.porcentaje ?? '—'} %${c.vigencia === 'cumpleanos' ? ' válido en el mes del cumpleaños' : c.vigencia?.dias ? ` por ${c.vigencia.dias} días` : ''}`;
    case 'salida': return c.motivo ?? 'Termina el recorrido';
    default: return '';
  }
}

/** @param {{estado: string}} p */
export function ChipSeguimiento({ estado }) {
  const e = ESTADOS_SEGUIMIENTO[estado] ?? { texto: estado, tono: 'neutro', icono: 'circle' };
  return html`<${Chip} tono=${e.tono} icono=${e.icono}>${e.texto}</${Chip}>`;
}

/** @param {{estado: string}} p */
export function ChipInscripcion({ estado }) {
  const e = ESTADOS_INSCRIPCION[estado] ?? { texto: estado, tono: 'neutro', icono: 'circle' };
  return html`<${Chip} tono=${e.tono} icono=${e.icono}>${e.texto}</${Chip}>`;
}

/** @param {{resultado: string}} p */
export function ChipResultado({ resultado }) {
  const e = RESULTADOS[resultado] ?? { texto: resultado, tono: 'neutro', icono: 'circle' };
  return html`<${Chip} tono=${e.tono} icono=${e.icono}>${e.texto}</${Chip}>`;
}

/** Icono del disparador. @param {any} d */
export const iconoDisparador = (d) => ({
  'compra-kit': d?.config?.requiereBeneficio ? 'wrench' : 'shopping-bag', 'compra-categoria': 'repeat', 'servicio-realizado': 'calendar-check',
  'fecha-anual': 'cake', inactividad: 'user-round', segmento: 'users', manual: 'user-plus',
}[d?.tipo] ?? 'workflow');

/** Cabecera de página: único h1, descripción, acciones y extra (chips). */
export function Cabecera({ titulo, descripcion, acciones, extra, volver }) {
  return html`<header class="seg-cabecera">
    <div class="seg-cabecera__textos">
      ${volver && html`<a class="seg-volver" href=${volver.href}><${Icono} nombre="arrow-left" tamano=${16} />${volver.texto}</a>`}
      <div class="seg-cabecera__fila"><h1 class="seg-cabecera__titulo">${titulo}</h1>${extra}</div>
      ${descripcion && html`<p class="seg-cabecera__descripcion">${descripcion}</p>`}
    </div>
    ${acciones && html`<div class="seg-cabecera__acciones">${acciones}</div>`}
  </header>`;
}

/** Pestañas de la sección. @param {{activa: 'lista'|'actividad'}} p */
export function NavSeguimientos({ activa }) {
  return html`<div class="seg-nav"><${Pestanas} etiqueta="Vistas de Seguimientos" activa=${activa}
    pestanas=${[{ id: 'lista', etiqueta: 'Seguimientos', icono: 'workflow', enlace: '/seguimientos' }, { id: 'actividad', etiqueta: 'Actividad', icono: 'activity', enlace: '/seguimientos?vista=actividad' }]} /></div>`;
}

/** «Hoy, 2:30 p. m.», «Mañana, 9:00 a. m.» o «mié 10 dic, 9:00 a. m.». @param {string|null|undefined} inst */
export function cuandoCorto(inst) {
  if (!inst) return '—';
  const hoy = diaCivil(ahora());
  const dia = diaCivil(inst);
  const prefijo = dia === hoy ? 'Hoy' : dia === sumarDias(hoy, 1) ? 'Mañana' : dia === sumarDias(hoy, -1) ? 'Ayer' : formatoFecha(inst, 'dia');
  return `${prefijo}, ${formatoHora(inst)}`;
}

/**
 * Buscador de clientes para diálogos: escribe y elige. Usa `clientes.listar`.
 * @param {{valor: any, alCambiar: (c: any) => void, etiqueta?: string}} p
 */
export function BuscarCliente({ valor, alCambiar, etiqueta = 'Cliente' }) {
  const [texto, setTexto] = useState('');
  const [buscado, setBuscado] = useState('');
  useEffect(() => { const t = setTimeout(() => setBuscado(texto.trim()), 250); return () => clearTimeout(t); }, [texto]);
  const lista = usarConsulta(buscado.length >= 2 ? 'clientes.listar' : 'sesion.personas', buscado.length >= 2 ? { filtro: { texto: buscado }, porPagina: 6 } : {});
  if (valor) {
    return html`<div class="seg-cliente-elegido">
      <${Avatar} nombre=${valor.nombre} tamano=${32} />
      <span class="seg-cliente-elegido__textos"><strong>${valor.nombre}</strong>${valor.barrio ? html`<span class="seg-tenue">${valor.barrio}</span>` : ''}</span>
      <button type="button" class="seg-enlace-boton" onClick=${() => alCambiar(null)}>Cambiar</button>
    </div>`;
  }
  const elementos = buscado.length >= 2 && lista.estado.value === 'listo' ? lista.datos.value?.elementos ?? [] : [];
  return html`<div class="seg-buscar-cliente">
    <${Campo} etiqueta=${etiqueta} tipo="buscar" valor=${texto} alCambiar=${setTexto} marcador="Nombre, celular o documento" />
    ${buscado.length >= 2 && html`<ul class="seg-buscar-cliente__lista" aria-label="Clientes encontrados">
      ${lista.estado.value === 'cargando' && !elementos.length ? html`<li><${Esqueleto} forma="lista" filas=${2} /></li>`
        : !elementos.length ? html`<li class="seg-tenue seg-buscar-cliente__nada">Nadie coincide con «${buscado}».</li>`
          : elementos.map((c) => html`<li key=${c.id}>
            <button type="button" class="seg-buscar-cliente__opcion" onClick=${() => alCambiar(c)}>
              <${Avatar} nombre=${c.nombre} tamano=${24} />
              <span>${c.nombre}</span>
              <${Icono} nombre="chevron-right" tamano=${16} />
            </button></li>`)}
    </ul>`}
  </div>`;
}
