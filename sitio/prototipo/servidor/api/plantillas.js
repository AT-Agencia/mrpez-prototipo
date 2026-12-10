// @ts-check
/**
 * Recurso `plantillas` (PV-11): biblioteca de plantillas de WhatsApp con revisión simulada.
 *
 * - `guardar` crea o edita; si cambia el contenido (texto, categoría, botones, encabezado o pie) la
 *   plantilla vuelve a borrador y sube su `edicion`.
 * - `enviarARevision` la deja «en revisión»; WhatsApp responde con el reloj simulado (20–120 min) por
 *   el webhook `actualizacion_plantilla` del conector ATIA (tarea `mensajeria.revisionPlantilla`).
 * - `evaluarPlantilla` decide el resultado de la revisión con reglas visibles: texto corto o que empieza
 *   o termina en variable → rechazada; utilidad con lenguaje promocional → recategorizada a publicidad.
 */
import { definirRecurso, paginar } from './base.js';
import { normalizarTexto, coincideBusqueda } from '../../nucleo/texto.js';
import { crearAzar } from '../../nucleo/azar.js';
import { sumarMinutos } from '../../nucleo/tiempo.js';

const VARIABLE = /\{\{\s*([\p{L}\p{N}_.-]+)\s*\}\}/gu;
const PROMOCIONAL = /(descuento|oferta|promocion|promo |gratis|rebaja|aprovecha|black friday|\d+\s?%|bono|2x1|cupon)/;
const LIMITES = { nombre: 60, cuerpo: 1024, boton: 25, botones: 3, pie: 60, encabezado: 60 };

/** Variables `{{nombre}}` del cuerpo, sin repetir y en orden. @param {string} cuerpo */
export function variablesDe(cuerpo) {
  const vistas = [];
  for (const m of String(cuerpo ?? '').matchAll(VARIABLE)) if (!vistas.includes(m[1])) vistas.push(m[1]);
  return vistas;
}

/**
 * Resultado de la revisión simulada de WhatsApp.
 * @param {any} p
 * @returns {{estado: 'aprobada'|'rechazada'|'recategorizada', motivo: string|null}}
 */
export function evaluarPlantilla(p) {
  const cuerpo = String(p?.cuerpo ?? '').trim();
  const sinVariables = cuerpo.replace(VARIABLE, '').replace(/\s+/g, ' ').trim();
  if (sinVariables.length < 20) return { estado: 'rechazada', motivo: 'El texto es demasiado corto: WhatsApp necesita entender de qué trata el mensaje sin las variables.' };
  if (/^\{\{/.test(cuerpo) || /\}\}[.!?]?$/.test(cuerpo)) return { estado: 'rechazada', motivo: 'WhatsApp no acepta plantillas que empiezan o terminan con una variable. Añade texto antes o después.' };
  if (p.categoria === 'utilidad' && PROMOCIONAL.test(` ${normalizarTexto(cuerpo)} `)) {
    return { estado: 'recategorizada', motivo: 'WhatsApp la aprobó como publicidad porque el texto incluye una promoción. Se cobra y se envía como publicidad.' };
  }
  return { estado: 'aprobada', motivo: null };
}

/** Uso de cada plantilla en los mensajes (veces y último envío). @param {any} almacen */
function usosPorPlantilla(almacen) {
  /** @type {Map<string, {usos:number, ultimoUso:string|null}>} */
  const mapa = new Map();
  for (const m of almacen.consultar('mensajes', { filtro: (/** @type {any} */ x) => !!x.plantillaId && x.direccion === 'saliente' })) {
    const u = mapa.get(m.plantillaId) ?? { usos: 0, ultimoUso: null };
    if (m.estado !== 'cancelado') u.usos += 1;
    const cuando = m.enviadoEn || m.creadoEn;
    if (!u.ultimoUso || cuando > u.ultimoUso) u.ultimoUso = cuando;
    mapa.set(m.plantillaId, u);
  }
  return mapa;
}

/** @param {any} ctx @param {string} mensaje */
const invalida = (ctx, mensaje) => ctx.error('VALIDACION', mensaje);

