// @ts-check
/**
 * Cierre de la simulación en «ahora»: estados del día, segmentos y etapas, oportunidades, cola de
 * revisión, tareas, notificaciones, relevos, notas, expediente histórico, sincronizaciones,
 * disponibilidad, archivos de fotos, conexiones con su registro y tareas programadas futuras.
 * Quita los campos internos (`_…`) antes de entregar las colecciones. Dueño: PV-03.
 */
import { oportunidadesDe, evaluarRegla } from '../../nucleo/segmentos.js';
import { estadoBeneficio, recordatoriosCita } from '../../nucleo/agenda.js';
import { estadoBono } from '../../nucleo/bonos.js';
import { resumirConversacion } from '../../nucleo/asistente.js';
import { ESQUEMAS } from '../../contratos/entidades.js';
import { CONECTORES, IDS_CONECTOR } from '../../contratos/conectores.js';
import { NOTAS, PUNTOS_RELEVO, LISTAS_HISTORICO, TITULOS_TAREA_GENERAL } from '../catalogos/textos.js';
import { iso, diaDe, ms, msDe, MIN, SEG, HORA, DIA, medianoche, diaSemanaNum } from './util.js';

const TITULO_REVISION = {
  'identidad-dudosa': 'Confirmar a qué cliente pertenece una venta', 'telefono-invalido': 'Corregir un teléfono sin WhatsApp', 'nota-credito-sin-factura': 'Revisar una nota crédito sin factura',
  'estructura-cambiada': 'Revisar el informe de ventas que cambió de formato', duplicado: 'Revisar dos fichas que parecen la misma persona', 'cumpleanos-sin-vincular': 'Vincular un cumpleaños del informe',
  'direccion-por-verificar': 'Verificar si la dirección queda en zona', 'conversacion-sin-cliente': 'Vincular una conversación sin ficha', 'venta-antigua': 'Revisar una venta que llegó con atraso',
};
// Ilustraciones propias (no fotos reales) del estado del acuario antes y después de la visita.
const FOTOS = {
  antes: ['assets/ilustraciones/visitas/antes-agua-turbia.svg', 'assets/ilustraciones/visitas/antes-algas.svg', 'assets/ilustraciones/visitas/antes-nivel-bajo.svg'],
  despues: ['assets/ilustraciones/visitas/despues-agua-clara.svg', 'assets/ilustraciones/visitas/despues-plantas-podadas.svg'],
};

