// @ts-check
/**
 * Nota de relevo en Hoy (PV-19): la del turno anterior destacada (leer, marcar como vista, responder,
 * ver las anteriores) y el panel para dejar la propia con un borrador que propone el asistente.
 */
import { html } from '../../app/html.js';
import { useState } from 'preact/hooks';
import { api } from '../../app/api.js';
import { formatoFecha, formatoHora, formatoRelativo, pluralizar } from '../../nucleo/formato.js';
import { nombreDePila } from '../../nucleo/texto.js';
import { Avatar, Boton, Chip, Campo, Selector, Panel, Icono, Aviso, notificar } from '../../ui/index.js';
import { ESTADOS_PUNTO, NOMBRE_TURNO, permite, ahora, clases } from './comun.js';

/** Enlace al registro de un punto. @param {any} r */
function enlacePunto(r) {
  if (!r) return null;
  if (r.coleccion === 'conversaciones') return `#/conversaciones/${r.id}`;
  if (r.coleccion === 'clientes') return `#/clientes/${r.id}`;
  if (r.coleccion === 'citas') return `#/servicios/agenda?cita=${r.id}`;
  if (r.coleccion === 'reportes') return `#/servicios/reportes/${r.id}`;
  return null;
}

/** @param {{punto: any}} p */
function Punto({ punto }) {
  const e = ESTADOS_PUNTO[punto.estado] ?? ESTADOS_PUNTO.abierto;
  const enlace = enlacePunto(punto.referencia);
  return html`<li class=${clases('hoy-punto', `hoy-punto--${punto.estado}`)}>
    <span class="hoy-punto__marca" aria-hidden="true"><${Icono} nombre=${e.icono} tamano=${16} /></span>
    <span class="hoy-punto__texto">${punto.texto}${enlace && html` <a class="hoy-enlace" href=${enlace}>Abrir</a>`}</span>
    ${punto.estado !== 'abierto' && html`<${Chip} tono=${e.tono}>${e.texto}</${Chip}>`}
  </li>`;
}

/**
 * Nota del turno anterior.
 * @param {{relevo: any, alVista: () => void, alHistorial: () => void}} p
 */
