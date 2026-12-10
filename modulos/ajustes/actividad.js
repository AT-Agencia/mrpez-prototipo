// @ts-check
/**
 * `#/ajustes/actividad` (PV-20): registro de actividad. Quién hizo qué y cuándo, con el antes y el
 * después de cada cambio; filtros por persona, tipo y fechas en el hash; exportación a CSV.
 */
import { html } from '../../app/html.js';
import { useState } from 'preact/hooks';
import { usarConsulta, api } from '../../app/api.js';
import { navegar, construir, enlace } from '../../app/enrutador.js';
import { POR_CLAVE, areaDeAjuste } from '../../contratos/ajustes.js';
import { NOMBRES_ROL } from '../../contratos/entidades.js';
import { formatoFecha, formatoHora, formatoNumero, pluralizar } from '../../nucleo/formato.js';
import {
  Boton, Campo, Selector, Chip, Avatar, Icono, Filtros, Paginacion, Vacio, ErrorCarga, Esqueleto, notificar,
} from '../../ui/index.js';
import { MarcoAjustes, caminoDeRegla, descargarCsv } from './comun.js';
import { resumirValor } from './secciones.js';
import { fraseDeAccion, nombreDeCampo } from '../../nucleo/actividad.js';

const POR_PAGINA = 30;

/** Tipos de registro filtrables. */
const TIPOS = {
  ajustes: 'Reglas', usuarios: 'Equipo', zonas: 'Cobertura', productos: 'Catálogo', categorias: 'Catálogo', tiposServicio: 'Servicios y agenda',
  clientes: 'Clientes', ofertas: 'Ofertas', revision: 'Revisión de datos', plantillas: 'Plantillas', conversaciones: 'Conversaciones',
  agenda: 'Servicios y agenda', seguimientos: 'Seguimientos', bonos: 'Bonos', conexiones: 'Conexiones', catalogo: 'Catálogo', tareas: 'Tareas',
  compras: 'Compras', acuarios: 'Acuarios', notas: 'Notas', solicitudes: 'Solicitudes', reportes: 'Reportes', relevo: 'Nota de relevo', sesion: 'Sesión',
};
/** Etiqueta del tipo de una fila: las reglas se separan por área. @param {any} e */
const tipoDe = (e) => (e.entidad === 'ajustes' ? { mensajes: 'Reglas de mensajes', servicios: 'Servicios y agenda', reglas: 'Reglas' }[areaDeAjuste(e.entidadId)] : TIPOS[e.entidad] ?? 'Otro');
const OPCIONES_TIPO = [
  { valor: '', etiqueta: 'Todos los tipos' },
  { valor: 'ajustes', etiqueta: 'Todas las reglas' }, { valor: 'ajustes:mensajes', etiqueta: 'Reglas de mensajes' }, { valor: 'ajustes:servicios', etiqueta: 'Servicios y agenda' },
  { valor: 'ajustes:reglas', etiqueta: 'Otras reglas' }, { valor: 'usuarios', etiqueta: 'Equipo' }, { valor: 'zonas', etiqueta: 'Cobertura' },
  { valor: 'productos', etiqueta: 'Catálogo' }, { valor: 'clientes', etiqueta: 'Clientes' }, { valor: 'ofertas', etiqueta: 'Ofertas' },
  { valor: 'revision', etiqueta: 'Revisión de datos' }, { valor: 'plantillas', etiqueta: 'Plantillas' },
];

const TEXTOS = {
  'por-aprobar': 'por aprobar', programada: 'programada', abierto: 'abierto', resuelto: 'resuelto', descartado: 'descartado', corregir: 'corregir datos',
  vincular: 'vincular', descartar: 'descartar', aprobada: 'aprobada', pausada: 'pausada', promociones: 'solo promociones', todo: 'todo',
  manana: 'mañana', tarde: 'tarde', cubierta: 'atendida', revisar: 'por revisar', fuera: 'fuera de cobertura',
  acuario: 'acuario', pecera: 'pecera', bettera: 'bettera', ...NOMBRES_ROL,
};

