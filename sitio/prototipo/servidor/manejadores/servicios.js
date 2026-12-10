// @ts-check
/**
 * Manejadores de Servicios (PV-14).
 *
 * Tareas del planificador
 * - `servicios.recordatorio` {citaId, tipo, inicio?}: día anterior a las 18:00 y mismo día a las 7:30 al
 *   cliente (mensaje de servicio); aviso interno al técnico `agenda.avisoTecnicoAntesMin` antes.
 *   Si la cita cambió de hora o de estado, el recordatorio viejo no hace nada.
 * - `servicios.encargosCierre` {semana}: cierra el pedido semanal de alimento vivo y programa el siguiente.
 * - `servicios.planPropuesta` {planId, fase?}: propone y retiene el cupo del plan; con `fase: 'liberar'`
 *   lo suelta si el cliente no confirmó.
 * - `servicios.esperaVence` {esperaId, inicio}: la oferta del cupo liberado venció; pasa al siguiente.
 * - `reportes.plazo` {reporteId}: el reporte sigue sin enviarse → tarea y aviso a coordinación.
 *
 * Eventos
 * - `reporte.enviado` → la próxima visita del plan y su propuesta.
 * - `compra.registrada` → mantenimiento incluido por kit de acuario (`beneficio.creado`).
 */
import crearAgenda, { CAMBIABLES, nombreCorto, HORA_RECORDATORIO_ANTERIOR } from '../servicios/agenda.js';
import { beneficioPorCompra } from '../../nucleo/agenda.js';
import { instante, diaCivil, sumarDias, compararInstantes, inicioDeSemana } from '../../nucleo/tiempo.js';
import { formatoFecha, formatoHora, pluralizar } from '../../nucleo/formato.js';

const NUM_DIA = { lun: 0, mar: 1, mie: 2, jue: 3, vie: 4, sab: 5, dom: 6 };

/** Instante de cierre de encargos de la semana que empieza el lunes `semana`. @param {string} semana @param {{dia:string, hora:string}} cierre */
export function cierreEncargos(semana, cierre) {
  return instante(sumarDias(semana, NUM_DIA[cierre?.dia] ?? 4), cierre?.hora ?? '17:00');
}

/**
 * @param {{bus:any, planificador:any, almacen:any, servicios:any, ajuste:(c:string)=>any, ajustes:any}} deps
 */
