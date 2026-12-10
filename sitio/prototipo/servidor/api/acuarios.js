// @ts-check
/**
 * Recurso `acuarios` (PV-10): acuarios del cliente como bienes, con su historial de visitas,
 * reportes y parámetros del agua. El técnico (alcance propio) solo ve y corrige los acuarios
 * que atiende.
 */
import { definirRecurso } from './base.js';
import { grupoDe, raizDe, mantenimientosDe, puedeVerCliente } from './clientes.js';
import { compararInstantes, diaCivil } from '../../nucleo/tiempo.js';
import { formatoFecha } from '../../nucleo/formato.js';

const TIPOS = ['acuario', 'pecera', 'bettera'];

/** ¿El técnico atiende este acuario? @param {any} ctx @param {string} acuarioId */
function tecnicoAtiende(ctx, acuarioId) {
  const uid = ctx.sesion?.usuario?.id;
  return ctx.almacen.consultar('citas', { indice: 'tecnicoId', valor: uid }).some((c) => (c.acuarioIds || []).includes(acuarioId));
}

/** @param {any} a @param {any} acuario @param {string} ahora */
function conMantenimiento(a, acuario, ahora) {
  const m = mantenimientosDe(a, acuario, ahora);
  const b = a.consultar('beneficios', { filtro: (x) => x.acuarioId === acuario.id && x.estado === 'disponible' && compararInstantes(ahora, x.validoHasta) <= 0 })[0];
  return {
    ...acuario,
    ultimoMantenimiento: m.ultimo,
    proximoMantenimiento: m.proximo,
    beneficio: b ? { id: b.id, validoHasta: b.validoHasta, texto: `Mantenimiento incluido hasta el ${formatoFecha(b.validoHasta, 'corta')}` } : null,
  };
}

