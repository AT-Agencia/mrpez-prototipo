// @ts-check
/**
 * Generador del mundo sintético de MR. PEZ. Simula día a día, con las reglas de `nucleo/`, la
 * historia desde `inicio` hasta `ahora`: clientes, ventas, mensajes, seguimientos, servicios,
 * ofertas y conexiones. Misma semilla, mismo mundo. Todos los datos son inventados.
 *
 * Uso: `iniciarServidor({ generarMundo })` con `generarMundo({semilla, inicio, ahora}) → {colecciones, ahora}`.
 * Dueño: PV-03.
 */
import { DEFINICIONES_SEGMENTO, reglaPredefinida } from '../../nucleo/segmentos.js';
import { NOMBRES_SEGMENTO } from '../../contratos/entidades.js';
import { crearContexto } from './contexto.js';
import { crearClientes } from './clientes.js';
import { crearMensajeria } from './mensajeria.js';
import { crearVentas } from './ventas.js';
import { crearSeguimientos } from './seguimientos.js';
import { crearServicios } from './servicios.js';
import { crearOfertas } from './ofertas.js';
import { crearConversaciones } from './conversaciones.js';
import { cerrarMundo } from './cierre.js';
import { iso, diaDe, msDe, MIN, HORA, DIA, medianoche, poisson } from './util.js';

export const SEMILLA_POR_DEFECTO = 'mrpez-v2';

/** Mezcla de perfiles de la base histórica y de quienes llegan. */
const PERFIL_HISTORICO = { perfiles: ['alimento', 'acuarista', 'grande', 'pecera', 'ocasional'], pesos: [22, 18, 3, 15, 42] };
const ACTIVO_AL_INICIO = { alimento: 0.62, acuarista: 0.58, grande: 0.9, pecera: 0.4, ocasional: 0.28 };
const PERFIL_NUEVO = { perfiles: ['alimento', 'acuarista', 'grande', 'pecera', 'ocasional'], pesos: [16, 14, 1.5, 26, 42.5] };

/**
 * @param {{semilla?:string, inicio?:string, ahora?:string}} [opciones]
 * @returns {{colecciones: Record<string, any[]>, ahora: string}}
 */
export function generarMundo(opciones = {}) {
  const semilla = opciones.semilla ?? SEMILLA_POR_DEFECTO;
  const inicio = opciones.inicio ?? '2025-07-01T00:00:00-05:00';
  const ahora = opciones.ahora ?? '2026-12-07T08:30:00-05:00';
  const M = /** @type {any} */ (crearContexto({ semilla, inicio, ahora }));
  const az = M.az.clientes.derivar('motor');

  // ── Módulos ────────────────────────────────────────────────────────────
  M.cl = crearClientes(M);
  M.msj = crearMensajeria(M);
  M.ventas = crearVentas(M);
  M.segs = crearSeguimientos(M);
  M.srv = crearServicios(M);
  M.ofe = crearOfertas(M);
  M.conv = crearConversaciones(M);

  // Cortes que no llegaron: se cargaron a mano (una carga tardía deja ventas antiguas en revisión).
  M.ventas.cortesFallidos.set(msDe('2025-10-21', '18:30'), { tipo: 'estructura', manual: msDe('2025-10-22', '10:15') });
  M.ventas.cortesFallidos.set(msDe('2026-03-14', '13:30'), { tipo: 'faltante', manual: msDe('2026-03-18', '11:40') });
  M.ventas.cortesFallidos.set(msDe('2026-08-03', '18:30'), { tipo: 'faltante', manual: msDe('2026-08-04', '09:20') });

  // Segmentos predefinidos (el tamaño se calcula al cierre).
  M.segPorClave = new Map();
  for (const d of DEFINICIONES_SEGMENTO) {
    M.segPorClave.set(d.id, M.F.nueva('segmentos', { nombre: /** @type {any} */ (NOMBRES_SEGMENTO)[d.id] ?? d.id, descripcion: d.texto, regla: reglaPredefinida(d.id), predefinido: true, accionSugerida: d.accionSugerida, tamano: null, calculadoEn: null }, M.INICIO));
  }

  instalarGanchos(M, az);

  // ── Base histórica ─────────────────────────────────────────────────────
  sembrarCliente0001(M, az);
  for (let i = 0; i < 1550; i += 1) sembrarHistorico(M, az);
  sembrarPlanes(M, az);

  // ── Motor diario ───────────────────────────────────────────────────────
  for (let d = medianoche(M.INICIO + HORA); d <= M.AHORA; d += DIA) M.en(d + 5 * MIN, (/** @type {number} */ t) => dia(M, az, t - 5 * MIN));
  M.ofe.programar();
  programarEncargos(M, az);
  agendaDeLaSemana(M, az);

  while (M.cola.tamano && M.cola.primero.t <= M.AHORA) {
    const e = M.cola.sacar();
    e.f(e.t, e.d);
  }
  const colecciones = cerrarMundo(M);
  return { colecciones, ahora: M.ahoraIso };
}

