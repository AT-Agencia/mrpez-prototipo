// @ts-check
/**
 * Textos de demostración en español de Colombia: plantillas de servicio y de ofertas, campañas,
 * conversaciones, notas, relevos y expediente del tablero anterior. Todo es ficticio.
 * Dueño: PV-03.
 */

const boton = (/** @type {string} */ texto) => ({ tipo: /** @type {'respuesta'} */ ('respuesta'), texto });
const enlace = (/** @type {string} */ texto) => ({ tipo: /** @type {'enlace'} */ ('enlace'), texto, valor: '{{enlace}}' });

/**
 * Plantillas que completan las de los seguimientos predefinidos.
 * @type {{clave:string, nombre:string, categoria:'marketing'|'utilidad', proposito:'servicio'|'promociones', cuerpo:string, variables:string[], botones:any[], estadoAprobacion?:string, motivoRechazo?:string, calidad?:string, pie?:string}[]}
 */
export const PLANTILLAS_SERVICIO = [
  { clave: 'confirmacion-cita', nombre: 'Confirmación de visita', categoria: 'utilidad', proposito: 'servicio', cuerpo: 'Hola {{nombre}}, quedó agendada tu visita de {{servicio}} a las {{hora}} del {{fecha}}. Si necesitas cambiarla, hazlo desde el enlace.', variables: ['nombre', 'servicio', 'fecha', 'hora'], botones: [enlace('Cambiar la visita')] },
  { clave: 'recordatorio-dia-anterior', nombre: 'Recordatorio del día anterior a la visita', categoria: 'utilidad', proposito: 'servicio', cuerpo: 'Hola {{nombre}}, te recordamos que mañana, {{fecha}}, {{tecnico}} te visita a las {{hora}} para el {{servicio}}. Si necesitas cambiarla, respóndenos por aquí.', variables: ['nombre', 'fecha', 'tecnico', 'hora', 'servicio'], botones: [boton('Confirmo'), boton('Necesito cambiarla')] },
  { clave: 'cita-reprogramada', nombre: 'Visita reprogramada', categoria: 'utilidad', proposito: 'servicio', cuerpo: 'Hola {{nombre}}, tu visita de {{servicio}} quedó a las {{hora}} del {{fecha}}. Si no te sirve, cámbiala desde el enlace.', variables: ['nombre', 'servicio', 'hora', 'fecha'], botones: [enlace('Cambiar la visita')] },
  { clave: 'cita-cancelada', nombre: 'Visita cancelada', categoria: 'utilidad', proposito: 'servicio', cuerpo: 'Hola {{nombre}}, quedó cancelada tu visita de {{servicio}} del {{fecha}}. Cuando quieras otra fecha, escríbenos por aquí y te ayudamos a elegirla.', variables: ['nombre', 'servicio', 'fecha'], botones: [boton('Quiero otra fecha')] },
  { clave: 'cupo-liberado', nombre: 'Se liberó un cupo', categoria: 'utilidad', proposito: 'servicio', cuerpo: 'Hola {{nombre}}, se liberó un cupo para tu {{servicio}} a las {{hora}} del {{fecha}}. Te lo guardamos hasta las {{limite}}; resérvalo desde el enlace.', variables: ['nombre', 'servicio', 'hora', 'fecha', 'limite'], botones: [enlace('Reservar el cupo')] },
  { clave: 'propuesta-plan', nombre: 'Visita propuesta por el plan de mantenimiento', categoria: 'utilidad', proposito: 'servicio', cuerpo: 'Hola {{nombre}}, según tu plan de mantenimiento te apartamos una visita a las {{hora}} del {{fecha}} para {{acuario}}. Confírmala antes del {{limite}} o elige otra hora desde el enlace.', variables: ['nombre', 'hora', 'fecha', 'acuario', 'limite'], botones: [enlace('Confirmar o cambiar')] },
  { clave: 'recordatorio-cita', nombre: 'Recordatorio del día de la visita', categoria: 'utilidad', proposito: 'servicio', cuerpo: 'Hola {{nombre}}, hoy te visita {{tecnico}} a las {{hora}} para el {{servicio}}. ¿Nos confirmas que hay alguien en casa?', variables: ['nombre', 'tecnico', 'hora', 'servicio'], botones: [boton('Confirmo'), boton('Necesito cambiarla')] },
  { clave: 'reporte-listo', nombre: 'Reporte de visita listo', categoria: 'utilidad', proposito: 'servicio', cuerpo: 'Hola {{nombre}}, ya está el reporte de la visita a {{acuario}}: parámetros del agua, fotos y recomendaciones del técnico.', variables: ['nombre', 'acuario'], botones: [enlace('Ver el reporte')] },
  { clave: 'encuesta-visita', nombre: 'Encuesta de la visita', categoria: 'utilidad', proposito: 'servicio', cuerpo: '¿Cómo te pareció la visita de hoy, {{nombre}}? Tu respuesta nos ayuda a mejorar.', variables: ['nombre'], botones: [boton('Excelente'), boton('Bien'), boton('Mejorable')] },
  { clave: 'baja-confirmada', nombre: 'Confirmación de baja de promociones', categoria: 'utilidad', proposito: 'servicio', cuerpo: 'Listo, {{nombre}}. No te enviaremos más promociones. Seguirás recibiendo los avisos de tus visitas y pedidos.', variables: ['nombre'], botones: [] },
  { clave: 'retomar-conversacion', nombre: 'Retomar una conversación', categoria: 'utilidad', proposito: 'servicio', cuerpo: 'Hola {{nombre}}, te escribimos de MR. PEZ para responder el mensaje que nos dejaste. ¿Seguimos por aquí?', variables: ['nombre'], botones: [boton('Sí, por favor'), boton('Ya lo resolví')] },
  { clave: 'encargo-llego', nombre: 'Llegó tu encargo', categoria: 'utilidad', proposito: 'servicio', cuerpo: 'Hola {{nombre}}, ya llegó tu encargo de {{producto}}. Puedes recogerlo en la tienda hoy o mañana.', variables: ['nombre', 'producto'], botones: [boton('Paso hoy'), boton('Mejor mañana')] },
  { clave: 'cambio-horario', nombre: 'Aviso de horario especial', categoria: 'utilidad', proposito: 'servicio', cuerpo: 'Hola {{nombre}}, el {{fecha}} abrimos en horario especial de {{horario}}.', variables: ['nombre', 'fecha', 'horario'], botones: [], estadoAprobacion: 'borrador' },
  { clave: 'oferta-usados', nombre: 'Acuarios de exhibición con descuento', categoria: 'marketing', proposito: 'promociones', cuerpo: 'Hola {{nombre}}, vendemos los acuarios de exhibición con descuento. Escríbenos para verlos.', variables: ['nombre'], botones: [boton('Quiero verlos')], estadoAprobacion: 'rechazada', motivoRechazo: 'WhatsApp pidió aclarar el estado de los productos y el plazo de la promoción.' },
  { clave: 'novedades-reyes', nombre: 'Reyes: renueva tu pecera', categoria: 'marketing', proposito: 'promociones', cuerpo: 'Hola {{nombre}}, empieza el año con tu pecera renovada: plantas, grava y decoración nuevas. Te asesoramos por aquí.', variables: ['nombre'], botones: [boton('Me interesa'), boton('No recibir promociones')], estadoAprobacion: 'en-revision' },
];