/**
 * Valida y normaliza el contenido editable.
 * @param {any} ctx @param {any} e
 */
function normalizar(ctx, e) {
  const nombre = String(e.nombre ?? '').trim();
  const cuerpo = String(e.cuerpo ?? '').trim();
  if (!nombre) throw invalida(ctx, 'Ponle un nombre a la plantilla.');
  if (nombre.length > LIMITES.nombre) throw invalida(ctx, `El nombre admite hasta ${LIMITES.nombre} caracteres.`);
  if (!cuerpo) throw invalida(ctx, 'Escribe el texto del mensaje.');
  if (cuerpo.length > LIMITES.cuerpo) throw invalida(ctx, `El texto admite hasta ${LIMITES.cuerpo} caracteres.`);
  if (!['marketing', 'utilidad'].includes(e.categoria)) throw invalida(ctx, 'Elige si es de utilidad o de publicidad.');
  const proposito = e.proposito === 'promociones' || e.categoria === 'marketing' ? 'promociones' : 'servicio';
  const botones = (Array.isArray(e.botones) ? e.botones : []).map((/** @type {any} */ b) => ({
    tipo: b.tipo === 'enlace' ? 'enlace' : 'respuesta', texto: String(b.texto ?? '').trim(), ...(b.tipo === 'enlace' ? { valor: String(b.valor ?? '').trim() } : {}),
  })).filter((/** @type {any} */ b) => b.texto);
  if (botones.length > LIMITES.botones) throw invalida(ctx, `WhatsApp admite hasta ${LIMITES.botones} botones.`);
  for (const b of botones) {
    if (b.texto.length > LIMITES.boton) throw invalida(ctx, `El botón «${b.texto}» supera los ${LIMITES.boton} caracteres.`);
    if (b.tipo === 'enlace' && !b.valor) throw invalida(ctx, `El botón «${b.texto}» necesita un enlace.`);
  }
  const pie = String(e.pie ?? '').trim() || null;
  if (pie && pie.length > LIMITES.pie) throw invalida(ctx, `El pie admite hasta ${LIMITES.pie} caracteres.`);
  const encabezadoTexto = String(e.encabezado?.valor ?? '').trim();
  const encabezado = encabezadoTexto ? { tipo: 'texto', valor: encabezadoTexto.slice(0, LIMITES.encabezado) } : null;
  return { nombre, cuerpo, categoria: e.categoria, proposito, botones, pie, encabezado, variables: variablesDe(cuerpo), idioma: 'es_CO' };
}

/** @param {any} a @param {any} b */
const mismoContenido = (a, b) => a.cuerpo === b.cuerpo && a.categoria === b.categoria && (a.pie ?? null) === (b.pie ?? null)
  && JSON.stringify(a.encabezado ?? null) === JSON.stringify(b.encabezado ?? null) && JSON.stringify(a.botones ?? []) === JSON.stringify(b.botones ?? []);

const ORDEN_ESTADO = { 'en-revision': 0, rechazada: 1, borrador: 2, pausada: 3, recategorizada: 4, aprobada: 5 };