/** Lo que pasa cada día: llegan clientes nuevos, ventas de mostrador y conversaciones. @param {any} M @param {any} az @param {number} d */
function dia(M, az, d) {
  const f = M.ventas.estacion(d + 12 * HORA) * M.ventas.pesoDia(d + 12 * HORA);
  // Clientes nuevos que compran por primera vez (identificados en caja).
  const nuevos = poisson(az, 1.62 * f);
  for (let i = 0; i < nuevos; i += 1) {
    const t = M.ventas.momento(d);
    if (t > M.AHORA || t >= d + DIA) continue;
    M.en(t, (/** @type {number} */ tt) => llegaCliente(M, az, tt));
  }
  // Ventas de mostrador («consumidor final»).
  const mostrador = poisson(az, 3.25 * f);
  for (let i = 0; i < mostrador; i += 1) {
    const t = M.ventas.momento(d);
    if (t > M.AHORA || t >= d + DIA) continue;
    M.en(t, (/** @type {number} */ tt) => M.ventas.compraMostrador(tt));
  }
  // Conversaciones que inicia la gente.
  M.conv.delDia(d, 0.95 * (0.6 + 0.4 * f), poisson);
  // Clientes con acuario que piden un mantenimiento por su cuenta.
  const piden = poisson(az, 0.27 * f);
  for (let i = 0; i < piden; i += 1) {
    const t = d + az.entero(8 * 60, 19 * 60) * MIN;
    if (t > M.AHORA) continue;
    M.en(t, (/** @type {number} */ tt) => {
      const cands = M.clientesOrden.filter((/** @type {any} */ x) => x.contacto && !x.plan && x.e.baja !== 'todo' && x.acuarios.some((/** @type {any} */ a) => a.tipo === 'acuario' && a.litros >= 40));
      const R = cands[az.entero(0, cands.length - 1)];
      if (!R || R.ins.some((/** @type {any} */ i) => M.insRt.get(i.id)?.clave?.startsWith('invitacion'))) return;
      const cr = M.msj.entrante({ R, contacto: R.contacto, en: tt, texto: az.elegir(['Hola, quisiera agendar el mantenimiento del acuario', 'Buenas, ¿me pueden mandar al técnico para la limpieza del acuario?', 'Hola, ya toca el mantenimiento, ¿qué cupos tienen?']) }).cr;
      M.h.atenderSimple(cr, tt, 'servicio');
      M.srv.solicitudCliente(R, tt);
    });
  }
  // Clientes que se animan a un acuario más grande.
  if (az.bernoulli(0.08 * f)) {
    const t = M.ventas.momento(d);
    if (t <= M.AHORA && t < d + DIA) M.en(t, (/** @type {number} */ tt) => {
      const cands = M.clientesOrden.filter((/** @type {any} */ R) => R.compras.length && ['acuarista', 'pecera', 'alimento'].includes(R.perfil) && R.e.baja !== 'todo');
      const R = cands[az.entero(0, cands.length - 1)];
      if (!R) return;
      M.ventas.compraCliente(R, tt, { kit: 'acuario' });
      if (R.perfil === 'pecera') R.perfil = 'acuarista';
    });
  }
}

