// @ts-check
/**
 * Bloques de Hoy (PV-19). Cada uno enlaza a su origen y permite resolver lo más frecuente en línea.
 * Sin pendientes, un bloque se reduce a un logro breve («Todo al día»), no a un hueco.
 */
import { html } from '../../app/html.js';
import { useState } from 'preact/hooks';
import { api } from '../../app/api.js';
import { navegar } from '../../app/enrutador.js';
import { formatoFecha, formatoHora, formatoRelativo, formatoPesos, formatoNumero, pluralizar } from '../../nucleo/formato.js';
import { sumarDias, diaCivil, diferenciaMinutos } from '../../nucleo/tiempo.js';
import { nombreDePila } from '../../nucleo/texto.js';
import { Avatar, Boton, Chip, Campo, Menu, Icono, Indicador, Segmentado, notificar, confirmar } from '../../ui/index.js';
import { ChipCita } from '../servicios/comun.js';
import {
  CabeceraBloque, AlDia, usarNuevas, cuentaAtras, ahora, permite, clases, PRIORIDADES, TIPOS_TAREA, duracionCorta,
} from './comun.js';

const VISIBLES = 5;

/** Nombres de clientes en una frase: «Ana, Luis y 3 más». @param {any[]} clientes @param {number} total */
function nombres(clientes, total) {
  const pilas = clientes.map((c) => c.nombre.split(' ').slice(0, 2).join(' '));
  if (!pilas.length) return '';
  const resto = total - pilas.length;
  if (resto > 0) return `${pilas.join(', ')} y ${pluralizar(resto, 'más', 'más')}`;
  if (pilas.length === 1) return pilas[0];
  return `${pilas.slice(0, -1).join(', ')} y ${pilas[pilas.length - 1]}`;
}

