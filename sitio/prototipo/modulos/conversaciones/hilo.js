// @ts-check
/**
 * Hilo de una conversación (PV-11): cabecera con acciones (tomar, asignar, resolver), mensajes con su
 * canal y estado de entrega, ayuda del asistente (resumen y respuesta sugerida) y redactor.
 *
 * El redactor nunca decide por su cuenta: la decisión del canal llega del servidor (`decisiones`) y,
 * si una regla bloquea, se muestra el motivo y el siguiente momento permitido.
 */
import { html } from '../../app/html.js';
import { useState, useEffect, useRef } from 'preact/hooks';
import { usarConsulta, api } from '../../app/api.js';
import { formatoPesos, formatoFecha } from '../../nucleo/formato.js';
import { rellenarVariables } from '../../nucleo/texto.js';
import { diaCivil } from '../../nucleo/tiempo.js';
import {
  Boton, Campo, Selector, Segmentado, Chip, Icono, Menu, Aviso, Vacio, Esqueleto, ErrorCarga, Burbuja, Panel, notificar, claseSi, usarMedia, usarMovil,
} from '../../ui/index.js';
import { CANALES, INTENCIONES, ESTADOS, ventanaDe, momento, puedo, yo, ahora } from './comun.js';
import { Contexto } from './contexto.js';

const LIMITE = 40;
const CATEGORIAS = { marketing: 'publicidad', utilidad: 'utilidad', servicio: 'servicio' };

/** Notifica el resultado de un comando y devuelve si salió bien. @param {any} r @param {string} [exito] */
function avisar(r, exito) {
  if (!r.ok) { notificar({ tono: 'error', texto: r.error?.mensaje ?? 'No se pudo completar la acción.' }); return false; }
  if (exito) notificar({ tono: 'exito', texto: exito });
  return true;
}

/** Nota bajo un mensaje que no salió todavía o que se canceló. @param {{m: any, alCambiar: () => void}} p */
function EstadoSalida({ m, alCambiar }) {
  const responder = puedo('conversaciones.responder');
  if (m.direccion !== 'saliente') return null;
  if (m.estado === 'programado') {
    return html`<p class="conv-salida"><${Icono} nombre="calendar-clock" tamano=${16} />Sale ${momento(m.programadoPara)}.${m.motivoRetencion ? ` ${m.motivoRetencion}` : ''}
      ${responder && html`<button type="button" class="conv-salida__accion" onClick=${async () => { if (avisar(await api.mensajes.cancelar({ mensajeId: m.id }), 'Envío cancelado.')) alCambiar(); }}>Cancelar envío</button>`}</p>`;
  }
  if (m.estado === 'retenido') return html`<p class="conv-salida"><${Icono} nombre="clock" tamano=${16} />Retenido: ${m.motivoRetencion ?? 'espera a que la plantilla quede aprobada.'}</p>`;
  if (m.estado === 'en-cola') return html`<p class="conv-salida"><${Icono} nombre="clock" tamano=${16} />En cola: ATIA Chat lo enviará cuando se recupere la conexión.</p>`;
  if (m.estado === 'cancelado') return html`<p class="conv-salida es-cancelado"><${Icono} nombre="ban" tamano=${16} />No se envió: ${m.motivoRetencion ?? 'cancelado.'}</p>`;
  if (m.estado === 'envio-asistido') {
    return html`<p class="conv-salida"><${Icono} nombre="hand" tamano=${16} />Listo para enviarlo desde el WhatsApp de la tienda.
      ${responder && html`<button type="button" class="conv-salida__accion" onClick=${async () => { if (avisar(await api.mensajes.marcarEnviadoAsistido({ mensajeId: m.id }), 'Marcado como enviado.')) alCambiar(); }}>Ya lo envié</button>`}</p>`;
  }
  return null;
}

