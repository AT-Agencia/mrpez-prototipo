// @ts-check
/**
 * `#/p/reserva/:token` (PV-16): el cliente elige el día y la hora de su visita entre los cupos reales,
 * confirma la dirección verificada y deja indicaciones para llegar. Con el mismo enlace ve su visita,
 * la cambia o la cancela hasta el plazo de la tienda; si no hay cupos, se une a la lista de espera.
 * Sin sesión: el enlace personal identifica al cliente.
 */
import { html } from '../../app/html.js';
import { useState, useRef, useEffect } from 'preact/hooks';
import { api, usarConsulta } from '../../app/api.js';
import { navegar } from '../../app/enrutador.js';
import { usarEstilos } from '../../app/estilos.js';
import { formatoFecha, formatoHora, formatoNumero, formatoPesos } from '../../nucleo/formato.js';
import { Boton, Icono, Aviso, Chip, Campo, Segmentado, confirmar, notificar, claseSi } from '../../ui/index.js';
import {
  SegunEnlace, EnlaceNoDisponible, EscribenosPorWhatsApp, TarjetaVisita, BotonCalendario, SelectorCupo, Ilustracion,
  textoAcuarios, textoValor, textoMomento, textoDuracion, enFrase, sinPuntoFinal,
} from './comun.js';

usarEstilos(import.meta.url, './publico.css');

const FOTOS = { mantenimiento: 'servicio-mantenimiento.png', instalacion: 'servicio-instalacion.png', asesoria: 'servicio-asesoria.png' };
const DIAS_SEMANA = [
  { valor: 1, etiqueta: 'Lun', nombre: 'lunes' }, { valor: 2, etiqueta: 'Mar', nombre: 'martes' }, { valor: 3, etiqueta: 'Mié', nombre: 'miércoles' },
  { valor: 4, etiqueta: 'Jue', nombre: 'jueves' }, { valor: 5, etiqueta: 'Vie', nombre: 'viernes' }, { valor: 6, etiqueta: 'Sáb', nombre: 'sábado' },
];

/** @param {{params: {token: string}}} props */
export default function Reserva({ params }) {
  const token = params.token;
  const consulta = usarConsulta('publico.reserva', { token });
  return html`<${SegunEnlace} consulta=${consulta} titulo="Reserva tu visita">
    ${(d) => {
      if (d.estado === 'direccion-en-revision') return html`<${DireccionEnRevision} d=${d} />`;
      if (d.estado === 'vigente') return html`<${Reservar} token=${token} d=${d} consulta=${consulta} />`;
      if (d.estado === 'reservada') return html`<${MiVisita} token=${token} d=${d} consulta=${consulta} />`;
      if (d.estado === 'cancelada') return html`<${VisitaCancelada} d=${d} />`;
      if (d.estado === 'realizada') return html`<${VisitaRealizada} d=${d} />`;
      return html`<div class="pub-pagina"><${EnlaceNoDisponible} estado="inexistente" /></div>`;
    }}
  </${SegunEnlace}>`;
}

/** Resumen de lo que se agenda: foto del servicio, acuarios, duración y valor. @param {{d:any}} props */
function ResumenServicio({ d }) {
  const foto = FOTOS[d.servicio?.tipo] ?? FOTOS.mantenimiento;
  const v = d.valor;
  const tarifa = v && v.financiacion === 'pagada' && !v.aCotizar ? v.detalle?.[0]?.concepto : null;
  return html`<section class="pub-resumen" aria-label="Tu servicio">
    <img class="pub-resumen__foto" src=${`assets/marca/servicios/${foto}`} alt="" width="832" height="536" />
    <div class="pub-resumen__textos">
      <p class="pub-resumen__servicio">${d.servicio?.nombre ?? 'Visita a domicilio'}</p>
      <ul class="pub-resumen__acuarios">
        ${d.acuarios.map((a) => html`<li><${Icono} nombre="fish" tamano=${16} /><span>${a.nombre}</span><span class="pub-tenue">${formatoNumero(a.litros)} L</span></li>`)}
      </ul>
      <div class=${claseSi('pub-precio', d.incluido && 'pub-precio--incluido')}>
        ${d.incluido
          ? html`<${Icono} nombre="gift" tamano=${20} /><span><strong>Incluido con tu kit</strong><span class="pub-tenue">Este mantenimiento no tiene costo.</span></span>`
          : html`<${Icono} nombre="banknote" tamano=${20} /><span><strong>${textoValor(v)}</strong>${tarifa === 'Tarifa por tamaño' ? html`<span class="pub-tenue">Según el tamaño de tu acuario. Pagas al terminar la visita.</span>` : v?.detalle?.length > 1 ? html`<span class="pub-tenue">${v.detalle.map((x) => `${x.concepto}: ${x.valor == null ? 'a cotizar' : formatoPesos(x.valor)}`).join(' · ')}</span>` : html`<span class="pub-tenue">Pagas al terminar la visita.</span>`}</span>`}
      </div>
    </div>
  </section>`;
}

