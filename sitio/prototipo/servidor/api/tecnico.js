// @ts-check
/**
 * Recurso `tecnico` (PV-15): la jornada del técnico en su teléfono. Alcance propio: el técnico solo
 * ve y cambia sus visitas. Las escrituras usan el servicio `agenda` (PV-14) dentro de la transacción.
 *
 * Además de lo que fija el contrato:
 * - `dia` devuelve `fecha`, `semana` (visitas por día de la semana), `proxima` y, por visita, el
 *   tipo de servicio, el teléfono y el estado del reporte.
 * - `visita` devuelve el historial de cada acuario, las notas del equipo, las compras recientes, el
 *   catálogo sugerible, los rangos del agua, la lista de verificación y las frecuencias.
 * - `marcarEstado` acepta también `realizada` y, con `en-curso`, abre el borrador del reporte
 *   (devuelve `reporteId`); con `fallida` deja el reporte de la visita fallida enviado a coordinación.
 *   Con `en-camino` devuelve `aviso` (estado del mensaje al cliente).
 */
import { definirRecurso } from './base.js';
import { servicioAgenda, resumenAcuario } from './agenda.js';
import { sumarDias, inicioDeSemana, diaCivil, compararInstantes, diferenciaDias } from '../../nucleo/tiempo.js';
import { esFechaCivil } from '../../contratos/entidades.js';

const TERMINADAS = ['realizada', 'fallida', 'cancelada'];

/** Técnico de la sesión o error. @param {any} ctx */
function tecnicoDe(ctx) {
  const u = ctx.sesion?.usuario;
  if (!u) throw ctx.error('SIN_SESION');
  return u;
}

/** Cita del técnico o error. @param {any} ctx @param {string} citaId */
function citaPropia(ctx, citaId) {
  const cita = citaId ? ctx.almacen.obtener('citas', citaId) : null;
  if (!cita) throw ctx.error('NO_ENCONTRADO', 'Esta visita no existe o fue eliminada.');
  const u = tecnicoDe(ctx);
  if (ctx.sesion.rol === 'tecnico' && cita.tecnicoId !== u.id) throw ctx.error('SIN_PERMISO', 'Esta visita no está en tu agenda.');
  return cita;
}

/** Teléfono principal del cliente. @param {any} origen @param {string} clienteId */
export function telefonoDe(origen, clienteId) {
  const contactos = origen.consultar('contactos', { indice: 'clienteId', valor: clienteId });
  const c = contactos.find((/** @type {any} */ x) => x.principal && x.telefono) ?? contactos.find((/** @type {any} */ x) => x.telefono);
  return c?.telefono ?? null;
}

/** Reporte de una cita. @param {any} origen @param {string} citaId */
const reporteDe = (origen, citaId) => origen.consultar('reportes', { indice: 'citaId', valor: citaId, limite: 1 })[0] ?? null;

/** URL de un archivo (foto). @param {any} origen @param {string} id */
function urlArchivo(origen, id) {
  const a = origen.obtener('archivos', id);
  return a ? { id: a.id, url: a.clave, nombre: a.nombre } : null;
}

/** Visita con lo que se pinta en la ruta del día. @param {any} origen @param {any} c */
function visitaParaDia(origen, c) {
  const cliente = origen.obtener('clientes', c.clienteId);
  const tipo = origen.obtener('tiposServicio', c.tipoServicioId);
  const zona = c.zonaId ? origen.obtener('zonas', c.zonaId) : cliente?.zonaId ? origen.obtener('zonas', cliente.zonaId) : null;
  const rep = reporteDe(origen, c.id);
  return {
    ...c,
    cliente: cliente ? { id: cliente.id, nombre: cliente.nombre, tipo: cliente.tipo, barrio: cliente.barrio ?? null, telefono: telefonoDe(origen, cliente.id) } : null,
    acuarios: (c.acuarioIds || []).map((/** @type {string} */ id) => resumenAcuario(origen.obtener('acuarios', id))).filter(Boolean),
    zona: zona ? { id: zona.id, nombre: zona.nombre } : null,
    tipoServicio: tipo ? { id: tipo.id, nombre: tipo.nombre, tipo: tipo.tipo } : null,
    reporte: rep ? { id: rep.id, estado: rep.estado, resultado: rep.resultado } : null,
  };
}

