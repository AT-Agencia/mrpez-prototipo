// @ts-check
/**
 * Diálogos de Servicios (PV-14): agendar una visita (desde un cupo, una solicitud o un cliente),
 * reprogramar con vista previa del mensaje, cancelar con motivo y verificar la dirección.
 */
import { html } from '../../app/html.js';
import { useState, useEffect } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { sumarDias, diaCivil, diferenciaMinutos, compararInstantes } from '../../nucleo/tiempo.js';
import { formatoFecha, formatoHora } from '../../nucleo/formato.js';
import {
  Dialogo, Boton, Campo, Selector, Casilla, Aviso, Esqueleto, ErrorCarga, Icono, notificar,
} from '../../ui/index.js';
import {
  BuscarCliente, hoy, permite, textoCupo, textoDuracion, MOTIVOS_CANCELACION,
} from './comun.js';

/** ¿La respuesta es una lista de cupos? (al cambiar de consulta, un instante quedan los datos anteriores) */
const esCupos = (/** @type {any} */ x) => Array.isArray(x) && x.every((c) => c?.inicio && c?.tecnicoId);

/** Primer nombre (o razón social completa). @param {any} c */
export const nombreCorto = (c) => (!c ? '' : c.tipo === 'empresa' ? c.nombre : String(c.nombre).split(' ')[0]);

/** Texto de la plantilla «Confirmación de visita» con los datos de la cita. */
export function textoConfirmacion(cliente, servicio, inicio) {
  return `Hola ${nombreCorto(cliente)}, quedó agendada tu visita de ${String(servicio ?? 'mantenimiento').toLowerCase()} para el ${formatoFecha(inicio, 'larga')} a las ${formatoHora(inicio)}. Si necesitas cambiarla, hazlo desde el enlace.`.replace('m.. ', 'm. ');
}

/** Vista previa de un mensaje que saldrá por WhatsApp. @param {{texto: string, boton?: string, nota?: string}} p */
export function VistaMensaje({ texto, boton, nota }) {
  return html`<figure class="srv-mensaje">
    <figcaption class="srv-mensaje__titulo"><${Icono} nombre="whatsapp" tamano=${16} />Mensaje que recibirá el cliente</figcaption>
    <blockquote class="srv-mensaje__burbuja">
      <p>${texto}</p>
      ${boton && html`<span class="srv-mensaje__boton"><${Icono} nombre="link" tamano=${16} />${boton}</span>`}
    </blockquote>
    ${nota && html`<p class="srv-tenue srv-mensaje__nota">${nota}</p>`}
  </figure>`;
}

/** Cupos agrupados por día para elegir con el teclado o el dedo. */
function ListaCupos({ cupos, elegido, alElegir, tecnicos = [] }) {
  const porDia = new Map();
  for (const c of cupos) {
    const d = diaCivil(c.inicio);
    if (!porDia.has(d)) porDia.set(d, []);
    porDia.get(d).push(c);
  }
  const nombre = (id) => tecnicos.find((t) => t.id === id)?.nombre?.split(' ')[0] ?? '';
  return html`<div class="srv-cupos" role="group" aria-label="Horarios libres">
    ${[...porDia.entries()].map(([dia, lista]) => html`<div class="srv-cupos__dia" key=${dia}>
      <p class="srv-cupos__fecha">${formatoFecha(dia, 'larga')}</p>
      <div class="srv-cupos__horas">
        ${lista.slice(0, 16).map((c) => {
          const activo = elegido && elegido.inicio === c.inicio && elegido.tecnicoId === c.tecnicoId;
          return html`<button type="button" key=${c.inicio + c.tecnicoId} class=${'srv-cupo' + (activo ? ' es-activo' : '')} aria-pressed=${activo ? 'true' : 'false'}
            onClick=${() => alElegir(c)}>
            <span class="srv-cupo__hora">${formatoHora(c.inicio)}</span>
            ${tecnicos.length > 1 && html`<span class="srv-cupo__tecnico">${nombre(c.tecnicoId)}</span>`}
          </button>`;
        })}
      </div>
    </div>`)}
  </div>`;
}