/** @param {any} M @returns {Record<string, any[]>} */
export function cerrarMundo(M) {
  const az = M.az.cierre;
  // Flujo aparte para «la tienda al día» (cierres por antigüedad): no altera el resto del cierre.
  const azDia = az.derivar('al-dia');
  const F = M.F;
  const A = M.AHORA;
  const ahora = M.ahoraIso;
  const hoy = M.hoy;
  const { ajustes } = M;

  M.srv.estadoFinal();
  for (const p of F.lista('planes')) {
    if (p._o?.riesgo && p.estado === 'activo') { p.estado = 'en-riesgo'; p.cupoRetenidoHasta = iso(A + 30 * HORA); F.tocar(p, A - 3 * HORA); }
  }
  M.ofe.metricas();
  const { segmentacion } = M.ofe.pendientes();

  // ── Clientes: etapa y segmento a «hoy» ─────────────────────────────────
  for (const [R, s] of segmentacion) { R.e.etapa = s.etapa; R.e.segmento = s.segmento; R._atr = s.atr; }
  for (const sg of M.segPorClave.values()) {
    sg.tamano = [...segmentacion.values()].filter((s) => s.segmento === sg.regla.valor).length;
    sg.calculadoEn = ahora;
    F.tocar(sg, A - 2 * HORA);
  }
  const alimento = M.cat.get('alimento');
  const personalizados = [
    { nombre: 'Compran alimento cada mes', descripcion: 'Seis compras de alimento o más en la historia.', regla: { campo: `porCategoria.${alimento.id}.compras`, operador: '>=', valor: 6 }, accionSugerida: 'Ofrecer el encargo mensual de alimento.' },
    { nombre: 'Varios acuarios en casa', descripcion: 'Clientes con dos acuarios o más registrados.', regla: { campo: 'acuarios', operador: '>=', valor: 2 }, accionSugerida: 'Proponer un plan de mantenimiento.' },
  ];
  for (const p of personalizados) {
    const tamano = [...segmentacion.values()].filter((s) => evaluarRegla(p.regla, s.atr)).length;
    F.nueva('segmentos', { ...p, predefinido: false, tamano, calculadoEn: ahora }, A - 40 * DIA);
  }

  // ── Vencimientos ───────────────────────────────────────────────────────
  for (const b of F.lista('beneficios')) {
    const e = estadoBeneficio(b, ahora);
    if (e !== b.estado) { b.estado = e; F.tocar(b, Math.min(A, ms(b.validoHasta) + MIN)); }
  }
  for (const b of F.lista('bonos')) {
    const e = estadoBono(b, ahora);
    if (e !== b.estado) { b.estado = e; F.tocar(b, Math.min(A, ms(b.validoHasta) + MIN)); }
  }
  for (const e of F.lista('enlaces')) if (e.estado === 'vigente' && e.validoHasta && ms(e.validoHasta) < A) { e.estado = 'vencido'; F.tocar(e, ms(e.validoHasta)); }

  // ── Bandeja del lunes: lo que escribieron desde el sábado en la tarde ──
  bandejaDelLunes(M, azDia);

  // ── Conversaciones: no leídos, resumen y cola sin atender ──────────────
  const msjPorConv = new Map();
  for (const m of F.lista('mensajes')) if (m.conversacionId) (msjPorConv.get(m.conversacionId) ?? msjPorConv.set(m.conversacionId, []).get(m.conversacionId)).push(m);
  const tareasAbiertasConv = new Set(M.tareasRt.filter((/** @type {any} */ t) => t.estado === 'abierta' && t.referencia?.coleccion === 'conversaciones').map((/** @type {any} */ t) => t.referencia.id));
  for (const cr of M.convPorContacto.values()) {
    const c = cr.e;
    const lista = msjPorConv.get(c.id) ?? [];
    // Nada queda «por atender» más de dos días: lo viejo se resolvió o se cerró por inactividad.
    if (c.estado !== 'cerrada' && ms(c.ultimoMensajeEn) < A - 48 * HORA) {
      const resuelta = cr.pendientes.length > 0 && azDia.bernoulli(0.6);
      c.estado = 'cerrada';
      c.noLeidos = 0;
      c.asignadaA = null;
      c.etiquetas = [...new Set([...(c.etiquetas || []), resuelta ? 'resuelta' : 'sin-actividad'])];
      if (lista.length > 1) c.resumen = resumirConversacion(lista.slice(-6));
      cr.pendientes = [];
      F.tocar(c, Math.min(A - HORA, ms(c.ultimoMensajeEn) + (resuelta ? azDia.entero(2, 20) * HORA : 7 * DIA)));
      continue;
    }
    if (c.estado !== 'cerrada' && cr.pendientes.length) {
      c.noLeidos = cr.pendientes.length;
      c.resumen = resumirConversacion(lista.slice(-6));
      if (!tareasAbiertasConv.has(c.id) && ms(cr.pendientes[0].creadoEn) < A - 20 * MIN) {
        M.h.tarea({ tipo: 'tomar-conversacion', titulo: `Responder a ${cr.R?.e.nombre ?? cr.contacto.nombreVisible}`, clienteId: cr.R?.e.id ?? null, rolDestino: 'atencion', referencia: { coleccion: 'conversaciones', id: c.id }, en: ms(cr.pendientes[0].creadoEn) + 2 * MIN, prioridad: ms(cr.pendientes[0].creadoEn) < A - ajustes['alertas.respuestaSinAtenderHoras'] * HORA ? 'alta' : 'media' });
      }
      if (!c.clienteId && ms(c.creadoEn) > A - 20 * DIA) {
        F.nueva('revision', { tipo: 'conversacion-sin-cliente', estado: 'abierto', referencia: { coleccion: 'conversaciones', id: c.id }, candidatos: [], impacto: 'Alguien escribió y no tiene ficha: vincúlalo o crea el cliente.', resolucion: null, resueltoPor: null, resueltoEn: null }, ms(c.creadoEn) + MIN);
      }
    } else if (lista.length > 3 && az.bernoulli(0.25)) c.resumen = resumirConversacion(lista.slice(-6));
  }

  // ── Cola de revisión de datos ──────────────────────────────────────────
  revision(M, az);
  // Una tienda al día no deja casos de hace meses: los de más de tres semanas ya se resolvieron.
  for (const r of F.lista('revision')) {
    if (r.estado !== 'abierto' || ms(r.creadoEn) >= A - 21 * DIA) continue;
    const fin = ms(r.creadoEn) + azDia.entero(1, 6) * DIA;
    const resolucion = { 'identidad-dudosa': 'vincular', 'telefono-invalido': 'corregir', duplicado: 'fusionar', 'cumpleanos-sin-vincular': 'vincular', 'direccion-por-verificar': 'corregir', 'conversacion-sin-cliente': 'vincular', 'venta-antigua': 'descartar' }[r.tipo] ?? 'descartar';
    r.estado = resolucion === 'descartar' ? 'descartado' : 'resuelto';
    r.resolucion = resolucion;
    r.resueltoPor = M.u.coord.id;
    r.resueltoEn = iso(fin);
    F.tocar(r, fin);
  }

  // ── Solicitudes de servicio: solo quedan abiertas las de las últimas tres semanas ──
  solicitudesAlDia(M, azDia);

  // ── Tareas: las viejas se cerraron; completar la cola del día ──────────
  const convCerradas = new Set(F.lista('conversaciones').filter((/** @type {any} */ c) => c.estado === 'cerrada').map((/** @type {any} */ c) => c.id));
  for (const t of F.lista('tareas')) {
    if (t.estado === 'abierta' && ms(t.creadoEn) < A - 9 * DIA) { t.estado = az.bernoulli(0.8) ? 'hecha' : 'descartada'; F.tocar(t, ms(t.creadoEn) + az.entero(1, 8) * DIA); }
    else if (['abierta', 'en-curso'].includes(t.estado) && t.tipo === 'tomar-conversacion' && convCerradas.has(t.referencia?.id)) { t.estado = 'hecha'; F.tocar(t, Math.min(A - HORA, ms(t.creadoEn) + azDia.entero(2, 30) * HORA)); }
  }
  for (const r of F.lista('reportes')) {
    if (r.estado === 'pendiente-subida') {
      M.h.tarea({ tipo: 'reporte-atrasado', titulo: 'Subir el reporte de la visita', clienteId: F.lista('citas').find((/** @type {any} */ c) => c.id === r.citaId)?.clienteId ?? null, rolDestino: 'tecnico', referencia: { coleccion: 'reportes', id: r.id }, en: ms(r.salidaEn) + ajustes['reportes.plazoHoras'] * HORA, prioridad: 'alta' });
    }
  }
  const sinVerificar = M.clientesOrden.filter((/** @type {any} */ R) => R.e.direccion && !R.e.direccionVerificada && ms(R.e.actualizadoEn) > A - 30 * DIA).slice(0, 6);
  for (const R of sinVerificar) M.h.tarea({ tipo: 'verificar-direccion', titulo: `Verificar la dirección de ${R.e.nombre}`, clienteId: R.e.id, rolDestino: 'atencion', referencia: { coleccion: 'clientes', id: R.e.id }, en: A - az.entero(2, 40) * HORA, prioridad: 'baja' });
  for (const titulo of TITULOS_TAREA_GENERAL) {
    const en = A - az.entero(3, 70) * HORA;
    const t = M.h.tarea({ tipo: 'general', titulo, rolDestino: 'atencion', en, prioridad: 'baja', origen: 'persona', creadaPor: M.u.coord.id });
    t.asignadaA = az.elegir([M.u.atencionM.id, M.u.atencionT.id, null]);
    if (titulo.startsWith('Preparar')) t.estado = 'en-curso';
  }

  // ── Oportunidades de recompra ──────────────────────────────────────────
  oportunidades(M, az, segmentacion);

  // Tareas que nacen de la revisión de datos, las oportunidades y los clientes en riesgo.
  for (const r of F.lista('revision')) {
    if (r.estado !== 'abierto') continue;
    M.h.tarea({ tipo: 'revisar-datos', titulo: TITULO_REVISION[r.tipo] ?? 'Revisar un dato pendiente', rolDestino: 'coordinacion', referencia: { coleccion: 'revision', id: r.id }, en: ms(r.creadoEn) + 2 * MIN, prioridad: r.tipo === 'identidad-dudosa' || r.tipo === 'telefono-invalido' ? 'media' : 'baja' });
  }
  const opos = F.lista('oportunidades').filter((/** @type {any} */ o) => o.estado === 'nueva' && (o.tipo === 'incluido-sin-usar' || o.tipo === 'producto-sugerido' || /venció/.test(o.motivo))).slice(0, 14);
  for (const o of opos) {
    const R = M.cli.get(o.clienteId);
    const t = M.h.tarea({ tipo: 'oportunidad', titulo: o.tipo === 'incluido-sin-usar' ? `Ofrecer el mantenimiento incluido a ${R.e.nombre}` : `Ofrecer reposición a ${R.e.nombre}`, detalle: o.motivo, clienteId: o.clienteId, rolDestino: 'atencion', referencia: { coleccion: 'oportunidades', id: o.id }, en: ms(o.creadoEn) + MIN, prioridad: o.tipo === 'incluido-sin-usar' ? 'alta' : 'media' });
    t.asignadaA = az.bernoulli(0.5) ? M.u.atencionM.id : null;
  }
  const enRiesgo = [...segmentacion].filter(([R, s]) => s.segmento === 'en-riesgo' && R.contacto && R.e.baja !== 'todo').slice(0, 8);
  for (const [R] of enRiesgo) M.h.tarea({ tipo: 'llamar', titulo: `Llamar a ${R.e.nombre}: compraba seguido y lleva tiempo sin venir`, clienteId: R.e.id, rolDestino: 'atencion', referencia: { coleccion: 'clientes', id: R.e.id }, en: A - az.entero(2, 50) * HORA, prioridad: 'media' });

  // ── Lista de espera ────────────────────────────────────────────────────
  espera(M, az);

  // ── Sincronizaciones de ventas ─────────────────────────────────────────
  const sinc = sincronizaciones(M, az);

  // ── Disponibilidad de técnicos ─────────────────────────────────────────
  disponibilidad(M);

  // ── Fotos de los reportes recientes ────────────────────────────────────
  for (const r of F.lista('reportes')) {
    if (r.resultado !== 'realizado' || !r.salidaEn || ms(r.salidaEn) < A - 60 * DIA) continue;
    for (const momento of /** @type {const} */ (['antes', 'despues'])) {
      const n = az.entero(1, 2);
      for (let i = 0; i < n; i += 1) {
        const a = F.nueva('archivos', { nombre: `${momento}-${i + 1}.svg`, tipo: 'image/svg+xml', tamano: az.entero(180, 420) * 1024, clave: az.elegir(FOTOS[momento]), estado: 'listo', referencia: { coleccion: 'reportes', id: r.id } }, ms(r.salidaEn) - az.entero(1, 30) * MIN);
        r.fotos[momento].push(a.id);
      }
    }
  }

  // ── Enlaces de ejemplo y cliente de muestra ────────────────────────────
  enlacesDeEjemplo(M);

  // ── Equipo: notas, relevos, notificaciones, histórico y auditoría ──────
  equipo(M, az, sinc);

  // ── Conexiones ─────────────────────────────────────────────────────────
  conexiones(M, az, sinc);

  // ── Tareas programadas futuras ─────────────────────────────────────────
  programadas(M);

  // ── Entrega ────────────────────────────────────────────────────────────
  /** @type {Record<string, any[]>} */
  const salida = {};
  for (const col of Object.keys(ESQUEMAS)) {
    const lista = F.colecciones[col] ?? [];
    salida[col] = lista.map(limpiar);
  }
  salida.ajustes = [];
  return salida;
}

/**
 * Mensajes que llegaron con la tienda cerrada (sábado después de las 7 p. m., domingo después del
 * mediodía y lunes antes de abrir): un lunes a las 8:30 la bandeja tiene de cinco a ocho por atender,
 * variados y sobre todo por WhatsApp. Usa su propio flujo de azar y de tokens para no mover el resto.
 * @param {any} M @param {any} az
 */
