// @ts-check
/**
 * Conciliación de identidad: compradores de las facturas, contactos que escriben, duplicados y
 * listado de cumpleaños. Reglas deterministas, en este orden:
 *
 * 1. Comprador genérico (`ventas.tercerosGenericos`, empieza con CONSUMIDOR FINAL): venta de
 *    mostrador; suma en ventas, no crea cliente ni recibe mensajes.
 * 2. Documento normalizado (sin puntos ni dígito de verificación, sin importar el tipo): con un único
 *    candidato cuyo nombre tiene las mismas palabras (en cualquier orden), vínculo automático; con
 *    nombre distinto o varios candidatos, «Revisión de datos».
 * 3. Teléfono normalizado a +57: los ceros y «N/A» se descartan. Un teléfono compartido sirve para dar
 *    contexto, nunca para vincular ni fusionar.
 * 4. El nombre nunca vincula solo: únicamente ordena candidatos.
 *
 * Dueño: PV-06.
 */
import { normalizarTexto } from './texto.js';

// ── Teléfonos y documentos ─────────────────────────────────────────────────

/**
 * Normaliza un teléfono colombiano a E.164. Móvil = 10 dígitos que empiezan por 3.
 * @param {string|null|undefined} texto
 * @returns {{e164: string|null, valido: boolean, motivo?: 'vacio'|'ceros'|'no-movil'|'formato'}}
 */
export function normalizarTelefono(texto) {
  const crudo = String(texto ?? '').trim();
  if (!crudo || /^(n\/?a|no\s*tiene|sin\s*tel[eé]fono|-+)$/i.test(crudo)) return { e164: null, valido: false, motivo: 'vacio' };
  let d = crudo.replace(/\D/g, '');
  if (!d) return { e164: null, valido: false, motivo: 'vacio' };
  if (/^0+$/.test(d)) return { e164: null, valido: false, motivo: 'ceros' };
  if (d.startsWith('0057')) d = d.slice(4);
  else if (d.length === 12 && d.startsWith('57')) d = d.slice(2);
  if (/^0+$/.test(d)) return { e164: null, valido: false, motivo: 'ceros' };
  if (d.length === 10 && d.startsWith('3')) return { e164: `+57${d}`, valido: true };
  if (d.length === 10 && d.startsWith('60')) return { e164: `+57${d}`, valido: false, motivo: 'no-movil' };
  if (d.length === 7) return { e164: null, valido: false, motivo: 'no-movil' };
  return { e164: null, valido: false, motivo: 'formato' };
}

const PESOS_DV = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];

/**
 * Dígito de verificación de un NIT (módulo 11 de la DIAN).
 * @param {string} numero solo dígitos
 */
export function digitoVerificacion(numero) {
  const d = numero.split('').reverse();
  const suma = d.reduce((s, c, i) => s + Number(c) * (PESOS_DV[i] ?? 0), 0);
  const r = suma % 11;
  return r > 1 ? 11 - r : r;
}

/**
 * Documento sin puntos, espacios, ceros a la izquierda ni dígito de verificación.
 * El dígito se reconoce por el guion o, en un NIT de 10 dígitos sin guion, porque cuadra con el
 * cálculo de la DIAN.
 * @param {string|null|undefined} tipo @param {string|number|null|undefined} numero
 */
export function normalizarDocumento(tipo, numero) {
  let texto = String(numero ?? '').trim();
  const conGuion = texto.match(/^([\d.\s]+)-\s*\d$/);
  if (conGuion) texto = conGuion[1];
  let d = texto.replace(/\D/g, '').replace(/^0+/, '');
  if (!conGuion && String(tipo ?? '').toUpperCase() === 'NIT' && d.length === 10 && digitoVerificacion(d.slice(0, 9)) === Number(d[9])) d = d.slice(0, 9);
  return d;
}

/**
 * Clave única de un contacto: canal + identificador (teléfono en E.164 si lo es).
 * @param {string} canal @param {string} identificador
 */
export function claveContacto(canal, identificador) {
  const id = String(identificador ?? '').trim();
  if (canal === 'whatsapp' || canal === 'telefono') {
    const t = normalizarTelefono(id);
    if (t.e164) return `${canal}:${t.e164}`;
  }
  return `${canal}:${id.toLowerCase()}`;
}

/**
 * Forma canónica de un documento de venta con las equivalencias de serie activas
 * (`ventas.equivalenciasSerie`): `FEV-1234`.
 * @param {string} prefijo @param {string|number} numero @param {{de:string, a:string, activa:boolean}[]} [equivalencias]
 */
