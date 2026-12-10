// @ts-check
/**
 * Constructor de audiencias (PV-13): condiciones combinables sobre los atributos que calcula el
 * núcleo (segmento, etapa, tipo de acuario, categoría comprada, última compra, valor, barrio y mes de
 * cumpleaños). La regla resultante es `{y: [{campo, operador, valor}…]}`; el servidor la evalúa con
 * `evaluarRegla` de `nucleo/segmentos.js`. También describe una regla en palabras.
 */
import { html } from '../../app/html.js';
import { usarConsulta } from '../../app/api.js';
import { Selector, Campo, Boton, Menu, Icono } from '../../ui/index.js';
import { formatoPesos } from '../../nucleo/formato.js';
import { NOMBRES_SEGMENTO } from '../../contratos/entidades.js';
import { permite } from './comun.js';

export const ETAPAS = { prospecto: 'Prospecto', nuevo: 'Nuevo (en acompañamiento)', activo: 'Activo', 'en-riesgo': 'Alejándose (91 a 180 días sin comprar)', inactivo: 'Inactivo' };
export const TIPOS_ACUARIO = { acuario: 'Acuario', pecera: 'Pecera', bettera: 'Bettera' };
export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Campos disponibles en el constructor. */
const CAMPOS = [
  { campo: 'segmento', etiqueta: 'Segmento', icono: 'users' },
  { campo: 'etapa', etiqueta: 'Etapa del cliente', icono: 'target' },
  { campo: 'tiposAcuario', etiqueta: 'Tipo de acuario', icono: 'pecera' },
  { campo: 'categorias', etiqueta: 'Categoría comprada', icono: 'shopping-bag' },
  { campo: 'diasDesdeUltimaCompra', etiqueta: 'Última compra', icono: 'calendar' },
  { campo: 'valor12m', etiqueta: 'Valor en 12 meses', icono: 'trending-up', permiso: 'clientes.ver-valor' },
  { campo: 'barrio', etiqueta: 'Barrio', icono: 'store' },
  { campo: 'mesCumpleanos', etiqueta: 'Cumpleaños', icono: 'gift' },
];

/** Condición nueva para un campo. @param {string} campo */
function condicionInicial(campo) {
  switch (campo) {
    case 'diasDesdeUltimaCompra': return { campo, operador: '<=', valor: 60 };
    case 'valor12m': return { campo, operador: '>=', valor: 300000 };
    case 'categorias': return { campo, operador: 'en', valor: [] };
    default: return { campo, operador: 'en', valor: [] };
  }
}

/** Lista de condiciones de una regla `{y}` o de una hoja. @param {any} regla @returns {any[]} */
export function condicionesDe(regla) {
  if (!regla) return [];
  if (Array.isArray(regla.y)) return regla.y;
  return [regla];
}

/** Catálogos para opciones y descripciones. */
export function usarCatalogos() {
  const categorias = usarConsulta('catalogo.categorias', {});
  const zonas = usarConsulta('zonas.listar', {});
  const cats = /** @type {any[]} */ (categorias.datos.value ?? []);
  const barrios = [...new Set((/** @type {any[]} */ (zonas.datos.value ?? [])).flatMap((z) => z.barrios ?? []))].sort((a, b) => a.localeCompare(b, 'es'));
  return { categorias: cats, barrios, nombreCategoria: (/** @type {string} */ id) => cats.find((c) => c.id === id)?.nombre ?? id };
}

/**
 * Describe una regla en palabras: «Dormidos · compró Alimento · última compra hace más de 60 días».
 * @param {any} regla @param {(id: string) => string} [nombreCategoria]
 */
