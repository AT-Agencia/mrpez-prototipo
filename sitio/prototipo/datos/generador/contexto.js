// @ts-check
/**
 * Contexto compartido de la simulación y colecciones estáticas (personas del equipo, zonas,
 * catálogo, servicios, plantillas y seguimientos). Dueño: PV-03.
 */
import { valoresPorDefecto } from '../../contratos/ajustes.js';
import { FESTIVOS } from '../../nucleo/festivos.js';
import { crearAzar } from '../../nucleo/azar.js';
import { seguimientosPredefinidos, vincularPlantillas, PLANTILLAS_BASE } from '../../nucleo/seguimientos.js';
import { normalizarTexto } from '../../nucleo/texto.js';
import { CATEGORIAS, TIPOS_SERVICIO } from '../catalogos/productos.js';
import { ZONAS } from '../catalogos/lugares.js';
import { PLANTILLAS_SERVICIO, PLANTILLAS_SERVICIO_O4, CAMPANAS } from '../catalogos/textos.js';
import { Cola, crearFabrica, ms, iso, diaDe, DIA } from './util.js';

/**
 * @param {{semilla:string, inicio:string, ahora:string}} opciones
 */
export function crearContexto({ semilla, inicio, ahora }) {
  const ajustes = valoresPorDefecto();
  const az = crearAzar(semilla);
  const F = crearFabrica();
  const INICIO = ms(inicio);
  const AHORA = ms(ahora);
  const cola = new Cola();
  const festSet = new Set(FESTIVOS);

  const M = {
    semilla, ajustes, F, cola, INICIO, AHORA, ahoraIso: iso(AHORA), hoy: diaDe(AHORA),
    festivos: /** @type {string[]} */ ([...FESTIVOS]), festSet,
    az: {
      clientes: az.derivar('clientes'), compras: az.derivar('compras'), msg: az.derivar('mensajes'), conv: az.derivar('conversaciones'),
      srv: az.derivar('servicios'), seg: az.derivar('seguimientos'), ofe: az.derivar('ofertas'), tok: az.derivar('tokens'), cierre: az.derivar('cierre'),
    },
    /** Programa un evento. @param {number} t @param {Function} f @param {any} [d] */
    en(t, f, d) { cola.poner(t, f, d); },
    /** ¿Festivo o domingo? @param {number} t */
    noHabil(t) { const d = diaDe(t); return festSet.has(d) || new Date(t - 5 * 3600000).getUTCDay() === 0; },
    /** @type {Record<string, any>} */
    u: {},
    /** @type {Map<string, any>} */ cat: new Map(),
    /** @type {Map<string, any>} */ catPorId: new Map(),
    /** @type {Map<string, any[]>} */ prodPorCat: new Map(),
    /** @type {Map<string, any>} */ prod: new Map(),
    /** @type {Record<string, any[]>} */ kits: { acuario: [], pecera: [], bettera: [] },
    /** @type {any[]} */ servProd: [],
    /** @type {Record<string, any>} */ tipoServ: {},
    /** @type {any[]} */ zonas: [],
    /** @type {Map<string, any>} */ zonaPorBarrio: new Map(),
    /** @type {Map<string, any>} */ plantillas: new Map(),
    /** @type {Map<string, any>} */ seg: new Map(),
    /** Runtime de clientes por id. @type {Map<string, any>} */ cli: new Map(),
    /** @type {any[]} */ clientesOrden: [],
    /** Runtime de conversaciones por id de contacto. @type {Map<string, any>} */ convPorContacto: new Map(),
    /** @type {Map<string, any>} */ insRt: new Map(),
    /** Contadores para documentos de venta. */ num: { factura: 18431, nota: 1204, devolucion: 311 },
    /** Semana con entregas degradadas (alerta de caída de entregas). */
    semanaDegradada: { desde: ms('2026-10-13T00:00:00-05:00'), hasta: ms('2026-10-17T00:00:00-05:00') },
    /** Ganchos que rellenan los módulos. @type {Record<string, Function>} */
    h: {},
  };

  // ── Zonas ──────────────────────────────────────────────────────────────
  for (const z of ZONAS) {
    const e = F.nueva('zonas', { nombre: z.nombre, barrios: [...z.barrios], estado: z.estado }, INICIO);
    e._peso = z.peso;
    M.zonas.push(e);
    for (const b of z.barrios) M.zonaPorBarrio.set(normalizarTexto(b), e);
  }

  // ── Equipo (los cuatro del mundo mínimo y dos más) ──────────────────────
  const equipo = [
    { clave: 'admin', nombre: 'Valentina Ríos', iniciales: 'VR', rol: 'administracion', turno: 'manana', usuarioChatInterno: 'valentina.rios', correo: 'valentina.rios@ejemplo.test' },
    { clave: 'atencionM', nombre: 'Camilo Pérez', iniciales: 'CP', rol: 'atencion', turno: 'manana', usuarioChatInterno: 'camilo.perez', correo: 'camilo.perez@ejemplo.test' },
    { clave: 'coord', nombre: 'Daniela Ortiz', iniciales: 'DO', rol: 'coordinacion', turno: 'manana', usuarioChatInterno: 'daniela.ortiz', correo: 'daniela.ortiz@ejemplo.test' },
    { clave: 'tecA', nombre: 'Andrés Mejía', iniciales: 'AM', rol: 'tecnico', turno: 'manana', zonas: [M.zonas[0].id, M.zonas[1].id], capacidadHorasDia: 8, usuarioChatInterno: 'andres.mejia', correo: 'andres.mejia@ejemplo.test' },
    { clave: 'atencionT', nombre: 'Laura Gómez', iniciales: 'LG', rol: 'atencion', turno: 'tarde', usuarioChatInterno: 'laura.gomez', correo: 'laura.gomez@ejemplo.test' },
    { clave: 'tecB', nombre: 'Julián Cárdenas', iniciales: 'JC', rol: 'tecnico', turno: 'manana', zonas: [M.zonas[2].id, M.zonas[3].id, M.zonas[4].id], capacidadHorasDia: 8, usuarioChatInterno: null, correo: 'julian.cardenas@ejemplo.test' },
  ];
  for (const { clave, ...u } of equipo) M.u[clave] = F.nueva('usuarios', { ...u, activo: true }, INICIO);

  // ── Catálogo ───────────────────────────────────────────────────────────
  for (const c of CATEGORIAS) {
    const e = F.nueva('categorias', { nombre: c.nombre, consumible: c.consumible, cicloDias: c.cicloDias }, INICIO);
    M.cat.set(c.clave, e);
    M.catPorId.set(e.id, e);
    e._clave = c.clave;
    const lista = [];
    c.filas.forEach(([nombre, precio, duracion, extra = {}], i) => {
      const { esKit = false, familiaKit = null, litros, vivo, servicio, hastaLitros } = /** @type {any} */ (extra);
      const p = F.nueva('productos', {
        codigoOrigen: `${c.codigo}${String(i + 1).padStart(4, '0')}`, nombre, categoriaId: e.id, precio,
        esKit, familiaKit, incluyeMantenimiento: esKit && familiaKit === 'acuario',
        duracionConsumoDias: c.consumible ? (duracion ?? null) : null, sugerible: c.sugerible && !vivo, activo: true,
        ...(litros ? { litros } : {}), ...(vivo ? { alimentoVivo: true } : {}),
      }, INICIO);
      p._cat = c.clave;
      p._peso = 1 / Math.sqrt(precio);
      if (servicio) { p._servicio = servicio; p._hastaLitros = hastaLitros; M.servProd.push(p); }
      if (esKit) M.kits[/** @type {string} */ (familiaKit)].push(p);
      M.prod.set(p.id, p);
      lista.push(p);
    });
    M.prodPorCat.set(c.clave, lista);
  }
  for (const s of TIPOS_SERVICIO) {
    M.tipoServ[s.clave] = F.nueva('tiposServicio', { nombre: s.nombre, tipo: s.tipo, duracionMin: s.duracionMin, tarifas: s.tarifas.map((t) => ({ ...t })), incluidoPorKit: s.incluidoPorKit, activo: true }, INICIO);
  }

  // ── Plantillas ─────────────────────────────────────────────────────────
  const especiales = {
    'invitacion-incluido': { estadoAprobacion: 'recategorizada', calidad: 'media' },
    reactivacion: { estadoAprobacion: 'pausada', calidad: 'media' },
    reposicion: { calidad: 'sin-datos' },
  };
  const crearPlantilla = (/** @type {any} */ p, /** @type {number} */ en) => {
    const extra = /** @type {any} */ (especiales)[p.clave] || {};
    const e = F.nueva('plantillas', {
      nombre: p.nombre, categoria: p.categoria, proposito: p.proposito, idioma: 'es_CO', encabezado: null, cuerpo: p.cuerpo,
      pie: p.categoria === 'marketing' ? 'Responde BAJA si no quieres recibir más promociones.' : null,
      variables: [...p.variables], botones: p.botones.map((/** @type {any} */ b) => ({ ...b })),
      estadoAprobacion: extra.estadoAprobacion ?? p.estadoAprobacion ?? 'aprobada', motivoRechazo: p.motivoRechazo ?? null,
      calidad: extra.calidad ?? p.calidad ?? ((p.estadoAprobacion ?? 'aprobada') === 'aprobada' ? 'alta' : 'sin-datos'), clave: p.clave,
    }, en);
    M.plantillas.set(p.clave, e);
    return e;
  };
  for (const p of PLANTILLAS_BASE) crearPlantilla(p, INICIO);
  for (const p of PLANTILLAS_SERVICIO) crearPlantilla(p, INICIO);
  for (const c of CAMPANAS) {
    if (!c.cuerpo || M.plantillas.has(c.clave)) continue;
    const variables = ['nombre', ...(c.bono ? ['porcentaje', 'codigo', 'vence'] : [])];
    const en = c.fecha ? Math.max(INICIO, ms(`${c.fecha}T10:00:00-05:00`) - 6 * DIA) : INICIO;
    crearPlantilla({ clave: c.clave, nombre: c.nombre, categoria: 'marketing', proposito: 'promociones', cuerpo: c.cuerpo, variables, botones: [{ tipo: 'respuesta', texto: c.bono ? 'Lo quiero' : 'Me interesa' }, { tipo: 'respuesta', texto: 'No recibir promociones' }] }, en);
  }
  for (const p of PLANTILLAS_SERVICIO_O4) crearPlantilla(p, INICIO);

  // ── Seguimientos predefinidos ──────────────────────────────────────────
  const idsPorClave = Object.fromEntries([...M.plantillas].map(([k, v]) => [k, v.id]));
  for (const s of seguimientosPredefinidos(ajustes)) {
    const v = vincularPlantillas(s, idsPorClave);
    M.seg.set(s.clave, F.nueva('seguimientos', v, INICIO));
  }
  return M;
}

/** @typedef {ReturnType<typeof crearContexto>} Contexto */
