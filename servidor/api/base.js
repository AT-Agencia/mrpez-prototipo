// @ts-check
/**
 * API base del servidor simulado. Dueño: PV-02. Contrato: `contratos/api.js` y `contratos/servidor.js`.
 *
 * Cada recurso se declara con `definirRecurso(nombre, {consultas, comandos})` en `servidor/api/<recurso>.js`
 * y el coordinador lo añade a `servidor/api/index.js`. `crearApi` envuelve cada método del contrato:
 *
 * 1. permiso (`null` público, `'sesion'` cualquiera con sesión, o acción de `contratos/permisos.js`);
 * 2. latencia verosímil (80–450 ms, sesgada hacia lo rápido, con semilla; 0 en modo prueba);
 * 3. fallos inyectados (pruebas y panel de demostración);
 * 4. ejecución con el contexto `ctx` (ContextoApi);
 * 5. registro de auditoría de cada comando que termina bien: una fila por comando. Si el comando
 *    llamó a `ctx.auditar({antes, despues, accion?, entidad?, entidadId?, motivo?, nombre?})`, esa fila
 *    lleva el antes y el después (y lo demás que indique); cada llamada adicional deja otra fila
 *    (por ejemplo, otra zona que perdió un barrio). Sin llamadas, la fila es genérica;
 * 6. traducción de cualquier excepción a `{ok:false, error:{codigo, mensaje, detalles?}}`. Nunca lanza.
 *
 * Los métodos del contrato que aún no tienen implementación responden `NO_DISPONIBLE`.
 */
import { API, CODIGOS_ERROR, ok, fallo } from '../../contratos/api.js';
import { alcance } from '../../contratos/permisos.js';
import { POR_CLAVE } from '../../contratos/ajustes.js';
import { puede } from '../../nucleo/permisos.js';
import { crearAzar } from '../../nucleo/azar.js';
import { ErrorAlmacen } from '../almacen.js';

/**
 * @typedef {(entrada:any, ctx:any) => any} Metodo
 * @typedef {{nombre:string, consultas:Record<string, Metodo>, comandos:Record<string, Metodo>, problemas:string[]}} Recurso
 */

/** Actor legible de los comandos de las páginas del cliente (sin sesión). */
export const ACTOR_ENLACE_PERSONAL = 'Cliente (enlace personal)';

/**
 * @param {string} nombre
 * @param {{consultas?: Record<string, Metodo>, comandos?: Record<string, Metodo>}} impl
 * @returns {Readonly<Recurso>}
 */
export function definirRecurso(nombre, { consultas = {}, comandos = {} } = {}) {
  const def = API[nombre];
  const problemas = [];
  if (!def) problemas.push(`Recurso fuera del contrato: ${nombre}`);
  else {
    for (const m of Object.keys(consultas)) if (!def.consultas[m]) problemas.push(`${nombre}.${m} no es una consulta del contrato`);
    for (const m of Object.keys(comandos)) if (!def.comandos[m]) problemas.push(`${nombre}.${m} no es un comando del contrato`);
  }
  return Object.freeze({ nombre, consultas, comandos, problemas });
}

/**
 * Error tipado para lanzar desde un recurso: `throw ctx.error('NO_ENCONTRADO')`.
 * El mensaje (si se da) se muestra a la persona tal cual; escríbelo para ella.
 * @param {import('../../contratos/api.js').CodigoError} codigo @param {string} [mensaje] @param {any} [detalles]
 */
export function errorApi(codigo, mensaje, detalles) {
  const e = new ErrorAlmacen(codigo, mensaje || CODIGOS_ERROR[codigo] || codigo, detalles);
  /** @type {any} */ (e).publico = true;
  return e;
}

/**
 * Página de una lista ya filtrada y ordenada.
 * @template T @param {T[]} lista @param {{pagina?:number, porPagina?:number}} [entrada]
 * @returns {{elementos:T[], total:number, pagina:number, porPagina:number}}
 */
export function paginar(lista, entrada = {}) {
  const porPagina = Math.min(200, Math.max(1, Math.trunc(Number(entrada.porPagina) || 50)));
  const pagina = Math.max(1, Math.trunc(Number(entrada.pagina) || 1));
  const desde = (pagina - 1) * porPagina;
  return { elementos: lista.slice(desde, desde + porPagina), total: lista.length, pagina, porPagina };
}

/**
 * Convierte cualquier excepción en un resultado fallido.
 * @param {any} e
 * @returns {{ok:false, error:import('../../contratos/api.js').ErrorApi}}
 */
