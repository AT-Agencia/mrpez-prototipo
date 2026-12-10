// @ts-check
/**
 * Recurso `bonos` (PV-13): listado con estado, búsqueda en mostrador (código, celular o nombre) y canje
 * con la factura. Las escrituras pasan por el servicio compartido `servicios.bonos`.
 *
 * `canjear` admite además, mientras el contrato no tenga métodos propios para ello:
 * - `{bonoId, accion: 'deshacer', motivo?}`: deshace un canje hecho por error;
 * - `{accion: 'emitir', clienteId, porcentaje, dias, motivo: 'servicio'|'cumpleanos'|'oferta', nota?}`: emisión manual.
 *
 * Estado de cada bono con `estadoBono` de `nucleo/bonos.js` (un bono vigente cuya fecha pasó se ve vencido).
 */
import { definirRecurso, paginar } from './base.js';
import { estadoBono, aplicarBono } from '../../nucleo/bonos.js';
import { normalizarTelefono } from '../../nucleo/conciliacion.js';
import { coincideBusqueda } from '../../nucleo/texto.js';
import { compararInstantes, diferenciaDias, diaCivil, sumarDias, instante } from '../../nucleo/tiempo.js';

/** Código escrito en caja → forma canónica `PEZ-XXXX-XX`. @param {string} texto */
export function normalizarCodigo(texto) {
  const l = String(texto ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (/^PEZ[A-Z0-9]{6}$/.test(l)) return `PEZ-${l.slice(3, 7)}-${l.slice(7)}`;
  if (/^[A-Z0-9]{6}$/.test(l)) return `PEZ-${l.slice(0, 4)}-${l.slice(4)}`;
  return l;
}

/** @param {any} ctx @param {any} b */
function conCliente(ctx, b) {
  const c = ctx.almacen.obtener('clientes', b.clienteId);
  const contactos = c ? ctx.almacen.consultar('contactos', { indice: 'clienteId', valor: c.id }) : [];
  const telefono = (contactos.find((x) => x.principal && x.telefono) ?? contactos.find((x) => x.telefono))?.telefono ?? null;
  const estado = estadoBono(b, ctx.ahora);
  const oferta = b.motivo === 'oferta' && b.origenId?.startsWith('OFE-') ? ctx.almacen.obtener('ofertas', b.origenId) : null;
  const compra = b.compraId ? ctx.almacen.obtener('compras', b.compraId) : null;
  return {
    ...b, estado,
    diasParaVencer: estado === 'vigente' ? diferenciaDias(diaCivil(ctx.ahora), diaCivil(b.validoHasta)) : null,
    cliente: c ? { id: c.id, nombre: c.nombre, telefono, barrio: c.barrio ?? null } : null,
    origen: oferta ? { tipo: 'oferta', id: oferta.id, nombre: oferta.nombre } : b.motivo === 'cumpleanos' ? { tipo: 'cumpleanos', nombre: 'Cumpleaños' } : { tipo: b.motivo, nombre: b.manual ? 'Emitido a mano' : 'Servicio' },
    compra: compra ? { id: compra.id, documento: compra.documento?.canonico ?? null, total: compra.total, fecha: compra.fecha, descuento: compra.descuento ?? null } : null,
  };
}

/** Resultado de la búsqueda en mostrador. @param {any} ctx @param {any[]} bonos */
function resultado(ctx, bonos) {
  if (!bonos.length) return null;
  const lista = bonos.map((b) => conCliente(ctx, b));
  const orden = { vigente: 0, canjeado: 1, vencido: 2, anulado: 3 };
  lista.sort((a, b) => /** @type {any} */ (orden)[a.estado] - /** @type {any} */ (orden)[b.estado] || compararInstantes(a.validoHasta, b.validoHasta));
  const [bono, ...otros] = lista;
  const estado = bono.estado === 'vigente' ? 'valido' : bono.estado === 'canjeado' ? 'usado' : 'vencido';
  return { bono, cliente: bono.cliente, estado, otros };
}

const recurso = definirRecurso('bonos', {
  consultas: {
    async listar({ filtro = {}, orden, ...pag }, ctx) {
      const todos = ctx.almacen.consultar('bonos');
      let lista = todos.map((b) => ({ b, estado: estadoBono(b, ctx.ahora) }));
      const mes = diaCivil(ctx.ahora).slice(0, 7);
      // Mismo plazo que el aviso de Hoy y Resultados: el ajuste de recordatorio antes de vencer.
      const diasAviso = Number(ctx.ajuste('cumpleanos.recordatorioAntesDeVencer')) || 5;
      const resumen = {
        vigentes: lista.filter((x) => x.estado === 'vigente').length,
        diasAviso,
        porVencer: lista.filter((x) => x.estado === 'vigente' && diferenciaDias(diaCivil(ctx.ahora), diaCivil(x.b.validoHasta)) <= diasAviso).length,
        canjeadosMes: lista.filter((x) => x.estado === 'canjeado' && (x.b.canjeadoEn ?? '').slice(0, 7) === mes).length,
        tasaCanje: (() => {
          const cerrados = lista.filter((x) => x.estado === 'canjeado' || x.estado === 'vencido');
          return cerrados.length ? cerrados.filter((x) => x.estado === 'canjeado').length / cerrados.length : 0;
        })(),
        porEstado: { vigente: 0, canjeado: 0, vencido: 0, anulado: 0 },
      };
      for (const x of lista) /** @type {any} */ (resumen.porEstado)[x.estado] += 1;
      if (filtro.estado) lista = lista.filter((x) => x.estado === filtro.estado);
      if (filtro.motivo) lista = lista.filter((x) => x.b.motivo === filtro.motivo);
      if (filtro.clienteId) lista = lista.filter((x) => x.b.clienteId === filtro.clienteId);
      if (filtro.origenId) lista = lista.filter((x) => x.b.origenId === filtro.origenId);
      if (filtro.venceEnDias != null) {
        const limite = instante(sumarDias(diaCivil(ctx.ahora), Number(filtro.venceEnDias)), '23:59');
        lista = lista.filter((x) => x.estado === 'vigente' && compararInstantes(x.b.validoHasta, limite) <= 0);
      }
      if (filtro.texto && String(filtro.texto).trim()) {
        const q = String(filtro.texto).trim();
        const codigo = normalizarCodigo(q);
        const tel = normalizarTelefono(q);
        const porTelefono = tel.valido ? new Set(ctx.almacen.consultar('contactos', { indice: 'telefono', valor: tel.e164 }).map((c) => c.clienteId)) : null;
        const nombres = new Map();
        lista = lista.filter((x) => {
          if (x.b.codigo === codigo || x.b.codigo.includes(q.toUpperCase())) return true;
          if (porTelefono?.has(x.b.clienteId)) return true;
          if (!nombres.has(x.b.clienteId)) nombres.set(x.b.clienteId, coincideBusqueda(ctx.almacen.obtener('clientes', x.b.clienteId)?.nombre ?? '', q));
          return nombres.get(x.b.clienteId);
        });
      }
      const cmp = orden?.clave === 'validoHasta'
        ? (/** @type {any} */ a, /** @type {any} */ b) => compararInstantes(a.b.validoHasta, b.b.validoHasta) * (orden.sentido === 'desc' ? -1 : 1)
        : (/** @type {any} */ a, /** @type {any} */ b) => (a.estado === 'vigente' && b.estado === 'vigente'
          ? compararInstantes(a.b.validoHasta, b.b.validoHasta)
          : (a.estado === 'vigente' ? -1 : b.estado === 'vigente' ? 1 : compararInstantes(b.b.canjeadoEn ?? b.b.validoHasta, a.b.canjeadoEn ?? a.b.validoHasta)));
      lista.sort(cmp);
      const pagina = paginar(lista, pag);
      return { ...pagina, elementos: pagina.elementos.map((x) => conCliente(ctx, x.b)), resumen };
    },

    async buscar({ codigo, telefono, total }, ctx) {
      let bonos = [];
      if (codigo && String(codigo).trim()) {
        const c = normalizarCodigo(codigo);
        bonos = ctx.almacen.consultar('bonos', { indice: 'codigo', valor: c });
      } else if (telefono && String(telefono).trim()) {
        const tel = normalizarTelefono(telefono);
        if (!tel.valido) throw ctx.error('VALIDACION', 'Escribe un celular válido de 10 dígitos.');
        const ids = new Set(ctx.almacen.consultar('contactos', { indice: 'telefono', valor: tel.e164 }).map((c) => c.clienteId).filter(Boolean));
        bonos = [...ids].flatMap((id) => ctx.almacen.consultar('bonos', { indice: 'clienteId', valor: id }))
          .filter((b) => estadoBono(b, ctx.ahora) === 'vigente' || compararInstantes(b.actualizadoEn, sumarDias(diaCivil(ctx.ahora), -30)) >= 0);
      } else throw ctx.error('VALIDACION', 'Escribe el código del bono o el celular del cliente.');
      const r = resultado(ctx, bonos);
      if (r && Number(total) > 0 && r.estado === 'valido') return { ...r, aplicado: aplicarBono(Math.round(Number(total)), r.bono) };
      return r;
    },
  },

  comandos: {
    async canjear(entrada, ctx) {
      const bonos = ctx.servicios.bonos;
      const usuario = ctx.sesion?.usuario?.id ?? null;
      if (entrada?.accion === 'emitir') {
        return ctx.tx((/** @type {any} */ t) => {
          const motivo = entrada.motivo ?? 'servicio';
          if (!['servicio', 'cumpleanos', 'oferta'].includes(motivo)) throw ctx.error('VALIDACION', 'Elige el motivo del bono.');
          const dias = Math.round(Number(entrada.dias));
          if (!(dias >= 1 && dias <= 90)) throw ctx.error('VALIDACION', 'La vigencia debe estar entre 1 y 90 días.');
          const b = bonos.emitir(t, { clienteId: entrada.clienteId, motivo, porcentaje: entrada.porcentaje, dias, origenId: null });
          const nuevo = t.actualizar('bonos', b.id, { manual: true, emitidoPor: usuario, nota: String(entrada.nota ?? '').trim() || null });
          ctx.auditar({ accion: 'bonos.emitir', entidad: 'bonos', entidadId: nuevo.id, antes: null, despues: { codigo: nuevo.codigo, porcentaje: nuevo.porcentaje, validoHasta: nuevo.validoHasta }, motivo: nuevo.nota, nombre: nuevo.codigo });
          return conCliente({ ...ctx, almacen: t }, nuevo);
        });
      }
      if (entrada?.accion === 'deshacer') {
        return ctx.tx((/** @type {any} */ t) => {
          const previo = t.obtener('bonos', entrada.bonoId);
          const nuevo = bonos.deshacerCanje(t, { bonoId: entrada.bonoId });
          ctx.auditar({ accion: 'bonos.deshacerCanje', entidad: 'bonos', entidadId: nuevo.id, antes: { estado: previo?.estado, documento: previo?.documentoCanje }, despues: { estado: nuevo.estado }, motivo: entrada.motivo ?? 'Canje marcado por error', nombre: nuevo.codigo });
          return conCliente({ ...ctx, almacen: t }, nuevo);
        });
      }
      const { bonoId, documento } = entrada ?? {};
      return ctx.tx((/** @type {any} */ t) => {
        const nuevo = bonos.canjear(t, { bonoId, documento, canjeadoPor: usuario });
        ctx.auditar({ accion: 'bonos.canjear', entidad: 'bonos', entidadId: nuevo.id, antes: { estado: 'vigente' }, despues: { estado: 'canjeado', documento: nuevo.documentoCanje }, nombre: nuevo.codigo });
        return conCliente({ ...ctx, almacen: t }, nuevo);
      });
    },
    /** Alias fino de `canjear({accion:'emitir'})`: bono manual desde la ficha o el mostrador. */
    async emitir(entrada, ctx) { return recurso.comandos.canjear({ ...entrada, accion: 'emitir' }, ctx); },
    /** Alias fino de `canjear({accion:'deshacer'})`: deshace un canje marcado por error. */
    async deshacerCanje(entrada, ctx) { return recurso.comandos.canjear({ ...entrada, accion: 'deshacer' }, ctx); },
  },
});

export default recurso;
