// @ts-check
/**
 * Pestañas de la hoja de vida (PV-10): acuarios con historial y parámetros, historial unificado,
 * compras con detalle de factura y mensajes.
 */
import { html } from '../../app/html.js';
import { useState } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { navegar, construir } from '../../app/enrutador.js';
import { formatoPesos, formatoFecha, formatoHora, formatoNumero, pluralizar } from '../../nucleo/formato.js';
import {
  Boton, Campo, Selector, Tarjeta, ParesValor, Tabla, Panel, Dialogo, Aviso, Chip, Vacio, SegunConsulta, Esqueleto, ErrorCarga,
  LineaDeTiempo, TarjetaAcuario, GraficoLineas, Segmentado, Burbuja, Icono, TIPOS_LINEA, notificar,
} from '../../ui/index.js';
import { hrefDe } from '../../ui/util.js';
import { permite } from './comun.js';

// ─────────────────────────────────────────────────────────────────────────────
// Acuarios
// ─────────────────────────────────────────────────────────────────────────────

const PARAMETROS = [
  { valor: 'ph', etiqueta: 'pH', unidad: '' },
  { valor: 'temperatura', etiqueta: 'Temperatura', unidad: ' °C' },
  { valor: 'amonio', etiqueta: 'Amonio', unidad: ' mg/L' },
  { valor: 'nitritos', etiqueta: 'Nitritos', unidad: ' mg/L' },
  { valor: 'nitratos', etiqueta: 'Nitratos', unidad: ' mg/L' },
];
const TIPOS_ACUARIO = [{ valor: 'acuario', etiqueta: 'Acuario' }, { valor: 'pecera', etiqueta: 'Pecera' }, { valor: 'bettera', etiqueta: 'Bettera' }];
const ESTADO_CITA = { programada: 'Programada', confirmada: 'Confirmada', 'en-curso': 'En curso', realizada: 'Realizada', cancelada: 'Cancelada', fallida: 'No se pudo hacer', reprogramada: 'Reprogramada' };

/** @param {{acuario?: any, clienteId: string, abierto: boolean, alCerrar: () => void}} p */
function DialogoAcuario({ acuario, clienteId, abierto, alCerrar }) {
  const [f, setF] = useState(() => ({ nombre: acuario?.nombre ?? '', tipo: acuario?.tipo ?? 'acuario', litros: acuario?.litros ?? '', filtracion: acuario?.filtracion ?? '', frecuencia: acuario?.frecuenciaMantenimientoDias ?? '' }));
  const [error, setError] = useState(/** @type {any} */ (null));
  const [enCurso, setEnCurso] = useState(false);
  const poner = (k, v) => { setF((x) => ({ ...x, [k]: v })); setError(null); };
  const guardar = async () => {
    setEnCurso(true);
    const datos = { ...(acuario ? { id: acuario.id } : { clienteId }), nombre: f.nombre, tipo: f.tipo, litros: f.litros, filtracion: f.filtracion, frecuenciaMantenimientoDias: f.frecuencia === '' ? null : f.frecuencia };
    const r = await api.acuarios.guardar({ acuario: datos, version: acuario?.version });
    setEnCurso(false);
    if (!r.ok) { setError(r.error); return; }
    notificar({ tono: 'exito', texto: acuario ? 'Acuario actualizado.' : 'Acuario agregado a la hoja de vida.' });
    alCerrar();
  };
  const err = (c) => (error?.detalles?.campo === c ? error.mensaje : undefined);
  return html`<${Dialogo} abierto=${abierto} titulo=${acuario ? `Editar ${acuario.nombre}` : 'Agregar acuario'} alCerrar=${alCerrar}
    acciones=${[{ etiqueta: 'Cancelar', variante: 'discreto', alPulsar: alCerrar }, { etiqueta: 'Guardar', variante: 'principal', alPulsar: guardar, cargando: enCurso }]}>
    <div class="cli-form">
      ${error && !error.detalles?.campo && html`<${Aviso} tono="peligro">${error.mensaje}</${Aviso}>`}
      <${Campo} etiqueta="Nombre" valor=${f.nombre} alCambiar=${(v) => poner('nombre', v)} marcador="Acuario de la sala" error=${err('nombre')} requerido />
      <div class="cli-form__fila">
        <${Selector} etiqueta="Tipo" opciones=${TIPOS_ACUARIO} valor=${f.tipo} alCambiar=${(v) => poner('tipo', v)} />
        <${Campo} etiqueta="Litros" tipo="numero" valor=${f.litros} alCambiar=${(v) => poner('litros', v)} sufijo="L" error=${err('litros')} requerido />
      </div>
      <${Campo} etiqueta="Filtración" valor=${f.filtracion} alCambiar=${(v) => poner('filtracion', v)} marcador="Filtro de cascada, canister…" />
      <${Campo} etiqueta="Mantenimiento cada" tipo="numero" valor=${f.frecuencia} alCambiar=${(v) => poner('frecuencia', v)} sufijo="días"
        error=${err('frecuenciaMantenimientoDias')} ayuda="Déjalo vacío si no tiene mantenimiento periódico." />
    </div>
  </${Dialogo}>`;
}

