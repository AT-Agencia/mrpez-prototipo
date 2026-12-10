// @ts-check
/**
 * Manejadores de Clientes (PV-10). Mantienen al día la etapa y el segmento guardados en la ficha
 * (son caché del cálculo del núcleo; las listas de PV-10 calculan siempre en vivo) cuando entra una
 * compra, se vincula una identidad o cambia un acompañamiento.
 */
import { cartera, raizDe } from '../api/clientes.js';

/** @param {{bus:any, almacen:any, ajustes:any, reloj:any}} dependencias */
export default function registrar({ bus, almacen, ajustes, reloj }) {
  /** @param {string|null|undefined} clienteId */
  async function refrescar(clienteId) {
    if (!clienteId) return;
    const id = raizDe(almacen, clienteId);
    const { filas } = cartera(almacen, reloj.ahora(), ajustes.todos());
    const fila = filas.get(id);
    if (!fila) return;
    const c = fila.cliente;
    if (c.etapa === fila.etapa && (c.segmento ?? null) === (fila.segmento ?? null)) return;
    await almacen.tx((t) => {
      const actual = t.obtener('clientes', id);
      if (!actual) return;
      t.actualizar('clientes', id, { etapa: fila.etapa, segmento: fila.segmento ?? null });
    }, { actorId: null });
  }
  for (const evento of ['compra.registrada', 'compra.ajustada', 'identidad.vinculada', 'inscripcion.creada', 'inscripcion.terminada', 'baja.registrada', 'cliente.creado']) {
    bus.escuchar(evento, async ({ carga }) => {
      let clienteId = carga.clienteId;
      if (!clienteId && carga.compraId) clienteId = almacen.obtener('compras', carga.compraId)?.clienteId;
      await refrescar(clienteId);
    });
  }
}
