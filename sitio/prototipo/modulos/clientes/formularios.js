// @ts-check
/**
 * Formularios de Clientes (PV-10): alta en mostrador con autorizaciones y venta opcional,
 * nota con menciones y tarea sobre el cliente.
 */
import { html } from '../../app/html.js';
import { useState, useRef } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { navegar } from '../../app/enrutador.js';
import { formatoPesos } from '../../nucleo/formato.js';
import { Boton, Campo, Selector, Casilla, Dialogo, Aviso, Chip, Icono, notificar } from '../../ui/index.js';
import { MESES } from './comun.js';

const OPCIONES_MES = [{ valor: '', etiqueta: 'Sin dato' }, ...MESES.map((m, i) => ({ valor: String(i + 1), etiqueta: m[0].toUpperCase() + m.slice(1) }))];

/**
 * Alta manual de cliente en mostrador: datos mínimos, autorizaciones por propósito y, si compró,
 * los productos de la venta.
 * @param {{abierto: boolean, alCerrar: () => void, conVenta?: boolean}} p
 */
export function DialogoNuevoCliente({ abierto, alCerrar, conVenta = false }) {
  const vacio = { nombre: '', telefono: '', documento: '', barrio: '', dia: '', mes: '', servicio: true, promociones: false, factura: '' };
  const [f, setF] = useState(vacio);
  const [venta, setVenta] = useState(conVenta);
  const [lineas, setLineas] = useState(/** @type {{producto:any, cantidad:number}[]} */ ([]));
  const [busqueda, setBusqueda] = useState('');
  const [errores, setErrores] = useState(/** @type {Record<string,string>} */ ({}));
  const [general, setGeneral] = useState(/** @type {string|null} */ (null));
  const [enCurso, setEnCurso] = useState(false);
  const productos = usarConsulta('catalogo.productos', { filtro: { texto: busqueda || undefined }, porPagina: 6 });
  const poner = (k, v) => { setF((x) => ({ ...x, [k]: v })); setErrores((e) => ({ ...e, [k]: undefined })); setGeneral(null); };
  const cerrar = () => { setF(vacio); setLineas([]); setErrores({}); setGeneral(null); setBusqueda(''); setVenta(conVenta); alCerrar(); };

  const agregar = (p) => setLineas((ls) => ls.some((l) => l.producto.id === p.id)
    ? ls.map((l) => (l.producto.id === p.id ? { ...l, cantidad: l.cantidad + 1 } : l))
    : [...ls, { producto: p, cantidad: 1 }]);
  const total = lineas.reduce((s, l) => s + l.producto.precio * l.cantidad, 0);

  const guardar = async () => {
    const local = {};
    if (f.nombre.trim().length < 3) local.nombre = 'Escribe el nombre completo.';
    if (!f.telefono.trim() && !f.documento.trim()) local.telefono = 'Escribe al menos el celular o el documento.';
    if (venta && !lineas.length) local.productos = 'Agrega los productos que compró.';
    if (Object.keys(local).length) { setErrores(local); return; }
    setEnCurso(true);
    const datos = {
      nombre: f.nombre, telefono: f.telefono || undefined, documento: f.documento || undefined, barrio: f.barrio || undefined,
      cumpleanos: f.dia && f.mes ? { dia: Number(f.dia), mes: Number(f.mes) } : undefined,
    };
    const consentimientos = {
      servicio: f.servicio ? { estado: 'otorgado', evidencia: 'Autorizó en caja' } : null,
      promociones: f.promociones ? { estado: 'otorgado', evidencia: 'Autorizó en caja' } : null,
    };
    const r = venta
      ? await api.clientes.registrarVentaMostrador({ cliente: datos, consentimientos, documento: f.factura || undefined, productos: lineas.map((l) => ({ productoId: l.producto.id, cantidad: l.cantidad })) })
      : await api.clientes.crear({ ...datos, consentimientos, origen: 'mostrador' });
    setEnCurso(false);
    if (!r.ok) {
      const campo = r.error.detalles?.campo;
      if (campo && campo !== 'cumpleanos') setErrores({ [campo]: r.error.mensaje }); else setGeneral(r.error.mensaje);
      return;
    }
    const cliente = venta ? r.datos.cliente : r.datos;
    notificar({ tono: 'exito', texto: venta ? `Venta registrada a ${cliente.nombre}.` : `${cliente.nombre} quedó registrado.` });
    cerrar();
    navegar(`/clientes/${cliente.id}`);
  };

  return html`<${Dialogo} abierto=${abierto} titulo="Nuevo cliente" alCerrar=${cerrar}
    descripcion="Regístralo en mostrador. Pregúntale qué mensajes quiere recibir y marca solo lo que autorice."
    acciones=${[
      { etiqueta: 'Cancelar', variante: 'discreto', alPulsar: cerrar },
      { etiqueta: venta ? 'Registrar cliente y venta' : 'Registrar cliente', variante: 'principal', alPulsar: guardar, cargando: enCurso },
    ]}>
    <form class="cli-form" onSubmit=${(e) => { e.preventDefault(); guardar(); }} data-prueba="form-nuevo-cliente">
      ${general && html`<${Aviso} tono="peligro">${general}</${Aviso}>`}
      <${Campo} etiqueta="Nombre y apellido" valor=${f.nombre} alCambiar=${(v) => poner('nombre', v)} error=${errores.nombre} requerido autocomplete="off" />
      <div class="cli-form__fila">
        <${Campo} etiqueta="Celular" tipo="telefono" valor=${f.telefono} alCambiar=${(v) => poner('telefono', v)} error=${errores.telefono}
          ayuda="Para WhatsApp. 10 dígitos." />
        <${Campo} etiqueta="Documento" valor=${f.documento} alCambiar=${(v) => poner('documento', v)} error=${errores.documento}
          ayuda="Cédula o NIT, si lo da." />
      </div>
      <div class="cli-form__fila">
        <${Campo} etiqueta="Barrio" valor=${f.barrio} alCambiar=${(v) => poner('barrio', v)} ayuda="Sirve para saber si lo cubren las visitas." />
        <div class="cli-form__cumple">
          <${Campo} etiqueta="Día de cumpleaños" tipo="numero" min="1" max="31" valor=${f.dia} alCambiar=${(v) => poner('dia', v)} />
          <${Selector} etiqueta="Mes" opciones=${OPCIONES_MES} valor=${f.mes} alCambiar=${(v) => poner('mes', v)} />
        </div>
      </div>
      <fieldset class="cli-form__grupo">
        <legend class="cli-form__leyenda">Mensajes que autoriza</legend>
        <${Casilla} etiqueta="Avisos de servicio" marcado=${f.servicio} alCambiar=${(v) => poner('servicio', v)}
          descripcion="Recordatorios de visitas, cuidados de su acuario y estado de sus pedidos." />
        <${Casilla} etiqueta="Promociones" marcado=${f.promociones} alCambiar=${(v) => poner('promociones', v)}
          descripcion="Ofertas, novedades y el bono de cumpleaños. Puede retirarlo cuando quiera." />
      </fieldset>
      <div class="cli-form__grupo">
        <${Casilla} etiqueta="También compró hoy" marcado=${venta} alCambiar=${setVenta} descripcion="Registra la venta para que empiece su acompañamiento." />
        ${venta && html`<div class="cli-venta">
          <${Campo} etiqueta="Factura" valor=${f.factura} alCambiar=${(v) => poner('factura', v)} error=${errores.documento && f.factura ? errores.documento : undefined}
            marcador="FEV-24010" ayuda="Si la dejas vacía, queda como venta de mostrador sin factura." />
          <${Campo} etiqueta="Buscar producto" tipo="buscar" valor=${busqueda} alCambiar=${setBusqueda} marcador="Kit, alimento, filtro…" error=${errores.productos} />
          <ul class="cli-venta__resultados" aria-label="Productos encontrados">
            ${(productos.datos.value?.elementos || []).map((p) => html`<li key=${p.id}>
              <button type="button" class="cli-venta__producto" onClick=${() => agregar(p)}>
                <span>${p.nombre}${p.esKit && html` <${Chip} tono="info" icono="package">Kit</${Chip}>`}</span>
                <span class="cli-cifra">${formatoPesos(p.precio)}</span>
                <${Icono} nombre="plus" tamano=${16} />
              </button>
            </li>`)}
          </ul>
          ${lineas.length > 0 && html`<div class="cli-venta__lineas">
            ${lineas.map((l) => html`<div class="cli-venta__linea" key=${l.producto.id}>
              <span>${l.cantidad} × ${l.producto.nombre}</span>
              <span class="cli-cifra">${formatoPesos(l.producto.precio * l.cantidad)}</span>
              <${Boton} variante="discreto" tamano="sm" soloIcono icono="x" etiqueta=${'Quitar ' + l.producto.nombre}
                alPulsar=${() => setLineas((ls) => ls.filter((x) => x.producto.id !== l.producto.id))} />
            </div>`)}
            <div class="cli-venta__total"><span>Total</span><strong class="cli-cifra">${formatoPesos(total)}</strong></div>
          </div>`}
        </div>`}
      </div>
    </form>
  </${Dialogo}>`;
}

