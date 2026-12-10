// @ts-check
/**
 * Tabla de rutas y secciones. ÚNICO ESCRITOR: coordinador (PV-00).
 *
 * Cada ruta apunta, mientras su módulo no esté integrado, a la vista «En construcción» (`app/en-construccion.js`).
 * `destino` es el archivo que debe crear el paquete `dueno` (exporta por defecto la vista).
 * Al integrar, el coordinador sustituye `cargar: provisional` por `cargar: () => import('../<destino>')`.
 * Este archivo no importa nada del navegador: Node lo carga en las pruebas de contrato.
 */

/** @typedef {import('../contratos/vistas.js').DefRuta} DefRuta */
/** @typedef {import('../contratos/vistas.js').DefSeccion} DefSeccion */

const provisional = () => import('./en-construccion.js');

/** @type {DefSeccion[]} */
export const SECCIONES = [
  { id: 'hoy', titulo: 'Hoy', ruta: '/hoy', icono: 'sun', grupo: 'principal', permiso: 'hoy.ver', movil: true },
  { id: 'conversaciones', titulo: 'Conversaciones', ruta: '/conversaciones', icono: 'messages-square', grupo: 'principal', permiso: 'conversaciones.ver', movil: true },
  { id: 'clientes', titulo: 'Clientes', ruta: '/clientes', icono: 'users', grupo: 'principal', permiso: 'clientes.ver', movil: true },
  { id: 'servicios', titulo: 'Servicios', ruta: '/servicios/agenda', icono: 'calendar-days', grupo: 'principal', permiso: 'servicios.ver', movil: true },
  { id: 'seguimientos', titulo: 'Seguimientos', ruta: '/seguimientos', icono: 'workflow', grupo: 'principal', permiso: 'seguimientos.ver' },
  { id: 'ofertas', titulo: 'Ofertas', ruta: '/ofertas', icono: 'megaphone', grupo: 'principal', permiso: 'ofertas.ver' },
  { id: 'resultados', titulo: 'Resultados', ruta: '/resultados', icono: 'chart-line', grupo: 'principal', permiso: 'resultados.postventa' },
  { id: 'conexiones', titulo: 'Conexiones', ruta: '/conexiones', icono: 'plug', grupo: 'inferior', permiso: 'conexiones.ver' },
  { id: 'ajustes', titulo: 'Ajustes', ruta: '/ajustes', icono: 'settings', grupo: 'inferior', permiso: 'ajustes.ver' },
];

/**
 * @param {string} patron @param {string} titulo
 * @param {Partial<DefRuta>} opciones
 * @returns {DefRuta}
 */
function r(patron, titulo, opciones) {
  return { patron, titulo, marco: 'interno', seccion: null, permiso: 'sesion', cargar: provisional, ...opciones };
}

const CLI = { id: 'CLI-0001' };

