// @ts-check
/**
 * Arranque. Dueño: coordinador (PV-00). Lo carga `index.html`.
 *
 * Orden: modo → (servidor simulado, cuando PV-02 se integre) → enrutador → montaje → listo.
 * Integración prevista (la hace el coordinador, no los paquetes):
 *   import { iniciarServidor } from '../servidor/index.js';
 *   const servidor = await iniciarServidor({ modo: modo.prueba ? 'prueba' : 'normal', semilla: modo.semilla });
 *   exponerEnPrueba({ reloj: servidor.reloj, api: servidor.api, reiniciar: servidor.reiniciar });
 */
import { render } from 'preact';
import { html } from './html.js';
import { modo, prepararModo, exponerEnPrueba } from './modo.js';
import { RUTAS, NO_ENCONTRADA, rutasDeEjemplo } from './rutas.js';
import { iniciarEnrutador, navegar, ubicacion } from './enrutador.js';
import { Aplicacion } from './aplicacion.js';
import { iniciarServidor } from '../servidor/index.js';
import { conectarServidor } from './api.js';
import { generarMundo } from '../datos/generador/index.js';

prepararModo();

const servidor = await iniciarServidor({ modo: modo.prueba ? 'prueba' : 'normal', semilla: modo.semilla, generarMundo });
conectarServidor(servidor);

let yaListo = false;
let marcarListo = () => {};
const listo = new Promise((resolver) => { marcarListo = () => { yaListo = true; resolver(true); }; });
// Navegaciones pedidas desde las pruebas que aún no terminan de pintarse. Las pruebas sondean estas
// banderas síncronas en lugar de esperar una promesa de la página a través del protocolo: Chromium
// descartaba a veces esa espera («Promise was collected») en las aperturas en frío más pesadas.
let navegando = 0;

exponerEnPrueba({
  listo: () => listo,
  estaListo: () => yaListo,
  navegar: (destino) => { navegando++; return navegar(destino).finally(() => { navegando--; }); },
  navegando: () => navegando,
  rutaActual: () => ({ camino: ubicacion.peek().camino, patron: ubicacion.peek().ruta?.patron ?? null }),
  rutas: rutasDeEjemplo,
});

const raiz = /** @type {HTMLElement} */ (document.getElementById('app'));
const primeraVista = iniciarEnrutador(RUTAS, { transiciones: modo.animaciones, noEncontrada: NO_ENCONTRADA });
render(html`<${Aplicacion} />`, raiz);
await primeraVista;
raiz.removeAttribute('aria-busy');
marcarListo();
