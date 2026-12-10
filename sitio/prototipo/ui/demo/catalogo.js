// @ts-check
/**
 * Catálogo del kit de interfaz (`#/demo/componentes`, PV-04). Muestra cada componente y gráfico en
 * sus estados con datos ficticios de una tienda de acuarios. Todos los nombres, teléfonos y cifras
 * son sintéticos.
 */
import { html } from '../../app/html.js';
import { useState } from 'preact/hooks';
import { usarEstilos } from '../../app/estilos.js';
import {
  Icono, Boton, Atajo, Campo, Selector, Casilla, Interruptor, Segmentado, Avatar, Chip, Emergente, Menu,
  Tarjeta, ParesValor, Indicador, Tabla, Lista, Pestanas, Filtros, Panel, Dialogo, notificar, confirmar,
  Aviso, Vacio, Esqueleto, NivelAgua, Burbuja, LineaDeTiempo, TarjetaAcuario, Minigrafico,
  GraficoLineas, GraficoBarras, GraficoApilado, GraficoAnillo, GraficoEmbudo, MapaCalor, GraficoCohortes,
} from '../index.js';
import { formatoPesos, formatoFecha, formatoNumero } from '../util.js';

usarEstilos(import.meta.url, './catalogo.css');

const SECCIONES = [
  ['acciones', 'Acciones'], ['campos', 'Campos'], ['seleccion', 'Selección'], ['identidad', 'Identidad y estado'],
  ['indicadores', 'Indicadores'], ['tarjetas', 'Tarjetas'], ['tablas', 'Tablas y listas'], ['navegacion', 'Pestañas y filtros'],
  ['avisos', 'Avisos'], ['capas', 'Paneles y diálogos'], ['vacios', 'Vacíos y carga'], ['nivel', 'Nivel de agua'],
  ['conversacion', 'Conversación'], ['cliente', 'Ficha del cliente'], ['graficos', 'Gráficos'], ['iconos', 'Iconos'],
];

/** Bloque de muestra con su nombre de estado. */
const Muestra = ({ nombre, children, ancha, clase }) => html`<div class=${'ui-cat-muestra' + (ancha ? ' ui-cat-muestra--ancha' : '') + (clase ? ' ' + clase : '')}>
  <p class="ui-cat-muestra__nombre">${nombre}</p>
  <div class="ui-cat-muestra__cuerpo">${children}</div>
</div>`;

const Seccion = ({ id, titulo, texto, children }) => html`<section class="ui-cat-seccion" id=${'cat-' + id} aria-labelledby=${'cat-t-' + id}>
  <header class="ui-cat-seccion__cabecera">
    <h2 id=${'cat-t-' + id}>${titulo}</h2>
    ${texto && html`<p>${texto}</p>`}
  </header>
  ${children}
</section>`;

// ── Datos ficticios ─────────────────────────────────────────────────────────
const CLIENTES = [
  { id: 'CLI-0042', nombre: 'Laura Gómez Ríos', barrio: 'Rodadero', acuarios: 2, ultima: '2026-12-03', valor: 1240000, seguimiento: 'Acompañamiento, semana 6', tono: 'info' },
  { id: 'CLI-0107', nombre: 'Jorge Iván Pertuz', barrio: 'Bavaria', acuarios: 1, ultima: '2026-11-21', valor: 386000, seguimiento: 'Mantenimiento próximo', tono: 'aviso' },
  { id: 'CLI-0133', nombre: 'Marta Cecilia Rangel', barrio: 'Centro', acuarios: 3, ultima: '2026-12-05', valor: 2185000, seguimiento: 'Sin seguimiento', tono: 'neutro' },
  { id: 'CLI-0158', nombre: 'Andrés Felipe Daza', barrio: 'Gaira', acuarios: 1, ultima: '2026-09-14', valor: 142500, seguimiento: 'Reactivación', tono: 'peligro' },
  { id: 'CLI-0171', nombre: 'Valentina Ospino', barrio: 'Pozos Colorados', acuarios: 1, ultima: '2026-12-01', valor: 645900, seguimiento: 'Acompañamiento, semana 2', tono: 'info' },
  { id: 'CLI-0186', nombre: 'Camilo Andrés Pinedo', barrio: 'Bello Horizonte', acuarios: 2, ultima: '2026-10-30', valor: 912000, seguimiento: 'Cumpleaños en diciembre', tono: 'exito' },
];
const NOMBRES = ['Laura', 'Jorge', 'Marta', 'Andrés', 'Valentina', 'Camilo', 'Daniela', 'Sebastián', 'Natalia', 'Óscar', 'Paola', 'Ricardo'];
const APELLIDOS = ['Gómez', 'Pertuz', 'Rangel', 'Daza', 'Ospino', 'Pinedo', 'Barros', 'Mejía', 'Cantillo', 'Fontalvo', 'Zúñiga', 'Linero'];
const MUCHOS = Array.from({ length: 1200 }, (_, i) => ({
  id: `CLI-${String(i + 1).padStart(4, '0')}`,
  nombre: `${NOMBRES[i % NOMBRES.length]} ${APELLIDOS[(i * 7) % APELLIDOS.length]} ${APELLIDOS[(i * 3 + 5) % APELLIDOS.length]}`,
  valor: 90000 + ((i * 7919) % 1900000),
}));

const SEMANAS = ['2026-09-07', '2026-09-14', '2026-09-21', '2026-09-28', '2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30'];
const VENTAS = [3120000, 3480000, 2950000, 3870000, 4210000, 3980000, 4460000, 4120000, 4780000, 5030000, 4690000, 5320000, 5870000];
const VENTAS_ANT = [2980000, 3100000, 3010000, 3240000, 3390000, 3510000, 3460000, 3720000, 3810000, 3990000, 4050000, 4280000, 4410000];

const MENSAJES = (() => {
  const base = { conversacionId: 'CNV-0018', clienteId: 'CLI-0042', contactoId: 'CON-0042', canal: 'whatsapp', intentos: 1, costoEstimado: 0, categoriaCobro: null, claveEvento: 'demo' };
  return [
    { ...base, id: 'MSG-1', direccion: 'saliente', tipo: 'plantilla', origen: 'seguimiento', estado: 'leido', creadoEn: '2026-12-07T09:02:00-05:00', enviadoEn: '2026-12-07T09:02:00-05:00', leidoEn: '2026-12-07T09:15:00-05:00',
      cuerpo: 'Hola Laura, ya pasaron dos semanas con tu acuario de 120 litros. ¿Cómo ves el agua? Si está turbia, te ayudamos a revisarla.',
      botones: [{ tipo: 'respuesta', texto: 'Todo bien' }, { tipo: 'respuesta', texto: 'Necesito ayuda' }] },
    { ...base, id: 'MSG-2', direccion: 'entrante', tipo: 'texto', origen: 'cliente', estado: 'recibido', creadoEn: '2026-12-07T09:18:00-05:00', cuerpo: 'Hola, el agua se ve un poco blanca desde ayer. ¿Es normal?' },
    { ...base, id: 'MSG-3', direccion: 'interna', tipo: 'nota', origen: 'manual', estado: 'recibido', creadoEn: '2026-12-07T09:21:00-05:00', cuerpo: 'Montaje del 23 de noviembre. Probablemente ciclo de nitrógeno; ofrecer prueba de agua gratis.' },
    { ...base, id: 'MSG-4', direccion: 'saliente', tipo: 'texto', origen: 'manual', estado: 'entregado', creadoEn: '2026-12-07T09:24:00-05:00', enviadoEn: '2026-12-07T09:24:00-05:00', cuerpo: 'Es normal en las primeras semanas. Tráenos una muestra de agua y la medimos sin costo, o agendamos una visita.' },
    { ...base, id: 'MSG-5', direccion: 'entrante', tipo: 'imagen', origen: 'cliente', estado: 'recibido', creadoEn: '2026-12-07T09:30:00-05:00', cuerpo: 'Así se ve hoy' },
    { ...base, id: 'MSG-6', direccion: 'saliente', tipo: 'texto', origen: 'servicio', estado: 'fallido', motivoRetencion: 'El número no tiene WhatsApp activo.', creadoEn: '2026-12-07T10:05:00-05:00', enviadoEn: '2026-12-07T10:05:00-05:00', cuerpo: 'Te confirmamos la visita del martes 9 a las 10:30 a. m.' },
    { ...base, id: 'MSG-7', direccion: 'saliente', tipo: 'texto', origen: 'manual', estado: 'en-cola', creadoEn: '2026-12-07T10:12:00-05:00', cuerpo: 'Te escribo por aquí mientras revisamos el número.', canal: 'instagram' },
  ];
})();

