// @ts-check
// Tarjeta de acuario (PV-04): nombre, tipo, litros y medidas, montaje, mantenimiento último y próximo,
// beneficio incluido y seguimiento activo.
import { html } from '../../app/html.js';
import { claseSi, formatoFecha, formatoNumero } from '../util.js';
import { Icono } from '../iconos.js';
import { Chip } from '../componentes/basicos.js';

const TIPOS = { acuario: 'Acuario', pecera: 'Pecera', bettera: 'Bettera' };

/** @param {any} v */
const fecha = (v) => (typeof v === 'string' ? formatoFecha(v, 'corta') : v);

/**
 * `ultimoMantenimiento` y `proximoMantenimiento` aceptan una FechaCivil o `{fecha, texto?, atrasado?}`.
 * `beneficio` y `seguimiento` aceptan texto o vnode.
 * @param {{acuario: any, ultimoMantenimiento?: any, proximoMantenimiento?: any, beneficio?: any, seguimiento?: any, acciones?: any}} props
 */
export function TarjetaAcuario({ acuario: a, ultimoMantenimiento, proximoMantenimiento, beneficio, seguimiento, acciones }) {
  if (!a) return null;
  const prox = proximoMantenimiento && typeof proximoMantenimiento === 'object' ? proximoMantenimiento : { fecha: proximoMantenimiento };
  const ult = ultimoMantenimiento && typeof ultimoMantenimiento === 'object' ? ultimoMantenimiento : { fecha: ultimoMantenimiento };
  const m = a.medidas;
  return html`<article class=${claseSi('ui-acuario', !a.activo && 'es-inactivo')}>
    <header class="ui-acuario__cabecera">
      <span class="ui-acuario__icono" aria-hidden="true"><${Icono} nombre="pecera" tamano=${24} /></span>
      <div class="ui-acuario__titulos">
        <h3 class="ui-acuario__nombre">${a.nombre}</h3>
        <p class="ui-acuario__tipo">${TIPOS[a.tipo] || 'Acuario'} de ${formatoNumero(a.litros)} litros${a.filtracion ? `, ${a.filtracion}` : ''}</p>
      </div>
      ${!a.activo && html`<${Chip} tono="neutro" icono="archive">Retirado</${Chip}>`}
    </header>
    <dl class="ui-acuario__datos">
      <div><dt>Medidas</dt><dd>${m ? html`${formatoNumero(m.ancho)} × ${formatoNumero(m.fondo)} × ${formatoNumero(m.alto)} cm${!m.verificadas && html` <span class="ui-acuario__nota">por verificar</span>`}` : 'Sin medir'}</dd></div>
      <div><dt>Montado</dt><dd>${a.montadoEn ? fecha(a.montadoEn) : 'Sin registro'}</dd></div>
      <div><dt>Último mantenimiento</dt><dd>${ult.fecha ? html`${fecha(ult.fecha)}${ult.texto && html` <span class="ui-acuario__nota">${ult.texto}</span>`}` : 'Ninguno aún'}</dd></div>
      <div><dt>Próximo mantenimiento</dt><dd class=${claseSi(prox.atrasado && 'es-atrasado')}>
        ${prox.fecha ? html`${prox.atrasado && html`<${Icono} nombre="triangle-alert" tamano=${16} />`}${fecha(prox.fecha)}${prox.texto && html` <span class="ui-acuario__nota">${prox.texto}</span>`}` : 'Sin agendar'}
      </dd></div>
    </dl>
    ${(beneficio || seguimiento) && html`<div class="ui-acuario__chips">
      ${beneficio && html`<${Chip} tono="exito" icono="gift">${beneficio}</${Chip}>`}
      ${seguimiento && html`<${Chip} tono="info" icono="git-branch">${seguimiento}</${Chip}>`}
    </div>`}
    ${acciones && html`<footer class="ui-acuario__acciones">${acciones}</footer>`}
  </article>`;
}
