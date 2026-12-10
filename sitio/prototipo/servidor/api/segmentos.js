// @ts-check
/**
 * Recurso `segmentos` (PV-13): segmentos predefinidos y guardados, conteo en vivo y audiencia con
 * exclusiones explicadas. Exporta las piezas de cálculo que usan `ofertas`, `oportunidades` y el
 * manejador del envío (`atributosOferta`, `audienciaDe`, `reglaDe`, `evolucionDe`).
 *
 * Reglas (todas del núcleo):
 * - Atributos, segmento y etapa: `nucleo/segmentos.js` (a través de la cartera de PV-10, que ya los
 *   calcula para toda la base y la memoriza por revisión y día).
 * - Exclusiones: la decisión del canal de `servicios.mensajeria.decidir` (`nucleo/canal.js`): baja,
 *   autorización de promociones, contacto sin WhatsApp, tope mensual de publicidad y horario.
 * - «Ya en conversación»: una conversación sin cerrar con el cliente; no se le cruza una oferta.
 */
import { definirRecurso } from './base.js';
import { cartera } from './clientes.js';
import { evaluarRegla } from '../../nucleo/segmentos.js';
import { crearAzar } from '../../nucleo/azar.js';
import { diaCivil, sumarDias, instante, finDeMes } from '../../nucleo/tiempo.js';
import { NOMBRES_SEGMENTO } from '../../contratos/entidades.js';

// ─────────────────────────────────────────────────────────────────────────────
// Atributos de audiencia
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Atributos del núcleo más los campos por los que se filtra una audiencia: segmento, etapa,
 * barrio, mes de cumpleaños, categorías compradas y valor de 12 meses.
 * @param {any} fila fila de la cartera de PV-10
 */
export function atributosOferta(fila) {
  const a = fila.atributos;
  return {
    ...a,
    segmento: fila.segmento ?? null,
    etapa: fila.etapa ?? null,
    barrio: fila.cliente.barrio ?? null,
    zonaId: fila.cliente.zonaId ?? null,
    mesCumpleanos: fila.cliente.cumpleanos?.mes ?? null,
    categorias: Object.keys(a.porCategoria || {}),
    valor12m: a.monto12m ?? 0,
  };
}

/** Regla efectiva de un segmento o de una regla suelta. @param {any} origen @param {{segmentoId?:string|null, regla?:any}} e */
export function reglaDe(origen, { segmentoId, regla }) {
  if (segmentoId) {
    const s = origen.obtener('segmentos', segmentoId);
    if (!s) return null;
    return s.regla;
  }
  return regla ?? null;
}

/** ¿La regla no tiene ninguna condición? @param {any} regla */
export const reglaVacia = (regla) => !regla || ((Array.isArray(regla.y) || Array.isArray(regla.o)) && !(regla.y ?? regla.o).length);

/**
 * Clientes que cumplen la regla a un instante.
 * @param {any} almacen @param {any} regla @param {string} ahora @param {Record<string, any>} ajustes
 * @returns {any[]} filas de la cartera con `atr`
 */
export function candidatosDe(almacen, regla, ahora, ajustes) {
  const { filas } = cartera(almacen, ahora, ajustes);
  const lista = [];
  for (const f of filas.values()) {
    const atr = atributosOferta(f);
    if (evaluarRegla(regla, atr)) lista.push({ ...f, atr });
  }
  return lista;
}

/** Categorías de exclusión según el código de la decisión del canal. */
const EXCLUSION_POR_CODIGO = {
  'baja-todo': 'baja', 'baja-promociones': 'baja',
  'promociones-revocado': 'sinConsentimiento', 'promociones-sin-registro': 'sinConsentimiento',
  'sin-contacto': 'sinCanal', 'sin-whatsapp': 'sinCanal', 'canal-sin-plantillas': 'sinCanal',
  'tope-mensual': 'tope',
};

/** Textos de cada exclusión para la interfaz. */
export const TEXTOS_EXCLUSION = {
  sinConsentimiento: 'Sin autorización de promociones',
  baja: 'Pidieron no recibir promociones',
  tope: 'Ya recibieron el máximo de promociones del mes',
  sinCanal: 'Sin WhatsApp donde escribirles',
  enConversacion: 'Tienen una conversación abierta con el equipo',
  otro: 'Otra regla del canal',
};

