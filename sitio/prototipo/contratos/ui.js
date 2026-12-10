// @ts-check
/**
 * Contrato del kit de interfaz (`ui/`, PV-04). ÚNICO ESCRITOR: coordinador (PV-00).
 *
 * - Todo se importa desde `ui/index.js`: `import { Boton, Tabla, GraficoLineas } from '../../ui/index.js';`
 * - Componentes Preact + htm. Las propiedades se nombran en español; los manejadores empiezan por `al`
 *   (`alCambiar`, `alPulsar`, `alCerrar`). `children` se mantiene por ser el nombre de Preact.
 * - Estados obligatorios de todo interactivo: reposo, hover, foco visible, presionado, deshabilitado
 *   y, cuando aplique, cargando y error. Táctil: 44 px con `pointer: coarse`.
 * - Clases con prefijo `.ui-`; solo tokens de `estilos/tokens.css`.
 * - Prohibido `innerHTML`/`dangerouslySetInnerHTML`, salvo dentro de `Icono` (sprite propio).
 * - Gráficos: SVG propio, `<title>` y `<desc>`, botón «Ver como tabla», información emergente accesible
 *   por teclado, animación de entrada que se omite con movimiento reducido o en modo prueba.
 *   Las escalas viven en `ui/graficos/escalas.js` como funciones puras SIN importar Preact (se prueban en Node).
 *
 * `pruebas/contratos/ui.test.mjs` comprueba, cuando exista, que `ui/escalas` exporta sus funciones;
 * la página `#/demo/componentes` (PV-04) muestra cada componente en todos sus estados.
 */

/** Prefijos CSS por dueño. */
export const PREFIJOS_CSS = {
  'ui/': 'ui-',
  'app/ (marco, PV-05)': 'marco-',
  'app/demo/ (panel de demostración)': 'demo-',
  'app/acceso.js': 'acc-',
  'app/en-construccion.js (coordinador)': 'prov-',
  'modulos/hoy': 'hoy-',
  'modulos/conversaciones': 'conv-',
  'modulos/telefono': 'tel-',
  'modulos/clientes': 'cli-',
  'modulos/servicios': 'srv-',
  'modulos/seguimientos': 'seg-',
  'modulos/ofertas': 'ofe-',
  'modulos/resultados': 'res-',
  'modulos/conexiones': 'cnx-',
  'modulos/ajustes': 'aju-',
  'modulos/tecnico': 'tec-',
  'modulos/publico': 'pub-',
};

/**
 * Componentes base: nombre exportado → propiedades. `?` = opcional. Tipos abreviados.
 * @type {Record<string, string>}
 */