/** Botón «Ver N más / Ver menos». @param {{total: number, abierto: boolean, alCambiar: (v: boolean) => void, que: string}} p */
function VerMas({ total, abierto, alCambiar, que }) {
  if (total <= VISIBLES) return null;
  return html`<button type="button" class="hoy-vermas" aria-expanded=${abierto} onClick=${() => alCambiar(!abierto)}>
    <${Icono} nombre=${abierto ? 'chevron-up' : 'chevron-down'} tamano=${16} />${abierto ? 'Ver menos' : `Ver ${pluralizar(total - VISIBLES, que)} más`}
  </button>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Por atender ahora
// ─────────────────────────────────────────────────────────────────────────────

/** @param {{c: any, alAbrir: (id: string) => void, alCliente: (id: string) => void, nueva: string}} p */
function FilaConversacion({ c, alAbrir, alCliente, nueva }) {
  const reloj = cuentaAtras(c.ventana, ahora());
  return html`<li class=${clases('hoy-fila', 'hoy-fila--conv', nueva)} data-id=${c.id}>
    <span class="hoy-fila__icono hoy-fila__icono--conv" aria-hidden="true"><${Icono} nombre=${c.canal === 'whatsapp' ? 'whatsapp' : 'message-circle'} tamano=${20} /></span>
    <div class="hoy-fila__cuerpo">
      <p class="hoy-fila__titulo">
        ${c.cliente ? html`<button type="button" class="hoy-nombre" onClick=${() => alCliente(c.cliente.id)}>${c.nombre}</button>` : html`<span>${c.nombre}</span>`}
        ${c.noLeidos > 1 && html`<span class="hoy-tenue">${pluralizar(c.noLeidos, 'mensaje', 'mensajes')}</span>`}
      </p>
      <p class="hoy-fila__texto">«${c.ultimo.cuerpo}»</p>
      <p class="hoy-fila__meta">Escribió ${formatoRelativo(c.ultimo.creadoEn, ahora())}${c.asignada && !c.esMia ? `, la lleva ${nombreDePila(c.asignada.nombre)}` : ''}</p>
    </div>
    <div class="hoy-fila__lado">
      <${Chip} tono=${reloj.abierta ? (reloj.tono === 'neutro' ? 'info' : reloj.tono) : 'neutro'} icono=${reloj.abierta ? 'timer' : 'lock'}>${reloj.texto}</${Chip}>
      ${reloj.abierta
        ? html`<${Boton} tamano="sm" variante=${reloj.tono === 'neutro' ? 'secundario' : 'principal'} icono="reply" alPulsar=${() => alAbrir(c.id)}>Responder</${Boton}>`
        : html`<${Boton} tamano="sm" variante="discreto" href=${`/conversaciones/${c.id}`}>Usar plantilla</${Boton}>`}
    </div>
  </li>`;
}

/**
 * Fila de tarea con acciones en línea: hacer, tomar, reasignar, cerrar con resultado y descartar.
 * @param {{t: any, equipo: any[], esCola: boolean, alAbrirConversacion: (id: string) => void, alCliente: (id: string) => void, alOcultar: (id: string) => void, nueva: string}} p
 */
function FilaTarea({ t, equipo, esCola, alAbrirConversacion, alCliente, alOcultar, nueva }) {
  const [cerrando, setCerrando] = useState(false);
  const [resultado, setResultado] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const tipo = TIPOS_TAREA[t.tipo] ?? TIPOS_TAREA.general;
  const prioridad = PRIORIDADES[t.prioridad] ?? PRIORIDADES.media;
  const inst = ahora();
  const yo = equipo.find((u) => u.esYo)?.id;

  const actualizar = async (/** @type {any} */ entrada, /** @type {string} */ exito, ocultar = false, deshacer = null) => {
    setOcupado(true);
    const r = await api.tareas.actualizar({ id: t.id, version: t.version, ...entrada });
    setOcupado(false);
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return false; }
    if (ocultar) alOcultar(t.id);
    notificar({ tono: 'exito', texto: exito, ...(deshacer ? { deshacer: () => deshacer(r.datos) } : {}) });
    return true;
  };
  const hacer = async () => {
    if (esCola) {
      const ok = await actualizar({ accion: 'tomar' }, `Tomaste «${t.titulo}».`);
      if (!ok) return;
    }
    if (t.referencia?.coleccion === 'conversaciones') alAbrirConversacion(t.referencia.id);
    else if (t.enlace) navegar(t.enlace);
  };
  const cerrar = async () => {
    const nota = resultado.trim();
    if (nota.length < 3) { notificar({ tono: 'error', texto: 'Cuenta en una frase cómo quedó.' }); return; }
    const ok = await actualizar({ accion: 'completar', nota: `Resultado: ${nota}` }, `Tarea cerrada: ${t.titulo}.`, true,
      async (/** @type {any} */ hecha) => { const r = await api.tareas.actualizar({ id: t.id, version: hecha.version, accion: 'reabrir' }); if (!r.ok) notificar({ tono: 'error', texto: r.error.mensaje }); });
    if (ok) { setCerrando(false); setResultado(''); }
  };
  const descartar = async () => {
    const si = await confirmar({ titulo: `¿Descartar «${t.titulo}»?`, descripcion: 'Sale de la lista del equipo. Queda en el registro de actividad.', confirmar: 'Descartar tarea', destructivo: true });
    if (si) await actualizar({ accion: 'descartar' }, 'Tarea descartada.', true);
  };
  const otros = equipo.filter((u) => u.id !== t.asignadaA && u.id !== yo);
  const elementos = [
    ...otros.map((u) => ({ etiqueta: `Pasar a ${u.nombre}`, icono: 'user-check', alPulsar: () => actualizar({ accion: 'asignar', usuarioId: u.id }, `Tarea pasada a ${nombreDePila(u.nombre)}.`, true) })),
    ...(!esCola ? [{ etiqueta: 'Devolver a la cola del equipo', icono: 'users', alPulsar: () => actualizar({ accion: 'asignar', usuarioId: null }, 'Tarea devuelta a la cola del equipo.', true) }] : []),
    ...(t.enlace ? [{ etiqueta: 'Abrir origen', icono: 'external-link', alPulsar: () => navegar(t.enlace) }] : []),
    { etiqueta: 'Posponer al siguiente día hábil', icono: 'calendar-clock', alPulsar: () => actualizar({ accion: 'posponer' }, `«${t.titulo}» queda para el siguiente día hábil.`) },
    { etiqueta: 'Descartar', icono: 'trash-2', peligro: true, alPulsar: descartar },
  ];
  const vence = t.venceEn
    ? t.vencida ? `Venció ${formatoRelativo(t.venceEn, inst)}` : t.venceHoy ? `Vence hoy, ${formatoHora(t.venceEn)}` : `Vence ${formatoFecha(t.venceEn, 'dia')}`
    : null;

  return html`<li class=${clases('hoy-fila', 'hoy-fila--tarea', t.vencida && 'es-vencida', nueva)} data-id=${t.id}>
    <button type="button" class="hoy-check" aria-label=${`Cerrar con resultado: ${t.titulo}`} aria-expanded=${cerrando} onClick=${() => setCerrando(!cerrando)}>
      <${Icono} nombre="check" tamano=${16} />
    </button>
    <div class="hoy-fila__cuerpo">
      <p class="hoy-fila__titulo"><span>${t.titulo}</span></p>
      <p class="hoy-fila__meta">
        <span class="hoy-meta"><${Icono} nombre=${tipo.icono} tamano=${16} />${t.cliente ? html`<button type="button" class="hoy-nombre hoy-nombre--meta" onClick=${() => alCliente(t.cliente.id)}>${t.cliente.nombre}</button>` : (t.origen === 'automatica' ? 'Creada por el sistema' : 'Interna')}</span>
        ${vence && html`<span class=${clases('hoy-meta', t.vencida && 'hoy-meta--peligro')}><${Icono} nombre="clock" tamano=${16} />${vence}</span>`}
        ${esCola ? html`<span class="hoy-meta"><${Icono} nombre="users" tamano=${16} />Cola del equipo</span>` : null}
      </p>
      ${cerrando && html`<div class="hoy-cerrar">
        <${Campo} etiqueta="¿Cómo quedó?" valor=${resultado} alCambiar=${setResultado} marcador="Ej.: Le confirmé el cupo del miércoles" />
        <div class="hoy-fila-botones">
          <${Boton} variante="principal" tamano="sm" icono="check" cargando=${ocupado} alPulsar=${cerrar}>Cerrar tarea</${Boton}>
          <${Boton} variante="discreto" tamano="sm" alPulsar=${() => setCerrando(false)}>Cancelar</${Boton}>
        </div>
      </div>`}
    </div>
    <div class="hoy-fila__lado">
      ${t.prioridad === 'alta' && html`<${Chip} tono="peligro" icono="flag">${prioridad.texto}</${Chip}>`}
      <${Boton} tamano="sm" variante=${esCola ? 'secundario' : 'discreto'} cargando=${ocupado && !cerrando} alPulsar=${hacer} icono=${esCola ? 'hand' : undefined}>${esCola ? 'Tomar' : tipo.verbo}</${Boton}>
      <${Menu} etiqueta=${`Más acciones para ${t.titulo}`} elementos=${elementos}
        disparador=${html`<${Boton} variante="discreto" tamano="sm" icono="ellipsis" soloIcono etiqueta="Más acciones" />`} />
    </div>
  </li>`;
}

/**
 * Por atender ahora: conversaciones con su ventana, tareas del turno y menciones.
 * @param {{datos: any, alAbrirConversacion: (id: string) => void, alCliente: (id: string) => void}} p
 */
export function PorAtender({ datos, alAbrirConversacion, alCliente }) {
  const [vista, setVista] = useState(/** @type {'mias'|'equipo'} */ (datos.tareas.totalMias || !datos.tareas.totalEquipo ? 'mias' : 'equipo'));
  const [masConv, setMasConv] = useState(false);
  const [masTar, setMasTar] = useState(false);
  const [ocultas, setOcultas] = useState(/** @type {Set<string>} */ (new Set()));
  const ocultar = (/** @type {string} */ id) => setOcultas(new Set([...ocultas, id]));
  const conversaciones = datos.porResponder;
  const tareas = (vista === 'mias' ? datos.tareas.mias : datos.tareas.equipo).filter((/** @type {any} */ t) => !ocultas.has(t.id));
  const total = vista === 'mias' ? datos.tareas.totalMias : datos.tareas.totalEquipo;
  const nuevaConv = usarNuevas(conversaciones.map((/** @type {any} */ c) => c.id), 'conv');
  const nuevaTarea = usarNuevas([...datos.tareas.mias, ...datos.tareas.equipo].map((/** @type {any} */ t) => t.id), 'tarea');
  const equipo = datos.equipo.map((/** @type {any} */ u) => ({ ...u, esYo: u.id === datos.usuario.id }));
  const abiertas = conversaciones.filter((/** @type {any} */ c) => c.ventana.abierta).length;
  const mencionesSinLeer = datos.menciones.filter((/** @type {any} */ m) => !m.leida);
  const contador = abiertas + datos.tareas.vencidas + mencionesSinLeer.length;
  const verConv = masConv ? conversaciones : conversaciones.slice(0, VISIBLES);
  const verTar = masTar ? tareas : tareas.slice(0, VISIBLES);
  const puedeTareas = permite('tareas.ver');

  return html`<section class="hoy-bloque hoy-bloque--principal" aria-labelledby="hoy-por-atender">
    <${CabeceraBloque} id="hoy-por-atender" titulo="Por atender ahora" contador=${contador || null}
      detalle=${contador ? `${contador === 1 ? 'Una urgente' : `${contador} urgentes`}; lo que vence antes va primero.` : 'Nada urgente por ahora.'}
      accion=${html`<${Boton} variante="discreto" tamano="sm" href="/conversaciones" iconoFinal="arrow-right">Bandeja</${Boton}>`} />

    <div class="hoy-grupo">
      <h3 class="hoy-grupo__titulo">Conversaciones esperando respuesta ${conversaciones.length > 0 && html`<span class="hoy-tenue">${conversaciones.length}</span>`}</h3>
      ${conversaciones.length
        ? html`<ul class="hoy-lista" aria-live="polite">${verConv.map((/** @type {any} */ c) => html`<${FilaConversacion} key=${c.id} c=${c} alAbrir=${alAbrirConversacion} alCliente=${alCliente} nueva=${nuevaConv(c.id)} />`)}</ul>
          <${VerMas} total=${conversaciones.length} abierto=${masConv} alCambiar=${setMasConv} que="conversación" />`
        : html`<${AlDia}>Todo al día: ningún cliente espera respuesta.</${AlDia}>`}
    </div>

    ${puedeTareas && html`<div class="hoy-grupo">
      <div class="hoy-grupo__cabecera">
        <h3 class="hoy-grupo__titulo">Tareas del turno</h3>
        <${Segmentado} etiqueta="Qué tareas ver" tamano="sm" valor=${vista} alCambiar=${(/** @type {any} */ v) => { setVista(v); setMasTar(false); }}
          opciones=${[{ valor: 'mias', etiqueta: `Mías (${formatoNumero(datos.tareas.totalMias)})` }, { valor: 'equipo', etiqueta: `Cola del equipo (${formatoNumero(datos.tareas.totalEquipo)})` }]} />
      </div>
      ${tareas.length
        ? html`<ul class="hoy-lista">${verTar.map((/** @type {any} */ t) => html`<${FilaTarea} key=${t.id} t=${t} equipo=${equipo} esCola=${vista === 'equipo'}
            alAbrirConversacion=${alAbrirConversacion} alCliente=${alCliente} alOcultar=${ocultar} nueva=${nuevaTarea(t.id)} />`)}</ul>
          <${VerMas} total=${Math.min(tareas.length, total)} abierto=${masTar} alCambiar=${setMasTar} que="tarea" />`
        : html`<${AlDia}>${vista === 'mias' ? 'Todo al día: no tienes tareas abiertas.' : 'La cola del equipo está vacía.'}</${AlDia}>`}
    </div>`}

    ${datos.menciones.length > 0 && html`<div class="hoy-grupo">
      <h3 class="hoy-grupo__titulo">Te mencionaron ${mencionesSinLeer.length > 0 && html`<span class="hoy-tenue">${mencionesSinLeer.length} sin leer</span>`}</h3>
      <ul class="hoy-lista">${datos.menciones.map((/** @type {any} */ m) => html`<li key=${m.id} class=${clases('hoy-fila', 'hoy-fila--mencion', !m.leida && 'es-sin-leer')}>
        <${Avatar} nombre=${m.autor?.nombre ?? ''} tamano=${32} />
        <div class="hoy-fila__cuerpo">
          <p class="hoy-fila__titulo"><span>${nombreDePila(m.autor?.nombre ?? '')} en la hoja de vida de ${m.cliente?.nombre}</span></p>
          <p class="hoy-fila__texto">${m.texto}</p>
          <p class="hoy-fila__meta">${formatoRelativo(m.creadoEn, ahora())}</p>
        </div>
        <div class="hoy-fila__lado"><${Boton} tamano="sm" variante="discreto" alPulsar=${async () => { if (m.notificacionId && !m.leida) await api.notificaciones.marcarLeidas({ ids: [m.notificacionId] }); alCliente(m.cliente.id); }}>Ver</${Boton}></div>
      </li>`)}</ul>
    </div>`}
  </section>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Hoy sale solo
// ─────────────────────────────────────────────────────────────────────────────

const ICONOS_SALIDA = { seguimiento: 'workflow', recordatorio: 'bell-ring', ventas: 'receipt-text', oferta: 'megaphone', mensaje: 'send', servicios: 'calendar-clock', resultados: 'chart-line' };

/** @param {{datos: any}} p */
export function SaleSolo({ datos }) {
  const [mas, setMas] = useState(false);
  const { pendientes, bloqueados } = datos.saleSolo;
  const inst = ahora(datos.ahora);
  const lista = mas ? pendientes : pendientes.slice(0, 6);
  const mensajes = pendientes.filter((/** @type {any} */ p) => p.tipo !== 'ventas').reduce((s, /** @type {any} */ p) => s + p.cantidad, 0);
  return html`<section class="hoy-bloque hoy-bloque--sale" aria-labelledby="hoy-sale-solo">
    <${CabeceraBloque} id="hoy-sale-solo" titulo="Hoy sale solo" icono="sparkles"
      detalle=${pendientes.length ? `${pluralizar(mensajes, 'envío o aviso', 'envíos y avisos')} sin que nadie los dispare` : null} />
    ${pendientes.length
      ? html`<ol class="hoy-linea" aria-label="Lo que el sistema hará hoy">
          <li class="hoy-linea__ahora"><span class="hoy-linea__hora">${formatoHora(inst)}</span><span class="hoy-linea__punto" aria-hidden="true"></span><span>Ahora</span></li>
          ${lista.map((/** @type {any} */ p, /** @type {number} */ i) => html`<li key=${i} class="hoy-linea__paso">
            <span class="hoy-linea__hora">${formatoHora(p.instante)}</span>
            <span class="hoy-linea__punto" aria-hidden="true"><${Icono} nombre=${ICONOS_SALIDA[p.tipo] ?? 'circle-dot'} tamano=${16} /></span>
            <div class="hoy-linea__texto">
              <a class="hoy-linea__titulo" href=${p.enlace ? `#${p.enlace}` : undefined}>${p.cantidad > 1 ? `${p.cantidad} × ` : ''}${p.titulo}</a>
              <span class="hoy-tenue">${p.detalle}${p.clientes?.length ? `, ${nombres(p.clientes, p.cantidad)}` : ''}</span>
            </div>
          </li>`)}
        </ol>
        ${pendientes.length > 6 && html`<button type="button" class="hoy-vermas" aria-expanded=${mas} onClick=${() => setMas(!mas)}>
          <${Icono} nombre=${mas ? 'chevron-up' : 'chevron-down'} tamano=${16} />${mas ? 'Ver menos' : `Ver ${pluralizar(pendientes.length - 6, 'momento', 'momentos')} más`}</button>`}`
      : html`<${AlDia} icono="moon">No queda nada programado para hoy.</${AlDia}>`}
    <div class="hoy-esperan">
      <h3 class="hoy-grupo__titulo">Esperan a una persona</h3>
      ${bloqueados.length
        ? html`<ul class="hoy-esperan__lista">${bloqueados.map((/** @type {any} */ b) => html`<li key=${b.clave} class=${`hoy-esperan__item hoy-esperan__item--${b.tono}`}>
            <${Icono} nombre=${b.tono === 'peligro' ? 'octagon-alert' : b.tono === 'aviso' ? 'triangle-alert' : 'hand'} tamano=${16} />
            <span><a class="hoy-enlace-fuerte" href=${`#${b.enlace}`}>${b.titulo}</a><span class="hoy-tenue">${b.detalle}</span></span>
          </li>`)}</ul>`
        : html`<${AlDia}>Nada bloqueado: lo automático no espera a nadie.</${AlDia}>`}
    </div>
  </section>`;
}

/** Lo que corrió solo desde el relevo. @param {{datos: any}} p */
export function CorrioSolo({ datos }) {
  const c = datos.loQueCorrioSolo;
  const inst = ahora(datos.ahora);
  const desdeHoy = diaCivil(c.desde) === diaCivil(inst);
  const titulo = desdeHoy ? 'Desde esta mañana' : 'Mientras no estabas';
  const cuando = desdeHoy ? `Desde las ${formatoHora(c.desde)}` : `Desde el ${formatoFecha(c.desde, 'larga')}, ${formatoHora(c.desde)}`;
  return html`<section class="hoy-bloque hoy-bloque--corrio" aria-labelledby="hoy-corrio">
    <${CabeceraBloque} id="hoy-corrio" titulo=${titulo} detalle=${cuando} />
    ${c.items.length
      ? html`<ul class="hoy-cifras">${c.items.map((/** @type {any} */ x) => html`<li key=${x.clave} class=${`hoy-cifras__item hoy-cifras__item--${x.tono}`}>
          <a href=${`#${x.enlace}`}><strong>${formatoNumero(x.cantidad)}</strong><span>${x.texto}</span></a>
        </li>`)}</ul>`
      : html`<${AlDia} icono="moon">Sin movimiento automático en este tiempo.</${AlDia}>`}
  </section>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Oportunidades, cumpleaños y bonos
// ─────────────────────────────────────────────────────────────────────────────

const TIPO_OPORTUNIDAD = { reposicion: 'Reposición', reactivacion: 'Reactivación', 'incluido-sin-usar': 'Mantenimiento incluido', 'producto-sugerido': 'Producto sugerido' };

/** @param {{datos: any, alCliente: (id: string) => void}} p */
export function Oportunidades({ datos, alCliente }) {
  const o = datos.oportunidades;
  const [hechas, setHechas] = useState(/** @type {Set<string>} */ (new Set()));
  const [ocupada, setOcupada] = useState(/** @type {string|null} */ (null));
  if (!o) return null;
  const lista = o.elementos.filter((/** @type {any} */ x) => !hechas.has(x.id));
  const marcar = (/** @type {string} */ id) => setHechas(new Set([...hechas, id]));
  const tarea = async (/** @type {any} */ x) => {
    setOcupada(x.id);
    const r = await api.oportunidades.crearTareas({ ids: [x.id] });
    setOcupada(null);
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return; }
    marcar(x.id);
    notificar({ tono: 'exito', texto: `Tarea creada para llamar a ${nombreDePila(x.cliente?.nombre ?? '')}.` });
  };
  const posponer = async (/** @type {any} */ x, /** @type {number} */ dias) => {
    const r = await api.oportunidades.actualizar({ id: x.id, version: x.version, estado: 'pospuesta', posponerHasta: sumarDias(diaCivil(ahora(datos.ahora)), dias) });
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return; }
    marcar(x.id);
    notificar({ tono: 'exito', texto: `Pospuesta ${dias === 7 ? 'una semana' : `${dias} días`}.` });
  };
  const contactada = async (/** @type {any} */ x) => {
    const r = await api.oportunidades.actualizar({ id: x.id, version: x.version, estado: 'contactada' });
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return; }
    marcar(x.id);
    notificar({ tono: 'exito', texto: `${nombreDePila(x.cliente?.nombre ?? '')} quedó como contactada.` });
  };
  return html`<section class="hoy-bloque" aria-labelledby="hoy-oportunidades">
    <${CabeceraBloque} id="hoy-oportunidades" titulo="Oportunidades de recompra" contador=${o.total || null}
      detalle=${o.total ? 'Clientes a los que les toca comprar esta semana, por prioridad.' : null}
      accion=${o.total ? html`<${Boton} variante="discreto" tamano="sm" href="/ofertas/oportunidades?semana=1" iconoFinal="arrow-right">Ver las ${formatoNumero(o.total)}</${Boton}>` : null} />
    ${lista.length
      ? html`<ul class="hoy-lista">${lista.map((/** @type {any} */ x) => html`<li key=${x.id} class="hoy-fila hoy-fila--opo">
          <span class="hoy-fila__icono" aria-hidden="true"><${Icono} nombre=${x.tipo === 'reactivacion' ? 'rotate-ccw' : x.tipo === 'incluido-sin-usar' ? 'wrench' : 'shopping-bag'} tamano=${20} /></span>
          <div class="hoy-fila__cuerpo">
            <p class="hoy-fila__titulo"><button type="button" class="hoy-nombre" onClick=${() => alCliente(x.cliente.id)}>${x.cliente?.nombre}</button>
              ${x.enRiesgo && html`<${Chip} tono="aviso">En riesgo</${Chip}>`}</p>
            <p class="hoy-fila__texto">${x.motivo}</p>
            <p class="hoy-fila__meta">${TIPO_OPORTUNIDAD[x.tipo] ?? x.tipo}${x.producto ? `: ${x.producto}` : x.categoria ? `: ${x.categoria}` : ''}${x.valorEstimado ? html` · <span class="hoy-pesos">${formatoPesos(x.valorEstimado)}</span>` : ''}</p>
          </div>
          <div class="hoy-fila__lado">
            <${Boton} tamano="sm" icono="phone" cargando=${ocupada === x.id} alPulsar=${() => tarea(x)}>Crear llamada</${Boton}>
            <${Menu} etiqueta=${`Más acciones para ${x.cliente?.nombre}`} disparador=${html`<${Boton} variante="discreto" tamano="sm" icono="ellipsis" soloIcono etiqueta="Más acciones" />`}
              elementos=${[
                { etiqueta: 'Ya la contacté', icono: 'check', alPulsar: () => contactada(x) },
                { etiqueta: 'Posponer 3 días', icono: 'clock', alPulsar: () => posponer(x, 3) },
                { etiqueta: 'Posponer una semana', icono: 'calendar-clock', alPulsar: () => posponer(x, 7) },
                { etiqueta: 'Ver hoja de vida', icono: 'user', alPulsar: () => navegar(`/clientes/${x.cliente.id}`) },
              ]} />
          </div>
        </li>`)}</ul>`
      : html`<${AlDia}>${o.total ? 'Atendiste las primeras; quedan más en la lista.' : 'Todo al día: nadie tiene recompra pendiente esta semana.'}</${AlDia}>`}
  </section>`;
}