export function describirRegla(regla, nombreCategoria = (id) => id) {
  const partes = condicionesDe(regla).map((c) => {
    const lista = Array.isArray(c.valor) ? c.valor : [c.valor];
    const no = c.operador === 'no-en' || c.operador === '!=';
    switch (c.campo) {
      case 'segmento': return lista.map((v) => /** @type {any} */ (NOMBRES_SEGMENTO)[v] ?? v).join(', ');
      case 'etapa': return `etapa ${lista.map((v) => /** @type {any} */ (ETAPAS)[v]?.toLowerCase() ?? v).join(' o ')}`;
      case 'tiposAcuario': return `${no ? 'sin' : 'con'} ${lista.map((v) => /** @type {any} */ (TIPOS_ACUARIO)[v]?.toLowerCase() ?? v).join(' o ')}`;
      case 'categorias': return `${no ? 'no compró' : 'compró'} ${lista.map(nombreCategoria).join(' o ')}`;
      case 'diasDesdeUltimaCompra': return c.operador.startsWith('<') ? `última compra hace ${c.valor} días o menos` : `sin comprar hace ${c.valor} días o más`;
      case 'valor12m': case 'monto12m': return `${c.operador.startsWith('>') ? 'más de' : 'menos de'} ${formatoPesos(c.valor)} en 12 meses`;
      case 'barrio': return `${no ? 'fuera de' : 'en'} ${lista.join(', ')}`;
      case 'mesCumpleanos': return `cumple en ${lista.map((m) => MESES[m - 1]).join(' o ')}`;
      case 'acuarios': return `${c.valor} acuarios o más`;
      default: {
        if (c.campo.startsWith('porCategoria.')) return `${c.valor} compras o más de ${nombreCategoria(c.campo.split('.')[1])}`;
        return `${c.campo} ${c.operador} ${lista.join(', ')}`;
      }
    }
  });
  return partes.length ? partes.join(' · ') : 'Toda la base de clientes';
}

/** ¿La condición está completa? @param {any} c */
export const condicionCompleta = (c) => (Array.isArray(c.valor) ? c.valor.length > 0 : c.valor !== '' && c.valor != null && !Number.isNaN(c.valor));

/**
 * Editor de condiciones.
 * @param {{regla: any, alCambiar: (regla: any) => void, catalogos: ReturnType<typeof usarCatalogos>}} p
 */
