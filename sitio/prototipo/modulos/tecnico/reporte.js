// @ts-check
/**
 * `#/tecnico/visita/:id/reporte` (PV-15): el reporte se hace durante la visita, en pasos cortos y con
 * el pulgar. Todo se guarda primero en el teléfono; sin conexión el envío queda en cola y sale solo.
 * Consulta del hash: `paso` (1–9).
 */
import { html } from '../../app/html.js';
import { useState, useEffect } from 'preact/hooks';
import { usarConsulta } from '../../app/api.js';
import { navegar, construir } from '../../app/enrutador.js';
import { formatoFecha, formatoHora, formatoPesos, pluralizar } from '../../nucleo/formato.js';
import { sumarDias } from '../../nucleo/tiempo.js';
import { redactarRecomendaciones } from '../../nucleo/asistente.js';
import {
  Boton, Chip, Icono, Tarjeta, Vacio, ErrorCarga, Esqueleto, Campo, Aviso, notificar,
} from '../../ui/index.js';
import {
  usarTecnico, precargarVistas, EstadoConexion, ChipVisita, estadoVisible, nombreCorto, parametrosCon, fueraDeRango, textoRango,
  textoFrecuencia, cifra, ahora, hoy, FRASES_ESTADO, ACTIVIDADES, FRASES_OBSERVACION,
  FRASES_OBSERVACION_GENERAL, FRASES_RECOMENDACION, TERMINADAS,
} from './comun.js';
import {
  local, asegurarBorrador, descartarBorrador, editar, agregarFoto, quitarFoto, solicitarEnvio, marcar, pendientesDe, enLinea, problema,
} from './sincronia.js';
import { CapturaFoto, verFoto, precargarGaleria } from './fotos.js';
import { DialogoFallida } from './visita.js';

const PASOS = [
  { id: 'antes', titulo: 'Foto del antes', icono: 'camera' },
  { id: 'revision', titulo: 'Lista de verificación', icono: 'list-checks' },
  { id: 'actividades', titulo: 'Actividades', icono: 'wrench' },
  { id: 'agua', titulo: 'Parámetros del agua', icono: 'droplet' },
  { id: 'despues', titulo: 'Foto del después', icono: 'camera' },
  { id: 'recomendaciones', titulo: 'Recomendaciones', icono: 'message-square-text' },
  { id: 'producto', titulo: 'Producto y frecuencia', icono: 'package' },
  { id: 'cliente', titulo: 'Confirmación del cliente', icono: 'user-check' },
  { id: 'enviar', titulo: 'Revisar y enviar', icono: 'send' },
];

const MOTIVOS_PRODUCTO = ['Ayuda a mantener estables los parámetros.', 'El carbón está saturado.', 'Plantas con falta de nutrientes.', 'El alimento actual deja mucho residuo.'];

/**
 * Lo que falta para enviar, con el paso donde se completa.
 * @param {any} b @param {string[]} items @returns {{paso:number, texto:string}[]}
 */
export function faltantes(b, items) {
  const c = b.campos || {};
  const lista = [];
  const check = (/** @type {string} */ item) => (c.checklist || []).find((/** @type {any} */ x) => x.item === item);
  if (!b.fotos.antes.length) lista.push({ paso: 1, texto: 'la foto del antes' });
  if (!String(c.estadoInicial || '').trim()) lista.push({ paso: 1, texto: 'cómo encontraste el acuario' });
  if (items.some((i) => typeof check(i)?.ok !== 'boolean')) lista.push({ paso: 2, texto: 'revisar todos los puntos de la lista' });
  if ((c.checklist || []).some((/** @type {any} */ x) => x.ok === false && !String(x.nota || '').trim())) lista.push({ paso: 2, texto: 'la nota de cada punto con observación' });
  if (!c.actividades?.length) lista.push({ paso: 3, texto: 'las actividades realizadas' });
  if (!b.fotos.despues.length) lista.push({ paso: 5, texto: 'la foto del después' });
  if (!String(c.recomendaciones || '').trim()) lista.push({ paso: 6, texto: 'las recomendaciones' });
  if (!c.productosSugeridos?.length && !c.sinProducto) lista.push({ paso: 7, texto: 'el producto sugerido o «ninguno»' });
  if (!c.frecuenciaRecomendadaDias) lista.push({ paso: 7, texto: 'la frecuencia del próximo mantenimiento' });
  if (!c.conformidad && !c.sinConformidad) lista.push({ paso: 8, texto: 'la confirmación del cliente' });
  return lista;
}

