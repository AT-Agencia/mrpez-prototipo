// @ts-check
/**
 * Recurso `conexiones` (PV-17): estado, detalle, historial de sincronizaciones, registro técnico y
 * acciones de cada conector simulado (sincronizar, pausar y reanudar, desconectar, reconectar,
 * reintentar un elemento de la cola, cargar informes a mano y configurar).
 */
import { definirRecurso } from './base.js';
import { CONECTORES, CODIGOS_FALLO, IDS_CONECTOR } from '../../contratos/conectores.js';
import { crearAzar } from '../../nucleo/azar.js';
import { aMs, deMs, diaCivil, instante, sumarDias, sumarMinutos } from '../../nucleo/tiempo.js';
import { esDiaHabil } from '../../nucleo/festivos.js';
import { formatoHora, formatoNumero } from '../../nucleo/formato.js';
import ventas, {
  INFORMES, leerCsv, reconocerInforme, guardarInforme, completarLectura, leerVentas, leerCumpleanos, leidoHasta, nombreCorte, proximaLectura,
} from '../conectores/ventas.js';
import chatInterno, { CANALES, REGLAS_POR_DEFECTO, reglasDe } from '../conectores/chat-interno.js';
import calendario, { PROVEEDORES_CALENDARIO, clavePublicacion } from '../conectores/calendario.js';
import archivos from '../conectores/archivos.js';
import { ASISTENTE_POR_DEFECTO } from '../servicios/mensajeria.js';
import { copiarAviso, publicarCita, anotar } from '../manejadores/conexiones.js';

/** @typedef {import('../../contratos/servidor.js').Transaccion} Transaccion */

const DESCRIPTORES = /** @type {Record<string, any>} */ ({ ventas, 'chat-interno': chatInterno, calendario, archivos });
const HORA_MS = 3_600_000;
const COPIABLES = ['alerta-conexion', 'asignacion', 'recordatorio'];
const MAX_CARGA = 2_000_000;

/** Cuenta y máscara ficticias de cada conexión (las credenciales nunca son reales). */
const CUENTAS = {
  atia: { cuenta: 'operaciones@ejemplo.test', tipo: 'Token de API' },
  ventas: { cuenta: 'Carpeta «Informes MR. PEZ»', tipo: 'Acceso de lectura' },
  archivos: { cuenta: 'operaciones@ejemplo.test', tipo: 'Autorización de Zoho' },
  'chat-interno': { cuenta: 'Bot «MR. PEZ Operaciones»', tipo: 'Clave del bot' },
  calendario: { cuenta: 'agenda.tecnicos@ejemplo.test', tipo: 'Autorización del calendario' },
};

/** Texto legible de un elemento de la cola. @param {any} el @param {(col:string, id:string)=>any} obtener */
function describirElemento(el, obtener) {
  const e = el.entrada ?? {};
  switch (el.operacion) {
    case 'listarNovedades':
      if (e.tipo === 'cumpleanos') return `Listado de cumpleaños del ${diaCivil(e.fecha ?? el.proximoIntentoEn).split('-').reverse().join('/')}`;
      return e.corte ? `Informes del ${nombreCorte(e.corte)} (${diaCivil(e.hasta).split('-').reverse().slice(0, 2).join('/')})` : 'Lectura de ventas a pedido';
    case 'descargar': return `Descarga de ${e.archivo}`;
    case 'publicarEnCanal': return `Aviso en ${e.canal}: ${e.tarjeta?.texto ?? ''}`;
    case 'mensajeDirecto': return `Aviso a ${obtener('usuarios', e.usuarioId)?.nombre ?? 'una persona'}: ${e.tarjeta?.texto ?? ''}`;
    case 'publicarCita': return `Cita ${e.citaId}: ${e.titulo ?? ''}`;
    case 'anularCita': return `Anular la cita ${e.citaId}`;
    case 'subir': return `Subida de ${e.nombre ?? 'un archivo'}`;
    case 'enviarPlantilla': return 'Mensaje con plantilla';
    case 'enviarTexto': return 'Mensaje de texto';
    default: return el.operacion;
  }
}

/** @param {any} almacen @param {string} id @param {string} ahora */
function salud(almacen, id, ahora) {
  const fin = aMs(ahora);
  const inicio = fin - 24 * HORA_MS;
  const bins = Array.from({ length: 12 }, (_, i) => ({ desde: deMs(inicio + i * 2 * HORA_MS), ok: 0, error: 0 }));
  const desde = deMs(inicio);
  let latencia = 0;
  let n = 0;
  for (const r of almacen.consultar('registroConectores', { indice: 'conectorId', valor: id, filtro: (x) => x.instante >= desde && x.instante <= ahora })) {
    const i = Math.min(11, Math.max(0, Math.floor((aMs(r.instante) - inicio) / (2 * HORA_MS))));
    if (r.estadoHttp >= 400) bins[i].error += 1; else bins[i].ok += 1;
    if (r.direccion === 'saliente' && r.latenciaMs) { latencia += r.latenciaMs; n += 1; }
  }
  const operaciones = bins.reduce((s, b) => s + b.ok + b.error, 0);
  const errores = bins.reduce((s, b) => s + b.error, 0);
  return { bins, operaciones, errores, latenciaMediaMs: n ? Math.round(latencia / n) : null };
}

/** Última sincronización de un conector (opcionalmente de un tipo). @param {any} almacen @param {string} id @param {(s:any)=>boolean} [filtro] */
const ultimaSinc = (almacen, id, filtro = () => true) => almacen.consultar('sincronizaciones', { indice: 'conectorId', valor: id, orden: '-inicio', limite: 1, filtro })[0] ?? null;

/**
 * Estado resumido de una conexión para las tarjetas y la barra superior.
 * @param {any} ctx @param {any} doc
 */
