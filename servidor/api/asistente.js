// @ts-check
/**
 * Recurso `asistente` (PV-18): ayudas de redacción y preguntas a los datos, simuladas con reglas.
 *
 * - Las cifras SIEMPRE vienen de `servidor/api/resultados.js`, que las calcula con el núcleo. El
 *   asistente solo reconoce la pregunta dentro de un catálogo cerrado de métricas y periodos y
 *   redacta la respuesta; si no la reconoce, lo dice y sugiere preguntas que sí entiende.
 * - Nada se envía: los borradores son sugerencias que una persona revisa.
 */
import { definirRecurso } from './base.js';
import * as I from '../../nucleo/indicadores.js';
import { sugerirRespuesta, clasificarIntencion, interpretarPregunta, redactarResumen } from '../../nucleo/asistente.js';
import { nombreDePila } from '../../nucleo/texto.js';
import { diaCivil, sumarDias, inicioDeSemana } from '../../nucleo/tiempo.js';
import { formatoPesos, formatoPorcentaje, formatoNumero, formatoFecha, pluralizar } from '../../nucleo/formato.js';
import { ocupacion } from '../../nucleo/agenda.js';
import { cartera } from './clientes.js';
import {
  base, comprasEn, resolverPeriodo, comparacionDe, textoPeriodo, lista, consultaPeriodo, cifrasSemana, ultimoCorte,
} from './resultados.js';

// ─────────────────────────────────────────────────────────────────────────────
// Preguntas a los datos: la interpretación (catálogo, periodo) vive en `nucleo/asistente.js`; aquí
// solo se calcula cada cifra con el núcleo de indicadores.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Cálculo de cada cifra de `METRICAS_PREGUNTA`, por id. Usa solo el núcleo (vía `resultados.js`).
 * @type {{id:string, calcular:(ctx:any, B:any, p:any)=>{valor:number|null, formato:string, frase:string, enlace:string|null, serie?:(B:any, s:any)=>number}}[]}
 */
