// @ts-check
/**
 * Recurso `busqueda` (PV-05): paleta de comandos. Clientes por nombre, teléfono o cédula;
 * conversaciones, visitas y acciones, todo filtrado por lo que la sesión puede ver.
 */
import { definirRecurso } from './base.js';
import { coincideBusqueda, normalizarTexto } from '../../nucleo/texto.js';
import { formatoTelefono, formatoFecha, formatoHora } from '../../nucleo/formato.js';

/** Acciones navegables: título, palabras clave, destino y permiso. */
export const ACCIONES = [
  { id: 'acc-agendar', titulo: 'Agendar mantenimiento', claves: 'visita cita reservar servicio agenda', enlace: '/servicios/agenda', permiso: 'servicios.agendar' },
  { id: 'acc-solicitudes', titulo: 'Ver solicitudes de servicio', claves: 'tablero pendientes mantenimiento', enlace: '/servicios/solicitudes', permiso: 'servicios.ver' },
  { id: 'acc-oferta', titulo: 'Nueva oferta', claves: 'campana promocion segmento enviar', enlace: '/ofertas/nueva', permiso: 'ofertas.crear' },
  { id: 'acc-canje', titulo: 'Canjear un bono', claves: 'cupon descuento cumpleanos mostrador', enlace: '/ofertas/canje', permiso: 'bonos.canjear' },
  { id: 'acc-revisar', titulo: 'Revisar datos de clientes', claves: 'coincidencias duplicados fusionar revision', enlace: '/clientes/revisar', permiso: 'revision.ver' },
  { id: 'acc-bandeja', titulo: 'Abrir la bandeja de conversaciones', claves: 'whatsapp mensajes pendientes sin responder', enlace: '/conversaciones', permiso: 'conversaciones.ver' },
  { id: 'acc-plantillas', titulo: 'Plantillas de WhatsApp', claves: 'mensajes aprobadas meta', enlace: '/ajustes/plantillas', permiso: 'plantillas.ver' },
  { id: 'acc-seguimientos', titulo: 'Ver seguimientos automáticos', claves: 'acompanamiento recordatorio cumpleanos reactivacion', enlace: '/seguimientos', permiso: 'seguimientos.ver' },
  { id: 'acc-resumen', titulo: 'Resumen del negocio', claves: 'ventas recompra indicadores resultados', enlace: '/resultados', permiso: 'resultados.resumen' },
  { id: 'acc-conexiones', titulo: 'Estado de las conexiones', claves: 'whatsapp ventas sincronizar integracion', enlace: '/conexiones', permiso: 'conexiones.ver' },
  { id: 'acc-mi-dia', titulo: 'Mi día', claves: 'visitas tecnico ruta', enlace: '/tecnico', permiso: 'tecnico.usar' },
];

const MAX_REVISAR = 4000;

/** Texto buscable de un cliente: nombre, documento (con y sin puntos), teléfonos y correo. */
function textoCliente(cliente, contactos) {
  const doc = cliente.documento ? [cliente.documento.numero, cliente.documento.normalizado] : [];
  const tels = contactos.flatMap((c) => [c.telefono, c.identificador, c.nombreVisible]).filter(Boolean);
  return [cliente.nombre, ...doc, ...tels, cliente.correo, cliente.barrio].filter(Boolean).join(' ');
}

