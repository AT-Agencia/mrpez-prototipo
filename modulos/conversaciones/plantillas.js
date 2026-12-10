// @ts-check
/**
 * `#/ajustes/plantillas` (PV-11): biblioteca de plantillas de WhatsApp. Cada una con su categoría
 * (utilidad o publicidad), variables, vista previa en burbuja, estado de aprobación y edición.
 * Crear o cambiar el contenido la deja en borrador; enviarla a revisión la pone «en revisión» y la
 * respuesta de WhatsApp llega con el reloj de la tienda.
 */
import { html } from '../../app/html.js';
import { useState } from 'preact/hooks';
import { usarConsulta, api } from '../../app/api.js';
import { usarEstilos } from '../../app/estilos.js';
import { formatoFecha, formatoNumero } from '../../nucleo/formato.js';
import { rellenarVariables } from '../../nucleo/texto.js';
import {
  Boton, Campo, Selector, Segmentado, Chip, Tabla, Panel, Aviso, Vacio, Esqueleto, SegunConsulta, Burbuja, ParesValor, notificar,
} from '../../ui/index.js';
import { MarcoAjustes } from '../ajustes/comun.js';
import { puedo, momento } from './comun.js';

usarEstilos(import.meta.url, './conversaciones.css');

export const ESTADOS_PLANTILLA = {
  borrador: { etiqueta: 'Borrador', tono: 'neutro', icono: 'pencil' },
  'en-revision': { etiqueta: 'En revisión', tono: 'info', icono: 'clock' },
  aprobada: { etiqueta: 'Aprobada', tono: 'exito', icono: 'circle-check' },
  recategorizada: { etiqueta: 'Aprobada como publicidad', tono: 'aviso', icono: 'circle-alert' },
  rechazada: { etiqueta: 'Rechazada', tono: 'peligro', icono: 'circle-x' },
  pausada: { etiqueta: 'Pausada por WhatsApp', tono: 'aviso', icono: 'circle-pause' },
};
const CATEGORIA = { utilidad: 'Utilidad', marketing: 'Publicidad' };
const EJEMPLO = { nombre: 'Laura', tienda: 'la tienda', fecha: '12 de diciembre', hora: '10:00 a. m.', producto: 'filtro', enlace: 'enlace' };
const VACIA = { nombre: '', categoria: 'utilidad', cuerpo: '', pie: '', encabezado: '', botones: [] };

/** Vista previa en burbuja con datos de ejemplo. @param {{p: any}} props */
function Vista({ p }) {
  const { texto } = rellenarVariables(p.cuerpo, EJEMPLO);
  const cuerpo = [p.encabezado?.valor ?? (typeof p.encabezado === 'string' ? p.encabezado : ''), texto, p.pie].filter(Boolean).join('\n\n');
  return html`<div class="conv-pla-vista" aria-label="Vista previa">
    <p class="conv-pla-vista__titulo">Así lo verá el cliente (con datos de ejemplo)</p>
    <${Burbuja} vista="cliente" mensaje=${{ id: 'vista', direccion: 'saliente', canal: 'whatsapp', tipo: 'texto', cuerpo: cuerpo || 'Escribe el texto del mensaje.', botones: (p.botones || []).filter((b) => b.texto) }} />
  </div>`;
}

