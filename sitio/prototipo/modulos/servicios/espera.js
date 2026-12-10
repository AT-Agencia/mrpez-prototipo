// @ts-check
/**
 * `#/servicios/espera` (PV-14): lista de espera de cupos. Cuando se cancela una visita, el cupo
 * liberado se ofrece al primero compatible con su enlace personal; si no responde a tiempo, pasa al
 * siguiente.
 *
 * Consulta del hash: estado (esperando|ofrecida|asignada|retirada).
 */
import { html } from '../../app/html.js';
import { api, usarConsulta } from '../../app/api.js';
import { construir } from '../../app/enrutador.js';
import { usarEstilos } from '../../app/estilos.js';
import { formatoFecha, formatoHora, pluralizar } from '../../nucleo/formato.js';
import { Tabla, Pestanas, Chip, Boton, Aviso, Vacio, ErrorCarga, Esqueleto, confirmar, notificar } from '../../ui/index.js';
import { NavServicios, Cabecera, permite, textoAcuarios, textoPreferencia, textoCupo, TEXTO_SOLO_LECTURA } from './comun.js';

const ESTADOS = {
  esperando: { texto: 'Esperando', tono: 'neutro', icono: 'hourglass' },
  ofrecida: { texto: 'Cupo ofrecido', tono: 'info', icono: 'send' },
  asignada: { texto: 'Agendada', tono: 'exito', icono: 'calendar-check' },
  retirada: { texto: 'Retirada', tono: 'neutro', icono: 'circle-x' },
};
const PESTANAS = [
  { id: 'activos', etiqueta: 'En espera' },
  { id: 'asignada', etiqueta: 'Agendadas' },
  { id: 'retirada', etiqueta: 'Retiradas' },
];