export default function registrar(deps) {
  const { bus, planificador, almacen } = deps;
  /** @type {any} */ let propia = null;
  /** El servicio registrado o, en pruebas aisladas, uno propio con las mismas dependencias. */
  const agenda = () => deps.servicios?.agenda ?? (propia ??= crearAgenda({ almacen, planificador, ajustes: deps.ajustes, servicios: deps.servicios }));
  const aj = () => deps.ajustes.todos();

  // ── Recordatorios de la cita ─────────────────────────────────────────────
  planificador.registrarManejador('servicios.recordatorio', async (tarea, { t }) => {
    const { citaId, tipo } = tarea.datos || {};
    const cita = citaId ? t.obtener('citas', citaId) : null;
    if (!cita) return;
    // Recordatorio de una hora anterior (la cita se movió): no aplica.
    if (tarea.datos?.inicio && compararInstantes(tarea.datos.inicio, cita.inicio) !== 0) return;
    const cliente = t.obtener('clientes', cita.clienteId);
    const tipoServicio = t.obtener('tiposServicio', cita.tipoServicioId);
    const tecnico = cita.tecnicoId ? t.obtener('usuarios', cita.tecnicoId) : null;
    const servicio = String(tipoServicio?.nombre ?? 'visita').toLowerCase();
    const nombreTecnico = tecnico ? String(tecnico.nombre).split(' ')[0] : 'nuestro técnico';
    const servicios = agenda();
    if (tipo === 'cliente-dia') {
      if (!CAMBIABLES.includes(cita.estado)) return;
      await servicios.avisar(t, {
        clienteId: cita.clienteId, plantillaClave: 'recordatorio-cita',
        variables: { nombre: nombreCorto(cliente), tecnico: nombreTecnico, hora: formatoHora(cita.inicio), servicio },
        texto: `Hola ${nombreCorto(cliente)}, hoy te visita ${nombreTecnico} a las ${formatoHora(cita.inicio)} para el ${servicio}. ¿Nos confirmas que hay alguien en casa?`,
        claveEvento: `recordatorio:${cita.id}:dia:${cita.inicio}`, origenId: cita.id,
      });
    } else if (tipo === 'cliente-anterior') {
      if (!CAMBIABLES.includes(cita.estado)) return;
      await servicios.avisar(t, {
        clienteId: cita.clienteId, plantillaClave: 'recordatorio-dia-anterior',
        variables: { nombre: nombreCorto(cliente), fecha: formatoFecha(cita.inicio, 'larga'), tecnico: nombreTecnico, hora: formatoHora(cita.inicio), servicio },
        texto: `Hola ${nombreCorto(cliente)}, te recordamos que mañana, ${formatoFecha(cita.inicio, 'larga')}, ${nombreTecnico} te visita a las ${formatoHora(cita.inicio)} para el ${servicio}. Si necesitas cambiarla, respóndenos por aquí.`,
        claveEvento: `recordatorio:${cita.id}:anterior:${cita.inicio}`, origenId: cita.id,
      });
    } else if (tipo === 'tecnico-antes') {
      if (!cita.tecnicoId || !['reservada', 'confirmada', 'en-camino'].includes(cita.estado)) return;
      const minutos = aj()['agenda.avisoTecnicoAntesMin'] ?? 120;
      const cuando = minutos % 60 === 0 ? pluralizar(minutos / 60, 'hora') : pluralizar(minutos, 'minuto');
      servicios.notificar(t, {
        usuarioId: cita.tecnicoId, tipo: 'recordatorio',
        texto: `En ${cuando}, ${servicio} donde ${cliente?.nombre ?? 'el cliente'} a las ${formatoHora(cita.inicio)}: ${cita.direccion}`,
        enlace: `/tecnico/visita/${cita.id}`, clave: `recordatorio:${cita.id}:tecnico:${cita.inicio}`,
      });
    }
  });

  // ── Cierre semanal de encargos ───────────────────────────────────────────
  planificador.registrarManejador('servicios.encargosCierre', async (tarea, { t, programar }) => {
    const semana = tarea.datos?.semana ?? inicioDeSemana(diaCivil(t.ahora));
    const pedidos = t.consultar('encargos', { indice: 'semana', valor: semana, filtro: (e) => e.estado === 'pedido' });
    let porciones = 0;
    for (const e of pedidos) {
      t.actualizar('encargos', e.id, { estado: 'cerrado' });
      t.emitir('encargo.actualizado', { encargoId: e.id, clienteId: e.clienteId, estado: 'cerrado' });
      porciones += e.cantidad;
    }
    if (pedidos.length) {
      agenda().notificar(t, {
        rol: 'atencion', tipo: 'recordatorio',
        texto: `Se cerró el pedido de alimento vivo de la semana: ${pluralizar(pedidos.length, 'encargo')}, ${pluralizar(porciones, 'porción', 'porciones')}. Registra la llegada cuando entre.`,
        enlace: `/servicios/encargos?semana=${semana}`, clave: `encargos:${semana}:cierre`,
      });
    }
    const siguiente = sumarDias(semana, 7);
    programar({ tipo: 'servicios.encargosCierre', ejecutarEn: cierreEncargos(siguiente, aj()['servicios.encargosCierre']), clave: `encargos:${siguiente}`, datos: { semana: siguiente } });
  });

  // ── Planes de mantenimiento ──────────────────────────────────────────────
  planificador.registrarManejador('servicios.planPropuesta', async (tarea, { t }) => {
    const d = tarea.datos || {};
    if (d.fase === 'liberar') await agenda().liberarPlan(t, d);
    else await agenda().proponerPlan(t, d);
  });

  // ── Lista de espera ──────────────────────────────────────────────────────
  planificador.registrarManejador('servicios.esperaVence', async (tarea, { t }) => {
    await agenda().vencerOferta(t, tarea.datos || {});
  });

  // ── Plazo del reporte ────────────────────────────────────────────────────
  planificador.registrarManejador('reportes.plazo', async (tarea, { t }) => {
    const r = tarea.datos?.reporteId ? t.obtener('reportes', tarea.datos.reporteId) : null;
    if (!r || !['borrador', 'pendiente-subida'].includes(r.estado)) return;
    const cita = t.obtener('citas', r.citaId);
    const cliente = cita ? t.obtener('clientes', cita.clienteId) : null;
    const tecnico = r.tecnicoId ? t.obtener('usuarios', r.tecnicoId) : null;
    const horas = aj()['reportes.plazoHoras'] ?? 24;
    const tareas = deps.servicios?.tareas;
    if (tareas?.crear) {
      const ya = t.consultar('tareas', { filtro: (x) => x.tipo === 'reporte-atrasado' && x.referencia?.id === r.id && ['abierta', 'en-curso'].includes(x.estado), limite: 1 })[0];
      if (!ya) {
        tareas.crear(t, {
          tipo: 'reporte-atrasado', titulo: `Subir el reporte de la visita a ${cliente?.nombre ?? 'un cliente'}`,
          detalle: `La visita fue el ${formatoFecha(cita?.inicio, 'larga')}; el plazo es de ${pluralizar(horas, 'hora')}.`,
          clienteId: cliente?.id ?? null, referencia: { coleccion: 'reportes', id: r.id }, asignadaA: r.tecnicoId ?? null,
          prioridad: 'alta', origen: 'automatica',
        });
      }
    }
    agenda().notificar(t, {
      rol: 'coordinacion', tipo: 'recordatorio',
      texto: `El reporte de la visita a ${cliente?.nombre ?? 'un cliente'}${tecnico ? ` (${String(tecnico.nombre).split(' ')[0]})` : ''} lleva más de ${pluralizar(horas, 'hora')} sin enviarse.`,
      enlace: `/servicios/reportes/${r.id}`, clave: `plazo:${r.id}:coordinacion`,
    });
    if (r.tecnicoId) {
      agenda().notificar(t, { usuarioId: r.tecnicoId, tipo: 'recordatorio', texto: `Tienes pendiente el reporte de la visita a ${cliente?.nombre ?? 'un cliente'}.`, enlace: cita ? `/tecnico/visita/${cita.id}/reporte` : '/tecnico', clave: `plazo:${r.id}:tecnico` });
    }
  });

  // ── Próxima visita del plan al enviar el reporte ─────────────────────────
  bus.escuchar('reporte.enviado', async ({ carga }) => {
    if (carga.resultado !== 'realizado') return;
    await almacen.tx((t) => {
      const cita = t.obtener('citas', carga.citaId);
      if (!cita) return;
      const plan = cita.planId ? t.obtener('planes', cita.planId) : t.consultar('planes', { indice: 'clienteId', valor: cita.clienteId, filtro: (p) => p.estado === 'activo' && p.acuarioId === carga.acuarioId, limite: 1 })[0];
      if (!plan || plan.estado !== 'activo') return;
      const proxima = sumarDias(diaCivil(cita.inicio), plan.frecuenciaDias);
      if (plan.proximaVisita && compararInstantes(instante(plan.proximaVisita), instante(proxima)) >= 0) return;
      const nuevo = t.actualizar('planes', plan.id, { proximaVisita: proxima, cupoRetenidoHasta: null });
      t.emitir('plan.actualizado', { planId: plan.id, clienteId: plan.clienteId, estado: plan.estado });
      agenda().programarPropuesta(t, nuevo);
    });
  });

  // ── Mantenimiento incluido por kit de acuario ────────────────────────────
  bus.escuchar('compra.registrada', async ({ carga }) => {
    if (carga.ventaMostrador || !carga.clienteId || !carga.productosKit?.length) return;
    await almacen.tx((t) => {
      if (t.consultar('beneficios', { indice: 'clienteId', valor: carga.clienteId, filtro: (b) => b.compraId === carga.compraId, limite: 1 }).length) return;
      const compra = t.obtener('compras', carga.compraId);
      if (!compra) return;
      const ids = new Set((compra.lineas || []).map((/** @type {any} */ l) => l.productoId));
      const productos = t.consultar('productos', { filtro: (p) => ids.has(p.id) });
      const b = beneficioPorCompra(compra, productos, aj());
      if (!b) return;
      // Un beneficio por cada mantenimiento incluido (kits × incluidos por kit). Cada kit respalda un
      // acuario: primero los creados con esta compra, luego los activos de la ficha sin beneficio vivo.
      const conBeneficio = (/** @type {any} */ a) => t.consultar('beneficios', { indice: 'clienteId', valor: carga.clienteId, filtro: (x) => x.acuarioId === a.id && x.estado !== 'vencido', limite: 1 }).length > 0;
      const deLaCompra = t.consultar('acuarios', { indice: 'clienteId', valor: carga.clienteId, filtro: (a) => a.compraId === compra.id && a.tipo === 'acuario', orden: 'creadoEn' });
      const otros = t.consultar('acuarios', { indice: 'clienteId', valor: carga.clienteId, filtro: (a) => a.compraId !== compra.id && a.tipo === 'acuario' && a.activo !== false && !conBeneficio(a), orden: '-creadoEn' });
      const acuarios = [...deLaCompra, ...otros].slice(0, Math.max(1, b.kits ?? 1));
      if (!acuarios.length) return;
      for (let i = 0; i < b.cantidad; i += 1) {
        // Con más kits que acuarios registrados, los mantenimientos sobrantes quedan en el último.
        const acuario = acuarios[Math.min(acuarios.length - 1, Math.floor(i / Math.max(1, b.porKit ?? 1)))];
        const ben = t.insertar('beneficios', { clienteId: carga.clienteId, acuarioId: acuario.id, compraId: compra.id, validoHasta: b.validoHasta, estado: 'disponible' });
        t.emitir('beneficio.creado', { beneficioId: ben.id, clienteId: carga.clienteId, acuarioId: acuario.id, validoHasta: b.validoHasta });
      }
    });
  });
}

export { HORA_RECORDATORIO_ANTERIOR };
