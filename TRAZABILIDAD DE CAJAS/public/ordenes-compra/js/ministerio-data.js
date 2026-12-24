// ministerio-data.js - Catálogo oficial Ministerio de Salud PBA (Licitación 614-0685-LPU26)

export const MINISTERIO_DEFAULTS = {
    proceso: '614-0685-LPU26',
    nombreDocumento: 'Orden de compra generada por Proceso Nº 614-0685-LPU26',
    expediente: 'EX-2026-23251332- -GDEBA-DPINYPOPCGP',
    razonSocial: 'VILLALBA HNOS IMPLANTES SA',
    cuit: '30-70875873-2',
    suc: 'FCA',
    unidadesEjecutoras: [
        '103-DIRECCION DE HOSPITALES-DIRECCION DEL HOSPITAL',
        '99-MINISTERIO DE SALUD - SEDE CENTRAL - -SUBSECRETARIA DE ATENCION DE LA SALUD DE LAS PERSONAS'
    ]
};

export const REGIONES_SANITARIAS = [
    {
        region: 'I',
        zona: 'ZONA 1',
        partidos: ['Adolfo Alsina', 'Adolfo Gonzales Chaves', 'Bahía Blanca', 'Coronel Dorrego', 'Coronel Pringles', 'Coronel Rosales', 'Coronel Suárez', 'Guaminí', 'Monte Hermoso', 'Patagones', 'Puán', 'Saavedra', 'Tornquist', 'Tres Arroyos', 'Villarino']
    },
    {
        region: 'II',
        zona: 'ZONA 2',
        partidos: ['Carlos Casares', 'Carlos Tejedor', 'Daireaux', 'General Villegas', 'Hipólito Yrigoyen', 'Nueve de Julio', 'Pehuajó', 'Pellegrini', 'Rivadavia', 'Salliqueló', 'Trenque Lauquen', 'Tres Lomas']
    },
    {
        region: 'III',
        zona: 'ZONA 1',
        partidos: ['Chacabuco', 'Florentino Ameghino', 'General Arenales', 'General Pinto', 'General Viamonte', 'Junín', 'Leandro N. Alem', 'Lincoln']
    },
    {
        region: 'IV',
        zona: 'ZONA 2',
        partidos: ['Arrecifes', 'Baradero', 'Capitán Sarmiento', 'Carmen de Areco', 'Colón', 'Pergamino', 'Ramallo', 'Rojas', 'Salto', 'San Andrés de Giles', 'San Antonio de Areco', 'San Nicolás', 'San Pedro']
    },
    {
        region: 'V',
        zona: 'ZONA 1',
        partidos: ['Campana', 'Escobar', 'Exaltación de la Cruz', 'General San Martín', 'José C. Paz', 'Malvinas Argentinas', 'Pilar', 'San Fernando', 'San Isidro', 'San Miguel', 'Tigre', 'Vicente López', 'Zárate']
    },
    {
        region: 'VI',
        zona: 'ZONA 1',
        partidos: ['Almirante Brown', 'Avellaneda', 'Berazategui', 'Esteban Echeverría', 'Ezeiza', 'Florencio Varela', 'Lanús', 'Lomas de Zamora', 'Quilmes']
    },
    {
        region: 'VII',
        zona: 'ZONA 2',
        partidos: ['General Las Heras', 'General Rodríguez', 'Hurlingham', 'Ituzaingó', 'Luján', 'Marcos Paz', 'Merlo', 'Moreno', 'Morón', 'Tres de Febrero']
    },
    {
        region: 'VIII',
        zona: 'ZONA 2',
        partidos: ['Ayacucho', 'Balcarce', 'General Alvarado', 'General Guido', 'General Lavalle', 'General Madariaga', 'General Pueyrredón', 'La Costa', 'Lobería', 'Maipú', 'Mar Chiquita', 'Necochea', 'Pinamar', 'San Cayetano', 'Tandil', 'Villa Gesell']
    },
    {
        region: 'IX',
        zona: 'ZONA 2',
        partidos: ['Azul', 'Benito Juárez', 'Bolívar', 'General Alvear', 'General La Madrid', 'Laprida', 'Las Flores', 'Olavarría', 'Rauch', 'Tapalqué']
    },
    {
        region: 'X',
        zona: 'ZONA 2',
        partidos: ['25 de Mayo', 'Alberti', 'Bragado', 'Chivilcoy', 'Lobos', 'Mercedes', 'Navarro', 'Roque Pérez', 'Saladillo', 'Suipacha']
    },
    {
        region: 'XI',
        zona: 'ZONA 3',
        partidos: ['Berisso', 'Brandsen', 'Cañuelas', 'Castelli', 'Chascomús', 'Dolores', 'Ensenada', 'General Belgrano', 'General Paz', 'La Plata', 'Lezama', 'Magdalena', 'Monte', 'Pila', 'Presidente Perón', 'Punta Indio', 'San Vicente', 'Tordillo']
    },
    {
        region: 'XII',
        zona: 'ZONA 2',
        partidos: ['La Matanza']
    }
];

export const ZONAS_RESUMEN = [
    { zona: 'ZONA 1', label: 'Zona I', regiones: ['I', 'III', 'V', 'VI'], color: 'emerald' },
    { zona: 'ZONA 2', label: 'Zona II', regiones: ['II', 'IV', 'VII', 'VIII', 'IX', 'X', 'XII'], color: 'blue' },
    { zona: 'ZONA 3', label: 'Zona III', regiones: ['XI'], color: 'purple' }
];

export function getZonaByRegion(region) {
    const found = REGIONES_SANITARIAS.find(r => r.region === String(region || '').trim().toUpperCase());
    return found ? found.zona : '';
}