export const COMPONENTES = {
  Icono: "{nombre: string (icono Lucide o de dominio: 'pecera'|'pez'|'planta'|'filtro'|'gota'|'termometro'|'whatsapp'), tamano?: 16|20|24 = 20, etiqueta?: string (si falta, aria-hidden)}",
  Boton: "{variante?: 'principal'|'secundario'|'discreto'|'peligro' = 'secundario', tamano?: 'sm'|'md'|'lg' = 'md', icono?, iconoFinal?, soloIcono?: boolean (exige etiqueta), etiqueta?: string, cargando?, deshabilitado?, tipo?: 'button'|'submit', href?: string (lo vuelve enlace), alPulsar?, children}",
  Campo: "{etiqueta, tipo?: 'texto'|'area'|'numero'|'fecha'|'hora'|'telefono'|'moneda'|'buscar'|'correo' = 'texto', valor, alCambiar(valor), ayuda?, error?, requerido?, deshabilitado?, marcador?: string, prefijo?, sufijo?, id?} — 'telefono' muestra +57; 'moneda' formatea COP y devuelve entero",
  Selector: "{etiqueta, opciones: {valor, etiqueta, descripcion?}[], valor, alCambiar(valor), buscable?: boolean, multiple?: boolean, ayuda?, error?, deshabilitado?, marcador?}",
  Casilla: '{etiqueta, marcado, alCambiar(boolean), descripcion?, deshabilitado?, indeterminado?}',
  Interruptor: '{etiqueta, activo, alCambiar(boolean), descripcion?, deshabilitado?}',
  Segmentado: '{etiqueta (accesible), opciones: {valor, etiqueta}[], valor, alCambiar(valor), tamano?}',
  Avatar: "{nombre, tamano?: 24|32|40|56 = 32, imagen?, tono?: 'laguna'|'coral'|'neutro'}",
  Chip: "{tono?: 'neutro'|'info'|'exito'|'aviso'|'peligro' = 'neutro', icono?, children} — el estado se dice con texto y signo, nunca solo color",
  Atajo: "{teclas: string[] (['Ctrl','K'])}",
  Emergente: "{texto, lado?: 'arriba'|'abajo'|'izquierda'|'derecha', children}",
  Menu: "{etiqueta (accesible), disparador: vnode, elementos: {etiqueta, icono?, alPulsar, peligro?, deshabilitado?}[]} — Menu, Selector y Emergente funcionan también dentro de un <dialog> abierto (el flotante se monta en ese diálogo)",
  Tarjeta: "{titulo?, subtitulo?, accion?: vnode, enlace?: string, relleno?: boolean = true, children}",
  Indicador: "{etiqueta, valor: number|null, formato: 'pesos'|'numero'|'porcentaje', variacion?: {relativa: number|null, texto: string}, favorable?: 'subir'|'bajar' = 'subir', serie?: number[], enlace?: string, tono?: 'normal'|'aviso', sinDatos?: string} — la cifra cuenta desde el valor anterior (Cifra)",
  Cifra: "{valor: number, formato: 'pesos'|'numero'|'porcentaje'} — valor final en el DOM; animación en nodo aria-hidden",
  ParesValor: '{pares: {etiqueta, valor: vnode|string}[], columnas?: 1|2}',
  Tabla: "{columnas: {clave, titulo, alinear?: 'izq'|'der'|'centro', ordenable?, ancho?, render?(fila)}[], filas: any[], claveFila: (fila)=>string, orden?: {clave, sentido:'asc'|'desc'}, alOrdenar?, seleccionables?: boolean, seleccion?: string[], alSeleccionar?(ids), accionesLote?: vnode, alPulsarFila?(fila), vacio?: vnode, cargando?: boolean, error?: string, alReintentar?, pagina?: {pagina, porPagina, total, alCambiar}} — en móvil (<768 px) pasa a lista de tarjetas",
  Lista: '{elementos: any[], claveElemento, render(elemento), vacio?, cargando?, error?, alReintentar?, virtual?: boolean (más de 200), alto?}',
  Pestanas: "{etiqueta (accesible), pestanas: {id, etiqueta, enlace?: string, contador?: number}[], activa: string, alCambiar?(id)} — con enlace cambian la ruta",
  Filtros: '{aplicados: {clave, etiqueta}[], alQuitar(clave), alLimpiar?, children (controles)}',
  Panel: "{abierto, titulo, alCerrar, enlaceCompleto?: string, ancho?: number = 440, children, pie?} — panel lateral de detalle en escritorio; hoja deslizante (50 %/92 %) en móvil; Esc cierra y devuelve el foco",
  Dialogo: "{abierto, titulo, descripcion?, alCerrar, acciones: {etiqueta, variante?, alPulsar}[], destructivo?: boolean, children?}",
  Aviso: "{tono: 'info'|'exito'|'aviso'|'peligro', variante?: 'linea'|'banner' = 'linea', titulo?, children, accion?: {etiqueta, alPulsar|href}, alCerrar?}",
  Toasts: '{} — contenedor único (lo monta una vez `app/aplicacion.js`); se usa con la función notificar()',
  Vacio: "{ilustracion: 'pecera'|'burbujas'|'pez-roca'|'manguera', titulo, texto?, accion?: {etiqueta, alPulsar|href}}",
  Esqueleto: "{forma: 'texto'|'tabla'|'tarjeta'|'lista'|'indicadores'|'grafico', filas?: number} — solo si la carga supera 300 ms",
  SegunConsulta: '{consulta: Consulta (de usarConsulta), vacio?: vnode, esVacio?(datos), esqueleto?: vnode, children(datos)} — resuelve carga, error con «Reintentar» y vacío de forma uniforme',
  NivelAgua: "{valor: number|null (0..1; null = indeterminado), estado?: 'normal'|'fallo' = 'normal', etiqueta, texto?: string} — barra con borde de onda; el único recurso visual llamativo",
  Burbuja: "{mensaje: Mensaje, vista: 'equipo'|'cliente', seguimientoNombre?, alReintentar?, alPulsarBoton?(boton)} — entrante/saliente, plantilla con botones, imagen, nota interna (solo equipo), automático rotulado, palomitas por estado",
  LineaDeTiempo: "{elementos: {instante, tipo, titulo, detalle?, origen: 'persona'|'automatica'|'importado', enlace?}[], filtros?: string[], alFiltrar?, cargando?, vacio?}",
  TarjetaAcuario: '{acuario: Acuario, ultimoMantenimiento?, proximoMantenimiento?, beneficio?, seguimiento?, acciones?: vnode}',
};

