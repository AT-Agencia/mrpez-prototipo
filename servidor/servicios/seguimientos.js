// @ts-check
/**
 * Servicio compartido `seguimientos` (PV-12): inscribe clientes en los seguimientos automáticos y
 * ejecuta sus pasos. Toda decisión sale de `nucleo/seguimientos.js` (`debeInscribir`,
 * `siguienteAccion`, `efectoRespuesta`); el envío pasa por `servicios.mensajeria`, las tareas por
 * `servicios.tareas` y los bonos por `servicios.bonos` (PV-13) cuando existe.
 *
 *   servicios.seguimientos.inscribir(t, {seguimientoId, clienteId, acuarioId?, compraId?, inicio?, manual?}) → Inscripcion
 *   servicios.seguimientos.evaluar(t, {seguimiento, cliente, compra?, beneficio?, acuarioId?, atributos?}) → {inscribir, codigo?, motivo?}
 *   servicios.seguimientos.ejecutar(t, inscripcionId) → Promise<Inscripcion>   (lo llama la tarea `seguimientos.paso`)
 *   servicios.seguimientos.pausarPorRespuesta(t, {clienteId})                  (lo llama la mensajería)
 *   servicios.seguimientos.reanudarPorCierre(t, {clienteId})
 *   servicios.seguimientos.pausar(t, ins, {por, motivo?}) · reanudar(t, ins) · terminar(t, ins, {estado, motivo}) · saltarPaso(t, ins, motivo)
 *   servicios.seguimientos.programar(t, ins, instante)
 *
 * Tareas del planificador: `seguimientos.paso` {inscripcionId, pasoId}, clave
 * `paso:<inscripción>:<paso>@<instante>` (las del mundo inicial no llevan el instante). Una tarea
 * obsoleta no hace daño: `ejecutar` vuelve a decidir con el núcleo y, si aún no toca, solo reprograma.
 * Los mensajes llevan `origenId` = inscripción y `claveEvento` `seguimiento:<inscripción>:<paso>`.
 */
import { debeInscribir, siguienteAccion, efectoRespuesta, pasosDeVersion, programarPasos } from '../../nucleo/seguimientos.js';
import { estadoBeneficio } from '../../nucleo/agenda.js';
import { fechaCumpleanos, vigenciaBono, vigenciaPorDias } from '../../nucleo/bonos.js';
import { crearCodigoBono } from '../../nucleo/ids.js';
import { crearAzar } from '../../nucleo/azar.js';
import { nombreDePila } from '../../nucleo/texto.js';
import { formatoFecha, formatoPorcentaje } from '../../nucleo/formato.js';
import { compararInstantes, diaCivil, sumarDias } from '../../nucleo/tiempo.js';
import { errorApi } from '../api/base.js';

const ACTIVAS = ['activa', 'pausada'];
/** Pasos que una persona puede saltar (las esperas y condiciones se resuelven solas). */
const ACCIONABLES = ['enviar', 'tarea', 'bono'];

/** Error de API legible (la API base lo traduce tal cual). @param {any} codigo @param {string} mensaje @param {any} [detalles] */
const errorDe = (codigo, mensaje, detalles) => errorApi(codigo, mensaje, detalles);

/**
 * @param {{almacen:any, planificador:any, ajustes:any, servicios:Record<string, any>}} deps
 */
