// @ts-check
/**
 * Carga manual de informes (PV-17): respaldo cuando la lectura automática no llega. Elegir archivos,
 * validar columnas, ver una muestra y confirmar. El servidor vuelve a validar y concilia.
 */
import { html } from '../../app/html.js';
import { useState, useRef } from 'preact/hooks';
import { api } from '../../app/api.js';
import { navegar } from '../../app/enrutador.js';
import { formatoNumero, formatoPesos, pluralizar } from '../../nucleo/formato.js';
import { Boton, Panel, Aviso, Chip, Tabla, ParesValor, Icono, notificar } from '../../ui/index.js';
import { leerCsv, reconocer, descargarTexto, aCsv } from './comun.js';

const EJEMPLOS = ['ejemplo-ventas.csv', 'ejemplo-terceros.csv'];

/** @param {{abierto: boolean, alCerrar: () => void, informes: Record<string, any>}} p */
export function PanelCarga({ abierto, alCerrar, informes }) {
  const entrada = useRef(/** @type {HTMLInputElement|null} */ (null));
  const [archivos, setArchivos] = useState(/** @type {{nombre:string, contenido:string}[]} */ ([]));
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState(/** @type {any} */ (null));
  const [errorLectura, setErrorLectura] = useState(/** @type {string|null} */ (null));

  const analizados = archivos.map((a) => {
    const { encabezados, filas } = leerCsv(a.contenido);
    const r = reconocer(encabezados, informes);
    return { ...a, encabezados, filas, tipo: r?.tipo ?? null, nombreTipo: r?.nombre ?? null, faltantes: r?.faltantes ?? [] };
  });
  const problemas = [];
  for (const a of analizados) {
    if (!a.tipo) problemas.push(`${a.nombre}: no se parece a ningún informe del sistema de ventas.`);
    else if (a.faltantes.length) problemas.push(`${a.nombre}: faltan las columnas ${a.faltantes.join(', ')}.`);
    else if (!a.filas.length) problemas.push(`${a.nombre}: no trae filas.`);
  }
  if (analizados.some((a) => a.tipo === 'terceros') && !analizados.some((a) => a.tipo === 'ventas')) problemas.push('El informe de terceros se carga junto con el de ventas del mismo corte.');
  const ventas = analizados.find((a) => a.tipo === 'ventas');

  function reiniciar() { setArchivos([]); setResultado(null); setErrorLectura(null); if (entrada.current) entrada.current.value = ''; }
  function cerrar() { reiniciar(); alCerrar(); }

  async function elegir(/** @type {Event} */ e) {
    const lista = [.../** @type {HTMLInputElement} */ (e.target).files ?? []];
    setResultado(null);
    setErrorLectura(null);
    try {
      const leidos = await Promise.all(lista.map(async (f) => ({ nombre: f.name, contenido: await f.text() })));
      setArchivos(leidos);
    } catch {
      setErrorLectura('No se pudieron leer los archivos. Revisa que sean CSV exportados del sistema de ventas.');
    }
  }

  async function usarEjemplos() {
    setResultado(null);
    setErrorLectura(null);
    try {
      const leidos = await Promise.all(EJEMPLOS.map(async (n) => {
        const r = await fetch(new URL(`./${n}`, import.meta.url));
        if (!r.ok) throw new Error(n);
        return { nombre: n, contenido: await r.text() };
      }));
      setArchivos(leidos);
    } catch {
      setErrorLectura('No se encontraron los archivos de ejemplo.');
    }
  }

  async function confirmar() {
    setEnviando(true);
    const r = await api.conexiones.cargarArchivos({ archivos: archivos.map(({ nombre, contenido }) => ({ nombre, contenido })) });
    setEnviando(false);
    if (!r.ok) { notificar({ tono: 'error', texto: r.error?.mensaje || 'No se pudo cargar.' }); return; }
    setResultado(r.datos);
    notificar({ tono: 'exito', texto: r.datos.creados ? `Carga lista: ${pluralizar(r.datos.creados, 'documento nuevo', 'documentos nuevos')}.` : 'Carga lista: no había documentos nuevos.' });
  }

  function plantilla() {
    const def = informes?.ventas;
    if (!def) return;
    descargarTexto('plantilla-ventas.csv', aCsv(def.columnas, []));
  }

  const pie = resultado
    ? html`<${Boton} variante="secundario" alPulsar=${reiniciar}>Cargar otros</${Boton}>
        <${Boton} variante="principal" alPulsar=${() => { const id = resultado.id; cerrar(); navegar(`/conexiones/ventas?pestana=historial&sinc=${id}`); }}>Ver en el historial</${Boton}>`
    : html`<${Boton} variante="discreto" alPulsar=${cerrar}>Cancelar</${Boton}>
        <${Boton} variante="principal" icono="upload" cargando=${enviando} deshabilitado=${!archivos.length || problemas.length > 0} alPulsar=${confirmar}>
          ${archivos.length ? `Cargar ${pluralizar(archivos.length, 'archivo')}` : 'Cargar'}</${Boton}>`;

  return html`<${Panel} abierto=${abierto} titulo="Cargar informes a mano" ancho=${640} alCerrar=${cerrar}
    subtitulo="Para cuando un corte no llegó a la carpeta. Sube el informe de ventas y, si lo tienes, el de terceros del mismo corte." pie=${pie}>
    <div class="cnx-panel">
      ${!resultado && html`
        <div class="cnx-carga__acciones">
          <input ref=${entrada} id="cnx-archivos" class="sr-only" type="file" accept=".csv,text/csv" multiple onChange=${elegir} tabindex="-1" aria-hidden="true" />
          <${Boton} variante="secundario" icono="file-spreadsheet" alPulsar=${() => entrada.current?.click()}>Elegir archivos</${Boton}>
          <${Boton} variante="discreto" icono="files" alPulsar=${usarEjemplos}>Usar archivos de ejemplo</${Boton}>
          <${Boton} variante="discreto" icono="download" alPulsar=${plantilla}>Descargar plantilla</${Boton}>
        </div>
        ${errorLectura && html`<${Aviso} tono="peligro">${errorLectura}</${Aviso}>`}
        ${!archivos.length && !errorLectura && html`<p class="cnx-texto-suave">Archivos CSV con separador punto y coma o coma. Se revisan las columnas antes de cargar nada.</p>`}
        ${analizados.length > 0 && html`<ul class="cnx-carga__archivos" aria-label="Archivos elegidos">
          ${analizados.map((a) => html`<li class="cnx-carga__archivo">
            <${Icono} nombre="file-spreadsheet" tamano=${20} />
            <div class="cnx-carga__datos">
              <strong>${a.nombre}</strong>
              <span class="cnx-texto-suave">${a.nombreTipo ? `${a.nombreTipo} · ${pluralizar(a.filas.length, 'fila')}` : 'Formato no reconocido'}</span>
            </div>
            ${!a.tipo || a.faltantes.length || !a.filas.length
              ? html`<${Chip} tono="peligro" icono="circle-x">Revisar</${Chip}>`
              : html`<${Chip} tono="exito" icono="circle-check">Columnas correctas</${Chip}>`}
          </li>`)}
        </ul>`}
        ${problemas.length > 0 && html`<${Aviso} tono="peligro" titulo="No se puede cargar todavía"><ul class="cnx-problemas">${problemas.map((p) => html`<li>${p}</li>`)}</ul></${Aviso}>`}
        ${ventas && !problemas.length && html`<section>
          <h3 class="cnx-subtitulo">Muestra de ventas</h3>
          <${Tabla} etiqueta="Primeras filas del informe de ventas" claveFila=${(f) => `${f.documento}-${f.codigo_producto}-${f.__i}`}
            filas=${ventas.filas.slice(0, 6).map((f, i) => ({ ...f, __i: i }))} columnas=${[
              { clave: 'documento', titulo: 'Documento', principal: true },
              { clave: 'nombre_tercero', titulo: 'Cliente' },
              { clave: 'codigo_producto', titulo: 'Producto', ocultarEnMovil: true, render: (f) => f.producto || f.codigo_producto },
              { clave: 'cantidad', titulo: 'Cant.', alinear: 'der', ocultarEnMovil: true },
              { clave: 'total_linea', titulo: 'Total', alinear: 'der', render: (f) => formatoPesos(Number(f.total_linea) || 0) },
            ]} />
          ${ventas.filas.length > 6 && html`<p class="cnx-texto-suave">Y ${pluralizar(ventas.filas.length - 6, 'fila más', 'filas más')}.</p>`}
        </section>`}
      `}
      ${resultado && html`
        <${Aviso} tono=${resultado.estado === 'completa' ? 'exito' : 'aviso'} titulo=${resultado.estado === 'completa' ? 'Carga completa' : 'Carga lista, con avisos'}>
          ${resultado.repetidos && !resultado.creados ? 'Esos documentos ya estaban registrados; no se duplicó nada.' : 'Las compras ya están en la hoja de vida de cada cliente.'}
        </${Aviso}>
        <${ParesValor} columnas=${2} pares=${[
          { etiqueta: 'Documentos leídos', valor: formatoNumero(resultado.leidos) },
          { etiqueta: 'Creados', valor: formatoNumero(resultado.creados) },
          { etiqueta: 'Actualizados', valor: formatoNumero(resultado.actualizados) },
          { etiqueta: 'Ya estaban', valor: formatoNumero(resultado.repetidos ?? 0) },
          { etiqueta: 'Rechazados', valor: formatoNumero(resultado.rechazados?.length ?? 0) },
          { etiqueta: 'Para revisar', valor: formatoNumero(resultado.casos?.length ?? 0) },
        ]} />
        ${resultado.rechazados?.length > 0 && html`<ul class="cnx-lista-simple cnx-lista-simple--rechazos">${resultado.rechazados.map((r) => html`<li><span>${r.fila ? `Fila ${r.fila}` : 'General'}</span><span>${r.causa}</span></li>`)}</ul>`}
        ${resultado.casos?.length > 0 && html`<${Aviso} tono="info" accion=${{ etiqueta: 'Abrir revisión', href: '#/clientes/revisar' }}>
          ${pluralizar(resultado.casos.length, 'dato quedó', 'datos quedaron')} para confirmar en Revisión de datos.</${Aviso}>`}
      `}
    </div>
  </${Panel}>`;
}