/** Funciones (no componentes) que exporta `ui/index.js`. */
export const FUNCIONES_UI = {
  notificar: "({tono: 'exito'|'info'|'error', texto, accion?: {etiqueta, alPulsar}, deshacer?: () => void}) → id — máximo tres visibles; 5 s salvo error",
  confirmar: '({titulo, descripcion?, confirmar: string, destructivo?}) → Promise<boolean>',
  claseSi: '(...entradas: (string|false|null|undefined)[]) → string',
};

/**
 * Ocho gráficos. Propiedades comunes a todos: `titulo` (dice la conclusión), `descripcion`,
 * `formato: 'pesos'|'numero'|'porcentaje'`, `alto?`, `cargando?`, `sinDatos?: string`,
 * `verComoTabla?: boolean = true`, `alPulsar?(dato)` (toda cifra abre su lista), `acciones?` (nodos que
 * van en la cabecera junto a «Ver como tabla») y `csv?: string` (nombre de archivo: añade «Descargar CSV»
 * con la misma tabla de «Ver como tabla»; no aplica a Minigrafico).
 * Paleta: `--graf-1..4`, secuencial `--graf-sec-0..5`. Máximo cuatro series, siempre con etiqueta.
 * @type {Record<string, string>}
 */
export const GRAFICOS = {
  Minigrafico: '{serie: number[], tono?: "laguna"|"aviso"} — sin ejes ni tabla; aria-hidden si acompaña a un Indicador',
  GraficoLineas: "{series: {nombre, puntos: {x: FechaCivil|number, y: number}[], estilo?: 'principal'|'comparacion'}[], area?: boolean, ejeX?: 'fecha'|'numero', formatoX?: (x) => string, decimales?: number}",
  GraficoBarras: "{datos: {etiqueta, valor, enlace?}[], orientacion?: 'vertical'|'horizontal' = 'vertical', comparacion?: number[]}",
  GraficoApilado: "{categorias: string[], series: {nombre, valores: number[]}[], orientacion?: 'vertical'|'horizontal', normalizado?: boolean}",
  GraficoAnillo: '{partes: {nombre, valor}[]} | {valor: number (0..1), etiqueta} — solo para ocupación y tasas',
  GraficoEmbudo: '{pasos: {etiqueta, valor}[]} — barras horizontales con tasa entre pasos',
  MapaCalor: '{filas: string[], columnas: string[], valores: (number|null)[][], alPulsarCelda?(fila, columna)} — día × hora, etapa × mes',
  GraficoCohortes: '{cohortes: {etiqueta, tamano, retencion: (number|null)[]}[], alPulsarCelda?(cohorte, mes)} — retención en escala secuencial',
};

/** Funciones puras de `ui/graficos/escalas.js` (sin Preact; probadas en Node). */
export const ESCALAS = {
  escalaLineal: '(dominio: [min, max], rango: [a, b]) → (v) => number, con .invertir(px)',
  escalaTiempo: '(dominio: [FechaCivil, FechaCivil], rango) → (fecha) => number',
  ticksBonitos: '(min, max, cantidad ≈ 5) → number[]',
  apilar: '(series: number[][]) → [inicio, fin][][]',
};
