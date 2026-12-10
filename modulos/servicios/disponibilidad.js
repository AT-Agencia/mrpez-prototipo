// @ts-check
/**
 * `#/servicios/disponibilidad` (PV-14): disponibilidad semanal y bloqueos por técnico. Solo se
 * ofrecen horarios dentro de lo que se carga aquí. El técnico edita la suya; coordinación, la de todos.
 *
 * Consulta del hash: semana (fecha), tecnico.
 */
import { html } from '../../app/html.js';
import { useState, useEffect } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { navegar, construir } from '../../app/enrutador.js';
import { usarEstilos } from '../../app/estilos.js';
import { sumarDias, diaCivil, horaCivil, instante as instanteDe, diaSemana } from '../../nucleo/tiempo.js';
import { formatoFecha, pluralizar } from '../../nucleo/formato.js';
import {
  Boton, Campo, Selector, Interruptor, Aviso, Vacio, ErrorCarga, Esqueleto, Icono, Chip, notificar,
} from '../../ui/index.js';
import { NavServicios, Cabecera, permite, hoy, semanaDe, textoSemana, rolActual, usuarioActual } from './comun.js';


/** Disponibilidad del servidor → días editables. */
function aDias(lunes, bloques) {
  return Array.from({ length: 6 }, (_, i) => {
    const fecha = sumarDias(lunes, i);
    const delDia = bloques.filter((b) => diaCivil(b.inicio) === fecha);
    const franjas = delDia.filter((b) => b.tipo === 'disponible').map((b) => ({ inicio: horaCivil(b.inicio), fin: horaCivil(b.fin) }));
    const bloqueos = delDia.filter((b) => b.tipo === 'bloqueo').map((b) => ({ inicio: horaCivil(b.inicio), fin: horaCivil(b.fin), motivo: b.motivo ?? '' }));
    return { fecha, trabaja: franjas.length > 0, franjas: franjas.length ? franjas : [{ inicio: '08:00', fin: '12:00' }], bloqueos };
  });
}

/** Días editables → bloques para `agenda.guardarDisponibilidad`. */
const aBloques = (dias) => dias.filter((d) => d.trabaja).flatMap((d) => [
  ...d.franjas.map((f) => ({ inicio: instanteDe(d.fecha, f.inicio), fin: instanteDe(d.fecha, f.fin), tipo: 'disponible' })),
  ...d.bloqueos.map((b) => ({ inicio: instanteDe(d.fecha, b.inicio), fin: instanteDe(d.fecha, b.fin), tipo: 'bloqueo', motivo: b.motivo })),
]);

