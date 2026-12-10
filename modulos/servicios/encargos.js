// @ts-check
/**
 * `#/servicios/encargos` (PV-14): encargos semanales de alimento vivo. El pedido al proveedor se
 * cierra cada semana a la hora configurada; al llegar, se registra completo o parcial y se avisa a
 * cada cliente (recoger en la tienda o domicilio).
 *
 * Consulta del hash: semana (fecha), estado (filtro de la tabla).
 */
import { html } from '../../app/html.js';
import { useState } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { navegar, construir } from '../../app/enrutador.js';
import { usarEstilos } from '../../app/estilos.js';
import { sumarDias, compararInstantes } from '../../nucleo/tiempo.js';
import { formatoFecha, formatoHora, formatoPesos, formatoNumero, pluralizar } from '../../nucleo/formato.js';
import {
  Tabla, Chip, Boton, Dialogo, Campo, Selector, Interruptor, Aviso, Vacio, ErrorCarga, Esqueleto, Indicador, notificar, confirmar,
} from '../../ui/index.js';
import { NavServicios, Cabecera, permite, hoy, ahora, semanaDe, textoSemana, BuscarCliente, TEXTO_SOLO_LECTURA } from './comun.js';

const ESTADOS = {
  pedido: { texto: 'Pedido', tono: 'neutro', icono: 'clipboard-list' },
  cerrado: { texto: 'Pedido al proveedor', tono: 'info', icono: 'truck' },
  'llego-parcial': { texto: 'Llegó una parte', tono: 'aviso', icono: 'package' },
  llego: { texto: 'Llegó, cliente avisado', tono: 'exito', icono: 'package-check' },
  entregado: { texto: 'Entregado', tono: 'exito', icono: 'check' },
  cancelado: { texto: 'Cancelado', tono: 'neutro', icono: 'ban' },
};
const POR_LLEGAR = ['pedido', 'cerrado', 'llego-parcial'];