/**
 * Verificación de la dirección dentro de otro flujo.
 * @param {{cliente: any, zonas: any[], alVerificar: () => void}} p
 */
export function FormVerificar({ cliente, zonas, alVerificar }) {
  const [direccion, setDireccion] = useState(cliente?.direccion ?? '');
  const [zonaId, setZonaId] = useState(cliente?.zonaId ?? '');
  const [error, setError] = useState(/** @type {string|null} */ (null));
  const [enCurso, setEnCurso] = useState(false);
  const opciones = zonas.map((z) => ({ valor: z.id, etiqueta: z.nombre, descripcion: z.estado === 'fuera' ? 'Fuera de cobertura' : z.estado === 'revisar' ? 'Cobertura por confirmar' : 'Con cobertura' }));
  const verificar = async () => {
    setEnCurso(true);
    const r = await api.solicitudes.verificarDireccion({ clienteId: cliente.id, zonaId, direccion });
    setEnCurso(false);
    if (!r.ok) { setError(r.error.mensaje); return; }
    setError(null);
    notificar({ tono: 'exito', texto: `Dirección de ${cliente.nombre} verificada.` });
    alVerificar();
  };
  return html`<div class="srv-verificar">
    <${Campo} etiqueta="Dirección completa" valor=${direccion} alCambiar=${setDireccion} marcador="Calle, número, apartamento o casa" requerido />
    <${Selector} etiqueta="Zona" opciones=${opciones} valor=${zonaId} alCambiar=${setZonaId} marcador="Elige la zona" />
    ${error && html`<${Aviso} tono="peligro">${error}</${Aviso}>`}
    <div><${Boton} icono="map-pin" cargando=${enCurso} deshabilitado=${!zonaId || direccion.trim().length < 6} alPulsar=${verificar}>Verificar dirección</${Boton}></div>
  </div>`;
}

/**
 * Agendar una visita. Puede llegar con un cupo de la grilla, con una solicitud o con un cliente.
 * @param {{abierto: boolean, alCerrar: (cita?: any) => void, cupo?: {inicio: string, tecnicoId: string}|null, solicitud?: any, clienteId?: string|null}} p
 */
