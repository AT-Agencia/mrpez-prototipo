// @ts-check
/**
 * `#/ofertas/nueva` (PV-13): oferta nueva en cuatro pasos — audiencia, mensaje, envío y revisión —
 * con el conteo en vivo, las exclusiones explicadas, el siguiente momento permitido por el horario
 * legal, el reparto por el límite diario de la conexión, el grupo de control y el costo estimado.
 * Atención la envía a aprobación; Administración puede aprobarla y programarla desde aquí.
 *
 * Consulta del hash: segmento (audiencia inicial), id (editar un borrador), paso.
 */
import { html } from '../../app/html.js';
import { useState, useEffect, useMemo } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { navegar } from '../../app/enrutador.js';
import { usarEstilos } from '../../app/estilos.js';
import { sumarDias, instante, diaCivil } from '../../nucleo/tiempo.js';
import { formatoPesos, formatoNumero, formatoFecha, pluralizar } from '../../nucleo/formato.js';
import {
  Boton, Segmentado, Selector, Campo, Interruptor, Aviso, Vacio, Esqueleto, Icono, Burbuja, ParesValor, notificar,
} from '../../ui/index.js';
import { Cabecera, ErrorConsulta, permite, fechaHora, EXCLUSIONES, ahora, hoy } from './comun.js';
import { Condiciones, usarCatalogos, describirRegla, condicionesDe, condicionCompleta } from './condiciones.js';
import { mensajeMuestra } from './detalle.js';

const PASOS = [
  { id: 1, titulo: 'Audiencia', texto: 'A quién le llega' },
  { id: 2, titulo: 'Mensaje', texto: 'Qué les dice' },
  { id: 3, titulo: 'Envío', texto: 'Cuándo sale' },
  { id: 4, titulo: 'Revisión', texto: 'Confirmar' },
];
/** Variables que pone el sistema para cada cliente o bono. */
const AUTOMATICAS = ['nombre', 'porcentaje', 'codigo', 'vence'];
/** Plantillas de los seguimientos automáticos: no sirven para una oferta puntual. */
const DE_SEGUIMIENTO = ['cumpleanos', 'aniversario-acuario', 'invitacion-repetir', 'invitacion-repetir-recordatorio', 'reposicion', 'reactivacion'];
const ETIQUETAS_VARIABLE = { categoria: 'Producto o categoría que se ofrece', producto: 'Producto', acuario: 'Acuario' };

export default function NuevaOferta({ consulta = {} }) {
  usarEstilos(import.meta.url, './ofertas.css');
  if (!permite('ofertas.crear')) {
    return html`<div class="ofe-pagina"><${Cabecera} titulo="Nueva oferta" />
      <${Vacio} ilustracion="pez-roca" titulo="Tu rol no puede crear ofertas" texto="Si lo necesitas, pídele acceso a Administración." /></div>`;
  }
  if (consulta.id) return html`<${EditarOferta} key=${consulta.id} id=${consulta.id} />`;
  return html`<${Asistente} key="nueva" oferta=${null} segmentoInicial=${consulta.segmento ?? null} />`;
}