/** Elegir día y hora, confirmar dirección y reservar. @param {{token:string, d:any, consulta:any}} props */
function Reservar({ token, d, consulta }) {
  const [seleccion, setSeleccion] = useState(/** @type {any} */ (null));
  const [notas, setNotas] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [problema, setProblema] = useState(/** @type {any} */ (null));
  const confirmarRef = useRef(/** @type {HTMLElement|null} */ (null));

  const elegir = (/** @type {any} */ c) => {
    setSeleccion(c);
    setProblema(null);
    requestAnimationFrame(() => confirmarRef.current?.scrollIntoView({ block: 'nearest' }));
  };

  const reservar = async () => {
    if (!seleccion) return;
    setEnviando(true);
    setProblema(null);
    const r = await api.publico.reservar({ token, inicio: seleccion.inicio, tecnicoId: seleccion.tecnicoId, notas });
    setEnviando(false);
    if (r.ok) { navegar(`/p/reserva/${token}/listo`); return; }
    if (r.error.codigo === 'REGLA' && r.error.detalles?.motivo === 'cupo-ocupado') {
      setSeleccion(null);
      setProblema({ tipo: 'ocupado', siguiente: r.error.detalles?.siguiente ?? null });
      consulta.recargar();
      return;
    }
    if (r.error.codigo === 'ENLACE_VENCIDO' || r.error.codigo === 'NO_ENCONTRADO') { consulta.recargar(); return; }
    setProblema({ tipo: 'error', mensaje: r.error.mensaje });
  };

  const sinCupos = !d.dias.length;
  return html`<div class="pub-pagina">
    <header class="pub-hero">
      <p class="pub-hero__saludo">Hola, ${d.nombre}</p>
      <h1 class="pub-titulo">Elige el día de tu ${d.servicio?.tipo === 'mantenimiento' ? 'mantenimiento' : 'visita'}</h1>
      <p class="pub-hero__texto">Vamos a tu casa a cuidar ${d.acuarios?.length === 1 ? 'tu ' : ''}${enFrase(textoAcuarios(d.acuarios))}.${d.duracionMin ? ` La visita dura unas ${textoDuracion(d.duracionMin)}.` : ''}</p>
    </header>

    <${ResumenServicio} d=${d} />

    ${sinCupos ? html`<${ListaEspera} token=${token} d=${d} consulta=${consulta} />` : html`
      <section class="pub-paso" aria-labelledby="pub-paso-1">
        <h2 id="pub-paso-1" class="pub-paso__titulo"><span class="pub-paso__numero" aria-hidden="true">1</span>Día y hora</h2>
        ${problema?.tipo === 'ocupado' && html`<${Aviso} tono="aviso" titulo="Alguien tomó ese horario mientras confirmabas"
          accion=${problema.siguiente ? { etiqueta: `Tomar ${formatoFecha(problema.siguiente.inicio, 'dia')}, ${formatoHora(problema.siguiente.inicio)}`, alPulsar: () => elegir({ ...problema.siguiente }) } : undefined}>
          ${problema.siguiente ? `El siguiente libre es el ${sinPuntoFinal(textoMomento(problema.siguiente.inicio))}.` : 'Elige otro de los horarios libres.'}
        </${Aviso}>`}
        <${SelectorCupo} dias=${d.dias} seleccion=${seleccion} alElegir=${elegir} />
      </section>

      <section class="pub-paso" aria-labelledby="pub-paso-2">
        <h2 id="pub-paso-2" class="pub-paso__titulo"><span class="pub-paso__numero" aria-hidden="true">2</span>¿Dónde te visitamos?</h2>
        <div class="pub-direccion">
          <${Icono} nombre="map-pin" tamano=${20} />
          <div>
            <p class="pub-direccion__texto">${d.direccion.texto}</p>
            <${Chip} tono="exito" icono="shield-check">Dirección verificada</${Chip}>
          </div>
        </div>
        <p class="pub-nota">Por seguridad de nuestro técnico, la dirección no se cambia desde aquí. Si te mudaste, escríbenos antes de reservar.</p>
        <${Campo} etiqueta="Indicaciones para llegar (opcional)" tipo="area" valor=${notas} alCambiar=${setNotas}
          marcador="Torre, apartamento, portería, parqueadero, si hay perro…" ayuda="Se las pasamos al técnico que te visita." />
      </section>

      <section class=${claseSi('pub-confirmar', seleccion && 'tiene-seleccion')} ref=${confirmarRef} aria-labelledby="pub-paso-3" aria-live="polite">
        <h2 id="pub-paso-3" class="sr-only">Confirmar</h2>
        ${seleccion
          ? html`<p class="pub-confirmar__resumen"><${Icono} nombre="calendar-check" tamano=${20} /><span><strong>${formatoFecha(seleccion.inicio, 'larga')}</strong>, ${formatoHora(seleccion.inicio)}${seleccion.tecnico ? html` · con ${seleccion.tecnico}` : ''}</span></p>`
          : html`<p class="pub-confirmar__resumen pub-tenue"><${Icono} nombre="calendar" tamano=${20} /><span>Elige un día y una hora</span></p>`}
        ${problema?.tipo === 'error' && html`<${Aviso} tono="peligro">${problema.mensaje}</${Aviso}>`}
        <${Boton} variante="principal" tamano="lg" deshabilitado=${!seleccion} cargando=${enviando} alPulsar=${reservar} clase="pub-boton-ancho">Confirmar visita</${Boton}>
        <p class="pub-nota pub-nota--centro">Podrás cambiarla o cancelarla con este mismo enlace hasta ${d.cambioHastaHoras} horas antes.</p>
      </section>`}
  </div>`;
}

