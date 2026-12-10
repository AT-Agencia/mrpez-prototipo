// @ts-check
/**
 * Centro de notificaciones (PV-05): campana con contador neutro y panel con «Para mí» y «Todo».
 * Cada aviso dice qué pasó y lleva a su acción; los errores de envío se distinguen de los avisos.
 * En móvil el panel es una hoja deslizante.
 */
import { signal, useSignal } from '@preact/signals';
import { html } from './html.js';
import { api, usarConsulta } from './api.js';
import { navegar } from './enrutador.js';
import { Capa } from './navegacion.js';
import { usarAhora } from './demo/reloj.js';
import { Icono } from '../ui/index.js';
import { formatoRelativo, formatoNumero } from '../nucleo/formato.js';

export const notificacionesAbiertas = signal(false);

const TIPOS = {
  asignacion: { icono: 'user-round', etiqueta: 'Asignación' },
  respuesta: { icono: 'message-circle', etiqueta: 'Respuesta' },
  'alerta-conexion': { icono: 'plug', etiqueta: 'Conexión' },
  recordatorio: { icono: 'bell', etiqueta: 'Recordatorio' },
  'error-envio': { icono: 'circle-alert', etiqueta: 'Error de envío' },
  sistema: { icono: 'info', etiqueta: 'Aviso' },
};

/** Campana de la barra superior. */
export function BotonNotificaciones() {
  const cuenta = usarConsulta('notificaciones.contar', {});
  const n = cuenta.estado.value === 'listo' ? cuenta.datos.value?.noLeidas ?? 0 : 0;
  const etiqueta = n ? `Notificaciones, ${formatoNumero(n)} sin leer` : 'Notificaciones';
  return html`<button type="button" class="marco-boton-icono marco-campana" onClick=${() => { notificacionesAbiertas.value = true; }}
    aria-label=${etiqueta} aria-haspopup="dialog" aria-expanded=${notificacionesAbiertas.value ? 'true' : 'false'}>
    <${Icono} nombre="bell" />
    ${n > 0 && html`<span class="marco-contador" aria-hidden="true">${n > 99 ? '99+' : formatoNumero(n)}</span>`}
  </button>`;
}

/** Panel de notificaciones. */
export function CentroNotificaciones() {
  const cerrar = () => { notificacionesAbiertas.value = false; };
  return html`<${Capa} abierto=${notificacionesAbiertas.value} alCerrar=${cerrar} clase="marco-avisos" etiqueta="Notificaciones">
    <${ContenidoNotificaciones} alCerrar=${cerrar} />
  </${Capa}>`;
}

/** @param {{alCerrar: () => void}} props */
function ContenidoNotificaciones({ alCerrar }) {
  const alcance = useSignal(/** @type {'mias'|'todas'} */ ('mias'));
  const lista = usarConsulta('notificaciones.listar', { alcance: alcance.value });
  const ahora = usarAhora();
  const elementos = /** @type {any[]} */ (lista.datos.value?.elementos || []);
  const hayNoLeidas = elementos.some((e) => !e.leidaEn);

  const marcarTodas = async () => {
    await api.notificaciones.marcarLeidas({});
    lista.recargar();
  };
  const abrir = async (n) => {
    if (!n.leidaEn) api.notificaciones.marcarLeidas({ ids: [n.id] });
    alCerrar();
    if (n.enlace) navegar(n.enlace);
  };
  const pestanas = [{ id: 'mias', etiqueta: 'Para mí' }, { id: 'todas', etiqueta: 'Todo' }];

  return html`<div class="marco-avisos-cuerpo">
    <div class="marco-hoja-asa" aria-hidden="true"></div>
    <div class="marco-hoja-cabeza">
      <h2 class="marco-hoja-titulo">Notificaciones</h2>
      <div class="marco-avisos-acciones">
        <button type="button" class="marco-boton-texto" onClick=${marcarTodas} disabled=${!hayNoLeidas}>Marcar todo como leído</button>
        <button type="button" class="marco-boton-icono" onClick=${alCerrar} aria-label="Cerrar"><${Icono} nombre="x" /></button>
      </div>
    </div>
    <div class="marco-pestanas" role="tablist" aria-label="Qué notificaciones ver">
      ${pestanas.map((p) => html`<button key=${p.id} type="button" role="tab" class="marco-pestana" id=${'marco-tab-' + p.id}
        aria-selected=${alcance.value === p.id ? 'true' : 'false'} aria-controls="marco-avisos-lista"
        onClick=${() => { alcance.value = /** @type {any} */ (p.id); }}>${p.etiqueta}</button>`)}
    </div>
    <div id="marco-avisos-lista" class="marco-avisos-lista" role="tabpanel" aria-labelledby=${'marco-tab-' + alcance.value}>
      ${lista.estado.value === 'cargando' && !elementos.length
        ? html`<div class="marco-avisos-esqueleto" aria-hidden="true">${[0, 1, 2].map((i) => html`<span key=${i}></span>`)}</div>`
        : lista.estado.value === 'error'
          ? html`<div class="marco-avisos-vacio" role="status">
              <p>No pudimos cargar las notificaciones.</p>
              <button type="button" class="marco-boton-texto" onClick=${() => lista.recargar()}>Reintentar</button>
            </div>`
          : elementos.length === 0
            ? html`<div class="marco-avisos-vacio" role="status">
                <span class="marco-avisos-vacio-icono"><${Icono} nombre="check-check" tamano=${24} /></span>
                <p><strong>Estás al día</strong></p>
                <p>Aquí verás asignaciones, respuestas de clientes y alertas de conexión.</p>
              </div>`
            : html`<ul class="marco-avisos-items">
                ${elementos.map((n) => {
                  const tipo = TIPOS[n.tipo] ?? TIPOS.sistema;
                  const instante = n.creadoEn;
                  return html`<li key=${n.id}>
                    <button type="button" class="marco-aviso" data-tipo=${n.tipo} data-leida=${n.leidaEn ? 'si' : 'no'} onClick=${() => abrir(n)}>
                      <span class="marco-aviso-icono"><${Icono} nombre=${tipo.icono} /></span>
                      <span class="marco-aviso-texto">
                        <span class="marco-aviso-tipo">${tipo.etiqueta}</span>
                        <span class="marco-aviso-mensaje">${n.texto}</span>
                        ${instante && ahora && html`<time class="marco-aviso-hora" datetime=${instante}>${formatoRelativo(instante, ahora)}</time>`}
                      </span>
                      ${!n.leidaEn && html`<span class="marco-aviso-punto"><span class="sr-only">Sin leer</span></span>`}
                    </button>
                  </li>`;
                })}
              </ul>`}
    </div>
  </div>`;
}
