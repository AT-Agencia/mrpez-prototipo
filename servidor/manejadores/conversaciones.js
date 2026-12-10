// @ts-check
/**
 * Manejadores de Conversaciones y mensajería (PV-11).
 *
 * Tareas del planificador:
 * - `mensajeria.envio` {mensajeId}: un mensaje programado o retenido con hora vuelve a pasar por las
 *   reglas del canal y sale si ya puede (las del mundo inicial también usan este tipo).
 * - `mensajeria.acuse` {referencia, estado, pricing?}: acuse simulado de ATIA (webhook `estado_mensaje`).
 * - `mensajeria.revisionPlantilla` {plantillaId, edicion}: WhatsApp responde a la revisión de una plantilla
 *   (webhook `actualizacion_plantilla`).
 *
 * Eventos:
 * - `plantilla.estado-cambiado` a aprobada o recategorizada → salen los mensajes retenidos de esa plantilla.
 * - `conversacion.cerrada` → se reanudan los seguimientos pausados por la respuesta (si PV-12 no lo hace).
 */
import { evaluarPlantilla } from '../api/plantillas.js';

/** @param {{bus:any, planificador:any, almacen:any, servicios:any, conectores:any}} deps */
export default function registrar({ bus, planificador, almacen, servicios, conectores }) {
  const mensajeria = () => servicios.mensajeria;

  planificador.registrarManejador('mensajeria.envio', async (tarea, { t }) => {
    const id = tarea.datos?.mensajeId;
    if (!id || !mensajeria()) return;
    await mensajeria().reprocesar(t, id);
  });

  planificador.registrarManejador('mensajeria.acuse', async (tarea, { t }) => {
    await conectores.recibir('atia', 'estado_mensaje', tarea.datos, { t });
  });

  planificador.registrarManejador('mensajeria.revisionPlantilla', async (tarea, { t }) => {
    const p = t.obtener('plantillas', tarea.datos?.plantillaId);
    if (!p || p.estadoAprobacion !== 'en-revision') return;
    if ((p.edicion ?? 1) !== (tarea.datos?.edicion ?? 1)) return;
    const resultado = evaluarPlantilla(p);
    await conectores.recibir('atia', 'actualizacion_plantilla', { plantillaId: p.id, estado: resultado.estado, motivo: resultado.motivo }, { t });
  });

  bus.escuchar('plantilla.estado-cambiado', async ({ carga }) => {
    if (carga.a !== 'aprobada' && carga.a !== 'recategorizada') return;
    if (!mensajeria()) return;
    const hay = almacen.contar('mensajes', { indice: 'estado', valor: 'retenido', filtro: (/** @type {any} */ m) => m.plantillaId === carga.plantillaId });
    if (!hay) return;
    await almacen.tx((t) => mensajeria().liberarRetenidos(t, carga.plantillaId));
  });

  bus.escuchar('conversacion.cerrada', async ({ carga }) => {
    if (!carga.clienteId || !mensajeria() || servicios.seguimientos) return;
    const pausadas = almacen.contar('inscripciones', { indice: 'clienteId', valor: carga.clienteId, filtro: (/** @type {any} */ i) => i.estado === 'pausada' && i.pausadaPor === 'respuesta' });
    if (!pausadas) return;
    await almacen.tx((t) => mensajeria().reanudarSeguimientos(t, carga.clienteId));
  });
}
