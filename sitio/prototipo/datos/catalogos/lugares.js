// @ts-check
/**
 * Santa Marta: barrios reales de la ciudad agrupados en zonas de cobertura propuestas por el equipo.
 * Las direcciones se inventan al generar el mundo (calle, número y apartamento ficticios).
 * Dueño: PV-03.
 */

/** @type {{nombre:string, estado:'cubierta'|'revisar'|'fuera', barrios:string[], peso:number}[]} */
export const ZONAS = [
  { nombre: 'Centro y bahía', estado: 'cubierta', barrios: ['Centro', 'Pescaíto', 'Jardín', 'El Prado', 'Bavaria', 'Manzanares'], peso: 26 },
  { nombre: 'Rodadero y Gaira', estado: 'cubierta', barrios: ['El Rodadero', 'Rodadero Sur', 'Gaira', 'Bello Horizonte', 'Pozos Colorados'], peso: 24 },
  { nombre: 'Norte y Taganga', estado: 'cubierta', barrios: ['Taganga', 'Bastidas', 'Villa Concha', 'El Libertador'], peso: 14 },
  { nombre: 'Oriente', estado: 'cubierta', barrios: ['Mamatoco', 'Los Almendros', 'María Eugenia', 'Once de Noviembre', 'Galicia', 'Curinca'], peso: 26 },
  { nombre: 'Periferia', estado: 'revisar', barrios: ['Bonda', 'Pantano', 'Ciudad Equidad'], peso: 7 },
  { nombre: 'Rural', estado: 'fuera', barrios: ['Minca', 'Guachaca'], peso: 3 },
];

/** Barrios nuevos que no están en ninguna zona (direcciones por verificar). */
export const BARRIOS_SIN_ZONA = ['Sierra Laguna', 'Altos de Bahía Concha'];

/** Patrones de dirección; `{c}`, `{n}`, `{m}`, `{p}` se llenan con números ficticios. */
export const PATRONES_DIRECCION = [
  'Calle {c} # {n}-{m}', 'Carrera {c} # {n}-{m}', 'Calle {c} # {n}-{m}, apto {p}', 'Carrera {c} # {n}-{m}, casa {m}',
  'Manzana {c} casa {m}', 'Transversal {c} # {n}-{m}', 'Diagonal {c} # {n}-{m}', 'Calle {c} # {n}-{m}, torre 2 apto {p}',
];