/** Sin cupos en los próximos días: lista de espera con preferencia de días y franja. @param {{token:string, d:any, consulta:any}} props */
function ListaEspera({ token, d, consulta }) {
  const [dias, setDias] = useState(/** @type {number[]} */ ([]));
  const [franja, setFranja] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  if (d.espera) {
    const pref = d.espera.preferencia || {};
    const textoDias = pref.dias?.length ? pref.dias.map((n) => DIAS_SEMANA.find((x) => x.valor === n)?.nombre).filter(Boolean).join(', ') : 'cualquier día';
    return html`<section class="pub-espera pub-espera--lista" aria-labelledby="pub-espera-titulo">
      <${Icono} nombre="bell-ring" tamano=${24} />
      <h2 id="pub-espera-titulo" class="pub-espera__titulo">${d.espera.estado === 'ofrecida' ? 'Te ofrecimos un cupo por WhatsApp' : 'Estás en la lista de espera'}</h2>
      <p>${d.espera.estado === 'ofrecida' ? 'Revisa el mensaje que te enviamos y confírmalo antes de que venza.' : `Apenas se libere un horario (${textoDias}${pref.franja ? `, en la ${pref.franja === 'manana' ? 'mañana' : 'tarde'}` : ''}) te escribimos por WhatsApp con tu enlace para tomarlo.`}</p>
    </section>`;
  }
  const alternar = (n) => setDias(dias.includes(n) ? dias.filter((x) => x !== n) : [...dias, n].sort());
  const unirse = async () => {
    setEnviando(true);
    setError('');
    const r = await api.publico.unirseEspera({ token, preferencia: { dias, franja: franja || null } });
    setEnviando(false);
    if (!r.ok) { setError(r.error.mensaje); return; }
    notificar({ tono: 'exito', texto: 'Listo: te avisaremos por WhatsApp apenas haya un cupo.' });
    consulta.recargar();
  };
  return html`<section class="pub-espera" aria-labelledby="pub-espera-titulo">
    <${Ilustracion} nombre="burbujas" tamano=${96} />
    <h2 id="pub-espera-titulo" class="pub-espera__titulo">Estas dos semanas ya están llenas</h2>
    <p class="pub-espera__texto">Déjanos tus días preferidos y te avisamos por WhatsApp apenas se libere un horario. No pierdes tu lugar.</p>
    <fieldset class="pub-espera__dias">
      <legend class="pub-etiqueta">Días que te sirven</legend>
      <div class="pub-chips">
        ${DIAS_SEMANA.map((x) => html`<button type="button" class=${claseSi('pub-chip', dias.includes(x.valor) && 'esta-activo')} aria-pressed=${dias.includes(x.valor) ? 'true' : 'false'}
          aria-label=${x.nombre} onClick=${() => alternar(x.valor)}>${x.etiqueta}</button>`)}
      </div>
      <p class="pub-nota">${dias.length ? '' : 'Si no eliges, te ofrecemos el primero que se libere.'}</p>
    </fieldset>
    <${Segmentado} etiqueta="Franja preferida" valor=${franja} alCambiar=${setFranja}
      opciones=${[{ valor: '', etiqueta: 'Cualquiera' }, { valor: 'manana', etiqueta: 'Mañana' }, { valor: 'tarde', etiqueta: 'Tarde' }]} />
    ${error && html`<${Aviso} tono="peligro">${error}</${Aviso}>`}
    <${Boton} variante="principal" tamano="lg" icono="bell-ring" cargando=${enviando} alPulsar=${unirse} clase="pub-boton-ancho">Avisarme cuando haya cupo</${Boton}>
  </section>`;
}