function bandejaDelLunes(M, az) {
  const A = M.AHORA;
  const lunes = medianoche(A);
  const sabado = lunes - 2 * DIA;
  const domingo = lunes - DIA;
  const tokOriginal = M.az.tok;
  M.az.tok = tokOriginal.derivar('bandeja-lunes');
  const usados = new Set();
  const abiertas = new Set([...M.convPorContacto.values()].filter((/** @type {any} */ cr) => cr.e.estado !== 'cerrada').map((/** @type {any} */ cr) => cr.contacto.id));
  /** @param {(R:any) => boolean} f */
  const elegir = (f) => {
    const cands = M.clientesOrden.filter((/** @type {any} */ R) => !R._muestra && !R._duplicado && !usados.has(R) && R.contacto && R.contacto.canal === 'whatsapp' && !R.contacto.sinWhatsapp
      && R.e.baja !== 'todo' && !R.e.fusionadoEn && !abiertas.has(R.contacto.id) && R.compras.length && f(R));
    const R = cands.length ? cands[az.entero(0, cands.length - 1)] : null;
    if (R) usados.add(R);
    return R;
  };
  const conAcuario = (/** @type {any} */ R) => R.acuarios.some((/** @type {any} */ a) => a.tipo === 'acuario');
  const llega = (/** @type {any} */ R, /** @type {any} */ contacto, /** @type {number} */ en, /** @type {string[]} */ textos) => {
    if (!contacto) return;
    textos.forEach((texto, i) => M.msj.entrante({ R, contacto, en: en + i * az.entero(1, 3) * MIN, texto }));
  };

  // Pregunta de cuidado (domingo en la tarde).
  const r1 = elegir(conAcuario);
  if (r1) llega(r1, r1.contacto, domingo + 15 * HORA + 42 * MIN, ['Buenas tardes, el agua del acuario amaneció blanca, como lechosa. Los peces están bien pero me preocupa', '¿Le cambio el agua o espero?']);
  // Solicitud de mantenimiento (domingo en la noche).
  const r2 = elegir((R) => conAcuario(R) && !R.plan);
  if (r2) llega(r2, r2.contacto, domingo + 19 * HORA + 12 * MIN, ['Hola, ¿me pueden agendar el mantenimiento del acuario esta semana? Ya le toca, el vidrio está verde']);
  // Respuesta a la oferta de Black Friday (domingo).
  const bf = M.F.lista('ofertas').find((/** @type {any} */ o) => /Black Friday 2026/.test(o.nombre));
  const destinatarios = new Set(bf ? M.F.lista('mensajes').filter((/** @type {any} */ m) => m.origen === 'oferta' && m.origenId === bf.id && m.entregadoEn).map((/** @type {any} */ m) => m.clienteId) : []);
  const r3 = elegir((R) => destinatarios.has(R.e.id));
  if (r3) llega(r3, r3.contacto, domingo + 17 * HORA + 5 * MIN, ['Hola, me llegó lo del Black Friday pero no alcancé a ir. ¿Todavía me sirve el código?']);
  // Queja leve por Facebook (sábado en la noche): el filtro que compró hace ruido.
  const filtros = new Set((M.prodPorCat.get('filtros') ?? []).map((/** @type {any} */ x) => x.id));
  const r4 = elegir((R) => R.compras.some((/** @type {any} */ c) => ms(c.fecha) > A - 20 * DIA && c.lineas.some((/** @type {any} */ l) => filtros.has(l.productoId)))) ?? elegir(conAcuario);
  if (r4) {
    const fb = r4.contactos.find((/** @type {any} */ c) => c.canal === 'messenger') ?? M.cl.contacto(r4, { canal: 'messenger', identificador: `fb.${az.entero(100000000, 999999999)}`, telefono: null, principal: false, en: sabado + 20 * HORA, nombreVisible: r4.e.nombre.split(' ').slice(0, 2).join(' ') });
    llega(r4, fb, sabado + 20 * HORA + 31 * MIN, ['Buenas noches. El filtro que les compré hace mucho ruido, como un zumbido, y no deja dormir. ¿Eso es normal?']);
  }
  // Alguien nuevo por Instagram (domingo en la noche).
  const ig = M.cl.contacto(null, { canal: 'instagram', identificador: `@peceras.${az.elegir(['dani', 'mafe', 'caro', 'juanes'])}_${az.entero(10, 99)}`, telefono: null, principal: true, en: domingo + 21 * HORA, nombreVisible: az.elegir(['Daniela Ospina', 'María Fernanda Díaz', 'Carolina Pinto']) });
  llega(null, ig, domingo + 21 * HORA + 48 * MIN, ['Hola! ¿Hacen domicilio a Taganga? Quiero una pecera pequeña con un betta para mi hija', '¿Cuánto vale más o menos?']);
  M.az.tok = tokOriginal;
}

/** Copia sin campos internos. @param {any} e */
function limpiar(e) {
  /** @type {Record<string, any>} */
  const r = {};
  for (const k of Object.keys(e)) if (k[0] !== '_' && e[k] !== undefined) r[k] = e[k];
  return r;
}