export default function Reporte({ params = {}, consulta = {} }) {
  usarTecnico();
  precargarVistas();
  precargarGaleria();
  const datos = usarConsulta('tecnico.visita', { citaId: params.id });
  const d = datos.datos.value;
  const paso = Math.min(PASOS.length, Math.max(1, Number(consulta.paso) || 1));
  const [fallida, setFallida] = useState(false);
  const volver = html`<a class="tec-volver" href=${`#/tecnico/visita/${params.id}`}><${Icono} nombre="arrow-left" tamano=${20} />Visita</a>`;

  const listo = d && d.cita.id === params.id;
  const b = listo ? local.value.borradores[params.id] ?? null : null;
  const estado = listo ? estadoVisible(d.cita) : null;
  // Abre el borrador en el teléfono si la visita está en curso y aún no lo tiene.
  const sinCola = listo && !pendientesDe(params.id).length;
  useEffect(() => {
    if (!listo) return;
    if (!b && d.cita.estado === 'en-curso' && !['enviado', 'entregado'].includes(d.reporte?.estado)) asegurarBorrador(d.cita.id, { reporte: d.reporte, cliente: d.cliente?.nombre });
    // Cerrada en el servidor y sin nada pendiente: el borrador del teléfono ya no hace falta.
    if (b && sinCola && TERMINADAS.includes(d.cita.estado) && !b.fallida && !b.enviarSolicitado) descartarBorrador(d.cita.id);
  }, [listo, !!b, d?.cita?.estado, sinCola]);

  if (datos.estado.value === 'error' && !d) {
    const codigo = datos.error.value?.codigo;
    return html`<div class="tec-pagina">${volver}<h1 class="sr-only">Reporte de la visita</h1>
      ${codigo === 'NO_ENCONTRADO' || codigo === 'SIN_PERMISO'
        ? html`<${Vacio} ilustracion="pez-roca" titulo="Esta visita no está en tu agenda" texto="Revisa tu ruta de hoy." accion=${{ etiqueta: 'Ver mi día', href: '/tecnico' }} />`
        : html`<${ErrorCarga} mensaje=${datos.error.value?.mensaje} alReintentar=${() => datos.recargar()} />`}</div>`;
  }
  if (!listo) return html`<div class="tec-pagina">${volver}<h1 class="sr-only">Reporte de la visita</h1><${Esqueleto} forma="tarjeta" filas=${3} /></div>`;

  const { cita, cliente } = d;

  // Ya terminada y sin nada en el teléfono: el reporte está en el servidor.
  if (TERMINADAS.includes(cita.estado) && (!b || (sinCola && !b.enviarSolicitado && !b.fallida))) return html`<${Terminado} d=${d} volver=${volver} />`;
  // Aún no ha llegado.
  const empezada = estado === 'en-curso' || cita.estado === 'en-curso' || b?.estadoLocal === 'en-curso';
  if (!empezada && !b?.enviarSolicitado && !b?.fallida) {
    return html`<div class="tec-pagina">${volver}
      <header class="tec-cabeza-visita"><h1 class="tec-titulo">Reporte de ${cliente?.nombre ?? 'la visita'}</h1>
        <p class="tec-tenue">${formatoHora(cita.inicio)} · ${cita.tipoServicio?.nombre ?? 'Visita'}</p></header>
      <${Vacio} ilustracion="manguera" titulo="Marca tu llegada para empezar"
        texto="El reporte guarda la hora de llegada y la de salida. Lo puedes llenar sin conexión."
        accion=${{ etiqueta: 'Llegué', alPulsar: () => marcar(cita.id, 'en-curso', { reporte: d.reporte, cliente: cliente?.nombre }) }} />
    </div>`;
  }
  if (!b) return html`<div class="tec-pagina">${volver}<h1 class="sr-only">Reporte de la visita</h1><${Esqueleto} forma="tarjeta" filas=${3} /></div>`;
  if (b.fallida) {
    return html`<div class="tec-pagina">${volver}<h1 class="tec-titulo">Visita no realizada</h1>
      <${EstadoConexion} />
      <${Aviso} tono="aviso">Motivo: ${b.fallida.motivo}. ${enLinea.value ? 'Se está enviando a coordinación.' : 'Se envía a coordinación al volver la conexión.'}</${Aviso}>
      <${Boton} variante="principal" tamano="lg" icono="sun" href="/tecnico">Volver a Mi día</${Boton}></div>`;
  }
  if (b.enviarSolicitado) return html`<${EnCola} b=${b} d=${d} volver=${volver} />`;

  const items = d.items || [];
  const falta = faltantes(b, items);
  const ir = (/** @type {number} */ n) => navegar(construir(`/tecnico/visita/${cita.id}/reporte`, {}, n > 1 ? { paso: String(n) } : {}), { reemplazar: true });
  const p = PASOS[paso - 1];
  const faltaAqui = falta.filter((f) => f.paso === paso);
  const props = { b, d, ir, items };

  return html`<div class="tec-pagina tec-pagina--pasos">
    <header class="tec-pasos-cabeza">
      <div class="tec-pasos-cabeza__fila">
        ${volver}
        <span class="tec-tenue">${cliente?.nombre ?? ''}</span>
      </div>
      <p class="tec-pasos-cabeza__conteo">Paso ${paso} de ${PASOS.length}</p>
      <h1 class="tec-titulo">${p.titulo}</h1>
      <ol class="tec-progreso" aria-label="Pasos del reporte">
        ${PASOS.map((x, i) => {
          const incompleto = falta.some((f) => f.paso === i + 1);
          return html`<li key=${x.id} class=${`${i + 1 === paso ? 'es-actual' : ''}${i + 1 < paso && !incompleto ? ' es-hecho' : ''}${i + 1 < paso && incompleto ? ' es-incompleto' : ''}`}>
            <button type="button" onClick=${() => ir(i + 1)} aria-current=${i + 1 === paso ? 'step' : undefined} aria-label=${`Paso ${i + 1}: ${x.titulo}${incompleto ? ', incompleto' : ''}`}></button>
          </li>`;
        })}
      </ol>
    </header>

    <${EstadoConexion} compacto=${true} />
    ${b.error && html`<${Aviso} tono="peligro">${b.error}</${Aviso}>`}
    ${p.id !== 'enviar' && faltaAqui.length > 0 && html`<p class="tec-tenue tec-falta"><${Icono} nombre="info" tamano=${16} />Falta ${faltaAqui.map((f) => f.texto).join(' y ')}. Puedes seguir y completarlo al final.</p>`}

    <div class="tec-paso" key=${p.id}>
      ${p.id === 'antes' && html`<${PasoAntes} ...${props} />`}
      ${p.id === 'revision' && html`<${PasoRevision} ...${props} />`}
      ${p.id === 'actividades' && html`<${PasoActividades} ...${props} />`}
      ${p.id === 'agua' && html`<${PasoAgua} ...${props} />`}
      ${p.id === 'despues' && html`<${PasoDespues} ...${props} />`}
      ${p.id === 'recomendaciones' && html`<${PasoRecomendaciones} ...${props} />`}
      ${p.id === 'producto' && html`<${PasoProducto} ...${props} />`}
      ${p.id === 'cliente' && html`<${PasoCliente} ...${props} />`}
      ${p.id === 'enviar' && html`<${PasoEnviar} ...${props} falta=${falta} />`}
    </div>

    ${p.id === 'antes' && html`<div class="tec-fallida"><${Boton} variante="discreto" icono="circle-x" alPulsar=${() => setFallida(true)}>No se pudo realizar la visita</${Boton}></div>`}

    <nav class="tec-barra-pasos" aria-label="Navegación del reporte">
      <${Boton} tamano="lg" icono="arrow-left" deshabilitado=${paso === 1} alPulsar=${() => ir(paso - 1)}>Atrás</${Boton}>
      ${paso < PASOS.length
        ? html`<${Boton} variante="principal" tamano="lg" iconoFinal="arrow-right" alPulsar=${() => ir(paso + 1)}>Siguiente</${Boton}>`
        : html`<${Boton} variante="principal" tamano="lg" icono="send" deshabilitado=${falta.length > 0} alPulsar=${() => enviar(b, cliente)}>Enviar reporte</${Boton}>`}
    </nav>
    <${DialogoFallida} abierto=${fallida} cliente=${cliente} citaId=${cita.id} alCerrar=${() => setFallida(false)} />
  </div>`;
}

