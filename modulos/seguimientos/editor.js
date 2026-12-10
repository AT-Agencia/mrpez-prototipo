// @ts-check
/**
 * `#/seguimientos/:id/editar` (PV-12): editor del recorrido como lista vertical. Se añaden, quitan y
 * reordenan pasos (arrastrando o con el teclado: flechas sobre el asa), se edita cada paso (espera,
 * plantilla, condición, tarea, bono, fin), se ve el calendario de ejemplo para una compra de hoy y se
 * publica una versión nueva. Los cambios se guardan solos como borrador; quien ya está en curso sigue
 * con la versión con la que entró.
 */
import { html } from '../../app/html.js';
import { useState, useEffect, useRef } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { navegar } from '../../app/enrutador.js';
import { usarEstilos } from '../../app/estilos.js';
import { formatoFecha, formatoHora, pluralizar } from '../../nucleo/formato.js';
import { diaCivil } from '../../nucleo/tiempo.js';
import {
  Boton, Icono, Campo, Selector, Casilla, Aviso, Vacio, ErrorCarga, Esqueleto, Menu, Panel, Tarjeta, Burbuja, Chip,
  notificar, confirmar, claseSi, usarMovil,
} from '../../ui/index.js';
import {
  Cabecera, ChipSeguimiento, TIPOS_PASO, CONDICIONES, ENTONCES, TIPOS_TAREA, ROLES_TAREA, describirPaso, BuscarCliente, permite,
} from './comun.js';

const APROBACION = { aprobada: 'Aprobada', recategorizada: 'Aprobada (recategorizada)', 'en-revision': 'En revisión por WhatsApp', rechazada: 'Rechazada', borrador: 'Sin enviar a revisión' };

/** Configuración inicial de un paso nuevo. */
const NUEVO = {
  esperar: () => ({ titulo: 'Esperar 3 días', config: { dias: 3 } }),
  enviar: () => ({ titulo: 'Nuevo mensaje', config: {} }),
  condicion: () => ({ titulo: '¿Ya respondió?', config: { si: 'respondio', entonces: 'terminar' } }),
  tarea: () => ({ titulo: 'Llamar al cliente', config: { tipo: 'llamar', titulo: 'Llamar para saber cómo va su acuario', rolDestino: 'atencion' } }),
  bono: () => ({ titulo: 'Emitir bono', config: { porcentaje: 10, vigencia: { dias: 30 } } }),
  salida: () => ({ titulo: 'Fin del seguimiento', config: { motivo: 'Terminó el recorrido', estado: 'completada' } }),
};

export default function EditorSeguimiento({ params = {} }) {
  usarEstilos(import.meta.url, './seguimientos.css');
  const q = usarConsulta('seguimientos.obtener', { id: params.id });
  const [semilla, setSemilla] = useState(0);
  const d = q.datos.value;
  const volver = { href: `#/seguimientos/${params.id}`, texto: d?.seguimiento?.nombre ?? 'Seguimiento' };
  if (!permite('seguimientos.editar')) {
    return html`<div class="seg-pagina"><${Cabecera} titulo="Editar seguimiento" volver=${volver} />
      <${Vacio} ilustracion="pez-roca" titulo="No tienes permiso para editar seguimientos" texto="Pide a Administración que haga el cambio o que te dé acceso." accion=${{ etiqueta: 'Volver al seguimiento', href: volver.href }} /></div>`;
  }
  if (q.estado.value === 'error' && !d) {
    return html`<div class="seg-pagina"><${Cabecera} titulo="Editar seguimiento" volver=${volver} />
      <${ErrorCarga} mensaje=${q.error.value?.mensaje} alReintentar=${() => q.recargar()} /></div>`;
  }
  if (!d) {
    return html`<div class="seg-pagina"><${Cabecera} titulo="Editar seguimiento" volver=${volver} />
      <div class="seg-editor"><${Esqueleto} forma="lista" filas=${8} /><${Esqueleto} forma="tarjeta" /></div></div>`;
  }
  // `semilla` reinicia el editor con lo que hay en el servidor (descartar o conflicto).
  return html`<${Editor} key=${`${d.seguimiento.id}:${semilla}`} d=${d} volver=${volver}
    reiniciar=${async () => { await q.recargar(); setSemilla((n) => n + 1); }} />`;
}