/**
 * Plantillas de servicio añadidas en O4 y después. Se crean al final para no mover los ids de las anteriores.
 * `enlace-reserva` responde a una visita que el cliente pidió: es de servicio, no publicidad.
 */
export const PLANTILLAS_SERVICIO_O4 = [
  { clave: 'tecnico-en-camino', nombre: 'Técnico en camino', categoria: 'utilidad', proposito: 'servicio', cuerpo: 'Hola {{nombre}}, {{tecnico}} va en camino para tu visita de {{servicio}}. Llega en unos {{minutos}} minutos.', variables: ['nombre', 'tecnico', 'servicio', 'minutos'], botones: [] },
  { clave: 'enlace-reserva', nombre: 'Enlace para reservar la visita pedida', categoria: 'utilidad', proposito: 'servicio', cuerpo: 'Hola {{nombre}}, aquí tienes tu enlace personal para elegir el día y la hora de tu {{servicio}}. Vale hasta el {{vence}}.', variables: ['nombre', 'servicio', 'vence'], botones: [enlace('Elegir fecha')] },
];

/**
 * Campañas de ofertas. `segmentos: null` = toda la base con autorización.
 * @type {{nombre:string, fecha:string|null, hora:string, segmentos:string[]|null, bono?:number, vigencia?:number, control?:number, estado:string, cuerpo:string, clave:string}[]}
 */