const LINEA = [
  { instante: '2026-12-07T09:15:00-05:00', tipo: 'mensaje', titulo: 'Leyó el mensaje de acompañamiento de la semana 2', detalle: 'Respondió «Necesito ayuda»', origen: 'automatica' },
  { instante: '2026-12-07T09:24:00-05:00', tipo: 'nota', titulo: 'Nota de Camila: posible ciclo de nitrógeno', origen: 'persona' },
  { instante: '2026-12-05T16:40:00-05:00', tipo: 'compra', titulo: `Compra de alimento y acondicionador por ${formatoPesos(48000)}`, detalle: 'Factura FE-20931, vendedor Kelly', origen: 'importado' },
  { instante: '2026-12-02T10:30:00-05:00', tipo: 'visita', titulo: 'Mantenimiento incluido realizado', detalle: 'Técnico: Andrés. Cambio de agua del 30 %, limpieza de filtro', origen: 'persona' },
  { instante: '2026-12-02T15:10:00-05:00', tipo: 'reporte', titulo: 'Reporte de servicio enviado por WhatsApp', origen: 'automatica' },
  { instante: '2026-11-23T11:00:00-05:00', tipo: 'compra', titulo: `Kit acuario 120 L por ${formatoPesos(1192000)}`, detalle: 'Inició el seguimiento Acompañamiento de kit completo', origen: 'importado' },
  { instante: '2026-11-23T11:05:00-05:00', tipo: 'bono', titulo: 'Bono de bienvenida del 10 % emitido', origen: 'automatica' },
];

const ACUARIO = { id: 'ACU-0042', clienteId: 'CLI-0042', nombre: 'Acuario de la sala', tipo: 'acuario', litros: 120, medidas: { alto: 50, ancho: 80, fondo: 35, verificadas: true }, montadoEn: '2026-11-23', filtracion: 'filtro de cascada', activo: true };
const BETTERA = { id: 'ACU-0043', clienteId: 'CLI-0042', nombre: 'Bettera del estudio', tipo: 'bettera', litros: 5, medidas: { alto: 20, ancho: 25, fondo: 15, verificadas: false }, montadoEn: '2025-06-14', activo: true };

// ── Secciones ───────────────────────────────────────────────────────────────
function Acciones() {
  const [cargando, setCargando] = useState(false);
  return html`<${Seccion} id="acciones" titulo="Acciones" texto="Botones en cuatro variantes y tres tamaños. La acción principal es una por vista; la de peligro nombra lo que borra.">
    <div class="ui-cat-rejilla">
      ${['principal', 'secundario', 'discreto', 'peligro'].map((v) => html`<${Muestra} nombre=${{ principal: 'Principal', secundario: 'Secundario', discreto: 'Discreto', peligro: 'Peligro' }[v]}>
        <div class="ui-cat-fila">
          <${Boton} variante=${v} icono=${v === 'peligro' ? 'trash-2' : v === 'principal' ? 'calendar-plus' : undefined}>${v === 'peligro' ? 'Eliminar nota' : v === 'principal' ? 'Agendar mantenimiento' : v === 'secundario' ? 'Exportar' : 'Cancelar'}</${Boton}>
          <${Boton} variante=${v} deshabilitado>No disponible</${Boton}>
        </div>
      </${Muestra}>`)}
      <${Muestra} nombre="Tamaños 32, 36 y 44 px">
        <div class="ui-cat-fila ui-cat-fila--base">
          <${Boton} variante="principal" tamano="sm">Guardar</${Boton}>
          <${Boton} variante="principal">Guardar</${Boton}>
          <${Boton} variante="principal" tamano="lg">Guardar</${Boton}>
        </div>
      </${Muestra}>
      <${Muestra} nombre="Cargando y solo icono">
        <div class="ui-cat-fila">
          <${Boton} variante="principal" cargando=${cargando} icono="refresh-cw" alPulsar=${() => { setCargando(true); setTimeout(() => setCargando(false), 1600); }}>Sincronizar ventas</${Boton}>
          <${Boton} soloIcono icono="phone" etiqueta="Llamar" />
          <${Boton} soloIcono icono="ellipsis" etiqueta="Más acciones" variante="discreto" />
          <${Boton} variante="secundario" iconoFinal="external-link" href="/demo/componentes">Abrir ficha</${Boton}>
        </div>
      </${Muestra}>
      <${Muestra} nombre="Atajos de teclado">
        <div class="ui-cat-fila">
          <span class="ui-cat-texto">Buscar o ir a</span><${Atajo} teclas=${['Ctrl', 'K']} />
          <span class="ui-cat-texto">Panel lateral</span><${Atajo} teclas=${['[']} />
        </div>
      </${Muestra}>
    </div>
  </${Seccion}>`;
}

function Campos() {
  const [v, setV] = useState({ nombre: 'Laura Gómez Ríos', correo: 'laura.gomez@correo.test', telefono: '300 555 0142', monto: 185000, buscar: 'pecera', litros: 120, fecha: '2026-12-09', hora: '10:30', nota: 'Prefiere visitas en la mañana. Tiene dos gatos: cerrar la puerta del estudio.', cedula: '' });
  const cambiar = (k) => (x) => setV({ ...v, [k]: x });
  return html`<${Seccion} id="campos" titulo="Campos" texto="Etiqueta siempre visible, ayuda breve y error con causa y salida. Teléfono con +57 y moneda en pesos sin decimales.">
    <div class="ui-cat-formulario">
      <${Campo} etiqueta="Nombre completo" valor=${v.nombre} alCambiar=${cambiar('nombre')} requerido />
      <${Campo} etiqueta="Correo" tipo="correo" valor=${v.correo} alCambiar=${cambiar('correo')} ayuda="Solo para enviar el reporte de servicio." />
      <${Campo} etiqueta="WhatsApp" tipo="telefono" valor=${v.telefono} alCambiar=${cambiar('telefono')} />
      <${Campo} etiqueta="Valor del servicio" tipo="moneda" valor=${v.monto} alCambiar=${cambiar('monto')} ayuda=${'Se guarda como ' + formatoNumero(v.monto ?? 0) + ' pesos.'} />
      <${Campo} etiqueta="Volumen" tipo="numero" valor=${v.litros} alCambiar=${cambiar('litros')} sufijo="litros" />
      <${Campo} etiqueta="Buscar cliente" tipo="buscar" valor=${v.buscar} alCambiar=${cambiar('buscar')} marcador="Nombre, teléfono o cédula" />
      <${Campo} etiqueta="Fecha de la visita" tipo="fecha" valor=${v.fecha} alCambiar=${cambiar('fecha')} />
      <${Campo} etiqueta="Hora" tipo="hora" valor=${v.hora} alCambiar=${cambiar('hora')} />
      <${Campo} etiqueta="Cédula" valor=${v.cedula} alCambiar=${cambiar('cedula')} error="Escribe la cédula sin puntos; por ejemplo 1082345678." />
      <${Campo} etiqueta="Código del bono" valor="BIENVENIDA-10" deshabilitado ayuda="Se genera solo al emitir el bono." />
      <div class="ui-cat-formulario__ancho"><${Campo} etiqueta="Nota interna" tipo="area" valor=${v.nota} alCambiar=${cambiar('nota')} ayuda="Solo la ve el equipo." /></div>
    </div>
  </${Seccion}>`;
}

