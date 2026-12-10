// @ts-check
/**
 * Manejadores de Seguimientos (PV-12): hacen que los seguimientos funcionen solos.
 *
 * Tarea del planificador
 * - `seguimientos.paso` {inscripcionId, pasoId}: decide con el núcleo y ejecuta lo que toque (envía por
 *   la mensajería, emite el bono, crea la tarea); si la regla aplaza, reprograma.
 *
 * Inscripción
 * - `compra.registrada` con un kit → acompañamiento de su familia (o «Revisión de datos» si la venta
 *   llegó vieja; aviso al equipo si ya estaba en el acompañamiento).
 * - `beneficio.creado` → invitación al mantenimiento incluido (necesita el beneficio de esa compra).
 * - `reporte.enviado` (visita realizada) → invitación a repetir el mantenimiento de ese acuario.
 * - `sincronizacion.completada` del listado de cumpleaños → felicitación de quienes cumplen mañana;
 *   y, una vez al día, reactivación de clientes inactivos si ese seguimiento está activo.
 *
 * Salidas y pausas
 * - `conversacion.cerrada` → siguen los seguimientos pausados por la respuesta del cliente (la pausa la
 *   pide la mensajería con `pausarPorRespuesta` al pasar la conversación a una persona).
 * - `baja.registrada` → salen por baja los seguimientos afectados.
 * - `compra.registrada` → objetivo cumplido en reposición y reactivación (volvió a comprar).
 * - `cita.reservada` → objetivo cumplido en las invitaciones a reservar.
 * - `bono.canjeado` → objetivo cumplido en el cumpleaños.
 * - `mensaje.enviado` / `mensaje.fallido` → el paso que quedó en espera refleja cómo terminó.
 * - `seguimiento.estado-cambiado` a activo → se reprograman las inscripciones que esperaban.
 */
import { fechaInvitacion } from '../../nucleo/agenda.js';
import { envioCumpleanos } from '../../nucleo/bonos.js';
import { inicioAcompanamiento, familiasDeCompra } from '../../nucleo/seguimientos.js';
import { compararInstantes, diaCivil, sumarDias, diferenciaDias } from '../../nucleo/tiempo.js';
import { oportunidadesDe } from '../../nucleo/segmentos.js';
import crearServicioSeguimientos from '../servicios/seguimientos.js';
import { cartera } from '../api/clientes.js';

/** Máximo de inscripciones por inactividad en una lectura diaria (no inundar al equipo). */
const MAX_REACTIVACION_DIA = 20;
/** Máximo de inscripciones por reposición en una pasada diaria. */
const MAX_REPOSICION_DIA = 25;