/** @param {any} M @param {any} az @param {number} t */
function llegaCliente(M, az, t) {
  const perfil = az.elegirPonderado(PERFIL_NUEVO.perfiles, PERFIL_NUEVO.pesos);
  const R = M.cl.nuevo({ en: t, origen: az.bernoulli(0.85) ? 'ventas' : 'mostrador', perfil, empresa: az.bernoulli(0.025) });
  const dic = diaDe(t).slice(5, 7) === '12' ? 1.6 : 1;
  /** @type {any} */
  let kit;
  const p = { pecera: 0.55, acuarista: 0.5, grande: 0.6, ocasional: 0.1, alimento: 0.03 }[perfil] * dic;
  if (az.bernoulli(Math.min(0.9, p))) kit = perfil === 'pecera' || perfil === 'ocasional' ? az.elegirPonderado(['pecera', 'bettera'], [55, 45]) : 'acuario';
  M.ventas.compraCliente(R, t, { kit });
  M.ventas.siguiente(R, t);
}

/** Cliente de muestra con historia rica (CLI-0001). @param {any} M @param {any} az */
function sembrarCliente0001(M, az) {
  const R = M.cl.nuevo({ en: M.INICIO, origen: 'historico', perfil: 'grande', clienteDesde: '2019-03-09', conDireccion: true });
  R.e.cumpleanos = { dia: 18, mes: 12 };
  R.e.etiquetas = ['acuario plantado', 'prefiere mañanas'];
  M.cl.consentir(R, 'servicio', 'otorgado', msDe('2024-11-02', '11:20'), 'mostrador', 'Formato firmado en la tienda');
  M.cl.consentir(R, 'promociones', 'otorgado', msDe('2024-11-02', '11:20'), 'mostrador', 'Formato firmado en la tienda');
  if (!R.contactos.some((/** @type {any} */ c) => c.canal === 'instagram')) M.cl.contacto(R, { canal: 'instagram', identificador: `@acuarios.${R.pila.toLowerCase().normalize('NFD').replace(/[^a-z]/g, '')}`, telefono: null, principal: false, en: M.INICIO });
  const grande = M.srv.crearAcuario(R, { tipo: 'acuario', litros: 240, montadoEn: '2021-05-15' }, M.INICIO);
  grande._nitritosSube = true;
  M.srv.crearAcuario(R, { tipo: 'acuario', litros: 90, montadoEn: '2023-02-04' }, M.INICIO);
  M.srv.crearAcuario(R, { tipo: 'bettera', litros: 8, montadoEn: '2024-09-21' }, M.INICIO);
  R._muestra = true;
  M.cliente0001 = R;
  M.segs.programarCumpleanos(R, M.INICIO);
  M.en(M.ventas.momento(M.INICIO + 2 * DIA), (/** @type {number} */ t) => { M.ventas.compraCliente(R, t); M.ventas.siguiente(R, t); });
}

/** Cliente de la base anterior al inicio de la historia. @param {any} M @param {any} az */
function sembrarHistorico(M, az) {
  const perfil = az.elegirPonderado(PERFIL_HISTORICO.perfiles, PERFIL_HISTORICO.pesos);
  const anio = az.elegirPonderado([2019, 2020, 2021, 2022, 2023, 2024, 2025], [5, 6, 9, 12, 18, 28, 22]);
  const mes = anio === 2025 ? az.entero(1, 6) : az.entero(1, 12);
  const desde = `${anio}-${String(mes).padStart(2, '0')}-${String(az.entero(1, 28)).padStart(2, '0')}`;
  const R = M.cl.nuevo({ en: M.INICIO, origen: 'historico', perfil, clienteDesde: desde, empresa: az.bernoulli(0.03) });
  if (az.bernoulli(0.33)) M.cl.consentir(R, 'servicio', 'otorgado', msDe(desde, '11:00'), 'historico', 'Base anterior: aceptó avisos de servicio');
  if (az.bernoulli(0.07)) M.cl.consentir(R, 'promociones', 'otorgado', msDe(desde, '11:00'), 'mostrador', 'Formato firmado en la tienda');
  // Acuarios que ya tenía.
  if (perfil === 'grande') {
    const n = az.entero(1, 2);
    for (let i = 0; i < n; i += 1) M.srv.crearAcuario(R, { tipo: 'acuario', litros: az.elegir([120, 150, 180, 200, 240, 300, 400]), montadoEn: desde }, M.INICIO);
  } else if (perfil === 'acuarista' && az.bernoulli(0.14)) M.srv.crearAcuario(R, { tipo: 'acuario', litros: az.elegir([40, 60, 80, 100, 120, 150]), montadoEn: desde }, M.INICIO);
  else if (perfil === 'pecera' && az.bernoulli(0.08)) M.srv.crearAcuario(R, az.bernoulli(0.5) ? { tipo: 'pecera', litros: az.elegir([10, 15, 20, 30]), montadoEn: desde } : { tipo: 'bettera', litros: az.elegir([3, 5, 8, 10]), montadoEn: desde }, M.INICIO);
  M.segs.programarCumpleanos(R, M.INICIO);
  if (!az.bernoulli(/** @type {any} */ (ACTIVO_AL_INICIO)[perfil])) return;
  const ciclo = { alimento: 56, acuarista: 62, grande: 36, pecera: 78, ocasional: 170 }[perfil] ?? 60;
  const t = M.ventas.momento(M.INICIO + Math.floor(az.siguiente() * Math.min(300, ciclo * 1.3)) * DIA);
  if (t > M.AHORA) return;
  M.en(t, (/** @type {number} */ tt) => { M.ventas.compraCliente(R, tt); M.ventas.siguiente(R, tt); });
}