/** @param {any} b @param {any} cliente */
function enviar(b, cliente) {
  solicitarEnvio(b.citaId);
  if (!enLinea.value) notificar({ tono: 'info', texto: `Reporte guardado en el teléfono. Se envía a ${nombreCorto(cliente)} apenas vuelva la conexión.` });
}

/** Frases para tocar. @param {{frases: string[], alElegir: (f: string) => void, elegidas?: string[]}} p */
function Frases({ frases, alElegir, elegidas = [] }) {
  return html`<div class="tec-frases" role="group" aria-label="Frases frecuentes">
    ${frases.map((f) => html`<button key=${f} type="button" class=${`tec-frase${elegidas.includes(f) ? ' es-elegida' : ''}`} aria-pressed=${elegidas.includes(f) ? 'true' : 'false'} onClick=${() => alElegir(f)}>${f}</button>`)}
  </div>`;
}

/** Añade una frase a un texto sin repetirla. @param {string} texto @param {string} frase */
const sumarFrase = (texto, frase) => (String(texto || '').includes(frase) ? texto : `${String(texto || '').trim()} ${frase}`.trim());

function PasoAntes({ b, d }) {
  const c = b.campos;
  return html`
    <${CapturaFoto} titulo="Foto del antes" momento="antes" fotos=${b.fotos.antes}
      alAgregar=${(src) => agregarFoto(b.citaId, 'antes', src)} alQuitar=${(id) => quitarFoto(b.citaId, 'antes', id)} />
    <section class="tec-bloque">
      <h2 class="tec-subtitulo">¿Cómo encontraste el acuario?</h2>
      <${Frases} frases=${FRASES_ESTADO} elegidas=${FRASES_ESTADO.filter((f) => String(c.estadoInicial || '').includes(f))}
        alElegir=${(f) => editar(b.citaId, { estadoInicial: sumarFrase(c.estadoInicial, f) })} />
      <${Campo} etiqueta="Estado al llegar" tipo="area" filas=${3} valor=${c.estadoInicial || ''} marcador="Describe en una frase cómo estaba al llegar"
        alCambiar=${(v) => editar(b.citaId, { estadoInicial: v })} />
    </section>`;
}

