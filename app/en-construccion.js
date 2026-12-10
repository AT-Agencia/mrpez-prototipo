// @ts-check
/**
 * Vista «En construcción». Dueño: coordinador (PV-00). La usan las rutas cuyo módulo aún no se ha
 * integrado; desaparece ruta a ruta al integrar cada módulo (ver `app/rutas.js`).
 */
import { html } from './html.js';
import { Tarjeta, Vacio } from '../ui/index.js';

/** @param {{ruta: import('../contratos/vistas.js').DefRuta}} props */
export default function EnConstruccion({ ruta }) {
  return html`<section class="prov-construccion" aria-labelledby="prov-titulo">
    <h1 id="prov-titulo">${ruta.titulo}</h1>
    <${Tarjeta}>
      <${Vacio} ilustracion="pecera" titulo="Esta sección se está construyendo"
        texto="Estará disponible en una próxima entrega del prototipo." />
    </${Tarjeta}>
  </section>`;
}
