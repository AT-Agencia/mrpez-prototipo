// @ts-check
/**
 * Recurso `reportes` (PV-15; PV-14 dejó la lista y la lectura que usa Servicios › Reportes).
 * `guardar` y `enviar` usan el servicio `agenda`; `subirFoto` usa el conector de archivos (PV-17).
 * `enviar` cierra la visita si seguía abierta y pasa la frecuencia recomendada a la hoja de vida
 * del acuario (`acuario.guardado`).
 *
 * Alertas de un reporte: encuesta «mejorable», visita fallida o algún ítem con observación.
 */
import { definirRecurso, paginar } from './base.js';
import { servicioAgenda, resumenCliente, resumenAcuario, resumenUsuario } from './agenda.js';
import { compararInstantes, sumarMinutos } from '../../nucleo/tiempo.js';

const PENDIENTES = ['borrador', 'pendiente-subida'];

/** Motivos de alerta de un reporte. @param {any} r */
export function alertasDe(r) {
  const lista = [];
  if (r.resultado === 'fallido') lista.push('Visita fallida');
  if (r.encuesta?.respuesta === 'mejorable') lista.push('Encuesta «Mejorable»');
  const obs = (r.checklist || []).filter((/** @type {any} */ c) => !c.ok);
  if (obs.length) lista.push(obs.length === 1 ? `Observación en ${obs[0].item.toLowerCase()}` : `${obs.length} ítems con observación`);
  return lista;
}

/** ¿El reporte está pendiente más allá del plazo? @param {any} r @param {string} ahora @param {number} horas */
export function atrasado(r, ahora, horas) {
  if (!PENDIENTES.includes(r.estado)) return false;
  const base = r.salidaEn ?? r.llegadaEn ?? r.creadoEn;
  return compararInstantes(ahora, sumarMinutos(base, horas * 60)) > 0;
}

/** @param {any} origen @param {any} r @param {string} ahora @param {number} horas */
function paraLista(origen, r, ahora, horas) {
  const cita = origen.obtener('citas', r.citaId);
  const cliente = cita ? origen.obtener('clientes', cita.clienteId) : null;
  const tipo = cita ? origen.obtener('tiposServicio', cita.tipoServicioId) : null;
  return {
    ...r,
    cliente: cliente ? { id: cliente.id, nombre: cliente.nombre } : null,
    cita: cita ? { id: cita.id, inicio: cita.inicio, estado: cita.estado, tipoServicio: tipo?.nombre ?? null } : null,
    acuario: resumenAcuario(r.acuarioId ? origen.obtener('acuarios', r.acuarioId) : null),
    tecnico: resumenUsuario(r.tecnicoId ? origen.obtener('usuarios', r.tecnicoId) : null),
    alertas: alertasDe(r),
    atrasado: atrasado(r, ahora, horas),
  };
}