function resumen(ctx, doc) {
  const { almacen, ahora } = ctx;
  const cola = ctx.conectores.cola(doc.id);
  const s = salud(almacen, doc.id, ahora);
  const hace24 = sumarMinutos(ahora, -24 * 60);
  const ultima = ultimaSinc(almacen, doc.id);
  const p = doc.perfilFallos ?? {};
  let estado = 'conectada';
  /** @type {string|null} */
  let alerta = null;
  if (doc.estado === 'configurando') estado = 'sin-configurar';
  else if (doc.estado === 'desconectado' || p.caidaForzada || p.credencialVencida) {
    estado = 'desconectada';
    alerta = p.credencialVencida ? 'La credencial venció. Reconecta para seguir.' : 'La conexión está caída.';
    if (cola.length) alerta += ` ${cola.length === 1 ? 'Un elemento espera' : `${formatoNumero(cola.length)} elementos esperan`} en la cola.`;
  } else if (doc.config?.pausada) {
    estado = 'en-pausa';
    alerta = 'En pausa: lo automático espera hasta que la reanudes.';
  } else if (ultima?.estado === 'en-curso') estado = 'sincronizando';
  else if (doc.estado === 'degradado') { estado = 'con-avisos'; alerta = 'Responde con lentitud o con fallos intermitentes.'; }
  if (estado === 'conectada' && ultima && ultima.inicio >= hace24 && (ultima.estado === 'fallida' || ultima.estado === 'con-advertencias')) {
    estado = 'con-avisos';
    alerta = ultima.estado === 'fallida'
      ? `${ultima.tipo === 'ventas' ? `El ${nombreCorte(ultima.corte)}` : 'La última sincronización'} no se pudo leer: ${String(ultima.causa ?? '').replace(/\.$/, '')}.`
      : `La última lectura dejó ${ultima.rechazados?.length ? `${ultima.rechazados.length} ${ultima.rechazados.length === 1 ? 'fila rechazada' : 'filas rechazadas'}` : `${(ultima.casos ?? []).length || 'algunos'} casos para revisar`}.`;
  } else if (estado === 'conectada' && cola.some((e) => !e.enEsperaDeReconexion)) {
    estado = 'con-avisos';
    alerta = `${cola.length === 1 ? 'Un elemento se reintenta' : `${formatoNumero(cola.length)} elementos se reintentan`} solo.`;
  }

  /** @type {{etiqueta:string, valor:number|null, formato?:string}[]} */
  let cifras = [];
  let linea = '';
  if (doc.id === 'ventas') {
    const v = ultimaSinc(almacen, 'ventas', (x) => x.tipo !== 'cumpleanos' && x.estado !== 'en-curso');
    const desde = sumarDias(diaCivil(ahora), -6);
    const semana = almacen.consultar('compras', { filtro: (c) => c.fecha >= desde && c.tipoDocumento === 'factura' });
    linea = v ? `${v.corte ? `${nombreCorte(v.corte).replace(/^corte/, 'Corte')}` : v.carga ? 'Carga manual' : 'Lectura a pedido'} · ${v.estado === 'fallida' ? 'sin leer' : `${formatoNumero(v.creados)} ${v.creados === 1 ? 'documento' : 'documentos'}`}` : 'Aún sin lecturas';
    const casos = almacen.contar('revision', { indice: 'estado', valor: 'abierto', filtro: (r) => ['identidad-dudosa', 'telefono-invalido', 'nota-credito-sin-factura', 'estructura-cambiada', 'cumpleanos-sin-vincular'].includes(r.tipo) });
    cifras = [{ etiqueta: 'Facturas en 7 días', valor: semana.length }, { etiqueta: 'Por revisar', valor: casos }];
  } else if (doc.id === 'atia') {
    const m = doc.metricas ?? {};
    const plantillas = almacen.consultar('plantillas');
    linea = `${formatoNumero(m.enviados ?? 0)} mensajes enviados en 30 días · ${formatoNumero(plantillas.filter((x) => x.estadoAprobacion === 'aprobada').length)} plantillas aprobadas`;
    cifras = [{ etiqueta: 'Entregados', valor: m.enviados ? (m.entregados ?? 0) / m.enviados : null, formato: 'porcentaje' }, { etiqueta: 'Fallidos', valor: m.fallidos ?? 0 }];
  } else if (doc.id === 'archivos') {
    const todos = almacen.consultar('archivos');
    const informes = informesCarpeta(almacen).length;
    linea = informes ? `${formatoNumero(informes)} ${informes === 1 ? 'informe' : 'informes'} en la carpeta` : 'Carpeta de informes enlazada';
    cifras = [{ etiqueta: 'Informes', valor: informes }, { etiqueta: 'Fotos de reportes', valor: todos.filter((a) => a.carpeta !== 'informes' && String(a.tipo).startsWith('image/')).length }];
  } else if (doc.id === 'chat-interno') {
    const desde = sumarDias(diaCivil(ahora), -6);
    const copias = almacen.consultar('notificaciones', { filtro: (n) => n.creadoEn >= desde && n.copiaChatInterno && n.copiaChatInterno !== 'no' });
    const reglas = reglasDe(doc).filter((r) => r.activa).length;
    linea = `${formatoNumero(reglas)} ${reglas === 1 ? 'regla activa' : 'reglas activas'} · ${[...new Set(reglasDe(doc).filter((r) => r.activa).map((r) => r.canal))].join(', ')}`;
    cifras = [{ etiqueta: 'Avisos copiados en 7 días', valor: copias.filter((n) => n.copiaChatInterno === 'enviada').length }, { etiqueta: 'Pendientes', valor: copias.filter((n) => n.copiaChatInterno === 'en-cola').length }];
  } else if (doc.id === 'calendario') {
    if (doc.estado === 'configurando') linea = 'Publica cada visita en el calendario del técnico.';
    else {
      const proveedor = PROVEEDORES_CALENDARIO.find((x) => x.valor === doc.config?.proveedor)?.etiqueta ?? 'Calendario';
      linea = `${proveedor} · ${formatoNumero(contarPublicadas(almacen, ahora))} visitas publicadas`;
    }
    const proximas = citasFuturas(almacen, ahora, 14).length;
    cifras = [{ etiqueta: 'Visitas en 14 días', valor: proximas }, { etiqueta: 'Publicadas', valor: doc.estado === 'configurando' ? null : contarPublicadas(almacen, ahora) }];
  }
  return {
    estado, alerta, linea, cifras,
    ultima: doc.ultimaSincronizacion ?? ultima?.fin ?? null,
    proxima: doc.id === 'ventas' && !doc.config?.pausada ? (doc.proximaSincronizacion && doc.proximaSincronizacion > ahora ? doc.proximaSincronizacion : proximaLecturaAlm(almacen, ahora)) : null,
    enCola: cola.length,
    enEspera: cola.filter((e) => e.enEsperaDeReconexion).length,
    salud: s,
  };
}

