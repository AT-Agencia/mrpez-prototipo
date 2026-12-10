// @ts-check
/**
 * Contrato de vista y de registro de rutas. ÚNICO ESCRITOR: coordinador (PV-00).
 *
 * VISTA — un archivo por vista en la ruta `destino` que le asigna `app/rutas.js`:
 *
 *   import { html } from '../../app/html.js';
 *   export default function ListaClientes({ params, consulta, ruta }) { … return html`…`; }
 *   export const meta = { titulo: (params) => 'Clientes' };   // opcional: título dinámico de pestaña
 *
 * - `params`: parámetros de la ruta (`{id: 'CLI-0042'}`); `consulta`: query del hash (`?segmento=dormidos`);
 *   `ruta`: la definición registrada (titulo, seccion, pestana…).
 * - La vista solo lee consultas de la API (`usarConsulta`) y llama comandos (`api.<recurso>.<comando>`).
 *   Nunca importa `servidor/almacen.js` ni otra cosa de `servidor/` salvo lo que exporta `app/api.js`.
 * - El estado efímero (filtros, pestaña local) vive en el componente o en la consulta del hash.
 * - El marco (barra lateral, superior, navegación inferior) lo pone `app/shell.js`; la vista pinta
 *   solo su contenido, empezando por un `<h1>` con el título de la página.
 * - Los estilos propios se cargan con `usarEstilos(import.meta.url, './clientes.css')` (`app/estilos.js`).
 *
 * MARCO — `app/shell.js` (PV-05) exporta por defecto `Shell({ ruta, params, consulta, children })`
 * y decide el marco según `ruta.marco`. Lo monta `app/aplicacion.js` (coordinador).
 *
 * RUTAS — solo el coordinador edita `app/rutas.js`. Mientras un módulo no esté integrado, su ruta
 * carga la vista «En construcción» (`app/en-construccion.js`). Al integrarlo, el coordinador cambia
 * `cargar` por `() => import('../<destino>')`. Un paquete que necesite una ruta nueva la pide por escrito.
 *
 * TELÉFONO SIMULADO — `modulos/telefono/telefono.js` (PV-11) exporta por defecto
 * `Telefono({ alCerrar })`. No tiene ruta: el panel de demostración (`app/demo/panel.js`) lo carga al
 * abrirlo y lo monta flotando junto a la app; `alCerrar()` lo oculta.
 *
 * PANEL DE CLIENTE — `modulos/clientes/panel-cliente.js` (PV-10) exporta `PanelCliente({ clienteId,
 * abierto, alCerrar })` (también por defecto): panel lateral con el resumen de la hoja de vida (contacto,
 * etapa, próxima acción, acuarios, últimas compras y enlace a la ficha). Es la forma de abrir un cliente
 * desde otra sección sin salir de ella: `abierto` lo muestra, `alCerrar()` lo cierra (Esc o la X). Lee
 * `clientes.obtener`, así que respeta el alcance del rol (el técnico solo ve sus clientes).
 */

/** @typedef {'interno'|'tecnico'|'publico'|'acceso'} Marco */
export const MARCOS = /** @type {const} */ (['interno', 'tecnico', 'publico', 'acceso']);

/**
 * @typedef {Object} DefRuta
 * @property {string} patron         `/clientes/:id/compras` (sin `#`).
 * @property {string} titulo         Título de página (y de la pestaña del navegador).
 * @property {Marco} marco
 * @property {string|null} seccion   Id de la sección de navegación que se marca activa.
 * @property {string|null} permiso   Acción de `contratos/permisos.js`; null = pública.
 * @property {string} [destino]      Archivo de la vista definitiva (relativo a `prototipo-v2/`).
 * @property {string} [dueno]        Paquete que construye la vista.
 * @property {string} [pestana]      Pestaña activa cuando un mismo archivo sirve varias rutas.
 * @property {string} [redirigir]    Si existe, la ruta redirige aquí y no carga vista.
 * @property {() => Promise<{default: Function, meta?: any}>} [cargar]
 * @property {Record<string,string>} [ejemplo]  Parámetros de ejemplo para la prueba de humo.
 */

/**
 * @typedef {Object} DefSeccion
 * @property {string} id
 * @property {string} titulo
 * @property {string} ruta          Destino al pulsar.
 * @property {string} icono         Nombre de icono (Lucide).
 * @property {'principal'|'inferior'} grupo
 * @property {string} permiso
 * @property {boolean} [movil]      Aparece en la navegación inferior móvil (máximo 4; la 5.ª es «Más»).
 */

/**
 * Comprueba la tabla de rutas: patrones únicos, marco válido, ejemplos para cada parámetro.
 * @param {DefRuta[]} rutas
 * @returns {string[]} errores
 */
export function validarRutas(rutas) {
  const errores = [];
  const vistos = new Set();
  for (const r of rutas) {
    if (!r.patron?.startsWith('/')) errores.push(`Patrón inválido: ${r.patron}`);
    if (vistos.has(r.patron)) errores.push(`Patrón repetido: ${r.patron}`);
    vistos.add(r.patron);
    if (!MARCOS.includes(r.marco)) errores.push(`Marco inválido en ${r.patron}`);
    if (!r.titulo) errores.push(`Falta título en ${r.patron}`);
    if (!r.redirigir && typeof r.cargar !== 'function') errores.push(`Falta cargar en ${r.patron}`);
    for (const p of (r.patron.match(/:(\w+)/g) || []).map((s) => s.slice(1))) {
      if (!r.ejemplo?.[p]) errores.push(`Falta ejemplo del parámetro ${p} en ${r.patron}`);
    }
  }
  return errores;
}
