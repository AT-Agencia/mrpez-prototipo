// @ts-check
/**
 * Manejadores de Conexiones (PV-17).
 *
 * Planificador
 * - `ventas.corte` (13:30 y 18:30; solo el primero en domingos y festivos): programa la lectura tras
 *   `ventas.retrasoLecturaMin`, la verificación de corte faltante tras `ventas.alertaCorteFaltanteMin`
 *   y mantiene programados los cortes y lecturas de cumpleaños de los siete días siguientes.
 * - `ventas.lectura`: lee los informes del corte por el conector `ventas` (cola y reintentos de la base).
 * - `ventas.verificarCorte`: si el corte no se leyó, avisa a Administración.
 * - `cumpleanos.lectura`: lee el listado de cumpleaños del día.
 *
 * Bus
 * - `notificacion.creada`: copia el aviso al chat interno según las reglas de la conexión.
 * - `cita.reservada`, `cita.reprogramada`, `cita.cancelada`: publica o anula la cita en el calendario.
 * - `conector.estado-cambiado`: si la carpeta de WorkDrive vuelve, se leen los cortes que esperaban.
 */
import { leerVentas, leerCumpleanos, nombreCorte, proximaLectura } from '../conectores/ventas.js';
import { destinosDe, reglasDe, tarjetaDe } from '../conectores/chat-interno.js';
import { clavePublicacion } from '../conectores/calendario.js';
import { leerAjuste } from '../ajustes.js';
import { diaCivil, horaCivil, instante, sumarDias, sumarMinutos } from '../../nucleo/tiempo.js';
import { esDiaHabil } from '../../nucleo/festivos.js';
import { formatoHora } from '../../nucleo/formato.js';

/** @typedef {import('../../contratos/servidor.js').Transaccion} Transaccion */

/**
 * Mantiene programados los cortes de ventas y la lectura de cumpleaños de los próximos siete días.
 * Idempotente: las claves son las mismas que usa el generador del mundo.
 * @param {Transaccion} t @param {{programar: (t:Transaccion, s:any) => any}} planificador
 */
export function asegurarProgramacion(t, planificador) {
  const cortes = /** @type {string[]} */ (leerAjuste(t, 'ventas.cortes') ?? ['13:30', '18:30']);
  const horaCumple = leerAjuste(t, 'cumpleanos.horaLectura') ?? '18:30';
  const hoy = diaCivil(t.ahora);
  for (let i = 0; i <= 7; i += 1) {
    const dia = sumarDias(hoy, i);
    const horas = esDiaHabil(dia) ? cortes : cortes.slice(0, 1);
    for (const h of horas) {
      const en = instante(dia, h);
      if (en > t.ahora) planificador.programar(t, { tipo: 'ventas.corte', ejecutarEn: en, clave: `corte:${dia}:${h}`, datos: { corte: h } });
    }
    const en = instante(dia, horaCumple);
    if (en > t.ahora) planificador.programar(t, { tipo: 'cumpleanos.lectura', ejecutarEn: en, clave: `cumpleanos:${dia}`, datos: { fecha: dia } });
  }
}

/** Deja constancia en el registro técnico de una lectura que no se hizo. @param {Transaccion} t @param {string} conectorId @param {string} operacion @param {any} carga */
export function anotar(t, conectorId, operacion, carga) {
  t.insertar('registroConectores', {
    conectorId, instante: t.ahora, direccion: 'saliente', operacion, estadoHttp: 204, latenciaMs: 0,
    correlacion: carga?.clave ?? `${operacion}:${t.ahora}`, intento: 1, carga, referencia: null,
  });
}

/**
 * Copia una notificación al chat interno dentro de la transacción `t`. Si la conexión está en pausa
 * o sin configurar, la copia sigue «en cola» hasta que vuelva.
 * @param {Transaccion} t @param {any} conectores @param {any} n
 * @returns {Promise<'no'|'en-cola'|'enviada'|'fallida'|null>}
 */