const NOTA_INCLUYE = 'EN CASO DE CORRESPONDER INCLUYE DESCARTABLES, INSTRUMENTAL DE COLOCACIÓN Y ASISTENCIA TÉCNICA.';

export const CATALOGO_RENGLONES = [
    // ZONA 1
    { zona: 'ZONA 1', renglon: 28, producto: 'TUTOR EXTERNO AO PELVIS/FEMUR/TIBIA', detalle: NOTA_INCLUYE, cantidadAdjudicada: 50, precioUnitario: 2800000 },
    { zona: 'ZONA 1', renglon: 29, producto: 'CLAVO CERVICODAFISARIO (GAMMA)', detalle: NOTA_INCLUYE, cantidadAdjudicada: 29, precioUnitario: 2740000 },
    { zona: 'ZONA 1', renglon: 30, producto: 'SET DE PLACAS Y TORNILLOS DE HASTA 3,5 MM BAJO PERFIL, BLOQUEADAS ANATÓMICAS', detalle: NOTA_INCLUYE, cantidadAdjudicada: 92, precioUnitario: 1790000 },
    { zona: 'ZONA 1', renglon: 31, producto: 'SET DE PLACAS Y TORNILLOS DE MAS DE 3,5MM DE BAJO PERFIL BLOQUEADAS ANATÓMICAS', detalle: NOTA_INCLUYE, cantidadAdjudicada: 92, precioUnitario: 1950000 },
    { zona: 'ZONA 1', renglon: 32, producto: 'PLACA DE RECONSTRUCCIÓN DE 3,5 Y 4,5MM BLOQUEADA', detalle: NOTA_INCLUYE, cantidadAdjudicada: 32, precioUnitario: 2490000 },
    { zona: 'ZONA 1', renglon: 33, producto: 'PLACA CABLE', detalle: NOTA_INCLUYE, cantidadAdjudicada: 8, precioUnitario: 3450000 },
    { zona: 'ZONA 1', renglon: 34, producto: 'SET DE PLACAS Y TORNILLOS PARA CIRUGÍA MAXILOFACIAL', detalle: NOTA_INCLUYE, cantidadAdjudicada: 125, precioUnitario: 2800000 },

    // ZONA 2
    { zona: 'ZONA 2', renglon: 62, producto: 'TUTOR EXTERNO AO PELVIS/FEMUR/TIBIA', detalle: NOTA_INCLUYE, cantidadAdjudicada: 48, precioUnitario: 2800000 },
    { zona: 'ZONA 2', renglon: 63, producto: 'CLAVO CERVICODAFISARIO (GAMMA)', detalle: NOTA_INCLUYE, cantidadAdjudicada: 18, precioUnitario: 2740000 },
    { zona: 'ZONA 2', renglon: 64, producto: 'SET DE PLACAS Y TORNILLOS DE HASTA 3,5 MM BAJO PERFIL, BLOQUEADAS ANATÓMICAS', detalle: NOTA_INCLUYE, cantidadAdjudicada: 90, precioUnitario: 1790000 },
    { zona: 'ZONA 2', renglon: 65, producto: 'SET DE PLACAS Y TORNILLOS DE MAS DE 3,5MM DE BAJO PERFIL BLOQUEADAS ANATÓMICAS', detalle: NOTA_INCLUYE, cantidadAdjudicada: 90, precioUnitario: 1950000 },
    { zona: 'ZONA 2', renglon: 66, producto: 'PLACA DE RECONSTRUCCIÓN DE 3,5 Y 4,5MM BLOQUEADA', detalle: NOTA_INCLUYE, cantidadAdjudicada: 30, precioUnitario: 2490000 },
    { zona: 'ZONA 2', renglon: 67, producto: 'PLACA CABLE', detalle: NOTA_INCLUYE, cantidadAdjudicada: 6, precioUnitario: 3450000 },
    { zona: 'ZONA 2', renglon: 68, producto: 'SET DE PLACAS Y TORNILLOS PARA CIRUGÍA MAXILOFACIAL', detalle: NOTA_INCLUYE, cantidadAdjudicada: 120, precioUnitario: 2800000 },

    // ZONA 3
    { zona: 'ZONA 3', renglon: 96, producto: 'TUTOR EXTERNO AO PELVIS/FEMUR/TIBIA', detalle: NOTA_INCLUYE, cantidadAdjudicada: 48, precioUnitario: 2800000 },
    { zona: 'ZONA 3', renglon: 97, producto: 'SET DE PLACAS Y TORNILLOS DE HASTA 3,5 MM BAJO PERFIL, BLOQUEADAS ANATÓMICAS', detalle: NOTA_INCLUYE, cantidadAdjudicada: 150, precioUnitario: 1950000 },
    { zona: 'ZONA 3', renglon: 98, producto: 'PLACA DE RECONSTRUCCIÓN DE 3,5 Y 4,5MM BLOQUEADA', detalle: NOTA_INCLUYE, cantidadAdjudicada: 50, precioUnitario: 2490000 },
    { zona: 'ZONA 3', renglon: 99, producto: 'SET DE PLACAS Y TORNILLOS PARA CIRUGÍA MAXILOFACIAL', detalle: NOTA_INCLUYE, cantidadAdjudicada: 120, precioUnitario: 2800000 }
];

export function getRenglonesByZona(zona) {
    if (!zona) return CATALOGO_RENGLONES;
    return CATALOGO_RENGLONES.filter(r => r.zona === zona);
}

export function findRenglonByNumber(num) {
    return CATALOGO_RENGLONES.find(r => Number(r.renglon) === Number(num)) || null;
}