export const CAMPANAS = [
  { clave: 'oferta-vacaciones-2025', nombre: 'Vacaciones de mitad de año', fecha: '2025-07-11', hora: '10:00', segmentos: null, estado: 'finalizada', cuerpo: 'Hola {{nombre}}, ¿te vas de vacaciones? Llévate el bloque de alimento para 7 días y deja tus peces tranquilos. Lo tenemos en la tienda.' },
  { clave: 'oferta-peces-agosto', nombre: 'Llegaron peces nuevos', fecha: '2025-08-15', hora: '10:00', segmentos: ['recien-llegados', 'prometedores', 'fieles', 'grandes-acuaristas'], estado: 'finalizada', cuerpo: 'Hola {{nombre}}, esta semana llegaron escalares altum, discos y corydoras panda. Pásate a verlos antes de que se acaben.' },
  { clave: 'oferta-amistad-2025', nombre: 'Amor y amistad: bettas para regalar', fecha: '2025-09-12', hora: '10:00', segmentos: null, bono: 10, estado: 'finalizada', cuerpo: 'Hola {{nombre}}, en amor y amistad regala un betta con su bettera. Con el código {{codigo}} tienes {{porcentaje}} de descuento hasta el {{vence}}.' },
  { clave: 'oferta-filtro-octubre', nombre: 'Mes del filtro limpio', fecha: '2025-10-10', hora: '10:00', segmentos: ['grandes-acuaristas', 'fieles', 'en-riesgo'], estado: 'finalizada', cuerpo: 'Hola {{nombre}}, ¿cuándo cambiaste el material filtrante? Este mes te revisamos el filtro en la tienda sin costo.' },
  { clave: 'oferta-blackfriday-2025', nombre: 'Black Friday acuarista', fecha: '2025-11-28', hora: '09:00', segmentos: null, bono: 15, vigencia: 3, estado: 'finalizada', cuerpo: 'Hola {{nombre}}, llegó el Black Friday acuarista: {{porcentaje}} de descuento en tu compra con el código {{codigo}}. Vale hasta el {{vence}}.' },
  { clave: 'oferta-navidad-2025', nombre: 'Navidad bajo el agua', fecha: '2025-12-12', hora: '10:00', segmentos: ['fieles', 'prometedores', 'grandes-acuaristas', 'recien-llegados'], estado: 'finalizada', cuerpo: 'Hola {{nombre}}, ¿buscas un regalo distinto? Tenemos kits de pecera y acuario listos para regalar, con asesoría incluida.' },
  { clave: 'oferta-vuelve-2026', nombre: 'Vuelve a tu acuario', fecha: '2026-01-23', hora: '10:00', segmentos: ['dormidos', 'en-riesgo', 'ocasionales'], estado: 'finalizada', control: 10, cuerpo: 'Hola {{nombre}}, hace rato no te vemos. ¿Cómo sigue tu acuario? Si necesitas una mano para dejarlo como nuevo, aquí estamos.' },
  { clave: 'oferta-plantas-2026', nombre: 'Plantas acuáticas nuevas', fecha: '2026-02-20', hora: '10:00', segmentos: ['fieles', 'grandes-acuaristas'], estado: 'finalizada', cuerpo: 'Hola {{nombre}}, llegaron bucephalandras, anubias y musgo de Java. Ideales para darle vida a tu acuario.' },
  { clave: 'oferta-agua-marzo', nombre: 'Cuida el agua en temporada seca', fecha: '2026-03-13', hora: '10:00', segmentos: ['prometedores', 'fieles', 'recien-llegados'], estado: 'finalizada', cuerpo: 'Hola {{nombre}}, con el calor el agua se evapora más rápido. Recuerda reponer con agua tratada; el acondicionador grande rinde tres meses.' },
  { clave: 'oferta-madres-2026', nombre: 'Día de la Madre', fecha: '2026-05-08', hora: '10:00', segmentos: ['fieles', 'prometedores', 'grandes-acuaristas', 'ocasionales'], estado: 'finalizada', control: 10, cuerpo: 'Hola {{nombre}}, para mamá, una bettera con planta y su betta. La armamos y la envolvemos para regalo.' },
  { clave: 'oferta-padres-2026', nombre: 'Día del Padre y vacaciones', fecha: '2026-06-19', hora: '10:00', segmentos: ['fieles', 'prometedores', 'grandes-acuaristas'], estado: 'finalizada', cuerpo: 'Hola {{nombre}}, papá merece un acuario a su gusto: te ayudamos a escoger filtro, luz y peces. Y si sales de vacaciones, tenemos alimento de 7 días.' },
  { clave: 'oferta-betta-2026', nombre: 'Semana del betta', fecha: '2026-08-14', hora: '10:00', segmentos: ['ocasionales', 'prometedores'], estado: 'finalizada', cuerpo: 'Hola {{nombre}}, es la semana del betta: llegaron halfmoon, koi y dragón. Ven a escoger el tuyo.' },
  { clave: 'oferta-amistad-2026', nombre: 'Amor y amistad 2026', fecha: '2026-09-11', hora: '10:00', segmentos: null, bono: 10, control: 10, estado: 'finalizada', cuerpo: 'Hola {{nombre}}, en amor y amistad regala vida: {{porcentaje}} de descuento con el código {{codigo}} hasta el {{vence}}.' },
  { clave: 'oferta-blackfriday-2026', nombre: 'Black Friday 2026', fecha: '2026-11-27', hora: '09:00', segmentos: null, bono: 15, vigencia: 3, estado: 'finalizada', cuerpo: 'Hola {{nombre}}, Black Friday en MR. PEZ: {{porcentaje}} de descuento en tu compra con el código {{codigo}}. Vale hasta el {{vence}}.' },
  { clave: 'oferta-navidad-2026', nombre: 'Navidad 2026: regalos acuáticos', fecha: '2026-12-10', hora: '10:00', segmentos: ['fieles', 'prometedores', 'grandes-acuaristas', 'recien-llegados', 'ocasionales'], estado: 'programada', cuerpo: 'Hola {{nombre}}, esta Navidad regala un kit de pecera o acuario armado y listo. Te lo entregamos con la guía de cuidados.' },
  { clave: 'oferta-vacaciones-2026', nombre: 'Deja tu acuario listo para las vacaciones', fecha: '2026-12-14', hora: '10:00', segmentos: ['fieles', 'grandes-acuaristas', 'prometedores'], estado: 'programada', cuerpo: 'Hola {{nombre}}, antes de viajar deja tu acuario en orden: comedero automático, bloque de 7 días o un mantenimiento a domicilio.' },
  { clave: 'novedades-reyes', nombre: 'Reyes: renueva tu pecera', fecha: null, hora: '10:00', segmentos: ['ocasionales', 'recien-llegados'], estado: 'por-aprobar', cuerpo: '' },
];