/** @param {{d: any, volver: any, reiniciar: () => void}} p */
function Editor({ d, volver, reiniciar }) {
  const inicial = d.seguimiento;
  const movil = usarMovil();
  const [pasos, setPasos] = useState(() => structuredClone(inicial.borrador?.pasos ?? inicial.pasos ?? []));
  const [nombre, setNombre] = useState(inicial.borrador?.nombre ?? inicial.nombre);
  const [elegido, setElegido] = useState(/** @type {string|null} */ (null));
  const [guardado, setGuardado] = useState(/** @type {'listo'|'pendiente'|'guardando'|'error'|'conflicto'} */ ('listo'));
  const [problemas, setProblemas] = useState(inicial.problemas ?? []);
  const [tieneCambios, setTieneCambios] = useState(!!inicial.tieneCambios);
  const [anuncio, setAnuncio] = useState('');
  const [publicando, setPublicando] = useState(false);
  const version = useRef(inicial.version);
  const sucio = useRef(false);
  const plantillas = Object.fromEntries(d.plantillas.filter(Boolean).map((p) => [p.id, p]));
  const esBorrador = inicial.estado === 'borrador';
  const enCurso = d.resumen.inscritosActivos;

  // Autoguardado del borrador 700 ms después del último cambio.
  useEffect(() => {
    if (!sucio.current) return undefined;
    setGuardado('pendiente');
    const t = setTimeout(guardar, 700);
    return () => clearTimeout(t);
  }, [pasos, nombre]);

  async function guardar() {
    setGuardado('guardando');
    const res = await api.seguimientos.guardarBorrador({ id: inicial.id, version: version.current, cambios: { pasos, nombre } });
    if (!res.ok) { setGuardado(res.error.codigo === 'CONFLICTO_VERSION' ? 'conflicto' : 'error'); return false; }
    version.current = res.datos.version;
    sucio.current = false;
    setProblemas(res.datos.problemas);
    setTieneCambios(res.datos.tieneCambios);
    setGuardado('listo');
    return true;
  }

  const cambiarPasos = (/** @type {(p: any[]) => any[]} */ fn) => { sucio.current = true; setPasos((p) => fn(p)); };
  const actualizarPaso = (/** @type {string} */ id, /** @type {any} */ parche) => cambiarPasos((ps) => ps.map((p) => (p.id === id ? { ...p, ...parche, config: parche.config ? { ...p.config, ...parche.config } : p.config } : p)));
  const mover = (/** @type {number} */ desde, /** @type {number} */ hasta) => {
    if (hasta < 0 || hasta >= pasos.length || desde === hasta) return;
    const paso = pasos[desde];
    cambiarPasos((ps) => { const n = [...ps]; const [x] = n.splice(desde, 1); n.splice(hasta, 0, x); return n; });
    setAnuncio(`«${paso.titulo}» ahora es el paso ${hasta + 1} de ${pasos.length}.`);
  };
  const anadir = (/** @type {string} */ tipo) => {
    const id = `${tipo}-${Date.now().toString(36)}`;
    const nuevo = { id, tipo, ...NUEVO[tipo]() };
    cambiarPasos((ps) => {
      const n = [...ps];
      const i = elegido ? n.findIndex((p) => p.id === elegido) + 1 : n.length;
      const finSalida = n[n.length - 1]?.tipo === 'salida' ? n.length - 1 : n.length;
      n.splice(tipo === 'salida' ? n.length : Math.min(i || finSalida, finSalida), 0, nuevo);
      return n;
    });
    setElegido(id);
    setAnuncio(`Paso «${nuevo.titulo}» añadido.`);
  };
  const quitar = (/** @type {string} */ id) => {
    const previo = pasos;
    const paso = pasos.find((p) => p.id === id);
    cambiarPasos((ps) => ps.filter((p) => p.id !== id));
    setElegido(null);
    notificar({ tono: 'info', texto: `Quitaste «${paso?.titulo}».`, deshacer: () => { sucio.current = true; setPasos(previo); } });
  };

  const descartar = async () => {
    const ok = await confirmar({ titulo: 'Descartar los cambios', descripcion: 'El recorrido vuelve a la versión publicada. No se puede deshacer.', confirmar: 'Descartar cambios', destructivo: true });
    if (!ok) return;
    const res = await api.seguimientos.guardarBorrador({ id: inicial.id, version: version.current, cambios: { descartar: true } });
    if (!res.ok) { notificar({ tono: 'error', texto: res.error.mensaje }); return; }
    notificar({ tono: 'exito', texto: 'Cambios descartados.' });
    reiniciar();
  };

  const publicar = async () => {
    if (guardado !== 'listo' && !(await guardar())) { notificar({ tono: 'error', texto: 'No se pudieron guardar los últimos cambios. Inténtalo de nuevo.' }); return; }
    const siguiente = (inicial.versionPublicada || 0) + 1;
    const ok = await confirmar({
      titulo: esBorrador ? 'Publicar y activar el seguimiento' : `Publicar la versión ${siguiente}`,
      descripcion: esBorrador
        ? 'Empieza a inscribir clientes cuando ocurra el disparador y a enviar sus mensajes.'
        : `${enCurso ? `Las ${pluralizar(enCurso, 'persona', 'personas')} en curso siguen con la versión ${inicial.versionPublicada}. ` : ''}Quien entre desde ahora recibe la versión ${siguiente}.`,
      confirmar: 'Publicar',
    });
    if (!ok) return;
    setPublicando(true);
    const res = await api.seguimientos.publicar({ id: inicial.id, version: version.current });
    setPublicando(false);
    if (!res.ok) {
      if (res.error.detalles?.problemas) setProblemas(res.error.detalles.problemas);
      notificar({ tono: 'error', texto: res.error.mensaje });
      return;
    }
    notificar({ tono: 'exito', texto: `«${res.datos.nombre}» publicado: versión ${res.datos.versionPublicada}.` });
    navegar(`/seguimientos/${inicial.id}`);
  };

  const errores = problemas.filter((p) => p.nivel === 'error');
  const avisos = problemas.filter((p) => p.nivel === 'aviso');
  const pasoElegido = pasos.find((p) => p.id === elegido) ?? null;
  const indiceElegido = pasoElegido ? pasos.indexOf(pasoElegido) : -1;

  const estadoGuardado = {
    listo: html`<span class="seg-guardado"><${Icono} nombre="check-check" tamano=${16} />${tieneCambios ? 'Borrador guardado' : 'Sin cambios'}</span>`,
    pendiente: html`<span class="seg-guardado"><${Icono} nombre="pencil" tamano=${16} />Cambios sin guardar</span>`,
    guardando: html`<span class="seg-guardado"><${Icono} nombre="loader" tamano=${16} />Guardando…</span>`,
    error: html`<span class="seg-guardado es-error"><${Icono} nombre="cloud-off" tamano=${16} />No se guardó <button type="button" class="seg-enlace-boton" onClick=${guardar}>Reintentar</button></span>`,
    conflicto: html`<span class="seg-guardado es-error"><${Icono} nombre="triangle-alert" tamano=${16} />Otra persona lo cambió</span>`,
  }[guardado];

  const editorPaso = pasoElegido && html`<${EditorPaso} key=${pasoElegido.id} paso=${pasoElegido} indice=${indiceElegido} total=${pasos.length}
    plantillas=${d.plantillas.filter(Boolean)} plantillasPorId=${plantillas} variablesConocidas=${d.variablesConocidas}
    problemas=${problemas.filter((x) => x.pasoId === pasoElegido.id)}
    alCambiar=${(parche) => actualizarPaso(pasoElegido.id, parche)}
    alMover=${(delta) => mover(indiceElegido, indiceElegido + delta)}
    alQuitar=${() => quitar(pasoElegido.id)} />`;

  return html`<div class="seg-pagina">
    <${Cabecera} titulo=${`Editar · ${nombre || inicial.nombre}`} volver=${volver}
      extra=${html`<${ChipSeguimiento} estado=${inicial.estado} />`}
      descripcion=${esBorrador ? 'Borrador: no escribe a nadie hasta que lo publiques.' : `Versión vigente: ${inicial.versionPublicada}. Los cambios se guardan como borrador hasta publicar.`}
      acciones=${html`${estadoGuardado}
        ${tieneCambios && !esBorrador && html`<${Boton} variante="discreto" icono="rotate-ccw" alPulsar=${descartar}>Descartar</${Boton}>`}
        <${Boton} variante="principal" icono="send" cargando=${publicando} deshabilitado=${errores.length > 0 || (!tieneCambios && guardado === 'listo') || guardado === 'conflicto'} alPulsar=${publicar}>Publicar</${Boton}>`} />

    ${guardado === 'conflicto' && html`<${Aviso} tono="aviso" titulo="Alguien más guardó cambios en este seguimiento"
      accion=${{ etiqueta: 'Cargar su versión', alPulsar: reiniciar }}>Tus últimos cambios no se guardaron. Carga la versión actual y vuelve a aplicarlos.</${Aviso}>`}
    ${errores.length > 0 && html`<${Aviso} tono="aviso" titulo=${`${pluralizar(errores.length, 'cosa', 'cosas')} por resolver antes de publicar`}>
      <ul class="seg-problemas">${errores.map((x, k) => html`<li key=${k}>${x.pasoId && pasos.some((p) => p.id === x.pasoId)
        ? html`<button type="button" class="seg-enlace-boton" onClick=${() => setElegido(x.pasoId)}>${x.texto}</button>` : x.texto}</li>`)}</ul>
    </${Aviso}>`}
    ${avisos.length > 0 && !errores.length && html`<${Aviso} tono="info" titulo="Para tener en cuenta"><ul class="seg-problemas">${avisos.map((x, k) => html`<li key=${k}>${x.texto}</li>`)}</ul></${Aviso}>`}

    <div class="seg-editor">
      <section class="seg-editor__lista" aria-labelledby="seg-pasos-titulo">
        <div class="seg-seccion__cabecera">
          <h2 id="seg-pasos-titulo" class="seg-seccion__titulo">Pasos <span class="seg-tenue">· ${pasos.length}</span></h2>
          <${Menu} etiqueta="Añadir paso" alinear="fin"
            disparador=${html`<${Boton} variante="secundario" tamano="sm" icono="plus">Añadir paso</${Boton}>`}
            elementos=${Object.entries(TIPOS_PASO).map(([tipo, t]) => ({ etiqueta: t.nombre, icono: t.icono, alPulsar: () => anadir(tipo) }))} />
        </div>
        <p class="seg-tenue seg-editor__ayuda" id="seg-ayuda-mover">Arrastra un paso por su asa o, con el foco en el asa, usa las flechas arriba y abajo para moverlo.</p>
        <${Campo} etiqueta="Nombre del seguimiento" valor=${nombre} alCambiar=${(v) => { sucio.current = true; setNombre(v); }} />
        <${ListaPasos} pasos=${pasos} plantillas=${plantillas} elegido=${elegido} problemas=${problemas}
          alElegir=${setElegido} alMover=${mover} />
        <p class="seg-oculto" role="status" aria-live="polite">${anuncio}</p>
      </section>
      ${!movil && html`<aside class="seg-editor__panel" aria-label="Detalle del paso">
        ${editorPaso || html`<${Tarjeta} titulo="Elige un paso" clase="seg-editor__vacio">
          <p class="seg-tenue">Pulsa un paso de la lista para cambiar su espera, su plantilla o su condición.</p>
          <p class="seg-tenue">Empieza con: ${inicial.disparadorTexto}</p>
        </${Tarjeta}>`}
      </aside>`}
    </div>
    ${movil && html`<${Panel} abierto=${!!pasoElegido} titulo=${pasoElegido?.titulo ?? 'Paso'} alCerrar=${() => setElegido(null)}>${editorPaso}</${Panel}>`}

    <${Calendario} seguimientoId=${inicial.id} pasos=${pasos} proposito=${inicial.proposito} />
  </div>`;
}

