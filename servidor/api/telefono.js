// @ts-check
/**
 * Recurso `telefono` (PV-11): el teléfono simulado del cliente. Es un cliente más del conector ATIA:
 * lo que escribe entra como webhook `mensaje_entrante` y los botones como `respuesta_boton`, igual que
 * llegaría de WhatsApp. Solo ve lo que ya le fue entregado (nunca notas internas ni mensajes en cola).
 */
import { definirRecurso } from './base.js';
import { crearToken } from '../../nucleo/ids.js';
import { crearAzar } from '../../nucleo/azar.js';

/** Estados que el teléfono del cliente ya tiene. */
const VISIBLES = new Set(['entregado', 'leido']);
const MAX_CONTACTOS = 40;

export default definirRecurso('telefono', {
  consultas: {
    async contactos(_entrada, ctx) {
      const a = ctx.almacen;
      /** @type {Map<string, string>} */
      const ultimo = new Map();
      for (const c of a.consultar('conversaciones', { filtro: (/** @type {any} */ x) => x.canal === 'whatsapp' })) {
        if (!ultimo.has(c.contactoId) || ultimo.get(c.contactoId) < c.ultimoMensajeEn) ultimo.set(c.contactoId, c.ultimoMensajeEn);
      }
      const lista = [];
      for (const [contactoId, en] of ultimo) {
        const contacto = a.obtener('contactos', contactoId);
        if (!contacto || contacto.sinWhatsapp || !contacto.clienteId) continue;
        const cliente = a.obtener('clientes', contacto.clienteId);
        if (!cliente || cliente.fusionadoEn) continue;
        lista.push({ contactoId, nombre: cliente.nombre, canal: contacto.canal, telefono: contacto.telefono ?? null, identificador: contacto.identificador, ultimoMensajeEn: en });
      }
      lista.sort((x, y) => (x.ultimoMensajeEn < y.ultimoMensajeEn ? 1 : -1));
      return lista.slice(0, MAX_CONTACTOS);
    },
    async hilo({ contactoId } = {}, ctx) {
      const contacto = ctx.almacen.obtener('contactos', contactoId);
      if (!contacto) throw ctx.error('NO_ENCONTRADO', 'El contacto no existe.');
      const convs = ctx.almacen.consultar('conversaciones', { indice: 'contactoId', valor: contactoId }).map((/** @type {any} */ c) => c.id);
      const mensajes = convs.flatMap((/** @type {string} */ id) => ctx.almacen.consultar('mensajes', { indice: 'conversacionId', valor: id }))
        .filter((/** @type {any} */ m) => m.direccion === 'entrante' || (m.direccion === 'saliente' && VISIBLES.has(m.estado)))
        .map((/** @type {any} */ m) => ({ ...m, vistoEn: m.direccion === 'saliente' ? m.enviadoEn ?? m.creadoEn : m.creadoEn }))
        .sort((/** @type {any} */ x, /** @type {any} */ y) => (x.vistoEn < y.vistoEn ? -1 : x.vistoEn > y.vistoEn ? 1 : x.creadoEn < y.creadoEn ? -1 : x.creadoEn > y.creadoEn ? 1 : 0));
      return mensajes.slice(-80);
    },
  },
  comandos: {
    async escribir({ contactoId, texto } = {}, ctx) {
      const limpio = typeof texto === 'string' ? texto.trim() : '';
      if (!limpio) throw ctx.error('VALIDACION', 'Escribe un mensaje.');
      const contacto = ctx.almacen.obtener('contactos', contactoId);
      if (!contacto) throw ctx.error('NO_ENCONTRADO', 'El contacto no existe.');
      return ctx.tx(async (/** @type {any} */ t) => {
        const referencia = `wamid.${crearToken(crearAzar(`telefono|${contactoId}|${t.ahora}|${limpio}`), 16)}`;
        const r = await ctx.conectores.recibir('atia', 'mensaje_entrante', {
          canal: contacto.canal, identificador: contacto.identificador, nombreVisible: contacto.nombreVisible ?? undefined,
          telefono: contacto.telefono ?? undefined, texto: limpio, referencia,
        }, { t });
        return { mensajeId: r.mensaje.id, conversacionId: r.conversacion.id };
      });
    },
    async pulsarBoton({ mensajeId, boton } = {}, ctx) {
      const m = ctx.almacen.obtener('mensajes', mensajeId);
      if (!m || !m.referenciaExterna) throw ctx.error('NO_ENCONTRADO', 'El mensaje no existe.');
      const b = (m.botones || []).find((/** @type {any} */ x) => x.texto === (typeof boton === 'string' ? boton : boton?.texto));
      if (!b) throw ctx.error('VALIDACION', 'Ese botón no está en el mensaje.');
      if (b.tipo === 'enlace') throw ctx.error('VALIDACION', 'Ese botón abre un enlace.');
      return ctx.tx(async (/** @type {any} */ t) => {
        await ctx.conectores.recibir('atia', 'respuesta_boton', { referencia: m.referenciaExterna, boton: b.texto, valor: b.valor ?? null }, { t });
        return {};
      });
    },
  },
});
