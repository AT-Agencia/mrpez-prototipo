// @ts-check
/**
 * `#/ajustes/equipo` (PV-20): personas del equipo con su rol, turno y estado; invitar, editar,
 * activar y desactivar. Cada cambio queda en el registro de actividad.
 */
import { html } from '../../app/html.js';
import { useState } from 'preact/hooks';
import { usarConsulta, api } from '../../app/api.js';
import { NOMBRES_ROL, ROLES } from '../../contratos/entidades.js';
import { DESCRIPCION_ROL } from '../../app/acceso.js';
import { formatoFecha, formatoNumero } from '../../nucleo/formato.js';
import {
  Boton, Campo, Selector, Segmentado, Chip, Avatar, Tabla, Panel, Menu, Aviso, Vacio, SegunConsulta, Esqueleto, notificar, confirmar,
} from '../../ui/index.js';
import { MarcoAjustes, usuarioActivo } from './comun.js';
import { BloqueReglas } from './reglas-ui.js';

const TURNOS = { manana: 'Mañana', tarde: 'Tarde' };
const TONO_ROL = { administracion: 'laguna', atencion: 'coral', coordinacion: 'neutro', tecnico: 'laguna' };

/** @param {any} u */
function estadoDe(u) {
  if (u.activo !== false) return { texto: 'Activo', tono: 'exito', icono: 'circle-check' };
  if (u.invitadoEn && !u.activadoEn && !u.desactivadoEn) return { texto: 'Invitación pendiente', tono: 'aviso', icono: 'mail' };
  return { texto: 'Desactivado', tono: 'neutro', icono: 'circle-pause' };
}

const VACIO_FORM = { nombre: '', correo: '', rol: 'atencion', turno: 'manana', zonas: [], capacidadHorasDia: 8 };

/** Panel de invitar o editar. @param {{persona:any|null, zonas:any[], alCerrar:()=>void, alGuardar:(u:any)=>void}} p */
function PanelPersona({ persona, zonas, alCerrar, alGuardar }) {
  const nueva = !persona?.id;
  const [f, setF] = useState(() => ({ ...VACIO_FORM, ...(persona || {}) }));
  const [error, setError] = useState(/** @type {string|null} */ (null));
  const [enCurso, setEnCurso] = useState(false);
  const poner = (k, v) => { setF((x) => ({ ...x, [k]: v })); setError(null); };
  const guardar = async () => {
    setEnCurso(true);
    const datos = { nombre: f.nombre, correo: f.correo, rol: f.rol, turno: f.turno, ...(f.rol === 'tecnico' ? { zonas: f.zonas, capacidadHorasDia: f.capacidadHorasDia } : {}) };
    const r = await api.usuarios.guardar(nueva ? { usuario: datos } : { usuario: { id: persona.id, ...datos }, version: persona.version });
    setEnCurso(false);
    if (!r.ok) { setError(r.error.mensaje); return; }
    alGuardar(r.datos);
  };
  return html`<${Panel} abierto titulo=${nueva ? 'Invitar a una persona' : `Editar a ${persona.nombre}`} alCerrar=${alCerrar}
    subtitulo=${nueva ? 'Queda como invitación pendiente hasta que la actives.' : undefined}
    pie=${html`<div class="aju-panel-pie">
      <${Boton} variante="discreto" alPulsar=${alCerrar}>Cancelar</${Boton}>
      <${Boton} variante="principal" icono=${nueva ? 'user-plus' : 'check'} cargando=${enCurso} alPulsar=${guardar}>${nueva ? 'Invitar' : 'Guardar cambios'}</${Boton}>
    </div>`}>
    <form class="aju-formulario" onSubmit=${(e) => { e.preventDefault(); guardar(); }}>
      ${error && html`<${Aviso} tono="peligro">${error}</${Aviso}>`}
      <${Campo} etiqueta="Nombre y apellido" valor=${f.nombre} alCambiar=${(v) => poner('nombre', v)} requerido autocomplete="off" />
      <${Campo} etiqueta="Correo" tipo="correo" valor=${f.correo} alCambiar=${(v) => poner('correo', v)} requerido
        ayuda=${nueva ? 'A este correo se dirige la invitación.' : undefined} />
      <${Selector} etiqueta="Rol" valor=${f.rol} alCambiar=${(v) => poner('rol', v)}
        opciones=${ROLES.map((r) => ({ valor: r, etiqueta: NOMBRES_ROL[r], descripcion: DESCRIPCION_ROL[r] }))}
        ayuda="El rol decide qué ve y qué puede hacer. Consulta el detalle en Permisos por rol." />
      <div class="aju-formulario__campo">
        <p class="aju-formulario__etiqueta" id="aju-turno">Turno</p>
        <${Segmentado} etiqueta="Turno" opciones=${[{ valor: 'manana', etiqueta: 'Mañana' }, { valor: 'tarde', etiqueta: 'Tarde' }]} valor=${f.turno} alCambiar=${(v) => poner('turno', v)} />
      </div>
      ${f.rol === 'tecnico' && html`
        <${Selector} etiqueta="Zonas que atiende" multiple valor=${f.zonas || []} alCambiar=${(v) => poner('zonas', v)}
          opciones=${zonas.filter((z) => z.estado !== 'fuera').map((z) => ({ valor: z.id, etiqueta: z.nombre, descripcion: z.barrios.slice(0, 3).join(', ') }))}
          marcador="Elige una o varias zonas" />
        <${Campo} etiqueta="Capacidad diaria" tipo="numero" valor=${f.capacidadHorasDia} sufijo="horas" min="2" max="10"
          alCambiar=${(v) => poner('capacidadHorasDia', v)} ayuda="Entre 2 y 10 horas. Sirve para calcular la ocupación de la agenda." />`}
    </form>
  </${Panel}>`;
}