/** @param {any} M @param {any} az */
function revision(M, az) {
  const F = M.F;
  const A = M.AHORA;
  const nuevo = (/** @type {any} */ d, /** @type {number} */ en, /** @type {boolean} */ resuelto, /** @type {string} */ resolucion) => {
    const c = F.nueva('revision', { candidatos: [], resolucion: null, resueltoPor: null, resueltoEn: null, estado: 'abierto', ...d }, en);
    if (resuelto) { const fin = en + az.entero(2, 72) * HORA; c.estado = resolucion === 'descartar' ? 'descartado' : 'resuelto'; c.resolucion = resolucion; c.resueltoPor = M.u.coord.id; c.resueltoEn = iso(fin); F.tocar(c, fin); }
    return c;
  };
  const clientes = M.clientesOrden.filter((/** @type {any} */ R) => !R._muestra);
  // Identidad dudosa: una compra con nombre parecido a dos clientes.
  const compras = F.lista('compras').filter((/** @type {any} */ c) => c.clienteId && ms(c.fecha) > A - 25 * DIA);
  for (let i = 0; i < 3; i += 1) {
    const c = compras[az.entero(0, compras.length - 1)];
    const R = M.cli.get(c.clienteId);
    const otro = clientes[az.entero(0, clientes.length - 1)];
    nuevo({ tipo: 'identidad-dudosa', referencia: { coleccion: 'compras', id: c.id }, candidatos: [{ clienteId: R.e.id, puntaje: 0.82, evidencia: ['Nombre casi igual', 'Mismo barrio'] }, { clienteId: otro.e.id, puntaje: 0.61, evidencia: ['Mismo primer apellido'] }], impacto: 'La venta no inicia seguimientos hasta que se confirme el cliente.' }, c._conocida ?? ms(c.creadoEn), false, '');
  }
  // Nota crédito sin factura.
  nuevo({ tipo: 'nota-credito-sin-factura', referencia: { coleccion: 'sincronizaciones', id: 'pendiente' }, impacto: 'Llegó una nota crédito cuya factura no está en el sistema.' }, msDe('2026-12-04', '18:36'), false, '');
  nuevo({ tipo: 'nota-credito-sin-factura', referencia: { coleccion: 'sincronizaciones', id: 'pendiente' }, impacto: 'Nota crédito de una factura anterior al inicio de la historia.' }, msDe('2025-08-12', '13:36'), true, 'descartar');
  // Estructura cambiada (corte fallido de octubre de 2025).
  nuevo({ tipo: 'estructura-cambiada', referencia: { coleccion: 'sincronizaciones', id: 'pendiente' }, impacto: 'El informe de ventas cambió de columnas; las ventas se cargaron a mano.' }, msDe('2025-10-21', '18:41'), true, 'corregir');
  // Duplicados probables: fichas creadas a mano con el mismo teléfono que otra.
  const conTelefono = clientes.filter((/** @type {any} */ R) => R.contacto?.telefono && R.e.tipo === 'persona' && R.compras.length);
  for (let i = 0; i < 4; i += 1) {
    const R = conTelefono[(i * 211 + 97) % conTelefono.length];
    const en = A - az.entero(1, 9) * DIA;
    const D = M.cl.nuevo({ en, origen: 'manual', perfil: 'ocasional', conTelefono: false, conDireccion: false });
    D.e.nombre = R.e.nombre.split(' ').slice(0, 2).join(' ');
    D.e.cumpleanos = null;
    D._duplicado = true;
    M.cl.contacto(D, { canal: 'whatsapp', identificador: R.contacto.telefono, telefono: R.contacto.telefono, principal: true, en });
    nuevo({ tipo: 'duplicado', referencia: { coleccion: 'clientes', id: D.e.id }, candidatos: [{ clienteId: R.e.id, puntaje: 0.4, evidencia: ['Mismo teléfono', 'Nombre parecido'] }], impacto: 'Dos fichas podrían ser la misma persona.' }, en + MIN, i === 3, 'descartar');
  }
  // Cumpleaños sin vincular: filas del informe de cumpleaños con su nombre y su fecha. Dos con un
  // cliente de nombre parecido sin cumpleaños en la ficha; una sin ningún cliente que coincida.
  const sinCumple = clientes.filter((/** @type {any} */ R) => R.e.tipo === 'persona' && !R.e.cumpleanos && R.compras.length && R.e.nombre.split(' ').length >= 3);
  const MES_CORTO = ['ene.', 'feb.', 'mar.', 'abr.', 'may.', 'jun.', 'jul.', 'ago.', 'sep.', 'oct.', 'nov.', 'dic.'];
  for (let i = 0; i < 3; i += 1) {
    const R = sinCumple.length ? sinCumple[(i * 173 + 29) % sinCumple.length] : null;
    const conCandidato = i < 2 && !!R;
    const partes = conCandidato ? R.e.nombre.split(' ') : ['Yurany', 'Castañeda', 'Polo'];
    const nombreFila = conCandidato ? `${partes[0]} ${partes[2] ?? partes[1]}` : partes.join(' ');
    const dia = az.entero(1, 28);
    const mes = az.entero(1, 12);
    nuevo({
      tipo: 'cumpleanos-sin-vincular', referencia: { coleccion: 'sincronizaciones', id: 'pendiente' },
      fila: { nombre: nombreFila, dia, mes, documento: null },
      candidatos: conCandidato ? [{ clienteId: R.e.id, puntaje: 0.68, evidencia: ['Nombre parecido', 'Sin cumpleaños en la ficha'] }] : [],
      impacto: `${nombreFila} (${dia} ${MES_CORTO[mes - 1]}): ${conCandidato ? 'el nombre no coincide del todo con la ficha.' : 'ningún cliente se llama así.'} No recibirá felicitación hasta confirmarlo.`,
    }, A - az.entero(14, 60) * HORA, false, '');
  }
  // Ventas de mostrador pendientes de asociar: las más recientes sin cliente, con un posible comprador.
  const mostrador = F.lista('compras').filter((/** @type {any} */ c) => c.ventaMostrador && !c.clienteId && c.tipoDocumento === 'factura' && ms(c.fecha) > A - 6 * DIA && ms(c.fecha) <= A)
    .sort((/** @type {any} */ a, /** @type {any} */ b) => ms(b.fecha) - ms(a.fecha)).slice(0, 3);
  mostrador.forEach((/** @type {any} */ c, /** @type {number} */ i) => {
    const R = clientes[(i * 389 + 151) % clientes.length];
    nuevo({
      tipo: 'identidad-dudosa', referencia: { coleccion: 'compras', id: c.id },
      candidatos: [{ clienteId: R.e.id, puntaje: 0.57, evidencia: [i === 1 ? 'Mismo teléfono anotado en la factura' : 'Nombre anotado por el vendedor', 'Compra en la misma categoría'] }],
      impacto: 'Venta de mostrador con datos anotados a mano: si es de un cliente, asóciala para que cuente en su ficha.',
    }, ms(c.fecha) + 20 * MIN, false, '');
  });
  // Direcciones por verificar fuera de zona.
  const fuera = M.clientesOrden.filter((/** @type {any} */ R) => R.e.zonaId && M.zonas.find((/** @type {any} */ z) => z.id === R.e.zonaId)?.estado !== 'cubierta').slice(0, 4);
  fuera.forEach((/** @type {any} */ R, /** @type {number} */ i) => nuevo({ tipo: 'direccion-por-verificar', referencia: { coleccion: 'clientes', id: R.e.id }, impacto: `${R.e.barrio}: confirmar si el técnico llega.` }, A - az.entero(1, 12) * DIA, i === 3, 'corregir'));
}

/** @param {any} M @param {any} az @param {Map<any, any>} seg */
function oportunidades(M, az, seg) {
  const F = M.F;
  const A = M.AHORA;
  const ahora = M.ahoraIso;
  for (const [R, s] of seg) {
    if (R.e.baja === 'todo') continue;
    for (const o of oportunidadesDe(R.e, s.atr, ahora, M.ajustes)) {
      if (o.tipo === 'reposicion' && o.fecha && o.fecha < diaDe(A - 40 * DIA)) continue;
      const u = az.siguiente();
      // Una tienda al día ya contactó a la mayoría de las recompras atrasadas y de las reactivaciones;
      // quedan por atender sobre todo las de esta semana.
      const atrasada = o.tipo === 'reactivacion' || (!!o.fecha && o.fecha < diaDe(A - 7 * DIA));
      const estado = atrasada
        ? (u < 0.25 ? 'nueva' : u < 0.75 ? 'contactada' : u < 0.85 ? 'pospuesta' : 'descartada')
        : (u < 0.78 ? 'nueva' : u < 0.88 ? 'contactada' : u < 0.94 ? 'pospuesta' : u < 0.97 ? 'convertida' : 'descartada');
      F.nueva('oportunidades', {
        clienteId: R.e.id, tipo: o.tipo, categoriaId: o.categoriaId ?? null, productoId: null, motivo: o.motivo, valorEstimado: o.valorEstimado ?? null,
        estado, asignadaA: estado === 'nueva' ? null : M.u.atencionM.id, posponerHasta: estado === 'pospuesta' ? diaDe(A + az.entero(3, 15) * DIA) : null,
      }, A - az.entero(1, 72) * HORA);
    }
  }
  for (const b of F.lista('beneficios')) {
    if (b.estado !== 'disponible' || ms(b.validoHasta) > A + 35 * DIA) continue;
    const dias = Math.ceil((ms(b.validoHasta) - A) / DIA);
    F.nueva('oportunidades', { clienteId: b.clienteId, tipo: 'incluido-sin-usar', categoriaId: null, productoId: null, motivo: `El mantenimiento incluido vence en ${dias} días y no se ha agendado.`, valorEstimado: null, estado: 'nueva', asignadaA: null, posponerHasta: null }, A - az.entero(1, 30) * HORA);
  }
  for (const r of F.lista('reportes')) {
    if (!r.productosSugeridos?.length || !r.salidaEn || ms(r.salidaEn) < A - 30 * DIA) continue;
    const cita = r._rt?.cita;
    if (!cita) continue;
    const p = r.productosSugeridos[0];
    F.nueva('oportunidades', { clienteId: cita.clienteId, tipo: 'producto-sugerido', categoriaId: M.prod.get(p.productoId).categoriaId, productoId: p.productoId, motivo: `El técnico sugirió ${M.prod.get(p.productoId).nombre.toLowerCase()}: ${p.motivo.toLowerCase()}`, valorEstimado: M.prod.get(p.productoId).precio, estado: 'nueva', asignadaA: null, posponerHasta: null }, ms(r.salidaEn) + HORA);
  }
}