/** Lista de pasos reordenable. */
function ListaPasos({ pasos, plantillas, elegido, problemas, alElegir, alMover }) {
  const [arrastrando, setArrastrando] = useState(/** @type {number|null} */ (null));
  const [sobre, setSobre] = useState(/** @type {number|null} */ (null));
  const asas = useRef(/** @type {Record<string, HTMLButtonElement|null>} */ ({}));
  const moverConFoco = (/** @type {number} */ i, /** @type {number} */ delta) => {
    const id = pasos[i]?.id;
    alMover(i, i + delta);
    requestAnimationFrame(() => asas.current[id]?.focus());
  };
  return html`<ol class="seg-editor__pasos" aria-label="Pasos del recorrido">
    ${pasos.map((p, i) => {
      const tipo = TIPOS_PASO[p.tipo] ?? { nombre: p.tipo, icono: 'circle' };
      const propios = problemas.filter((x) => x.pasoId === p.id);
      const error = propios.some((x) => x.nivel === 'error');
      return html`<li key=${p.id}
        class=${claseSi('seg-editable', `seg-paso--${p.tipo}`, elegido === p.id && 'es-elegido', arrastrando === i && 'es-arrastrado', sobre === i && arrastrando !== i && 'es-destino', error && 'es-error')}
        draggable="true"
        onDragStart=${(e) => { setArrastrando(i); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)); }}
        onDragOver=${(e) => { e.preventDefault(); if (sobre !== i) setSobre(i); }}
        onDragLeave=${() => setSobre((s) => (s === i ? null : s))}
        onDrop=${(e) => { e.preventDefault(); const desde = Number(e.dataTransfer.getData('text/plain')); setArrastrando(null); setSobre(null); if (Number.isInteger(desde)) alMover(desde, i); }}
        onDragEnd=${() => { setArrastrando(null); setSobre(null); }}>
        <button type="button" class="seg-editable__asa" ref=${(el) => { asas.current[p.id] = el; }}
          aria-label=${`Mover «${p.titulo}», paso ${i + 1} de ${pasos.length}`} aria-describedby="seg-ayuda-mover"
          onKeyDown=${(e) => {
            if (e.key === 'ArrowUp') { e.preventDefault(); moverConFoco(i, -1); }
            else if (e.key === 'ArrowDown') { e.preventDefault(); moverConFoco(i, 1); }
          }}><${Icono} nombre="grip-vertical" tamano=${20} /></button>
        <button type="button" class="seg-editable__cuerpo" aria-pressed=${elegido === p.id ? 'true' : 'false'} onClick=${() => alElegir(elegido === p.id ? null : p.id)}>
          <span class="seg-paso__marca" aria-hidden="true"><${Icono} nombre=${tipo.icono} tamano=${16} /></span>
          <span class="seg-editable__textos">
            <span class="seg-paso__titulo"><span class="seg-tenue">${i + 1}.</span> ${p.titulo || 'Sin nombre'}</span>
            <span class="seg-tenue">${describirPaso(p, plantillas)}</span>
          </span>
          ${propios.length > 0 && html`<span class=${claseSi('seg-editable__problema', error ? 'es-error' : 'es-aviso')} title=${propios.map((x) => x.texto).join(' ')}>
            <${Icono} nombre=${error ? 'circle-alert' : 'info'} tamano=${16} etiqueta=${error ? 'Tiene algo por resolver' : 'Tiene un aviso'} /></span>`}
        </button>
      </li>`;
    })}
  </ol>`;
}