/** Mensajes con separadores por día. @param {{consulta: any, limite: number, verMas: () => void}} p */
function Mensajes({ consulta, limite, verMas }) {
  const caja = useRef(/** @type {HTMLDivElement|null} */ (null));
  const lista = consulta.datos.value;
  const ultimo = lista?.[lista.length - 1]?.id;
  useEffect(() => {
    const el = caja.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [ultimo]);
  if (consulta.estado.value === 'error') return html`<div class="conv-mensajes"><${ErrorCarga} mensaje=${consulta.error.value?.mensaje} alReintentar=${() => consulta.recargar()} /></div>`;
  if (!lista) return html`<div class="conv-mensajes" aria-busy="true"><${Esqueleto} forma="lista" filas=${5} /></div>`;
  if (!lista.length) return html`<div class="conv-mensajes"><${Vacio} compacto ilustracion="burbujas" titulo="Todavía no hay mensajes" texto="Escribe el primero desde el redactor." /></div>`;
  let dia = '';
  const reintentar = async (/** @type {any} */ m) => { if (avisar(await api.mensajes.reintentar({ mensajeId: m.id }), 'Mensaje enviado de nuevo.')) consulta.recargar(); };
  return html`<div class="conv-mensajes" ref=${caja} role="log" aria-label="Mensajes" tabindex="0">
    ${lista[0]?.hayAnteriores && html`<div class="conv-mensajes__mas"><${Boton} variante="discreto" tamano="sm" icono="history" alPulsar=${verMas}>Ver mensajes anteriores</${Boton}></div>`}
    ${lista.map((m) => {
      const d = diaCivil(m.creadoEn);
      const separador = d !== dia;
      dia = d;
      return html`<div class="conv-mensaje" key=${m.id}>
        ${separador && html`<p class="conv-dia"><span>${formatoFecha(m.creadoEn, 'larga')}</span></p>`}
        <${Burbuja} mensaje=${m} vista="equipo" seguimientoNombre=${m.seguimientoNombre} autorNombre=${m.autorNombre}
          alReintentar=${puedo('conversaciones.responder') ? reintentar : undefined} />
        <${EstadoSalida} m=${m} alCambiar=${() => consulta.recargar()} />
      </div>`;
    })}
  </div>`;
}

/** Resumen e intención del asistente y respuesta sugerida. @param {{d: any, usarTexto: (t: string) => void, usarPlantilla: (id: string) => void}} p */
function AyudaAsistente({ d, usarTexto, usarPlantilla }) {
  const [descartada, setDescartada] = useState(false);
  const c = d.conversacion;
  const intencion = c.intencion ? INTENCIONES[c.intencion] : null;
  const bloqueada = d.decisiones?.texto?.resultado === 'bloquear' && d.decisiones.texto.codigo !== 'fuera-de-ventana';
  const s = !descartada && !bloqueada && c.estado !== 'cerrada' ? d.sugerencia : null;
  if (!c.resumen && !intencion && !s) return null;
  return html`<section class="conv-asistente" aria-label="Ayuda del asistente">
    <p class="conv-asistente__titulo"><${Icono} nombre="sparkles" tamano=${16} />Asistente
      ${intencion && html`<${Chip} icono=${intencion.icono}>${intencion.etiqueta}</${Chip}>`}</p>
    ${c.resumen && html`<p class="conv-asistente__resumen" title=${c.resumen}>${c.resumen}</p>`}
    ${s && (s.texto || s.plantillaId) && html`<div class="conv-asistente__sugerencia">
      <p class="conv-asistente__etiqueta">Respuesta sugerida</p>
      ${s.texto ? html`<p class="conv-asistente__texto">${s.texto}</p>` : html`<p class="conv-asistente__texto">Usar la plantilla «${s.plantilla ?? 'de servicio'}».</p>`}
      <p class="conv-asistente__base">${s.base}</p>
      ${puedo('conversaciones.responder') && html`<div class="conv-asistente__acciones">
        <${Boton} tamano="sm" variante="secundario" icono="pencil" alPulsar=${() => (s.texto ? usarTexto(s.texto) : usarPlantilla(s.plantillaId))}>
          ${s.texto ? 'Usar y editar' : 'Usar plantilla'}
        </${Boton}>
        <${Boton} tamano="sm" variante="discreto" alPulsar=${() => setDescartada(true)}>Descartar</${Boton}>
      </div>`}
    </div>`}
  </section>`;
}

/** Envío con plantilla (fuera de la ventana o por elección). @param {{d: any, plantillaId: string, setPlantillaId: (id: string) => void, alEnviar: () => void}} p */
function RedactorPlantilla({ d, plantillaId, setPlantillaId, alEnviar }) {
  const plantillas = d.plantillas ?? [];
  const p = plantillas.find((x) => x.id === plantillaId) ?? null;
  const [valores, setValores] = useState(/** @type {Record<string,string>} */ ({}));
  const [enCurso, setEnCurso] = useState(false);
  useEffect(() => {
    if (!p) return;
    setValores(Object.fromEntries((p.variables ?? []).map((v) => [v, d.variables?.[v] ?? ''])));
  }, [plantillaId]);
  const vista = p ? rellenarVariables(p.cuerpo, valores) : null;
  const dec = p ? d.decisiones?.[p.id] : null;
  const fueraDeWhatsapp = d.conversacion.canal !== 'whatsapp';

  const enviar = async () => {
    setEnCurso(true);
    const r = await api.conversaciones.enviarPlantilla({ conversacionId: d.conversacion.id, plantillaId: p.id, variables: valores });
    setEnCurso(false);
    if (!r.ok) { avisar(r); return; }
    const m = r.datos;
    notificar({ tono: m.estado === 'cancelado' ? 'error' : 'exito', texto: m.estado === 'programado' ? `Plantilla programada: sale ${momento(m.programadoPara)}.` : m.estado === 'cancelado' ? (m.motivoRetencion ?? 'No se pudo enviar.') : 'Plantilla enviada.' });
    alEnviar();
  };

  if (fueraDeWhatsapp && !d.whatsappDelCliente) {
    return html`<${Aviso} tono="aviso" titulo="No hay un WhatsApp del cliente">
      En ${CANALES[d.conversacion.canal]?.etiqueta ?? 'este canal'} no se envían plantillas. Espera a que el cliente vuelva a escribir o registra su número en la hoja de vida.
    </${Aviso}>`;
  }
  return html`<div class="conv-plantilla">
    <${Selector} etiqueta="Plantilla aprobada" buscable valor=${plantillaId} alCambiar=${setPlantillaId} marcador="Elige una plantilla"
      opciones=${plantillas.map((x) => ({ valor: x.id, etiqueta: x.nombre, descripcion: x.categoria === 'marketing' ? 'Publicidad' : 'Utilidad' }))} />
    ${p && html`
      ${(p.variables ?? []).length > 0 && html`<div class="conv-plantilla__variables">
        ${p.variables.map((v) => html`<${Campo} key=${v} etiqueta=${`Variable ${v}`} valor=${valores[v] ?? ''} alCambiar=${(x) => setValores((o) => ({ ...o, [v]: x }))} requerido />`)}
      </div>`}
      <div class="conv-plantilla__vista" aria-label="Vista previa">
        <${Burbuja} mensaje=${{ id: 'vista', direccion: 'saliente', tipo: 'plantilla', canal: 'whatsapp', cuerpo: vista?.texto, botones: p.botones, estado: null }} vista="equipo" />
      </div>
      ${fueraDeWhatsapp && html`<p class="conv-ayuda"><${Icono} nombre="whatsapp" tamano=${16} />Se envía al WhatsApp del cliente, no por ${CANALES[d.conversacion.canal]?.etiqueta}.</p>`}
      ${dec && dec.resultado === 'bloquear' && html`<${Aviso} tono="peligro" titulo="No se puede enviar">${dec.motivo}</${Aviso}>`}
      ${dec && dec.resultado === 'retener' && html`<${Aviso} tono="aviso" titulo=${`Saldrá ${momento(dec.retenerHasta)}`}>${dec.motivo}</${Aviso}>`}
      <div class="conv-redactor__pie">
        <p class="conv-ayuda">${dec?.costo != null ? `Costo estimado ${formatoPesos(dec.costo)} · se cobra como ${CATEGORIAS[dec.categoria] ?? 'utilidad'}` : ''}</p>
        <${Boton} variante="principal" icono="send" cargando=${enCurso} deshabilitado=${dec?.resultado === 'bloquear' || (vista?.faltantes?.length ?? 0) > 0}
          alPulsar=${enviar}>${dec?.resultado === 'retener' ? 'Programar envío' : 'Enviar plantilla'}</${Boton}>
      </div>`}
  </div>`;
}

/** Redactor: respuesta (texto o plantilla) o nota interna. */
function Redactor({ d, texto, setTexto, plantillaId, setPlantillaId, alEnviar }) {
  const responder = puedo('conversaciones.responder');
  const [modo, setModo] = useState(responder ? 'responder' : 'nota');
  const [conPlantilla, setConPlantilla] = useState(false);
  const [enCurso, setEnCurso] = useState(false);
  const [nota, setNota] = useState('');
  const v = ventanaDe(d.conversacion.ventanaHasta);
  const decTexto = d.decisiones?.texto;
  const textoLibre = v.abierta && decTexto?.resultado !== 'bloquear';
  useEffect(() => { if (plantillaId) { setModo('responder'); setConPlantilla(true); } }, [plantillaId]);
  useEffect(() => { if (texto) { setModo('responder'); setConPlantilla(false); } }, [texto]);

  const enviarTexto = async () => {
    if (!texto.trim()) return;
    setEnCurso(true);
    const r = await api.conversaciones.responder({ conversacionId: d.conversacion.id, texto });
    setEnCurso(false);
    if (!avisar(r)) return;
    setTexto('');
    alEnviar();
  };
  const guardarNota = async () => {
    if (!nota.trim()) return;
    setEnCurso(true);
    const r = await api.conversaciones.nota({ conversacionId: d.conversacion.id, texto: nota });
    setEnCurso(false);
    if (!avisar(r, 'Nota guardada. Solo la ve el equipo.')) return;
    setNota('');
    alEnviar();
  };

  let cuerpo;
  if (modo === 'nota') {
    cuerpo = html`<form class="conv-redactor__form" onSubmit=${(e) => { e.preventDefault(); guardarNota(); }}>
      <${Campo} etiqueta="Nota interna" etiquetaOculta tipo="area" filas=${2} valor=${nota} alCambiar=${setNota} marcador="Escribe algo para el equipo. El cliente no lo verá." />
      <div class="conv-redactor__pie">
        <p class="conv-ayuda"><${Icono} nombre="lock" tamano=${16} />Solo la ve el equipo.</p>
        <${Boton} tipo="submit" variante="secundario" icono="lock" cargando=${enCurso} deshabilitado=${!nota.trim()}>Guardar nota</${Boton}>
      </div>
    </form>`;
  } else if (decTexto?.resultado === 'bloquear' && !decTexto.requierePlantilla && decTexto.codigo !== 'fuera-de-ventana') {
    cuerpo = html`<${Aviso} tono="peligro" titulo="No se puede escribir a este cliente">${decTexto.motivo}</${Aviso}>`;
  } else if (!textoLibre || conPlantilla) {
    cuerpo = html`<div class="conv-redactor__form">
      ${!textoLibre
        ? html`<${Aviso} tono="info" titulo=${v.abierta ? 'No se puede responder con texto libre' : 'La ventana de 24 horas está cerrada'}>
            ${decTexto?.motivo ?? 'Solo se puede responder con una plantilla aprobada.'} La ventana vuelve a abrirse cuando el cliente escriba.
          </${Aviso}>`
        : html`<p class="conv-ayuda"><${Icono} nombre="clock" tamano=${16} />${v.texto}. <button type="button" class="conv-enlace" onClick=${() => setConPlantilla(false)}>Volver al texto libre</button></p>`}
      <${RedactorPlantilla} d=${d} plantillaId=${plantillaId} setPlantillaId=${setPlantillaId} alEnviar=${() => { setPlantillaId(''); alEnviar(); }} />
    </div>`;
  } else {
    cuerpo = html`<form class="conv-redactor__form" onSubmit=${(e) => { e.preventDefault(); enviarTexto(); }}>
      <${Campo} etiqueta="Respuesta" etiquetaOculta tipo="area" filas=${2} valor=${texto} alCambiar=${setTexto} marcador="Escribe tu respuesta"
        onKeyDown=${(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); enviarTexto(); } }} />
      <div class="conv-redactor__pie">
        <p class=${claseSi('conv-ayuda', v.minutos < 120 && 'es-aviso')}><${Icono} nombre="clock" tamano=${16} />${v.texto} (hasta ${momento(d.ventana?.hasta ?? d.conversacion.ventanaHasta)}).
          <button type="button" class="conv-enlace" onClick=${() => setConPlantilla(true)}>Usar plantilla</button></p>
        <${Boton} tipo="submit" variante="principal" icono="send" cargando=${enCurso} deshabilitado=${!texto.trim()}>Enviar</${Boton}>
      </div>
      ${d.modoCanal === 'asistido' && html`<p class="conv-ayuda"><${Icono} nombre="hand" tamano=${16} />Modo asistido: el mensaje queda listo para enviarlo desde el WhatsApp de la tienda.</p>`}
    </form>`;
  }

  return html`<section class="conv-redactor" aria-label="Redactor">
    ${responder
      ? html`<${Segmentado} etiqueta="Tipo de mensaje" tamano="sm" valor=${modo} alCambiar=${setModo}
          opciones=${[{ valor: 'responder', etiqueta: 'Responder', icono: 'reply' }, { valor: 'nota', etiqueta: 'Nota interna', icono: 'lock' }]} />`
      : html`<p class="conv-ayuda"><${Icono} nombre="eye" tamano=${16} />Tu rol puede leer las conversaciones y dejar notas internas. Responder lo hace Atención al cliente.</p>`}
    ${cuerpo}
  </section>`;
}

/** Acciones de la cabecera: tomar, asignar, resolver, reabrir. @param {{d: any, alCambiar: () => void}} p */
function Acciones({ d, alCambiar }) {
  const movil = usarMovil();
  const c = d.conversacion;
  const asignar = puedo('conversaciones.asignar');
  const [enCurso, setEnCurso] = useState('');
  if (!asignar) return null;
  const correr = async (/** @type {string} */ que, /** @type {() => Promise<any>} */ fn, /** @type {string} */ exito) => {
    setEnCurso(que);
    const r = await fn();
    setEnCurso('');
    if (avisar(r, exito)) alCambiar();
  };
  const mia = c.asignadaA && c.asignadaA === yo();
  const compacto = movil;
  const equipo = (d.equipo ?? []).filter((u) => u.id !== c.asignadaA);
  return html`<div class="conv-hilo__acciones">
    ${!mia && c.estado !== 'cerrada' && html`<${Boton} tamano="sm" variante="principal" icono="hand" cargando=${enCurso === 'tomar'}
      alPulsar=${() => correr('tomar', () => api.conversaciones.asignar({ id: c.id }), 'Tomaste la conversación.')}>Tomar</${Boton}>`}
    <${Menu} etiqueta="Asignar conversación" disparador=${compacto
        ? html`<${Boton} tamano="sm" variante="secundario" soloIcono icono="user-plus" etiqueta="Asignar" />`
        : html`<${Boton} tamano="sm" variante="secundario" icono="user-plus" iconoFinal="chevron-down">Asignar</${Boton}>`}
      elementos=${[
        ...equipo.map((u) => ({ etiqueta: u.id === yo() ? `${u.nombre} (tú)` : u.nombre, icono: 'user', alPulsar: () => correr('asignar', () => api.conversaciones.asignar({ id: c.id, usuarioId: u.id }), `Asignada a ${u.nombre}.`) })),
        ...(c.asignadaA ? [{ etiqueta: 'Devolver a la cola', icono: 'inbox', alPulsar: () => correr('asignar', () => api.conversaciones.asignar({ id: c.id, usuarioId: null }), 'La conversación volvió a la cola.') }] : []),
      ]} />
    ${c.estado !== 'cerrada' && html`<${Boton} tamano="sm" variante="secundario" icono="circle-check" cargando=${enCurso === 'cerrar'} soloIcono=${compacto} etiqueta="Marcar resuelta"
      alPulsar=${() => correr('cerrar', () => api.conversaciones.cerrar({ id: c.id }), 'Conversación resuelta.')}>${compacto ? null : 'Marcar resuelta'}</${Boton}>`}
  </div>`;
}

/** @param {{id: string, volver: string}} props */
export function Hilo({ id, volver }) {
  const consulta = usarConsulta('conversaciones.obtener', { id });
  const [limite, setLimite] = useState(LIMITE);
  const mensajes = usarConsulta('conversaciones.mensajes', { conversacionId: id, limite });
  const [texto, setTexto] = useState('');
  const [plantillaId, setPlantillaId] = useState('');
  const [ficha, setFicha] = useState(false);
  const ancho = usarMedia('(min-width: 1200px)');
  const d = consulta.datos.value;
  const recargar = () => { consulta.recargar(); mensajes.recargar(); };

  useEffect(() => { // la plantilla sugerida por defecto cuando la ventana está cerrada
    if (d && !plantillaId && !ventanaDe(d.conversacion.ventanaHasta).abierta && d.sugerencia?.plantillaId) setPlantillaId(d.sugerencia.plantillaId);
  }, [d?.conversacion?.id]);

  if (consulta.estado.value === 'error') {
    const e = consulta.error.value;
    return html`<section class="conv-hilo" aria-label="Conversación">
      ${e?.codigo === 'NO_ENCONTRADO'
        ? html`<${Vacio} ilustracion="pez-roca" titulo="Esta conversación no existe" texto="Puede que el enlace esté incompleto." accion=${{ etiqueta: 'Volver a la bandeja', href: volver }} />`
        : e?.codigo === 'SIN_PERMISO'
          ? html`<${Vacio} ilustracion="pez-roca" titulo="No tienes acceso a esta conversación" texto="Pide a Administración que revise los permisos de tu rol." accion=${{ etiqueta: 'Volver a la bandeja', href: volver }} />`
          : html`<${ErrorCarga} mensaje=${e?.mensaje} alReintentar=${() => consulta.recargar()} />`}
    </section>`;
  }
  if (!d) return html`<section class="conv-hilo" aria-busy="true" aria-label="Conversación"><div class="conv-hilo__espera"><${Esqueleto} forma="texto" filas=${2} /><${Esqueleto} forma="lista" filas=${5} /></div></section>`;

  const c = d.conversacion;
  const canal = CANALES[c.canal] ?? CANALES.whatsapp;
  const estado = ESTADOS[c.estado] ?? ESTADOS.abierta;
  const v = ventanaDe(c.ventanaHasta);
  const nombre = d.cliente?.nombre ?? d.contacto?.nombreVisible ?? 'Contacto sin nombre';

  return html`<div class="conv-detalle">
    <section class="conv-hilo" aria-labelledby="conv-hilo-titulo">
      <header class="conv-hilo__cabecera">
        <a class="conv-volver" href=${volver} aria-label="Volver a la bandeja"><${Icono} nombre="arrow-left" tamano=${20} /></a>
        <div class="conv-hilo__textos">
          <h2 id="conv-hilo-titulo" class="conv-hilo__titulo">${nombre}</h2>
          <p class="conv-hilo__marcas">
            <span class="conv-hilo__canal"><${Icono} nombre=${canal.icono} tamano=${16} />${canal.etiqueta}</span>
            <${Chip} tono=${estado.tono} icono=${estado.icono}>${estado.etiqueta}</${Chip}>
            ${c.estado !== 'cerrada' && html`<span class=${claseSi('conv-ventana', v.abierta && 'es-abierta', v.abierta && v.minutos < 120 && 'es-corta')}><${Icono} nombre="clock" tamano=${16} />${v.abierta ? `Ventana: ${v.corta}` : 'Ventana cerrada'}</span>`}
            <span class="conv-hilo__responsable">${c.asignada ? `Atiende ${c.asignada.id === yo() ? 'tú' : c.asignada.nombre}` : 'Sin asignar'}</span>
          </p>
        </div>
        ${!ancho && html`<${Boton} tamano="sm" variante="discreto" soloIcono icono="panel-right" etiqueta="Ver ficha del cliente" alPulsar=${() => setFicha(true)} />`}
      </header>
      <${Acciones} d=${d} alCambiar=${recargar} />
      <${Mensajes} consulta=${mensajes} limite=${limite} verMas=${() => setLimite((n) => n + LIMITE)} />
      <div class="conv-hilo__pie">
        <${AyudaAsistente} key=${c.ultimoMensajeEn} d=${d} usarTexto=${setTexto} usarPlantilla=${setPlantillaId} />
        <${Redactor} d=${d} texto=${texto} setTexto=${setTexto} plantillaId=${plantillaId} setPlantillaId=${setPlantillaId} alEnviar=${recargar} />
      </div>
    </section>
    ${ancho
      ? html`<aside class="conv-ficha" aria-label="Ficha del cliente"><${Contexto} d=${d} alCambiar=${recargar} /></aside>`
      : html`<${Panel} abierto=${ficha} titulo=${nombre} subtitulo="Ficha del cliente" alCerrar=${() => setFicha(false)}>
          <${Contexto} d=${d} alCambiar=${recargar} />
        </${Panel}>`}
  </div>`;
}

