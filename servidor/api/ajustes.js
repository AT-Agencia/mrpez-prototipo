// @ts-check
/**
 * Recurso `ajustes` (PV-20): reglas con su valor por defecto (`contratos/ajustes.js`) y cambios auditados.
 *
 * - `listar({grupo?})`: definición, valor vigente, si es el recomendado y quién lo cambió por última vez.
 *   `grupo` admite un nombre o una lista de nombres.
 * - `cambiar({clave, valor, motivo?})` y `restablecer({clave})`: guardan en una transacción, emiten
 *   `ajuste.cambiado` (rige desde `vigenteDesde`: solo para lo que se programe después) y dejan en la
 *   auditoría el antes y el después.
 */
import { definirRecurso } from './base.js';
import { POR_CLAVE, validarAjuste } from '../../contratos/ajustes.js';
import { crearServicioAjustes } from '../ajustes.js';
import { registrarCambio, iguales } from './auditoria.js';

/**
 * Un valor de tipo «objeto» conserva la forma del valor por defecto: mismas claves y mismos tipos
 * (las listas pueden cambiar de largo; un número admite `null` donde el defecto lo trae).
 * @param {any} modelo @param {any} valor @returns {boolean}
 */
export function mismaForma(modelo, valor) {
  if (modelo === null) return valor === null || typeof valor === 'number';
  if (Array.isArray(modelo)) {
    if (!Array.isArray(valor) || !valor.length) return false;
    const ejemplo = modelo[0];
    return ejemplo === undefined || valor.every((v) => mismaForma(ejemplo, v) || (v === null && typeof ejemplo === 'number'));
  }
  if (typeof modelo === 'object') {
    if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return false;
    return Object.keys(modelo).every((k) => k in valor && (mismaForma(modelo[k], valor[k]) || (valor[k] === null && (modelo[k] === null || typeof modelo[k] === 'number'))));
  }
  if (typeof modelo === 'number') return typeof valor === 'number' && Number.isFinite(valor);
  return typeof valor === typeof modelo;
}

/** @param {any} ctx @param {string} clave */
function entradaDe(ctx, clave) {
  return crearServicioAjustes(ctx.almacen).listar().find((a) => a.definicion.clave === clave) ?? null;
}

/**
 * @param {any} ctx @param {string} clave @param {(t:any, servicio:any) => any} guardar
 * @param {string} accion @param {string|null} motivo
 */
async function aplicar(ctx, clave, guardar, accion, motivo) {
  const def = POR_CLAVE.get(clave);
  if (!def) throw ctx.error('NO_ENCONTRADO', 'Esa regla no existe.');
  if (!def.editable) throw ctx.error('REGLA', `«${def.etiqueta}» es una regla fija y no se puede cambiar.`);
  const servicio = crearServicioAjustes(ctx.almacen);
  await ctx.tx((t) => {
    const r = guardar(t, servicio);
    if (iguales(r.anterior, r.nuevo)) return;
    t.emitir('ajuste.cambiado', { clave, anterior: r.anterior, nuevo: r.nuevo, vigenteDesde: r.vigenteDesde });
    registrarCambio(t, ctx, {
      accion, entidad: 'ajustes', entidadId: clave,
      antes: { valor: r.anterior }, despues: { valor: r.nuevo }, motivo,
    });
  });
  return entradaDe(ctx, clave);
}

export default definirRecurso('ajustes', {
  consultas: {
    async listar({ grupo } = {}, ctx) {
      const lista = crearServicioAjustes(ctx.almacen).listar();
      if (!grupo) return lista;
      const grupos = new Set(Array.isArray(grupo) ? grupo : [grupo]);
      return lista.filter((a) => grupos.has(a.definicion.grupo));
    },
  },
  comandos: {
    async cambiar({ clave, valor, motivo } = {}, ctx) {
      if (typeof clave !== 'string') throw ctx.error('VALIDACION', 'Indica qué regla quieres cambiar.');
      const def = POR_CLAVE.get(clave);
      if (def?.editable) {
        const v = validarAjuste(clave, valor);
        if (!v.ok) throw ctx.error('VALIDACION', `${def.etiqueta}: ${v.error.charAt(0).toLowerCase()}${v.error.slice(1)}.`, { clave });
        if (def.tipo === 'objeto' && !mismaForma(def.defecto, valor)) throw ctx.error('VALIDACION', `${def.etiqueta}: revisa los valores; falta alguno o no tiene el formato esperado.`, { clave });
      }
      const m = typeof motivo === 'string' && motivo.trim() ? motivo.trim().slice(0, 280) : null;
      return aplicar(ctx, clave, (t, s) => s.guardar(t, clave, valor), 'ajuste.cambiar', m);
    },
    async restablecer({ clave } = {}, ctx) {
      if (typeof clave !== 'string') throw ctx.error('VALIDACION', 'Indica qué regla quieres restablecer.');
      return aplicar(ctx, clave, (t, s) => s.restablecer(t, clave), 'ajuste.restablecer', null);
    },
  },
});
