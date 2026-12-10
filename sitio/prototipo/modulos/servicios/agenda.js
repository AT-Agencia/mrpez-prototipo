// @ts-check
/**
 * `#/servicios/agenda` (PV-14): agenda semanal del equipo técnico con vista por día y por técnico,
 * ocupación en «línea de agua», bandeja «Por agendar» que se arrastra a la grilla, horas sin
 * disponibilidad rayadas, panel lateral de la visita y reprogramación por arrastre o con el teclado
 * (Espacio levanta, flechas eligen entre los horarios libres, Intro confirma, Escape cancela).
 *
 * Consulta del hash: semana (fecha), vista (semana|dia|tecnico), dia, tecnico, cita (panel abierto),
 * cliente (abre «Agendar visita» con ese cliente).
 */
import { html } from '../../app/html.js';
import { useState, useEffect, useRef, useMemo } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { navegar, construir } from '../../app/enrutador.js';
import { usarEstilos } from '../../app/estilos.js';
import {
  sumarDias, diaCivil, horaCivil, instante as instanteDe, aMs, compararInstantes, diferenciaMinutos, diaSemana,
} from '../../nucleo/tiempo.js';
import { formatoFecha, formatoHora, formatoPorcentaje, formatoNumero, pluralizar } from '../../nucleo/formato.js';
import {
  Boton, Segmentado, Selector, NivelAgua, Indicador, Aviso, Vacio, Esqueleto, ErrorCarga, Chip, Icono, Avatar,
} from '../../ui/index.js';
import { usarMovil } from '../../ui/util.js';
import {
  NavServicios, Cabecera, permite, hoy, ahora, semanaDe, textoSemana, textoCupo, ESTADOS_CITA, rolActual,
} from './comun.js';
import { PanelCita } from './panel-cita.js';
import { DialogoAgendar, DialogoReprogramar } from './dialogos.js';

