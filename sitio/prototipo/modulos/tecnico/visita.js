// @ts-check
/**
 * `#/tecnico/visita/:id` (PV-15): todo lo que el técnico necesita antes de tocar el timbre. Cliente y
 * dirección verificada, notas del equipo, el acuario con su historial (visitas, recomendaciones y
 * evolución del agua) y lo que compró hace poco. Desde aquí avisa que va en camino, marca la llegada
 * o registra que la visita no se pudo realizar.
 */
import { html } from '../../app/html.js';
import { useState } from 'preact/hooks';
import { usarConsulta } from '../../app/api.js';
import { navegar } from '../../app/enrutador.js';
import { formatoFecha, formatoHora, formatoPesos, formatoTelefono, pluralizar } from '../../nucleo/formato.js';
import {
  Boton, Chip, Icono, Tarjeta, ParesValor, Vacio, ErrorCarga, Esqueleto, Dialogo, Campo, Segmentado, GraficoLineas, Aviso, notificar,
} from '../../ui/index.js';
import {
  usarTecnico, precargarVistas, EstadoConexion, ChipVisita, estadoVisible, enlaceMapa, enlaceTel, nombreCorto, parametrosCon,
  fueraDeRango, textoRango, textoFrecuencia, cifra, MOTIVOS_FALLIDA, TERMINADAS,
} from './comun.js';
import { registrarFallida, borradorDe, enLinea } from './sincronia.js';
import { accionPrincipal, textoAcuarios } from './dia.js';

