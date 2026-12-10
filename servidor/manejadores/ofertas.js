// @ts-check
/**
 * Manejadores de Ofertas (PV-13).
 *
 * - `ofertas.envio` (planificador): al llegar la hora envía el lote de la oferta por el servicio de
 *   mensajería, que aplica baja, autorización, tope mensual y horario legal; los bloqueos quedan en la
 *   oferta con su motivo y el resto del reparto se programa para los días siguientes.
 * - `compra.registrada`: concilia el bono canjeado con la factura sincronizada y convierte las
 *   oportunidades de reposición de esas categorías.
 * - `reloj.avanzado` (una vez por día civil): vence los bonos, devuelve las oportunidades pospuestas
 *   cuyo plazo llegó y crea las nuevas oportunidades de recompra.
 */
import { enviarLote } from '../api/ofertas.js';
import { generarOportunidades, convertirPorCompra } from '../api/oportunidades.js';
import { diaCivil } from '../../nucleo/tiempo.js';

/** @param {{bus:any, planificador:any, almacen:any, servicios:any, ajustes:any, reloj:any}} dependencias */
export default function registrar({ bus, planificador, almacen, servicios, ajustes, reloj }) {
  planificador.registrarManejador('ofertas.envio', async (/** @type {any} */ tarea, /** @type {any} */ { t }) => {
    const { ofertaId, lote } = tarea.datos || {};
    if (!ofertaId) return;
    await enviarLote(t, ofertaId, typeof lote === 'number' ? lote : 0, { almacen, servicios, planificador, ajustes: ajustes.todos() });
  });

  bus.escuchar('compra.registrada', async (/** @type {any} */ { carga }) => {
    if (!carga?.compraId || carga.ventaMostrador) return;
    await almacen.tx((/** @type {any} */ t) => {
      const compra = t.obtener('compras', carga.compraId);
      if (!compra) return;
      servicios.bonos?.conciliar(t, compra);
      convertirPorCompra(t, compra);
    }, { actorId: null });
  });

  let ultimoDia = diaCivil(reloj.ahora());
  bus.escuchar('reloj.avanzado', async () => {
    const ahora = reloj.ahora();
    const dia = diaCivil(ahora);
    if (dia === ultimoDia) return;
    ultimoDia = dia;
    await almacen.tx((/** @type {any} */ t) => {
      servicios.bonos?.vencer(t);
      generarOportunidades(t, almacen, ahora, ajustes.todos());
    }, { actorId: null });
  });
}
