// @ts-check
/**
 * Catálogo sintético de una tienda de acuarios: 260 referencias en 14 categorías, precios en pesos
 * verosímiles (IVA incluido, redondeados a centenas), marcas inventadas y códigos propios.
 * Los nombres de «Alimento», «Acondicionador» y «Filtrante» coinciden con las claves de
 * `recompra.cicloPorCategoria` para que el núcleo encuentre su ciclo.
 * Dueño: PV-03.
 */

/**
 * Fila: [nombre, precio, duracionConsumoDias?, extra?]
 * @typedef {[string, number, (number|null)?, Record<string, any>?]} FilaProducto
 * @typedef {{clave:string, nombre:string, consumible:boolean, cicloDias:number|null, codigo:string, sugerible:boolean, filas:FilaProducto[]}} DefCategoria
 */

/** @type {DefCategoria[]} */
export const CATEGORIAS = [
  {
    clave: 'kits', nombre: 'Kits de acuario y peceras', consumible: false, cicloDias: null, codigo: 'KIT', sugerible: false,
    filas: [
      ['Kit bettera Cristal 3 L', 49900, null, { esKit: true, familiaKit: 'bettera', litros: 3 }],
      ['Kit bettera Zen con planta 4 L', 79900, null, { esKit: true, familiaKit: 'bettera', litros: 4 }],
      ['Kit bettera Panorámica 5 L', 69900, null, { esKit: true, familiaKit: 'bettera', litros: 5 }],
      ['Kit bettera doble con divisor 8 L', 89900, null, { esKit: true, familiaKit: 'bettera', litros: 8 }],
      ['Kit pecera redonda 10 L', 99900, null, { esKit: true, familiaKit: 'pecera', litros: 10 }],
      ['Kit pecera de escritorio 15 L con filtro', 159900, null, { esKit: true, familiaKit: 'pecera', litros: 15 }],
      ['Kit pecera infantil 20 L con luz', 219900, null, { esKit: true, familiaKit: 'pecera', litros: 20 }],
      ['Kit pecera curva 25 L', 289900, null, { esKit: true, familiaKit: 'pecera', litros: 25 }],
      ['Kit acuario Inicial 40 L', 389900, null, { esKit: true, familiaKit: 'acuario', litros: 40 }],
      ['Kit acuario Plantado 60 L', 589900, null, { esKit: true, familiaKit: 'acuario', litros: 60 }],
      ['Kit acuario Comunitario 100 L', 899900, null, { esKit: true, familiaKit: 'acuario', litros: 100 }],
      ['Kit acuario Familiar 150 L', 1290000, null, { esKit: true, familiaKit: 'acuario', litros: 150 }],
      ['Kit acuario Panorámico 200 L con mueble', 1890000, null, { esKit: true, familiaKit: 'acuario', litros: 200 }],
      ['Kit acuario Profesional 300 L con mueble', 2790000, null, { esKit: true, familiaKit: 'acuario', litros: 300 }],
    ],
  },
  {
    clave: 'peces', nombre: 'Peces tropicales', consumible: false, cicloDias: null, codigo: 'PEZ', sugerible: false,
    filas: [
      ['Neón tetra', 3500], ['Tetra cardenal', 4500], ['Guppy macho', 6000], ['Guppy hembra', 4500], ['Platy', 5000],
      ['Molly negro', 6500], ['Molly dálmata', 7000], ['Espada (xipho)', 6500], ['Pez cebra (danio)', 3500], ['Barbo tigre', 5500],
      ['Barbo cereza', 6000], ['Tetra limón', 4500], ['Tetra fantasma negro', 5500], ['Rásbora arlequín', 6500], ['Corydora paleatus', 9000],
      ['Corydora panda', 14000], ['Otocinclo', 12000], ['Pleco común', 15000], ['Ancistrus', 18000], ['Escalar común', 18000],
      ['Escalar altum', 45000], ['Gurami enano', 14000], ['Gurami perla', 16000], ['Gurami besador', 15000], ['Ramirezi', 22000],
      ['Cíclido convicto', 9000], ['Óscar', 28000], ['Disco', 85000], ['Kribensis', 18000], ['Botia payaso', 25000],
      ['Pez dorado', 6000], ['Cometa', 5000], ['Oranda', 18000], ['Telescopio', 15000], ['Ranchu', 32000],
      ['Camarón cherry', 4000], ['Camarón amano', 7500], ['Caracol neritina', 6000], ['Caracol misterio', 5000], ['Tetra nariz roja', 6000],
    ],
  },
  {
    clave: 'bettas', nombre: 'Bettas y peces de pecera', consumible: false, cicloDias: null, codigo: 'BET', sugerible: false,
    filas: [
      ['Betta macho velo', 15000], ['Betta macho halfmoon', 28000], ['Betta macho plakat', 22000], ['Betta macho crowntail', 25000],
      ['Betta hembra', 12000], ['Betta dragón', 38000], ['Betta koi', 35000], ['Betta gigante', 45000],
      ['Betta doble cola', 30000], ['Betta hembra halfmoon', 18000], ['Pareja de guppys para pecera', 10000], ['Molly balón', 8000],
      ['Platy mickey', 6000], ['Tetra fluorescente', 9000],
    ],
  },
  {
    clave: 'plantas', nombre: 'Plantas acuáticas', consumible: false, cicloDias: null, codigo: 'PLA', sugerible: true,
    filas: [
      ['Anubias nana', 18000], ['Helecho de Java', 16000], ['Elodea (manojo)', 6000], ['Cabomba (manojo)', 7000], ['Vallisneria', 7500],
      ['Espada amazónica', 15000], ['Criptocoryne wendtii', 14000], ['Musgo de Java (porción)', 12000], ['Bola marimo', 12000], ['Lenteja de agua (porción)', 5000],
      ['Ludwigia roja', 8000], ['Rotala', 8500], ['Hygrophila', 7500], ['Bacopa', 7500], ['Sagitaria', 8000],
      ['Ninfa roja (bulbo)', 15000], ['Bucephalandra', 24000], ['Hemianthus (porción)', 18000], ['Eleocharis (porción)', 14000], ['Limnophila', 7500],
      ['Pogostemon', 15000], ['Alternanthera roja', 9000], ['Egeria densa', 6000], ['Salvinia flotante (porción)', 6000], ['Bambú de agua', 9000],
      ['Anubias barteri', 22000],
    ],
  },
  {
    clave: 'alimento', nombre: 'Alimento', consumible: true, cicloDias: 35, codigo: 'ALI', sugerible: true,
    filas: [
      ['NutriPez escamas tropicales 20 g', 12900, 30], ['NutriPez escamas tropicales 50 g', 24900, 60], ['NutriPez escamas tropicales 100 g', 39900, 110],
      ['NutriPez gránulos tropicales 30 g', 14900, 35], ['NutriPez gránulos tropicales 100 g', 32900, 100],
      ['BettaPro pellets 10 g', 9900, 45], ['BettaPro pellets 25 g', 17900, 100], ['BettaPro larvas liofilizadas 5 g', 11900, 40],
      ['Marea escamas goldfish 20 g', 11900, 30], ['Marea escamas goldfish 50 g', 22900, 60],
      ['FondoMix pastillas de fondo 50 g', 16900, 50], ['FondoMix wafers de alga 40 g', 18900, 45],
      ['AquaVital cíclidos 100 g', 28900, 40], ['AquaVital cíclidos 250 g', 54900, 90], ['AquaVital discos gránulos 80 g', 34900, 40],
      ['Artemia deshidratada 15 g', 15900, 40], ['Tubifex liofilizado 10 g', 14900, 40], ['Spirulina escamas 30 g', 18900, 45],
      ['Color Plus escamas 30 g', 16900, 40], ['Alimento para crías en polvo 20 g', 12900, 45], ['Bloque de vacaciones 7 días', 9900, 7],
      ['Alimento para camarones 30 g', 15900, 60], ['Marea koi y estanque 500 g', 45900, 60], ['Gusano de sangre congelado 100 g', 13900, 20],
      ['Artemia congelada 100 g', 13900, 20], ['Mysis congelado 100 g', 15900, 20], ['Paquete mensual escamas y pastillas', 24900, 30],
      ['NutriPez gránulos hundibles 250 g', 49900, 150], ['Marea escamas tropicales 200 g', 59900, 180], ['BettaPro escamas finas 15 g', 10900, 50],
      ['Artemia viva (porción)', 8000, 7, { vivo: true }], ['Daphnia viva (porción)', 7000, 7, { vivo: true }],
      ['Lombriz californiana (porción)', 9000, 10, { vivo: true }], ['Larva de mosquito viva (porción)', 8000, 7, { vivo: true }],
    ],
  },
  {
    clave: 'acondicionador', nombre: 'Acondicionador', consumible: true, cicloDias: 45, codigo: 'ACO', sugerible: true,
    filas: [
      ['AquaVital acondicionador de agua 120 ml', 14900, 45], ['AquaVital acondicionador de agua 250 ml', 24900, 90], ['AquaVital acondicionador de agua 500 ml', 39900, 180],
      ['BioArranque bacterias activadoras 100 ml', 22900, 45], ['BioArranque bacterias activadoras 250 ml', 39900, 90], ['Clarificador de agua 100 ml', 17900, 45],
      ['Antialgas 100 ml', 18900, 45], ['Sal para acuario 500 g', 9900, 60], ['Reductor de pH 250 ml', 16900, 60],
      ['Elevador de pH 250 ml', 16900, 60], ['Fertilizante líquido para plantas 250 ml', 24900, 60], ['Removedor de cloro 60 ml', 9900, 30],
      ['BettaPro acondicionador 60 ml', 11900, 60], ['Vitaminas para peces 30 ml', 14900, 45],
    ],
  },
  {
    clave: 'filtrante', nombre: 'Filtrante', consumible: true, cicloDias: 60, codigo: 'FIL', sugerible: true,
    filas: [
      ['Carbón activado 250 g', 14900, 60], ['Carbón activado 500 g', 24900, 120], ['Perlón (fibra filtrante) 100 g', 8900, 45],
      ['Esponja de repuesto filtro cascada', 6900, 60], ['Cartucho para filtro interno pequeño', 12900, 45], ['Cartucho para filtro interno grande', 18900, 45],
      ['Anillos cerámicos 500 g', 29900, 365], ['Bio bolas (100 unidades)', 22900, 365], ['Zeolita 500 g', 16900, 60],
      ['Turba granulada 250 g', 18900, 60], ['Esponja para filtro canister', 24900, 90], ['Medio biológico mixto 1 L', 39900, 365],
    ],
  },
  {
    clave: 'medicamentos', nombre: 'Medicamentos y pruebas', consumible: true, cicloDias: null, codigo: 'MED', sugerible: true,
    filas: [
      ['Azul de metileno 30 ml', 9900], ['Tratamiento para punto blanco 30 ml', 18900], ['Antihongos 30 ml', 18900], ['Antibacterial 30 ml', 19900],
      ['Desparasitante (10 tabletas)', 22900], ['Verde malaquita 30 ml', 14900], ['Sal terapéutica 250 g', 9900], ['Tratamiento para aletas 30 ml', 17900],
      ['Tiras de pH (25 unidades)', 24900], ['Prueba de amonio en gotas', 34900], ['Prueba de nitritos en gotas', 32900], ['Prueba de nitratos en gotas', 34900],
      ['Tiras 5 en 1 (25 unidades)', 49900], ['Kit completo de pruebas en gotas', 159900], ['Antiestrés 120 ml', 15900], ['Anticaracoles 30 ml', 17900],
      ['Tratamiento para terciopelo 30 ml', 21900], ['Probiótico para acuario 100 ml', 24900],
    ],
  },
  {
    clave: 'filtros', nombre: 'Filtros y bombas', consumible: false, cicloDias: null, codigo: 'EQU', sugerible: true,
    filas: [
      ['Filtro cascada 20 L', 49900], ['Filtro cascada 40 L', 69900], ['Filtro cascada 80 L', 99900], ['Filtro cascada 150 L', 139900],
      ['Filtro interno 300 L/h', 45900], ['Filtro interno 600 L/h', 69900], ['Filtro de esponja doble', 29900], ['Filtro canister 600 L/h', 389900],
      ['Filtro canister 1.000 L/h', 549900], ['Bomba de aire 1 salida', 29900], ['Bomba de aire 2 salidas', 45900], ['Bomba de aire 4 salidas', 79900],
      ['Bomba sumergible 1.000 L/h', 89900], ['Bomba de circulación 2.000 L/h', 119900], ['Manguera de aire 3 m', 4900], ['Piedra difusora', 4900],
      ['Válvula antirretorno', 3900], ['Llave de paso para aire', 5900], ['Skimmer de superficie', 79900], ['Esterilizador UV 9 W', 229900],
      ['Impulsor de repuesto filtro cascada', 19900], ['Juego de mangueras para canister', 49900],
    ],
  },
  {
    clave: 'iluminacion', nombre: 'Iluminación', consumible: false, cicloDias: null, codigo: 'ILU', sugerible: true,
    filas: [
      ['Lámpara LED 30 cm', 69900], ['Lámpara LED 45 cm', 89900], ['Lámpara LED 60 cm', 119900], ['Lámpara LED 90 cm', 179900],
      ['Lámpara LED 120 cm', 249900], ['LED para plantado 60 cm', 229900], ['LED para plantado 90 cm', 329900], ['LED sumergible de colores', 39900],
      ['Temporizador digital', 34900], ['Lámpara de pinza para pecera', 49900], ['Tubo T8 60 cm', 39900], ['Luz lunar LED', 29900],
      ['Controlador de luz programable', 119900], ['Soporte extensible para lámpara', 24900],
    ],
  },
  {
    clave: 'calefaccion', nombre: 'Calefacción y control', consumible: false, cicloDias: null, codigo: 'CAL', sugerible: true,
    filas: [
      ['Calentador 25 W', 45900], ['Calentador 50 W', 52900], ['Calentador 100 W', 62900], ['Calentador 200 W', 79900], ['Calentador 300 W', 99900],
      ['Calentador para bettera 10 W', 39900], ['Termómetro adhesivo', 6900], ['Termómetro digital', 24900], ['Ventilador enfriador', 69900], ['Controlador de temperatura', 89900],
    ],
  },
  {
    clave: 'decoracion', nombre: 'Decoración y sustratos', consumible: false, cicloDias: null, codigo: 'DEC', sugerible: false,
    filas: [
      ['Grava natural 2 kg', 12900], ['Grava natural 5 kg', 24900], ['Arena de río 5 kg', 22900], ['Sustrato nutritivo para plantado 3 L', 69900],
      ['Grava de colores 1 kg', 9900], ['Piedra volcánica 2 kg', 24900], ['Tronco mopani pequeño', 34900], ['Tronco mopani mediano', 59900],
      ['Raíz decorativa', 39900], ['Roca dragón (kg)', 18900], ['Fondo impreso 60 cm', 19900], ['Adorno barco hundido', 29900],
      ['Adorno castillo', 24900], ['Cueva de cerámica', 19900], ['Planta artificial mediana', 12900], ['Cueva de coco', 12900],
      ['Pizarra (kg)', 14900], ['Hojas de almendro (5 unidades)', 9900],
    ],
  },
  {
    clave: 'accesorios', nombre: 'Accesorios y limpieza', consumible: false, cicloDias: null, codigo: 'ACC', sugerible: true,
    filas: [
      ['Red pequeña', 7900], ['Red grande', 12900], ['Sifón limpiador', 29900], ['Limpiavidrios magnético', 34900],
      ['Raspador con mango', 19900], ['Balde 10 L', 15900], ['Pinzas para plantas 27 cm', 24900], ['Tijeras para plantas', 29900],
      ['Comedero automático', 79900], ['Bolsas de transporte (paquete)', 4900], ['Tapa para pecera 15 L', 29900], ['Mueble para acuario 100 L', 389900],
      ['Paridera', 24900], ['Separador de acuario', 19900], ['Guantes largos', 22900], ['Cepillo para mangueras', 14900],
    ],
  },
  {
    clave: 'servicios', nombre: 'Servicios', consumible: false, cicloDias: null, codigo: 'SER', sugerible: false,
    filas: [
      ['Mantenimiento de acuario hasta 60 L', 70000, null, { servicio: 'mantenimiento', hastaLitros: 60 }],
      ['Mantenimiento de acuario de 61 a 150 L', 110000, null, { servicio: 'mantenimiento', hastaLitros: 150 }],
      ['Mantenimiento de acuario de 151 a 300 L', 160000, null, { servicio: 'mantenimiento', hastaLitros: 300 }],
      ['Mantenimiento de acuario de más de 300 L', 240000, null, { servicio: 'mantenimiento', hastaLitros: null }],
      ['Instalación de acuario hasta 150 L', 150000, null, { servicio: 'instalacion', hastaLitros: 150 }],
      ['Instalación de acuario de más de 150 L', 220000, null, { servicio: 'instalacion', hastaLitros: null }],
      ['Asesoría a domicilio', 50000, null, { servicio: 'asesoria', hastaLitros: null }],
      ['Domicilio', 8000, null, { servicio: 'domicilio', hastaLitros: null }],
    ],
  },
];

/** Catálogo de servicios a domicilio (tarifas de demostración por tamaño). */
export const TIPOS_SERVICIO = [
  { clave: 'mantenimiento', nombre: 'Mantenimiento de acuario', tipo: 'mantenimiento', duracionMin: 120, incluidoPorKit: true, tarifas: [{ hastaLitros: 60, precio: 70000 }, { hastaLitros: 150, precio: 110000 }, { hastaLitros: 300, precio: 160000 }, { hastaLitros: null, precio: null }] },
  { clave: 'instalacion', nombre: 'Instalación de acuario', tipo: 'instalacion', duracionMin: 180, incluidoPorKit: false, tarifas: [{ hastaLitros: 150, precio: 150000 }, { hastaLitros: null, precio: 220000 }] },
  { clave: 'asesoria', nombre: 'Asesoría a domicilio', tipo: 'asesoria', duracionMin: 60, incluidoPorKit: false, tarifas: [{ hastaLitros: null, precio: 50000 }] },
];
