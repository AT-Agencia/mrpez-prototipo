// @ts-check
/**
 * Panel de demostración (PV-05). Sin entrada en el menú: se abre con `Ctrl/⌘ + Mayús + D`
 * o con la marca «Datos ficticios». Reloj simulado, persona activa, fallos de conexión,
 * latencia, reinicio del mundo y anfitrión del teléfono simulado del cliente (PV-11).
 *
 * Punto de montaje del teléfono: `modulos/telefono/telefono.js` exporta por defecto
 * `Telefono({ alCerrar })`; el panel lo carga al abrirlo y lo muestra flotando, sin bloquear la app.
 */
import { signal, useSignal } from '@preact/signals';
import { html } from '../html.js';
import { api } from '../api.js';
import { usarEstilos } from '../estilos.js';
import { enlace } from '../enrutador.js';
import { Capa } from '../navegacion.js';
import { sesion, usarPersonas, entrarComo, TONO_ROL } from '../acceso.js';
import { usarEstadoDemo, usarAhora } from './reloj.js';
import { TECLA_MOD } from '../busqueda.js';
import { CONECTORES, IDS_CONECTOR } from '../../contratos/conectores.js';
import { NOMBRES_ROL } from '../../contratos/entidades.js';
import { Icono, Avatar, Atajo, Interruptor, Segmentado, Selector, Boton, notificar } from '../../ui/index.js';
import { formatoFecha, formatoHora, formatoNumero } from '../../nucleo/formato.js';

usarEstilos(import.meta.url, './demo.css');

export const demoAbierto = signal(false);
export const abrirDemo = () => { demoAbierto.value = true; };
export const alternarDemo = () => { demoAbierto.value = !demoAbierto.value; };

/** Teléfono simulado flotante (independiente del panel para usarlo junto a la app). */
export const telefonoAbierto = signal(false);

const SALTOS = [
  { etiqueta: '+15 min', entrada: { minutos: 15 } },
  { etiqueta: '+1 hora', entrada: { horas: 1 } },
  { etiqueta: '+1 día', entrada: { dias: 1 } },
  { etiqueta: '+1 semana', entrada: { dias: 7 } },
];

const TIPOS_FALLO = [
  { valor: 'caida', etiqueta: 'Caída total' },
  { valor: 'credencial-vencida', etiqueta: 'Credencial vencida' },
  { valor: 'lento', etiqueta: 'Respuesta lenta' },
  { valor: 'tasa', etiqueta: 'Fallos intermitentes' },
];

/** Nombre corto del conector para el panel. */
const nombreCorto = (id) => ({ atia: 'WhatsApp y redes', ventas: 'Sistema de ventas', archivos: 'Archivos', 'chat-interno': 'Zoho Cliq', calendario: 'Calendario' }[id] ?? CONECTORES[id]?.nombre ?? id);

export function PanelDemo() {
  const cerrar = () => { demoAbierto.value = false; };
  return html`<${Capa} abierto=${demoAbierto.value} alCerrar=${cerrar} clase="demo-panel" etiqueta="Panel de demostración" modal=${false}>
    <${ContenidoDemo} alCerrar=${cerrar} />
  </${Capa}>`;
}

/** @param {{titulo: string, icono: string, children?: any, ayuda?: string}} props */
function Bloque({ titulo, icono, ayuda, children }) {
  return html`<section class="demo-bloque">
    <h3 class="demo-bloque-titulo"><${Icono} nombre=${icono} tamano=${16} />${titulo}</h3>
    ${ayuda && html`<p class="demo-ayuda">${ayuda}</p>`}
    ${children}
  </section>`;
}