function Seleccion() {
  const [tecnico, setTecnico] = useState('andres');
  const [barrio, setBarrio] = useState(null);
  const [etiquetas, setEtiquetas] = useState(['agua-dulce', 'plantado']);
  const [marcas, setMarcas] = useState({ servicio: true, promos: false, todas: false });
  const [auto, setAuto] = useState(true);
  const [vista, setVista] = useState('semana');
  const barrios = ['Rodadero', 'Bavaria', 'Centro', 'Gaira', 'Pozos Colorados', 'Bello Horizonte', 'Mamatoco', 'Taganga', 'Los Almendros', 'Jardín'].map((b) => ({ valor: b.toLowerCase(), etiqueta: b, descripcion: b === 'Taganga' ? 'Fuera de cobertura' : undefined }));
  return html`<${Seccion} id="seleccion" titulo="Selección" texto="Selector con búsqueda y selección múltiple, casillas, interruptores y control segmentado. Todo se maneja con teclado.">
    <div class="ui-cat-rejilla">
      <${Muestra} nombre="Selector">
        <div class="ui-cat-pila">
          <${Selector} etiqueta="Técnico asignado" valor=${tecnico} alCambiar=${setTecnico}
            opciones=${[{ valor: 'andres', etiqueta: 'Andrés Cantillo', descripcion: '3 visitas hoy' }, { valor: 'kelly', etiqueta: 'Kelly Fontalvo', descripcion: '1 visita hoy' }, { valor: 'sin', etiqueta: 'Sin asignar' }]} />
          <${Selector} etiqueta="Barrio" buscable valor=${barrio} alCambiar=${setBarrio} opciones=${barrios} marcador="Busca un barrio" />
        </div>
      </${Muestra}>
      <${Muestra} nombre="Múltiple, con error y deshabilitado">
        <div class="ui-cat-pila">
          <${Selector} etiqueta="Etiquetas" multiple valor=${etiquetas} alCambiar=${setEtiquetas}
            opciones=${[{ valor: 'agua-dulce', etiqueta: 'Agua dulce' }, { valor: 'marino', etiqueta: 'Marino' }, { valor: 'plantado', etiqueta: 'Plantado' }, { valor: 'mayorista', etiqueta: 'Mayorista' }]} />
          <${Selector} etiqueta="Plantilla" valor=${null} opciones=${[]} error="Elige una plantilla aprobada para escribir fuera de la ventana de 24 horas." />
          <${Selector} etiqueta="Sede" valor="principal" deshabilitado opciones=${[{ valor: 'principal', etiqueta: 'Tienda principal' }]} />
        </div>
      </${Muestra}>
      <${Muestra} nombre="Casillas">
        <div class="ui-cat-pila">
          <${Casilla} etiqueta="Mensajes de servicio" descripcion="Recordatorios de visita y reportes." marcado=${marcas.servicio} alCambiar=${(x) => setMarcas({ ...marcas, servicio: x })} />
          <${Casilla} etiqueta="Promociones" descripcion="Máximo cuatro al mes." marcado=${marcas.promos} alCambiar=${(x) => setMarcas({ ...marcas, promos: x })} />
          <${Casilla} etiqueta="Seleccionar visibles" indeterminado marcado=${false} alCambiar=${() => {}} />
          <${Casilla} etiqueta="Sin consentimiento registrado" deshabilitado marcado=${false} />
        </div>
      </${Muestra}>
      <${Muestra} nombre="Interruptores y segmentado">
        <div class="ui-cat-pila">
          <${Interruptor} etiqueta="Seguimiento activo" descripcion="Acompañamiento de kit completo" activo=${auto} alCambiar=${setAuto} />
          <${Interruptor} etiqueta="Enviar los domingos" activo=${false} deshabilitado descripcion="La tienda no envía mensajes los domingos." />
          <${Segmentado} etiqueta="Vista de la agenda" valor=${vista} alCambiar=${setVista}
            opciones=${[{ valor: 'dia', etiqueta: 'Día' }, { valor: 'semana', etiqueta: 'Semana' }, { valor: 'tecnico', etiqueta: 'Por técnico' }]} />
          <${Segmentado} etiqueta="Periodo" tamano="sm" valor="30" alCambiar=${() => {}} opciones=${[{ valor: '7', etiqueta: '7 días' }, { valor: '30', etiqueta: '30 días' }, { valor: '90', etiqueta: '90 días' }]} />
        </div>
      </${Muestra}>
    </div>
  </${Seccion}>`;
}

function Identidad() {
  return html`<${Seccion} id="identidad" titulo="Identidad y estado" texto="El estado se dice con texto y signo, nunca solo con color.">
    <div class="ui-cat-rejilla">
      <${Muestra} nombre="Avatares 24, 32, 40 y 56 px">
        <div class="ui-cat-fila ui-cat-fila--base">
          <${Avatar} nombre="Camila Barros" tamano=${24} tono="laguna" />
          <${Avatar} nombre="Laura Gómez Ríos" />
          <${Avatar} nombre="Andrés Cantillo" tamano=${40} tono="laguna" />
          <${Avatar} nombre="Marta Cecilia Rangel" tamano=${56} tono="coral" />
        </div>
      </${Muestra}>
      <${Muestra} nombre="Chips de estado">
        <div class="ui-cat-fila">
          <${Chip}>Borrador</${Chip}>
          <${Chip} tono="info" icono="git-branch">En acompañamiento</${Chip}>
          <${Chip} tono="exito" icono="check">Confirmada</${Chip}>
          <${Chip} tono="aviso" icono="clock">Por reprogramar</${Chip}>
          <${Chip} tono="peligro" icono="circle-x">Envío fallido</${Chip}>
        </div>
      </${Muestra}>
      <${Muestra} nombre="Información emergente">
        <div class="ui-cat-fila">
          <${Emergente} texto="La ventana de 24 horas cierra a las 9:18 a. m. de mañana.">
            <${Boton} variante="secundario" icono="clock">Ventana abierta</${Boton}>
          </${Emergente}>
          <${Emergente} texto="Costo estimado por conversación de marketing" lado="derecha">
            <${Boton} variante="discreto" soloIcono icono="circle-help" etiqueta="Qué significa el costo" />
          </${Emergente}>
        </div>
      </${Muestra}>
      <${Muestra} nombre="Menú de acciones">
        <${Menu} etiqueta="Acciones del cliente" disparador=${html`<${Boton} variante="secundario" iconoFinal="chevron-down">Acciones</${Boton}>`}
          elementos=${[
            { etiqueta: 'Agendar mantenimiento', icono: 'calendar-plus', alPulsar: () => notificar({ tono: 'info', texto: 'Abriría la agenda con el cliente elegido.' }) },
            { etiqueta: 'Añadir a una oferta', icono: 'megaphone', alPulsar: () => {} },
            { etiqueta: 'Pausar seguimientos', icono: 'pause', alPulsar: () => {} },
            { etiqueta: 'Fusionar con otro cliente', icono: 'git-branch', deshabilitado: true, alPulsar: () => {} },
            { etiqueta: 'Registrar baja de mensajes', icono: 'bell-off', peligro: true, alPulsar: () => {} },
          ]} />
      </${Muestra}>
    </div>
  </${Seccion}>`;
}

