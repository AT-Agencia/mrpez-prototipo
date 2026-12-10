// @ts-check
/**
 * Panel de configuración del asistente de conversaciones (PV-11): qué hace (clasificar, resumir,
 * sugerir), qué preguntas responde solo dentro de la ventana de 24 h, en qué horario y cuándo pasa la
 * conversación a una persona. Se guarda en la configuración del conector ATIA (`conexiones.configurar`).
 */
import { html } from '../../app/html.js';
import { useState, useEffect } from 'preact/hooks';
import { usarConsulta, api } from '../../app/api.js';
import { Boton, Casilla, Interruptor, Segmentado, Panel, Aviso, Esqueleto, ErrorCarga, notificar } from '../../ui/index.js';
import { INTENCIONES, puedo } from './comun.js';

/** Igual que `ASISTENTE_POR_DEFECTO` del servicio de mensajería. */
const POR_DEFECTO = {
  clasificar: true, resumir: true, sugerir: true,
  respuestas: { horario: true, ubicacion: true, domicilios: false },
  cuando: 'siempre',
  escalar: { problema: true, compra: true, servicio: true, baja: true, pregunta: false, otro: true },
};

const RESPUESTAS = [
  { clave: 'horario', etiqueta: 'Horario de la tienda', descripcion: 'Responde con los turnos configurados en Ajustes.' },
  { clave: 'ubicacion', etiqueta: 'Ubicación', descripcion: 'Responde con la ciudad y la dirección de la tienda.' },
  { clave: 'domicilios', etiqueta: 'Domicilios', descripcion: 'Explica cómo funcionan los domicilios.' },
];

/** @param {any} guardada */
const combinar = (guardada = {}) => ({
  ...POR_DEFECTO, ...guardada,
  respuestas: { ...POR_DEFECTO.respuestas, ...(guardada.respuestas || {}) },
  escalar: { ...POR_DEFECTO.escalar, ...(guardada.escalar || {}) },
});

/** @param {{alCerrar: () => void}} props */
export function PanelAsistente({ alCerrar }) {
  const consulta = usarConsulta('conexiones.listar', {});
  const conector = (consulta.datos.value || []).find?.((c) => c.id === 'atia') ?? null;
  const [f, setF] = useState(/** @type {any} */ (null));
  const [enCurso, setEnCurso] = useState(false);
  const editable = puedo('conexiones.gestionar');
  useEffect(() => { if (conector && !f) setF(combinar(conector.config?.asistente)); }, [conector]);

  const poner = (/** @type {string} */ grupo, /** @type {string|null} */ clave, /** @type {any} */ v) => setF((x) => (clave ? { ...x, [grupo]: { ...x[grupo], [clave]: v } } : { ...x, [grupo]: v }));
  const guardar = async () => {
    setEnCurso(true);
    const r = await api.conexiones.configurar({ id: 'atia', config: { ...(conector?.config || {}), asistente: f } });
    setEnCurso(false);
    if (!r.ok) { notificar({ tono: 'error', texto: r.error?.mensaje ?? 'No se pudo guardar.' }); return; }
    if (!r.datos?.config?.asistente) { notificar({ tono: 'error', texto: 'No se pudo guardar la configuración del asistente. Inténtalo de nuevo más tarde.' }); return; }
    notificar({ tono: 'exito', texto: 'Configuración del asistente guardada.' });
    alCerrar();
  };

  let cuerpo;
  if (consulta.estado.value === 'error') cuerpo = html`<${ErrorCarga} mensaje=${consulta.error.value?.mensaje} alReintentar=${() => consulta.recargar()} />`;
  else if (!f) cuerpo = html`<${Esqueleto} forma="texto" filas=${6} />`;
  else {
    cuerpo = html`<div class="conv-config">
      ${!editable && html`<${Aviso} tono="info">Puedes consultar cómo trabaja el asistente. Cambiarlo corresponde a Administración.</${Aviso}>`}
      <fieldset class="conv-config__grupo" disabled=${!editable}>
        <legend>Qué hace en cada conversación</legend>
        <${Interruptor} etiqueta="Detectar la intención" descripcion="Marca si el cliente pregunta, tiene un problema, quiere comprar, pide un servicio o la baja." activo=${f.clasificar} alCambiar=${(v) => poner('clasificar', null, v)} deshabilitado=${!editable} />
        <${Interruptor} etiqueta="Resumir la conversación" descripcion="Una línea con lo último que pidió el cliente." activo=${f.resumir} alCambiar=${(v) => poner('resumir', null, v)} deshabilitado=${!editable} />
        <${Interruptor} etiqueta="Sugerir una respuesta" descripcion="La persona la revisa, la edita y decide si la envía." activo=${f.sugerir} alCambiar=${(v) => poner('sugerir', null, v)} deshabilitado=${!editable} />
      </fieldset>
      <fieldset class="conv-config__grupo" disabled=${!editable}>
        <legend>Preguntas que responde solo</legend>
        <p class="conv-ayuda">Solo dentro de la ventana de 24 horas. Cada respuesta queda marcada como del asistente en el hilo.</p>
        ${RESPUESTAS.map((r) => html`<${Casilla} key=${r.clave} etiqueta=${r.etiqueta} descripcion=${r.descripcion} marcado=${!!f.respuestas[r.clave]} alCambiar=${(v) => poner('respuestas', r.clave, v)} deshabilitado=${!editable} />`)}
      </fieldset>
      <fieldset class="conv-config__grupo" disabled=${!editable}>
        <legend>Cuándo responde</legend>
        <${Segmentado} etiqueta="Horario del asistente" valor=${f.cuando} alCambiar=${(v) => poner('cuando', null, v)} deshabilitado=${!editable}
          opciones=${[{ valor: 'siempre', etiqueta: 'Todo el día' }, { valor: 'fuera-de-turno', etiqueta: 'Fuera del horario de atención' }]} />
      </fieldset>
      <fieldset class="conv-config__grupo" disabled=${!editable}>
        <legend>Cuándo pasa a una persona</legend>
        <p class="conv-ayuda">Siempre pasa si el cliente pide hablar con alguien o si el asistente no sabe responder. Además, cuando detecta:</p>
        ${Object.entries(INTENCIONES).map(([clave, i]) => html`<${Casilla} key=${clave} etiqueta=${i.etiqueta} marcado=${!!f.escalar[clave]} alCambiar=${(v) => poner('escalar', clave, v)} deshabilitado=${!editable} />`)}
        <p class="conv-ayuda">Al pasar a una persona se pausan los seguimientos del cliente y se crea la tarea «Tomar conversación».</p>
      </fieldset>
    </div>`;
  }

  return html`<${Panel} abierto titulo="Asistente de conversaciones" subtitulo="Ayuda a clasificar, resumir y responder preguntas frecuentes" alCerrar=${alCerrar} ancho=${480}
    pie=${editable && f ? html`<div class="conv-config__pie">
      <${Boton} variante="discreto" alPulsar=${alCerrar}>Cancelar</${Boton}>
      <${Boton} variante="principal" icono="check" cargando=${enCurso} alPulsar=${guardar}>Guardar</${Boton}>
    </div>` : undefined}>
    ${cuerpo}
  </${Panel}>`;
}