/** @param {string} campo @param {any} v @param {Map<string,string>} zonas */
function valorLegible(campo, v, zonas) {
  if (v === null || v === undefined || v === '') return campo === 'duracionConsumoDias' ? 'sin dato' : '—';
  if (typeof v === 'boolean') return campo === 'activo' ? (v ? 'activo' : 'sin acceso') : v ? 'sí' : 'no';
  if (campo === 'zonas' && Array.isArray(v)) return v.length ? v.map((z) => zonas.get(z) ?? z).join(', ') : 'ninguna';
  if (campo === 'duracionConsumoDias' || campo === 'cicloDias') return pluralizar(v, 'día');
  if (campo === 'capacidadHorasDia') return pluralizar(v, 'hora');
  if (campo === 'duracionMin') return `${formatoNumero(v)} min`;
  if (Array.isArray(v)) return v.length ? v.map((x) => (typeof x === 'object' ? JSON.stringify(x) : String(x))).join(', ') : 'ninguno';
  if (typeof v === 'object') return Object.entries(v).map(([k, x]) => `${nombreDeCampo(k)}: ${valorLegible(k, x, zonas)}`).join('; ');
  if (typeof v === 'number') return formatoNumero(v);
  return TEXTOS[v] ?? String(v);
}

/** Pares campo → antes / después de una fila. @param {any} e @param {Map<string,string>} zonas */
export function cambiosDe(e, zonas) {
  if (e.entidad === 'ajustes' && (e.antes || e.despues)) {
    return [{ campo: POR_CLAVE.get(e.entidadId)?.etiqueta ?? 'Valor', antes: e.antes ? resumirValor(e.entidadId, e.antes.valor) : '—', despues: e.despues ? resumirValor(e.entidadId, e.despues.valor) : '—' }];
  }
  const claves = [...new Set([...Object.keys(e.antes || {}), ...Object.keys(e.despues || {})])];
  return claves.map((k) => ({
    campo: nombreDeCampo(k),
    antes: e.antes ? valorLegible(k, e.antes[k], zonas) : null,
    despues: valorLegible(k, e.despues?.[k], zonas),
  }));
}

/** Frase de la acción, sin la persona. @param {any} e */
export function fraseDe(e) {
  const verbo = fraseDeAccion(e.accion);
  const conDetalle = ['ajuste.cambiar', 'ajuste.restablecer', 'cliente.baja'].includes(e.accion) || /^(usuario|zona|producto|categoria|servicio|cliente)\./.test(e.accion);
  if (!conDetalle) return e.nombreRegistro && /^(clientes|ofertas|seguimientos)\./.test(e.accion) ? `${verbo}: ${e.nombreRegistro}` : verbo;
  if (e.entidad === 'ajustes') return `${verbo} «${POR_CLAVE.get(e.entidadId)?.etiqueta ?? e.entidadId}»`;
  if (e.accion === 'cliente.baja') return `${verbo} ${e.despues?.baja === 'todo' ? 'todos los mensajes' : 'promociones'}`;
  if (e.nombreRegistro) return `${verbo} ${['zonas', 'productos', 'categorias', 'tiposServicio'].includes(e.entidad) ? `«${e.nombreRegistro}»` : e.nombreRegistro}`;
  // Sin nombre del registro, el verbo no queda colgando («invitó a»).
  return / (a|de)$/.test(verbo) ? `${verbo} ${e.accion.startsWith('usuario.') ? 'una persona del equipo' : 'un registro'}` : verbo;
}

/** Enlace al registro afectado. @param {any} e @returns {{href:string, texto:string}|null} */
function enlaceDe(e) {
  if (!e.entidadId) return null;
  switch (e.entidad) {
    case 'ajustes': return POR_CLAVE.has(e.entidadId) ? { href: caminoDeRegla(e.entidadId), texto: 'Ver la regla' } : null;
    case 'clientes': return { href: `/clientes/${e.entidadId}`, texto: 'Ver cliente' };
    case 'ofertas': return { href: `/ofertas/${e.entidadId}`, texto: 'Ver oferta' };
    case 'revision': return { href: '/clientes/revisar', texto: 'Ir a revisión de datos' };
    case 'plantillas': return { href: '/ajustes/plantillas', texto: 'Ver plantillas' };
    case 'zonas': return { href: '/ajustes/cobertura', texto: 'Ver cobertura' };
    case 'usuarios': return { href: '/ajustes/equipo', texto: 'Ver equipo' };
    case 'productos': return { href: construir('/ajustes/catalogo', {}, { q: e.nombreRegistro || '' }), texto: 'Ver en el catálogo' };
    default: return null;
  }
}

/** @param {any} e */
const nombreActor = (e) => e.actor?.nombre ?? 'Automático';