/**
 * Nota interna con menciones (@nombre). Las personas mencionadas reciben un aviso.
 * @param {{clienteId: string, alGuardar?: () => void}} p
 */
export function FormNota({ clienteId, alGuardar }) {
  const [texto, setTexto] = useState('');
  const [error, setError] = useState(/** @type {string|null} */ (null));
  const [enCurso, setEnCurso] = useState(false);
  const personas = usarConsulta('sesion.personas', {});
  const lista = (personas.datos.value || []).filter((u) => u.activo !== false);
  const caja = useRef(/** @type {HTMLDivElement|null} */ (null));
  const fragmento = (texto.match(/@([\p{L}.]*)$/u) || [])[1];
  const sugeridas = fragmento !== undefined
    ? lista.filter((u) => (u.usuarioChatInterno || u.nombre).toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '')
      .includes(fragmento.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, ''))).slice(0, 4)
    : [];
  const handle = (u) => u.usuarioChatInterno || u.nombre.split(' ')[0].toLowerCase();
  const mencionar = (u) => {
    setTexto((t) => t.replace(/@([\p{L}.]*)$/u, `@${handle(u)} `));
    requestAnimationFrame(() => caja.current?.querySelector('textarea')?.focus());
  };
  const guardar = async () => {
    if (texto.trim().length < 2) { setError('Escribe la nota antes de guardarla.'); return; }
    setEnCurso(true);
    const r = await api.notas.crear({ clienteId, texto });
    setEnCurso(false);
    if (!r.ok) { setError(r.error.mensaje); return; }
    setTexto('');
    notificar({ tono: 'exito', texto: r.datos.menciones?.length ? 'Nota guardada. Avisamos a las personas mencionadas.' : 'Nota guardada.' });
    alGuardar?.();
  };
  return html`<form class="cli-nota-form" ref=${caja} onSubmit=${(e) => { e.preventDefault(); guardar(); }}>
    <${Campo} tipo="area" etiqueta="Nueva nota" valor=${texto} filas=${3} error=${error}
      alCambiar=${(v) => { setTexto(v); setError(null); }}
      marcador="Escribe @ para avisar a alguien del equipo" ayuda="Las notas son internas: el cliente no las ve." />
    ${sugeridas.length > 0 && html`<ul class="cli-menciones" role="listbox" aria-label="Personas para mencionar">
      ${sugeridas.map((u) => html`<li key=${u.id}><button type="button" role="option" aria-selected="false" class="cli-menciones__opcion" onClick=${() => mencionar(u)}>
        <strong>${u.nombre}</strong><span>@${handle(u)}</span></button></li>`)}
    </ul>`}
    <div class="cli-nota-form__acciones">
      <${Boton} tipo="submit" variante="secundario" icono="pencil" cargando=${enCurso}>Guardar nota</${Boton}>
    </div>
  </form>`;
}