export async function copiarAviso(t, conectores, n) {
  if (!n || n.copiaChatInterno !== 'en-cola') return null;
  const con = t.obtener('conectores', 'chat-interno');
  if (!con || con.estado === 'configurando' || con.config?.pausada) return 'en-cola';
  const reglas = reglasDe(con);
  const regla = reglas.find((r) => r.tipo === n.tipo && r.activa);
  let destinos = destinosDe(n, reglas);
  // Quien no tiene usuario en el chat interno recibe la copia en el canal de la regla.
  destinos = destinos.flatMap((d) => {
    if (d.tipo !== 'persona') return [d];
    const u = t.obtener('usuarios', d.usuarioId);
    if (u?.usuarioChatInterno) return [d];
    return regla?.canal && !destinos.some((x) => x.canal === regla.canal) ? [{ tipo: /** @type {const} */ ('canal'), canal: regla.canal }] : [];
  });
  if (!destinos.length) {
    t.actualizar('notificaciones', n.id, { copiaChatInterno: 'no' });
    return 'no';
  }
  const tarjeta = tarjetaDe(n);
  const recibos = [];
  for (const d of destinos) {
    const op = d.tipo === 'canal' ? 'publicarEnCanal' : 'mensajeDirecto';
    const entrada = d.tipo === 'canal' ? { canal: d.canal, tarjeta } : { usuarioId: d.usuarioId, tarjeta };
    recibos.push(await conectores.ejecutar('chat-interno', op, entrada, { clave: `copia:${n.id}:${d.canal ?? d.usuarioId}`, t }));
  }
  const algunaEnviada = recibos.some((r) => r.estado === 'completado');
  const enCola = recibos.some((r) => r.estado === 'en-cola');
  const estado = enCola ? 'en-cola' : algunaEnviada ? 'enviada' : 'fallida';
  t.actualizar('notificaciones', n.id, { copiaChatInterno: estado });
  if (algunaEnviada) t.actualizar('conectores', 'chat-interno', { ultimaSincronizacion: t.ahora });
  return estado;
}

/**
 * Publica (o anula) una cita en el calendario del técnico, si la conexión está configurada.
 * @param {Transaccion} t @param {any} conectores @param {string} citaId @param {{anular?: boolean}} [op]
 */
export async function publicarCita(t, conectores, citaId, op = {}) {
  const con = t.obtener('conectores', 'calendario');
  if (!con || con.estado === 'configurando' || con.config?.pausada || con.config?.activa === false) return null;
  const cita = t.obtener('citas', citaId);
  if (!cita) return null;
  if (op.anular) return conectores.ejecutar('calendario', 'anularCita', { citaId }, { clave: `cal-anular:${citaId}`, t });
  if (!cita.tecnicoId || !['reservada', 'confirmada', 'en-camino'].includes(cita.estado)) return null;
  const cliente = cita.clienteId ? t.obtener('clientes', cita.clienteId) : null;
  const tipo = cita.tipoServicioId ? t.obtener('tiposServicio', cita.tipoServicioId) : null;
  const titulo = `${tipo?.nombre ?? 'Visita'} · ${cliente?.nombre ?? 'Cliente'}`;
  const recibo = await conectores.ejecutar('calendario', 'publicarCita', {
    tecnicoId: cita.tecnicoId, citaId, inicio: cita.inicio, fin: cita.fin, titulo, direccion: cita.direccion ?? '',
  }, { clave: clavePublicacion(cita), t });
  if (recibo.estado === 'completado') t.actualizar('conectores', 'calendario', { ultimaSincronizacion: t.ahora });
  return recibo;
}

/**
 * @param {{bus:any, planificador:any, almacen:any, servicios:any, ajustes:any, conectores:any}} deps
 */
