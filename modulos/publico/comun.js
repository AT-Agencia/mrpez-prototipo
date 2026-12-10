// @ts-check
/**
 * Piezas comunes de las páginas del cliente (PV-16): estados del enlace, saludo, tarjeta de la visita,
 * selector de día y hora, archivo de calendario y textos del agua en lenguaje sencillo.
 * Todo lo que se pinta aquí lo ve el cliente final: tuteo, calidez y nada de vocabulario interno.
 */
import { html } from '../../app/html.js';
import { useState } from 'preact/hooks';
import { instante as instanteSimulado } from '../../app/api.js';
import { formatoFecha, formatoHora, formatoPesos, formatoNumero, pluralizar } from '../../nucleo/formato.js';
import { diaCivil, diaSemana } from '../../nucleo/tiempo.js';
import { Boton, Icono, Ilustracion, Esqueleto, ErrorCarga, claseSi, notificar } from '../../ui/index.js';

export const DIAS_CORTOS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];

/** «2 horas», «1 hora y 30 minutos». @param {number} min */
export function textoDuracion(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return pluralizar(m, 'minuto');
  return m ? `${pluralizar(h, 'hora')} y ${m} minutos` : pluralizar(h, 'hora');
}

/** «Acuario del estudio (90 L)» y «Acuario de la sala y Bettera del escritorio». @param {{nombre:string, litros?:number}[]} acuarios */
export function textoAcuarios(acuarios = []) {
  const nombres = acuarios.map((a) => a.nombre);
  if (nombres.length <= 1) return nombres[0] ?? 'tu acuario';
  return `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`;
}

/** Nombre del acuario en minúscula inicial dentro de una frase. @param {string} nombre */
export const enFrase = (nombre) => (nombre ? nombre.charAt(0).toLowerCase() + nombre.slice(1) : 'tu acuario');

/** Texto del valor de la visita. @param {any} valor */
export function textoValor(valor) {
  if (!valor) return '';
  if (valor.financiacion === 'incluida' && !valor.valor) return 'Incluido con tu kit';
  if (valor.financiacion === 'plan') return `${formatoPesos(valor.valor)} con tu plan`;
  if (valor.aCotizar && !valor.valor) return 'Te damos el valor antes de la visita';
  return formatoPesos(valor.valor);
}

/** Frase completa de la visita: «miércoles 10 de diciembre a las 2:00 p. m.». @param {string} inicio */
export const textoMomento = (inicio) => `${formatoFecha(inicio, 'larga')} a las ${formatoHora(inicio)}`;
/** Quita el punto final («p. m.») cuando la frase termina en punto. @param {string} texto */
export const sinPuntoFinal = (texto) => String(texto).replace(/\.$/, '');

// ─────────────────────────────────────────────────────────────────────────────
// Estados de página
// ─────────────────────────────────────────────────────────────────────────────

/** Indicación para pedir ayuda a la tienda (el canal es el mismo WhatsApp del enlace). */
export function EscribenosPorWhatsApp({ texto = 'Escríbenos por WhatsApp al mismo número desde el que te llegó este enlace.' }) {
  return html`<p class="pub-escribenos">
    <img src="assets/marca/canales/whatsapp.svg" alt="" width="20" height="20" />
    <span>${texto}</span>
  </p>`;
}

const ESTADOS_ENLACE = {
  inexistente: {
    ilustracion: 'pez-roca', titulo: 'No encontramos este enlace',
    texto: 'Puede que esté incompleto o que se haya copiado mal. Ábrelo de nuevo desde el mensaje de WhatsApp.',
    ayuda: 'Si sigue sin abrir, escríbenos por WhatsApp y te enviamos uno nuevo.',
  },
  vencido: {
    ilustracion: 'burbujas', titulo: 'Este enlace ya venció',
    texto: 'Por tu seguridad, los enlaces personales duran unos días.',
    ayuda: 'Escríbenos por WhatsApp y te enviamos uno nuevo en un momento.',
  },
  usado: {
    ilustracion: 'pecera', titulo: 'Este enlace ya se usó',
    texto: 'Con él ya se reservó una visita. Para cualquier cambio, usa el enlace de tu confirmación.',
    ayuda: 'Si no lo encuentras, escríbenos por WhatsApp y te ayudamos.',
  },
  anulado: {
    ilustracion: 'pecera', titulo: 'Este enlace ya no está activo',
    texto: 'La visita a la que llevaba se canceló o cambió.',
    ayuda: 'Escríbenos por WhatsApp y te ayudamos a agendar otra fecha.',
  },
};

/**
 * Salida amable para un enlace que no se puede usar. Nunca muestra datos del cliente.
 * @param {{estado: string, titulo?: string, texto?: string}} props
 */