const TIPOS_TAREA = [
  { valor: 'llamar', etiqueta: 'Llamar' },
  { valor: 'verificar-direccion', etiqueta: 'Verificar dirección' },
  { valor: 'general', etiqueta: 'Otra' },
];

/**
 * Tarea sobre uno o varios clientes.
 * @param {{abierto: boolean, alCerrar: () => void, clientes: {id: string, nombre: string}[], tipoInicial?: string, alCrear?: () => void}} p
 */
export function DialogoTarea({ abierto, alCerrar, clientes, tipoInicial = 'llamar', alCrear }) {
  const [tipo, setTipo] = useState(tipoInicial);
  const [titulo, setTitulo] = useState('');
  const [asignada, setAsignada] = useState('');
  const [vence, setVence] = useState('');
  const [error, setError] = useState(/** @type {string|null} */ (null));
  const [enCurso, setEnCurso] = useState(false);
  const personas = usarConsulta('sesion.personas', {});
  const opciones = [{ valor: '', etiqueta: 'Cola del equipo de atención' },
    ...(personas.datos.value || []).filter((u) => u.activo !== false).map((u) => ({ valor: u.id, etiqueta: u.nombre }))];
  const varios = clientes.length > 1;
  const sugerido = (c) => (tipo === 'llamar' ? `Llamar a ${c.nombre}` : tipo === 'verificar-direccion' ? `Verificar la dirección de ${c.nombre}` : `Seguimiento a ${c.nombre}`);
  const cerrar = () => { setTitulo(''); setError(null); setVence(''); alCerrar(); };
  const crear = async () => {
    setEnCurso(true);
    let fallos = 0;
    for (const c of clientes) {
      const r = await api.tareas.crear({
        tipo, clienteId: c.id, titulo: (varios ? '' : titulo.trim()) || sugerido(c), detalle: varios && titulo.trim() ? titulo.trim() : undefined,
        asignadaA: asignada || null, rolDestino: 'atencion', venceEn: vence ? `${vence}T18:00:00-05:00` : undefined,
      });
      if (!r.ok) { fallos += 1; setError(r.error.mensaje); }
    }
    setEnCurso(false);
    if (fallos === clientes.length) return;
    notificar({ tono: 'exito', texto: varios ? `Creamos ${clientes.length - fallos} tareas.` : 'Tarea creada.' });
    alCrear?.();
    cerrar();
  };
  return html`<${Dialogo} abierto=${abierto} titulo=${varios ? `Crear tareas para ${clientes.length} clientes` : 'Nueva tarea'} alCerrar=${cerrar}
    descripcion=${varios ? 'Cada cliente recibe su propia tarea, que aparece en Hoy de quien la tenga asignada.' : `Sobre ${clientes[0]?.nombre ?? 'el cliente'}. Aparece en Hoy de quien la tenga asignada.`}
    acciones=${[{ etiqueta: 'Cancelar', variante: 'discreto', alPulsar: cerrar }, { etiqueta: varios ? 'Crear tareas' : 'Crear tarea', variante: 'principal', alPulsar: crear, cargando: enCurso }]}>
    <div class="cli-form">
      ${error && html`<${Aviso} tono="peligro">${error}</${Aviso}>`}
      <${Selector} etiqueta="Tipo" opciones=${TIPOS_TAREA} valor=${tipo} alCambiar=${setTipo} />
      <${Campo} etiqueta=${varios ? 'Indicaciones' : 'Qué hay que hacer'} valor=${titulo} alCambiar=${setTitulo}
        marcador=${varios ? 'Opcional: contexto para quien llame' : sugerido(clientes[0] || { nombre: 'el cliente' })} />
      <div class="cli-form__fila">
        <${Selector} etiqueta="Asignar a" opciones=${opciones} valor=${asignada} alCambiar=${setAsignada} />
        <${Campo} etiqueta="Para el" tipo="fecha" valor=${vence} alCambiar=${setVence} ayuda="Opcional." />
      </div>
    </div>
  </${Dialogo}>`;
}