/**
 * Informes de la carpeta: los guardados como archivo y los que dejaron constancia en lecturas anteriores.
 * @param {any} almacen @param {number} [limite]
 */
function informesCarpeta(almacen, limite = Infinity) {
  /** @type {Map<string, {id?:string, nombre:string, creadoEn:string, filas:number|null}>} */
  const porNombre = new Map();
  for (const a of almacen.consultar('archivos', { filtro: (/** @type {any} */ x) => x.carpeta === 'informes' })) porNombre.set(a.nombre, { id: a.id, nombre: a.nombre, creadoEn: a.creadoEn, filas: a.filas ?? null });
  for (const s of almacen.consultar('sincronizaciones', { indice: 'conectorId', valor: 'ventas', filtro: (/** @type {any} */ x) => x.estado !== 'fallida' })) {
    for (const a of s.archivos ?? []) if (a.estado === 'leido' && !porNombre.has(a.nombre)) porNombre.set(a.nombre, { nombre: a.nombre, creadoEn: s.fin ?? s.inicio, filas: a.filas ?? null });
  }
  return [...porNombre.values()].sort((a, b) => (a.creadoEn < b.creadoEn ? 1 : -1)).slice(0, limite);
}

/** @param {any} almacen @param {string} ahora */
function proximaLecturaAlm(almacen, ahora) {
  const t = almacen.consultar('tareasProgramadas', { indice: 'estado', valor: 'pendiente', orden: 'ejecutarEn', filtro: (x) => x.tipo === 'ventas.corte' && x.ejecutarEn > ahora, limite: 1 })[0];
  return t ? t.ejecutarEn : null;
}

/** @param {any} almacen @param {string} ahora @param {number} dias */
function citasFuturas(almacen, ahora, dias) {
  const hasta = sumarDias(diaCivil(ahora), dias);
  return almacen.consultar('citas', { filtro: (c) => c.inicio >= ahora && c.inicio < hasta && !!c.tecnicoId && ['reservada', 'confirmada', 'en-camino'].includes(c.estado) });
}

/** Citas futuras ya publicadas en el calendario. @param {any} almacen @param {string} ahora */
function contarPublicadas(almacen, ahora) {
  const hechas = new Set(almacen.consultar('registroConectores', { indice: 'conectorId', valor: 'calendario', filtro: (r) => r.operacion === 'publicarCita' && r.carga?.final && r.carga?.recibo?.estado === 'completado' }).map((r) => r.correlacion));
  return citasFuturas(almacen, ahora, 60).filter((c) => hechas.has(clavePublicacion(c))).length;
}

/** @param {any} ctx @param {string} id */
function documento(ctx, id) {
  if (!IDS_CONECTOR.includes(/** @type {any} */ (id))) throw ctx.error('NO_ENCONTRADO', 'Esa conexión no existe.');
  const doc = ctx.almacen.obtener('conectores', id);
  if (!doc) throw ctx.error('NO_ENCONTRADO', 'Esa conexión no existe.');
  return doc;
}

/** Vista de la credencial: siempre enmascarada y ficticia. @param {any} doc @param {string} ahora */
function credencialDe(doc, ahora) {
  const c = /** @type {any} */ (CUENTAS)[doc.id];
  if (!doc.credencial) return null;
  const vencida = !!doc.perfilFallos?.credencialVencida || (!!doc.credencial.caducaEn && doc.credencial.caducaEn <= ahora);
  return { tipo: c.tipo, cuenta: doc.credencial.cuenta === 'Cuenta de la tienda' ? c.cuenta : doc.credencial.cuenta, mascara: doc.credencial.mascara, caducaEn: doc.credencial.caducaEn, vencida };
}

/** Sincronización genérica (archivos, avisos, calendario, plantillas). @param {Transaccion} t @param {string} id @param {any} datos */
function registrarSincronizacion(t, id, datos) {
  const s = t.insertar('sincronizaciones', {
    conectorId: id, corte: null, inicio: t.ahora, fin: null, estado: 'en-curso', archivos: [], leidos: 0, creados: 0, actualizados: 0,
    repetidos: 0, rechazados: [], manual: true, clave: `${id}:${t.ahora}:${t.contar('sincronizaciones', { indice: 'conectorId', valor: id })}`, intentos: 1, ...datos,
  });
  t.emitir('sincronizacion.iniciada', { sincronizacionId: s.id, conectorId: id, corte: null, manual: true });
  return s;
}

/** @param {Transaccion} t @param {any} s @param {any} parche */
function cerrarSincronizacion(t, s, parche) {
  const fin = deMs(aMs(t.ahora) + 4000);
  const r = t.actualizar('sincronizaciones', s.id, { fin, ...parche });
  if (r.estado === 'fallida') t.emitir('sincronizacion.fallida', { sincronizacionId: s.id, conectorId: s.conectorId, causa: r.causa ?? 'No se completó.', reintentoEn: null });
  else t.emitir('sincronizacion.completada', { sincronizacionId: s.id, conectorId: s.conectorId, creados: r.creados, actualizados: r.actualizados, rechazados: r.rechazados.length });
  t.actualizar('conectores', s.conectorId, { ultimaSincronizacion: fin });
  return r;
}

/** @param {any} doc */
const caida = (doc) => doc.estado === 'desconectado' || doc.perfilFallos?.caidaForzada || doc.perfilFallos?.credencialVencida;

/** Copia al chat interno los avisos que quedaron pendientes. @param {Transaccion} t @param {any} conectores */
async function copiarPendientes(t, conectores) {
  const desde = sumarDias(diaCivil(t.ahora), -14);
  const pendientes = t.consultar('notificaciones', { filtro: (n) => n.copiaChatInterno === 'en-cola' && n.creadoEn >= desde, orden: 'creadoEn' });
  const enCola = new Set(conectores.cola('chat-interno').map((/** @type {any} */ e) => e.entrada?.tarjeta?.notificacionId));
  let enviados = 0;
  let pendientesTotal = 0;
  for (const n of pendientes) {
    if (enCola.has(n.id)) { pendientesTotal += 1; continue; }
    const r = await copiarAviso(t, conectores, n);
    if (r === 'enviada') enviados += 1;
    if (r === 'en-cola') pendientesTotal += 1;
  }
  return { leidos: pendientes.length, enviados, pendientes: pendientesTotal };
}