function PasoRevision({ b, items }) {
  const lista = b.campos.checklist || [];
  const de = (/** @type {string} */ item) => lista.find((/** @type {any} */ x) => x.item === item);
  /** @param {string} item @param {any} cambio */
  const fijar = (item, cambio) => {
    const otros = lista.filter((/** @type {any} */ x) => x.item !== item);
    const previo = de(item) ?? { item };
    const nuevo = { ...previo, ...cambio, manual: cambio.manual ?? true };
    const orden = items.map((i) => (i === item ? nuevo : otros.find((/** @type {any} */ x) => x.item === i))).filter(Boolean);
    editar(b.citaId, { checklist: orden });
  };
  return html`<p class="tec-tenue">Marca cada punto. Si algo no está bien, deja una nota corta: el cliente la verá en su reporte.</p>
    <ul class="tec-revision">
      ${items.map((item) => {
        const x = de(item);
        return html`<li key=${item} class=${`tec-revision__item${x?.ok === false ? ' es-observacion' : x?.ok ? ' es-bien' : ''}`}>
          <p class="tec-revision__nombre">${item}</p>
          <div class="tec-revision__botones" role="group" aria-label=${item}>
            <button type="button" class=${`tec-marca tec-marca--bien${x?.ok === true ? ' es-elegida' : ''}`} aria-pressed=${x?.ok === true ? 'true' : 'false'}
              onClick=${() => fijar(item, { ok: true, nota: '' })}><${Icono} nombre="circle-check" />Bien</button>
            <button type="button" class=${`tec-marca tec-marca--mal${x?.ok === false ? ' es-elegida' : ''}`} aria-pressed=${x?.ok === false ? 'true' : 'false'}
              onClick=${() => fijar(item, { ok: false })}><${Icono} nombre="triangle-alert" />Observación</button>
          </div>
          ${x?.ok === false && html`<div class="tec-revision__nota">
            <${Frases} frases=${[...(FRASES_OBSERVACION[item] || []), ...FRASES_OBSERVACION_GENERAL]} elegidas=${[...(FRASES_OBSERVACION[item] || []), ...FRASES_OBSERVACION_GENERAL].filter((f) => String(x.nota || '').includes(f))}
              alElegir=${(f) => fijar(item, { ok: false, nota: sumarFrase(x.nota, f) })} />
            <${Campo} etiqueta=${`Nota sobre ${item.toLowerCase()}`} tipo="area" filas=${2} valor=${x.nota || ''} error=${!String(x.nota || '').trim() ? 'Escribe qué encontraste.' : undefined}
              alCambiar=${(v) => fijar(item, { ok: false, nota: v })} />
          </div>`}
        </li>`;
      })}
    </ul>`;
}

function PasoActividades({ b }) {
  const elegidas = b.campos.actividades || [];
  const [otra, setOtra] = useState('');
  const extra = elegidas.filter((a) => !ACTIVIDADES.includes(a));
  const alternar = (/** @type {string} */ a) => editar(b.citaId, { actividades: elegidas.includes(a) ? elegidas.filter((x) => x !== a) : [...elegidas, a] });
  const agregar = () => { const t = otra.trim(); if (!t) return; if (!elegidas.includes(t)) editar(b.citaId, { actividades: [...elegidas, t] }); setOtra(''); };
  return html`<p class="tec-tenue">Toca lo que hiciste en esta visita.</p>
    <ul class="tec-checks">
      ${[...ACTIVIDADES, ...extra].map((a) => html`<li key=${a}>
        <button type="button" class=${`tec-check${elegidas.includes(a) ? ' es-elegida' : ''}`} role="checkbox" aria-checked=${elegidas.includes(a) ? 'true' : 'false'} onClick=${() => alternar(a)}>
          <span class="tec-check__caja" aria-hidden="true">${elegidas.includes(a) && html`<${Icono} nombre="check" tamano=${16} />`}</span>${a}
        </button>
      </li>`)}
    </ul>
    <div class="tec-fila-campo">
      <${Campo} etiqueta="Otra actividad" valor=${otra} alCambiar=${setOtra} marcador="Por ejemplo: cambio del difusor" onKeyDown=${(e) => { if (e.key === 'Enter') agregar(); }} />
      <${Boton} icono="plus" alPulsar=${agregar} deshabilitado=${!otra.trim()}>Añadir</${Boton}>
    </div>
    <p class="tec-tenue">${pluralizar(elegidas.length, 'actividad marcada', 'actividades marcadas')}</p>`;
}

