// @ts-check
/**
 * Servicio compartido `revision` (PV-10): abre casos en la cola única «Revisión de datos».
 *   servicios.revision.abrir(t, {tipo, referencia: {coleccion, id}, candidatos?, impacto?, fila?}) → CasoRevision
 * `fila`: la fila del informe de cumpleaños que no se pudo conciliar ({nombre, dia, mes, documento?}).
 *
 * Idempotente: si ya hay un caso abierto del mismo tipo y referencia, lo devuelve (y suma candidatos nuevos).
 */
const TIPOS = ['identidad-dudosa', 'telefono-invalido', 'nota-credito-sin-factura', 'estructura-cambiada', 'duplicado', 'cumpleanos-sin-vincular', 'direccion-por-verificar', 'conversacion-sin-cliente', 'venta-antigua'];

/** @param {string} mensaje */
const errorValidacion = (mensaje) => Object.assign(new Error(mensaje), { codigo: 'VALIDACION' });

/**
 * @param {import('../../contratos/servidor.js').Transaccion} t
 * @param {{tipo:string, referencia:{coleccion:string, id:string}, candidatos?:{clienteId:string, puntaje:number, evidencia:string[]}[], impacto?:string, fila?:any}} datos
 */
function abrir(t, datos) {
  if (!TIPOS.includes(datos?.tipo)) throw errorValidacion(`Tipo de caso desconocido: ${datos?.tipo}`);
  if (!datos.referencia?.coleccion || !datos.referencia?.id) throw errorValidacion('El caso necesita una referencia.');
  const candidatos = (datos.candidatos || []).filter((c) => c && c.clienteId).map((c) => ({ clienteId: c.clienteId, puntaje: Number(c.puntaje) || 0, evidencia: [...(c.evidencia || [])] }));
  const fila = datos.fila ? { nombre: String(datos.fila.nombre ?? ''), dia: Number(datos.fila.dia), mes: Number(datos.fila.mes), documento: datos.fila.documento ?? null } : null;
  // Varias filas de cumpleaños sin conciliar pueden venir en la misma lectura: cada una es su caso.
  const mismaFila = (/** @type {any} */ r) => !fila || (r.fila?.nombre === fila.nombre && r.fila?.dia === fila.dia && r.fila?.mes === fila.mes);
  const previo = t.consultar('revision', { filtro: (r) => r.estado === 'abierto' && r.tipo === datos.tipo
    && r.referencia?.coleccion === datos.referencia.coleccion && r.referencia?.id === datos.referencia.id && mismaFila(r), limite: 1 })[0];
  if (previo) {
    const nuevos = candidatos.filter((c) => !(previo.candidatos || []).some((p) => p.clienteId === c.clienteId));
    return nuevos.length ? t.actualizar('revision', previo.id, { candidatos: [...previo.candidatos, ...nuevos] }) : previo;
  }
  const caso = t.insertar('revision', {
    tipo: datos.tipo, estado: 'abierto', referencia: { ...datos.referencia }, candidatos,
    impacto: datos.impacto ? String(datos.impacto).slice(0, 200) : null, resolucion: null, resueltoPor: null, resueltoEn: null,
    ...(fila ? { fila } : {}),
  });
  t.emitir('revision.creada', { casoId: caso.id, tipo: caso.tipo });
  return caso;
}

export default { abrir };