export function documentoCanonico(prefijo, numero, equivalencias = []) {
  const p = String(prefijo ?? '').trim().toUpperCase();
  const eq = (equivalencias || []).find((e) => e.activa && String(e.de).toUpperCase() === p);
  const n = String(numero ?? '').replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  return `${eq ? String(eq.a).toUpperCase() : p}-${n}`;
}

/**
 * ¿Es un comprador genérico (venta de mostrador)?
 * @param {string|null|undefined} nombre @param {Record<string, any>} ajustes
 */
export function esCompradorGenerico(nombre, ajustes) {
  const n = normalizarTexto(nombre);
  return !!n && (ajustes['ventas.tercerosGenericos'] || ['CONSUMIDOR FINAL']).some((/** @type {string} */ g) => normalizarTexto(g) === n);
}

// ── Nombres ────────────────────────────────────────────────────────────────

/** @param {any} nombre */
const palabras = (nombre) => normalizarTexto(nombre).replace(/[^a-z0-9ñ ]/g, ' ').split(' ').filter((p) => p.length > 1);

/** Distancia de edición (Levenshtein). @param {string} a @param {string} b */
function distancia(a, b) {
  const fila = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    let previo = fila[0];
    fila[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const tmp = fila[j];
      fila[j] = Math.min(fila[j] + 1, fila[j - 1] + 1, previo + (a[i - 1] === b[j - 1] ? 0 : 1));
      previo = tmp;
    }
  }
  return fila[b.length];
}

/**
 * Similitud de dos nombres de 0 a 1, sin importar el orden de las palabras ni las tildes; tolera una
 * letra distinta en palabras de 4 o más letras. Solo ordena candidatos: nunca vincula sola.
 * @param {string} a @param {string} b
 */
export function similitudNombre(a, b) {
  const pa = palabras(a);
  const pb = palabras(b);
  if (!pa.length || !pb.length) return 0;
  const libres = [...pb];
  let iguales = 0;
  for (const p of pa) {
    let k = libres.indexOf(p);
    if (k < 0) k = libres.findIndex((q) => p.length >= 4 && q.length >= 4 && distancia(p, q) <= 1);
    if (k >= 0) { iguales += 1; libres.splice(k, 1); }
  }
  return Math.round(((2 * iguales) / (pa.length + pb.length)) * 1000) / 1000;
}

/**
 * ¿Los nombres tienen las mismas palabras (en cualquier orden)? Acepta que uno abrevie al otro si
 * el corto tiene al menos dos palabras, todas presentes en el largo.
 * @param {string} a @param {string} b
 */
export function mismasPalabras(a, b) {
  const pa = new Set(palabras(a));
  const pb = new Set(palabras(b));
  if (!pa.size || !pb.size) return false;
  const [corto, largo] = pa.size <= pb.size ? [pa, pb] : [pb, pa];
  if (corto.size < 2 && pa.size !== pb.size) return false;
  return [...corto].every((p) => largo.has(p));
}

/** @param {any} cliente */
const documentoDe = (cliente) => cliente?.documento?.normalizado || (cliente?.documento?.numero ? normalizarDocumento(cliente.documento.tipo, cliente.documento.numero) : '');
/** @param {any} c */
const vigente = (c) => !c.fusionadoEn;

// ── Conciliaciones ─────────────────────────────────────────────────────────

/**
 * @typedef {{clienteId:string, puntaje:number, evidencia:string[]}} Candidato
 */

/**
 * Concilia el comprador de una factura con la base de clientes.
 * @param {{documento?: string|{tipo?:string, numero:string}|null, nombre?: string|null}} comprador
 * @param {any[]} clientes @param {Record<string, any>} ajustes
 * @returns {{modo:'automatica'|'revision'|'mostrador'|'nuevo', clienteId?:string, candidatos:Candidato[], motivo:string}}
 */