/** @param {{e:any, zonas:Map<string,string>}} p */
function Entrada({ e, zonas }) {
  const cambios = cambiosDe(e, zonas);
  const destino = enlaceDe(e);
  return html`<li class="aju-act">
    <span class="aju-act__quien" aria-hidden="true">${e.actor && !e.actor.externo ? html`<${Avatar} nombre=${e.actor.nombre} tamano=${32} />` : html`<span class="aju-act__auto"><${Icono} nombre=${e.actor?.externo ? 'link' : 'bot'} tamano=${16} /></span>`}</span>
    <div class="aju-act__cuerpo">
      <p class="aju-act__frase"><strong>${nombreActor(e)}</strong> ${fraseDe(e)}</p>
      <p class="aju-act__meta">
        <time datetime=${e.instante}>${formatoHora(e.instante)}</time>
        ${e.actor && html`<span>${NOMBRES_ROL[e.actor.rol] ?? ''}</span>`}
        <${Chip} tono="neutro">${tipoDe(e)}</${Chip}>
      </p>
      ${cambios.length > 0 && html`<dl class="aju-act__cambios">
        ${cambios.map((c) => html`<div class="aju-act__cambio" key=${c.campo}>
          <dt>${c.campo}</dt>
          <dd>${c.antes !== null && html`<span class="aju-antes">${c.antes}</span><${Icono} nombre="arrow-right" tamano=${16} etiqueta="pasó a" />`}<span class="aju-despues">${c.despues}</span></dd>
        </div>`)}
      </dl>`}
      ${e.motivo && html`<p class="aju-act__motivo"><${Icono} nombre="message-square-text" tamano=${16} />${e.motivo}</p>`}
      ${destino && html`<a class="aju-act__enlace" href=${enlace(destino.href)}>${destino.texto}</a>`}
    </div>
  </li>`;
}

