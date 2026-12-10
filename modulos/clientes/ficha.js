// @ts-check
/**
 * `#/clientes/:id` y sus pestañas (PV-10): hoja de vida del cliente. Encabezado con etapa,
 * segmento, valor de 12 meses, autorizaciones y próxima acción sugerida; pestañas de resumen,
 * acuarios, historial, compras, mensajes y datos (identidades, vínculos y autorizaciones).
 */
import { html } from '../../app/html.js';
import { useState, useEffect } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { navegar } from '../../app/enrutador.js';
import { usarEstilos } from '../../app/estilos.js';
import { formatoPesos, formatoFecha, formatoTelefono, formatoNumero, formatoRelativo, pluralizar } from '../../nucleo/formato.js';
import {
  Boton, Campo, Selector, Tarjeta, ParesValor, Pestanas, Avatar, Chip, Aviso, Vacio, ErrorCarga, Esqueleto, Icono, Menu,
  Dialogo, Segmentado, LineaDeTiempo, Interruptor, notificar, confirmar,
} from '../../ui/index.js';
import { hrefDe } from '../../ui/util.js';
import {
  Cabecera, ChipEtapa, ChipSegmento, ChipAutorizacion, TEXTO_NIVEL, NOMBRES_CANAL, MESES, permite, usuarioActual, textoCumpleanos, textoDocumento,
} from './comun.js';
import { FormNota, DialogoTarea } from './formularios.js';
import { SeccionAcuarios, SeccionHistorial, SeccionCompras, SeccionMensajes } from './ficha-secciones.js';

const ORIGEN = { mostrador: 'en mostrador', whatsapp: 'por WhatsApp', 'pagina-preferencias': 'en su página de preferencias', importacion: 'en la importación', equipo: 'por el equipo' };

export default function FichaCliente({ params, consulta = {}, ruta }) {
  usarEstilos(import.meta.url, './clientes.css');
  const id = params.id;
  const pestana = ruta?.pestana || 'resumen';
  const ficha = usarConsulta('clientes.obtener', { id });
  const d = ficha.datos.value;

  if (ficha.estado.value === 'error') {
    const e = ficha.error.value;
    return html`<div class="cli-pagina">
      <${Cabecera} titulo=${e?.codigo === 'SIN_PERMISO' ? 'Sin acceso a este cliente' : 'Cliente'} antes=${html`<a class="cli-volver" href="#/clientes"><${Icono} nombre="arrow-left" tamano=${16} />Clientes</a>`} />
      ${e?.codigo === 'NO_ENCONTRADO'
        ? html`<${Vacio} ilustracion="pez-roca" titulo="No encontramos este cliente" texto=${e.mensaje} accion=${{ etiqueta: 'Volver a Clientes', href: '/clientes' }} />`
        : e?.codigo === 'SIN_PERMISO'
          ? html`<${Vacio} ilustracion="pez-roca" titulo="Esta hoja de vida no está en tu alcance" texto=${e.mensaje || 'Pide a Administración que te dé acceso.'} accion=${{ etiqueta: 'Volver', href: '/' }} />`
          : html`<${ErrorCarga} mensaje=${e?.mensaje} alReintentar=${() => ficha.recargar()} />`}
    </div>`;
  }
  if (!d) {
    return html`<div class="cli-pagina" aria-busy="true">
      <h1 class="sr-only">Cliente</h1>
      ${ficha.lento.value ? html`<${Esqueleto} forma="tarjeta" filas=${3} /><${Esqueleto} forma="indicadores" /><${Esqueleto} forma="lista" filas=${5} />` : html`<div class="ui-espera"></div>`}
    </div>`;
  }
  if (d.fusionadaEn) {
    return html`<div class="cli-pagina">
      <${Cabecera} titulo=${d.cliente.nombre} antes=${html`<a class="cli-volver" href="#/clientes"><${Icono} nombre="arrow-left" tamano=${16} />Clientes</a>`} />
      <${Vacio} ilustracion="burbujas" titulo="Esta ficha se unió a otra"
        texto=${`Su información quedó en la hoja de vida de ${d.fusionadaEn.nombre}. Desde allí, en Datos, se puede separar de nuevo mientras siga en plazo.`}
        accion=${{ etiqueta: `Abrir la hoja de vida de ${d.fusionadaEn.nombre}`, href: `/clientes/${d.fusionadaEn.id}` }} />
    </div>`;
  }
  return html`<${Hoja} d=${d} id=${id} pestana=${pestana} consulta=${consulta} recargar=${() => ficha.recargar()} />`;
}

