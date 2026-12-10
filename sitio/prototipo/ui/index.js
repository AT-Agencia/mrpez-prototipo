// @ts-check
/**
 * Kit de interfaz de MR. PEZ (PV-04). Punto único de importación:
 *   import { Boton, Tabla, GraficoLineas, notificar } from '../../ui/index.js';
 * Contrato de nombres y propiedades: `contratos/ui.js`. Estilos: `estilos/componentes.css` (prefijo `.ui-`).
 */
export { Icono, NOMBRES_ICONOS, existeIcono } from './iconos.js';
export { claseSi, formatoValor, usarMovil, usarMedia } from './util.js';

export { Boton, Atajo } from './componentes/boton.js';
export { Campo, EnvoltorioCampo } from './componentes/campo.js';
export { Selector } from './componentes/selector.js';
export { Casilla, Interruptor, Segmentado } from './componentes/controles.js';
export { Avatar, Chip, Emergente, Menu } from './componentes/basicos.js';
export { Tarjeta, ParesValor, Indicador, Cifra } from './componentes/tarjeta.js';
export { Tabla, Lista, Paginacion } from './componentes/tabla.js';
export { Pestanas, Filtros } from './componentes/navegacion.js';
export { Panel, Dialogo, Toasts, notificar, confirmar } from './componentes/capas.js';
export { Aviso, Vacio, Esqueleto, ErrorCarga, SegunConsulta, NivelAgua } from './componentes/estados.js';
export { Ilustracion } from './componentes/ilustraciones.js';
export { Flotante } from './componentes/flotante.js';

export { Burbuja } from './dominio/burbuja.js';
export { LineaDeTiempo, TIPOS_LINEA } from './dominio/linea-tiempo.js';
export { TarjetaAcuario } from './dominio/tarjeta-acuario.js';

export { Minigrafico } from './graficos/minigrafico.js';
export { GraficoLineas } from './graficos/lineas.js';
export { GraficoBarras } from './graficos/barras.js';
export { GraficoApilado } from './graficos/apilado.js';
export { GraficoAnillo } from './graficos/anillo.js';
export { GraficoEmbudo } from './graficos/embudo.js';
export { MapaCalor, GraficoCohortes } from './graficos/mapa-calor.js';
export { escalaLineal, escalaTiempo, ticksBonitos, apilar } from './graficos/escalas.js';
