// @ts-check
/**
 * Servicios a domicilio con `nucleo/agenda.js`: acuarios, reservas sin solapes (traslado incluido),
 * duración y valor por tipo y litros, recordatorios, visitas con reporte, encuesta, mantenimiento
 * incluido, planes, solicitudes, encargos de alimento vivo y disponibilidad. Dueño: PV-03.
 */
import { duracionVisita, valorServicio, recordatoriosCita, fechaInvitacion, estadoBeneficio } from '../../nucleo/agenda.js';
import { crearToken } from '../../nucleo/ids.js';
import { formatoFecha, formatoHora } from '../../nucleo/formato.js';
import { ACTIVIDADES_VISITA, ESTADOS_INICIALES, RECOMENDACIONES, MOTIVOS_SUGERIDO } from '../catalogos/textos.js';
import { iso, diaDe, ms, msDe, MIN, HORA, DIA, medianoche, diaSemanaNum, aSegundos } from './util.js';

/** Parte de las observaciones fuera del agua que se conservan: deja ≈ 10–15 % de reportes con alerta. */
const OBSERVACION_CONSERVADA = 0.04;

const SEMANA = ['dom', 'lun', 'mar', 'mie', 'jue', 'vie', 'sab'];
const aMin = (/** @type {string} */ h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));

