// @ts-check
/**
 * Recurso `conversaciones` (PV-11): bandeja omnicanal de ATIA Chat (WhatsApp, Messenger e Instagram)
 * con asistentes simulados (`nucleo/asistente.js`). Toda salida pasa por `servicios.mensajeria`.
 *
 * Estados de la conversación: `abierta` = por atender, `pendiente` = en curso, `cerrada` = resuelta.
 */
import { definirRecurso, paginar } from './base.js';
import { estadoVentana } from '../../nucleo/canal.js';
import { sugerirRespuesta } from '../../nucleo/asistente.js';
import { coincideBusqueda, nombreDePila, rellenarVariables } from '../../nucleo/texto.js';
import { sumarDias } from '../../nucleo/tiempo.js';
import { configAsistente, modoDelCanal, PENDIENTES_DE_SALIDA } from '../servicios/mensajeria.js';

/** Estado de la bandeja → estado guardado. */
export const ESTADO_BANDEJA = { 'por-atender': 'abierta', 'en-curso': 'pendiente', resuelta: 'cerrada' };

/** Lector con la forma de una transacción para usar el servicio en consultas (sin escribir). @param {any} ctx */
export function lector(ctx) {
  const a = ctx.almacen;
  return {
    ahora: ctx.ahora,
    obtener: (/** @type {string} */ c, /** @type {string} */ id) => a.obtener(c, id),
    consultar: (/** @type {string} */ c, /** @type {any} */ o) => a.consultar(c, o),
    contar: (/** @type {string} */ c, /** @type {any} */ o) => a.contar(c, o),
  };
}

/** @param {any} u */
const persona = (u) => (u ? { id: u.id, nombre: u.nombre, iniciales: u.iniciales ?? '', rol: u.rol } : null);

/** Último mensaje visible (sin notas internas) de una conversación. @param {any} almacen @param {string} id */
function ultimoMensaje(almacen, id) {
  const lista = almacen.consultar('mensajes', { indice: 'conversacionId', valor: id, filtro: (/** @type {any} */ m) => m.direccion !== 'interna' && m.estado !== 'cancelado' });
  let ultimo = null;
  for (const m of lista) if (!ultimo || m.creadoEn >= ultimo.creadoEn) ultimo = m;
  return ultimo ? { id: ultimo.id, cuerpo: ultimo.cuerpo, direccion: ultimo.direccion, origen: ultimo.origen, estado: ultimo.estado, tipo: ultimo.tipo, creadoEn: ultimo.creadoEn } : null;
}

/** Conversación con lo que pinta la bandeja. @param {any} ctx @param {any} c */
function resumen(ctx, c) {
  const a = ctx.almacen;
  const cliente = c.clienteId ? a.obtener('clientes', c.clienteId) : null;
  const contacto = a.obtener('contactos', c.contactoId);
  return {
    ...c,
    cliente: cliente ? { id: cliente.id, nombre: cliente.nombre } : null,
    contacto: contacto ? { id: contacto.id, canal: contacto.canal, identificador: contacto.identificador, nombreVisible: contacto.nombreVisible ?? null, telefono: contacto.telefono ?? null } : null,
    asignada: persona(c.asignadaA ? a.obtener('usuarios', c.asignadaA) : null),
    ventana: estadoVentana(c, ctx.ahora),
    ultimoMensaje: ultimoMensaje(a, c.id),
  };
}

/** @param {any} ctx @param {string} id */
function conversacionExistente(ctx, id) {
  const c = ctx.almacen.obtener('conversaciones', id);
  if (!c) throw ctx.error('NO_ENCONTRADO', 'La conversación no existe.');
  return c;
}

/** Valor de 12 meses: facturas menos notas crédito y devoluciones. @param {any} compras @param {string} ahora */
function valor12m(compras, ahora) {
  const desde = sumarDias(ahora, -365);
  let total = 0;
  for (const c of compras) {
    if (c.fecha < desde || c.fecha > ahora) continue;
    total += c.tipoDocumento === 'factura' ? c.total : -Math.abs(c.total);
  }
  return Math.max(0, Math.round(total));
}