/** Detalle de un acuario: parámetros del agua, visitas y reportes. @param {{acuarioId: string, alCerrar: () => void}} p */
function DetalleAcuario({ acuarioId, alCerrar }) {
  const c = usarConsulta('acuarios.obtener', { id: acuarioId });
  const [parametro, setParametro] = useState('ph');
  const [editando, setEditando] = useState(false);
  const d = c.datos.value;
  const def = PARAMETROS.find((p) => p.valor === parametro);
  return html`<${Panel} abierto titulo=${d?.acuario?.nombre ?? 'Acuario'} subtitulo=${d ? `${d.acuario.litros} litros · ${d.acuario.filtracion || 'sin filtración registrada'}` : undefined}
    alCerrar=${alCerrar} ancho=${560}
    pie=${d && html`<div class="cli-panel__pie">
      ${permite('acuarios.editar') && html`<${Boton} variante="secundario" icono="pencil" alPulsar=${() => setEditando(true)}>Editar datos</${Boton}>`}
      <${Boton} variante="principal" icono="calendar-plus" href=${`/servicios/agenda?cliente=${d.acuario.clienteId}&acuario=${acuarioId}`}>Agendar mantenimiento</${Boton}>
    </div>`}>
    <${SegunConsulta} consulta=${c} esqueleto=${html`<${Esqueleto} forma="grafico" />`}>
      ${(datos) => html`<div class="cli-panel">
        <${ParesValor} columnas=${2} pares=${[
          { etiqueta: 'Último mantenimiento', valor: datos.acuario.ultimoMantenimiento ? formatoFecha(datos.acuario.ultimoMantenimiento, 'corta') : 'Ninguno registrado' },
          { etiqueta: 'Próximo', valor: datos.acuario.proximoMantenimiento ? `${formatoFecha(datos.acuario.proximoMantenimiento.fecha, 'corta')} (${datos.acuario.proximoMantenimiento.texto})` : 'Sin fecha' },
          { etiqueta: 'Kit', valor: datos.kit?.nombre ?? 'No compró kit' },
          { etiqueta: 'Seguimiento', valor: datos.seguimiento ? html`<a href=${hrefDe(`/seguimientos/${datos.seguimiento.id}`)}>${datos.seguimiento.nombre}</a>` : 'Ninguno activo' },
        ]} />
        ${datos.acuario.beneficio && html`<${Aviso} tono="exito">${datos.acuario.beneficio.texto}</${Aviso}>`}
        <section class="cli-panel__seccion">
          <h3 class="cli-panel__subtitulo">Parámetros del agua</h3>
          ${datos.parametros.length === 0
            ? html`<p class="cli-tenue">Todavía no hay mediciones: se registran en cada reporte de visita.</p>`
            : html`<${Segmentado} etiqueta="Parámetro" opciones=${PARAMETROS.map((p) => ({ valor: p.valor, etiqueta: p.etiqueta }))} valor=${parametro} alCambiar=${setParametro} />
              <${GraficoLineas} titulo=${`${def.etiqueta} por visita`} descripcion=${`Mediciones de ${pluralizar(datos.parametros.length, 'visita', 'visitas')}`}
                formato="numero" decimales=${{ ph: 1, temperatura: 1, amonio: 2, nitritos: 2 }[parametro] ?? 0} ejeX="fecha" alto=${200} verComoTabla
                series=${[{ nombre: def.etiqueta, puntos: datos.parametros.map((p) => ({ x: p.fecha, y: p[parametro] ?? null })) }]} />`}
        </section>
        <section class="cli-panel__seccion">
          <h3 class="cli-panel__subtitulo">Visitas</h3>
          ${datos.citas.length === 0 ? html`<p class="cli-tenue">Sin visitas registradas.</p>` : html`<ul class="cli-visitas">
            ${datos.citas.slice(0, 8).map((v) => {
              const r = datos.reportes.find((x) => x.citaId === v.id);
              return html`<li key=${v.id} class="cli-visitas__item">
                <div class="cli-visitas__cabeza">
                  <strong>${formatoFecha(v.inicio, 'corta')}</strong>
                  <span>${v.tipo}${v.tecnico ? ` · ${v.tecnico}` : ''}</span>
                  <${Chip} tono=${v.estado === 'realizada' ? 'exito' : ['cancelada', 'fallida'].includes(v.estado) ? 'peligro' : 'info'}>${ESTADO_CITA[v.estado] ?? v.estado}</${Chip}>
                </div>
                ${r && html`<p class="cli-visitas__texto">${r.recomendaciones || r.estadoInicial || ''}</p>
                  <a class="cli-enlace" href=${hrefDe(`/servicios/reportes/${r.id}`)}>Ver reporte${r.fotos ? ` (${r.fotos} fotos)` : ''}</a>`}
              </li>`;
            })}
          </ul>`}
        </section>
        ${editando && html`<${DialogoAcuario} abierto acuario=${datos.acuario} clienteId=${datos.acuario.clienteId} alCerrar=${() => setEditando(false)} />`}
      </div>`}
    </${SegunConsulta}>
  </${Panel}>`;
}