function Indicadores() {
  const [mes, setMes] = useState(0);
  const valores = [[18640000, 0.31, 47, 0.86], [21350000, 0.34, 52, 0.91]][mes];
  return html`<${Seccion} id="indicadores" titulo="Indicadores" texto="Cifra grande con su variación en texto y signo. La cifra cuenta desde el valor anterior; cada indicador abre la lista que lo explica.">
    <div class="ui-cat-fila ui-cat-fila--fin">
      <${Segmentado} etiqueta="Mes" tamano="sm" valor=${mes} alCambiar=${setMes} opciones=${[{ valor: 0, etiqueta: 'Noviembre' }, { valor: 1, etiqueta: 'Diciembre' }]} />
    </div>
    <div class="ui-cat-indicadores">
      <${Indicador} etiqueta="Ventas de clientes en seguimiento" valor=${valores[0]} formato="pesos" enlace="/resultados"
        variacion=${{ relativa: 0.12, texto: 'frente a octubre' }} serie=${[12.1, 13.4, 12.8, 14.9, 15.2, 16.6, 18.6]} />
      <${Indicador} etiqueta="Recompra a 90 días" valor=${valores[1]} formato="porcentaje"
        variacion=${{ relativa: 0.04, texto: 'frente a octubre' }} serie=${[0.24, 0.26, 0.25, 0.28, 0.27, 0.3, 0.31]} />
      <${Indicador} etiqueta="Mantenimientos realizados" valor=${valores[2]} formato="numero"
        variacion=${{ relativa: -0.06, texto: 'frente a octubre' }} serie=${[52, 49, 55, 51, 50, 48, 47]} />
      <${Indicador} etiqueta="Conversaciones sin responder" valor=${7} formato="numero" tono="aviso" favorable="bajar"
        variacion=${{ relativa: 0.4, texto: '2 llevan más de una hora' }} enlace="/conversaciones" />
    </div>
    <div class="ui-cat-indicadores">
      <${Indicador} etiqueta="Respuesta a mensajes" valor=${valores[3]} formato="porcentaje" variacion=${{ relativa: 0, texto: 'igual que octubre' }} />
      <${Indicador} etiqueta="Ventas atribuidas a ofertas" valor=${null} formato="pesos" sinDatos="Aún no hay ofertas enviadas este mes" />
      <${Indicador} etiqueta="Ocupación de la agenda" cargando valor=${null} formato="porcentaje" />
    </div>
  </${Seccion}>`;
}

function Tarjetas() {
  return html`<${Seccion} id="tarjetas" titulo="Tarjetas y pares de datos" texto="Las tarjetas en reposo no llevan sombra: fondo blanco y divisoria. La sombra significa que algo flota.">
    <div class="ui-cat-dos">
      <${Tarjeta} nivel=${3} titulo="Datos de contacto" subtitulo="Actualizado el 5 dic. 2026" accion=${html`<${Boton} variante="discreto" tamano="sm" icono="pencil">Editar</${Boton}>`}>
        <${ParesValor} pares=${[
          { etiqueta: 'WhatsApp', valor: '+57 300 555 0142' },
          { etiqueta: 'Cédula', valor: '1.082.345.678' },
          { etiqueta: 'Dirección', valor: 'Calle 8 # 2-45, Rodadero' },
          { etiqueta: 'Mensajes', valor: html`<${Chip} tono="exito" icono="check">Acepta mensajes de servicio</${Chip}>` },
          { etiqueta: 'Responsable', valor: 'Camila Barros' },
        ]} />
      </${Tarjeta}>
      <${Tarjeta} nivel=${3} titulo="Visitas de hoy" subtitulo="5 programadas, 1 por confirmar" enlace="/servicios/agenda" accion=${html`<${Boton} variante="secundario" tamano="sm" href="/servicios/agenda">Ver agenda</${Boton}>`}>
        <${ParesValor} columnas=${2} pares=${[
          { etiqueta: '9:00 a. m.', valor: 'Laura Gómez, Rodadero' },
          { etiqueta: '10:30 a. m.', valor: 'Jorge Pertuz, Bavaria' },
          { etiqueta: '2:00 p. m.', valor: 'Marta Rangel, Centro' },
          { etiqueta: '4:30 p. m.', valor: 'Instalación, Gaira' },
        ]} />
      </${Tarjeta}>
    </div>
  </${Seccion}>`;
}