export function traducirError(e) {
  if (e instanceof ErrorAlmacen) {
    if (e.codigo === 'DUPLICADO') return /** @type {any} */ (fallo('VALIDACION', 'Ya existe un registro con esos datos.', e.detalles));
    const codigo = /** @type {import('../../contratos/api.js').CodigoError} */ (e.codigo in CODIGOS_ERROR ? e.codigo : 'INTERNO');
    const mensaje = /** @type {any} */ (e).publico ? e.message : CODIGOS_ERROR[codigo];
    return /** @type {any} */ (fallo(codigo, mensaje, e.detalles));
  }
  return /** @type {any} */ (fallo('INTERNO'));
}

/** @param {any} datos @param {any} entrada */
function entidadIdDe(datos, entrada) {
  for (const v of [datos?.id, entrada?.id, entrada?.clienteId, entrada?.conectorId, entrada?.clave, entrada?.usuarioId]) {
    if (typeof v === 'string' && v) return v;
  }
  return null;
}

/**
 * @param {{
 *   recursos: Readonly<Recurso>[],
 *   almacen: import('../almacen.js').AlmacenServidor,
 *   reloj: import('../reloj.js').RelojServidor,
 *   planificador: import('../planificador.js').PlanificadorServidor,
 *   bus: ReturnType<typeof import('../bus.js').crearBus>,
 *   ajustes: import('../ajustes.js').ServicioAjustes,
 *   conectores: any,
 *   servicios: any,
 *   sesion: {actual: () => {usuario:any, rol:any}|null},
 *   latencia: () => boolean,
 *   semilla: string,
 *   interno?: any,
 *   dormir?: (ms:number) => Promise<void>,
 *   alErrorInterno?: (e:any, donde:string) => void,
 * }} deps
 */
