// @ts-check
/**
 * `#/hoy` (PV-19): pantalla de inicio de cada persona de la tienda. Dice qué hacer primero, muestra lo
 * que el producto hace solo y permite resolver lo más frecuente sin salir.
 *
 * - Atención y ventas: relevo, por atender ahora (conversaciones, tareas, menciones), hoy sale solo,
 *   lo que corrió solo, oportunidades de recompra, cumpleaños y bonos por vencer.
 * - Coordinación: además, visitas de hoy en vivo y servicios por mover.
 * - Administración: además, el negocio en cuatro cifras, lo que requiere su atención y la actividad.
 * - Técnico: va a su vista `#/tecnico`.
 *
 * Una sola consulta (`hoy.resumen`) que se invalida por eventos: la pantalla se actualiza sola cuando
 * escribe un cliente o entra una reserva. La entrada escalonada ocurre una vez por sesión.
 */
import { html } from '../../app/html.js';
import { useState, useEffect } from 'preact/hooks';
import { usarConsulta } from '../../app/api.js';
import { usarEstilos } from '../../app/estilos.js';
import { navegar } from '../../app/enrutador.js';
import { sesion } from '../../app/acceso.js';
import { formatoFecha, formatoHora, pluralizar } from '../../nucleo/formato.js';
import { nombreDePila } from '../../nucleo/texto.js';
import { Boton, Vacio, ErrorCarga, Esqueleto, usarMovil } from '../../ui/index.js';
import { PanelCliente } from '../clientes/panel-cliente.js';
import { PanelCita } from '../servicios/panel-cita.js';
import { NotaRelevo, PanelEscribirRelevo, PanelHistorial } from './relevo.js';
import { PanelConversacion } from './panel-conversacion.js';
import {
  PorAtender, SaleSolo, CorrioSolo, Oportunidades, CumpleanosYBonos, VisitasHoy, PendientesServicios, Negocio, RequiereAtencion, Actividad,
} from './bloques.js';
import { saludo, cuentaAtras, duracionCorta, ahora, permite, NOMBRE_TURNO, clases } from './comun.js';

/** La entrada escalonada se ve una sola vez por sesión. */
let entradaHecha = false;

