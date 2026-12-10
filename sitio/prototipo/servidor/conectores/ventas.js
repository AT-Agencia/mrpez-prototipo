// @ts-check
/**
 * Conector simulado «Sistema de facturación · carpeta de informes» (PV-17).
 *
 * El sistema de facturación deja en la carpeta de Zoho WorkDrive tres informes en cada corte
 * (`ventas-AAAAMMDD-HHMM.csv`, `terceros-…csv` y, a las 6:30 p. m., `cumpleanos-AAAAMMDD.csv`).
 * Este archivo reúne:
 *
 * - el descriptor del conector (`listarNovedades`, `descargar`, `archivo_creado` y `alResolver`);
 * - la lectura y escritura de los informes en CSV y su validación de columnas;
 * - el generador del lote sintético de facturas de una ventana de tiempo (azar con semilla, coherente
 *   con el mundo: clientes existentes y nuevos, ventas de mostrador, compras de kit, notas crédito);
 * - el procesamiento de los informes: conciliación con `nucleo/conciliacion.js`, compras, clientes
 *   nuevos, casos para «Revisión de datos» y los eventos del contrato;
 * - la orquestación de una lectura (`leerVentas`, `leerCumpleanos`) que usan el planificador
 *   (`servidor/manejadores/conexiones.js`) y la API (`servidor/api/conexiones.js`).
 *
 * Todo es sintético: ningún informe sale de un sistema real.
 */
import { definirConector } from './base.js';
import { CODIGOS_FALLO } from '../../contratos/conectores.js';
import {
  conciliarComprador, conciliarCumpleanos, documentoCanonico, esCompradorGenerico, normalizarDocumento,
  normalizarTelefono, digitoVerificacion,
} from '../../nucleo/conciliacion.js';
import { aMs, deMs, diaCivil, horaCivil, instante, sumarDias, sumarMinutos } from '../../nucleo/tiempo.js';
import { esDiaHabil } from '../../nucleo/festivos.js';
import { formatoHora } from '../../nucleo/formato.js';
import { leerAjuste } from '../ajustes.js';

const MIN = 60_000;
const HORA = 60 * MIN;

// ─────────────────────────────────────────────────────────────────────────────
// Informes en CSV
// ─────────────────────────────────────────────────────────────────────────────

/** Columnas de cada informe. Las requeridas deciden si el archivo se puede leer. */
export const INFORMES = {
  ventas: {
    nombre: 'Detalle de ventas',
    requeridas: ['documento', 'fecha', 'tipo_doc_tercero', 'doc_tercero', 'nombre_tercero', 'codigo_producto', 'cantidad', 'precio_unitario', 'total_linea'],
    opcionales: ['producto', 'descuento', 'vendedor', 'documento_referencia'],
  },
  terceros: {
    nombre: 'Listado de terceros',
    requeridas: ['tipo_doc', 'numero_doc', 'nombre', 'telefono'],
    opcionales: ['direccion', 'barrio', 'autoriza_mensajes'],
  },
  cumpleanos: {
    nombre: 'Listado de cumpleaños',
    requeridas: ['nombre', 'dia', 'mes'],
    opcionales: ['documento'],
  },
};

/** @param {string} t */
const normalizarEncabezado = (t) => String(t ?? '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/**
 * Lee un CSV (separador `;` o `,`, comillas dobles). Devuelve encabezados normalizados y filas como objetos.
 * @param {string} texto
 * @returns {{encabezados: string[], filas: Record<string, string>[]}}
 */
export function leerCsv(texto) {
  const limpio = String(texto ?? '').replace(/^﻿/, '');
  const primera = limpio.split(/\r?\n/, 1)[0] ?? '';
  const sep = (primera.match(/;/g)?.length ?? 0) >= (primera.match(/,/g)?.length ?? 0) ? ';' : ',';
  /** @type {string[][]} */
  const registros = [];
  let campo = '';
  let fila = /** @type {string[]} */ ([]);
  let comillas = false;
  for (let i = 0; i < limpio.length; i += 1) {
    const c = limpio[i];
    if (comillas) {
      if (c === '"' && limpio[i + 1] === '"') { campo += '"'; i += 1; } else if (c === '"') comillas = false; else campo += c;
    } else if (c === '"') comillas = true;
    else if (c === sep) { fila.push(campo); campo = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && limpio[i + 1] === '\n') i += 1;
      fila.push(campo); registros.push(fila); fila = []; campo = '';
    } else campo += c;
  }
  if (campo !== '' || fila.length) { fila.push(campo); registros.push(fila); }
  const utiles = registros.filter((r) => r.some((v) => v.trim() !== ''));
  const encabezados = (utiles.shift() ?? []).map(normalizarEncabezado);
  const filas = utiles.map((r) => Object.fromEntries(encabezados.map((h, i) => [h, (r[i] ?? '').trim()])));
  return { encabezados, filas };
}

