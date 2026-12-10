// @ts-check
/**
 * Reloj simulado. Dueño: PV-02. Firmas: `contratos/servidor.js` (Reloj).
 *
 * Tres formas de mover el tiempo:
 * - pausado (por defecto): el instante no cambia solo;
 * - saltos: `avanzar(minutos)` o `avanzarHasta(instante)` desde el panel de demostración;
 * - acelerado: 1 s real = 1 min simulado (no disponible en modo prueba).
 *
 * Avanzar ejecuta en orden las tareas debidas del planificador (que mueve el reloj al instante de cada
 * tarea antes de ejecutarla) y nunca retrocede. Los avances se serializan. Retroceder solo es posible
 * con `fijar`, que usan el reinicio del mundo y la restauración de una instantánea.
 */
import { signal } from '../vendor/signals-core@1.14.5/signals-core.mjs';
import { INSTANTE_INICIAL, LIMITE_TAREAS_POR_AVANCE } from '../contratos/servidor.js';
import { aMs, deMs, sumarMinutos } from '../nucleo/tiempo.js';

/** @typedef {{desde:string, hasta:string, tareasEjecutadas:number, limiteAlcanzado?:boolean}} ResultadoAvance */

/**
 * @param {{
 *   inicial?: string,
 *   acelerable?: boolean,
 *   msPorMinuto?: number,
 *   temporizador?: {setInterval: typeof setInterval, clearInterval: typeof clearInterval},
 * }} [opciones]
 */
export function crearReloj(opciones = {}) {
  const { inicial = INSTANTE_INICIAL, acelerable = true, msPorMinuto = 1000, temporizador = globalThis } = opciones;
  const senal = signal(deMs(aMs(inicial)));
  /** @type {import('../vendor/signals-core@1.14.5/signals-core.mjs').Signal<'pausado'|'acelerado'>} */
  const estadoModo = signal(/** @type {'pausado'|'acelerado'} */ ('pausado'));
  /** @type {(hasta:string) => Promise<number>} */
  let ejecutarHasta = async () => 0;
  /** @type {((r:ResultadoAvance, origen:string) => Promise<void>|void)|null} */
  let alAvanzar = null;
  /** @type {Promise<any>} */
  let cola = Promise.resolve();
  let pendientes = 0;
  /** @type {any} */
  let intervalo = null;

  const ahora = () => senal.peek();

  /** Mueve el reloj hacia delante (nunca atrás). Lo usa el planificador antes de cada tarea. @param {string} instante */
  function mover(instante) {
    const ms = aMs(instante);
    if (ms > aMs(senal.peek())) senal.value = deMs(ms);
  }

  /**
   * @param {() => string} destinoDe  Se calcula al llegar el turno (los avances se encadenan).
   * @param {string} origen
   * @returns {Promise<ResultadoAvance>}
   */
  function encolar(destinoDe, origen) {
    pendientes += 1;
    const p = cola.then(async () => {
      const desde = ahora();
      const destino = destinoDe();
      if (aMs(destino) <= aMs(desde)) return { desde, hasta: desde, tareasEjecutadas: 0 };
      const tareasEjecutadas = await ejecutarHasta(destino);
      const limiteAlcanzado = tareasEjecutadas >= LIMITE_TAREAS_POR_AVANCE;
      // Si se alcanzó el límite, el reloj se queda en la última tarea ejecutada: lo pendiente sigue debido.
      if (!limiteAlcanzado) mover(destino);
      /** @type {ResultadoAvance} */
      const r = { desde, hasta: ahora(), tareasEjecutadas, ...(limiteAlcanzado ? { limiteAlcanzado } : {}) };
      if (alAvanzar) await alAvanzar(r, origen);
      return r;
    });
    const fin = () => { pendientes -= 1; };
    cola = p.then(fin, fin);
    return p;
  }

  /** @param {string} destino */
  const avanzarHasta = (destino) => encolar(() => deMs(aMs(destino)), 'salto');
  /** @param {number} minutos */
  const avanzar = (minutos) => encolar(() => sumarMinutos(ahora(), Math.max(0, Number(minutos) || 0)), 'salto');

  /** @param {'pausado'|'acelerado'} m */
  function modo(m) {
    if (m === 'acelerado' && acelerable) {
      if (!intervalo) {
        intervalo = temporizador.setInterval(() => {
          if (pendientes === 0) encolar(() => sumarMinutos(ahora(), 1), 'acelerado').catch(() => {});
        }, msPorMinuto);
      }
      estadoModo.value = 'acelerado';
    } else {
      if (intervalo) temporizador.clearInterval(intervalo);
      intervalo = null;
      estadoModo.value = 'pausado';
    }
  }

  return {
    ahora,
    senal,
    avanzarHasta,
    avanzar,
    modo,
    /** Modo vigente como señal (panel de demostración). */
    estadoModo,
    /** `false` en modo prueba: `modo('acelerado')` no hace nada. */
    acelerable,
    mover,
    /**
     * Fija el instante aunque sea anterior (reinicio del mundo o restauración). Espera a los avances en curso.
     * @param {string} instante
     */
    async fijar(instante) {
      await cola;
      senal.value = deMs(aMs(instante));
    },
    /** @param {(hasta:string) => Promise<number>} fn */
    conectarPlanificador(fn) { ejecutarHasta = fn; },
    /** @param {(r:ResultadoAvance, origen:string) => Promise<void>|void} fn */
    alAvanzar(fn) { alAvanzar = fn; },
    /** Espera a que terminen los avances encolados. */
    esperar: () => cola,
    /** Detiene el modo acelerado (al cerrar el servidor o en pruebas). */
    detener() { modo('pausado'); },
  };
}

/** @typedef {ReturnType<typeof crearReloj>} RelojServidor */