export default function Hoy() {
  usarEstilos(import.meta.url, './hoy.css');
  usarEstilos(import.meta.url, '../servicios/servicios.css');
  const rol = sesion.value?.rol ?? null;
  const consulta = usarConsulta('hoy.resumen', {});
  const movil = usarMovil();
  const [conversacion, setConversacion] = useState(/** @type {string|null} */ (null));
  const [cliente, setCliente] = useState(/** @type {string|null} */ (null));
  const [cita, setCita] = useState(/** @type {string|null} */ (null));
  const [escribir, setEscribir] = useState(false);
  const [historial, setHistorial] = useState(false);
  const d = consulta.datos.value;
  const animar = !!d && !entradaHecha;

  useEffect(() => { if (rol === 'tecnico' || d?.redirigir) navegar(d?.redirigir ?? '/tecnico', { reemplazar: true }); }, [rol, d?.redirigir]);
  useEffect(() => { if (d && !d.redirigir) entradaHecha = true; }, [!!d]);

  if (rol === 'tecnico' || d?.redirigir) return html`<div class="hoy"><h1 class="sr-only">Hoy</h1></div>`;

  if (!d) {
    if (consulta.estado.value === 'error') {
      const e = consulta.error.value;
      return html`<div class="hoy"><h1 class="hoy-titulo">Hoy</h1>
        ${e?.codigo === 'SIN_PERMISO'
          ? html`<${Vacio} ilustracion="pez-roca" titulo="Tu rol no tiene una pantalla Hoy" texto="Pide a administración que revise tus permisos." accion=${{ etiqueta: 'Ir al inicio', href: '/' }} />`
          : html`<${ErrorCarga} titulo="No pudimos preparar tu día" mensaje=${e?.mensaje} alReintentar=${() => consulta.recargar()} />`}
      </div>`;
    }
    return html`<div class="hoy" aria-busy="true"><h1 class="hoy-titulo">Hoy</h1>
      ${consulta.lento.value && html`<div class="hoy-esqueleto"><${Esqueleto} forma="tarjeta" /><div class="hoy-columnas"><div><${Esqueleto} forma="lista" filas=${6} /></div><div><${Esqueleto} forma="lista" filas=${4} /></div></div></div>`}
    </div>`;
  }

  const inst = ahora(d.ahora);
  const pila = nombreDePila(d.usuario.nombre);
  const recargar = () => consulta.recargar();
  const alCliente = (/** @type {string} */ id) => setCliente(id);
  const alConversacion = (/** @type {string} */ id) => setConversacion(id);
  const relevoNuevo = d.relevo && !d.relevo.vista;

  /** @type {{id: string, zona: 'ancho'|'principal'|'lado', orden: number, vista: any}[]} */
  const bloques = [];
  const agregar = (/** @type {string} */ id, /** @type {'ancho'|'principal'|'lado'} */ zona, /** @type {number} */ orden, /** @type {any} */ vista) => { if (vista) bloques.push({ id, zona, orden, vista }); };

  if (d.relevo) agregar('relevo', 'ancho', relevoNuevo ? 1 : 40, html`<${NotaRelevo} key=${d.relevo.id} relevo=${d.relevo} alVista=${recargar} alHistorial=${() => setHistorial(true)} />`);
  if (rol === 'administracion') {
    agregar('negocio', 'ancho', 5, html`<${Negocio} datos=${d} />`);
    agregar('requiere', 'principal', 2, html`<${RequiereAtencion} datos=${d} />`);
  }
  if (rol === 'coordinacion') agregar('visitas', 'principal', 2, html`<${VisitasHoy} datos=${d} alAbrir=${setCita} />`);
  agregar('atender', 'principal', 3, html`<${PorAtender} datos=${d} alAbrirConversacion=${alConversacion} alCliente=${alCliente} />`);
  if (rol === 'coordinacion') agregar('servicios', 'lado', 4, html`<${PendientesServicios} datos=${d} alAbrirCita=${setCita} />`);
  if (d.oportunidades) agregar('oportunidades', 'principal', 6, html`<${Oportunidades} datos=${d} alCliente=${alCliente} />`);
  agregar('sale', 'lado', 7, html`<${SaleSolo} datos=${d} />`);
  if (rol === 'administracion') agregar('actividad', 'lado', 12, html`<${Actividad} datos=${d} />`);
  agregar('corrio', 'lado', 9, html`<${CorrioSolo} datos=${d} />`);
  if (permite('clientes.ver')) agregar('celebra', 'lado', 10, html`<${CumpleanosYBonos} datos=${d} alCliente=${alCliente} />`);

  let i = 0;
  const envolver = (/** @type {any} */ b) => html`<div key=${b.id} class=${clases('hoy-pieza', animar && 'hoy-entra')} style=${animar ? `--i:${Math.min(5, i++)}` : undefined} data-bloque=${b.id}>${b.vista}</div>`;
  const porZona = (/** @type {string} */ z) => bloques.filter((b) => b.zona === z).sort((a, b) => a.orden - b.orden);

  return html`<div class=${clases('hoy', `hoy--${rol}`)}>
    <header class=${clases('hoy-cabecera', animar && 'hoy-entra')} style=${animar ? '--i:0' : undefined}>
      <div class="hoy-cabecera__textos">
        <p class="hoy-fecha">${capitalizar(formatoFecha(inst, 'larga'))}, turno de ${NOMBRE_TURNO[d.turno.clave]} <span class="hoy-tenue">(${formatoHora(d.turno.inicio)} a ${formatoHora(d.turno.fin)})</span></p>
        <h1 class="hoy-titulo">${saludo(inst)}, ${pila}</h1>
        <p class="hoy-lema">${lema(d, inst)}</p>
      </div>
      ${permite('relevo.escribir') && html`<div class="hoy-cabecera__acciones">
        <${Boton} icono="square-pen" alPulsar=${() => setEscribir(true)}>Dejar nota de relevo</${Boton}>
      </div>`}
    </header>
    ${movil
      ? html`<div class="hoy-columna">${[...bloques].sort((a, b) => a.orden - b.orden).map(envolver)}</div>`
      : html`${porZona('ancho').map(envolver)}
        <div class="hoy-columnas">
          <div class="hoy-columna hoy-columna--principal">${porZona('principal').map(envolver)}</div>
          <div class="hoy-columna hoy-columna--lado">${porZona('lado').map(envolver)}</div>
        </div>`}

    <${PanelConversacion} conversacionId=${conversacion} alCerrar=${() => setConversacion(null)} />
    <${PanelCliente} clienteId=${cliente} abierto=${!!cliente} alCerrar=${() => setCliente(null)} />
    ${(rol === 'coordinacion' || rol === 'administracion') && html`<${PanelCita} citaId=${cita} alCerrar=${() => setCita(null)} tecnicos=${d.tecnicos ?? []} />`}
    <${PanelEscribirRelevo} abierto=${escribir} alCerrar=${() => setEscribir(false)} borrador=${d.borradorRelevo} turno=${d.turno} alPublicada=${recargar} />
    <${PanelHistorial} abierto=${historial} alCerrar=${() => setHistorial(false)} relevo=${d.relevo} />
  </div>`;
}

