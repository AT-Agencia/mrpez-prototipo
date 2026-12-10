// @ts-check
/**
 * Firmas del núcleo de dominio (`nucleo/`). ÚNICO ESCRITOR: coordinador (PV-00).
 *
 * Funciones PURAS: reciben datos, el instante y los ajustes, y devuelven decisiones. Sin DOM, sin E/S,
 * sin `Date.now()`, sin importaciones fuera de `nucleo/` y `contratos/`. Se prueban con `node --test`.
 * El servidor (manejadores, API) y el generador (PV-03) las llaman; la interfaz también puede
 * llamar a las de `formato.js` y `texto.js`.
 *
 * `pruebas/contratos/nucleo.test.mjs` comprueba que cada archivo existente exporta estos nombres.
 * Un nombre nuevo se puede exportar sin pedirlo; cambiar o quitar uno de esta lista, no.
 *
 * Notación: `ajustes` = objeto `{clave: valor}` completo (por defecto + cambios); `festivos` = lista de
 * FechaCivil; los instantes van como cadenas ISO con `-05:00`.
 */

/** @type {Record<string, {dueno:string, exporta:Record<string,string>}>} */
export const NUCLEO = {
  // ── PV-01 · base ─────────────────────────────────────────────────────────
  'nucleo/tiempo.js': {
    dueno: 'PV-01',
    exporta: {
      ZONA: "'America/Bogota'",
      instante: '(fecha: FechaCivil, hora?: Hora = "00:00") → Instante',
      diaCivil: '(instante) → FechaCivil',
      horaCivil: '(instante) → Hora',
      diaSemana: "(fechaOInstante) → 'lun'|'mar'|'mie'|'jue'|'vie'|'sab'|'dom'",
      sumarMinutos: '(instante, n) → Instante',
      sumarDias: '(fechaOInstante, n) → mismo tipo',
      sumarMesesAjustado: '(fecha, n) → FechaCivil (31/01 + 1 mes = 28 o 29/02)',
      diferenciaMinutos: '(desde, hasta) → number',
      diferenciaDias: '(desde, hasta) → number (días civiles)',
      inicioDeSemana: '(fecha) → FechaCivil (lunes)',
      finDeMes: '(fecha) → FechaCivil',
      esBisiesto: '(anio) → boolean',
      compararInstantes: '(a, b) → -1|0|1',
      enFranja: '(instante, {inicio, fin}) → boolean',
      enHorarioSemanal: '(instante, horario, festivos) → boolean (festivo = sin horario)',
      siguienteMomentoPermitido: '(instante, horario, festivos) → Instante|null (el mismo si ya es válido; null si el horario está vacío o no hay hueco en un año)',
      aMs: '(instanteOFecha) → number (ms UTC; una fecha cuenta desde la medianoche de Bogotá)',
      deMs: '(ms) → Instante (Bogotá)',
      diasDelMes: '(anio, mes 1..12) → number',
    },
  },
  'nucleo/festivos.js': {
    dueno: 'PV-01',
    exporta: {
      FESTIVOS: 'FechaCivil[] — festivos de Colombia 2025–2027 (Ley Emiliani aplicada), tabla propia. Para decidir envíos no se pasa: sin lista, el núcleo usa `esFestivo`, que vale para cualquier año',
      esFestivo: '(fecha) → boolean',
      esDiaHabil: '(fecha) → boolean (ni domingo ni festivo)',
      diaHabilAnterior: '(fecha) → FechaCivil (la misma si ya es hábil)',
      diaHabilSiguiente: '(fecha) → FechaCivil (la misma si ya es hábil)',
      festivosDe: '(anio) → {fecha, nombre}[] (dos festivos el mismo día salen como una fecha con los dos nombres)',
      nombreFestivo: '(fecha) → string|null',
      domingoDePascua: '(anio) → number (día desde 1970-01-01)',
    },
  },
  'nucleo/dinero.js': {
    dueno: 'PV-01',
    exporta: {
      esPesos: '(n) → boolean',
      redondearCentenas: '(n) → Pesos',
      porcentajeDe: '(total, pct) → Pesos (redondeo al peso)',
      sumar: '(lista: Pesos[]) → Pesos',
    },
  },
  'nucleo/ids.js': {
    dueno: 'PV-01',
    exporta: {
      crearId: "(prefijo, n) → 'CLI-0042' (mínimo 4 dígitos)",
      prefijoDe: '(id) → string',
      numeroDe: '(id) → number|null (null si el id no termina en número)',
      crearToken: '(azar, longitud = 12) → string [a-z0-9] sin caracteres ambiguos',
      crearCodigoBono: "(azar) → 'PEZ-7K3M-Q9' (legible en mostrador)",
      ALFABETO_TOKEN: 'string — minúsculas y dígitos sin caracteres ambiguos',
      ALFABETO_CODIGO: 'string — mayúsculas y dígitos sin caracteres ambiguos',
    },
  },
  'nucleo/azar.js': {
    dueno: 'PV-01',
    exporta: {
      crearAzar: '(semilla: string) → Azar {siguiente()→[0,1), entero(min,max), elegir(lista), elegirPonderado(lista, pesos), barajar(lista), normal(media, desv), bernoulli(p), derivar(sufijo)→Azar} (sfc32)',
      hashCadena: '(texto) → number (32 bits)',
    },
  },
  'nucleo/formato.js': {
    dueno: 'PV-01',
    exporta: {
      formatoPesos: "(n) → '$ 45.900' (es-CO, sin decimales)",
      formatoNumero: "(n, decimales = 0) → '1.234'",
      formatoPorcentaje: "(fraccion, decimales = 0) → '12 %'",
      formatoFecha: "(fechaOInstante, estilo: 'corta'|'larga'|'dia'|'mes' = 'corta') → '7 dic. 2026' / 'lunes 7 de diciembre' …",
      formatoHora: "(instanteOHora) → '1:30 p. m.'",
      formatoRelativo: "(instante, ahora) → 'hace 9 días' / 'en 2 horas' / 'ayer'",
      formatoTelefono: "(e164) → '+57 300 555 0142'",
      pluralizar: '(n, singular, plural) → string con la cifra formateada',
      VACIO: "'—' (lo que se muestra cuando no hay dato)",
    },
  },
  'nucleo/texto.js': {
    dueno: 'PV-01',
    exporta: {
      normalizarTexto: '(texto) → minúsculas sin tildes ni espacios dobles',
      coincideBusqueda: '(texto, consulta) → boolean',
      iniciales: "(nombre) → 'LG'",
      nombreDePila: "(nombre) → 'Laura'",
      rellenarVariables: '(cuerpo, variables) → {texto, faltantes: string[]}',
    },
  },

  // ── PV-06 · reglas del negocio ───────────────────────────────────────────
  'nucleo/canal.js': {
    dueno: 'PV-06',
    exporta: {
      estadoVentana: '(conversacion, ahora) → {abierta, hasta, minutosRestantes}',
      ventanaHasta: '(instanteEntrante, ajustes) → Instante',
      decidirEnvio: "({cliente, contacto, proposito, plantilla?, texto?, ventanaAbierta, ahora, ajustes, festivos?, enviadosHoyAuto?, publicidadMes?, esAutomatico? = true, avisoEnCurso?}) → {resultado:'enviar'|'retener'|'bloquear', motivo?, codigo? (clave de MOTIVOS_ENVIO), retenerHasta?, requierePlantilla?, esPublicidad, categoriaCobro} — `avisoEnCurso`: aviso de una cita o un reporte en curso (sale aun con baja total y no cuenta para el tope diario); los conteos los hace quien llama sin contar el mensaje que se decide",
      categoriaCobro: "(plantilla|null, ventanaAbierta) → 'marketing'|'utilidad'|'servicio'|null",
      costoEstimado: '(categoria, ajustes) → Pesos',
      esPalabraBaja: '(texto, ajustes) → boolean',
      politicaReintento: '(codigo, intento, ajustes) → {reintentarEnMin: number|null, definitivo: boolean}',
      nivelConsentimiento: "(cliente, proposito) → 'permitido'|'sin-registro'|'revocado'|'baja'",
      MOTIVOS_ENVIO: 'Record<codigo, texto legible> — motivos de retener o bloquear un envío',
      esPublicidad: '(proposito, plantilla|null) → boolean (promociones o plantilla de marketing)',
      mesDe: '(instante) → {desde, hasta} del mes civil',
      proximoMomentoPermitido: '(desde, esPublicidad, ajustes, festivos?) → Instante|null',
    },
  },
  'nucleo/seguimientos.js': {
    dueno: 'PV-06',
    exporta: {
      calendarioPredefinido: "(familia: 'acuario'|'pecera'|'bettera', ajustes) → PasoSeguimiento[]",
      seguimientosPredefinidos: '(ajustes) → Seguimiento[] sin campos base (acompañamientos, cumpleaños, invitación a mantenimiento, reposición, reactivación)',
      inicioAcompanamiento: '(compra, instalacion|null, ajustes) → Instante',
      debeInscribir: '({seguimiento, cliente, compra?, inscripcionesActivas?, ahora, ajustes, productos?, beneficio?, acuarioId?, atributos?}) → {inscribir: boolean, motivo?, codigo?} — `productos`: catálogo (lista o mapa) para reconocer kits; `beneficio`: mantenimiento incluido disponible; `atributos`: para inactividad',
      programarPasos: '(seguimiento|pasos, inicio, ajustes?, {bonoValidoHasta?, version?}?) → {pasoId, instante, tipo, indice}[]',
      siguienteAccion: "({inscripcion, seguimiento, contexto: {ahora, ajustes?, cliente?, respondio?, reservo?, bonoCanjeado?, beneficioDisponible?, abrioEnlace?, categoriasCompradas?, bonoValidoHasta?}}) → {accion:'enviar'|'tarea'|'bono'|'esperar'|'terminar'|'omitir', paso, motivo?, proximoEn?, indice?, siguienteIndice?, proposito?, estadoFinal?}",
      evaluarCondicion: "({si, valor?, dias?}, contexto) → boolean — si: 'respondio'|'compro-categoria'|'tiene-consentimiento'|'abrio-enlace'|'reservo'|'bono-canjeado'|'beneficio-disponible'",
      resolverConcurrencia: '(candidatos: {inscripcion, prioridad, proposito}[], ajustes) → {elegido, aplazados}',
      efectoRespuesta: "(inscripcion) → {estado:'pausada', pausadaPor:'respuesta'}",
      PLANTILLAS_BASE: '{clave, nombre, categoria, proposito, cuerpo, variables, botones}[] — plantillas que usan los seguimientos predefinidos (por `clave`)',
      familiasDeCompra: "(compra, productos?) → ('acuario'|'pecera'|'bettera')[]",
      pasosDeVersion: '(seguimiento, version?) → PasoSeguimiento[] (los pasos actuales si no hay historial)',
      publicarVersion: '(seguimiento, pasos, publicadaEn?) → Seguimiento con versión nueva en `versiones`',
      vincularPlantillas: '(seguimiento, idsPorClave) → Seguimiento con `plantillaId` real en cada paso «enviar» (y en sus versiones)',
    },
  },
  'nucleo/segmentos.js': {
    dueno: 'PV-06',
    exporta: {
      atributosCliente: '(cliente, compras, ahora, ajustes, {productos?, categorias?, acuarios?}?) → {diasDesdeUltimaCompra, frecuencia12m, monto12m, primeraCompra, ultimaCompra, porCategoria, tieneKit, acuarios} — sin catálogo usa `linea.categoriaId` y `linea.esKit`',
      tercilesMonto: '(listaMontos) → [corteBajo, corteAlto]',
      puntajeRFM: '(atributos, ajustes, terciles) → {r, f, m}',
      segmentoDe: '(atributos, rfm, ajustes) → idSegmento|null',
      etapaDe: '(cliente, atributos, {inscripcionesActivas, conversaciones}, ajustes) → etapa',
      reglaPredefinida: '(idSegmento) → Condicion',
      evaluarRegla: '(regla: Condicion, atributos) → boolean',
      cicloRecompra: '(fechasCompraCategoria, cicloCategoria, ajustes) → {dias, personal: boolean}|null',
      recompraEsperada: '(atributos, categoriaId, ajustes) → FechaCivil|null',
      oportunidadesDe: '(cliente, atributos, ahora, ajustes) → {tipo, categoriaId?, motivo, valorEstimado?}[]',
      proximaAccion: '({cliente, atributos, conversaciones, beneficios, oportunidades, ahora}) → {tipo, texto, accion}|null',
      DEFINICIONES_SEGMENTO: '{id, texto, accionSugerida}[] en orden de precedencia',
      cicloDeCategoria: '(categoriaId, atributos.porCategoria[categoriaId], ajustes) → ciclo de referencia en días|null',
    },
  },
  'nucleo/agenda.js': {
    dueno: 'PV-06',
    exporta: {
      duracionVisita: '(tipoServicio, acuarios, ajustes) → minutos',
      valorServicio: "(tipoServicio, acuarios, beneficio|null, ajustes) → {valor: Pesos, financiacion:'incluida'|'pagada'|'plan', detalle}",
      cuposDisponibles: '({disponibilidad, citas, duracionMin, trasladoMin?, desde, hasta, zonaId?, ahora, ajustes, anticipacionMin?, tecnicoId?}) → {inicio, fin, tecnicoId, cercaDe}[] — `trasladoMin` por defecto `agenda.trasladoMin`; `anticipacionMin` por defecto `servicios.anticipacionMinHoras`',
      haySolape: '(propuesta: {tecnicoId, inicio, fin}, citas, trasladoMin) → {solapa: boolean, con?: string}',
      ocupacion: '(disponibilidad, citas, desde, hasta) → number (0..1)',
      puedeCambiarCliente: '(cita, ahora, ajustes) → {permitido, motivo?}',
      recordatoriosCita: "(cita, ajustes) → {tipo:'cliente-dia'|'tecnico-antes', instante}[]",
      fechaInvitacion: '({visitaEn, reporteEnviadoEn, frecuenciaDias}, ajustes) → Instante',
      siguienteEnEspera: '(lista: EnEspera[], cupo) → EnEspera|null',
      coberturaDe: "(barrio, zonas) → {zonaId|null, estado:'cubierta'|'revisar'|'fuera'}",
      beneficioPorCompra: '(compra, productos, ajustes) → {acuarioFamilia, validoHasta, cantidad, kits, porKit, productoId}|null — un beneficio por unidad de cantidad',
      ajustePorLitros: '(litros, ajustes) → minutos (±)',
      tarifaPorLitros: '(tipoServicio, litros) → Pesos|null (null = a cotizar)',
      estadoBeneficio: "(beneficio, ahora) → estado (el disponible pasa a 'vencido' tras validoHasta)",
      diasParaVencer: '(beneficio, ahora) → number (negativo si ya venció)',
    },
  },
  'nucleo/conciliacion.js': {
    dueno: 'PV-06',
    exporta: {
      normalizarTelefono: "(texto) → {e164: string|null, valido: boolean, motivo?: 'vacio'|'ceros'|'no-movil'|'formato'}",
      normalizarDocumento: '(tipo, numero) → string (sin puntos ni dígito de verificación)',
      claveContacto: "(canal, identificador) → 'whatsapp:…'",
      documentoCanonico: '(prefijo, numero, equivalencias) → string',
      esCompradorGenerico: '(nombre, ajustes) → boolean',
      conciliarComprador: "({documento, nombre}, clientes, ajustes) → {modo:'automatica'|'revision'|'mostrador'|'nuevo', clienteId?, candidatos}",
      conciliarContacto: "({canal, identificador, telefono?}, contactos) → {modo:'automatica'|'revision'|'nuevo', clienteId?, candidatos}",
      candidatosDuplicado: '(cliente, clientes, contactos) → {clienteId, puntaje, evidencia}[]',
      similitudNombre: '(a, b) → 0..1 (solo ordena candidatos; nunca vincula sola)',
      conciliarCumpleanos: "(fila: {nombre, dia, mes, documento?}, clientes) → {modo:'automatica'|'revision', clienteId?, candidatos}",
      digitoVerificacion: '(numeroNit) → number (módulo 11 de la DIAN)',
      mismasPalabras: '(a, b) → boolean (mismas palabras en cualquier orden; admite abreviar con dos o más)',
    },
  },
  'nucleo/indicadores.js': {
    dueno: 'PV-06',
    exporta: {
      ORIGENES_VENTA: "Record<'seguimiento'|'oferta'|'cumpleanos'|'servicio', string> (origen de una venta asociada → nombre visible)",
      periodo: "(tipo:'semana'|'mes'|'trimestre'|'12m', ahora) → {desde, hasta}",
      periodoComparacion: "({desde, hasta}, modo:'anterior'|'anio-anterior') → {desde, hasta}",
      variacion: '(actual, anterior) → {absoluta, relativa|null}',
      ventasNetas: '(compras, {desde, hasta}) → {total, facturas, ticketPromedio}',
      clientesActivos: '(compras, fecha, ajustes) → number',
      clientesNuevos: '(compras, {desde, hasta}, productos?) → {total, conKit} — sin catálogo usa `linea.esKit`',
      recompra: '(compras, {desde, hasta}, dias) → fraccion',
      ventasAsociadas: '(compras, mensajesEntregados, bonosCanjeados, {desde, hasta}, ajustes) → {total, porOrigen: Record<origen, Pesos>}',
      tasaEntrega: '(mensajes, {desde, hasta}) → fraccion',
      embudoMensajes: '(mensajes, compras, ajustes) → {enviados, entregados, leidos, respondidos, compradores}',
      cohortes: '(compras, meses) → {mes, clientes, retencion: number[]}[]',
      seriesSemanales: '(compras, {desde, hasta}) → {semana, total}[]',
      esAnomalia: '(serie: number[], ajustes) → boolean',
      ocupacionPorTecnico: '(disponibilidad, citas, {desde, hasta}) → Record<tecnicoId, number>',
      semanaHolgada: '(actual, previas: number[], {umbral?=0.3, fraccionHabitual?=0.5}?) → boolean — semana libre frente a lo habitual del técnico',
    },
  },
  'nucleo/bonos.js': {
    dueno: 'PV-06',
    exporta: {
      fechaCumpleanos: '({dia, mes}, anio, ajustes) → FechaCivil (resuelve 29/02)',
      envioCumpleanos: '({dia, mes}, anio, ajustes, festivos) → Instante',
      vigenciaBono: '(fechaCumpleanos, ajustes) → Instante (23:59 del último día válido)',
      estadoBono: "(bono, ahora) → 'vigente'|'canjeado'|'vencido'|'anulado'",
      aplicarBono: '(total, bono) → {descuento: Pesos, total: Pesos}',
      esDiaHabilPublicidad: '(fecha, festivos?) → boolean (ni domingo ni festivo)',
      vigenciaPorDias: '(emitidoEn, dias) → Instante (23:59 del día emitido + dias)',
    },
  },
  'nucleo/permisos.js': {
    dueno: 'PV-06',
    exporta: {
      puede: "(sesion: {usuario, rol}|null, accion: string|null, registro?) → boolean (aplica alcance 'propio')",
      rutaInicial: "(rol) → '/hoy'|'/tecnico'|'/resultados'",
      accionesDe: '(rol) → string[]',
      esPropio: '(registro, usuarioId) → boolean',
    },
  },
  'nucleo/asistente.js': {
    dueno: 'PV-06',
    exporta: {
      clasificarIntencion: "(texto) → {intencion:'pregunta'|'problema'|'compra'|'servicio'|'baja'|'otro', confianza}",
      resumirConversacion: '(mensajes) → string (una frase, sin inventar datos)',
      sugerirRespuesta: '({intencion, cliente, ventanaAbierta, plantillas}) → {texto?|plantillaId?, base: string}',
      respuestaFrecuente: '(texto, ajustes?) → string|null (horarios, dirección, domicilios; con `tienda.nombre`, `tienda.ciudad` y `horarios.turnos` de los ajustes, sin inventar datos)',
      siguienteMejorAccion: '(candidatas: {puntaje}[]) → la de mayor puntaje|null',
      redactarRecomendaciones: '({parametros, rangos: Record<clave,{min,max}>, checklist, frecuencia, acuario}) → string (borrador del reporte; sin inventar cifras)',
      redactarResumen: '(cifrasSemana, alertas?) → {frase, enlace}[] (5 a 7 frases del resumen del lunes; no calcula)',
      METRICAS_PREGUNTA: '{id, nombre, claves, ejemplo}[] (catálogo cerrado de preguntas a los datos; el cálculo de cada id vive en el servidor)',
      SUGERENCIAS: 'string[] (preguntas de ejemplo que el asistente entiende)',
      periodoDePregunta: '(textoNormalizado, ahora) → {periodo: idPeriodo|{desde, hasta}, nombre}',
      interpretarPregunta: '(texto, ahora) → {metrica:{id, nombre}, periodo, nombrePeriodo} | {sinRespuesta:true, mensaje, sugerencias}',
      redactarRelevo: '({hoy, porResponder?, tareas?, visitasSiguiente?: {dia, total, sinConfirmar}}) → {texto, estado, referencia}[] (máx. 6)',
    },
  },
  'nucleo/actividad.js': {
    dueno: 'coordinador',
    exporta: {
      FRASES_ACCION: "Record<'recurso.metodo', string> (frase en pasado, sin la persona; cubre todos los comandos del contrato)",
      fraseDeAccion: "(accion) → string (nunca muestra nombres internos; respaldo «actualizó <área>» o «hizo un cambio»)",
      NOMBRES_CAMPO: 'Record<campo, string>',
      nombreDeCampo: "(campo) → string (etiqueta legible; separa palabras si no está en la lista)",
    },
  },
};
