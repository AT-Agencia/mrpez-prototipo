// @ts-check
/**
 * Manejadores de Resultados (PV-18).
 *
 * - `resultados.resumenSemanal` (planificador): el lunes a la hora configurada redacta el resumen de
 *   la semana anterior con las cifras del núcleo, lo deja en la bandeja simulada (la propia tarea
 *   guarda canal, destinatarios y titular), avisa a Administración y programa el siguiente. Nada sale
 *   del navegador: correo y WhatsApp están simulados.
 * - `ajuste.cambiado` de `resultados.resumenSemanal`: reprograma (o cancela) el próximo envío.
 */
import { diaCivil, sumarDias, inicioDeSemana, compararInstantes } from '../../nucleo/tiempo.js';
import { formatoPesos, formatoPorcentaje } from '../../nucleo/formato.js';
import { variacion } from '../../nucleo/indicadores.js';
import { errorApi } from '../api/base.js';
import { cifrasSemana, segmentosAl, base } from '../api/resultados.js';
import { redactarResumen } from '../../nucleo/asistente.js';

const TIPO = 'resultados.resumenSemanal';
const DIAS = { lun: 0, mar: 1, mie: 2, jue: 3, vie: 4, sab: 5, dom: 6 };

/**
 * Instante de envío de la semana que empieza en `lunes` según la configuración.
 * @param {string} lunes @param {{dia?:string, hora?:string}} config
 */
export function instanteEnvio(lunes, config) {
  const dia = sumarDias(lunes, /** @type {any} */ (DIAS)[config.dia ?? 'lun'] ?? 0);
  return `${dia}T${config.hora ?? '07:00'}:00-05:00`;
}

/**
 * Próximo envío posterior a `ahora`: el de esta semana si aún no pasó; si no, el de la siguiente.
 * @param {string} ahora @param {{dia?:string, hora?:string}} config
 */
export function proximoEnvio(ahora, config) {
  const lunes = inicioDeSemana(diaCivil(ahora));
  const esta = instanteEnvio(lunes, config);
  if (compararInstantes(esta, ahora) > 0) return { lunes, instante: esta };
  const siguiente = sumarDias(lunes, 7);
  return { lunes: siguiente, instante: instanteEnvio(siguiente, config) };
}

/** @param {{bus:any, planificador:any, almacen:any, servicios:any, ajuste:any, ajustes:any, reloj:any}} dependencias */
export default function registrar({ bus, planificador, almacen, servicios, ajuste, ajustes, reloj }) {
  /** Contexto de solo lectura para calcular cifras fuera de una llamada de la API. @param {string} ahora */
  const lectura = (ahora) => ({
    almacen, ahora, ajustes: () => ajustes.todos(), ajuste: (/** @type {string} */ k) => ajuste(k),
    puede: () => true, error: errorApi, sesion: null, servicios,
  });

  planificador.registrarManejador(TIPO, async (/** @type {any} */ tarea, /** @type {any} */ { t, ahora, programar }) => {
    const config = ajuste(TIPO) ?? { activo: true, dia: 'lun', hora: '07:00', canal: 'correo' };
    const lunesEnvio = inicioDeSemana(diaCivil(ahora));
    if (config.activo !== false) {
      const ctx = lectura(ahora);
      const cifras = cifrasSemana(ctx, sumarDias(lunesEnvio, -7));
      const frases = redactarResumen(cifras, []);
      const v = variacion(cifras.ventas.valor, cifras.ventas.anterior);
      const titular = `La semana pasada vendiste ${formatoPesos(cifras.ventas.valor)}${v.relativa != null ? ` (${v.relativa >= 0 ? '+' : '−'}${formatoPorcentaje(Math.abs(v.relativa))})` : ''}`;
      const administradores = t.consultar('usuarios', { filtro: (/** @type {any} */ u) => u.rol === 'administracion' && u.activo !== false });
      const destinatarios = administradores.map((/** @type {any} */ u) => (config.canal === 'whatsapp' ? `WhatsApp de ${u.nombre}` : u.correo ?? u.nombre));
      t.actualizar('tareasProgramadas', tarea.id, {
        datos: { ...(tarea.datos || {}), semana: cifras.semana, canal: config.canal ?? 'correo', destinatarios, titular, frases: frases.map((f) => f.frase) },
      });
      servicios.notificaciones?.crear(t, {
        rol: 'administracion', tipo: 'sistema', clave: `resumen:${cifras.semana}`,
        texto: `Tu resumen semanal está listo. ${titular}.`, enlace: '/resultados?resumen=1',
      });
      t.emitir('resumen.generado', { semana: cifras.semana, destinatarios });
    }
    // El siguiente, siempre con la clave del lunes de su semana (reprogramar no duplica).
    const siguiente = sumarDias(lunesEnvio, 7);
    programar({ tipo: TIPO, ejecutarEn: instanteEnvio(siguiente, config), clave: `resumen:${siguiente}`, datos: {} });
  });

  // Precalentamiento en tiempo libre del navegador: las fotos de segmentos de las últimas 12 semanas y
  // de los últimos 12 meses (las más costosas) quedan listas antes de abrir Resultados. Un paso por
  // pausa para no trabar la interfaz; en Node (pruebas) no corre.
  const enReposo = /** @type {any} */ (globalThis).requestIdleCallback;
  if (typeof enReposo === 'function') {
    setTimeout(() => {
      const hoy = diaCivil(reloj.ahora());
      const lunes = inicioDeSemana(hoy);
      const fechas = [sumarDias(hoy, -7), sumarDias(hoy, -30)];
      for (let i = 1; i <= 11; i++) fechas.push(sumarDias(lunes, -7 * (11 - i) - 1));
      for (let i = 1; i <= 11; i++) { const d = new Date(`${hoy.slice(0, 7)}-01T12:00:00Z`); d.setUTCDate(0); d.setUTCMonth(d.getUTCMonth() - (i - 1) + 1, 0); fechas.push(d.toISOString().slice(0, 10)); }
      const paso = () => {
        const fecha = fechas.shift();
        if (!fecha) return;
        try { segmentosAl(almacen, base(almacen), fecha, ajustes.todos()); } catch { return; }
        enReposo(paso, { timeout: 2000 });
      };
      enReposo(paso, { timeout: 2000 });
    }, 2500);
  }

  bus.escuchar('ajuste.cambiado', async (/** @type {any} */ { carga }) => {
    if (carga?.clave !== TIPO) return;
    const config = carga.nuevo ?? ajuste(TIPO);
    await almacen.tx((/** @type {any} */ t) => {
      const pendientes = t.consultar('tareasProgramadas', { filtro: (/** @type {any} */ x) => x.tipo === TIPO && x.estado === 'pendiente' });
      for (const x of pendientes) planificador.cancelar(t, x.clave);
      if (config?.activo === false) return;
      const { lunes, instante } = proximoEnvio(reloj.ahora(), config);
      planificador.programar(t, { tipo: TIPO, ejecutarEn: instante, clave: `resumen:${lunes}`, datos: {} });
    }, { actorId: null });
  });
}