const CAMBIABLES = ['reservada', 'confirmada'];
const DIAS_JORNADA = ['dom', 'lun', 'mar', 'mie', 'jue', 'vie', 'sab'];
const minutosDe = (/** @type {string} */ hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const hhmm = (/** @type {number} */ min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const claveCupo = (/** @type {string} */ tecnicoId, /** @type {string} */ inicio) => `${tecnicoId}|${aMs(inicio)}`;
/** «8 a. m.» para la regla de horas. */
const etiquetaHora = (/** @type {number} */ min) => { const h = Math.floor(min / 60); return `${h % 12 || 12} ${h < 12 ? 'a. m.' : 'p. m.'}`; };
/** «8:00» o «2:30» dentro de la tarjeta (la franja la da la posición). */
const horaCorta = (/** @type {string} */ inst) => { const [h, m] = horaCivil(inst).split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')}`; };
/** «Leonardo F.» para la vista semanal; las empresas, completas. */
const nombreEnGrilla = (/** @type {string} */ n = '') => { const p = n.split(' '); return p.length > 1 && !/S\.A\.S|Ltda|S\.A\./.test(n) ? `${p[0]} ${p[1][0]}.` : n; };
const primerNombre = (/** @type {any} */ t) => String(t?.nombre ?? '').split(' ')[0];

export default function Agenda({ consulta = {} }) {
  usarEstilos(import.meta.url, './servicios.css');
  const movil = usarMovil();
  const q = consulta;
  const tecnicoSesion = rolActual() === 'tecnico';
  const base = q.semana || q.dia || hoy();
  const { lunes } = semanaDe(base);
  const vista = q.vista || (movil ? 'dia' : 'semana');
  const consultaSemana = usarConsulta('agenda.semana', { desde: lunes });
  const datos = consultaSemana.datos.value;
  const puedeAgendar = permite('servicios.agendar');

  const [panel, setPanel] = useState(/** @type {string|null} */ (q.cita || null));
  const [agendar, setAgendar] = useState(/** @type {any} */ (q.cliente ? { clienteId: q.cliente } : null));
  const [mover, setMover] = useState(/** @type {any} */ (null)); // {cita, destino}
  const [arrastre, setArrastre] = useState(/** @type {any} */ (null)); // {tipo:'cita'|'solicitud', item, validos:Set|null}
  const [sobre, setSobre] = useState(/** @type {string|null} */ (null));
  const [teclado, setTeclado] = useState(/** @type {any} */ (null)); // {cita, lista, i}
  // Visita que debe recibir el foco cuando llegue la semana recargada. Tras mover una visita, su
  // botón cambia de carril al recargar: enfocarlo antes lo perdía y cortaba el movimiento con teclado.
  const focoPendiente = useRef(/** @type {string|null} */ (null));
  useEffect(() => {
    const id = focoPendiente.current;
    if (!id || !datos) return;
    focoPendiente.current = null;
    document.querySelector(`[data-cita="${id}"]`)?.focus();
  }, [datos]);
  const [anuncio, setAnuncio] = useState('');
  const [recien, setRecien] = useState(/** @type {string|null} */ (null));
  useEffect(() => { setPanel(q.cita || null); }, [q.cita]);
  useEffect(() => { if (q.cliente) setAgendar({ clienteId: q.cliente }); }, [q.cliente]);

  const ir = (cambios) => {
    const s = { ...q, ...cambios };
    for (const k of Object.keys(s)) if (s[k] === '' || s[k] == null) delete s[k];
    navegar(construir('/servicios/agenda', {}, s), { reemplazar: true });
  };

  // ── Datos derivados ──────────────────────────────────────────────────────
  const tecnicos = datos?.tecnicos ?? [];
  const dias = useMemo(() => {
    if (!datos) return [];
    const todos = Array.from({ length: 7 }, (_, i) => sumarDias(datos.desde, i));
    return todos.filter((d) => diaSemana(d) !== 'dom' || datos.disponibilidad.some((x) => x.tipo === 'disponible' && diaCivil(x.inicio) === d) || datos.citas.some((c) => diaCivil(c.inicio) === d));
  }, [datos]);
  const diaElegido = q.dia && dias.includes(q.dia) ? q.dia : dias.includes(hoy()) ? hoy() : dias[0];
  const tecnicoElegido = tecnicos.find((t) => t.id === q.tecnico) ?? tecnicos[0];

  /** Columnas según la vista: cada una con su día y sus carriles (técnicos). */
  const columnas = !datos ? [] : vista === 'dia'
    ? [{ dia: diaElegido, carriles: tecnicos }]
    : vista === 'tecnico' && tecnicoElegido
      ? dias.map((d) => ({ dia: d, carriles: [tecnicoElegido] }))
      : dias.map((d) => ({ dia: d, carriles: tecnicos }));

  // Rango horario de la grilla.
  const rango = useMemo(() => {
    let ini = 8 * 60; let fin = 18 * 60;
    const jornada = datos?.jornada ?? {};
    for (const franjas of Object.values(jornada)) for (const [a, b] of /** @type {any[]} */ (franjas)) { ini = Math.min(ini, minutosDe(a)); fin = Math.max(fin, minutosDe(b)); }
    for (const c of datos?.citas ?? []) { ini = Math.min(ini, minutosDe(horaCivil(c.inicio))); fin = Math.max(fin, minutosDe(horaCivil(c.fin)) || 24 * 60); }
    return { ini: Math.floor(ini / 60) * 60, fin: Math.ceil(fin / 60) * 60 };
  }, [datos]);
  const pxMin = movil ? 1 : 1.1;
  const alto = (rango.fin - rango.ini) * pxMin;
  const y = (/** @type {string} */ inst) => (minutosDe(horaCivil(inst)) - rango.ini) * pxMin;
  const paso = datos?.cupoCadaMin ?? 30;

  // ── Arrastre y teclado ──────────────────────────────────────────────────
  async function cargarValidos(tipo, item) {
    const entrada = tipo === 'cita'
      ? { citaId: item.id, desde: datos.desde, hasta: datos.hasta, tecnicoId: permite('servicios.reasignar') ? null : item.tecnicoId }
      : { tipoServicioId: item.tipoServicioId, acuarioIds: item.acuarioIds, zonaId: item.cliente?.zonaId ?? null, desde: datos.desde, hasta: datos.hasta };
    const r = await api.agenda.cupos(entrada);
    return r.ok ? r.datos.filter((c) => compararInstantes(c.inicio, ahora()) > 0) : [];
  }

  const empezarArrastre = async (e, tipo, item) => {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', item.id);
    setArrastre({ tipo, item, validos: null });
    const lista = await cargarValidos(tipo, item);
    setArrastre((a) => (a && a.item.id === item.id ? { ...a, validos: new Set(lista.map((c) => claveCupo(c.tecnicoId, c.inicio))), lista } : a));
  };
  const terminarArrastre = () => { setArrastre(null); setSobre(null); };

  /** Suelta sobre una ranura: abre la confirmación (cita) o el diálogo de agendar (solicitud). */
  const soltar = (tecnicoId, inicio) => {
    const a = arrastre;
    terminarArrastre();
    if (!a?.validos?.has(claveCupo(tecnicoId, inicio))) return;
    const cupo = a.lista.find((c) => claveCupo(c.tecnicoId, c.inicio) === claveCupo(tecnicoId, inicio));
    if (a.tipo === 'cita') setMover({ cita: a.item, destino: cupo });
    else setAgendar({ solicitud: a.item, cupo });
  };

  const anunciarCupo = (lista, i) => {
    const c = lista[i];
    setAnuncio(`${formatoFecha(c.inicio, 'larga')}, ${formatoHora(c.inicio)} con ${primerNombre(tecnicos.find((t) => t.id === c.tecnicoId))}. Horario ${i + 1} de ${lista.length}. Intro para mover, Escape para cancelar.`);
  };

  const teclaCita = async (e, cita) => {
    const movible = puedeAgendar && CAMBIABLES.includes(cita.estado);
    if (!teclado || teclado.cita.id !== cita.id) {
      if (e.key === ' ' && movible) {
        e.preventDefault();
        setAnuncio('Buscando horarios libres…');
        const lista = await cargarValidos('cita', cita);
        if (!lista.length) { setAnuncio('No hay otros horarios libres esta semana. Usa Reprogramar en el panel para buscar en otras fechas.'); return; }
        const actual = lista.findIndex((c) => compararInstantes(c.inicio, cita.inicio) >= 0);
        const i = actual < 0 ? 0 : actual;
        setTeclado({ cita, lista, i });
        setAnuncio(`Visita de ${cita.cliente?.nombre} levantada. Usa las flechas para elegir un horario libre.`);
        setTimeout(() => anunciarCupo(lista, i), 600);
      }
      return;
    }
    const { lista } = teclado;
    let i = teclado.i;
    if (e.key === 'Escape') { e.preventDefault(); setTeclado(null); setAnuncio('Movimiento cancelado. La visita sigue donde estaba.'); return; }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setTeclado(null); setMover({ cita, destino: lista[i] }); return; }
    if (e.key === 'ArrowDown') i = Math.min(lista.length - 1, i + 1);
    else if (e.key === 'ArrowUp') i = Math.max(0, i - 1);
    else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const dia = diaCivil(lista[i].inicio);
      if (e.key === 'ArrowRight') { const j = lista.findIndex((c) => diaCivil(c.inicio) > dia); if (j >= 0) i = j; }
      else { const anteriores = lista.filter((c) => diaCivil(c.inicio) < dia); if (anteriores.length) { const d = diaCivil(anteriores[anteriores.length - 1].inicio); i = lista.findIndex((c) => diaCivil(c.inicio) === d); } }
    } else return;
    e.preventDefault();
    setTeclado({ ...teclado, i });
    anunciarCupo(lista, i);
  };
  const objetivoTeclado = teclado ? claveCupo(teclado.lista[teclado.i].tecnicoId, teclado.lista[teclado.i].inicio) : null;

  // ── Piezas ───────────────────────────────────────────────────────────────
  const reglas = [];
  for (let m = rango.ini; m <= rango.fin; m += 60) reglas.push(m);

  /** Carril de un técnico en un día. */
  const Carril = ({ dia, tecnico }) => {
    const festivo = datos.festivos.find((f) => f.fecha === dia);
    const bloques = datos.disponibilidad.filter((d) => d.tecnicoId === tecnico.id && diaCivil(d.inicio) === dia);
    const citas = datos.citas.filter((c) => c.tecnicoId === tecnico.id && diaCivil(c.inicio) === dia);
    const ranuras = [];
    for (const b of bloques.filter((x) => x.tipo === 'disponible')) {
      for (let m = minutosDe(horaCivil(b.inicio)); m + paso <= minutosDe(horaCivil(b.fin)); m += paso) {
        const inicio = instanteDe(dia, hhmm(m));
        if (bloques.some((x) => x.tipo === 'bloqueo' && compararInstantes(x.inicio, inicio) <= 0 && compararInstantes(inicio, x.fin) < 0)) continue;
        ranuras.push(inicio);
      }
    }
    const pasado = (inicio) => compararInstantes(inicio, ahora()) <= 0;
    // Durante el arrastre se muestran todas las ranuras de la jornada (válidas e inválidas).
    const ranurasArrastre = [];
    if (arrastre || teclado) {
      for (let m = rango.ini; m < rango.fin; m += paso) ranurasArrastre.push(instanteDe(dia, hhmm(m)));
    }
    const nombreTecnico = primerNombre(tecnico);
    return html`<div class=${'srv-carril' + (festivo ? ' es-festivo' : '')} style=${`height:${alto}px`}
      role="group" aria-label=${`${nombreTecnico}, ${formatoFecha(dia, 'larga')}`}>
      ${bloques.map((b) => html`<div key=${b.id} class=${'srv-bloque srv-bloque--' + b.tipo}
        style=${`top:${y(b.inicio)}px;height:${Math.max(4, diferenciaMinutos(b.inicio, b.fin) * pxMin)}px`}
        title=${b.tipo === 'bloqueo' ? `No disponible${b.motivo ? `: ${b.motivo}` : ''}` : undefined}>
        ${b.tipo === 'bloqueo' && html`<span class="srv-bloque__motivo">${b.motivo || 'No disponible'}</span>`}
      </div>`)}
      ${puedeAgendar && !arrastre && !teclado && ranuras.filter((r) => !pasado(r)).map((r) => html`<button key=${r} type="button" tabindex="-1" class="srv-ranura"
        style=${`top:${y(r)}px;height:${paso * pxMin}px`}
        aria-label=${`Agendar ${formatoFecha(r, 'larga')} a las ${formatoHora(r)} con ${nombreTecnico}`}
        onClick=${() => setAgendar({ cupo: { inicio: r, tecnicoId: tecnico.id } })}>
        <span class="srv-ranura__texto">${vista === 'dia' ? formatoHora(r) : horaCorta(r)}</span>
      </button>`)}
      ${(arrastre || teclado) && ranurasArrastre.map((r) => {
        const clave = claveCupo(tecnico.id, r);
        const validos = arrastre ? arrastre.validos : new Set(teclado.lista.map((c) => claveCupo(c.tecnicoId, c.inicio)));
        const valido = validos?.has(clave);
        const cargando = arrastre && !arrastre.validos;
        return html`<div key=${clave} class=${['srv-destino', cargando ? '' : valido ? 'es-valido' : 'es-invalido', sobre === clave && 'es-sobre', objetivoTeclado === clave && 'es-objetivo'].filter(Boolean).join(' ')}
          style=${`top:${y(r)}px;height:${paso * pxMin}px`}
          title=${cargando ? 'Buscando horarios libres…' : valido ? `Libre: ${formatoHora(r)}` : 'No cabe: se cruza con otra visita, el traslado o está fuera del horario'}
          onDragOver=${(e) => { if (valido) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (sobre !== clave) setSobre(clave); } }}
          onDragLeave=${() => { if (sobre === clave) setSobre(null); }}
          onDrop=${(e) => { e.preventDefault(); soltar(tecnico.id, r); }}>
          ${(sobre === clave || objetivoTeclado === clave) && html`<span class="srv-destino__hora">${formatoHora(r)}</span>`}
        </div>`;
      })}
      ${citas.map((c) => {
        const movible = puedeAgendar && CAMBIABLES.includes(c.estado);
        const e = ESTADOS_CITA[c.estado];
        const levantada = (arrastre?.tipo === 'cita' && arrastre.item.id === c.id) || teclado?.cita.id === c.id;
        const conflicto = datos.conflictos.some((x) => x.citaId === c.id);
        const altoCita = Math.max(28, diferenciaMinutos(c.inicio, c.fin) * pxMin - 2);
        return html`<button key=${c.id} type="button" data-cita=${c.id}
          class=${['srv-cita', `srv-cita--${c.estado}`, levantada && 'es-levantada', recien === c.id && 'es-recien', conflicto && 'tiene-conflicto', altoCita < 56 && 'es-corta'].filter(Boolean).join(' ')}
          style=${`top:${y(c.inicio)}px;height:${altoCita}px`}
          draggable=${movible ? 'true' : 'false'}
          aria-describedby=${movible ? 'srv-ayuda-mover' : undefined}
          aria-label=${`${formatoHora(c.inicio)} a ${formatoHora(c.fin)}, ${c.cliente?.nombre}, ${c.tipoServicio?.nombre}, ${e?.texto}${conflicto ? ', con conflicto' : ''}`}
          onClick=${() => { if (!teclado) ir({ cita: c.id }); }}
          onKeyDown=${(ev) => teclaCita(ev, c)}
          onBlur=${() => { if (teclado?.cita.id === c.id) { setTeclado(null); } }}
          onDragStart=${(ev) => movible && empezarArrastre(ev, 'cita', c)}
          onDragEnd=${terminarArrastre}>
          <span class="srv-cita__hora">${vista === 'dia' ? formatoHora(c.inicio) : horaCorta(c.inicio)}${c.estado === 'reservada' && html` <${Icono} nombre="hourglass" tamano=${16} etiqueta="Por confirmar" />`}${conflicto && html` <${Icono} nombre="triangle-alert" tamano=${16} etiqueta="Conflicto" />`}</span>
          <span class="srv-cita__cliente">${vista === 'dia' ? c.cliente?.nombre : nombreEnGrilla(c.cliente?.nombre)}</span>
          <span class="srv-cita__detalle">${c.tipoServicio?.tipo === 'mantenimiento' ? c.acuarios.map((a) => `${a.litros ?? '?'} L`).join(' + ') : c.tipoServicio?.nombre}${c.zona ? ` · ${c.zona.nombre}` : ''}</span>
        </button>`;
      })}
      ${dia === hoy() && minutosDe(horaCivil(ahora())) > rango.ini && minutosDe(horaCivil(ahora())) < rango.fin && html`<span class="srv-ahora" style=${`top:${y(ahora())}px`} aria-hidden="true"></span>`}
    </div>`;
  };

  const Grilla = () => {
    const variosCarriles = columnas[0]?.carriles.length > 1;
    return html`<div class=${'srv-grilla' + (vista === 'dia' ? ' srv-grilla--dia' : '')} style=${`--srv-columnas:${columnas.length};--srv-carriles:${columnas[0]?.carriles.length ?? 1}`}>
      <div class="srv-grilla__horas" aria-hidden="true" style=${`height:${alto}px`}>
        ${reglas.map((m) => html`<span key=${m} style=${`top:${(m - rango.ini) * pxMin}px`}>${etiquetaHora(m)}</span>`)}
      </div>
      ${columnas.map((col) => {
        const festivo = datos.festivos.find((f) => f.fecha === col.dia);
        return html`<section key=${col.dia} class=${'srv-columna' + (col.dia === hoy() ? ' es-hoy' : '')} aria-label=${formatoFecha(col.dia, 'larga')}>
          <header class="srv-columna__cabecera">
            ${vista === 'dia'
              ? html`<span class="srv-columna__dia">${formatoFecha(col.dia, 'larga')}</span>`
              : html`<a class="srv-columna__dia" href=${'#' + construir('/servicios/agenda', {}, { ...q, vista: 'dia', dia: col.dia, cita: '' })}
                  aria-label=${`Ver el ${formatoFecha(col.dia, 'larga')} por técnico`}>${formatoFecha(col.dia, 'dia')}</a>`}
            ${variosCarriles && html`<span class="srv-columna__carriles">
              ${col.carriles.map((t) => html`<span key=${t.id} class="srv-columna__tecnico" title=${t.nombre}>${vista === 'dia' ? t.nombre : t.iniciales ?? primerNombre(t)}</span>`)}
            </span>`}
          </header>
          <div class="srv-columna__cuerpo" style=${`background-size: 100% ${60 * pxMin}px`}>
            ${festivo && html`<span class="srv-columna__festivo"><${Icono} nombre="calendar-x" tamano=${16} />Festivo: ${festivo.nombre}</span>`}
            ${col.carriles.map((t) => Carril({ dia: col.dia, tecnico: t }))}
          </div>
        </section>`;
      })}
    </div>`;
  };

  /** Bandeja lateral «Por agendar». */
  const Bandeja = () => {
    const lista = movil ? datos.porAgendar.slice(0, 5) : datos.porAgendar;
    return html`<aside class="srv-bandeja" aria-labelledby="srv-bandeja-titulo">
      <header class="srv-bandeja__cabecera">
        <h2 id="srv-bandeja-titulo" class="srv-bandeja__titulo">Por agendar</h2>
        <span class="srv-tenue">${datos.resumen.porAgendar}</span>
      </header>
      <p class="srv-tenue srv-bandeja__ayuda">${movil ? 'Toca una solicitud para elegir el horario.' : 'Arrastra una solicitud a un horario libre o tócala para elegirlo.'}</p>
      ${!lista.length ? html`<${Vacio} ilustracion="burbujas" titulo="Nada por agendar" texto="Las solicitudes nuevas aparecen aquí." compacto />`
        : html`<ul class="srv-bandeja__lista">
          ${lista.map((s) => {
            const elegible = s.elegibilidad.estado === 'elegible';
            return html`<li key=${s.id}>
              <button type="button" class=${'srv-solicitud' + (arrastre?.item?.id === s.id ? ' es-levantada' : '')}
                draggable=${puedeAgendar && elegible ? 'true' : 'false'}
                onDragStart=${(e) => empezarArrastre(e, 'solicitud', s)} onDragEnd=${terminarArrastre}
                onClick=${() => puedeAgendar ? setAgendar({ solicitud: s }) : navegar('/servicios/solicitudes')}>
                ${puedeAgendar && elegible && !movil && html`<${Icono} nombre="grip-vertical" tamano=${16} />`}
                <span class="srv-solicitud__textos">
                  <strong>${s.cliente?.nombre}</strong>
                  <span class="srv-tenue">${s.tipoServicio?.nombre}${s.acuarios.length ? ` · ${s.acuarios.map((a) => `${a.litros ?? '?'} L`).join(' + ')}` : ''}</span>
                  <span class="srv-solicitud__chips">
                    ${!elegible && html`<${Chip} tono="aviso" icono="map-pin">${s.elegibilidad.texto}</${Chip}>`}
                    ${s.beneficio && html`<${Chip} tono="exito" icono="gift">Incluido</${Chip}>`}
                    ${s.antiguedad >= 7 && html`<span class="srv-tenue">Hace ${s.antiguedad} días</span>`}
                  </span>
                </span>
              </button>
            </li>`;
          })}
        </ul>`}
      ${datos.resumen.porAgendar > lista.length && html`<a class="srv-enlace" href="#/servicios/solicitudes">Ver las ${datos.resumen.porAgendar} solicitudes<${Icono} nombre="arrow-right" tamano=${16} /></a>`}
    </aside>`;
  };

  // ── Página ───────────────────────────────────────────────────────────────
  const cuerpo = () => {
    if (consultaSemana.estado.value === 'error' && !datos) return html`<${ErrorCarga} mensaje=${consultaSemana.error.value?.mensaje} alReintentar=${() => consultaSemana.recargar()} />`;
    if (!datos) return html`<${Esqueleto} forma="indicadores" /><${Esqueleto} forma="tabla" filas=${8} />`;
    const r = datos.resumen;
    const variacion = r.ocupacionAnterior != null ? Math.round((r.ocupacion - r.ocupacionAnterior) * 100) : null;
    const sinCargar = datos.sinCargar.map((x) => ({ ...x, tecnico: tecnicos.find((t) => t.id === x.tecnicoId) }));
    return html`
      <section class="srv-indicadores" aria-label="Indicadores de la semana">
        <div class="srv-indicadores__agua">
          <${NivelAgua} valor=${r.ocupacion} etiqueta="Ocupación del equipo"
            texto=${`${formatoNumero(r.horasReservadas, 1)} de ${formatoNumero(r.horasDisponibles, 1)} horas reservadas${variacion != null ? ` · ${variacion >= 0 ? '+' : ''}${variacion} puntos frente a la semana anterior` : ''}`} />
          ${tecnicos.length > 1 && html`<ul class="srv-indicadores__tecnicos">
            ${tecnicos.map((t) => html`<li key=${t.id}>
              <${NivelAgua} tamano="sm" valor=${datos.ocupacion[t.id] ?? 0} etiqueta=${t.nombre} />
            </li>`)}
          </ul>`}
        </div>
        <${Indicador} etiqueta="Visitas" valor=${r.citas} formato="numero" />
        <${Indicador} etiqueta="Por confirmar" valor=${r.porConfirmar} formato="numero" tono=${r.porConfirmar ? 'aviso' : 'normal'} />
        ${!tecnicoSesion && html`<${Indicador} etiqueta="Por agendar" valor=${r.porAgendar} formato="numero" enlace="/servicios/solicitudes" />`}
      </section>
      ${r.sobrecarga && html`<${Aviso} tono="aviso" titulo="Semana casi llena">La ocupación pasa del ${formatoPorcentaje(r.umbralSobrecarga)}. Revisa la disponibilidad o mueve visitas a la semana siguiente.</${Aviso}>`}
      ${sinCargar.length > 0 && html`<${Aviso} tono="aviso" titulo="Disponibilidad sin cargar"
        accion=${permite('servicios.disponibilidad') ? { etiqueta: 'Cargar disponibilidad', href: construir('/servicios/disponibilidad', {}, { semana: datos.desde, tecnico: sinCargar[0].tecnicoId }) } : undefined}>
        ${sinCargar.map((x) => `${primerNombre(x.tecnico)}: ${x.dias.map((d) => formatoFecha(d, 'dia')).join(', ')}`).join('. ')}. Esos días no se ofrecen horarios.
      </${Aviso}>`}
      ${datos.conflictos.length > 0 && html`<${Aviso} tono="peligro" titulo=${pluralizar(datos.conflictos.length, 'visita con conflicto', 'visitas con conflicto')}>
        ${datos.conflictos.slice(0, 3).map((x) => { const c = datos.citas.find((k) => k.id === x.citaId); return c ? `${c.cliente?.nombre} (${textoCupo(c.inicio)}): ${x.texto}` : x.texto; }).join(' ')}
      </${Aviso}>`}

      <div class="srv-barra">
        <div class="srv-barra__semana">
          <${Boton} soloIcono icono="chevron-left" etiqueta="Semana anterior" alPulsar=${() => ir({ semana: sumarDias(datos.desde, -7), dia: vista === 'dia' ? sumarDias(diaElegido, -7) : '', cita: '' })} />
          <${Boton} soloIcono icono="chevron-right" etiqueta="Semana siguiente" alPulsar=${() => ir({ semana: sumarDias(datos.desde, 7), dia: vista === 'dia' ? sumarDias(diaElegido, 7) : '', cita: '' })} />
          <${Boton} variante="discreto" alPulsar=${() => ir({ semana: '', dia: '', cita: '' })} deshabilitado=${datos.desde === semanaDe(hoy()).lunes && (vista !== 'dia' || diaElegido === hoy())}>Hoy</${Boton}>
        </div>
        ${!tecnicoSesion && html`<${Segmentado} etiqueta="Forma de ver la agenda" valor=${vista} alCambiar=${(v) => ir({ vista: v })}
          opciones=${[...(movil ? [] : [{ valor: 'semana', etiqueta: 'Semana' }]), { valor: 'dia', etiqueta: 'Por día' }, { valor: 'tecnico', etiqueta: 'Por técnico' }]} />`}
        ${vista === 'tecnico' && tecnicos.length > 1 && html`<div class="srv-barra__selector"><${Selector} etiqueta="Técnico" valor=${tecnicoElegido?.id} alCambiar=${(v) => ir({ tecnico: v })}
          opciones=${tecnicos.map((t) => ({ valor: t.id, etiqueta: t.nombre }))} /></div>`}
      </div>
      ${vista === 'dia' && html`<nav class="srv-dias" aria-label="Días de la semana">
        ${dias.map((d) => html`<a key=${d} href=${'#' + construir('/servicios/agenda', {}, { ...q, vista: 'dia', dia: d, cita: '' })}
          class=${'srv-dias__dia' + (d === diaElegido ? ' es-activo' : '')} aria-current=${d === diaElegido ? 'date' : undefined}>
          <span>${formatoFecha(d, 'dia').split(' ')[0]}</span><strong>${Number(d.slice(8, 10))}</strong>
          <span class="srv-dias__conteo">${datos.citas.filter((c) => diaCivil(c.inicio) === d).length || ''}</span>
        </a>`)}
      </nav>`}

      <p id="srv-ayuda-mover" class="sr-only">Para mover la visita, pulsa Espacio y elige otro horario con las flechas.</p>
      <p class="sr-only" aria-live="assertive">${anuncio}</p>
      <div class=${'srv-agenda' + (!tecnicoSesion ? ' con-bandeja' : '')}>
        <div class="srv-agenda__grilla">
          ${!tecnicos.length ? html`<${Vacio} ilustracion="manguera" titulo="No hay técnicos activos" texto="Activa a alguien del equipo técnico en Ajustes para ver su agenda." />`
            : !datos.citas.length && !datos.disponibilidad.length ? html`<${Vacio} ilustracion="pecera" titulo="Semana sin disponibilidad ni visitas"
              texto="Carga la disponibilidad del equipo para empezar a ofrecer horarios."
              accion=${permite('servicios.disponibilidad') ? { etiqueta: 'Cargar disponibilidad', href: construir('/servicios/disponibilidad', {}, { semana: datos.desde }) } : undefined} />`
              : Grilla()}
          <ul class="srv-leyenda" aria-label="Leyenda">
            <li><span class="srv-leyenda__muestra srv-leyenda__muestra--libre"></span>Disponible</li>
            <li><span class="srv-leyenda__muestra srv-leyenda__muestra--sin"></span>Sin disponibilidad o bloqueado</li>
            <li><span class="srv-leyenda__muestra srv-leyenda__muestra--reservada"></span>Por confirmar</li>
            <li><span class="srv-leyenda__muestra srv-leyenda__muestra--confirmada"></span>Confirmada</li>
          </ul>
        </div>
        ${!tecnicoSesion && Bandeja()}
      </div>`;
  };

  return html`<div class="srv-pagina">
    <${Cabecera} titulo="Agenda"
      descripcion=${datos ? `Semana del ${textoSemana(datos.desde)} · ${pluralizar(datos.resumen.citas, 'visita', 'visitas')}` : 'Visitas del equipo técnico'}
      acciones=${puedeAgendar && html`<${Boton} variante="principal" icono="calendar-plus" alPulsar=${() => setAgendar({})}>Agendar visita</${Boton}>`} />
    <${NavServicios} activa="agenda" contadores=${{ solicitudes: datos?.resumen.porAgendar }} />
    ${cuerpo()}
    <${PanelCita} citaId=${panel} tecnicos=${tecnicos} alCerrar=${() => ir({ cita: '' })} />
    ${agendar && html`<${DialogoAgendar} abierto=${true} cupo=${agendar.cupo ?? null} solicitud=${agendar.solicitud ?? null} clienteId=${agendar.clienteId ?? null}
      alCerrar=${(cita) => { setAgendar(null); if (q.cliente) ir({ cliente: '' }); if (cita) { setRecien(cita.id); setTimeout(() => setRecien(null), 900); } }} />`}
    ${mover && html`<${DialogoReprogramar} abierto=${true} cita=${mover.cita} destino=${mover.destino} tecnicos=${tecnicos}
      alCerrar=${(hecho) => { const id = mover.cita.id; setMover(null); if (hecho) { setRecien(id); setTimeout(() => setRecien(null), 900); setAnuncio('Visita movida. Le avisamos al cliente.'); focoPendiente.current = id; consultaSemana.recargar(); } else setTimeout(() => document.querySelector(`[data-cita="${id}"]`)?.focus(), 50); }} />`}
  </div>`;
}