export default definirRecurso('plantillas', {
  consultas: {
    async listar(entrada = {}, ctx) {
      const f = entrada.filtro || {};
      const usos = usosPorPlantilla(ctx.almacen);
      const lista = ctx.almacen.consultar('plantillas', {
        filtro: (/** @type {any} */ p) => (!f.estado || p.estadoAprobacion === f.estado)
          && (!f.categoria || p.categoria === f.categoria)
          && (!f.proposito || p.proposito === f.proposito)
          && (!f.texto || coincideBusqueda(`${p.nombre} ${p.cuerpo}`, f.texto)),
      }).map((/** @type {any} */ p) => ({ ...p, edicion: p.edicion ?? 1, usos: usos.get(p.id)?.usos ?? 0, ultimoUso: usos.get(p.id)?.ultimoUso ?? null }));
      const orden = entrada.orden ?? 'estado';
      lista.sort((/** @type {any} */ a, /** @type {any} */ b) => {
        if (orden === 'usos') return b.usos - a.usos || a.nombre.localeCompare(b.nombre, 'es');
        if (orden === 'nombre') return a.nombre.localeCompare(b.nombre, 'es');
        return (/** @type {any} */ (ORDEN_ESTADO)[a.estadoAprobacion] ?? 9) - (/** @type {any} */ (ORDEN_ESTADO)[b.estadoAprobacion] ?? 9) || b.actualizadoEn.localeCompare(a.actualizadoEn);
      });
      return paginar(lista, { porPagina: 100, ...entrada });
    },
    async obtener({ id }, ctx) {
      const p = ctx.almacen.obtener('plantillas', id);
      if (!p) throw ctx.error('NO_ENCONTRADO', 'La plantilla no existe.');
      const u = usosPorPlantilla(ctx.almacen).get(id);
      const revision = ctx.almacen.consultar('tareasProgramadas', { indice: 'estado', valor: 'pendiente', filtro: (/** @type {any} */ x) => x.tipo === 'mensajeria.revisionPlantilla' && x.datos?.plantillaId === id, limite: 1 })[0];
      return { ...p, edicion: p.edicion ?? 1, usos: u?.usos ?? 0, ultimoUso: u?.ultimoUso ?? null, respuestaEsperadaEn: p.estadoAprobacion === 'en-revision' ? revision?.ejecutarEn ?? null : null };
    },
  },
  comandos: {
    async guardar({ plantilla, version } = {}, ctx) {
      if (!plantilla || typeof plantilla !== 'object') throw invalida(ctx, 'Faltan los datos de la plantilla.');
      const datos = normalizar(ctx, plantilla);
      return ctx.tx((/** @type {any} */ t) => {
        if (!plantilla.id) {
          const nueva = t.insertar('plantillas', { ...datos, estadoAprobacion: 'borrador', motivoRechazo: null, calidad: 'sin-datos', edicion: 1 });
          t.emitir('plantilla.estado-cambiado', { plantillaId: nueva.id, de: 'borrador', a: 'borrador', motivo: 'Plantilla creada' });
          return nueva;
        }
        const actual = t.obtener('plantillas', plantilla.id);
        if (!actual) throw ctx.error('NO_ENCONTRADO', 'La plantilla no existe.');
        const cambiaContenido = !mismoContenido(actual, datos);
        const parche = cambiaContenido
          ? { ...datos, estadoAprobacion: 'borrador', motivoRechazo: null, edicion: (actual.edicion ?? 1) + 1 }
          : { nombre: datos.nombre };
        const nueva = t.actualizar('plantillas', actual.id, parche, version);
        t.emitir('plantilla.estado-cambiado', { plantillaId: actual.id, de: actual.estadoAprobacion, a: nueva.estadoAprobacion, motivo: cambiaContenido ? 'Contenido editado' : null });
        return nueva;
      });
    },
    async enviarARevision({ id } = {}, ctx) {
      return ctx.tx((/** @type {any} */ t) => {
        const p = t.obtener('plantillas', id);
        if (!p) throw ctx.error('NO_ENCONTRADO', 'La plantilla no existe.');
        if (p.estadoAprobacion === 'en-revision') throw ctx.error('REGLA', 'La plantilla ya está en revisión.');
        if (p.estadoAprobacion === 'aprobada' || p.estadoAprobacion === 'recategorizada') throw ctx.error('REGLA', 'La plantilla ya está aprobada. Edítala para enviar una versión nueva.');
        const edicion = p.edicion ?? 1;
        const minutos = crearAzar(`revision|${p.id}|${edicion}`).entero(20, 120);
        const nueva = t.actualizar('plantillas', p.id, { estadoAprobacion: 'en-revision', motivoRechazo: null, enviadaARevisionEn: t.ahora });
        ctx.planificador.programar(t, { tipo: 'mensajeria.revisionPlantilla', ejecutarEn: sumarMinutos(t.ahora, minutos), clave: `revision:${p.id}:${edicion}:${t.ahora}`, datos: { plantillaId: p.id, edicion } });
        t.emitir('plantilla.estado-cambiado', { plantillaId: p.id, de: p.estadoAprobacion, a: 'en-revision', motivo: null });
        return nueva;
      });
    },
  },
});