export function EnlaceNoDisponible({ estado, titulo, texto }) {
  const e = ESTADOS_ENLACE[estado] ?? ESTADOS_ENLACE.inexistente;
  return html`<section class="pub-estado" aria-labelledby="pub-estado-titulo">
    <${Ilustracion} nombre=${e.ilustracion} tamano=${120} />
    <h1 id="pub-estado-titulo" class="pub-estado__titulo">${titulo ?? e.titulo}</h1>
    <p class="pub-estado__texto">${texto ?? e.texto}</p>
    <${EscribenosPorWhatsApp} texto=${e.ayuda} />
  </section>`;
}

/** Carga, error y estados del enlace en un solo lugar. @param {{consulta:any, titulo:string, children:(datos:any) => any}} props */
export function SegunEnlace({ consulta, titulo, children }) {
  const datos = consulta.datos.value;
  if (consulta.estado.value === 'error' && !datos) {
    return html`<div class="pub-pagina">
      <h1 class="pub-titulo">${titulo}</h1>
      <${ErrorCarga} titulo="No pudimos abrir tu página" mensaje=${consulta.error.value?.mensaje ?? 'Revisa tu conexión e inténtalo de nuevo.'} alReintentar=${() => consulta.recargar()} />
    </div>`;
  }
  if (!datos) {
    return html`<div class="pub-pagina" aria-busy="true">
      <h1 class="sr-only">${titulo}</h1>
      ${consulta.lento.value ? html`<${Esqueleto} forma="tarjeta" /><${Esqueleto} forma="texto" filas=${4} />` : null}
    </div>`;
  }
  if (['inexistente', 'vencido', 'usado', 'anulado'].includes(datos.estado)) return html`<div class="pub-pagina"><${EnlaceNoDisponible} estado=${datos.estado} /></div>`;
  return children(datos);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tarjeta de la visita
// ─────────────────────────────────────────────────────────────────────────────

/** Bloque de fecha grande. @param {{inicio:string, tachada?:boolean}} props */
export function BloqueFecha({ inicio, tachada }) {
  const f = diaCivil(inicio);
  const mes = MESES_CORTOS[Number(f.slice(5, 7)) - 1];
  return html`<div class=${claseSi('pub-fecha', tachada && 'pub-fecha--tachada')} aria-hidden="true">
    <span class="pub-fecha__dia">${DIAS_CORTOS[diaSemana(f)]}</span>
    <span class="pub-fecha__numero">${Number(f.slice(8, 10))}</span>
    <span class="pub-fecha__mes">${mes}</span>
  </div>`;
}

/**
 * Resumen de una visita agendada, como un pase.
 * @param {{cita:any, tachada?:boolean, children?:any}} props
 */
export function TarjetaVisita({ cita, tachada, children }) {
  const filas = [
    cita.direccion && { icono: 'map-pin', etiqueta: 'Dirección', valor: cita.direccion },
    cita.notasAcceso && { icono: 'message-square-text', etiqueta: 'Indicaciones', valor: cita.notasAcceso },
    { icono: 'fish', etiqueta: cita.acuarios.length > 1 ? 'Acuarios' : 'Acuario', valor: cita.acuarios.map((a) => `${a.nombre} (${formatoNumero(a.litros)} L)`).join(', ') },
    { icono: 'banknote', etiqueta: 'Valor', valor: textoValor(cita) },
  ].filter(Boolean);
  return html`<article class=${claseSi('pub-pase', tachada && 'pub-pase--cancelado')} aria-label="Tu visita">
    <div class="pub-pase__cabeza">
      <${BloqueFecha} inicio=${cita.inicio} tachada=${tachada} />
      <div class="pub-pase__cuando">
        <p class="pub-pase__servicio">${cita.servicio?.nombre ?? 'Visita'}</p>
        <p class="pub-pase__momento">${formatoFecha(cita.inicio, 'larga')}</p>
        <p class="pub-pase__hora"><${Icono} nombre="clock" tamano=${16} /> ${formatoHora(cita.inicio)} a ${formatoHora(cita.fin)}</p>
      </div>
    </div>
    ${cita.tecnico && html`<p class="pub-pase__tecnico">
      <span class="pub-inicial" aria-hidden="true">${cita.tecnico.iniciales}</span>
      <span>Te visita <strong>${cita.tecnico.nombre}</strong>, técnico de MR. PEZ</span>
    </p>`}
    <dl class="pub-pase__datos">
      ${filas.map((f) => html`<div class="pub-pase__fila">
        <dt><${Icono} nombre=${f.icono} tamano=${16} /><span>${f.etiqueta}</span></dt>
        <dd>${f.valor}</dd>
      </div>`)}
    </dl>
    ${children}
  </article>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Calendario (.ics generado en el navegador)
// ─────────────────────────────────────────────────────────────────────────────

/** @param {string} inst @returns {string} 20261210T190000Z */
const utc = (inst) => new Date(inst).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
/** @param {string} t */
const escaparIcs = (t) => String(t ?? '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');

/**
 * Contenido del archivo de calendario de una visita.
 * @param {any} cita @param {{tienda?:string, uid:string}} op
 */
export function archivoCalendario(cita, { tienda = 'MR. PEZ', uid }) {
  const descripcion = [
    `${cita.servicio?.nombre ?? 'Visita'} de ${tienda}.`,
    cita.tecnico ? `Te visita ${cita.tecnico.nombre}.` : '',
    cita.acuarios?.length ? `Acuario: ${cita.acuarios.map((/** @type {any} */ a) => a.nombre).join(', ')}.` : '',
    'Para cambiarla, usa el enlace de tu confirmación por WhatsApp.',
  ].filter(Boolean).join(' ');
  const sello = instanteSimulado.value ?? cita.inicio;
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//MR. PEZ//Visitas a domicilio//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid}@mrpez`,
    `DTSTAMP:${utc(sello)}`,
    `DTSTART:${utc(cita.inicio)}`,
    `DTEND:${utc(cita.fin)}`,
    `SUMMARY:${escaparIcs(`${cita.servicio?.nombre ?? 'Visita'} · ${tienda}`)}`,
    `LOCATION:${escaparIcs(cita.direccion ?? '')}`,
    `DESCRIPTION:${escaparIcs(descripcion)}`,
    'BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', `DESCRIPTION:${escaparIcs(`Hoy viene ${tienda} a tu casa`)}`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}

/** Botón que descarga el archivo .ics de la visita. @param {{cita:any, tienda?:string, uid:string, variante?:string}} props */
export function BotonCalendario({ cita, tienda, uid, variante = 'secundario' }) {
  const descargar = () => {
    const blob = new Blob([archivoCalendario(cita, { tienda, uid })], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `visita-mr-pez-${diaCivil(cita.inicio)}.ics`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    notificar({ tono: 'exito', texto: 'Listo: abre el archivo para guardar la visita en tu calendario.' });
  };
  return html`<${Boton} variante=${variante} tamano="lg" icono="calendar-plus" alPulsar=${descargar} clase="pub-boton-ancho">Añadir a mi calendario</${Boton}>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Selector de día y hora
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Días con cupo como una franja horizontal y, debajo, las horas del día elegido por mañana y tarde.
 * @param {{dias:any[], seleccion:any, alElegir:(cupo:any) => void, idTitulo?:string}} props
 */
export function SelectorCupo({ dias, seleccion, alElegir }) {
  const [dia, setDia] = useState(() => seleccion ? diaCivil(seleccion.inicio) : dias[0]?.fecha ?? null);
  const actual = dias.find((d) => d.fecha === dia) ?? dias[0];
  const grupos = [
    { id: 'manana', titulo: 'Mañana', icono: 'sunrise' },
    { id: 'tarde', titulo: 'Tarde', icono: 'sun' },
  ].map((g) => ({ ...g, cupos: (actual?.cupos ?? []).filter((c) => c.franja === g.id) })).filter((g) => g.cupos.length);

  const moverDia = (/** @type {KeyboardEvent} */ e, i) => {
    const paso = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!paso) return;
    e.preventDefault();
    const siguiente = dias[Math.min(dias.length - 1, Math.max(0, i + paso))];
    setDia(siguiente.fecha);
    /** @type {HTMLElement|null} */ (document.querySelector(`[data-dia="${siguiente.fecha}"]`))?.focus();
  };

  return html`<div class="pub-selector">
    <div class="pub-dias" role="radiogroup" aria-label="Día de la visita">
      ${dias.map((d, i) => {
        const f = d.fecha;
        const activo = actual?.fecha === f;
        return html`<button type="button" role="radio" aria-checked=${activo ? 'true' : 'false'} tabindex=${activo ? 0 : -1}
          data-dia=${f} class=${claseSi('pub-dia', activo && 'esta-activo')}
          aria-label=${`${formatoFecha(f, 'larga')}, ${pluralizar(d.cupos.length, 'horario libre', 'horarios libres')}${d.cerca ? ', con visitas cerca de tu casa' : ''}`}
          onClick=${() => setDia(f)} onKeyDown=${(e) => moverDia(e, i)}>
          <span class="pub-dia__semana">${DIAS_CORTOS[diaSemana(f)]}</span>
          <span class="pub-dia__numero">${Number(f.slice(8, 10))}</span>
          <span class="pub-dia__mes">${MESES_CORTOS[Number(f.slice(5, 7)) - 1]}</span>
          <span class="pub-dia__libres">${d.cupos.length} ${d.cupos.length === 1 ? 'hora' : 'horas'}</span>
          ${d.cerca && html`<span class="pub-dia__cerca" aria-hidden="true"></span>`}
        </button>`;
      })}
    </div>
    ${actual?.cerca && html`<p class="pub-nota pub-nota--cerca"><span class="pub-dia__cerca" aria-hidden="true"></span>Ese día ya tenemos una visita cerca de tu casa.</p>`}
    <div class="pub-horas">
      ${grupos.map((g) => html`<fieldset class="pub-franja">
        <legend class="pub-franja__titulo"><${Icono} nombre=${g.icono} tamano=${16} />${g.titulo}</legend>
        <div class="pub-franja__horas">
          ${g.cupos.map((c) => {
            const elegido = seleccion?.inicio === c.inicio;
            return html`<button type="button" class=${claseSi('pub-hora', elegido && 'esta-elegida')} aria-pressed=${elegido ? 'true' : 'false'}
              aria-label=${`${formatoHora(c.inicio)}, ${formatoFecha(c.inicio, 'larga')}${c.tecnico ? `, con ${c.tecnico}` : ''}`}
              onClick=${() => alElegir(c)}>${formatoHora(c.inicio)}</button>`;
          })}
        </div>
      </fieldset>`)}
    </div>
  </div>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// El agua en lenguaje sencillo
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Qué es cada medición y cómo leerla. `decimales` y `unidad` para mostrarla.
 * @type {Record<string, {nombre:string, que:string, unidad:string, decimales:number, alto:string, bajo:string, bien:string}>}
 */
export const PARAMETROS = {
  ph: {
    nombre: 'pH', que: 'Qué tan ácida o alcalina está el agua.', unidad: '', decimales: 1,
    bien: 'Equilibrado para tus peces.', alto: 'Un poco alcalina: la ajustamos con los cambios de agua.', bajo: 'Un poco ácida: la vigilamos en la próxima visita.',
  },
  temperatura: {
    nombre: 'Temperatura', que: 'Calor del agua; los peces tropicales la necesitan estable.', unidad: '°C', decimales: 1,
    bien: 'Cómoda para tus peces.', alto: 'Más caliente de lo ideal: aleja el acuario del sol.', bajo: 'Más fría de lo ideal: revisa el calentador.',
  },
  amonio: {
    nombre: 'Amonio', que: 'Viene de los desechos y la comida que sobra.', unidad: 'mg/L', decimales: 2,
    bien: 'Casi nada, como debe ser.', alto: 'Hay más de lo ideal: da menos comida por unos días.', bajo: 'Casi nada, como debe ser.',
  },
  nitritos: {
    nombre: 'Nitritos', que: 'Paso intermedio de la limpieza natural del agua; en exceso afecta a los peces.', unidad: 'mg/L', decimales: 2,
    bien: 'En un nivel seguro.', alto: 'Por encima de lo seguro: el filtro necesita apoyo.', bajo: 'En un nivel seguro.',
  },
  nitratos: {
    nombre: 'Nitratos', que: 'Se acumulan entre un cambio de agua y otro.', unidad: 'mg/L', decimales: 0,
    bien: 'Bajo control.', alto: 'Altos: conviene un cambio parcial de agua.', bajo: 'Bajo control.',
  },
  kh: {
    nombre: 'Dureza de carbonatos (KH)', que: 'Ayuda a que el pH no cambie de golpe.', unidad: '°dKH', decimales: 0,
    bien: 'Da estabilidad al agua.', alto: 'Un poco alta para la mayoría de peces.', bajo: 'Baja: el pH puede variar más.',
  },
  gh: {
    nombre: 'Dureza general (GH)', que: 'Minerales que necesitan peces y plantas.', unidad: '°dGH', decimales: 0,
    bien: 'Buena para peces y plantas.', alto: 'Agua algo dura.', bajo: 'Agua algo blanda.',
  },
};

/** @param {number} valor @param {string} clave */
export function formatoParametro(valor, clave) {
  const p = PARAMETROS[clave];
  if (valor == null || !Number.isFinite(valor)) return '—';
  const n = formatoNumero(valor, p?.decimales ?? 1);
  return p?.unidad ? `${n} ${p.unidad}` : n;
}

/** Lectura de una medición frente a su rango. @param {number} valor @param {{min:number, max:number}|undefined} rango */
export function lecturaParametro(valor, rango) {
  if (!rango || valor == null) return 'bien';
  if (valor > rango.max) return 'alto';
  if (valor < rango.min) return 'bajo';
  return 'bien';
}

/** Cargando o vacío dentro de una página ya pintada. */
export const Cargando = () => html`<div class="pub-pagina" aria-busy="true"><${Esqueleto} forma="tarjeta" /></div>`;

export { Ilustracion };