/** Plantilla de marketing aprobada de referencia (para medir la audiencia sin plantilla elegida). @param {any} origen */
export function plantillaReferencia(origen) {
  return origen.consultar('plantillas', { filtro: (/** @type {any} */ p) => p.categoria === 'marketing' && p.estadoAprobacion === 'aprobada', orden: 'id', limite: 1 })[0] ?? null;
}

/** ¿Este cliente cae en el grupo de control? Determinista por semilla. @param {string} semilla @param {string} clienteId @param {number} pct */
export function enControl(semilla, clienteId, pct) {
  if (!pct) return false;
  return crearAzar(`${semilla}|control|${clienteId}`).siguiente() < pct / 100;
}

/**
 * Audiencia de una oferta: candidatos, destinatarios, grupo de control y exclusiones con su motivo.
 * @param {{
 *   t: any, almacen: any, mensajeria: any, regla: any, plantillaId?: string|null, momento: string,
 *   ahora: string, ajustes: Record<string, any>, controlPct?: number, semilla?: string,
 * }} p
 */
export function audienciaDe(p) {
  const { t, almacen, mensajeria, regla, momento, ajustes } = p;
  const plantillaId = p.plantillaId || plantillaReferencia(t)?.id || null;
  const candidatos = candidatosDe(almacen, regla, p.ahora, ajustes);
  const enConversacion = new Set(t.consultar('conversaciones', { filtro: (/** @type {any} */ c) => c.estado !== 'cerrada' && !!c.clienteId }).map((/** @type {any} */ c) => c.clienteId));
  const excluidos = { sinConsentimiento: 0, baja: 0, tope: 0, sinCanal: 0, enConversacion: 0 };
  /** @type {{clienteId:string, codigo:string, motivo:string}[]} */
  const bloqueos = [];
  /** @type {any[]} */
  const destinatarios = [];
  /** @type {any[]} */
  const control = [];
  let retenidos = 0;
  for (const f of candidatos) {
    const cliente = f.cliente;
    if (enConversacion.has(cliente.id)) {
      excluidos.enConversacion += 1;
      bloqueos.push({ clienteId: cliente.id, codigo: 'en-conversacion', motivo: TEXTOS_EXCLUSION.enConversacion });
      continue;
    }
    const d = plantillaId
      ? mensajeria.decidir(t, { clienteId: cliente.id, plantillaId, proposito: 'promociones', origen: 'oferta', programadoPara: momento })
      : { resultado: 'bloquear', codigo: 'sin-contacto', motivo: 'No hay una plantilla de publicidad aprobada.' };
    if (d.resultado === 'bloquear') {
      const tipo = /** @type {keyof typeof excluidos} */ (EXCLUSION_POR_CODIGO[d.codigo] ?? 'sinCanal');
      excluidos[tipo] += 1;
      bloqueos.push({ clienteId: cliente.id, codigo: d.codigo ?? 'otro', motivo: d.motivo ?? TEXTOS_EXCLUSION[tipo] });
      continue;
    }
    if (d.resultado === 'retener') retenidos += 1;
    const fila = { cliente, atr: f.atr, segmento: f.segmento, etapa: f.etapa, retenerHasta: d.retenerHasta ?? null, costo: d.costo ?? 0 };
    if (enControl(p.semilla ?? 'estimacion', cliente.id, p.controlPct ?? 0)) control.push(fila);
    else destinatarios.push(fila);
  }
  return { total: candidatos.length, candidatos, destinatarios, control, excluidos, bloqueos, retenidos, plantillaId };
}

// ─────────────────────────────────────────────────────────────────────────────
// Tamaño y evolución
// ─────────────────────────────────────────────────────────────────────────────

/** @type {WeakMap<any, Map<string, any>>} */
const memoria = new WeakMap();

/** @param {any} almacen @param {string} clave @param {() => any} calcular */
function memo(almacen, clave, calcular) {
  let m = memoria.get(almacen);
  if (!m) { m = new Map(); memoria.set(almacen, m); }
  const completa = `${almacen.revision.peek()}|${clave}`;
  if (m.has(completa)) return m.get(completa);
  if (m.size > 60) m.clear();
  const v = calcular();
  m.set(completa, v);
  return v;
}

/**
 * Conteo de una regla a varias fechas pasadas (fin de cada uno de los últimos `meses` meses y hoy).
 * Recalcula la cartera a cada fecha con las reglas del núcleo y deja la de hoy memorizada.
 * @param {any} almacen @param {any} regla @param {string} ahora @param {Record<string, any>} ajustes @param {number} [meses]
 */
