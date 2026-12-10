// @ts-check
/**
 * Recurso `zonas` (PV-20): cobertura a domicilio por barrios de Santa Marta.
 *
 * Cada zona agrupa barrios con un estado: `cubierta` (se atiende), `revisar` (el equipo confirma antes
 * de agendar) o `fuera` (fuera de cobertura). Un barrio pertenece a una sola zona: al añadirlo a una se
 * quita de la que lo tuviera. El cambio rige para las reservas que se hagan desde ahora; las citas ya
 * agendadas no se tocan.
 */
import { definirRecurso } from './base.js';
import { normalizarTexto } from '../../nucleo/texto.js';
import { registrarCambio, iguales } from './auditoria.js';

const ESTADOS = ['cubierta', 'revisar', 'fuera'];
const ORDEN = { cubierta: 0, revisar: 1, fuera: 2 };

/** @param {any} a @param {any} b */
const porEstadoYNombre = (a, b) => (ORDEN[a.estado] - ORDEN[b.estado]) || String(a.nombre).localeCompare(String(b.nombre), 'es');

/** Limpia una lista de barrios: sin vacíos ni repetidos, con mayúscula inicial. @param {any} barrios */
function limpiarBarrios(barrios) {
  const vistos = new Set();
  const salida = [];
  for (const b of Array.isArray(barrios) ? barrios : []) {
    const texto = String(b ?? '').trim().replace(/\s+/g, ' ');
    const clave = normalizarTexto(texto);
    if (!texto || vistos.has(clave)) continue;
    vistos.add(clave);
    salida.push(texto.charAt(0).toUpperCase() + texto.slice(1));
  }
  return salida;
}

export default definirRecurso('zonas', {
  consultas: {
    async listar(_entrada, ctx) {
      return ctx.almacen.consultar('zonas', { orden: porEstadoYNombre });
    },
  },
  comandos: {
    async guardar({ zona, version } = {}, ctx) {
      if (!zona || typeof zona !== 'object') throw ctx.error('VALIDACION', 'Faltan los datos de la zona.');
      return ctx.tx((t) => {
        /** @type {Record<string, any>} */
        const p = {};
        if (zona.nombre !== undefined) {
          p.nombre = String(zona.nombre).trim().replace(/\s+/g, ' ');
          if (p.nombre.length < 3) throw ctx.error('VALIDACION', 'Dale a la zona un nombre de al menos 3 letras.');
          const repetida = t.consultar('zonas', { filtro: (z) => z.id !== zona.id && normalizarTexto(z.nombre) === normalizarTexto(p.nombre) });
          if (repetida.length) throw ctx.error('VALIDACION', `Ya existe la zona «${repetida[0].nombre}».`);
        }
        if (zona.estado !== undefined && !ESTADOS.includes(zona.estado)) throw ctx.error('VALIDACION', 'Elige si la zona se atiende, se revisa o está fuera de cobertura.');
        if (zona.estado !== undefined) p.estado = zona.estado;
        if (zona.barrios !== undefined) p.barrios = limpiarBarrios(zona.barrios);

        const actual = zona.id ? t.obtener('zonas', zona.id) : null;
        if (zona.id && !actual) throw ctx.error('NO_ENCONTRADO', 'Esa zona ya no existe.');
        if (!actual && !p.nombre) throw ctx.error('VALIDACION', 'Dale un nombre a la zona.');

        // Un barrio vive en una sola zona: se retira de las demás.
        if (p.barrios?.length) {
          const claves = new Set(p.barrios.map(normalizarTexto));
          for (const otra of t.consultar('zonas', { filtro: (z) => z.id !== zona.id })) {
            const quedan = otra.barrios.filter((b) => !claves.has(normalizarTexto(b)));
            if (quedan.length !== otra.barrios.length) {
              t.actualizar('zonas', otra.id, { barrios: quedan });
              t.emitir('zona.guardada', { zonaId: otra.id });
              registrarCambio(t, ctx, { accion: 'zona.editar', entidad: 'zonas', entidadId: otra.id, antes: { barrios: otra.barrios }, despues: { barrios: quedan }, motivo: `Barrio pasado a «${p.nombre ?? actual?.nombre}»`, nombre: otra.nombre });
            }
          }
        }

        if (!actual) {
          const nueva = t.insertar('zonas', { barrios: [], estado: 'revisar', ...p });
          t.emitir('zona.guardada', { zonaId: nueva.id });
          registrarCambio(t, ctx, { accion: 'zona.crear', entidad: 'zonas', entidadId: nueva.id, antes: null, despues: { nombre: nueva.nombre, estado: nueva.estado, barrios: nueva.barrios }, nombre: nueva.nombre });
          return nueva;
        }
        const cambios = Object.fromEntries(Object.entries(p).filter(([k, v]) => !iguales(actual[k], v)));
        if (!Object.keys(cambios).length) return actual;
        const nueva = t.actualizar('zonas', actual.id, cambios, version ?? actual.version);
        t.emitir('zona.guardada', { zonaId: actual.id });
        registrarCambio(t, ctx, {
          accion: 'zona.editar', entidad: 'zonas', entidadId: actual.id,
          antes: Object.fromEntries(Object.keys(cambios).map((k) => [k, actual[k]])),
          despues: Object.fromEntries(Object.keys(cambios).map((k) => [k, nueva[k]])),
          nombre: nueva.nombre,
        });
        return nueva;
      });
    },
  },
});
