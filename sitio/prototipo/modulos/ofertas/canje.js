// @ts-check
/**
 * `#/ofertas/canje` (PV-13): canje de bonos en el mostrador, pensado para el celular. Se busca por el
 * código (con o sin guiones) o por el celular del cliente; el núcleo dice si es válido, ya se usó o
 * venció; se marca usado con la factura y, si fue un error, se deshace.
 *
 * Consulta del hash: codigo (abre la búsqueda con ese código).
 */
import { html } from '../../app/html.js';
import { useState, useEffect, useRef } from 'preact/hooks';
import { api } from '../../app/api.js';
import { usarEstilos } from '../../app/estilos.js';
import { formatoFecha, formatoPesos, formatoTelefono, pluralizar } from '../../nucleo/formato.js';
import { Boton, Campo, Aviso, Vacio, Esqueleto, Icono, Dialogo, notificar } from '../../ui/index.js';
import { NavOfertas, Cabecera, ChipBono, permite, fechaHora } from './comun.js';

/** ¿Parece un celular? (10 dígitos que empiezan por 3, con o sin +57) @param {string} q */
const esCelular = (q) => /^(\+?57)?3\d{9}$/.test(q.replace(/[\s-]/g, ''));

export default function Canje({ consulta = {} }) {
  usarEstilos(import.meta.url, './ofertas.css');
  if (!permite('bonos.canjear')) {
    return html`<div class="ofe-pagina"><${Cabecera} titulo="Canjear bono" />
      <${Vacio} ilustracion="pez-roca" titulo="Tu rol no puede canjear bonos" texto="Si lo necesitas, pídele acceso a Administración." /></div>`;
  }
  return html`<${Mostrador} codigo=${consulta.codigo ?? ''} />`;
}

/** @param {{codigo: string}} p */
function Mostrador({ codigo }) {
  const consulta = { codigo: codigo || undefined };
  const [texto, setTexto] = useState(consulta.codigo ?? '');
  const [estado, setEstado] = useState(/** @type {'inicio'|'buscando'|'listo'|'error'} */ ('inicio'));
  const [resultado, setResultado] = useState(/** @type {any} */ (null));
  const [error, setError] = useState(/** @type {string|null} */ (null));
  const [elegido, setElegido] = useState(/** @type {string|null} */ (null));
  const entrada = useRef(/** @type {HTMLFormElement|null} */ (null));

  const buscar = async (/** @type {string} */ q = texto) => {
    const limpio = q.trim();
    if (!limpio) { setError('Escribe el código del bono o el celular del cliente.'); setEstado('error'); return; }
    setEstado('buscando'); setError(null);
    const r = await api.bonos.buscar(esCelular(limpio) ? { telefono: limpio } : { codigo: limpio });
    if (!r.ok) { setError(r.error.mensaje); setEstado('error'); return; }
    setResultado(r.datos);
    setElegido(r.datos?.bono?.id ?? null);
    setEstado('listo');
  };
  useEffect(() => { if (consulta.codigo) buscar(consulta.codigo); }, []);
  const limpiar = () => {
    setTexto(''); setResultado(null); setEstado('inicio'); setError(null);
    requestAnimationFrame(() => /** @type {HTMLInputElement|null} */ (entrada.current?.querySelector('input'))?.focus());
  };
  /** Bono actualizado tras canjear o deshacer. @param {any} bono */
  const actualizar = (bono) => {
    if (!resultado) return;
    const todos = [resultado.bono, ...(resultado.otros ?? [])].map((b) => (b.id === bono.id ? bono : b));
    const principal = todos.find((b) => b.id === elegido) ?? todos[0];
    setResultado({ ...resultado, bono: principal, otros: todos.filter((b) => b.id !== principal.id), estado: principal.estado === 'vigente' ? 'valido' : principal.estado === 'canjeado' ? 'usado' : 'vencido' });
  };

  const todos = resultado ? [resultado.bono, ...(resultado.otros ?? [])] : [];
  const actual = todos.find((b) => b.id === elegido) ?? todos[0] ?? null;
  const otros = todos.filter((b) => b !== actual);

  return html`<div class="ofe-pagina ofe-canje">
    <${Cabecera} titulo="Canjear bono" descripcion="Escribe el código que trae el cliente en su WhatsApp o búscalo por su celular." />
    <${NavOfertas} activa="canje" />
    <form ref=${entrada} class="ofe-canje__buscar" role="search" onSubmit=${(/** @type {Event} */ e) => { e.preventDefault(); buscar(); }}>
      <${Campo} etiqueta="Código o celular" marcador="PEZ-XXXX-XX o 300 123 4567" valor=${texto} alCambiar=${setTexto}
        autocomplete="off" autocapitalize="characters" spellcheck=${false} inputmode="text" clase="ofe-canje__campo" />
      <${Boton} variante="principal" tamano="lg" icono="search" tipo="submit" cargando=${estado === 'buscando'}>Buscar</${Boton}>
    </form>
    <div aria-live="polite">
      ${estado === 'buscando' && html`<${Esqueleto} forma="tarjeta" />`}
      ${estado === 'error' && html`<${Aviso} tono="peligro">${error}</${Aviso}>`}
      ${estado === 'listo' && !resultado && html`<${Vacio} ilustracion="pez-roca" compacto titulo="No encontramos ese bono"
        texto="Revisa que el código esté completo (empieza por PEZ) o busca por el celular del cliente."
        accion=${{ etiqueta: 'Buscar otro', alPulsar: limpiar }} />`}
      ${estado === 'listo' && actual && html`<${TarjetaBono} key=${actual.id + actual.estado} bono=${actual} alCambiar=${actualizar} alTerminar=${limpiar} />`}
      ${estado === 'listo' && otros.length > 0 && html`<section class="ofe-canje__otros" aria-label="Otros bonos del cliente">
        <h2 class="ofe-subtitulo">${pluralizar(otros.length, 'otro bono', 'otros bonos')} de ${actual?.cliente?.nombre ?? 'este cliente'}</h2>
        <ul class="ofe-canje__lista">
          ${otros.map((b) => html`<li key=${b.id}><button type="button" class="ofe-candidato" onClick=${() => setElegido(b.id)}>
            <span><span class="ofe-codigo">${b.codigo}</span> · ${b.porcentaje} %</span><${ChipBono} estado=${b.estado} />
          </button></li>`)}
        </ul>
      </section>`}
    </div>
  </div>`;
}