export function DialogoAgendar({ abierto, alCerrar, cupo = null, solicitud = null, clienteId = null }) {
  const [cliente, setCliente] = useState(/** @type {any} */ (solicitud?.cliente ?? (clienteId ? { id: clienteId, nombre: '' } : null)));
  const [acuarioIds, setAcuarioIds] = useState(/** @type {string[]} */ (solicitud?.acuarioIds ?? []));
  const [tipoServicioId, setTipo] = useState(solicitud?.tipoServicioId ?? '');
  const [fecha, setFecha] = useState(cupo ? diaCivil(cupo.inicio) : sumarDias(hoy(), 1));
  const [elegido, setElegido] = useState(/** @type {any} */ (null));
  const [enCurso, setEnCurso] = useState(false);
  const [error, setError] = useState(/** @type {string|null} */ (null));

  const meta = usarConsulta('agenda.semana', { desde: fecha });
  const ficha = usarConsulta(cliente?.id ? 'clientes.obtener' : 'sesion.personas', cliente?.id ? { id: cliente.id } : {});
  const datosCliente = cliente?.id && ficha.datos.value?.cliente?.id === cliente.id ? ficha.datos.value : null;
  const c = datosCliente?.cliente ?? null;
  const acuarios = (datosCliente?.acuarios ?? []).filter((a) => a.estado !== 'retirado');
  const tipos = meta.datos.value?.tipos ?? [];
  const zonas = meta.datos.value?.zonas ?? [];
  const tecnicos = meta.datos.value?.tecnicos ?? [];
  const tipo = tipos.find((t) => t.id === tipoServicioId);
  const zona = c?.zonaId ? zonas.find((z) => z.id === c.zonaId) : null;
  const verificada = !!c?.direccionVerificada && zona?.estado !== 'fuera';
  const listo = !!(c && tipo && (tipo.tipo !== 'mantenimiento' || acuarioIds.length) && verificada);
  const desde = cupo ? diaCivil(cupo.inicio) : fecha;
  const cupos = usarConsulta(listo ? 'agenda.cupos' : 'sesion.personas', listo
    ? { tipoServicioId, acuarioIds, zonaId: c.zonaId, desde, hasta: cupo ? desde : sumarDias(desde, 5), tecnicoId: cupo?.tecnicoId ?? null } : {});
  const libres = listo && esCupos(cupos.datos.value) ? cupos.datos.value : [];
  const exacto = cupo ? libres.find((x) => x.inicio === cupo.inicio || compararInstantes(x.inicio, cupo.inicio) === 0) : null;

  // Al abrir con un cupo de la grilla, si cabe, queda elegido.
  useEffect(() => { if (exacto && !elegido) setElegido(exacto); }, [exacto?.inicio]);
  // Tipo por defecto: mantenimiento.
  useEffect(() => { if (!tipoServicioId && tipos.length) setTipo(tipos.find((t) => t.tipo === 'mantenimiento')?.id ?? tipos[0].id); }, [tipos.length]);
  // Un solo acuario: elegido de una vez.
  useEffect(() => { if (acuarios.length === 1 && !acuarioIds.length) setAcuarioIds([acuarios[0].id]); }, [acuarios.length]);

  const reservar = async () => {
    if (!elegido || !c) return;
    setEnCurso(true);
    const r = await api.agenda.reservar({
      clienteId: c.id, acuarioIds, tipoServicioId, inicio: elegido.inicio, tecnicoId: elegido.tecnicoId,
      origen: 'equipo', solicitudId: solicitud?.id ?? null,
    });
    setEnCurso(false);
    if (!r.ok) { setError(r.error.mensaje); return; }
    const t = tecnicos.find((x) => x.id === r.datos.tecnicoId);
    notificar({ tono: 'exito', texto: `Visita agendada: ${textoCupo(r.datos.inicio)}${t ? ` con ${t.nombre.split(' ')[0]}` : ''}.` });
    alCerrar(r.datos);
  };

  const cuerpoCupos = () => {
    if (!c) return null;
    if (!verificada) {
      return html`<${Aviso} tono="aviso" titulo=${zona?.estado === 'fuera' ? 'Dirección fuera de la zona de cobertura' : 'Verifica la dirección antes de agendar'}>
        ${zona?.estado === 'fuera' ? 'Con esta zona no se pueden agendar visitas. Corrige la dirección si cambió.' : 'Confirma la dirección con el cliente y elige su zona; así se calcula el traslado del técnico.'}
      </${Aviso}>
      <${FormVerificar} cliente=${c} zonas=${zonas} alVerificar=${() => ficha.recargar()} />`;
    }
    if (!listo) return html`<p class="srv-tenue">Elige ${tipo?.tipo === 'mantenimiento' ? 'al menos un acuario' : 'el tipo de servicio'} para ver los horarios libres.</p>`;
    if (cupos.estado.value === 'error') return html`<${ErrorCarga} mensaje=${cupos.error.value?.mensaje} alReintentar=${() => cupos.recargar()} />`;
    if (cupos.estado.value === 'cargando' && !libres.length) return html`<${Esqueleto} forma="lista" filas=${3} />`;
    return html`
      ${cupo && !exacto && html`<${Aviso} tono="aviso">No cabe a las ${formatoHora(cupo.inicio)}: se cruza con otra visita o con el traslado. ${libres.length ? 'Estos horarios del mismo día sí sirven.' : 'Ese día no quedan horarios libres con este técnico.'}</${Aviso}>`}
      ${!cupo && html`<div class="srv-fila-campos">
        <${Campo} etiqueta="Buscar desde" tipo="fecha" valor=${fecha} alCambiar=${(v) => { setFecha(v); setElegido(null); }} />
      </div>`}
      ${libres.length ? html`<${ListaCupos} cupos=${libres} elegido=${elegido} alElegir=${setElegido} tecnicos=${tecnicos} />`
        : !cupo && html`<p class="srv-tenue">No hay horarios libres esos días. Prueba otra fecha o agrega al cliente a la lista de espera desde Solicitudes.</p>`}`;
  };

  const duracion = elegido ? diferenciaMinutos(elegido.inicio, elegido.fin) : null;
  return html`<${Dialogo} abierto=${abierto} titulo="Agendar visita"
    descripcion=${cupo ? `${textoCupo(cupo.inicio)} con ${tecnicos.find((t) => t.id === cupo.tecnicoId)?.nombre ?? 'el técnico'}` : solicitud ? `Solicitud de ${solicitud.cliente?.nombre}` : 'Elige el cliente, el servicio y el horario.'}
    alCerrar=${() => alCerrar()}
    acciones=${[
      { etiqueta: 'Cancelar', variante: 'discreto', alPulsar: () => alCerrar() },
      { etiqueta: 'Agendar visita', variante: 'principal', cargando: enCurso, alPulsar: reservar },
    ]}>
    <div class="srv-dialogo-agendar">
      ${solicitud ? html`<p class="srv-dialogo-agendar__cliente"><strong>${solicitud.cliente?.nombre}</strong> · ${solicitud.tipoServicio?.nombre}</p>`
        : html`<${BuscarCliente} valor=${cliente?.nombre ? cliente : c ? { ...c } : null} alCambiar=${(v) => { setCliente(v); setAcuarioIds([]); setElegido(null); }} />`}
      ${c && !solicitud && html`<${Selector} etiqueta="Servicio" valor=${tipoServicioId} alCambiar=${(v) => { setTipo(v); setElegido(null); }}
        opciones=${tipos.map((t) => ({ valor: t.id, etiqueta: t.nombre }))} />`}
      ${c && !solicitud && acuarios.length > 0 && html`<fieldset class="srv-acuarios">
        <legend>Acuarios</legend>
        ${acuarios.map((a) => html`<${Casilla} key=${a.id} etiqueta=${`${a.nombre}${a.litros ? ` · ${a.litros} L` : ''}`}
          marcado=${acuarioIds.includes(a.id)} alCambiar=${(v) => { setAcuarioIds(v ? [...acuarioIds, a.id] : acuarioIds.filter((x) => x !== a.id)); setElegido(null); }} />`)}
      </fieldset>`}
      ${c && !solicitud && !acuarios.length && ficha.estado.value === 'listo' && html`<p class="srv-tenue">Este cliente no tiene acuarios registrados. Regístralos en su ficha para agendar un mantenimiento.</p>`}
      ${cuerpoCupos()}
      ${elegido && c && html`<div class="srv-resumen-reserva">
        <p><${Icono} nombre="calendar-check" tamano=${16} /> ${formatoFecha(elegido.inicio, 'larga')}, ${formatoHora(elegido.inicio)} a ${formatoHora(elegido.fin)} (${textoDuracion(duracion)})</p>
        <${VistaMensaje} texto=${textoConfirmacion(c, tipo?.nombre, elegido.inicio)} boton="Cambiar la visita"
          nota="Sale por la plantilla aprobada de confirmación. Los recordatorios del día anterior y del mismo día quedan programados." />
      </div>`}
      ${error && html`<${Aviso} tono="peligro">${error}</${Aviso}>`}
    </div>
  </${Dialogo}>`;
}

