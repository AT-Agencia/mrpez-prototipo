// @ts-check
/**
 * Componente raíz. Dueño: coordinador (PV-00).
 * Pinta `Shell` (marco, PV-05) con la vista de la ruta actual y avisa al enrutador cuando terminó.
 * Monta una sola vez el contenedor de avisos (`Toasts`), fuera del marco, para que sobreviva a los
 * cambios de marco (por ejemplo, del ingreso al marco interno).
 */
import '@preact/signals'; // integra las señales con Preact: los componentes que leen `.value` se repintan
import { Component } from 'preact';
import { useLayoutEffect } from 'preact/hooks';
import { html } from './html.js';
import { ubicacion, marcarPintada } from './enrutador.js';
import Shell from './shell.js';
import { Toasts } from '../ui/index.js';

/** Si una vista falla al pintarse, muestra un aviso sobrio y deja el error en consola. */
class LimiteDeError extends Component {
  constructor() { super(); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error) { console.error('Error al mostrar la vista', error); }
  render() {
    if (this.state.error) {
      return html`<section class="marco-estado" role="alert">
        <h1>No pudimos mostrar esta página</h1>
        <p>Recarga la página o vuelve a <a href="#/hoy">Hoy</a>.</p>
      </section>`;
    }
    return this.props.children;
  }
}

export function Aplicacion() {
  const u = ubicacion.value;
  useLayoutEffect(() => { if (u.version) marcarPintada(u.version); }, [u.version]);
  return html`${u.ruta ? html`<${Pagina} u=${u} />` : null}<${Toasts} />`;
}

/** Marco con la vista de la ruta actual (o el aviso si el módulo no cargó). */
function Pagina({ u }) {
  if (u.error || !u.modulo) {
    return html`<${Shell} ruta=${u.ruta} params=${u.params} consulta=${u.consulta}>
      <section class="marco-estado" role="alert"><h1>No pudimos abrir esta sección</h1><p>Revisa la conexión y vuelve a intentarlo.</p></section>
    </${Shell}>`;
  }
  const Vista = u.modulo.default;
  return html`<${Shell} ruta=${u.ruta} params=${u.params} consulta=${u.consulta}>
    <${LimiteDeError} key=${u.camino}>
      <${Vista} ruta=${u.ruta} params=${u.params} consulta=${u.consulta} />
    </${LimiteDeError}>
  </${Shell}>`;
}
