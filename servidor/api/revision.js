// @ts-check
/**
 * Recurso `revision` (PV-10): cola única «Revisión de datos». Cada caso trae su referencia y sus
 * candidatos con la evidencia para compararlos lado a lado, y las acciones que la sesión puede usar.
 *
 * Resoluciones: vincular, crear-cliente, venta-mostrador, fusionar (solo Administración), separar
 * (dos fichas que comparten celular son personas distintas: el celular queda como compartido),
 * corregir (teléfono o dirección) y descartar.
 */
import { definirRecurso, paginar } from './base.js';
import { cartera, crearClienteEn, fusionarEn, raizDe, telefonoPrincipal } from './clientes.js';
import { normalizarTelefono } from '../../nucleo/conciliacion.js';
import { nivelConsentimiento } from '../../nucleo/canal.js';
import { compararInstantes } from '../../nucleo/tiempo.js';

/** Acciones posibles por tipo de caso (antes de aplicar permisos). */
const ACCIONES = {
  'identidad-dudosa': ['vincular', 'crear-cliente', 'venta-mostrador', 'descartar'],
  duplicado: ['fusionar', 'separar', 'descartar'],
  'telefono-invalido': ['corregir', 'descartar'],
  'direccion-por-verificar': ['corregir', 'descartar'],
  'cumpleanos-sin-vincular': ['vincular', 'descartar'],
  'conversacion-sin-cliente': ['vincular', 'crear-cliente', 'descartar'],
  'nota-credito-sin-factura': ['descartar'],
  'estructura-cambiada': ['descartar'],
  'venta-antigua': ['vincular', 'descartar'],
};

/** Ficha resumida de un cliente para comparar. @param {any} ctx @param {string} id @param {any} datosCartera */
function fichaComparable(ctx, id, datosCartera) {
  const a = ctx.almacen;
  const raiz = raizDe(a, id);
  const c = a.obtener('clientes', raiz);
  if (!c) return null;
  const fila = datosCartera.filas.get(raiz);
  const contactos = fila?.contactos ?? a.consultar('contactos', { indice: 'clienteId', valor: raiz });
  const verValor = ctx.puede('clientes.ver-valor');
  return {
    id: c.id, nombre: c.nombre, tipo: c.tipo,
    documento: c.documento ? `${c.documento.tipo} ${c.documento.numero}` : null,
    telefono: telefonoPrincipal(contactos),
    contactos: contactos.map((x) => ({ id: x.id, canal: x.canal, identificador: x.identificador, compartido: x.compartido, verificado: x.verificado })),
    barrio: c.barrio ?? null, direccion: c.direccion ?? null,
    clienteDesde: c.clienteDesde ?? null, origen: c.origen,
    compras: fila?.atributos.frecuenciaTotal ?? 0, ultimaCompra: fila?.atributos.ultimaCompra ?? null,
    valor12m: verValor ? fila?.atributos.monto12m ?? 0 : undefined,
    acuarios: fila?.acuarios.length ?? 0, etapa: fila?.etapa ?? null,
    consentimientos: { servicio: nivelConsentimiento(c, 'servicio'), promociones: nivelConsentimiento(c, 'promociones') },
  };
}

