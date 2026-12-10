// @ts-check
/**
 * `#/servicios/planes` (PV-14): planes de mantenimiento recurrente. Unos días antes de cada visita
 * el sistema aparta un horario y se lo propone al cliente; si no lo confirma a tiempo, el cupo se
 * libera y la visita pasa a Solicitudes.
 *
 * Consulta del hash: estado (activo|pausado|en-riesgo|terminado).
 */
import { html } from '../../app/html.js';
import { useState, useEffect } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { construir } from '../../app/enrutador.js';
import { usarEstilos } from '../../app/estilos.js';
import { sumarDias } from '../../nucleo/tiempo.js';
import { formatoFecha, formatoPesos, pluralizar } from '../../nucleo/formato.js';
import {
  Tabla, Pestanas, Chip, Boton, Dialogo, Campo, Selector, Aviso, Vacio, ErrorCarga, Esqueleto, Indicador, notificar,
} from '../../ui/index.js';
import { NavServicios, Cabecera, permite, hoy, textoCupo, BuscarCliente, TEXTO_SOLO_LECTURA } from './comun.js';

const ESTADOS = {
  activo: { texto: 'Activo', tono: 'exito', icono: 'repeat' },
  pausado: { texto: 'Pausado', tono: 'neutro', icono: 'circle-pause' },
  'en-riesgo': { texto: 'En riesgo', tono: 'aviso', icono: 'triangle-alert' },
  terminado: { texto: 'Terminado', tono: 'neutro', icono: 'circle-x' },
};