/**
 * Bono con su estado y la acción que corresponde.
 * @param {{bono: any, alCambiar: (b: any) => void, alTerminar: () => void}} p
 */
function TarjetaBono({ bono, alCambiar, alTerminar }) {
  const [factura, setFactura] = useState('');
  const [total, setTotal] = useState(/** @type {any} */ (''));
  const [error, setError] = useState(/** @type {string|null} */ (null));
  const [guardando, setGuardando] = useState(false);
  const [deshacer, setDeshacer] = useState(false);
  const valido = bono.estado === 'vigente';
  const descuento = Number(total) > 0 ? Math.round((Number(total) * bono.porcentaje) / 100) : 0;
  const tono = valido ? 'es-valido' : bono.estado === 'canjeado' ? 'es-usado' : 'es-vencido';

  const canjear = async () => {
    if (!factura.trim()) { setError('Escribe el número de la factura de esta compra.'); return; }
    setGuardando(true); setError(null);
    const r = await api.bonos.canjear({ bonoId: bono.id, documento: factura.trim() });
    setGuardando(false);
    if (!r.ok) { setError(r.error.mensaje); return; }
    alCambiar(r.datos);
    notificar({ tono: 'exito', texto: `Bono ${r.datos.codigo} marcado como usado en la factura ${r.datos.documentoCanje ?? factura.trim()}.`, deshacer: () => quitarCanje(r.datos) });
  };
  /** @param {any} b */
  const quitarCanje = async (b = bono) => {
    const r = await api.bonos.canjear(/** @type {any} */ ({ accion: 'deshacer', bonoId: b.id, motivo: 'Canje marcado por error en el mostrador' }));
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return; }
    setDeshacer(false);
    alCambiar(r.datos);
    notificar({ tono: 'info', texto: r.datos.estado === 'vigente' ? `El bono ${r.datos.codigo} vuelve a estar vigente.` : `Se deshizo el canje; el bono ${r.datos.codigo} ya estaba vencido.` });
  };

  return html`<article class=${`ofe-ticket ${tono}`} aria-label=${`Bono ${bono.codigo}`}>
    <div class="ofe-ticket__estado">
      <${Icono} nombre=${valido ? 'circle-check' : bono.estado === 'canjeado' ? 'ban' : 'clock'} tamano=${24} />
      <strong>${valido ? 'Válido' : bono.estado === 'canjeado' ? 'Ya se usó' : 'Vencido'}</strong>
    </div>
    <div class="ofe-ticket__cuerpo">
      <p class="ofe-ticket__porcentaje"><strong>${bono.porcentaje} %</strong> de descuento</p>
      <p class="ofe-codigo ofe-ticket__codigo">${bono.codigo}</p>
      <dl class="ofe-ticket__datos">
        <div><dt>Cliente</dt><dd>${bono.cliente ? html`<a class="ofe-enlace" href=${`#/clientes/${bono.cliente.id}`}>${bono.cliente.nombre}</a>` : '—'}${bono.cliente?.telefono ? html`<br /><span class="ofe-tenue">${formatoTelefono(bono.cliente.telefono)}</span>` : ''}</dd></div>
        <div><dt>Motivo</dt><dd>${bono.origen?.nombre ?? '—'}</dd></div>
        ${valido && html`<div><dt>Vence</dt><dd>${formatoFecha(bono.validoHasta, 'larga')}${bono.diasParaVencer != null ? html`<br /><span class="ofe-tenue">${bono.diasParaVencer === 0 ? 'Hoy' : `En ${pluralizar(bono.diasParaVencer, 'día', 'días')}`}</span>` : ''}</dd></div>`}
        ${bono.estado === 'canjeado' && html`<div><dt>Usado</dt><dd>${fechaHora(bono.canjeadoEn)}${bono.documentoCanje ? html`<br /><span class="ofe-tenue">Factura ${bono.documentoCanje}</span>` : ''}</dd></div>`}
        ${bono.estado === 'vencido' && html`<div><dt>Venció</dt><dd>${formatoFecha(bono.validoHasta, 'larga')}</dd></div>`}
      </dl>
    </div>
    ${valido ? html`<div class="ofe-ticket__accion">
      <p class="ofe-tenue">Es para una sola compra.</p>
      <div class="ofe-aprobar__fecha">
        <${Campo} etiqueta="Factura de la compra" valor=${factura} alCambiar=${setFactura} marcador="FE-12345" requerido error=${error} autocapitalize="characters" />
        <${Campo} etiqueta="Total antes del descuento" tipo="moneda" valor=${total} alCambiar=${setTotal} ayuda="Opcional: para ver el descuento." />
      </div>
      ${descuento > 0 && html`<p class="ofe-ticket__descuento" aria-live="polite">Descuento <strong>${formatoPesos(descuento)}</strong> · Paga <strong>${formatoPesos(Number(total) - descuento)}</strong></p>`}
      <${Boton} variante="principal" tamano="lg" icono="check" cargando=${guardando} alPulsar=${canjear}>Marcar como usado</${Boton}>
    </div>` : html`<div class="ofe-ticket__accion">
      ${bono.estado === 'canjeado' ? html`<p>No se puede usar otra vez.${bono.compra ? ` Compra de ${formatoPesos(bono.compra.total)}.` : ''}</p>`
        : html`<p>Ya no se puede usar. Si quieres compensar al cliente, dale un bono nuevo desde Bonos.</p>`}
      <div class="ofe-ticket__botones">
        ${bono.estado === 'canjeado' && html`<${Boton} variante="secundario" icono="rotate-ccw" alPulsar=${() => setDeshacer(true)}>Deshacer el canje</${Boton}>`}
        <${Boton} variante="discreto" icono="search" alPulsar=${alTerminar}>Buscar otro bono</${Boton}>
      </div>
    </div>`}
    <${Dialogo} abierto=${deshacer} destructivo titulo="¿Deshacer el canje?" descripcion=${`El bono ${bono.codigo} vuelve a quedar disponible si sigue vigente. Úsalo solo si se marcó por error.`}
      alCerrar=${() => setDeshacer(false)} acciones=${[{ etiqueta: 'Cancelar', alPulsar: () => setDeshacer(false) }, { etiqueta: 'Deshacer el canje', variante: 'peligro', alPulsar: () => quitarCanje() }]} />
  </article>`;
}
