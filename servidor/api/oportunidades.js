// @ts-check
/**
 * Recurso `oportunidades` (PV-13): clientes que deberían reponer un consumible (por su ciclo propio o
 * el de la categoría), reactivación, mantenimiento incluido sin usar y productos sugeridos por el
 * técnico. Lista priorizada con la razón calculada hoy, el producto probable y la acción posible.
 *
 * Reglas del núcleo: `oportunidadesDe`, `recompraEsperada`, `cicloRecompra` y `cicloDeCategoria`
 * (`nucleo/segmentos.js`); la decisión del canal de `servicios.mensajeria.decidir`.
 *
 * `actualizar` admite `recordatorio: {plantillaId?}` para enviar el recordatorio por plantilla con el
 * servicio de mensajería (queda contactada si sale o se programa; si una regla lo bloquea, no cambia).
 * Exporta `generarOportunidades` y `convertirPorCompra`, que usa el manejador del módulo.
 */
import { definirRecurso, paginar } from './base.js';
import { cartera } from './clientes.js';
import { lector } from './segmentos.js';
import { oportunidadesDe, cicloRecompra, cicloDeCategoria } from '../../nucleo/segmentos.js';
import { nombreDePila } from '../../nucleo/texto.js';
import { diaCivil, sumarDias, diferenciaDias, compararInstantes, inicioDeSemana } from '../../nucleo/tiempo.js';

/** Plantilla de recordatorio por tipo (clave estable). */
export const PLANTILLA_POR_TIPO = { reposicion: 'reposicion', reactivacion: 'reactivacion', 'producto-sugerido': 'oferta-mensual' };
const ABIERTAS = ['nueva', 'contactada', 'pospuesta'];

/** @param {any} p */
const plantillaPorClave = (origen, clave) => origen.consultar('plantillas', { filtro: (/** @type {any} */ p) => p.clave === clave, limite: 1 })[0] ?? null;

/**
 * Producto que probablemente repondrá: el que más compró de esa categoría.
 * @param {any[]} compras @param {string} categoriaId @param {Map<string, any>} productos
 */
function productoProbable(compras, categoriaId, productos) {
  /** @type {Map<string, {veces:number, ultima:string}>} */
  const veces = new Map();
  for (const c of compras) {
    if ((c.tipoDocumento ?? 'factura') !== 'factura') continue;
    for (const l of c.lineas || []) {
      const p = productos.get(l.productoId);
      if (!p || p.categoriaId !== categoriaId) continue;
      const v = veces.get(p.id) ?? { veces: 0, ultima: c.fecha };
      v.veces += 1;
      if (c.fecha > v.ultima) v.ultima = c.fecha;
      veces.set(p.id, v);
    }
  }
  const mejor = [...veces].sort((a, b) => b[1].veces - a[1].veces || b[1].ultima.localeCompare(a[1].ultima))[0];
  if (!mejor) return null;
  const p = productos.get(mejor[0]);
  return { id: p.id, nombre: p.nombre, precio: p.precio, veces: mejor[1].veces };
}

/**
 * Oportunidad con la razón y la prioridad de hoy.
 * @param {any} ctx @param {any} o @param {{filas:Map<string, any>, productos:Map<string, any>, categorias:Map<string, any>, ajustes:any}} base
 */