export const meta = { titulo: () => 'Hoja de vida' };

/** @param {{d: any, id: string, pestana: string, consulta: Record<string,string>, recargar: () => void}} p */
function Hoja({ d, id, pestana, consulta, recargar }) {
  const c = d.cliente;
  const verValor = permite('clientes.ver-valor');
  const [tarea, setTarea] = useState(false);
  const r = d.resumen;
  const conversacion = d.conversaciones?.[0];
  const pestanas = [
    { id: 'resumen', etiqueta: 'Resumen', enlace: `/clientes/${id}` },
    { id: 'acuarios', etiqueta: 'Acuarios', enlace: `/clientes/${id}/acuarios`, contador: d.acuarios.length },
    { id: 'historial', etiqueta: 'Historial', enlace: `/clientes/${id}/historial` },
    { id: 'compras', etiqueta: 'Compras', enlace: `/clientes/${id}/compras`, contador: r.comprasTotal },
    { id: 'mensajes', etiqueta: 'Mensajes', enlace: `/clientes/${id}/mensajes`, contador: d.mensajesTotal },
    { id: 'datos', etiqueta: 'Datos', enlace: `/clientes/${id}/datos` },
  ];

  return html`<div class="cli-pagina cli-ficha">
    <a class="cli-volver" href="#/clientes"><${Icono} nombre="arrow-left" tamano=${16} />Clientes</a>
    <header class="cli-hoja">
      <div class="cli-hoja__identidad">
        <${Avatar} nombre=${c.nombre} tamano=${56} tono="laguna" />
        <div class="cli-hoja__titulos">
          <h1 class="cli-hoja__nombre">${c.nombre}</h1>
          <p class="cli-hoja__meta">
            ${d.telefono && html`<span><${Icono} nombre="phone" tamano=${16} />${formatoTelefono(d.telefono)}</span>`}
            ${c.barrio && html`<span><${Icono} nombre="map-pin" tamano=${16} />${c.barrio}</span>`}
            ${r.clienteDesde && html`<span><${Icono} nombre="calendar" tamano=${16} />Cliente desde ${formatoFecha(r.clienteDesde, 'mes')}</span>`}
            ${d.responsable && html`<span><${Icono} nombre="user-check" tamano=${16} />A cargo de ${d.responsable.nombre}</span>`}
          </p>
          <div class="cli-chips">
            <${ChipEtapa} etapa=${r.etapa} />
            ${verValor && html`<${ChipSegmento} segmento=${r.segmento} />`}
            <${ChipAutorizacion} proposito="servicio" nivel=${d.consentimiento.servicio} />
            <${ChipAutorizacion} proposito="promociones" nivel=${d.consentimiento.promociones} />
          </div>
        </div>
      </div>
      <div class="cli-hoja__acciones">
        <${Boton} variante="principal" icono="message-circle" href=${conversacion ? `/conversaciones/${conversacion.id}` : '/conversaciones'}
          deshabilitado=${!d.canalContactable && !conversacion}>Escribir</${Boton}>
        <${Boton} variante="secundario" icono="calendar-plus" href=${`/servicios/agenda?cliente=${id}`}>Agendar</${Boton}>
        <${Boton} variante="secundario" icono="list-checks" alPulsar=${() => setTarea(true)}>Nueva tarea</${Boton}>
      </div>
    </header>

    <dl class="cli-cifras">
      ${verValor && html`<div class="cli-cifras__item"><dt>Valor 12 meses</dt><dd class="cli-cifra">${formatoPesos(r.valor12m)}</dd></div>`}
      <div class="cli-cifras__item"><dt>Compras 12 meses</dt><dd class="cli-cifra">${formatoNumero(r.compras12m)}</dd></div>
      <div class="cli-cifras__item"><dt>Última compra</dt><dd>${r.ultimaCompra ? html`${formatoFecha(r.ultimaCompra, 'corta')}<span class="cli-tenue">hace ${pluralizar(r.diasDesdeUltimaCompra, 'día', 'días')}</span>` : 'Sin compras'}</dd></div>
      <div class="cli-cifras__item"><dt>Acuarios</dt><dd class="cli-cifra">${formatoNumero(d.acuarios.length)}</dd></div>
    </dl>

    ${d.proximaAccion && html`<${ProximaAccion} accion=${d.proximaAccion} clienteId=${id} />`}
    ${d.casosAbiertos > 0 && permite('revision.ver') && html`<${Aviso} tono="aviso" accion=${{ etiqueta: 'Revisar', href: `/clientes/revisar?cliente=${id}` }}>
      ${pluralizar(d.casosAbiertos, 'dato de este cliente espera revisión', 'datos de este cliente esperan revisión')}.
    </${Aviso}>`}

    <${Pestanas} etiqueta="Secciones de la hoja de vida" activa=${pestana} pestanas=${pestanas} />

    <div class="cli-ficha__contenido">
      ${pestana === 'resumen' && html`<${Resumen} d=${d} id=${id} abrirTarea=${() => setTarea(true)} />`}
      ${pestana === 'acuarios' && html`<${SeccionAcuarios} datos=${d} consulta=${consulta} clienteId=${id} />`}
      ${pestana === 'historial' && html`<${SeccionHistorial} clienteId=${id} consulta=${consulta} />`}
      ${pestana === 'compras' && html`<${SeccionCompras} clienteId=${id} consulta=${consulta} verValor=${verValor} />`}
      ${pestana === 'mensajes' && html`<${SeccionMensajes} datos=${d} />`}
      ${pestana === 'datos' && html`<${Datos} d=${d} id=${id} recargar=${recargar} />`}
    </div>
    ${tarea && html`<${DialogoTarea} abierto clientes=${[{ id, nombre: c.nombre }]} alCerrar=${() => setTarea(false)} />`}
  </div>`;
}