export default definirRecurso('reportes', {
  consultas: {
    async listar({ filtro = {}, pagina, porPagina } = {}, ctx) {
      const horas = ctx.ajuste('reportes.plazoHoras') ?? 24;
      const propio = ctx.sesion?.rol === 'tecnico' ? ctx.sesion.usuario.id : null;
      const { estado = null, tecnicoId = null, atrasados = false, conAlerta = false, texto = null } = filtro || {};
      const q = texto ? String(texto).toLowerCase() : null;
      const lista = ctx.almacen.consultar('reportes', {
        filtro: (r) => {
          if (propio && r.tecnicoId !== propio) return false;
          if (tecnicoId && r.tecnicoId !== tecnicoId) return false;
          if (estado === 'pendiente' ? !PENDIENTES.includes(r.estado) : estado && r.estado !== estado) return false;
          if (atrasados && !atrasado(r, ctx.ahora, horas)) return false;
          if (conAlerta && !alertasDe(r).length) return false;
          return true;
        },
      }).map((r) => paraLista(ctx.almacen, r, ctx.ahora, horas))
        .filter((r) => !q || String(r.cliente?.nombre ?? '').toLowerCase().includes(q));
      lista.sort((a, b) => compararInstantes(b.cita?.inicio ?? b.creadoEn, a.cita?.inicio ?? a.creadoEn));
      const resultado = paginar(lista, { pagina, porPagina });
      const todos = ctx.almacen.consultar('reportes', { filtro: (r) => !propio || r.tecnicoId === propio });
      return {
        ...resultado,
        conteos: {
          todos: todos.length,
          pendientes: todos.filter((r) => PENDIENTES.includes(r.estado)).length,
          atrasados: todos.filter((r) => atrasado(r, ctx.ahora, horas)).length,
          conAlerta: todos.filter((r) => alertasDe(r).length).length,
        },
      };
    },
    async obtener({ id } = {}, ctx) {
      const r = id ? ctx.almacen.obtener('reportes', id) : null;
      if (!r) throw ctx.error('NO_ENCONTRADO', 'Ese reporte no existe.');
      if (!ctx.puede('servicios.ver', r)) throw ctx.error('SIN_PERMISO');
      const horas = ctx.ajuste('reportes.plazoHoras') ?? 24;
      const cita = ctx.almacen.obtener('citas', r.citaId);
      const cliente = cita ? ctx.almacen.obtener('clientes', cita.clienteId) : null;
      const acuario = r.acuarioId ? ctx.almacen.obtener('acuarios', r.acuarioId) : null;
      const fotos = [...(r.fotos?.antes || []).map((/** @type {string} */ f) => ({ f, momento: 'antes' })), ...(r.fotos?.despues || []).map((/** @type {string} */ f) => ({ f, momento: 'despues' }))]
        .map(({ f, momento }) => {
          const a = ctx.almacen.obtener('archivos', f);
          return a ? { id: a.id, url: a.clave, nombre: a.nombre, momento } : null;
        }).filter(Boolean);
      const productos = (r.productosSugeridos || []).map((/** @type {any} */ p) => {
        const prod = ctx.almacen.obtener('productos', p.productoId);
        return { ...p, nombre: prod?.nombre ?? 'Producto', precio: prod?.precio ?? null };
      });
      // Serie de parámetros del acuario (reportes anteriores) para ver la tendencia.
      const serie = r.acuarioId ? ctx.almacen.consultar('reportes', { indice: 'acuarioId', valor: r.acuarioId, filtro: (x) => x.resultado === 'realizado' && x.parametros && Object.keys(x.parametros).length })
        .map((x) => ({ fecha: (x.salidaEn ?? x.creadoEn).slice(0, 10), parametros: x.parametros, id: x.id }))
        .sort((a, b) => a.fecha.localeCompare(b.fecha)) : [];
      const tipo = cita ? ctx.almacen.obtener('tiposServicio', cita.tipoServicioId) : null;
      return {
        reporte: { ...r, alertas: alertasDe(r), atrasado: atrasado(r, ctx.ahora, horas), productos },
        cita: cita ? { ...cita, tipoServicio: tipo ? { id: tipo.id, nombre: tipo.nombre } : null } : null,
        cliente: resumenCliente(cliente),
        acuario: resumenAcuario(acuario),
        tecnico: resumenUsuario(r.tecnicoId ? ctx.almacen.obtener('usuarios', r.tecnicoId) : null),
        fotos,
        serie,
        rangos: ctx.ajuste('reportes.rangosParametros') ?? null,
        mensajes: ctx.almacen.consultar('mensajes', { indice: 'origenId', valor: r.id, orden: 'creadoEn' }),
        enlace: r.tokenPublico ? `/#/p/reporte/${r.tokenPublico}` : null,
      };
    },
  },
  comandos: {
    async guardar({ reporte, version } = {}, ctx) {
      const agenda = servicioAgenda(ctx);
      const actual = reporte?.id ? ctx.almacen.obtener('reportes', reporte.id) : null;
      const cita = actual ? ctx.almacen.obtener('citas', actual.citaId) : reporte?.citaId ? ctx.almacen.obtener('citas', reporte.citaId) : null;
      if (cita && !ctx.puede('reportes.editar', actual ?? cita)) throw ctx.error('SIN_PERMISO', 'Solo puedes editar los reportes de tus visitas.');
      return ctx.tx((t) => agenda.guardarReporte(t, { reporte, version }));
    },
    /**
     * Foto del antes o del después: la guarda el conector de archivos y queda ligada al reporte.
     * `archivo`: Blob, URL de datos de imagen, ruta de una imagen de la galería de ejemplo o
     * `{src, nombre?, tipo?}`. `idLocal` e `intento` (opcionales) los pone la cola del teléfono: el
     * mismo `idLocal` nunca duplica la foto. Si el almacenamiento no responde, nada cambia y responde
     * `NO_DISPONIBLE` para que el teléfono la conserve y la reintente.
     */
    async subirFoto({ reporteId, momento, archivo, idLocal, intento } = {}, ctx) {
      if (!['antes', 'despues'].includes(momento)) throw ctx.error('VALIDACION', 'Indica si la foto es del antes o del después.');
      const r = reporteId ? ctx.almacen.obtener('reportes', reporteId) : null;
      if (!r) throw ctx.error('NO_ENCONTRADO', 'Ese reporte no existe.');
      if (!ctx.puede('reportes.editar', r)) throw ctx.error('SIN_PERMISO', 'Solo puedes subir fotos a los reportes de tus visitas.');
      const { src, tipo, tamano } = await contenidoFoto(archivo);
      if (!src) throw ctx.error('VALIDACION', 'La foto no se pudo leer. Toma otra o elige una de la galería.');
      const etiqueta = String(idLocal || `${momento}-${(r.fotos?.[momento]?.length ?? 0) + 1}`).replace(/[^a-z0-9-]/gi, '').slice(0, 40);
      // Ya subida con este idLocal: se devuelve la misma.
      const previa = ctx.almacen.consultar('archivos', { filtro: (/** @type {any} */ a) => a.referencia?.id === r.id && a.nombre === `${momento}-${etiqueta}.jpg`, limite: 1 })[0];
      if (previa) return previa;
      return ctx.tx(async (/** @type {any} */ t) => {
        const recibo = await ctx.conectores.ejecutar('archivos', 'subir', {
          nombre: `${momento}-${etiqueta}.jpg`, tipo, tamano, clave: `equipo/reportes/${r.id}/${momento}-${etiqueta}.jpg`,
          referencia: { coleccion: 'reportes', id: r.id },
        }, { clave: `foto:${r.id}:${momento}:${etiqueta}:${Number(intento) || 1}`, t });
        if (recibo.estado !== 'completado') {
          throw ctx.error('NO_DISPONIBLE', 'El almacenamiento de fotos no responde. La foto queda guardada en el teléfono y se sube sola.');
        }
        const archivoId = recibo.datos?.archivoId ?? recibo.referencia;
        const doc = t.actualizar('archivos', archivoId, { clave: src, tamano });
        const actual = t.obtener('reportes', r.id);
        const lista = actual.fotos?.[momento] ?? [];
        if (!lista.includes(archivoId)) {
          const fotos = { antes: actual.fotos?.antes ?? [], despues: actual.fotos?.despues ?? [], [momento]: [...lista, archivoId] };
          const hecho = t.actualizar('reportes', r.id, { fotos });
          t.emitir('reporte.guardado', { reporteId: r.id, citaId: hecho.citaId, estado: hecho.estado });
        }
        return doc;
      });
    },
    async enviar({ id, version } = {}, ctx) {
      const agenda = servicioAgenda(ctx);
      const actual = id ? ctx.almacen.obtener('reportes', id) : null;
      if (actual && !ctx.puede('reportes.editar', actual)) throw ctx.error('SIN_PERMISO', 'Solo puedes enviar los reportes de tus visitas.');
      if (actual && version !== undefined && version !== actual.version) throw ctx.error('CONFLICTO_VERSION');
      return ctx.tx(async (/** @type {any} */ t) => {
        // La visita sigue abierta: enviar el reporte la cierra como realizada (llegada y salida reales).
        const cita = actual ? t.obtener('citas', actual.citaId) : null;
        if (cita && actual.resultado !== 'fallido' && ['en-camino', 'en-curso'].includes(cita.estado) && !['enviado', 'entregado'].includes(actual.estado)) {
          const faltan = agenda.faltantesReporte(actual);
          if (faltan.length) throw ctx.error('VALIDACION', `Antes de enviar, completa ${faltan.join(', ')}.`, { faltan });
          await agenda.cerrarVisita(t, { citaId: cita.id, resultado: 'realizado' });
        }
        const enviado = await agenda.enviarReporte(t, { id });
        // Hoja de vida del acuario: la frecuencia que recomendó el técnico pasa a ser la del acuario.
        const f = enviado.frecuenciaRecomendadaDias;
        if (enviado.resultado === 'realizado' && f && enviado.acuarioId) {
          const acuario = t.obtener('acuarios', enviado.acuarioId);
          if (acuario && acuario.frecuenciaMantenimientoDias !== f) {
            t.actualizar('acuarios', acuario.id, { frecuenciaMantenimientoDias: f });
            t.emitir('acuario.guardado', { acuarioId: acuario.id, clienteId: acuario.clienteId, nuevo: false });
          }
        }
        return enviado;
      });
    },
  },
});