function Tablas() {
  const [orden, setOrden] = useState({ clave: 'valor', sentido: 'desc' });
  const [sel, setSel] = useState(['CLI-0107']);
  const [estado, setEstado] = useState('datos');
  const [pagina, setPagina] = useState(1);
  const [abierta, setAbierta] = useState(null);
  const filas = [...CLIENTES].sort((a, b) => {
    const x = a[orden.clave]; const y = b[orden.clave];
    const r = typeof x === 'number' ? x - y : String(x).localeCompare(String(y), 'es');
    return orden.sentido === 'asc' ? r : -r;
  });
  const columnas = [
    { clave: 'nombre', titulo: 'Cliente', ordenable: true, principal: true, render: (f) => html`<span class="ui-cat-cliente"><${Avatar} nombre=${f.nombre} tamano=${24} /><span><strong>${f.nombre}</strong><small>${f.barrio}</small></span></span>` },
    { clave: 'acuarios', titulo: 'Acuarios', alinear: 'der', ordenable: true },
    { clave: 'ultima', titulo: 'Última compra', ordenable: true, render: (f) => formatoFecha(f.ultima) },
    { clave: 'valor', titulo: 'Valor 12 meses', alinear: 'der', ordenable: true, render: (f) => formatoPesos(f.valor) },
    { clave: 'seguimiento', titulo: 'Seguimiento', render: (f) => html`<${Chip} tono=${f.tono}>${f.seguimiento}</${Chip}>` },
  ];
  const vacio = html`<${Vacio} ilustracion="pez-roca" titulo="Ningún cliente coincide con «acuario marino»" texto="Revisa la ortografía o quita el filtro de barrio." accion=${{ etiqueta: 'Quitar filtros', alPulsar: () => setEstado('datos') }} compacto />`;
  return html`<${Seccion} id="tablas" titulo="Tablas y listas" texto="Cabecera fija, orden por columna, selección con acciones en lote y paginación. En móvil la tabla pasa a tarjetas.">
    <div class="ui-cat-fila ui-cat-fila--fin">
      <${Segmentado} etiqueta="Estado de la tabla" tamano="sm" valor=${estado} alCambiar=${setEstado}
        opciones=${[{ valor: 'datos', etiqueta: 'Con datos' }, { valor: 'cargando', etiqueta: 'Cargando' }, { valor: 'vacio', etiqueta: 'Vacía' }, { valor: 'error', etiqueta: 'Error' }]} />
    </div>
    <${Tabla} etiqueta="Clientes" columnas=${columnas} filas=${estado === 'vacio' ? [] : filas} claveFila=${(f) => f.id}
      orden=${orden} alOrdenar=${setOrden} seleccionables seleccion=${sel} alSeleccionar=${setSel}
      accionesLote=${html`<${Boton} tamano="sm" icono="megaphone">Añadir a oferta</${Boton}><${Boton} tamano="sm" icono="user-check">Asignar</${Boton}>`}
      alPulsarFila=${(f) => setAbierta(f)} cargando=${estado === 'cargando'} vacio=${vacio}
      error=${estado === 'error' ? 'La conexión con el sistema de ventas no respondió. Tus cambios no se perdieron.' : undefined}
      alReintentar=${() => setEstado('datos')}
      pagina=${{ pagina, porPagina: 6, total: 248, alCambiar: setPagina }} />
    <${Panel} abierto=${!!abierta} titulo=${abierta?.nombre} subtitulo=${abierta && `${abierta.barrio}, cliente ${abierta.id}`} alCerrar=${() => setAbierta(null)} enlaceCompleto="/demo/componentes"
      pie=${html`<${Boton} variante="secundario" alPulsar=${() => setAbierta(null)}>Cerrar</${Boton}><${Boton} variante="principal" icono="whatsapp">Escribir por WhatsApp</${Boton}>`}>
      ${abierta && html`<div class="ui-cat-pila">
        <${ParesValor} pares=${[{ etiqueta: 'Acuarios', valor: String(abierta.acuarios) }, { etiqueta: 'Última compra', valor: formatoFecha(abierta.ultima) }, { etiqueta: 'Valor 12 meses', valor: formatoPesos(abierta.valor) }, { etiqueta: 'Seguimiento', valor: abierta.seguimiento }]} />
        <${Aviso} tono="info" titulo="Ventana de 24 horas abierta">Puedes escribir texto libre hasta mañana a las 9:18 a. m.</${Aviso}>
      </div>`}
    </${Panel}>
    <div class="ui-cat-dos">
      <${Muestra} nombre="Lista virtual (1.200 clientes)" ancha>
        <${Lista} virtual alto=${300} etiqueta="Todos los clientes" elementos=${MUCHOS} claveElemento=${(c) => c.id}
          render=${(c) => html`<div class="ui-cat-fila-lista"><${Avatar} nombre=${c.nombre} tamano=${32} /><span><strong>${c.nombre}</strong><small>${c.id}</small></span><span class="ui-cat-cifra">${formatoPesos(c.valor)}</span></div>`} />
      </${Muestra}>
      <${Muestra} nombre="Lista simple" ancha>
        <${Lista} etiqueta="Pendientes" elementos=${[
          { id: 1, t: '4 conversaciones sin responder', d: '2 llevan más de una hora', i: 'message-square' },
          { id: 2, t: '3 clientes pidieron ayuda en un seguimiento', d: 'Acompañamiento de kit completo', i: 'hand' },
          { id: 3, t: '2 ventas por revisar', d: 'Corte de la 1:30 p. m.', i: 'user-search' },
          { id: 4, t: 'Ventana de 24 horas por cerrar', d: 'Laura Gómez, cierra a las 9:18 a. m.', i: 'clock' },
        ]} claveElemento=${(e) => e.id}
          render=${(e) => html`<div class="ui-cat-fila-lista"><span class="ui-cat-icono-redondo"><${Icono} nombre=${e.i} tamano=${16} /></span><span><strong>${e.t}</strong><small>${e.d}</small></span><${Icono} nombre="chevron-right" tamano=${16} /></div>`} />
      </${Muestra}>
    </div>
  </${Seccion}>`;
}

function Navegacion() {
  const [pestana, setPestana] = useState('acuarios');
  const [filtros, setFiltros] = useState([{ clave: 'segmento', etiqueta: 'Mantenimiento próximo' }, { clave: 'barrio', etiqueta: 'Rodadero' }, { clave: 'responsable', etiqueta: 'Camila Barros' }]);
  const [texto, setTexto] = useState('');
  return html`<${Seccion} id="navegacion" titulo="Pestañas y filtros" texto="Las pestañas de sección cambian la ruta; los filtros aplicados se ven como chips que se quitan de a uno.">
    <div class="ui-cat-pila ui-cat-pila--amplia">
      <${Muestra} nombre="Pestañas de la ficha">
        <${Pestanas} etiqueta="Secciones de la ficha" activa=${pestana} alCambiar=${setPestana} pestanas=${[
          { id: 'resumen', etiqueta: 'Resumen' }, { id: 'acuarios', etiqueta: 'Acuarios', contador: 2 },
          { id: 'historial', etiqueta: 'Historial' }, { id: 'compras', etiqueta: 'Compras', contador: 14 }, { id: 'mensajes', etiqueta: 'Mensajes', contador: 3 },
        ]} />
      </${Muestra}>
      <${Muestra} nombre="Filtros aplicados">
        <${Filtros} aplicados=${filtros} alQuitar=${(c) => setFiltros(filtros.filter((f) => f.clave !== c))} alLimpiar=${() => setFiltros([])}>
          <${Campo} etiqueta="Buscar" etiquetaOculta tipo="buscar" valor=${texto} alCambiar=${setTexto} marcador="Buscar cliente" />
          <${Boton} variante="secundario" icono="list-filter">Más filtros</${Boton}>
        </${Filtros}>
      </${Muestra}>
    </div>
  </${Seccion}>`;
}

function Avisos() {
  return html`<${Seccion} id="avisos" titulo="Avisos" texto="Aviso en línea junto a lo que afecta, banner de sección y avisos breves abajo a la izquierda (sobre la navegación en móvil).">
    <div class="ui-cat-pila">
      <${Aviso} tono="info" titulo="Fuera de la ventana de 24 horas">Solo puedes enviar plantillas aprobadas. Costo estimado: ${formatoPesos(300)} por conversación.</${Aviso}>
      <${Aviso} tono="exito" titulo="Ventas al día">Se leyeron 18 ventas del corte de la 1:30 p. m.; 2 quedaron por revisar.</${Aviso}>
      <${Aviso} tono="aviso" titulo="Plantilla en revisión" accion=${{ etiqueta: 'Ver plantillas', alPulsar: () => {} }}>WhatsApp aún no aprueba «Recordatorio de mantenimiento». Los envíos esperan.</${Aviso}>
      <${Aviso} tono="peligro" titulo="La conexión con el sistema de ventas falló" accion=${{ etiqueta: 'Reintentar', alPulsar: () => {} }} alCerrar=${() => {}}>El último corte que llegó fue el de las 6:30 p. m. de ayer.</${Aviso}>
      <div class="ui-cat-banner"><${Aviso} tono="aviso" variante="banner" titulo="WhatsApp desconectado." accion=${{ etiqueta: 'Resolver', alPulsar: () => {} }}>Los mensajes automáticos quedan en cola hasta reconectar.</${Aviso}></div>
      <div class="ui-cat-fila">
        <${Boton} icono="circle-check" alPulsar=${() => notificar({ tono: 'exito', texto: 'Visita reprogramada para el martes 9, 10:30 a. m.', deshacer: () => notificar({ tono: 'info', texto: 'Se restauró la hora original.' }) })}>Aviso de éxito con deshacer</${Boton}>
        <${Boton} icono="info" alPulsar=${() => notificar({ tono: 'info', texto: 'Enlace de reserva copiado.' })}>Aviso informativo</${Boton}>
        <${Boton} icono="circle-x" alPulsar=${() => notificar({ tono: 'error', texto: 'WhatsApp rechazó el mensaje: la ventana de 24 horas está cerrada.', accion: { etiqueta: 'Usar plantilla', alPulsar: () => {} } })}>Aviso de error</${Boton}>
      </div>
    </div>
  </${Seccion}>`;
}