/** @param {any} v */
const celda = (v) => {
  const s = v == null ? '' : String(v);
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * @param {string[]} encabezados @param {Record<string, any>[]} filas
 * @returns {string}
 */
export function escribirCsv(encabezados, filas) {
  return [encabezados.join(';'), ...filas.map((f) => encabezados.map((h) => celda(f[h])).join(';'))].join('\n') + '\n';
}

/**
 * Reconoce el informe por sus columnas.
 * @param {string[]} encabezados
 * @returns {{tipo: 'ventas'|'terceros'|'cumpleanos'|null, faltantes: string[]}}
 */
export function reconocerInforme(encabezados) {
  const h = new Set(encabezados);
  let mejor = /** @type {{tipo: any, faltantes: string[]}} */ ({ tipo: null, faltantes: INFORMES.ventas.requeridas });
  let puntaje = -1;
  for (const [tipo, def] of Object.entries(INFORMES)) {
    const presentes = def.requeridas.filter((c) => h.has(c)).length;
    const faltantes = def.requeridas.filter((c) => !h.has(c));
    const p = presentes / def.requeridas.length;
    if (p > puntaje) { puntaje = p; mejor = { tipo, faltantes }; }
  }
  if (puntaje < 0.5) return { tipo: null, faltantes: mejor.faltantes };
  return mejor;
}

// ─────────────────────────────────────────────────────────────────────────────
// Generador del lote sintético
// ─────────────────────────────────────────────────────────────────────────────

const NOMBRES = ['Luisa', 'Andrea', 'Paola', 'Karen', 'Natalia', 'Mariana', 'Sofía', 'Daniela', 'Camila', 'Yesenia', 'Angie', 'Valeria', 'Carlos', 'Jorge', 'Luis', 'Andrés', 'Felipe', 'Sebastián', 'Jhon', 'Esteban', 'Kevin', 'Óscar', 'Ricardo', 'Mauricio'];
const APELLIDOS = ['Martínez', 'Rodríguez', 'Gómez', 'Pérez', 'Díaz', 'Barrios', 'Pacheco', 'Mendoza', 'Ospino', 'Vides', 'Cantillo', 'Charris', 'Polo', 'Escorcia', 'Fonseca', 'Rueda', 'Daza', 'Arrieta', 'Bolaño', 'Granados', 'Lozano', 'Manjarrés'];
const EMPRESAS = ['Hotel Brisas del Rodadero', 'Consultorio Odontológico Sonrisa Caribe', 'Restaurante La Bahía', 'Colegio Bilingüe Sierra Nevada', 'Clínica Veterinaria Los Almendros', 'Oficinas Puerto Norte'];
const PREFIJOS_MOVIL = ['300', '301', '304', '310', '311', '312', '313', '314', '315', '316', '317', '318', '320', '321', '350'];
const MEZCLA = { alimento: 36, acondicionador: 12, peces: 14, bettas: 6, plantas: 7, filtrante: 6, medicamentos: 5, decoracion: 5, accesorios: 5, filtros: 2, iluminacion: 1, calefaccion: 1 };
const CATEGORIA_POR_PREFIJO = { ALI: 'alimento', ACO: 'acondicionador', PEZ: 'peces', BET: 'bettas', PLA: 'plantas', FIL: 'filtrante', MED: 'medicamentos', DEC: 'decoracion', ACC: 'accesorios', EQU: 'filtros', ILU: 'iluminacion', CAL: 'calefaccion', KIT: 'kits', SER: 'servicios' };
const VENDEDORES_RESPALDO = ['Diana C.', 'Jhon F.', 'Kelly M.', 'Brayan T.', 'Yuliana P.'];
export const DOCUMENTO_GENERICO = '222222222222';

/** Tienda abierta: días hábiles de 9:00 a 19:00; domingos y festivos de 9:00 a 13:00. @param {number} ms */
function abierta(ms) {
  const inst = deMs(ms);
  const h = Number(horaCivil(inst).slice(0, 2)) + Number(horaCivil(inst).slice(3, 5)) / 60;
  return esDiaHabil(diaCivil(inst)) ? h >= 9 && h < 19 : h >= 9 && h < 13;
}

/** Momentos abiertos (cada 15 minutos) de una ventana. @param {string} desde @param {string} hasta */
export function momentosAbiertos(desde, hasta) {
  const lista = [];
  const fin = aMs(hasta);
  for (let t = Math.ceil(aMs(desde) / (15 * MIN)) * 15 * MIN; t < fin; t += 15 * MIN) if (abierta(t)) lista.push(t);
  return lista;
}

/** @param {ReturnType<typeof import('../../nucleo/azar.js').crearAzar>} azar @param {number} lambda */
function poisson(azar, lambda) {
  if (lambda <= 0) return 0;
  if (lambda > 30) return Math.max(0, Math.round(azar.normal(lambda, Math.sqrt(lambda))));
  const l = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do { k += 1; p *= azar.siguiente(); } while (p > l);
  return k - 1;
}

/** Teléfono como lo escribe la caja: «300 555 1234». @param {string} e164 */
const telefonoCaja = (e164) => (e164 ? `${e164.slice(3, 6)} ${e164.slice(6, 9)} ${e164.slice(9)}` : '');
/** Fecha y hora del informe: «2026-12-07 11:42». @param {string} inst */
const fechaInforme = (inst) => `${diaCivil(inst)} ${horaCivil(inst).slice(0, 5)}`;
/** Número del documento con puntos: 98.123.456. @param {string} n */
const conPuntos = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/**
 * Contexto del mundo para generar un lote (se lee una vez por lote).
 * @param {import('../../contratos/servidor.js').Transaccion} t
 */
function mundoDe(t) {
  const productos = t.consultar('productos', { filtro: (p) => p.activo !== false });
  /** @type {Record<string, any[]>} */
  const porCategoria = {};
  for (const p of productos) {
    if (p.alimentoVivo) continue;
    const cat = /** @type {any} */ (CATEGORIA_POR_PREFIJO)[String(p.codigoOrigen).slice(0, 3)] ?? 'otros';
    (porCategoria[cat] ??= []).push(p);
  }
  const clientes = t.consultar('clientes', { filtro: (c) => !c.fusionadoEn });
  const conDocumento = clientes.filter((c) => c.documento?.numero && c.baja !== 'todo');
  /** @type {Record<string, any[]>} */
  const porEtapa = {};
  for (const c of conDocumento) (porEtapa[c.etapa ?? 'activo'] ??= []).push(c);
  const vendedores = [...new Set(t.consultar('compras', { orden: '-fecha', limite: 200 }).map((c) => c.vendedor).filter(Boolean))];
  return { productos, porCategoria, clientes, conDocumento, porEtapa, vendedores: vendedores.length ? vendedores : VENDEDORES_RESPALDO };
}

/** Siguiente número de cada prefijo. @param {import('../../contratos/servidor.js').Transaccion} t */
function numeradores(t) {
  const max = { FEV: 0, NCCL: 0 };
  for (const c of t.consultar('compras')) {
    const p = /** @type {'FEV'|'NCCL'} */ (c.documento?.prefijo);
    if (p in max) max[p] = Math.max(max[p], Number(c.documento.numero) || 0);
  }
  return { siguiente: (/** @type {'FEV'|'NCCL'} */ p) => { max[p] += 1; return max[p]; } };
}

/**
 * Genera las filas de los informes de ventas y terceros de una ventana de tiempo.
 * Ritmo verosímil: ≈ 1,1 facturas por hora de tienda abierta (más en diciembre), 25 % a
 * CONSUMIDOR FINAL, alguna compra de kit, clientes nuevos y algún caso dudoso.
 * @param {import('../../contratos/servidor.js').Transaccion} t
 * @param {{desde: string, hasta: string, azar: any, ajustes: Record<string, any>}} o
 * @returns {{ventas: Record<string, any>[], terceros: Record<string, any>[], facturas: number}}
 */
export function generarLote(t, { desde, hasta, azar, ajustes }) {
  const momentos = momentosAbiertos(desde, hasta);
  if (!momentos.length) return { ventas: [], terceros: [], facturas: 0 };
  const M = mundoDe(t);
  const num = numeradores(t);
  const mes = Number(diaCivil(hasta).slice(5, 7));
  const tasa = 1.1 * (mes === 12 ? 1.35 : mes <= 2 ? 0.85 : 1);
  const n = Math.min(40, poisson(azar, (momentos.length / 4) * tasa));
  const generico = (ajustes['ventas.tercerosGenericos'] ?? ['CONSUMIDOR FINAL'])[0] ?? 'CONSUMIDOR FINAL';
  const docsUsados = new Set(M.clientes.map((c) => c.documento?.normalizado).filter(Boolean));
  /** @type {Record<string, any>[]} */
  const ventas = [];
  /** @type {Map<string, Record<string, any>>} */
  const terceros = new Map();
  const ordenados = Array.from({ length: n }, () => azar.elegir(momentos)).sort((a, b) => a - b);
  let dudosoUsado = false;
  let desconocidoUsado = false;

  const producto = (/** @type {string} */ cat) => azar.elegir(M.porCategoria[cat] ?? M.porCategoria.alimento);
  const cantidadDe = (/** @type {any} */ p) => {
    const cat = /** @type {any} */ (CATEGORIA_POR_PREFIJO)[String(p.codigoOrigen).slice(0, 3)];
    if (cat === 'peces') return azar.entero(2, 8);
    if (cat === 'plantas') return azar.entero(1, 3);
    return azar.bernoulli(0.15) ? 2 : 1;
  };
  /** @param {boolean} [kitPermitido] @param {string[]} [familias] */
  const lineas = (kitPermitido = true, familias = ['pecera', 'bettera', 'acuario']) => {
    if (kitPermitido && azar.bernoulli(0.14)) {
      const familia = azar.elegirPonderado(familias, familias.map((f) => ({ pecera: 45, bettera: 35, acuario: 20 })[f] ?? 1));
      const kits = (M.porCategoria.kits ?? []).filter((k) => k.familiaKit === familia);
      if (kits.length) {
        const kit = azar.elegir(kits);
        const r = [{ p: kit, c: 1 }, { p: producto('acondicionador'), c: 1 }, { p: producto('alimento'), c: 1 }];
        if (familia === 'bettera') r.push({ p: producto('bettas'), c: 1 });
        else r.push({ p: producto('peces'), c: azar.entero(familia === 'acuario' ? 4 : 2, familia === 'acuario' ? 10 : 4) });
        if (familia === 'acuario' && azar.bernoulli(0.5)) r.push({ p: producto('plantas'), c: azar.entero(2, 4) });
        return r;
      }
    }
    const cats = Object.keys(MEZCLA);
    const cuantas = azar.entero(1, 3);
    const vistos = new Set();
    const r = [];
    for (let i = 0; i < cuantas * 3 && r.length < cuantas; i += 1) {
      const p = producto(azar.elegirPonderado(cats, cats.map((c) => /** @type {any} */ (MEZCLA)[c])));
      if (!p || vistos.has(p.id)) continue;
      vistos.add(p.id);
      r.push({ p, c: cantidadDe(p) });
    }
    return r;
  };
  const elegirCliente = () => {
    const etapa = azar.elegirPonderado(['activo', 'nuevo', 'en-riesgo', 'inactivo'], [55, 15, 18, 12]);
    const lista = M.porEtapa[etapa]?.length ? M.porEtapa[etapa] : M.conDocumento;
    return lista.length ? azar.elegir(lista) : null;
  };
  const telefonoPrincipal = (/** @type {string} */ clienteId) => {
    const cs = t.consultar('contactos', { indice: 'clienteId', valor: clienteId });
    return (cs.find((c) => c.principal && c.telefono) ?? cs.find((c) => c.telefono))?.telefono ?? '';
  };
  const documentoNuevo = (/** @type {'CC'|'NIT'} */ tipo) => {
    for (;;) {
      if (tipo === 'NIT') {
        const base = `901${azar.entero(100000, 999999)}`;
        if (!docsUsados.has(base)) { docsUsados.add(base); return `${base}-${digitoVerificacion(base)}`; }
      } else {
        const n = `10${azar.entero(10000000, 99999999)}`;
        if (!docsUsados.has(n)) { docsUsados.add(n); return n; }
      }
    }
  };
  const telefonoNuevo = () => {
    for (let i = 0; i < 50; i += 1) {
      const e164 = `+57${azar.elegir(PREFIJOS_MOVIL)}555${String(azar.entero(0, 9999)).padStart(4, '0')}`;
      if (!t.contar('contactos', { indice: 'telefono', valor: e164 })) return e164;
    }
    return '';
  };

  for (const ms of ordenados) {
    const fecha = deMs(ms + azar.entero(0, 14) * MIN);
    const vendedor = azar.elegir(M.vendedores);
    const r = azar.siguiente();
    /** @type {{tipo:string, numero:string, nombre:string}} */
    let comprador;
    let kitPermitido = true;
    let familias = ['pecera', 'bettera', 'acuario'];
    if (r < 0.25) {
      comprador = { tipo: '', numero: DOCUMENTO_GENERICO, nombre: generico };
      kitPermitido = azar.bernoulli(0.1);
      familias = ['pecera', 'bettera'];
    } else if (r < 0.37) {
      const empresa = azar.bernoulli(0.12);
      const nombre = empresa ? azar.elegir(EMPRESAS) : `${azar.elegir(NOMBRES)} ${azar.elegir(APELLIDOS)} ${azar.elegir(APELLIDOS)}`;
      const numero = documentoNuevo(empresa ? 'NIT' : 'CC');
      comprador = { tipo: empresa ? 'NIT' : 'CC', numero, nombre };
      const invalido = azar.bernoulli(0.1);
      terceros.set(numero, {
        tipo_doc: comprador.tipo, numero_doc: empresa ? numero : conPuntos(numero), nombre,
        telefono: invalido ? azar.elegir(['0000000000', 'N/A', '']) : telefonoCaja(telefonoNuevo()),
        direccion: azar.bernoulli(0.6) ? `Calle ${azar.entero(2, 40)} # ${azar.entero(3, 30)}-${azar.entero(2, 90)}` : '',
        barrio: azar.bernoulli(0.6) ? azar.elegir(['Pescaíto', 'El Rodadero', 'Gaira', 'Mamatoco', 'Bavaria', 'Los Almendros', 'Bastidas', 'Taganga']) : '',
        autoriza_mensajes: azar.bernoulli(0.7) ? 'SI' : 'NO',
      });
    } else {
      const c = elegirCliente();
      if (!c) continue;
      let nombre = c.nombre;
      if (!dudosoUsado && azar.bernoulli(0.06)) {
        // Mismo documento con otro nombre (un familiar factura con la cédula del titular): va a revisión.
        dudosoUsado = true;
        const apellido = String(c.nombre).split(' ').slice(-2).join(' ');
        nombre = `${azar.elegir(NOMBRES)} ${apellido}`;
      }
      comprador = { tipo: c.documento.tipo, numero: c.documento.numero, nombre };
      if (!terceros.has(c.documento.numero)) {
        terceros.set(c.documento.numero, {
          tipo_doc: c.documento.tipo, numero_doc: c.documento.tipo === 'NIT' ? c.documento.numero : conPuntos(c.documento.normalizado || c.documento.numero),
          nombre, telefono: telefonoCaja(telefonoPrincipal(c.id)), direccion: c.direccion ?? '', barrio: c.barrio ?? '', autoriza_mensajes: '',
        });
      }
    }
    const documento = `FEV ${num.siguiente('FEV')}`;
    const ls = lineas(kitPermitido, familias);
    for (const { p, c } of ls) {
      ventas.push({
        documento, fecha: fechaInforme(fecha), tipo_doc_tercero: comprador.tipo, doc_tercero: comprador.numero, nombre_tercero: comprador.nombre,
        codigo_producto: p.codigoOrigen, producto: p.nombre, cantidad: c, precio_unitario: p.precio, descuento: 0, total_linea: p.precio * c, vendedor, documento_referencia: '',
      });
    }
    if (!desconocidoUsado && azar.bernoulli(0.03)) {
      desconocidoUsado = true;
      ventas.push({
        documento, fecha: fechaInforme(fecha), tipo_doc_tercero: comprador.tipo, doc_tercero: comprador.numero, nombre_tercero: comprador.nombre,
        codigo_producto: `AL${azar.entero(9000, 9999)}`, producto: 'Producto sin crear en el catálogo', cantidad: 1, precio_unitario: 9900, descuento: 0, total_linea: 9900, vendedor, documento_referencia: '',
      });
    }
  }

  // Nota crédito de una factura reciente (pez muerto, producto defectuoso).
  if (ordenados.length && azar.bernoulli(0.08)) {
    const recientes = t.consultar('compras', { orden: '-fecha', limite: 120, filtro: (c) => c.tipoDocumento === 'factura' && !!c.clienteId });
    const base = recientes.length ? azar.elegir(recientes) : null;
    const cliente = base ? t.obtener('clientes', base.clienteId) : null;
    if (base && cliente?.documento) {
      const l = azar.elegir(base.lineas);
      const p = t.obtener('productos', l.productoId);
      const cantidad = Math.max(1, Math.min(l.cantidad, 2));
      ventas.push({
        documento: `NCCL ${num.siguiente('NCCL')}`, fecha: fechaInforme(deMs(azar.elegir(ordenados))), tipo_doc_tercero: cliente.documento.tipo, doc_tercero: cliente.documento.numero, nombre_tercero: cliente.nombre,
        codigo_producto: p?.codigoOrigen ?? '', producto: p?.nombre ?? '', cantidad, precio_unitario: l.precio, descuento: 0, total_linea: l.precio * cantidad, vendedor: azar.elegir(M.vendedores), documento_referencia: base.documento.canonico.replace('-', ' '),
      });
    }
  }
  const facturas = new Set(ventas.map((v) => v.documento)).size;
  return { ventas, terceros: [...terceros.values()], facturas };
}

/**
 * Filas del listado de cumpleaños de un día: quienes cumplen dentro de siete días, alguno sin
 * fecha en la ficha y, a veces, una persona que no está en la base.
 * @param {import('../../contratos/servidor.js').Transaccion} t @param {{fecha: string, azar: any}} o
 */
export function generarCumpleanos(t, { fecha, azar }) {
  const objetivo = sumarDias(fecha, 7);
  const dia = Number(objetivo.slice(8, 10));
  const mes = Number(objetivo.slice(5, 7));
  const clientes = t.consultar('clientes', { filtro: (c) => !c.fusionadoEn && c.tipo === 'persona' });
  /** @type {Record<string, any>[]} */
  const filas = [];
  for (const c of clientes) {
    if (c.cumpleanos?.dia === dia && c.cumpleanos?.mes === mes) {
      filas.push({ nombre: String(c.nombre).toUpperCase(), documento: azar.bernoulli(0.3) && c.documento ? c.documento.numero : '', dia, mes });
    }
  }
  const sinFecha = clientes.filter((c) => !c.cumpleanos && c.documento);
  for (let i = 0; i < azar.entero(0, 2) && sinFecha.length; i += 1) {
    const c = azar.elegir(sinFecha);
    filas.push({ nombre: String(c.nombre).toUpperCase(), documento: c.documento.numero, dia, mes });
  }
  if (azar.bernoulli(0.35)) filas.push({ nombre: `${azar.elegir(NOMBRES)} ${azar.elegir(APELLIDOS)} ${azar.elegir(APELLIDOS)}`.toUpperCase(), documento: '', dia, mes });
  return azar.barajar(filas);
}

// ─────────────────────────────────────────────────────────────────────────────
// Procesamiento de informes
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @typedef {{t: import('../../contratos/servidor.js').Transaccion, ajustes: Record<string, any>, servicios: any}} Entorno
 * @typedef {{leidos:number, creados:number, actualizados:number, repetidos:number, rechazados:{fila:number, causa:string, archivo?:string}[], compraIds:string[], clientesNuevos:string[], casos:string[]}} Resultado
 */

/**
 * Abre un caso en «Revisión de datos» con el servicio de PV-10; si aún no está, con la misma forma.
 * @param {Entorno} e @param {{tipo:string, referencia:{coleccion:string, id:string}, candidatos?:any[], impacto?:string}} datos
 */
export function abrirRevision(e, datos) {
  const caso = { tipo: datos.tipo, referencia: datos.referencia, candidatos: datos.candidatos ?? [], impacto: datos.impacto ?? null, ...(datos.fila ? { fila: datos.fila } : {}) };
  if (typeof e.servicios?.revision?.abrir === 'function') return e.servicios.revision.abrir(e.t, caso);
  const mismaFila = (/** @type {any} */ r) => !caso.fila || (r.fila?.nombre === caso.fila.nombre && r.fila?.dia === caso.fila.dia && r.fila?.mes === caso.fila.mes);
  const previo = e.t.consultar('revision', { indice: 'estado', valor: 'abierto', filtro: (r) => r.tipo === caso.tipo && r.referencia?.id === caso.referencia.id && r.referencia?.coleccion === caso.referencia.coleccion && mismaFila(r) })[0];
  if (previo) return previo;
  const r = e.t.insertar('revision', { ...caso, estado: 'abierto', resolucion: null, resueltoPor: null, resueltoEn: null });
  e.t.emitir('revision.creada', { casoId: r.id, tipo: r.tipo });
  return r;
}

/** Zona por barrio (cobertura). @param {import('../../contratos/servidor.js').Transaccion} t @param {string} barrio */
function zonaDe(t, barrio) {
  if (!barrio) return null;
  const b = barrio.toLowerCase();
  return t.consultar('zonas').find((z) => (z.barrios ?? []).some((/** @type {string} */ x) => x.toLowerCase() === b))?.id ?? null;
}

/**
 * Crea un cliente a partir del comprador de una factura y su fila del listado de terceros.
 * @param {Entorno} e @param {{tipo:string, numero:string, nombre:string}} comprador @param {Record<string,string>|undefined} tercero
 * @param {Resultado} res
 */
function crearCliente(e, comprador, tercero, res) {
  const { t } = e;
  const tipoDoc = ['CC', 'NIT', 'CE', 'PAS'].includes(comprador.tipo) ? comprador.tipo : 'CC';
  const nombre = titulo(comprador.nombre);
  const autoriza = String(tercero?.autoriza_mensajes ?? '').trim().toUpperCase().startsWith('S');
  const barrio = tercero?.barrio ? titulo(tercero.barrio) : null;
  const cliente = t.insertar('clientes', {
    nombre, tipo: tipoDoc === 'NIT' ? 'empresa' : 'persona',
    documento: { tipo: tipoDoc, numero: comprador.numero, normalizado: normalizarDocumento(tipoDoc, comprador.numero) },
    cumpleanos: null, direccion: tercero?.direccion || null, barrio, zonaId: zonaDe(t, barrio ?? ''), direccionVerificada: false,
    consentimientos: {
      servicio: autoriza ? { estado: 'otorgado', fecha: t.ahora, origen: 'importacion', evidencia: 'Autorización marcada en caja (listado de terceros)' } : { estado: 'sin-registro' },
      promociones: { estado: 'sin-registro' },
    },
    baja: null, origen: 'ventas', etiquetas: tipoDoc === 'NIT' ? ['empresa'] : [], responsableId: null,
    clienteDesde: diaCivil(t.ahora), etapa: 'nuevo', segmento: null, fusionadoEn: null,
  });
  t.emitir('cliente.creado', { clienteId: cliente.id, origen: 'ventas' });
  res.clientesNuevos.push(cliente.id);
  const tel = normalizarTelefono(tercero?.telefono);
  if (tel.valido && tel.e164) {
    const otros = t.consultar('contactos', { indice: 'telefono', valor: tel.e164 }).filter((c) => c.clienteId);
    t.insertar('contactos', {
      clienteId: cliente.id, canal: 'whatsapp', identificador: tel.e164, telefono: tel.e164, nombreVisible: nombre.split(' ')[0],
      principal: true, compartido: otros.length > 0, sinWhatsapp: false, verificado: false,
    });
  } else {
    const caso = abrirRevision(e, {
      tipo: 'telefono-invalido', referencia: { coleccion: 'clientes', id: cliente.id },
      impacto: tel.motivo === 'vacio' ? 'Llegó sin teléfono: no recibirá mensajes hasta completarlo.' : 'El teléfono no es un celular válido: no recibirá mensajes hasta corregirlo.',
    });
    res.casos.push(caso.id);
  }
  return cliente;
}

/** «LUISA PÉREZ» → «Luisa Pérez». @param {string} s */
function titulo(s) {
  const t = String(s ?? '').trim();
  if (t !== t.toUpperCase()) return t;
  return t.toLowerCase().replace(/(^|\s)(\p{L})/gu, (_m, a, b) => a + b.toUpperCase());
}

/** @param {string} v */
const numero = (v) => Number(String(v ?? '').replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')) || 0;

/** «2026-12-07 11:42», «07/12/2026» o «2026-12-07». @param {string} v @param {string} respaldo */
function instanteDe(v, respaldo) {
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?/);
  if (m) return instante(`${m[1]}-${m[2]}-${m[3]}`, m[4] ? `${m[4].padStart(2, '0')}:${m[5]}` : '12:00');
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (m) return instante(`${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`, m[4] ? `${m[4].padStart(2, '0')}:${m[5]}` : '12:00');
  return respaldo;
}

/**
 * Procesa los informes de ventas y terceros: compras, clientes nuevos, casos de revisión y eventos.
 * @param {Entorno} e
 * @param {{ventas: Record<string,string>[], terceros: Record<string,string>[], origen: 'sincronizacion'|'carga-manual', sincronizacionId: string, corte: string|null, archivoVentas?: string}} o
 * @returns {Resultado}
 */
export function procesarVentas(e, o) {
  const { t, ajustes } = e;
  /** @type {Resultado} */
  const res = { leidos: 0, creados: 0, actualizados: 0, repetidos: 0, rechazados: [], compraIds: [], clientesNuevos: [], casos: [] };
  const equivalencias = ajustes['ventas.equivalenciasSerie'] ?? [];
  const clientes = t.consultar('clientes', { filtro: (c) => !c.fusionadoEn });
  const catalogo = t.consultar('productos');
  const productos = new Map(catalogo.map((p) => [String(p.codigoOrigen).toUpperCase(), p]));
  const porId = new Map(catalogo.map((p) => [p.id, p]));
  const existentes = new Map(t.consultar('compras').map((c) => [c.documento?.canonico, c]));
  const terceros = new Map(o.terceros.map((f) => [normalizarDocumento(f.tipo_doc, f.numero_doc), f]));

  /** @type {Map<string, {filas: {fila:number, datos:Record<string,string>}[]}>} */
  const grupos = new Map();
  o.ventas.forEach((datos, i) => {
    const clave = String(datos.documento ?? '').trim().toUpperCase();
    if (!grupos.has(clave)) grupos.set(clave, { filas: [] });
    /** @type {any} */ (grupos.get(clave)).filas.push({ fila: i + 2, datos });
  });

  for (const [doc, { filas }] of grupos) {
    res.leidos += 1;
    const primera = filas[0].datos;
    const m = doc.match(/^([A-Z]+)[\s-]*0*(\d+)$/);
    if (!m) { res.rechazados.push({ fila: filas[0].fila, causa: `El número de documento no se reconoce: «${doc || 'vacío'}».` }); continue; }
    const [, prefijo, nume] = m;
    const tipoDocumento = prefijo === 'NCCL' ? 'nota-credito' : prefijo === 'DEV' ? 'devolucion' : prefijo === 'FV' || prefijo === 'FEV' ? 'factura' : null;
    if (!tipoDocumento) { res.rechazados.push({ fila: filas[0].fila, causa: `Prefijo de documento desconocido: ${prefijo}. Se guardó sin efectos.` }); continue; }
    const canonico = documentoCanonico(prefijo, nume, equivalencias);
    if (existentes.has(canonico) || existentes.has(`${prefijo}-${nume}`)) { res.repetidos += 1; continue; }

    const lineas = [];
    for (const { fila, datos } of filas) {
      const p = productos.get(String(datos.codigo_producto ?? '').trim().toUpperCase());
      if (!p) { res.rechazados.push({ fila, causa: `Código de producto desconocido: ${datos.codigo_producto || 'vacío'}.` }); continue; }
      const cantidad = numero(datos.cantidad);
      const precio = Math.round(numero(datos.precio_unitario));
      if (cantidad <= 0 || precio <= 0) { res.rechazados.push({ fila, causa: 'Cantidad o precio vacíos.' }); continue; }
      const descuento = Math.round(numero(datos.descuento));
      const total = Math.round(numero(datos.total_linea)) || precio * cantidad - descuento;
      lineas.push({ productoId: p.id, cantidad, precio, descuento, total });
    }
    if (!lineas.length) continue;

    const nombre = String(primera.nombre_tercero ?? '').trim();
    const comprador = { tipo: String(primera.tipo_doc_tercero ?? '').trim().toUpperCase(), numero: String(primera.doc_tercero ?? '').trim(), nombre };
    const mostrador = esCompradorGenerico(nombre, ajustes) || normalizarDocumento(null, comprador.numero) === DOCUMENTO_GENERICO;
    /** @type {string|null} */
    let clienteId = null;
    /** @type {any} */
    let conciliacion = null;
    if (!mostrador) {
      conciliacion = conciliarComprador({ documento: { tipo: comprador.tipo, numero: comprador.numero }, nombre }, clientes, ajustes);
      if (conciliacion.modo === 'automatica') clienteId = conciliacion.clienteId;
      else if (conciliacion.modo === 'nuevo' && comprador.numero) {
        const tercero = terceros.get(normalizarDocumento(comprador.tipo, comprador.numero));
        const nuevo = crearCliente(e, comprador, tercero, res);
        clientes.push(nuevo);
        clienteId = nuevo.id;
      }
    }
    const subtotal = lineas.reduce((s, l) => s + l.precio * l.cantidad, 0);
    const descuento = lineas.reduce((s, l) => s + l.descuento, 0);
    const total = lineas.reduce((s, l) => s + l.total, 0);
    let referenciaId = null;
    if (tipoDocumento !== 'factura') {
      const ref = String(primera.documento_referencia ?? '').trim().toUpperCase().match(/^([A-Z]+)[\s-]*0*(\d+)$/);
      if (ref) referenciaId = existentes.get(documentoCanonico(ref[1], ref[2], equivalencias))?.id ?? existentes.get(`${ref[1]}-${ref[2]}`)?.id ?? null;
    }
    const compra = t.insertar('compras', {
      documento: { prefijo, numero: nume, canonico }, tipoDocumento, fecha: instanteDe(primera.fecha, t.ahora),
      clienteId, ventaMostrador: mostrador, vendedor: primera.vendedor || null, lineas, subtotal, descuento,
      impuesto: Math.round((total * 19) / 119), total, bonoId: null, referenciaId,
      origen: o.origen, sincronizacionId: o.sincronizacionId, corte: o.corte,
    });
    existentes.set(canonico, compra);
    res.creados += 1;
    res.compraIds.push(compra.id);
    const kits = lineas.filter((l) => porId.get(l.productoId)?.esKit).map((l) => l.productoId);
    if (tipoDocumento === 'factura') {
      t.emitir('compra.registrada', { compraId: compra.id, clienteId, ventaMostrador: mostrador, productosKit: kits, total, origen: o.origen });
    } else {
      t.emitir('compra.ajustada', { compraId: compra.id, referenciaId, tipoDocumento, total });
      if (!referenciaId) {
        const caso = abrirRevision(e, { tipo: 'nota-credito-sin-factura', referencia: { coleccion: 'compras', id: compra.id }, impacto: `La ${tipoDocumento === 'devolucion' ? 'devolución' : 'nota crédito'} ${canonico} no encuentra su factura: no se pudo pausar el seguimiento afectado.` });
        res.casos.push(caso.id);
      }
    }
    if (conciliacion?.modo === 'revision' || (conciliacion?.modo === 'nuevo' && !comprador.numero)) {
      const caso = abrirRevision(e, {
        tipo: 'identidad-dudosa', referencia: { coleccion: 'compras', id: compra.id }, candidatos: conciliacion.candidatos,
        impacto: `${conciliacion.motivo} ${kits.length ? 'Retiene la bienvenida del kit.' : 'La compra queda sin cliente hasta resolverlo.'}`.trim(),
      });
      res.casos.push(caso.id);
    }
  }
  // Datos que completan fichas existentes (dirección vacía).
  for (const [doc, f] of terceros) {
    if (!f.direccion) continue;
    const c = clientes.find((x) => x.documento?.normalizado === doc && !res.clientesNuevos.includes(x.id));
    if (c && !c.direccion) {
      t.actualizar('clientes', c.id, { direccion: f.direccion, barrio: f.barrio ? titulo(f.barrio) : c.barrio ?? null, direccionVerificada: false });
      res.actualizados += 1;
    }
  }
  return res;
}

/**
 * Procesa el listado de cumpleaños: completa la fecha en la ficha cuando el cliente es inequívoco;
 * lo demás va a «Revisión de datos». Nunca dispara envíos.
 * @param {Entorno} e @param {{filas: Record<string,string>[], sincronizacionId: string}} o
 * @returns {Resultado}
 */
export function procesarCumpleanos(e, o) {
  const { t } = e;
  /** @type {Resultado} */
  const res = { leidos: 0, creados: 0, actualizados: 0, repetidos: 0, rechazados: [], compraIds: [], clientesNuevos: [], casos: [] };
  const clientes = t.consultar('clientes', { filtro: (c) => !c.fusionadoEn });
  o.filas.forEach((f, i) => {
    res.leidos += 1;
    const dia = Number(f.dia);
    const mes = Number(f.mes);
    if (!(dia >= 1 && dia <= 31 && mes >= 1 && mes <= 12) || !f.nombre) { res.rechazados.push({ fila: i + 2, causa: 'Fecha o nombre incompletos.' }); return; }
    const c = conciliarCumpleanos({ nombre: f.nombre, dia, mes, documento: f.documento || null }, clientes);
    if (c.modo === 'automatica' && c.clienteId) {
      const cliente = clientes.find((x) => x.id === c.clienteId);
      if (cliente?.cumpleanos?.dia === dia && cliente?.cumpleanos?.mes === mes) { res.repetidos += 1; return; }
      if (!cliente?.cumpleanos) {
        t.actualizar('clientes', c.clienteId, { cumpleanos: { dia, mes } });
        res.actualizados += 1;
        return;
      }
    }
    const caso = abrirRevision(e, {
      tipo: 'cumpleanos-sin-vincular', referencia: { coleccion: 'sincronizaciones', id: o.sincronizacionId }, candidatos: c.candidatos,
      fila: { nombre: titulo(f.nombre), dia, mes, documento: f.documento || null },
      impacto: `${titulo(f.nombre)} (${dia}/${mes}): ${c.modo === 'automatica' ? 'la fecha no coincide con la de la ficha.' : c.motivo} No recibirá felicitación hasta confirmarlo.`,
    });
    res.casos.push(caso.id);
  });
  return res;
}

// ─────────────────────────────────────────────────────────────────────────────
// Orquestación de una lectura
// ─────────────────────────────────────────────────────────────────────────────

/** Compacta la fecha para nombres de archivo. @param {string} inst */
const sello = (inst) => `${diaCivil(inst).replace(/-/g, '')}-${horaCivil(inst).slice(0, 5).replace(':', '')}`;

/**
 * Desde dónde se leyó por última vez (instante del último corte leído o pedido).
 * @param {import('../../contratos/servidor.js').Transaccion} t
 */
export function leidoHasta(t) {
  const c = t.obtener('conectores', 'ventas');
  if (c?.lectura?.hasta) return c.lectura.hasta;
  const ultima = t.consultar('sincronizaciones', { indice: 'conectorId', valor: 'ventas', orden: '-inicio', limite: 30, filtro: (s) => !s.manual && s.corte && s.tipo !== 'cumpleanos' })[0];
  if (ultima) return instante(diaCivil(ultima.inicio), ultima.corte);
  return sumarMinutos(t.ahora, -12 * 60);
}

/**
 * Guarda un informe en la carpeta (colección `archivos`, carpeta de informes). Idempotente por nombre.
 * @param {import('../../contratos/servidor.js').Transaccion} t
 * @param {{nombre:string, informe:string, contenido:string, filas:number, sincronizacionId:string|null, origen:string}} a
 */
export function guardarInforme(t, a) {
  const clave = `informes/${a.nombre}`;
  const previo = t.consultar('archivos', { filtro: (x) => x.clave === clave, limite: 1 })[0];
  if (previo) return previo;
  return t.insertar('archivos', {
    nombre: a.nombre, tipo: 'text/csv', tamano: new TextEncoder().encode(a.contenido).length, clave, estado: 'listo',
    carpeta: 'informes', informe: a.informe, filas: a.filas, contenido: a.contenido, origen: a.origen,
    referencia: a.sincronizacionId ? { coleccion: 'sincronizaciones', id: a.sincronizacionId } : null,
  });
}

/** Próxima lectura programada (corte o cumpleaños). @param {import('../../contratos/servidor.js').Transaccion} t */
export function proximaLectura(t) {
  return t.consultar('tareasProgramadas', {
    indice: 'estado', valor: 'pendiente', orden: 'ejecutarEn', limite: 1,
    filtro: (x) => x.tipo === 'ventas.corte' && x.ejecutarEn > t.ahora,
  })[0]?.ejecutarEn ?? null;
}

/** Texto del momento de un corte: «corte de la 1:30 p. m.». @param {string|null} corte */
export const nombreCorte = (corte) => (corte ? `corte de ${corte.startsWith('13') || corte.startsWith('01') ? 'la' : 'las'} ${formatoHora(corte)}` : 'lectura a pedido');

/**
 * Termina una lectura con el recibo de `listarNovedades`: descarga, procesa y cierra la sincronización.
 * @param {Entorno} e @param {any} sinc @param {any} recibo
 */
export function completarLectura(e, sinc, recibo) {
  const { t } = e;
  const archivos = /** @type {any[]} */ (recibo?.datos?.archivos ?? []);
  /** @type {Record<string, Record<string,string>[]>} */
  const contenidos = {};
  let latencia = 0;
  const lista = [];
  for (const a of archivos) {
    const doc = t.obtener('archivos', a.archivoId);
    const ms = 900 + (Number(String(a.archivoId).replace(/\D/g, '')) % 7) * 300;
    latencia += ms;
    t.insertar('registroConectores', {
      conectorId: 'ventas', instante: t.ahora, direccion: 'saliente', operacion: 'descargar', estadoHttp: doc ? 200 : 404, latenciaMs: ms,
      correlacion: sinc.clave, intento: 1, carga: { archivo: a.nombre, filas: a.filas }, referencia: { coleccion: 'sincronizaciones', id: sinc.id },
    });
    if (!doc) { lista.push({ nombre: a.nombre, filas: 0, estado: 'faltante' }); continue; }
    const { encabezados, filas } = leerCsv(doc.contenido ?? '');
    const r = reconocerInforme(encabezados);
    if (r.tipo !== a.tipo || r.faltantes.length) { lista.push({ nombre: a.nombre, filas: filas.length, estado: 'invalido' }); continue; }
    contenidos[a.tipo] = filas;
    lista.push({ nombre: a.nombre, filas: filas.length, estado: 'leido' });
  }
  const res = sinc.tipo === 'cumpleanos'
    ? procesarCumpleanos(e, { filas: contenidos.cumpleanos ?? [], sincronizacionId: sinc.id })
    : procesarVentas(e, { ventas: contenidos.ventas ?? [], terceros: contenidos.terceros ?? [], origen: sinc.manual && sinc.carga ? 'carga-manual' : 'sincronizacion', sincronizacionId: sinc.id, corte: sinc.corte });
  const invalidos = lista.filter((a) => a.estado !== 'leido');
  const estado = invalidos.length || res.rechazados.length || res.casos.length ? 'con-advertencias' : 'completa';
  const fin = deMs(aMs(t.ahora) + latencia + 20_000);
  const actualizada = t.actualizar('sincronizaciones', sinc.id, {
    estado, fin, archivos: lista, leidos: res.leidos, creados: res.creados, actualizados: res.actualizados, repetidos: res.repetidos,
    rechazados: [...invalidos.map((a) => ({ fila: 0, causa: `El archivo ${a.nombre} no tiene las columnas esperadas.` })), ...res.rechazados],
    clientesNuevos: res.clientesNuevos.length, casos: res.casos, compraIds: res.compraIds.slice(0, 200), causa: null, reintentoEn: null,
  });
  t.actualizar('conectores', 'ventas', { ultimaSincronizacion: fin, proximaSincronizacion: proximaLectura(t) });
  t.emitir('sincronizacion.completada', { sincronizacionId: sinc.id, conectorId: 'ventas', creados: res.creados, actualizados: res.actualizados, rechazados: actualizada.rechazados.length });
  if (estado === 'con-advertencias' && e.servicios?.notificaciones?.crear) {
    const partes = [];
    if (actualizada.rechazados.length) partes.push(`${actualizada.rechazados.length} ${actualizada.rechazados.length === 1 ? 'fila rechazada' : 'filas rechazadas'}`);
    if (res.casos.length) partes.push(`${res.casos.length} ${res.casos.length === 1 ? 'caso' : 'casos'} para «Revisión de datos»`);
    const que = sinc.tipo === 'cumpleanos' ? 'El listado de cumpleaños' : sinc.carga ? 'La carga manual de ventas' : `La lectura del ${nombreCorte(sinc.corte)}`;
    e.servicios.notificaciones.crear(t, { rol: 'administracion', tipo: 'alerta-conexion', texto: `${que} llegó con ${partes.join(' y ')}.`, enlace: `/conexiones/ventas?pestana=historial&sinc=${sinc.id}`, clave: `sincronizacion:${sinc.id}` });
  }
  return actualizada;
}

/**
 * Deja una lectura en espera de reintento o como fallida definitiva.
 * @param {Entorno} e @param {any} sinc @param {any} recibo
 */
export function fallarLectura(e, sinc, recibo) {
  const { t } = e;
  const codigo = recibo?.error?.codigo ?? 'proveedor-no-disponible';
  const definitivo = recibo?.estado === 'fallido';
  const tarea = definitivo ? null : t.consultar('tareasProgramadas', { indice: 'estado', valor: 'pendiente', filtro: (x) => x.tipo === 'conector.reintento' && (x.datos?.entrada?.sincronizacionId === sinc.id || x.datos?.clave === sinc.clave) })[0];
  const reintentoEn = tarea && !String(tarea.ejecutarEn).startsWith('9999') ? tarea.ejecutarEn : null;
  const causa = /** @type {any} */ (CODIGOS_FALLO)[codigo]?.mensaje ?? 'El sistema de facturación no respondió.';
  const archivo = sinc.tipo === 'cumpleanos' ? `cumpleanos-${diaCivil(sinc.ventana?.hasta ?? t.ahora).replace(/-/g, '')}.csv` : `ventas-${sello(sinc.ventana?.hasta ?? t.ahora)}.csv`;
  const actualizada = t.actualizar('sincronizaciones', sinc.id, {
    estado: 'fallida', fin: t.ahora, causa, codigo, reintentoEn, enEspera: !definitivo,
    archivos: [{ nombre: archivo, filas: 0, estado: codigo === 'estructura-invalida' ? 'invalido' : 'faltante' }],
    rechazados: codigo === 'estructura-invalida' ? [{ fila: 1, causa: 'El informe cambió de columnas y no se pudo leer.' }] : [],
  });
  t.emitir('sincronizacion.fallida', { sincronizacionId: sinc.id, conectorId: 'ventas', causa, reintentoEn });
  if (definitivo && sinc.tipo !== 'cumpleanos') {
    // La franja vuelve a estar pendiente. Si nadie leyó después, el cursor retrocede y el corte
    // siguiente la lee acumulada; si otro corte ya empezó después (el cursor avanzó), la franja
    // queda en `lectura.pendientes` y el corte siguiente la recupera aparte, sin solaparse.
    const c = t.obtener('conectores', 'ventas');
    if (sinc.ventana && c?.lectura?.hasta === sinc.ventana.hasta) t.actualizar('conectores', 'ventas', { lectura: { ...c.lectura, hasta: sinc.ventana.desde } });
    else if (sinc.ventana && sinc.ventana.desde < sinc.ventana.hasta) {
      const pendientes = (c?.lectura?.pendientes ?? []).filter((/** @type {any} */ x) => x.sincronizacionId !== sinc.id);
      t.actualizar('conectores', 'ventas', { lectura: { ...(c?.lectura ?? {}), pendientes: [...pendientes, { desde: sinc.ventana.desde, hasta: sinc.ventana.hasta, sincronizacionId: sinc.id }] } });
    }
    if (codigo === 'estructura-invalida') abrirRevision(e, { tipo: 'estructura-cambiada', referencia: { coleccion: 'sincronizaciones', id: sinc.id }, impacto: 'El informe cambió de columnas: las ventas de ese corte no se leyeron. Súbelas a mano con el formato vigente.' });
  }
  return actualizada;
}

/**
 * Lee los informes de ventas de la ventana [leído hasta, `hasta`).
 * @param {Entorno & {conectores: any}} e
 * @param {{hasta: string, corte: string|null, manual: boolean, clave: string}} o
 */
export async function leerVentas(e, { hasta, corte, manual, clave }) {
  const { t } = e;
  const previa = t.consultar('sincronizaciones', { indice: 'conectorId', valor: 'ventas', filtro: (s) => s.clave === clave })[0];
  if (previa) return previa;
  const desde = leidoHasta(t);
  const conector = t.obtener('conectores', 'ventas');
  // Franjas de cortes que fallaron cuando otro ya había empezado: se recuperan con esta lectura.
  const pendientes = /** @type {any[]} */ (conector?.lectura?.pendientes ?? []);
  t.actualizar('conectores', 'ventas', { lectura: { ...(conector?.lectura ?? {}), hasta: hasta > desde ? hasta : desde, pendientes: [] } });
  const sinc = await leerVentana(e, { desde, hasta, corte, manual, clave });
  for (const p of pendientes) {
    await leerVentana(e, { desde: p.desde, hasta: p.hasta, corte: null, manual: false, clave: `${clave}:recupera:${p.sincronizacionId}`, recuperaDe: p.sincronizacionId });
  }
  return sinc;
}

/**
 * Una lectura de la franja [desde, hasta) con su sincronización.
 * @param {Entorno & {conectores: any}} e
 * @param {{desde:string, hasta:string, corte:string|null, manual:boolean, clave:string, recuperaDe?:string}} o
 */
async function leerVentana(e, { desde, hasta, corte, manual, clave, recuperaDe }) {
  const { t } = e;
  const previa = t.consultar('sincronizaciones', { indice: 'conectorId', valor: 'ventas', filtro: (s) => s.clave === clave })[0];
  if (previa) return previa;
  const sinc = t.insertar('sincronizaciones', {
    conectorId: 'ventas', tipo: 'ventas', corte, inicio: t.ahora, fin: null, estado: 'en-curso', archivos: [], leidos: 0, creados: 0,
    actualizados: 0, repetidos: 0, rechazados: [], manual, clave, ventana: { desde, hasta }, intentos: 1, ...(recuperaDe ? { recuperaDe } : {}),
  });
  t.emitir('sincronizacion.iniciada', { sincronizacionId: sinc.id, conectorId: 'ventas', corte, manual });
  const recibo = await e.conectores.ejecutar('ventas', 'listarNovedades', { tipo: 'ventas', desde, hasta, corte, sincronizacionId: sinc.id }, { clave, t });
  if (recibo.estado === 'completado') return completarLectura(e, t.obtener('sincronizaciones', sinc.id), recibo);
  return fallarLectura(e, t.obtener('sincronizaciones', sinc.id), recibo);
}

/**
 * Lee el listado de cumpleaños del día.
 * @param {Entorno & {conectores: any}} e @param {{fecha: string, clave: string, manual?: boolean}} o
 */
export async function leerCumpleanos(e, { fecha, clave, manual = false }) {
  const { t } = e;
  const previa = t.consultar('sincronizaciones', { indice: 'conectorId', valor: 'ventas', filtro: (s) => s.clave === clave })[0];
  if (previa) return previa;
  const sinc = t.insertar('sincronizaciones', {
    conectorId: 'ventas', tipo: 'cumpleanos', corte: horaCivil(t.ahora).slice(0, 5), inicio: t.ahora, fin: null, estado: 'en-curso', archivos: [],
    leidos: 0, creados: 0, actualizados: 0, repetidos: 0, rechazados: [], manual, clave, ventana: { desde: fecha, hasta: fecha }, intentos: 1,
  });
  t.emitir('sincronizacion.iniciada', { sincronizacionId: sinc.id, conectorId: 'ventas', corte: sinc.corte, manual });
  const recibo = await e.conectores.ejecutar('ventas', 'listarNovedades', { tipo: 'cumpleanos', fecha, sincronizacionId: sinc.id }, { clave, t });
  if (recibo.estado === 'completado') return completarLectura(e, t.obtener('sincronizaciones', sinc.id), recibo);
  return fallarLectura(e, t.obtener('sincronizaciones', sinc.id), recibo);
}

// ─────────────────────────────────────────────────────────────────────────────
// Descriptor del conector
// ─────────────────────────────────────────────────────────────────────────────

/** ¿La carpeta de WorkDrive está disponible? @param {any} ctx */
function carpetaDisponible(ctx) {
  const a = ctx.t.obtener('conectores', 'archivos');
  if (!a) return true;
  return !(a.estado === 'desconectado' || a.perfilFallos?.caidaForzada || a.perfilFallos?.credencialVencida);
}

export default definirConector({
  id: 'ventas',
  operaciones: {
    /** Busca los informes nuevos en la carpeta y los deja listos para descargar. */
    async listarNovedades(entrada, ctx) {
      if (!carpetaDisponible(ctx)) ctx.fallar('conexion-caida', 'No se pudo abrir la carpeta de Zoho WorkDrive.');
      const { t } = ctx;
      const azar = ctx.azar.derivar('lote');
      /** @type {{archivoId:string, nombre:string, tipo:string, filas:number}[]} */
      const archivos = [];
      if (entrada.tipo === 'cumpleanos') {
        const filas = generarCumpleanos(t, { fecha: entrada.fecha, azar });
        const nombre = `cumpleanos-${String(entrada.fecha).replace(/-/g, '')}.csv`;
        const doc = guardarInforme(t, { nombre, informe: 'cumpleanos', contenido: escribirCsv(['nombre', 'documento', 'dia', 'mes'], filas), filas: filas.length, sincronizacionId: entrada.sincronizacionId, origen: 'sistema-facturacion' });
        archivos.push({ archivoId: doc.id, nombre, tipo: 'cumpleanos', filas: filas.length });
      } else {
        const lote = generarLote(t, { desde: entrada.desde, hasta: entrada.hasta, azar, ajustes: ctx.ajustes });
        const s = sello(entrada.hasta);
        const ventas = guardarInforme(t, { nombre: `ventas-${s}.csv`, informe: 'ventas', contenido: escribirCsv([...INFORMES.ventas.requeridas, ...INFORMES.ventas.opcionales], lote.ventas), filas: lote.ventas.length, sincronizacionId: entrada.sincronizacionId, origen: 'sistema-facturacion' });
        const terceros = guardarInforme(t, { nombre: `terceros-${s}.csv`, informe: 'terceros', contenido: escribirCsv([...INFORMES.terceros.requeridas, ...INFORMES.terceros.opcionales], lote.terceros), filas: lote.terceros.length, sincronizacionId: entrada.sincronizacionId, origen: 'sistema-facturacion' });
        archivos.push({ archivoId: ventas.id, nombre: ventas.nombre, tipo: 'ventas', filas: lote.ventas.length });
        archivos.push({ archivoId: terceros.id, nombre: terceros.nombre, tipo: 'terceros', filas: lote.terceros.length });
      }
      return { referencia: `wd-${entrada.sincronizacionId ?? 'lectura'}`, datos: { archivos } };
    },
    /** Devuelve las filas de un informe ya guardado en la carpeta. */
    async descargar(entrada, ctx) {
      const doc = ctx.t.consultar('archivos', { filtro: (x) => x.clave === `informes/${entrada.archivo}`, limite: 1 })[0];
      if (!doc) ctx.fallar('archivo-faltante');
      return { referencia: doc.id, datos: { filas: leerCsv(doc.contenido).filas } };
    },
  },
  alRecibir: {
    /** Aviso de la carpeta: llegó un informe. Queda en el registro técnico; la lectura sigue los cortes. */
    async archivo_creado(carga, ctx) {
      return { nombre: carga?.nombre ?? null, corte: carga?.corte ?? null, recibidoEn: ctx.ahora };
    },
  },
  /** Un corte que esperaba en la cola terminó: se procesa o queda fallido. */
  async alResolver(elemento, recibo, ctx) {
    if (elemento.operacion !== 'listarNovedades') return;
    const t = ctx.t;
    const porId = elemento.entrada?.sincronizacionId ? t.obtener('sincronizaciones', elemento.entrada.sincronizacionId) : null;
    const sinc = porId ?? t.consultar('sincronizaciones', { indice: 'conectorId', valor: 'ventas', filtro: (s) => s.clave === elemento.clave })[0];
    if (!sinc) return;
    const e = { t, ajustes: ctx.ajustes, servicios: ctx.servicios };
    const intentos = (sinc.intentos ?? 1) + 1;
    t.actualizar('sincronizaciones', sinc.id, { intentos, estado: 'en-curso', enEspera: false });
    if (recibo.estado === 'completado') completarLectura(e, t.obtener('sincronizaciones', sinc.id), recibo);
    else fallarLectura(e, t.obtener('sincronizaciones', sinc.id), recibo);
  },
});

/** Ajuste vigente leyendo de la transacción. @param {import('../../contratos/servidor.js').Transaccion} t @param {string} clave */
export const ajusteEn = (t, clave) => leerAjuste(t, clave);
export { HORA as MS_HORA };