/** Bytes de un Blob en base64 (navegador y Node). @param {Uint8Array} bytes */
function base64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// Galería simulada del teléfono de trabajo: ilustraciones propias del antes y el después.
const GALERIA = /^assets\/ilustraciones\/visitas\/[a-z0-9-]+\.svg$/;
const MAX_FOTO = 3 * 1024 * 1024;

/**
 * Normaliza la foto recibida a una URL que la interfaz pueda pintar.
 * @param {any} archivo @returns {Promise<{src:string|null, tipo:string, tamano:number}>}
 */
async function contenidoFoto(archivo) {
  if (!archivo) return { src: null, tipo: '', tamano: 0 };
  if (typeof Blob !== 'undefined' && archivo instanceof Blob) {
    if (!/^image\//.test(archivo.type) || archivo.size > MAX_FOTO) return { src: null, tipo: '', tamano: 0 };
    const bytes = new Uint8Array(await archivo.arrayBuffer());
    return { src: `data:${archivo.type};base64,${base64(bytes)}`, tipo: archivo.type, tamano: archivo.size };
  }
  const src = typeof archivo === 'string' ? archivo : typeof archivo?.src === 'string' ? archivo.src : null;
  if (!src) return { src: null, tipo: '', tamano: 0 };
  if (GALERIA.test(src)) return { src, tipo: 'image/svg+xml', tamano: Number(archivo?.tamano) || 240 * 1024 };
  const m = /^data:(image\/(?:jpeg|png|webp));base64,[a-z0-9+/=]+$/i.exec(src);
  if (!m || src.length > MAX_FOTO * 1.37) return { src: null, tipo: '', tamano: 0 };
  return { src, tipo: m[1], tamano: Math.round((src.length - src.indexOf(',') - 1) * 0.75) };
}