/** Planes de mantenimiento de clientes con acuarios grandes. @param {any} M @param {any} az */
function sembrarPlanes(M, az) {
  const c0 = M.cliente0001;
  M.srv.crearPlan(c0, c0.acuarios[0], M.INICIO + 9 * DIA + 9 * HORA, { frecuencia: 30 });
  const grandes = M.clientesOrden.filter((/** @type {any} */ R) => R !== c0 && R.perfil === 'grande' && R.acuarios.length && R.contacto);
  const destinos = [
    { frecuencia: 30 }, { frecuencia: 30 }, { frecuencia: 42 }, { frecuencia: 42 }, { frecuencia: 60 }, { frecuencia: 30 },
    { frecuencia: 42, riesgo: true }, { frecuencia: 30, pausa: msDe('2026-09-20') }, { frecuencia: 60, fin: msDe('2026-04-30') }, { frecuencia: 30, inicioTarde: msDe('2026-06-15') },
  ];
  destinos.forEach((o, i) => {
    const R = grandes[i];
    if (!R) return;
    M.cl.asegurarDireccion(R, M.INICIO);
    if (R.e.consentimientos.servicio.estado !== 'otorgado') M.cl.consentir(R, 'servicio', 'otorgado', M.INICIO - 20 * DIA, 'mostrador', 'Firmó el plan de mantenimiento');
    const inicioPlan = (o.inicioTarde ?? M.INICIO) + az.entero(3, 25) * DIA + 9 * HORA;
    M.srv.crearPlan(R, R.acuarios[0], inicioPlan, o);
  });
}