/** @param {{bus:any, planificador:any, almacen:any, servicios:any, ajustes:any}} deps */
export default function registrar(deps) {
  const { bus, planificador, almacen } = deps;
  /** @type {any} */ let propio = null;
  /** El servicio registrado o, en pruebas aisladas, uno propio con las mismas dependencias. */
  const seg = () => deps.servicios?.seguimientos ?? (propio ??= crearServicioSeguimientos({ almacen, planificador, ajustes: deps.ajustes, servicios: deps.servicios ?? {} }));
  const aj = () => deps.ajustes?.todos?.() ?? {};

  /** Seguimientos activos con ese tipo de disparador. @param {any} t @param {string} tipo */
  const activosCon = (t, tipo) => t.consultar('seguimientos', { filtro: (/** @type {any} */ s) => s.estado === 'activo' && s.disparador?.tipo === tipo, orden: '-prioridad' });

  /**
   * Reposición (`compra-categoria`, momento `recompra-esperada`): inscribe a quien llegó hoy (o en los
   * últimos `recompra.avisoDias`) a la fecha de recompra esperada de una de las categorías del
   * disparador. La fecha y el ciclo los calcula el núcleo (`oportunidadesDe`); la decisión final, también
   * (`debeInscribir`). Guarda la categoría en la inscripción para nombrarla en el mensaje.
   * @param {any} t @param {any} s
   */
  function inscribirReposicion(t, s) {
    const ajustes = aj();
    const hoy = diaCivil(t.ahora);
    const desde = sumarDias(hoy, -(ajustes['recompra.avisoDias'] ?? 7));
    const quiere = new Set((s.disparador?.config?.categorias || []).map(String));
    let inscritas = 0;
    for (const f of cartera(almacen, t.ahora, ajustes).filas.values()) {
      if (inscritas >= MAX_REPOSICION_DIA) break;
      const cliente = t.obtener('clientes', f.cliente.id);
      if (!cliente || cliente.fusionadoEn) continue;
      const o = oportunidadesDe(cliente, f.atributos, t.ahora, ajustes)
        .find((x) => x.tipo === 'reposicion' && x.categoriaId && x.fecha <= hoy && x.fecha >= desde
          && (!quiere.size || quiere.has(x.categoriaId) || quiere.has(f.atributos.porCategoria?.[x.categoriaId]?.clave)));
      if (!o) continue;
      const d = seg().evaluar(t, { seguimiento: s, cliente, atributos: f.atributos });
      if (!d.inscribir) continue;
      seg().inscribir(t, { seguimientoId: s.id, clienteId: cliente.id, categoriaId: o.categoriaId, inicio: t.ahora, comprobado: true, manual: false });
      inscritas += 1;
    }
    return inscritas;
  }

  /** Inscripciones vivas de un cliente en seguimientos que cumplen `filtroSeg`. @param {any} t @param {string} clienteId @param {(s:any)=>boolean} filtroSeg */
  const vivasDe = (t, clienteId, filtroSeg) => t.consultar('inscripciones', { indice: 'clienteId', valor: clienteId, filtro: (/** @type {any} */ i) => i.estado === 'activa' || i.estado === 'pausada' })
    .filter((/** @type {any} */ i) => { const s = t.obtener('seguimientos', i.seguimientoId); return s && filtroSeg(s); });

  // ── Pasos ───────────────────────────────────────────────────────────────
  planificador.registrarManejador('seguimientos.paso', async (/** @type {any} */ tarea, /** @type {any} */ { t }) => {
    const id = tarea.datos?.inscripcionId;
    if (!id) return;
    await seg().ejecutar(t, id);
  });

  // ── Compra de kit: acompañamiento ───────────────────────────────────────
  bus.escuchar('compra.registrada', async (/** @type {any} */ { carga }) => {
    if (carga.ventaMostrador || !carga.clienteId) return;
    await almacen.tx((/** @type {any} */ t) => {
      const compra = t.obtener('compras', carga.compraId);
      const cliente = t.obtener('clientes', carga.clienteId);
      if (!compra || !cliente) return;
      // Volvió a comprar: objetivo cumplido en reposición y reactivación.
      for (const ins of vivasDe(t, cliente.id, (s) => ['inactividad', 'compra-categoria'].includes(s.disparador?.tipo))) {
        if (compararInstantes(compra.fecha, ins.iniciadaEn) < 0) continue;
        seg().terminar(t, ins, { estado: 'objetivo-cumplido', motivo: 'El cliente volvió a comprar.' });
      }
      if (!carga.productosKit?.length) return;
      const familias = familiasDeCompra(compra, t.consultar('productos', { filtro: (/** @type {any} */ p) => carga.productosKit.includes(p.id) }));
      for (const s of activosCon(t, 'compra-kit')) {
        if (s.disparador?.config?.requiereBeneficio) continue;
        if (!familias.some((f) => (s.disparador?.config?.familias || []).includes(f))) continue;
        const d = seg().evaluar(t, { seguimiento: s, cliente, compra });
        if (d.codigo === 'sin-kit' || d.codigo === 'ya-inscrito') continue;
        if (!d.inscribir) {
          if (d.codigo === 'venta-antigua' && deps.servicios?.revision?.abrir) {
            deps.servicios.revision.abrir(t, {
              tipo: 'venta-antigua', referencia: { coleccion: 'compras', id: compra.id }, candidatos: [{ clienteId: cliente.id, puntaje: 1, evidencia: ['Cliente de la factura'] }],
              impacto: `${d.motivo} Revisa si ${cliente.nombre} debe recibir la bienvenida de «${s.nombre}».`,
            });
          } else if (d.codigo === 'ya-en-acompanamiento' && deps.servicios?.notificaciones?.crear) {
            deps.servicios.notificaciones.crear(t, {
              rol: 'atencion', tipo: 'sistema', texto: `${cliente.nombre} compró otro kit y ya está en «${s.nombre}»: no se reinscribe.`,
              enlace: `/clientes/${cliente.id}`, clave: `reinscripcion:${s.id}:${compra.id}`,
            });
          }
          continue;
        }
        const acuario = t.consultar('acuarios', { indice: 'clienteId', valor: cliente.id, filtro: (/** @type {any} */ a) => a.compraId === compra.id, limite: 1 })[0] ?? null;
        const instalacion = t.consultar('citas', { indice: 'clienteId', valor: cliente.id, filtro: (/** @type {any} */ c) => c.compraId === compra.id, limite: 1 })[0] ?? null;
        seg().inscribir(t, { seguimientoId: s.id, clienteId: cliente.id, compraId: compra.id, acuarioId: acuario?.id ?? null, inicio: inicioAcompanamiento(compra, instalacion, aj()), comprobado: true, manual: false });
      }
    });
  });

  // ── Mantenimiento incluido: invitación ──────────────────────────────────
  bus.escuchar('beneficio.creado', async (/** @type {any} */ { carga }) => {
    await almacen.tx((/** @type {any} */ t) => {
      const beneficio = t.obtener('beneficios', carga.beneficioId);
      const cliente = t.obtener('clientes', carga.clienteId);
      const compra = beneficio?.compraId ? t.obtener('compras', beneficio.compraId) : null;
      if (!beneficio || !cliente || !compra) return;
      for (const s of activosCon(t, 'compra-kit')) {
        if (!s.disparador?.config?.requiereBeneficio) continue;
        const d = seg().evaluar(t, { seguimiento: s, cliente, compra, beneficio, acuarioId: beneficio.acuarioId });
        if (!d.inscribir) continue;
        seg().inscribir(t, { seguimientoId: s.id, clienteId: cliente.id, compraId: compra.id, acuarioId: beneficio.acuarioId, inicio: compra.fecha, comprobado: true, manual: false });
      }
    });
  });

  // ── Visita realizada: invitación a repetir ──────────────────────────────
  bus.escuchar('reporte.enviado', async (/** @type {any} */ { carga }) => {
    if (carga.resultado !== 'realizado') return;
    await almacen.tx((/** @type {any} */ t) => {
      const cliente = t.obtener('clientes', carga.clienteId);
      const cita = t.obtener('citas', carga.citaId);
      if (!cliente || !cita) return;
      for (const s of activosCon(t, 'servicio-realizado')) {
        // La invitación anterior de este acuario termina: ya hubo visita.
        for (const ins of vivasDe(t, cliente.id, (x) => x.id === s.id).filter((/** @type {any} */ i) => !i.acuarioId || i.acuarioId === carga.acuarioId)) {
          seg().terminar(t, ins, { estado: 'objetivo-cumplido', motivo: 'Se realizó una nueva visita.' });
        }
        const d = seg().evaluar(t, { seguimiento: s, cliente, acuarioId: carga.acuarioId });
        if (!d.inscribir) continue;
        const inicio = fechaInvitacion({ visitaEn: cita.inicio, reporteEnviadoEn: t.ahora, frecuenciaDias: carga.frecuenciaRecomendadaDias }, aj());
        seg().inscribir(t, { seguimientoId: s.id, clienteId: cliente.id, acuarioId: carga.acuarioId, inicio, comprobado: true, manual: false });
      }
    });
  });

  // ── Cumpleaños y reactivación, con la lectura diaria ────────────────────
  bus.escuchar('sincronizacion.completada', async (/** @type {any} */ { carga }) => {
    if (carga.conectorId !== 'ventas') return;
    const sinc = almacen.obtener('sincronizaciones', carga.sincronizacionId);
    if (sinc?.tipo !== 'cumpleanos') return;
    await almacen.tx((/** @type {any} */ t) => {
      const ajustes = aj();
      const hoy = diaCivil(t.ahora);
      const manana = sumarDias(hoy, 1);
      for (const s of activosCon(t, 'fecha-anual')) {
        for (const cliente of t.consultar('clientes', { filtro: (/** @type {any} */ c) => !!c.cumpleanos && !c.fusionadoEn })) {
          const anio = Number(hoy.slice(0, 4));
          let envio = null;
          for (const a of [anio, anio + 1]) {
            const e = envioCumpleanos(cliente.cumpleanos, a, ajustes);
            if (compararInstantes(e, t.ahora) > 0 && diaCivil(e) <= manana) { envio = e; break; }
          }
          if (!envio) continue;
          const d = seg().evaluar(t, { seguimiento: s, cliente });
          if (!d.inscribir) continue;
          seg().inscribir(t, { seguimientoId: s.id, clienteId: cliente.id, inicio: envio, comprobado: true, manual: false });
        }
      }
      for (const s of activosCon(t, 'compra-categoria')) inscribirReposicion(t, s);
      for (const s of activosCon(t, 'inactividad')) {
        let inscritas = 0;
        const ultima = new Map();
        for (const c of t.consultar('compras', { filtro: (/** @type {any} */ x) => !!x.clienteId && (x.tipoDocumento ?? 'factura') === 'factura' })) {
          if (!ultima.has(c.clienteId) || ultima.get(c.clienteId) < c.fecha) ultima.set(c.clienteId, c.fecha);
        }
        for (const [clienteId, fecha] of ultima) {
          if (inscritas >= MAX_REACTIVACION_DIA) break;
          const cliente = t.obtener('clientes', clienteId);
          if (!cliente || cliente.fusionadoEn) continue;
          const d = seg().evaluar(t, { seguimiento: s, cliente, atributos: { diasDesdeUltimaCompra: diferenciaDias(fecha, t.ahora) } });
          if (!d.inscribir) continue;
          seg().inscribir(t, { seguimientoId: s.id, clienteId, inicio: t.ahora, comprobado: true, manual: false });
          inscritas += 1;
        }
      }
    });
  });

  // ── Respuesta y cierre de la conversación ───────────────────────────────
  bus.escuchar('conversacion.cerrada', async (/** @type {any} */ { carga }) => {
    if (!carga.clienteId) return;
    const pausadas = almacen.contar('inscripciones', { indice: 'clienteId', valor: carga.clienteId, filtro: (/** @type {any} */ i) => i.estado === 'pausada' && i.pausadaPor === 'respuesta' });
    if (!pausadas) return;
    await almacen.tx((/** @type {any} */ t) => seg().reanudarPorCierre(t, { clienteId: carga.clienteId }));
  });

  // ── Salidas ─────────────────────────────────────────────────────────────
  bus.escuchar('baja.registrada', async (/** @type {any} */ { carga }) => {
    await almacen.tx((/** @type {any} */ t) => {
      const afecta = (/** @type {any} */ s) => carga.nivel === 'todo' || s.proposito === 'promociones';
      const texto = carga.nivel === 'todo' ? 'El cliente pidió no recibir mensajes.' : 'El cliente pidió no recibir promociones.';
      for (const ins of vivasDe(t, carga.clienteId, afecta)) seg().terminar(t, ins, { estado: 'baja', motivo: texto });
    });
  });

  bus.escuchar('cita.reservada', async (/** @type {any} */ { carga }) => {
    await almacen.tx((/** @type {any} */ t) => {
      const cita = t.obtener('citas', carga.citaId);
      const invitaciones = vivasDe(t, carga.clienteId, (s) => s.disparador?.tipo === 'servicio-realizado' || !!s.disparador?.config?.requiereBeneficio)
        .filter((/** @type {any} */ i) => !i.acuarioId || !cita || (cita.acuarioIds || []).includes(i.acuarioId));
      for (const ins of invitaciones) seg().terminar(t, ins, { estado: 'objetivo-cumplido', motivo: 'El cliente reservó la visita.' });
    });
  });

  bus.escuchar('bono.canjeado', async (/** @type {any} */ { carga }) => {
    await almacen.tx((/** @type {any} */ t) => {
      const bono = t.obtener('bonos', carga.bonoId);
      const ins = bono?.origenId ? t.obtener('inscripciones', bono.origenId) : null;
      if (ins) seg().terminar(t, ins, { estado: 'objetivo-cumplido', motivo: 'El cliente usó el bono.' });
    });
  });

  // ── Resultado posterior del mensaje ─────────────────────────────────────
  /** @param {string} mensajeId @param {string} resultado @param {string|null} motivo */
  const reflejar = (mensajeId, resultado, motivo) => almacen.tx((/** @type {any} */ t) => {
    const m = t.obtener('mensajes', mensajeId);
    if (!m || m.origen !== 'seguimiento' || !m.origenId) return;
    const paso = t.consultar('pasosEjecutados', { indice: 'inscripcionId', valor: m.origenId, filtro: (/** @type {any} */ p) => p.mensajeId === mensajeId, limite: 1 })[0];
    if (!paso || paso.resultado === resultado || !['retenido', 'pendiente', 'enviado'].includes(paso.resultado)) return;
    t.actualizar('pasosEjecutados', paso.id, { resultado, motivo, ejecutadoEn: t.ahora });
    t.emitir('paso.ejecutado', { pasoEjecutadoId: paso.id, inscripcionId: paso.inscripcionId, pasoId: paso.pasoId, resultado });
  });
  bus.escuchar('mensaje.enviado', async (/** @type {any} */ { carga }) => {
    if (carga.origen !== 'seguimiento') return;
    await reflejar(carga.mensajeId, 'enviado', null);
  });
  bus.escuchar('mensaje.fallido', async (/** @type {any} */ { carga }) => {
    if (!carga.definitivo) return;
    const m = almacen.obtener('mensajes', carga.mensajeId);
    if (m?.origen !== 'seguimiento') return;
    await reflejar(carga.mensajeId, 'fallido', m.motivoRetencion ?? 'El mensaje no se pudo entregar.');
  });

  // ── Seguimiento reactivado ──────────────────────────────────────────────
  bus.escuchar('seguimiento.estado-cambiado', async (/** @type {any} */ { carga }) => {
    if (carga.estado !== 'activo') return;
    await almacen.tx((/** @type {any} */ t) => {
      // Al activar la reposición no se espera a la lectura del día: entra quien ya llegó a su recompra.
      const s = t.obtener('seguimientos', carga.seguimientoId);
      if (s?.disparador?.tipo === 'compra-categoria') inscribirReposicion(t, s);
      for (const ins of t.consultar('inscripciones', { indice: 'seguimientoId', valor: carga.seguimientoId, filtro: (/** @type {any} */ i) => i.estado === 'activa' })) {
        seg().programar(t, ins, ins.proximoPasoEn && compararInstantes(ins.proximoPasoEn, t.ahora) > 0 ? ins.proximoPasoEn : t.ahora);
      }
    });
  });
}