/** @param {{consulta?: Record<string, string>}} props */
export default function Actividad({ consulta = {} }) {
  const [exportando, setExportando] = useState(false);
  const pagina = Math.max(1, Number(consulta.pagina) || 1);
  const filtro = {
    ...(consulta.persona ? { actorId: consulta.persona } : {}),
    ...(consulta.tipo ? { entidad: consulta.tipo === 'productos' ? ['productos', 'categorias', 'tiposServicio', 'catalogo'] : consulta.tipo } : {}),
    ...(consulta.desde ? { desde: consulta.desde } : {}),
    ...(consulta.hasta ? { hasta: consulta.hasta } : {}),
  };
  const lista = usarConsulta('auditoria.listar', { filtro, pagina, porPagina: POR_PAGINA });
  const usuarios = usarConsulta('usuarios.listar', {});
  const zonasC = usarConsulta('zonas.listar', {});
  const zonas = new Map((zonasC.datos.value || []).map((z) => [z.id, z.nombre]));

  /** @param {Record<string, any>} cambios */
  const ir = (cambios) => {
    const c = { ...consulta, ...cambios };
    if (!('pagina' in cambios)) delete c.pagina;
    navegar(construir('/ajustes/actividad', {}, c), { reemplazar: true });
  };

  const exportar = async () => {
    setExportando(true);
    const filas = [['Fecha', 'Hora', 'Persona', 'Rol', 'Tipo', 'Acción', 'Cambio', 'Antes', 'Después', 'Motivo']];
    for (let p = 1; p < 100; p++) {
      const r = await api.auditoria.listar({ filtro, pagina: p, porPagina: 200 });
      if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); setExportando(false); return; }
      for (const e of r.datos.elementos) {
        const cambios = cambiosDe(e, zonas);
        const base = [formatoFecha(e.instante, 'corta'), formatoHora(e.instante), nombreActor(e), e.actor ? NOMBRES_ROL[e.actor.rol] ?? '' : '', tipoDe(e), fraseDe(e)];
        if (!cambios.length) filas.push([...base, '', '', '', e.motivo ?? '']);
        for (const c of cambios) filas.push([...base, c.campo, c.antes ?? '', c.despues, e.motivo ?? '']);
      }
      if (p * 200 >= r.datos.total) break;
    }
    descargarCsv(`registro-de-actividad${consulta.desde ? '-desde-' + consulta.desde : ''}.csv`, filas);
    setExportando(false);
    notificar({ tono: 'exito', texto: `Registro exportado: ${pluralizar(filas.length - 1, 'fila')}.` });
  };

  const personas = [
    { valor: '', etiqueta: 'Todas las personas' },
    ...(usuarios.datos.value || []).map((u) => ({ valor: u.id, etiqueta: u.nombre, descripcion: NOMBRES_ROL[u.rol] })),
    { valor: 'sistema', etiqueta: 'Automático', descripcion: 'Lo que hace la aplicación sola' },
  ];
  const aplicados = [
    consulta.persona && { clave: 'persona', etiqueta: personas.find((p) => p.valor === consulta.persona)?.etiqueta ?? 'Persona' },
    consulta.tipo && { clave: 'tipo', etiqueta: OPCIONES_TIPO.find((t) => t.valor === consulta.tipo)?.etiqueta ?? consulta.tipo },
    consulta.desde && { clave: 'desde', etiqueta: `Desde el ${formatoFecha(consulta.desde)}` },
    consulta.hasta && { clave: 'hasta', etiqueta: `Hasta el ${formatoFecha(consulta.hasta)}` },
  ].filter(Boolean);
  const datos = lista.datos.value;

  // Agrupa por día civil.
  const dias = [];
  for (const e of datos?.elementos || []) {
    const d = e.instante.slice(0, 10);
    if (!dias.length || dias[dias.length - 1].dia !== d) dias.push({ dia: d, filas: [] });
    dias[dias.length - 1].filas.push(e);
  }

  return html`<${MarcoAjustes} activa="actividad" titulo="Registro de actividad"
    descripcion="Cada cambio hecho en la aplicación, quién lo hizo y cómo estaba antes."
    acciones=${html`<${Boton} icono="download" cargando=${exportando} deshabilitado=${!datos?.total} alPulsar=${exportar}>Exportar CSV</${Boton}>`}>
    <${Filtros} aplicados=${aplicados} alQuitar=${(k) => ir({ [k]: '' })} alLimpiar=${() => navegar('/ajustes/actividad', { reemplazar: true })}>
      <${Selector} etiqueta="Persona" opciones=${personas} valor=${consulta.persona || ''} alCambiar=${(v) => ir({ persona: v })} buscable />
      <${Selector} etiqueta="Tipo" opciones=${OPCIONES_TIPO} valor=${consulta.tipo || ''} alCambiar=${(v) => ir({ tipo: v })} />
      <${Campo} etiqueta="Desde" tipo="fecha" valor=${consulta.desde || ''} alCambiar=${(v) => ir({ desde: v })} max=${consulta.hasta || undefined} />
      <${Campo} etiqueta="Hasta" tipo="fecha" valor=${consulta.hasta || ''} alCambiar=${(v) => ir({ hasta: v })} min=${consulta.desde || undefined} />
    </${Filtros}>

    ${lista.estado.value === 'error'
      ? html`<${ErrorCarga} mensaje=${lista.error.value?.mensaje} alReintentar=${() => lista.recargar()} />`
      : !datos
        ? (lista.lento.value ? html`<${Esqueleto} forma="lista" filas=${6} />` : html`<div class="ui-espera" aria-busy="true"></div>`)
        : !datos.total
          ? html`<${Vacio} ilustracion="pez-roca" titulo=${aplicados.length ? 'Nada coincide con estos filtros' : 'Todavía no hay actividad'}
              texto=${aplicados.length ? 'Prueba con otras fechas o con todas las personas.' : 'Cuando alguien cambie una regla, un dato del equipo o el catálogo, aparecerá aquí.'}
              accion=${aplicados.length ? { etiqueta: 'Quitar filtros', alPulsar: () => navegar('/ajustes/actividad', { reemplazar: true }) } : undefined} />`
          : html`<p class="aju-nota" aria-live="polite">${pluralizar(datos.total, 'registro')}${aplicados.length ? ' con estos filtros' : ''}</p>
            ${dias.map((d) => html`<section class="aju-act-dia" key=${d.dia} aria-label=${formatoFecha(d.dia, 'completa')}>
              <h2 class="aju-act-dia__titulo">${formatoFecha(d.dia, 'completa')}</h2>
              <ul class="aju-act-lista">${d.filas.map((e) => html`<${Entrada} key=${e.id} e=${e} zonas=${zonas} />`)}</ul>
            </section>`)}
            <${Paginacion} pagina=${datos.pagina} porPagina=${datos.porPagina} total=${datos.total} etiqueta="Páginas del registro"
              alCambiar=${(n) => { ir({ pagina: n > 1 ? String(n) : '' }); window.scrollTo({ top: 0 }); }} />`}
  </${MarcoAjustes}>`;
}