function PasoAgua({ b, d }) {
  const params = parametrosCon(d.rangos);
  const valores = b.campos.parametros || {};
  const lista = b.campos.checklist || [];
  const ultima = d.historialParametros.filter((x) => x.acuarioId === d.acuarios[0]?.id).at(-1);
  const calidad = lista.find((/** @type {any} */ x) => x.item === 'Calidad del agua');
  const fuera = params.filter((p) => fueraDeRango(p, valores[p.clave]));

  /** @param {string} clave @param {number|null} v */
  const fijar = (clave, v) => {
    const nuevos = { ...valores, [clave]: v };
    const cambios = /** @type {any} */ ({ parametros: nuevos });
    const fueraAhora = params.filter((p) => fueraDeRango(p, nuevos[p.clave]));
    // Un parámetro fuera de rango precarga la observación en «Calidad del agua» si nadie la marcó a mano.
    if (d.items.includes('Calidad del agua') && (!calidad || !calidad.manual)) {
      const otros = lista.filter((/** @type {any} */ x) => x.item !== 'Calidad del agua');
      const item = fueraAhora.length
        ? { item: 'Calidad del agua', ok: false, manual: false, nota: `Fuera de rango: ${fueraAhora.map((p) => `${p.nombre} ${cifra(Number(nuevos[p.clave]))}${p.unidad ? ` ${p.unidad}` : ''}`).join(', ')}.` }
        : null;
      if (item || calidad) cambios.checklist = d.items.map((i) => (i === 'Calidad del agua' ? item : otros.find((/** @type {any} */ x) => x.item === i))).filter(Boolean);
    }
    editar(b.citaId, cambios);
  };
  /** @param {any} p @param {number} signo */
  const paso = (p, signo) => {
    const base = valores[p.clave] ?? ultima?.parametros?.[p.clave] ?? (p.min + p.max) / 2;
    const v = Math.max(0, Math.round((Number(base) + signo * p.paso) * 100) / 100);
    fijar(p.clave, v);
  };
  return html`<p class="tec-tenue">Anota lo que mediste. Lo que sale del rango recomendado se resalta y se explica al cliente.</p>
    <ul class="tec-parametros">
      ${params.map((p) => {
        const v = valores[p.clave];
        const f = fueraDeRango(p, v);
        const previo = ultima?.parametros?.[p.clave];
        return html`<li key=${p.clave} class=${`tec-parametro${f ? ' es-fuera' : v != null ? ' es-bien' : ''}`}>
          <div class="tec-parametro__textos">
            <label class="tec-parametro__nombre" for=${`tec-p-${p.clave}`}>${p.nombre}${p.unidad ? html` <span class="tec-tenue">(${p.unidad})</span>` : ''}</label>
            <span class="tec-tenue">Rango ${textoRango(p)}${previo != null ? ` · antes ${cifra(Number(previo))}` : ''}</span>
          </div>
          <div class="tec-parametro__control">
            <button type="button" class="tec-paso-boton" aria-label=${`Bajar ${p.nombre}`} onClick=${() => paso(p, -1)}><${Icono} nombre="minus" /></button>
            <input id=${`tec-p-${p.clave}`} class="tec-parametro__entrada" type="number" inputmode="decimal" step=${p.paso} min="0"
              value=${v ?? ''} placeholder="—" aria-describedby=${`tec-p-${p.clave}-e`}
              onInput=${(e) => { const t = e.currentTarget.value; fijar(p.clave, t === '' ? null : Number(t)); }} />
            <button type="button" class="tec-paso-boton" aria-label=${`Subir ${p.nombre}`} onClick=${() => paso(p, 1)}><${Icono} nombre="plus" /></button>
          </div>
          <span id=${`tec-p-${p.clave}-e`} class="tec-parametro__estado">
            ${v == null ? 'Sin medir' : f ? html`<${Chip} tono="peligro" icono="triangle-alert">${Number(v) > p.max ? 'Alto' : 'Bajo'}</${Chip}>` : html`<${Chip} tono="exito" icono="circle-check">En rango</${Chip}>`}
          </span>
        </li>`;
      })}
    </ul>
    ${fuera.length > 0 && (calidad?.ok === false
      ? html`<${Aviso} tono="info">«Calidad del agua» queda con observación: ${fuera.map((p) => p.nombre).join(', ')} fuera de rango.</${Aviso}>`
      : html`<${Aviso} tono="aviso" accion=${{ etiqueta: 'Marcar con observación', alPulsar: () => {
        const otros = lista.filter((/** @type {any} */ x) => x.item !== 'Calidad del agua');
        const item = { item: 'Calidad del agua', ok: false, manual: true, nota: `Fuera de rango: ${fuera.map((p) => p.nombre).join(', ')}.` };
        editar(b.citaId, { checklist: d.items.map((i) => (i === 'Calidad del agua' ? item : otros.find((/** @type {any} */ x) => x.item === i))).filter(Boolean) });
      } }}>${fuera.map((p) => p.nombre).join(', ')} fuera de rango, pero marcaste la calidad del agua como bien.</${Aviso}>`)}`;
}

function PasoDespues({ b }) {
  const antes = b.fotos.antes[0];
  return html`
    ${antes && html`<figure class="tec-referencia"><img src=${verFoto(antes.src)} alt="Foto del antes, como referencia" /><figcaption>Así estaba al llegar. Toma la foto desde el mismo lugar.</figcaption></figure>`}
    <${CapturaFoto} titulo="Foto del después" momento="despues" fotos=${b.fotos.despues}
      alAgregar=${(src) => agregarFoto(b.citaId, 'despues', src)} alQuitar=${(id) => quitarFoto(b.citaId, 'despues', id)} />`;
}