/** Detalle de lo que el caso referencia. @param {any} ctx @param {any} caso @param {any} datosCartera */
function detalleReferencia(ctx, caso, datosCartera) {
  const a = ctx.almacen;
  const { coleccion, id } = caso.referencia || {};
  const reg = coleccion && id ? a.obtener(coleccion, id) : null;
  if (!reg) return { tipo: 'desconocido' };
  if (coleccion === 'compras') {
    const productos = new Map(a.consultar('productos').map((p) => [p.id, p.nombre]));
    return {
      tipo: 'compra', id: reg.id, documento: reg.documento.canonico, fecha: reg.fecha, total: reg.total, vendedor: reg.vendedor ?? null,
      productos: (reg.lineas || []).map((l) => `${l.cantidad} × ${productos.get(l.productoId) ?? 'Producto'}`),
      clienteActual: reg.clienteId ? { id: reg.clienteId, nombre: a.obtener('clientes', reg.clienteId)?.nombre ?? null } : null,
      ventaMostrador: reg.ventaMostrador,
    };
  }
  if (coleccion === 'clientes') return { tipo: 'cliente', ficha: fichaComparable(ctx, reg.id, datosCartera) };
  if (coleccion === 'contactos') {
    return {
      tipo: 'contacto', id: reg.id, canal: reg.canal, identificador: reg.identificador, telefono: reg.telefono ?? null, nombreVisible: reg.nombreVisible ?? null,
      sinWhatsapp: !!reg.sinWhatsapp, ficha: reg.clienteId ? fichaComparable(ctx, reg.clienteId, datosCartera) : null,
    };
  }
  if (coleccion === 'sincronizaciones') {
    return { tipo: 'sincronizacion', id: reg.id, conectorId: reg.conectorId, corte: reg.corte, inicio: reg.inicio, archivos: reg.archivos, rechazados: reg.rechazados };
  }
  if (coleccion === 'conversaciones') {
    const contacto = a.obtener('contactos', reg.contactoId);
    return { tipo: 'conversacion', id: reg.id, canal: reg.canal, resumen: reg.resumen ?? null, contacto: contacto ? { id: contacto.id, identificador: contacto.identificador, nombreVisible: contacto.nombreVisible } : null };
  }
  return { tipo: coleccion, id: reg.id };
}

/** @param {any} ctx @param {string} tipo */
function accionesPara(ctx, tipo) {
  return (ACCIONES[tipo] || ['descartar']).filter((x) => x !== 'fusionar' || ctx.puede('clientes.fusionar'));
}

/** @param {any} t @param {any} caso @param {string} resolucion @param {'resuelto'|'descartado'} [estado] */
function cerrar(t, caso, resolucion, estado = 'resuelto') {
  const r = t.actualizar('revision', caso.id, { estado, resolucion, resueltoPor: t.actorId, resueltoEn: t.ahora });
  t.emitir('revision.resuelta', { casoId: caso.id, resolucion });
  return r;
}

/** Registro de actividad del vínculo. @param {any} t @param {string} clienteId @param {string} motivo */
function auditarVinculo(t, clienteId, motivo) {
  t.insertar('auditoria', { instante: t.ahora, actorId: t.actorId, rol: null, accion: 'cliente.vinculo', entidad: 'clientes', entidadId: clienteId, antes: null, despues: null, motivo });
}

