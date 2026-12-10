// @ts-check
/**
 * `#/seguimientos/:id` (PV-12): el recorrido de un seguimiento como lista vertical de pasos con sus
 * cifras reales, el embudo por mensaje, las personas en curso con su paso y su próxima fecha, las
 * versiones publicadas y la actividad reciente. Desde aquí se pausa, se edita, se duplica y se
 * inscribe a alguien a mano; y a cada persona se la pausa, reanuda, adelanta o saca con motivo.
 */
import { html } from '../../app/html.js';
import { useState } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { navegar } from '../../app/enrutador.js';
import { usarEstilos } from '../../app/estilos.js';
import { formatoNumero, formatoFecha, formatoPorcentaje, pluralizar } from '../../nucleo/formato.js';
import {
  Boton, Icono, Indicador, Interruptor, Tabla, Pestanas, Dialogo, Campo, Aviso, Vacio, ErrorCarga, Esqueleto, Menu,
  Tarjeta, GraficoEmbudo, Burbuja, notificar, claseSi,
} from '../../ui/index.js';
import {
  Cabecera, ChipSeguimiento, ChipInscripcion, TIPOS_PASO, PAUSA, describirPaso, cuandoCorto, BuscarCliente, permite,
} from './comun.js';
import { ActividadSeguimientos } from './actividad.js';

export default function DetalleSeguimiento({ params = {}, consulta = {} }) {
  usarEstilos(import.meta.url, './seguimientos.css');
  const q = usarConsulta('seguimientos.obtener', { id: params.id });
  const d = q.datos.value;
  const volver = { href: '#/seguimientos', texto: 'Seguimientos' };
  if (q.estado.value === 'error' && !d) {
    const noExiste = q.error.value?.codigo === 'NO_ENCONTRADO';
    return html`<div class="seg-pagina"><${Cabecera} titulo="Seguimiento" volver=${volver} />
      ${noExiste
        ? html`<${Vacio} ilustracion="pez-roca" titulo="Ese seguimiento no existe" texto="Puede que lo hayan borrado o que el enlace esté incompleto." accion=${{ etiqueta: 'Ver los seguimientos', href: '#/seguimientos' }} />`
        : html`<${ErrorCarga} mensaje=${q.error.value?.mensaje} alReintentar=${() => q.recargar()} />`}
    </div>`;
  }
  if (!d) {
    return html`<div class="seg-pagina"><${Cabecera} titulo="Seguimiento" volver=${volver} />
      <${Esqueleto} forma="indicadores" /><div class="seg-detalle"><${Esqueleto} forma="lista" filas=${6} /><${Esqueleto} forma="grafico" /></div></div>`;
  }
  return html`<${Detalle} d=${d} consulta=${consulta} volver=${volver} />`;
}