/** Visita ya agendada: verla, guardarla en el calendario, cambiarla o cancelarla. @param {{token:string, d:any, consulta:any}} props */
export function MiVisita({ token, d, consulta, recienReservada = false }) {
  const [cambiando, setCambiando] = useState(false);
  const [seleccion, setSeleccion] = useState(/** @type {any} */ (null));
  const [enviando, setEnviando] = useState(/** @type {''|'reprogramar'|'cancelar'} */ (''));
  const [error, setError] = useState('');
  const cita = d.cita;
  const tituloRef = useRef(/** @type {HTMLHeadingElement|null} */ (null));
  useEffect(() => { if (!cambiando) setSeleccion(null); }, [cambiando]);
  // Recién reservada: el foco va al título para que se anuncie la confirmación.
  useEffect(() => { if (recienReservada) tituloRef.current?.focus({ preventScroll: true }); }, []);

  const reprogramar = async () => {
    if (!seleccion) return;
    setEnviando('reprogramar');
    setError('');
    const r = await api.publico.cambiarCita({ token, accion: 'reprogramar', inicio: seleccion.inicio });
    setEnviando('');
    if (!r.ok) { setError(r.error.mensaje); consulta.recargar(); return; }
    setCambiando(false);
    notificar({ tono: 'exito', texto: `Listo: tu visita quedó para el ${sinPuntoFinal(textoMomento(r.datos.inicio))}.` });
    consulta.recargar();
    tituloRef.current?.focus();
  };

  const cancelar = async () => {
    const ok = await confirmar({
      titulo: '¿Cancelar tu visita?',
      descripcion: `Liberamos el ${textoMomento(cita.inicio)} para otra persona. Cuando quieras otra fecha, escríbenos por WhatsApp.`,
      confirmar: 'Sí, cancelar la visita', cancelar: 'Mantenerla', destructivo: true,
    });
    if (!ok) return;
    setEnviando('cancelar');
    const r = await api.publico.cambiarCita({ token, accion: 'cancelar' });
    setEnviando('');
    if (!r.ok) { setError(r.error.mensaje); consulta.recargar(); return; }
    notificar({ tono: 'exito', texto: 'Cancelamos tu visita. Te enviamos la confirmación por WhatsApp.' });
    consulta.recargar();
  };

  return html`<div class="pub-pagina">
    ${recienReservada ? html`<header class="pub-listo">
      <img class="pub-listo__mascota" src="assets/marca/mascota-estatica.png" alt="" width="500" height="500" />
      <div>
        <p class="pub-hero__saludo">¡Listo, ${d.nombre}!</p>
        <h1 class="pub-titulo" tabindex="-1" ref=${tituloRef}>Tu visita quedó agendada</h1>
        <p class="pub-hero__texto">Te enviamos la confirmación por WhatsApp. El día anterior te recordamos la hora.</p>
      </div>
    </header>` : html`<header class="pub-hero">
      <p class="pub-hero__saludo">Hola, ${d.nombre}</p>
      <h1 class="pub-titulo" tabindex="-1" ref=${tituloRef}>Tu visita está agendada</h1>
      <p class="pub-hero__texto">Aquí la tienes a mano para guardarla, cambiarla o cancelarla.</p>
    </header>`}

    <${TarjetaVisita} cita=${cita} />

    ${!cambiando && html`<div class="pub-acciones">
      <${BotonCalendario} cita=${cita} tienda=${d.tienda} uid=${`${token}-${cita.inicio}`} variante=${recienReservada ? 'principal' : 'secundario'} />
      ${cita.puedeCambiar && html`<div class="pub-acciones__fila">
        <${Boton} variante="secundario" tamano="lg" icono="calendar-range" alPulsar=${() => { setCambiando(true); setError(''); }} clase="pub-boton-ancho">Cambiar fecha</${Boton}>
        <${Boton} variante="discreto" tamano="lg" icono="calendar-x" cargando=${enviando === 'cancelar'} alPulsar=${cancelar} clase="pub-boton-ancho pub-boton-cancelar">Cancelar visita</${Boton}>
      </div>`}
    </div>`}

    ${error && html`<${Aviso} tono="peligro">${error}</${Aviso}>`}

    ${cita.puedeCambiar && !cambiando && html`<p class="pub-nota pub-nota--centro">Puedes cambiarla o cancelarla hasta el ${formatoFecha(cita.cambiarHasta, 'larga')} a las ${formatoHora(cita.cambiarHasta).replace(/\.$/, '')}.</p>`}
    ${!cita.puedeCambiar && html`<div class="pub-aviso-plazo">
      <${Aviso} tono="info" titulo=${`Faltan menos de ${d.cambioHastaHoras} horas para tu visita`}>Si necesitas cambiarla, escríbenos y lo resolvemos contigo.</${Aviso}>
      <${EscribenosPorWhatsApp} />
    </div>`}

    ${cambiando && html`<section class="pub-paso" aria-labelledby="pub-cambiar">
      <h2 id="pub-cambiar" class="pub-paso__titulo">Elige la nueva fecha</h2>
      ${d.dias.length
        ? html`<p class="pub-nota">Te mostramos los horarios libres de ${cita.tecnico?.nombre ?? 'tu técnico'} en los próximos días.</p>
          <${SelectorCupo} dias=${d.dias} seleccion=${seleccion} alElegir=${setSeleccion} />`
        : html`<${Aviso} tono="info" titulo="No hay otros horarios libres por ahora">Escríbenos por WhatsApp y buscamos una fecha contigo.</${Aviso}>`}
      <div class="pub-confirmar tiene-seleccion">
        ${seleccion && html`<p class="pub-confirmar__resumen"><${Icono} nombre="calendar-check" tamano=${20} /><span>Nueva fecha: <strong>${formatoFecha(seleccion.inicio, 'larga')}</strong>, ${formatoHora(seleccion.inicio)}</span></p>`}
        <${Boton} variante="principal" tamano="lg" deshabilitado=${!seleccion} cargando=${enviando === 'reprogramar'} alPulsar=${reprogramar} clase="pub-boton-ancho">Cambiar mi visita</${Boton}>
        <${Boton} variante="discreto" alPulsar=${() => setCambiando(false)} clase="pub-boton-ancho">Mantener la fecha actual</${Boton}>
      </div>
    </section>`}
  </div>`;
}