export default definirRecurso('acuarios', {
  consultas: {
    async listar({ clienteId } = {}, ctx) {
      if (!clienteId || !ctx.almacen.obtener('clientes', clienteId)) throw ctx.error('NO_ENCONTRADO', 'No encontramos este cliente.');
      if (!puedeVerCliente(ctx, clienteId)) throw ctx.error('SIN_PERMISO', 'Solo puedes ver los clientes de tus visitas.');
      const ids = new Set(grupoDe(ctx.almacen, raizDe(ctx.almacen, clienteId)));
      return ctx.almacen.consultar('acuarios', { filtro: (x) => ids.has(x.clienteId) })
        .sort((x, y) => Number(y.activo) - Number(x.activo) || y.litros - x.litros)
        .map((x) => conMantenimiento(ctx.almacen, x, ctx.ahora));
    },

    async obtener({ id } = {}, ctx) {
      const a = ctx.almacen;
      const acuario = id ? a.obtener('acuarios', id) : null;
      if (!acuario) throw ctx.error('NO_ENCONTRADO', 'No encontramos este acuario.');
      if (!puedeVerCliente(ctx, acuario.clienteId)) throw ctx.error('SIN_PERMISO', 'Solo puedes ver los acuarios que atiendes.');
      const m = mantenimientosDe(a, acuario, ctx.ahora);
      const usuarios = new Map(a.consultar('usuarios').map((u) => [u.id, u.nombre]));
      const servicios = new Map(a.consultar('tiposServicio').map((s) => [s.id, s.nombre]));
      const reportes = a.consultar('reportes', { indice: 'acuarioId', valor: id })
        .filter((r) => r.estado === 'enviado' || r.estado === 'entregado')
        .map((r) => {
          const cita = a.obtener('citas', r.citaId);
          // Un reporte enviado ya ocurrió aunque la cita estuviera agendada para más tarde (visita adelantada).
          const prevista = cita?.inicio ?? r.llegadaEn ?? r.creadoEn;
          const real = r.salidaEn ?? r.llegadaEn ?? r.actualizadoEn ?? prevista;
          return {
            id: r.id, citaId: r.citaId, fecha: compararInstantes(prevista, ctx.ahora) <= 0 ? prevista : real, resultado: r.resultado, motivoFallo: r.motivoFallo ?? null,
            tecnico: usuarios.get(r.tecnicoId) ?? null, parametros: r.parametros, actividades: r.actividades, recomendaciones: r.recomendaciones,
            estadoInicial: r.estadoInicial ?? null, fotos: (r.fotos?.antes?.length ?? 0) + (r.fotos?.despues?.length ?? 0), encuesta: r.encuesta ?? null,
          };
        })
        .filter((r) => compararInstantes(r.fecha, ctx.ahora) <= 0)
        .sort((x, y) => compararInstantes(y.fecha, x.fecha));
      const parametros = reportes.filter((r) => r.resultado === 'realizado' && r.parametros && Object.keys(r.parametros).length)
        .map((r) => ({ fecha: diaCivil(r.fecha), ...r.parametros }))
        .sort((x, y) => x.fecha.localeCompare(y.fecha));
      const citas = m.citas.sort((x, y) => compararInstantes(y.inicio, x.inicio)).map((c) => ({
        id: c.id, inicio: c.inicio, estado: c.estado, tipo: servicios.get(c.tipoServicioId) ?? 'Visita', tecnico: c.tecnicoId ? usuarios.get(c.tecnicoId) ?? null : null,
        financiacion: c.financiacion, valor: c.valor, otrosAcuarios: (c.acuarioIds || []).length - 1,
      }));
      const kit = acuario.kitProductoId ? a.obtener('productos', acuario.kitProductoId) : null;
      const compra = acuario.compraId ? a.obtener('compras', acuario.compraId) : null;
      const inscripcion = a.consultar('inscripciones', { filtro: (i) => i.acuarioId === id && (i.estado === 'activa' || i.estado === 'pausada'), limite: 1 })[0];
      const seguimiento = inscripcion ? a.obtener('seguimientos', inscripcion.seguimientoId) : null;
      return {
        acuario: conMantenimiento(a, acuario, ctx.ahora),
        parametros,
        reportes,
        citas,
        kit: kit ? { id: kit.id, nombre: kit.nombre } : null,
        compra: compra ? { id: compra.id, documento: compra.documento.canonico, fecha: compra.fecha } : null,
        seguimiento: seguimiento ? { id: seguimiento.id, nombre: seguimiento.nombre, estado: inscripcion.estado } : null,
      };
    },
  },

  comandos: {
    async guardar({ acuario: datos = {}, version } = {}, ctx) {
      return ctx.tx((t) => {
        const existente = datos.id ? t.obtener('acuarios', datos.id) : null;
        if (datos.id && !existente) throw ctx.error('NO_ENCONTRADO', 'No encontramos este acuario.');
        if (ctx.sesion?.rol === 'tecnico' && (!existente || !tecnicoAtiende(ctx, existente.id))) throw ctx.error('SIN_PERMISO', 'Solo puedes corregir los acuarios que atiendes.');
        if (existente && version !== undefined && existente.version !== version) throw ctx.error('CONFLICTO_VERSION');
        /** @type {Record<string, any>} */
        const cambios = {};
        if (!existente) {
          const cliente = datos.clienteId ? t.obtener('clientes', raizDe(t, datos.clienteId)) : null;
          if (!cliente) throw ctx.error('VALIDACION', 'Elige de quién es el acuario.');
          cambios.clienteId = cliente.id;
          cambios.activo = true;
          cambios.kitProductoId = null;
          cambios.compraId = null;
        }
        if (datos.nombre !== undefined || !existente) {
          const n = String(datos.nombre ?? '').trim();
          if (n.length < 2) throw ctx.error('VALIDACION', 'Ponle un nombre al acuario, por ejemplo «Acuario de la sala».', { campo: 'nombre' });
          cambios.nombre = n.slice(0, 60);
        }
        if (datos.tipo !== undefined || !existente) {
          if (!TIPOS.includes(datos.tipo)) throw ctx.error('VALIDACION', 'Elige si es acuario, pecera o bettera.', { campo: 'tipo' });
          cambios.tipo = datos.tipo;
        }
        if (datos.litros !== undefined || !existente) {
          const l = Math.round(Number(datos.litros));
          if (!(l >= 1 && l <= 5000)) throw ctx.error('VALIDACION', 'Escribe los litros del acuario (entre 1 y 5.000).', { campo: 'litros' });
          cambios.litros = l;
        }
        if (datos.medidas !== undefined) {
          const m = datos.medidas;
          if (m && [m.alto, m.ancho, m.fondo].every((v) => Number(v) > 0)) {
            cambios.medidas = { alto: Math.round(Number(m.alto)), ancho: Math.round(Number(m.ancho)), fondo: Math.round(Number(m.fondo)), verificadas: !!m.verificadas };
          } else cambios.medidas = null;
        }
        for (const campo of ['filtracion', 'notas']) if (datos[campo] !== undefined) cambios[campo] = datos[campo] ? String(datos[campo]).slice(0, 300) : '';
        if (datos.montadoEn !== undefined) cambios.montadoEn = datos.montadoEn || null;
        if (datos.frecuenciaMantenimientoDias !== undefined) {
          const f = datos.frecuenciaMantenimientoDias === null || datos.frecuenciaMantenimientoDias === '' ? null : Math.round(Number(datos.frecuenciaMantenimientoDias));
          if (f !== null && !(f >= 7 && f <= 365)) throw ctx.error('VALIDACION', 'La frecuencia de mantenimiento va de 7 a 365 días.', { campo: 'frecuenciaMantenimientoDias' });
          cambios.frecuenciaMantenimientoDias = f;
        }
        if (datos.activo !== undefined && existente) cambios.activo = !!datos.activo;
        const guardado = existente ? t.actualizar('acuarios', existente.id, cambios) : t.insertar('acuarios', { filtracion: '', notas: '', medidas: null, montadoEn: null, frecuenciaMantenimientoDias: null, ...cambios });
        t.emitir('acuario.guardado', { acuarioId: guardado.id, clienteId: guardado.clienteId, nuevo: !existente });
        return guardado;
      });
    },
  },
});
