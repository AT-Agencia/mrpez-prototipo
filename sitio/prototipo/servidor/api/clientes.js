// @ts-check
/**
 * Recurso `clientes` (PV-10): directorio, hoja de vida, consentimientos, bajas, fusiones y venta de
 * mostrador. También exporta las piezas de cálculo que usan los demás recursos de PV-10
 * (`cartera`, `grupoDe`, `crearClienteEn`, `fusionarEn`).
 *
 * Reglas (todas del núcleo, ninguna reimplementada aquí):
 * - Atributos, segmento, etapa y próxima acción: `nucleo/segmentos.js`.
 * - Autorizaciones: `nucleo/canal.js` (`nivelConsentimiento`).
 * - Teléfono, documento y duplicados: `nucleo/conciliacion.js`.
 * Una ficha fusionada (`fusionadoEn` = id de la ficha que la absorbió) no aparece en las listas; sus
 * compras, contactos, acuarios y mensajes se leen como parte de la ficha de destino. Deshacer la
 * fusión solo borra la marca: no se movió ningún registro.
 */
import { definirRecurso, paginar } from './base.js';
import { atributosCliente, tercilesMonto, puntajeRFM, segmentoDe, etapaDe, proximaAccion } from '../../nucleo/segmentos.js';
import { nivelConsentimiento } from '../../nucleo/canal.js';
import { normalizarTelefono, normalizarDocumento, candidatosDuplicado } from '../../nucleo/conciliacion.js';
import { coberturaDe } from '../../nucleo/agenda.js';
import { coincideBusqueda } from '../../nucleo/texto.js';
import { diaCivil, sumarDias, compararInstantes } from '../../nucleo/tiempo.js';
import { formatoPesos, formatoFecha, formatoHora, formatoPorcentaje } from '../../nucleo/formato.js';
import { NOMBRES_SEGMENTO } from '../../contratos/entidades.js';
import servicioRevision from '../servicios/revision.js';

// ─────────────────────────────────────────────────────────────────────────────
// Fusión: grupos de fichas
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Id de la ficha vigente que representa a `id` (sigue la cadena de fusiones).
 * @param {{obtener:(c:string, id:string)=>any}} origen @param {string|null|undefined} id
 */
export function raizDe(origen, id) {
  let actual = id ? origen.obtener('clientes', id) : null;
  const vistos = new Set();
  while (actual?.fusionadoEn && !vistos.has(actual.id)) {
    vistos.add(actual.id);
    const sig = origen.obtener('clientes', actual.fusionadoEn);
    if (!sig) break;
    actual = sig;
  }
  return actual?.id ?? id ?? null;
}

/**
 * Ids de la ficha y de las fichas fusionadas en ella.
 * @param {{consultar:(c:string, op?:any)=>any[]}} origen @param {string} id
 */
export function grupoDe(origen, id) {
  const ids = [id];
  for (let i = 0; i < ids.length; i++) {
    for (const c of origen.consultar('clientes', { filtro: (x) => x.fusionadoEn === ids[i] })) if (!ids.includes(c.id)) ids.push(c.id);
  }
  return ids;
}

/** @param {any[]} lista @param {Set<string>} ids @param {string} campo */
const deGrupo = (lista, ids, campo = 'clienteId') => lista.filter((e) => ids.has(e[campo]));

// ─────────────────────────────────────────────────────────────────────────────
// Cartera: atributos, segmento y etapa de toda la base (memorizado por revisión y día)
// ─────────────────────────────────────────────────────────────────────────────

/** @type {WeakMap<any, {clave:string, datos:any}>} */
const memoria = new WeakMap();

/**
 * Calcula la cartera completa. Las compras de una ficha fusionada cuentan para su destino.
 * @param {any} almacen @param {string} ahora @param {Record<string, any>} ajustes
 */
export function cartera(almacen, ahora, ajustes) {
  const clave = `${almacen.revision.peek()}|${diaCivil(ahora)}`;
  const previa = memoria.get(almacen);
  if (previa && previa.clave === clave) return previa.datos;

  const todos = almacen.consultar('clientes');
  const raiz = new Map();
  for (const c of todos) raiz.set(c.id, c.fusionadoEn ? raizDe(almacen, c.id) : c.id);
  const vigentes = todos.filter((c) => !c.fusionadoEn);
  const productos = almacen.consultar('productos');
  const categorias = almacen.consultar('categorias');
  const kits = new Set(productos.filter((p) => p.esKit).map((p) => p.id));

  /** @type {Map<string, any[]>} */ const comprasPor = new Map();
  for (const v of almacen.consultar('compras', { filtro: (v) => !!v.clienteId && !v.ventaMostrador })) {
    const r = raiz.get(v.clienteId) ?? v.clienteId;
    if (!comprasPor.has(r)) comprasPor.set(r, []);
    comprasPor.get(r).push(v);
  }
  /** @type {Map<string, any[]>} */ const acuariosPor = new Map();
  for (const a of almacen.consultar('acuarios', { filtro: (a) => a.activo !== false })) {
    const r = raiz.get(a.clienteId) ?? a.clienteId;
    if (!acuariosPor.has(r)) acuariosPor.set(r, []);
    acuariosPor.get(r).push(a);
  }
  /** @type {Map<string, any[]>} */ const contactosPor = new Map();
  for (const c of almacen.consultar('contactos', { filtro: (c) => !!c.clienteId })) {
    const r = raiz.get(c.clienteId) ?? c.clienteId;
    if (!contactosPor.has(r)) contactosPor.set(r, []);
    contactosPor.get(r).push(c);
  }
  /** @type {Map<string, any[]>} */ const inscripcionesPor = new Map();
  for (const i of almacen.consultar('inscripciones', { filtro: (i) => i.estado === 'activa' || i.estado === 'pausada' })) {
    const r = raiz.get(i.clienteId) ?? i.clienteId;
    if (!inscripcionesPor.has(r)) inscripcionesPor.set(r, []);
    inscripcionesPor.get(r).push(i);
  }

  const mesActual = diaCivil(ahora).slice(0, 7);
  /** @type {Map<string, any>} */ const filas = new Map();
  for (const c of vigentes) {
    const compras = comprasPor.get(c.id) || [];
    // atributosCliente filtra por `clienteId`: las compras de fichas fusionadas se leen como propias.
    const propias = compras.map((v) => (v.clienteId === c.id ? v : { ...v, clienteId: c.id }));
    const atributos = atributosCliente(c, propias, ahora, ajustes, { productos, categorias, acuarios: (acuariosPor.get(c.id) || []).map((a) => ({ ...a, clienteId: c.id })) });
    const kitEsteMes = compras.some((v) => diaCivil(v.fecha).slice(0, 7) === mesActual && compararInstantes(v.fecha, ahora) <= 0
      && (v.tipoDocumento ?? 'factura') === 'factura' && (v.lineas || []).some((l) => kits.has(l.productoId)));
    filas.set(c.id, { cliente: c, atributos, compras, kitEsteMes });
  }
  const terciles = tercilesMonto([...filas.values()].map((f) => f.atributos.monto12m));
  for (const f of filas.values()) {
    f.rfm = puntajeRFM(f.atributos, ajustes, terciles);
    f.segmento = segmentoDe(f.atributos, f.rfm, ajustes);
    f.inscripciones = inscripcionesPor.get(f.cliente.id) || [];
    f.etapa = etapaDe(f.cliente, f.atributos, { inscripcionesActivas: f.inscripciones }, ajustes);
    f.contactos = contactosPor.get(f.cliente.id) || [];
    f.acuarios = acuariosPor.get(f.cliente.id) || [];
  }
  const datos = { filas, terciles, kits, raiz };
  memoria.set(almacen, { clave, datos });
  return datos;
}