/** @param {{datos: any, consulta: Record<string,string>, clienteId: string}} p */
export function SeccionAcuarios({ datos, consulta, clienteId }) {
  const [nuevo, setNuevo] = useState(false);
  const abrir = (id) => navegar(construir('/clientes/:id/acuarios', { id: clienteId }, id ? { acuario: id } : {}), { reemplazar: true });
  const puede = permite('acuarios.editar');
  return html`<div class="cli-seccion">
    <div class="cli-seccion__cabecera">
      <h2 class="cli-seccion__titulo">Acuarios</h2>
      ${puede && html`<${Boton} variante="secundario" icono="plus" alPulsar=${() => setNuevo(true)}>Agregar acuario</${Boton}>`}
    </div>
    ${datos.acuarios.length === 0
      ? html`<${Vacio} ilustracion="pecera" titulo="Aún no tiene acuarios registrados"
          texto="Regístralo cuando compre un kit o cuando el técnico lo visite. Así sabrás cuándo le toca mantenimiento."
          accion=${puede ? { etiqueta: 'Agregar acuario', alPulsar: () => setNuevo(true) } : undefined} />`
      : html`<div class="cli-acuarios">${datos.acuarios.map((a) => html`<${TarjetaAcuario} key=${a.id} acuario=${a}
          ultimoMantenimiento=${a.ultimoMantenimiento} proximoMantenimiento=${a.proximoMantenimiento ? { ...a.proximoMantenimiento, texto: a.proximoMantenimiento.texto === 'agendado' ? 'agendado' : 'sugerido' } : null}
          beneficio=${a.beneficio?.texto}
          seguimiento=${datos.inscripcionesActivas.find((i) => i.acuarioId === a.id)?.seguimiento?.nombre}
          acciones=${html`<${Boton} variante="secundario" tamano="sm" icono="activity" alPulsar=${() => abrir(a.id)}>Historial y parámetros</${Boton}>`} />`)}</div>`}
    ${consulta.acuario && html`<${DetalleAcuario} acuarioId=${consulta.acuario} alCerrar=${() => abrir(null)} />`}
    ${nuevo && html`<${DialogoAcuario} abierto clienteId=${clienteId} alCerrar=${() => setNuevo(false)} />`}
  </div>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Historial unificado
// ─────────────────────────────────────────────────────────────────────────────

const NOMBRE_TIPO = {
  compra: 'Compras', mensaje: 'Mensajes', visita: 'Visitas', reporte: 'Reportes', bono: 'Bonos', nota: 'Notas',
  etapa: 'Seguimientos', historico: 'Expediente anterior', consentimiento: 'Autorizaciones', vinculo: 'Cambios de datos',
};

/** @param {{clienteId: string, consulta: Record<string,string>}} p */
export function SeccionHistorial({ clienteId, consulta }) {
  const tipos = consulta.tipos ? consulta.tipos.split(',').filter(Boolean) : [];
  const [cuantos, setCuantos] = useState(60);
  const c = usarConsulta('clientes.lineaDeTiempo', { id: clienteId, tipos, porPagina: cuantos });
  const d = c.datos.value;
  const alternar = (t) => {
    const nuevos = tipos.includes(t) ? tipos.filter((x) => x !== t) : [...tipos, t];
    navegar(construir('/clientes/:id/historial', { id: clienteId }, { tipos: nuevos.join(',') }), { reemplazar: true });
  };
  return html`<div class="cli-seccion">
    <div class="cli-seccion__cabecera">
      <h2 class="cli-seccion__titulo">Historial</h2>
      ${d && html`<span class="cli-tenue">${formatoNumero(d.total)} ${d.total === 1 ? 'registro' : 'registros'}</span>`}
    </div>
    ${d && html`<div class="cli-tipos" role="group" aria-label="Filtrar por tipo">
      ${Object.entries(d.porTipo).sort((a, b) => b[1] - a[1]).map(([t, n]) => html`<button type="button" key=${t}
        class=${'cli-tipos__item' + (tipos.includes(t) ? ' es-activo' : '')} aria-pressed=${tipos.includes(t)} onClick=${() => alternar(t)}>
        <${Icono} nombre=${TIPOS_LINEA[t]?.icono || (t === 'historico' ? 'archive' : t === 'vinculo' ? 'link' : 'circle')} tamano=${16} />
        ${NOMBRE_TIPO[t] ?? t}<span class="cli-tipos__cuenta">${n}</span>
      </button>`)}
    </div>`}
    ${c.estado.value === 'error' ? html`<${ErrorCarga} mensaje=${c.error.value?.mensaje} alReintentar=${() => c.recargar()} />`
      : !d ? html`<${Esqueleto} forma="lista" filas=${6} />`
      : html`<${LineaDeTiempo} elementos=${d.elementos}
          vacio=${html`<${Vacio} compacto ilustracion="burbujas" titulo="Nada que mostrar con este filtro" texto="Quita el filtro para ver todo el historial."
            accion=${tipos.length ? { etiqueta: 'Ver todo', alPulsar: () => navegar(`/clientes/${clienteId}/historial`, { reemplazar: true }) } : undefined} />`} />
        ${d.total > d.elementos.length && html`<div class="cli-mas"><${Boton} variante="secundario" alPulsar=${() => setCuantos(cuantos + 60)}>Ver registros anteriores</${Boton}></div>`}`}
  </div>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Compras
// ─────────────────────────────────────────────────────────────────────────────

/** @param {{compraId: string, alCerrar: () => void}} p */
function DetalleCompra({ compraId, alCerrar }) {
  const c = usarConsulta('compras.obtener', { id: compraId });
  const d = c.datos.value;
  return html`<${Panel} abierto alCerrar=${alCerrar} ancho=${520}
    titulo=${d ? `${d.compra.tipoDocumento === 'factura' ? 'Factura' : 'Nota crédito'} ${d.compra.documento.canonico}` : 'Compra'}
    subtitulo=${d ? `${formatoFecha(d.compra.fecha, 'larga')}${d.compra.vendedor ? ` · atendió ${d.compra.vendedor}` : ''}` : undefined}>
    <${SegunConsulta} consulta=${c} esqueleto=${html`<${Esqueleto} forma="tabla" filas=${4} />`}>
      ${(datos) => {
        const productos = new Map(datos.productos.map((p) => [p.id, p]));
        return html`<div class="cli-panel">
          <table class="cli-factura" aria-label="Detalle de la factura">
            <thead><tr><th scope="col">Producto</th><th scope="col" class="cli-num">Cant.</th><th scope="col" class="cli-num">Valor</th></tr></thead>
            <tbody>
              ${datos.compra.lineas.map((l) => {
                const p = productos.get(l.productoId);
                return html`<tr key=${l.productoId}>
                  <td><span class="cli-factura__producto">${p?.nombre ?? 'Producto'}</span>
                    <span class="cli-tenue">${p?.categoria ?? ''}${p?.esKit ? ' · Kit' : ''}${p?.incluyeMantenimiento ? ' · Mantenimiento incluido' : ''}</span></td>
                  <td class="cli-num">${l.cantidad}</td>
                  <td class="cli-num cli-cifra">${formatoPesos(l.total)}</td>
                </tr>`;
              })}
            </tbody>
            <tfoot>
              ${datos.compra.descuento > 0 && html`<tr><th scope="row" colspan="2">Descuento</th><td class="cli-num cli-cifra">−${formatoPesos(datos.compra.descuento)}</td></tr>`}
              <tr><th scope="row" colspan="2">IVA incluido</th><td class="cli-num cli-cifra">${formatoPesos(datos.compra.impuesto)}</td></tr>
              <tr class="cli-factura__total"><th scope="row" colspan="2">Total</th><td class="cli-num cli-cifra">${formatoPesos(datos.compra.total)}</td></tr>
            </tfoot>
          </table>
          ${datos.bono && html`<${Aviso} tono="exito" titulo="Usó un bono">Código ${datos.bono.codigo}: ${datos.bono.porcentaje} % de descuento.</${Aviso}>`}
          ${datos.referencia && html`<${Aviso} tono="info">Anula o ajusta la factura ${datos.referencia.documento} del ${formatoFecha(datos.referencia.fecha, 'corta')}.</${Aviso}>`}
          ${datos.notasCredito.length > 0 && html`<${Aviso} tono="aviso" titulo="Tiene notas crédito">
            ${datos.notasCredito.map((n) => `${n.documento.canonico} por ${formatoPesos(Math.abs(n.total))}`).join(' · ')}
          </${Aviso}>`}
          <p class="cli-tenue">${datos.compra.origen === 'mostrador' ? 'Registrada en mostrador.' : datos.sincronizacion ? `Llegó con la sincronización de las ${datos.compra.corte ?? formatoHora(datos.sincronizacion.inicio)}.` : 'Importada del sistema de ventas.'}</p>
        </div>`;
      }}
    </${SegunConsulta}>
  </${Panel}>`;
}

/** @param {{clienteId: string, consulta: Record<string,string>, verValor: boolean}} p */
export function SeccionCompras({ clienteId, consulta }) {
  const pagina = Math.max(1, Number(consulta.pagina) || 1);
  const c = usarConsulta('compras.listar', { filtro: { clienteId }, pagina, porPagina: 15 });
  const ir = (cambios) => navegar(construir('/clientes/:id/compras', { id: clienteId }, { ...consulta, ...cambios }), { reemplazar: true });
  const d = c.datos.value;
  const columnas = [
    { clave: 'documento', titulo: 'Documento', principal: true, render: (v) => html`<span class="cli-doc">
      <strong>${v.documento.canonico}</strong>${v.tipoDocumento !== 'factura' && html` <${Chip} tono="aviso">Nota crédito</${Chip}>`}${v.conKit && html` <${Chip} tono="info" icono="package">Kit</${Chip}>`}
    </span>` },
    { clave: 'fecha', titulo: 'Fecha', render: (v) => formatoFecha(v.fecha, 'corta') },
    { clave: 'resumen', titulo: 'Productos', render: (v) => html`<span class="cli-recorte">${v.resumen}</span>` },
    { clave: 'unidades', titulo: 'Unid.', alinear: 'der', ocultarEnMovil: true },
    { clave: 'total', titulo: 'Total', alinear: 'der', render: (v) => html`<span class="cli-cifra">${v.tipoDocumento === 'factura' ? '' : '−'}${formatoPesos(Math.abs(v.total))}</span>` },
  ];
  return html`<div class="cli-seccion">
    <div class="cli-seccion__cabecera">
      <h2 class="cli-seccion__titulo">Compras</h2>
      ${d && d.total > 0 && html`<span class="cli-tenue">${pluralizar(d.total, 'documento', 'documentos')} · ${formatoPesos(d.totalNeto)} en total</span>`}
    </div>
    ${c.estado.value === 'error' ? html`<${ErrorCarga} mensaje=${c.error.value?.mensaje} alReintentar=${() => c.recargar()} />`
      : !d ? html`<${Esqueleto} forma="tabla" filas=${6} />`
      : html`<${Tabla} etiqueta="Compras del cliente" columnas=${columnas} filas=${d.elementos} claveFila=${(v) => v.id}
          alPulsarFila=${(v) => ir({ compra: v.id })}
          pagina=${d.total > 15 ? { pagina, porPagina: 15, total: d.total, alCambiar: (p) => ir({ pagina: String(p) }) } : undefined}
          vacio=${html`<${Vacio} ilustracion="pecera" titulo="Todavía no tiene compras" texto="Sus facturas aparecen aquí cuando llegan del sistema de ventas o se registran en mostrador." />`} />`}
    ${consulta.compra && html`<${DetalleCompra} compraId=${consulta.compra} alCerrar=${() => ir({ compra: '' })} />`}
  </div>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Mensajes
// ─────────────────────────────────────────────────────────────────────────────

const NOMBRE_CANAL = { whatsapp: 'WhatsApp', messenger: 'Messenger', instagram: 'Instagram', telefono: 'Teléfono', correo: 'Correo' };
const ESTADO_CONV = { abierta: 'Abierta', 'en-espera': 'En espera', cerrada: 'Cerrada', pendiente: 'Pendiente' };

/** @param {{datos: any}} p */
export function SeccionMensajes({ datos }) {
  const conversaciones = datos.conversaciones || [];
  return html`<div class="cli-seccion">
    <div class="cli-seccion__cabecera">
      <h2 class="cli-seccion__titulo">Mensajes</h2>
      <span class="cli-tenue">${pluralizar(datos.mensajesTotal, 'mensaje', 'mensajes')} en ${pluralizar(conversaciones.length, 'conversación', 'conversaciones')}</span>
    </div>
    ${conversaciones.length === 0
      ? html`<${Vacio} ilustracion="burbujas" titulo="Aún no hay conversaciones" texto="Cuando el cliente escriba o le enviemos un mensaje, la conversación aparece aquí."
          accion=${{ etiqueta: 'Ir a Conversaciones', href: '/conversaciones' }} />`
      : conversaciones.map((v) => html`<${Tarjeta} key=${v.id} nivel=${3} clase="cli-conversacion"
          titulo=${`${NOMBRE_CANAL[v.canal] ?? v.canal} · ${ESTADO_CONV[v.estado] ?? v.estado}`}
          subtitulo=${v.ultimoMensajeEn ? `Último mensaje el ${formatoFecha(v.ultimoMensajeEn, 'corta')} a las ${formatoHora(v.ultimoMensajeEn)}` : undefined}
          accion=${html`<${Boton} variante="secundario" tamano="sm" iconoFinal="arrow-right" href=${`/conversaciones/${v.id}`}>Abrir conversación</${Boton}>`}>
          <div class="cli-burbujas">
            ${v.mensajes.filter((m) => m.direccion !== 'interna').slice(-4).map((m) => html`<${Burbuja} key=${m.id} mensaje=${m} vista="equipo" />`)}
          </div>
        </${Tarjeta}>`)}
  </div>`;
}
