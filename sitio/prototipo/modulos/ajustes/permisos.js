// @ts-check
/**
 * `#/ajustes/permisos` (PV-20): qué puede hacer cada rol, en lectura. En escritorio, matriz rol × acción
 * agrupada por área; en móvil, la lista del rol elegido. Lo que cambia por persona es su rol (Equipo).
 */
import { html } from '../../app/html.js';
import { useState } from 'preact/hooks';
import { usarConsulta } from '../../app/api.js';
import { enlace } from '../../app/enrutador.js';
import { ACCIONES, MATRIZ } from '../../contratos/permisos.js';
import { NOMBRES_ROL, ROLES } from '../../contratos/entidades.js';
import { DESCRIPCION_ROL } from '../../app/acceso.js';
import { accionesDe } from '../../nucleo/permisos.js';
import { formatoNumero, pluralizar } from '../../nucleo/formato.js';
import { Icono, Segmentado, Aviso, Tarjeta, usarMovil } from '../../ui/index.js';
import { MarcoAjustes } from './comun.js';

/** Áreas en el orden del menú; cada acción cae en la primera cuyo prefijo coincide. */
const AREAS = [
  { titulo: 'Hoy y turno', prefijos: ['hoy.', 'relevo.', 'tareas.'] },
  { titulo: 'Conversaciones y plantillas', prefijos: ['conversaciones.', 'plantillas.'] },
  { titulo: 'Clientes', prefijos: ['clientes.', 'acuarios.', 'revision.'] },
  { titulo: 'Servicios', prefijos: ['servicios.', 'reportes.', 'tecnico.'] },
  { titulo: 'Seguimientos', prefijos: ['seguimientos.'] },
  { titulo: 'Ofertas y bonos', prefijos: ['ofertas.', 'bonos.', 'oportunidades.'] },
  { titulo: 'Resultados', prefijos: ['resultados.'] },
  { titulo: 'Conexiones y ajustes', prefijos: ['conexiones.', 'ajustes.', 'usuarios.', 'auditoria.'] },
];
/** Acciones internas que no son del trabajo diario y no se listan. */
const OCULTAS = new Set(['demo.usar']);

const areas = AREAS.map((a) => ({
  ...a,
  acciones: Object.keys(ACCIONES).filter((k) => !OCULTAS.has(k) && a.prefijos.some((p) => k.startsWith(p))),
}));

/** @param {{alcance: any}} p */
function Celda({ alcance }) {
  if (alcance === true) return html`<span class="aju-permiso aju-permiso--si"><${Icono} nombre="check" tamano=${16} /><span>Sí</span></span>`;
  if (alcance === 'propio') return html`<span class="aju-permiso aju-permiso--propio"><${Icono} nombre="user" tamano=${16} /><span>Lo suyo</span></span>`;
  return html`<span class="aju-permiso aju-permiso--no"><span aria-hidden="true">—</span><span class="sr-only">No</span></span>`;
}

export default function Permisos() {
  const movil = usarMovil();
  const [rol, setRol] = useState('atencion');
  const usuarios = usarConsulta('usuarios.listar', {});
  const personas = (r) => (usuarios.datos.value || []).filter((u) => u.rol === r && u.activo !== false).length;
  const total = (r) => accionesDe(r).filter((a) => !OCULTAS.has(a)).length;

  return html`<${MarcoAjustes} activa="permisos" titulo="Permisos por rol" ancho="amplio"
    descripcion="Lo que cada rol ve y puede hacer. Para cambiar lo que hace una persona, cambia su rol en Equipo.">
    <div class="aju-roles">
      ${ROLES.map((r) => html`<${Tarjeta} key=${r} clase="aju-rol" titulo=${NOMBRES_ROL[r]}>
        <p class="aju-rol__descripcion">${DESCRIPCION_ROL[r]}</p>
        <p class="aju-rol__cifras">
          <span>${pluralizar(total(r), 'permiso')}</span>
          <a href=${enlace('/ajustes/equipo')}>${usuarios.datos.value ? pluralizar(personas(r), 'persona') : 'Ver equipo'}</a>
        </p>
      </${Tarjeta}>`)}
    </div>

    <${Aviso} tono="info">«Lo suyo» quiere decir que el técnico solo ve y edita sus visitas, sus reportes y los clientes que atiende.</${Aviso}>

    ${movil
      ? html`<div class="aju-permisos-movil">
          <${Segmentado} etiqueta="Rol" tamano="sm" valor=${rol} alCambiar=${setRol}
            opciones=${[{ valor: 'administracion', etiqueta: 'Admin.' }, { valor: 'atencion', etiqueta: 'Atención' }, { valor: 'coordinacion', etiqueta: 'Coord.' }, { valor: 'tecnico', etiqueta: 'Técnico' }]} />
          <h2 class="aju-permisos-movil__rol">${NOMBRES_ROL[rol]}</h2>
          ${areas.map((a) => html`<section class="aju-permisos-movil__area" key=${a.titulo} aria-label=${a.titulo}>
            <h3>${a.titulo}</h3>
            <ul>${a.acciones.map((k) => html`<li key=${k} class=${MATRIZ[rol][k] ? '' : 'es-no'}><span>${ACCIONES[k]}</span><${Celda} alcance=${MATRIZ[rol][k]} /></li>`)}</ul>
          </section>`)}
        </div>`
      : html`<div class="aju-matriz-marco">
          <table class="aju-matriz">
            <caption class="sr-only">Permisos de cada rol por acción</caption>
            <thead><tr>
              <th scope="col">Acción</th>
              ${ROLES.map((r) => html`<th scope="col" key=${r}>${NOMBRES_ROL[r]}</th>`)}
            </tr></thead>
            ${areas.map((a) => html`<tbody key=${a.titulo}>
              <tr class="aju-matriz__area"><th scope="colgroup" colspan=${ROLES.length + 1}>${a.titulo}</th></tr>
              ${a.acciones.map((k) => html`<tr key=${k}>
                <th scope="row">${ACCIONES[k]}</th>
                ${ROLES.map((r) => html`<td key=${r}><${Celda} alcance=${MATRIZ[r][k]} /></td>`)}
              </tr>`)}
            </tbody>`)}
          </table>
        </div>`}
    <p class="aju-nota">${formatoNumero(areas.reduce((n, a) => n + a.acciones.length, 0))} acciones en ${formatoNumero(areas.length)} áreas.</p>
  </${MarcoAjustes}>`;
}