/** Publica las visitas de los próximos días. @param {Transaccion} t @param {any} conectores @param {number} dias */
async function publicarProximas(t, conectores, dias) {
  const hasta = sumarDias(diaCivil(t.ahora), dias);
  const citas = t.consultar('citas', { orden: 'inicio', filtro: (c) => c.inicio >= t.ahora && c.inicio < hasta && !!c.tecnicoId && ['reservada', 'confirmada', 'en-camino'].includes(c.estado) });
  const hechas = new Set(t.consultar('registroConectores', { indice: 'conectorId', valor: 'calendario', filtro: (r) => r.operacion === 'publicarCita' && r.carga?.final }).map((r) => r.correlacion));
  let nuevas = 0;
  let ya = 0;
  let fallidas = 0;
  for (const c of citas) {
    if (hechas.has(clavePublicacion(c))) { ya += 1; continue; }
    const r = await publicarCita(t, conectores, c.id);
    if (r?.estado === 'completado') nuevas += 1; else fallidas += 1;
  }
  return { leidos: citas.length, nuevas, ya, fallidas };
}

/** Reintenta ya un elemento de la cola. @param {any} ctx @param {Transaccion} t @param {string} id @param {string} tareaId */
async function reintentarElemento(ctx, t, id, tareaId) {
  const tarea = t.obtener('tareasProgramadas', tareaId);
  if (!tarea || tarea.tipo !== 'conector.reintento' || tarea.estado !== 'pendiente' || tarea.datos?.conectorId !== id) throw ctx.error('NO_ENCONTRADO', 'Ese elemento ya no está en la cola.');
  const doc = t.obtener('conectores', id);
  if (caida(doc)) throw ctx.error('REGLA', 'La conexión está caída: reconecta antes de reintentar.');
  t.actualizar('tareasProgramadas', tareaId, { estado: 'cancelada', ultimoError: 'Reintentado a mano.' });
  const el = tarea.datos;
  const recibo = await ctx.conectores.ejecutar(id, el.operacion, el.entrada, { clave: el.clave, t, revalidar: true });
  if (recibo.estado !== 'en-cola') await DESCRIPTORES[id]?.alResolver?.(el, recibo, { t, ahora: t.ahora, ajustes: ctx.ajustes(), servicios: ctx.servicios });
  return recibo;
}

/**
 * Configuración del asistente de Conversaciones (se guarda en `config.asistente` del conector ATIA):
 * solo las claves y los valores conocidos, completados con los de por defecto.
 * @param {any} v @param {any} ctx
 */
function validarAsistente(v, ctx) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw ctx.error('VALIDACION', 'Configuración del asistente no válida.');
  const base = ASISTENTE_POR_DEFECTO;
  const booleanos = (/** @type {any} */ origen, /** @type {Record<string, boolean>} */ defecto) => Object.fromEntries(Object.keys(defecto).map((k) => [k, typeof origen?.[k] === 'boolean' ? origen[k] : defecto[k]]));
  if (v.cuando !== undefined && !['siempre', 'fuera-de-turno'].includes(v.cuando)) throw ctx.error('VALIDACION', 'Elige cuándo responde el asistente.');
  return {
    ...booleanos(v, { clasificar: base.clasificar, resumir: base.resumir, sugerir: base.sugerir }),
    respuestas: booleanos(v.respuestas, { ...base.respuestas }),
    cuando: v.cuando ?? base.cuando,
    escalar: booleanos(v.escalar, { ...base.escalar }),
  };
}