const CALCULOS = [
  {
    id: 'ticket',
    calcular: (ctx, B, p) => { const v = I.ventasNetas(comprasEn(B, p), p); return { valor: v.ticketPromedio, formato: 'pesos', frase: `El ticket promedio fue de ${formatoPesos(v.ticketPromedio)} en ${pluralizar(v.facturas, 'factura', 'facturas')}.`, enlace: lista('ventas', consultaPeriodo(p)), serie: (B2, s) => I.ventasNetas(comprasEn(B2, s), s).ticketPromedio }; },
  },
  {
    id: 'mostrador',
    calcular: (ctx, B, p) => { const f = comprasEn(B, p).filter((/** @type {any} */ c) => (c.tipoDocumento ?? 'factura') === 'factura' && c.total > 0); const m = f.filter((/** @type {any} */ c) => c.ventaMostrador || !c.clienteId).length; return { valor: f.length ? m / f.length : 0, formato: 'porcentaje', frase: `El ${formatoPorcentaje(f.length ? m / f.length : 0)} de las facturas (${formatoNumero(m)} de ${formatoNumero(f.length)}) se hizo a consumidor final: no se sabe quién compró.`, enlace: '/resultados/clientes' }; },
  },
  {
    id: 'asociadas',
    calcular: (ctx, B, p) => {
      const as = I.ventasAsociadas(comprasEn(B, p), B.entregados, B.canjeados, p, ctx.ajustes());
      return { valor: as.total, formato: 'pesos', frase: `${formatoPesos(as.total)} en ${pluralizar(as.compras, 'compra asociada', 'compras asociadas')} a un mensaje de postventa o a un bono (ventana de ${ctx.ajustes()['ventas.atribucionDias'] ?? 14} días). Asociadas, no necesariamente generadas.`, enlace: lista('asociadas', consultaPeriodo(p)), serie: (B2, s) => I.ventasAsociadas(comprasEn(B2, s), B2.entregados, B2.canjeados, s, ctx.ajustes()).total };
    },
  },
  {
    id: 'facturas',
    calcular: (ctx, B, p) => { const v = I.ventasNetas(comprasEn(B, p), p); return { valor: v.facturas, formato: 'numero', frase: `Se hicieron ${pluralizar(v.facturas, 'factura', 'facturas')}.`, enlace: lista('ventas', consultaPeriodo(p)), serie: (B2, s) => I.ventasNetas(comprasEn(B2, s), s).facturas }; },
  },
  {
    id: 'ventas',
    calcular: (ctx, B, p) => { const v = I.ventasNetas(comprasEn(B, p), p); return { valor: v.total, formato: 'pesos', frase: `Las ventas netas fueron de ${formatoPesos(v.total)}, en ${pluralizar(v.facturas, 'factura', 'facturas')}.`, enlace: lista('ventas', consultaPeriodo(p)), serie: (B2, s) => I.ventasNetas(comprasEn(B2, s), s).total }; },
  },
  {
    id: 'nuevos',
    calcular: (ctx, B, p) => { const n = I.clientesNuevos(B.compras, p, B.productos); return { valor: n.total, formato: 'numero', frase: `Llegaron ${pluralizar(n.total, 'cliente nuevo', 'clientes nuevos')}; ${formatoNumero(n.conKit)} con kit.`, enlace: lista('nuevos', consultaPeriodo(p)), serie: (B2, s) => I.clientesNuevos(B2.compras, s, B2.productos).total }; },
  },
  {
    id: 'activos',
    calcular: (ctx, B, p) => { const n = I.clientesActivos(B.compras, p.hasta, ctx.ajustes()); return { valor: n, formato: 'numero', frase: `Al ${formatoFecha(p.hasta)} hay ${pluralizar(n, 'cliente activo', 'clientes activos')} (compraron en los últimos ${ctx.ajustes()['segmentos.inactividadDias']?.activo ?? 90} días).`, enlace: lista('activos', consultaPeriodo(p)), serie: (B2, s) => I.clientesActivos(B2.compras, s.hasta, ctx.ajustes()) }; },
  },
  {
    id: 'recompra',
    calcular: (ctx, B, p) => {
      const pb = { desde: sumarDias(p.desde, -90), hasta: sumarDias(p.hasta, -90) };
      const r = I.recompra(B.compras, pb, 90);
      return { valor: r, formato: 'porcentaje', frase: `El ${formatoPorcentaje(r)} de quienes compraron entre el ${formatoFecha(pb.desde)} y el ${formatoFecha(pb.hasta)} volvió a comprar en los 90 días siguientes.`, enlace: lista('recompra', { ...consultaPeriodo(p), dias: 90 }), serie: (B2, s) => I.recompra(B2.compras, { desde: sumarDias(s.desde, -90), hasta: sumarDias(s.hasta, -90) }, 90) };
    },
  },
  {
    id: 'riesgo',
    calcular: (ctx) => { const { filas } = cartera(ctx.almacen, ctx.ahora, ctx.ajustes()); let n = 0; for (const f of filas.values()) if (f.segmento === 'en-riesgo') n += 1; return { valor: n, formato: 'numero', frase: `Hoy hay ${pluralizar(n, 'cliente', 'clientes')} en riesgo: compraban con frecuencia y llevan entre dos y tres meses sin volver.`, enlace: '/clientes?segmento=en-riesgo' }; },
    // Sin serie: el segmento es una foto de hoy.
  },
  {
    id: 'servicios',
    calcular: (ctx, B, p) => { const n = B.citas.filter((/** @type {any} */ c) => c.estado === 'realizada' && diaCivil(c.inicio) >= p.desde && diaCivil(c.inicio) <= p.hasta).length; return { valor: n, formato: 'numero', frase: `El equipo técnico hizo ${pluralizar(n, 'visita', 'visitas')}.`, enlace: lista('servicios', consultaPeriodo(p)), serie: (B2, s) => B2.citas.filter((/** @type {any} */ c) => c.estado === 'realizada' && diaCivil(c.inicio) >= s.desde && diaCivil(c.inicio) <= s.hasta).length }; },
  },
  {
    id: 'ocupacion',
    calcular: (ctx, B, p) => { const o = ocupacion(B.disponibilidad, B.citas, p.desde, p.hasta); return { valor: o, formato: 'porcentaje', frase: `La agenda técnica estuvo ocupada al ${formatoPorcentaje(o)} de las horas disponibles.`, enlace: '/servicios/agenda', serie: (B2, s) => ocupacion(B2.disponibilidad, B2.citas, s.desde, s.hasta) }; },
  },
  {
    id: 'entrega',
    calcular: (ctx, B, p) => { const t = I.tasaEntrega(B.salientes, p); return { valor: t, formato: 'porcentaje', frase: `Se entregó el ${formatoPorcentaje(t)} de los mensajes que salieron.`, enlace: lista('mensajes', { ...consultaPeriodo(p), estado: 'fallido' }), serie: (B2, s) => I.tasaEntrega(B2.salientes, s) }; },
  },
  {
    id: 'mensajes',
    calcular: (ctx, B, p) => { const n = B.salientes.filter((/** @type {any} */ m) => { const d = diaCivil(m.enviadoEn ?? m.creadoEn); return d >= p.desde && d <= p.hasta; }).length; return { valor: n, formato: 'numero', frase: `Salieron ${pluralizar(n, 'mensaje', 'mensajes')} hacia clientes.`, enlace: lista('mensajes', consultaPeriodo(p)), serie: (B2, s) => B2.salientes.filter((/** @type {any} */ m) => { const d = diaCivil(m.enviadoEn ?? m.creadoEn); return d >= s.desde && d <= s.hasta; }).length }; },
  },
  {
    id: 'bonos',
    calcular: (ctx, B, p) => { const n = B.canjeados.filter((/** @type {any} */ b) => b.canjeadoEn && diaCivil(b.canjeadoEn) >= p.desde && diaCivil(b.canjeadoEn) <= p.hasta).length; return { valor: n, formato: 'numero', frase: `Se canjearon ${pluralizar(n, 'bono', 'bonos')} en mostrador.`, enlace: '/ofertas/bonos?estado=canjeado', serie: (B2, s) => B2.canjeados.filter((/** @type {any} */ b) => b.canjeadoEn && diaCivil(b.canjeadoEn) >= s.desde && diaCivil(b.canjeadoEn) <= s.hasta).length }; },
  },
  {
    id: 'cumpleanos',
    calcular: (ctx) => { const { filas } = cartera(ctx.almacen, ctx.ahora, ctx.ajustes()); const mes = Number(diaCivil(ctx.ahora).slice(5, 7)); let n = 0; for (const f of filas.values()) if (f.cliente.cumpleanos?.mes === mes) n += 1; return { valor: n, formato: 'numero', frase: `Este mes ${n === 1 ? 'cumple años 1 cliente' : `cumplen años ${formatoNumero(n)} clientes`} con la fecha registrada.`, enlace: '/clientes?vista=cumplen' }; },
  },
  {
    id: 'satisfaccion',
    calcular: (ctx, B, p) => { const e = B.reportes.filter((/** @type {any} */ r) => r.encuesta?.respuesta && diaCivil(r.encuesta.en) >= p.desde && diaCivil(r.encuesta.en) <= p.hasta); const ex = e.filter((/** @type {any} */ r) => r.encuesta.respuesta === 'excelente').length; return { valor: e.length ? ex / e.length : null, formato: 'porcentaje', frase: e.length ? `${pluralizar(e.length, 'cliente respondió', 'clientes respondieron')} la encuesta; el ${formatoPorcentaje(ex / e.length)} calificó «Excelente».${e.length < 30 ? ' Con tan pocas respuestas es solo orientativo.' : ''}` : 'Nadie respondió la encuesta de satisfacción en ese periodo.', enlace: '/resultados/servicios' }; },
  },
];