/** Mensajes que inician una conversación, por intención. */
export const ENTRANTES = {
  pregunta: [
    'Buenas, ¿a qué hora abren el domingo?', 'Hola, ¿hacen domicilios a Gaira?', '¿Cada cuánto debo cambiar el agua de la pecera?',
    'Buenas tardes, ¿dónde están ubicados?', '¿El betta puede vivir con otros peces?', '¿Cuánta comida le doy a los guppys al día?',
    '¿Qué temperatura debe tener un acuario tropical?', 'Hola, ¿cuántos peces le caben a un acuario de 60 litros?', '¿El acondicionador se echa cada vez que cambio el agua?',
    '¿Puedo poner plantas naturales en una pecera sin filtro?', 'Hola, ¿qué horario tienen hoy?', '¿Los escalares se pueden tener con neones?',
  ],
  compra: [
    'Hola, ¿tienen escalares disponibles?', '¿Cuánto cuesta el kit de acuario de 60 litros?', 'Quiero apartar dos bettas halfmoon, ¿se puede?',
    '¿Tienen el alimento en escamas de 100 gramos?', '¿Qué precio tiene el filtro canister?', '¿Me pueden separar un acondicionador grande? Paso mañana',
    '¿Tienen artemia viva esta semana?', 'Buenas, ¿cuánto vale una pecera para regalar a un niño?', '¿Hay corydoras panda? Necesito seis',
    'Hola, ¿tienen lámpara LED de 90 cm?', 'Quiero un betta koi, ¿cuánto sale?', '¿Tienen sustrato para acuario plantado?',
  ],
  servicio: [
    'Buenas, quisiera agendar un mantenimiento para mi acuario de 120 litros', '¿Cuánto vale la limpieza del acuario a domicilio?', 'Necesito reprogramar la visita del jueves',
    'Hola, ¿hacen instalación de acuarios? Compré uno grande', '¿Me pueden mandar el técnico esta semana?', 'Hola, quiero un mantenimiento para el acuario de la oficina',
    'El técnico puede venir el sábado en la mañana?', 'Quisiera una asesoría para montar un acuario plantado en casa',
  ],
  problema: [
    'El agua se puso turbia desde ayer, ¿qué hago?', 'Se me murieron dos neones esta mañana', 'Mi betta tiene puntos blancos en las aletas',
    'El filtro hace mucho ruido desde anoche', 'El agua está verde y huele raro', 'Mi pez no come desde hace tres días',
    'Tengo un pez flotando de lado, está vivo pero raro', 'Las plantas se están poniendo amarillas', 'El calentador no prende',
  ],
};