const recurso = definirRecurso('conexiones', {
  consultas: {
    async listar(_entrada, ctx) {
      const docs = ctx.almacen.consultar('conectores');
      return IDS_CONECTOR.map((id) => docs.find((/** @type {any} */ d) => d.id === id)).filter(Boolean).map((d) => ({ ...d, resumen: resumen(ctx, d) }));
    },

    async obtener({ id } = {}, ctx) {
      const doc = documento(ctx, id);
      const { almacen, ahora } = ctx;
      const r = resumen(ctx, doc);
      const obtener = (/** @type {string} */ col, /** @type {string} */ x) => almacen.obtener(col, x);
      const cola = ctx.conectores.cola(id).map((/** @type {any} */ el) => ({
        tareaId: el.tareaId, operacion: el.operacion, descripcion: describirElemento(el, obtener), intento: el.intento - 1,
        ultimoError: el.ultimoError ?? null, mensajeError: /** @type {any} */ (CODIGOS_FALLO)[el.ultimoError]?.mensaje ?? null,
        proximoIntentoEn: el.enEsperaDeReconexion ? null : el.proximoIntentoEn, enEsperaDeReconexion: el.enEsperaDeReconexion,
        creadoEn: obtener('tareasProgramadas', el.tareaId)?.creadoEn ?? null,
      }));
      /** @type {Record<string, any>} */
      const detalle = {};
      if (id === 'ventas') {
        const hoy = diaCivil(ahora);
        const cortes = /** @type {string[]} */ (ctx.ajuste('ventas.cortes') ?? []);
        const horas = esDiaHabil(hoy) ? cortes : cortes.slice(0, 1);
        const retraso = ctx.ajuste('ventas.retrasoLecturaMin') ?? 5;
        detalle.cortesHoy = horas.map((h) => {
          const s = almacen.consultar('sincronizaciones', { indice: 'conectorId', valor: 'ventas', filtro: (x) => x.clave === `corte:${hoy}:${h}` })[0]
            ?? almacen.consultar('sincronizaciones', { indice: 'conectorId', valor: 'ventas', filtro: (x) => x.corte === h && diaCivil(x.inicio) === hoy && x.tipo !== 'cumpleanos' && !x.manual })[0];
          const esperado = sumarMinutos(instante(hoy, h), retraso);
          let estado = 'programado';
          if (s) estado = s.estado === 'fallida' ? (s.enEspera || s.reintentoEn ? 'reintentando' : 'fallido') : s.estado;
          else if (esperado <= ahora) estado = doc.config?.pausada ? 'en-pausa' : 'pendiente';
          return { corte: h, esperadoEn: esperado, estado, sincronizacionId: s?.id ?? null, recibidoEn: s?.fin ?? null, documentos: s?.creados ?? null, archivos: s?.archivos ?? [], reintentoEn: s?.reintentoEn ?? null, causa: s?.causa ?? null };
        });
        const desde30 = sumarDias(hoy, -30);
        const s30 = almacen.consultar('sincronizaciones', { indice: 'conectorId', valor: 'ventas', filtro: (x) => x.inicio >= desde30 && x.tipo !== 'cumpleanos' });
        detalle.mes = {
          lecturas: s30.length, completas: s30.filter((x) => x.estado === 'completa').length, conAvisos: s30.filter((x) => x.estado === 'con-advertencias').length, fallidas: s30.filter((x) => x.estado === 'fallida').length,
          documentos: s30.reduce((a, x) => a + (x.creados ?? 0), 0),
          clientesNuevos: almacen.contar('clientes', { filtro: (c) => c.origen === 'ventas' && (c.clienteDesde ?? '') >= desde30 }),
        };
        detalle.porRevisar = almacen.consultar('revision', { indice: 'estado', valor: 'abierto', filtro: (x) => ['identidad-dudosa', 'telefono-invalido', 'nota-credito-sin-factura', 'estructura-cambiada', 'cumpleanos-sin-vincular'].includes(x.tipo) })
          .reduce((/** @type {Record<string, number>} */ a, x) => { a[x.tipo] = (a[x.tipo] ?? 0) + 1; return a; }, {});
        detalle.cumpleanos = ultimaSinc(almacen, 'ventas', (x) => x.tipo === 'cumpleanos');
        detalle.informes = Object.fromEntries(Object.entries(INFORMES).map(([k, v]) => [k, { nombre: v.nombre, columnas: [...v.requeridas, ...v.opcionales], requeridas: v.requeridas }]));
        detalle.leidoHasta = doc.lectura?.hasta ?? null;
        detalle.cortes = cortes;
      } else if (id === 'archivos') {
        detalle.informes = informesCarpeta(almacen, 12);
        const fotos = almacen.consultar('archivos', { filtro: (a) => a.carpeta !== 'informes' && String(a.tipo).startsWith('image/') });
        detalle.fotos = { total: fotos.length, tamano: fotos.reduce((s, a) => s + (a.tamano ?? 0), 0) };
      } else if (id === 'chat-interno') {
        detalle.reglas = reglasDe(doc);
        detalle.canales = CANALES;
        detalle.copias = almacen.consultar('notificaciones', { orden: '-creadoEn', limite: 8, filtro: (n) => n.copiaChatInterno && n.copiaChatInterno !== 'no' })
          .map((n) => ({ id: n.id, tipo: n.tipo, texto: n.texto, estado: n.copiaChatInterno, creadoEn: n.creadoEn }));
        detalle.sinUsuario = almacen.consultar('usuarios', { filtro: (u) => u.activo !== false && !u.usuarioChatInterno }).map((u) => ({ id: u.id, nombre: u.nombre, rol: u.rol }));
      } else if (id === 'calendario') {
        detalle.proveedores = PROVEEDORES_CALENDARIO;
        detalle.proximas = citasFuturas(almacen, ahora, 14).length;
        detalle.publicadas = doc.estado === 'configurando' ? 0 : contarPublicadas(almacen, ahora);
        detalle.tecnicos = almacen.consultar('usuarios', { indice: 'rol', valor: 'tecnico' }).map((u) => ({ id: u.id, nombre: u.nombre, correo: u.correo ?? null, citas: citasFuturas(almacen, ahora, 14).filter((c) => c.tecnicoId === u.id).length }));
      } else if (id === 'atia') {
        const plantillas = almacen.consultar('plantillas');
        detalle.plantillas = plantillas.reduce((/** @type {Record<string, number>} */ a, p) => { a[p.estadoAprobacion] = (a[p.estadoAprobacion] ?? 0) + 1; return a; }, {});
        detalle.conversaciones = almacen.contar('conversaciones', { filtro: (c) => c.estado !== 'cerrada' });
        detalle.canales = almacen.consultar('conversaciones').reduce((/** @type {Record<string, number>} */ a, c) => { a[c.canal] = (a[c.canal] ?? 0) + 1; return a; }, {});
        detalle.modo = doc.config?.modo ?? 'atia';
      }
      return {
        conector: { ...doc, resumen: r }, metricas24h: r.salud, cola, credencial: credencialDe(doc, ahora),
        ...(id === 'atia' ? { plantillas: detalle.plantillas } : {}), detalle,
        notas: /** @type {any} */ (CONECTORES)[id]?.notas ?? null,
      };
    },

    async registro({ conectorId, filtro = {}, pagina = 1, porPagina = 30 } = {}, ctx) {
      documento(ctx, conectorId);
      const texto = String(filtro.texto ?? '').trim().toLowerCase();
      const lista = ctx.almacen.consultar('registroConectores', {
        indice: 'conectorId', valor: conectorId,
        filtro: (r) => (!filtro.direccion || r.direccion === filtro.direccion)
          && (!filtro.resultado || (filtro.resultado === 'error' ? r.estadoHttp >= 400 : r.estadoHttp < 400))
          && (!filtro.operacion || r.operacion === filtro.operacion)
          && (!texto || `${r.operacion} ${r.correlacion} ${r.id} ${r.referencia?.id ?? ''} ${JSON.stringify(r.carga ?? '')}`.toLowerCase().includes(texto)),
        orden: (a, b) => (a.instante < b.instante ? 1 : a.instante > b.instante ? -1 : a.id < b.id ? 1 : -1),
      });
      const operaciones = [...new Set(ctx.almacen.consultar('registroConectores', { indice: 'conectorId', valor: conectorId }).map((r) => r.operacion))].sort();
      return { ...ctx.paginar(lista, { pagina, porPagina }), operaciones };
    },

    async sincronizaciones({ conectorId, filtro = {}, pagina = 1, porPagina = 20 } = {}, ctx) {
      documento(ctx, conectorId);
      const lista = ctx.almacen.consultar('sincronizaciones', {
        indice: 'conectorId', valor: conectorId,
        filtro: (s) => (!filtro.estado || s.estado === filtro.estado) && (!filtro.tipo || (s.tipo ?? 'ventas') === filtro.tipo),
        orden: (a, b) => (a.inicio < b.inicio ? 1 : a.inicio > b.inicio ? -1 : a.id < b.id ? 1 : -1),
      });
      return ctx.paginar(lista, { pagina, porPagina });
    },
  },

  comandos: {
    /** Pausa o reanuda lo automático de un conector (lo mismo que `configurar({id, config:{pausada}})`). */
    async pausar({ id, pausada = true } = {}, ctx) {
      return recurso.comandos.configurar({ id, config: { pausada: pausada !== false } }, ctx);
    },

    /** Reintenta ya un elemento de la cola (lo mismo que `sincronizar({id, elemento})`). */
    async reintentar({ id, elemento } = {}, ctx) {
      if (!elemento) throw ctx.error('VALIDACION', 'Indica qué elemento de la cola quieres reintentar.');
      return recurso.comandos.sincronizar({ id, elemento }, ctx);
    },

    async probar({ id } = {}, ctx) {
      const doc = documento(ctx, id);
      return ctx.tx((/** @type {Transaccion} */ t) => {
        const p = doc.perfilFallos ?? {};
        const [a, b] = p.latenciaMs ?? [200, 800];
        const latenciaMs = crearAzar(`${id}|${t.ahora}|prueba`).entero(a, b);
        let resultado = { ok: true, latenciaMs, detalle: `Respondió en ${formatoNumero(latenciaMs)} ms.` };
        if (doc.estado === 'configurando') resultado = { ok: false, latenciaMs: 0, detalle: 'Falta configurar la conexión.' };
        else if (p.credencialVencida) resultado = { ok: false, latenciaMs, detalle: CODIGOS_FALLO['credencial-vencida'].mensaje };
        else if (caida(doc)) resultado = { ok: false, latenciaMs: 0, detalle: 'No hubo respuesta: la conexión está caída.' };
        else if (id === 'ventas' && caida(t.obtener('conectores', 'archivos') ?? {})) resultado = { ok: false, latenciaMs: 0, detalle: 'No se pudo abrir la carpeta de Zoho WorkDrive.' };
        else if (doc.estado === 'degradado') resultado.detalle = `Respondió, pero lento: ${formatoNumero(latenciaMs)} ms.`;
        t.insertar('registroConectores', {
          conectorId: id, instante: t.ahora, direccion: 'saliente', operacion: 'probarConexion', estadoHttp: resultado.ok ? 200 : (p.credencialVencida ? 401 : 503),
          latenciaMs: resultado.latenciaMs, correlacion: `prueba:${t.ahora}`, intento: 1, carga: { resultado: resultado.detalle }, referencia: null,
        });
        return resultado;
      });
    },

    async reconectar({ id } = {}, ctx) {
      const doc = documento(ctx, id);
      if (doc.estado === 'configurando') throw ctx.error('REGLA', 'Primero configura la conexión.');
      return ctx.tx(async (/** @type {Transaccion} */ t) => {
        const r = await ctx.conectores.reconectar(t, id);
        if (id === 'archivos' && ctx.conectores.cola('ventas').length) await ctx.conectores.vaciarCola(t, 'ventas');
        if (id === 'chat-interno') await copiarPendientes(t, ctx.conectores);
        if (id === 'ventas') t.actualizar('conectores', 'ventas', { proximaSincronizacion: proximaLectura(t) });
        return t.obtener('conectores', id) ?? r;
      });
    },

    async desconectar({ id } = {}, ctx) {
      const doc = documento(ctx, id);
      if (doc.estado === 'configurando') throw ctx.error('REGLA', 'La conexión aún no está configurada.');
      return ctx.tx((/** @type {Transaccion} */ t) => {
        anotar(t, id, 'desconectar', { clave: `desconexion:${t.ahora}`, motivo: 'Desconectada por Administración.' });
        return ctx.conectores.cambiarEstado(t, id, 'desconectado', 'manual');
      });
    },

    async sincronizar({ id, elemento } = {}, ctx) {
      const doc = documento(ctx, id);
      return ctx.tx(async (/** @type {Transaccion} */ t) => {
        if (elemento) {
          const recibo = await reintentarElemento(ctx, t, id, elemento);
          const sinc = t.consultar('sincronizaciones', { indice: 'conectorId', valor: id, orden: '-inicio', limite: 1 })[0] ?? null;
          return { ...(sinc ?? {}), recibo };
        }
        if (doc.estado === 'configurando') throw ctx.error('REGLA', 'Primero configura la conexión.');
        if (doc.config?.pausada) throw ctx.error('REGLA', 'La conexión está en pausa. Reanúdala para sincronizar.');
        const entorno = { t, ajustes: ctx.ajustes(), servicios: ctx.servicios, conectores: ctx.conectores };
        if (ctx.conectores.cola(id).length && !caida(doc)) await ctx.conectores.vaciarCola(t, id);
        if (id === 'ventas') return leerVentas(entorno, { hasta: t.ahora, corte: null, manual: true, clave: `manual:${t.ahora}:${t.contar('sincronizaciones', { indice: 'conectorId', valor: 'ventas' })}` });
        if (id === 'chat-interno') {
          const s = registrarSincronizacion(t, id, { tipo: 'avisos' });
          if (caida(doc)) return cerrarSincronizacion(t, s, { estado: 'fallida', causa: CODIGOS_FALLO['conexion-caida'].mensaje });
          const r = await copiarPendientes(t, ctx.conectores);
          return cerrarSincronizacion(t, s, { estado: r.pendientes ? 'con-advertencias' : 'completa', leidos: r.leidos, creados: r.enviados, rechazados: r.pendientes ? [{ fila: 0, causa: `${r.pendientes} ${r.pendientes === 1 ? 'aviso sigue' : 'avisos siguen'} en la cola.` }] : [] });
        }
        if (id === 'calendario') {
          const s = registrarSincronizacion(t, id, { tipo: 'calendario' });
          if (caida(doc)) return cerrarSincronizacion(t, s, { estado: 'fallida', causa: CODIGOS_FALLO['conexion-caida'].mensaje });
          const r = await publicarProximas(t, ctx.conectores, doc.config?.diasAdelante ?? 14);
          return cerrarSincronizacion(t, s, { estado: r.fallidas ? 'con-advertencias' : 'completa', leidos: r.leidos, creados: r.nuevas, repetidos: r.ya, rechazados: r.fallidas ? [{ fila: 0, causa: `${r.fallidas} ${r.fallidas === 1 ? 'visita quedó' : 'visitas quedaron'} en la cola.` }] : [] });
        }
        if (id === 'archivos') {
          const s = registrarSincronizacion(t, id, { tipo: 'archivos' });
          if (caida(doc)) return cerrarSincronizacion(t, s, { estado: 'fallida', causa: CODIGOS_FALLO['conexion-caida'].mensaje });
          const informes = t.consultar('archivos', { orden: '-creadoEn', limite: 6, filtro: (a) => a.carpeta === 'informes' });
          anotar(t, 'archivos', 'listarCarpeta', { clave: s.clave, archivos: informes.length });
          return cerrarSincronizacion(t, s, { estado: 'completa', leidos: informes.length, archivos: informes.map((a) => ({ nombre: a.nombre, filas: a.filas ?? 0, estado: 'leido' })) });
        }
        // WhatsApp y redes (conector de PV-11): revisa el estado de las plantillas.
        const s = registrarSincronizacion(t, id, { tipo: 'plantillas' });
        if (caida(doc)) return cerrarSincronizacion(t, s, { estado: 'fallida', causa: CODIGOS_FALLO['conexion-caida'].mensaje });
        if (!ctx.conectores.disponibles().includes(id)) throw ctx.error('NO_DISPONIBLE', 'La revisión de plantillas todavía no está disponible.');
        const recibo = await ctx.conectores.ejecutar(id, 'consultarPlantillas', {}, { clave: s.clave, t });
        const lista = Array.isArray(recibo.datos) ? recibo.datos : recibo.datos?.plantillas ?? [];
        if (recibo.estado !== 'completado') return cerrarSincronizacion(t, s, { estado: 'fallida', causa: recibo.error?.mensaje ?? 'No respondió.' });
        return cerrarSincronizacion(t, s, { estado: 'completa', leidos: lista.length ?? 0 });
      });
    },

    async cargarArchivos({ archivos: lista } = {}, ctx) {
      if (!Array.isArray(lista) || !lista.length) throw ctx.error('VALIDACION', 'Elige al menos un archivo.');
      /** @type {{nombre:string, tipo:string, contenido:string, filas:number}[]} */
      const leidos = [];
      for (const a of lista) {
        const nombre = String(a?.nombre ?? '').trim() || 'archivo.csv';
        const contenido = String(a?.contenido ?? '');
        if (!contenido.trim()) throw ctx.error('VALIDACION', `«${nombre}» está vacío.`);
        if (contenido.length > MAX_CARGA) throw ctx.error('VALIDACION', `«${nombre}» pesa demasiado: el máximo es 2 MB.`);
        const { encabezados, filas } = leerCsv(contenido);
        const r = reconocerInforme(encabezados);
        if (!r.tipo) throw ctx.error('VALIDACION', `«${nombre}» no parece un informe de ventas, terceros ni cumpleaños.`);
        if (r.faltantes.length) throw ctx.error('VALIDACION', `«${nombre}» no tiene ${r.faltantes.length === 1 ? 'la columna' : 'las columnas'} ${r.faltantes.join(', ')}.`);
        if (!filas.length) throw ctx.error('VALIDACION', `«${nombre}» no tiene filas.`);
        leidos.push({ nombre, tipo: r.tipo, contenido, filas: filas.length });
      }
      const conVentas = leidos.filter((a) => a.tipo !== 'cumpleanos');
      const cumple = leidos.filter((a) => a.tipo === 'cumpleanos');
      if (conVentas.length && !conVentas.some((a) => a.tipo === 'ventas')) throw ctx.error('VALIDACION', 'Falta el informe de detalle de ventas: el de terceros solo complementa.');
      return ctx.tx((/** @type {Transaccion} */ t) => {
        const entorno = { t, ajustes: ctx.ajustes(), servicios: ctx.servicios };
        const sello = `${diaCivil(t.ahora).replace(/-/g, '')}-${t.ahora.slice(11, 16).replace(':', '')}`;
        const n = t.contar('sincronizaciones', { indice: 'conectorId', valor: 'ventas' });
        /** @type {any} */
        let resultado = null;
        for (const [tipo, grupo] of /** @type {const} */ ([['ventas', conVentas], ['cumpleanos', cumple]])) {
          if (!grupo.length) continue;
          const sinc = t.insertar('sincronizaciones', {
            conectorId: 'ventas', tipo, corte: null, inicio: t.ahora, fin: null, estado: 'en-curso', archivos: [], leidos: 0, creados: 0, actualizados: 0,
            repetidos: 0, rechazados: [], manual: true, carga: true, clave: `carga:${t.ahora}:${n}:${tipo}`, intentos: 1,
          });
          t.emitir('sincronizacion.iniciada', { sincronizacionId: sinc.id, conectorId: 'ventas', corte: null, manual: true });
          const archivosCarga = grupo.map((a, i) => {
            const doc = guardarInforme(t, { nombre: `carga-${sello}-${n}${i}-${a.nombre.replace(/[^\w.-]+/g, '_')}`, informe: a.tipo, contenido: a.contenido, filas: a.filas, sincronizacionId: sinc.id, origen: 'carga-manual' });
            t.insertar('registroConectores', {
              conectorId: 'ventas', instante: t.ahora, direccion: 'entrante', operacion: 'cargaManual', estadoHttp: 200, latenciaMs: 0, correlacion: sinc.clave, intento: 1,
              carga: { archivo: a.nombre, informe: a.tipo, filas: a.filas, por: ctx.sesion?.usuario?.nombre ?? null }, referencia: { coleccion: 'sincronizaciones', id: sinc.id },
            });
            return { archivoId: doc.id, nombre: a.nombre, tipo: a.tipo, filas: a.filas };
          });
          const fin = completarLectura(entorno, sinc, { datos: { archivos: archivosCarga } });
          // En la carga manual, el nombre visible es el del archivo subido.
          resultado = resultado ?? fin;
        }
        return resultado;
      });
    },

    async configurar({ id, config = {} } = {}, ctx) {
      const doc = documento(ctx, id);
      if (!config || typeof config !== 'object') throw ctx.error('VALIDACION', 'Configuración no válida.');
      const actual = doc.config ?? {};
      /** @type {Record<string, any>} */
      const nuevo = { ...actual };
      const texto = (/** @type {any} */ v, /** @type {string} */ campo, max = 120) => {
        const s = String(v ?? '').trim();
        if (!s) throw ctx.error('VALIDACION', `Completa el campo «${campo}».`);
        if (s.length > max) throw ctx.error('VALIDACION', `«${campo}» es demasiado largo.`);
        return s;
      };
      if ('pausada' in config) nuevo.pausada = !!config.pausada;
      if (id === 'ventas') {
        if ('carpeta' in config) nuevo.carpeta = texto(config.carpeta, 'Carpeta');
        if ('sistema' in config) nuevo.sistema = texto(config.sistema, 'Sistema de facturación');
      } else if (id === 'archivos') {
        if ('carpeta' in config) nuevo.carpeta = texto(config.carpeta, 'Carpeta');
      } else if (id === 'chat-interno') {
        if ('reglas' in config) {
          if (!Array.isArray(config.reglas)) throw ctx.error('VALIDACION', 'Reglas no válidas.');
          nuevo.reglas = config.reglas.map((/** @type {any} */ r) => {
            const base = REGLAS_POR_DEFECTO.find((x) => x.id === r.id) ?? REGLAS_POR_DEFECTO.find((x) => x.tipo === r.tipo);
            if (!base || !COPIABLES.includes(r.tipo ?? base.tipo)) throw ctx.error('VALIDACION', 'Ese tipo de aviso no se puede copiar.');
            if (!['persona', 'canal', 'persona-y-canal'].includes(r.destino)) throw ctx.error('VALIDACION', 'Elige a quién llega la copia.');
            if (r.destino !== 'persona' && !CANALES.some((c) => c.valor === r.canal)) throw ctx.error('VALIDACION', 'Elige un canal de Zoho Cliq.');
            return { id: base.id, tipo: base.tipo, etiqueta: base.etiqueta, activa: !!r.activa, destino: r.destino, canal: r.canal ?? base.canal };
          });
        }
      } else if (id === 'calendario') {
        if ('proveedor' in config) {
          if (!PROVEEDORES_CALENDARIO.some((p) => p.valor === config.proveedor)) throw ctx.error('VALIDACION', 'Elige un calendario.');
          nuevo.proveedor = config.proveedor;
        }
        if ('diasAdelante' in config) {
          const d = Number(config.diasAdelante);
          if (!Number.isInteger(d) || d < 1 || d > 60) throw ctx.error('VALIDACION', 'Publica entre 1 y 60 días hacia adelante.');
          nuevo.diasAdelante = d;
        }
        if (doc.estado === 'configurando' && !nuevo.proveedor) throw ctx.error('VALIDACION', 'Elige un calendario para conectar.');
      } else if (id === 'atia') {
        if ('modo' in config) {
          if (!['atia', 'asistido'].includes(config.modo)) throw ctx.error('VALIDACION', 'Modo del canal no válido.');
          nuevo.modo = config.modo;
        }
        if ('asistente' in config) nuevo.asistente = validarAsistente(config.asistente, ctx);
      }
      return ctx.tx(async (/** @type {Transaccion} */ t) => {
        t.actualizar('conectores', id, { config: nuevo });
        if (id === 'calendario' && doc.estado === 'configurando') {
          t.actualizar('conectores', id, { credencial: { mascara: '•••• •••• 7390', cuenta: CUENTAS.calendario.cuenta, caducaEn: null } });
          ctx.conectores.cambiarEstado(t, id, 'conectado', 'configuracion');
          nuevo.diasAdelante = nuevo.diasAdelante ?? 14;
          t.actualizar('conectores', id, { config: nuevo });
          const s = registrarSincronizacion(t, id, { tipo: 'calendario' });
          const r = await publicarProximas(t, ctx.conectores, nuevo.diasAdelante);
          cerrarSincronizacion(t, s, { estado: 'completa', leidos: r.leidos, creados: r.nuevas, repetidos: r.ya });
        }
        const reanuda = actual.pausada && nuevo.pausada === false;
        const pausa = !actual.pausada && nuevo.pausada === true;
        if (pausa) anotar(t, id, 'pausar', { clave: `pausa:${t.ahora}`, motivo: 'Pausada por Administración.' });
        if (reanuda) {
          anotar(t, id, 'reanudar', { clave: `reanuda:${t.ahora}`, motivo: 'Reanudada por Administración.' });
          const entorno = { t, ajustes: ctx.ajustes(), servicios: ctx.servicios, conectores: ctx.conectores };
          if (id === 'ventas' && !caida(t.obtener('conectores', 'ventas'))) {
            // Lo que se acumuló durante la pausa se lee ya, hasta el último corte.
            const cortes = /** @type {string[]} */ (ctx.ajuste('ventas.cortes') ?? []);
            const hoy = diaCivil(t.ahora);
            const pasados = (esDiaHabil(hoy) ? cortes : cortes.slice(0, 1)).map((h) => instante(hoy, h)).filter((x) => x <= t.ahora);
            const hasta = pasados.at(-1) ?? t.ahora;
            if (hasta > leidoHasta(t)) await leerVentas(entorno, { hasta, corte: null, manual: true, clave: `reanuda:${t.ahora}` });
            t.actualizar('conectores', 'ventas', { proximaSincronizacion: proximaLectura(t) });
          }
          if (id === 'chat-interno') await copiarPendientes(t, ctx.conectores);
          if (id === 'calendario') await publicarProximas(t, ctx.conectores, nuevo.diasAdelante ?? 14);
        }
        return t.obtener('conectores', id);
      });
    },
  },
});

export default recurso;
export { describirElemento, leerCumpleanos, formatoHora };