export function Condiciones({ regla, alCambiar, catalogos }) {
  const lista = condicionesDe(regla);
  const fijar = (/** @type {any[]} */ nuevas) => alCambiar({ y: nuevas });
  const cambiar = (/** @type {number} */ i, /** @type {any} */ parche) => fijar(lista.map((c, j) => (j === i ? { ...c, ...parche } : c)));
  const quitar = (/** @type {number} */ i) => fijar(lista.filter((_, j) => j !== i));
  const disponibles = CAMPOS.filter((c) => (!c.permiso || permite(c.permiso)));
  const usados = new Set(lista.map((c) => c.campo));

  const control = (/** @type {any} */ c, /** @type {number} */ i) => {
    const multiple = (/** @type {string} */ etiqueta, /** @type {{valor:any, etiqueta:string}[]} */ opciones, extra = {}) => html`<${Selector} etiqueta=${etiqueta} multiple buscable=${opciones.length > 8}
      valor=${c.valor ?? []} alCambiar=${(v) => cambiar(i, { valor: v })} opciones=${opciones} marcador="Elige una o varias" ...${extra} />`;
    switch (c.campo) {
      case 'segmento': return multiple('Segmentos', Object.entries(NOMBRES_SEGMENTO).map(([valor, etiqueta]) => ({ valor, etiqueta })));
      case 'etapa': return multiple('Etapas', Object.entries(ETAPAS).map(([valor, etiqueta]) => ({ valor, etiqueta })));
      case 'tiposAcuario': return html`<div class="ofe-cond__par">
        <${Selector} etiqueta="Tiene" valor=${c.operador} alCambiar=${(v) => cambiar(i, { operador: v })} opciones=${[{ valor: 'en', etiqueta: 'Tiene' }, { valor: 'no-en', etiqueta: 'No tiene' }]} />
        ${multiple('Tipo', Object.entries(TIPOS_ACUARIO).map(([valor, etiqueta]) => ({ valor, etiqueta })))}</div>`;
      case 'categorias': return html`<div class="ofe-cond__par">
        <${Selector} etiqueta="Compró" valor=${c.operador} alCambiar=${(v) => cambiar(i, { operador: v })} opciones=${[{ valor: 'en', etiqueta: 'Compró alguna vez' }, { valor: 'no-en', etiqueta: 'Nunca compró' }]} />
        ${multiple('Categorías', catalogos.categorias.filter((x) => x.nombre !== 'Servicios').map((x) => ({ valor: x.id, etiqueta: x.nombre })))}</div>`;
      case 'diasDesdeUltimaCompra': return html`<div class="ofe-cond__par">
        <${Selector} etiqueta="Última compra" valor=${c.operador} alCambiar=${(v) => cambiar(i, { operador: v })} opciones=${[{ valor: '<=', etiqueta: 'Hace como máximo' }, { valor: '>=', etiqueta: 'Hace por lo menos' }]} />
        <${Campo} etiqueta="Días" tipo="numero" valor=${c.valor} alCambiar=${(v) => cambiar(i, { valor: Math.max(0, Math.round(Number(v) || 0)) })} sufijo="días" /></div>`;
      case 'valor12m': return html`<div class="ofe-cond__par">
        <${Selector} etiqueta="Valor" valor=${c.operador} alCambiar=${(v) => cambiar(i, { operador: v })} opciones=${[{ valor: '>=', etiqueta: 'Compró al menos' }, { valor: '<', etiqueta: 'Compró menos de' }]} />
        <${Campo} etiqueta="Pesos en 12 meses" tipo="moneda" valor=${c.valor} alCambiar=${(v) => cambiar(i, { valor: Math.max(0, Number(v) || 0) })} /></div>`;
      case 'barrio': return multiple('Barrios', catalogos.barrios.map((b) => ({ valor: b, etiqueta: b })));
      case 'mesCumpleanos': return multiple('Mes de cumpleaños', MESES.map((m, k) => ({ valor: k + 1, etiqueta: m[0].toUpperCase() + m.slice(1) })));
      default: return html`<p class="ofe-tenue">${describirRegla(c, catalogos.nombreCategoria)}</p>`;
    }
  };

  return html`<div class="ofe-cond">
    ${!lista.length && html`<p class="ofe-cond__vacio">Sin condiciones: la audiencia es toda la base. Agrega una para acotarla.</p>`}
    <ol class="ofe-cond__lista">
      ${lista.map((c, i) => {
        const def = CAMPOS.find((x) => x.campo === c.campo);
        return html`<li class="ofe-cond__fila" key=${`${c.campo}-${i}`}>
          <span class="ofe-cond__y" aria-hidden="true">${i === 0 ? 'Quienes' : 'y'}</span>
          <div class="ofe-cond__campo">
            <span class="ofe-cond__nombre"><${Icono} nombre=${def?.icono ?? 'filter'} tamano=${16} />${def?.etiqueta ?? c.campo}</span>
            ${control(c, i)}
          </div>
          <${Boton} variante="discreto" tamano="sm" soloIcono icono="x" etiqueta=${`Quitar la condición ${def?.etiqueta ?? ''}`} alPulsar=${() => quitar(i)} />
        </li>`;
      })}
    </ol>
    <${Menu} etiqueta="Agregar condición" disparador=${html`<${Boton} variante="secundario" icono="plus" tamano="sm">Agregar condición</${Boton}>`}
      elementos=${disponibles.map((d) => ({ etiqueta: d.etiqueta, icono: d.icono, deshabilitado: usados.has(d.campo) && d.campo !== 'categorias', alPulsar: () => fijar([...lista, condicionInicial(d.campo)]) }))} />
  </div>`;
}