/** Editor de una plantilla nueva o existente. @param {{p: any|null, alCerrar: () => void, alGuardar: () => void}} props */
function Editor({ p, alCerrar, alGuardar }) {
  const [f, setF] = useState(() => (p ? { ...p, encabezado: p.encabezado?.valor ?? '', pie: p.pie ?? '', botones: (p.botones || []).map((b) => ({ ...b })) } : { ...VACIA }));
  const [error, setError] = useState(/** @type {string|null} */ (null));
  const [enCurso, setEnCurso] = useState('');
  const poner = (/** @type {string} */ k, /** @type {any} */ v) => { setF((x) => ({ ...x, [k]: v })); setError(null); };
  const ponerBoton = (/** @type {number} */ i, /** @type {string} */ k, /** @type {any} */ v) => poner('botones', f.botones.map((b, j) => (j === i ? { ...b, [k]: v } : b)));
  const enUso = p && (p.estadoAprobacion === 'aprobada' || p.estadoAprobacion === 'recategorizada') && p.usos > 0;

  const guardar = async (/** @type {boolean} */ revisar) => {
    setEnCurso(revisar ? 'revisar' : 'guardar');
    const plantilla = { id: p?.id, nombre: f.nombre, categoria: f.categoria, cuerpo: f.cuerpo, pie: f.pie, encabezado: f.encabezado ? { tipo: 'texto', valor: f.encabezado } : null, botones: f.botones };
    const r = await api.plantillas.guardar({ plantilla, version: p?.version });
    if (!r.ok) { setEnCurso(''); setError(r.error.mensaje); return; }
    if (revisar && r.datos.estadoAprobacion !== 'en-revision') {
      const r2 = await api.plantillas.enviarARevision({ id: r.datos.id });
      setEnCurso('');
      if (!r2.ok) { setError(r2.error.mensaje); return; }
      notificar({ tono: 'exito', texto: `«${r.datos.nombre}» está en revisión. WhatsApp suele responder en una o dos horas.` });
    } else {
      setEnCurso('');
      notificar({ tono: 'exito', texto: r.datos.estadoAprobacion === 'borrador' ? `«${r.datos.nombre}» quedó guardada como borrador.` : 'Nombre actualizado.' });
    }
    alGuardar();
  };

  return html`<${Panel} abierto ancho=${560} titulo=${p ? `Editar «${p.nombre}»` : 'Nueva plantilla'} alCerrar=${alCerrar}
    subtitulo=${p ? `Edición ${p.edicion ?? 1}` : 'Queda en borrador hasta que la envíes a revisión.'}
    pie=${html`<div class="conv-pla-pie">
      <${Boton} variante="discreto" alPulsar=${alCerrar}>Cancelar</${Boton}>
      <${Boton} variante="secundario" cargando=${enCurso === 'guardar'} alPulsar=${() => guardar(false)}>Guardar borrador</${Boton}>
      <${Boton} variante="principal" icono="send" cargando=${enCurso === 'revisar'} alPulsar=${() => guardar(true)}>Enviar a revisión</${Boton}>
    </div>`}>
    <form class="conv-pla-editor" onSubmit=${(e) => { e.preventDefault(); guardar(false); }}>
      ${error && html`<${Aviso} tono="peligro">${error}</${Aviso}>`}
      ${enUso && html`<${Aviso} tono="aviso" titulo="Esta plantilla está en uso">
        Si cambias el texto, la categoría o los botones, vuelve a borrador y hay que aprobarla de nuevo. Mientras tanto, los envíos que la usan esperan la aprobación.
      </${Aviso}>`}
      <${Campo} etiqueta="Nombre interno" valor=${f.nombre} alCambiar=${(v) => poner('nombre', v)} requerido maxlength="60" ayuda="Solo lo ve el equipo." />
      <div>
        <p class="conv-pla-vista__titulo" id="conv-pla-categoria">Categoría</p>
        <${Segmentado} etiqueta="Categoría" valor=${f.categoria} alCambiar=${(v) => poner('categoria', v)}
          opciones=${[{ valor: 'utilidad', etiqueta: 'Utilidad' }, { valor: 'marketing', etiqueta: 'Publicidad' }]} />
        <p class="conv-ayuda">${f.categoria === 'utilidad' ? 'Avisos de servicio, citas y seguimiento de compras. Si el texto promociona algo, WhatsApp la aprueba como publicidad.' : 'Ofertas y novedades. Solo llega a quien autorizó promociones y en el horario permitido.'}</p>
      </div>
      <${Campo} etiqueta="Encabezado (opcional)" valor=${f.encabezado} alCambiar=${(v) => poner('encabezado', v)} maxlength="60" />
      <${Campo} etiqueta="Texto del mensaje" tipo="area" filas=${6} valor=${f.cuerpo} alCambiar=${(v) => poner('cuerpo', v)} requerido maxlength="1024"
        ayuda="Usa variables entre llaves dobles, por ejemplo {{nombre}}. No empieces ni termines el texto con una variable." />
      <${Campo} etiqueta="Pie (opcional)" valor=${f.pie} alCambiar=${(v) => poner('pie', v)} maxlength="60" />
      <div class="conv-pla-botones">
        <p class="conv-pla-vista__titulo">Botones (hasta 3)</p>
        ${f.botones.map((b, i) => html`<div class=${b.tipo === 'enlace' ? 'conv-pla-boton conv-pla-boton--enlace' : 'conv-pla-boton'} key=${i}>
          <${Selector} etiqueta="Tipo" valor=${b.tipo} alCambiar=${(v) => ponerBoton(i, 'tipo', v)} opciones=${[{ valor: 'respuesta', etiqueta: 'Respuesta rápida' }, { valor: 'enlace', etiqueta: 'Enlace' }]} />
          <${Campo} etiqueta="Texto del botón" valor=${b.texto} alCambiar=${(v) => ponerBoton(i, 'texto', v)} maxlength="25" />
          ${b.tipo === 'enlace' && html`<${Campo} etiqueta="Enlace" valor=${b.valor ?? ''} alCambiar=${(v) => ponerBoton(i, 'valor', v)} marcador="/p/..." />`}
          <${Boton} variante="discreto" soloIcono icono="trash-2" etiqueta=${`Quitar el botón ${i + 1}`} alPulsar=${() => poner('botones', f.botones.filter((_, j) => j !== i))} />
        </div>`)}
        ${f.botones.length < 3 && html`<div><${Boton} variante="secundario" tamano="sm" icono="plus" alPulsar=${() => poner('botones', [...f.botones, { tipo: 'respuesta', texto: '' }])}>Añadir botón</${Boton}></div>`}
      </div>
      <${Vista} p=${{ ...f, encabezado: f.encabezado }} />
    </form>
  </${Panel}>`;
}