export default function Espera({ consulta = {} }) {
  usarEstilos(import.meta.url, './servicios.css');
  const activa = PESTANAS.some((p) => p.id === consulta.estado) ? consulta.estado : 'activos';
  const lista = usarConsulta('espera.listar', {});
  const todos = lista.datos.value;
  const puedeAgendar = permite('servicios.agendar');
  const activos = (todos ?? []).filter((e) => ['esperando', 'ofrecida'].includes(e.estado));
  const filas = activa === 'activos' ? activos.map((e, i) => ({ ...e, posicion: i + 1 })) : (todos ?? []).filter((e) => e.estado === activa).reverse();

  const retirar = async (e) => {
    const ok = await confirmar({ titulo: `¿Retirar a ${e.cliente?.nombre} de la lista?`, descripcion: 'Dejará de recibir cupos liberados. Su solicitud sigue abierta en Solicitudes.', confirmar: 'Retirar', destructivo: true });
    if (!ok) return;
    const r = await api.espera.retirar({ id: e.id });
    notificar(r.ok ? { tono: 'exito', texto: `${e.cliente?.nombre} salió de la lista de espera.` } : { tono: 'error', texto: r.error.mensaje });
  };

  const columnas = [
    activa === 'activos' && { clave: 'posicion', titulo: 'Turno', alinear: 'der', ancho: 64, render: (e) => html`<strong>${e.posicion}</strong>` },
    { clave: 'cliente', titulo: 'Cliente', principal: true, render: (e) => html`<a href=${`#/clientes/${e.clienteId}`}>${e.cliente?.nombre}</a>` },
    { clave: 'servicio', titulo: 'Servicio', render: (e) => html`<span>${e.tipoServicio?.nombre}${e.acuarios.length ? html`<br /><span class="srv-tenue">${textoAcuarios(e.acuarios)}</span>` : ''}</span>` },
    { clave: 'preferencia', titulo: 'Prefiere', render: (e) => html`<span>${textoPreferencia(e.preferencia)}${e.zona ? html`<br /><span class="srv-tenue">${e.zona.nombre}</span>` : ''}</span>` },
    { clave: 'esperaDias', titulo: 'Espera', alinear: 'der', render: (e) => (e.esperaDias ? pluralizar(e.esperaDias, 'día', 'días') : 'Hoy') },
    {
      clave: 'estado', titulo: 'Estado', render: (e) => {
        const s = ESTADOS[e.estado];
        return html`<span class="srv-celda-estado"><${Chip} tono=${s.tono} icono=${s.icono}>${s.texto}</${Chip}>
          ${e.estado === 'ofrecida' && e.cupoOfrecido && html`<span class="srv-tenue">${textoCupo(e.cupoOfrecido.inicio)}${e.tecnicoOfrecido ? ` con ${e.tecnicoOfrecido.nombre.split(' ')[0]}` : ''}</span>`}
          ${e.estado === 'ofrecida' && e.ofertaHasta && html`<span class="srv-tenue">Responde hasta el ${formatoFecha(e.ofertaHasta, 'dia')}, ${formatoHora(e.ofertaHasta)}</span>`}
          ${e.estado === 'asignada' && e.cita && html`<a class="srv-enlace" href=${'#' + construir('/servicios/agenda', {}, { semana: e.cita.inicio.slice(0, 10), cita: e.cita.id })}>${textoCupo(e.cita.inicio)}</a>`}
        </span>`;
      },
    },
    puedeAgendar && activa === 'activos' && { clave: 'acciones', titulo: 'Acciones', alinear: 'der', render: (e) => html`<${Boton} tamano="sm" variante="discreto" icono="circle-x" alPulsar=${() => retirar(e)}>Retirar</${Boton}>` },
  ].filter(Boolean);

  const ofrecidas = activos.filter((e) => e.estado === 'ofrecida').length;
  const cuerpo = () => {
    if (lista.estado.value === 'error' && !todos) return html`<${ErrorCarga} mensaje=${lista.error.value?.mensaje} alReintentar=${() => lista.recargar()} />`;
    if (!todos) return html`<${Esqueleto} forma="tabla" filas=${6} />`;
    return html`<${Tabla} etiqueta="Lista de espera" columnas=${columnas} filas=${filas} claveFila=${(e) => e.id}
      vacio=${html`<${Vacio} ilustracion="pecera" titulo=${activa === 'activos' ? 'Nadie está esperando un cupo' : 'Sin registros en esta pestaña'}
        texto=${activa === 'activos' ? 'Desde Solicitudes puedes pasar a alguien a la lista cuando no encuentre horario.' : 'Aquí quedan quienes tomaron un cupo o salieron de la lista.'}
        accion=${activa === 'activos' ? { etiqueta: 'Ir a Solicitudes', href: '/servicios/solicitudes' } : undefined} />`} />`;
  };

  return html`<div class="srv-pagina">
    <${Cabecera} titulo="Lista de espera"
      descripcion=${todos ? `${pluralizar(activos.length, 'persona espera', 'personas esperan')} un cupo${ofrecidas ? ` · ${ofrecidas} con cupo ofrecido` : ''}` : 'Quienes esperan un cupo liberado'} />
    <${NavServicios} activa="espera" />
    <${Aviso} tono="info">Cuando se cancela una visita, el cupo se ofrece al primero de la lista que acepte ese día, franja y zona. Si no responde a tiempo, pasa al siguiente.</${Aviso}>
    ${!puedeAgendar && html`<${Aviso} tono="info">${TEXTO_SOLO_LECTURA}</${Aviso}>`}
    <${Pestanas} etiqueta="Estado" activa=${activa}
      pestanas=${PESTANAS.map((p) => ({ id: p.id, etiqueta: p.etiqueta, enlace: p.id === 'activos' ? '/servicios/espera' : `/servicios/espera?estado=${p.id}`,
        contador: todos ? (p.id === 'activos' ? activos.length : todos.filter((e) => e.estado === p.id).length) : undefined }))} />
    ${cuerpo()}
  </div>`;
}