function enriquecer(ctx, o, base) {
  const fila = base.filas.get(o.clienteId);
  const cliente = fila?.cliente ?? ctx.almacen.obtener('clientes', o.clienteId);
  const atr = fila?.atributos ?? null;
  const hoy = diaCivil(ctx.ahora);
  let motivo = o.motivo;
  let fechaEsperada = null;
  let ciclo = null;
  let enRiesgo = false;
  // ¿Sigue siendo una oportunidad hoy? (la regla del núcleo decide; las del técnico y el incluido, sí)
  let vigente = true;
  const vivas = atr && (o.tipo === 'reposicion' || o.tipo === 'reactivacion') ? oportunidadesDe(cliente, atr, ctx.ahora, base.ajustes) : [];
  if (o.tipo === 'reposicion' && o.categoriaId && atr?.porCategoria?.[o.categoriaId]) {
    const entrada = atr.porCategoria[o.categoriaId];
    ciclo = cicloRecompra(entrada.fechas, cicloDeCategoria(o.categoriaId, entrada, base.ajustes), base.ajustes);
    const vivo = vivas.find((x) => x.tipo === 'reposicion' && x.categoriaId === o.categoriaId);
    if (vivo) { motivo = vivo.motivo; fechaEsperada = vivo.fecha ?? null; enRiesgo = !!vivo.enRiesgo; }
    else { vigente = false; if (ciclo) fechaEsperada = sumarDias(entrada.ultima, ciclo.dias); }
  } else if (o.tipo === 'reactivacion' && atr?.diasDesdeUltimaCompra != null) {
    motivo = `Lleva ${atr.diasDesdeUltimaCompra} días sin comprar.`;
    vigente = vivas.some((x) => x.tipo === 'reactivacion');
  } else if (o.tipo === 'reposicion' || o.tipo === 'reactivacion') vigente = false;
  const dias = fechaEsperada ? diferenciaDias(hoy, fechaEsperada) : null;
  const compras = fila?.compras ?? [];
  const ultima = [...compras].filter((c) => (c.tipoDocumento ?? 'factura') === 'factura').sort((a, b) => compararInstantes(b.fecha, a.fecha))[0] ?? null;
  const producto = o.productoId ? (() => { const p = base.productos.get(o.productoId); return p ? { id: p.id, nombre: p.nombre, precio: p.precio, veces: 0 } : null; })()
    : o.categoriaId ? productoProbable(compras, o.categoriaId, base.productos) : null;
  let prioridad = 0;
  if (o.tipo === 'incluido-sin-usar') prioridad = 90;
  else if (o.tipo === 'producto-sugerido') prioridad = 75;
  else if (o.tipo === 'reposicion') prioridad = 60 + (enRiesgo ? 15 : 0) + (dias != null ? Math.max(-10, Math.min(15, -dias / 2)) : 0);
  else prioridad = 40 + Math.min(15, (atr?.diasDesdeUltimaCompra ?? 0) / 20);
  prioridad += Math.min(10, (atr?.monto12m ?? 0) / 150000);
  if (o.estado === 'pospuesta' && o.posponerHasta && o.posponerHasta > hoy) prioridad -= 50;
  const categoria = o.categoriaId ? base.categorias.get(o.categoriaId) : null;
  return {
    ...o, motivo, fechaEsperada, diasParaRecompra: dias, enRiesgo, ciclo, prioridad: Math.round(prioridad),
    vigente,
    // «Deberían recomprar esta semana»: reposición cuya fecha esperada cae en la semana en curso (lunes a domingo).
    estaSemana: vigente && o.tipo === 'reposicion' && !!fechaEsperada && fechaEsperada >= inicioDeSemana(hoy) && fechaEsperada <= sumarDias(inicioDeSemana(hoy), 6),
    categoria: categoria ? { id: categoria.id, nombre: categoria.nombre } : null,
    producto,
    cliente: cliente ? { id: cliente.id, nombre: cliente.nombre, barrio: cliente.barrio ?? null, segmento: fila?.segmento ?? null } : null,
    ultimaCompra: ultima ? { id: ultima.id, fecha: ultima.fecha, total: ultima.total, documento: ultima.documento?.canonico ?? null } : null,
    valor12m: ctx.puede('clientes.ver-valor') ? atr?.monto12m ?? null : undefined,
  };
}