export default function Visita({ params = {} }) {
  usarTecnico();
  precargarVistas();
  const consulta = usarConsulta('tecnico.visita', { citaId: params.id });
  const d = consulta.datos.value;
  const [fallida, setFallida] = useState(false);
  const volver = html`<a class="tec-volver" href="#/tecnico"><${Icono} nombre="arrow-left" tamano=${20} />Mi día</a>`;

  if (consulta.estado.value === 'error' && !d) {
    const codigo = consulta.error.value?.codigo;
    return html`<div class="tec-pagina">${volver}<h1 class="sr-only">Visita</h1>
      ${codigo === 'NO_ENCONTRADO' || codigo === 'SIN_PERMISO'
        ? html`<${Vacio} ilustracion="pez-roca" titulo=${codigo === 'SIN_PERMISO' ? 'Esta visita no está en tu agenda' : 'Esta visita ya no existe'}
            texto=${codigo === 'SIN_PERMISO' ? 'Puede que coordinación la haya pasado a otro técnico.' : 'Puede que la hayan cancelado. Revisa tu ruta de hoy.'}
            accion=${{ etiqueta: 'Ver mi día', href: '/tecnico' }} />`
        : html`<${ErrorCarga} mensaje=${consulta.error.value?.mensaje} alReintentar=${() => consulta.recargar()} />`}
    </div>`;
  }
  if (!d || d.cita.id !== params.id) {
    return html`<div class="tec-pagina">${volver}<h1 class="sr-only">Visita</h1><${Esqueleto} forma="tarjeta" filas=${3} /></div>`;
  }
  const { cita, cliente, acuarios } = d;
  const estado = estadoVisible(cita);
  const v = { ...cita, cliente };
  const accion = accionPrincipal(v, estado);
  const tel = enlaceTel(cliente?.telefono);
  const borrador = borradorDe(cita.id);
  const terminada = TERMINADAS.includes(estado);

  return html`<div class="tec-pagina">
    ${volver}
    <header class="tec-cabeza-visita">
      <div class="tec-cabeza-visita__fila">
        <span class="tec-cabeza-visita__hora">${formatoFecha(cita.inicio, 'dia')} · ${formatoHora(cita.inicio)} a ${formatoHora(cita.fin)}</span>
        <${ChipVisita} estado=${estado} />
      </div>
      <h1 class="tec-titulo">${cliente?.nombre ?? 'Cliente'}</h1>
      <p class="tec-tenue">${cita.tipoServicio?.nombre ?? 'Visita'} · ${textoAcuarios(acuarios)}${cita.financiacion === 'incluida' ? ' · Mantenimiento incluido' : cita.financiacion === 'plan' ? ' · Plan de mantenimiento' : ''}</p>
    </header>

    <${EstadoConexion} compacto=${true} />

    ${borrador?.error && html`<${Aviso} tono="peligro" titulo="No se pudo guardar un cambio">${borrador.error}</${Aviso}>`}
    ${borrador?.aviso && ['cancelado', 'retenido', 'fallido'].includes(borrador.aviso.estado) && estado === 'en-camino' && html`<${Aviso} tono="aviso"
      accion=${tel ? { etiqueta: 'Llamar', href: tel } : undefined}>
      WhatsApp no dejó enviarle a ${nombreCorto(cliente)} el aviso de que vas en camino. Si hace falta, llámalo antes de llegar.
    </${Aviso}>`}

    ${!terminada && html`<div class="tec-acciones">
      <${Boton} tamano="lg" icono="navigation" href=${enlaceMapa(cliente?.direccion ?? cita.direccion)}>Cómo llegar</${Boton}>
      ${tel && html`<${Boton} tamano="lg" icono="phone" href=${tel}>Llamar</${Boton}>`}
      ${accion && html`<${Boton} clase="tec-acciones__principal" variante="principal" tamano="lg" icono=${accion.icono} href=${accion.href} alPulsar=${accion.alPulsar}>${accion.etiqueta}</${Boton}>`}
    </div>`}
    ${terminada && html`<${Aviso} tono=${estado === 'realizada' ? 'exito' : estado === 'cancelada' ? 'info' : 'aviso'}
      accion=${estado === 'realizada' && d.reporte?.tokenPublico ? { etiqueta: 'Ver el reporte', href: `/p/reporte/${d.reporte.tokenPublico}` } : undefined}>
      ${estado === 'realizada' ? (d.reporte?.estado === 'enviado' || d.reporte?.estado === 'entregado' ? `Visita realizada. El reporte ya le llegó a ${nombreCorto(cliente)}.` : 'Visita realizada. El reporte se está enviando.')
        : estado === 'fallida' ? `Visita no realizada${d.reporte?.motivoFallo || borrador?.fallida?.motivo ? `: ${d.reporte?.motivoFallo ?? borrador?.fallida?.motivo}` : ''}.` : 'Coordinación canceló esta visita.'}
    </${Aviso}>`}

    <${Tarjeta} titulo="Dirección">
      <p class="tec-direccion">${cliente?.direccion ?? cita.direccion}</p>
      <p class="tec-tenue">${[cliente?.barrio && !String(cliente?.direccion ?? cita.direccion).includes(cliente.barrio) ? cliente.barrio : null, cita.zona?.nombre].filter(Boolean).join(' · ')}</p>
      <div class="tec-chips">
        ${cliente?.direccionVerificada ? html`<${Chip} tono="exito" icono="shield-check">Dirección verificada</${Chip}>` : html`<${Chip} tono="aviso" icono="triangle-alert">Dirección sin verificar</${Chip}>`}
        ${cliente?.telefono && html`<${Chip} icono="phone">${formatoTelefono(cliente.telefono)}</${Chip}>`}
      </div>
      <h3 class="tec-minititulo">Indicaciones del equipo</h3>
      ${d.notas.length ? html`<ul class="tec-notas">${d.notas.map((n) => html`<li key=${n.id}><p>${n.texto}</p><span class="tec-tenue">${n.autor ? `${n.autor.split(' ')[0]}, ` : ''}${formatoFecha(n.fecha, 'corta')}</span></li>`)}</ul>`
        : html`<p class="tec-tenue">Coordinación no dejó indicaciones de acceso para esta dirección.</p>`}
    </${Tarjeta}>

    ${acuarios.map((a) => html`<${FichaAcuario} key=${a.id} a=${a} d=${d} />`)}

    ${d.compras.length > 0 && html`<${Tarjeta} titulo="Compras recientes" subtitulo="Últimos cuatro meses">
      <ul class="tec-compras">${d.compras.map((c) => html`<li key=${c.id}>
        <span class="tec-compras__fecha">${formatoFecha(c.fecha, 'corta')}</span>
        <span>${c.productos.map((p) => `${p.cantidad > 1 ? `${p.cantidad} × ` : ''}${p.nombre}`).join(', ')}</span>
        <span class="tec-tenue">${formatoPesos(c.total)}</span>
      </li>`)}</ul>
    </${Tarjeta}>`}

    ${!terminada && html`<div class="tec-fallida">
      <${Boton} variante="discreto" icono="circle-x" alPulsar=${() => setFallida(true)}>No se pudo realizar la visita</${Boton}>
    </div>`}
    <${DialogoFallida} abierto=${fallida} cliente=${cliente} citaId=${cita.id} alCerrar=${() => setFallida(false)} />
  </div>`;
}