/** Próxima acción sugerida con «Descartar» y motivo. @param {{accion: any, clienteId: string}} p */
function ProximaAccion({ accion, clienteId }) {
  const [descartando, setDescartando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState(/** @type {string|null} */ (null));
  const [enCurso, setEnCurso] = useState(false);
  const descartar = async () => {
    setEnCurso(true);
    const r = await api.clientes.descartarAccion({ clienteId, accion: accion.tipo, motivo });
    setEnCurso(false);
    if (!r.ok) { setError(r.error.mensaje); return; }
    setDescartando(false); setMotivo('');
    notificar({ tono: 'info', texto: 'Sugerencia descartada. Vuelve a aparecer si el cliente compra de nuevo.' });
  };
  return html`<section class="cli-sugerencia" aria-labelledby="cli-sugerencia-titulo">
    <span class="cli-sugerencia__icono"><${Icono} nombre="sparkles" tamano=${20} /></span>
    <div class="cli-sugerencia__textos">
      <h2 id="cli-sugerencia-titulo" class="cli-sugerencia__titulo">Próxima acción sugerida</h2>
      <p class="cli-sugerencia__texto">${accion.texto}</p>
    </div>
    <div class="cli-sugerencia__acciones">
      ${accion.accion?.ruta && html`<${Boton} variante="principal" tamano="sm" href=${accion.accion.ruta}>${accion.accion.etiqueta}</${Boton}>`}
      <${Boton} variante="discreto" tamano="sm" alPulsar=${() => setDescartando(true)}>Descartar</${Boton}>
    </div>
    <${Dialogo} abierto=${descartando} titulo="Descartar la sugerencia" alCerrar=${() => setDescartando(false)}
      descripcion="Cuéntanos por qué no aplica. Así el equipo no la vuelve a ver hasta que haya algo nuevo."
      acciones=${[{ etiqueta: 'Cancelar', variante: 'discreto', alPulsar: () => setDescartando(false) }, { etiqueta: 'Descartar', variante: 'principal', alPulsar: descartar, cargando: enCurso }]}>
      <${Campo} tipo="area" etiqueta="Motivo" valor=${motivo} alCambiar=${(v) => { setMotivo(v); setError(null); }} error=${error} marcador="Ya compró en otra tienda, no le interesa por ahora…" />
    </${Dialogo}>
  </section>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Resumen
// ─────────────────────────────────────────────────────────────────────────────

/** @param {{d: any, id: string, abrirTarea: () => void}} p */
function Resumen({ d, id, abrirTarea }) {
  const linea = usarConsulta('clientes.lineaDeTiempo', { id, porPagina: 8 });
  const notas = usarConsulta('notas.listar', { clienteId: id });
  const yo = usuarioActual();
  const completar = async (t) => {
    const r = await api.tareas.actualizar({ id: t.id, version: t.version, accion: 'completar' });
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return; }
    notificar({ tono: 'exito', texto: 'Tarea completada.', deshacer: async () => { await api.tareas.actualizar({ id: t.id, accion: 'reabrir' }); } });
  };
  return html`<div class="cli-resumen">
    <div class="cli-resumen__principal">
      <${Tarjeta} titulo="Lo más reciente" enlace=${`/clientes/${id}/historial`}
        accion=${html`<${Boton} variante="discreto" tamano="sm" iconoFinal="arrow-right" href=${`/clientes/${id}/historial`}>Todo el historial</${Boton}>`}>
        ${linea.estado.value === 'error' ? html`<${ErrorCarga} mensaje=${linea.error.value?.mensaje} alReintentar=${() => linea.recargar()} />`
          : html`<${LineaDeTiempo} cargando=${!linea.datos.value} elementos=${linea.datos.value?.elementos || []}
              vacio=${html`<p class="cli-tenue">Todavía no hay actividad registrada con este cliente.</p>`} />`}
      </${Tarjeta}>
      <${Tarjeta} titulo="Notas del equipo">
        <${FormNota} clienteId=${id} />
        ${notas.datos.value?.length > 0 && html`<ul class="cli-notas">
          ${notas.datos.value.map((n) => html`<li key=${n.id} class="cli-notas__item">
            <${Avatar} nombre=${n.autor ?? 'Equipo'} tamano=${32} />
            <div>
              <p class="cli-notas__cabeza"><strong>${n.autor ?? 'Equipo'}</strong><span class="cli-tenue">${formatoFecha(n.creadoEn, 'corta')}</span></p>
              <p class="cli-notas__texto">${n.texto}</p>
              ${n.mencionados?.length > 0 && html`<p class="cli-tenue">Avisó a ${n.mencionados.join(', ')}</p>`}
            </div>
          </li>`)}
        </ul>`}
      </${Tarjeta}>
    </div>
    <div class="cli-resumen__lateral">
      <${Tarjeta} titulo="Tareas abiertas" accion=${html`<${Boton} variante="discreto" tamano="sm" icono="plus" alPulsar=${abrirTarea}>Nueva</${Boton}>`}>
        ${d.tareasAbiertas.length === 0 ? html`<p class="cli-tenue">No hay tareas pendientes con este cliente.</p>`
          : html`<ul class="cli-tareas">${d.tareasAbiertas.map((t) => html`<li key=${t.id} class="cli-tareas__item">
              <div class="cli-tareas__textos">
                <span class="cli-tareas__titulo">${t.titulo}</span>
                <span class="cli-tenue">${t.asignadaNombre ? (t.asignadaA === yo?.id ? 'Tuya' : t.asignadaNombre) : 'Cola del equipo'}${t.venceEn ? ` · para el ${formatoFecha(t.venceEn, 'corta')}` : ''}</span>
              </div>
              ${permite('tareas.gestionar', t) && html`<${Boton} variante="discreto" tamano="sm" soloIcono icono="check" etiqueta=${`Completar: ${t.titulo}`} alPulsar=${() => completar(t)} />`}
            </li>`)}</ul>`}
      </${Tarjeta}>
      <${Tarjeta} titulo="Seguimientos activos">
        ${d.inscripcionesActivas.length === 0 ? html`<p class="cli-tenue">No está en ningún seguimiento automático.</p>`
          : html`<ul class="cli-seguimientos">${d.inscripcionesActivas.map((i) => html`<li key=${i.id}>
              <a class="cli-seguimientos__nombre" href=${hrefDe(`/seguimientos/${i.seguimiento?.id}?inscripcion=${i.id}`)}>${i.seguimiento?.nombre ?? 'Seguimiento'}</a>
              <span class="cli-tenue">${i.acuario ? `${i.acuario.nombre} · ` : ''}paso ${i.pasoActual + 1} de ${i.totalPasos}${i.estado === 'pausada' ? ' · en pausa' : ''}</span>
              <span class="cli-progreso" aria-hidden="true"><span style=${`width:${Math.round(((i.pasoActual + 1) / Math.max(1, i.totalPasos)) * 100)}%`}></span></span>
              ${i.proximoPasoEn && html`<span class="cli-tenue">Siguiente paso el ${formatoFecha(i.proximoPasoEn, 'corta')}</span>`}
            </li>`)}</ul>`}
      </${Tarjeta}>
      <${Tarjeta} titulo="Bonos y beneficios">
        ${d.bonosVigentes.length === 0 && d.beneficios.length === 0 ? html`<p class="cli-tenue">No tiene bonos vigentes ni mantenimientos incluidos.</p>`
          : html`<ul class="cli-bonos">
              ${d.bonosVigentes.map((b) => html`<li key=${b.id}><${Icono} nombre="ticket-percent" tamano=${16} />
                <span><strong>${b.motivo === 'cumpleanos' ? 'Bono de cumpleaños' : 'Bono'} del ${b.porcentaje} %</strong>
                <span class="cli-tenue">Código ${b.codigo} · hasta el ${formatoFecha(b.validoHasta, 'corta')}</span></span></li>`)}
              ${d.beneficios.map((b) => html`<li key=${b.id}><${Icono} nombre="wrench" tamano=${16} />
                <span><strong>Mantenimiento incluido</strong><span class="cli-tenue">Vigente hasta el ${formatoFecha(b.validoHasta, 'corta')}</span></span></li>`)}
            </ul>`}
      </${Tarjeta}>
      <${Tarjeta} titulo="Acuarios" enlace=${`/clientes/${id}/acuarios`}>
        ${d.acuarios.length === 0 ? html`<p class="cli-tenue">Sin acuarios registrados.</p>`
          : html`<ul class="cli-mini-acuarios">${d.acuarios.map((a) => html`<li key=${a.id}>
              <a href=${hrefDe(`/clientes/${id}/acuarios?acuario=${a.id}`)}>${a.nombre}</a>
              <span class="cli-tenue">${a.litros} L${a.proximoMantenimiento ? ` · próximo mantenimiento ${formatoFecha(a.proximoMantenimiento.fecha, 'corta')}` : ''}</span>
            </li>`)}</ul>`}
      </${Tarjeta}>
    </div>
  </div>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Datos, autorizaciones, identidades y vínculos
// ─────────────────────────────────────────────────────────────────────────────

const OPCIONES_MES = [{ valor: '', etiqueta: 'Sin dato' }, ...MESES.map((m, i) => ({ valor: String(i + 1), etiqueta: m[0].toUpperCase() + m.slice(1) }))];

/** @param {{d: any, id: string, recargar: () => void}} p */
function Datos({ d, id, recargar }) {
  const c = d.cliente;
  const puedeEditar = permite('clientes.editar');
  const inicial = () => ({
    nombre: c.nombre, tipo: c.tipo, documento: c.documento?.numero ?? '', telefono: d.telefono ? d.telefono.replace(/^\+57/, '') : '',
    dia: c.cumpleanos?.dia ? String(c.cumpleanos.dia) : '', mes: c.cumpleanos?.mes ? String(c.cumpleanos.mes) : '',
    barrio: c.barrio ?? '', direccion: c.direccion ?? '', responsableId: c.responsableId ?? '',
  });
  const [f, setF] = useState(inicial);
  const [error, setError] = useState(/** @type {any} */ (null));
  const [enCurso, setEnCurso] = useState(false);
  useEffect(() => { setF(inicial()); }, [c.version]);
  const personas = usarConsulta('sesion.personas', {});
  const poner = (k, v) => { setF((x) => ({ ...x, [k]: v })); setError(null); };
  const cambiado = JSON.stringify(f) !== JSON.stringify(inicial());
  const guardar = async () => {
    setEnCurso(true);
    const ini = inicial();
    /** @type {Record<string, any>} */
    const parche = {};
    for (const k of ['nombre', 'tipo', 'documento', 'telefono', 'barrio', 'direccion']) if (f[k] !== ini[k]) parche[k] = f[k];
    if (f.dia !== ini.dia || f.mes !== ini.mes) parche.cumpleanos = f.dia && f.mes ? { dia: Number(f.dia), mes: Number(f.mes) } : null;
    if (f.responsableId !== ini.responsableId) parche.responsableId = f.responsableId || null;
    const r = await api.clientes.actualizar({ id, version: c.version, parche });
    setEnCurso(false);
    if (!r.ok) { setError(r.error); if (r.error.codigo === 'CONFLICTO_VERSION') recargar(); return; }
    notificar({ tono: 'exito', texto: 'Datos guardados.' });
  };
  const err = (k) => (error?.detalles?.campo === k ? error.mensaje : undefined);

  return html`<div class="cli-datos">
    <${Tarjeta} titulo="Datos del cliente" subtitulo=${puedeEditar ? 'Los cambios quedan en el registro de actividad.' : undefined}>
      ${puedeEditar ? html`<form class="cli-form" onSubmit=${(e) => { e.preventDefault(); guardar(); }} data-prueba="form-datos">
        ${error && !error.detalles?.campo && html`<${Aviso} tono="peligro">${error.mensaje}</${Aviso}>`}
        <div class="cli-form__fila">
          <${Campo} etiqueta="Nombre" valor=${f.nombre} alCambiar=${(v) => poner('nombre', v)} error=${err('nombre')} requerido />
          <${Selector} etiqueta="Tipo" valor=${f.tipo} alCambiar=${(v) => poner('tipo', v)} opciones=${[{ valor: 'persona', etiqueta: 'Persona' }, { valor: 'empresa', etiqueta: 'Empresa' }]} />
        </div>
        <div class="cli-form__fila">
          <${Campo} etiqueta="Celular principal" tipo="telefono" valor=${f.telefono} alCambiar=${(v) => poner('telefono', v)} error=${err('telefono')} />
          <${Campo} etiqueta="Documento" valor=${f.documento} alCambiar=${(v) => poner('documento', v)} error=${err('documento')} />
        </div>
        <div class="cli-form__fila">
          <div class="cli-form__cumple">
            <${Campo} etiqueta="Día de cumpleaños" tipo="numero" min="1" max="31" valor=${f.dia} alCambiar=${(v) => poner('dia', v)} error=${err('cumpleanos')} />
            <${Selector} etiqueta="Mes" opciones=${OPCIONES_MES} valor=${f.mes} alCambiar=${(v) => poner('mes', v)} />
          </div>
          <${Selector} etiqueta="Responsable" valor=${f.responsableId} alCambiar=${(v) => poner('responsableId', v)}
            opciones=${[{ valor: '', etiqueta: 'Sin responsable' }, ...(personas.datos.value || []).filter((u) => u.activo !== false && u.rol !== 'tecnico').map((u) => ({ valor: u.id, etiqueta: u.nombre }))]} />
        </div>
        <div class="cli-form__fila">
          <${Campo} etiqueta="Barrio" valor=${f.barrio} alCambiar=${(v) => poner('barrio', v)} error=${err('barrio')} />
          <${Campo} etiqueta="Dirección" valor=${f.direccion} alCambiar=${(v) => poner('direccion', v)} error=${err('direccion')}
            ayuda=${c.direccionVerificada ? 'Verificada por el equipo.' : 'Sin verificar: confírmala en la próxima visita.'} />
        </div>
        <div class="cli-form__acciones">
          <${Boton} variante="discreto" deshabilitado=${!cambiado} alPulsar=${() => { setF(inicial()); setError(null); }}>Descartar cambios</${Boton}>
          <${Boton} tipo="submit" variante="principal" icono="check" deshabilitado=${!cambiado} cargando=${enCurso}>Guardar cambios</${Boton}>
        </div>
      </form>` : html`<${ParesValor} columnas=${2} pares=${[
        { etiqueta: 'Documento', valor: textoDocumento(c.documento) ?? 'Sin documento' },
        { etiqueta: 'Cumpleaños', valor: textoCumpleanos(c.cumpleanos) ?? 'Sin dato' },
        { etiqueta: 'Barrio', valor: c.barrio ?? 'Sin dato' },
        { etiqueta: 'Dirección', valor: c.direccion ?? 'Sin dato' },
      ]} />`}
    </${Tarjeta}>
    <${Autorizaciones} d=${d} id=${id} />
    <${Identidades} d=${d} />
    <${Vinculos} d=${d} id=${id} />
  </div>`;
}

/** Autorizaciones por propósito y baja. @param {{d: any, id: string}} p */
function Autorizaciones({ d, id }) {
  const c = d.cliente;
  const puedeEditar = permite('clientes.editar');
  const [baja, setBaja] = useState(false);
  const [nivel, setNivel] = useState('promociones');
  const [enCurso, setEnCurso] = useState(false);
  const cambiar = async (proposito, estado) => {
    if (estado === 'revocado') {
      const ok = await confirmar({
        titulo: proposito === 'servicio' ? '¿Retirar la autorización de avisos de servicio?' : '¿Retirar la autorización de promociones?',
        descripcion: proposito === 'servicio' ? 'Dejará de recibir recordatorios de visitas y cuidados. Los mensajes que ya salieron no se recuperan.' : 'No recibirá ofertas, novedades ni el bono de cumpleaños por WhatsApp.',
        confirmar: 'Retirar autorización', destructivo: true,
      });
      if (!ok) return;
    }
    const r = await api.clientes.registrarConsentimiento({ clienteId: id, proposito, estado, origen: 'equipo' });
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return; }
    notificar({ tono: 'exito', texto: estado === 'otorgado' ? 'Autorización registrada.' : 'Autorización retirada.' });
  };
  const registrarBaja = async () => {
    setEnCurso(true);
    const r = await api.clientes.registrarBaja({ clienteId: id, nivel, origen: 'equipo' });
    setEnCurso(false);
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return; }
    setBaja(false);
    notificar({ tono: 'exito', texto: nivel === 'todo' ? 'Baja registrada: no recibirá más mensajes.' : 'Baja de promociones registrada.' });
  };
  const fila = (proposito, titulo, explicacion) => {
    const nivelActual = d.consentimiento[proposito];
    const registro = c.consentimientos?.[proposito];
    const otorgado = nivelActual === 'permitido';
    return html`<div class="cli-autorizacion" data-proposito=${proposito}>
      <div class="cli-autorizacion__textos">
        <p class="cli-autorizacion__titulo">${titulo} <${ChipAutorizacion} proposito=${proposito} nivel=${nivelActual} corto=${false} /></p>
        <p class="cli-tenue">${explicacion}</p>
        ${registro?.fecha && html`<p class="cli-autorizacion__evidencia"><${Icono} nombre="file-check" tamano=${16} />
          ${registro.evidencia ?? 'Registrado'} · ${formatoFecha(registro.fecha, 'corta')} ${ORIGEN[registro.origen] ?? ''}</p>`}
      </div>
      ${puedeEditar && html`<${Boton} variante=${otorgado ? 'discreto' : 'secundario'} tamano="sm" icono=${otorgado ? 'shield-alert' : 'shield-check'}
        alPulsar=${() => cambiar(proposito, otorgado ? 'revocado' : 'otorgado')}>${otorgado ? 'Retirar' : 'Registrar autorización'}</${Boton}>`}
    </div>`;
  };
  return html`<${Tarjeta} titulo="Autorizaciones de mensajes" subtitulo="Qué puede recibir por WhatsApp. Se respeta en cada envío automático y manual.">
    ${c.baja && html`<${Aviso} tono="peligro" titulo=${c.baja === 'todo' ? 'Pidió no recibir ningún mensaje' : 'Pidió no recibir promociones'}>
      ${c.baja === 'todo' ? 'Solo le llegan avisos de una cita o un reporte que ya estén en curso.' : 'Sigue recibiendo avisos de servicio si los autorizó.'}
    </${Aviso}>`}
    ${fila('servicio', 'Avisos de servicio', 'Recordatorios de visitas, cuidados del acuario y estado de pedidos.')}
    ${fila('promociones', 'Promociones', 'Ofertas, novedades y bono de cumpleaños.')}
    ${puedeEditar && c.baja !== 'todo' && html`<div class="cli-autorizacion__pie">
      <${Boton} variante="peligro" tamano="sm" icono="ban" alPulsar=${() => setBaja(true)}>Registrar baja</${Boton}>
    </div>`}
    <${Dialogo} abierto=${baja} titulo="Registrar baja" destructivo alCerrar=${() => setBaja(false)}
      descripcion="Úsalo cuando el cliente pida que no le escribamos. Queda en el registro de actividad."
      acciones=${[{ etiqueta: 'Cancelar', variante: 'secundario', alPulsar: () => setBaja(false) }, { etiqueta: 'Registrar baja', variante: 'peligro', alPulsar: registrarBaja, cargando: enCurso }]}>
      <${Segmentado} etiqueta="Qué deja de recibir" valor=${nivel} alCambiar=${setNivel}
        opciones=${[{ valor: 'promociones', etiqueta: 'Solo promociones' }, { valor: 'todo', etiqueta: 'Todos los mensajes' }]} />
      <p class="cli-tenue">${nivel === 'todo' ? 'No recibirá nada, salvo avisos de una cita o un reporte que ya estén en curso.' : 'Seguirá recibiendo recordatorios de visitas y cuidados si los autorizó.'}</p>
    </${Dialogo}>
  </${Tarjeta}>`;
}