/** @param {any} ctx */
function baseDe(ctx) {
  const ajustes = ctx.ajustes();
  const { filas } = cartera(ctx.almacen, ctx.ahora, ajustes);
  return {
    filas, ajustes,
    productos: new Map(ctx.almacen.consultar('productos').map((/** @type {any} */ p) => [p.id, p])),
    categorias: new Map(ctx.almacen.consultar('categorias').map((/** @type {any} */ c) => [c.id, c])),
  };
}

/** Estado visible: una pospuesta cuyo plazo llegó vuelve a «por atender». @param {any} o @param {string} hoy */
const porAtender = (o, hoy) => o.estado === 'nueva' || (o.estado === 'pospuesta' && (!o.posponerHasta || o.posponerHasta <= hoy));

/**
 * ¿La regla del núcleo la sigue considerando oportunidad hoy? Una reposición que ya se pasó un ciclo
 * entero o una reactivación de hace meses salen de «por atender» (el cliente queda en su segmento).
 * @param {any} o @param {{filas:Map<string, any>, ajustes:any}} base @param {string} ahora @param {Map<string, any[]>} memo
 */
function sigueVigente(o, base, ahora, memo) {
  if (o.tipo !== 'reposicion' && o.tipo !== 'reactivacion') return true;
  const fila = base.filas.get(o.clienteId);
  if (!fila) return false;
  if (!memo.has(o.clienteId)) memo.set(o.clienteId, oportunidadesDe(fila.cliente, fila.atributos, ahora, base.ajustes));
  const vivas = /** @type {any[]} */ (memo.get(o.clienteId));
  return o.tipo === 'reactivacion' ? vivas.some((x) => x.tipo === 'reactivacion') : vivas.some((x) => x.tipo === 'reposicion' && x.categoriaId === o.categoriaId);
}

/** Variables del recordatorio. @param {any} plantilla @param {any} e */
function variablesRecordatorio(plantilla, e) {
  /** @type {Record<string, string>} */
  const v = { nombre: nombreDePila(e.cliente?.nombre ?? '') };
  if ((plantilla?.variables || []).includes('categoria')) v.categoria = (e.producto?.nombre ?? e.categoria?.nombre ?? 'tu producto').toLowerCase();
  for (const n of plantilla?.variables || []) if (v[n] == null) v[n] = '';
  return v;
}

/**
 * Crea las oportunidades nuevas del día: reposición y reactivación con las reglas del núcleo, sin
 * duplicar las abiertas ni repetir las cerradas en los últimos 30 días.
 * @param {any} t @param {any} almacen @param {string} ahora @param {Record<string, any>} ajustes
 */
export function generarOportunidades(t, almacen, ahora, ajustes) {
  const { filas } = cartera(almacen, ahora, ajustes);
  const consumibles = new Set(t.consultar('categorias').filter((/** @type {any} */ c) => c.consumible).map((/** @type {any} */ c) => c.id));
  const hoy = diaCivil(ahora);
  const limite = sumarDias(hoy, -40);
  const existentes = new Map();
  for (const o of t.consultar('oportunidades')) {
    const k = `${o.clienteId}|${o.tipo}|${o.categoriaId ?? ''}`;
    const vigente = ABIERTAS.includes(o.estado) || diferenciaDias(diaCivil(o.actualizadoEn), hoy) <= 30;
    if (vigente) existentes.set(k, o);
  }
  let creadas = 0;
  for (const f of filas.values()) {
    if (f.cliente.baja === 'todo') continue;
    for (const o of oportunidadesDe(f.cliente, f.atributos, ahora, ajustes)) {
      if (o.tipo === 'reposicion' && o.fecha && o.fecha < limite) continue;
      if (o.tipo === 'reposicion' && o.categoriaId && consumibles && !consumibles.has(o.categoriaId)) continue;
      if (o.tipo === 'reactivacion' && f.atributos.diasDesdeUltimaCompra > 150) continue;
      const k = `${f.cliente.id}|${o.tipo}|${o.categoriaId ?? ''}`;
      if (existentes.has(k)) continue;
      const nueva = t.insertar('oportunidades', { clienteId: f.cliente.id, tipo: o.tipo, categoriaId: o.categoriaId ?? null, productoId: null, motivo: o.motivo, valorEstimado: o.valorEstimado ?? null, estado: 'nueva', asignadaA: null, posponerHasta: null });
      existentes.set(k, nueva);
      t.emitir('oportunidad.creada', { oportunidadId: nueva.id, clienteId: nueva.clienteId, tipo: nueva.tipo });
      creadas += 1;
    }
  }
  // Las pospuestas cuyo plazo llegó vuelven a estar por atender.
  for (const o of t.consultar('oportunidades', { indice: 'estado', valor: 'pospuesta' })) {
    if (o.posponerHasta && o.posponerHasta <= hoy) {
      t.actualizar('oportunidades', o.id, { estado: 'nueva', posponerHasta: null });
      t.emitir('oportunidad.actualizada', { oportunidadId: o.id, estado: 'nueva' });
    }
  }
  return creadas;
}