/** Detalle de solo lectura con acciones. @param {{id: string, alCerrar: () => void, alEditar: (p: any) => void}} props */
function Detalle({ id, alCerrar, alEditar }) {
  const consulta = usarConsulta('plantillas.obtener', { id });
  const [enCurso, setEnCurso] = useState(false);
  const p = consulta.datos.value;
  const editar = puedo('plantillas.editar');
  const revisar = async () => {
    setEnCurso(true);
    const r = await api.plantillas.enviarARevision({ id });
    setEnCurso(false);
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return; }
    notificar({ tono: 'exito', texto: 'Enviada a revisión. WhatsApp suele responder en una o dos horas.' });
  };
  const e = p ? ESTADOS_PLANTILLA[p.estadoAprobacion] ?? ESTADOS_PLANTILLA.borrador : null;
  const puedeRevisar = p && ['borrador', 'rechazada', 'pausada'].includes(p.estadoAprobacion);
  return html`<${Panel} abierto ancho=${520} titulo=${p?.nombre ?? 'Plantilla'} alCerrar=${alCerrar}
    subtitulo=${p ? `${CATEGORIA[p.categoria] ?? p.categoria} · edición ${p.edicion}` : undefined}
    pie=${p && editar ? html`<div class="conv-pla-pie">
      <${Boton} variante="secundario" icono="pencil" alPulsar=${() => alEditar(p)}>Editar</${Boton}>
      ${puedeRevisar && html`<${Boton} variante="principal" icono="send" cargando=${enCurso} alPulsar=${revisar}>Enviar a revisión</${Boton}>`}
    </div>` : undefined}>
    <${SegunConsulta} consulta=${consulta} esqueleto=${html`<${Esqueleto} forma="texto" filas=${6} />`}>
      ${() => html`<div class="conv-pla-detalle">
        <p><${Chip} tono=${e.tono} icono=${e.icono}>${e.etiqueta}</${Chip}></p>
        ${p.estadoAprobacion === 'en-revision' && html`<${Aviso} tono="info" titulo="WhatsApp la está revisando">
          ${p.respuestaEsperadaEn ? `La respuesta llega ${momento(p.respuestaEsperadaEn)}, aproximadamente.` : 'La respuesta suele llegar en una o dos horas.'}
        </${Aviso}>`}
        ${p.motivoRechazo && html`<${Aviso} tono=${p.estadoAprobacion === 'rechazada' ? 'peligro' : 'aviso'} titulo=${p.estadoAprobacion === 'rechazada' ? 'Motivo del rechazo' : 'Nota de WhatsApp'}>${p.motivoRechazo}</${Aviso}>`}
        <${Vista} p=${p} />
        <${ParesValor} pares=${[
          { etiqueta: 'Variables', valor: p.variables?.length ? p.variables.map((v) => `{{${v}}}`).join(', ') : 'Sin variables' },
          { etiqueta: 'Envíos', valor: formatoNumero(p.usos) },
          { etiqueta: 'Último envío', valor: p.ultimoUso ? formatoFecha(p.ultimoUso) : 'Nunca' },
          { etiqueta: 'Calidad en WhatsApp', valor: { alta: 'Alta', media: 'Media', baja: 'Baja' }[p.calidad] ?? 'Sin datos todavía' },
        ]} />
      </div>`}
    </${SegunConsulta}>
  </${Panel}>`;
}