/** Acuario: datos, evolución del agua y visitas anteriores. @param {{a: any, d: any}} p */
function FichaAcuario({ a, d }) {
  const params = parametrosCon(d.rangos);
  const serieDe = (/** @type {string} */ c) => d.historialParametros.filter((x) => x.acuarioId === a.id && x.parametros?.[c] != null).map((x) => ({ x: x.fecha, y: Number(x.parametros[c]) }));
  const conDatos = params.filter((p) => serieDe(p.clave).length >= 2);
  const [elegido, setElegido] = useState(conDatos.find((p) => p.clave === 'nitratos')?.clave ?? conDatos[0]?.clave ?? 'ph');
  const p = params.find((x) => x.clave === elegido) ?? params[0];
  const serie = serieDe(p.clave).slice(-10);
  const ultima = d.historialParametros.filter((x) => x.acuarioId === a.id).at(-1);
  const frecuencia = a.plan?.frecuenciaDias ?? a.frecuenciaMantenimientoDias;
  const tipo = a.tipo === 'pecera' ? 'Pecera' : a.tipo === 'bettera' ? 'Bettera' : 'Acuario';
  return html`<${Tarjeta} titulo=${a.nombre} subtitulo=${`${tipo} de ${a.litros} L${a.filtracion ? ` · ${a.filtracion}` : ''}`}>
    <${ParesValor} columnas=${2} pares=${[
      { etiqueta: 'Medidas', valor: a.medidas ? `${a.medidas.ancho} × ${a.medidas.alto} × ${a.medidas.fondo} cm` : 'Sin medir' },
      { etiqueta: 'Montado', valor: a.montadoEn ? formatoFecha(a.montadoEn, 'corta') : 'Sin dato' },
      { etiqueta: 'Mantenimiento', valor: frecuencia ? textoFrecuencia(frecuencia) : 'Sin frecuencia acordada' },
      { etiqueta: 'Visitas', valor: a.visitas ? pluralizar(a.visitas, 'visita anterior', 'visitas anteriores') : 'Primera visita' },
    ]} />
    ${a.notas && html`<p class="tec-nota-acuario"><${Icono} nombre="info" tamano=${16} />${a.notas}</p>`}

    <h3 class="tec-minititulo">Agua en las últimas visitas</h3>
    ${ultima ? html`<ul class="tec-ultimos" aria-label=${`Medición del ${formatoFecha(ultima.fecha, 'corta')}`}>
      ${params.filter((x) => ultima.parametros[x.clave] != null).map((x) => {
        const val = Number(ultima.parametros[x.clave]);
        const fuera = fueraDeRango(x, val);
        return html`<li key=${x.clave} class=${fuera ? 'es-fuera' : ''}><span class="tec-tenue">${x.nombre}</span><strong>${cifra(val)}${x.unidad ? ` ${x.unidad}` : ''}</strong>${fuera && html`<span class="tec-sr">fuera de rango</span>`}</li>`;
      })}
    </ul>
    <p class="tec-tenue tec-pie">Medido el ${formatoFecha(ultima.fecha, 'corta')}</p>` : html`<p class="tec-tenue">Aún no hay mediciones de este acuario. Las de hoy serán la primera referencia.</p>`}
    ${ultima && conDatos.length === 0 && html`<p class="tec-tenue">Aún no hay mediciones suficientes para ver la evolución: la de hoy será la segunda.</p>`}
    ${conDatos.length > 0 && html`<div class="tec-evolucion">
      <${Segmentado} etiqueta="Parámetro" tamano="sm" valor=${p.clave} alCambiar=${setElegido}
        opciones=${conDatos.map((x) => ({ valor: x.clave, etiqueta: x.nombre === 'Temperatura' ? 'Temp.' : x.nombre }))} />
      <${GraficoLineas} titulo=${`${p.nombre}${p.unidad ? ` (${p.unidad})` : ''} por visita`} descripcion=${`Rango recomendado: ${textoRango(p)}`}
        formato="numero" decimales=${p.paso < 0.1 ? 2 : p.paso < 1 ? 1 : 0} ejeX="fecha" alto=${160} series=${[{ nombre: p.nombre, puntos: serie }]} />
    </div>`}

    <h3 class="tec-minititulo">Visitas anteriores</h3>
    ${a.historial.length ? html`<ol class="tec-historial">${a.historial.slice(0, 4).map((h) => html`<li key=${h.id}>
      <div class="tec-historial__cabeza"><strong>${formatoFecha(h.fecha, 'corta')}</strong><span class="tec-tenue">${h.tecnico ? h.tecnico.split(' ')[0] : ''}${h.frecuenciaRecomendadaDias ? ` · próxima ${textoFrecuencia(h.frecuenciaRecomendadaDias).toLowerCase()}` : ''}</span></div>
      ${h.resultado === 'fallido' ? html`<p class="tec-tenue">No se realizó${h.motivoFallo ? `: ${h.motivoFallo}` : ''}.</p>` : html`
        ${h.observaciones.length > 0 && html`<p class="tec-observacion"><${Icono} nombre="triangle-alert" tamano=${16} />${h.observaciones.join('. ')}</p>`}
        ${h.recomendaciones && html`<p>${h.recomendaciones}</p>`}`}
    </li>`)}</ol>` : html`<p class="tec-tenue">Es la primera visita a este acuario.</p>`}
  </${Tarjeta}>`;
}

