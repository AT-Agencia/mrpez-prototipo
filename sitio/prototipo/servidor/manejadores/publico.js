// @ts-check
/**
 * Manejadores de las páginas del cliente (PV-16).
 *
 * Al enviarse el reporte de una visita realizada, deja listo el enlace personal para reservar la
 * próxima visita de ese acuario: el reporte público lo muestra en «Tu próxima visita». Se reutiliza
 * si ya había uno vigente para el mismo acuario y vale hasta la fecha recomendada más la vigencia
 * normal del enlace de reserva.
 */
import { diaCivil, sumarDias, instante } from '../../nucleo/tiempo.js';

/** @param {{bus:any, almacen:any, servicios:any, ajuste:(clave:string) => any}} deps */
export default function registrar({ bus, almacen, servicios, ajuste }) {
  bus.escuchar('reporte.enviado', async ({ carga }) => {
    if (carga.resultado !== 'realizado' || !carga.acuarioId || !servicios?.enlaces) return;
    try {
      await almacen.tx((/** @type {any} */ t) => {
        const reporte = t.obtener('reportes', carga.reporteId);
        const cliente = t.obtener('clientes', carga.clienteId);
        if (!reporte || !cliente || cliente.fusionadoEn) return;
        const dias = carga.frecuenciaRecomendadaDias ?? ajuste('servicios.invitacionTrasVisitaDias') ?? 28;
        const vigencia = ajuste('servicios.enlaceVigenciaDias') ?? 14;
        const base = diaCivil(reporte.salidaEn ?? t.ahora);
        // Si el reporte sale tarde, el enlace dura al menos la vigencia normal desde hoy.
        const sugerida = sumarDias(base, dias + vigencia);
        const minima = sumarDias(diaCivil(t.ahora), vigencia);
        const validoHasta = instante(sugerida > minima ? sugerida : minima, '23:59');
        servicios.enlaces.emitir(t, { tipo: 'reserva', clienteId: cliente.id, referenciaId: carga.acuarioId, validoHasta, reutilizar: true });
      }, { actorId: null });
    } catch {
      // Sin enlace, el reporte muestra la fecha sugerida y la invitación llega por WhatsApp.
    }
  });
}
