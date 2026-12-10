// @ts-check
/**
 * `#/ajustes/cobertura` (PV-20): barrios de Santa Marta agrupados por zona, cada zona atendida, por
 * revisar o fuera de cobertura. Comprobar un barrio usa la misma regla que la reserva (`coberturaDe`).
 */
import { html } from '../../app/html.js';
import { useState } from 'preact/hooks';
import { usarConsulta, api } from '../../app/api.js';
import { coberturaDe } from '../../nucleo/agenda.js';
import { formatoNumero, pluralizar } from '../../nucleo/formato.js';
import {
  Boton, Campo, Segmentado, Chip, Icono, Tarjeta, Aviso, Dialogo, Vacio, SegunConsulta, Esqueleto, notificar, confirmar,
} from '../../ui/index.js';
import { MarcoAjustes, puedo } from './comun.js';

export const ESTADOS = {
  cubierta: { etiqueta: 'Atendida', tono: 'exito', icono: 'circle-check', explica: 'Se agenda directamente.', cifra: 'barrios atendidos' },
  revisar: { etiqueta: 'Por revisar', tono: 'aviso', icono: 'circle-help', explica: 'El equipo confirma la dirección antes de agendar.', cifra: 'barrios por revisar' },
  fuera: { etiqueta: 'Fuera de cobertura', tono: 'neutro', icono: 'ban', explica: 'No se ofrecen visitas a domicilio.', cifra: 'barrios fuera de cobertura' },
};
const OPCIONES_ESTADO = Object.entries(ESTADOS).map(([valor, e]) => ({ valor, etiqueta: e.etiqueta }));

/** @param {{zonas:any[]}} p */
function ComprobarBarrio({ zonas }) {
  const [texto, setTexto] = useState('');
  const r = texto.trim() ? coberturaDe(texto, zonas) : null;
  const zona = r?.zonaId ? zonas.find((z) => z.id === r.zonaId) : null;
  return html`<${Tarjeta} titulo="Comprobar un barrio" subtitulo="La misma comprobación que hace la reserva por enlace." clase="aju-comprobar">
    <div class="aju-comprobar__fila">
      <${Campo} etiqueta="Barrio" tipo="buscar" valor=${texto} alCambiar=${setTexto} marcador="Por ejemplo: Gaira" />
      <div class="aju-comprobar__resultado" aria-live="polite">
        ${r && (zona
          ? html`<${Chip} tono=${ESTADOS[zona.estado].tono} icono=${ESTADOS[zona.estado].icono}>${ESTADOS[zona.estado].etiqueta}</${Chip}>
              <span>Zona ${zona.nombre}. ${ESTADOS[zona.estado].explica}</span>`
          : html`<${Chip} tono="aviso" icono="circle-help">Por revisar</${Chip}>
              <span>No está en ninguna zona: el equipo revisa la dirección antes de agendar.</span>`)}
      </div>
    </div>
  </${Tarjeta}>`;
}

/** @param {{zona:any, tecnicos:any[], editable:boolean, alGuardar:(parche:any)=>Promise<boolean>}} p */
function TarjetaZona({ zona, tecnicos, editable, alGuardar }) {
  const [nuevo, setNuevo] = useState('');
  const e = ESTADOS[zona.estado];
  const anadir = async () => {
    const b = nuevo.trim();
    if (!b) return;
    if (await alGuardar({ barrios: [...zona.barrios, b] })) setNuevo('');
  };
  const quitar = async (b) => {
    const ok = await confirmar({ titulo: `¿Quitar ${b} de ${zona.nombre}?`, descripcion: 'Las nuevas reservas en ese barrio quedarán por revisar hasta que lo pongas en otra zona. Las citas ya agendadas se mantienen.', confirmar: 'Quitar barrio' });
    if (ok) alGuardar({ barrios: zona.barrios.filter((x) => x !== b) });
  };
  return html`<${Tarjeta} clase=${`aju-zona aju-zona--${zona.estado}`} titulo=${zona.nombre}
    subtitulo=${`${pluralizar(zona.barrios.length, 'barrio')}, ${tecnicos.length ? `${tecnicos.length > 1 ? 'atienden' : 'atiende'} ${tecnicos.map((t) => t.nombre).join(' y ')}` : 'sin técnico asignado'}`}
    accion=${html`<${Chip} tono=${e.tono} icono=${e.icono}>${e.etiqueta}</${Chip}>`}>
    ${editable && html`<div class="aju-zona__estado">
      <${Segmentado} etiqueta=${`Estado de ${zona.nombre}`} tamano="sm" opciones=${OPCIONES_ESTADO} valor=${zona.estado} alCambiar=${(v) => alGuardar({ estado: v })} />
      <p class="aju-zona__explica">${e.explica}</p>
    </div>`}
    <ul class="aju-lista__fichas aju-zona__barrios" aria-label=${`Barrios de ${zona.nombre}`}>
      ${zona.barrios.map((b) => html`<li class="aju-ficha" key=${b}><span>${b}</span>
        ${editable && html`<button type="button" class="aju-ficha__quitar" aria-label=${`Quitar ${b}`} onClick=${() => quitar(b)}><${Icono} nombre="x" tamano=${16} /></button>`}
      </li>`)}
      ${!zona.barrios.length && html`<li class="aju-lista__vacia">Sin barrios todavía</li>`}
    </ul>
    ${editable && html`<form class="aju-lista__anadir" onSubmit=${(ev) => { ev.preventDefault(); anadir(); }}>
      <${Campo} etiqueta=${`Añadir barrio a ${zona.nombre}`} etiquetaOculta valor=${nuevo} alCambiar=${setNuevo} marcador="Nombre del barrio" />
      <${Boton} tipo="submit" icono="plus">Añadir</${Boton}>
    </form>`}
  </${Tarjeta}>`;
}