export function NotaRelevo({ relevo, alVista, alHistorial }) {
  const [respondiendo, setRespondiendo] = useState(false);
  const [respuesta, setRespuesta] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [marcando, setMarcando] = useState(false);
  const [abierta, setAbierta] = useState(!relevo.vista);
  const inst = ahora();
  const autor = relevo.autor;
  const pila = nombreDePila(autor?.nombre ?? '');
  const urgentes = relevo.puntos.filter((/** @type {any} */ p) => p.estado === 'urgente').length;
  const plegada = relevo.vista && !abierta;
  const puedeEscribir = permite('relevo.escribir');

  const marcar = async () => {
    setMarcando(true);
    const r = await api.notificaciones.marcarLeidas({ ids: [relevo.notificacionId] });
    setMarcando(false);
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return; }
    setAbierta(false);
    alVista();
  };
  const responder = async () => {
    const texto = respuesta.trim();
    if (texto.length < 3) { notificar({ tono: 'error', texto: 'Escribe la respuesta para el turno anterior.' }); return; }
    setEnviando(true);
    const r = await api.relevo.publicar({ puntos: [{ texto, estado: 'abierto' }], respuestaA: relevo.id });
    setEnviando(false);
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return; }
    setRespuesta('');
    setRespondiendo(false);
    if (!relevo.vista && relevo.notificacionId) await api.notificaciones.marcarLeidas({ ids: [relevo.notificacionId] });
    notificar({ tono: 'exito', texto: `Respuesta enviada a ${pila}.` });
    alVista();
  };

  const titulo = relevo.esMia
    ? `Tu nota para el turno de ${NOMBRE_TURNO[relevo.turno === 'manana' ? 'tarde' : 'manana']}`
    : `Relevo de ${pila}, turno de ${NOMBRE_TURNO[relevo.turno]}`;
  const cuando = `${formatoRelativo(relevo.creadoEn, inst)}, ${formatoHora(relevo.creadoEn)}`;

  if (plegada) {
    return html`<section class="hoy-relevo hoy-relevo--plegada" aria-label="Nota de relevo">
      <${Avatar} nombre=${autor?.nombre ?? ''} tamano=${32} />
      <p class="hoy-relevo__linea"><strong>${titulo}</strong> <span class="hoy-tenue">${cuando} · ${pluralizar(relevo.puntos.length, 'punto', 'puntos')}${relevo.respuestas.length ? ` · ${pluralizar(relevo.respuestas.length, 'respuesta', 'respuestas')}` : ''}</span></p>
      <${Boton} variante="discreto" tamano="sm" iconoFinal="chevron-down" alPulsar=${() => setAbierta(true)}>Ver nota</${Boton}>
    </section>`;
  }

  return html`<section class=${clases('hoy-relevo', !relevo.vista && 'hoy-relevo--nueva', urgentes && !relevo.vista && 'hoy-relevo--urgente')} aria-labelledby="hoy-relevo-titulo">
    <header class="hoy-relevo__cabecera">
      <${Avatar} nombre=${autor?.nombre ?? ''} tamano=${40} />
      <div class="hoy-relevo__titulos">
        <h2 class="hoy-relevo__titulo" id="hoy-relevo-titulo">${titulo}</h2>
        <p class="hoy-tenue">${cuando}${!relevo.vista ? ' · sin leer' : ''}${urgentes ? ` · ${urgentes === 1 ? 'un punto urgente' : `${urgentes} puntos urgentes`}` : ''}</p>
      </div>
      ${relevo.vista && html`<${Boton} variante="discreto" tamano="sm" icono="chevron-up" soloIcono etiqueta="Plegar la nota" alPulsar=${() => setAbierta(false)} />`}
    </header>
    <ul class="hoy-relevo__puntos">${relevo.puntos.map((/** @type {any} */ p, /** @type {number} */ i) => html`<${Punto} key=${i} punto=${p} />`)}</ul>
    ${relevo.respuestas.length > 0 && html`<ul class="hoy-relevo__respuestas" aria-label="Respuestas">
      ${relevo.respuestas.map((/** @type {any} */ r) => html`<li key=${r.id}><${Icono} nombre="reply" tamano=${16} /><span><strong>${nombreDePila(r.autor?.nombre ?? '')}</strong> ${r.texto} <span class="hoy-tenue">${formatoRelativo(r.creadoEn, inst)}</span></span></li>`)}
    </ul>`}
    ${respondiendo && html`<div class="hoy-relevo__responder">
      <${Campo} etiqueta=${`Respuesta para ${pila}`} tipo="area" filas=${2} valor=${respuesta} alCambiar=${setRespuesta} marcador="Ya quedó resuelto lo de…" />
      <div class="hoy-fila-botones">
        <${Boton} variante="principal" tamano="sm" icono="send" cargando=${enviando} alPulsar=${responder}>Enviar respuesta</${Boton}>
        <${Boton} variante="discreto" tamano="sm" alPulsar=${() => setRespondiendo(false)}>Cancelar</${Boton}>
      </div>
    </div>`}
    <footer class="hoy-relevo__pie">
      ${!relevo.vista && relevo.notificacionId && html`<${Boton} variante="principal" tamano="sm" icono="check" cargando=${marcando} alPulsar=${marcar}>Marcar como vista</${Boton}>`}
      ${!relevo.esMia && puedeEscribir && !respondiendo && html`<${Boton} tamano="sm" icono="reply" alPulsar=${() => setRespondiendo(true)}>Responder</${Boton}>`}
      ${relevo.historial.length > 0 && html`<${Boton} variante="discreto" tamano="sm" icono="history" alPulsar=${alHistorial}>Notas anteriores</${Boton}>`}
    </footer>
  </section>`;
}

/** Historial de notas. @param {{abierto: boolean, alCerrar: () => void, relevo: any}} p */
export function PanelHistorial({ abierto, alCerrar, relevo }) {
  return html`<${Panel} abierto=${abierto} titulo="Notas de relevo anteriores" alCerrar=${alCerrar}>
    <ol class="hoy-historial">
      ${(relevo?.historial ?? []).map((/** @type {any} */ n) => html`<li key=${n.id} class="hoy-historial__nota">
        <p class="hoy-historial__quien"><${Avatar} nombre=${n.autor?.nombre ?? ''} tamano=${24} />
          <strong>${n.autor?.nombre}</strong><span class="hoy-tenue">turno de ${NOMBRE_TURNO[n.turno]}, ${formatoFecha(n.creadoEn, 'dia')} ${formatoHora(n.creadoEn)}</span></p>
        <ul class="hoy-relevo__puntos">${n.puntos.map((/** @type {any} */ p, /** @type {number} */ i) => html`<${Punto} key=${i} punto=${p} />`)}</ul>
        ${n.respuestas > 0 && html`<p class="hoy-tenue">${pluralizar(n.respuestas, 'respuesta', 'respuestas')}</p>`}
      </li>`)}
    </ol>
    ${!(relevo?.historial ?? []).length && html`<p class="hoy-tenue">Todavía no hay notas anteriores.</p>`}
  </${Panel}>`;
}

const OPCIONES_ESTADO = [
  { valor: 'abierto', etiqueta: 'Abierto' },
  { valor: 'esperando-cliente', etiqueta: 'Esperando al cliente' },
  { valor: 'urgente', etiqueta: 'Urgente' },
];

/**
 * Panel para dejar la nota de relevo al terminar el turno.
 * @param {{abierto: boolean, alCerrar: () => void, borrador: any[], turno: any, alPublicada: () => void}} p
 */