/**
 * Registrar que la visita no se pudo realizar.
 * @param {{abierto: boolean, cliente: any, citaId: string, alCerrar: () => void, alRegistrar?: () => void}} p
 */
export function DialogoFallida({ abierto, cliente, citaId, alCerrar, alRegistrar }) {
  const [motivo, setMotivo] = useState('');
  const [otro, setOtro] = useState('');
  const [error, setError] = useState(/** @type {string|null} */ (null));
  const texto = motivo === 'otro' ? otro.trim() : motivo;
  const registrar = () => {
    if (!texto) { setError('Elige o escribe el motivo.'); return; }
    registrarFallida(citaId, texto, { cliente: cliente?.nombre });
    if (!enLinea.value) notificar({ tono: 'info', texto: 'Guardado en el teléfono. Coordinación lo verá al volver la conexión.' });
    alCerrar();
    alRegistrar?.();
    navegar('/tecnico');
  };
  return html`<${Dialogo} abierto=${abierto} titulo="¿Por qué no se pudo realizar?" descripcion=${`Coordinación recibe el motivo y se comunica con ${nombreCorto(cliente)} para reprogramar.`}
    alCerrar=${alCerrar} acciones=${[
      { etiqueta: 'Cancelar', variante: 'discreto', alPulsar: alCerrar },
      { etiqueta: 'Registrar visita no realizada', variante: 'peligro', alPulsar: registrar },
    ]}>
    <div class="tec-opciones" role="radiogroup" aria-label="Motivo">
      ${[...MOTIVOS_FALLIDA, 'otro'].map((m) => html`<button key=${m} type="button" role="radio" aria-checked=${motivo === m ? 'true' : 'false'}
        class=${`tec-opcion${motivo === m ? ' es-elegida' : ''}`} onClick=${() => { setMotivo(m); setError(null); }}>
        <${Icono} nombre=${motivo === m ? 'circle-dot' : 'circle'} tamano=${20} />${m === 'otro' ? 'Otro motivo' : m}
      </button>`)}
    </div>
    ${motivo === 'otro' && html`<${Campo} etiqueta="Cuéntale a coordinación qué pasó" tipo="area" valor=${otro} alCambiar=${(x) => { setOtro(x); setError(null); }} />`}
    ${error && html`<p class="tec-error" role="alert">${error}</p>`}
  </${Dialogo}>`;
}