/** Citas del técnico entre dos fechas civiles (incluidas), sin canceladas. @param {any} origen @param {string} tecnicoId @param {string} desde @param {string} hasta */
function citasEntre(origen, tecnicoId, desde, hasta) {
  return origen.consultar('citas', {
    filtro: (/** @type {any} */ c) => c.tecnicoId === tecnicoId && c.estado !== 'cancelada' && diaCivil(c.inicio) >= desde && diaCivil(c.inicio) <= hasta,
  }).sort((/** @type {any} */ a, /** @type {any} */ b) => compararInstantes(a.inicio, b.inicio));
}

export default definirRecurso('tecnico', {
  consultas: {
    async dia({ fecha } = {}, ctx) {
      const u = tecnicoDe(ctx);
      const hoy = diaCivil(ctx.ahora);
      const dia = fecha && esFechaCivil(fecha) ? fecha : hoy;
      const lunes = inicioDeSemana(dia);
      const semanaCitas = citasEntre(ctx.almacen, u.id, lunes, sumarDias(lunes, 6));
      const visitas = semanaCitas.filter((c) => diaCivil(c.inicio) === dia).map((c) => visitaParaDia(ctx.almacen, c));
      const pendientes = ctx.almacen.consultar('reportes', { filtro: (/** @type {any} */ r) => r.tecnicoId === u.id && ['borrador', 'pendiente-subida'].includes(r.estado) });
      const pendientesDeSubir = pendientes.map((r) => {
        const cita = ctx.almacen.obtener('citas', r.citaId);
        const cliente = cita ? ctx.almacen.obtener('clientes', cita.clienteId) : null;
        return { id: r.id, citaId: r.citaId, estado: r.estado, inicio: cita?.inicio ?? null, cliente: cliente?.nombre ?? null, citaEstado: cita?.estado ?? null };
      }).sort((a, b) => compararInstantes(b.inicio ?? '', a.inicio ?? ''));
      const proxima = dia === hoy
        ? visitas.find((v) => !TERMINADAS.includes(v.estado)) ?? null
        : null;
      const semana = Array.from({ length: 6 }, (_, i) => {
        const f = sumarDias(lunes, i);
        const del = semanaCitas.filter((c) => diaCivil(c.inicio) === f);
        return { fecha: f, visitas: del.length, pendientes: del.filter((c) => !TERMINADAS.includes(c.estado)).length };
      });
      return {
        fecha: dia, hoy, tecnico: { id: u.id, nombre: u.nombre }, visitas, pendientesDeSubir,
        proxima: proxima ? proxima.id : null, semana,
      };
    },

    async visita({ citaId } = {}, ctx) {
      const cita = citaPropia(ctx, citaId);
      const A = ctx.almacen;
      const cliente = A.obtener('clientes', cita.clienteId);
      const zona = cita.zonaId ? A.obtener('zonas', cita.zonaId) : null;
      const tipo = A.obtener('tiposServicio', cita.tipoServicioId);
      const tecnicos = new Map(A.consultar('usuarios', { indice: 'rol', valor: 'tecnico' }).map((/** @type {any} */ x) => [x.id, x.nombre]));
      const acuarios = (cita.acuarioIds || []).map((/** @type {string} */ id) => A.obtener('acuarios', id)).filter(Boolean).map((/** @type {any} */ a) => {
        const anteriores = A.consultar('reportes', { indice: 'acuarioId', valor: a.id, filtro: (/** @type {any} */ r) => r.citaId !== cita.id && ['enviado', 'entregado'].includes(r.estado) })
          .sort((/** @type {any} */ x, /** @type {any} */ y) => compararInstantes(y.salidaEn ?? y.creadoEn, x.salidaEn ?? x.creadoEn));
        const plan = A.consultar('planes', { indice: 'clienteId', valor: cita.clienteId, filtro: (/** @type {any} */ p) => p.acuarioId === a.id && p.estado === 'activo', limite: 1 })[0] ?? null;
        return {
          ...resumenAcuario(a), medidas: a.medidas ?? null, montadoEn: a.montadoEn ?? null, notas: a.notas || '',
          plan: plan ? { id: plan.id, frecuenciaDias: plan.frecuenciaDias } : null,
          historial: anteriores.slice(0, 6).map((/** @type {any} */ r) => ({
            id: r.id, fecha: diaCivil(r.salidaEn ?? r.creadoEn), resultado: r.resultado, motivoFallo: r.motivoFallo ?? null,
            tecnico: tecnicos.get(r.tecnicoId) ?? null, recomendaciones: r.recomendaciones || '', actividades: r.actividades || [],
            observaciones: (r.checklist || []).filter((/** @type {any} */ c) => !c.ok).map((/** @type {any} */ c) => `${c.item}${c.nota ? `: ${c.nota}` : ''}`),
            frecuenciaRecomendadaDias: r.frecuenciaRecomendadaDias ?? null,
          })),
          visitas: anteriores.filter((/** @type {any} */ r) => r.resultado === 'realizado').length,
        };
      });
      const historialParametros = acuarios.flatMap((/** @type {any} */ a) => A.consultar('reportes', {
        indice: 'acuarioId', valor: a.id,
        filtro: (/** @type {any} */ r) => r.citaId !== cita.id && r.resultado === 'realizado' && r.parametros && Object.keys(r.parametros).length > 0 && ['enviado', 'entregado'].includes(r.estado),
      }).map((/** @type {any} */ r) => ({ acuarioId: a.id, fecha: diaCivil(r.salidaEn ?? r.creadoEn), parametros: r.parametros })))
        .sort((x, y) => x.fecha.localeCompare(y.fecha));
      const desde = sumarDias(diaCivil(ctx.ahora), -120);
      const compras = A.consultar('compras', { indice: 'clienteId', valor: cita.clienteId, filtro: (/** @type {any} */ v) => v.tipoDocumento === 'factura' && diaCivil(v.fecha) >= desde })
        .sort((/** @type {any} */ x, /** @type {any} */ y) => compararInstantes(y.fecha, x.fecha)).slice(0, 4)
        .map((/** @type {any} */ v) => ({
          id: v.id, fecha: diaCivil(v.fecha), total: v.total,
          productos: (v.lineas || []).map((/** @type {any} */ l) => ({ nombre: A.obtener('productos', l.productoId)?.nombre ?? 'Producto', cantidad: l.cantidad })),
        }));
      const notas = A.consultar('notas', { filtro: (/** @type {any} */ n) => n.clienteId === cita.clienteId })
        .sort((/** @type {any} */ x, /** @type {any} */ y) => compararInstantes(y.creadoEn, x.creadoEn)).slice(0, 3)
        .map((/** @type {any} */ n) => ({ id: n.id, texto: n.texto, fecha: diaCivil(n.creadoEn), autor: A.obtener('usuarios', n.autorId)?.nombre ?? null }));
      const rep = reporteDe(A, cita.id);
      const reporte = rep ? {
        ...rep,
        fotosUrl: {
          antes: (rep.fotos?.antes || []).map((/** @type {string} */ f) => urlArchivo(A, f)).filter(Boolean),
          despues: (rep.fotos?.despues || []).map((/** @type {string} */ f) => urlArchivo(A, f)).filter(Boolean),
        },
      } : null;
      const productos = A.consultar('productos', { filtro: (/** @type {any} */ p) => p.sugerible && p.activo !== false })
        .map((/** @type {any} */ p) => ({ id: p.id, nombre: p.nombre, precio: p.precio }));
      const aj = ctx.ajustes();
      const frecuenciaBase = aj['servicios.invitacionTrasVisitaDias'] ?? 28;
      const frecuencias = [...new Set([frecuenciaBase, ...(aj['servicios.planesFrecuenciasDias'] || [30, 42, 60]), 90])].sort((a, b) => a - b);
      const ultima = acuarios[0]?.historial?.find((/** @type {any} */ h) => h.resultado === 'realizado') ?? null;
      return {
        cita: { ...cita, tipoServicio: tipo ? { id: tipo.id, nombre: tipo.nombre, tipo: tipo.tipo } : null, zona: zona ? { id: zona.id, nombre: zona.nombre } : null },
        cliente: cliente ? {
          id: cliente.id, nombre: cliente.nombre, tipo: cliente.tipo, direccion: cita.direccion || cliente.direccion, barrio: cliente.barrio ?? null,
          direccionVerificada: !!cliente.direccionVerificada, telefono: telefonoDe(A, cliente.id),
          clienteDesde: cliente.clienteDesde ?? null,
        } : null,
        acuarios, historialParametros, compras, notas, reporte, productos,
        diasDesdeUltima: ultima ? diferenciaDias(ultima.fecha, diaCivil(ctx.ahora)) : null,
        rangos: aj['reportes.rangosParametros'] ?? null,
        items: aj['reportes.items'] ?? [],
        frecuencias, frecuenciaBase,
        edicionHoras: aj['reportes.edicionHoras'] ?? 24,
      };
    },

    async calendario({ desde, hasta } = {}, ctx) {
      const u = tecnicoDe(ctx);
      const d = desde && esFechaCivil(desde) ? desde : inicioDeSemana(diaCivil(ctx.ahora));
      const h = hasta && esFechaCivil(hasta) && hasta >= d ? hasta : sumarDias(d, 6);
      if (diferenciaDias(d, h) > 62) throw ctx.error('VALIDACION', 'El calendario muestra como máximo dos meses.');
      const citas = citasEntre(ctx.almacen, u.id, d, h).map((c) => visitaParaDia(ctx.almacen, c));
      const disponibilidad = ctx.almacen.consultar('disponibilidad', {
        filtro: (/** @type {any} */ x) => x.tecnicoId === u.id && diaCivil(x.inicio) >= d && diaCivil(x.inicio) <= h,
      }).sort((/** @type {any} */ a, /** @type {any} */ b) => compararInstantes(a.inicio, b.inicio));
      return { desde: d, hasta: h, hoy: diaCivil(ctx.ahora), citas, disponibilidad };
    },
  },

  comandos: {
    async marcarEstado({ citaId, estado, motivo } = {}, ctx) {
      const cita = citaPropia(ctx, citaId);
      if (!ctx.puede('reportes.editar', cita)) throw ctx.error('SIN_PERMISO', 'Solo puedes cambiar tus visitas.');
      const agenda = servicioAgenda(ctx);
      if (!['en-camino', 'en-curso', 'realizada', 'fallida'].includes(estado)) throw ctx.error('VALIDACION', 'Estado de visita no válido.');
      if (estado === 'fallida' && !String(motivo ?? '').trim()) throw ctx.error('VALIDACION', 'Indica por qué no se pudo realizar la visita.');
      const antes = { estado: cita.estado };
      const salida = await ctx.tx(async (/** @type {any} */ t) => {
        if (estado === 'en-camino') {
          const hecha = await agenda.marcarEstado(t, { citaId, estado });
          const m = t.consultar('mensajes', { indice: 'origenId', valor: citaId, filtro: (/** @type {any} */ x) => x.claveEvento === `cita:${citaId}:en-camino`, limite: 1 })[0];
          return { ...hecha, aviso: m ? { estado: m.estado, motivo: m.motivoRetencion ?? m.motivo ?? null } : null };
        }
        if (estado === 'en-curso') {
          const { cita: hecha, reporte } = await agenda.iniciarVisita(t, { citaId });
          return { ...hecha, reporteId: reporte.id };
        }
        if (estado === 'realizada') {
          const { cita: hecha, reporte } = await agenda.cerrarVisita(t, { citaId, resultado: 'realizado' });
          return { ...hecha, reporteId: reporte?.id ?? null };
        }
        // Fallida: el reporte de la visita fallida queda enviado a coordinación (no sale al cliente).
        const texto = String(motivo).trim();
        let rep = reporteDe(t, citaId);
        if (rep && ['enviado', 'entregado'].includes(rep.estado)) throw ctx.error('REGLA', 'El reporte de esta visita ya se envió.');
        if (!rep) rep = agenda.guardarReporte(t, { reporte: { citaId, resultado: 'fallido', motivoFallo: texto, llegadaEn: t.ahora } });
        else rep = agenda.guardarReporte(t, { reporte: { id: rep.id, resultado: 'fallido', motivoFallo: texto } });
        const { cita: hecha } = await agenda.cerrarVisita(t, { citaId, resultado: 'fallido', motivo: texto });
        await agenda.enviarReporte(t, { id: rep.id });
        return { ...hecha, reporteId: rep.id };
      });
      ctx.auditar?.({ antes, despues: { estado: salida.estado, ...(motivo ? { motivo } : {}) }, entidad: 'citas', entidadId: citaId });
      return salida;
    },
  },
});