/** Contacto por el que se le puede escribir, o null. @param {any} cliente @param {any[]} contactos */
export function canalContactable(cliente, contactos) {
  if (cliente.baja === 'todo') return null;
  const wa = contactos.find((c) => c.canal === 'whatsapp' && !c.sinWhatsapp && (c.telefono ? normalizarTelefono(c.telefono).valido : true));
  if (wa) return 'whatsapp';
  const otro = contactos.find((c) => ['messenger', 'instagram'].includes(c.canal));
  if (otro) return otro.canal;
  if (contactos.some((c) => c.telefono && normalizarTelefono(c.telefono).valido)) return 'telefono';
  return null;
}

/** Teléfono principal en E.164 o null. @param {any[]} contactos */
export const telefonoPrincipal = (contactos) => (contactos.find((c) => c.principal && c.telefono) ?? contactos.find((c) => c.telefono))?.telefono ?? null;

/**
 * Comprueba que la sesión puede ver la ficha. El técnico solo ve los clientes de sus visitas.
 * @param {any} ctx @param {string} clienteId
 */
export function puedeVerCliente(ctx, clienteId) {
  if (ctx.sesion?.rol !== 'tecnico') return ctx.puede('clientes.ver');
  const grupo = new Set(grupoDe(ctx.almacen, clienteId));
  const tecnicoIds = [...new Set(ctx.almacen.consultar('citas', { filtro: (c) => grupo.has(c.clienteId) }).map((c) => c.tecnicoId).filter(Boolean))];
  return ctx.puede('clientes.ver', { id: clienteId, tecnicoIds });
}

/** Clientes visibles para el técnico (los de sus visitas). @param {any} ctx */
function clientesDelTecnico(ctx) {
  const uid = ctx.sesion?.usuario?.id;
  return new Set(ctx.almacen.consultar('citas', { indice: 'tecnicoId', valor: uid }).map((c) => raizDe(ctx.almacen, c.clienteId)));
}

// ─────────────────────────────────────────────────────────────────────────────
// Escrituras compartidas (dentro de una transacción)
// ─────────────────────────────────────────────────────────────────────────────

/** @param {any} ctx @param {string} mensaje @param {any} [detalles] */
const invalido = (ctx, mensaje, detalles) => ctx.error('VALIDACION', mensaje, detalles);

/**
 * Documento normalizado desde `{tipo, numero}` o texto. Null si viene vacío.
 * @param {any} documento
 */
export function documentoDesde(documento) {
  if (!documento) return null;
  const tipo = typeof documento === 'string' ? 'CC' : (documento.tipo || 'CC');
  const numero = String(typeof documento === 'string' ? documento : documento.numero ?? '').trim();
  const normalizado = normalizarDocumento(tipo, numero);
  if (!normalizado) return null;
  return { tipo, numero: normalizado, normalizado };
}

/**
 * Autorización a partir de un booleano o `{estado, evidencia}`.
 * @param {any} valor @param {string} ahora @param {string} origen
 */
function consentimientoDesde(valor, ahora, origen) {
  if (valor === undefined || valor === null) return { estado: 'sin-registro' };
  const estado = typeof valor === 'boolean' ? (valor ? 'otorgado' : 'sin-registro') : valor.estado;
  if (!['otorgado', 'revocado', 'sin-registro'].includes(estado)) return { estado: 'sin-registro' };
  if (estado === 'sin-registro') return { estado };
  const evidencia = typeof valor === 'object' && valor.evidencia ? String(valor.evidencia).slice(0, 140) : (origen === 'mostrador' ? 'Autorizó en caja' : 'Registrado por el equipo');
  return { estado, fecha: ahora, origen, evidencia };
}

/**
 * Registro de actividad con antes y después (además del que pone la API base).
 * @param {any} t @param {string} accion @param {string} clienteId @param {any} antes @param {any} despues @param {string|null} [motivo]
 */
function auditar(t, accion, clienteId, antes, despues, motivo = null) {
  t.insertar('auditoria', { instante: t.ahora, actorId: t.actorId, rol: null, accion, entidad: 'clientes', entidadId: clienteId, antes, despues, motivo });
}

/**
 * Crea un cliente (y su contacto de WhatsApp) dentro de `t`. Abre un caso de duplicado si el
 * documento o el teléfono ya existen en otra ficha.
 * @param {any} t @param {any} ctx
 * @param {{nombre:string, tipo?:string, documento?:any, telefono?:string, canal?:string, cumpleanos?:any,
 *   consentimientos?:any, direccion?:string, barrio?:string, origen?:string}} datos
 */
export function crearClienteEn(t, ctx, datos) {
  const nombre = String(datos.nombre ?? '').trim().replace(/\s+/g, ' ');
  if (nombre.length < 3) throw invalido(ctx, 'Escribe el nombre completo del cliente.', { campo: 'nombre' });
  const tipo = datos.tipo === 'empresa' ? 'empresa' : 'persona';
  const documento = documentoDesde(datos.documento);
  if (datos.documento && !documento) throw invalido(ctx, 'El número de documento no es válido.', { campo: 'documento' });
  if (documento) {
    const mismo = t.consultar('clientes', { filtro: (c) => !c.fusionadoEn && c.documento?.normalizado === documento.normalizado, limite: 1 })[0];
    if (mismo) throw invalido(ctx, `Ya existe un cliente con ese documento: ${mismo.nombre}.`, { campo: 'documento', clienteId: mismo.id });
  }
  let telefono = null;
  if (datos.telefono) {
    const n = normalizarTelefono(datos.telefono);
    if (!n.valido || !n.e164) throw invalido(ctx, n.motivo === 'no-movil' ? 'Ese número es fijo: escribe un celular para WhatsApp.' : 'El celular debe tener 10 dígitos y empezar por 3.', { campo: 'telefono' });
    telefono = n.e164;
  }
  let cumpleanos = null;
  if (datos.cumpleanos && datos.cumpleanos.dia && datos.cumpleanos.mes) {
    const dia = Number(datos.cumpleanos.dia); const mes = Number(datos.cumpleanos.mes);
    if (!(mes >= 1 && mes <= 12 && dia >= 1 && dia <= 31)) throw invalido(ctx, 'La fecha de cumpleaños no es válida.', { campo: 'cumpleanos' });
    cumpleanos = { dia, mes };
  }
  const origen = ['mostrador', 'manual', 'conversacion'].includes(String(datos.origen)) ? datos.origen : 'manual';
  const origenConsentimiento = origen === 'mostrador' ? 'mostrador' : 'equipo';
  const barrio = datos.barrio ? String(datos.barrio).trim() : null;
  const cobertura = barrio ? coberturaDe(barrio, t.consultar('zonas')) : { zonaId: null };
  const consentimientos = {
    servicio: consentimientoDesde(datos.consentimientos?.servicio, t.ahora, origenConsentimiento),
    promociones: consentimientoDesde(datos.consentimientos?.promociones, t.ahora, origenConsentimiento),
  };
  const cliente = t.insertar('clientes', {
    nombre, tipo, documento, cumpleanos,
    direccion: datos.direccion ? String(datos.direccion).trim() : null, barrio, zonaId: cobertura.zonaId, direccionVerificada: false,
    consentimientos, baja: null, origen, etiquetas: [], responsableId: null, clienteDesde: diaCivil(t.ahora),
    etapa: 'prospecto', segmento: null, fusionadoEn: null,
  });
  if (telefono) {
    const ajenos = t.consultar('contactos', { indice: 'telefono', valor: telefono }).filter((c) => c.clienteId);
    t.insertar('contactos', {
      clienteId: cliente.id, canal: datos.canal === 'telefono' ? 'telefono' : 'whatsapp', identificador: telefono, telefono,
      nombreVisible: nombre.split(' ')[0], principal: true, compartido: false, sinWhatsapp: false, verificado: false,
    });
    if (ajenos.length) {
      const candidatos = candidatosDuplicado(cliente, t.consultar('clientes', { filtro: (c) => ajenos.some((a) => a.clienteId === c.id) }), t.consultar('contactos', { filtro: (c) => c.clienteId === cliente.id || ajenos.some((a) => a.clienteId === c.clienteId) }));
      if (candidatos.length) (ctx.servicios?.revision ?? servicioRevision).abrir(t, { tipo: 'duplicado', referencia: { coleccion: 'clientes', id: cliente.id }, candidatos, impacto: 'Dos fichas comparten el mismo celular: podrían ser la misma persona.' });
    }
  }
  t.emitir('cliente.creado', { clienteId: cliente.id, origen });
  for (const p of /** @type {const} */ (['servicio', 'promociones'])) {
    if (consentimientos[p].estado !== 'sin-registro') t.emitir('consentimiento.cambiado', { clienteId: cliente.id, proposito: p, estado: consentimientos[p].estado, origen: origenConsentimiento });
  }
  return cliente;
}