export function crearApi(deps) {
  const { almacen, reloj, planificador, bus, ajustes, sesion } = deps;
  const dormir = deps.dormir || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const azar = crearAzar(`${deps.semilla}|latencia-api`);
  /** @type {Map<string, Readonly<Recurso>>} */
  const porNombre = new Map(deps.recursos.map((r) => [r.nombre, r]));
  const problemas = deps.recursos.flatMap((r) => r.problemas);
  /** @type {Map<string, {codigo:import('../../contratos/api.js').CodigoError, restantes:number, mensaje?:string}>} */
  const inyectados = new Map();
  /** @type {{instante:string, metodo:string, mensaje:string}[]} */
  const errores = [];

  /** Latencia sesgada: la mayoría cerca de 80 ms, algunas hasta 450 ms. */
  const latencia = () => Math.round(80 + 370 * Math.pow(azar.siguiente(), 2.2));

  /** @param {string} clave */
  function tomarInyectado(clave) {
    for (const k of [clave, clave.split('.')[0] + '.*', '*']) {
      const f = inyectados.get(k);
      if (!f) continue;
      f.restantes -= 1;
      if (f.restantes <= 0) inyectados.delete(k);
      return f;
    }
    return null;
  }

  /**
   * ¿El rol puede usar el método? Comprueba el permiso y, si no lo tiene, el permiso alterno del
   * contrato (`permisoAlterno`: p. ej. `ajustes.horarios` para las reglas de horarios y servicios).
   * @param {any} ses @param {import('../../contratos/api.js').DefMetodo} def @param {any} entrada
   */
  function permitido(ses, def, entrada) {
    if (alcance(ses.rol, def.permiso)) return true;
    const alt = def.permisoAlterno;
    if (!alt || !alcance(ses.rol, alt.permiso)) return false;
    const grupo = POR_CLAVE.get(String(entrada?.clave ?? ''))?.grupo;
    return !!grupo && alt.gruposAjuste.includes(grupo);
  }

  /** @param {{usuario:any, rol:any}|null} ses @param {any[]} [auditadas] */
  function contexto(ses, auditadas = []) {
    const actorId = ses?.usuario?.id ?? null;
    return {
      /**
       * Detalle de auditoría del comando en curso (antes y después). Llámalo dentro de la transacción
       * del comando: si esta falla, el comando falla y no queda nada.
       * @param {{accion?:string, entidad?:string, entidadId?:string|null, antes?:any, despues?:any, motivo?:string|null, nombre?:string|null}} datos
       */
      auditar: (datos) => { auditadas.push(datos); },
      almacen,
      tx: (/** @type {any} */ fn) => almacen.tx(fn, { actorId }),
      reloj,
      ahora: reloj.ahora(),
      planificador,
      bus,
      sesion: ses,
      /** @param {string} clave */
      ajuste: (clave) => ajustes.leer(clave),
      ajustes: () => ajustes.todos(),
      /** @param {string} accion @param {any} [registro] */
      puede: (accion, registro) => puede(ses, accion, registro),
      conectores: deps.conectores,
      servicios: deps.servicios,
      error: errorApi,
      paginar,
      /** Solo para los recursos de PV-02 (sesión y demostración). */
      interno: deps.interno,
    };
  }

  /**
   * @param {string} recurso @param {string} metodo @param {'consultas'|'comandos'} tipo
   * @param {import('../../contratos/api.js').DefMetodo} def @param {Metodo|undefined} fn
   */
  function envolver(recurso, metodo, tipo, def, fn) {
    const clave = `${recurso}.${metodo}`;
    return async (/** @type {any} */ entrada = {}) => {
      try {
        const ses = sesion.actual();
        if (def.permiso !== null) {
          if (!ses) return fallo('SIN_SESION');
          if (def.permiso !== 'sesion' && !permitido(ses, def, entrada)) return fallo('SIN_PERMISO');
        }
        if (!fn) return fallo('NO_DISPONIBLE', 'Esta función todavía no está disponible.');
        if (deps.latencia()) await dormir(latencia());
        const inyectado = tomarInyectado(clave);
        if (inyectado) return fallo(inyectado.codigo, inyectado.mensaje);
        /** @type {any[]} */
        const auditadas = [];
        // Páginas del cliente (permiso público, salvo el propio ingreso): actúa el cliente por su enlace,
        // nunca la persona que tenga la sesión abierta en este navegador.
        const publico = def.permiso === null && recurso !== 'sesion';
        const datos = await fn(entrada ?? {}, contexto(publico ? null : ses, auditadas));
        if (tipo === 'comandos') {
          const despues = publico ? null : (sesion.actual() ?? ses);
          const actorId = despues?.usuario?.id ?? null;
          await almacen.tx((t) => {
            const generica = {
              instante: t.ahora, actorId, rol: despues?.rol ?? null, accion: clave, entidad: recurso,
              entidadId: entidadIdDe(datos, entrada), motivo: typeof entrada?.motivo === 'string' ? entrada.motivo : null,
              ...(publico ? { actorNombre: ACTOR_ENLACE_PERSONAL } : {}),
            };
            t.emitir('auditoria.registrada', { accion: auditadas[0]?.accion ?? generica.accion, entidad: auditadas[0]?.entidad ?? generica.entidad, entidadId: auditadas[0]?.entidadId ?? generica.entidadId });
            if (!auditadas.length) { t.insertar('auditoria', generica); return; }
            for (const a of auditadas) {
              t.insertar('auditoria', {
                ...generica,
                accion: a.accion ?? generica.accion,
                entidad: a.entidad ?? generica.entidad,
                entidadId: a.entidadId !== undefined ? a.entidadId : generica.entidadId,
                motivo: a.motivo !== undefined ? a.motivo : generica.motivo,
                antes: a.antes ?? null,
                despues: a.despues ?? null,
                ...(a.nombre ? { nombreRegistro: a.nombre } : {}),
              });
            }
          }, { actorId });
        }
        return ok(datos === undefined ? null : datos);
      } catch (e) {
        if (!(e instanceof ErrorAlmacen)) {
          errores.push({ instante: reloj.ahora(), metodo: clave, mensaje: String(/** @type {any} */ (e)?.stack || e) });
          if (errores.length > 100) errores.shift();
          deps.alErrorInterno?.(e, clave);
        }
        return traducirError(e);
      }
    };
  }

  /** @type {Record<string, Record<string, (entrada?:any) => Promise<any>>>} */
  const api = {};
  for (const [recurso, def] of Object.entries(API)) {
    const impl = porNombre.get(recurso);
    /** @type {Record<string, (entrada?:any) => Promise<any>>} */
    const metodos = {};
    for (const tipo of /** @type {const} */ (['consultas', 'comandos'])) {
      for (const [metodo, defMetodo] of Object.entries(def[tipo])) {
        metodos[metodo] = envolver(recurso, metodo, tipo, defMetodo, impl?.[tipo]?.[metodo]);
      }
    }
    api[recurso] = Object.freeze(metodos);
  }
  for (const nombre of porNombre.keys()) if (!API[nombre]) problemas.push(`Recurso registrado fuera del contrato: ${nombre}`);

  return {
    api: Object.freeze(api),
    /** Avisos de recursos que no encajan con el contrato (diagnóstico y pruebas). */
    problemas,
    /** Errores internos capturados (diagnóstico). */
    errores: () => errores.slice(),
    /**
     * Hace fallar las próximas `veces` llamadas de un método (`'clientes.listar'`, `'clientes.*'` o `'*'`).
     * @param {string} clave @param {import('../../contratos/api.js').CodigoError} codigo
     * @param {{veces?: number, mensaje?: string}} [opciones]
     */
    inyectarFallo(clave, codigo, opciones = {}) { inyectados.set(clave, { codigo, restantes: opciones.veces ?? 1, mensaje: opciones.mensaje }); },
    limpiarFallos() { inyectados.clear(); },
  };
}