/** Contexto del cliente para el panel lateral. @param {any} ctx @param {any} cliente */
function contextoCliente(ctx, cliente) {
  const a = ctx.almacen;
  const verValor = ctx.puede('clientes.ver-valor');
  const compras = a.consultar('compras', { indice: 'clienteId', valor: cliente.id }).filter((/** @type {any} */ c) => c.fecha <= ctx.ahora);
  const facturas = compras.filter((/** @type {any} */ c) => c.tipoDocumento === 'factura').sort((/** @type {any} */ x, /** @type {any} */ y) => (x.fecha < y.fecha ? 1 : -1));
  const ultima = facturas[0] ?? null;
  const productos = ultima ? ultima.lineas.map((/** @type {any} */ l) => a.obtener('productos', l.productoId)?.nombre).filter(Boolean) : [];
  const inscripciones = a.consultar('inscripciones', { indice: 'clienteId', valor: cliente.id, filtro: (/** @type {any} */ i) => i.estado === 'activa' || i.estado === 'pausada' })
    .map((/** @type {any} */ i) => ({ id: i.id, version: i.version, estado: i.estado, pausadaPor: i.pausadaPor ?? null, proximoPasoEn: i.proximoPasoEn ?? null, seguimiento: a.obtener('seguimientos', i.seguimientoId)?.nombre ?? 'Seguimiento' }));
  const proximaCita = a.consultar('citas', { indice: 'clienteId', valor: cliente.id, filtro: (/** @type {any} */ c) => c.inicio >= ctx.ahora && !['cancelada', 'fallida', 'realizada'].includes(c.estado), orden: 'inicio', limite: 1 })[0] ?? null;
  const acuarios = a.consultar('acuarios', { indice: 'clienteId', valor: cliente.id, filtro: (/** @type {any} */ x) => x.activo !== false })
    .map((/** @type {any} */ x) => ({ id: x.id, nombre: x.nombre, tipo: x.tipo, litros: x.litros }));
  return {
    id: cliente.id, nombre: cliente.nombre, etapa: cliente.etapa ?? null, segmento: verValor ? cliente.segmento ?? null : null,
    clienteDesde: cliente.clienteDesde ?? null, consentimientos: cliente.consentimientos, baja: cliente.baja ?? null,
    barrio: cliente.barrio ?? null, etiquetas: cliente.etiquetas ?? [],
    valor12m: verValor ? valor12m(compras, ctx.ahora) : null,
    compras12m: compras.filter((/** @type {any} */ c) => c.tipoDocumento === 'factura' && c.fecha >= sumarDias(ctx.ahora, -365)).length,
    ultimaCompra: ultima ? { id: ultima.id, fecha: ultima.fecha, total: verValor ? ultima.total : null, productos: productos.slice(0, 3) } : null,
    acuarios, inscripciones,
    proximaCita: proximaCita ? { id: proximaCita.id, inicio: proximaCita.inicio, servicio: a.obtener('tiposServicio', proximaCita.tipoServicioId)?.nombre ?? 'Visita' } : null,
  };
}

/** Variables que la tienda suele rellenar, con lo que se sabe del cliente. @param {any} ctx @param {any} cliente @param {any} contacto */
function variablesSugeridas(ctx, cliente, contacto) {
  const tienda = ctx.ajuste('tienda.nombre');
  return {
    nombre: nombreDePila(cliente?.nombre ?? contacto?.nombreVisible ?? '') || '',
    tienda: typeof tienda === 'string' ? tienda : '',
  };
}

/** Marca hecha (o en curso) la tarea abierta «Tomar conversación» de esta conversación. @param {any} t @param {string} conversacionId @param {any} cambio */
function moverTareas(t, conversacionId, cambio) {
  const abiertas = t.consultar('tareas', { filtro: (/** @type {any} */ x) => x.tipo === 'tomar-conversacion' && x.referencia?.id === conversacionId && (x.estado === 'abierta' || x.estado === 'en-curso') });
  for (const x of abiertas) {
    const n = t.actualizar('tareas', x.id, cambio);
    t.emitir('tarea.actualizada', { tareaId: n.id, estado: n.estado, asignadaA: n.asignadaA ?? null });
  }
}

/** Número de mensajes de la conversación (para claves de evento únicas). @param {any} t @param {string} id */
const siguienteN = (t, id) => t.contar('mensajes', { indice: 'conversacionId', valor: id }) + 1;