export function evolucionDe(almacen, regla, ahora, ajustes, meses = 6) {
  const hoy = diaCivil(ahora);
  return memo(almacen, `evolucion|${hoy}|${meses}|${JSON.stringify(regla)}`, () => {
    /** @type {{fecha:string, total:number}[]} */
    const puntos = [];
    let mes = `${hoy.slice(0, 8)}01`;
    const fechas = [];
    for (let i = 0; i < meses; i++) {
      mes = sumarDias(mes, -1).slice(0, 8) + '01';
      fechas.unshift(finDeMes(mes));
    }
    for (const fecha of fechas) {
      const momento = instante(fecha, '23:59');
      puntos.push({ fecha, total: candidatosDe(almacen, regla, momento, ajustes).length });
    }
    puntos.push({ fecha: hoy, total: candidatosDe(almacen, regla, ahora, ajustes).length });
    return puntos;
  });
}

/**
 * Tamaño hoy y hace 30 días de cada segmento.
 * @param {any} almacen @param {any[]} segmentos @param {string} ahora @param {Record<string, any>} ajustes
 */
function tamanos(almacen, segmentos, ahora, ajustes) {
  const hoy = diaCivil(ahora);
  return memo(almacen, `tamanos|${hoy}|${segmentos.map((s) => `${s.id}:${s.version}`).join(',')}`, () => {
    const antes = instante(sumarDias(hoy, -30), '23:59');
    const contar = (/** @type {string} */ momento) => {
      const { filas } = cartera(almacen, momento, ajustes);
      const atrs = [...filas.values()].map(atributosOferta);
      return new Map(segmentos.map((s) => [s.id, atrs.filter((a) => evaluarRegla(s.regla, a)).length]));
    };
    const previos = contar(antes);
    const actuales = contar(ahora);
    return { actuales, previos };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Validación de reglas
// ─────────────────────────────────────────────────────────────────────────────

/** Campos por los que se puede construir una audiencia. */
export const CAMPOS_REGLA = ['segmento', 'etapa', 'tiposAcuario', 'categorias', 'diasDesdeUltimaCompra', 'valor12m', 'monto12m', 'barrio', 'zonaId', 'mesCumpleanos', 'frecuencia12m', 'acuarios', 'tieneKit'];
const OPERADORES = ['=', '!=', '>', '>=', '<', '<=', 'en', 'no-en', 'existe', 'no-existe'];

/** @param {any} regla @returns {boolean} */
export function reglaValida(regla) {
  if (!regla || typeof regla !== 'object') return false;
  if (Array.isArray(regla.y)) return regla.y.every(reglaValida);
  if (Array.isArray(regla.o)) return regla.o.every(reglaValida);
  if (typeof regla.campo !== 'string' || !OPERADORES.includes(regla.operador)) return false;
  const base = regla.campo.split('.')[0];
  return CAMPOS_REGLA.includes(base) || base === 'porCategoria';
}

/** Nombre legible de un segmento predefinido por su id interno. @param {string} id */
export const nombreSegmento = (id) => /** @type {any} */ (NOMBRES_SEGMENTO)[id] ?? id;

// ─────────────────────────────────────────────────────────────────────────────
// Recurso
// ─────────────────────────────────────────────────────────────────────────────

/** Lector con la forma de una transacción (para los servicios que la piden). @param {any} ctx */
export function lector(ctx) {
  const a = ctx.almacen;
  return {
    ahora: ctx.ahora,
    obtener: (/** @type {string} */ c, /** @type {string} */ id) => a.obtener(c, id),
    consultar: (/** @type {string} */ c, /** @type {any} */ o) => a.consultar(c, o),
    contar: (/** @type {string} */ c, /** @type {any} */ o) => a.contar(c, o),
  };
}

export default definirRecurso('segmentos', {
  consultas: {
    async listar(_e, ctx) {
      const ajustes = ctx.ajustes();
      const segmentos = ctx.almacen.consultar('segmentos', { orden: 'id' });
      const { actuales, previos } = tamanos(ctx.almacen, segmentos, ctx.ahora, ajustes);
      const ofertas = ctx.almacen.consultar('ofertas');
      return segmentos.map((s) => {
        const tamano = actuales.get(s.id) ?? 0;
        const antes = previos.get(s.id) ?? 0;
        const usos = ofertas.filter((o) => o.segmentoId === s.id || (o.regla?.campo === 'segmento' && s.predefinido && (o.regla.valor === s.regla.valor || (Array.isArray(o.regla.valor) && o.regla.valor.includes(s.regla.valor))))).length;
        return { ...s, tamano, calculadoEn: ctx.ahora, variacionMes: tamano - antes, tamanoMesAnterior: antes, ofertas: usos };
      });
    },
    async evaluar({ regla, segmentoId, plantillaId, evolucion, muestra: cuantos = 8 }, ctx) {
      const efectiva = reglaDe(ctx.almacen, { segmentoId, regla });
      if (segmentoId && !efectiva) throw ctx.error('NO_ENCONTRADO', 'El segmento no existe.');
      if (efectiva && !reglaValida(efectiva)) throw ctx.error('VALIDACION', 'Alguna condición del segmento no es válida.');
      const ajustes = ctx.ajustes();
      const t = lector(ctx);
      const a = audienciaDe({ t, almacen: ctx.almacen, mensajeria: ctx.servicios.mensajeria, regla: efectiva, plantillaId, momento: ctx.ahora, ahora: ctx.ahora, ajustes });
      const orden = [...a.candidatos].sort((x, y) => (y.atr.valor12m ?? 0) - (x.atr.valor12m ?? 0));
      const verValor = ctx.puede('clientes.ver-valor');
      return {
        total: a.total,
        destinatarios: a.destinatarios.length,
        muestra: orden.slice(0, Math.min(50, Number(cuantos) || 8)).map((f) => ({
          id: f.cliente.id, nombre: f.cliente.nombre, barrio: f.cliente.barrio ?? null, segmento: f.segmento ?? null,
          ultimaCompra: f.atr.ultimaCompra, ...(verValor ? { valor12m: f.atr.valor12m } : {}),
          excluido: a.bloqueos.find((b) => b.clienteId === f.cliente.id)?.motivo ?? null,
        })),
        excluidos: a.excluidos,
        ...(evolucion ? { evolucion: evolucionDe(ctx.almacen, efectiva, ctx.ahora, ajustes) } : {}),
      };
    },
  },
  comandos: {
    async guardar({ segmento }, ctx) {
      if (!segmento || typeof segmento !== 'object') throw ctx.error('VALIDACION', 'Faltan los datos del segmento.');
      const nombre = String(segmento.nombre ?? '').trim();
      if (!nombre) throw ctx.error('VALIDACION', 'Ponle un nombre al segmento.');
      if (!reglaValida(segmento.regla) || reglaVacia(segmento.regla)) throw ctx.error('VALIDACION', 'Agrega al menos una condición válida.');
      const ajustes = ctx.ajustes();
      return ctx.tx((/** @type {any} */ t) => {
        const tamano = candidatosDe(ctx.almacen, segmento.regla, ctx.ahora, ajustes).length;
        const datos = { nombre, descripcion: String(segmento.descripcion ?? '').trim(), regla: segmento.regla, accionSugerida: segmento.accionSugerida ?? null, tamano, calculadoEn: ctx.ahora };
        if (segmento.id) {
          const previo = t.obtener('segmentos', segmento.id);
          if (!previo) throw ctx.error('NO_ENCONTRADO', 'El segmento no existe.');
          if (previo.predefinido) throw ctx.error('REGLA', 'Los segmentos predefinidos se ajustan desde Ajustes › Segmentos.');
          const nuevo = t.actualizar('segmentos', segmento.id, datos, segmento.version);
          ctx.auditar({ entidad: 'segmentos', entidadId: nuevo.id, antes: { nombre: previo.nombre, regla: previo.regla }, despues: { nombre: nuevo.nombre, regla: nuevo.regla }, nombre: nuevo.nombre });
          t.emitir('segmento.guardado', { segmentoId: nuevo.id });
          return nuevo;
        }
        const nuevo = t.insertar('segmentos', { ...datos, predefinido: false });
        ctx.auditar({ entidad: 'segmentos', entidadId: nuevo.id, antes: null, despues: { nombre: nuevo.nombre, regla: nuevo.regla }, nombre: nuevo.nombre });
        t.emitir('segmento.guardado', { segmentoId: nuevo.id });
        return nuevo;
      });
    },
  },
});