/** Respuestas del equipo por intención. `{nombre}` se reemplaza por el nombre de pila. */
export const RESPUESTAS_EQUIPO = {
  pregunta: [
    'Hola {nombre}, abrimos de lunes a sábado de 9:00 a. m. a 7:00 p. m., y domingos y festivos hasta la 1:00 p. m.',
    'Hola {nombre}, sí hacemos domicilios en Santa Marta. Dinos el barrio y te confirmamos el valor.',
    'Hola {nombre}, te recomendamos cambiar entre el 20 y el 30 % del agua cada semana, siempre con agua tratada.',
    'Hola {nombre}, el betta mejor solo o con compañeros muy tranquilos, como corydoras. Si quieres te asesoramos en la tienda.',
    'Hola {nombre}, dales lo que se coman en dos minutos, una o dos veces al día. Mejor quedarse corto que pasarse.',
    'Hola {nombre}, entre 24 y 27 °C. Con un calentador de 100 W tienes de sobra para ese tamaño.',
  ],
  compra: [
    'Hola {nombre}, sí tenemos. Te lo dejamos separado hasta mañana a las 7:00 p. m.',
    'Hola {nombre}, sí hay disponibilidad. ¿Te lo apartamos o prefieres que te lo enviemos?',
    'Hola {nombre}, el kit de 60 L viene con filtro, luz, calentador y acondicionador. Si quieres te mandamos fotos.',
    'Hola {nombre}, nos llega el jueves. Te escribimos apenas esté para que pases.',
  ],
  servicio: [
    'Con gusto, {nombre}. Te comparto el enlace para que elijas el día y la hora que te sirvan.',
    'Hola {nombre}, el mantenimiento depende del tamaño del acuario. Para ese tamaño son $ 110.000 e incluye cambio de agua, limpieza y medición de parámetros.',
    'Listo, {nombre}. Ya quedó agendado; te llega la confirmación por aquí.',
    'Hola {nombre}, te pasamos con coordinación para ubicar al técnico. Te escribimos hoy mismo.',
  ],
  problema: [
    'Lamento lo de tus peces, {nombre}. Hoy no les des comida y haz un cambio del 20 % con agua tratada. Si mañana sigue igual, mándanos una foto.',
    'Hola {nombre}, eso suele ser exceso de comida o el filtro sucio. Lava la esponja con agua del mismo acuario y reduce la comida unos días.',
    'Hola {nombre}, por lo que describes puede ser punto blanco. Tenemos el tratamiento; sube un poco la temperatura y aíslalo si puedes.',
    'Hola {nombre}, tráenos el filtro o una foto del motor y te decimos si es el impulsor. Casi siempre tiene arreglo.',
  ],
};