/** @param {any} M @param {any} az */
function espera(M, az) {
  const F = M.F;
  const A = M.AHORA;
  const conAcuario = M.clientesOrden.filter((/** @type {any} */ R) => R.acuarios.some((/** @type {any} */ a) => a.tipo === 'acuario') && R.contacto && R.e.zonaId);
  const estados = ['esperando', 'esperando', 'esperando', 'esperando', 'ofrecida', 'asignada', 'asignada', 'retirada'];
  estados.forEach((estado, i) => {
    const R = conAcuario[(i * 37 + 11) % conAcuario.length];
    const a = R.acuarios.find((/** @type {any} */ x) => x.tipo === 'acuario');
    const en = estado === 'esperando' || estado === 'ofrecida' ? A - az.entero(6, 200) * HORA : A - az.entero(15, 90) * DIA;
    F.nueva('espera', {
      clienteId: R.e.id, tipoServicioId: M.tipoServ.mantenimiento.id, acuarioIds: [a.id],
      preferencia: { dias: az.bernoulli(0.5) ? [6] : [1, 2, 3, 4, 5], franja: az.elegir(['manana', 'tarde', null]), zonaId: az.bernoulli(0.5) ? R.e.zonaId : null },
      estado, ofertaHasta: estado === 'ofrecida' ? iso(A + 90 * MIN) : null,
    }, en);
  });
}

/** Sincronizaciones de cada corte. @param {any} M @param {any} az */
function sincronizaciones(M, az) {
  const F = M.F;
  const A = M.AHORA;
  const { porCorte, cortesFallidos } = M.ventas;
  const lista = [];
  const advertencia = msDe('2026-12-05', '18:30');
  /** @param {number} c @param {string|null} corte @param {boolean} manual */
  const crear = (c, corte, manual) => {
    const compras = porCorte.get(c) ?? [];
    const fecha = diaDe(c).replace(/-/g, '');
    const hhmm = corte ? corte.replace(':', '') : '';
    const archivos = manual
      ? [{ nombre: `carga-manual-${fecha}.xlsx`, filas: compras.length, estado: 'leido' }]
      : [{ nombre: `ventas-${fecha}-${hhmm}.csv`, filas: compras.length, estado: 'leido' }, { nombre: `terceros-${fecha}-${hhmm}.csv`, filas: Math.max(0, compras.length - az.entero(0, 3)), estado: 'leido' }];
    if (corte === '18:30') archivos.push({ nombre: `cumpleanos-${fecha}.csv`, filas: az.entero(1, 9), estado: 'leido' });
    let rechazados = /** @type {{fila:number, causa:string}[]} */ ([]);
    let repetidos = 0;
    let estado = 'completa';
    if (c === advertencia) {
      rechazados = [{ fila: 7, causa: 'El documento del tercero viene vacío.' }, { fila: 12, causa: 'Código de producto desconocido: AL0099.' }];
      estado = 'con-advertencias';
    } else if (!manual && compras.length > 3 && az.bernoulli(0.03)) {
      repetidos = 1;
      rechazados = [{ fila: az.entero(2, compras.length), causa: 'La factura ya se había leído en el corte anterior.' }];
      estado = 'con-advertencias';
    }
    const inicio = manual ? c - az.entero(5, 15) * MIN : c + M.ajustes['ventas.retrasoLecturaMin'] * MIN;
    const fin = inicio + az.entero(40, 230) * SEG;
    const s = F.nueva('sincronizaciones', {
      conectorId: 'ventas', corte, inicio: iso(inicio), fin: iso(fin), estado, archivos,
      leidos: compras.length + rechazados.length + repetidos, creados: compras.length, actualizados: az.entero(0, Math.min(3, compras.length)), repetidos, rechazados, manual,
    }, inicio);
    F.tocar(s, fin);
    for (const cp of compras) cp.sincronizacionId = s.id;
    lista.push(s);
    return s;
  };
  for (let d = medianoche(M.INICIO + HORA); d <= A; d += DIA) {
    const horas = M.noHabil(d + 12 * HORA) ? ['13:30'] : ['13:30', '18:30'];
    for (const h of horas) {
      const c = msDe(diaDe(d + HORA), h);
      if (c > A) continue;
      const fallo = cortesFallidos.get(c);
      if (fallo) {
        const inicio = c + 5 * MIN;
        const s = F.nueva('sincronizaciones', {
          conectorId: 'ventas', corte: h, inicio: iso(inicio), fin: iso(inicio + (fallo.tipo === 'faltante' ? M.ajustes['ventas.reintento'].duranteMin : 2) * MIN), estado: 'fallida',
          archivos: [{ nombre: `ventas-${diaDe(c).replace(/-/g, '')}-${h.replace(':', '')}.csv`, filas: 0, estado: fallo.tipo === 'faltante' ? 'faltante' : 'invalido' }],
          leidos: 0, creados: 0, actualizados: 0, repetidos: 0,
          rechazados: fallo.tipo === 'faltante' ? [] : [{ fila: 1, causa: 'El archivo cambió de columnas: falta «Documento del tercero».' }], manual: false,
        }, inicio);
        lista.push(s);
        crear(fallo.manual, null, true);
        continue;
      }
      crear(c, h, false);
    }
  }
  // Casos de revisión que apuntan a sincronizaciones.
  for (const r of F.lista('revision')) {
    if (r.referencia.id !== 'pendiente') continue;
    const t = ms(r.creadoEn);
    const s = lista.filter((x) => ms(x.inicio) <= t).at(-1) ?? lista[0];
    r.referencia = { coleccion: 'sincronizaciones', id: s.id };
  }
  return lista;
}

/** Disponibilidad de los técnicos y bloqueos. @param {any} M */
function disponibilidad(M) {
  const F = M.F;
  const jornada = M.ajustes['agenda.jornada'];
  const dias = ['dom', 'lun', 'mar', 'mie', 'jue', 'vie', 'sab'];
  const desde = M.AHORA - 120 * DIA;
  for (const tec of [M.u.tecA.id, M.u.tecB.id]) {
    const limite = M.srv.limiteCarga[tec];
    for (let d = medianoche(desde); diaDe(d + HORA) <= limite; d += DIA) {
      const dia = diaDe(d + HORA);
      if (M.festSet.has(dia)) continue;
      const tramos = jornada[dias[diaSemanaNum(d + HORA)]] || [];
      const carga = Math.min(d - 9 * DIA + 15 * HORA, M.AHORA - 3 * DIA);
      for (const [a, b] of tramos) F.nueva('disponibilidad', { tecnicoId: tec, inicio: iso(msDe(dia, a)), fin: iso(msDe(dia, b)), tipo: 'disponible', motivo: null }, Math.max(desde - 7 * DIA, carga));
      for (const x of M.srv.bloqueos.get(`${tec}|${dia}`) ?? []) {
        const ini = Math.max(x.ini, 8 * 60);
        const fin = Math.min(x.fin, 18 * 60);
        F.nueva('disponibilidad', { tecnicoId: tec, inicio: iso(d + ini * MIN), fin: iso(d + fin * MIN), tipo: 'bloqueo', motivo: x.motivo }, Math.max(desde - 7 * DIA, Math.min(d - 12 * DIA, M.AHORA - DIA)));
      }
    }
  }
}

/**
 * Solicitudes «Por agendar» y «En espera» al día: las de más de 21 días se cerraron con su motivo
 * (no respondió, ya no le interesa o lo atendimos de otra forma) y la cola abierta queda en un volumen
 * verosímil para la tienda (entre 8 y 11 por agendar), con solicitudes recientes de clientes con acuario.
 * @param {any} M @param {any} az
 */