const CALCULO = new Map(CALCULOS.map((c) => [c.id, c]));

/**
 * Interpreta una pregunta y responde con la cifra, su comparación, una serie semanal y el enlace.
 * @param {any} ctx @param {string} texto
 */
export function responder(ctx, texto) {
  const pregunta = interpretarPregunta(texto, ctx.ahora);
  if ('sinRespuesta' in pregunta) return pregunta;
  const metrica = { ...pregunta.metrica, calcular: /** @type {any} */ (CALCULO.get(pregunta.metrica.id)).calcular };
  const elegido = { periodo: pregunta.periodo, nombre: pregunta.nombrePeriodo };
  const p = resolverPeriodo(elegido.periodo, ctx.ahora);
  const B = base(ctx.almacen);
  const r = metrica.calcular(ctx, B, p);
  // Comparación con el periodo anterior y serie de 12 semanas, con la misma regla.
  const c = comparacionDe(p, 'anterior');
  const serieDe = r.serie;
  const rc = serieDe ? metrica.calcular(ctx, B, { ...c, id: 'personalizado' }) : null;
  const lunes = inicioDeSemana(p.hasta);
  const semanas = Array.from({ length: 12 }, (_, i) => { const d = sumarDias(lunes, -7 * (11 - i)); const h = sumarDias(d, 6); return { desde: d, hasta: h > p.hasta ? p.hasta : h }; });
  const serie = serieDe ? semanas.map((s) => ({ x: s.desde, y: serieDe(B, s) })) : null;
  const corte = ultimoCorte(B);
  return {
    interpretacion: { metrica: metrica.nombre, periodo: elegido.nombre, texto: `${metrica.nombre} · ${elegido.nombre} (${textoPeriodo(p)})` },
    respuesta: {
      valor: r.valor, formato: r.formato, frase: r.frase,
      comparacion: rc && rc.valor != null && r.valor != null ? { valor: rc.valor, texto: `En ${textoPeriodo(c)}: ${r.formato === 'pesos' ? formatoPesos(rc.valor) : r.formato === 'porcentaje' ? formatoPorcentaje(rc.valor) : formatoNumero(rc.valor)}`, variacion: I.variacion(r.valor, rc.valor) } : null,
      serie,
      basadoEn: corte ? `Basado en datos al corte de ${corte.texto.replace(/^Ventas al corte de /, '')}` : null,
    },
    enlace: r.enlace,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Recurso
// ─────────────────────────────────────────────────────────────────────────────

export default definirRecurso('asistente', {
  consultas: {
    async preguntar({ texto } = {}, ctx) {
      if (ctx.ajuste('resultados.asistente') === false) return { sinRespuesta: true, mensaje: 'El asistente está desactivado en Ajustes.', sugerencias: [] };
      return responder(ctx, String(texto ?? ''));
    },
    async redactar({ tipo, contexto = {} } = {}, ctx) {
      if (tipo === 'resumen') {
        const cifras = cifrasSemana(ctx, contexto.semana);
        return { borrador: redactarResumen(cifras, contexto.alertas ?? []).map((f) => f.frase).join(' '), avisos: ['Las cifras vienen de los tableros; el asistente solo las redacta.'] };
      }
      if (tipo === 'respuesta') {
        const intencion = contexto.texto ? clasificarIntencion(contexto.texto).intencion : contexto.intencion ?? null;
        const s = sugerirRespuesta({ intencion, cliente: contexto.cliente ?? null, ventanaAbierta: !!contexto.ventanaAbierta, plantillas: ctx.almacen.consultar('plantillas') });
        return { borrador: s.texto ?? '', plantillaId: s.plantillaId ?? null, avisos: [s.base] };
      }
      if (tipo === 'plantilla') {
        const nombre = contexto.nombre ? nombreDePila(contexto.nombre) : '{{nombre}}';
        const tema = String(contexto.tema ?? 'tu acuario');
        return {
          borrador: `Hola ${nombre}, te escribimos de la tienda por ${tema}. Si quieres, responde a este mensaje y te ayudamos.`,
          avisos: ['Es un borrador: revísalo antes de enviarlo a aprobación.', 'Una plantilla de publicidad solo sale a quien autorizó promociones.'],
        };
      }
      throw ctx.error('VALIDACION', 'No sé redactar eso.');
    },
  },
  comandos: {},
});