/** Respuestas del cliente para cerrar el hilo. */
export const CIERRES_CLIENTE = ['Perfecto, muchas gracias', 'Listo, paso en la tarde', 'Dale, quedo atento', 'Gracias por la ayuda', 'Super, mañana voy', 'Ok, ya lo hice. Gracias', 'Mil gracias'];

/** Respuestas del cliente a mensajes automáticos (texto libre tras el botón). */
export const DUDAS_SEGUIMIENTO = [
  '¿Es normal que el agua se vea un poco blanca?', '¿Cuánta comida le doy al día?', '¿Tengo que apagar el filtro en la noche?',
  '¿Cada cuánto cambio el agua?', 'Uno de los peces se esconde mucho, ¿es normal?', '¿Puedo agregar más peces ya?',
];
export const RESPUESTAS_DUDA = [
  'Hola {nombre}, es normal las primeras semanas mientras madura el filtro. No laves la esponja todavía.',
  'Hola {nombre}, lo que se coman en dos minutos, una vez al día está bien al principio.',
  'Hola {nombre}, el filtro va siempre prendido; la luz sí la puedes apagar en la noche.',
  'Hola {nombre}, un 20 % cada semana con agua tratada. Si quieres te recordamos por aquí.',
  'Hola {nombre}, es normal mientras se adapta. Si deja de comer, nos cuentas.',
  'Hola {nombre}, mejor espera dos semanas más antes de agregar peces nuevos.',
];
export const AGRADECIMIENTOS_EQUIPO = ['¡Qué bueno, {nombre}! Cualquier cosa nos escribes por aquí.', 'Gracias a ti, {nombre}. Aquí estamos para lo que necesites.', 'Con gusto, {nombre}. Que lo disfrutes.'];

/** Notas internas sobre clientes. `@` marca una mención. */
export const NOTAS = [
  'Prefiere que lo llamen después de las 5:00 p. m.', 'Tiene un acuario plantado; le interesa montar CO2 más adelante.', 'Pidió que le avisemos cuando lleguen discos.',
  'Paga siempre por transferencia; pide la factura a nombre de la empresa.', 'El portero no deja subir sin avisar: llamar antes de la visita.', 'Su hijo es el que cuida la pecera; escribirle a él.',
  'Compró el kit para regalo; el acuario está en casa de la mamá.', 'Se quejó del tiempo de espera en caja el sábado; ofrecerle disculpas.', 'Tiene perro grande en casa; avisar al técnico.',
  'Quiere cotización de un acuario de 300 L para la sala.', 'Revisar si su barrio queda dentro de la zona del técnico.', 'Pregunta seguido por alimento vivo: ofrecerle el encargo semanal.',
];