function solicitudesAlDia(M, az) {
  const F = M.F;
  const A = M.AHORA;
  const ABIERTAS = ['nueva', 'por-agendar', 'en-espera'];
  const MOTIVOS = [['No responde', 0.45], ['Ya no le interesa', 0.3], ['Lo atendimos de otra forma', 0.25]];
  const motivo = () => { let u = az.siguiente(); for (const [m, p] of MOTIVOS) { if ((u -= p) <= 0) return m; } return MOTIVOS[0][0]; };
  for (const s of F.lista('solicitudes')) {
    if (!ABIERTAS.includes(s.etapa) || ms(s.creadoEn) >= A - 21 * DIA) continue;
    s.etapa = 'cerrada';
    s.motivoCierre = motivo();
    F.tocar(s, Math.min(A - DIA, ms(s.creadoEn) + az.entero(5, 18) * DIA));
  }
  const conCita = new Set(F.lista('citas').filter((/** @type {any} */ c) => ms(c.inicio) > A && c.estado !== 'cancelada').map((/** @type {any} */ c) => c.clienteId));
  // Si el cliente ya tiene otra visita agendada, la solicitud vieja quedó atendida por esa.
  for (const s of F.lista('solicitudes')) {
    if (!ABIERTAS.includes(s.etapa) || !conCita.has(s.clienteId)) continue;
    s.etapa = 'cerrada';
    s.motivoCierre = 'Lo atendimos de otra forma';
    F.tocar(s, Math.min(A - HORA, ms(s.creadoEn) + az.entero(1, 6) * DIA));
  }
  const abiertas = F.lista('solicitudes').filter((/** @type {any} */ s) => ABIERTAS.includes(s.etapa));
  const conSolicitud = new Set(abiertas.map((/** @type {any} */ s) => s.clienteId));
  const cubiertas = new Set(M.zonas.filter((/** @type {any} */ z) => z.estado === 'cubierta').map((/** @type {any} */ z) => z.id));
  const cands = M.clientesOrden.filter((/** @type {any} */ R) => !R._muestra && R.contacto && R.e.baja !== 'todo' && !R.plan && cubiertas.has(R.e.zonaId)
    && !conSolicitud.has(R.e.id) && !conCita.has(R.e.id) && R.acuarios.some((/** @type {any} */ a) => a.tipo === 'acuario'));
  const faltan = Math.max(0, az.entero(8, 11) - abiertas.filter((/** @type {any} */ s) => s.etapa !== 'en-espera').length);
  for (let i = 0; i < faltan && cands.length; i += 1) {
    const R = cands.splice(az.entero(0, cands.length - 1), 1)[0];
    const acuario = R.acuarios.find((/** @type {any} */ a) => a.tipo === 'acuario');
    const en = M.msj.atencion(A - az.entero(1, 20) * DIA - az.entero(0, 9) * HORA);
    const origen = az.elegir(['cliente', 'cliente', 'equipo', 'seguimiento']);
    F.nueva('solicitudes', {
      clienteId: R.e.id, acuarioIds: [acuario.id], tipoServicioId: M.tipoServ[acuario.litros >= 60 && az.bernoulli(0.12) ? 'asesoria' : 'mantenimiento'].id,
      etapa: en > A - DIA && origen === 'cliente' ? 'nueva' : 'por-agendar', motivoCierre: null, origen, invitadaEn: origen === 'seguimiento' ? iso(en - 3 * DIA) : null, citaId: null,
    }, Math.min(en, A - HORA));
  }
}

/** Tokens de ejemplo que usan las rutas de muestra. @param {any} M */
function enlacesDeEjemplo(M) {
  const F = M.F;
  const A = M.AHORA;
  const R = M.cliente0001;
  // Reserva vigente para el acuario del cliente de muestra.
  M.srv.enlace('reserva', R, R.acuarios[1].id, A - 26 * HORA, A + 13 * DIA, 'k7m2q9xw4t8p');
  // Reporte: el último reporte entregado del cliente de muestra lleva el token conocido.
  const citas = new Set(F.lista('citas').filter((/** @type {any} */ c) => c.clienteId === R.e.id).map((/** @type {any} */ c) => c.id));
  const rep = F.lista('reportes').filter((/** @type {any} */ r) => citas.has(r.citaId) && r.tokenPublico).at(-1);
  if (rep) {
    const viejo = rep.tokenPublico;
    rep.tokenPublico = 'r3n8v2hd6k4m';
    const enl = F.lista('enlaces').find((/** @type {any} */ e) => e.token === viejo);
    if (enl) enl.token = 'r3n8v2hd6k4m';
    for (const m of F.lista('mensajes')) {
      if (m.origenId !== rep.id || !m.variables?.enlace) continue;
      m.variables.enlace = m.variables.enlace.replace(viejo, 'r3n8v2hd6k4m');
      if (m.botones) for (const b of m.botones) if (b.valor) b.valor = b.valor.replace(viejo, 'r3n8v2hd6k4m');
    }
  } else {
    M.srv.enlace('reporte', R, null, A - 3 * DIA, null, 'r3n8v2hd6k4m');
  }
  M.srv.enlace('preferencias', R, null, A - 9 * DIA, null, 'p5w9c2jt7h3q');
  // Bono: el enlace del bono de cumpleaños vigente más reciente lleva el token conocido.
  const BONO = 'b4n7q2xk9m3d';
  const vigentes = F.lista('bonos').filter((/** @type {any} */ b) => b.motivo === 'cumpleanos' && b.estado === 'vigente' && ms(b.validoHasta) > A);
  const bono = vigentes.at(-1);
  const enlBono = bono ? F.lista('enlaces').find((/** @type {any} */ e) => e.tipo === 'bono' && e.referenciaId === bono.id) : null;
  if (enlBono) {
    const viejo = enlBono.token;
    enlBono.token = BONO;
    for (const m of F.lista('mensajes')) {
      if (m.origen !== 'seguimiento' || !m.variables?.enlace?.includes(viejo)) continue;
      m.variables.enlace = m.variables.enlace.replace(viejo, BONO);
      if (m.botones) for (const b of m.botones) if (b.valor) b.valor = b.valor.replace(viejo, BONO);
    }
  } else if (bono) {
    const dueno = M.clientes?.find?.((/** @type {any} */ x) => x.e.id === bono.clienteId) ?? { e: { id: bono.clienteId } };
    M.srv.enlace('bono', dueno, bono.id, ms(bono.emitidoEn), ms(bono.validoHasta) + 30 * DIA, BONO);
  }
}