/**
 * Fusiona `origenId` en `destinoId` dentro de `t`. Reversible durante `ventas.deshacerFusionDias`.
 * @param {any} t @param {any} ctx @param {string} origenId @param {string} destinoId
 */
export function fusionarEn(t, ctx, origenId, destinoId) {
  if (!origenId || !destinoId || origenId === destinoId) throw invalido(ctx, 'Elige dos fichas distintas para fusionar.');
  const origen = t.obtener('clientes', origenId);
  const destino = t.obtener('clientes', destinoId);
  if (!origen || !destino) throw ctx.error('NO_ENCONTRADO', 'No encontramos una de las dos fichas.');
  if (origen.fusionadoEn || destino.fusionadoEn) throw ctx.error('REGLA', 'Una de las fichas ya se fusionó con otra.');
  const dias = ctx.ajuste('ventas.deshacerFusionDias');
  const deshacerHasta = sumarDias(t.ahora, dias);
  t.actualizar('clientes', origenId, { fusionadoEn: destinoId, fusion: { destinoId, en: t.ahora, deshacerHasta, por: t.actorId } });
  auditar(t, 'cliente.fusion', destinoId, null, { origenId, destinoId, deshacerHasta }, `${origen.nombre} se fusionó en ${destino.nombre}`);
  t.emitir('cliente.fusionado', { origenId, destinoId, deshacerHasta });
  for (const caso of t.consultar('revision', { filtro: (r) => r.estado === 'abierto' && r.tipo === 'duplicado' && r.referencia?.coleccion === 'clientes'
    && [origenId, destinoId].includes(r.referencia.id) && (r.candidatos || []).some((c) => [origenId, destinoId].includes(c.clienteId)) })) {
    t.actualizar('revision', caso.id, { estado: 'resuelto', resolucion: 'fusionar', resueltoPor: t.actorId, resueltoEn: t.ahora });
    t.emitir('revision.resuelta', { casoId: caso.id, resolucion: 'fusionar' });
  }
  return { destino: t.obtener('clientes', destinoId), deshacerHasta };
}

// ─────────────────────────────────────────────────────────────────────────────
// Lectura de una ficha
// ─────────────────────────────────────────────────────────────────────────────

const NOMBRE_TIPO_ACUARIO = { acuario: 'Acuario', pecera: 'Pecera', bettera: 'Bettera' };

/**
 * Mantenimientos de un acuario: último realizado, próximo agendado o sugerido por su frecuencia.
 * @param {any} origen @param {any} acuario @param {string} ahora
 */
export function mantenimientosDe(origen, acuario, ahora) {
  const citas = origen.consultar('citas', { filtro: (c) => (c.acuarioIds || []).includes(acuario.id) });
  const realizadas = citas.filter((c) => c.estado === 'realizada').sort((a, b) => compararInstantes(b.inicio, a.inicio));
  const futuras = citas.filter((c) => !['realizada', 'fallida', 'cancelada'].includes(c.estado) && compararInstantes(c.inicio, ahora) >= 0)
    .sort((a, b) => compararInstantes(a.inicio, b.inicio));
  const ultimo = realizadas[0] ? diaCivil(realizadas[0].inicio) : null;
  let proximo = null;
  if (futuras[0]) proximo = { fecha: diaCivil(futuras[0].inicio), texto: 'agendado', citaId: futuras[0].id };
  else if (ultimo && acuario.frecuenciaMantenimientoDias) {
    const fecha = sumarDias(ultimo, acuario.frecuenciaMantenimientoDias);
    proximo = { fecha, texto: 'sugerido', atrasado: fecha < diaCivil(ahora) };
  }
  return { ultimo, proximo, citas };
}

/** Beneficio de mantenimiento incluido vigente del acuario. @param {any} origen @param {any} acuario @param {string} ahora */
function beneficioDe(origen, acuario, ahora) {
  const b = origen.consultar('beneficios', { filtro: (x) => x.acuarioId === acuario.id && x.estado === 'disponible' && compararInstantes(ahora, x.validoHasta) <= 0 })[0];
  return b ? { id: b.id, validoHasta: b.validoHasta, texto: `Mantenimiento incluido hasta el ${formatoFecha(b.validoHasta, 'corta')}` } : null;
}

/** @param {any} ctx @param {string[]} ids */
function nombresUsuarios(ctx, ids) {
  const m = new Map();
  for (const id of ids) if (id && !m.has(id)) m.set(id, ctx.almacen.obtener('usuarios', id)?.nombre ?? null);
  return m;
}

/**
 * Datos de cartera de un cliente, con valor solo si la sesión puede verlo.
 * @param {any} fila @param {any} ctx
 */
