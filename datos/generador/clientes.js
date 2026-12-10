// @ts-check
/**
 * Fichas de clientes y sus contactos: nombres combinados de listas propias, documentos con prefijo
 * improbable, móviles `+57 3XX 555 XXXX`, barrios reales de Santa Marta con direcciones inventadas
 * y autorizaciones con fecha y origen. Dueño: PV-03.
 */
import { NOMBRES_MUJER, NOMBRES_HOMBRE, APELLIDOS, EMPRESAS, PREFIJOS_MOVIL, PIEZAS_USUARIO } from '../catalogos/personas.js';
import { PATRONES_DIRECCION } from '../catalogos/lugares.js';
import { normalizarDocumento, digitoVerificacion } from '../../nucleo/conciliacion.js';
import { nombreDePila } from '../../nucleo/texto.js';
import { iso, diaDe } from './util.js';

/** @param {import('./contexto.js').Contexto} M */
export function crearClientes(M) {
  const az = M.az.clientes;
  const usadosTel = new Set();
  const usadosDoc = new Set();
  let empresa = 0;
  let bsuid = 120;

  function telefono() {
    for (;;) {
      const e164 = `+57${az.elegir(PREFIJOS_MOVIL)}555${String(az.entero(0, 9999)).padStart(4, '0')}`;
      if (!usadosTel.has(e164)) { usadosTel.add(e164); return e164; }
    }
  }

  /** @param {'CC'|'NIT'|'CE'} tipo */
  function documento(tipo) {
    for (;;) {
      let numero;
      if (tipo === 'NIT') {
        const base = `990${az.entero(100000, 999999)}`;
        numero = `${base}-${digitoVerificacion(base)}`;
      } else if (tipo === 'CE') numero = `9${az.entero(10000, 99999)}`;
      else numero = `98${az.entero(1000000, 9999999)}`;
      const normalizado = normalizarDocumento(tipo, numero);
      if (!usadosDoc.has(normalizado)) { usadosDoc.add(normalizado); return { tipo, numero, normalizado }; }
    }
  }

  function nombrePersona() {
    const mujer = az.bernoulli(0.55);
    const nombre = az.elegir(mujer ? NOMBRES_MUJER : NOMBRES_HOMBRE);
    const a1 = az.elegir(APELLIDOS);
    let a2 = az.elegir(APELLIDOS);
    while (a2 === a1) a2 = az.elegir(APELLIDOS);
    return az.bernoulli(0.12) ? `${nombre} ${a1}` : `${nombre} ${a1} ${a2}`;
  }

  /** @param {number} [pesoFuera] */
  function ubicacion(pesoFuera = 1) {
    const zona = az.elegirPonderado(M.zonas, M.zonas.map((z) => (z.estado === 'cubierta' ? z._peso : z._peso * pesoFuera)));
    const barrio = az.elegir(zona.barrios);
    const patron = az.elegir(PATRONES_DIRECCION);
    const direccion = patron.replaceAll('{c}', String(az.entero(1, 48))).replaceAll('{n}', String(az.entero(1, 40))).replaceAll('{m}', String(az.entero(2, 99))).replaceAll('{p}', String(az.entero(1, 12) * 100 + az.entero(1, 4)));
    return { direccion, barrio, zonaId: zona.id, direccionVerificada: zona.estado === 'cubierta' && az.bernoulli(0.8) };
  }

  /** @param {any} e @param {string} usuario */
  function cumple() {
    if (!az.bernoulli(0.62)) return null;
    const mes = az.entero(1, 12);
    const max = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mes - 1];
    let dia = az.entero(1, max);
    if (mes === 2 && dia === 29 && !az.bernoulli(0.3)) dia = 28;
    return { dia, mes };
  }

  const sinRegistro = () => ({ estado: /** @type {const} */ ('sin-registro') });

  /**
   * Crea un cliente con su runtime.
   * @param {{en:number, origen:'ventas'|'mostrador'|'conversacion'|'historico'|'manual', perfil:string, empresa?:boolean,
   *   clienteDesde?:string, conTelefono?:boolean, conDireccion?:boolean, canalInicial?:string}} o
   */
  function nuevo(o) {
    const esEmpresa = o.empresa ?? false;
    const nombre = esEmpresa ? EMPRESAS[empresa++ % EMPRESAS.length] : nombrePersona();
    const conDoc = esEmpresa || o.origen === 'historico' || o.origen === 'ventas' || o.origen === 'mostrador' || az.bernoulli(0.25);
    const conDir = o.conDireccion ?? (esEmpresa || az.bernoulli(o.origen === 'historico' ? 0.45 : 0.4));
    const ubi = conDir ? ubicacion() : null;
    const e = M.F.nueva('clientes', {
      nombre, tipo: esEmpresa ? 'empresa' : 'persona',
      documento: conDoc ? documento(esEmpresa ? 'NIT' : az.bernoulli(0.03) ? 'CE' : 'CC') : null,
      cumpleanos: esEmpresa ? null : cumple(),
      direccion: ubi?.direccion ?? null, barrio: ubi?.barrio ?? null, zonaId: ubi?.zonaId ?? null, direccionVerificada: ubi?.direccionVerificada ?? false,
      consentimientos: { servicio: sinRegistro(), promociones: sinRegistro() },
      baja: null, origen: o.origen, etiquetas: esEmpresa ? ['empresa'] : [], responsableId: null,
      clienteDesde: o.clienteDesde ?? diaDe(o.en), etapa: 'prospecto', segmento: null, fusionadoEn: null,
    }, o.en);
    const R = {
      e, perfil: o.perfil, contacto: /** @type {any} */ (null), contactos: /** @type {any[]} */ ([]), compras: /** @type {any[]} */ ([]),
      /** @type {Record<string, string>} */ ultCat: {}, acuarios: /** @type {any[]} */ ([]), bonos: /** @type {any[]} */ ([]), ins: /** @type {any[]} */ ([]),
      beneficios: /** @type {any[]} */ ([]), /** @type {Record<string, string>} */ favorito: {}, tok: 0, proxCompra: /** @type {number|null} */ (null),
      /** @type {Map<string, number>} */ autoDia: new Map(), /** @type {Map<string, number>} */ pubMes: new Map(),
      plan: null, primeraCompra: /** @type {number|null} */ (null), ausencias: 0, pila: esEmpresa ? nombre : nombreDePila(nombre) || nombre,
    };
    M.cli.set(e.id, R);
    M.clientesOrden.push(R);
    if (o.conTelefono !== false) {
      const tel = telefono();
      R.contacto = contacto(R, { canal: 'whatsapp', identificador: tel, telefono: tel, principal: true, en: o.en });
      if (az.bernoulli(0.015)) R.contacto._sinWa = true;
    }
    if (az.bernoulli(0.08)) contacto(R, { canal: 'instagram', identificador: `@${az.elegir(PIEZAS_USUARIO)}.${R.pila.toLowerCase().normalize('NFD').replace(/[^a-z]/g, '')}${az.entero(1, 99)}`, telefono: null, principal: !R.contacto, en: o.en });
    if (az.bernoulli(0.05)) contacto(R, { canal: 'messenger', identificador: `fb.${az.entero(100000000, 999999999)}`, telefono: null, principal: !R.contacto && !R.contactos.length, en: o.en });
    return R;
  }

  /**
   * @param {any} R @param {{canal:string, identificador:string, telefono:string|null, principal:boolean, en:number, sinWhatsapp?:boolean, compartido?:boolean, nombreVisible?:string}} c
   */
  function contacto(R, c) {
    const e = M.F.nueva('contactos', {
      clienteId: R ? R.e.id : null, canal: c.canal, identificador: c.identificador, telefono: c.telefono,
      nombreVisible: c.nombreVisible ?? (R ? R.pila : 'Sin nombre'), principal: c.principal, compartido: c.compartido ?? false,
      sinWhatsapp: c.sinWhatsapp ?? false, verificado: c.canal === 'whatsapp' && !!c.telefono && !c.sinWhatsapp,
    }, c.en);
    if (R) R.contactos.push(e);
    return e;
  }

  /** Contacto sin cliente (alguien que escribe y no se reconoce). @param {string} canal @param {number} en */
  function contactoDesconocido(canal, en) {
    if (canal === 'whatsapp') {
      if (az.bernoulli(0.35)) return contacto(null, { canal, identificador: `CO.bsuid.${String(bsuid++).padStart(6, '0')}`, telefono: null, principal: true, en, nombreVisible: az.elegir(NOMBRES_MUJER.concat(NOMBRES_HOMBRE)) });
      const tel = telefono();
      return contacto(null, { canal, identificador: tel, telefono: tel, principal: true, en, nombreVisible: az.elegir(NOMBRES_MUJER.concat(NOMBRES_HOMBRE)) });
    }
    return contacto(null, { canal, identificador: canal === 'instagram' ? `@${az.elegir(PIEZAS_USUARIO)}_${az.entero(10, 999)}` : `fb.${az.entero(100000000, 999999999)}`, telefono: null, principal: true, en, nombreVisible: az.elegir(NOMBRES_MUJER.concat(NOMBRES_HOMBRE)) });
  }

  /**
   * Registra una autorización (mostrador, WhatsApp…).
   * @param {any} R @param {'servicio'|'promociones'} proposito @param {'otorgado'|'revocado'} estado @param {number} en @param {string} origen @param {string} evidencia
   */
  function consentir(R, proposito, estado, en, origen, evidencia) {
    R.e.consentimientos[proposito] = { estado, fecha: iso(en), origen, evidencia };
    M.F.tocar(R.e, en);
  }

  /** Dirección para un cliente que la necesita (visita a domicilio). @param {any} R @param {number} en */
  function asegurarDireccion(R, en) {
    if (R.e.direccion) return;
    const u = ubicacion(0.2);
    Object.assign(R.e, u);
    M.F.tocar(R.e, en);
  }

  return { nuevo, contacto, contactoDesconocido, consentir, asegurarDireccion, telefono, documento, ubicacion };
}