function Capas() {
  const [panel, setPanel] = useState(false);
  const [dialogo, setDialogo] = useState(false);
  const [resultado, setResultado] = useState('');
  return html`<${Seccion} id="capas" titulo="Paneles y diálogos" texto="Panel lateral de 440 px que no bloquea la lista; en móvil es una hoja con anclajes al 50 % y 92 %. Esc cierra y el foco vuelve al botón.">
    <div class="ui-cat-fila">
      <${Boton} icono="panel-right" alPulsar=${() => setPanel(true)}>Abrir panel de visita</${Boton}>
      <${Boton} icono="calendar-x" alPulsar=${() => setDialogo(true)}>Cancelar visita</${Boton}>
      <${Boton} variante="peligro" icono="trash-2" alPulsar=${async () => {
        const ok = await confirmar({ titulo: '¿Eliminar la nota de Camila?', descripcion: 'Se borra «Posible ciclo de nitrógeno» del historial de Laura Gómez. No se puede deshacer.', confirmar: 'Eliminar nota', destructivo: true });
        setResultado(ok ? 'Confirmaste la eliminación.' : 'Cancelaste: la nota sigue en el historial.');
      }}>Eliminar nota</${Boton}>
      ${resultado && html`<span class="ui-cat-texto" role="status">${resultado}</span>`}
    </div>
    <${Panel} abierto=${panel} titulo="Mantenimiento de Laura Gómez" subtitulo="Martes 9 dic., 10:30 a. m. con Andrés" alCerrar=${() => setPanel(false)} enlaceCompleto="/demo/componentes"
      pie=${html`<${Boton} variante="secundario" alPulsar=${() => setPanel(false)}>Reprogramar</${Boton}><${Boton} variante="principal" icono="check" alPulsar=${() => { setPanel(false); notificar({ tono: 'exito', texto: 'Visita confirmada. Laura recibirá el recordatorio a las 7:30 a. m.' }); }}>Confirmar visita</${Boton}>`}>
      <div class="ui-cat-pila">
        <${ParesValor} pares=${[{ etiqueta: 'Dirección', valor: 'Calle 8 # 2-45, Rodadero' }, { etiqueta: 'Acuario', valor: 'Acuario de la sala, 120 litros' }, { etiqueta: 'Tipo', valor: 'Mantenimiento incluido' }, { etiqueta: 'Duración', valor: '1 h 30 min' }]} />
        <${NivelAgua} etiqueta="Ocupación de Andrés ese día" valor=${0.75} texto="Quedan 2 horas libres en la tarde." />
        <${Aviso} tono="info">El cliente recibe la confirmación por WhatsApp con un enlace para cambiar la hora hasta 24 horas antes.</${Aviso}>
      </div>
    </${Panel}>
    <${Dialogo} abierto=${dialogo} titulo="¿Cancelar la visita del martes 9?" descripcion="Laura Gómez recibirá un mensaje con el motivo y un enlace para elegir otra fecha." alCerrar=${() => setDialogo(false)}
      acciones=${[{ etiqueta: 'Volver', variante: 'secundario', alPulsar: () => setDialogo(false) }, { etiqueta: 'Cancelar visita', variante: 'principal', alPulsar: () => { setDialogo(false); notificar({ tono: 'exito', texto: 'Visita cancelada. Se envió el enlace para reprogramar.' }); } }]}>
      <${Selector} etiqueta="Motivo" valor="cliente" alCambiar=${() => {}} opciones=${[{ valor: 'cliente', etiqueta: 'La pidió el cliente' }, { valor: 'tecnico', etiqueta: 'Técnico no disponible' }, { valor: 'clima', etiqueta: 'Lluvia o vía cerrada' }]} />
    </${Dialogo}>
  </${Seccion}>`;
}

function Vacios() {
  return html`<${Seccion} id="vacios" titulo="Vacíos y carga" texto="Cada vacío nombra el conjunto y ofrece la acción. El esqueleto copia la forma del contenido y solo aparece si la carga pasa de 300 ms.">
    <div class="ui-cat-cuatro">
      <div class="ui-cat-caja"><${Vacio} ilustracion="pecera" titulo="Este cliente aún no tiene acuarios" texto="Regístralo para programar sus mantenimientos." accion=${{ etiqueta: 'Registrar acuario', alPulsar: () => {} }} compacto /></div>
      <div class="ui-cat-caja"><${Vacio} ilustracion="burbujas" titulo="Todo al día" texto="No hay conversaciones sin responder. Las nuevas aparecerán aquí." compacto /></div>
      <div class="ui-cat-caja"><${Vacio} ilustracion="pez-roca" titulo="Sin coincidencias" texto="Ningún cliente se llama «Lorena Pérez». Prueba con el teléfono." accion=${{ etiqueta: 'Limpiar búsqueda', alPulsar: () => {} }} compacto /></div>
      <div class="ui-cat-caja"><${Vacio} ilustracion="manguera" titulo="El sistema de ventas no responde" texto="Las ventas nuevas llegarán cuando vuelva la conexión." accion=${{ etiqueta: 'Reintentar', alPulsar: () => {} }} compacto /></div>
    </div>
    <div class="ui-cat-rejilla">
      <${Muestra} nombre="Esqueleto de tabla"><${Esqueleto} forma="tabla" filas=${3} /></${Muestra}>
      <${Muestra} nombre="Esqueleto de lista"><${Esqueleto} forma="lista" filas=${3} /></${Muestra}>
      <${Muestra} nombre="Esqueleto de tarjeta"><${Esqueleto} forma="tarjeta" filas=${2} /></${Muestra}>
      <${Muestra} nombre="Esqueleto de gráfico"><${Esqueleto} forma="grafico" /></${Muestra}>
    </div>
  </${Seccion}>`;
}