/** Plantillas con «Retomar una conversación» primero: es la que sirve para contestar fuera de la ventana. @param {any[]} lista */
const paraRetomar = (lista) => [...lista].sort((a, b) => Number(b.clave === 'retomar-conversacion') - Number(a.clave === 'retomar-conversacion'));

/** Lanza REGLA con el motivo legible de una decisión bloqueada. @param {any} ctx @param {any} dec */
function errorDecision(ctx, dec) {
  return ctx.error('REGLA', dec.motivo ?? 'Una regla del canal impide este envío.', { codigo: dec.codigo ?? null, requierePlantilla: !!dec.requierePlantilla });
}

export default definirRecurso('conversaciones', {
  consultas: {
    async listar(entrada = {}, ctx) {
      const f = entrada.filtro || {};
      const yo = ctx.sesion?.usuario?.id ?? null;
      const estado = /** @type {any} */ (ESTADO_BANDEJA)[f.estado] ?? (['abierta', 'pendiente', 'cerrada'].includes(f.estado) ? f.estado : null);
      const a = ctx.almacen;
      const texto = typeof f.texto === 'string' ? f.texto.trim() : '';
      const lista = a.consultar('conversaciones', {
        filtro: (/** @type {any} */ c) => {
          if (estado && c.estado !== estado) return false;
          if (f.alcance === 'mias' && c.asignadaA !== yo) return false;
          if (f.alcance === 'sin-asignar' && c.asignadaA) return false;
          if (f.canal && c.canal !== f.canal) return false;
          if (f.intencion && c.intencion !== f.intencion) return false;
          if (f.clienteId && c.clienteId !== f.clienteId) return false;
          if (texto) {
            const cliente = c.clienteId ? a.obtener('clientes', c.clienteId) : null;
            const contacto = a.obtener('contactos', c.contactoId);
            const pajar = `${cliente?.nombre ?? ''} ${contacto?.nombreVisible ?? ''} ${contacto?.identificador ?? ''} ${contacto?.telefono ?? ''} ${c.resumen ?? ''} ${c.id}`;
            if (!coincideBusqueda(pajar, texto)) return false;
          }
          return true;
        },
        orden: (/** @type {any} */ x, /** @type {any} */ y) => (x.ultimoMensajeEn < y.ultimoMensajeEn ? 1 : x.ultimoMensajeEn > y.ultimoMensajeEn ? -1 : 0),
      });
      const pagina = paginar(lista, entrada);
      return { ...pagina, elementos: pagina.elementos.map((/** @type {any} */ c) => resumen(ctx, c)) };
    },

    async obtener({ id } = {}, ctx) {
      const c = conversacionExistente(ctx, id);
      const a = ctx.almacen;
      const t = lector(ctx);
      const cliente = c.clienteId ? a.obtener('clientes', c.clienteId) : null;
      const contacto = a.obtener('contactos', c.contactoId);
      const ventana = estadoVentana(c, ctx.ahora);
      const config = configAsistente(t);
      const plantillas = a.consultar('plantillas', { filtro: (/** @type {any} */ p) => p.estadoAprobacion === 'aprobada' || p.estadoAprobacion === 'recategorizada', orden: 'nombre' });
      const visibles = a.consultar('mensajes', { indice: 'conversacionId', valor: c.id, filtro: (/** @type {any} */ m) => m.direccion !== 'interna', orden: 'creadoEn' });
      const ultimo = visibles[visibles.length - 1] ?? null;
      const esperaRespuesta = ultimo?.direccion === 'entrante';
      const sugerencia = config.sugerir && esperaRespuesta && ctx.puede('conversaciones.responder')
        ? sugerirRespuesta({ intencion: c.intencion ?? null, cliente, ventanaAbierta: ventana.abierta, plantillas: paraRetomar(plantillas) })
        : null;

      const mensajeria = ctx.servicios.mensajeria;
      /** @type {Record<string, any>} */
      const decisiones = {};
      if (mensajeria && contacto) {
        const base = { conversacionId: c.id, origen: 'manual', esAutomatico: false };
        const dTexto = mensajeria.decidir(t, { ...base, texto: 'respuesta', proposito: 'servicio' });
        decisiones.texto = { resultado: dTexto.resultado, motivo: dTexto.motivo ?? null, codigo: dTexto.codigo ?? null, retenerHasta: dTexto.retenerHasta ?? null, costo: dTexto.costo, categoria: dTexto.categoriaCobro };
        for (const p of plantillas) {
          const d = mensajeria.decidir(t, { ...base, plantillaId: p.id, proposito: p.proposito });
          decisiones[p.id] = { resultado: d.resultado, motivo: d.motivo ?? null, codigo: d.codigo ?? null, retenerHasta: d.retenerHasta ?? null, costo: d.costo, categoria: d.categoriaCobro };
        }
      }

      const otros = c.clienteId
        ? a.consultar('conversaciones', { indice: 'clienteId', valor: c.clienteId, filtro: (/** @type {any} */ x) => x.id !== c.id })
          .map((/** @type {any} */ x) => ({ id: x.id, canal: x.canal, estado: x.estado, ultimoMensajeEn: x.ultimoMensajeEn }))
        : [];
      const equipo = a.consultar('usuarios', { filtro: (/** @type {any} */ u) => u.activo !== false && ['atencion', 'administracion'].includes(u.rol), orden: 'nombre' }).map(persona);
      const tarea = a.consultar('tareas', { filtro: (/** @type {any} */ x) => x.tipo === 'tomar-conversacion' && x.referencia?.id === c.id && (x.estado === 'abierta' || x.estado === 'en-curso'), limite: 1 })[0] ?? null;
      const tieneWhatsapp = cliente ? a.consultar('contactos', { indice: 'clienteId', valor: cliente.id, filtro: (/** @type {any} */ x) => x.canal === 'whatsapp' && !x.sinWhatsapp, limite: 1 })[0] ?? null : null;

      return {
        conversacion: { ...c, asignada: persona(c.asignadaA ? a.obtener('usuarios', c.asignadaA) : null) },
        cliente: cliente ? contextoCliente(ctx, cliente) : null,
        contacto,
        ventana,
        sugerencia: sugerencia ? { ...sugerencia, base: sugerencia.base, ...(sugerencia.plantillaId ? { plantilla: plantillas.find((/** @type {any} */ p) => p.id === sugerencia.plantillaId)?.nombre ?? null } : {}) } : null,
        modoCanal: modoDelCanal(t),
        asistente: config,
        plantillas: plantillas.map((/** @type {any} */ p) => ({ id: p.id, nombre: p.nombre, categoria: p.categoria, proposito: p.proposito, estadoAprobacion: p.estadoAprobacion, cuerpo: p.cuerpo, variables: p.variables, botones: p.botones, encabezado: p.encabezado ?? null, pie: p.pie ?? null })),
        decisiones,
        variables: variablesSugeridas(ctx, cliente, contacto),
        otrasConversaciones: otros,
        equipo,
        tarea: tarea ? { id: tarea.id, estado: tarea.estado, prioridad: tarea.prioridad } : null,
        whatsappDelCliente: tieneWhatsapp ? { contactoId: tieneWhatsapp.id, identificador: tieneWhatsapp.identificador } : null,
      };
    },

    async mensajes({ conversacionId, antesDe, limite = 50 } = {}, ctx) {
      conversacionExistente(ctx, conversacionId);
      const a = ctx.almacen;
      const todos = a.consultar('mensajes', { indice: 'conversacionId', valor: conversacionId, orden: 'creadoEn' })
        .filter((/** @type {any} */ m) => !antesDe || m.creadoEn < antesDe);
      const n = Math.min(200, Math.max(1, Number(limite) || 50));
      const ultimos = todos.slice(-n);
      /** @type {Map<string, string|null>} */
      const nombres = new Map();
      const usuario = (/** @type {string} */ id) => { if (!nombres.has(id)) nombres.set(id, a.obtener('usuarios', id)?.nombre ?? null); return nombres.get(id); };
      return ultimos.map((/** @type {any} */ m) => {
        let seguimientoNombre = null;
        if (m.origen === 'seguimiento' && m.origenId) {
          const ins = a.obtener('inscripciones', m.origenId);
          seguimientoNombre = ins ? a.obtener('seguimientos', ins.seguimientoId)?.nombre ?? null : null;
        }
        return { ...m, autorNombre: m.autorId ? usuario(m.autorId) : null, seguimientoNombre, hayAnteriores: todos.length > ultimos.length };
      });
    },

    async contar(_entrada, ctx) {
      const yo = ctx.sesion?.usuario?.id ?? null;
      let sinAsignar = 0;
      let mias = 0;
      let sinResponder = 0;
      for (const c of ctx.almacen.consultar('conversaciones', { filtro: (/** @type {any} */ x) => x.estado !== 'cerrada' })) {
        if (c.estado === 'abierta') sinResponder += 1;
        if (c.estado === 'abierta' && !c.asignadaA) sinAsignar += 1;
        if (c.asignadaA && c.asignadaA === yo) mias += 1;
      }
      return { sinAsignar, mias, sinResponder };
    },
  },

  comandos: {
    async asignar({ id, usuarioId } = {}, ctx) {
      const yo = ctx.sesion?.usuario?.id ?? null;
      const destino = usuarioId === undefined ? yo : usuarioId;
      return ctx.tx((/** @type {any} */ t) => {
        const c = t.obtener('conversaciones', id);
        if (!c) throw ctx.error('NO_ENCONTRADO', 'La conversación no existe.');
        if (destino) {
          const u = t.obtener('usuarios', destino);
          if (!u || u.activo === false) throw ctx.error('VALIDACION', 'Esa persona no está en el equipo.');
        }
        const nueva = t.actualizar('conversaciones', c.id, { asignadaA: destino ?? null, ...(destino && destino === yo ? { noLeidos: 0 } : {}) });
        if (destino) moverTareas(t, c.id, { asignadaA: destino, estado: 'en-curso' });
        else moverTareas(t, c.id, { asignadaA: null, estado: 'abierta' });
        t.emitir('conversacion.asignada', { conversacionId: c.id, usuarioId: destino ?? null });
        return nueva;
      });
    },

    async cerrar({ id } = {}, ctx) {
      return ctx.tx((/** @type {any} */ t) => {
        const c = t.obtener('conversaciones', id);
        if (!c) throw ctx.error('NO_ENCONTRADO', 'La conversación no existe.');
        if (c.estado === 'cerrada') return c;
        const nueva = t.actualizar('conversaciones', c.id, { estado: 'cerrada', noLeidos: 0 });
        moverTareas(t, c.id, { estado: 'hecha' });
        t.emitir('conversacion.cerrada', { conversacionId: c.id, clienteId: c.clienteId ?? null });
        return nueva;
      });
    },

    async responder({ conversacionId, texto } = {}, ctx) {
      const limpio = typeof texto === 'string' ? texto.trim() : '';
      if (!limpio) throw ctx.error('VALIDACION', 'Escribe la respuesta.');
      if (limpio.length > 4096) throw ctx.error('VALIDACION', 'La respuesta es demasiado larga.');
      const yo = ctx.sesion?.usuario?.id ?? null;
      return ctx.tx(async (/** @type {any} */ t) => {
        const c = t.obtener('conversaciones', conversacionId);
        if (!c) throw ctx.error('NO_ENCONTRADO', 'La conversación no existe.');
        const s = { conversacionId: c.id, texto: limpio, proposito: 'servicio', origen: 'manual', esAutomatico: false, autorId: yo };
        const dec = ctx.servicios.mensajeria.decidir(t, s);
        if (dec.resultado === 'bloquear') throw errorDecision(ctx, dec);
        const m = await ctx.servicios.mensajeria.enviar(t, { ...s, claveEvento: `manual:${c.id}:${siguienteN(t, c.id)}:${t.ahora}` });
        const actual = t.obtener('conversaciones', c.id);
        t.actualizar('conversaciones', c.id, { estado: actual.estado === 'cerrada' ? 'cerrada' : 'pendiente', asignadaA: actual.asignadaA ?? yo, noLeidos: 0 });
        if (!actual.asignadaA && yo) t.emitir('conversacion.asignada', { conversacionId: c.id, usuarioId: yo });
        moverTareas(t, c.id, { estado: 'hecha', asignadaA: actual.asignadaA ?? yo });
        return m;
      });
    },

    async enviarPlantilla({ conversacionId, clienteId, plantillaId, variables = {} } = {}, ctx) {
      if (!plantillaId) throw ctx.error('VALIDACION', 'Elige una plantilla.');
      const yo = ctx.sesion?.usuario?.id ?? null;
      return ctx.tx(async (/** @type {any} */ t) => {
        const p = t.obtener('plantillas', plantillaId);
        if (!p) throw ctx.error('NO_ENCONTRADO', 'La plantilla no existe.');
        const faltan = rellenarVariables(p.cuerpo, variables).faltantes;
        if (faltan.length) throw ctx.error('VALIDACION', `Completa: ${faltan.join(', ')}.`, { faltantes: faltan });
        let conv = conversacionId ? t.obtener('conversaciones', conversacionId) : null;
        if (conversacionId && !conv) throw ctx.error('NO_ENCONTRADO', 'La conversación no existe.');
        /** @type {any} */
        let s;
        if (conv && conv.canal !== 'whatsapp' && conv.clienteId && !estadoVentana(conv, t.ahora).abierta) s = { clienteId: conv.clienteId };
        else if (conv) s = { conversacionId: conv.id, clienteId: conv.clienteId ?? null };
        else s = { clienteId: clienteId ?? null };
        Object.assign(s, { plantillaId: p.id, variables, proposito: p.proposito, origen: 'manual', esAutomatico: false, autorId: yo });
        if (!s.clienteId && !conv) throw ctx.error('VALIDACION', 'Elige a quién enviar la plantilla.');
        const dec = ctx.servicios.mensajeria.decidir(t, s);
        if (dec.resultado === 'bloquear') throw errorDecision(ctx, dec);
        const clave = `plantilla:${conv?.id ?? s.clienteId}:${p.id}:${t.ahora}:${conv ? siguienteN(t, conv.id) : 0}`;
        const m = await ctx.servicios.mensajeria.enviar(t, { ...s, claveEvento: clave });
        if (m.conversacionId) {
          const actual = t.obtener('conversaciones', m.conversacionId);
          t.actualizar('conversaciones', actual.id, { estado: 'pendiente', asignadaA: actual.asignadaA ?? yo, noLeidos: 0 });
          moverTareas(t, actual.id, { estado: 'hecha', asignadaA: actual.asignadaA ?? yo });
        }
        return m;
      });
    },

    async nota({ conversacionId, texto } = {}, ctx) {
      const limpio = typeof texto === 'string' ? texto.trim() : '';
      if (!limpio) throw ctx.error('VALIDACION', 'Escribe la nota.');
      const yo = ctx.sesion?.usuario?.id ?? null;
      return ctx.tx((/** @type {any} */ t) => {
        const c = t.obtener('conversaciones', conversacionId);
        if (!c) throw ctx.error('NO_ENCONTRADO', 'La conversación no existe.');
        const m = t.insertar('mensajes', {
          conversacionId: c.id, clienteId: c.clienteId ?? null, contactoId: c.contactoId, canal: c.canal, direccion: 'interna', tipo: 'nota',
          cuerpo: limpio, estado: 'recibido', motivoRetencion: null, codigoError: null, intentos: 0, categoriaCobro: null, costoEstimado: 0,
          origen: 'manual', origenId: null, autorId: yo, claveEvento: `nota:${c.id}:${siguienteN(t, c.id)}:${t.ahora}`,
          programadoPara: null, enviadoEn: null, entregadoEn: null, leidoEn: null, referenciaExterna: null,
        });
        t.emitir('conversacion.anotada', { conversacionId: c.id, mensajeId: m.id });
        return m;
      });
    },

    async vincularCliente({ conversacionId, clienteId } = {}, ctx) {
      return ctx.tx((/** @type {any} */ t) => {
        const c = t.obtener('conversaciones', conversacionId);
        if (!c) throw ctx.error('NO_ENCONTRADO', 'La conversación no existe.');
        const cliente = t.obtener('clientes', clienteId);
        if (!cliente) throw ctx.error('NO_ENCONTRADO', 'El cliente no existe.');
        const nueva = t.actualizar('conversaciones', c.id, { clienteId: cliente.id });
        const contacto = t.obtener('contactos', c.contactoId);
        if (contacto && contacto.clienteId !== cliente.id) t.actualizar('contactos', contacto.id, { clienteId: cliente.id });
        for (const m of t.consultar('mensajes', { indice: 'conversacionId', valor: c.id, filtro: (/** @type {any} */ x) => x.clienteId !== cliente.id })) {
          t.actualizar('mensajes', m.id, { clienteId: cliente.id });
        }
        t.emitir('identidad.vinculada', { clienteId: cliente.id, contactoId: c.contactoId, modo: 'manual' });
        return nueva;
      });
    },
  },
});

export { PENDIENTES_DE_SALIDA };