function PasoRecomendaciones({ b, d }) {
  const c = b.campos;
  const [sugerencia, setSugerencia] = useState(/** @type {string|null} */ (null));
  const redactar = () => setSugerencia(redactarRecomendaciones({
    parametros: c.parametros || {}, rangos: Object.fromEntries(parametrosCon(d.rangos).map((p) => [p.clave, { min: p.min, max: p.max }])),
    checklist: c.checklist || [], frecuencia: c.frecuenciaRecomendadaDias, acuario: d.acuarios[0],
  }));
  return html`<p class="tec-tenue">Lo que ${nombreCorto(d.cliente)} debe hacer hasta la próxima visita. Es obligatorio y llega tal cual en su reporte.</p>
    <${Campo} etiqueta="Recomendaciones" tipo="area" filas=${5} requerido=${true} valor=${c.recomendaciones || ''}
      marcador="Escribe en palabras sencillas, como se lo dirías en persona."
      alCambiar=${(v) => editar(b.citaId, { recomendaciones: v })} />
    <h2 class="tec-subtitulo">Frases frecuentes</h2>
    <${Frases} frases=${FRASES_RECOMENDACION} elegidas=${FRASES_RECOMENDACION.filter((f) => String(c.recomendaciones || '').includes(f))}
      alElegir=${(f) => editar(b.citaId, { recomendaciones: sumarFrase(c.recomendaciones, f) })} />
    <section class="tec-asistente" aria-live="polite">
      <div class="tec-asistente__cabeza"><${Icono} nombre="sparkles" /><strong>Ayuda de redacción</strong></div>
      ${sugerencia == null ? html`<p class="tec-tenue">Arma un borrador con lo que registraste: parámetros, observaciones y frecuencia.</p>
        <${Boton} icono="wand-sparkles" alPulsar=${redactar}>Sugerir recomendaciones</${Boton}>`
        : html`<p class="tec-asistente__texto">${sugerencia}</p>
        <p class="tec-tenue">Sugerencia del asistente: revísala y ajústala antes de usarla.</p>
        <div class="tec-asistente__acciones">
          <${Boton} variante="principal" icono="check" alPulsar=${() => { editar(b.citaId, { recomendaciones: c.recomendaciones?.trim() ? `${c.recomendaciones.trim()} ${sugerencia}` : sugerencia }); setSugerencia(null); }}>${c.recomendaciones?.trim() ? 'Añadir al texto' : 'Usar este texto'}</${Boton}>
          <${Boton} variante="discreto" alPulsar=${() => setSugerencia(null)}>Descartar</${Boton}>
        </div>`}
    </section>`;
}

function PasoProducto({ b, d }) {
  const c = b.campos;
  const [texto, setTexto] = useState('');
  const elegido = c.productosSugeridos?.[0] ?? null;
  const producto = elegido ? d.productos.find((p) => p.id === elegido.productoId) : null;
  const q = texto.trim().toLowerCase();
  const resultados = q ? d.productos.filter((p) => p.nombre.toLowerCase().includes(q)).slice(0, 6) : [];
  const acuario = d.acuarios[0];
  const actual = acuario?.plan?.frecuenciaDias ?? acuario?.frecuenciaMantenimientoDias ?? null;
  const opciones = [...new Set([...(d.frecuencias || []), ...(actual ? [actual] : [])])].sort((a, b2) => a - b2);
  return html`<section class="tec-bloque">
      <h2 class="tec-subtitulo">Producto sugerido</h2>
      ${producto ? html`<div class="tec-producto">
        <div><strong>${producto.nombre}</strong><span class="tec-tenue">${formatoPesos(producto.precio)}</span></div>
        <${Boton} variante="discreto" icono="x" alPulsar=${() => editar(b.citaId, { productosSugeridos: [] })}>Quitar</${Boton}>
      </div>
      <${Frases} frases=${MOTIVOS_PRODUCTO} elegidas=${elegido.motivo ? [elegido.motivo] : []}
        alElegir=${(f) => editar(b.citaId, { productosSugeridos: [{ productoId: producto.id, motivo: f }] })} />
      <${Campo} etiqueta="Por qué lo recomiendas" valor=${elegido.motivo || ''} alCambiar=${(v) => editar(b.citaId, { productosSugeridos: [{ productoId: producto.id, motivo: v }] })} />`
      : html`
      <${Campo} etiqueta="Buscar en el catálogo" tipo="buscar" valor=${texto} alCambiar=${setTexto} marcador="Bacterias, carbón, alimento…" />
      ${resultados.length > 0 && html`<ul class="tec-resultados">${resultados.map((p) => html`<li key=${p.id}>
        <button type="button" class="tec-resultado" onClick=${() => { editar(b.citaId, { productosSugeridos: [{ productoId: p.id, motivo: MOTIVOS_PRODUCTO[0] }], sinProducto: false }); setTexto(''); }}>
          <span>${p.nombre}</span><span class="tec-tenue">${formatoPesos(p.precio)}</span>
        </button></li>`)}</ul>`}
      ${q && !resultados.length && html`<p class="tec-tenue">No hay productos con «${texto.trim()}».</p>`}
      <button type="button" class=${`tec-check${c.sinProducto ? ' es-elegida' : ''}`} role="checkbox" aria-checked=${c.sinProducto ? 'true' : 'false'}
        onClick=${() => editar(b.citaId, { sinProducto: !c.sinProducto })}>
        <span class="tec-check__caja" aria-hidden="true">${c.sinProducto && html`<${Icono} nombre="check" tamano=${16} />`}</span>Ningún producto necesario esta vez
      </button>`}
    </section>
    <section class="tec-bloque">
      <h2 class="tec-subtitulo">Próximo mantenimiento</h2>
      <p class="tec-tenue">Según el tamaño y cómo encontraste el acuario. La invitación a reservar sale con esta frecuencia.</p>
      <div class="tec-opciones" role="radiogroup" aria-label="Frecuencia recomendada">
        ${opciones.map((f) => html`<button key=${f} type="button" role="radio" aria-checked=${c.frecuenciaRecomendadaDias === f ? 'true' : 'false'}
          class=${`tec-opcion${c.frecuenciaRecomendadaDias === f ? ' es-elegida' : ''}`} onClick=${() => editar(b.citaId, { frecuenciaRecomendadaDias: f })}>
          <${Icono} nombre=${c.frecuenciaRecomendadaDias === f ? 'circle-dot' : 'circle'} tamano=${20} />
          <span class="tec-opcion__texto"><strong>${textoFrecuencia(f)}</strong><span class="tec-tenue">Hacia el ${formatoFecha(sumarDias(hoy(), f), 'larga')}</span></span>
          ${f === actual && html`<${Chip}>Actual</${Chip}>`}
        </button>`)}
      </div>
    </section>`;
}