/** Edición del paso elegido. */
function EditorPaso({ paso, indice, total, plantillas, plantillasPorId, variablesConocidas, problemas, alCambiar, alMover, alQuitar }) {
  const c = paso.config ?? {};
  const tipo = TIPOS_PASO[paso.tipo] ?? { nombre: paso.tipo, icono: 'circle', ayuda: '' };
  const num = (/** @type {any} */ v) => (v === '' || v == null ? undefined : Number(v));
  const pl = plantillasPorId[c.plantillaId];
  const sueltas = pl ? pl.variables.filter((v) => !variablesConocidas.includes(v)) : [];

  const campos = () => {
    switch (paso.tipo) {
      case 'esperar': return html`<div class="seg-campos seg-campos--tres">
          <${Campo} etiqueta="Días" tipo="numero" min="0" valor=${c.dias ?? ''} alCambiar=${(v) => alCambiar({ config: { dias: num(v) } })} />
          <${Campo} etiqueta="Semanas" tipo="numero" min="0" valor=${c.semanas ?? ''} alCambiar=${(v) => alCambiar({ config: { semanas: num(v) } })} />
          <${Campo} etiqueta="Meses" tipo="numero" min="0" valor=${c.meses ?? ''} alCambiar=${(v) => alCambiar({ config: { meses: num(v) } })} />
        </div>
        <${Campo} etiqueta="A qué hora sale el paso siguiente" tipo="hora" valor=${c.hora ?? ''} alCambiar=${(v) => alCambiar({ config: { hora: v || undefined } })}
          ayuda="Opcional. Fuera del horario legal el mensaje espera a la siguiente hora permitida." />
        <${Casilla} etiqueta="Contar desde el inicio del seguimiento" marcado=${!!c.desdeInicio} alCambiar=${(v) => alCambiar({ config: { desdeInicio: v || undefined } })}
          descripcion="Si no, cuenta desde el paso anterior." />`;
      case 'enviar': return html`<${Selector} etiqueta="Plantilla" buscable=${true} valor=${c.plantillaId ?? ''} alCambiar=${(v) => alCambiar({ config: { plantillaId: v } })}
          opciones=${plantillas.map((x) => ({ valor: x.id, etiqueta: x.nombre, descripcion: `${x.categoria === 'marketing' ? 'Promocional' : 'De servicio'} · ${APROBACION[x.estadoAprobacion] ?? x.estadoAprobacion}` }))} />
        ${pl && html`<div class="seg-vista-mensaje">
          <span class="seg-tenue">Así lo ve el cliente</span>
          <${Burbuja} vista="cliente" mensaje=${{ direccion: 'saliente', tipo: 'plantilla', canal: 'whatsapp', cuerpo: pl.cuerpo, botones: pl.botones }} />
          <${Chip} tono=${pl.estadoAprobacion === 'aprobada' || pl.estadoAprobacion === 'recategorizada' ? 'exito' : pl.estadoAprobacion === 'en-revision' ? 'aviso' : 'peligro'}>${APROBACION[pl.estadoAprobacion] ?? pl.estadoAprobacion}</${Chip}>
        </div>`}
        ${sueltas.map((v) => html`<${Campo} key=${v} etiqueta=${`Valor de {{${v}}}`} valor=${c.variables?.[v] ?? ''}
          alCambiar=${(x) => alCambiar({ config: { variables: { ...(c.variables || {}), [v]: x } } })} />`)}
        <${Selector} etiqueta="Tipo de mensaje" valor=${c.proposito ?? ''} alCambiar=${(v) => alCambiar({ config: { proposito: v || undefined } })}
          opciones=${[{ valor: '', etiqueta: 'El del seguimiento' }, { valor: 'servicio', etiqueta: 'De servicio', descripcion: 'Llega a quien autorizó mensajes de su acuario' }, { valor: 'promociones', etiqueta: 'Promocional', descripcion: 'Solo llega a quien autorizó promociones' }]} />`;
      case 'condicion': return html`<${Selector} etiqueta="Qué se comprueba" valor=${c.si ?? ''} alCambiar=${(v) => alCambiar({ config: { si: v } })}
          opciones=${Object.entries(CONDICIONES).map(([valor, etiqueta]) => ({ valor, etiqueta }))} />
        ${c.si === 'compro-categoria' && html`<div class="seg-campos">
          <${Campo} etiqueta="Categoría" valor=${c.valor ?? ''} alCambiar=${(v) => alCambiar({ config: { valor: v } })} ayuda="Por ejemplo: alimento, acondicionador. Usa * para cualquier compra." />
          <${Campo} etiqueta="En los últimos (días)" tipo="numero" min="1" valor=${c.dias ?? ''} alCambiar=${(v) => alCambiar({ config: { dias: num(v) } })} />
        </div>`}
        <${Selector} etiqueta="Si se cumple" valor=${c.entonces ?? ''} alCambiar=${(v) => alCambiar({ config: { entonces: v } })}
          opciones=${Object.entries(ENTONCES).map(([valor, etiqueta]) => ({ valor, etiqueta }))} />`;
      case 'tarea': return html`<${Selector} etiqueta="Tipo de tarea" valor=${c.tipo ?? 'general'} alCambiar=${(v) => alCambiar({ config: { tipo: v } })}
          opciones=${Object.entries(TIPOS_TAREA).map(([valor, etiqueta]) => ({ valor, etiqueta }))} />
        <${Campo} etiqueta="Qué debe hacer el equipo" tipo="area" filas=${2} valor=${c.titulo ?? ''} alCambiar=${(v) => alCambiar({ config: { titulo: v } })} />
        <${Selector} etiqueta="Para quién" valor=${c.rolDestino ?? 'atencion'} alCambiar=${(v) => alCambiar({ config: { rolDestino: v } })}
          opciones=${Object.entries(ROLES_TAREA).map(([valor, etiqueta]) => ({ valor, etiqueta }))} />`;
      case 'bono': return html`<div class="seg-campos">
          <${Campo} etiqueta="Descuento" tipo="numero" min="1" max="90" sufijo="%" valor=${c.porcentaje ?? ''} alCambiar=${(v) => alCambiar({ config: { porcentaje: num(v) } })} />
          ${c.vigencia === 'cumpleanos'
            ? html`<p class="seg-tenue">Vale durante el mes del cumpleaños.</p>`
            : html`<${Campo} etiqueta="Vigencia (días)" tipo="numero" min="1" valor=${c.vigencia?.dias ?? ''} alCambiar=${(v) => alCambiar({ config: { vigencia: { dias: num(v) } } })} />`}
        </div>`;
      case 'salida': return html`<${Campo} etiqueta="Motivo que queda en la hoja de vida" valor=${c.motivo ?? ''} alCambiar=${(v) => alCambiar({ config: { motivo: v } })} />`;
      default: return null;
    }
  };

  return html`<div class="seg-editor-paso">
    <div class="seg-editor-paso__tipo"><span class="seg-paso__marca" aria-hidden="true"><${Icono} nombre=${tipo.icono} tamano=${16} /></span>
      <span><strong>${tipo.nombre}</strong><span class="seg-tenue"> · paso ${indice + 1} de ${total}</span><br /><span class="seg-tenue">${tipo.ayuda}</span></span></div>
    ${problemas.map((x, k) => html`<${Aviso} key=${k} tono=${x.nivel === 'error' ? 'aviso' : 'info'}>${x.texto}</${Aviso}>`)}
    <${Campo} etiqueta="Nombre del paso" valor=${paso.titulo} alCambiar=${(v) => alCambiar({ titulo: v })} requerido=${true} />
    ${campos()}
    <div class="seg-editor-paso__pie">
      <${Boton} variante="discreto" tamano="sm" icono="arrow-up" deshabilitado=${indice === 0} alPulsar=${() => alMover(-1)}>Subir</${Boton}>
      <${Boton} variante="discreto" tamano="sm" icono="arrow-down" deshabilitado=${indice === total - 1} alPulsar=${() => alMover(1)}>Bajar</${Boton}>
      <${Boton} variante="peligro" tamano="sm" icono="trash-2" alPulsar=${alQuitar}>Quitar paso</${Boton}>
    </div>
  </div>`;
}