/** @param {{datos: any, alCliente: (id: string) => void}} p */
export function CumpleanosYBonos({ datos, alCliente }) {
  const cumple = datos.cumpleanos ?? [];
  const bonos = datos.bonos;
  return html`<section class="hoy-bloque hoy-bloque--celebra" aria-labelledby="hoy-cumple">
    <${CabeceraBloque} id="hoy-cumple" titulo="Cumpleaños de hoy" icono="cake" contador=${cumple.length || null} />
    ${cumple.length
      ? html`<ul class="hoy-lista hoy-lista--compacta">${cumple.map((/** @type {any} */ c) => html`<li key=${c.cliente.id} class="hoy-fila hoy-fila--compacta">
          <div class="hoy-fila__cuerpo">
            <p class="hoy-fila__titulo"><button type="button" class="hoy-nombre" onClick=${() => alCliente(c.cliente.id)}>${c.cliente.nombre}</button></p>
            <p class="hoy-fila__meta">${c.bono
              ? `Bono ${c.bono.codigo} del ${c.bono.porcentaje} %, ${c.bono.estado === 'canjeado' ? 'ya canjeado' : `vence el ${formatoFecha(c.bono.validoHasta, 'dia')}`}`
              : c.saleA ? `Su bono sale solo a las ${formatoHora(c.saleA)}` : 'Sin bono de cumpleaños: felicítalo si viene a la tienda'}</p>
          </div>
        </li>`)}</ul>`
      : html`<${AlDia} icono="cake">Nadie cumple años hoy.</${AlDia}>`}
    ${bonos && html`<div class="hoy-bonos">
      <h3 class="hoy-grupo__titulo">Bonos por vencer</h3>
      ${bonos.total
        ? html`<p class="hoy-bonos__resumen"><strong>${formatoNumero(bonos.total)}</strong> de ${pluralizar(bonos.vigentes ?? bonos.total, 'bono vigente', 'bonos vigentes')} ${bonos.total === 1 ? 'vence' : 'vencen'} en los próximos ${bonos.dias} días. Recuérdalos en mostrador.</p>
          <ul class="hoy-bonos__lista">${bonos.elementos.map((/** @type {any} */ b) => html`<li key=${b.id}>
            <span>${b.cliente?.nombre ?? 'Cliente'}</span><span class="hoy-tenue">${b.porcentaje} %, vence ${formatoRelativo(b.validoHasta, ahora(datos.ahora))}</span>
          </li>`)}</ul>
          <${Boton} variante="discreto" tamano="sm" href=${`/ofertas/bonos?vence=${bonos.dias}`} iconoFinal="arrow-right">Ver los que vencen</${Boton}>`
        : html`<${AlDia}>Ningún bono vence en los próximos ${bonos.dias} días${bonos.vigentes ? ` (${pluralizar(bonos.vigentes, 'bono vigente', 'bonos vigentes')})` : ''}.</${AlDia}>`}
    </div>`}
  </section>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Coordinación
// ─────────────────────────────────────────────────────────────────────────────

/** Visitas de hoy con su estado en vivo. @param {{datos: any, alAbrir: (id: string) => void}} p */
export function VisitasHoy({ datos, alAbrir }) {
  const citas = datos.citas;
  const nueva = usarNuevas(citas.map((/** @type {any} */ c) => `${c.id}:${c.estado}`), 'cita');
  const realizadas = citas.filter((/** @type {any} */ c) => c.estado === 'realizada').length;
  const enCurso = citas.filter((/** @type {any} */ c) => ['en-camino', 'en-curso'].includes(c.estado)).length;
  return html`<section class="hoy-bloque hoy-bloque--principal" aria-labelledby="hoy-visitas">
    <${CabeceraBloque} id="hoy-visitas" titulo="Visitas de hoy" contador=${citas.length || null}
      detalle=${citas.length ? [enCurso && `${enCurso} en curso`, realizadas && `${realizadas} ${realizadas === 1 ? 'realizada' : 'realizadas'}`].filter(Boolean).join(', ') || 'Ninguna ha empezado todavía' : null}
      accion=${html`<${Boton} variante="discreto" tamano="sm" href=${`/servicios/agenda?vista=dia`} iconoFinal="arrow-right">Agenda del día</${Boton}>`} />
    ${citas.length
      ? html`<ul class="hoy-visitas" aria-live="polite">${citas.map((/** @type {any} */ c) => html`<li key=${c.id} class=${clases('hoy-visita', c.ahora && 'es-ahora', `hoy-visita--${c.estado}`, nueva(`${c.id}:${c.estado}`))}>
          <button type="button" class="hoy-visita__boton" onClick=${() => alAbrir(c.id)} aria-label=${`Abrir la visita de ${c.cliente?.nombre} a las ${formatoHora(c.inicio)}`}>
            <span class="hoy-visita__hora"><strong>${formatoHora(c.inicio)}</strong><span class="hoy-tenue">${formatoHora(c.fin)}</span></span>
            <span class="hoy-visita__cuerpo">
              <span class="hoy-fila__titulo">${c.cliente?.nombre}</span>
              <span class="hoy-fila__meta">${[c.tipoServicio, c.litros.length ? `${c.litros.join(' + ')} L` : null, c.barrio ?? c.zona].filter(Boolean).join(', ')}</span>
            </span>
            <span class="hoy-visita__tecnico"><${Avatar} nombre=${c.tecnico?.nombre ?? ''} tamano=${24} /><span>${c.tecnico ? nombreDePila(c.tecnico.nombre) : 'Sin técnico'}</span></span>
            <span class="hoy-visita__estado"><${ChipCita} estado=${c.estado} /></span>
          </button>
        </li>`)}</ul>`
      : html`<${AlDia} icono="calendar-check">${datos.habil ? 'No hay visitas agendadas para hoy.' : 'Hoy no es día hábil: no hay visitas.'}</${AlDia}>`}
  </section>`;
}

/** Pendientes de servicios para coordinación. @param {{datos: any, alAbrirCita: (id: string) => void}} p */
export function PendientesServicios({ datos, alAbrirCita }) {
  const s = datos.servicios;
  if (!s) return null;
  const inst = ahora(datos.ahora);
  const filas = [
    { clave: 'confirmar', icono: 'hourglass', titulo: 'Visitas por confirmar', detalle: 'próximos 7 días', total: s.porConfirmar.total, enlace: '/servicios/agenda',
      items: s.porConfirmar.elementos.map((/** @type {any} */ c) => ({ id: c.id, texto: c.cliente?.nombre, extra: `${formatoFecha(c.inicio, 'dia')}, ${formatoHora(c.inicio)}`, alPulsar: () => alAbrirCita(c.id) })), aldia: 'Todas las visitas próximas están confirmadas.' },
    { clave: 'solicitudes', icono: 'inbox', titulo: 'Solicitudes por agendar', total: s.solicitudes.total, enlace: '/servicios/solicitudes',
      items: s.solicitudes.elementos.map((/** @type {any} */ x) => ({ id: x.id, texto: x.cliente?.nombre, extra: `hace ${duracionCorta(diferenciaMinutos(x.creadoEn, inst))}` })), aldia: 'Nada por agendar.' },
    { clave: 'direcciones', icono: 'map-pin', titulo: 'Direcciones por verificar', total: s.direcciones.total, enlace: '/servicios/solicitudes', tono: s.direcciones.total ? 'aviso' : null,
      items: s.direcciones.elementos.map((/** @type {any} */ x) => ({ id: x.id, texto: x.cliente?.nombre, extra: 'su enlace no muestra cupos' })), aldia: 'Todas las direcciones están verificadas.' },
    { clave: 'espera', icono: 'list-ordered', titulo: 'Lista de espera', total: s.espera.total, enlace: '/servicios/espera',
      items: s.espera.elementos.map((/** @type {any} */ e) => ({ id: e.id, texto: e.cliente?.nombre, extra: e.estado === 'ofrecida' ? 'cupo ofrecido' : e.esperaDias ? `espera hace ${pluralizar(e.esperaDias, 'día')}` : 'desde hoy' })), aldia: 'Nadie espera un cupo.' },
    { clave: 'reportes', icono: 'clipboard-list', titulo: 'Reportes por enviar', total: s.reportes.total, enlace: '/servicios/reportes', tono: s.reportes.atrasados ? 'peligro' : null,
      detalle: s.reportes.atrasados ? `${s.reportes.atrasados} fuera de plazo` : null,
      items: s.reportes.elementos.map((/** @type {any} */ r) => ({ id: r.id, texto: r.cliente?.nombre, extra: r.atrasado ? 'fuera de plazo' : r.tecnico ? `de ${nombreDePila(r.tecnico.nombre)}` : '', href: `/servicios/reportes/${r.id}` })), aldia: 'Todos los reportes salieron a tiempo.' },
    { clave: 'encargos', icono: 'fish', titulo: 'Encargos de alimento vivo', detalle: s.encargos.cerrado ? 'pedido cerrado' : `cierra ${formatoRelativo(s.encargos.cierreEn, inst)}`, total: s.encargos.pedidos, enlace: '/servicios/encargos',
      items: s.encargos.clientes.map((/** @type {any} */ e) => ({ id: e.id, texto: e.cliente?.nombre, extra: `${e.cantidad} × ${e.producto ?? 'alimento vivo'}${e.aDomicilio ? ', a domicilio' : ''}` })), aldia: 'Sin encargos esta semana.' },
  ];
  return html`<section class="hoy-bloque" aria-labelledby="hoy-servicios">
    <${CabeceraBloque} id="hoy-servicios" titulo="Servicios por mover" />
    <ul class="hoy-pendientes">${filas.map((f) => html`<li key=${f.clave} class=${clases('hoy-pendiente', f.tono && `hoy-pendiente--${f.tono}`, !f.total && 'es-aldia')}>
      <a class="hoy-pendiente__cabeza" href=${`#${f.enlace}`}>
        <${Icono} nombre=${f.total ? f.icono : 'circle-check'} tamano=${20} />
        <span class="hoy-pendiente__titulo">${f.titulo}${f.detalle && html`<span class="hoy-tenue">${f.detalle}</span>`}</span>
        <strong class="hoy-pendiente__total">${f.total ? formatoNumero(f.total) : ''}</strong>
      </a>
      ${f.total
        ? html`<ul class="hoy-pendiente__items">${f.items.slice(0, 3).map((/** @type {any} */ it) => html`<li key=${it.id}>
            ${it.alPulsar ? html`<button type="button" class="hoy-nombre" onClick=${it.alPulsar}>${it.texto}</button>` : it.href ? html`<a class="hoy-nombre" href=${`#${it.href}`}>${it.texto}</a>` : html`<span>${it.texto}</span>`}
            <span class="hoy-tenue">${it.extra}</span></li>`)}</ul>`
        : html`<p class="hoy-pendiente__aldia">${f.aldia}</p>`}
    </li>`)}</ul>
  </section>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Administración
// ─────────────────────────────────────────────────────────────────────────────

/** Resumen compacto del negocio. @param {{datos: any}} p */
export function Negocio({ datos }) {
  const n = datos.negocio;
  if (!n) return null;
  return html`<section class="hoy-negocio" aria-labelledby="hoy-negocio">
    <div class="hoy-negocio__cabecera">
      <h2 class="hoy-bloque__titulo" id="hoy-negocio">Así va el negocio</h2>
      <span class="hoy-tenue">Del ${formatoFecha(n.periodo.desde, 'dia')} al ${formatoFecha(n.periodo.hasta, 'dia')}</span>
      <${Boton} variante="discreto" tamano="sm" href="/resultados" iconoFinal="arrow-right">Resumen completo</${Boton}>
    </div>
    <div class="hoy-negocio__cifras">${n.indicadores.map((/** @type {any} */ i) => html`<${Indicador} key=${i.clave} etiqueta=${i.etiqueta} valor=${i.valor} formato=${i.formato}
      variacion=${{ relativa: i.variacion.relativa, texto: i.variacion.texto }} serie=${i.serie} enlace=${i.enlace} />`)}</div>
  </section>`;
}

/** Lo que requiere a administración. @param {{datos: any}} p */
export function RequiereAtencion({ datos }) {
  const items = [
    ...datos.alertas.map((/** @type {any} */ a) => ({ clave: a.clave, tono: a.tono, icono: a.tono === 'peligro' ? 'plug-zap' : 'triangle-alert', titulo: a.titulo, detalle: a.detalle, enlace: a.enlace, accion: 'Revisar' })),
    ...datos.ofertasPorAprobar.map((/** @type {any} */ o) => ({ clave: o.id, tono: 'info', icono: 'megaphone', titulo: `Aprobar la oferta «${o.nombre}»`, detalle: `${o.creadaPor ? `La preparó ${nombreDePila(o.creadaPor.nombre)}` : 'Lista para revisar'}${o.destinatarios ? `, ${pluralizar(o.destinatarios, 'destinatario')}` : ''}`, enlace: `/ofertas/${o.id}`, accion: 'Revisar y aprobar' })),
    ...(datos.revisionPendiente ? [{ clave: 'revision', tono: 'neutro', icono: 'user-search', titulo: `${pluralizar(datos.revisionPendiente, 'caso', 'casos')} en Revisión de datos`, detalle: 'Ventas sin cliente, posibles duplicados y teléfonos por corregir', enlace: '/clientes/revisar', accion: 'Abrir', contador: datos.revisionPendiente }] : []),
  ];
  return html`<section class="hoy-bloque hoy-bloque--principal" aria-labelledby="hoy-requiere">
    <${CabeceraBloque} id="hoy-requiere" titulo="Requiere tu atención" contador=${items.length || null} />
    ${items.length
      ? html`<ul class="hoy-lista">${items.map((x) => html`<li key=${x.clave} class=${clases('hoy-fila', 'hoy-fila--alerta', `hoy-fila--${x.tono}`)} data-clave=${x.clave}>
          <span class="hoy-fila__icono" aria-hidden="true"><${Icono} nombre=${x.icono} tamano=${20} /></span>
          <div class="hoy-fila__cuerpo"><p class="hoy-fila__titulo"><span>${x.titulo}</span></p><p class="hoy-fila__meta">${x.detalle}</p></div>
          <div class="hoy-fila__lado"><${Boton} tamano="sm" href=${x.enlace} iconoFinal="arrow-right">${x.accion}</${Boton}></div>
        </li>`)}</ul>`
      : html`<${AlDia}>Todo al día: conexiones sin avisos, nada por aprobar ni por revisar.</${AlDia}>`}
  </section>`;
}

/** Actividad reciente del equipo. @param {{datos: any}} p */
export function Actividad({ datos }) {
  const lista = datos.actividad;
  const inst = ahora(datos.ahora);
  return html`<section class="hoy-bloque" aria-labelledby="hoy-actividad">
    <${CabeceraBloque} id="hoy-actividad" titulo="Actividad del equipo"
      accion=${html`<${Boton} variante="discreto" tamano="sm" href="/ajustes/actividad" iconoFinal="arrow-right">Registro</${Boton}>`} />
    ${lista.length
      ? html`<ul class="hoy-actividad">${lista.map((/** @type {any} */ e) => html`<li key=${e.id}>
          <${Avatar} nombre=${e.actor?.nombre ?? ''} tamano=${24} />
          <p><strong>${nombreDePila(e.actor?.nombre ?? '')}</strong> ${e.texto}${e.registro ? html`: <span>${e.registro}</span>` : ''}
            <span class="hoy-tenue"> ${formatoRelativo(e.instante, inst)}</span></p>
        </li>`)}</ul>`
      : html`<${AlDia}>Sin actividad reciente del equipo.</${AlDia}>`}
  </section>`;
}