export default function Cobertura() {
  const consulta = usarConsulta('zonas.listar', {});
  const usuarios = usarConsulta('usuarios.listar', {});
  const [creando, setCreando] = useState(false);
  const [nueva, setNueva] = useState({ nombre: '', estado: 'cubierta' });
  const [errorNueva, setErrorNueva] = useState(/** @type {string|null} */ (null));
  const editable = puedo('ajustes.horarios');
  const tecnicosDe = (id) => (usuarios.datos.value || []).filter((u) => u.rol === 'tecnico' && u.activo !== false && u.zonas?.includes(id));

  /** @param {any} zona @param {any} parche */
  const guardar = async (zona, parche) => {
    const r = await api.zonas.guardar({ zona: { id: zona.id, ...parche }, version: zona.version });
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); consulta.recargar(); return false; }
    consulta.recargar();
    const que = parche.estado ? `${zona.nombre} ahora está «${ESTADOS[parche.estado].etiqueta.toLowerCase()}»` : `Barrios de ${zona.nombre} actualizados`;
    notificar({ tono: 'exito', texto: `${que}. Rige para las reservas desde ahora.` });
    return true;
  };
  const crear = async () => {
    const r = await api.zonas.guardar({ zona: { nombre: nueva.nombre, estado: nueva.estado, barrios: [] } });
    if (!r.ok) { setErrorNueva(r.error.mensaje); return; }
    setCreando(false);
    setNueva({ nombre: '', estado: 'cubierta' });
    consulta.recargar();
    notificar({ tono: 'exito', texto: `Zona ${r.datos.nombre} creada. Añádele sus barrios.` });
  };

  return html`<${MarcoAjustes} activa="cobertura" titulo="Cobertura"
    descripcion="Barrios de Santa Marta donde se hacen mantenimientos e instalaciones a domicilio."
    acciones=${editable && html`<${Boton} variante="principal" icono="plus" alPulsar=${() => { setErrorNueva(null); setCreando(true); }}>Nueva zona</${Boton}>`}>
    <${SegunConsulta} consulta=${consulta} esqueleto=${html`<${Esqueleto} forma="tarjeta" filas=${4} />`}
      vacio=${html`<${Vacio} ilustracion="pecera" titulo="Aún no hay zonas" texto="Crea la primera zona y añade los barrios que atiende el equipo técnico."
        accion=${editable ? { etiqueta: 'Nueva zona', alPulsar: () => setCreando(true) } : undefined} />`}>
      ${(zonas) => {
        const cuenta = (estado) => zonas.filter((z) => z.estado === estado).reduce((n, z) => n + z.barrios.length, 0);
        return html`
          <div class="aju-cifras" aria-label="Resumen de cobertura">
            ${Object.entries(ESTADOS).map(([k, e]) => html`<div class="aju-cifra" key=${k}>
              <span class="aju-cifra__valor">${formatoNumero(cuenta(k))}</span><span class="aju-cifra__etiqueta">${e.cifra}</span>
            </div>`)}
          </div>
          ${!editable && html`<${Aviso} tono="info" titulo="Solo lectura">Coordinación y Administración cambian la cobertura.</${Aviso}>`}
          <${ComprobarBarrio} zonas=${zonas} />
          <div class="aju-zonas">
            ${zonas.map((z) => html`<${TarjetaZona} key=${z.id} zona=${z} tecnicos=${tecnicosDe(z.id)} editable=${editable} alGuardar=${(p) => guardar(z, p)} />`)}
          </div>`;
      }}
    </${SegunConsulta}>
    <${Dialogo} abierto=${creando} titulo="Nueva zona" descripcion="Después de crearla añade sus barrios. Rige para las reservas desde ahora."
      alCerrar=${() => setCreando(false)}
      acciones=${[{ etiqueta: 'Cancelar', variante: 'discreto', alPulsar: () => setCreando(false) }, { etiqueta: 'Crear zona', variante: 'principal', alPulsar: crear }]}>
      <div class="aju-formulario">
        <${Campo} etiqueta="Nombre de la zona" valor=${nueva.nombre} alCambiar=${(v) => { setNueva({ ...nueva, nombre: v }); setErrorNueva(null); }} error=${errorNueva || undefined} marcador="Por ejemplo: Sur" />
        <div class="aju-formulario__campo">
          <p class="aju-formulario__etiqueta">Estado</p>
          <${Segmentado} etiqueta="Estado de la zona nueva" tamano="sm" opciones=${OPCIONES_ESTADO} valor=${nueva.estado} alCambiar=${(v) => setNueva({ ...nueva, estado: v })} />
        </div>
      </div>
    </${Dialogo}>
  </${MarcoAjustes}>`;
}