/** Calendario de ejemplo: qué recibiría un cliente que compra hoy. */
function Calendario({ seguimientoId, pasos, proposito }) {
  const [cliente, setCliente] = useState(/** @type {any} */ (null));
  const [estable, setEstable] = useState(pasos);
  useEffect(() => { const t = setTimeout(() => setEstable(pasos), 600); return () => clearTimeout(t); }, [pasos]);
  const q = usarConsulta('seguimientos.probar', { seguimiento: { id: seguimientoId, pasos: estable, proposito }, ...(cliente ? { clienteId: cliente.id } : {}) });
  const filas = q.datos.value;
  const visibles = (filas ?? []).filter((f) => f.paso.tipo !== 'esperar');
  /** @type {Map<string, any[]>} */
  const porDia = new Map();
  for (const f of visibles) { const k = diaCivil(f.saleEn ?? f.instante); if (!porDia.has(k)) porDia.set(k, []); porDia.get(k).push(f); }

  return html`<section class="seg-seccion seg-calendario" aria-labelledby="seg-calendario-titulo">
    <div class="seg-seccion__cabecera">
      <div>
        <h2 id="seg-calendario-titulo" class="seg-seccion__titulo">Calendario de ejemplo</h2>
        <p class="seg-tenue">Qué recibiría ${filas?.[0]?.cliente?.nombre ?? 'un cliente'} si el seguimiento empezara hoy, con las reglas de horario, tope y autorizaciones.</p>
      </div>
      <div class="seg-calendario__cliente"><${BuscarCliente} etiqueta="Probar con otro cliente" valor=${cliente} alCambiar=${setCliente} /></div>
    </div>
    ${q.estado.value === 'error' && !filas ? html`<${ErrorCarga} mensaje=${q.error.value?.mensaje} alReintentar=${() => q.recargar()} />`
      : !filas ? html`<${Esqueleto} forma="lista" filas=${4} />`
        : !visibles.length ? html`<${Vacio} compacto=${true} ilustracion="burbujas" titulo="Todavía no hay mensajes ni tareas" texto="Añade un paso de mensaje, tarea o bono para ver el calendario." />`
          : html`<ol class="seg-calendario__dias">${[...porDia.entries()].map(([dia, fs]) => html`<li key=${dia} class="seg-calendario__dia">
              <span class="seg-calendario__fecha">${formatoFecha(dia, 'larga')}</span>
              <ol class="seg-calendario__pasos">${fs.map((f) => html`<li key=${f.paso.id} class=${claseSi('seg-calendario__paso', f.omitidoPor && 'es-omitido')}>
                <span class="seg-calendario__hora">${formatoHora(f.saleEn ?? f.instante)}</span>
                <div class="seg-calendario__contenido">
                  <span class="seg-paso__titulo"><${Icono} nombre=${TIPOS_PASO[f.paso.tipo]?.icono ?? 'circle'} tamano=${16} /> ${f.paso.titulo}</span>
                  ${f.omitidoPor && html`<span class="seg-calendario__nota es-omitido"><${Icono} nombre="ban" tamano=${16} />No saldría: ${f.omitidoPor}</span>`}
                  ${f.saleEn && html`<span class="seg-calendario__nota"><${Icono} nombre="clock" tamano=${16} />Se corre a ${formatoFecha(f.saleEn, 'dia')}, ${formatoHora(f.saleEn)}${f.retenidoPor ? `: ${f.retenidoPor}` : ''}</span>`}
                  ${f.burbuja && html`<div class="seg-calendario__burbuja"><${Burbuja} vista="cliente" mensaje=${{ direccion: 'saliente', tipo: 'plantilla', canal: 'whatsapp', cuerpo: f.burbuja.cuerpo, botones: f.burbuja.botones }} /></div>`}
                  ${!f.burbuja && f.paso.tipo !== 'enviar' && html`<span class="seg-tenue">${describirPaso(f.paso)}</span>`}
                </div>
              </li>`)}</ol>
            </li>`)}</ol>`}
  </section>`;
}