export function conciliarComprador({ documento, nombre }, clientes, ajustes) {
  if (esCompradorGenerico(nombre, ajustes)) return { modo: 'mostrador', candidatos: [], motivo: 'Comprador genérico: venta de mostrador.' };
  const doc = typeof documento === 'object' && documento ? normalizarDocumento(documento.tipo, documento.numero) : normalizarDocumento(null, documento);
  const vigentes = (clientes || []).filter(vigente);
  if (doc) {
    const porDoc = vigentes.filter((c) => documentoDe(c) === doc);
    const candidatos = porDoc
      .map((c) => ({ clienteId: c.id, puntaje: Math.min(1, 0.6 + 0.4 * similitudNombre(nombre ?? '', c.nombre)), evidencia: ['Mismo número de documento', ...(mismasPalabras(nombre ?? '', c.nombre) ? ['Mismo nombre'] : [])] }))
      .sort((a, b) => b.puntaje - a.puntaje || a.clienteId.localeCompare(b.clienteId));
    if (porDoc.length === 1 && mismasPalabras(nombre ?? '', porDoc[0].nombre)) {
      return { modo: 'automatica', clienteId: porDoc[0].id, candidatos, motivo: 'Documento con un único cliente y el mismo nombre.' };
    }
    if (porDoc.length === 1) return { modo: 'revision', candidatos, motivo: 'El documento coincide, pero el nombre es distinto.' };
    if (porDoc.length > 1) return { modo: 'revision', candidatos, motivo: `El documento coincide con ${porDoc.length} clientes.` };
  }
  const porNombre = candidatosPorNombre(nombre, vigentes);
  if (porNombre.length) return { modo: 'revision', candidatos: porNombre, motivo: doc ? 'Documento nuevo con un nombre parecido a otro cliente.' : 'Sin documento: el nombre se parece a otro cliente.' };
  return { modo: 'nuevo', candidatos: [], motivo: doc ? 'Documento nuevo.' : 'Sin documento ni coincidencias.' };
}

/** @param {any} nombre @param {any[]} clientes @param {number} [umbral] @returns {Candidato[]} */
function candidatosPorNombre(nombre, clientes, umbral = 0.8) {
  if (!nombre) return [];
  return clientes
    .map((c) => ({ clienteId: c.id, puntaje: similitudNombre(nombre, c.nombre), evidencia: ['Nombre parecido'] }))
    .filter((c) => c.puntaje >= umbral)
    .map((c) => ({ ...c, puntaje: Math.round(c.puntaje * 0.5 * 1000) / 1000 }))
    .sort((a, b) => b.puntaje - a.puntaje || a.clienteId.localeCompare(b.clienteId));
}

/**
 * Concilia un contacto que escribe (canal + identificador, teléfono opcional) con los contactos ya
 * conocidos. Mismo identificador ya vinculado: automático. Mismo teléfono de un único cliente y no
 * compartido: automático. Teléfono compartido o de varios clientes: revisión.
 * @param {{canal:string, identificador:string, telefono?:string|null}} entrada @param {any[]} contactos
 * @returns {{modo:'automatica'|'revision'|'nuevo', clienteId?:string, candidatos:Candidato[], motivo:string}}
 */
export function conciliarContacto({ canal, identificador, telefono }, contactos) {
  const clave = claveContacto(canal, identificador);
  const mismos = (contactos || []).filter((c) => claveContacto(c.canal, c.identificador) === clave && c.clienteId);
  const mismo = mismos.length === 1 && !mismos[0].compartido ? mismos[0] : null;
  // Un identificador marcado como compartido sigue la regla del teléfono compartido: revisión.
  if (mismo) return { modo: 'automatica', clienteId: mismo.clienteId, candidatos: [{ clienteId: mismo.clienteId, puntaje: 1, evidencia: ['Mismo identificador del canal'] }], motivo: 'Contacto ya vinculado.' };
  const tel = normalizarTelefono(telefono ?? (canal === 'whatsapp' ? identificador : null)).e164;
  if (!tel) return { modo: 'nuevo', candidatos: [], motivo: 'Sin teléfono reconocible: se vincula a mano desde la conversación.' };
  const conTel = (contactos || []).filter((c) => c.clienteId && normalizarTelefono(c.telefono ?? (c.canal === 'whatsapp' || c.canal === 'telefono' ? c.identificador : null)).e164 === tel);
  const clientesTel = [...new Set(conTel.map((c) => c.clienteId))].sort();
  const compartido = conTel.some((c) => c.compartido) || clientesTel.length > 1;
  const candidatos = clientesTel.map((id) => ({ clienteId: id, puntaje: compartido ? 0.5 : 0.9, evidencia: [compartido ? 'Teléfono compartido' : 'Mismo teléfono'] }));
  if (!clientesTel.length) return { modo: 'nuevo', candidatos: [], motivo: 'Teléfono nuevo.' };
  if (!compartido) return { modo: 'automatica', clienteId: clientesTel[0], candidatos, motivo: 'Mismo teléfono de un único cliente.' };
  return { modo: 'revision', candidatos, motivo: 'El teléfono es compartido: hay que confirmar quién escribe.' };
}