/** @param {import('./contexto.js').Contexto} M */
export function crearServicios(M) {
  const az = M.az.srv;
  /** Flujo propio de las observaciones del checklist (no consume del flujo de servicios). */
  const azObservaciones = az.derivar('observaciones');
  const { ajustes } = M;
  const traslado = ajustes['agenda.trasladoMin'];
  const jornada = ajustes['agenda.jornada'];
  const tecA = M.u.tecA.id;
  const tecB = M.u.tecB.id;
  /** Último día con disponibilidad cargada por técnico. */
  const limiteCarga = { [tecA]: '2026-12-19', [tecB]: '2026-12-16' };
  /** @type {Map<string, number[][]>} */ const ocupado = new Map();
  /** @type {Map<string, {ini:number, fin:number, motivo:string}[]>} */ const bloqueos = new Map();
  /** @type {Map<string, any>} */ const citaRt = new Map();
  let tokens = 0;

  // ── Bloqueos de técnicos (vacaciones, citas médicas, inventario) ────────
  /** @param {string} tec @param {string} dia @param {number} ini @param {number} fin @param {string} motivo */
  const bloquear = (tec, dia, ini, fin, motivo) => {
    const k = `${tec}|${dia}`;
    if (!bloqueos.has(k)) bloqueos.set(k, []);
    /** @type {any[]} */ (bloqueos.get(k)).push({ ini, fin, motivo });
  };
  for (let d = msDe('2026-01-05'); d < msDe('2026-01-11'); d += DIA) bloquear(tecA, diaDe(d + HORA), 0, 24 * 60, 'Vacaciones');
  for (let d = msDe('2026-07-06'); d < msDe('2026-07-12'); d += DIA) bloquear(tecB, diaDe(d + HORA), 0, 24 * 60, 'Vacaciones');
  for (let d = M.INICIO; d < M.AHORA + 14 * DIA; d += DIA) {
    const dia = diaDe(d + HORA);
    if (az.bernoulli(0.012) && Math.abs(d - medianoche(M.AHORA)) > DIA) bloquear(az.bernoulli(0.5) ? tecA : tecB, dia, 8 * 60, 12 * 60, 'Cita médica');
    if (diaSemanaNum(d + HORA) === 6 && Number(dia.slice(8)) > 23 && ['03', '06', '09', '12'].includes(dia.slice(5, 7))) {
      bloquear(tecA, dia, 14 * 60, 18 * 60, 'Inventario en tienda');
      bloquear(tecB, dia, 14 * 60, 18 * 60, 'Inventario en tienda');
    }
  }
  bloquear(tecB, '2026-12-11', 14 * 60, 18 * 60, 'Capacitación del proveedor de filtros');

  // ── Acuarios ─────────────────────────────────────────────────────────────
  const NOMBRES = { acuario: ['Acuario de la sala', 'Acuario del estudio', 'Acuario plantado', 'Acuario del comedor'], pecera: ['Pecera del cuarto', 'Pecera de los niños', 'Pecera del escritorio'], bettera: ['Bettera del escritorio', 'Bettera de la mesa de noche', 'Bettera de la cocina'] };
  /**
   * @param {any} R @param {{tipo:'acuario'|'pecera'|'bettera', litros:number, montadoEn?:string|null, kitProductoId?:string|null, compraId?:string|null}} o @param {number} t
   */
  function crearAcuario(R, o, t) {
    const lista = R.e.tipo === 'empresa' && o.tipo === 'acuario' ? ['Acuario de la recepción', 'Acuario del lobby', 'Acuario de la sala de espera'] : /** @type {any} */ (NOMBRES)[o.tipo];
    let nombre = lista[R.acuarios.filter((/** @type {any} */ a) => a.tipo === o.tipo).length % lista.length];
    if (R.acuarios.some((/** @type {any} */ a) => a.nombre === nombre)) nombre = `${nombre} ${R.acuarios.length + 1}`;
    const l = o.litros;
    const ancho = Math.round(Math.cbrt(l * 1000 * 2.2) / 5) * 5;
    const alto = Math.round((Math.cbrt(l * 1000 / 2.2)) / 5) * 5 + 5;
    const fondo = Math.max(15, Math.round((l * 1000) / (ancho * alto) / 5) * 5);
    const a = M.F.nueva('acuarios', {
      clienteId: R.e.id, nombre, tipo: o.tipo, litros: l, medidas: { alto, ancho, fondo, verificadas: false },
      montadoEn: o.montadoEn ?? null, kitProductoId: o.kitProductoId ?? null, compraId: o.compraId ?? null,
      filtracion: l <= 8 ? 'Sin filtro' : l <= 25 ? 'Filtro interno' : l <= 150 ? 'Filtro de cascada' : 'Filtro canister',
      frecuenciaMantenimientoDias: null, notas: '', activo: true,
    }, t);
    a._agua = { ph: 7 + az.normal(0, 0.25), temperatura: 26 + az.normal(0, 0.8), amonio: 0.05, nitritos: 0.05, nitratos: 12 + az.entero(0, 10), kh: 6, gh: 8 };
    R.acuarios.push(a);
    return a;
  }

  // ── Agenda ───────────────────────────────────────────────────────────────
  /** @param {string|null} zonaId */
  function tecnicos(zonaId) {
    const z = zonaId ? M.zonas.findIndex((x) => x.id === zonaId) : -1;
    const a = (z === 0 || z === 1) && az.bernoulli(0.7) ? [tecA, tecB] : z >= 2 ? [tecB, tecA] : az.bernoulli(0.5) ? [tecA, tecB] : [tecB, tecA];
    return a;
  }

  /**
   * Primer cupo libre desde `desde` (sin solapes con traslado, dentro de la jornada y fuera de bloqueos).
   * @param {{desde:number, dur:number, zonaId:string|null, franja?:'manana'|'tarde'|null, diasMax?:number, tec?:string|null}} o
   */
  function buscarCupo(o) {
    for (let i = 0; i < (o.diasMax ?? 21); i += 1) {
      const dia0 = medianoche(o.desde) + i * DIA;
      const dia = diaDe(dia0 + HORA);
      if (M.festSet.has(dia)) continue;
      const tramos = jornada[SEMANA[diaSemanaNum(dia0 + HORA)]] || [];
      const orden = tecnicos(o.zonaId);
      for (const tec of o.tec ? [o.tec, ...orden.filter((x) => x !== o.tec)] : orden) {
        if (dia > limiteCarga[tec]) continue;
        const k = `${tec}|${dia}`;
        const ocu = ocupado.get(k) || [];
        const blq = bloqueos.get(k) || [];
        for (const [a, b] of tramos) {
          const ini = aMin(a);
          const fin = aMin(b);
          if (o.franja === 'manana' && ini >= 12 * 60) continue;
          if (o.franja === 'tarde' && ini < 12 * 60) continue;
          for (let s = ini; s + o.dur <= fin; s += 30) {
            const sMs = dia0 + s * MIN;
            if (sMs < o.desde) continue;
            if (blq.some((x) => s < x.fin && x.ini < s + o.dur)) continue;
            if (ocu.some(([x, y]) => s < y && x < s + o.dur + traslado)) continue;
            return { tec, inicio: sMs, fin: sMs + o.dur * MIN, k, s };
          }
        }
      }
    }
    return null;
  }

  /** Enlace personal. @param {'reserva'|'reporte'|'preferencias'|'bono'} tipo @param {any} R @param {string|null} ref @param {number} t @param {number|null} vence @param {string} [token] */
  function enlace(tipo, R, ref, t, vence, token) {
    tokens += 1;
    return M.F.nueva('enlaces', { token: token ?? crearToken(M.az.tok, 12), tipo, clienteId: R.e.id, referenciaId: ref, emitidoEn: iso(t), validoHasta: vence ? iso(vence) : null, estado: 'vigente' }, t);
  }

  /** Enlace de reserva de una inscripción (uno por invitación vigente). @param {any} rt @param {number} t */
  function enlaceReserva(rt, t) {
    if (rt.enlace && rt.enlace.estado === 'vigente' && ms(rt.enlace.validoHasta) > t + 3 * DIA) return rt.enlace;
    if (rt.enlace && rt.enlace.estado === 'vigente') { rt.enlace.estado = 'vencido'; M.F.tocar(rt.enlace, ms(rt.enlace.validoHasta)); }
    rt.enlace = enlace('reserva', rt.R, rt.acuario?.id ?? null, t, t + ajustes['servicios.enlaceVigenciaDias'] * DIA);
    return rt.enlace;
  }

  /**
   * Reserva una visita.
   * @param {{R:any, acuarios:any[], tipo:'mantenimiento'|'instalacion'|'asesoria', desde:number, origen:'enlace'|'equipo'|'plan'|'lista-espera', en:number,
   *   beneficio?:any, plan?:any, solicitud?:any, franja?:'manana'|'tarde'|null, diasMax?:number, fija?:boolean}} o
   */
  function reservar(o) {
    const R = o.R;
    M.cl.asegurarDireccion(R, o.en);
    const zona = M.zonas.find((z) => z.id === R.e.zonaId);
    if (zona?.estado === 'fuera') return null;
    const tipoServicio = M.tipoServ[o.tipo];
    const dur = duracionVisita(tipoServicio, o.acuarios, ajustes);
    const cupo = buscarCupo({ desde: Math.max(o.desde, o.en + ajustes['servicios.anticipacionMinHoras'] * HORA), dur, zonaId: R.e.zonaId, franja: o.franja ?? null, diasMax: o.diasMax, tec: o.tec ?? null });
    if (!cupo) return null;
    const beneficio = o.beneficio && estadoBeneficio(o.beneficio, iso(cupo.inicio)) === 'disponible' ? o.beneficio : null;
    const v = valorServicio(tipoServicio, o.acuarios, o.plan ?? beneficio ?? null, ajustes);
    const cita = M.F.nueva('citas', {
      clienteId: R.e.id, acuarioIds: o.acuarios.map((a) => a.id), tipoServicioId: tipoServicio.id, tecnicoId: cupo.tec,
      inicio: iso(cupo.inicio), fin: iso(cupo.fin), trasladoMin: traslado, estado: 'reservada', motivo: null, origen: o.origen,
      financiacion: v.financiacion, valor: v.valor, direccion: `${R.e.direccion}, ${R.e.barrio}`, zonaId: R.e.zonaId,
      beneficioId: beneficio?.id ?? null, planId: o.plan?.id ?? null, solicitudId: o.solicitud?.id ?? null,
    }, o.en);
    if (!ocupado.has(cupo.k)) ocupado.set(cupo.k, []);
    /** @type {number[][]} */ (ocupado.get(cupo.k)).push([cupo.s, cupo.s + dur + traslado]);
    const rt = { cita, R, acuarios: o.acuarios, beneficio, plan: o.plan ?? null, solicitud: o.solicitud ?? null, k: cupo.k, s: cupo.s };
    citaRt.set(cita.id, rt);
    if (beneficio) { beneficio.estado = 'reservado'; M.F.tocar(beneficio, o.en); }
    if (o.solicitud) { o.solicitud.etapa = 'agendada'; o.solicitud.citaId = cita.id; M.F.tocar(o.solicitud, o.en); }
    // Confirmación (aviso de una cita en curso).
    const cambio = enlace('reserva', R, cita.id, o.en, cupo.inicio - ajustes['servicios.cambioHastaHoras'] * HORA);
    if (ms(cambio.validoHasta) < M.AHORA) cambio.estado = 'vencido';
    M.msj.enviar({ R, plantilla: 'confirmacion-cita', variables: { nombre: R.pila, servicio: tipoServicio.nombre.toLowerCase(), fecha: formatoFecha(cita.inicio, 'larga'), hora: formatoHora(cita.inicio), enlace: `/#/p/reserva/${cambio.token}` }, proposito: 'servicio', origen: 'servicio', origenId: cita.id, claveEvento: `cita:${cita.id}:confirmacion`, en: o.en + az.entero(1, 5) * MIN, avisoEnCurso: true });
    // Recordatorios, cancelación o visita.
    for (const r of recordatoriosCita(cita, ajustes)) if (r.tipo === 'cliente-dia' && ms(r.instante) > o.en) M.en(ms(r.instante), recordatorio, rt);
    if (o.origen !== 'plan' && !o.fija && az.bernoulli(0.06)) {
      const cuando = o.en + Math.floor(az.siguiente() * Math.max(HORA, cupo.inicio - o.en - 3 * HORA));
      M.en(cuando, cancelar, rt);
    }
    M.en(cupo.inicio, visita, rt);
    return cita;
  }

  /** @param {number} t @param {any} rt */
  function recordatorio(t, rt) {
    const c = rt.cita;
    if (!['reservada', 'confirmada'].includes(c.estado)) return;
    const tec = c.tecnicoId === tecA ? M.u.tecA : M.u.tecB;
    const r = M.msj.enviar({ R: rt.R, plantilla: 'recordatorio-cita', variables: { nombre: rt.R.pila, tecnico: tec.nombre.split(' ')[0], hora: formatoHora(c.inicio), servicio: M.tipoServ[tipoDe(c)].nombre.toLowerCase() }, proposito: 'servicio', origen: 'servicio', origenId: c.id, claveEvento: `recordatorio:${c.id}:dia`, en: t, avisoEnCurso: true });
    if (r.leidoMs && az.bernoulli(0.6)) {
      const cuando = r.leidoMs + az.entero(1, 25) * MIN;
      if (cuando < ms(c.inicio) && cuando <= M.AHORA) {
        M.en(cuando, () => {
          if (c.estado !== 'reservada') return;
          M.msj.entrante({ R: rt.R, contacto: rt.R.contacto, en: cuando, texto: 'Confirmo', tipo: 'respuesta-boton' });
          const cr = M.convPorContacto.get(rt.R.contacto.id);
          M.msj.cerrar(cr, cuando + MIN);
          c.estado = 'confirmada';
          M.F.tocar(c, cuando);
        });
      }
    }
  }

  /** @param {any} c */
  const tipoDe = (c) => Object.keys(M.tipoServ).find((k) => M.tipoServ[k].id === c.tipoServicioId) ?? 'mantenimiento';

  /** @param {number} t @param {any} rt */
  function cancelar(t, rt) {
    const c = rt.cita;
    if (!['reservada', 'confirmada'].includes(c.estado)) return;
    c.estado = 'cancelada';
    c.motivo = az.elegir(['El cliente viaja esa semana.', 'El cliente pidió cancelar por un imprevisto.', 'Se reprogramará cuando el cliente confirme su horario.']);
    M.F.tocar(c, t);
    const lista = ocupado.get(rt.k) || [];
    ocupado.set(rt.k, lista.filter(([x]) => x !== rt.s));
    if (rt.beneficio && rt.beneficio.estado === 'reservado') { rt.beneficio.estado = 'disponible'; M.F.tocar(rt.beneficio, t); }
    if (rt.solicitud) { rt.solicitud.etapa = 'por-agendar'; rt.solicitud.citaId = null; M.F.tocar(rt.solicitud, t); }
    M.h.cupoLiberado?.(rt, t);
  }

  /** Visita a la hora de la cita. @param {number} t @param {any} rt */
  function visita(t, rt) {
    const c = rt.cita;
    if (c.estado === 'cancelada') return;
    const tipo = tipoDe(c);
    const fin = ms(c.fin);
    if (fin > M.AHORA) return; // en curso o futura: el cierre fija su estado
    if (!rt.R._muestra && az.bernoulli(0.05)) {
      c.estado = 'fallida';
      c.motivo = az.elegir(['Cliente ausente: el técnico esperó 15 minutos.', 'No había quién abriera.', 'El conjunto no autorizó el ingreso.']);
      M.F.tocar(c, t + 20 * MIN);
      rt.R.ausencias += 1;
      M.F.nueva('reportes', {
        citaId: c.id, acuarioId: rt.acuarios[0].id, tecnicoId: c.tecnicoId, resultado: 'fallido', motivoFallo: c.motivo,
        llegadaEn: iso(t + az.entero(0, 10) * MIN), salidaEn: iso(t + 25 * MIN), estadoInicial: '', parametros: {}, checklist: [], actividades: [],
        fotos: { antes: [], despues: [] }, recomendaciones: '', productosSugeridos: [], frecuenciaRecomendadaDias: null, conformidad: null,
        estado: 'enviado', tokenPublico: null, encuesta: null,
      }, t + 25 * MIN);
      if (rt.beneficio) { rt.beneficio.estado = 'disponible'; M.F.tocar(rt.beneficio, t); }
      if (rt.solicitud) { rt.solicitud.etapa = 'por-agendar'; M.F.tocar(rt.solicitud, t); }
      if (rt.plan) proponer(rt.plan, medianoche(t) + 7 * DIA + 9 * HORA);
      return;
    }
    c.estado = 'realizada';
    M.F.tocar(c, fin);
    for (const a of rt.acuarios) reporte(rt, a, t, fin);
    if (rt.beneficio) { rt.beneficio.estado = 'usado'; M.F.tocar(rt.beneficio, fin); }
    if (rt.solicitud) { rt.solicitud.etapa = 'cerrada'; rt.solicitud.motivoCierre = 'Visita realizada'; M.F.tocar(rt.solicitud, fin); }
    if (c.valor > 0 && c.financiacion === 'pagada') {
      const prods = rt.acuarios.map((/** @type {any} */ a) => servicioPara(tipo, a.litros));
      const lineas = prods.map((/** @type {any} */ p) => M.ventas.linea(p, fin, 1));
      const total = lineas.reduce((/** @type {number} */ s, /** @type {any} */ l) => s + l.total, 0);
      if (total !== c.valor && lineas.length) { const dif = c.valor - total; lineas[lineas.length - 1].descuento = -dif; lineas[lineas.length - 1].total += dif; }
      M.ventas.registrar({ R: rt.R, t: fin + 10 * MIN, lineas });
    }
    if (rt.plan) M.h.visitaPlan(rt.plan, fin);
    if (tipo === 'mantenimiento' && !rt.plan) {
      const a = rt.acuarios[0];
      const inicio = ms(fechaInvitacion({ visitaEn: c.inicio, reporteEnviadoEn: a._ultimoReporte ?? null, frecuenciaDias: a.frecuenciaMantenimientoDias }, ajustes));
      M.h.inscribir({ clave: 'invitacion-repetir', R: rt.R, acuario: a, en: fin + 30 * MIN, inicio });
    }
  }

  /** @param {string} tipo @param {number} litros */
  function servicioPara(tipo, litros) {
    const lista = M.servProd.filter((p) => p._servicio === tipo).sort((a, b) => (a._hastaLitros ?? 1e9) - (b._hastaLitros ?? 1e9));
    return lista.find((p) => p._hastaLitros == null || litros <= p._hastaLitros) ?? lista[lista.length - 1];
  }

  /** Reporte de un acuario visitado. @param {any} rt @param {any} a @param {number} t @param {number} fin */
  function reporte(rt, a, t, fin) {
    const c = rt.cita;
    const w = a._agua;
    w.ph = Math.min(8.2, Math.max(6.4, w.ph + az.normal(0, 0.15)));
    w.temperatura = Math.min(29, Math.max(24, w.temperatura + az.normal(0, 0.5)));
    w.amonio = Math.max(0, Math.min(1, w.amonio * 0.6 + Math.abs(az.normal(0, 0.06))));
    w.nitritos = a._nitritosSube ? Math.min(0.9, w.nitritos + 0.06 + Math.abs(az.normal(0, 0.03))) : Math.max(0, Math.min(0.5, w.nitritos * 0.5 + Math.abs(az.normal(0, 0.04))));
    w.nitratos = Math.max(2, Math.min(60, w.nitratos + az.normal(2, 6)));
    const parametros = { ph: r1(w.ph), temperatura: r1(w.temperatura), amonio: r2(w.amonio), nitritos: r2(w.nitritos), nitratos: Math.round(w.nitratos), kh: Math.round(w.kh + az.normal(0, 1)), gh: Math.round(w.gh + az.normal(0, 1)) };
    const items = ajustes['reportes.items'];
    const checklist = items.map((/** @type {string} */ item) => {
      const ok = item === 'Calidad del agua' ? parametros.nitritos < 0.25 && parametros.amonio < 0.25 : az.bernoulli(0.9);
      if (ok) return { item, ok };
      const nota = item === 'Calidad del agua' ? 'Nitritos por encima de lo recomendado.' : az.elegir(['Requiere seguimiento en la próxima visita.', 'Se corrigió durante la visita.', 'Se dejó recomendación al cliente.']);
      // En una tienda sana pocas visitas dejan observaciones fuera del agua (≈ 0,4 % por ítem). Se decide
      // con un flujo aparte para no mover el resto del mundo (los sorteos de arriba no cambian).
      if (item !== 'Calidad del agua' && !azObservaciones.bernoulli(OBSERVACION_CONSERVADA)) return { item, ok: true };
      return { item, ok, nota };
    });
    const tipo = tipoDe(c);
    const actividades = tipo === 'instalacion' ? ['Armado y nivelación del acuario', 'Instalación de filtro, calentador y luz', 'Llenado con agua tratada', 'Explicación de cuidados al cliente'] : tipo === 'asesoria' ? ['Revisión del montaje', 'Medición de parámetros del agua', 'Recomendaciones de compra'] : az.barajar(ACTIVIDADES_VISITA).slice(0, az.entero(3, 5));
    const sugeribles = [...M.prodPorCat.get('acondicionador'), ...M.prodPorCat.get('filtrante'), ...M.prodPorCat.get('alimento').filter((p) => !p.alimentoVivo)];
    const productosSugeridos = az.bernoulli(0.55) ? az.barajar(sugeribles).slice(0, az.entero(1, 2)).map((p) => ({ productoId: p.id, motivo: az.elegir(MOTIVOS_SUGERIDO) })) : [];
    const frecuencia = rt.plan ? rt.plan.frecuenciaDias : az.elegir([28, 28, 30, 42, 60]);
    a.frecuenciaMantenimientoDias = frecuencia;
    if (a.medidas) a.medidas.verificadas = true;
    M.F.tocar(a, fin);
    const enviadoMs = fin + Math.round(az.bernoulli(0.07) ? az.entero(26, 40) * HORA : Math.exp(az.normal(Math.log(70 * MIN), 0.8)));
    const salida = fin + az.entero(-10, 15) * MIN;
    const token = crearToken(M.az.tok, 12);
    const rep = M.F.nueva('reportes', {
      citaId: c.id, acuarioId: a.id, tecnicoId: c.tecnicoId, resultado: 'realizado', motivoFallo: null,
      llegadaEn: iso(t + az.entero(-5, 12) * MIN), salidaEn: iso(salida), estadoInicial: az.elegir(ESTADOS_INICIALES), parametros, checklist, actividades,
      fotos: { antes: [], despues: [] }, recomendaciones: az.barajar(RECOMENDACIONES).slice(0, 2).join(' '), productosSugeridos, frecuenciaRecomendadaDias: tipo === 'mantenimiento' ? frecuencia : null,
      conformidad: { nombre: rt.R.e.tipo === 'empresa' ? `${rt.R.pila} (recepción)` : rt.R.e.nombre, en: iso(salida) },
      estado: 'borrador', tokenPublico: null, encuesta: null,
    }, salida);
    rep._rt = rt;
    a._ultimoReporte = iso(Math.min(enviadoMs, M.AHORA));
    if (enviadoMs > M.AHORA) { rep.estado = M.AHORA - fin > 3 * HORA ? 'pendiente-subida' : 'borrador'; return; }
    M.en(enviadoMs, () => enviarReporte(rep, rt, a, enviadoMs, token));
  }

  /** @param {any} rep @param {any} rt @param {any} a @param {number} t @param {string} token */
  function enviarReporte(rep, rt, a, t, token) {
    rep.estado = 'enviado';
    rep.tokenPublico = token;
    M.F.tocar(rep, t);
    enlace('reporte', rt.R, rep.id, t, null, token);
    const r = M.msj.enviar({ R: rt.R, plantilla: 'reporte-listo', variables: { nombre: rt.R.pila, acuario: a.nombre.toLowerCase(), enlace: `/#/p/reporte/${token}` }, proposito: 'servicio', origen: 'servicio', origenId: rep.id, claveEvento: `reporte:${rep.id}:listo`, en: t, avisoEnCurso: true });
    if (r.entregadoMs) { rep.estado = 'entregado'; M.F.tocar(rep, r.entregadoMs); }
    if (rt.acuarios[0] !== a) return;
    const encuestaEn = t + ajustes['reportes.encuesta'].envioTrasReporteHoras * HORA;
    if (encuestaEn > M.AHORA) return;
    M.en(encuestaEn, () => {
      const e = M.msj.enviar({ R: rt.R, plantilla: 'encuesta-visita', variables: { nombre: rt.R.pila }, proposito: 'servicio', origen: 'servicio', origenId: rep.id, claveEvento: `reporte:${rep.id}:encuesta`, en: encuestaEn, avisoEnCurso: true });
      if (!e.leidoMs || !az.bernoulli(0.68)) return;
      const cuando = e.leidoMs + az.entero(1, 120) * MIN;
      if (cuando > M.AHORA) return;
      M.en(cuando, () => {
        const respuesta = az.elegirPonderado(['excelente', 'bien', 'mejorable'], [72, 22, 6]);
        M.msj.entrante({ R: rt.R, contacto: rt.R.contacto, en: cuando, texto: { excelente: 'Excelente', bien: 'Bien', mejorable: 'Mejorable' }[respuesta], tipo: 'respuesta-boton' });
        M.msj.cerrar(M.convPorContacto.get(rt.R.contacto.id), cuando + MIN);
        rep.encuesta = { respuesta, en: iso(cuando) };
        M.F.tocar(rep, cuando);
        if (respuesta === 'mejorable') M.h.tarea({ tipo: 'encuesta-baja', titulo: `Encuesta «Mejorable» de ${rt.R.e.nombre}`, clienteId: rt.R.e.id, rolDestino: 'coordinacion', referencia: { coleccion: 'reportes', id: rep.id }, en: cuando, prioridad: 'alta' });
      });
    });
  }

  // ── Reacciones a invitaciones y llamadas ────────────────────────────────
  /** @param {any} rt @param {string} clave @param {any} r */
  function reaccionInvitacion(rt, clave, r) {
    const p = { 'invitacion-incluido': 0.42, 'invitacion-incluido-recordatorio': 0.3, 'invitacion-repetir': 0.3, 'invitacion-repetir-recordatorio': 0.2 }[clave] ?? 0.2;
    if (!r.leidoMs || !az.bernoulli(p)) return;
    let cuando = r.leidoMs + Math.round(Math.min(4 * DIA, Math.exp(az.normal(Math.log(4 * HORA), 1.2))) / MIN) * MIN;
    const h = (cuando - medianoche(cuando)) / HORA;
    if (h < 7 || h > 22) cuando = medianoche(cuando) + DIA + az.entero(7 * 60, 21 * 60) * MIN;
    if (cuando > M.AHORA) return;
    M.en(cuando, () => {
      if (rt.reservo || !rt.acuario) return;
      const cita = reservar({ R: rt.R, acuarios: [rt.acuario], tipo: 'mantenimiento', desde: cuando + az.entero(1, 8) * DIA, origen: 'enlace', en: cuando, beneficio: rt.beneficio, franja: az.bernoulli(0.55) ? 'manana' : null });
      if (!cita) return;
      rt.reservo = true;
      if (rt.enlace) { rt.enlace.estado = 'usado'; M.F.tocar(rt.enlace, cuando); }
    });
  }

  /** Resultado de una tarea de llamada para agendar. @param {any} tarea @param {any} rt @param {number} t */
  function resolverLlamada(tarea, rt, t) {
    const cuando = M.msj.atencion(t + az.entero(2, 30) * HORA);
    if (cuando > M.AHORA) return;
    M.en(cuando, () => {
      if (rt.reservo) { M.h.cerrarTarea(tarea, cuando, 'descartada'); return; }
      const contesta = az.bernoulli(0.62);
      M.h.cerrarTarea(tarea, cuando, contesta ? 'hecha' : 'descartada');
      if (!contesta || !az.bernoulli(0.45) || !rt.acuario) return;
      const sol = M.F.nueva('solicitudes', { clienteId: rt.R.e.id, acuarioIds: [rt.acuario.id], tipoServicioId: M.tipoServ.mantenimiento.id, etapa: 'por-agendar', motivoCierre: null, origen: 'seguimiento', invitadaEn: rt.ins.iniciadaEn, citaId: null }, cuando);
      const cita = reservar({ R: rt.R, acuarios: [rt.acuario], tipo: 'mantenimiento', desde: cuando + az.entero(1, 6) * DIA, origen: 'equipo', en: cuando, beneficio: rt.beneficio, solicitud: sol });
      if (cita) rt.reservo = true;
      else { sol.etapa = 'en-espera'; M.F.tocar(sol, cuando); }
    });
  }

  // ── Planes de mantenimiento ─────────────────────────────────────────────
  /**
   * @param {any} R @param {any} acuario @param {number} inicio @param {{frecuencia:number, fin?:number|null, pausa?:number|null, riesgo?:boolean}} o
   */
  function crearPlan(R, acuario, inicio, o) {
    const tarifa = valorServicio(M.tipoServ.mantenimiento, [acuario], null, ajustes).valor || 240000;
    const plan = M.F.nueva('planes', { clienteId: R.e.id, acuarioId: acuario.id, frecuenciaDias: o.frecuencia, precio: Math.round((tarifa * 0.9) / 1000) * 1000, estado: 'activo', proximaVisita: diaDe(inicio), cupoRetenidoHasta: null }, inicio - 5 * DIA);
    plan._o = o;
    plan._R = R;
    plan._acuario = acuario;
    R.plan = plan;
    proponer(plan, inicio);
    return plan;
  }

  /** @param {any} plan @param {number} visitaObjetivo */
  function proponer(plan, visitaObjetivo) {
    const propuesta = visitaObjetivo - ajustes['servicios.planes'].proponerAntesDias * DIA + 10 * HORA;
    plan.proximaVisita = diaDe(visitaObjetivo);
    M.en(Math.max(propuesta, M.INICIO), (/** @type {number} */ t) => {
      const o = plan._o;
      if (plan.estado !== 'activo' && plan.estado !== 'en-riesgo') return;
      if (o.fin && t >= o.fin) { plan.estado = 'terminado'; plan.proximaVisita = null; M.F.tocar(plan, t); return; }
      if (o.pausa && t >= o.pausa) { plan.estado = 'pausado'; plan.proximaVisita = null; M.F.tocar(plan, t); return; }
      if (o.riesgo && t >= M.AHORA - 12 * DIA) {
        plan.estado = 'en-riesgo';
        plan.cupoRetenidoHasta = iso(t + ajustes['servicios.planes'].retenerCupoHoras * HORA);
        M.F.tocar(plan, t);
        return;
      }
      const cita = reservar({ R: plan._R, acuarios: [plan._acuario], tipo: 'mantenimiento', desde: visitaObjetivo - DIA, origen: 'plan', en: t, plan, diasMax: 8 });
      if (!cita) proponer(plan, visitaObjetivo + 7 * DIA);
    });
  }

  /** @param {any} plan @param {number} fin */
  function visitaPlan(plan, fin) {
    M.F.tocar(plan, fin);
    proponer(plan, medianoche(fin) + plan.frecuenciaDias * DIA + 9 * HORA);
  }

  /** Solicitud de servicio que llega por una conversación. @param {any} R @param {number} t */
  function solicitudCliente(R, t) {
    let acuario = R.acuarios.find((/** @type {any} */ a) => a.tipo === 'acuario') ?? R.acuarios[0];
    if (!acuario) acuario = crearAcuario(R, { tipo: 'acuario', litros: az.elegir([60, 80, 100, 120, 150, 200, 250]), montadoEn: null }, t);
    const tipo = acuario.litros >= 60 && az.bernoulli(0.1) ? 'asesoria' : 'mantenimiento';
    const sol = M.F.nueva('solicitudes', { clienteId: R.e.id, acuarioIds: [acuario.id], tipoServicioId: M.tipoServ[tipo].id, etapa: 'nueva', motivoCierre: null, origen: 'cliente', invitadaEn: null, citaId: null }, t);
    const gestion = M.msj.atencion(t + az.entero(1, 26) * HORA);
    if (gestion > M.AHORA) return sol;
    M.en(gestion, () => {
      sol.etapa = 'por-agendar';
      M.F.tocar(sol, gestion);
      const cita = reservar({ R, acuarios: [acuario], tipo, desde: gestion + az.entero(1, 5) * DIA, origen: 'equipo', en: gestion + 10 * MIN, solicitud: sol, beneficio: R.beneficios.find((/** @type {any} */ b) => b.acuarioId === acuario.id) });
      if (!cita) {
        if (az.bernoulli(0.5)) { sol.etapa = 'cerrada'; sol.motivoCierre = 'La dirección está fuera de la zona de cobertura.'; } else sol.etapa = 'en-espera';
        M.F.tocar(sol, gestion);
      }
    });
    return sol;
  }

  /** Estado de las citas de hoy y futuras al cerrar la simulación. */
  function estadoFinal() {
    for (const rt of citaRt.values()) {
      const c = rt.cita;
      if (!['reservada', 'confirmada'].includes(c.estado)) continue;
      const ini = ms(c.inicio);
      const fin = ms(c.fin);
      if (ini <= M.AHORA && fin > M.AHORA) { c.estado = 'en-curso'; M.F.tocar(c, ini); }
      else if (ini > M.AHORA && ini - M.AHORA <= 60 * MIN) { c.estado = 'en-camino'; M.F.tocar(c, M.AHORA - 10 * MIN); }
    }
  }

  return { crearAcuario, reservar, buscarCupo, enlace, enlaceReserva, reaccionInvitacion, resolverLlamada, crearPlan, visitaPlan, solicitudCliente, estadoFinal, bloqueos, ocupado, limiteCarga, citaRt, tipoDe, servicioPara };
}

/** @param {number} n */
const r1 = (n) => Math.round(n * 10) / 10;
/** @param {number} n */
const r2 = (n) => Math.round(n * 100) / 100;