function PasoCliente({ b, d }) {
  const c = b.campos;
  const [nombre, setNombre] = useState(c.conformidad?.nombre ?? (d.cliente?.tipo === 'empresa' ? '' : d.cliente?.nombre ?? ''));
  const fotos = b.fotos.antes.length + b.fotos.despues.length;
  return html`<p class="tec-tenue">Muéstrale a ${nombreCorto(d.cliente)} cómo quedó el acuario y pídele que confirme.</p>
    <${Tarjeta} titulo="Resumen para el cliente">
      <ul class="tec-resumen">
        <li><${Icono} nombre="wrench" tamano=${16} />${pluralizar((c.actividades || []).length, 'actividad realizada', 'actividades realizadas')}</li>
        <li><${Icono} nombre="images" tamano=${16} />${pluralizar(fotos, 'foto', 'fotos')} del antes y el después</li>
        <li><${Icono} nombre="droplet" tamano=${16} />${Object.values(c.parametros || {}).filter((v) => v != null).length ? 'Parámetros del agua medidos' : 'Sin medición del agua'}</li>
        ${c.frecuenciaRecomendadaDias && html`<li><${Icono} nombre="calendar-clock" tamano=${16} />Próximo mantenimiento ${textoFrecuencia(c.frecuenciaRecomendadaDias).toLowerCase()}</li>`}
      </ul>
    </${Tarjeta}>
    ${c.conformidad ? html`<div class="tec-confirmado" role="status">
        <${Icono} nombre="circle-check" tamano=${24} />
        <span><strong>${c.conformidad.nombre} está conforme</strong><span class="tec-tenue">Confirmado a las ${formatoHora(c.conformidad.en)}</span></span>
        <${Boton} variante="discreto" alPulsar=${() => editar(b.citaId, { conformidad: null })}>Cambiar</${Boton}>
      </div>`
      : html`<${Campo} etiqueta="Nombre de quien recibe" valor=${nombre} alCambiar=${setNombre} marcador="Nombre y apellido" />
      <${Boton} variante="principal" tamano="lg" icono="user-check" deshabilitado=${!nombre.trim()}
        alPulsar=${() => editar(b.citaId, { conformidad: { nombre: nombre.trim(), en: ahora() }, sinConformidad: false })}>Confirmar que está conforme</${Boton}>
      <button type="button" class=${`tec-check${c.sinConformidad ? ' es-elegida' : ''}`} role="checkbox" aria-checked=${c.sinConformidad ? 'true' : 'false'}
        onClick=${() => editar(b.citaId, { sinConformidad: !c.sinConformidad })}>
        <span class="tec-check__caja" aria-hidden="true">${c.sinConformidad && html`<${Icono} nombre="check" tamano=${16} />`}</span>No había nadie para confirmar
      </button>`}`;
}

function PasoEnviar({ b, d, ir, falta }) {
  const c = b.campos;
  const producto = c.productosSugeridos?.[0] ? d.productos.find((p) => p.id === c.productosSugeridos[0].productoId) : null;
  const filas = [
    { paso: 1, titulo: 'Antes', valor: `${pluralizar(b.fotos.antes.length, 'foto')}${c.estadoInicial ? ` · ${c.estadoInicial}` : ''}` },
    { paso: 2, titulo: 'Revisión', valor: (c.checklist || []).length ? `${(c.checklist || []).filter((x) => x.ok).length} bien · ${(c.checklist || []).filter((x) => x.ok === false).length} con observación` : 'Sin revisar' },
    { paso: 3, titulo: 'Actividades', valor: pluralizar((c.actividades || []).length, 'actividad', 'actividades') },
    { paso: 4, titulo: 'Agua', valor: Object.values(c.parametros || {}).filter((v) => v != null).length ? pluralizar(Object.values(c.parametros).filter((v) => v != null).length, 'parámetro medido', 'parámetros medidos') : 'Sin medir' },
    { paso: 5, titulo: 'Después', valor: pluralizar(b.fotos.despues.length, 'foto') },
    { paso: 6, titulo: 'Recomendaciones', valor: c.recomendaciones ? `${String(c.recomendaciones).slice(0, 70)}${String(c.recomendaciones).length > 70 ? '…' : ''}` : 'Sin escribir' },
    { paso: 7, titulo: 'Producto y frecuencia', valor: `${producto ? producto.nombre : c.sinProducto ? 'Sin producto' : 'Sin elegir producto'} · ${c.frecuenciaRecomendadaDias ? textoFrecuencia(c.frecuenciaRecomendadaDias) : 'sin frecuencia'}` },
    { paso: 8, titulo: 'Cliente', valor: c.conformidad ? `Conforme: ${c.conformidad.nombre}` : c.sinConformidad ? 'Sin confirmación' : 'Sin confirmar' },
  ];
  const fotosLocales = [...b.fotos.antes, ...b.fotos.despues].filter((f) => !f.archivoId).length;
  return html`
    ${falta.length > 0
      ? html`<${Aviso} tono="aviso" titulo="Antes de enviar">Falta ${falta.map((f) => f.texto).join(', ')}.</${Aviso}>`
      : html`<${Aviso} tono="exito">Todo listo. ${nombreCorto(d.cliente)} recibe el reporte por WhatsApp con fotos, parámetros y recomendaciones.</${Aviso}>`}
    <ul class="tec-repaso">
      ${filas.map((f) => {
        const incompleto = falta.some((x) => x.paso === f.paso);
        return html`<li key=${f.paso}><button type="button" class=${`tec-repaso__fila${incompleto ? ' es-incompleto' : ''}`} onClick=${() => ir(f.paso)}>
          <${Icono} nombre=${incompleto ? 'circle-alert' : 'circle-check'} tamano=${20} />
          <span class="tec-repaso__textos"><strong>${f.titulo}</strong><span class="tec-tenue">${f.valor}</span></span>
          <${Icono} nombre="chevron-right" tamano=${16} />
        </button></li>`;
      })}
    </ul>
    ${!enLinea.value && html`<${Aviso} tono="info">Sin conexión: al enviar, el reporte queda guardado en el teléfono y sale solo cuando vuelva la señal.</${Aviso}>`}
    ${enLinea.value && fotosLocales > 0 && html`<p class="tec-tenue">${pluralizar(fotosLocales, 'foto sigue', 'fotos siguen')} en el teléfono; se suben antes del envío.</p>`}`;
}