function Nivel() {
  const [v, setV] = useState(0.62);
  return html`<${Seccion} id="nivel" titulo="Nivel de agua" texto="La barra de progreso y ocupación tiene la superficie ondulada: el nivel que sube. Es el único recurso visual llamativo del producto.">
    <div class="ui-cat-rejilla">
      <${Muestra} nombre="En curso">
        <${NivelAgua} etiqueta="Leyendo ventas del corte de la 1:30 p. m." valor=${v} enCurso texto=${`${Math.round(v * 31)} de 31 ventas leídas`} />
        <div class="ui-cat-fila"><${Boton} tamano="sm" alPulsar=${() => setV(Math.min(1, +(v + 0.13).toFixed(2)))}>Avanzar</${Boton}><${Boton} tamano="sm" variante="discreto" alPulsar=${() => setV(0.08)}>Reiniciar</${Boton}></div>
      </${Muestra}>
      <${Muestra} nombre="Indeterminado"><${NivelAgua} etiqueta="Buscando coincidencias" valor=${null} texto="Comparando teléfonos y cédulas." /></${Muestra}>
      <${Muestra} nombre="Fallo"><${NivelAgua} etiqueta="Envío de la oferta de diciembre" valor=${0.41} estado="fallo" texto="WhatsApp limitó los envíos. Se reintentará en 5 minutos." /></${Muestra}>
      <${Muestra} nombre="Ocupación">
        <div class="ui-cat-pila">
          <${NivelAgua} tamano="sm" etiqueta="Andrés, martes 9" valor=${0.75} />
          <${NivelAgua} tamano="sm" etiqueta="Kelly, martes 9" valor=${0.38} />
          <${NivelAgua} tamano="sm" etiqueta="Listo: 18 ventas, 2 por revisar" valor=${1} />
        </div>
      </${Muestra}>
    </div>
  </${Seccion}>`;
}

function Conversacion() {
  const [vista, setVista] = useState('equipo');
  return html`<${Seccion} id="conversacion" titulo="Conversación" texto="Burbujas por canal: plantilla con botones, imagen, nota interna (solo equipo), mensaje automático rotulado con su seguimiento y marcas de estado.">
    <div class="ui-cat-fila ui-cat-fila--fin">
      <${Segmentado} etiqueta="Vista de la conversación" tamano="sm" valor=${vista} alCambiar=${setVista} opciones=${[{ valor: 'equipo', etiqueta: 'Equipo' }, { valor: 'cliente', etiqueta: 'Teléfono del cliente' }]} />
    </div>
    <div class=${'ui-cat-chat' + (vista === 'cliente' ? ' ui-cat-chat--cliente' : '')}>
      ${MENSAJES.map((m) => html`<${Burbuja} key=${m.id} mensaje=${m} vista=${vista} seguimientoNombre="Acompañamiento de kit completo" autorNombre=${m.direccion === 'interna' ? 'Camila' : m.origen === 'manual' ? 'Camila' : undefined}
        mostrarCanal=${m.canal !== 'whatsapp'} alReintentar=${() => notificar({ tono: 'info', texto: 'Mensaje en cola para reintentar.' })}
        alPulsarBoton=${vista === 'cliente' ? (b) => notificar({ tono: 'info', texto: `El cliente respondió «${b.texto}».` }) : undefined} />`)}
    </div>
  </${Seccion}>`;
}

function Cliente() {
  const [filtros, setFiltros] = useState([]);
  return html`<${Seccion} id="cliente" titulo="Ficha del cliente" texto="Línea de tiempo con lo automático distinguido de lo manual, y tarjetas de acuario con mantenimiento y beneficio.">
    <div class="ui-cat-ficha">
      <${Tarjeta} nivel=${3} titulo="Línea de tiempo">
        <${LineaDeTiempo} elementos=${LINEA} filtros=${filtros} alFiltrar=${setFiltros} />
      </${Tarjeta}>
      <div class="ui-cat-pila">
        <${TarjetaAcuario} acuario=${ACUARIO} ultimoMantenimiento="2026-12-02" proximoMantenimiento=${{ fecha: '2026-12-30', texto: 'incluido' }}
          beneficio="1 mantenimiento incluido hasta el 21 feb." seguimiento="Acompañamiento, semana 2"
          acciones=${html`<${Boton} tamano="sm" variante="principal" icono="calendar-plus">Agendar</${Boton}><${Boton} tamano="sm" variante="discreto">Ver reportes</${Boton}>`} />
        <${TarjetaAcuario} acuario=${BETTERA} ultimoMantenimiento=${{ fecha: '2026-08-11' }} proximoMantenimiento=${{ fecha: '2026-11-11', texto: 'hace 26 días', atrasado: true }} />
      </div>
    </div>
  </${Seccion}>`;
}