export default function Encargos({ consulta = {} }) {
  usarEstilos(import.meta.url, './servicios.css');
  const { lunes } = semanaDe(consulta.semana || hoy());
  const semana = usarConsulta('encargos.semana', { semana: lunes });
  const d = semana.datos.value;
  const puede = permite('servicios.encargos');
  const [seleccion, setSeleccion] = useState(/** @type {string[]} */ ([]));
  const [nuevo, setNuevo] = useState(false);
  const [enCurso, setEnCurso] = useState(false);
  const ir = (s) => navegar(construir('/servicios/encargos', {}, s ? { semana: s } : {}), { reemplazar: true });

  const encargos = d?.encargos ?? [];
  const porProducto = new Map();
  for (const e of encargos.filter((x) => x.estado !== 'cancelado')) porProducto.set(e.producto?.nombre ?? 'Producto', (porProducto.get(e.producto?.nombre ?? 'Producto') ?? 0) + e.cantidad);
  const pendientes = encargos.filter((e) => POR_LLEGAR.includes(e.estado));

  const registrar = async (parcial) => {
    const ids = seleccion.filter((id) => pendientes.some((e) => e.id === id));
    if (!ids.length) return;
    const ok = await confirmar({
      titulo: parcial ? `¿Llegó una parte de ${pluralizar(ids.length, 'encargo', 'encargos')}?` : `¿Llegaron ${pluralizar(ids.length, 'encargo', 'encargos')}?`,
      descripcion: parcial ? 'Avisamos a cada cliente que llegó una parte y que le contamos cuando entre el resto.' : 'Avisamos por WhatsApp a cada cliente: recoger en la tienda o, si lo pidió, que hoy se lo llevamos.',
      confirmar: 'Registrar y avisar',
    });
    if (!ok) return;
    setEnCurso(true);
    const r = await api.encargos.registrarLlegada({ ids, parcial });
    setEnCurso(false);
    setSeleccion([]);
    notificar(r.ok ? { tono: 'exito', texto: `Llegada registrada. ${pluralizar(r.datos.avisados, 'cliente avisado', 'clientes avisados')}.` } : { tono: 'error', texto: r.error.mensaje });
  };

  const columnas = [
    { clave: 'cliente', titulo: 'Cliente', principal: true, render: (e) => html`<a href=${`#/clientes/${e.clienteId}`}>${e.cliente?.nombre}</a>` },
    { clave: 'producto', titulo: 'Producto', render: (e) => e.producto?.nombre ?? '—' },
    { clave: 'cantidad', titulo: 'Cantidad', alinear: 'der', render: (e) => formatoNumero(e.cantidad) },
    { clave: 'valor', titulo: 'Valor', alinear: 'der', ocultarEnMovil: true, render: (e) => (e.producto?.precio ? formatoPesos(e.producto.precio * e.cantidad) : '—') },
    { clave: 'entrega', titulo: 'Entrega', render: (e) => html`<${Chip} icono=${e.aDomicilio ? 'truck' : 'store'}>${e.aDomicilio ? 'Domicilio' : 'Recoge en la tienda'}</${Chip}>` },
    { clave: 'estado', titulo: 'Estado', render: (e) => { const s = ESTADOS[e.estado]; return html`<span class="srv-celda-estado"><${Chip} tono=${s.tono} icono=${s.icono}>${s.texto}</${Chip}>${e.avisadoEn ? html`<span class="srv-tenue">Avisado ${formatoFecha(e.avisadoEn, 'dia')}, ${formatoHora(e.avisadoEn)}</span>` : ''}</span>`; } },
  ];

  const cuerpo = () => {
    if (semana.estado.value === 'error' && !d) return html`<${ErrorCarga} mensaje=${semana.error.value?.mensaje} alReintentar=${() => semana.recargar()} />`;
    if (!d) return html`<${Esqueleto} forma="indicadores" /><${Esqueleto} forma="tabla" filas=${5} />`;
    const faltan = compararInstantes(d.cierreEn, ahora()) > 0;
    return html`
      <section class="srv-encargos-resumen" aria-label="Resumen de la semana">
        <${Indicador} etiqueta="Encargos" valor=${encargos.filter((e) => e.estado !== 'cancelado').length} formato="numero" />
        <${Indicador} etiqueta="Por llegar" valor=${pendientes.length} formato="numero" tono=${pendientes.length && d.cerrado ? 'aviso' : 'normal'} />
        <${Indicador} etiqueta="A domicilio" valor=${encargos.filter((e) => e.aDomicilio && e.estado !== 'cancelado').length} formato="numero" />
        <${Indicador} etiqueta="Valor de la semana" valor=${encargos.filter((e) => e.estado !== 'cancelado').reduce((s, e) => s + (e.producto?.precio ?? 0) * e.cantidad, 0)} formato="pesos" />
      </section>
      ${d.cerrado ? html`<${Aviso} tono="info" titulo="Pedido cerrado">El pedido de esta semana se cerró a las ${formatoHora(d.cierreEn)} del ${formatoFecha(d.cierreEn, 'larga')}. Los encargos nuevos entran a la semana siguiente.</${Aviso}>`
        : faltan && html`<${Aviso} tono="aviso" titulo=${`El pedido se cierra el ${formatoFecha(d.cierreEn, 'larga')} a las ${formatoHora(d.cierreEn)}`}>
          Para el proveedor: ${[...porProducto.entries()].map(([n, c]) => `${n}: ${c}`).join(' · ') || 'todavía no hay encargos'}.
        </${Aviso}>`}
      <${Tabla} etiqueta="Encargos de la semana" columnas=${columnas} filas=${encargos} claveFila=${(e) => e.id}
        seleccionables=${puede && pendientes.length > 0} seleccion=${seleccion} alSeleccionar=${setSeleccion}
        accionesLote=${html`
          <${Boton} tamano="sm" variante="principal" icono="package-check" cargando=${enCurso} alPulsar=${() => registrar(false)}>Llegó completo</${Boton}>
          <${Boton} tamano="sm" icono="package" alPulsar=${() => registrar(true)}>Llegó una parte</${Boton}>`}
        vacio=${html`<${Vacio} ilustracion="burbujas" titulo="Sin encargos esta semana"
          texto="Registra aquí los pedidos de artemia, dafnia o tubifex de los clientes para incluirlos en el pedido al proveedor."
          accion=${puede ? { etiqueta: 'Nuevo encargo', alPulsar: () => setNuevo(true) } : undefined} />`} />
      ${puede && pendientes.length > 0 && !seleccion.length && html`<p class="srv-tenue">Marca los encargos que llegaron para avisar a los clientes.</p>`}`;
  };

  return html`<div class="srv-pagina">
    <${Cabecera} titulo="Encargos de alimento vivo" descripcion=${`Semana del ${textoSemana(lunes)}`}
      acciones=${html`
        <${Boton} soloIcono icono="chevron-left" etiqueta="Semana anterior" alPulsar=${() => ir(sumarDias(lunes, -7))} />
        <${Boton} soloIcono icono="chevron-right" etiqueta="Semana siguiente" alPulsar=${() => ir(sumarDias(lunes, 7))} />
        <${Boton} variante="discreto" deshabilitado=${lunes === semanaDe(hoy()).lunes} alPulsar=${() => ir(null)}>Esta semana</${Boton}>
        ${puede && html`<${Boton} variante="principal" icono="plus" alPulsar=${() => setNuevo(true)}>Nuevo encargo</${Boton}>`}`} />
    <${NavServicios} activa="encargos" />
    ${!puede && html`<${Aviso} tono="info">${TEXTO_SOLO_LECTURA}</${Aviso}>`}
    ${cuerpo()}
    ${nuevo && d && html`<${DialogoEncargo} productos=${d.productos} cerrado=${d.cerrado} alCerrar=${() => setNuevo(false)} />`}
  </div>`;
}

function DialogoEncargo({ productos, cerrado, alCerrar }) {
  const [cliente, setCliente] = useState(/** @type {any} */ (null));
  const [productoId, setProductoId] = useState(productos[0]?.id ?? '');
  const [cantidad, setCantidad] = useState('1');
  const [domicilio, setDomicilio] = useState(false);
  const [enCurso, setEnCurso] = useState(false);
  const [error, setError] = useState(/** @type {string|null} */ (null));
  const producto = productos.find((p) => p.id === productoId);
  const crear = async () => {
    if (!cliente) { setError('Elige el cliente.'); return; }
    setEnCurso(true);
    const r = await api.encargos.crear({ clienteId: cliente.id, productoId, cantidad: Number(cantidad), aDomicilio: domicilio });
    setEnCurso(false);
    if (!r.ok) { setError(r.error.mensaje); return; }
    notificar({ tono: 'exito', texto: `Encargo de ${cliente.nombre} registrado para la semana del ${textoSemana(r.datos.semana)}.` });
    alCerrar();
  };
  return html`<${Dialogo} abierto=${true} titulo="Nuevo encargo" descripcion=${cerrado ? 'El pedido de esta semana ya cerró: el encargo entra a la semana siguiente.' : 'Entra al pedido de esta semana.'}
    alCerrar=${alCerrar}
    acciones=${[{ etiqueta: 'Cancelar', variante: 'discreto', alPulsar: alCerrar }, { etiqueta: 'Registrar encargo', variante: 'principal', cargando: enCurso, alPulsar: crear }]}>
    <div class="srv-dialogo-agendar">
      <${BuscarCliente} valor=${cliente} alCambiar=${setCliente} />
      <${Selector} etiqueta="Producto" valor=${productoId} alCambiar=${setProductoId}
        opciones=${productos.map((p) => ({ valor: p.id, etiqueta: p.nombre, descripcion: p.precio ? formatoPesos(p.precio) : undefined }))} />
      <${Campo} etiqueta="Cantidad" tipo="numero" valor=${cantidad} alCambiar=${setCantidad} min="1" max="50"
        ayuda=${producto?.precio && Number(cantidad) > 0 ? `Total: ${formatoPesos(producto.precio * Number(cantidad))}` : undefined} />
      <${Interruptor} etiqueta="Llevar a domicilio" activo=${domicilio} alCambiar=${setDomicilio} descripcion="Si no, el cliente lo recoge en la tienda." />
      ${error && html`<${Aviso} tono="peligro">${error}</${Aviso}>`}
    </div>
  </${Dialogo}>`;
}