export function PanelEscribirRelevo({ abierto, alCerrar, borrador = [], turno, alPublicada }) {
  const [puntos, setPuntos] = useState(/** @type {any[]} */ ([{ texto: '', estado: 'abierto', referencia: null }]));
  const [sugerido, setSugerido] = useState(false);
  const [publicando, setPublicando] = useState(false);
  const siguiente = NOMBRE_TURNO[turno?.siguiente ?? 'tarde'];

  const proponer = () => {
    const base = borrador.map((p) => ({ ...p, sugerido: true }));
    const propios = puntos.filter((p) => p.texto.trim() && !p.sugerido);
    setPuntos([...propios, ...base].slice(0, 8));
    setSugerido(true);
  };
  const cambiar = (/** @type {number} */ i, /** @type {any} */ parche) => setPuntos(puntos.map((p, k) => (k === i ? { ...p, ...parche, sugerido: false } : p)));
  const quitar = (/** @type {number} */ i) => setPuntos(puntos.length > 1 ? puntos.filter((_, k) => k !== i) : [{ texto: '', estado: 'abierto', referencia: null }]);
  const publicar = async () => {
    const validos = puntos.filter((p) => p.texto.trim());
    if (!validos.length) { notificar({ tono: 'error', texto: 'Escribe al menos un punto para el turno de ' + siguiente + '.' }); return; }
    setPublicando(true);
    const r = await api.relevo.publicar({ puntos: validos.map(({ texto, estado, referencia }) => ({ texto, estado, referencia })) });
    setPublicando(false);
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return; }
    notificar({ tono: 'exito', texto: `Nota de relevo publicada. El turno de ${siguiente} la verá al entrar.` });
    setPuntos([{ texto: '', estado: 'abierto', referencia: null }]);
    setSugerido(false);
    alPublicada();
    alCerrar();
  };

  return html`<${Panel} abierto=${abierto} titulo="Dejar nota de relevo" subtitulo=${`Para el turno de ${siguiente}`} alCerrar=${alCerrar} ancho=${520}
    pie=${html`<div class="hoy-fila-botones hoy-fila-botones--fin">
      <${Boton} variante="discreto" alPulsar=${alCerrar}>Cancelar</${Boton}>
      <${Boton} variante="principal" icono="send" cargando=${publicando} alPulsar=${publicar}>Publicar nota</${Boton}>
    </div>`}>
    <div class="hoy-escribir">
      <div class="hoy-asistente">
        <span class="hoy-asistente__icono"><${Icono} nombre="sparkles" tamano=${20} /></span>
        <div>
          <p class="hoy-asistente__titulo">Asistente</p>
          <p class="hoy-tenue">${borrador.length
            ? `Propone ${pluralizar(borrador.length, 'punto', 'puntos')} con lo que queda abierto: conversaciones sin responder, tareas sin cerrar y visitas de mañana. Revísalos antes de publicar.`
            : 'No encontró conversaciones abiertas, tareas pendientes ni visitas sin confirmar para mañana.'}</p>
          ${borrador.length > 0 && html`<${Boton} tamano="sm" icono="wand-sparkles" alPulsar=${proponer} deshabilitado=${sugerido}>${sugerido ? 'Borrador aplicado' : 'Proponer borrador'}</${Boton}>`}
        </div>
      </div>
      <ol class="hoy-escribir__puntos">
        ${puntos.map((p, i) => html`<li key=${i} class=${clases('hoy-escribir__punto', p.sugerido && 'es-sugerido')}>
          <${Campo} etiqueta=${`Punto ${i + 1}${p.sugerido ? ' (sugerido)' : ''}`} tipo="area" filas=${2} valor=${p.texto} alCambiar=${(/** @type {string} */ v) => cambiar(i, { texto: v })}
            marcador="Qué quedó pendiente y qué debe hacer el siguiente turno" />
          <div class="hoy-escribir__controles">
            <${Selector} etiqueta=${`Estado del punto ${i + 1}`} etiquetaOculta opciones=${OPCIONES_ESTADO} valor=${p.estado} alCambiar=${(/** @type {string} */ v) => cambiar(i, { estado: v })} />
            <${Boton} variante="discreto" tamano="sm" icono="trash-2" soloIcono etiqueta=${`Quitar el punto ${i + 1}`} alPulsar=${() => quitar(i)} />
          </div>
        </li>`)}
      </ol>
      ${puntos.length < 8 && html`<${Boton} variante="discreto" icono="plus" alPulsar=${() => setPuntos([...puntos, { texto: '', estado: 'abierto', referencia: null }])}>Agregar punto</${Boton}>`}
      <${Aviso} tono="info">La verán al entrar las personas de atención y coordinación; cada una puede marcarla como vista o responderte.</${Aviso}>
    </div>
  </${Panel}>`;
}