/** Notas, relevos, notificaciones, expediente histórico y auditoría. @param {any} M @param {any} az @param {any[]} sinc */
function equipo(M, az, sinc) {
  const F = M.F;
  const A = M.AHORA;
  const u = M.u;
  const autores = [u.atencionM.id, u.atencionT.id, u.coord.id, u.admin.id];
  // Notas de clientes.
  const R0 = M.cliente0001;
  F.nueva('notas', { clienteId: R0.e.id, autorId: u.coord.id, texto: 'Prefiere visitas en la mañana. El acuario grande viene subiendo nitritos: @andres.mejia revisa la filtración en la próxima visita.', menciones: [u.tecA.id], }, A - 11 * DIA);
  F.nueva('notas', { clienteId: R0.e.id, autorId: u.atencionM.id, texto: NOTAS[1], menciones: [] }, A - 75 * DIA);
  const conCompras = M.clientesOrden.filter((/** @type {any} */ R) => R.compras.length > 1);
  for (let i = 0; i < 140; i += 1) {
    const R = conCompras[az.entero(0, conCompras.length - 1)];
    const en = Math.max(ms(R.e.creadoEn), ms(R.compras[0].fecha)) + az.entero(0, 200) * DIA;
    F.nueva('notas', { clienteId: R.e.id, autorId: az.elegir(autores), texto: az.elegir(NOTAS), menciones: [] }, Math.min(en, A - az.entero(1, 30) * HORA));
  }
  // Relevos de los últimos días hábiles.
  for (let d = medianoche(A) - 12 * DIA; d < medianoche(A); d += DIA) {
    if (M.noHabil(d + 12 * HORA)) continue;
    for (const turno of /** @type {const} */ (['manana', 'tarde'])) {
      const puntos = az.barajar(PUNTOS_RELEVO).slice(0, az.entero(2, 4)).map(([texto, estado]) => ({ texto, estado, referencia: null }));
      F.nueva('relevos', { autorId: turno === 'manana' ? u.atencionM.id : u.atencionT.id, turno, puntos }, d + (turno === 'manana' ? 13 * 60 + 20 : 18 * 60 + 50) * MIN);
    }
  }
  // Notificaciones recientes.
  const recientes = F.lista('mensajes').filter((/** @type {any} */ m) => m.direccion === 'entrante' && ms(m.creadoEn) > A - 3 * DIA);
  for (const m of recientes.slice(-18)) {
    const usuario = M.msj.agente(ms(m.creadoEn));
    const t = ms(m.creadoEn) + 5 * SEG;
    F.nueva('notificaciones', { usuarioId: usuario, rol: 'atencion', tipo: 'respuesta', texto: `${m.clienteId ? M.cli.get(m.clienteId).e.nombre : 'Un contacto nuevo'} escribió: «${m.cuerpo.slice(0, 60)}»`, enlace: `/conversaciones/${m.conversacionId}`, leidaEn: t < A - 6 * HORA ? iso(t + az.entero(2, 60) * MIN) : null, copiaChatInterno: 'no', clave: `respuesta:${m.id}` }, t);
  }
  for (const t of F.lista('tareas').filter((/** @type {any} */ x) => x.estado === 'abierta' && x.asignadaA && ms(x.creadoEn) > A - 3 * DIA).slice(-10)) {
    F.nueva('notificaciones', { usuarioId: t.asignadaA, rol: null, tipo: 'asignacion', texto: `Te asignaron: ${t.titulo}`, enlace: '/hoy', leidaEn: null, copiaChatInterno: 'no', clave: `asignacion:${t.id}` }, ms(t.creadoEn) + SEG);
  }
  const adv = sinc.find((s) => s.estado === 'con-advertencias' && s.inicio.startsWith('2026-12-05'));
  if (adv) F.nueva('notificaciones', { usuarioId: null, rol: 'administracion', tipo: 'alerta-conexion', texto: 'La sincronización de ventas de las 6:30 p. m. llegó con dos filas rechazadas.', enlace: '/conexiones/ventas', leidaEn: null, copiaChatInterno: 'enviada', clave: `sincronizacion:${adv.id}` }, ms(adv.fin));
  const fallidos = F.lista('mensajes').filter((/** @type {any} */ m) => m.estado === 'fallido-definitivo' && ms(m.creadoEn) > A - 6 * DIA).slice(-5);
  for (const m of fallidos) F.nueva('notificaciones', { usuarioId: null, rol: 'atencion', tipo: 'error-envio', texto: `No se pudo entregar un mensaje a ${M.cli.get(m.clienteId)?.e.nombre ?? 'un contacto'}: el número no tiene WhatsApp o superó su límite de publicidad.`, enlace: `/conversaciones/${m.conversacionId}`, leidaEn: null, copiaChatInterno: 'no', clave: `error:${m.id}` }, ms(m.enviadoEn ?? m.creadoEn) + MIN);
  for (const c of F.lista('citas').filter((/** @type {any} */ c) => c.inicio.startsWith(M.hoy) && c.estado !== 'cancelada')) {
    F.nueva('notificaciones', { usuarioId: c.tecnicoId, rol: 'tecnico', tipo: 'recordatorio', texto: `Hoy a las ${c.inicio.slice(11, 16)}: visita en ${c.direccion}.`, enlace: `/tecnico/visita/${c.id}`, leidaEn: null, copiaChatInterno: c.tecnicoId === u.tecA.id ? 'enviada' : 'no', clave: `recordatorio:${c.id}:tecnico` }, Math.min(A - 5 * MIN, ms(c.inicio) - 2 * HORA));
  }
  F.nueva('notificaciones', { usuarioId: null, rol: 'administracion', tipo: 'sistema', texto: 'El resumen de la semana pasada está listo en Resultados.', enlace: '/resultados', leidaEn: iso(A - 26 * HORA), copiaChatInterno: 'no', clave: 'resumen:2026-11-30' }, msDe('2026-11-30', '07:00'));
  // Expediente del tablero anterior.
  const historicos = M.clientesOrden.filter((/** @type {any} */ R) => R.e.origen === 'historico');
  for (let i = 0; i < 140; i += 1) {
    const l = LISTAS_HISTORICO[i % LISTAS_HISTORICO.length];
    const R = az.bernoulli(0.9) ? historicos[az.entero(0, historicos.length - 1)] : null;
    const nombre = R ? R.pila : 'cliente sin ficha';
    const fecha = diaDe(msDe('2024-06-01') + az.entero(0, 390) * DIA);
    F.nueva('historico', { clienteId: R?.e.id ?? null, lista: l.lista, etapa: az.elegir(l.etapas), titulo: l.titulo.replace('{nombre}', nombre), resumen: l.resumen, fechaOriginal: fecha, estadoOriginal: az.elegirPonderado(['terminada', 'archivada', 'activa', 'plantilla'], [55, 30, 12, 3]), reanudado: false }, M.INICIO);
  }
  // Auditoría de acciones del equipo.
  const ofertas = F.lista('ofertas');
  for (const o of ofertas) if (o.aprobadaPor) F.nueva('auditoria', { instante: iso(ms(o.creadoEn) + DIA), actorId: o.aprobadaPor, rol: 'administracion', accion: 'oferta.aprobar', entidad: 'ofertas', entidadId: o.id, antes: { estado: 'por-aprobar' }, despues: { estado: 'programada' }, motivo: null }, ms(o.creadoEn) + DIA);
  for (const r of F.lista('revision')) if (r.resueltoEn) F.nueva('auditoria', { instante: r.resueltoEn, actorId: r.resueltoPor, rol: 'coordinacion', accion: 'revision.resolver', entidad: 'revision', entidadId: r.id, antes: { estado: 'abierto' }, despues: { estado: r.estado, resolucion: r.resolucion }, motivo: null }, ms(r.resueltoEn));
  F.nueva('auditoria', { instante: iso(msDe('2026-02-03', '09:12')), actorId: u.admin.id, rol: 'administracion', accion: 'ajuste.cambiar', entidad: 'ajustes', entidadId: 'servicios.enlaceVigenciaDias', antes: { valor: 10 }, despues: { valor: 14 }, motivo: 'Los clientes pedían más días para reservar.' }, msDe('2026-02-03', '09:12'));
  F.nueva('auditoria', { instante: iso(msDe('2026-05-20', '16:40')), actorId: u.admin.id, rol: 'administracion', accion: 'plantilla.pausar', entidad: 'plantillas', entidadId: M.plantillas.get('reactivacion').id, antes: { estadoAprobacion: 'aprobada' }, despues: { estadoAprobacion: 'pausada' }, motivo: 'Calidad media en WhatsApp: se revisa el texto.' }, msDe('2026-05-20', '16:40'));
}

