// @ts-check
/**
 * Servicio de ajustes. Dueño: PV-02. Definiciones y defectos: `contratos/ajustes.js`.
 *
 * La colección `ajustes` solo guarda lo que difiere del valor por defecto (id = clave).
 * - `leerAjuste(origen, clave)`: valor vigente leyendo de una transacción o del almacén.
 * - `crearServicioAjustes(almacen)`: lectura con caché por revisión del almacén (`leer`, `todos`)
 *   y escritura para el recurso de Ajustes (PV-20), que es quien emite `ajuste.cambiado`.
 */
import { POR_CLAVE, AJUSTES, validarAjuste } from '../contratos/ajustes.js';
import { ErrorAlmacen } from './almacen.js';

const COL = 'ajustes';

/** @param {any} v */
const clonar = (v) => (v !== null && typeof v === 'object' ? structuredClone(v) : v);

/**
 * Valor vigente de un ajuste: el guardado o, si no hay, el defecto del contrato.
 * @param {{obtener:(col:string, id:string)=>any}} origen  Transacción o almacén.
 * @param {string} clave
 */
export function leerAjuste(origen, clave) {
  const def = POR_CLAVE.get(clave);
  if (!def) throw new ErrorAlmacen('VALIDACION', `Ajuste desconocido: ${clave}`);
  const guardado = origen.obtener(COL, clave);
  return clonar(guardado ? guardado.valor : def.defecto);
}

/**
 * @param {import('./almacen.js').AlmacenServidor} almacen
 */
export function crearServicioAjustes(almacen) {
  /** @type {{revision:number, valores:Record<string, any>}|null} */
  let cache = null;

  /** Objeto completo `{clave: valor}` (lo que reciben las funciones del núcleo). Congelado; no mutar. */
  function todos() {
    const rev = almacen.revision.peek();
    if (cache && cache.revision === rev) return cache.valores;
    /** @type {Record<string, any>} */
    const valores = {};
    for (const def of AJUSTES) {
      const guardado = almacen.obtener(COL, def.clave);
      valores[def.clave] = clonar(guardado ? guardado.valor : def.defecto);
    }
    cache = { revision: rev, valores: Object.freeze(valores) };
    return cache.valores;
  }

  /** @param {string} clave */
  function leer(clave) {
    if (!POR_CLAVE.has(clave)) throw new ErrorAlmacen('VALIDACION', `Ajuste desconocido: ${clave}`);
    return clonar(todos()[clave]);
  }

  /**
   * Lista para Ajustes: definición, valor vigente y si es el defecto.
   * @param {string} [grupo]
   */
  function listar(grupo) {
    return AJUSTES.filter((d) => !grupo || d.grupo === grupo).map((definicion) => {
      const guardado = almacen.obtener(COL, definicion.clave);
      return {
        definicion,
        valor: clonar(guardado ? guardado.valor : definicion.defecto),
        porDefecto: !guardado,
        ...(guardado ? { cambiadoPor: guardado.cambiadoPor ?? null, cambiadoEn: guardado.cambiadoEn } : {}),
      };
    });
  }

  /**
   * Guarda un valor dentro de una transacción. No emite eventos: el recurso que lo llama emite
   * `ajuste.cambiado` con `{clave, anterior, nuevo, vigenteDesde}`. Guardar el valor por defecto
   * elimina la fila (vuelve a «por defecto»).
   * @param {import('../contratos/servidor.js').Transaccion} t
   * @param {string} clave @param {any} valor
   * @param {{versionEsperada?: number}} [opciones]
   * @returns {{anterior:any, nuevo:any, vigenteDesde:string, ajuste:any|null}}
   */
  function guardar(t, clave, valor, opciones = {}) {
    const def = POR_CLAVE.get(clave);
    if (!def) throw new ErrorAlmacen('VALIDACION', `Ajuste desconocido: ${clave}`);
    if (!def.editable) throw new ErrorAlmacen('REGLA', 'Este ajuste no se puede cambiar en esta versión.');
    const r = validarAjuste(clave, valor);
    if (!r.ok) throw new ErrorAlmacen('VALIDACION', r.error, { clave });
    const guardado = t.obtener(COL, clave);
    const anterior = clonar(guardado ? guardado.valor : def.defecto);
    const vigenteDesde = t.ahora;
    const esDefecto = JSON.stringify(valor) === JSON.stringify(def.defecto);
    let ajuste = null;
    if (esDefecto) {
      if (guardado) t.eliminar(COL, clave);
    } else if (guardado) {
      ajuste = t.actualizar(COL, clave, { valor, cambiadoPor: t.actorId, cambiadoEn: t.ahora, vigenteDesde }, opciones.versionEsperada);
    } else {
      ajuste = t.insertar(COL, { id: clave, clave, valor, version: 1, cambiadoPor: t.actorId, cambiadoEn: t.ahora, vigenteDesde });
    }
    return { anterior, nuevo: clonar(valor), vigenteDesde, ajuste };
  }

  /**
   * Vuelve al valor por defecto.
   * @param {import('../contratos/servidor.js').Transaccion} t @param {string} clave
   */
  function restablecer(t, clave) {
    const def = POR_CLAVE.get(clave);
    if (!def) throw new ErrorAlmacen('VALIDACION', `Ajuste desconocido: ${clave}`);
    return guardar(t, clave, clonar(def.defecto));
  }

  return { leer, todos, listar, guardar, restablecer, leerEn: leerAjuste };
}

/** @typedef {ReturnType<typeof crearServicioAjustes>} ServicioAjustes */
