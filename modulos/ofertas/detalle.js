// @ts-check
/**
 * `#/ofertas/:id` (PV-13): una oferta. Antes del envío muestra audiencia, mensaje, programación y
 * costo con sus acciones (enviar a aprobación, aprobar y programar, pausar, cancelar). Después,
 * sus resultados: embudo, entregas en el tiempo, compras asociadas, comparación con el grupo de
 * control, costo frente a ventas y cada destinatario con su estado.
 *
 * Consulta del hash: destinatarios (filtro de la lista).
 */
import { html } from '../../app/html.js';
import { useState, useEffect } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { navegar, construir } from '../../app/enrutador.js';
import { usarEstilos } from '../../app/estilos.js';
import { rellenarVariables } from '../../nucleo/texto.js';
import { sumarDias, diaCivil, instante } from '../../nucleo/tiempo.js';
import { formatoPesos, formatoNumero, formatoFecha, formatoHora, formatoPorcentaje, pluralizar } from '../../nucleo/formato.js';
import {
  Tabla, Boton, Segmentado, Indicador, Aviso, Vacio, Esqueleto, Dialogo, Campo, Chip, Icono, Tarjeta, ParesValor, Burbuja,
  GraficoEmbudo, GraficoBarras, NivelAgua, notificar,
} from '../../ui/index.js';
import { NavOfertas, Cabecera, ChipOferta, ErrorConsulta, permite, fechaHora, tasa, textoRetorno, EXCLUSIONES, ahora, hoy } from './comun.js';
import { usarCatalogos, describirRegla } from './condiciones.js';

const ESTADOS_MENSAJE = {
  leido: { texto: 'Leído', tono: 'exito', icono: 'check' },
  entregado: { texto: 'Entregado', tono: 'info', icono: 'check' },
  enviado: { texto: 'Enviado', tono: 'neutro', icono: 'send' },
  'en-cola': { texto: 'En cola', tono: 'neutro', icono: 'clock' },
  programado: { texto: 'Programado', tono: 'neutro', icono: 'calendar-clock' },
  retenido: { texto: 'Retenido', tono: 'aviso', icono: 'hourglass' },
  fallido: { texto: 'Falló', tono: 'peligro', icono: 'triangle-alert' },
  'fallido-definitivo': { texto: 'Falló', tono: 'peligro', icono: 'triangle-alert' },
  cancelado: { texto: 'No salió', tono: 'peligro', icono: 'ban' },
  'en-espera': { texto: 'Próximo lote', tono: 'neutro', icono: 'calendar-clock' },
  excluido: { texto: 'Excluido', tono: 'neutro', icono: 'ban' },
};

const FILTROS_DESTINATARIOS = [
  { valor: '', etiqueta: 'Todos' },
  { valor: 'leyeron', etiqueta: 'Leyeron' },
  { valor: 'respondieron', etiqueta: 'Respondieron' },
  { valor: 'compraron', etiqueta: 'Compraron' },
  { valor: 'no-salieron', etiqueta: 'No les llegó' },
];