export default function crearServicioSeguimientos({ planificador, ajustes, servicios }) {
  const todos = () => (ajustes?.todos ? ajustes.todos() : {});

  /** Clave de la tarea de un paso. @param {string} insId @param {string} pasoId @param {string} cuando */
  const claveTarea = (insId, pasoId, cuando) => `paso:${insId}:${pasoId}@${cuando}`;

  /**
   * Programa la próxima ejecución de la inscripción (idempotente por inscripción, paso e instante).
   * @param {any} t @param {any} ins @param {string} cuando
   */
  function programar(t, ins, cuando) {
    const seg = t.obtener('seguimientos', ins.seguimientoId);
    const paso = seg ? pasosDeVersion(seg, ins.seguimientoVersion)[ins.pasoActual] : null;
    const momento = compararInstantes(cuando, t.ahora) < 0 ? t.ahora : cuando;
    return planificador.programar(t, { tipo: 'seguimientos.paso', ejecutarEn: momento, clave: claveTarea(ins.id, paso?.id ?? String(ins.pasoActual), momento), datos: { inscripcionId: ins.id, pasoId: paso?.id ?? null } });
  }

  /** Inscripciones vivas del cliente. @param {any} t @param {string} clienteId */
  const activasDe = (t, clienteId) => t.consultar('inscripciones', { indice: 'clienteId', valor: clienteId, filtro: (/** @type {any} */ i) => ACTIVAS.includes(i.estado) });

  /**
   * ¿Se inscribe? Usa `debeInscribir` del núcleo con el catálogo, el beneficio y las inscripciones vivas.
   * `manual`: una persona lo pide (o se reanuda un expediente): no se exige compra ni fecha.
   * @param {any} t @param {{seguimiento:any, cliente:any, compra?:any, beneficio?:any, acuarioId?:string|null, atributos?:any, manual?:boolean}} p
   */
  function evaluar(t, p) {
    const { seguimiento, cliente, compra, manual } = p;
    let productos;
    if (compra && !manual) {
      const ids = new Set((compra.lineas || []).map((/** @type {any} */ l) => l.productoId));
      productos = t.consultar('productos', { filtro: (/** @type {any} */ x) => ids.has(x.id) });
    }
    const seg = manual ? { ...seguimiento, disparador: { tipo: 'manual', config: {} } } : seguimiento;
    return debeInscribir({
      seguimiento: seg, cliente, compra: manual ? undefined : compra, inscripcionesActivas: cliente ? activasDe(t, cliente.id) : [],
      ahora: t.ahora, ajustes: todos(), productos, beneficio: p.beneficio, acuarioId: p.acuarioId ?? null, atributos: p.atributos,
    });
  }

  /**
   * Inscribe al cliente y programa su primer paso. Lanza `REGLA` con el motivo del núcleo si no procede.
   * @param {any} t
   * @param {{seguimientoId:string, clienteId:string, acuarioId?:string|null, compraId?:string|null, inicio?:string, manual?:boolean, beneficio?:any, atributos?:any, comprobado?:boolean}} datos
   */
  function inscribir(t, datos) {
    const seg = t.obtener('seguimientos', datos.seguimientoId);
    if (!seg) throw errorDe('NO_ENCONTRADO', 'Ese seguimiento no existe.');
    const cliente = t.obtener('clientes', datos.clienteId);
    if (!cliente) throw errorDe('NO_ENCONTRADO', 'Ese cliente no existe.');
    const compra = datos.compraId ? t.obtener('compras', datos.compraId) : null;
    const manual = datos.manual ?? !compra;
    if (!datos.comprobado) {
      const d = evaluar(t, { seguimiento: seg, cliente, compra, manual, beneficio: datos.beneficio, acuarioId: datos.acuarioId, atributos: datos.atributos });
      if (!d.inscribir) throw errorDe('REGLA', d.motivo ?? 'No se puede inscribir.', { codigo: d.codigo });
    }
    const inicio = datos.inicio ?? t.ahora;
    const ins = t.insertar('inscripciones', {
      seguimientoId: seg.id, seguimientoVersion: seg.versionPublicada || 1, clienteId: cliente.id,
      acuarioId: datos.acuarioId ?? null, compraId: compra?.id ?? null, ...(datos.categoriaId ? { categoriaId: datos.categoriaId } : {}), estado: 'activa', pasoActual: 0,
      proximoPasoEn: compararInstantes(inicio, t.ahora) < 0 ? t.ahora : inicio, iniciadaEn: inicio,
      pausadaPor: null, salidaMotivo: null, historica: false,
      esAcompanamiento: String(seg.clave ?? '').startsWith('acompanamiento') || seg.disparador?.tipo === 'compra-kit' && !seg.disparador?.config?.requiereBeneficio,
      manual: !!manual && !compra,
    });
    t.emitir('inscripcion.creada', { inscripcionId: ins.id, seguimientoId: seg.id, clienteId: cliente.id, compraId: ins.compraId ?? null });
    programar(t, ins, ins.proximoPasoEn);
    return ins;
  }

  // ── Contexto para el núcleo ────────────────────────────────────────────────

  /** @param {any} t @param {any} ins @param {any} cliente */
  function contexto(t, ins, cliente) {
    const desde = ins.iniciadaEn;
    const entrantes = t.consultar('mensajes', { indice: 'clienteId', valor: ins.clienteId, filtro: (/** @type {any} */ m) => m.direccion === 'entrante' && m.creadoEn >= desde, limite: 1 });
    const citas = t.consultar('citas', { indice: 'clienteId', valor: ins.clienteId, filtro: (/** @type {any} */ c) => c.creadoEn >= desde && c.estado !== 'cancelada' && (!ins.acuarioId || (c.acuarioIds || []).includes(ins.acuarioId)), limite: 1 });
    const bono = t.consultar('bonos', { indice: 'clienteId', valor: ins.clienteId, filtro: (/** @type {any} */ b) => b.origenId === ins.id, limite: 1 })[0] ?? null;
    const beneficios = t.consultar('beneficios', { indice: 'clienteId', valor: ins.clienteId, filtro: (/** @type {any} */ b) => !ins.compraId || b.compraId === ins.compraId });
    /** @type {Record<string, string>} */
    const categoriasCompradas = {};
    const categorias = new Map(t.consultar('categorias').map((/** @type {any} */ c) => [c.id, c.nombre]));
    const productos = new Map();
    for (const c of t.consultar('compras', { indice: 'clienteId', valor: ins.clienteId, filtro: (/** @type {any} */ x) => (x.tipoDocumento ?? 'factura') === 'factura' })) {
      if (ins.compraId && c.id === ins.compraId) continue;
      for (const l of c.lineas || []) {
        let p = productos.get(l.productoId);
        if (p === undefined) { p = t.obtener('productos', l.productoId) ?? null; productos.set(l.productoId, p); }
        if (!p) continue;
        for (const k of [p.categoriaId, categorias.get(p.categoriaId)]) if (k && (!categoriasCompradas[k] || categoriasCompradas[k] < c.fecha)) categoriasCompradas[k] = c.fecha;
      }
    }
    return {
      ahora: t.ahora, ajustes: todos(), cliente, respondio: entrantes.length > 0, reservo: citas.length > 0,
      bonoCanjeado: bono?.estado === 'canjeado', bonoValidoHasta: bono?.validoHasta ?? null,
      beneficioDisponible: beneficios.some((/** @type {any} */ b) => estadoBeneficio(b, t.ahora) === 'disponible'),
      categoriasCompradas,
    };
  }

  // ── Variables de las plantillas ────────────────────────────────────────────

  /**
   * @param {any} t @param {any} ins @param {any} seg @param {any} paso @param {any} cliente
   */
  function variablesDe(t, ins, seg, paso, cliente) {
    const plantilla = t.obtener('plantillas', paso.config.plantillaId) ?? t.consultar('plantillas', { filtro: (/** @type {any} */ p) => p.clave === paso.config.plantillaId, limite: 1 })[0];
    /** @type {Record<string, string>} */
    const v = { nombre: nombreDePila(cliente.nombre) || 'hola' };
    Object.assign(v, paso.config.variables || {});
    const pide = new Set([...(plantilla?.variables || []), ...((plantilla?.botones || []).flatMap((/** @type {any} */ b) => String(b.valor ?? '').match(/\{\{\s*(\w+)\s*\}\}/g) || []).map((/** @type {string} */ x) => x.replace(/[{}\s]/g, '')))]);
    const compra = ins.compraId ? t.obtener('compras', ins.compraId) : null;
    const acuario = ins.acuarioId ? t.obtener('acuarios', ins.acuarioId) : null;
    if (pide.has('producto') && !v.producto) {
      const kit = (compra?.lineas || []).map((/** @type {any} */ l) => t.obtener('productos', l.productoId)).find((/** @type {any} */ p) => p?.esKit);
      // Minúscula solo en la primera letra: «Pecera redonda 10 L» → «pecera redonda 10 L» (no «10 l»).
      v.producto = kit ? kit.nombre.replace(/^Kit /i, '').replace(/^\p{Lu}/u, (c) => c.toLowerCase()) : 'kit';
    }
    if (pide.has('acuario') && !v.acuario) v.acuario = acuario?.nombre?.toLowerCase() ?? 'tu acuario';
    if (pide.has('categoria') && !v.categoria && ins.categoriaId) {
      const cat = t.obtener('categorias', ins.categoriaId);
      if (cat?.nombre) v.categoria = String(cat.nombre).toLowerCase();
    }
    if (pide.has('categoria') && !v.categoria) v.categoria = 'un producto para tu acuario';
    const bono = t.consultar('bonos', { indice: 'clienteId', valor: ins.clienteId, filtro: (/** @type {any} */ b) => b.origenId === ins.id, limite: 1 })[0];
    if (bono) {
      v.porcentaje ??= formatoPorcentaje(bono.porcentaje / 100);
      v.codigo ??= bono.codigo;
    }
    if (pide.has('vence') && !v.vence) {
      const beneficio = t.consultar('beneficios', { indice: 'clienteId', valor: ins.clienteId, filtro: (/** @type {any} */ b) => !ins.compraId || b.compraId === ins.compraId, limite: 1 })[0];
      const hasta = bono?.validoHasta ?? beneficio?.validoHasta ?? null;
      if (hasta) v.vence = formatoFecha(hasta, 'larga');
    }
    if (pide.has('enlace') && !v.enlace && bono && servicios.enlaces?.emitir && /cumpleanos|bono/i.test(`${paso.config.plantillaClave ?? ''} ${plantilla?.clave ?? ''}`)) {
      // Página del bono: vale hasta 30 días después de la vigencia para poder decir que venció.
      const enlace = servicios.enlaces.emitir(t, { tipo: 'bono', clienteId: ins.clienteId, referenciaId: bono.id, validoHasta: sumarDias(bono.validoHasta, 30), reutilizar: true });
      v.enlace = servicios.enlaces.url ? servicios.enlaces.url(enlace) : `/#/p/bono/${enlace.token}`;
    }
    if (pide.has('enlace') && !v.enlace) {
      const reserva = /invitacion|aniversario|repetir|reserv/i.test(`${paso.config.plantillaClave ?? ''} ${plantilla?.clave ?? ''}`);
      if (reserva && servicios.enlaces?.emitir) {
        const vigencia = todos()['servicios.enlaceVigenciaDias'] ?? 14;
        const enlace = servicios.enlaces.emitir(t, { tipo: 'reserva', clienteId: ins.clienteId, referenciaId: ins.acuarioId ?? null, validoHasta: vigenciaPorDias(t.ahora, vigencia), reutilizar: true });
        v.enlace = servicios.enlaces.url ? servicios.enlaces.url(enlace) : `/#/p/reserva/${enlace.token}`;
      } else v.enlace = '/#/guia';
    }
    return { plantilla, variables: v, proposito: seg.proposito };
  }

  // ── Registro de pasos ──────────────────────────────────────────────────────

  /** @param {any} t @param {any} ins @param {any} paso @param {string} resultado @param {string|null} [motivo] @param {string|null} [mensajeId] */
  function registrarPaso(t, ins, paso, resultado, motivo = null, mensajeId = null) {
    const p = t.insertar('pasosEjecutados', {
      inscripcionId: ins.id, pasoId: paso.id, programadoPara: ins.proximoPasoEn ?? t.ahora, ejecutadoEn: t.ahora,
      resultado, motivo, mensajeId, seguimientoId: ins.seguimientoId, clienteId: ins.clienteId,
    });
    t.emitir('paso.ejecutado', { pasoEjecutadoId: p.id, inscripcionId: ins.id, pasoId: paso.id, resultado });
    return p;
  }

  /** Resultado del paso según el estado del mensaje. @param {any} m */
  function resultadoMensaje(m) {
    if (m.bloqueado || m.estado === 'cancelado') return 'omitido';
    if (m.estado === 'programado' || m.estado === 'retenido' || m.estado === 'envio-asistido') return 'retenido';
    if (String(m.estado).startsWith('fallido')) return 'fallido';
    return 'enviado';
  }

  /** Bono de cumpleaños (o de otro paso «bono»). @param {any} t @param {any} ins @param {any} paso @param {any} cliente */
  function emitirBono(t, ins, paso, cliente) {
    const previo = t.consultar('bonos', { indice: 'clienteId', valor: ins.clienteId, filtro: (/** @type {any} */ b) => b.origenId === ins.id, limite: 1 })[0];
    if (previo) return previo;
    const aj = todos();
    const porcentaje = Number(paso.config.porcentaje) || aj['cumpleanos.bonoPorcentaje'] || 15;
    let validoHasta;
    if (paso.config.vigencia === 'cumpleanos' && cliente.cumpleanos) {
      const anio = Number(diaCivil(ins.iniciadaEn).slice(0, 4));
      validoHasta = vigenciaBono(fechaCumpleanos(cliente.cumpleanos, anio, aj), aj);
    } else validoHasta = vigenciaPorDias(t.ahora, Number(paso.config.vigencia?.dias) || 30);
    const motivo = paso.config.vigencia === 'cumpleanos' ? 'cumpleanos' : 'servicio';
    if (servicios.bonos?.emitir) return servicios.bonos.emitir(t, { clienteId: ins.clienteId, motivo, porcentaje, validoHasta, origenId: ins.id });
    // Mientras Ofertas (PV-13) no registre su servicio, el bono se emite con la misma forma.
    let codigo = '';
    for (let i = 0; i < 20; i += 1) {
      codigo = crearCodigoBono(crearAzar(`bono|${ins.id}|${paso.id}|${i}`));
      if (!t.consultar('bonos', { indice: 'codigo', valor: codigo, limite: 1 }).length) break;
    }
    const bono = t.insertar('bonos', {
      codigo, clienteId: ins.clienteId, motivo, origenId: ins.id, porcentaje, emitidoEn: t.ahora, validoHasta, estado: 'vigente',
      canjeadoEn: null, compraId: null, documentoCanje: null,
    });
    t.emitir('bono.emitido', { bonoId: bono.id, clienteId: ins.clienteId, motivo, validoHasta });
    return bono;
  }

  // ── Motor ──────────────────────────────────────────────────────────────────

  /**
   * Ejecuta lo que toque de la inscripción hasta la próxima espera, una pausa o el final.
   * @param {any} t @param {string} inscripcionId
   */
  async function ejecutar(t, inscripcionId) {
    for (let guarda = 0; guarda < 80; guarda += 1) {
      const ins = t.obtener('inscripciones', inscripcionId);
      if (!ins || ins.estado !== 'activa') return ins;
      const seg = t.obtener('seguimientos', ins.seguimientoId);
      const cliente = t.obtener('clientes', ins.clienteId);
      if (!seg || !cliente) return terminar(t, ins, { estado: 'interrumpida', motivo: 'El seguimiento o el cliente ya no existen.' });
      const acc = siguienteAccion({ inscripcion: ins, seguimiento: seg, contexto: contexto(t, ins, cliente) });
      if (acc.accion === 'esperar') {
        if (!acc.proximoEn) return ins;
        const nueva = t.actualizar('inscripciones', ins.id, { pasoActual: acc.siguienteIndice ?? ins.pasoActual, proximoPasoEn: acc.proximoEn });
        programar(t, nueva, acc.proximoEn);
        return nueva;
      }
      if (acc.accion === 'terminar') {
        if (acc.paso?.tipo === 'condicion') registrarPaso(t, ins, acc.paso, acc.estadoFinal === 'interrumpida' ? 'condicion-no-cumplida' : 'condicion-cumplida', acc.motivo ?? null);
        return terminar(t, ins, { estado: acc.estadoFinal ?? 'completada', motivo: acc.motivo ?? null, indice: acc.siguienteIndice });
      }
      const paso = /** @type {any} */ (acc.paso);
      if (acc.accion === 'omitir') registrarPaso(t, ins, paso, 'omitido', acc.motivo ?? null);
      else if (acc.accion === 'enviar') {
        const { plantilla, variables } = variablesDe(t, ins, seg, paso, cliente);
        if (!plantilla) registrarPaso(t, ins, paso, 'omitido', 'La plantilla de este paso ya no existe.');
        else {
          const m = await servicios.mensajeria.enviar(t, {
            clienteId: ins.clienteId, plantillaId: plantilla.id, variables, proposito: acc.proposito ?? seg.proposito ?? 'servicio',
            origen: 'seguimiento', origenId: ins.id, claveEvento: `seguimiento:${ins.id}:${paso.id}`,
          });
          const resultado = resultadoMensaje(m);
          const motivo = resultado === 'enviado' ? null : (m.motivo ?? m.motivoRetencion ?? null);
          registrarPaso(t, ins, paso, resultado, motivo, m.id ?? null);
        }
      } else if (acc.accion === 'tarea') {
        const tarea = servicios.tareas.crear(t, {
          tipo: paso.config.tipo ?? 'general', titulo: `${paso.config.titulo ?? paso.titulo}: ${cliente.nombre}`.slice(0, 160),
          detalle: `Seguimiento «${seg.nombre}».`, clienteId: cliente.id, referencia: { coleccion: 'inscripciones', id: ins.id },
          rolDestino: paso.config.rolDestino ?? 'atencion', prioridad: paso.config.tipo === 'llamar' ? 'media' : 'baja', origen: 'automatica',
          venceEn: sumarDias(t.ahora, 2),
        });
        registrarPaso(t, ins, paso, 'tarea-creada', tarea?.titulo ?? null);
      } else if (acc.accion === 'bono') {
        const bono = emitirBono(t, ins, paso, cliente);
        registrarPaso(t, ins, paso, 'bono-emitido', bono ? `Bono ${bono.codigo} del ${bono.porcentaje} %` : null);
      }
      t.actualizar('inscripciones', ins.id, { pasoActual: acc.siguienteIndice ?? ins.pasoActual + 1, proximoPasoEn: t.ahora });
    }
    return t.obtener('inscripciones', inscripcionId);
  }

  // ── Intervenciones ─────────────────────────────────────────────────────────

  /**
   * @param {any} t @param {any} ins @param {{estado:string, motivo?:string|null, indice?:number}} op
   */
  function terminar(t, ins, { estado, motivo = null, indice }) {
    if (!ACTIVAS.includes(ins.estado)) return ins;
    const nueva = t.actualizar('inscripciones', ins.id, {
      estado, salidaMotivo: motivo, proximoPasoEn: null, pausadaPor: null, terminadaEn: t.ahora,
      ...(indice != null ? { pasoActual: indice } : {}),
    });
    t.emitir('inscripcion.terminada', { inscripcionId: ins.id, clienteId: ins.clienteId, estado, motivo });
    return nueva;
  }

  /** @param {any} t @param {any} ins @param {{por:'respuesta'|'persona'|'seguimiento-pausado', motivo?:string|null}} op */
  function pausar(t, ins, { por, motivo = null }) {
    if (ins.estado !== 'activa') return ins;
    const efecto = por === 'respuesta' ? efectoRespuesta(ins) : { estado: 'pausada', pausadaPor: por };
    const nueva = t.actualizar('inscripciones', ins.id, { estado: efecto.estado, pausadaPor: efecto.pausadaPor, pausaMotivo: motivo, pausadaEn: t.ahora });
    t.emitir('inscripcion.pausada', { inscripcionId: ins.id, clienteId: ins.clienteId, motivo: motivo ?? por });
    return nueva;
  }

  /** @param {any} t @param {any} ins */
  function reanudar(t, ins) {
    if (ins.estado !== 'pausada') return ins;
    const nueva = t.actualizar('inscripciones', ins.id, { estado: 'activa', pausadaPor: null, pausaMotivo: null, pausadaEn: null, proximoPasoEn: t.ahora });
    t.emitir('inscripcion.reanudada', { inscripcionId: ins.id, clienteId: ins.clienteId });
    programar(t, nueva, t.ahora);
    return nueva;
  }

  /**
   * Salta el siguiente paso accionable (mensaje, tarea o bono) sin ejecutarlo.
   * @param {any} t @param {any} ins @param {string|null} motivo
   */
  function saltarPaso(t, ins, motivo) {
    if (!ACTIVAS.includes(ins.estado)) throw errorDe('REGLA', 'Esta inscripción ya terminó.');
    const seg = t.obtener('seguimientos', ins.seguimientoId);
    const pasos = pasosDeVersion(seg, ins.seguimientoVersion);
    let i = ins.pasoActual ?? 0;
    while (i < pasos.length && !ACCIONABLES.includes(pasos[i].tipo)) i += 1;
    if (i >= pasos.length) throw errorDe('REGLA', 'No quedan mensajes ni tareas por saltar.');
    registrarPaso(t, { ...ins, proximoPasoEn: t.ahora }, pasos[i], 'omitido', motivo || 'Lo saltó una persona del equipo.');
    const nueva = t.actualizar('inscripciones', ins.id, { pasoActual: i + 1, proximoPasoEn: t.ahora });
    if (nueva.estado === 'activa') programar(t, nueva, t.ahora);
    return nueva;
  }

  /** Respuesta del cliente que necesita a una persona: pausa sus seguimientos activos. @param {any} t @param {{clienteId:string}} p */
  function pausarPorRespuesta(t, { clienteId }) {
    if (!clienteId) return [];
    return activasDe(t, clienteId).filter((/** @type {any} */ i) => i.estado === 'activa').map((/** @type {any} */ i) => pausar(t, i, { por: 'respuesta', motivo: 'El cliente respondió' }));
  }

  /** La conversación se cerró: siguen los seguimientos pausados por la respuesta. @param {any} t @param {{clienteId:string}} p */
  function reanudarPorCierre(t, { clienteId }) {
    if (!clienteId) return [];
    return activasDe(t, clienteId).filter((/** @type {any} */ i) => i.estado === 'pausada' && i.pausadaPor === 'respuesta').map((/** @type {any} */ i) => reanudar(t, i));
  }

  /**
   * Calendario previsto de una inscripción (pasos futuros con su instante), para la interfaz.
   * @param {any} seg @param {any} ins
   */
  function calendario(seg, ins) {
    return programarPasos(seg, ins.iniciadaEn, todos(), { version: ins.seguimientoVersion });
  }

  return { inscribir, evaluar, ejecutar, programar, pausar, reanudar, terminar, saltarPaso, pausarPorRespuesta, reanudarPorCierre, contexto, calendario, registrarPaso };
}