/** @param {string} s */
const capitalizar = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * La frase que dice qué hacer primero. Se calcula con los datos: nunca inventa.
 * @param {any} d @param {string} inst
 */
function lema(d, inst) {
  const abiertas = d.porResponder.filter((/** @type {any} */ c) => cuentaAtras(c.ventana, inst).abierta);
  const vencidas = d.tareas.vencidas;
  const partes = [];
  if (d.rol === 'administracion') {
    const n = d.alertas.length + d.ofertasPorAprobar.length + (d.revisionPendiente ? 1 : 0);
    partes.push(n ? `${n === 1 ? 'Hay una cosa' : `Hay ${n} cosas`} que requieren tu atención.` : 'Nada requiere tu atención: las conexiones y las aprobaciones están al día.');
  } else if (d.relevo && !d.relevo.vista && d.relevo.puntos.some((/** @type {any} */ p) => p.estado === 'urgente')) {
    partes.push(`Empieza por la nota de ${nombreDePila(d.relevo.autor?.nombre ?? '')}: trae un punto urgente.`);
  } else if (abiertas.length && permite('conversaciones.responder')) {
    const c = abiertas[0];
    partes.push(`Empieza por responder a ${nombreDePila(c.nombre)}: su ventana de WhatsApp cierra en ${duracionCorta(cuentaAtras(c.ventana, inst).minutos)}.`);
  } else if (d.rol === 'coordinacion' && d.servicios?.porConfirmar.total) {
    partes.push(`Empieza por confirmar ${pluralizar(d.servicios.porConfirmar.total, 'visita', 'visitas')} de los próximos días.`);
  } else if (vencidas) {
    const t = [...d.tareas.mias, ...d.tareas.equipo].find((/** @type {any} */ x) => x.vencida);
    partes.push(`Empieza por «${t?.titulo ?? 'la tarea vencida'}».`);
  } else {
    partes.push('Todo al día por ahora.');
  }
  const resto = [];
  if (d.rol !== 'administracion' && abiertas.length > 1) resto.push(pluralizar(abiertas.length, 'conversación espera', 'conversaciones esperan'));
  if (vencidas) resto.push(pluralizar(vencidas, 'tarea vencida', 'tareas vencidas'));
  if (d.citas?.length) resto.push(pluralizar(d.citas.length, 'visita hoy', 'visitas hoy'));
  const sale = d.saleSolo.pendientes.reduce((s, /** @type {any} */ p) => s + (p.tipo === 'ventas' ? 0 : p.cantidad), 0);
  if (sale) resto.push(`${pluralizar(sale, 'envío sale solo', 'envíos salen solos')} más tarde`);
  if (resto.length) partes.push(`${capitalizar(unir(resto))}.`);
  return partes.join(' ');
}

/** «a, b y c». @param {string[]} xs */
const unir = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`);