/** Identidades: celulares y redes con las que escribe. @param {{d: any}} p */
function Identidades({ d }) {
  return html`<${Tarjeta} titulo="Identidades" subtitulo="Números y cuentas con las que el cliente nos escribe.">
    ${d.contactos.length === 0 ? html`<p class="cli-tenue">No tiene contactos registrados.</p>`
      : html`<ul class="cli-identidades">${d.contactos.map((x) => html`<li key=${x.id} class="cli-identidades__item">
          <${Icono} nombre=${x.canal === 'whatsapp' ? 'message-circle' : x.canal === 'telefono' ? 'phone' : x.canal === 'correo' ? 'mail' : 'message-square'} tamano=${20} />
          <div class="cli-identidades__textos">
            <strong>${x.telefono ? formatoTelefono(x.telefono) : x.identificador}</strong>
            <span class="cli-tenue">${NOMBRES_CANAL[x.canal] ?? x.canal}${x.nombreVisible ? ` · aparece como «${x.nombreVisible}»` : ''}</span>
          </div>
          <div class="cli-chips">
            ${x.principal && html`<${Chip} tono="info">Principal</${Chip}>`}
            ${x.verificado ? html`<${Chip} tono="exito" icono="circle-check">Verificado</${Chip}>` : html`<${Chip} tono="neutro">Sin verificar</${Chip}>`}
            ${x.compartido && html`<${Chip} tono="aviso" icono="users">Compartido</${Chip}>`}
            ${x.sinWhatsapp && html`<${Chip} tono="peligro">Sin WhatsApp</${Chip}>`}
          </div>
        </li>`)}</ul>`}
  </${Tarjeta}>`;
}

