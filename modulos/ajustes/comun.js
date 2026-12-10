// @ts-check
/**
 * Piezas comunes de Ajustes (PV-20): marco con navegación secundaria, rol activo y utilidades.
 */
import { html } from '../../app/html.js';
import { usarEstilos } from '../../app/estilos.js';
import { enlace } from '../../app/enrutador.js';
import { sesion } from '../../app/acceso.js';
import { alcance } from '../../contratos/permisos.js';
import { Icono, claseSi } from '../../ui/index.js';
import { NAVEGACION, PAGINAS_REGLAS } from './secciones.js';

usarEstilos(import.meta.url, './ajustes.css');

/** Rol de la persona activa o `null`. */
export const rolActivo = () => sesion.value?.rol ?? null;
/** Id de la persona activa o `null`. */
export const usuarioActivo = () => sesion.value?.usuario?.id ?? null;
/** @param {string} accion */
export const puedo = (accion) => !!alcance(rolActivo(), accion);

/** Camino de la página de Ajustes donde vive una regla. @param {string} clave */
export function caminoDeRegla(clave) {
  const pagina = Object.entries(PAGINAS_REGLAS).find(([, p]) => p.tarjetas.some((t) => t.claves.includes(clave)))?.[0];
  const destino = NAVEGACION.flatMap((g) => g.elementos).find((e) => e.id === (pagina === 'servicios' ? 'servicios' : pagina));
  const base = destino?.camino ?? '/ajustes/reglas';
  return `${base}${base.includes('?') ? '&' : '?'}regla=${encodeURIComponent(clave)}`;
}

/**
 * Marco de una página de Ajustes: navegación secundaria (vertical en escritorio, desplazable en móvil),
 * título, entrada y acciones.
 * @param {{activa: string, titulo: string, descripcion?: any, acciones?: any, children?: any, ancho?: 'normal'|'amplio'}} props
 */
export function MarcoAjustes({ activa, titulo, descripcion, acciones, children, ancho = 'normal' }) {
  const rol = rolActivo();
  const grupos = NAVEGACION.map((g) => ({ ...g, elementos: g.elementos.filter((e) => alcance(rol, e.permiso)) })).filter((g) => g.elementos.length);
  return html`<div class=${claseSi('aju', ancho === 'amplio' && 'aju--amplio')}>
    <nav class="aju-nav" aria-label="Secciones de Ajustes">
      ${grupos.map((g) => html`<div class="aju-nav__grupo" key=${g.titulo}>
        <p class="aju-nav__titulo">${g.titulo}</p>
        <ul class="aju-nav__lista">
          ${g.elementos.map((e) => html`<li key=${e.id}>
            <a class=${claseSi('aju-nav__enlace', e.id === activa && 'es-activa')} href=${enlace(e.camino)} aria-current=${e.id === activa ? 'page' : undefined}>
              <${Icono} nombre=${e.icono} tamano=${16} /><span>${e.etiqueta}</span>
            </a>
          </li>`)}
        </ul>
      </div>`)}
    </nav>
    <section class="aju-cuerpo" aria-labelledby="aju-titulo">
      <header class="aju-cabecera">
        <div class="aju-cabecera__textos">
          <h1 id="aju-titulo">${titulo}</h1>
          ${descripcion && html`<p class="aju-cabecera__descripcion">${descripcion}</p>`}
        </div>
        ${acciones && html`<div class="aju-cabecera__acciones">${acciones}</div>`}
      </header>
      ${children}
    </section>
  </div>`;
}

/** Descarga un CSV (separado por punto y coma, con BOM para Excel). @param {string} nombre @param {string[][]} filas */
export function descargarCsv(nombre, filas) {
  const celda = (v) => {
    const s = String(v ?? '');
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const texto = '﻿' + filas.map((f) => f.map(celda).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([texto], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