/** Puntos de la nota de relevo. */
export const PUNTOS_RELEVO = [
  ['Quedó pendiente responderle a un cliente por el precio del canister.', 'esperando-cliente'],
  ['El técnico de la mañana llegó tarde a la visita de las 10:00; ya se le avisó al cliente.', 'abierto'],
  ['Hay dos encargos de artemia viva por confirmar con el proveedor.', 'abierto'],
  ['Un cliente reportó peces muertos tras el mantenimiento: revisar con coordinación.', 'urgente'],
  ['La sincronización de las 6:30 llegó con dos filas rechazadas.', 'abierto'],
  ['Se apartaron tres bettas halfmoon para recoger el lunes.', 'esperando-cliente'],
  ['Falta subir el reporte de la última visita del sábado.', 'urgente'],
  ['Cliente pidió cambiar la visita del miércoles; le enviamos el enlace.', 'esperando-cliente'],
];

/** Expediente del tablero anterior (solo consulta). */
export const LISTAS_HISTORICO = [
  { lista: 'Peceras y betteras', etapas: ['Bienvenida enviada', 'Día 3', 'Día 12', 'Día 24', 'Mes 2'], titulo: 'Pecera de {nombre}', resumen: 'Se le envió la guía de cuidados y el recordatorio del primer cambio de agua.' },
  { lista: 'Acuarios', etapas: ['Bienvenida enviada', 'Semana 1', 'Semana 3', 'Mes 1', 'Mes 3'], titulo: 'Acuario de {nombre}', resumen: 'Acompañamiento del acuario nuevo; se resolvió una duda sobre el agua turbia.' },
  { lista: 'Mantenimientos', etapas: ['Por agendar', 'Agendado', 'Realizado', 'Repetir'], titulo: 'Mantenimiento · {nombre}', resumen: 'Mantenimiento a domicilio; el técnico dejó recomendaciones de alimento.' },
  { lista: 'Cumpleaños', etapas: ['Por felicitar', 'Felicitado', 'Bono usado'], titulo: 'Cumpleaños de {nombre}', resumen: 'Se felicitó por WhatsApp con un descuento para su próxima compra.' },
];

export const ACTIVIDADES_VISITA = [
  'Cambio parcial de agua del 30 %', 'Limpieza de vidrios por dentro y por fuera', 'Sifonado del sustrato', 'Lavado del material filtrante con agua del acuario',
  'Poda de plantas', 'Medición de parámetros del agua', 'Revisión del calentador', 'Limpieza de la tapa y la lámpara', 'Reacomodo de la decoración',
];
export const ESTADOS_INICIALES = [
  'Agua clara; vidrios con algo de alga verde.', 'Agua ligeramente turbia y filtro con poco caudal.', 'Peces activos; sustrato con restos de comida.',
  'Plantas con hojas amarillas y algas en la decoración.', 'Buen estado general; solo mantenimiento de rutina.', 'Evaporación notoria; nivel del agua bajo.',
];
export const RECOMENDACIONES = [
  'Reducir la comida a una vez al día y no dejar restos.', 'Cambiar el carbón activado el próximo mes.', 'Mantener la luz encendida máximo 8 horas para controlar las algas.',
  'Agregar bacterias activadoras después de cada cambio de agua.', 'Revisar la temperatura en las noches frescas; el calentador está bien calibrado.', 'Fertilizar las plantas una vez por semana.',
];
export const MOTIVOS_SUGERIDO = [
  'El carbón está saturado.', 'Pocas bacterias benéficas tras el cambio de agua.', 'Plantas con falta de nutrientes.', 'El alimento actual deja mucho residuo.', 'Ayuda a mantener estables los parámetros.',
];

export const TITULOS_TAREA_GENERAL = [
  'Confirmar llegada de discos con el proveedor', 'Actualizar precios de alimento en la vitrina', 'Llamar al cliente por el canister apartado',
  'Revisar el stock de acondicionador grande', 'Preparar los kits de regalo de Navidad',
];