/** Fichas unidas a esta y casos de revisión. @param {{d: any, id: string}} p */
function Vinculos({ d, id }) {
  const deshacer = async (f) => {
    const ok = await confirmar({ titulo: `¿Separar de nuevo a ${f.nombre}?`, descripcion: 'Vuelve a ser una ficha independiente con sus compras, mensajes y acuarios.', confirmar: 'Separar fichas' });
    if (!ok) return;
    const r = await api.clientes.deshacerFusion({ origenId: f.id, destinoId: id });
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return; }
    notificar({ tono: 'exito', texto: `${f.nombre} volvió a ser una ficha aparte.` });
  };
  return html`<${Tarjeta} titulo="Vínculos" subtitulo="Fichas que se unieron a esta hoja de vida.">
    ${d.fusionadas.length === 0 ? html`<p class="cli-tenue">Ninguna ficha se ha unido a esta.</p>`
      : html`<ul class="cli-identidades">${d.fusionadas.map((f) => html`<li key=${f.id} class="cli-identidades__item">
          <${Icono} nombre="link-2" tamano=${20} />
          <div class="cli-identidades__textos">
            <strong>${f.nombre}</strong>
            <span class="cli-tenue">Unida el ${formatoFecha(f.en, 'corta')}${f.puedeDeshacer ? ` · se puede separar hasta el ${formatoFecha(f.deshacerHasta, 'corta')}` : ''}</span>
          </div>
          ${f.puedeDeshacer && permite('clientes.fusionar') && html`<${Boton} variante="secundario" tamano="sm" icono="rotate-ccw" alPulsar=${() => deshacer(f)}>Separar</${Boton}>`}
        </li>`)}</ul>`}
    ${d.casosAbiertos > 0 && permite('revision.ver') && html`<p class="cli-autorizacion__pie">
      <a class="cli-enlace" href=${hrefDe(`/clientes/revisar?cliente=${id}`)}>${pluralizar(d.casosAbiertos, 'caso abierto', 'casos abiertos')} en Revisión de datos</a>
    </p>`}
  </${Tarjeta}>`;
}