/**
 * Una compra del cliente convierte sus oportunidades abiertas de reposición de esas categorías
 * (y la de reactivación).
 * @param {any} t @param {any} compra
 */
export function convertirPorCompra(t, compra) {
  if (!compra?.clienteId || compra.ventaMostrador || (compra.tipoDocumento ?? 'factura') !== 'factura') return 0;
  const categorias = new Set((compra.lineas || []).map((/** @type {any} */ l) => l.categoriaId ?? t.obtener('productos', l.productoId)?.categoriaId).filter(Boolean));
  let n = 0;
  for (const o of t.consultar('oportunidades', { indice: 'clienteId', valor: compra.clienteId })) {
    if (!ABIERTAS.includes(o.estado)) continue;
    const aplica = o.tipo === 'reactivacion' || ((o.tipo === 'reposicion' || o.tipo === 'producto-sugerido') && o.categoriaId && categorias.has(o.categoriaId));
    if (!aplica) continue;
    t.actualizar('oportunidades', o.id, { estado: 'convertida', compraId: compra.id, convertidaEn: compra.fecha });
    t.emitir('oportunidad.actualizada', { oportunidadId: o.id, estado: 'convertida' });
    n += 1;
  }
  return n;
}

export default definirRecurso('oportunidades', {
  consultas: {
    async listar({ filtro = {}, ...pag }, ctx) {
      const hoy = diaCivil(ctx.ahora);
      const base = baseDe(ctx);
      let lista = ctx.almacen.consultar('oportunidades');
      // Reposición solo de consumibles (alimento, acondicionador, filtrante…): lo demás no se «acaba».
      lista = lista.filter((o) => o.tipo !== 'reposicion' || !o.categoriaId || base.categorias.get(o.categoriaId)?.consumible);
      if (filtro.tipo) lista = lista.filter((o) => o.tipo === filtro.tipo);
      if (filtro.categoriaId) lista = lista.filter((o) => o.categoriaId === filtro.categoriaId);
      if (filtro.clienteId) lista = lista.filter((o) => o.clienteId === filtro.clienteId);
      const estado = filtro.estado ?? 'por-atender';
      const memo = new Map();
      if (estado === 'por-atender') lista = lista.filter((o) => porAtender(o, hoy) && sigueVigente(o, base, ctx.ahora, memo));
      else if (estado === 'cerradas') lista = lista.filter((o) => o.estado === 'convertida' || o.estado === 'descartada');
      else if (estado === 'pospuesta') lista = lista.filter((o) => o.estado === 'pospuesta' && o.posponerHasta && o.posponerHasta > hoy);
      else if (estado !== 'todas') lista = lista.filter((o) => o.estado === estado);
      let ricas = lista.map((o) => enriquecer(ctx, o, base));
      if (filtro.semana) ricas = ricas.filter((o) => o.estaSemana);
      ricas.sort((a, b) => b.prioridad - a.prioridad || a.id.localeCompare(b.id));
      const pagina = paginar(ricas, pag);
      // Decisión del canal para el recordatorio de cada fila de la página.
      const t = lector(ctx);
      const mensajeria = ctx.servicios.mensajeria;
      const elementos = pagina.elementos.map((e) => {
        const clave = /** @type {any} */ (PLANTILLA_POR_TIPO)[e.tipo];
        const plantilla = clave ? plantillaPorClave(ctx.almacen, clave) : null;
        if (!plantilla || !mensajeria) return { ...e, recordatorio: null };
        const d = mensajeria.decidir(t, { clienteId: e.clienteId, plantillaId: plantilla.id, proposito: 'promociones', origen: 'manual', esAutomatico: false });
        const v = variablesRecordatorio(plantilla, e);
        return {
          ...e,
          recordatorio: {
            plantillaId: plantilla.id, plantilla: plantilla.nombre, cuerpo: plantilla.cuerpo.replace(/\{\{(\w+)\}\}/g, (/** @type {string} */ _m, /** @type {string} */ k) => v[k] ?? ''),
            resultado: d.resultado, motivo: d.motivo ?? null, codigo: d.codigo ?? null, retenerHasta: d.retenerHasta ?? null, costo: d.costo ?? 0,
          },
        };
      });
      const todas = ctx.almacen.consultar('oportunidades').filter((o) => o.tipo !== 'reposicion' || !o.categoriaId || base.categorias.get(o.categoriaId)?.consumible);
      const conteos = {
        'por-atender': todas.filter((o) => porAtender(o, hoy) && sigueVigente(o, base, ctx.ahora, memo)).length,
        contactada: todas.filter((o) => o.estado === 'contactada').length,
        pospuesta: todas.filter((o) => o.estado === 'pospuesta' && o.posponerHasta && o.posponerHasta > hoy).length,
        cerradas: todas.filter((o) => o.estado === 'convertida' || o.estado === 'descartada').length,
      };
      const categorias = [...new Set(todas.map((o) => o.categoriaId).filter(Boolean))].map((id) => ({ id, nombre: base.categorias.get(id)?.nombre ?? id }));
      return { ...pagina, elementos, conteos, categorias };
    },
    async contar(_e, ctx) {
      const hoy = diaCivil(ctx.ahora);
      const base = baseDe(ctx);
      const memo = new Map();
      const abiertas = ctx.almacen.consultar('oportunidades').filter((o) => porAtender(o, hoy) && (o.tipo !== 'reposicion' || !o.categoriaId || base.categorias.get(o.categoriaId)?.consumible) && sigueVigente(o, base, ctx.ahora, memo));
      /** @type {Record<string, number>} */
      const porTipo = {};
      for (const o of abiertas) porTipo[o.tipo] = (porTipo[o.tipo] ?? 0) + 1;
      return { nuevas: abiertas.length, porTipo };
    },
  },
  comandos: {
    async actualizar({ id, estado, motivo, posponerHasta, recordatorio, version }, ctx) {
      const validos = ['nueva', 'contactada', 'convertida', 'descartada', 'pospuesta'];
      if (!validos.includes(estado)) throw ctx.error('VALIDACION', 'Estado no válido.');
      if (estado === 'descartada' && !String(motivo ?? '').trim()) throw ctx.error('VALIDACION', 'Cuéntanos por qué la descartas.');
      if (estado === 'pospuesta' && !(posponerHasta && posponerHasta > diaCivil(ctx.ahora))) throw ctx.error('VALIDACION', 'Elige una fecha posterior a hoy.');
      const base = recordatorio ? baseDe(ctx) : null;
      return ctx.tx(async (/** @type {any} */ t) => {
        const o = t.obtener('oportunidades', id);
        if (!o) throw ctx.error('NO_ENCONTRADO', 'No encontramos esa oportunidad.');
        /** @type {Record<string, any>} */
        const parche = { estado, motivoCierre: estado === 'descartada' ? String(motivo).trim() : o.motivoCierre ?? null, posponerHasta: estado === 'pospuesta' ? posponerHasta : null, asignadaA: o.asignadaA ?? ctx.sesion?.usuario?.id ?? null };
        let mensaje = null;
        if (recordatorio) {
          const e = enriquecer(ctx, o, /** @type {any} */ (base));
          const clave = /** @type {any} */ (PLANTILLA_POR_TIPO)[o.tipo];
          const plantilla = recordatorio.plantillaId ? t.obtener('plantillas', recordatorio.plantillaId) : plantillaPorClave(t, clave);
          if (!plantilla) throw ctx.error('REGLA', 'No hay una plantilla de recordatorio para este tipo de oportunidad.');
          const n = (o.recordatorios ?? 0) + 1;
          mensaje = await ctx.servicios.mensajeria.enviar(t, {
            clienteId: o.clienteId, plantillaId: plantilla.id, variables: variablesRecordatorio(plantilla, e), proposito: 'promociones',
            origen: 'manual', esAutomatico: false, origenId: o.id, autorId: ctx.sesion?.usuario?.id ?? null, claveEvento: `oportunidad:${o.id}:${n}`,
          });
          if (mensaje?.bloqueado) throw ctx.error('REGLA', mensaje.motivo ?? 'Una regla del canal impide enviar el recordatorio.');
          parche.recordatorios = n;
          parche.ultimoRecordatorio = { mensajeId: mensaje.id, en: t.ahora, estado: mensaje.estado, programadoPara: mensaje.programadoPara ?? null };
        }
        const nueva = t.actualizar('oportunidades', id, parche, version);
        ctx.auditar({ entidad: 'oportunidades', entidadId: id, antes: { estado: o.estado }, despues: { estado: nueva.estado }, motivo: parche.motivoCierre ?? null });
        t.emitir('oportunidad.actualizada', { oportunidadId: id, estado });
        return { ...nueva, mensaje };
      });
    },
    async crearTareas({ ids }, ctx) {
      if (!Array.isArray(ids) || !ids.length) throw ctx.error('VALIDACION', 'Elige al menos una oportunidad.');
      const base = baseDe(ctx);
      return ctx.tx((/** @type {any} */ t) => {
        let tareas = 0;
        for (const id of ids) {
          const o = t.obtener('oportunidades', id);
          if (!o) continue;
          const e = enriquecer(ctx, o, base);
          const titulo = o.tipo === 'reposicion' ? `Ofrecer reposición de ${(e.producto?.nombre ?? e.categoria?.nombre ?? 'consumibles').toLowerCase()} a ${e.cliente?.nombre}`
            : o.tipo === 'reactivacion' ? `Llamar a ${e.cliente?.nombre}: hace tiempo no compra`
              : o.tipo === 'incluido-sin-usar' ? `Ofrecer el mantenimiento incluido a ${e.cliente?.nombre}`
                : `Ofrecer ${(e.producto?.nombre ?? 'el producto sugerido').toLowerCase()} a ${e.cliente?.nombre}`;
          const tarea = ctx.servicios.tareas.crear(t, { tipo: 'oportunidad', titulo, detalle: e.motivo, clienteId: o.clienteId, referencia: { coleccion: 'oportunidades', id: o.id }, rolDestino: 'atencion', prioridad: e.enRiesgo || o.tipo === 'incluido-sin-usar' ? 'alta' : 'media', venceEn: `${sumarDias(diaCivil(ctx.ahora), 2)}T18:00:00-05:00` });
          if (tarea) tareas += 1;
        }
        ctx.auditar({ accion: 'oportunidades.crearTareas', entidad: 'oportunidades', entidadId: ids[0], antes: null, despues: { tareas, oportunidades: ids.length } });
        return { tareas };
      });
    },
  },
});