export default function Equipo() {
  const consulta = usarConsulta('usuarios.listar', {});
  const zonas = usarConsulta('zonas.listar', {});
  const [editando, setEditando] = useState(/** @type {any} */ (undefined));
  const yo = usuarioActivo();
  const listaZonas = zonas.datos.value || [];
  const nombreZona = (id) => listaZonas.find((z) => z.id === id)?.nombre ?? '';

  const cambiarEstado = async (u, activo) => {
    if (!activo) {
      const ok = await confirmar({
        titulo: `¿Desactivar a ${u.nombre}?`,
        descripcion: 'Dejará de poder entrar a la aplicación. Su historial y todo lo que registró se conservan, y puedes volver a activarla cuando quieras.',
        confirmar: 'Desactivar', destructivo: true,
      });
      if (!ok) return;
    }
    const r = await api.usuarios.guardar({ usuario: { id: u.id, activo }, version: u.version });
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return; }
    consulta.recargar();
    notificar({ tono: 'exito', texto: activo ? `${u.nombre} ya puede entrar.` : `${u.nombre} quedó desactivada.`, ...(activo ? {} : { deshacer: () => api.usuarios.guardar({ usuario: { id: u.id, activo: true } }).then(() => consulta.recargar()) }) });
  };

  const columnas = [
    {
      clave: 'nombre', titulo: 'Persona', principal: true,
      render: (u) => html`<span class="aju-persona"><${Avatar} nombre=${u.nombre} tono=${TONO_ROL[u.rol]} />
        <span class="aju-persona__textos"><span class="aju-persona__nombre">${u.nombre}${u.id === yo && html` <span class="aju-persona__yo">(tú)</span>`}</span>
        <span class="aju-persona__correo">${u.correo || 'Sin correo'}</span></span></span>`,
    },
    { clave: 'rol', titulo: 'Rol', render: (u) => NOMBRES_ROL[u.rol] },
    { clave: 'turno', titulo: 'Turno', render: (u) => TURNOS[u.turno] ?? '—' },
    { clave: 'zonas', titulo: 'Zonas', ocultarEnMovil: true, render: (u) => (u.rol === 'tecnico' ? (u.zonas?.length ? u.zonas.map(nombreZona).join(', ') : 'Sin zonas') : '—') },
    {
      clave: 'estado', titulo: 'Estado', render: (u) => {
        const e = estadoDe(u);
        return html`<span class="aju-estado"><${Chip} tono=${e.tono} icono=${e.icono}>${e.texto}</${Chip}>
          ${e.texto === 'Invitación pendiente' && html`<span class="aju-estado__fecha">desde el ${formatoFecha(u.invitadoEn)}</span>`}</span>`;
      },
    },
    {
      clave: 'acciones', titulo: 'Acciones', alinear: 'der', render: (u) => {
        const e = estadoDe(u);
        return html`<${Menu} etiqueta=${`Acciones para ${u.nombre}`} disparador=${html`<${Boton} variante="discreto" tamano="sm" soloIcono icono="ellipsis" etiqueta=${`Acciones para ${u.nombre}`} />`}
          elementos=${[
            { etiqueta: 'Editar datos y rol', icono: 'pencil', alPulsar: () => setEditando(u) },
            e.texto === 'Activo'
              ? { etiqueta: 'Desactivar acceso', icono: 'user-x', peligro: true, deshabilitado: u.id === yo, alPulsar: () => cambiarEstado(u, false) }
              : { etiqueta: e.texto === 'Invitación pendiente' ? 'Activar ahora' : 'Volver a activar', icono: 'user-check', alPulsar: () => cambiarEstado(u, true) },
          ]} />`;
      },
    },
  ];

  return html`<${MarcoAjustes} activa="equipo" titulo="Equipo"
    descripcion="Quién trabaja en la tienda, con qué rol y en qué turno. Desactivar a alguien conserva su historial."
    acciones=${html`<${Boton} variante="principal" icono="user-plus" alPulsar=${() => setEditando(null)}>Invitar persona</${Boton}>`}>
    <${SegunConsulta} consulta=${consulta} esqueleto=${html`<${Esqueleto} forma="tabla" filas=${6} />`}
      vacio=${html`<${Vacio} ilustracion="pecera" titulo="Todavía no hay nadie en el equipo" texto="Invita a la primera persona para repartir el trabajo." accion=${{ etiqueta: 'Invitar persona', alPulsar: () => setEditando(null) }} />`}>
      ${(lista) => {
        const activos = lista.filter((u) => u.activo !== false);
        const pendientes = lista.filter((u) => estadoDe(u).texto === 'Invitación pendiente');
        return html`
          <div class="aju-cifras" aria-label="Resumen del equipo">
            <div class="aju-cifra"><span class="aju-cifra__valor">${formatoNumero(activos.length)}</span><span class="aju-cifra__etiqueta">personas activas</span></div>
            ${ROLES.map((r) => html`<div class="aju-cifra" key=${r}><span class="aju-cifra__valor">${formatoNumero(activos.filter((u) => u.rol === r).length)}</span><span class="aju-cifra__etiqueta">${NOMBRES_ROL[r]}</span></div>`)}
          </div>
          ${pendientes.length > 0 && html`<${Aviso} tono="info" titulo=${pendientes.length === 1 ? '1 invitación pendiente' : `${pendientes.length} invitaciones pendientes`}>
            Actívala desde el menú de acciones cuando la persona confirme que recibió el acceso.
          </${Aviso}>`}
          <${Tabla} etiqueta="Personas del equipo" columnas=${columnas} filas=${lista} claveFila=${(u) => u.id} />`;
      }}
    </${SegunConsulta}>
    <${BloqueReglas} pagina="equipo" />
    ${editando !== undefined && html`<${PanelPersona} persona=${editando} zonas=${listaZonas} alCerrar=${() => setEditando(undefined)}
      alGuardar=${(u) => { const nueva = !editando?.id; setEditando(undefined); consulta.recargar(); notificar({ tono: 'exito', texto: nueva ? `Invitación registrada para ${u.nombre}.` : `Datos de ${u.nombre} guardados.` }); }} />`}
  </${MarcoAjustes}>`;
}