/** Encargos semanales de alimento vivo (desde junio de 2026). @param {any} M @param {any} az */
function programarEncargos(M, az) {
  const vivos = M.prodPorCat.get('alimento').filter((/** @type {any} */ p) => p.alimentoVivo);
  for (let lunes = msDe('2026-06-01'); lunes <= M.AHORA; lunes += 7 * DIA) {
    const semana = diaDe(lunes + HORA);
    const actual = lunes + 7 * DIA > M.AHORA;
    const n = actual ? 7 : az.entero(2, 6);
    for (let i = 0; i < n; i += 1) {
      const pedido = actual ? M.AHORA - az.entero(2, 60) * HORA : lunes + az.entero(0, 4) * DIA + az.entero(9 * 60, 18 * 60) * MIN;
      M.en(Math.min(pedido, M.AHORA), (/** @type {number} */ t) => {
        const cands = M.clientesOrden.filter((/** @type {any} */ R) => (R.perfil === 'grande' || R.perfil === 'acuarista') && R.contacto && R.compras.length);
        const R = cands[az.entero(0, cands.length - 1)];
        if (!R) return;
        const aDomicilio = actual ? i < 2 : az.bernoulli(0.2);
        if (aDomicilio) M.cl.asegurarDireccion(R, t);
        const enc = M.F.nueva('encargos', { clienteId: R.e.id, productoId: az.elegir(vivos).id, cantidad: az.entero(1, 3), semana, aDomicilio, estado: 'pedido', avisadoEn: null }, t);
        enc._R = R;
        if (actual) return;
        const cierre = lunes + 4 * DIA + 17 * HORA;
        const llega = lunes + 8 * DIA + 10 * HORA;
        M.en(cierre, () => { enc.estado = 'cerrado'; M.F.tocar(enc, cierre); });
        if (llega > M.AHORA) return;
        const parcial = lunes === msDe('2026-11-30') - 7 * DIA && i % 2 === 0;
        M.en(llega, () => {
          if (az.bernoulli(0.05)) { enc.estado = 'cancelado'; M.F.tocar(enc, llega); return; }
          enc.estado = parcial ? 'llego-parcial' : 'llego';
          const r = M.msj.enviar({ R, plantilla: 'encargo-llego', variables: { nombre: R.pila, producto: M.prod.get(enc.productoId).nombre.toLowerCase() }, proposito: 'servicio', origen: 'servicio', origenId: enc.id, claveEvento: `encargo:${enc.id}:llego`, en: llega, avisoEnCurso: true });
          if (r.mensaje?.enviadoEn) enc.avisadoEn = r.mensaje.enviadoEn;
          M.F.tocar(enc, llega);
          const entrega = llega + az.entero(3, 50) * HORA;
          if (entrega <= M.AHORA && !parcial) M.en(entrega, () => { enc.estado = 'entregado'; M.F.tocar(enc, entrega); });
        });
      });
    }
  }
}

/**
 * Reservas hechas en los últimos días para la semana que empieza. A la escala de la tienda (unas cinco
 * o seis visitas por semana entre los dos técnicos), sin visitas el festivo del 8 de diciembre.
 * @param {any} M @param {any} az
 */
function agendaDeLaSemana(M, azMotor) {
  // Flujo de azar propio: cambiar la semana de muestra no mueve el resto del mundo.
  const az = azMotor.derivar('agenda-semana');
  const A = M.u.tecA?.id ?? null;
  const J = M.u.tecB?.id ?? null;
  const objetivos = [
    { dia: '2026-12-07', hora: '08:00', tipo: 'mantenimiento', tec: J, reservadaEn: msDe('2026-11-30', '10:20') },
    { dia: '2026-12-07', hora: '08:00', tipo: 'mantenimiento', tec: A },
    { dia: '2026-12-07', hora: '14:00', tipo: 'mantenimiento', tec: A },
    { dia: '2026-12-09', hora: '08:00', tipo: 'mantenimiento', tec: A },
    { dia: '2026-12-10', hora: '10:00', tipo: 'asesoria', tec: J },
    { dia: '2026-12-14', hora: '09:00', tipo: 'mantenimiento' },
    { dia: '2026-12-15', hora: '14:00', tipo: 'mantenimiento' },
    { dia: '2026-12-16', hora: '08:00', tipo: 'mantenimiento' },
  ];
  objetivos.forEach((o, i) => {
    const en = o.reservadaEn ?? M.msj.atencion(M.AHORA - az.entero(1, 6) * DIA - az.entero(0, 8) * HORA);
    M.en(Math.min(en, M.AHORA - HORA), (/** @type {number} */ t) => {
      const cubiertas = new Set(M.zonas.filter((/** @type {any} */ z) => z.estado === 'cubierta').map((/** @type {any} */ z) => z.id));
      const cands = M.clientesOrden.filter((/** @type {any} */ R) => R.contacto && R.e.baja !== 'todo' && cubiertas.has(R.e.zonaId) && !R.plan && R.acuarios.some((/** @type {any} */ a) => a.tipo === 'acuario'));
      const R = cands[(i * 53 + az.entero(0, 50)) % cands.length];
      if (!R) return;
      const acuario = R.acuarios.find((/** @type {any} */ a) => a.tipo === 'acuario');
      const sol = M.F.nueva('solicitudes', { clienteId: R.e.id, acuarioIds: [acuario.id], tipoServicioId: M.tipoServ[o.tipo].id, etapa: 'por-agendar', motivoCierre: null, origen: az.bernoulli(0.5) ? 'cliente' : 'equipo', invitadaEn: null, citaId: null }, t);
      const cita = M.srv.reservar({ R, acuarios: [acuario], tipo: o.tipo, desde: msDe(o.dia, o.hora), origen: i % 3 === 0 ? 'enlace' : 'equipo', en: t + 5 * MIN, solicitud: sol, beneficio: R.beneficios.find((/** @type {any} */ b) => b.acuarioId === acuario.id), diasMax: 1, fija: true, tec: o.tec ?? null });
      if (!cita) { sol.etapa = 'en-espera'; M.F.tocar(sol, t); }
    });
  });
}