/** El técnico ya pidió enviar: se ve lo que falta por subir. @param {{b: any, d: any, volver: any}} p */
function EnCola({ b, d, volver }) {
  const cola = pendientesDe(b.citaId);
  const fotos = cola.filter((o) => o.tipo === 'foto').length;
  return html`<div class="tec-pagina">${volver}
    <div class="tec-final">
      <span class="tec-final__icono tec-final__icono--espera"><${Icono} nombre=${enLinea.value ? 'cloud-upload' : 'smartphone'} tamano=${24} /></span>
      <h1 class="tec-titulo">${enLinea.value ? 'Enviando el reporte' : 'Reporte guardado en el teléfono'}</h1>
      <p>${enLinea.value
        ? (problema.value ?? `Subiendo ${fotos ? pluralizar(fotos, 'foto', 'fotos') + ' y ' : ''}el reporte de ${nombreCorto(d.cliente)}…`)
        : `Se envía a ${nombreCorto(d.cliente)} automáticamente cuando vuelva la conexión. Puedes seguir con tu ruta.`}</p>
    </div>
    <${EstadoConexion} />
    <ul class="tec-cola" aria-label="Pendiente de enviar">
      ${cola.map((o) => html`<li key=${o.id}>
        <${Icono} nombre=${o.tipo === 'foto' ? 'image' : o.tipo === 'enviar' ? 'send' : o.tipo === 'estado' ? 'map-pin' : 'save'} tamano=${16} />
        <span>${o.tipo === 'foto' ? `Foto del ${o.momento === 'antes' ? 'antes' : 'después'}` : o.tipo === 'enviar' ? 'Envío del reporte al cliente' : o.tipo === 'estado' ? 'Hora de llegada' : 'Datos del reporte'}</span>
        <span class="tec-tenue">${o.intentos ? `${pluralizar(o.intentos, 'intento')}` : 'En cola'}</span>
      </li>`)}
    </ul>
    <${Boton} variante="principal" tamano="lg" icono="sun" href="/tecnico">Seguir con mi día</${Boton}>
  </div>`;
}

/** Visita cerrada: el reporte ya está en el servidor. @param {{d: any, volver: any}} p */
function Terminado({ d, volver }) {
  const r = d.reporte;
  const fallida = d.cita.estado === 'fallida';
  return html`<div class="tec-pagina">${volver}
    <div class="tec-final">
      <span class=${`tec-final__icono${fallida ? ' tec-final__icono--espera' : ''}`}><${Icono} nombre=${fallida ? 'circle-x' : 'circle-check'} tamano=${24} /></span>
      <h1 class="tec-titulo">${fallida ? 'Visita no realizada' : r && ['enviado', 'entregado'].includes(r.estado) ? 'Reporte enviado' : 'Visita cerrada'}</h1>
      <p>${fallida ? `Motivo: ${r?.motivoFallo ?? d.cita.motivo ?? 'sin motivo'}. Coordinación se encarga de reprogramar.`
        : r && ['enviado', 'entregado'].includes(r.estado) ? `${nombreCorto(d.cliente)} recibió su reporte por WhatsApp${r.estado === 'entregado' ? ' y ya le llegó' : ''}.` : 'El reporte aún no se ha enviado.'}</p>
      <div class="tec-chips"><${ChipVisita} estado=${d.cita.estado} />${r?.salidaEn && html`<${Chip} icono="clock">Salida ${formatoHora(r.salidaEn)}</${Chip}>`}</div>
    </div>
    ${r?.tokenPublico && html`<${Boton} tamano="lg" icono="external-link" href=${`/p/reporte/${r.tokenPublico}`}>Ver el reporte como lo ve el cliente</${Boton}>`}
    <${Boton} variante="principal" tamano="lg" icono="sun" href="/tecnico">Seguir con mi día</${Boton}>
  </div>`;
}