/**
 * Reprogramar: con destino (arrastre o teclado) muestra la confirmación; sin destino, deja elegir el cupo.
 * @param {{abierto: boolean, cita: any, destino?: {inicio: string, tecnicoId: string}|null, tecnicos: any[], alCerrar: (hecho?: boolean) => void}} p
 */
export function DialogoReprogramar({ abierto, cita, destino = null, tecnicos = [], alCerrar }) {
  const [fecha, setFecha] = useState(diaCivil(cita.inicio));
  const [elegido, setElegido] = useState(/** @type {any} */ (destino));
  const [enCurso, setEnCurso] = useState(false);
  const [error, setError] = useState(/** @type {string|null} */ (null));
  const puedeReasignar = permite('servicios.reasignar');
  const cupos = usarConsulta(destino ? 'sesion.personas' : 'agenda.cupos', destino ? {} : {
    citaId: cita.id, desde: compararInstantes(fecha, hoy()) < 0 ? hoy() : fecha, hasta: sumarDias(fecha, 5), tecnicoId: puedeReasignar ? null : cita.tecnicoId,
  });
  const libres = !destino && esCupos(cupos.datos.value) ? cupos.datos.value : [];
  const tecnico = (id) => tecnicos.find((t) => t.id === id)?.nombre ?? 'Sin técnico';

  const mover = async () => {
    if (!elegido) return;
    setEnCurso(true);
    const r = await api.agenda.reprogramar({ citaId: cita.id, version: cita.version, inicio: elegido.inicio, tecnicoId: elegido.tecnicoId });
    setEnCurso(false);
    if (!r.ok) { setError(r.error.codigo === 'CONFLICTO_VERSION' ? 'Alguien cambió esta visita hace un momento. Cierra y vuelve a intentarlo.' : r.error.mensaje); return; }
    notificar({ tono: 'exito', texto: `Visita de ${cita.cliente?.nombre} movida: ${textoCupo(r.datos.cita.inicio)}; le avisamos por WhatsApp.` });
    alCerrar(true);
  };

  return html`<${Dialogo} abierto=${abierto} titulo=${destino ? '¿Mover esta visita?' : 'Reprogramar visita'}
    descripcion=${`${cita.cliente?.nombre} · ahora: ${textoCupo(cita.inicio)} con ${tecnico(cita.tecnicoId)}`}
    alCerrar=${() => alCerrar()}
    acciones=${[
      { etiqueta: 'Cancelar', variante: 'discreto', alPulsar: () => alCerrar() },
      { etiqueta: 'Mover y avisar', variante: 'principal', cargando: enCurso, alPulsar: mover },
    ]}>
    <div class="srv-dialogo-agendar">
      ${!destino && html`
        <div class="srv-fila-campos"><${Campo} etiqueta="Buscar desde" tipo="fecha" valor=${fecha} alCambiar=${(v) => { setFecha(v); setElegido(null); }} /></div>
        ${cupos.estado.value === 'error' ? html`<${ErrorCarga} mensaje=${cupos.error.value?.mensaje} alReintentar=${() => cupos.recargar()} />`
          : cupos.estado.value === 'cargando' && !libres.length ? html`<${Esqueleto} forma="lista" filas=${3} />`
            : libres.length ? html`<${ListaCupos} cupos=${libres} elegido=${elegido} alElegir=${setElegido} tecnicos=${puedeReasignar ? tecnicos : []} />`
              : html`<p class="srv-tenue">No hay horarios libres esos días. Prueba con otra fecha.</p>`}`}
      ${elegido && html`<div class="srv-resumen-reserva">
        <p class="srv-cambio">
          <span><span class="srv-tenue">De</span> ${textoCupo(cita.inicio)}${cita.tecnicoId !== elegido.tecnicoId ? ` · ${tecnico(cita.tecnicoId)}` : ''}</span>
          <${Icono} nombre="arrow-right" tamano=${16} />
          <span><span class="srv-tenue">A</span> <strong>${textoCupo(elegido.inicio)}</strong>${cita.tecnicoId !== elegido.tecnicoId ? ` · ${tecnico(elegido.tecnicoId)}` : ''}</span>
        </p>
        <${VistaMensaje} texto=${textoConfirmacion(cita.cliente, cita.tipoServicio?.nombre, elegido.inicio)} boton="Cambiar la visita"
          nota="Los recordatorios se reprograman para la nueva hora." />
      </div>`}
      ${error && html`<${Aviso} tono="peligro">${error}</${Aviso}>`}
    </div>
  </${Dialogo}>`;
}