function Graficos() {
  const [elegido, setElegido] = useState('');
  const avisar = (t) => setElegido(t);
  const dias = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const horas = ['8 a. m.', '9', '10', '11', '12 m.', '1 p. m.', '2', '3', '4', '5', '6'];
  const calor = dias.map((_, d) => horas.map((__, h) => (d === 5 && h > 8 ? null : Math.round(4 + 10 * Math.sin((h + 1) / 3.2) + (d === 5 ? 6 : d) + ((h * 7 + d * 3) % 5)))));
  return html`<${Seccion} id="graficos" titulo="Gráficos" texto="SVG propio con título que dice la conclusión, etiquetas directas, información emergente, recorrido con flechas y «Ver como tabla». La entrada se omite con movimiento reducido.">
    ${elegido && html`<p class="ui-cat-elegido" role="status"><${Icono} nombre="arrow-up-right" tamano=${16} />Abriría la lista de: ${elegido}</p>`}
    <div class="ui-cat-graficos">
      <div class="ui-cat-caja ui-cat-caja--ancha">
        <${GraficoLineas} titulo="Las ventas atribuibles a postventa suben 33 % frente al año anterior" descripcion="Ventas semanales de clientes en seguimiento, septiembre a noviembre de 2026"
          formato="pesos" area alPulsar=${(d) => avisar(`ventas de la semana del ${formatoFecha(String(d.x))}`)}
          series=${[
            { nombre: '2026', puntos: SEMANAS.map((x, i) => ({ x, y: VENTAS[i] })) },
            { nombre: '2025', estilo: 'comparacion', puntos: SEMANAS.map((x, i) => ({ x, y: VENTAS_ANT[i] })) },
          ]} />
      </div>
      <div class="ui-cat-caja">
        <${GraficoBarras} titulo="Noviembre fue el mejor mes de mantenimientos" descripcion="Mantenimientos realizados por mes; la marca oscura es el mismo mes de 2025"
          formato="numero" nombreSerie="2026" nombreComparacion="2025" alPulsar=${(d) => avisar(`mantenimientos de ${d.etiqueta}`)}
          datos=${['Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov'].map((m, i) => ({ etiqueta: m, valor: [31, 36, 34, 41, 44, 52][i] }))} comparacion=${[28, 30, 33, 32, 37, 40]} />
      </div>
      <div class="ui-cat-caja">
        <${GraficoBarras} titulo="El alimento en hojuelas lidera la recompra" descripcion="Productos con más recompras en los últimos 90 días" orientacion="horizontal"
          formato="numero" alPulsar=${(d) => avisar(`clientes que recompraron ${d.etiqueta}`)}
          datos=${[{ etiqueta: 'Alimento en hojuelas 100 g', valor: 86 }, { etiqueta: 'Acondicionador de agua', valor: 64 }, { etiqueta: 'Bacterias nitrificantes', valor: 41 }, { etiqueta: 'Alimento para betta', valor: 37 }, { etiqueta: 'Esponja de filtro', valor: 22 }]} />
      </div>
      <div class="ui-cat-caja">
        <${GraficoApilado} titulo="Los mensajes de servicio son la mitad del volumen" descripcion="Mensajes enviados por categoría y mes"
          formato="numero" alPulsar=${(d) => avisar(`mensajes de ${d.categoria}`)}
          categorias=${['Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']}
          series=${[{ nombre: 'Servicio', valores: [210, 236, 251, 274, 301, 118] }, { nombre: 'Seguimiento', valores: [120, 141, 162, 175, 198, 86] }, { nombre: 'Ofertas', valores: [60, 0, 88, 40, 120, 64] }, { nombre: 'Cumpleaños', valores: [18, 22, 19, 25, 21, 14] }]} />
      </div>
      <div class="ui-cat-caja">
        <${GraficoApilado} titulo="Ocho de cada diez visitas se confirman" descripcion="Estado de las visitas por técnico, últimos 30 días" orientacion="horizontal" normalizado
          categorias=${['Andrés Cantillo', 'Kelly Fontalvo', 'Óscar Linero']}
          series=${[{ nombre: 'Confirmadas', valores: [42, 31, 18] }, { nombre: 'Reprogramadas', valores: [6, 5, 4] }, { nombre: 'Canceladas', valores: [3, 2, 3] }]} />
      </div>
      <div class="ui-cat-caja">
        <${GraficoAnillo} titulo="La agenda de la semana está al 78 %" descripcion="Horas ocupadas sobre horas disponibles del equipo técnico" valor=${0.78} etiqueta="ocupada" />
      </div>
      <div class="ui-cat-caja">
        <${GraficoAnillo} titulo="WhatsApp concentra tres de cada cuatro conversaciones" descripcion="Conversaciones nuevas por canal en noviembre" formato="numero"
          alPulsar=${(p) => avisar(`conversaciones por ${p.nombre}`)}
          partes=${[{ nombre: 'WhatsApp', valor: 412 }, { nombre: 'Instagram', valor: 86 }, { nombre: 'Messenger', valor: 31 }, { nombre: 'Llamadas', valor: 24 }]} />
      </div>
      <div class="ui-cat-caja ui-cat-caja--ancha">
        <${GraficoEmbudo} titulo="La mitad de quienes compran un kit vuelve en 90 días" descripcion="Clientes con kit completo vendido entre junio y agosto de 2026"
          alPulsar=${(p) => avisar(p.etiqueta.toLowerCase())}
          pasos=${[{ etiqueta: 'Compraron un kit completo', valor: 184 }, { etiqueta: 'Recibieron el acompañamiento', valor: 171 }, { etiqueta: 'Respondieron al menos un mensaje', valor: 128 }, { etiqueta: 'Agendaron su mantenimiento incluido', valor: 109 }, { etiqueta: 'Volvieron a comprar', valor: 93 }]} />
      </div>
      <div class="ui-cat-caja">
        <${MapaCalor} titulo="Los sábados al mediodía llegan más conversaciones" descripcion="Conversaciones nuevas por día y hora, promedio de noviembre"
          filas=${dias} columnas=${horas} valores=${calor} nombreValor="Conversaciones" alPulsarCelda=${(f, c) => avisar(`conversaciones del ${f} a las ${c}`)} />
      </div>
      <div class="ui-cat-caja">
        <${GraficoCohortes} titulo="La cohorte de septiembre retiene mejor" descripcion="Clientes que siguen comprando por mes desde su primera compra"
          alPulsarCelda=${(c, m) => avisar(`cohorte de ${c.etiqueta}, mes ${m}`)}
          cohortes=${[
            { etiqueta: 'Jun 2026', tamano: 62, retencion: [1, 0.48, 0.39, 0.33, 0.3, 0.27] },
            { etiqueta: 'Jul 2026', tamano: 71, retencion: [1, 0.51, 0.41, 0.36, 0.31] },
            { etiqueta: 'Ago 2026', tamano: 58, retencion: [1, 0.46, 0.4, 0.34] },
            { etiqueta: 'Sep 2026', tamano: 80, retencion: [1, 0.58, 0.47] },
            { etiqueta: 'Oct 2026', tamano: 77, retencion: [1, 0.53] },
            { etiqueta: 'Nov 2026', tamano: 69, retencion: [1] },
          ]} />
      </div>
      <div class="ui-cat-caja">
        <${GraficoLineas} titulo="Cargando el gráfico" cargando series=${[]} />
      </div>
      <div class="ui-cat-caja">
        <${GraficoBarras} titulo="Ventas por vendedor" datos=${[]} sinDatos="No hay ventas leídas en este periodo. Revisa la conexión con el sistema de ventas." />
      </div>
      <div class="ui-cat-caja">
        <p class="ui-cat-muestra__nombre">Minigráficos</p>
        <div class="ui-cat-mini">
          <span>Recompra</span><${Minigrafico} serie=${[0.24, 0.26, 0.25, 0.28, 0.27, 0.3, 0.31]} etiqueta="Recompra en aumento" />
          <span>Sin responder</span><${Minigrafico} serie=${[3, 2, 4, 3, 5, 6, 7]} tono="aviso" etiqueta="Conversaciones sin responder en aumento" />
        </div>
      </div>
    </div>
  </${Seccion}>`;
}

function Iconos() {
  const dominio = ['pecera', 'pez', 'planta', 'filtro', 'gota', 'termometro', 'whatsapp'];
  const comunes = ['house', 'message-square', 'users', 'calendar-days', 'git-branch', 'megaphone', 'chart-line', 'plug', 'settings', 'bell', 'search', 'shopping-bag', 'wrench', 'clipboard-check', 'ticket-percent', 'gift', 'cake', 'refresh-cw', 'circle-check', 'triangle-alert'];
  const Celda = (n) => html`<li><${Icono} nombre=${n} tamano=${24} /><span>${n}</span></li>`;
  return html`<${Seccion} id="iconos" titulo="Iconos" texto="Trazo de 1,75 px sobre rejilla de 24 px. Los de dominio se dibujaron para la tienda; el resto viene de Lucide, copiado sin cambios.">
    <${Muestra} nombre="Dominio"><ul class="ui-cat-iconos">${dominio.map(Celda)}</ul></${Muestra}>
    <${Muestra} nombre="Interfaz"><ul class="ui-cat-iconos">${comunes.map(Celda)}</ul></${Muestra}>
  </${Seccion}>`;
}

export default function Catalogo() {
  return html`<div class="ui-cat">
    <header class="ui-cat__cabecera">
      <div>
        <h1>Componentes</h1>
        <p class="ui-cat__intro">Kit de interfaz «Agua clara» de MR. PEZ: superficies neutras, Laguna para la acción y Coral solo como identidad. Cada pieza se muestra en sus estados con datos ficticios.</p>
      </div>
    </header>
    <div class="ui-cat__cuerpo">
      <nav class="ui-cat__indice" aria-label="Secciones del catálogo">
        <ul>${SECCIONES.map(([id, t]) => html`<li><a href=${'#cat-' + id} onClick=${(e) => { e.preventDefault(); document.getElementById('cat-' + id)?.scrollIntoView({ block: 'start' }); }}>${t}</a></li>`)}</ul>
      </nav>
      <div class="ui-cat__secciones">
        <${Acciones} /><${Campos} /><${Seleccion} /><${Identidad} /><${Indicadores} /><${Tarjetas} /><${Tablas} />
        <${Navegacion} /><${Avisos} /><${Capas} /><${Vacios} /><${Nivel} /><${Conversacion} /><${Cliente} /><${Graficos} /><${Iconos} />
      </div>
    </div>
  </div>`;
}