/**
 * Posibles duplicados de una ficha. Solo se proponen con evidencia fuerte (mismo documento, mismo
 * teléfono no compartido o mismo identificador de canal); el nombre suma puntaje pero nunca basta.
 * @param {any} cliente @param {any[]} clientes @param {any[]} contactos
 * @returns {Candidato[]}
 */
export function candidatosDuplicado(cliente, clientes, contactos) {
  const propios = (contactos || []).filter((c) => c.clienteId === cliente.id);
  const doc = documentoDe(cliente);
  /** @type {Candidato[]} */
  const lista = [];
  for (const otro of clientes || []) {
    if (otro.id === cliente.id || !vigente(otro)) continue;
    const evidencia = [];
    let puntaje = 0;
    if (doc && documentoDe(otro) === doc) { evidencia.push('Mismo número de documento'); puntaje += 0.6; }
    const ajenos = (contactos || []).filter((c) => c.clienteId === otro.id);
    for (const p of propios) {
      for (const a of ajenos) {
        if (p.compartido || a.compartido) continue;
        if (claveContacto(p.canal, p.identificador) === claveContacto(a.canal, a.identificador)) {
          if (!evidencia.includes('Mismo contacto del canal')) { evidencia.push('Mismo contacto del canal'); puntaje += 0.3; }
        } else {
          const tp = normalizarTelefono(p.telefono).e164;
          if (tp && tp === normalizarTelefono(a.telefono).e164 && !evidencia.includes('Mismo teléfono')) { evidencia.push('Mismo teléfono'); puntaje += 0.3; }
        }
      }
    }
    if (!evidencia.length) continue;
    const sim = similitudNombre(cliente.nombre, otro.nombre);
    if (sim >= 0.5) evidencia.push('Nombre parecido');
    puntaje = Math.min(1, Math.round((puntaje + 0.1 * sim) * 1000) / 1000);
    lista.push({ clienteId: otro.id, puntaje, evidencia });
  }
  return lista.sort((a, b) => b.puntaje - a.puntaje || a.clienteId.localeCompare(b.clienteId));
}

/**
 * Concilia una fila del listado de cumpleaños. Con documento, por documento (único candidato).
 * Sin documento, solo automático si exactamente un cliente tiene el mismo nombre (mismas palabras);
 * el resto va a «Revisión de datos». Nunca genera envíos sin cliente confirmado.
 * @param {{nombre:string, dia:number, mes:number, documento?:string|null}} fila @param {any[]} clientes
 * @returns {{modo:'automatica'|'revision', clienteId?:string, candidatos:Candidato[], motivo:string}}
 */
export function conciliarCumpleanos(fila, clientes) {
  const vigentes = (clientes || []).filter(vigente);
  const doc = normalizarDocumento(null, fila.documento);
  if (doc) {
    const porDoc = vigentes.filter((c) => documentoDe(c) === doc);
    if (porDoc.length === 1) return { modo: 'automatica', clienteId: porDoc[0].id, candidatos: [{ clienteId: porDoc[0].id, puntaje: 1, evidencia: ['Mismo número de documento'] }], motivo: 'Documento con un único cliente.' };
  }
  const exactos = vigentes.filter((c) => {
    const a = palabras(fila.nombre);
    const b = palabras(c.nombre);
    return a.length === b.length && mismasPalabras(fila.nombre, c.nombre);
  });
  const candidatos = (exactos.length ? exactos.map((c) => ({ clienteId: c.id, puntaje: 0.9, evidencia: ['Mismo nombre'] })) : candidatosPorNombre(fila.nombre, vigentes))
    .map((c) => {
      const cl = vigentes.find((x) => x.id === c.clienteId);
      const coincide = cl?.cumpleanos && cl.cumpleanos.dia === fila.dia && cl.cumpleanos.mes === fila.mes;
      return coincide ? { ...c, evidencia: [...c.evidencia, 'Misma fecha de cumpleaños'] } : c;
    })
    .sort((a, b) => b.puntaje - a.puntaje || a.clienteId.localeCompare(b.clienteId));
  if (exactos.length === 1) return { modo: 'automatica', clienteId: exactos[0].id, candidatos, motivo: 'Un único cliente con el mismo nombre.' };
  return { modo: 'revision', candidatos, motivo: exactos.length > 1 ? `${exactos.length} clientes con el mismo nombre.` : candidatos.length ? 'Nombre parecido, sin coincidencia exacta.' : 'Ningún cliente con ese nombre.' };
}