/** @param {{alCerrar: () => void}} props */
function ContenidoDemo({ alCerrar }) {
  const estado = usarEstadoDemo();
  const { grupos } = usarPersonas();
  const ocupado = useSignal(/** @type {string|null} */ (null));
  const resultado = useSignal('');
  const datos = estado.datos.value;
  const ahora = usarAhora() ?? datos?.ahora ?? null;
  const fallos = datos?.fallos ?? {};
  const tipoElegido = useSignal(/** @type {Record<string,string>} */ ({}));

  const avanzar = async (s) => {
    ocupado.value = s.etiqueta;
    const r = await api.demo.avanzar(s.entrada);
    ocupado.value = null;
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return; }
    const n = r.datos.tareasEjecutadas ?? 0;
    resultado.value = `Ahora es ${formatoFecha(r.datos.hasta, 'larga')}, ${formatoHora(r.datos.hasta)}. ${n === 0 ? 'No había tareas pendientes.' : n === 1 ? 'Se ejecutó 1 tarea programada.' : `Se ejecutaron ${formatoNumero(n)} tareas programadas.`}`;
    estado.recargar();
  };
  const cambiarModo = async (modo) => {
    const r = await api.demo.modoReloj({ modo });
    if (!r.ok) notificar({ tono: 'error', texto: r.error.mensaje });
    estado.recargar();
  };
  const fallo = async (conectorId, activo) => {
    const tipo = tipoElegido.value[conectorId] ?? fallos[conectorId]?.tipo ?? 'caida';
    const r = await api.demo.fallo({ conectorId, tipo, activo, ...(tipo === 'tasa' ? { tasa: 0.5 } : {}) });
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return; }
    notificar({ tono: 'info', texto: activo ? `${nombreCorto(conectorId)}: fallo simulado activo.` : `${nombreCorto(conectorId)} vuelve a funcionar.` });
    estado.recargar();
  };
  const latencia = async (activa) => {
    const r = await api.demo.latencia({ activa });
    if (!r.ok) notificar({ tono: 'error', texto: r.error.mensaje });
    estado.recargar();
  };
  const confirmando = useSignal(false);
  const reiniciar = async () => {
    confirmando.value = false;
    ocupado.value = 'reiniciar';
    const r = await api.demo.reiniciar({});
    ocupado.value = null;
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return; }
    resultado.value = '';
    notificar({ tono: 'exito', texto: 'Datos de demostración reiniciados.' });
    estado.recargar();
  };
  const abrirTelefono = () => { telefonoAbierto.value = true; alCerrar(); };

  return html`<div class="demo-cuerpo">
    <div class="marco-hoja-asa" aria-hidden="true"></div>
    <header class="demo-cabeza">
      <div>
        <h2 class="demo-titulo">Demostración</h2>
        <p class="demo-ayuda">Controla el tiempo y los imprevistos. Nada sale de este navegador.</p>
      </div>
      <button type="button" class="marco-boton-icono" onClick=${alCerrar} aria-label="Cerrar el panel de demostración"><${Icono} nombre="x" /></button>
    </header>

    <div class="demo-contenido">
      <${Bloque} titulo="Reloj simulado" icono="clock">
        <div class="demo-reloj" aria-live="polite">
          ${ahora
            ? html`<span class="demo-reloj-hora">${formatoHora(ahora)}</span><span class="demo-reloj-fecha">${formatoFecha(ahora, 'larga')}</span>`
            : html`<span class="demo-reloj-fecha">Arrancando el reloj…</span>`}
        </div>
        <${Segmentado} etiqueta="Marcha del reloj" valor=${datos?.modoReloj ?? 'pausado'} alCambiar=${cambiarModo}
          opciones=${[{ valor: 'pausado', etiqueta: 'Pausado' }, { valor: 'acelerado', etiqueta: 'Acelerado' }]} />
        <p class="demo-ayuda">Acelerado: cada segundo real avanza un minuto.</p>
        <div class="demo-saltos" role="group" aria-label="Avanzar el reloj">
          ${SALTOS.map((s) => html`<${Boton} key=${s.etiqueta} tamano="sm" cargando=${ocupado.value === s.etiqueta}
            deshabilitado=${!!ocupado.value || !ahora} alPulsar=${() => avanzar(s)}>${s.etiqueta}</${Boton}>`)}
        </div>
        <p class="demo-resultado" role="status">${resultado.value}</p>
      </${Bloque}>

      <${Bloque} titulo="Persona activa" icono="users" ayuda="Cambia de rol para ver cómo se recompone la aplicación.">
        <div class="demo-personas">
          ${grupos.map((g) => g.personas.slice(0, 1).map((p) => {
            const actual = sesion.value?.usuario?.id === p.id;
            return html`<button key=${p.id} type="button" class="demo-persona" aria-pressed=${actual ? 'true' : 'false'}
              onClick=${() => !actual && entrarComo(p.id, { avisar: true, quedarse: true })}>
              <${Avatar} nombre=${p.nombre} tamano=${32} tono=${TONO_ROL[p.rol]} />
              <span><span class="demo-persona-nombre">${p.nombre}</span><span class="demo-persona-rol">${NOMBRES_ROL[p.rol]}</span></span>
              ${actual && html`<${Icono} nombre="check" tamano=${16} />`}
            </button>`;
          }))}
        </div>
      </${Bloque}>

      <${Bloque} titulo="Teléfono del cliente" icono="smartphone" ayuda="Escribe como si fueras un cliente y mira cómo llega a Conversaciones.">
        <${Boton} variante="principal" icono="smartphone" alPulsar=${abrirTelefono}>Abrir teléfono simulado</${Boton}>
      </${Bloque}>

      <${Bloque} titulo="Fallos de conexión" icono="plug-zap" ayuda="Provoca un fallo para mostrar reintentos, colas y alertas.">
        <ul class="demo-conectores">
          ${IDS_CONECTOR.map((id) => {
            const f = fallos[id] ?? { activo: false, tipo: 'caida' };
            return html`<li key=${id} class="demo-conector" data-activo=${f.activo ? 'si' : 'no'}>
              <${Interruptor} etiqueta=${nombreCorto(id)} activo=${!!f.activo} alCambiar=${(v) => fallo(id, v)}
                descripcion=${f.activo ? (TIPOS_FALLO.find((t) => t.valor === f.tipo)?.etiqueta ?? 'Fallo activo') : 'Funciona con normalidad'} />
              <div class="demo-tipo">
                <${Selector} etiqueta=${`Tipo de fallo para ${nombreCorto(id)}`} etiquetaOculta=${true}
                  opciones=${TIPOS_FALLO} valor=${tipoElegido.value[id] ?? f.tipo ?? 'caida'} deshabilitado=${!!f.activo}
                  alCambiar=${(v) => { tipoElegido.value = { ...tipoElegido.value, [id]: v }; }} />
              </div>
            </li>`;
          })}
        </ul>
        <${Interruptor} etiqueta="Latencia simulada" activo=${datos?.latencia ?? true} alCambiar=${latencia}
          descripcion="Las respuestas tardan como en una red real." />
      </${Bloque}>

      <${Bloque} titulo="Datos" icono="database" ayuda="Vuelve al mundo inicial: mismos clientes, mismo lunes por la mañana.">
        ${confirmando.value
          ? html`<div class="demo-confirmar" role="alert">
              <p><strong>¿Reiniciar los datos de demostración?</strong></p>
              <p>Se borran los cambios hechos en esta demostración y el reloj vuelve al lunes 7 de diciembre de 2026, 8:30 a. m.</p>
              <div class="demo-confirmar-acciones">
                <${Boton} variante="peligro" icono="rotate-ccw" alPulsar=${reiniciar}>Sí, reiniciar datos</${Boton}>
                <${Boton} variante="discreto" alPulsar=${() => { confirmando.value = false; }}>Cancelar</${Boton}>
              </div>
            </div>`
          : html`<${Boton} variante="peligro" icono="rotate-ccw" cargando=${ocupado.value === 'reiniciar'} deshabilitado=${!!ocupado.value}
              alPulsar=${() => { confirmando.value = true; }}>Reiniciar datos</${Boton}>`}
      </${Bloque}>
    </div>

    <footer class="demo-pie">
      <span><${Atajo} teclas=${[TECLA_MOD, 'Mayús', 'D']} /> abre y cierra este panel</span>
      <a href=${enlace('/demo/componentes')} onClick=${alCerrar}>Componentes</a>
    </footer>
  </div>`;
}

/** Teléfono simulado flotante. Carga el módulo de PV-11 la primera vez que se abre. */
let cargaTelefono = /** @type {Promise<any>|null} */ (null);
const moduloTelefono = signal(/** @type {any} */ (null));
const errorTelefono = signal(false);

export function AnfitrionTelefono() {
  if (!telefonoAbierto.value) return null;
  if (!cargaTelefono) {
    cargaTelefono = import('../../modulos/telefono/telefono.js')
      .then((m) => { moduloTelefono.value = m; })
      .catch(() => { errorTelefono.value = true; cargaTelefono = null; });
  }
  const cerrar = () => { telefonoAbierto.value = false; };
  const Telefono = moduloTelefono.value?.default;
  return html`<aside id="demo-telefono" class="demo-telefono" aria-label="Teléfono simulado del cliente">
    ${Telefono
      ? html`<${Telefono} alCerrar=${cerrar} />`
      : html`<div class="demo-telefono-espera">
          <p>${errorTelefono.value ? 'El teléfono simulado no está disponible todavía.' : 'Abriendo el teléfono…'}</p>
          <${Boton} tamano="sm" alPulsar=${cerrar}>Cerrar</${Boton}>
        </div>`}
  </aside>`;
}