export default function DetalleOferta({ params = {}, consulta = {} }) {
  usarEstilos(import.meta.url, './ofertas.css');
  const d = usarConsulta('ofertas.obtener', { id: params.id });
  const catalogos = usarCatalogos();
  const datos = d.datos.value;
  const volver = html`<a class="ofe-volver" href="#/ofertas"><${Icono} nombre="arrow-left" tamano=${16} />Ofertas</a>`;

  if (d.estado.value === 'error' && !datos) {
    const e = d.error.value;
    return html`<div class="ofe-pagina">
      <${Cabecera} antes=${volver} titulo=${e?.codigo === 'NO_ENCONTRADO' ? 'Oferta no encontrada' : 'Oferta'} />
      ${e?.codigo === 'NO_ENCONTRADO'
        ? html`<${Vacio} ilustracion="pez-roca" titulo="Esta oferta no existe" texto="Puede que el enlace esté incompleto." accion=${{ etiqueta: 'Ver las ofertas', href: '#/ofertas' }} />`
        : html`<${ErrorConsulta} consulta=${d} />`}
    </div>`;
  }
  if (!datos) {
    return html`<div class="ofe-pagina"><${Cabecera} antes=${volver} titulo="Oferta" /><${Esqueleto} forma="indicadores" /><${Esqueleto} forma="tabla" filas=${6} /></div>`;
  }
  const o = datos.oferta;
  const enviada = ['enviando', 'finalizada'].includes(o.estado);
  const audienciaTexto = o.segmento?.nombre ?? describirRegla(o.regla, catalogos.nombreCategoria);
  return html`<div class="ofe-pagina">
    <${Cabecera} antes=${volver} titulo=${o.nombre}
      descripcion=${html`<span class="ofe-cabecera__meta"><${ChipOferta} oferta=${o} /><span>Para <strong>${audienciaTexto}</strong></span>
        <span class="ofe-tenue">Creada por ${o.creadaPorNombre ?? 'el equipo'}${o.aprobadaPorNombre ? ` · aprobada por ${o.aprobadaPorNombre}` : ''}</span></span>`}
      acciones=${html`<${Acciones} oferta=${o} alCambiar=${() => d.recargar()} />`} />
    <${NavOfertas} activa="ofertas" />
    ${enviada ? html`<${Resultados} datos=${datos} consulta=${consulta} />` : html`<${Preparacion} datos=${datos} />`}
  </div>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Acciones según el estado
// ─────────────────────────────────────────────────────────────────────────────

/** @param {{oferta: any, alCambiar: () => void}} p */
function Acciones({ oferta: o, alCambiar }) {
  const [aprobando, setAprobando] = useState(false);
  const [cancelando, setCancelando] = useState(false);
  const [enCurso, setEnCurso] = useState(false);
  const aprobar = permite('ofertas.aprobar');
  const crear = permite('ofertas.crear');
  const ejecutar = async (/** @type {() => Promise<any>} */ fn, /** @type {string} */ exito) => {
    setEnCurso(true);
    const r = await fn();
    setEnCurso(false);
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return null; }
    notificar({ tono: 'exito', texto: exito });
    alCambiar();
    return r.datos;
  };
  const pausar = (/** @type {boolean} */ pausada) => ejecutar(() => api.ofertas.guardar({ oferta: { id: o.id, pausada }, version: o.version }),
    pausada ? 'Oferta pausada: no sale ningún mensaje hasta que la reanudes.' : 'Oferta reanudada: sale en el siguiente momento permitido.');
  const botones = [];
  if (o.estado === 'borrador') {
    if (crear) botones.push(html`<${Boton} variante="secundario" icono="pencil" href=${`#/ofertas/nueva?id=${o.id}`}>Editar</${Boton}>`);
    if (aprobar) botones.push(html`<${Boton} variante="principal" icono="calendar-clock" alPulsar=${() => setAprobando(true)}>Aprobar y programar</${Boton}>`);
    else if (crear) botones.push(html`<${Boton} variante="principal" icono="send" cargando=${enCurso} alPulsar=${() => ejecutar(() => api.ofertas.enviarAAprobacion({ id: o.id, version: o.version }), 'Enviada a aprobación de Administración.')}>Enviar a aprobación</${Boton}>`);
  }
  if (o.estado === 'por-aprobar') {
    if (crear) botones.push(html`<${Boton} variante="secundario" icono="pencil" href=${`#/ofertas/nueva?id=${o.id}`}>Editar</${Boton}>`);
    if (aprobar) botones.push(html`<${Boton} variante="principal" icono="calendar-clock" alPulsar=${() => setAprobando(true)}>Aprobar y programar</${Boton}>`);
  }
  if (['programada', 'enviando'].includes(o.estado) && aprobar) {
    botones.push(o.pausada
      ? html`<${Boton} variante="principal" icono="play" cargando=${enCurso} alPulsar=${() => pausar(false)}>Reanudar</${Boton}>`
      : html`<${Boton} variante="secundario" icono="pause" cargando=${enCurso} alPulsar=${() => pausar(true)}>Pausar</${Boton}>`);
  }
  const puedeCancelar = ['borrador', 'por-aprobar'].includes(o.estado) ? crear : ['programada', 'enviando'].includes(o.estado) && aprobar;
  if (puedeCancelar) botones.push(html`<${Boton} variante="discreto" icono="ban" alPulsar=${() => setCancelando(true)}>${o.estado === 'enviando' ? 'Cancelar lo que falta' : 'Cancelar oferta'}</${Boton}>`);
  return html`${botones}
    ${aprobando && html`<${DialogoAprobar} oferta=${o} alCerrar=${() => setAprobando(false)} alListo=${() => { setAprobando(false); alCambiar(); }} />`}
    ${cancelando && html`<${DialogoCancelar} oferta=${o} alCerrar=${() => setCancelando(false)} alListo=${() => { setCancelando(false); alCambiar(); }} />`}`;
}

/** @param {{oferta: any, alCerrar: () => void, alListo: () => void}} p */
function DialogoAprobar({ oferta: o, alCerrar, alListo }) {
  const sugerida = o.programadaPara && o.programadaPara > ahora() ? o.programadaPara : null;
  const [modo, setModo] = useState(sugerida ? 'programar' : 'ahora');
  const [fecha, setFecha] = useState(sugerida ? diaCivil(sugerida) : sumarDias(hoy(), 1));
  const [hora, setHora] = useState(sugerida ? sugerida.slice(11, 16) : '10:00');
  const [est, setEst] = useState(/** @type {any} */ (null));
  const [error, setError] = useState(/** @type {string|null} */ (null));
  const [enviando, setEnviando] = useState(false);
  const programadaPara = modo === 'ahora' ? null : instante(fecha, hora || '10:00');
  useEffect(() => {
    let vivo = true;
    api.ofertas.estimar({ segmentoId: o.segmentoId ?? undefined, regla: o.segmentoId ? undefined : o.regla, plantillaId: o.plantillaId, programadaPara, grupoControlPct: o.grupoControlPct, variables: o.variables, bonoPorcentaje: o.bonoPorcentaje, ofertaId: o.id })
      .then((r) => { if (vivo) { if (r.ok) setEst(r.datos); else setError(r.error.mensaje); } });
    return () => { vivo = false; };
  }, [modo, fecha, hora]);
  const aprobar = async () => {
    setEnviando(true);
    const r = await api.ofertas.aprobar({ id: o.id, version: o.version, programadaPara });
    setEnviando(false);
    if (!r.ok) { setError(r.error.mensaje); return; }
    notificar({ tono: 'exito', texto: r.datos.estado === 'programada' ? `Oferta programada: sale el ${fechaHora(r.datos.programadaPara)}` : 'Oferta aprobada: los mensajes ya están saliendo.' });
    alListo();
  };
  return html`<${Dialogo} abierto titulo="Aprobar y programar" descripcion=${`«${o.nombre}» saldrá por WhatsApp a quienes puedan recibirla en ese momento.`} alCerrar=${alCerrar}
    acciones=${[{ etiqueta: 'Cancelar', alPulsar: alCerrar }, { etiqueta: enviando ? 'Aprobando…' : modo === 'ahora' ? 'Aprobar y enviar' : 'Aprobar y programar', variante: 'principal', alPulsar: aprobar }]}>
    <div class="ofe-aprobar">
      <${Segmentado} etiqueta="Cuándo sale" valor=${modo} alCambiar=${setModo} opciones=${[{ valor: 'ahora', etiqueta: 'Lo antes posible' }, { valor: 'programar', etiqueta: 'Elegir fecha y hora' }]} />
      ${modo === 'programar' && html`<div class="ofe-aprobar__fecha">
        <${Campo} etiqueta="Fecha" tipo="fecha" valor=${fecha} alCambiar=${setFecha} />
        <${Campo} etiqueta="Hora" tipo="hora" valor=${hora} alCambiar=${setHora} />
      </div>`}
      ${!est ? html`<${Esqueleto} forma="texto" filas=${3} />` : html`
        <${ParesValor} columnas=${2} pares=${[
          { etiqueta: 'Sale', valor: fechaHora(est.momento) },
          { etiqueta: 'Destinatarios', valor: formatoNumero(est.audiencia.destinatarios) },
          { etiqueta: 'Grupo de control', valor: est.audiencia.control ? `${formatoNumero(est.audiencia.control)} sin envío` : 'Sin grupo de control' },
          { etiqueta: 'Costo estimado', valor: formatoPesos(est.costoEstimado) },
        ]} />
        ${est.avisos.map((/** @type {string} */ a) => html`<${Aviso} tono="info">${a}</${Aviso}>`)}`}
      ${error && html`<${Aviso} tono="peligro">${error}</${Aviso}>`}
    </div>
  </${Dialogo}>`;
}

/** @param {{oferta: any, alCerrar: () => void, alListo: () => void}} p */
function DialogoCancelar({ oferta: o, alCerrar, alListo }) {
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState(/** @type {string|null} */ (null));
  const cancelar = async () => {
    const r = await api.ofertas.cancelar({ id: o.id, motivo: motivo.trim() || null });
    if (!r.ok) { setError(r.error.mensaje); return; }
    notificar({ tono: 'exito', texto: 'Oferta cancelada.' });
    alListo();
  };
  return html`<${Dialogo} abierto destructivo titulo=${o.estado === 'enviando' ? '¿Cancelar lo que falta por enviar?' : '¿Cancelar la oferta?'}
    descripcion=${o.estado === 'enviando' ? 'Los mensajes que ya salieron no se pueden retirar; los lotes pendientes no saldrán.' : 'No saldrá ningún mensaje. La oferta queda en el historial como cancelada.'}
    alCerrar=${alCerrar} acciones=${[{ etiqueta: 'Volver', alPulsar: alCerrar }, { etiqueta: 'Cancelar oferta', variante: 'peligro', alPulsar: cancelar }]}>
    <${Campo} etiqueta="Motivo (opcional)" valor=${motivo} alCambiar=${setMotivo} marcador="Ej.: se agotó el producto" />
    ${error && html`<${Aviso} tono="peligro">${error}</${Aviso}>`}
  </${Dialogo}>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Antes del envío
// ─────────────────────────────────────────────────────────────────────────────

/** Mensaje de muestra en burbuja. @param {any} plantilla @param {any} oferta */
export function mensajeMuestra(plantilla, oferta, nombre = 'Laura') {
  const v = { nombre, ...(oferta?.variables || {}) };
  if (oferta?.bonoPorcentaje) Object.assign(v, { porcentaje: `${oferta.bonoPorcentaje} %`, codigo: 'PEZ-7K3M-Q9', vence: formatoFecha(sumarDias(hoy(), 14), 'larga') });
  return {
    id: 'muestra', direccion: 'saliente', tipo: 'plantilla', canal: 'whatsapp', origen: 'oferta', estado: 'entregado',
    cuerpo: plantilla ? rellenarVariables(plantilla.cuerpo, v).texto : '', botones: plantilla?.botones ?? [], creadoEn: ahora(), enviadoEn: ahora(),
  };
}

/** @param {{datos: any}} p */
function Preparacion({ datos }) {
  const o = datos.oferta;
  const a = o.audiencia ?? { total: 0, destinatarios: 0, control: 0, excluidos: {} };
  const p = datos.plantilla;
  return html`
    ${o.estado === 'por-aprobar' && html`<${Aviso} tono="aviso" titulo="Espera aprobación">Administración la revisa y decide cuándo sale. Hasta entonces no se envía nada.</${Aviso}>`}
    ${o.estado === 'cancelada' && html`<${Aviso} tono="info" titulo="Oferta cancelada">${o.motivoCancelacion ? `Motivo: ${o.motivoCancelacion}.` : 'No salió ningún mensaje.'}</${Aviso}>`}
    ${o.estado === 'programada' && html`<${Aviso} tono=${o.pausada ? 'aviso' : 'info'} titulo=${o.pausada ? 'Pausada' : `Sale el ${fechaHora(o.programadaPara)}`}>
      ${o.pausada ? 'No saldrá hasta que se reanude.' : 'Al llegar la hora se vuelve a calcular la audiencia: quien pierda la autorización o llegue al tope del mes no la recibe.'}</${Aviso}>`}
    ${p && !['aprobada', 'recategorizada'].includes(p.estadoAprobacion) && html`<${Aviso} tono="peligro" titulo="La plantilla no está aprobada por WhatsApp">
      «${p.nombre}» está ${p.estadoAprobacion === 'en-revision' ? 'en revisión' : p.estadoAprobacion}. No se puede aprobar la oferta hasta que WhatsApp la acepte o se elija otra.</${Aviso}>`}
    <div class="ofe-detalle-rejilla">
      <${Tarjeta} titulo="Audiencia" subtitulo=${`${formatoNumero(a.total)} clientes cumplen las condiciones`}>
        <div class="ofe-audiencia-cifra"><strong>${formatoNumero(a.destinatarios)}</strong><span>la recibirían${a.control ? ` · ${formatoNumero(a.control)} en el grupo de control` : ''}</span></div>
        <ul class="ofe-exclusiones">
          ${EXCLUSIONES.filter((x) => a.excluidos?.[x.clave]).map((x) => html`<li key=${x.clave}><span>${x.texto}</span><strong>${formatoNumero(a.excluidos[x.clave])}</strong></li>`)}
        </ul>
      </${Tarjeta}>
      <${Tarjeta} titulo="Mensaje" subtitulo=${p ? `Plantilla «${p.nombre}»` : 'Sin plantilla'}>
        <div class="ofe-telefono-muestra">${p ? html`<${Burbuja} mensaje=${mensajeMuestra(p, o)} vista="cliente" />` : html`<p class="ofe-tenue">Elige una plantilla para ver el mensaje.</p>`}</div>
      </${Tarjeta}>
      <${Tarjeta} titulo="Envío y costo">
        <${ParesValor} pares=${[
          { etiqueta: 'Programada para', valor: o.programadaPara ? fechaHora(o.programadaPara) : 'Al aprobarse' },
          { etiqueta: 'Grupo de control', valor: o.grupoControlPct ? `${o.grupoControlPct} % sin envío` : 'Sin grupo de control' },
          { etiqueta: 'Bono', valor: o.bonoPorcentaje ? `${o.bonoPorcentaje} % con código personal` : 'Sin bono' },
          { etiqueta: 'Costo estimado', valor: formatoPesos(o.costoEstimado ?? 0) },
        ]} />
      </${Tarjeta}>
    </div>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Resultados
// ─────────────────────────────────────────────────────────────────────────────

/** @param {{datos: any, consulta: any}} p */
function Resultados({ datos, consulta }) {
  const o = datos.oferta;
  const m = o.metricas;
  const e = datos.embudo;
  const filtro = consulta.destinatarios ?? '';
  const filtrar = (/** @type {string} */ v) => navegar(construir(`/ofertas/${o.id}`, {}, v ? { destinatarios: v } : {}), { reemplazar: true });
  const cmp = datos.comparacionControl;
  const costo = o.costoReal || o.costoEstimado || 0;

  const destinatarios = datos.destinatarios.filter((/** @type {any} */ x) => {
    if (filtro === 'leyeron') return !!x.leidoEn;
    if (filtro === 'respondieron') return x.respondio;
    if (filtro === 'compraron') return x.compro;
    if (filtro === 'no-salieron') return ['cancelado', 'fallido', 'fallido-definitivo', 'excluido'].includes(x.estado);
    return x.estado !== 'excluido';
  });
  const [pagina, setPagina] = useState(1);
  useEffect(() => setPagina(1), [filtro]);
  const porPagina = 25;

  const entregas = datos.entregas ?? [];
  const porDia = entregas[0]?.escala === 'dia';

  return html`
    ${o.estado === 'enviando' && html`<div class="ofe-progreso">
      <${NivelAgua} etiqueta="Envío en curso" valor=${o.progreso ?? 0} enCurso=${!o.pausada}
        texto=${o.pausada ? 'Pausada: no sale nada hasta que se reanude.' : o.proximoLote ? `Siguiente lote de ${formatoNumero(o.proximoLote.cantidad)} el ${fechaHora(o.proximoLote.programadoPara)}, por el límite diario de la conexión.` : 'Poniendo en cola los mensajes.'} />
    </div>`}
    <section class="ofe-indicadores ofe-indicadores--seis" aria-label="Resultado de la oferta">
      <${Indicador} etiqueta="Enviados" valor=${m.enviados} formato="numero" variacion=${{ relativa: null, texto: `${formatoNumero(m.entregados)} entregados` }} />
      <${Indicador} etiqueta="Leídos" valor=${tasa(m.leidos, m.enviados)} formato="porcentaje" variacion=${{ relativa: null, texto: pluralizar(m.leidos, 'cliente', 'clientes') }} />
      <${Indicador} etiqueta="Respondieron" valor=${m.respondidos} formato="numero" variacion=${m.bajas ? { relativa: null, texto: `${m.bajas} pidieron no recibir más` } : undefined} />
      <${Indicador} etiqueta="Compraron" valor=${m.compradores} formato="numero" variacion=${{ relativa: null, texto: `${formatoPorcentaje(tasa(m.compradores, m.entregados))} de quienes la recibieron` }} />
      <${Indicador} etiqueta=${`Ventas asociadas · ${datos.atribucionDias} días`} valor=${m.ventasAsociadas} formato="pesos" />
      <${Indicador} etiqueta="Costo de mensajería" valor=${costo} formato="pesos" favorable="bajar" variacion=${{ relativa: null, texto: `Retorno ${textoRetorno(m.ventasAsociadas, costo)}` }} />
    </section>
    <p class="ofe-nota"><${Icono} nombre="info" tamano=${16} />«Asociada» quiere decir que compró en los ${datos.atribucionDias} días siguientes a recibirla o usó el bono de la oferta; pudo haber comprado de todos modos.${cmp ? ' La comparación con el grupo de control muestra el efecto real.' : ''}</p>

    <div class="ofe-detalle-rejilla ofe-detalle-rejilla--resultados">
      <div class="ofe-caja ofe-caja--ancha">
        <${GraficoEmbudo} titulo=${tituloEmbudo(e, m)} descripcion="Clientes en cada paso, desde el envío hasta la compra"
          pasos=${[
            { etiqueta: 'Enviados', valor: e.enviados }, { etiqueta: 'Entregados', valor: e.entregados }, { etiqueta: 'Leídos', valor: e.leidos },
            { etiqueta: 'Respondieron', valor: e.respondidos }, { etiqueta: 'Compraron', valor: m.compradores },
          ]} />
      </div>
      <div class="ofe-caja">${cmp ? html`<${Control} cmp=${cmp} />` : html`<div class="ofe-control ofe-control--sin">
        <h3 class="ofe-subtitulo">Sin grupo de control</h3>
        <p class="ofe-tenue">Esta oferta salió a todos los que podían recibirla, así que no hay con quién comparar. En la próxima, reserva un 10 % sin envío para medir cuántas ventas provoca de verdad.</p>
      </div>`}</div>
      <div class="ofe-caja ofe-caja--ancha">
        ${entregas.length ? html`<${GraficoBarras} titulo=${porDia ? `Las entregas tomaron ${pluralizar(entregas.length, 'día', 'días')}` : 'Casi todo se entregó en la primera hora'}
          descripcion=${porDia ? 'Mensajes entregados por día' : 'Mensajes entregados por hora'} formato="numero" alto=${200}
          datos=${entregas.map((/** @type {any} */ x) => ({ etiqueta: porDia ? formatoFecha(x.momento, 'dia') : formatoHora(x.momento), valor: x.cantidad }))} />`
          : html`<${Vacio} ilustracion="burbujas" titulo="Todavía no hay entregas" texto="Los acuses llegan a medida que WhatsApp entrega los mensajes." />`}
      </div>
      <div class="ofe-caja">
        <h3 class="ofe-subtitulo">Por qué no les llegó a algunos</h3>
        ${datos.fallos.length ? html`<ul class="ofe-exclusiones">${datos.fallos.map((/** @type {any} */ f) => html`<li key=${f.causa}><span>${f.causa}</span><strong>${formatoNumero(f.cantidad)}</strong></li>`)}</ul>`
          : html`<p class="ofe-tenue">Le llegó a todos los que podían recibirla.</p>`}
        ${datos.bonos && html`<div class="ofe-bonos-oferta">
          <h3 class="ofe-subtitulo">Bonos de la oferta</h3>
          <${ParesValor} columnas=${2} pares=${[{ etiqueta: 'Emitidos', valor: formatoNumero(datos.bonos.emitidos) }, { etiqueta: 'Canjeados', valor: `${formatoNumero(datos.bonos.canjeados)} (${formatoPorcentaje(tasa(datos.bonos.canjeados, datos.bonos.emitidos))})` }]} />
          <a class="ofe-enlace" href=${`#/ofertas/bonos?oferta=${o.id}`}>Ver los bonos <${Icono} nombre="chevron-right" tamano=${16} /></a>
        </div>`}
      </div>
    </div>

    <section class="ofe-seccion" aria-labelledby="ofe-compras">
      <h2 id="ofe-compras" class="ofe-seccion__titulo">Compras asociadas <span class="ofe-tenue">${formatoPesos(m.ventasAsociadas)}</span></h2>
      ${datos.compras.length ? html`<${Tabla} claveFila=${(/** @type {any} */ c) => c.id} filas=${datos.compras}
        columnas=${[
          { clave: 'cliente', titulo: 'Cliente', principal: true, render: (/** @type {any} */ c) => html`<a href=${`#/clientes/${c.clienteId}/compras`}>${c.cliente}</a>` },
          { clave: 'fecha', titulo: 'Fecha', render: (/** @type {any} */ c) => fechaHora(c.fecha) },
          { clave: 'documento', titulo: 'Factura', ocultarEnMovil: true, render: (/** @type {any} */ c) => c.documento ?? '—' },
          { clave: 'bono', titulo: 'Bono', render: (/** @type {any} */ c) => (c.bono ? html`<${Chip} tono="exito" icono="ticket">${c.bono.porcentaje} % · ${c.bono.codigo}</${Chip}>` : html`<span class="ofe-tenue">Sin bono</span>`) },
          { clave: 'total', titulo: 'Total', alinear: 'der', render: (/** @type {any} */ c) => formatoPesos(c.total) },
        ]} />`
        : html`<${Vacio} ilustracion="pecera" titulo="Aún no hay compras asociadas" texto=${`Se cuentan las facturas que llegan en los ${datos.atribucionDias} días siguientes a la entrega, en cada corte de ventas.`} />`}
    </section>

    <section class="ofe-seccion" aria-labelledby="ofe-destinatarios">
      <div class="ofe-seccion__cabeza">
        <h2 id="ofe-destinatarios" class="ofe-seccion__titulo">Destinatarios</h2>
        <${Segmentado} etiqueta="Filtrar destinatarios" tamano="sm" valor=${filtro} alCambiar=${filtrar} opciones=${FILTROS_DESTINATARIOS} />
      </div>
      <${Tabla} claveFila=${(/** @type {any} */ x) => `${x.clienteId}-${x.estado}`} filas=${destinatarios.slice((pagina - 1) * porPagina, pagina * porPagina)}
        pagina=${{ pagina, porPagina, total: destinatarios.length, alCambiar: setPagina }}
        vacio=${html`<${Vacio} ilustracion="burbujas" titulo="Nadie en este grupo" texto="Prueba con otro filtro." />`}
        columnas=${[
          { clave: 'nombre', titulo: 'Cliente', principal: true, render: (/** @type {any} */ x) => html`<a href=${`#/clientes/${x.clienteId}/mensajes`}>${x.nombre}</a>` },
          { clave: 'estado', titulo: 'Estado', render: (/** @type {any} */ x) => { const s = /** @type {any} */ (ESTADOS_MENSAJE)[x.estado] ?? { texto: x.estado, tono: 'neutro', icono: 'circle' }; return html`<${Chip} tono=${s.tono} icono=${s.icono}>${s.texto}</${Chip}>`; } },
          { clave: 'cuando', titulo: 'Cuándo', ocultarEnMovil: true, render: (/** @type {any} */ x) => fechaHora(x.leidoEn ?? x.entregadoEn ?? x.enviadoEn ?? x.programadoPara) },
          { clave: 'resultado', titulo: 'Resultado', render: (/** @type {any} */ x) => (x.compro ? html`<${Chip} tono="exito" icono="shopping-bag">Compró</${Chip}>` : x.respondio ? html`<${Chip} tono="info" icono="message-square-text">Respondió</${Chip}>` : x.motivo ? html`<span class="ofe-tenue">${x.motivo}</span>` : html`<span class="ofe-tenue">—</span>`) },
        ]} />
    </section>`;
}

/** @param {any} e @param {any} m */
function tituloEmbudo(e, m) {
  if (!e.enviados) return 'Todavía no sale ningún mensaje';
  const leidos = tasa(e.leidos, e.enviados);
  return `${formatoPorcentaje(leidos)} la leyó y ${pluralizar(m.compradores, 'cliente compró', 'clientes compraron')}`;
}

/** @param {{cmp: any}} p */
function Control({ cmp }) {
  const max = Math.max(cmp.recibieron.tasa, cmp.control.tasa, 0.01);
  const puntos = Math.round(cmp.diferencia * 1000) / 10;
  return html`<div class="ofe-control">
    <h3 class="ofe-subtitulo">Frente al grupo de control</h3>
    <p class="ofe-control__titulo">${!cmp.cerrada ? 'Comparación parcial: la ventana sigue abierta.'
      : puntos > 0 ? `Quienes la recibieron compraron ${String(puntos).replace('.', ',')} puntos más.`
        : puntos < 0 ? 'El grupo de control compró más: la oferta no movió las ventas.' : 'Ambos grupos compraron igual.'}</p>
    <ul class="ofe-control__barras">
      ${[{ nombre: 'La recibieron', g: cmp.recibieron, clase: 'es-oferta' }, { nombre: 'Grupo de control', g: cmp.control, clase: 'es-control' }].map((x) => html`<li key=${x.nombre}>
        <span class="ofe-control__nombre">${x.nombre} <span class="ofe-tenue">${pluralizar(x.g.clientes, 'cliente', 'clientes')}</span></span>
        <span class="ofe-control__pista"><span class=${`ofe-control__barra ${x.clase}`} style=${`--ofe-ancho: ${Math.max(2, (x.g.tasa / max) * 100)}%`}></span></span>
        <strong>${formatoPorcentaje(x.g.tasa, 1)}</strong>
      </li>`)}
    </ul>
    <p class="ofe-tenue">Compra en los ${cmp.dias} días siguientes al envío. El grupo de control no recibió el mensaje.</p>
  </div>`;
}