/** Documentos de conexión, métricas y registro técnico de los últimos días. @param {any} M @param {any} az @param {any[]} sinc */
function conexiones(M, az, sinc) {
  const F = M.F;
  const A = M.AHORA;
  const desde30 = A - 30 * DIA;
  const salientes = F.lista('mensajes').filter((/** @type {any} */ m) => m.direccion === 'saliente');
  const ult30 = salientes.filter((/** @type {any} */ m) => m.enviadoEn && ms(m.enviadoEn) >= desde30);
  const ultimaVenta = sinc.filter((s) => s.estado !== 'fallida').at(-1);
  const base = { creadoEn: iso(M.INICIO), actualizadoEn: iso(A - 5 * MIN), version: 1 };
  for (const id of IDS_CONECTOR) {
    const def = /** @type {any} */ (CONECTORES)[id];
    /** @type {any} */
    const doc = {
      id, nombre: def.nombre, descripcion: def.descripcion, categoria: def.categoria, estado: def.estadoInicial, config: {},
      credencial: def.estadoInicial === 'configurando' ? null : { mascara: '•••• •••• 4821', cuenta: 'Cuenta de la tienda', caducaEn: null },
      capacidades: [...def.capacidades], perfilFallos: structuredClone(def.perfilFallos),
      metricas: { enviados: 0, entregados: 0, fallidos: 0, enCola: 0, latenciaMediaMs: 0 }, ultimaSincronizacion: null, proximaSincronizacion: null, falloDemo: null, ...base,
    };
    if (id === 'atia') {
      doc.metricas = {
        enviados: ult30.length, entregados: ult30.filter((/** @type {any} */ m) => m.entregadoEn).length, fallidos: ult30.filter((/** @type {any} */ m) => String(m.estado).startsWith('fallido')).length,
        enCola: salientes.filter((/** @type {any} */ m) => m.estado === 'programado' || m.estado === 'retenido').length, latenciaMediaMs: 610,
      };
      doc.ultimaSincronizacion = ult30.at(-1)?.enviadoEn ?? null;
    } else if (id === 'ventas') {
      const s30 = sinc.filter((s) => ms(s.inicio) >= desde30 && !s.manual);
      doc.metricas = { enviados: s30.length, entregados: s30.filter((s) => s.estado !== 'fallida').length, fallidos: s30.filter((s) => s.estado === 'fallida').length, enCola: 0, latenciaMediaMs: 2140 };
      doc.ultimaSincronizacion = ultimaVenta?.fin ?? null;
      doc.proximaSincronizacion = iso(msDe(M.hoy, '13:30'));
    } else if (id === 'archivos') {
      const fotos = F.lista('archivos').filter((/** @type {any} */ a) => ms(a.creadoEn) >= desde30);
      doc.metricas = { enviados: fotos.length, entregados: fotos.length, fallidos: 1, enCola: 0, latenciaMediaMs: 2870 };
      doc.ultimaSincronizacion = fotos.at(-1)?.creadoEn ?? null;
    } else if (id === 'chat-interno') {
      const copias = F.lista('notificaciones').filter((/** @type {any} */ n) => n.copiaChatInterno === 'enviada');
      doc.metricas = { enviados: copias.length + 46, entregados: copias.length + 45, fallidos: 1, enCola: 0, latenciaMediaMs: 380 };
    }
    F.lista('conectores').push(doc);
  }
  // Registro técnico de los últimos siete días.
  const desde7 = A - 7 * DIA;
  const log = (/** @type {any} */ d, /** @type {number} */ t) => { F.nueva('registroConectores', { ...d, instante: iso(t) }, t); };
  for (const m of F.lista('mensajes')) {
    const t = m.direccion === 'entrante' ? ms(m.creadoEn) : m.enviadoEn ? ms(m.enviadoEn) : 0;
    if (t < desde7 || t > A) continue;
    if (m.direccion === 'saliente') {
      const fallo = String(m.estado).startsWith('fallido');
      log({ conectorId: 'atia', direccion: 'saliente', operacion: m.plantillaId ? 'enviarPlantilla' : 'enviarTexto', estadoHttp: fallo ? 400 : 200, latenciaMs: az.entero(300, 900), correlacion: m.claveEvento, intento: m.intentos || 1, carga: { contactoId: m.contactoId, plantillaId: m.plantillaId ?? null }, referencia: { coleccion: 'mensajes', id: m.id } }, t);
      if (m.entregadoEn) log({ conectorId: 'atia', direccion: 'entrante', operacion: 'estado_mensaje', estadoHttp: 200, latenciaMs: az.entero(20, 80), correlacion: m.referenciaExterna ?? m.claveEvento, intento: 1, carga: { referencia: m.referenciaExterna, estado: m.leidoEn ? 'read' : 'delivered' }, referencia: { coleccion: 'mensajes', id: m.id } }, ms(m.leidoEn ?? m.entregadoEn));
    } else if (m.direccion === 'entrante') {
      log({ conectorId: 'atia', direccion: 'entrante', operacion: m.tipo === 'respuesta-boton' ? 'respuesta_boton' : 'mensaje_entrante', estadoHttp: 200, latenciaMs: az.entero(20, 90), correlacion: m.referenciaExterna ?? m.claveEvento, intento: 1, carga: { canal: m.canal, texto: m.cuerpo.slice(0, 80) }, referencia: { coleccion: 'mensajes', id: m.id } }, t);
    }
  }
  for (const s of sinc) {
    const t = ms(s.inicio);
    if (t < desde7) continue;
    log({ conectorId: 'ventas', direccion: 'saliente', operacion: 'listarNovedades', estadoHttp: 200, latenciaMs: az.entero(900, 2400), correlacion: `corte:${s.id}`, intento: 1, carga: { desde: s.inicio }, referencia: { coleccion: 'sincronizaciones', id: s.id } }, t);
    for (const a of s.archivos) log({ conectorId: 'ventas', direccion: 'saliente', operacion: 'descargar', estadoHttp: a.estado === 'leido' ? 200 : 404, latenciaMs: az.entero(1000, 3000), correlacion: `corte:${s.id}`, intento: 1, carga: { archivo: a.nombre }, referencia: { coleccion: 'sincronizaciones', id: s.id } }, t + 20 * SEG);
  }
  for (const a of F.lista('archivos')) {
    const t = ms(a.creadoEn);
    if (t < desde7) continue;
    log({ conectorId: 'archivos', direccion: 'saliente', operacion: 'subir', estadoHttp: 200, latenciaMs: az.entero(1000, 5000), correlacion: `archivo:${a.id}`, intento: 1, carga: { nombre: a.nombre, tipo: a.tipo }, referencia: { coleccion: 'archivos', id: a.id } }, t);
  }
}

/** Tareas programadas pendientes después de «ahora». @param {any} M */
function programadas(M) {
  const F = M.F;
  const A = M.AHORA;
  const en = A - 10 * MIN;
  const prog = (/** @type {string} */ tipo, /** @type {number} */ t, /** @type {string} */ clave, /** @type {any} */ datos) => {
    if (t <= A) return;
    F.nueva('tareasProgramadas', { tipo, ejecutarEn: iso(t), clave, datos, estado: 'pendiente', intentos: 0, ultimoError: null }, en);
  };
  // Pasos de seguimiento.
  for (const ins of F.lista('inscripciones')) {
    if (ins.estado !== 'activa' || !ins.proximoPasoEn) continue;
    const rt = M.insRt.get(ins.id);
    const paso = rt?.seg.pasos[ins.pasoActual];
    prog('seguimientos.paso', ms(ins.proximoPasoEn), `paso:${ins.id}:${paso?.id ?? ins.pasoActual}`, { inscripcionId: ins.id, pasoId: paso?.id ?? null });
  }
  // Recordatorios de citas futuras.
  for (const c of F.lista('citas')) {
    if (!['reservada', 'confirmada', 'en-camino'].includes(c.estado)) continue;
    for (const r of recordatoriosCita(c, M.ajustes)) prog('servicios.recordatorio', ms(r.instante), `recordatorio:${c.id}:${r.tipo === 'cliente-dia' ? 'dia' : 'tecnico'}`, { citaId: c.id, tipo: r.tipo });
  }
  // Cortes de ventas y lectura de cumpleaños de los próximos siete días.
  for (let d = medianoche(A); d < medianoche(A) + 7 * DIA; d += DIA) {
    const dia = diaDe(d + HORA);
    const horas = M.noHabil(d + 12 * HORA) ? ['13:30'] : ['13:30', '18:30'];
    for (const h of horas) prog('ventas.corte', msDe(dia, h), `corte:${dia}:${h}`, { corte: h });
    prog('cumpleanos.lectura', msDe(dia, M.ajustes['cumpleanos.horaLectura']), `cumpleanos:${dia}`, { fecha: dia });
  }
  // Ofertas programadas.
  for (const o of F.lista('ofertas')) if (o.estado === 'programada' && o.programadaPara) prog('ofertas.envio', ms(o.programadaPara), `oferta:${o.id}`, { ofertaId: o.id });
  // Cierre semanal de encargos de alimento vivo.
  const cierre = M.ajustes['servicios.encargosCierre'];
  const lunes = medianoche(A) - ((diaSemanaNum(A) + 6) % 7) * DIA;
  const viernes = lunes + 4 * DIA;
  prog('servicios.encargosCierre', msDe(diaDe(viernes + HORA), cierre.hora), `encargos:${diaDe(lunes + HORA)}`, { semana: diaDe(lunes + HORA) });
  // Propuestas de planes.
  for (const p of F.lista('planes')) {
    if (p.estado !== 'activo' || !p.proximaVisita) continue;
    prog('servicios.planPropuesta', msDe(p.proximaVisita, '10:00') - M.ajustes['servicios.planes'].proponerAntesDias * DIA, `plan:${p.id}:${p.proximaVisita}`, { planId: p.id });
  }
  // Plazo de reportes sin subir.
  for (const r of F.lista('reportes')) {
    if (r.estado !== 'borrador' && r.estado !== 'pendiente-subida') continue;
    prog('reportes.plazo', ms(r.salidaEn) + M.ajustes['reportes.plazoHoras'] * HORA, `plazo:${r.id}`, { reporteId: r.id });
  }
  // Resumen semanal.
  prog('resultados.resumenSemanal', lunes + 7 * DIA + 7 * HORA, `resumen:${diaDe(lunes + 7 * DIA + HORA)}`, {});
  // Mensajes programados.
  for (const m of F.lista('mensajes')) if (m.estado === 'programado' && m.programadoPara) prog('mensajeria.envio', ms(m.programadoPara), `envio:${m.id}`, { mensajeId: m.id });
}