export default function Disponibilidad({ consulta = {} }) {
  usarEstilos(import.meta.url, './servicios.css');
  const q = consulta;
  const { lunes } = semanaDe(q.semana || hoy());
  const propio = rolActual() === 'tecnico';
  const personas = usarConsulta('sesion.personas', {});
  const tecnicos = (personas.datos.value ?? []).filter((u) => u.rol === 'tecnico' && u.activo !== false);
  const tecnicoId = propio ? usuarioActual()?.id : q.tecnico || tecnicos[0]?.id || null;
  const semana = usarConsulta(tecnicoId ? 'agenda.semana' : 'sesion.personas', tecnicoId ? { desde: lunes, tecnicoId } : {});
  const d = tecnicoId && semana.datos.value?.desde === lunes ? semana.datos.value : null;
  const puede = tecnicoId ? permite('servicios.disponibilidad', { tecnicoId }) : false;
  const [dias, setDias] = useState(/** @type {any[]|null} */ (null));
  const [base, setBase] = useState('');
  const [enCurso, setEnCurso] = useState(false);
  const [error, setError] = useState(/** @type {string|null} */ (null));

  const clave = `${lunes}|${tecnicoId}`;
  useEffect(() => {
    if (!d || d.tecnicos[0]?.id !== tecnicoId) return;
    const inicial = aDias(lunes, d.disponibilidad.filter((b) => b.tecnicoId === tecnicoId));
    setDias(inicial);
    setBase(JSON.stringify(inicial));
    setError(null);
  }, [clave, d && JSON.stringify(d.disponibilidad.filter((b) => b.tecnicoId === tecnicoId).map((b) => b.id + b.version))]);

  const sucio = dias && JSON.stringify(dias) !== base;
  const ir = (cambios) => {
    const s = { ...q, ...cambios };
    for (const k of Object.keys(s)) if (!s[k]) delete s[k];
    navegar(construir('/servicios/disponibilidad', {}, s), { reemplazar: true });
  };
  const cambiarDia = (i, cambio) => setDias(dias.map((x, j) => (j === i ? { ...x, ...cambio } : x)));

  const jornadaHabitual = () => {
    const festivos = new Set((d?.festivos ?? []).map((f) => f.fecha));
    setDias(dias.map((x) => {
      const franjas = (d?.jornada?.[diaSemana(x.fecha)] ?? []).map(([inicio, fin]) => ({ inicio, fin }));
      return { ...x, trabaja: !festivos.has(x.fecha) && franjas.length > 0, franjas: franjas.length ? franjas : x.franjas };
    }));
  };
  const copiarAnterior = async () => {
    const r = await api.agenda.semana({ desde: sumarDias(lunes, -7), tecnicoId });
    if (!r.ok) { notificar({ tono: 'error', texto: r.error.mensaje }); return; }
    const previos = aDias(sumarDias(lunes, -7), r.datos.disponibilidad.filter((b) => b.tecnicoId === tecnicoId));
    if (!previos.some((x) => x.trabaja)) { notificar({ tono: 'info', texto: 'La semana anterior no tiene disponibilidad cargada.' }); return; }
    setDias(dias.map((x, i) => ({ ...previos[i], fecha: x.fecha })));
  };
  const guardar = async () => {
    setEnCurso(true);
    const r = await api.agenda.guardarDisponibilidad({ tecnicoId, desde: lunes, hasta: sumarDias(lunes, 6), bloques: aBloques(dias) });
    setEnCurso(false);
    if (!r.ok) { setError(r.error.mensaje); return; }
    setError(null);
    setBase(JSON.stringify(dias));
    semana.recargar();
    notificar({ tono: 'exito', texto: `Disponibilidad de la semana del ${textoSemana(lunes)} guardada.` });
  };

  const tecnico = tecnicos.find((t) => t.id === tecnicoId) ?? usuarioActual();
  const horas = dias ? dias.filter((x) => x.trabaja).reduce((s, x) => s + x.franjas.reduce((m, f) => m + Math.max(0, (Number(f.fin.slice(0, 2)) * 60 + Number(f.fin.slice(3))) - (Number(f.inicio.slice(0, 2)) * 60 + Number(f.inicio.slice(3)))), 0), 0) / 60 : 0;

  const cuerpo = () => {
    if (!tecnicoId && personas.estado.value === 'listo') return html`<${Vacio} ilustracion="manguera" titulo="No hay técnicos activos" texto="Cuando alguien del equipo técnico esté activo, aquí cargas su disponibilidad." />`;
    if (semana.estado.value === 'error' && !d) return html`<${ErrorCarga} mensaje=${semana.error.value?.mensaje} alReintentar=${() => semana.recargar()} />`;
    if (!d || !dias) return html`<${Esqueleto} forma="lista" filas=${6} />`;
    const sinCargar = !dias.some((x) => x.trabaja) && !sucio;
    return html`
      ${sinCargar && html`<${Aviso} tono="aviso" titulo="Semana sin disponibilidad cargada">Mientras no la cargues, no se ofrecen horarios de ${tecnico?.nombre?.split(' ')[0] ?? 'este técnico'} esa semana.</${Aviso}>`}
      ${puede && html`<div class="srv-cabecera__acciones">
        <${Boton} icono="calendar-days" alPulsar=${jornadaHabitual}>Usar la jornada habitual</${Boton}>
        <${Boton} icono="copy" alPulsar=${copiarAnterior}>Copiar la semana anterior</${Boton}>
      </div>`}
      <ol class="srv-disp" aria-label="Días de la semana">
        ${dias.map((x, i) => {
          const festivo = d.festivos.find((f) => f.fecha === x.fecha);
          return html`<li key=${x.fecha} class=${'srv-disp__dia' + (x.trabaja ? '' : ' es-libre')}>
            <div class="srv-disp__nombre">
              <strong>${formatoFecha(x.fecha, 'larga')}</strong>
              ${festivo && html`<${Chip} tono="aviso" icono="calendar-x">Festivo</${Chip}>`}
              <${Interruptor} etiqueta="Trabaja" activo=${x.trabaja} deshabilitado=${!puede} alCambiar=${(v) => cambiarDia(i, { trabaja: v })} />
            </div>
            ${x.trabaja ? html`<div class="srv-disp__franjas">
              ${x.franjas.map((f, k) => html`<div class="srv-disp__franja" key=${'f' + k}>
                <span class="srv-disp__etiqueta"><${Icono} nombre="clock" tamano=${16} />Disponible</span>
                <${Campo} etiquetaOculta etiqueta=${`Disponible desde, franja ${k + 1}`} tipo="hora" valor=${f.inicio} deshabilitado=${!puede} alCambiar=${(v) => cambiarDia(i, { franjas: x.franjas.map((g, j) => (j === k ? { ...g, inicio: v } : g)) })} />
                <span class="srv-tenue" aria-hidden="true">a</span>
                <${Campo} etiquetaOculta etiqueta=${`Disponible hasta, franja ${k + 1}`} tipo="hora" valor=${f.fin} deshabilitado=${!puede} alCambiar=${(v) => cambiarDia(i, { franjas: x.franjas.map((g, j) => (j === k ? { ...g, fin: v } : g)) })} />
                ${puede && x.franjas.length > 1 && html`<${Boton} variante="discreto" soloIcono icono="trash-2" etiqueta="Quitar franja" alPulsar=${() => cambiarDia(i, { franjas: x.franjas.filter((_, j) => j !== k) })} />`}
              </div>`)}
              ${x.bloqueos.map((b, k) => html`<div class="srv-disp__franja" key=${'b' + k}>
                <span class="srv-disp__etiqueta srv-disp__etiqueta--bloqueo"><${Icono} nombre="ban" tamano=${16} />Bloqueo</span>
                <${Campo} etiquetaOculta etiqueta=${`Bloqueo desde, ${k + 1}`} tipo="hora" valor=${b.inicio} deshabilitado=${!puede} alCambiar=${(v) => cambiarDia(i, { bloqueos: x.bloqueos.map((g, j) => (j === k ? { ...g, inicio: v } : g)) })} />
                <span class="srv-tenue" aria-hidden="true">a</span>
                <${Campo} etiquetaOculta etiqueta=${`Bloqueo hasta, ${k + 1}`} tipo="hora" valor=${b.fin} deshabilitado=${!puede} alCambiar=${(v) => cambiarDia(i, { bloqueos: x.bloqueos.map((g, j) => (j === k ? { ...g, fin: v } : g)) })} />
                <${Campo} clase="srv-disp__motivo" etiquetaOculta etiqueta="Motivo del bloqueo" valor=${b.motivo} deshabilitado=${!puede} marcador="Cita médica, capacitación…" alCambiar=${(v) => cambiarDia(i, { bloqueos: x.bloqueos.map((g, j) => (j === k ? { ...g, motivo: v } : g)) })} />
                ${puede && html`<${Boton} variante="discreto" soloIcono icono="trash-2" etiqueta="Quitar bloqueo" alPulsar=${() => cambiarDia(i, { bloqueos: x.bloqueos.filter((_, j) => j !== k) })} />`}
              </div>`)}
              ${puede && html`<div class="srv-disp__franja">
                <${Boton} tamano="sm" variante="discreto" icono="plus" alPulsar=${() => cambiarDia(i, { franjas: [...x.franjas, { inicio: '14:00', fin: '18:00' }] })}>Agregar franja</${Boton}>
                <${Boton} tamano="sm" variante="discreto" icono="ban" alPulsar=${() => cambiarDia(i, { bloqueos: [...x.bloqueos, { inicio: x.franjas[0]?.inicio ?? '08:00', fin: x.franjas[0]?.fin ?? '12:00', motivo: '' }] })}>Bloquear un rato</${Boton}>
              </div>`}
            </div>` : html`<p class="srv-tenue">${festivo ? festivo.nombre : 'No trabaja este día.'}</p>`}
          </li>`;
        })}
      </ol>
      ${error && html`<${Aviso} tono="peligro">${error}</${Aviso}>`}
      ${puede && html`<div class="srv-pie-acciones">
        <span class="srv-tenue">${horas ? `${pluralizar(Math.round(horas * 10) / 10, 'hora', 'horas')} disponibles en la semana` : ''}</span>
        <${Boton} variante="discreto" deshabilitado=${!sucio} alPulsar=${() => setDias(JSON.parse(base))}>Descartar cambios</${Boton}>
        <${Boton} variante="principal" icono="check" cargando=${enCurso} deshabilitado=${!sucio} alPulsar=${guardar}>Guardar disponibilidad</${Boton}>
      </div>`}`;
  };

  return html`<div class="srv-pagina">
    <${Cabecera} titulo=${propio ? 'Mi disponibilidad' : 'Disponibilidad del equipo'} descripcion=${`Semana del ${textoSemana(lunes)}`}
      acciones=${html`
        <${Boton} soloIcono icono="chevron-left" etiqueta="Semana anterior" alPulsar=${() => ir({ semana: sumarDias(lunes, -7) })} />
        <${Boton} soloIcono icono="chevron-right" etiqueta="Semana siguiente" alPulsar=${() => ir({ semana: sumarDias(lunes, 7) })} />`} />
    <${NavServicios} activa="disponibilidad" />
    ${!propio && tecnicos.length > 0 && html`<div class="srv-filtros-fila">
      <${Selector} etiqueta="Técnico" valor=${tecnicoId} alCambiar=${(v) => ir({ tecnico: v })} opciones=${tecnicos.map((t) => ({ valor: t.id, etiqueta: t.nombre }))} />
    </div>`}
    ${!puede && tecnicoId && html`<${Aviso} tono="info">Puedes consultar la disponibilidad; la cambia coordinación o el propio técnico.</${Aviso}>`}
    ${cuerpo()}
  </div>`;
}