/** @param {{d: any, consulta: any, volver: any}} p */
function Detalle({ d, consulta, volver }) {
  const s = d.seguimiento;
  const r = d.resumen;
  const puedeEditar = permite('seguimientos.editar');
  const puedeIntervenir = permite('seguimientos.intervenir');
  const [inscribir, setInscribir] = useState(false);
  const [cambiando, setCambiando] = useState(false);
  const plantillas = Object.fromEntries(d.plantillas.filter(Boolean).map((p) => [p.id, p]));
  // Embudo del recorrido principal: los mensajes que no dependen de una condición (los que van tras
  // una condición los recibe solo una parte, y romperían la lectura de etapa a etapa).
  const embudo = d.pasos.filter((p, i) => p.tipo === 'enviar' && !d.pasos.slice(0, i).some((x) => x.tipo === 'condicion'))
    .map((p) => ({ etiqueta: p.titulo, valor: p.alcanzados }));

  const alternar = async (activo) => {
    setCambiando(true);
    const res = await api.seguimientos.cambiarEstado({ id: s.id, estado: activo ? 'activo' : 'pausado' });
    setCambiando(false);
    if (!res.ok) { notificar({ tono: 'error', texto: res.error.mensaje }); return; }
    notificar({ tono: 'exito', texto: activo ? 'Seguimiento activo: los pasos pendientes vuelven a correr.' : 'Seguimiento en pausa: nadie recibe sus mensajes hasta reanudarlo.' });
  };
  const duplicar = async () => {
    const res = await api.seguimientos.crear({ desde: 'duplicar', base: s.id });
    if (!res.ok) { notificar({ tono: 'error', texto: res.error.mensaje }); return; }
    notificar({ tono: 'exito', texto: `Borrador «${res.datos.nombre}» creado.` });
    navegar(`/seguimientos/${res.datos.id}/editar`);
  };

  const acciones = html`
    ${puedeEditar && s.estado !== 'borrador' && html`<${Interruptor} etiqueta=${s.estado === 'activo' ? 'Activo' : 'En pausa'} activo=${s.estado === 'activo'} deshabilitado=${cambiando} alCambiar=${alternar} />`}
    ${puedeIntervenir && s.estado !== 'borrador' && html`<${Boton} variante="secundario" icono="user-plus" alPulsar=${() => setInscribir(true)}>Inscribir a alguien</${Boton}>`}
    ${puedeEditar && html`<${Boton} variante="principal" icono="pencil" href=${`#/seguimientos/${s.id}/editar`}>${s.tieneCambios ? 'Seguir editando' : 'Editar recorrido'}</${Boton}>`}
    ${puedeEditar && html`<${Menu} etiqueta="Más acciones" disparador=${html`<${Boton} variante="discreto" icono="ellipsis" soloIcono=${true} etiqueta="Más acciones" />`}
      elementos=${[
        { etiqueta: 'Duplicar', icono: 'copy', alPulsar: duplicar },
        { etiqueta: 'Ver toda la actividad', icono: 'activity', alPulsar: () => navegar(`/seguimientos/${s.id}/actividad`) },
      ]} />`}`;

  return html`<div class="seg-pagina">
    <${Cabecera} titulo=${s.nombre} volver=${volver} descripcion=${s.descripcion}
      extra=${html`<${ChipSeguimiento} estado=${s.estado} />${s.versionPublicada > 0 && html`<span class="seg-version">Versión ${s.versionPublicada}</span>`}`}
      acciones=${acciones} />
    <p class="seg-disparador"><${Icono} nombre="zap" tamano=${16} /><span><strong>Empieza con:</strong> ${s.disparadorTexto}</span></p>
    ${s.tieneCambios && html`<${Aviso} tono="aviso" titulo=${s.estado === 'borrador' ? 'Este seguimiento todavía no se ha publicado' : 'Hay cambios sin publicar'}
      accion=${puedeEditar ? { etiqueta: 'Revisar y publicar', href: `#/seguimientos/${s.id}/editar` } : undefined}>
      ${s.estado === 'borrador' ? 'No escribe a nadie hasta que lo publiques.' : 'Lo que ves abajo es la versión publicada; los cambios se aplican solo a quien entre después de publicar.'}
    </${Aviso}>`}
    ${s.estado === 'pausado' && html`<${Aviso} tono="info" titulo="En pausa">Las personas inscritas conservan su lugar; ningún paso corre hasta reanudarlo.</${Aviso}>`}

    <section class="seg-indicadores" aria-label="Cifras del seguimiento">
      <${Indicador} etiqueta="En curso" valor=${r.inscritosActivos} formato="numero" />
      <${Indicador} etiqueta="Mensajes enviados" valor=${r.enviados} formato="numero" serie=${r.serie} />
      <${Indicador} etiqueta="Respondidos" valor=${r.tasaRespuesta} formato="porcentaje" sinDatos="Sin envíos todavía" />
      <${Indicador} etiqueta="Recompras asociadas" valor=${r.recompras} formato="numero" />
    </section>

    <div class="seg-detalle">
      <section class="seg-detalle__recorrido" aria-labelledby="seg-recorrido-titulo">
        <h2 id="seg-recorrido-titulo" class="seg-seccion__titulo">Recorrido</h2>
        <${Recorrido} pasos=${d.pasos} plantillas=${plantillas} total=${r.totalInscritos} />
      </section>
      <aside class="seg-detalle__lateral">
        ${embudo.length > 0 && html`<${GraficoEmbudo} titulo="Embudo del recorrido" descripcion="Personas que llegaron a cada mensaje principal, desde que existe el seguimiento" pasos=${embudo} />`}
        <${Tarjeta} titulo="Versiones" subtitulo="Cada persona termina el recorrido con el que empezó" clase="seg-versiones">
          ${d.versiones.length ? html`<ol class="seg-versiones__lista">${d.versiones.map((v) => html`<li key=${v.version} class=${claseSi('seg-versiones__elemento', v.version === s.versionPublicada && 'es-actual')}>
            <span><strong>Versión ${v.version}</strong>${v.version === s.versionPublicada ? html`<span class="seg-tenue"> · vigente</span>` : ''}</span>
            <span class="seg-tenue">${formatoFecha(v.publicadaEn, 'corta')} · ${pluralizar(v.pasos, 'paso', 'pasos')} · ${pluralizar(v.enCurso, 'persona en curso', 'personas en curso')}</span>
          </li>`)}</ol>` : html`<p class="seg-tenue">Sin versiones publicadas.</p>`}
        </${Tarjeta}>
      </aside>
    </div>

    <${Personas} seguimiento=${s} consulta=${consulta} puedeIntervenir=${puedeIntervenir} />

    <section class="seg-seccion" aria-labelledby="seg-reciente-titulo">
      <div class="seg-seccion__cabecera">
        <h2 id="seg-reciente-titulo" class="seg-seccion__titulo">Actividad reciente</h2>
        <${Boton} tamano="sm" variante="discreto" iconoFinal="chevron-right" href=${`#/seguimientos/${s.id}/actividad`}>Ver toda</${Boton}>
      </div>
      <${ActividadSeguimientos} seguimientoId=${s.id} compacta=${true} ruta=${`/seguimientos/${s.id}/actividad`} />
    </section>

    ${inscribir && html`<${DialogoInscribir} seguimiento=${s} alCerrar=${() => setInscribir(false)} />`}
  </div>`;
}

/** Lista vertical del recorrido con las cifras de cada paso. @param {{pasos: any[], plantillas: any, total: number}} p */
function Recorrido({ pasos, plantillas, total }) {
  const [abierto, setAbierto] = useState(/** @type {string|null} */ (null));
  return html`<ol class="seg-recorrido">
    ${pasos.map((p) => {
      const tipo = TIPOS_PASO[p.tipo] ?? { nombre: p.tipo, icono: 'circle' };
      const verMensaje = abierto === p.id;
      return html`<li key=${p.id} class=${`seg-paso seg-paso--${p.tipo}`}>
        <span class="seg-paso__marca" aria-hidden="true"><${Icono} nombre=${tipo.icono} tamano=${16} /></span>
        <div class="seg-paso__cuerpo">
          <div class="seg-paso__fila">
            <span class="seg-paso__titulo"><span class="seg-tenue seg-paso__numero">${p.indice + 1}.</span> ${p.titulo}</span>
            ${p.clientes > 0 && html`<span class="seg-paso__aqui">${pluralizar(p.clientes, 'persona aquí', 'personas aquí')}</span>`}
          </div>
          <p class="seg-paso__detalle">${tipo.nombre} · ${describirPaso(p, plantillas)}</p>
          ${p.tipo === 'enviar' && html`<p class="seg-paso__cifras">
            <span>${formatoNumero(p.enviados)} enviados</span>
            <span>${formatoNumero(p.respondidos)} respondidos${p.enviados ? ` (${formatoPorcentaje(p.respondidos / p.enviados)})` : ''}</span>
            ${p.omitidos > 0 && html`<span class="seg-paso__frenados">${formatoNumero(p.omitidos)} frenados</span>`}
            ${p.retenidos > 0 && html`<span>${formatoNumero(p.retenidos)} esperando hora</span>`}
          </p>`}
          ${p.tipo === 'tarea' && p.tareas > 0 && html`<p class="seg-paso__cifras"><span>${pluralizar(p.tareas, 'tarea creada', 'tareas creadas')}</span></p>`}
          ${p.tipo === 'bono' && p.bonos > 0 && html`<p class="seg-paso__cifras"><span>${pluralizar(p.bonos, 'bono emitido', 'bonos emitidos')}</span></p>`}
          ${p.tipo === 'condicion' && p.alcanzados > 0 && html`<p class="seg-paso__cifras"><span>${formatoNumero(p.alcanzados)} de ${formatoNumero(total)} evaluados</span></p>`}
          ${p.tipo === 'enviar' && p.plantilla && html`<button type="button" class="seg-enlace-boton" aria-expanded=${verMensaje ? 'true' : 'false'} onClick=${() => setAbierto(verMensaje ? null : p.id)}>
            <${Icono} nombre=${verMensaje ? 'chevron-up' : 'message-square'} tamano=${16} />${verMensaje ? 'Ocultar mensaje' : 'Ver mensaje'}
          </button>`}
          ${verMensaje && html`<div class="seg-paso__mensaje"><${Burbuja} vista="cliente" mensaje=${{ direccion: 'saliente', tipo: 'plantilla', canal: 'whatsapp', cuerpo: p.plantilla.cuerpo, botones: p.plantilla.botones }} /></div>`}
        </div>
      </li>`;
    })}
  </ol>`;
}

const PESTANAS_PERSONAS = [
  { id: 'activa', etiqueta: 'En curso' }, { id: 'pausada', etiqueta: 'En pausa' }, { id: 'terminadas', etiqueta: 'Terminaron' },
];

/** Personas inscritas, con su paso y próxima fecha, y las acciones sobre cada una. */
function Personas({ seguimiento: s, consulta, puedeIntervenir }) {
  const [pestana, setPestana] = useState('activa');
  const [pagina, setPagina] = useState(1);
  const [texto, setTexto] = useState('');
  const [sacar, setSacar] = useState(/** @type {any} */ (null));
  const enfocada = consulta?.inscripcion || null;
  const q = usarConsulta('seguimientos.inscripciones', { filtro: { seguimientoId: s.id, ...(enfocada ? { id: enfocada } : { estado: pestana }), ...(texto.trim().length >= 2 ? { texto: texto.trim() } : {}) }, pagina, porPagina: 10 });
  const datos = q.datos.value;
  const primera = datos?.elementos?.[0];
  const vista = enfocada ? (primera && !['activa', 'pausada'].includes(primera.estado) ? 'terminadas' : 'activa') : pestana;

  const intervenir = async (ins, accion, motivo) => {
    const res = await api.seguimientos.intervenir({ inscripcionId: ins.id, accion, motivo });
    if (!res.ok) { notificar({ tono: 'error', texto: res.error.mensaje }); return false; }
    const nombre = ins.cliente?.nombre ?? 'El cliente';
    const textos = {
      pausar: `${nombre} quedó en pausa en este seguimiento.`, reanudar: `${nombre} sigue en el seguimiento.`,
      'saltar-paso': `${nombre} pasó al siguiente paso.`, terminar: `${nombre} salió del seguimiento.`,
    };
    notificar({ tono: 'exito', texto: textos[accion] });
    return true;
  };

  const columnas = [
    {
      clave: 'cliente', titulo: 'Cliente', principal: true,
      render: (i) => html`<span class="seg-celda-cliente"><a href=${`#/clientes/${i.cliente?.id}`}>${i.cliente?.nombre}</a>
        <span class="seg-tenue">Desde ${formatoFecha(i.iniciadaEn, 'corta')}${i.seguimientoVersion !== i.versionActual ? ` · versión ${i.seguimientoVersion}` : ''}${i.manual ? ' · inscrito a mano' : ''}</span></span>`,
    },
    { clave: 'estado', titulo: 'Estado', render: (i) => html`<${ChipInscripcion} estado=${i.estado} />` },
    {
      clave: 'paso', titulo: 'Paso actual',
      render: (i) => i.estado === 'pausada'
        ? html`<span class="seg-celda-cliente"><span>${i.pasoActualTitulo ?? '—'}</span><span class="seg-tenue">${PAUSA[i.pausadaPor] ?? i.pausaMotivo ?? 'En pausa'}</span></span>`
        : vista === 'terminadas'
          ? html`<span class="seg-tenue">${i.salidaMotivo ?? 'Terminó el recorrido'}</span>`
          : html`<span>${i.pasoActualTitulo ?? '—'} <span class="seg-tenue">· ${Math.min((i.pasoActual ?? 0) + 1, i.totalPasos)} de ${i.totalPasos}</span></span>`,
    },
    {
      clave: 'proximo', titulo: vista === 'terminadas' ? 'Terminó' : 'Próximo paso', ocultarEnMovil: false,
      render: (i) => vista === 'terminadas'
        ? html`<span>${formatoFecha(i.terminadaEn ?? i.actualizadoEn, 'corta')}</span>`
        : i.proximoPaso ? html`<span class="seg-celda-cliente"><span>${i.proximoPaso.titulo}</span><span class="seg-tenue">${i.estado === 'pausada' ? 'Cuando se reanude' : cuandoCorto(i.proximoPaso.instante)}</span></span>` : html`<span class="seg-tenue">—</span>`,
    },
    ...(puedeIntervenir && vista !== 'terminadas' ? [{
      clave: 'acciones', titulo: 'Acciones', alinear: /** @type {'der'} */ ('der'),
      render: (i) => html`<${Menu} etiqueta=${`Acciones para ${i.cliente?.nombre}`}
        disparador=${html`<${Boton} variante="discreto" tamano="sm" icono="ellipsis" soloIcono=${true} etiqueta=${`Acciones para ${i.cliente?.nombre}`} />`}
        elementos=${[
          i.estado === 'activa'
            ? { etiqueta: 'Pausar a esta persona', icono: 'circle-pause', alPulsar: () => intervenir(i, 'pausar') }
            : { etiqueta: 'Reanudar', icono: 'circle-play', alPulsar: () => intervenir(i, 'reanudar') },
          { etiqueta: 'Pasar al siguiente paso', icono: 'skip-forward', alPulsar: () => intervenir(i, 'saltar-paso'), deshabilitado: i.estado !== 'activa' },
          { etiqueta: 'Sacar del seguimiento', icono: 'log-out', peligro: true, alPulsar: () => setSacar(i) },
        ]} />`,
    }] : []),
  ];

  const conteos = datos?.conteos;
  return html`<section class="seg-seccion" aria-labelledby="seg-personas-titulo">
    <div class="seg-seccion__cabecera">
      <h2 id="seg-personas-titulo" class="seg-seccion__titulo">Personas</h2>
      <div class="seg-seccion__buscar"><${Campo} etiqueta="Buscar persona" etiquetaOculta=${true} tipo="buscar" valor=${texto} alCambiar=${(v) => { setTexto(v); setPagina(1); }} marcador="Buscar por nombre" /></div>
    </div>
    ${enfocada
      ? html`<p class="seg-tenue">Mostrando solo la inscripción que abriste. <a href=${`#/seguimientos/${s.id}`}>Ver todas las personas</a></p>`
      : html`<${Pestanas} etiqueta="Estado de las personas" activa=${pestana} alCambiar=${(id) => { setPestana(id); setPagina(1); }}
      pestanas=${PESTANAS_PERSONAS.map((p) => ({ ...p, contador: conteos ? (p.id === 'terminadas' ? conteos.terminadas : conteos[p.id]) : undefined }))} />`}
    ${q.estado.value === 'error' && !datos
      ? html`<${ErrorCarga} mensaje=${q.error.value?.mensaje} alReintentar=${() => q.recargar()} />`
      : !datos ? html`<${Esqueleto} forma="tabla" filas=${5} />`
        : html`<${Tabla} etiqueta="Personas en el seguimiento" columnas=${columnas} filas=${datos.elementos} claveFila=${(i) => i.id}
          vacio=${html`<${Vacio} compacto=${true} ilustracion="pecera" titulo=${vista === 'activa' ? 'Nadie en curso' : vista === 'pausada' ? 'Nadie en pausa' : 'Nadie ha terminado todavía'}
            texto=${vista === 'activa' ? 'Las personas entran solas cuando ocurre el disparador, o puedes inscribir a alguien a mano.' : undefined} />`}
          pagina=${datos.total > datos.porPagina ? { pagina: datos.pagina, porPagina: datos.porPagina, total: datos.total, alCambiar: setPagina } : undefined} />`}
    ${sacar && html`<${DialogoSacar} inscripcion=${sacar} alCerrar=${() => setSacar(null)} alConfirmar=${(motivo) => intervenir(sacar, 'terminar', motivo)} />`}
  </section>`;
}

/** Sacar a una persona con motivo. */
function DialogoSacar({ inscripcion, alCerrar, alConfirmar }) {
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState(/** @type {string|null} */ (null));
  const [enCurso, setEnCurso] = useState(false);
  const confirmar = async () => {
    if (motivo.trim().length < 3) { setError('Escribe por qué sale; queda en su hoja de vida.'); return; }
    setEnCurso(true);
    const ok = await alConfirmar(motivo.trim());
    setEnCurso(false);
    if (ok) alCerrar();
  };
  return html`<${Dialogo} abierto=${true} destructivo=${true} titulo=${`Sacar a ${inscripcion.cliente?.nombre} del seguimiento`}
    descripcion="No recibirá más mensajes de este recorrido. Puedes volver a inscribirla después."
    alCerrar=${alCerrar}
    acciones=${[{ etiqueta: 'Cancelar', variante: 'discreto', alPulsar: alCerrar }, { etiqueta: 'Sacar del seguimiento', variante: 'peligro', cargando: enCurso, alPulsar: confirmar }]}>
    <${Campo} etiqueta="Motivo" tipo="area" filas=${3} requerido=${true} valor=${motivo} alCambiar=${(v) => { setMotivo(v); setError(null); }}
      marcador="Ej.: pidió no recibir más mensajes de mantenimiento" error=${error} />
  </${Dialogo}>`;
}

/** Inscribir a mano. */
function DialogoInscribir({ seguimiento: s, alCerrar }) {
  const [cliente, setCliente] = useState(/** @type {any} */ (null));
  const [error, setError] = useState(/** @type {string|null} */ (null));
  const [enCurso, setEnCurso] = useState(false);
  const confirmar = async () => {
    if (!cliente) { setError('Elige a quién inscribir.'); return; }
    setEnCurso(true);
    const res = await api.seguimientos.inscribir({ seguimientoId: s.id, clienteId: cliente.id });
    setEnCurso(false);
    if (!res.ok) { setError(res.error.mensaje); return; }
    notificar({ tono: 'exito', texto: `${cliente.nombre} entró a «${s.nombre}».` });
    alCerrar();
  };
  return html`<${Dialogo} abierto=${true} titulo=${`Inscribir en «${s.nombre}»`}
    descripcion="Empieza desde el primer paso con la versión vigente. Se respetan sus autorizaciones, el horario y el tope de mensajes."
    alCerrar=${alCerrar}
    acciones=${[{ etiqueta: 'Cancelar', variante: 'discreto', alPulsar: alCerrar }, { etiqueta: 'Inscribir', variante: 'principal', cargando: enCurso, alPulsar: confirmar }]}>
    <div class="seg-dialogo">
      <${BuscarCliente} valor=${cliente} alCambiar=${(c) => { setCliente(c); setError(null); }} />
      ${error && html`<${Aviso} tono="peligro">${error}</${Aviso}>`}
    </div>
  </${Dialogo}>`;
}