/** @param {{d:any}} props */
function VisitaCancelada({ d }) {
  return html`<div class="pub-pagina">
    <header class="pub-hero">
      <p class="pub-hero__saludo">Hola, ${d.nombre}</p>
      <h1 class="pub-titulo">Tu visita está cancelada</h1>
      <p class="pub-hero__texto">Liberamos el horario. Cuando quieras otra fecha, te enviamos un enlace nuevo.</p>
    </header>
    <${TarjetaVisita} cita=${d.cita} tachada=${true} />
    <${EscribenosPorWhatsApp} texto="Para agendar otra fecha, escríbenos por WhatsApp al mismo número desde el que te llegó este enlace." />
  </div>`;
}

/** @param {{d:any}} props */
function VisitaRealizada({ d }) {
  return html`<div class="pub-pagina">
    <header class="pub-hero">
      <p class="pub-hero__saludo">Hola, ${d.nombre}</p>
      <h1 class="pub-titulo">Esta visita ya se realizó</h1>
      <p class="pub-hero__texto">Te enviamos el reporte por WhatsApp con las fotos y las recomendaciones del técnico.</p>
    </header>
    <${TarjetaVisita} cita=${d.cita} />
  </div>`;
}

/** @param {{d:any}} props */
function DireccionEnRevision({ d }) {
  return html`<div class="pub-pagina">
    <header class="pub-hero">
      <p class="pub-hero__saludo">Hola, ${d.nombre}</p>
      <h1 class="pub-titulo">Estamos revisando tu dirección</h1>
      <p class="pub-hero__texto">Antes de la primera visita confirmamos que la dirección esté dentro de nuestra zona. Te escribimos apenas quede lista, normalmente el mismo día.</p>
    </header>
    <${ResumenServicio} d=${d} />
    <div class="pub-direccion">
      <${Icono} nombre="map-pin" tamano=${20} />
      <div>
        <p class="pub-direccion__texto">${d.direccion.texto || 'Sin dirección registrada'}</p>
        <${Chip} tono="aviso" icono="hourglass">En revisión</${Chip}>
      </div>
    </div>
    <${EscribenosPorWhatsApp} texto="¿La dirección no es correcta? Escríbenos por WhatsApp y la actualizamos." />
  </div>`;
}