export default function registrar({ bus, planificador, almacen, servicios, ajustes, conectores }) {
  /** @param {Transaccion} t */
  const entorno = (t) => ({ t, ajustes: ajustes.todos(), servicios, conectores });
  /** @param {Transaccion} t */
  const pausada = (t) => !!t.obtener('conectores', 'ventas')?.config?.pausada;

  planificador.registrarManejador('ventas.corte', async (/** @type {any} */ tarea, /** @type {any} */ { t }) => {
    const corte = tarea.datos?.corte ?? horaCivil(tarea.ejecutarEn).slice(0, 5);
    const dia = diaCivil(tarea.ejecutarEn);
    asegurarProgramacion(t, planificador);
    const cortes = /** @type {string[]} */ (leerAjuste(t, 'ventas.cortes') ?? []);
    if (!cortes.includes(corte)) { anotar(t, 'ventas', 'corteOmitido', { clave: `corte:${dia}:${corte}`, motivo: 'El corte ya no está en el horario configurado.' }); return; }
    const base = instante(dia, corte);
    planificador.programar(t, { tipo: 'ventas.lectura', ejecutarEn: sumarMinutos(base, leerAjuste(t, 'ventas.retrasoLecturaMin') ?? 5), clave: `lectura:${dia}:${corte}`, datos: { dia, corte } });
    planificador.programar(t, { tipo: 'ventas.verificarCorte', ejecutarEn: sumarMinutos(base, leerAjuste(t, 'ventas.alertaCorteFaltanteMin') ?? 45), clave: `verificar:${dia}:${corte}`, datos: { dia, corte } });
    t.actualizar('conectores', 'ventas', { proximaSincronizacion: sumarMinutos(base, leerAjuste(t, 'ventas.retrasoLecturaMin') ?? 5) });
  });

  planificador.registrarManejador('ventas.lectura', async (/** @type {any} */ tarea, /** @type {any} */ { t }) => {
    const { dia, corte } = tarea.datos;
    const clave = `corte:${dia}:${corte}`;
    if (pausada(t)) {
      anotar(t, 'ventas', 'lecturaOmitida', { clave, motivo: 'La conexión está en pausa: el corte se leerá al reanudar.' });
      t.actualizar('conectores', 'ventas', { proximaSincronizacion: proximaLectura(t) });
      return;
    }
    await leerVentas(entorno(t), { hasta: instante(dia, corte), corte, manual: false, clave });
  });

  planificador.registrarManejador('ventas.verificarCorte', async (/** @type {any} */ tarea, /** @type {any} */ { t }) => {
    const { dia, corte } = tarea.datos;
    if (pausada(t)) return;
    const sinc = t.consultar('sincronizaciones', { indice: 'conectorId', valor: 'ventas', filtro: (s) => s.clave === `corte:${dia}:${corte}` })[0];
    if (sinc && (sinc.estado === 'completa' || sinc.estado === 'con-advertencias')) return;
    let siguiente = ' Si no aparece, súbelo a mano desde Conexiones.';
    if (sinc?.reintentoEn) siguiente = ` Se vuelve a intentar a las ${formatoHora(sinc.reintentoEn)}`;
    else if (sinc?.enEspera) siguiente = ' Se leerá en cuanto vuelva la conexión.';
    servicios?.notificaciones?.crear?.(t, {
      rol: 'administracion', tipo: 'alerta-conexion', texto: `El ${nombreCorte(corte)} de ventas no ha llegado.${siguiente}`,
      enlace: '/conexiones/ventas', clave: `corte-faltante:${dia}:${corte}`,
    });
  });

  planificador.registrarManejador('cumpleanos.lectura', async (/** @type {any} */ tarea, /** @type {any} */ { t }) => {
    const fecha = tarea.datos?.fecha ?? diaCivil(tarea.ejecutarEn);
    asegurarProgramacion(t, planificador);
    if (pausada(t)) { anotar(t, 'ventas', 'lecturaOmitida', { clave: `cumpleanos:${fecha}`, motivo: 'La conexión está en pausa.' }); return; }
    await leerCumpleanos(entorno(t), { fecha, clave: `cumpleanos:${fecha}` });
  });

  bus.escuchar('notificacion.creada', async (/** @type {any} */ { carga }) => {
    const n = almacen.obtener('notificaciones', carga.notificacionId);
    if (n?.copiaChatInterno !== 'en-cola') return;
    await almacen.tx((/** @type {Transaccion} */ t) => copiarAviso(t, conectores, t.obtener('notificaciones', carga.notificacionId)));
  });

  for (const nombre of ['cita.reservada', 'cita.reprogramada']) {
    bus.escuchar(nombre, async (/** @type {any} */ { carga }) => {
      const con = almacen.obtener('conectores', 'calendario');
      if (!con || con.estado === 'configurando') return;
      await almacen.tx((/** @type {Transaccion} */ t) => publicarCita(t, conectores, carga.citaId));
    });
  }
  bus.escuchar('cita.cancelada', async (/** @type {any} */ { carga }) => {
    const con = almacen.obtener('conectores', 'calendario');
    if (!con || con.estado === 'configurando') return;
    await almacen.tx((/** @type {Transaccion} */ t) => publicarCita(t, conectores, carga.citaId, { anular: true }));
  });

  bus.escuchar('conector.estado-cambiado', async (/** @type {any} */ { carga }) => {
    if (carga.conectorId !== 'archivos' || carga.a !== 'conectado') return;
    if (!conectores.cola('ventas').length) return;
    await almacen.tx((/** @type {Transaccion} */ t) => conectores.vaciarCola(t, 'ventas'));
  });
}