/** @param {{abierto: boolean, cita: any, alCerrar: (hecho?: boolean) => void}} p */
export function DialogoCancelar({ abierto, cita, alCerrar }) {
  const [motivo, setMotivo] = useState('');
  const [detalle, setDetalle] = useState('');
  const [enCurso, setEnCurso] = useState(false);
  const [error, setError] = useState(/** @type {string|null} */ (null));
  const texto = motivo === 'Otro motivo' ? detalle.trim() : motivo;
  const cancelar = async () => {
    if (!texto) { setError('Elige el motivo de la cancelación.'); return; }
    setEnCurso(true);
    const r = await api.agenda.cancelar({ citaId: cita.id, version: cita.version, motivo: texto });
    setEnCurso(false);
    if (!r.ok) { setError(r.error.mensaje); return; }
    notificar({ tono: 'exito', texto: `Visita de ${cita.cliente?.nombre} cancelada. El cupo se ofrece a la lista de espera.` });
    alCerrar(true);
  };
  return html`<${Dialogo} abierto=${abierto} destructivo titulo="¿Cancelar esta visita?"
    descripcion=${`${cita.cliente?.nombre} · ${textoCupo(cita.inicio)}. El cupo queda libre y se ofrece al primero compatible de la lista de espera.`}
    alCerrar=${() => alCerrar()}
    acciones=${[
      { etiqueta: 'Volver', variante: 'secundario', alPulsar: () => alCerrar() },
      { etiqueta: 'Cancelar visita', variante: 'peligro', cargando: enCurso, alPulsar: cancelar },
    ]}>
    <div class="srv-dialogo-agendar">
      <${Selector} etiqueta="Motivo" valor=${motivo} alCambiar=${setMotivo} opciones=${MOTIVOS_CANCELACION.map((m) => ({ valor: m, etiqueta: m }))} requerido />
      ${motivo === 'Otro motivo' && html`<${Campo} etiqueta="Cuéntanos el motivo" tipo="area" valor=${detalle} alCambiar=${setDetalle} />`}
      <${VistaMensaje} texto=${`Hola ${nombreCorto(cita.cliente)}, tuvimos que cancelar tu visita de ${String(cita.tipoServicio?.nombre ?? 'mantenimiento').toLowerCase()} del ${formatoFecha(cita.inicio, 'larga')}. Escríbenos por aquí y te ayudamos a elegir otra fecha.`}
        nota="Si la conversación lleva más de 24 horas sin respuesta del cliente, WhatsApp no deja enviar texto libre: llámalo para avisarle." />
      ${error && html`<${Aviso} tono="peligro">${error}</${Aviso}>`}
    </div>
  </${Dialogo}>`;
}

/** Diálogo para verificar la dirección desde Solicitudes. @param {{abierto: boolean, clienteId: string, alCerrar: (hecho?: boolean) => void}} p */
export function DialogoVerificar({ abierto, clienteId, alCerrar }) {
  const ficha = usarConsulta('clientes.obtener', { id: clienteId });
  const meta = usarConsulta('agenda.semana', { desde: hoy() });
  const c = ficha.datos.value?.cliente;
  return html`<${Dialogo} abierto=${abierto} titulo="Verificar dirección" descripcion=${c ? `${c.nombre}${c.barrio ? ` · barrio ${c.barrio}` : ''}` : ''}
    alCerrar=${() => alCerrar()} acciones=${[{ etiqueta: 'Cerrar', variante: 'discreto', alPulsar: () => alCerrar() }]}>
    ${!c || !meta.datos.value ? html`<${Esqueleto} forma="texto" filas=${3} />`
      : html`<${FormVerificar} cliente=${c} zonas=${meta.datos.value.zonas} alVerificar=${() => alCerrar(true)} />`}
  </${Dialogo}>`;
}