function resumenFila(fila, ctx) {
  const verValor = ctx.puede('clientes.ver-valor');
  const c = fila.cliente;
  return {
    id: c.id,
    nombre: c.nombre,
    tipo: c.tipo,
    etapa: fila.etapa,
    segmento: verValor ? fila.segmento : undefined,
    ultimaCompra: fila.atributos.ultimaCompra,
    valor12m: verValor ? fila.atributos.monto12m : undefined,
    compras12m: fila.atributos.frecuencia12m,
    canalContactable: canalContactable(c, fila.contactos),
    consentimientos: { servicio: nivelConsentimiento(c, 'servicio'), promociones: nivelConsentimiento(c, 'promociones') },
    telefono: telefonoPrincipal(fila.contactos),
    barrio: c.barrio ?? null,
    acuarios: fila.acuarios.length,
    seguimiento: fila.inscripciones[0] ? fila.inscripciones[0].seguimientoId : null,
    responsableId: c.responsableId ?? null,
    cumpleanos: c.cumpleanos ?? null,
    sinDocumento: !c.documento,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Línea de tiempo
// ─────────────────────────────────────────────────────────────────────────────

const ESTADO_MENSAJE = {
  programado: 'programado', retenido: 'retenido', 'en-cola': 'en cola', aceptado: 'enviado', enviado: 'enviado', entregado: 'entregado',
  leido: 'leído', fallido: 'falló', 'fallido-definitivo': 'falló', cancelado: 'cancelado', 'envio-asistido': 'para envío asistido', recibido: 'recibido',
};
const ESTADO_CITA = { reservada: 'reservada', confirmada: 'confirmada', 'en-camino': 'técnico en camino', 'en-curso': 'en curso', realizada: 'realizada', fallida: 'no se pudo hacer', cancelada: 'cancelada' };
const MOTIVO_BONO = { cumpleanos: 'de cumpleaños', oferta: 'de oferta', servicio: 'de servicio' };

/** @param {string} s @param {number} n */
const recortar = (s, n = 110) => (s && s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/**
 * Elementos de la línea de tiempo de una ficha (todas las fichas de su grupo).
 * @param {any} ctx @param {string} id
 */
function elementosLinea(ctx, id) {
  const a = ctx.almacen;
  const ids = new Set(grupoDe(a, id));
  const ahora = ctx.ahora;
  const pasado = (/** @type {string} */ i) => i && compararInstantes(i, ahora) <= 0;
  const productos = new Map(a.consultar('productos').map((p) => [p.id, p]));
  const servicios = new Map(a.consultar('tiposServicio').map((s) => [s.id, s]));
  const seguimientos = new Map(a.consultar('seguimientos').map((s) => [s.id, s]));
  const usuarios = new Map(a.consultar('usuarios').map((u) => [u.id, u]));
  /** @type {any[]} */
  const items = [];

  for (const v of a.consultar('compras', { filtro: (v) => ids.has(v.clienteId) && pasado(v.fecha) })) {
    const nombres = (v.lineas || []).map((l) => productos.get(l.productoId)?.nombre).filter(Boolean);
    const lista = nombres.slice(0, 2).join(' y ') + (nombres.length > 2 ? ` y ${nombres.length - 2} más` : '');
    const ajuste = v.tipoDocumento !== 'factura';
    items.push({
      instante: v.fecha, tipo: 'compra',
      titulo: ajuste ? `${v.tipoDocumento === 'devolucion' ? 'Devolución' : 'Nota crédito'} por ${formatoPesos(v.total)}` : `Compra por ${formatoPesos(v.total)}`,
      detalle: `${lista || 'Sin detalle de productos'} · ${v.documento.canonico}${v.origen === 'mostrador' ? ', registrada en mostrador' : v.corte ? `, detectada en el corte de ${formatoHora(v.corte)}` : ''}`,
      origen: v.origen === 'sincronizacion' ? 'automatica' : 'persona',
      enlace: `/clientes/${id}/compras?compra=${v.id}`,
    });
  }
  for (const m of a.consultar('mensajes', { filtro: (m) => ids.has(m.clienteId) && m.direccion !== 'interna' })) {
    const cuando = m.direccion === 'entrante' ? m.creadoEn : (m.enviadoEn || m.programadoPara || m.creadoEn);
    if (!pasado(cuando)) continue;
    // En los seguimientos, `origenId` es la inscripción (ver servidor/servicios/seguimientos.js).
    const ins = m.origen === 'seguimiento' && m.origenId ? a.obtener('inscripciones', m.origenId) : null;
    const seg = ins ? seguimientos.get(ins.seguimientoId) : null;
    const autor = m.autorId ? usuarios.get(m.autorId)?.nombre : null;
    let titulo;
    if (m.direccion === 'entrante') titulo = `Escribió: «${recortar(m.cuerpo, 90)}»`;
    else if (m.origen === 'seguimiento') titulo = seg ? `Mensaje automático de «${seg.nombre}»` : 'Mensaje automático del seguimiento';
    else if (m.origen === 'oferta') titulo = 'Mensaje de oferta';
    else if (m.origen === 'servicio') titulo = 'Aviso de servicio';
    else titulo = autor ? `Mensaje de ${autor}` : 'Mensaje enviado';
    items.push({
      instante: cuando, tipo: 'mensaje', titulo,
      detalle: m.direccion === 'entrante' ? null : `${recortar(m.cuerpo)} · ${ESTADO_MENSAJE[m.estado] ?? m.estado}`,
      origen: m.direccion === 'entrante' ? 'persona' : (['seguimiento', 'oferta', 'servicio', 'sistema'].includes(m.origen) ? 'automatica' : 'persona'),
      enlace: ins ? `/seguimientos/${ins.seguimientoId}?inscripcion=${ins.id}` : m.conversacionId ? `/conversaciones/${m.conversacionId}` : undefined,
    });
  }
  for (const c of a.consultar('citas', { filtro: (c) => ids.has(c.clienteId) && pasado(c.creadoEn) })) {
    const tecnico = c.tecnicoId ? usuarios.get(c.tecnicoId)?.nombre?.split(' ')[0] : null;
    const tipo = servicios.get(c.tipoServicioId)?.nombre ?? 'Visita';
    items.push({
      instante: pasado(c.inicio) ? c.inicio : c.creadoEn, tipo: 'visita',
      titulo: pasado(c.inicio) ? `${tipo}${tecnico ? ` con ${tecnico}` : ''}` : `${tipo} agendada para el ${formatoFecha(c.inicio, 'dia')}, ${formatoHora(c.inicio)}`,
      detalle: `${ESTADO_CITA[c.estado] ?? c.estado}${c.financiacion === 'incluida' ? ' · mantenimiento incluido' : c.valor ? ` · ${formatoPesos(c.valor)}` : ''}`,
      origen: c.origen === 'enlace' ? 'persona' : c.origen === 'plan' ? 'automatica' : 'persona',
      enlace: `/servicios/agenda?cita=${c.id}`,
    });
  }
  const citasIds = new Set(a.consultar('citas', { filtro: (c) => ids.has(c.clienteId) }).map((c) => c.id));
  for (const r of a.consultar('reportes', { filtro: (r) => citasIds.has(r.citaId) && (r.estado === 'enviado' || r.estado === 'entregado') })) {
    const cuando = r.salidaEn || r.actualizadoEn;
    if (!pasado(cuando)) continue;
    items.push({
      instante: cuando, tipo: 'reporte',
      titulo: r.resultado === 'fallido' ? 'Reporte de visita no realizada' : 'Reporte de visita enviado',
      detalle: r.encuesta ? `Calificó la visita: ${r.encuesta.respuesta === 'excelente' ? 'excelente' : r.encuesta.respuesta === 'bien' ? 'bien' : 'mejorable'}` : recortar(r.recomendaciones),
      origen: 'automatica', enlace: `/servicios/reportes/${r.id}`,
    });
  }
  for (const b of a.consultar('bonos', { filtro: (b) => ids.has(b.clienteId) })) {
    if (pasado(b.emitidoEn)) {
      items.push({ instante: b.emitidoEn, tipo: 'bono', titulo: `Bono ${MOTIVO_BONO[b.motivo] ?? ''} del ${formatoPorcentaje(b.porcentaje / 100)} emitido`, detalle: `Código ${b.codigo}, válido hasta el ${formatoFecha(b.validoHasta)}`, origen: 'automatica' });
    }
    if (b.canjeadoEn && pasado(b.canjeadoEn)) {
      items.push({ instante: b.canjeadoEn, tipo: 'bono', titulo: `Canjeó el bono ${b.codigo}`, detalle: b.documentoCanje ? `En la factura ${b.documentoCanje}` : null, origen: 'persona' });
    }
  }
  for (const n of a.consultar('notas', { filtro: (n) => ids.has(n.clienteId) && pasado(n.creadoEn) })) {
    items.push({ instante: n.creadoEn, tipo: 'nota', titulo: `Nota de ${usuarios.get(n.autorId)?.nombre ?? 'el equipo'}`, detalle: recortar(n.texto, 200), origen: 'persona' });
  }
  for (const i of a.consultar('inscripciones', { filtro: (i) => ids.has(i.clienteId) && pasado(i.iniciadaEn) })) {
    const s = seguimientos.get(i.seguimientoId);
    items.push({
      instante: i.iniciadaEn, tipo: 'etapa', titulo: `Entró al seguimiento «${s?.nombre ?? 'Seguimiento'}»`,
      detalle: i.historica ? 'Traído del tablero anterior' : i.estado === 'activa' ? 'En curso' : i.estado === 'pausada' ? 'En pausa' : 'Terminado',
      origen: i.historica ? 'importado' : 'automatica', enlace: `/seguimientos/${i.seguimientoId}?inscripcion=${i.id}`,
    });
  }
  for (const h of a.consultar('historico', { filtro: (h) => ids.has(h.clienteId) })) {
    items.push({ instante: `${h.fechaOriginal}T09:00:00-05:00`, tipo: 'historico', titulo: `Tablero anterior: ${h.titulo}`, detalle: `${h.lista}, ${h.etapa}. ${h.resumen}`, origen: 'importado', enlace: `/clientes/historico?cliente=${id}` });
  }
  for (const e of a.consultar('auditoria', { filtro: (e) => ids.has(e.entidadId) && e.entidad === 'clientes' && /^cliente\./.test(e.accion) })) {
    if (!pasado(e.instante)) continue;
    const actor = e.actorId ? usuarios.get(e.actorId)?.nombre : null;
    let tipo = 'vinculo';
    let titulo = e.motivo || 'Cambio en la ficha';
    if (e.accion === 'cliente.baja') { tipo = 'consentimiento'; titulo = e.despues?.baja === 'todo' ? 'Pidió no recibir ningún mensaje' : 'Pidió no recibir promociones'; }
    else if (e.accion === 'cliente.consentimiento') { tipo = 'consentimiento'; titulo = `${e.despues?.proposito === 'promociones' ? 'Promociones' : 'Mensajes de servicio'}: ${e.despues?.estado === 'otorgado' ? 'autorizó' : e.despues?.estado === 'revocado' ? 'retiró la autorización' : 'sin registro'}`; }
    else if (e.accion === 'cliente.fusion') titulo = e.motivo || 'Se fusionó otra ficha en esta';
    else if (e.accion === 'cliente.fusion-deshecha') titulo = e.motivo || 'Se deshizo una fusión';
    else if (e.accion === 'cliente.vinculo') titulo = e.motivo || 'Se vinculó un dato a la ficha';
    else if (e.accion === 'cliente.datos') titulo = e.motivo || 'Se actualizaron los datos';
    items.push({ instante: e.instante, tipo, titulo, detalle: e.despues?.evidencia ?? (actor ? `Por ${actor}` : (e.motivo && e.accion === 'cliente.baja' ? e.motivo : null)), origen: e.actorId ? 'persona' : 'automatica' });
  }
  return items.sort((x, y) => compararInstantes(y.instante, x.instante));
}

// ─────────────────────────────────────────────────────────────────────────────
// Recurso
// ─────────────────────────────────────────────────────────────────────────────

/** @param {any} f @param {Record<string, any>} filtro @param {Set<string>|null} soloIds */
function cumpleFiltro(f, filtro, soloIds) {
  const c = f.cliente;
  if (soloIds && !soloIds.has(c.id)) return false;
  if (filtro.segmento) { if (filtro.segmento === 'sin-segmento' ? f.segmento !== null : f.segmento !== filtro.segmento) return false; }
  if (filtro.etapa && f.etapa !== filtro.etapa) return false;
  if (filtro.conKit !== undefined && filtro.conKit !== null && filtro.conKit !== '' && !!f.atributos.tieneKit !== (filtro.conKit === true || filtro.conKit === 'si')) return false;
  if (filtro.sinDocumento && c.documento) return false;
  if (filtro.kitEsteMes && !f.kitEsteMes) return false;
  if (filtro.cumpleanosMes && !(c.cumpleanos && c.cumpleanos.mes === Number(filtro.cumpleanosMes))) return false;
  if (filtro.consentimiento) {
    const pro = nivelConsentimiento(c, 'promociones');
    const ser = nivelConsentimiento(c, 'servicio');
    if (filtro.consentimiento === 'promociones' && pro !== 'permitido') return false;
    if (filtro.consentimiento === 'solo-servicio' && !(ser === 'permitido' && pro !== 'permitido')) return false;
    if (filtro.consentimiento === 'sin-registro' && !(ser === 'sin-registro' && pro === 'sin-registro')) return false;
    if (filtro.consentimiento === 'baja' && !c.baja) return false;
  }
  if (filtro.texto) {
    const doc = c.documento ? `${c.documento.numero} ${c.documento.normalizado}` : '';
    const tels = f.contactos.map((x) => `${x.telefono ?? ''} ${x.identificador} ${x.telefono ? x.telefono.slice(3) : ''}`).join(' ');
    if (!coincideBusqueda(`${c.nombre} ${doc} ${tels} ${c.barrio ?? ''}`, filtro.texto)) return false;
  }
  return true;
}

const ORDENES = {
  nombre: (a, b) => a.cliente.nombre.localeCompare(b.cliente.nombre, 'es'),
  ultimaCompra: (a, b) => (a.atributos.ultimaCompra ?? '').localeCompare(b.atributos.ultimaCompra ?? ''),
  valor12m: (a, b) => a.atributos.monto12m - b.atributos.monto12m,
  acuarios: (a, b) => a.acuarios.length - b.acuarios.length,
};

export default definirRecurso('clientes', {
  consultas: {
    async listar({ filtro = {}, orden, pagina, porPagina } = {}, ctx) {
      const { filas } = cartera(ctx.almacen, ctx.ahora, ctx.ajustes());
      const verValor = ctx.puede('clientes.ver-valor');
      const f = { ...filtro };
      if (!verValor) { delete f.segmento; }
      const mes = Number(diaCivil(ctx.ahora).slice(5, 7));
      if (f.cumpleanosMes === 'actual') f.cumpleanosMes = mes;
      const soloIds = ctx.sesion?.rol === 'tecnico' ? clientesDelTecnico(ctx) : null;
      const visibles = [...filas.values()].filter((x) => !soloIds || soloIds.has(x.cliente.id));
      let lista = visibles.filter((x) => cumpleFiltro(x, f, null));
      // Conteos de las vistas rápidas y de los segmentos, sobre toda la cartera visible.
      /** @type {Record<string, number>} */
      const porEtapa = {};
      /** @type {Record<string, number>} */
      const porSegmento = {};
      let cumplenMes = 0; let kitMes = 0;
      for (const x of visibles) {
        porEtapa[x.etapa] = (porEtapa[x.etapa] ?? 0) + 1;
        if (verValor && x.segmento) porSegmento[x.segmento] = (porSegmento[x.segmento] ?? 0) + 1;
        if (x.cliente.cumpleanos?.mes === mes) cumplenMes += 1;
        if (x.kitEsteMes) kitMes += 1;
      }
      const clave = orden?.clave && ORDENES[orden.clave] && (orden.clave !== 'valor12m' || verValor) ? orden.clave : 'ultimaCompra';
      const sentido = orden?.clave ? (orden.sentido === 'asc' ? 1 : -1) : -1;
      lista.sort((a, b) => sentido * ORDENES[clave](a, b) || ORDENES.nombre(a, b));
      const p = paginar(lista, { pagina, porPagina });
      const usuarios = nombresUsuarios(ctx, p.elementos.map((x) => x.cliente.responsableId));
      const seguimientos = new Map(ctx.almacen.consultar('seguimientos').map((s) => [s.id, s.nombre]));
      return {
        ...p,
        elementos: p.elementos.map((x) => {
          const r = resumenFila(x, ctx);
          return { ...r, seguimiento: r.seguimiento ? seguimientos.get(r.seguimiento) ?? null : null, responsable: r.responsableId ? usuarios.get(r.responsableId) : null };
        }),
        conteos: { cartera: visibles.length, porEtapa, porSegmento: verValor ? porSegmento : undefined, cumplenMes, kitMes, mes },
      };
    },

    async obtener({ id } = {}, ctx) {
      const a = ctx.almacen;
      const cliente = id ? a.obtener('clientes', id) : null;
      if (!cliente) throw ctx.error('NO_ENCONTRADO', 'No encontramos este cliente. Puede que el enlace esté mal escrito.');
      if (!puedeVerCliente(ctx, id)) throw ctx.error('SIN_PERMISO', 'Solo puedes ver los clientes de tus visitas.');
      if (cliente.fusionadoEn) {
        const destino = a.obtener('clientes', raizDe(a, id));
        return { cliente, fusionadaEn: destino ? { id: destino.id, nombre: destino.nombre } : null };
      }
      const ajustes = ctx.ajustes();
      const { filas } = cartera(a, ctx.ahora, ajustes);
      const fila = filas.get(id);
      const ids = new Set(grupoDe(a, id));
      const verValor = ctx.puede('clientes.ver-valor');
      const contactos = deGrupo(a.consultar('contactos'), ids);
      const acuarios = deGrupo(a.consultar('acuarios'), ids).filter((x) => x.activo !== false).map((ac) => {
        const m = mantenimientosDe(a, ac, ctx.ahora);
        return { ...ac, ultimoMantenimiento: m.ultimo, proximoMantenimiento: m.proximo, beneficio: beneficioDe(a, ac, ctx.ahora) };
      });
      const conversaciones = deGrupo(a.consultar('conversaciones'), ids).sort((x, y) => compararInstantes(y.ultimoMensajeEn, x.ultimoMensajeEn));
      const beneficios = deGrupo(a.consultar('beneficios'), ids).filter((b) => b.estado === 'disponible' && compararInstantes(ctx.ahora, b.validoHasta) <= 0);
      const oportunidades = deGrupo(a.consultar('oportunidades'), ids).filter((o) => ['nueva', 'pospuesta'].includes(o.estado));
      const seguimientos = new Map(a.consultar('seguimientos').map((s) => [s.id, s]));
      const inscripcionesActivas = (fila?.inscripciones || []).map((i) => {
        const s = seguimientos.get(i.seguimientoId);
        const acuario = i.acuarioId ? a.obtener('acuarios', i.acuarioId) : null;
        return { ...i, seguimiento: s ? { id: s.id, nombre: s.nombre } : null, acuario: acuario ? { id: acuario.id, nombre: acuario.nombre } : null, totalPasos: s?.pasos?.length ?? null };
      });
      const bonosVigentes = deGrupo(a.consultar('bonos'), ids).filter((b) => b.estado === 'vigente' && compararInstantes(ctx.ahora, b.validoHasta) <= 0);
      const tareasAbiertas = deGrupo(a.consultar('tareas'), ids).filter((t) => t.estado === 'abierta' || t.estado === 'en-curso')
        .sort((x, y) => (x.venceEn ?? '9').localeCompare(y.venceEn ?? '9'));
      const usuarios = nombresUsuarios(ctx, [...tareasAbiertas.map((t) => t.asignadaA), cliente.responsableId]);

      // Próxima acción: el núcleo decide; lo descartado no vuelve hasta una compra nueva.
      const descartadas = (cliente.accionesDescartadas || []).filter((d) => !(fila?.atributos.ultimaCompra && fila.atributos.ultimaCompra > diaCivil(d.en)));
      const fuera = new Set(descartadas.map((d) => d.accion));
      const atributos = fila?.atributos ?? atributosCliente(cliente, [], ctx.ahora, ajustes);
      const proxima = proximaAccion({
        cliente: { ...cliente, cumpleanos: fuera.has('felicitar') ? null : cliente.cumpleanos, documento: fuera.has('completar-datos') ? (cliente.documento ?? { numero: '-' }) : cliente.documento },
        atributos,
        conversaciones: fuera.has('responder') ? [] : conversaciones,
        beneficios: fuera.has('agendar-incluido') ? [] : beneficios,
        oportunidades: oportunidades.filter((o) => !fuera.has(o.tipo)),
        ahora: ctx.ahora,
      });

      const fusionadas = a.consultar('clientes', { filtro: (c) => c.fusionadoEn === id }).map((c) => ({
        id: c.id, nombre: c.nombre, en: c.fusion?.en ?? null, deshacerHasta: c.fusion?.deshacerHasta ?? null,
        puedeDeshacer: !!c.fusion?.deshacerHasta && compararInstantes(ctx.ahora, c.fusion.deshacerHasta) <= 0,
      }));
      const casosAbiertos = a.consultar('revision', { filtro: (r) => r.estado === 'abierto' && ((r.referencia?.coleccion === 'clientes' && ids.has(r.referencia.id))
        || (r.candidatos || []).some((x) => ids.has(x.clienteId))) }).length;
      const compras = (fila?.compras || []).filter((v) => compararInstantes(v.fecha, ctx.ahora) <= 0).sort((x, y) => compararInstantes(y.fecha, x.fecha));
      const productos = new Map(a.consultar('productos').map((p) => [p.id, p.nombre]));
      const mensajes = deGrupo(a.consultar('mensajes'), ids).filter((m) => compararInstantes(m.creadoEn, ctx.ahora) <= 0);

      return {
        cliente,
        contactos,
        acuarios,
        resumen: {
          valor12m: verValor ? atributos.monto12m : undefined,
          compras12m: atributos.frecuencia12m,
          comprasTotal: atributos.frecuenciaTotal,
          ultimaCompra: atributos.ultimaCompra,
          primeraCompra: atributos.primeraCompra,
          etapa: fila?.etapa ?? 'prospecto',
          segmento: verValor ? (fila?.segmento ?? null) : undefined,
          segmentoNombre: verValor && fila?.segmento ? NOMBRES_SEGMENTO[fila.segmento] : undefined,
          clienteDesde: cliente.clienteDesde ?? atributos.primeraCompra,
          diasDesdeUltimaCompra: atributos.diasDesdeUltimaCompra,
          tieneKit: atributos.tieneKit,
        },
        proximaAccion: proxima,
        tareasAbiertas: tareasAbiertas.map((t) => ({ ...t, asignadaNombre: t.asignadaA ? usuarios.get(t.asignadaA) : null })),
        inscripcionesActivas,
        bonosVigentes,
        beneficios,
        // Campos adicionales para la hoja de vida.
        consentimiento: { servicio: nivelConsentimiento(cliente, 'servicio'), promociones: nivelConsentimiento(cliente, 'promociones') },
        canalContactable: canalContactable(cliente, contactos),
        telefono: telefonoPrincipal(contactos),
        responsable: cliente.responsableId ? { id: cliente.responsableId, nombre: usuarios.get(cliente.responsableId) } : null,
        conversaciones: conversaciones.map((v) => ({ ...v, mensajes: mensajes.filter((m) => m.conversacionId === v.id).sort((x, y) => compararInstantes(x.creadoEn, y.creadoEn)).slice(-12) })),
        mensajesTotal: mensajes.filter((m) => m.direccion !== 'interna').length,
        comprasRecientes: compras.slice(0, 5).map((v) => ({ id: v.id, fecha: v.fecha, total: v.total, tipoDocumento: v.tipoDocumento, documento: v.documento.canonico,
          productos: (v.lineas || []).map((l) => productos.get(l.productoId)).filter(Boolean) })),
        fusionadas,
        casosAbiertos,
        accionesDescartadas: descartadas,
      };
    },

    async lineaDeTiempo({ id, tipos, pagina, porPagina } = {}, ctx) {
      const cliente = id ? ctx.almacen.obtener('clientes', id) : null;
      if (!cliente) throw ctx.error('NO_ENCONTRADO', 'No encontramos este cliente.');
      if (!puedeVerCliente(ctx, id)) throw ctx.error('SIN_PERMISO', 'Solo puedes ver los clientes de tus visitas.');
      let items = elementosLinea(ctx, raizDe(ctx.almacen, id));
      const conteo = {};
      for (const i of items) conteo[i.tipo] = (conteo[i.tipo] ?? 0) + 1;
      if (Array.isArray(tipos) && tipos.length) items = items.filter((i) => tipos.includes(i.tipo));
      return { ...paginar(items, { pagina, porPagina: porPagina ?? 50 }), porTipo: conteo };
    },
  },

  comandos: {
    async crear(entrada = {}, ctx) {
      return ctx.tx((t) => crearClienteEn(t, ctx, entrada));
    },

    async actualizar({ id, version, parche = {} } = {}, ctx) {
      return ctx.tx((t) => {
        const c = t.obtener('clientes', id);
        if (!c) throw ctx.error('NO_ENCONTRADO');
        if (version !== undefined && c.version !== version) throw ctx.error('CONFLICTO_VERSION');
        /** @type {Record<string, any>} */
        const cambios = {};
        if (parche.nombre !== undefined) {
          const n = String(parche.nombre).trim().replace(/\s+/g, ' ');
          if (n.length < 3) throw invalido(ctx, 'Escribe el nombre completo del cliente.', { campo: 'nombre' });
          if (n !== c.nombre) cambios.nombre = n;
        }
        if (parche.tipo !== undefined && ['persona', 'empresa'].includes(parche.tipo) && parche.tipo !== c.tipo) cambios.tipo = parche.tipo;
        if (parche.documento !== undefined) {
          const d = documentoDesde(parche.documento);
          if (parche.documento && !d) throw invalido(ctx, 'El número de documento no es válido.', { campo: 'documento' });
          if (d) {
            const otro = t.consultar('clientes', { filtro: (x) => x.id !== id && !x.fusionadoEn && x.documento?.normalizado === d.normalizado, limite: 1 })[0];
            if (otro) throw invalido(ctx, `Ese documento ya está en la ficha de ${otro.nombre}. Si son la misma persona, fusiónalas desde Revisión de datos.`, { campo: 'documento', clienteId: otro.id });
          }
          if ((d?.normalizado ?? null) !== (c.documento?.normalizado ?? null) || (d?.tipo ?? null) !== (c.documento?.tipo ?? null)) cambios.documento = d;
        }
        if (parche.cumpleanos !== undefined) {
          const cu = parche.cumpleanos && parche.cumpleanos.dia && parche.cumpleanos.mes ? { dia: Number(parche.cumpleanos.dia), mes: Number(parche.cumpleanos.mes) } : null;
          if (cu && !(cu.mes >= 1 && cu.mes <= 12 && cu.dia >= 1 && cu.dia <= 31)) throw invalido(ctx, 'La fecha de cumpleaños no es válida.', { campo: 'cumpleanos' });
          if (JSON.stringify(cu) !== JSON.stringify(c.cumpleanos ?? null)) cambios.cumpleanos = cu;
        }
        if (parche.direccion !== undefined && (parche.direccion || null) !== (c.direccion ?? null)) { cambios.direccion = parche.direccion ? String(parche.direccion).trim() : null; cambios.direccionVerificada = false; }
        if (parche.barrio !== undefined && (parche.barrio || null) !== (c.barrio ?? null)) {
          cambios.barrio = parche.barrio ? String(parche.barrio).trim() : null;
          cambios.zonaId = cambios.barrio ? coberturaDe(cambios.barrio, t.consultar('zonas')).zonaId : null;
          cambios.direccionVerificada = false;
        }
        if (parche.direccionVerificada !== undefined && cambios.direccionVerificada === undefined) cambios.direccionVerificada = !!parche.direccionVerificada;
        if (Array.isArray(parche.etiquetas)) {
          const et = [...new Set(parche.etiquetas.map((e) => String(e).trim().toLowerCase()).filter(Boolean))].slice(0, 12);
          if (JSON.stringify(et) !== JSON.stringify(c.etiquetas)) cambios.etiquetas = et;
        }
        if (parche.responsableId !== undefined) {
          if (parche.responsableId && !t.obtener('usuarios', parche.responsableId)) throw invalido(ctx, 'Esa persona no está en el equipo.');
          if ((parche.responsableId || null) !== (c.responsableId ?? null)) cambios.responsableId = parche.responsableId || null;
        }
        const campos = Object.keys(cambios);
        if (parche.telefono !== undefined) {
          const n = normalizarTelefono(parche.telefono);
          if (!n.valido || !n.e164) throw invalido(ctx, 'El celular debe tener 10 dígitos y empezar por 3.', { campo: 'telefono' });
          const principal = t.consultar('contactos', { filtro: (x) => x.clienteId === id && x.canal === 'whatsapp' }).sort((x, y) => Number(y.principal) - Number(x.principal))[0];
          if (!principal) {
            t.insertar('contactos', { clienteId: id, canal: 'whatsapp', identificador: n.e164, telefono: n.e164, nombreVisible: c.nombre.split(' ')[0], principal: true, compartido: false, sinWhatsapp: false, verificado: false });
            campos.push('telefono');
          } else if (principal.telefono !== n.e164) {
            t.actualizar('contactos', principal.id, { identificador: n.e164, telefono: n.e164, sinWhatsapp: false, verificado: false });
            campos.push('telefono');
          }
        }
        if (!campos.length) return c;
        const nuevo = Object.keys(cambios).length ? t.actualizar('clientes', id, cambios) : t.obtener('clientes', id);
        auditar(t, 'cliente.datos', id, null, { campos }, `Se actualizaron los datos: ${campos.map((k) => NOMBRE_CAMPO[k] ?? k).join(', ')}`);
        t.emitir('cliente.actualizado', { clienteId: id, campos });
        return nuevo;
      });
    },

    async registrarConsentimiento({ clienteId, proposito, estado, origen = 'equipo', evidencia } = {}, ctx) {
      if (!['servicio', 'promociones'].includes(proposito)) throw invalido(ctx, 'Elige si es para mensajes de servicio o de promociones.');
      if (!['otorgado', 'revocado'].includes(estado)) throw invalido(ctx, 'Indica si autoriza o retira la autorización.');
      const org = ['mostrador', 'whatsapp', 'pagina-preferencias', 'importacion', 'equipo'].includes(origen) ? origen : 'equipo';
      return ctx.tx((t) => {
        const c = t.obtener('clientes', clienteId);
        if (!c || c.fusionadoEn) throw ctx.error('NO_ENCONTRADO');
        const texto = evidencia ? String(evidencia).trim().slice(0, 140) : (estado === 'otorgado' ? 'Autorizó ante el equipo' : 'Pidió retirar la autorización');
        const consentimientos = { ...c.consentimientos, [proposito]: { estado, fecha: t.ahora, origen: org, evidencia: texto } };
        let baja = c.baja ?? null;
        if (estado === 'otorgado') {
          if (baja === 'todo') baja = proposito === 'promociones' ? null : (consentimientos.promociones.estado === 'otorgado' ? null : 'promociones');
          else if (baja === 'promociones' && proposito === 'promociones') baja = null;
        }
        const nuevo = t.actualizar('clientes', clienteId, { consentimientos, baja });
        auditar(t, 'cliente.consentimiento', clienteId, { proposito, estado: c.consentimientos?.[proposito]?.estado ?? 'sin-registro' }, { proposito, estado, origen: org, evidencia: texto });
        t.emitir('consentimiento.cambiado', { clienteId, proposito, estado, origen: org });
        return nuevo;
      });
    },

    async registrarBaja({ clienteId, nivel, origen = 'equipo' } = {}, ctx) {
      if (!['promociones', 'todo'].includes(nivel)) throw invalido(ctx, 'Elige si deja de recibir promociones o todo.');
      return ctx.tx((t) => {
        const c = t.obtener('clientes', clienteId);
        if (!c || c.fusionadoEn) throw ctx.error('NO_ENCONTRADO');
        const evidencia = nivel === 'todo' ? 'Pidió no recibir ningún mensaje' : 'Pidió no recibir promociones';
        const consentimientos = { ...c.consentimientos };
        const cambiados = [];
        for (const p of nivel === 'todo' ? ['promociones', 'servicio'] : ['promociones']) {
          if (consentimientos[p]?.estado !== 'revocado') { consentimientos[p] = { estado: 'revocado', fecha: t.ahora, origen: 'equipo', evidencia }; cambiados.push(p); }
        }
        const nuevo = t.actualizar('clientes', clienteId, { baja: nivel, consentimientos });
        auditar(t, 'cliente.baja', clienteId, { baja: c.baja ?? null }, { baja: nivel }, evidencia);
        t.emitir('baja.registrada', { clienteId, nivel, origen: String(origen) });
        for (const p of cambiados) t.emitir('consentimiento.cambiado', { clienteId, proposito: p, estado: 'revocado', origen: 'equipo' });
        return nuevo;
      });
    },

    async vincularContacto({ contactoId, clienteId } = {}, ctx) {
      return ctx.tx((t) => {
        const contacto = t.obtener('contactos', contactoId);
        const cliente = t.obtener('clientes', clienteId);
        if (!contacto || !cliente) throw ctx.error('NO_ENCONTRADO');
        const destino = raizDe(t, clienteId);
        if (contacto.clienteId === destino) return contacto;
        const nuevo = t.actualizar('contactos', contactoId, { clienteId: destino, verificado: true });
        auditar(t, 'cliente.vinculo', destino, { clienteId: contacto.clienteId }, { contactoId }, `Se vinculó el contacto ${contacto.identificador}`);
        t.emitir('identidad.vinculada', { clienteId: destino, contactoId, modo: 'manual' });
        return nuevo;
      });
    },

    async fusionar({ origenId, destinoId } = {}, ctx) {
      return ctx.tx((t) => fusionarEn(t, ctx, origenId, destinoId));
    },

    async deshacerFusion({ origenId, destinoId } = {}, ctx) {
      return ctx.tx((t) => {
        const origen = t.obtener('clientes', origenId);
        if (!origen || origen.fusionadoEn !== destinoId) throw ctx.error('REGLA', 'Estas fichas no están fusionadas.');
        const hasta = origen.fusion?.deshacerHasta;
        if (hasta && compararInstantes(t.ahora, hasta) > 0) throw ctx.error('REGLA', `El plazo para deshacer esta fusión terminó el ${formatoFecha(hasta, 'corta')}.`);
        t.actualizar('clientes', origenId, { fusionadoEn: null, fusion: null });
        const destino = t.obtener('clientes', destinoId);
        auditar(t, 'cliente.fusion-deshecha', destinoId, { origenId }, null, `Se separó de nuevo la ficha de ${origen.nombre}`);
        t.emitir('cliente.fusion-deshecha', { origenId, destinoId });
        return { origen: t.obtener('clientes', origenId), destino };
      });
    },

    async registrarVentaMostrador({ clienteId, cliente: nuevoCliente, productos = [], consentimientos, documento } = {}, ctx) {
      if (!Array.isArray(productos) || !productos.length) throw invalido(ctx, 'Agrega al menos un producto a la venta.', { campo: 'productos' });
      return ctx.tx((t) => {
        let cliente;
        if (clienteId) {
          cliente = t.obtener('clientes', raizDe(t, clienteId));
          if (!cliente) throw ctx.error('NO_ENCONTRADO');
        } else if (nuevoCliente) {
          cliente = crearClienteEn(t, ctx, { ...nuevoCliente, consentimientos, origen: 'mostrador' });
        } else throw invalido(ctx, 'Elige el cliente o escribe sus datos.');
        const catalogo = new Map(t.consultar('productos').map((p) => [p.id, p]));
        const lineas = productos.map((l) => {
          const p = catalogo.get(l.productoId);
          if (!p) throw invalido(ctx, 'Uno de los productos no está en el catálogo.', { campo: 'productos' });
          const cantidad = Math.max(1, Math.trunc(Number(l.cantidad) || 1));
          return { productoId: p.id, cantidad, precio: p.precio, descuento: 0, total: p.precio * cantidad };
        });
        const total = lineas.reduce((s, l) => s + l.total, 0);
        const numero = documento ? String(documento).trim().toUpperCase() : null;
        const canonico = numero ? numero.replace(/\s+/g, '-') : `MOS-${String(t.contar('compras', { filtro: (v) => v.origen === 'mostrador' }) + 1).padStart(4, '0')}`;
        if (t.consultar('compras', { filtro: (v) => v.documento?.canonico === canonico, limite: 1 }).length) throw invalido(ctx, `La factura ${canonico} ya está registrada.`, { campo: 'documento' });
        const [prefijo, ...resto] = canonico.split('-');
        const vendedor = ctx.sesion?.usuario?.nombre ?? null;
        const compra = t.insertar('compras', {
          documento: { prefijo, numero: resto.join('-') || prefijo, canonico }, tipoDocumento: 'factura', fecha: t.ahora, clienteId: cliente.id,
          ventaMostrador: false, vendedor, lineas, subtotal: total, descuento: 0, impuesto: Math.round((total * 19) / 119), total,
          bonoId: null, referenciaId: null, origen: 'mostrador', sincronizacionId: null, corte: null,
        });
        if (clienteId && consentimientos) {
          for (const p of /** @type {const} */ (['servicio', 'promociones'])) {
            const v = consentimientoDesde(consentimientos[p], t.ahora, 'mostrador');
            if (v.estado === 'otorgado' && cliente.consentimientos?.[p]?.estado !== 'otorgado') {
              cliente = t.actualizar('clientes', cliente.id, { consentimientos: { ...cliente.consentimientos, [p]: v } });
              t.emitir('consentimiento.cambiado', { clienteId: cliente.id, proposito: p, estado: 'otorgado', origen: 'mostrador' });
            }
          }
        }
        t.emitir('compra.registrada', {
          compraId: compra.id, clienteId: cliente.id, ventaMostrador: false,
          productosKit: lineas.filter((l) => catalogo.get(l.productoId)?.esKit).map((l) => l.productoId), total, origen: 'mostrador',
        });
        return { compra, cliente: t.obtener('clientes', cliente.id) };
      });
    },

    async descartarAccion({ clienteId, accion, motivo } = {}, ctx) {
      if (!accion) throw invalido(ctx, 'Falta la acción que quieres descartar.');
      if (!motivo || String(motivo).trim().length < 3) throw invalido(ctx, 'Cuéntanos brevemente por qué la descartas.', { campo: 'motivo' });
      return ctx.tx((t) => {
        const c = t.obtener('clientes', clienteId);
        if (!c) throw ctx.error('NO_ENCONTRADO');
        const lista = [...(c.accionesDescartadas || []).filter((d) => d.accion !== accion), { accion, motivo: String(motivo).trim().slice(0, 200), en: t.ahora, por: t.actorId }];
        t.actualizar('clientes', clienteId, { accionesDescartadas: lista });
        auditar(t, 'cliente.datos', clienteId, null, { accion }, `Se descartó la sugerencia: ${String(motivo).trim().slice(0, 120)}`);
        return {};
      });
    },
  },
});

const NOMBRE_CAMPO = {
  nombre: 'nombre', tipo: 'tipo', documento: 'documento', cumpleanos: 'cumpleaños', direccion: 'dirección', barrio: 'barrio',
  zonaId: 'zona', direccionVerificada: 'verificación de la dirección', etiquetas: 'etiquetas', responsableId: 'responsable', telefono: 'celular',
};

export { NOMBRE_TIPO_ACUARIO };