export default definirRecurso('busqueda', {
  consultas: {
    async buscar({ texto = '', limite = 8 } = {}, ctx) {
      const q = String(texto ?? '').slice(0, 80);
      const n = Math.max(1, Math.min(Number(limite) || 8, 20));
      const grupos = [];

      // El técnico trabaja en su marco móvil: solo sus acciones; los demás roles, las del marco interno.
      const tecnico = ctx.sesion?.rol === 'tecnico';
      const acciones = ACCIONES
        .filter((a) => tecnico === a.enlace.startsWith('/tecnico'))
        .filter((a) => ctx.puede(a.permiso) && coincideBusqueda(`${a.titulo} ${a.claves}`, q))
        .slice(0, n)
        .map((a) => ({ id: a.id, titulo: a.titulo, subtitulo: '', enlace: a.enlace }));

      if (normalizarTexto(q).length >= 2 && ctx.puede('clientes.ver')) {
        const contactosPorCliente = new Map();
        for (const c of ctx.almacen.consultar('contactos', { filtro: (c) => !!c.clienteId, limite: MAX_REVISAR * 3 })) {
          if (!contactosPorCliente.has(c.clienteId)) contactosPorCliente.set(c.clienteId, []);
          contactosPorCliente.get(c.clienteId).push(c);
        }
        const clientes = ctx.almacen.consultar('clientes', {
          filtro: (c) => !c.fusionadoEn && ctx.puede('clientes.ver', c) && coincideBusqueda(textoCliente(c, contactosPorCliente.get(c.id) || []), q),
          orden: 'nombre',
          limite: n,
        });
        if (clientes.length) {
          grupos.push({
            tipo: 'clientes',
            elementos: clientes.map((c) => {
              const tel = (contactosPorCliente.get(c.id) || []).find((x) => x.principal && x.telefono)?.telefono
                ?? (contactosPorCliente.get(c.id) || []).find((x) => x.telefono)?.telefono;
              return {
                id: c.id,
                titulo: c.nombre,
                subtitulo: [tel ? formatoTelefono(tel) : null, c.barrio].filter(Boolean).join(', '),
                enlace: `/clientes/${c.id}`,
              };
            }),
          });
        }

        const ids = new Set(ctx.almacen.consultar('clientes', {
          filtro: (c) => !c.fusionadoEn && coincideBusqueda(textoCliente(c, contactosPorCliente.get(c.id) || []), q),
          limite: 50,
        }).map((c) => c.id));

        if (ctx.puede('conversaciones.ver')) {
          const conversaciones = ctx.almacen.consultar('conversaciones', {
            filtro: (v) => (v.clienteId && ids.has(v.clienteId)) || coincideBusqueda(v.resumen ?? '', q),
            orden: '-ultimoMensajeEn',
            limite: n,
          });
          if (conversaciones.length) {
            grupos.push({
              tipo: 'conversaciones',
              elementos: conversaciones.map((v) => {
                const cliente = v.clienteId ? ctx.almacen.obtener('clientes', v.clienteId) : null;
                const contacto = ctx.almacen.obtener('contactos', v.contactoId);
                return {
                  id: v.id,
                  titulo: cliente?.nombre ?? contacto?.nombreVisible ?? 'Contacto sin identificar',
                  subtitulo: v.resumen || `Último mensaje: ${formatoFecha(v.ultimoMensajeEn, 'dia')}, ${formatoHora(v.ultimoMensajeEn)}`,
                  enlace: `/conversaciones/${v.id}`,
                };
              }),
            });
          }
        }

        if (ctx.puede('servicios.ver') || ctx.puede('tecnico.usar')) {
          const ahora = ctx.reloj.ahora();
          const visitas = ctx.almacen.consultar('citas', {
            filtro: (c) => ids.has(c.clienteId) && c.estado !== 'cancelada' && (ctx.puede('servicios.ver', c) || ctx.puede('tecnico.usar', c)),
            orden: (a, b) => {
              // Próximas primero (la más cercana), luego las pasadas (la más reciente).
              const fa = a.inicio >= ahora; const fb = b.inicio >= ahora;
              if (fa !== fb) return fa ? -1 : 1;
              return fa ? (a.inicio < b.inicio ? -1 : 1) : (a.inicio > b.inicio ? -1 : 1);
            },
            limite: n,
          });
          if (visitas.length) {
            grupos.push({
              tipo: 'visitas',
              elementos: visitas.map((c) => {
                const cliente = ctx.almacen.obtener('clientes', c.clienteId);
                return {
                  id: c.id,
                  titulo: `Visita a ${cliente?.nombre ?? 'cliente'}`,
                  subtitulo: `${formatoFecha(c.inicio, 'dia')}, ${formatoHora(c.inicio)}`,
                  enlace: tecnico ? `/tecnico/visita/${c.id}` : `/servicios/agenda?cita=${c.id}`,
                };
              }),
            });
          }
        }
      }

      if (acciones.length) grupos.push({ tipo: 'acciones', elementos: acciones });
      return { grupos };
    },
  },
  comandos: {},
});