export default function Plantillas() {
  const [texto, setTexto] = useState('');
  const [estado, setEstado] = useState('');
  const [categoria, setCategoria] = useState('');
  const [abierta, setAbierta] = useState(/** @type {string|null} */ (null));
  const [editando, setEditando] = useState(/** @type {any} */ (undefined));
  const consulta = usarConsulta('plantillas.listar', { filtro: { texto: texto.trim() || undefined, estado: estado || undefined, categoria: categoria || undefined } });
  const editar = puedo('plantillas.editar');
  const hayFiltros = !!(texto || estado || categoria);

  const columnas = [
    { clave: 'nombre', titulo: 'Plantilla', principal: true, render: (p) => html`<span class="conv-pla-nombre"><strong>${p.nombre}</strong><span>${p.cuerpo}</span></span>` },
    { clave: 'categoria', titulo: 'Categoría', render: (p) => CATEGORIA[p.categoria] ?? p.categoria },
    { clave: 'estado', titulo: 'Estado', render: (p) => { const e = ESTADOS_PLANTILLA[p.estadoAprobacion] ?? ESTADOS_PLANTILLA.borrador; return html`<${Chip} tono=${e.tono} icono=${e.icono}>${e.etiqueta}</${Chip}>`; } },
    { clave: 'edicion', titulo: 'Edición', alinear: 'der', ocultarEnMovil: true, render: (p) => formatoNumero(p.edicion) },
    { clave: 'usos', titulo: 'Envíos', alinear: 'der', ocultarEnMovil: true, render: (p) => formatoNumero(p.usos) },
    { clave: 'ultimoUso', titulo: 'Último envío', ocultarEnMovil: true, render: (p) => (p.ultimoUso ? formatoFecha(p.ultimoUso) : 'Nunca') },
  ];

  return html`<${MarcoAjustes} activa="plantillas" titulo="Plantillas de WhatsApp" ancho="amplio"
    descripcion="Fuera de la ventana de 24 horas solo se puede escribir con una plantilla aprobada por WhatsApp. Cambiar el contenido la devuelve a revisión."
    acciones=${editar ? html`<${Boton} variante="principal" icono="plus" alPulsar=${() => setEditando(null)}>Nueva plantilla</${Boton}>` : undefined}>
    ${!editar && html`<${Aviso} tono="info">Puedes consultar las plantillas. Crearlas y editarlas corresponde a Administración.</${Aviso}>`}
    <div class="conv-pla-filtros">
      <div class="conv-pla-filtros__buscar"><${Campo} etiqueta="Buscar plantilla" etiquetaOculta tipo="buscar" valor=${texto} alCambiar=${setTexto} marcador="Nombre o texto" /></div>
      <${Selector} etiqueta="Estado" etiquetaOculta valor=${estado} alCambiar=${setEstado}
        opciones=${[{ valor: '', etiqueta: 'Todos los estados' }, ...Object.entries(ESTADOS_PLANTILLA).map(([valor, e]) => ({ valor, etiqueta: e.etiqueta }))]} />
      <${Selector} etiqueta="Categoría" etiquetaOculta valor=${categoria} alCambiar=${setCategoria}
        opciones=${[{ valor: '', etiqueta: 'Todas las categorías' }, { valor: 'utilidad', etiqueta: 'Utilidad' }, { valor: 'marketing', etiqueta: 'Publicidad' }]} />
    </div>
    <${SegunConsulta} consulta=${consulta} esqueleto=${html`<${Esqueleto} forma="tabla" filas=${8} />`}
      vacio=${hayFiltros
        ? html`<${Vacio} ilustracion="burbujas" titulo="Ninguna plantilla coincide" texto="Prueba con otro texto o quita los filtros." accion=${{ etiqueta: 'Quitar filtros', alPulsar: () => { setTexto(''); setEstado(''); setCategoria(''); } }} />`
        : html`<${Vacio} ilustracion="burbujas" titulo="Todavía no hay plantillas" texto="Crea la primera para poder escribir a los clientes fuera de la ventana de 24 horas."
            accion=${editar ? { etiqueta: 'Nueva plantilla', alPulsar: () => setEditando(null) } : undefined} />`}>
      ${(d) => html`<${Tabla} etiqueta="Plantillas de WhatsApp" columnas=${columnas} filas=${d.elementos} claveFila=${(p) => p.id} alPulsarFila=${(p) => setAbierta(p.id)} />`}
    </${SegunConsulta}>
    ${abierta && editando === undefined && html`<${Detalle} id=${abierta} alCerrar=${() => setAbierta(null)} alEditar=${(p) => setEditando(p)} />`}
    ${editando !== undefined && html`<${Editor} p=${editando} alCerrar=${() => setEditando(undefined)} alGuardar=${() => { setEditando(undefined); consulta.recargar(); }} />`}
  </${MarcoAjustes}>`;
}