/** @param {{id: string}} p */
function EditarOferta({ id }) {
  const existente = usarConsulta('ofertas.obtener', { id });
  if (existente.estado.value === 'error' && !existente.datos.value) {
    return html`<div class="ofe-pagina"><${Cabecera} titulo="Editar oferta" /><${ErrorConsulta} consulta=${existente} /></div>`;
  }
  const oferta = existente.datos.value?.oferta;
  if (!oferta) return html`<div class="ofe-pagina"><${Cabecera} titulo="Editar oferta" /><${Esqueleto} forma="tarjeta" /></div>`;
  if (!['borrador', 'por-aprobar'].includes(oferta.estado)) {
    return html`<div class="ofe-pagina"><${Cabecera} titulo="Editar oferta" />
      <${Vacio} ilustracion="pez-roca" titulo="Esta oferta ya no se puede editar" texto="Ya se aprobó o terminó. Puedes pausarla o cancelarla desde su detalle." accion=${{ etiqueta: 'Ver la oferta', href: `#/ofertas/${oferta.id}` }} />
    </div>`;
  }
  return html`<${Asistente} oferta=${oferta} segmentoInicial=${null} />`;
}

/** @param {{oferta: any, segmentoInicial: string|null}} p */
function Asistente({ oferta, segmentoInicial }) {
  const catalogos = usarCatalogos();
  const segmentos = usarConsulta('segmentos.listar', {});
  const plantillas = usarConsulta('plantillas.listar', { porPagina: 200 });
  const ajustes = usarConsulta('ajustes.listar', {});
  const controlDefecto = (/** @type {any[]} */ (ajustes.datos.value ?? [])).find((a) => a.definicion?.clave === 'ofertas.grupoControlPct')?.valor ?? 0;

  const [paso, setPaso] = useState(1);
  const [nombre, setNombre] = useState(oferta?.nombre ?? '');
  const [modo, setModo] = useState(oferta?.regla && !oferta?.segmentoId ? 'condiciones' : 'segmento');
  const [segmentoId, setSegmentoId] = useState(oferta?.segmentoId ?? segmentoInicial ?? null);
  const [regla, setRegla] = useState(oferta?.regla ?? { y: [] });
  const [plantillaId, setPlantillaId] = useState(oferta?.plantillaId || null);
  const [variables, setVariables] = useState(/** @type {Record<string, string>} */ (oferta?.variables ?? {}));
  const [bono, setBono] = useState(oferta?.bonoPorcentaje ?? 10);
  const [cuando, setCuando] = useState(oferta?.programadaPara ? 'programar' : 'ahora');
  const [fecha, setFecha] = useState(oferta?.programadaPara ? diaCivil(oferta.programadaPara) : sumarDias(hoy(), 1));
  const [hora, setHora] = useState(oferta?.programadaPara ? oferta.programadaPara.slice(11, 16) : '10:00');
  const [control, setControl] = useState(oferta ? (oferta.grupoControlPct ?? 0) > 0 : null);
  const [errores, setErrores] = useState(/** @type {Record<string, string>} */ ({}));
  const [guardando, setGuardando] = useState(/** @type {string|null} */ (null));
  const [est, setEst] = useState(/** @type {any} */ (null));
  const [estError, setEstError] = useState(/** @type {string|null} */ (null));
  const [calculando, setCalculando] = useState(false);

  const usarControl = control ?? controlDefecto > 0;
  const controlPct = usarControl ? (controlDefecto || 10) : 0;
  const completas = { y: condicionesDe(regla).filter(condicionCompleta) };
  const listaPlantillas = (/** @type {any[]} */ (plantillas.datos.value?.elementos ?? []))
    .filter((p) => p.categoria === 'marketing' && !DE_SEGUIMIENTO.includes(p.clave))
    .sort((a, b) => Number(b.estadoAprobacion === 'aprobada') - Number(a.estadoAprobacion === 'aprobada') || b.id.localeCompare(a.id));
  const plantilla = listaPlantillas.find((p) => p.id === plantillaId) ?? null;
  const llevaBono = !!plantilla?.variables?.includes('codigo');
  const programadaPara = cuando === 'programar' ? instante(fecha, hora || '10:00') : null;
  const listaSegmentos = /** @type {any[]} */ (segmentos.datos.value ?? []);
  const segmento = listaSegmentos.find((s) => s.id === segmentoId) ?? null;
  const audienciaLista = modo === 'segmento' ? !!segmentoId : completas.y.length > 0;

  // Estimación en vivo: audiencia, exclusiones, momento permitido, reparto y costo.
  const claveEstimacion = JSON.stringify([modo, segmentoId, completas, plantillaId, programadaPara, controlPct, variables, llevaBono ? bono : null]);
  useEffect(() => {
    if (!audienciaLista) { setEst(null); return undefined; }
    let vivo = true;
    setCalculando(true);
    const t = setTimeout(async () => {
      const r = await api.ofertas.estimar({
        segmentoId: modo === 'segmento' ? segmentoId : undefined, regla: modo === 'condiciones' ? completas : undefined,
        plantillaId: plantillaId ?? undefined, programadaPara, grupoControlPct: controlPct, variables, bonoPorcentaje: llevaBono ? bono : null, ofertaId: oferta?.id,
      });
      if (!vivo) return;
      setCalculando(false);
      if (r.ok) { setEst(r.datos); setEstError(null); } else setEstError(r.error.mensaje);
    }, 300);
    return () => { vivo = false; clearTimeout(t); };
  }, [claveEstimacion]);

  // Nombre sugerido al elegir plantilla, si la persona no escribió uno.
  useEffect(() => { if (plantilla && !nombre.trim()) setNombre(plantilla.nombre); }, [plantillaId]);

  const faltanVariables = (plantilla?.variables ?? []).filter((/** @type {string} */ v) => !AUTOMATICAS.includes(v) && !String(variables[v] ?? '').trim());
  /** @param {number} n */
  const validar = (n) => {
    /** @type {Record<string, string>} */
    const e = {};
    if (n >= 1 && !audienciaLista) e.audiencia = modo === 'segmento' ? 'Elige un segmento.' : 'Agrega al menos una condición completa.';
    if (n >= 1 && est && !est.audiencia.destinatarios && audienciaLista) e.audiencia = 'Nadie de esta audiencia puede recibir la oferta. Revisa las exclusiones o cambia las condiciones.';
    if (n >= 2 && !plantilla) e.plantilla = 'Elige la plantilla del mensaje.';
    if (n >= 2 && faltanVariables.length) e.variables = `Completa ${faltanVariables.map((v) => `«${/** @type {any} */ (ETIQUETAS_VARIABLE)[v] ?? v}»`).join(', ')}.`;
    if (n >= 2 && llevaBono && !(bono >= 1 && bono <= 90)) e.bono = 'El descuento debe estar entre 1 % y 90 %.';
    if (n >= 3 && cuando === 'programar' && programadaPara && programadaPara < ahora()) e.fecha = 'Elige un momento futuro.';
    if (n >= 4 && !nombre.trim()) e.nombre = 'Ponle un nombre a la oferta.';
    setErrores(e);
    return !Object.keys(e).length;
  };
  const ir = (/** @type {number} */ n) => {
    if (n > paso && !validar(paso)) return;
    setPaso(n);
    if (typeof window !== 'undefined') window.scrollTo?.({ top: 0 });
  };

  const datosOferta = () => ({
    id: oferta?.id, nombre: nombre.trim(), segmentoId: modo === 'segmento' ? segmentoId : null, regla: modo === 'condiciones' ? completas : null,
    plantillaId, variables, programadaPara, grupoControlPct: controlPct, bonoPorcentaje: llevaBono ? Number(bono) : null,
  });
  /** @param {'borrador'|'aprobacion'|'aprobar'} destino */
  const guardar = async (destino) => {
    if (destino !== 'borrador' && !validar(4)) return;
    if (destino === 'borrador' && !nombre.trim()) { setErrores({ nombre: 'Ponle un nombre para guardarla.' }); setPaso(4); return; }
    setGuardando(destino);
    const g = await api.ofertas.guardar({ oferta: datosOferta(), version: oferta?.version });
    if (!g.ok) { setGuardando(null); notificar({ tono: 'error', texto: g.error.mensaje }); return; }
    let r = g;
    if (destino === 'aprobacion') r = await api.ofertas.enviarAAprobacion({ id: g.datos.id, version: g.datos.version });
    if (destino === 'aprobar') r = await api.ofertas.aprobar({ id: g.datos.id, version: g.datos.version, programadaPara });
    setGuardando(null);
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); navegar(`/ofertas/${g.datos.id}`); return; }
    notificar({
      tono: 'exito',
      texto: destino === 'borrador' ? 'Borrador guardado.' : destino === 'aprobacion' ? 'Enviada a aprobación. Administración recibió el aviso.'
        : r.datos.estado === 'programada' ? `Oferta programada: sale el ${fechaHora(r.datos.programadaPara)}` : 'Oferta aprobada: los mensajes ya están saliendo.',
    });
    navegar(`/ofertas/${g.datos.id}`);
  };

  const puedeAprobar = permite('ofertas.aprobar');
  const contenido = paso === 1 ? html`<${PasoAudiencia} modo=${modo} setModo=${setModo} segmentos=${segmentos} segmentoId=${segmentoId} setSegmentoId=${setSegmentoId}
      regla=${regla} setRegla=${setRegla} catalogos=${catalogos} error=${errores.audiencia} />`
    : paso === 2 ? html`<${PasoMensaje} plantillas=${plantillas} lista=${listaPlantillas} plantilla=${plantilla} setPlantillaId=${setPlantillaId}
      variables=${variables} setVariables=${setVariables} bono=${bono} setBono=${setBono} llevaBono=${llevaBono} est=${est} errores=${errores} />`
      : paso === 3 ? html`<${PasoEnvio} cuando=${cuando} setCuando=${setCuando} fecha=${fecha} setFecha=${setFecha} hora=${hora} setHora=${setHora}
        usarControl=${usarControl} setControl=${setControl} controlPct=${controlDefecto || 10} est=${est} error=${errores.fecha} />`
        : html`<${PasoRevision} nombre=${nombre} setNombre=${setNombre} est=${est} plantilla=${plantilla} oferta=${datosOferta()} segmento=${segmento}
          catalogos=${catalogos} error=${errores.nombre} cuando=${cuando} />`;

  return html`<div class="ofe-pagina">
    <${Cabecera} antes=${html`<a class="ofe-volver" href=${oferta ? `#/ofertas/${oferta.id}` : '#/ofertas'}><${Icono} nombre="arrow-left" tamano=${16} />${oferta ? oferta.nombre : 'Ofertas'}</a>`}
      titulo=${oferta ? 'Editar oferta' : 'Nueva oferta'}
      descripcion="Sale por WhatsApp con una plantilla de publicidad aprobada, solo a clientes con autorización y dentro del horario legal." />
    <ol class="ofe-pasos" aria-label="Pasos de la oferta">
      ${PASOS.map((p) => html`<li key=${p.id} class=${`ofe-pasos__paso ${p.id === paso ? 'es-actual' : p.id < paso ? 'es-hecho' : ''}`}>
        <button type="button" class="ofe-pasos__boton" aria-current=${p.id === paso ? 'step' : undefined} onClick=${() => ir(p.id)}>
          <span class="ofe-pasos__numero" aria-hidden="true">${p.id < paso ? html`<${Icono} nombre="check" tamano=${16} />` : p.id}</span>
          <span class="ofe-pasos__textos"><strong>${p.titulo}</strong><span>${p.texto}</span></span>
        </button>
      </li>`)}
    </ol>
    <div class="ofe-asistente">
      <section class="ofe-asistente__contenido" aria-label=${PASOS[paso - 1].titulo}>
        ${contenido}
        <div class="ofe-asistente__pie">
          ${paso > 1 ? html`<${Boton} variante="discreto" icono="arrow-left" alPulsar=${() => ir(paso - 1)}>Anterior</${Boton}>` : html`<span></span>`}
          <div class="ofe-asistente__pie-der">
            <${Boton} variante="secundario" cargando=${guardando === 'borrador'} alPulsar=${() => guardar('borrador')}>Guardar borrador</${Boton}>
            ${paso < 4 ? html`<${Boton} variante="principal" iconoFinal="chevron-right" alPulsar=${() => ir(paso + 1)}>Siguiente</${Boton}>`
              : puedeAprobar ? html`<${Boton} variante="principal" icono="calendar-clock" cargando=${guardando === 'aprobar'} alPulsar=${() => guardar('aprobar')}>${cuando === 'ahora' ? 'Aprobar y enviar' : 'Aprobar y programar'}</${Boton}>`
                : html`<${Boton} variante="principal" icono="send" cargando=${guardando === 'aprobacion'} alPulsar=${() => guardar('aprobacion')}>Enviar a aprobación</${Boton}>`}
          </div>
        </div>
      </section>
      <${Resumen} est=${est} error=${estError} calculando=${calculando} audienciaLista=${audienciaLista} plantilla=${plantilla} />
    </div>
  </div>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Resumen en vivo
// ─────────────────────────────────────────────────────────────────────────────

/** @param {{est: any, error: string|null, calculando: boolean, audienciaLista: boolean, plantilla: any}} p */
function Resumen({ est, error, calculando, audienciaLista, plantilla }) {
  const a = est?.audiencia;
  const excluidos = a ? EXCLUSIONES.filter((x) => a.excluidos[x.clave]) : [];
  return html`<aside class="ofe-resumen" aria-label="Resumen de la audiencia" aria-busy=${calculando ? 'true' : 'false'}>
    <h2 class="ofe-resumen__titulo">La recibirían</h2>
    ${!audienciaLista ? html`<p class="ofe-tenue">Elige la audiencia para ver cuántos clientes la recibirían.</p>`
      : error ? html`<${Aviso} tono="peligro">${error}</${Aviso}>`
        : !est ? html`<${Esqueleto} forma="texto" filas=${4} />` : html`
          <p class="ofe-resumen__cifra" aria-live="polite"><strong>${formatoNumero(a.destinatarios)}</strong> <span>de ${pluralizar(a.total, 'cliente', 'clientes')}</span></p>
          <div class="ofe-resumen__barra" role="img" aria-label=${`${a.destinatarios} de ${a.total} clientes la recibirían`}>
            <span class="ofe-resumen__lleno" style=${`--ofe-ancho: ${a.total ? (a.destinatarios / a.total) * 100 : 0}%`}></span>
          </div>
          ${a.control ? html`<p class="ofe-resumen__control"><${Icono} nombre="users" tamano=${16} />${pluralizar(a.control, 'cliente queda', 'clientes quedan')} en el grupo de control</p>` : ''}
          ${excluidos.length ? html`<h3 class="ofe-subtitulo">No la recibirán</h3>
            <ul class="ofe-exclusiones ofe-exclusiones--ayuda">
              ${excluidos.map((x) => html`<li key=${x.clave}><span><span>${x.texto}</span><small>${x.ayuda}</small></span><strong>${formatoNumero(a.excluidos[x.clave])}</strong></li>`)}
            </ul>` : html`<p class="ofe-tenue">Todos los clientes de la audiencia pueden recibirla.</p>`}
          <dl class="ofe-resumen__datos">
            <div><dt>Sale</dt><dd>${fechaHora(est.momento)}</dd></div>
            ${est.reparto.length > 1 && html`<div><dt>Reparto</dt><dd>${pluralizar(est.reparto.length, 'día', 'días')}</dd></div>`}
            <div><dt>Costo estimado</dt><dd>${plantilla ? formatoPesos(est.costoEstimado) : 'Elige la plantilla'}</dd></div>
          </dl>`}
  </aside>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Paso 1 · Audiencia
// ─────────────────────────────────────────────────────────────────────────────

/** @param {any} p */
function PasoAudiencia({ modo, setModo, segmentos, segmentoId, setSegmentoId, regla, setRegla, catalogos, error }) {
  const lista = /** @type {any[]|null} */ (segmentos.datos.value);
  return html`<div class="ofe-paso">
    <h2 class="ofe-paso__titulo">¿A quién le llega?</h2>
    <${Segmentado} etiqueta="Cómo elegir la audiencia" valor=${modo} alCambiar=${setModo}
      opciones=${[{ valor: 'segmento', etiqueta: 'Un segmento guardado' }, { valor: 'condiciones', etiqueta: 'Construir con condiciones' }]} />
    ${modo === 'segmento' ? (segmentos.estado.value === 'error' && !lista ? html`<${ErrorConsulta} consulta=${segmentos} />`
      : !lista ? html`<${Esqueleto} forma="lista" filas=${5} />` : html`
      <div class="ofe-segmentos" role="radiogroup" aria-label="Segmentos">
        ${lista.map((s) => html`<button type="button" key=${s.id} role="radio" aria-checked=${s.id === segmentoId ? 'true' : 'false'}
          class=${`ofe-segmento ${s.id === segmentoId ? 'es-elegido' : ''}`} onClick=${() => setSegmentoId(s.id)}>
          <span class="ofe-segmento__cabeza"><strong>${s.nombre}</strong><span class="ofe-segmento__tamano">${formatoNumero(s.tamano)}</span></span>
          <span class="ofe-segmento__texto">${s.predefinido ? s.descripcion : s.descripcion || describirRegla(s.regla, catalogos.nombreCategoria)}</span>
          ${s.accionSugerida && html`<span class="ofe-segmento__sugerencia">${s.accionSugerida}</span>`}
        </button>`)}
      </div>`)
      : html`<${Condiciones} regla=${regla} alCambiar=${setRegla} catalogos=${catalogos} />`}
    ${error && html`<${Aviso} tono="peligro">${error}</${Aviso}>`}
  </div>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Paso 2 · Mensaje
// ─────────────────────────────────────────────────────────────────────────────

/** @param {any} p */
function PasoMensaje({ plantillas, lista, plantilla, setPlantillaId, variables, setVariables, bono, setBono, llevaBono, est, errores }) {
  const propias = (plantilla?.variables ?? []).filter((/** @type {string} */ v) => !AUTOMATICAS.includes(v));
  const muestra = est?.muestra?.[0];
  const mensaje = useMemo(() => {
    const base = mensajeMuestra(plantilla, { variables, bonoPorcentaje: llevaBono ? bono : null }, muestra?.cliente?.nombre?.split(' ')[0] ?? 'Laura');
    return muestra?.burbuja && plantilla ? { ...base, cuerpo: muestra.burbuja } : base;
  }, [plantilla, variables, bono, muestra?.burbuja]);
  const sugerencia = est?.categoriasFrecuentes?.find((/** @type {any} */ c) => c.consumible) ?? est?.categoriasFrecuentes?.[0];
  const usarSugerencia = () => setVariables({ ...variables, categoria: sugerencia.nombre.toLowerCase() });
  return html`<div class="ofe-paso">
    <h2 class="ofe-paso__titulo">¿Qué les dice?</h2>
    <p class="ofe-tenue">Fuera de una conversación, WhatsApp solo deja escribir con plantillas aprobadas. Las ofertas usan las de publicidad, con el botón «No recibir promociones».</p>
    <div class="ofe-mensaje">
      <div class="ofe-mensaje__campos">
        ${plantillas.estado.value === 'error' && !lista.length ? html`<${ErrorConsulta} consulta=${plantillas} />` : html`
        <${Selector} etiqueta="Plantilla" valor=${plantilla?.id ?? null} alCambiar=${setPlantillaId} error=${errores.plantilla} marcador="Elige una plantilla de publicidad"
          opciones=${lista.map((/** @type {any} */ p) => ({ valor: p.id, etiqueta: p.nombre, descripcion: p.estadoAprobacion === 'aprobada' ? 'Aprobada por WhatsApp' : p.estadoAprobacion === 'en-revision' ? 'En revisión: no se puede usar todavía' : `No disponible (${p.estadoAprobacion})` }))} />`}
        ${plantilla && plantilla.estadoAprobacion !== 'aprobada' && html`<${Aviso} tono="aviso">Esta plantilla todavía no está aprobada: puedes preparar el borrador, pero no se podrá aprobar la oferta hasta que WhatsApp la acepte.</${Aviso}>`}
        ${propias.map((/** @type {string} */ v) => html`<${Campo} key=${v} etiqueta=${/** @type {any} */ (ETIQUETAS_VARIABLE)[v] ?? v} valor=${variables[v] ?? ''} requerido
          alCambiar=${(/** @type {string} */ x) => setVariables({ ...variables, [v]: x })} ayuda=${`Reemplaza {{${v}}} en el mensaje.`} />`)}
        ${errores.variables && html`<${Aviso} tono="peligro">${errores.variables}</${Aviso}>`}
        ${llevaBono && html`<${Campo} etiqueta="Descuento del bono" tipo="numero" valor=${bono} alCambiar=${(/** @type {any} */ x) => setBono(Math.round(Number(x) || 0))} sufijo="%"
          ayuda="Cada cliente recibe su propio código, válido por 14 días para una compra." error=${errores.bono} />`}
        ${plantilla && propias.includes('categoria') && sugerencia && html`<div class="ofe-sugerencia" role="note">
          <span class="ofe-sugerencia__etiqueta"><${Icono} nombre="sparkles" tamano=${16} />Sugerencia del asistente</span>
          <p>Esta audiencia compra sobre todo <strong>${sugerencia.nombre.toLowerCase()}</strong>. Mencionarlo hace que el mensaje se sienta pensado para ellos.</p>
          <${Boton} variante="discreto" tamano="sm" alPulsar=${usarSugerencia}>Usar «${sugerencia.nombre.toLowerCase()}»</${Boton}>
        </div>`}
        ${plantilla && html`<p class="ofe-tenue ofe-mensaje__nota"><${Icono} nombre="info" tamano=${16} />El nombre de cada cliente${llevaBono ? ', el código y la fecha de vencimiento se ponen' : ' se pone'} solo al enviar.</p>`}
      </div>
      <div class="ofe-mensaje__telefono" aria-label="Vista previa del mensaje">
        <div class="ofe-telefono">
          <div class="ofe-telefono__cabeza"><${Icono} nombre="whatsapp" tamano=${16} />MR. PEZ</div>
          <div class="ofe-telefono__pantalla">
            ${plantilla ? html`<${Burbuja} mensaje=${mensaje} vista="cliente" />` : html`<p class="ofe-telefono__vacio">Aquí verás el mensaje tal como le llega al cliente.</p>`}
          </div>
        </div>
      </div>
    </div>
  </div>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Paso 3 · Envío
// ─────────────────────────────────────────────────────────────────────────────

/** @param {any} p */
function PasoEnvio({ cuando, setCuando, fecha, setFecha, hora, setHora, usarControl, setControl, controlPct, est, error }) {
  const ajustado = est && est.pedido && est.momento !== est.pedido;
  return html`<div class="ofe-paso">
    <h2 class="ofe-paso__titulo">¿Cuándo sale?</h2>
    <${Segmentado} etiqueta="Cuándo sale" valor=${cuando} alCambiar=${setCuando} opciones=${[{ valor: 'ahora', etiqueta: 'Al aprobarse' }, { valor: 'programar', etiqueta: 'Programar fecha y hora' }]} />
    ${cuando === 'programar' && html`<div class="ofe-aprobar__fecha">
      <${Campo} etiqueta="Fecha" tipo="fecha" valor=${fecha} alCambiar=${setFecha} error=${error} />
      <${Campo} etiqueta="Hora" tipo="hora" valor=${hora} alCambiar=${setHora} />
    </div>`}
    ${est && html`<div class="ofe-momento">
      <${Icono} nombre="calendar-clock" />
      <div>
        <p><strong>Sale el ${formatoFecha(est.momento, 'larga')} a las ${fechaHora(est.momento).split(', ')[1]}</strong></p>
        <p class="ofe-tenue">${ajustado ? 'La publicidad solo sale de lunes a viernes de 7:00 a. m. a 7:00 p. m. y los sábados de 8:00 a. m. a 3:00 p. m.; nunca en domingo ni festivo. Por eso se corre al siguiente momento permitido.' : 'Dentro del horario legal para publicidad.'}</p>
      </div>
    </div>`}
    ${est && est.reparto.length > 1 && html`<div class="ofe-reparto">
      <h3 class="ofe-subtitulo">Reparto por días</h3>
      <p class="ofe-tenue">La conexión de WhatsApp permite escribir a ${formatoNumero(est.limiteDiario)} clientes nuevos al día. El resto sale en los días siguientes, siempre en horario permitido.</p>
      <ol class="ofe-reparto__lista">${est.reparto.map((/** @type {any} */ l) => html`<li key=${l.numero}><span>${fechaHora(l.programadoPara)}</span><strong>${pluralizar(l.cantidad, 'mensaje', 'mensajes')}</strong></li>`)}</ol>
    </div>`}
    <div class="ofe-control-opcion">
      <${Interruptor} etiqueta=${`Grupo de control del ${controlPct} %`} activo=${usarControl} alCambiar=${setControl}
        descripcion="Una parte de la audiencia, elegida al azar, no recibe la oferta. Comparar sus compras con las de quienes sí la recibieron muestra cuánto vende la oferta de verdad." />
    </div>
    ${est && html`<${ParesValor} columnas=${2} pares=${[
      { etiqueta: 'Mensajes', valor: formatoNumero(est.audiencia.destinatarios) },
      { etiqueta: 'Costo estimado', valor: est.costoPorMensaje ? `${formatoPesos(est.costoEstimado)} (${formatoPesos(est.costoPorMensaje)} c/u)` : formatoPesos(est.costoEstimado) },
    ]} />`}
  </div>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Paso 4 · Revisión
// ─────────────────────────────────────────────────────────────────────────────

/** @param {any} p */
function PasoRevision({ nombre, setNombre, est, plantilla, oferta, segmento, catalogos, error, cuando }) {
  const puedeAprobar = permite('ofertas.aprobar');
  return html`<div class="ofe-paso">
    <h2 class="ofe-paso__titulo">Revisa antes de ${puedeAprobar ? 'aprobar' : 'enviar a aprobación'}</h2>
    <${Campo} etiqueta="Nombre de la oferta" valor=${nombre} alCambiar=${setNombre} requerido error=${error} ayuda="Solo lo ve el equipo." />
    ${est ? html`<${ParesValor} columnas=${2} pares=${[
      { etiqueta: 'Audiencia', valor: segmento?.nombre ?? describirRegla(oferta.regla, catalogos.nombreCategoria) },
      { etiqueta: 'La reciben', valor: `${formatoNumero(est.audiencia.destinatarios)} de ${formatoNumero(est.audiencia.total)}` },
      { etiqueta: 'Plantilla', valor: plantilla?.nombre ?? '—' },
      { etiqueta: 'Sale', valor: cuando === 'ahora' && puedeAprobar ? `Al aprobar (${fechaHora(est.momento)})` : fechaHora(est.momento) },
      { etiqueta: 'Grupo de control', valor: est.audiencia.control ? pluralizar(est.audiencia.control, 'cliente', 'clientes') : 'No' },
      { etiqueta: 'Costo estimado', valor: formatoPesos(est.costoEstimado) },
    ]} />` : html`<${Esqueleto} forma="texto" filas=${4} />`}
    ${est?.avisos?.map((/** @type {string} */ a) => html`<${Aviso} tono="info">${a}</${Aviso}>`)}
    ${!puedeAprobar && html`<${Aviso} tono="info" titulo="La aprueba Administración">Al enviarla, Administración recibe el aviso. Nada sale hasta que la apruebe.</${Aviso}>`}
    ${est?.muestra?.length > 0 && html`<div class="ofe-muestras">
      <h3 class="ofe-subtitulo">Así le llega a ${est.muestra.length > 3 ? 'los primeros 3' : `los primeros ${est.muestra.length}`}</h3>
      <ul class="ofe-muestras__lista">
        ${est.muestra.slice(0, 3).map((/** @type {any} */ m) => html`<li key=${m.cliente.id}>
          <span class="ofe-muestras__quien"><strong>${m.cliente.nombre}</strong><span class="ofe-tenue">${fechaHora(m.saleEn)}</span></span>
          <${Burbuja} mensaje=${{ ...mensajeMuestra(plantilla, oferta), id: `muestra-${m.cliente.id}`, cuerpo: m.burbuja ?? '', creadoEn: m.saleEn, enviadoEn: m.saleEn }} vista="cliente" />
        </li>`)}
      </ul>
    </div>`}
  </div>`;
}