export default function Planes({ consulta = {} }) {
  usarEstilos(import.meta.url, './servicios.css');
  const activa = ESTADOS[consulta.estado] ? consulta.estado : 'todos';
  const lista = usarConsulta('planes.listar', {});
  const todos = lista.datos.value;
  const puedeEditar = permite('servicios.planes');
  const [editar, setEditar] = useState(/** @type {any} */ (null));
  const filas = (todos ?? []).filter((p) => activa === 'todos' || p.estado === activa);
  const activos = (todos ?? []).filter((p) => p.estado === 'activo');
  const propuestas = activos.filter((p) => p.cupoRetenidoHasta);
  const ingresoMes = activos.reduce((s, p) => s + Math.round(p.precio * 30 / p.frecuenciaDias), 0);

  const columnas = [
    { clave: 'cliente', titulo: 'Cliente', principal: true, render: (p) => html`<span><a href=${`#/clientes/${p.clienteId}`}>${p.cliente?.nombre}</a><br /><span class="srv-tenue">${p.acuario?.nombre}${p.acuario?.litros ? ` · ${p.acuario.litros} L` : ''}</span></span>` },
    { clave: 'frecuencia', titulo: 'Cada', render: (p) => `${p.frecuenciaDias} días` },
    { clave: 'precio', titulo: 'Precio por visita', alinear: 'der', render: (p) => html`<span>${formatoPesos(p.precio)}${p.tarifaSuelta && p.tarifaSuelta > p.precio ? html`<br /><span class="srv-tenue">Suelto: ${formatoPesos(p.tarifaSuelta)}</span>` : ''}</span>` },
    { clave: 'ultima', titulo: 'Última visita', ocultarEnMovil: true, render: (p) => (p.ultimaVisita ? formatoFecha(p.ultimaVisita.inicio, 'corta') : html`<span class="srv-tenue">Sin visitas</span>`) },
    {
      clave: 'proxima', titulo: 'Próxima', render: (p) => {
        if (p.citaPropuesta) {
          return html`<span class="srv-celda-estado">
            <a class="srv-enlace" href=${'#' + construir('/servicios/agenda', {}, { semana: p.citaPropuesta.inicio.slice(0, 10), cita: p.citaPropuesta.id })}>${textoCupo(p.citaPropuesta.inicio)}</a>
            ${p.citaPropuesta.estado === 'reservada' && html`<${Chip} tono="aviso" icono="hourglass">${p.cupoRetenidoHasta ? `Propuesta, apartada hasta el ${formatoFecha(p.cupoRetenidoHasta, 'dia')}` : 'Por confirmar'}</${Chip}>`}
          </span>`;
        }
        return p.proximaVisita ? html`<span>${formatoFecha(p.proximaVisita, 'corta')}</span>` : html`<span class="srv-tenue">Sin fecha</span>`;
      },
    },
    { clave: 'estado', titulo: 'Estado', render: (p) => { const e = ESTADOS[p.estado]; return html`<${Chip} tono=${e.tono} icono=${e.icono}>${e.texto}</${Chip}>`; } },
    puedeEditar && { clave: 'acciones', titulo: 'Acciones', alinear: 'der', render: (p) => html`<${Boton} tamano="sm" variante="discreto" icono="pencil" alPulsar=${() => setEditar(p)}>Editar</${Boton}>` },
  ].filter(Boolean);

  const cuerpo = () => {
    if (lista.estado.value === 'error' && !todos) return html`<${ErrorCarga} mensaje=${lista.error.value?.mensaje} alReintentar=${() => lista.recargar()} />`;
    if (!todos) return html`<${Esqueleto} forma="tabla" filas=${6} />`;
    return html`<${Tabla} etiqueta="Planes de mantenimiento" columnas=${columnas} filas=${filas} claveFila=${(p) => p.id}
      vacio=${html`<${Vacio} ilustracion="manguera" titulo=${activa === 'todos' ? 'Aún no hay planes de mantenimiento' : 'Ningún plan en este estado'}
        texto="Un plan agenda solo el mantenimiento cada cierto tiempo y le propone el horario al cliente."
        accion=${puedeEditar ? { etiqueta: 'Crear plan', alPulsar: () => setEditar({}) } : undefined} />`} />`;
  };

  return html`<div class="srv-pagina">
    <${Cabecera} titulo="Planes de mantenimiento"
      descripcion=${todos ? `${pluralizar(activos.length, 'plan activo', 'planes activos')}` : 'Mantenimiento recurrente'}
      acciones=${puedeEditar && html`<${Boton} variante="principal" icono="plus" alPulsar=${() => setEditar({})}>Crear plan</${Boton}>`} />
    <${NavServicios} activa="planes" />
    ${!puedeEditar && html`<${Aviso} tono="info">${TEXTO_SOLO_LECTURA}</${Aviso}>`}
    ${todos && html`<section class="srv-encargos-resumen" aria-label="Resumen de planes">
      <${Indicador} etiqueta="Planes activos" valor=${activos.length} formato="numero" />
      <${Indicador} etiqueta="Propuestas sin confirmar" valor=${propuestas.length} formato="numero" tono=${propuestas.length ? 'aviso' : 'normal'} />
      <${Indicador} etiqueta="Ingreso mensual estimado" valor=${ingresoMes} formato="pesos" />
      <${Indicador} etiqueta="Visitas realizadas con plan" valor=${(todos ?? []).reduce((s, p) => s + (p.visitasRealizadas || 0), 0)} formato="numero" />
    </section>`}
    <${Pestanas} etiqueta="Estado del plan" activa=${activa}
      pestanas=${[{ id: 'todos', etiqueta: 'Todos', enlace: '/servicios/planes', contador: todos?.length },
        ...Object.entries(ESTADOS).map(([id, e]) => ({ id, etiqueta: e.texto, enlace: `/servicios/planes?estado=${id}`, contador: todos ? todos.filter((p) => p.estado === id).length : undefined }))]} />
    ${cuerpo()}
    ${editar && html`<${DialogoPlan} plan=${editar} frecuencias=${todos?.[0]?.frecuencias ?? [30, 42, 60]} alCerrar=${() => setEditar(null)} />`}
  </div>`;
}

/** Crear o editar un plan. */
function DialogoPlan({ plan, frecuencias, alCerrar }) {
  const nuevo = !plan.id;
  const [cliente, setCliente] = useState(/** @type {any} */ (nuevo ? null : plan.cliente));
  const [acuarioId, setAcuarioId] = useState(plan.acuarioId ?? '');
  const [frecuencia, setFrecuencia] = useState(String(plan.frecuenciaDias ?? frecuencias[0]));
  const [precio, setPrecio] = useState(plan.precio ?? null);
  const [proxima, setProxima] = useState(plan.proximaVisita ?? sumarDias(hoy(), 14));
  const [estado, setEstado] = useState(plan.estado ?? 'activo');
  const [enCurso, setEnCurso] = useState(false);
  const [error, setError] = useState(/** @type {string|null} */ (null));
  const acuarios = usarConsulta(cliente?.id && nuevo ? 'acuarios.listar' : 'sesion.personas', cliente?.id && nuevo ? { clienteId: cliente.id } : {});
  const opcionesAcuario = (nuevo && cliente?.id && Array.isArray(acuarios.datos.value) ? acuarios.datos.value : [])
    .filter((a) => a.clienteId === cliente.id).map((a) => ({ valor: a.id, etiqueta: `${a.nombre}${a.litros ? ` · ${a.litros} L` : ''}` }));
  useEffect(() => { if (nuevo && opcionesAcuario.length === 1 && !acuarioId) setAcuarioId(opcionesAcuario[0].valor); }, [opcionesAcuario.length]);

  const guardar = async () => {
    if (!cliente) { setError('Elige el cliente.'); return; }
    setEnCurso(true);
    const r = await api.planes.guardar({
      plan: { ...(nuevo ? {} : { id: plan.id }), clienteId: cliente.id ?? plan.clienteId, acuarioId, frecuenciaDias: Number(frecuencia), precio: precio || undefined, proximaVisita: proxima || null, estado },
      version: plan.version,
    });
    setEnCurso(false);
    if (!r.ok) { setError(r.error.mensaje); return; }
    notificar({ tono: 'exito', texto: nuevo ? `Plan creado para ${cliente.nombre}.` : 'Plan actualizado.' });
    alCerrar();
  };

  return html`<${Dialogo} abierto=${true} titulo=${nuevo ? 'Crear plan de mantenimiento' : `Plan de ${plan.cliente?.nombre}`}
    descripcion=${nuevo ? 'El sistema propone el horario de cada visita unos días antes y lo aparta para el cliente.' : `${plan.acuario?.nombre}${plan.acuario?.litros ? ` · ${plan.acuario.litros} L` : ''}`}
    alCerrar=${alCerrar}
    acciones=${[{ etiqueta: 'Cancelar', variante: 'discreto', alPulsar: alCerrar }, { etiqueta: nuevo ? 'Crear plan' : 'Guardar cambios', variante: 'principal', cargando: enCurso, alPulsar: guardar }]}>
    <div class="srv-dialogo-agendar">
      ${nuevo && html`<${BuscarCliente} valor=${cliente} alCambiar=${(c) => { setCliente(c); setAcuarioId(''); }} />`}
      ${nuevo && cliente && html`<${Selector} etiqueta="Acuario" valor=${acuarioId} alCambiar=${setAcuarioId} opciones=${opcionesAcuario} marcador="Elige el acuario" />`}
      <${Selector} etiqueta="Frecuencia" valor=${frecuencia} alCambiar=${setFrecuencia}
        opciones=${frecuencias.map((f) => ({ valor: String(f), etiqueta: `Cada ${f} días` }))} />
      <${Campo} etiqueta="Precio por visita" tipo="moneda" valor=${precio} alCambiar=${setPrecio} ayuda="Si lo dejas vacío, se usa la tarifa por litros del acuario." />
      <${Campo} etiqueta="Próxima visita" tipo="fecha" valor=${proxima} alCambiar=${setProxima} />
      ${!nuevo && html`<${Selector} etiqueta="Estado" valor=${estado} alCambiar=${setEstado}
        opciones=${Object.entries(ESTADOS).map(([valor, e]) => ({ valor, etiqueta: e.texto }))} />`}
      ${error && html`<${Aviso} tono="peligro">${error}</${Aviso}>`}
    </div>
  </${Dialogo}>`;
}