export default definirRecurso('revision', {
  consultas: {
    async listar({ filtro = {}, pagina, porPagina } = {}, ctx) {
      const estado = filtro.estado ?? 'abierto';
      const lista = ctx.almacen.consultar('revision', {
        filtro: (r) => (estado === 'todos' || r.estado === estado) && (!filtro.tipo || r.tipo === filtro.tipo),
        orden: (x, y) => compararInstantes(estado === 'abierto' ? x.creadoEn : y.resueltoEn ?? y.actualizadoEn, estado === 'abierto' ? y.creadoEn : x.resueltoEn ?? x.actualizadoEn),
      });
      // Abiertos: lo más antiguo primero; resueltos: lo último resuelto primero.
      if (estado === 'abierto') lista.sort((x, y) => compararInstantes(x.creadoEn, y.creadoEn));
      const p = paginar(lista, { pagina, porPagina });
      const datosCartera = cartera(ctx.almacen, ctx.ahora, ctx.ajustes());
      const usuarios = new Map(ctx.almacen.consultar('usuarios').map((u) => [u.id, u.nombre]));
      return {
        ...p,
        elementos: p.elementos.map((r) => ({
          ...r,
          candidatosDetalle: (r.candidatos || []).map((c) => ({ ...c, ficha: fichaComparable(ctx, c.clienteId, datosCartera) })).filter((c) => c.ficha),
          referenciaDetalle: detalleReferencia(ctx, r, datosCartera),
          acciones: r.estado === 'abierto' ? accionesPara(ctx, r.tipo) : [],
          resueltoPorNombre: r.resueltoPor ? usuarios.get(r.resueltoPor) ?? null : null,
        })),
      };
    },
    async contar(_entrada, ctx) {
      const porTipo = {};
      let abiertos = 0;
      for (const r of ctx.almacen.consultar('revision', { indice: 'estado', valor: 'abierto' })) { abiertos += 1; porTipo[r.tipo] = (porTipo[r.tipo] ?? 0) + 1; }
      return { abiertos, porTipo };
    },
  },

  comandos: {
    async resolver({ casoId, resolucion, clienteId, datos = {} } = {}, ctx) {
      if (resolucion === 'fusionar' && !ctx.puede('clientes.fusionar')) throw ctx.error('SIN_PERMISO', 'Solo Administración puede fusionar fichas.');
      return ctx.tx((t) => {
        const caso = t.obtener('revision', casoId);
        if (!caso) throw ctx.error('NO_ENCONTRADO', 'Este caso ya no existe.');
        if (caso.estado !== 'abierto') throw ctx.error('REGLA', 'Este caso ya se resolvió.');
        if (!(ACCIONES[caso.tipo] || ['descartar']).includes(resolucion)) throw ctx.error('VALIDACION', 'Esa acción no aplica a este caso.');
        const ref = caso.referencia || {};
        const registro = ref.coleccion && ref.id ? t.obtener(ref.coleccion, ref.id) : null;

        if (resolucion === 'descartar') return cerrar(t, caso, 'descartar', 'descartado');

        if (resolucion === 'vincular') {
          const destino = clienteId ? raizDe(t, clienteId) : null;
          if (!destino || !t.obtener('clientes', destino)) throw ctx.error('VALIDACION', 'Elige el cliente al que pertenece.');
          if (ref.coleccion === 'compras' && registro) {
            t.actualizar('compras', registro.id, { clienteId: destino, ventaMostrador: false });
            auditarVinculo(t, destino, `Se le asoció la factura ${registro.documento.canonico}`);
            t.emitir('identidad.vinculada', { clienteId: destino, compraId: registro.id, modo: 'manual' });
          } else if (ref.coleccion === 'contactos' && registro) {
            t.actualizar('contactos', registro.id, { clienteId: destino, verificado: true });
            auditarVinculo(t, destino, `Se vinculó el contacto ${registro.identificador}`);
            t.emitir('identidad.vinculada', { clienteId: destino, contactoId: registro.id, modo: 'manual' });
          } else if (ref.coleccion === 'conversaciones' && registro) {
            const contacto = t.obtener('contactos', registro.contactoId);
            if (contacto) t.actualizar('contactos', contacto.id, { clienteId: destino, verificado: true });
            auditarVinculo(t, destino, 'Se vinculó una conversación a la ficha');
            t.emitir('identidad.vinculada', { clienteId: destino, contactoId: registro.contactoId, modo: 'manual' });
          } else if (caso.tipo === 'cumpleanos-sin-vincular') {
            const dia = Number(datos.dia); const mes = Number(datos.mes);
            if (!(mes >= 1 && mes <= 12 && dia >= 1 && dia <= 31)) throw ctx.error('VALIDACION', 'Escribe el día y el mes del cumpleaños.', { campo: 'cumpleanos' });
            t.actualizar('clientes', destino, { cumpleanos: { dia, mes } });
            auditarVinculo(t, destino, 'Se le asoció una fila del listado de cumpleaños');
            t.emitir('cliente.actualizado', { clienteId: destino, campos: ['cumpleanos'] });
          } else {
            auditarVinculo(t, destino, 'Se resolvió un caso de revisión vinculándolo a la ficha');
          }
          return cerrar(t, caso, 'vincular');
        }

        if (resolucion === 'crear-cliente') {
          const nuevo = crearClienteEn(t, ctx, { ...datos, origen: ref.coleccion === 'conversaciones' ? 'conversacion' : 'manual' });
          if (ref.coleccion === 'compras' && registro) {
            t.actualizar('compras', registro.id, { clienteId: nuevo.id, ventaMostrador: false });
            t.emitir('identidad.vinculada', { clienteId: nuevo.id, compraId: registro.id, modo: 'manual' });
          } else if (ref.coleccion === 'conversaciones' && registro) {
            const contacto = t.obtener('contactos', registro.contactoId);
            if (contacto) t.actualizar('contactos', contacto.id, { clienteId: nuevo.id, verificado: true });
            t.emitir('identidad.vinculada', { clienteId: nuevo.id, contactoId: registro.contactoId, modo: 'manual' });
          }
          return { ...cerrar(t, caso, 'crear-cliente'), clienteCreado: nuevo.id };
        }

        if (resolucion === 'venta-mostrador') {
          if (ref.coleccion !== 'compras' || !registro) throw ctx.error('VALIDACION', 'Solo una venta se puede marcar como de mostrador.');
          t.actualizar('compras', registro.id, { clienteId: null, ventaMostrador: true });
          return cerrar(t, caso, 'venta-mostrador');
        }

        if (resolucion === 'fusionar') {
          const destino = clienteId || caso.candidatos?.[0]?.clienteId;
          const origen = datos.origenId || ref.id;
          if (!destino) throw ctx.error('VALIDACION', 'Elige con qué ficha fusionar.');
          // Se conserva la ficha elegida como destino; la otra queda dentro de ella.
          const [o, d] = datos.conservar === 'referencia' ? [destino, origen] : [origen, destino];
          fusionarEn(t, ctx, o, d);
          const actual = t.obtener('revision', caso.id);
          return actual.estado === 'abierto' ? cerrar(t, actual, 'fusionar') : actual;
        }

        if (resolucion === 'separar') {
          const ids = [ref.id, ...(caso.candidatos || []).map((c) => c.clienteId)].filter(Boolean);
          const contactos = t.consultar('contactos', { filtro: (c) => ids.includes(c.clienteId) && !!c.telefono });
          const porTelefono = new Map();
          for (const c of contactos) { if (!porTelefono.has(c.telefono)) porTelefono.set(c.telefono, []); porTelefono.get(c.telefono).push(c); }
          for (const grupo of porTelefono.values()) {
            if (new Set(grupo.map((c) => c.clienteId)).size < 2) continue;
            for (const c of grupo) if (!c.compartido) t.actualizar('contactos', c.id, { compartido: true });
          }
          return cerrar(t, caso, 'separar');
        }

        if (resolucion === 'corregir') {
          if (caso.tipo === 'telefono-invalido') {
            if (!registro) throw ctx.error('NO_ENCONTRADO');
            const n = normalizarTelefono(datos.telefono);
            if (!n.valido || !n.e164) throw ctx.error('VALIDACION', 'El celular debe tener 10 dígitos y empezar por 3.', { campo: 'telefono' });
            t.actualizar('contactos', registro.id, { telefono: n.e164, identificador: registro.canal === 'whatsapp' || registro.canal === 'telefono' ? n.e164 : registro.identificador, sinWhatsapp: false, verificado: false });
            if (registro.clienteId) {
              auditarVinculo(t, registro.clienteId, 'Se corrigió el celular');
              t.emitir('cliente.actualizado', { clienteId: registro.clienteId, campos: ['telefono'] });
            }
          } else if (caso.tipo === 'direccion-por-verificar') {
            if (!registro) throw ctx.error('NO_ENCONTRADO');
            /** @type {Record<string, any>} */
            const cambios = { direccionVerificada: true };
            if (datos.direccion) cambios.direccion = String(datos.direccion).trim();
            t.actualizar('clientes', registro.id, cambios);
            auditarVinculo(t, registro.id, 'Se verificó la dirección');
            t.emitir('cliente.actualizado', { clienteId: registro.id, campos: Object.keys(cambios) });
          }
          return cerrar(t, caso, 'corregir');
        }
        throw ctx.error('VALIDACION', 'Esa acción no aplica a este caso.');
      });
    },
  },
});