/** Ganchos entre módulos. @param {any} M @param {any} az */
function instalarGanchos(M, az) {
  const h = M.h;
  const nuevoOriginal = M.cl.nuevo;
  M.cl.nuevo = (/** @type {any} */ o) => {
    const R = nuevoOriginal(o);
    if (o.origen !== 'historico') M.segs.programarCumpleanos(R, o.en);
    return R;
  };
  h.crearAcuario = M.srv.crearAcuario;
  h.reservar = M.srv.reservar;
  h.enlaceReserva = M.srv.enlaceReserva;
  h.reaccionInvitacion = M.srv.reaccionInvitacion;
  h.visitaPlan = M.srv.visitaPlan;
  h.inscribir = M.segs.inscribir;

  /** Autorización en caja con la primera compra. */
  h.alComprar = (/** @type {any} */ R, /** @type {any} */ compra, /** @type {number} */ t) => {
    if (R.compras.length !== 1) return;
    const historico = R.e.origen === 'historico';
    const evidencia = `Autorización marcada en caja por ${compra.vendedor}`;
    if (R.e.consentimientos.servicio.estado === 'sin-registro' && az.bernoulli(historico ? 0.5 : 0.82)) M.cl.consentir(R, 'servicio', 'otorgado', t, 'mostrador', evidencia);
    if (R.e.consentimientos.promociones.estado === 'sin-registro' && az.bernoulli(historico ? 0.24 : 0.42)) M.cl.consentir(R, 'promociones', 'otorgado', t, 'mostrador', evidencia);
  };

  /** @type {any[]} */
  M.tareasRt = [];
  h.tarea = (/** @type {any} */ o) => {
    const tipos = ['tomar-conversacion', 'llamar', 'revisar-datos', 'verificar-direccion', 'reporte-atrasado', 'oportunidad', 'encuesta-baja', 'reanudar-seguimiento', 'general'];
    const tipo = tipos.includes(o.tipo) ? o.tipo : 'general';
    const asignadaA = tipo === 'tomar-conversacion' ? M.msj.agente(M.msj.atencion(o.en)) : o.rolDestino === 'coordinacion' ? M.u.coord.id : null;
    const t = M.F.nueva('tareas', {
      tipo, titulo: o.titulo, detalle: o.detalle ?? null, clienteId: o.clienteId ?? null, referencia: o.referencia ?? null, asignadaA, rolDestino: o.rolDestino ?? 'atencion',
      venceEn: iso(o.en + (o.prioridad === 'alta' ? 4 * HORA : 2 * DIA)), prioridad: o.prioridad ?? 'media', estado: 'abierta', origen: o.origen ?? 'automatica', creadaPor: o.creadaPor ?? null,
    }, o.en);
    M.tareasRt.push(t);
    if (tipo === 'llamar' && o.rt) M.srv.resolverLlamada(t, o.rt, o.en);
    else if (tipo !== 'tomar-conversacion') {
      const cierre = M.msj.atencion(o.en + Math.round(Math.exp(az.normal(Math.log(30 * HORA), 0.9)) / MIN) * MIN);
      if (cierre <= M.AHORA) M.en(cierre, () => h.cerrarTarea(t, cierre, az.bernoulli(0.85) ? 'hecha' : 'descartada'));
    }
    return t;
  };
  h.cerrarTarea = (/** @type {any} */ t, /** @type {number} */ en, /** @type {string} */ estado) => {
    if (!t || t.estado === 'hecha' || t.estado === 'descartada') return;
    t.estado = estado;
    M.F.tocar(t, en);
  };

  /** Baja de promociones (o total) con su confirmación. */
  h.baja = (/** @type {any} */ R, /** @type {number} */ t, /** @type {'promociones'|'todo'} */ nivel, /** @type {string} */ evidencia) => {
    if (R.e.baja === 'todo' || R.e.baja === nivel) return;
    R.e.baja = nivel;
    M.cl.consentir(R, 'promociones', 'revocado', t, 'whatsapp', evidencia);
    if (nivel === 'todo') M.cl.consentir(R, 'servicio', 'revocado', t, 'whatsapp', evidencia);
    M.msj.enviar({ R, plantilla: 'baja-confirmada', variables: { nombre: R.pila }, proposito: 'servicio', origen: 'sistema', claveEvento: `baja:${R.e.id}:${t}`, en: t + 30 * 1000, avisoEnCurso: true });
    for (const ins of [...R.ins]) {
      const rt = M.insRt.get(ins.id);
      if (rt && (rt.seg.proposito === 'promociones' || nivel === 'todo')) M.segs.terminar(rt, t, 'baja', 'El cliente pidió no recibir promociones.');
    }
    M.F.nueva('auditoria', { instante: iso(t), actorId: null, rol: null, accion: 'cliente.baja', entidad: 'clientes', entidadId: R.e.id, antes: null, despues: { baja: nivel }, motivo: evidencia }, t);
  };

  /** El equipo atiende una respuesta simple y cierra. */
  h.atenderSimple = (/** @type {any} */ cr, /** @type {number} */ t, /** @type {string|null} */ intencion) => {
    const base = t + az.entero(5, 90) * MIN;
    let cuando = M.msj.atencion(base);
    if (cuando > base) cuando += az.entero(0, 150) * MIN;
    if (cuando > M.AHORA) return;
    M.en(cuando, () => {
      const texto = intencion === 'compra' ? '¡Hola {nombre}! Con gusto. ¿Pasas por la tienda o te lo separamos? Te confirmamos disponibilidad.' : 'Listo, {nombre}. Ya quedó registrado. Gracias por avisarnos.';
      M.msj.responder(cr, cuando, texto, { cerrar: true });
    });
  };

  /** Venta conocida con días de atraso: va a «Revisión de datos». */
  h.noInscrito = (/** @type {any} */ o, /** @type {any} */ d) => {
    if (d.codigo !== 'venta-antigua' || !o.compra) return;
    const caso = M.F.nueva('revision', { tipo: 'venta-antigua', estado: 'abierto', referencia: { coleccion: 'compras', id: o.compra.id }, candidatos: [], impacto: d.motivo, resolucion: null, resueltoPor: null, resueltoEn: null }, o.en);
    const fin = o.en + az.entero(1, 3) * DIA;
    if (fin < M.AHORA - 5 * DIA) { caso.estado = 'resuelto'; caso.resolucion = 'descartar'; caso.resueltoPor = M.u.coord.id; caso.resueltoEn = iso(fin); M.F.tocar(caso, fin); }
  };

  /** Número sin WhatsApp: caso de revisión. */
  h.sinWhatsapp = (/** @type {any} */ R, /** @type {any} */ contacto, /** @type {number} */ t) => {
    const caso = M.F.nueva('revision', { tipo: 'telefono-invalido', estado: 'abierto', referencia: { coleccion: 'contactos', id: contacto.id }, candidatos: [], impacto: `WhatsApp no reconoce el número de ${R?.e.nombre ?? 'este contacto'}: no recibirá avisos.`, resolucion: null, resueltoPor: null, resueltoEn: null }, t);
    const fin = t + az.entero(1, 6) * DIA;
    if (fin < M.AHORA - 10 * DIA && az.bernoulli(0.88)) { caso.estado = 'resuelto'; caso.resolucion = 'corregir'; caso.resueltoPor = M.u.atencionM.id; caso.resueltoEn = iso(fin); M.F.tocar(caso, fin); }
  };

  /** Cupo liberado: se ofrece a la lista de espera. */
  h.cupoLiberado = () => {};
}