/** @type {DefRuta[]} */
export const RUTAS = [
  // Entrada
  r('/', 'Inicio', { redirigir: '/hoy', permiso: null }),
  r('/entrar', 'Entrar', { marco: 'acceso', permiso: null, destino: 'app/acceso.js', dueno: 'PV-05', cargar: () => import('./acceso.js') }),

  // Hoy
  r('/hoy', 'Hoy', { seccion: 'hoy', permiso: 'hoy.ver', destino: 'modulos/hoy/hoy.js', dueno: 'PV-19', cargar: () => import('../modulos/hoy/hoy.js') }),

  // Conversaciones
  r('/conversaciones', 'Conversaciones', { seccion: 'conversaciones', permiso: 'conversaciones.ver', destino: 'modulos/conversaciones/bandeja.js', dueno: 'PV-11', cargar: () => import('../modulos/conversaciones/bandeja.js') }),
  r('/conversaciones/:id', 'Conversación', { seccion: 'conversaciones', permiso: 'conversaciones.ver', destino: 'modulos/conversaciones/bandeja.js', dueno: 'PV-11', ejemplo: { id: 'CNV-0001' }, cargar: () => import('../modulos/conversaciones/bandeja.js') }),

  // Clientes
  r('/clientes', 'Clientes', { seccion: 'clientes', permiso: 'clientes.ver', destino: 'modulos/clientes/lista.js', dueno: 'PV-10', cargar: () => import('../modulos/clientes/lista.js') }),
  r('/clientes/revisar', 'Revisión de datos', { seccion: 'clientes', permiso: 'revision.ver', destino: 'modulos/clientes/revision.js', dueno: 'PV-10', cargar: () => import('../modulos/clientes/revision.js') }),
  r('/clientes/historico', 'Expediente anterior', { seccion: 'clientes', permiso: 'clientes.ver', destino: 'modulos/clientes/historico.js', dueno: 'PV-10', cargar: () => import('../modulos/clientes/historico.js') }),
  r('/clientes/:id', 'Cliente', { seccion: 'clientes', permiso: 'clientes.ver', destino: 'modulos/clientes/ficha.js', dueno: 'PV-10', pestana: 'resumen', ejemplo: CLI, cargar: () => import('../modulos/clientes/ficha.js') }),
  r('/clientes/:id/acuarios', 'Acuarios del cliente', { seccion: 'clientes', permiso: 'clientes.ver', destino: 'modulos/clientes/ficha.js', dueno: 'PV-10', pestana: 'acuarios', ejemplo: CLI, cargar: () => import('../modulos/clientes/ficha.js') }),
  r('/clientes/:id/historial', 'Historial del cliente', { seccion: 'clientes', permiso: 'clientes.ver', destino: 'modulos/clientes/ficha.js', dueno: 'PV-10', pestana: 'historial', ejemplo: CLI, cargar: () => import('../modulos/clientes/ficha.js') }),
  r('/clientes/:id/compras', 'Compras del cliente', { seccion: 'clientes', permiso: 'clientes.ver', destino: 'modulos/clientes/ficha.js', dueno: 'PV-10', pestana: 'compras', ejemplo: CLI, cargar: () => import('../modulos/clientes/ficha.js') }),
  r('/clientes/:id/mensajes', 'Mensajes del cliente', { seccion: 'clientes', permiso: 'clientes.ver', destino: 'modulos/clientes/ficha.js', dueno: 'PV-10', pestana: 'mensajes', ejemplo: CLI, cargar: () => import('../modulos/clientes/ficha.js') }),
  r('/clientes/:id/datos', 'Datos y autorizaciones', { seccion: 'clientes', permiso: 'clientes.ver', destino: 'modulos/clientes/ficha.js', dueno: 'PV-10', pestana: 'datos', ejemplo: CLI, cargar: () => import('../modulos/clientes/ficha.js') }),

  // Servicios
  r('/servicios', 'Servicios', { redirigir: '/servicios/agenda', seccion: 'servicios', permiso: 'servicios.ver' }),
  r('/servicios/agenda', 'Agenda', { seccion: 'servicios', permiso: 'servicios.ver', destino: 'modulos/servicios/agenda.js', dueno: 'PV-14', cargar: () => import('../modulos/servicios/agenda.js') }),
  r('/servicios/solicitudes', 'Solicitudes', { seccion: 'servicios', permiso: 'servicios.ver', destino: 'modulos/servicios/solicitudes.js', dueno: 'PV-14', cargar: () => import('../modulos/servicios/solicitudes.js') }),
  r('/servicios/espera', 'Lista de espera', { seccion: 'servicios', permiso: 'servicios.ver', destino: 'modulos/servicios/espera.js', dueno: 'PV-14', cargar: () => import('../modulos/servicios/espera.js') }),
  r('/servicios/planes', 'Planes de mantenimiento', { seccion: 'servicios', permiso: 'servicios.ver', destino: 'modulos/servicios/planes.js', dueno: 'PV-14', cargar: () => import('../modulos/servicios/planes.js') }),
  r('/servicios/encargos', 'Encargos de alimento vivo', { seccion: 'servicios', permiso: 'servicios.ver', destino: 'modulos/servicios/encargos.js', dueno: 'PV-14', cargar: () => import('../modulos/servicios/encargos.js') }),
  r('/servicios/reportes', 'Reportes de visita', { seccion: 'servicios', permiso: 'servicios.ver', destino: 'modulos/servicios/reportes.js', dueno: 'PV-14', cargar: () => import('../modulos/servicios/reportes.js') }),
  r('/servicios/reportes/:id', 'Reporte de visita', { seccion: 'servicios', permiso: 'servicios.ver', destino: 'modulos/servicios/reportes.js', dueno: 'PV-14', cargar: () => import('../modulos/servicios/reportes.js'), ejemplo: { id: 'REP-0001' } }),
  r('/servicios/disponibilidad', 'Disponibilidad del equipo', { seccion: 'servicios', permiso: 'servicios.ver', destino: 'modulos/servicios/disponibilidad.js', dueno: 'PV-14', cargar: () => import('../modulos/servicios/disponibilidad.js') }),

  // Seguimientos
  r('/seguimientos', 'Seguimientos', { seccion: 'seguimientos', permiso: 'seguimientos.ver', destino: 'modulos/seguimientos/lista.js', dueno: 'PV-12', cargar: () => import('../modulos/seguimientos/lista.js') }),
  r('/seguimientos/:id', 'Seguimiento', { seccion: 'seguimientos', permiso: 'seguimientos.ver', destino: 'modulos/seguimientos/detalle.js', dueno: 'PV-12', ejemplo: { id: 'SEG-0001' }, cargar: () => import('../modulos/seguimientos/detalle.js') }),
  r('/seguimientos/:id/editar', 'Editar seguimiento', { seccion: 'seguimientos', permiso: 'seguimientos.editar', destino: 'modulos/seguimientos/editor.js', dueno: 'PV-12', ejemplo: { id: 'SEG-0001' }, cargar: () => import('../modulos/seguimientos/editor.js') }),
  r('/seguimientos/:id/actividad', 'Actividad del seguimiento', { seccion: 'seguimientos', permiso: 'seguimientos.ver', destino: 'modulos/seguimientos/actividad.js', dueno: 'PV-12', ejemplo: { id: 'SEG-0001' }, cargar: () => import('../modulos/seguimientos/actividad.js') }),

  // Ofertas
  r('/ofertas', 'Ofertas', { seccion: 'ofertas', permiso: 'ofertas.ver', destino: 'modulos/ofertas/lista.js', dueno: 'PV-13', cargar: () => import('../modulos/ofertas/lista.js') }),
  r('/ofertas/nueva', 'Nueva oferta', { seccion: 'ofertas', permiso: 'ofertas.crear', destino: 'modulos/ofertas/nueva.js', dueno: 'PV-13', cargar: () => import('../modulos/ofertas/nueva.js') }),
  r('/ofertas/bonos', 'Bonos', { seccion: 'ofertas', permiso: 'bonos.ver', destino: 'modulos/ofertas/bonos.js', dueno: 'PV-13', cargar: () => import('../modulos/ofertas/bonos.js') }),
  r('/ofertas/canje', 'Canjear bono', { seccion: 'ofertas', permiso: 'bonos.canjear', destino: 'modulos/ofertas/canje.js', dueno: 'PV-13', cargar: () => import('../modulos/ofertas/canje.js') }),
  r('/ofertas/oportunidades', 'Oportunidades de recompra', { seccion: 'ofertas', permiso: 'oportunidades.gestionar', destino: 'modulos/ofertas/oportunidades.js', dueno: 'PV-13', cargar: () => import('../modulos/ofertas/oportunidades.js') }),
  r('/ofertas/:id', 'Oferta', { seccion: 'ofertas', permiso: 'ofertas.ver', destino: 'modulos/ofertas/detalle.js', dueno: 'PV-13', ejemplo: { id: 'OFE-0001' }, cargar: () => import('../modulos/ofertas/detalle.js') }),

  // Resultados
  r('/resultados', 'Resumen del negocio', { seccion: 'resultados', permiso: 'resultados.resumen', destino: 'modulos/resultados/resumen.js', dueno: 'PV-18', cargar: () => import('../modulos/resultados/resumen.js') }),
  r('/resultados/clientes', 'Resultados de clientes', { seccion: 'resultados', permiso: 'resultados.clientes', destino: 'modulos/resultados/clientes.js', dueno: 'PV-18', cargar: () => import('../modulos/resultados/clientes.js') }),
  r('/resultados/seguimientos', 'Resultados de seguimientos', { seccion: 'resultados', permiso: 'resultados.postventa', destino: 'modulos/resultados/seguimientos.js', dueno: 'PV-18', cargar: () => import('../modulos/resultados/seguimientos.js') }),
  r('/resultados/mensajes', 'Resultados de mensajes', { seccion: 'resultados', permiso: 'resultados.postventa', destino: 'modulos/resultados/mensajes.js', dueno: 'PV-18', cargar: () => import('../modulos/resultados/mensajes.js') }),
  r('/resultados/ofertas', 'Resultados de ofertas y bonos', { seccion: 'resultados', permiso: 'resultados.postventa', destino: 'modulos/resultados/ofertas.js', dueno: 'PV-18', cargar: () => import('../modulos/resultados/ofertas.js') }),
  r('/resultados/equipo', 'Carga del equipo', { seccion: 'resultados', permiso: 'resultados.resumen', destino: 'modulos/resultados/equipo.js', dueno: 'PV-18', cargar: () => import('../modulos/resultados/equipo.js') }),
  r('/resultados/servicios', 'Resultados de servicios', { seccion: 'resultados', permiso: 'resultados.servicios', destino: 'modulos/resultados/servicios.js', dueno: 'PV-18', cargar: () => import('../modulos/resultados/servicios.js') }),

  // Conexiones
  r('/conexiones', 'Conexiones', { seccion: 'conexiones', permiso: 'conexiones.ver', destino: 'modulos/conexiones/lista.js', dueno: 'PV-17', cargar: () => import('../modulos/conexiones/lista.js') }),
  r('/conexiones/:id', 'Conexión', { seccion: 'conexiones', permiso: 'conexiones.ver', destino: 'modulos/conexiones/detalle.js', dueno: 'PV-17', ejemplo: { id: 'atia' }, cargar: () => import('../modulos/conexiones/detalle.js') }),

  // Ajustes
  r('/ajustes', 'Ajustes', { redirigir: '/ajustes/tienda', seccion: 'ajustes', permiso: 'ajustes.ver' }),
  r('/ajustes/tienda', 'Tienda', { seccion: 'ajustes', permiso: 'ajustes.editar', destino: 'modulos/ajustes/tienda.js', dueno: 'PV-20', cargar: () => import('../modulos/ajustes/tienda.js') }),
  r('/ajustes/equipo', 'Equipo y roles', { seccion: 'ajustes', permiso: 'usuarios.gestionar', destino: 'modulos/ajustes/equipo.js', dueno: 'PV-20', cargar: () => import('../modulos/ajustes/equipo.js') }),
  r('/ajustes/permisos', 'Permisos por rol', { seccion: 'ajustes', permiso: 'usuarios.gestionar', destino: 'modulos/ajustes/permisos.js', dueno: 'PV-20', cargar: () => import('../modulos/ajustes/permisos.js') }),
  r('/ajustes/plantillas', 'Plantillas de WhatsApp', { seccion: 'ajustes', permiso: 'plantillas.ver', destino: 'modulos/conversaciones/plantillas.js', dueno: 'PV-11', cargar: () => import('../modulos/conversaciones/plantillas.js') }),
  r('/ajustes/reglas', 'Reglas de mensajes', { seccion: 'ajustes', permiso: 'ajustes.editar', destino: 'modulos/ajustes/reglas.js', dueno: 'PV-20', cargar: () => import('../modulos/ajustes/reglas.js') }),
  r('/ajustes/horarios', 'Servicios y agenda', { seccion: 'ajustes', permiso: 'ajustes.horarios', destino: 'modulos/ajustes/horarios.js', dueno: 'PV-20', cargar: () => import('../modulos/ajustes/horarios.js') }),
  r('/ajustes/cobertura', 'Cobertura', { seccion: 'ajustes', permiso: 'ajustes.horarios', destino: 'modulos/ajustes/cobertura.js', dueno: 'PV-20', cargar: () => import('../modulos/ajustes/cobertura.js') }),
  r('/ajustes/catalogo', 'Catálogo', { seccion: 'ajustes', permiso: 'ajustes.editar', destino: 'modulos/ajustes/catalogo.js', dueno: 'PV-20', cargar: () => import('../modulos/ajustes/catalogo.js') }),
  r('/ajustes/actividad', 'Registro de actividad', { seccion: 'ajustes', permiso: 'auditoria.ver', destino: 'modulos/ajustes/actividad.js', dueno: 'PV-20', cargar: () => import('../modulos/ajustes/actividad.js') }),

  // Técnico (marco móvil propio)
  r('/tecnico', 'Mi día', { marco: 'tecnico', permiso: 'tecnico.usar', destino: 'modulos/tecnico/dia.js', dueno: 'PV-15', cargar: () => import('../modulos/tecnico/dia.js') }),
  r('/tecnico/visita/:id', 'Visita', { marco: 'tecnico', permiso: 'tecnico.usar', destino: 'modulos/tecnico/visita.js', dueno: 'PV-15', cargar: () => import('../modulos/tecnico/visita.js'), ejemplo: { id: 'CIT-0001' } }),
  r('/tecnico/visita/:id/reporte', 'Reporte de la visita', { marco: 'tecnico', permiso: 'tecnico.usar', destino: 'modulos/tecnico/reporte.js', dueno: 'PV-15', cargar: () => import('../modulos/tecnico/reporte.js'), ejemplo: { id: 'CIT-0001' } }),
  r('/tecnico/calendario', 'Mi calendario', { marco: 'tecnico', permiso: 'tecnico.usar', destino: 'modulos/tecnico/calendario.js', dueno: 'PV-15', cargar: () => import('../modulos/tecnico/calendario.js') }),

  // Páginas del cliente (sin sesión; el token identifica)
  r('/p/reserva/:token', 'Reserva tu visita', { marco: 'publico', permiso: null, destino: 'modulos/publico/reserva.js', dueno: 'PV-16', ejemplo: { token: 'k7m2q9xw4t8p' }, cargar: () => import('../modulos/publico/reserva.js') }),
  r('/p/reserva/:token/listo', 'Visita reservada', { marco: 'publico', permiso: null, destino: 'modulos/publico/reserva-lista.js', dueno: 'PV-16', ejemplo: { token: 'k7m2q9xw4t8p' }, cargar: () => import('../modulos/publico/reserva-lista.js') }),
  r('/p/reporte/:token', 'Reporte de tu visita', { marco: 'publico', permiso: null, destino: 'modulos/publico/reporte.js', dueno: 'PV-16', ejemplo: { token: 'r3n8v2hd6k4m' }, cargar: () => import('../modulos/publico/reporte.js') }),
  r('/p/preferencias/:token', 'Tus preferencias de contacto', { marco: 'publico', permiso: null, destino: 'modulos/publico/preferencias.js', dueno: 'PV-16', ejemplo: { token: 'p5w9c2jt7h3q' }, cargar: () => import('../modulos/publico/preferencias.js') }),
  r('/p/bono/:token', 'Tu bono', { marco: 'publico', permiso: null, destino: 'modulos/publico/bono.js', dueno: 'PV-16', ejemplo: { token: 'b4n7q2xk9m3d' }, cargar: () => import('../modulos/publico/bono.js') }),

  // Catálogo del kit de interfaz (fuera del menú)
  r('/demo/componentes', 'Componentes', { permiso: 'demo.usar', destino: 'ui/demo/catalogo.js', dueno: 'PV-04', cargar: () => import('../ui/demo/catalogo.js') }),
];

/** Vista para caminos sin ruta (PV-05). */
/** @type {DefRuta} */
export const NO_ENCONTRADA = {
  patron: '/*', titulo: 'Página no encontrada', marco: 'interno', seccion: null, permiso: null,
  destino: 'app/no-encontrada.js', dueno: 'PV-05', cargar: () => import('./no-encontrada.js'),
};

/**
 * Rutas navegables con un ejemplo concreto (para la prueba de humo y las capturas).
 * @returns {{patron: string, ejemplo: string, marco: string}[]}
 */
export function rutasDeEjemplo() {
  return RUTAS.filter((ruta) => !ruta.redirigir).map((ruta) => ({
    patron: ruta.patron,
    marco: ruta.marco,
    ejemplo: ruta.patron.replace(/:(\w+)/g, (_, k) => ruta.ejemplo?.[k] ?? k),
  }));
}
