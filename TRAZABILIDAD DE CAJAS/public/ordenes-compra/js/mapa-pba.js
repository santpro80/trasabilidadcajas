// mapa-pba.js - Mapa interactivo SVG con transiciones animadas (Provincia -> Zonas -> Municipios)
import {
    PBA_VIEWBOX,
    AMBA_INDICATOR_BOX,
    CABA_PBA_PATHS,
    PBA_REGION_LABELS,
    PBA_PARTIDOS
} from './mapa-pba-data.js?v=1.0';
import { REGIONES_SANITARIAS, ZONAS_RESUMEN } from './ministerio-data.js';

// Paletas armonizadas por Zona y Región Sanitaria (dark / light glassmorphic)
const ZONE_PALETTE = {
    'ZONA 1': {
        label: 'Zona I',
        short: 'ZONA I',
        regiones: 'I, III, V, VI',
        baseDark: 'rgba(16, 185, 129, 0.34)',
        baseLight: 'rgba(16, 185, 129, 0.28)',
        hoverDark: 'rgba(16, 185, 129, 0.62)',
        hoverLight: 'rgba(16, 185, 129, 0.52)',
        active: '#10b981',
        stroke: '#34d399',
        glow: 'rgba(16, 185, 129, 0.55)',
        muniShadesDark: [
            'rgba(16, 185, 129, 0.44)',
            'rgba(20, 184, 166, 0.36)',
            'rgba(5, 150, 105, 0.48)',
            'rgba(52, 211, 153, 0.30)',
            'rgba(13, 148, 136, 0.42)'
        ],
        muniShadesLight: [
            'rgba(16, 185, 129, 0.36)',
            'rgba(20, 184, 166, 0.28)',
            'rgba(5, 150, 105, 0.40)',
            'rgba(52, 211, 153, 0.26)',
            'rgba(13, 148, 136, 0.34)'
        ]
    },
    'ZONA 2': {
        label: 'Zona II',
        short: 'ZONA II',
        regiones: 'II, IV, VII–X, XII',
        baseDark: 'rgba(59, 130, 246, 0.34)',
        baseLight: 'rgba(59, 130, 246, 0.26)',
        hoverDark: 'rgba(59, 130, 246, 0.62)',
        hoverLight: 'rgba(59, 130, 246, 0.52)',
        active: '#3b82f6',
        stroke: '#60a5fa',
        glow: 'rgba(59, 130, 246, 0.55)',
        muniShadesDark: [
            'rgba(59, 130, 246, 0.44)',
            'rgba(14, 165, 233, 0.36)',
            'rgba(37, 99, 235, 0.48)',
            'rgba(99, 102, 241, 0.34)',
            'rgba(2, 132, 199, 0.42)'
        ],
        muniShadesLight: [
            'rgba(59, 130, 246, 0.36)',
            'rgba(14, 165, 233, 0.28)',
            'rgba(37, 99, 235, 0.40)',
            'rgba(99, 102, 241, 0.26)',
            'rgba(2, 132, 199, 0.34)'
        ]
    },
    'ZONA 3': {
        label: 'Zona III',
        short: 'ZONA III',
        regiones: 'XI',
        baseDark: 'rgba(168, 85, 247, 0.36)',
        baseLight: 'rgba(168, 85, 247, 0.28)',
        hoverDark: 'rgba(168, 85, 247, 0.64)',
        hoverLight: 'rgba(168, 85, 247, 0.52)',
        active: '#a855f7',
        stroke: '#c084fc',
        glow: 'rgba(168, 85, 247, 0.6)',
        muniShadesDark: [
            'rgba(168, 85, 247, 0.46)',
            'rgba(192, 132, 252, 0.32)',
            'rgba(147, 51, 234, 0.48)',
            'rgba(139, 92, 246, 0.38)',
            'rgba(126, 34, 206, 0.42)'
        ],
        muniShadesLight: [
            'rgba(168, 85, 247, 0.36)',
            'rgba(192, 132, 252, 0.26)',
            'rgba(147, 51, 234, 0.40)',
            'rgba(139, 92, 246, 0.30)',
            'rgba(126, 34, 206, 0.34)'
        ]
    }
};

// Tonos diferenciados por Región Sanitaria (Nivel 2: Zonas)
const REGION_STYLES = {
    I:    { zona: 'ZONA 1', fillDark: 'rgba(16, 185, 129, 0.34)', fillLight: 'rgba(16, 185, 129, 0.26)', active: '#10b981', stroke: '#34d399' },
    III:  { zona: 'ZONA 1', fillDark: 'rgba(20, 184, 166, 0.42)', fillLight: 'rgba(20, 184, 166, 0.34)', active: '#14b8a6', stroke: '#2dd4bf' },
    V:    { zona: 'ZONA 1', fillDark: 'rgba(5, 150, 105, 0.48)',  fillLight: 'rgba(5, 150, 105, 0.38)',  active: '#059669', stroke: '#34d399' },
    VI:   { zona: 'ZONA 1', fillDark: 'rgba(52, 211, 153, 0.38)', fillLight: 'rgba(16, 185, 129, 0.36)', active: '#10b981', stroke: '#6ee7b7' },

    II:   { zona: 'ZONA 2', fillDark: 'rgba(59, 130, 246, 0.34)', fillLight: 'rgba(59, 130, 246, 0.26)', active: '#3b82f6', stroke: '#60a5fa' },
    IV:   { zona: 'ZONA 2', fillDark: 'rgba(37, 99, 235, 0.44)',  fillLight: 'rgba(37, 99, 235, 0.34)',  active: '#2563eb', stroke: '#60a5fa' },
    VII:  { zona: 'ZONA 2', fillDark: 'rgba(14, 165, 233, 0.42)', fillLight: 'rgba(14, 165, 233, 0.32)', active: '#0ea5e9', stroke: '#38bdf8' },
    VIII: { zona: 'ZONA 2', fillDark: 'rgba(59, 130, 246, 0.40)', fillLight: 'rgba(59, 130, 246, 0.30)', active: '#3b82f6', stroke: '#60a5fa' },
    IX:   { zona: 'ZONA 2', fillDark: 'rgba(99, 102, 241, 0.34)', fillLight: 'rgba(99, 102, 241, 0.26)', active: '#6366f1', stroke: '#818cf8' },
    X:    { zona: 'ZONA 2', fillDark: 'rgba(2, 132, 199, 0.34)',  fillLight: 'rgba(2, 132, 199, 0.24)',  active: '#0284c7', stroke: '#38bdf8' },
    XII:  { zona: 'ZONA 2', fillDark: 'rgba(79, 70, 229, 0.50)',  fillLight: 'rgba(79, 70, 229, 0.40)',  active: '#4f46e5', stroke: '#818cf8' },

    XI:   { zona: 'ZONA 3', fillDark: 'rgba(168, 85, 247, 0.42)', fillLight: 'rgba(168, 85, 247, 0.32)', active: '#a855f7', stroke: '#c084fc' }
};

// Etiquetas abreviadas limpias para zonas densas
const SHORT_PARTIDO_LABELS = {
    'Adolfo Gonzales Chaves': 'G. Chaves',
    'General San Martín': 'S. Martín',
    'Malvinas Argentinas': 'Malv. Arg.',
    'Vicente López': 'V. López',
    'Tres de Febrero': '3 de Feb.',
    'General Rodríguez': 'G. Rodríguez',
    'General Las Heras': 'G. Las Heras',
    'Esteban Echeverría': 'E. Echeverría',
    'Almirante Brown': 'A. Brown',
    'Florencio Varela': 'F. Varela',
    'Lomas de Zamora': 'L. Zamora',
    'Presidente Perón': 'Pte. Perón',
    'José C. Paz': 'J. C. Paz',
    'San Fernando': 'S. Fernando',
    'San Isidro': 'S. Isidro',
    'Exaltación de la Cruz': 'Ex. de la Cruz',
    'San Antonio de Areco': 'S. A. Areco',
    'San Andrés de Giles': 'S. A. Giles',
    'Capitán Sarmiento': 'C. Sarmiento',
    'Florentino Ameghino': 'F. Ameghino',
    'General Arenales': 'G. Arenales',
    'General Viamonte': 'G. Viamonte',
    'General Villegas': 'G. Villegas',
    'General Madariaga': 'G. Madariaga',
    'General Pueyrredón': 'Mar del Plata',
    'General Alvarado': 'G. Alvarado',
    'General La Madrid': 'G. La Madrid',
    'General Alvear': 'G. Alvear',
    'General Belgrano': 'G. Belgrano',
    'General Guido': 'G. Guido',
    'General Lavalle': 'G. Lavalle',
    'General Pinto': 'G. Pinto',
    'General Paz': 'G. Paz',
    'Hipólito Yrigoyen': 'H. Yrigoyen',
    'Leandro N. Alem': 'L. N. Alem',
    'Coronel Dorrego': 'C. Dorrego',
    'Coronel Pringles': 'C. Pringles',
    'Coronel Rosales': 'C. Rosales',
    'Coronel Suárez': 'C. Suárez',
    'Trenque Lauquen': 'T. Lauquen'
};

// Micro-desplazamientos (en coordenadas PBA) para que etiquetas de AMBA nunca se pisen al hacer zoom
const PBA_MUNI_LABEL_OFFSETS = {
    'Hurlingham': { dx: -2.2, dy: -0.9 },
    'Tres de Febrero': { dx: 2.2, dy: 0.4 },
    'Ituzaingó': { dx: -2.2, dy: -0.5 },
    'Morón': { dx: 2.0, dy: 0.9 },
    'Esteban Echeverría': { dx: -2.2, dy: -1.1 },
    'Almirante Brown': { dx: 1.5, dy: 1.4 },
    'Lomas de Zamora': { dx: -1.3, dy: -0.5 },
    'Lanús': { dx: 0.5, dy: 0.2 },
    'Avellaneda': { dx: 1.0, dy: -0.6 },
    'José C. Paz': { dx: -1.3, dy: 0.6 },
    'Malvinas Argentinas': { dx: 0.9, dy: -0.9 },
    'San Miguel': { dx: -0.9, dy: 0.7 },
    'General San Martín': { dx: 1.3, dy: 0.3 },
    'Vicente López': { dx: 1.4, dy: -0.3 }
};

// Posiciones óptimas de los badges romanos de Región en vista PBA/Zona
const PBA_REGION_BADGE_OVERRIDES = {
    V:   { x: 396, y: 100 },
    VI:  { x: 444, y: 162 },
    VII: { x: 374, y: 145 },
    XII: { x: 410, y: 158 },
    XI:  { x: 458, y: 244 }
};

// Anclas limpias para los pills de ZONA I / II / III en Nivel 1 (Provincia)
const ZONE_PILL_ANCHORS = {
    'ZONA 1': { x: 174, y: 454 },
    'ZONA 2': { x: 292, y: 310 },
    'ZONA 3': { x: 462, y: 244 }
};

// Municipios destacados cuando se muestra toda la provincia en modo "Municipios" sin región seleccionada
const PROVINCE_MUNI_ANCHORS = new Set([
    'Bahía Blanca', 'Patagones', 'Tres Arroyos', 'General Pueyrredón', 'Tandil',
    'Olavarría', 'Azul', 'La Plata', 'Junín', 'Pergamino', 'San Nicolás',
    'Trenque Lauquen', 'Pehuajó', 'Chivilcoy', 'Chascomús', 'Necochea', 'La Matanza', 'Tigre'
]);

// --- Precomputar bounding boxes de todos los partidos, regiones y zonas ---
const parsePathBBox = (d) => {
    const nums = d.match(/-?\d+(\.\d+)?/g);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    if (nums) {
        for (let i = 0; i < nums.length; i += 2) {
            const x = Number(nums[i]);
            const y = Number(nums[i + 1]);
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
        }
    }
    return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
};

const PARTIDO_BBOX = {};
const REGION_BBOX = {};
const ZONE_BBOX = {};
const PARTIDO_BY_ID = {};
const PARTIDO_SHADE_INDEX = {};
let PROVINCE_BBOX = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };

const mergeBBox = (acc, b) => {
    if (!acc) return { minX: b.minX, minY: b.minY, maxX: b.maxX, maxY: b.maxY };
    return {
        minX: Math.min(acc.minX, b.minX),
        minY: Math.min(acc.minY, b.minY),
        maxX: Math.max(acc.maxX, b.maxX),
        maxY: Math.max(acc.maxY, b.maxY)
    };
};

// Orden determinístico por coordenada para asignar tonos contrastantes a municipios vecinos
const sortedForShade = [...PBA_PARTIDOS].sort((a, b) => (a.x + a.y * 1.3) - (b.x + b.y * 1.3));
sortedForShade.forEach((p, idx) => {
    PARTIDO_SHADE_INDEX[p.id] = idx % 5;
});

PBA_PARTIDOS.forEach(p => {
    const bb = parsePathBBox(p.d);
    PARTIDO_BBOX[p.id] = bb;
    PARTIDO_BY_ID[p.id] = p;
    REGION_BBOX[p.r] = mergeBBox(REGION_BBOX[p.r], bb);
    ZONE_BBOX[p.z] = mergeBBox(ZONE_BBOX[p.z], bb);
    PROVINCE_BBOX = mergeBBox(PROVINCE_BBOX, bb);
});

const AMBA_FOCUS_BBOX = {
    minX: AMBA_INDICATOR_BOX.x - 4,
    minY: AMBA_INDICATOR_BOX.y - 6,
    maxX: AMBA_INDICATOR_BOX.x + AMBA_INDICATOR_BOX.w + 4,
    maxY: AMBA_INDICATOR_BOX.y + AMBA_INDICATOR_BOX.h + 4
};

const normText = (s) => String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

const escapeHtml = (str) => String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const getZonaColors = (zona) => {
    if (zona === 'ZONA 1') return { badge: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30', dot: 'bg-emerald-500', text: 'text-emerald-500', ring: 'ring-emerald-400' };
    if (zona === 'ZONA 2') return { badge: 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30', dot: 'bg-blue-500', text: 'text-blue-500', ring: 'ring-blue-400' };
    if (zona === 'ZONA 3') return { badge: 'bg-purple-500/15 text-purple-600 dark:text-purple-400 border-purple-500/30', dot: 'bg-purple-500', text: 'text-purple-500', ring: 'ring-purple-400' };
    return { badge: 'bg-slate-500/15 text-slate-400 border-slate-500/30', dot: 'bg-slate-400', text: 'text-slate-400', ring: 'ring-slate-400' };
};

export function createInteractivePbaMap({
    stageContainerId = 'mapa-svg-stage',
    regionsListId = 'mapa-regiones-list',
    inspectorId = 'mapa-inspector',
    tooltipId = 'mapa-tooltip',
    searchInputId = 'mapa-search-input',
    breadcrumbsId = 'mapa-breadcrumbs',
    onFilterOrdersByZone = null
} = {}) {
    const state = {
        level: 'provincia', // 'provincia' | 'zona' | 'municipios'
        activeZone: null, // null | 'ZONA 1' | 'ZONA 2' | 'ZONA 3'
        selectedRegion: null, // null | 'I'..'XII'
        selectedPartidoId: null,
        ambaFocus: false,
        hoveredZone: null,
        hoveredRegion: null,
        hoveredPartidoId: null,
        searchTerm: '',
        orders: [],
        manualZoomFactor: 1
    };

    // Estado de la cámara SVG (viewBox animado a 60fps)
    const INITIAL_VB = { x: 20, y: 2, w: 580, h: 736 };
    let currentVb = { ...INITIAL_VB };
    let targetVb = { ...INITIAL_VB };
    let cameraRafId = null;
    let overlayTimerId = null;
    let svgMounted = false;
    let lastTransitionKey = '';

    const getOrderStats = () => {
        const byZone = { 'ZONA 1': 0, 'ZONA 2': 0, 'ZONA 3': 0 };
        const byRegion = {};
        state.orders.forEach(o => {
            if (o.zona && byZone[o.zona] !== undefined) byZone[o.zona] += 1;
            if (o.regionSanitaria) {
                const reg = String(o.regionSanitaria).trim().toUpperCase();
                byRegion[reg] = (byRegion[reg] || 0) + 1;
            }
        });
        return { byZone, byRegion };
    };

    const getSearchMatches = () => {
        const q = normText(state.searchTerm);
        if (!q) return { hasQuery: false, matchedPartidoIds: new Set(), matchedRegions: new Set(), firstPartido: null };

        const matchedPartidoIds = new Set();
        const matchedRegions = new Set();
        let firstPartido = null;

        REGIONES_SANITARIAS.forEach(r => {
            const regNorm = normText(r.region);
            const zonaNorm = normText(r.zona);
            const regMatches =
                regNorm === q ||
                `region ${regNorm}`.includes(q) ||
                `region sanitaria ${regNorm}`.includes(q) ||
                zonaNorm === q ||
                zonaNorm.includes(q);
            if (regMatches) matchedRegions.add(r.region);
        });

        PBA_PARTIDOS.forEach(p => {
            const nameHit = normText(p.n).includes(q);
            if (nameHit || matchedRegions.has(p.r)) {
                matchedPartidoIds.add(p.id);
                matchedRegions.add(p.r);
                if (nameHit && !firstPartido) firstPartido = p;
            }
        });

        return { hasQuery: true, matchedPartidoIds, matchedRegions, firstPartido };
    };

    // Calcula un viewBox centrado con relación de aspecto limpia para llenar el canvas sin recortes
    const computeViewBoxFromBBox = (bb, padFrac = 0.14, minSpan = 44) => {
        const stage = document.getElementById(stageContainerId);
        const rect = stage?.getBoundingClientRect();
        const aspect = (rect && rect.width > 120 && rect.height > 120)
            ? Math.max(0.75, Math.min(1.55, rect.width / rect.height))
            : 1.05;

        const rawW = Math.max(minSpan, bb.maxX - bb.minX);
        const rawH = Math.max(minSpan, bb.maxY - bb.minY);
        const cx = (bb.minX + bb.maxX) / 2;
        const cy = (bb.minY + bb.maxY) / 2;

        let w = rawW * (1 + padFrac * 2);
        let h = rawH * (1 + padFrac * 2);

        if (w / h > aspect) {
            h = w / aspect;
        } else {
            w = h * aspect;
        }

        // Aplicar zoom manual si el usuario tocó + / -
        w = Math.max(22, Math.min(760, w / state.manualZoomFactor));
        h = Math.max(22, Math.min(820, h / state.manualZoomFactor));

        return {
            x: cx - w / 2,
            y: cy - h / 2,
            w,
            h
        };
    };

    const getDesiredViewBox = () => {
        if (state.selectedPartidoId && PARTIDO_BBOX[state.selectedPartidoId]) {
            return computeViewBoxFromBBox(PARTIDO_BBOX[state.selectedPartidoId], 0.85, 40);
        }
        if (state.ambaFocus) {
            return computeViewBoxFromBBox(AMBA_FOCUS_BBOX, 0.08, 95);
        }
        if (state.level === 'municipios' && state.selectedRegion && REGION_BBOX[state.selectedRegion]) {
            return computeViewBoxFromBBox(REGION_BBOX[state.selectedRegion], 0.16, 48);
        }
        if (state.level === 'zona' && state.activeZone && ZONE_BBOX[state.activeZone]) {
            return computeViewBoxFromBBox(ZONE_BBOX[state.activeZone], 0.09, 120);
        }
        if (state.level === 'municipios' && state.activeZone && ZONE_BBOX[state.activeZone]) {
            return computeViewBoxFromBBox(ZONE_BBOX[state.activeZone], 0.09, 120);
        }
        return computeViewBoxFromBBox(PROVINCE_BBOX, 0.045, 480);
    };

    const applySvgViewBox = (vb) => {
        const svg = document.getElementById('pba-main-svg');
        if (!svg) return;
        svg.setAttribute('viewBox', `${vb.x.toFixed(2)} ${vb.y.toFixed(2)} ${vb.w.toFixed(2)} ${vb.h.toFixed(2)}`);
    };

    // Interpolación suave de cámara a 60fps (easeOutCubic)
    const animateCameraTo = (nextVb, durationMs = 640, immediate = false) => {
        if (cameraRafId) {
            cancelAnimationFrame(cameraRafId);
            cameraRafId = null;
        }
        targetVb = { ...nextVb };

        const delta =
            Math.abs(currentVb.x - nextVb.x) +
            Math.abs(currentVb.y - nextVb.y) +
            Math.abs(currentVb.w - nextVb.w) +
            Math.abs(currentVb.h - nextVb.h);

        if (immediate || delta < 0.5) {
            currentVb = { ...nextVb };
            applySvgViewBox(currentVb);
            return;
        }

        const startVb = { ...currentVb };
        const startTime = performance.now();

        const step = (now) => {
            const elapsed = now - startTime;
            const rawT = Math.min(1, elapsed / durationMs);
            // Curva suave estilo cine: aceleración inicial rápida + aterrizaje sedoso
            const ease = 1 - Math.pow(1 - rawT, 3.4);

            currentVb = {
                x: startVb.x + (nextVb.x - startVb.x) * ease,
                y: startVb.y + (nextVb.y - startVb.y) * ease,
                w: startVb.w + (nextVb.w - startVb.w) * ease,
                h: startVb.h + (nextVb.h - startVb.h) * ease
            };
            applySvgViewBox(currentVb);

            if (rawT < 1) {
                cameraRafId = requestAnimationFrame(step);
            } else {
                cameraRafId = null;
            }
        };

        cameraRafId = requestAnimationFrame(step);
    };

    // Monta el SVG persistente una sola vez para permitir transiciones CSS + cámara sin parpadeos
    const ensureSvgMounted = () => {
        const stage = document.getElementById(stageContainerId);
        if (!stage) return false;
        if (svgMounted && document.getElementById('pba-main-svg')) return true;

        const partidosPaths = PBA_PARTIDOS.map(p => `
            <path
                class="pba-partido"
                data-partido-id="${p.id}"
                data-partido-name="${escapeHtml(p.n)}"
                data-region="${p.r}"
                data-zona="${p.z}"
                data-cx="${p.x}"
                data-cy="${p.y}"
                d="${p.d}"
                vector-effect="non-scaling-stroke"
                stroke-linejoin="round"
            />
        `).join('');

        const cabaPaths = CABA_PBA_PATHS.map(d => `
            <path class="pba-caba-path" d="${d}" vector-effect="non-scaling-stroke" stroke-dasharray="2 2" pointer-events="none" />
        `).join('');

        stage.innerHTML = `
            <div class="relative w-full h-[460px] sm:h-[520px] flex items-center justify-center">
                <svg id="pba-main-svg" viewBox="${PBA_VIEWBOX}" class="w-full h-full select-none overflow-visible" preserveAspectRatio="xMidYMid meet">
                    <defs>
                        <filter id="pba-active-glow" x="-30%" y="-30%" width="160%" height="160%">
                            <feDropShadow dx="0" dy="0" stdDeviation="3" flood-color="#10b981" flood-opacity="0.55" />
                        </filter>
                    </defs>
                    <g id="pba-layer-partidos">${partidosPaths}</g>
                    <g id="pba-layer-caba">${cabaPaths}</g>
                    <g id="pba-layer-amba-box" class="cursor-pointer transition-opacity duration-300" data-action="focus-amba">
                        <rect x="${AMBA_INDICATOR_BOX.x}" y="${AMBA_INDICATOR_BOX.y}" width="${AMBA_INDICATOR_BOX.w}" height="${AMBA_INDICATOR_BOX.h}"
                              rx="8" fill="rgba(16,185,129,0.03)" stroke="rgba(52,211,153,0.55)"
                              stroke-width="1.35" vector-effect="non-scaling-stroke" stroke-dasharray="5 4"/>
                        <rect x="${AMBA_INDICATOR_BOX.x + AMBA_INDICATOR_BOX.w - 46}" y="${AMBA_INDICATOR_BOX.y - 11}" width="46" height="17" rx="5"
                              class="pba-amba-tag-bg" stroke="rgba(52,211,153,0.55)" stroke-width="1" vector-effect="non-scaling-stroke"/>
                        <text x="${AMBA_INDICATOR_BOX.x + AMBA_INDICATOR_BOX.w - 23}" y="${AMBA_INDICATOR_BOX.y - 1.5}" text-anchor="middle" dominant-baseline="central"
                              class="pba-amba-tag-text" font-size="8.5" font-weight="900" letter-spacing="0.08em">AMBA</text>
                    </g>
                    <g id="pba-layer-overlays" class="transition-opacity duration-200"></g>
                </svg>

                <!-- Controles flotantes de Zoom y AMBA -->
                <div class="absolute bottom-2.5 right-2.5 z-20 flex items-center gap-1.5 p-1 rounded-2xl bg-white/90 dark:bg-[#0f172a]/90 backdrop-blur-xl border border-slate-200 dark:border-white/10 shadow-xl">
                    <button type="button" id="btn-map-quick-amba" class="h-8 px-2.5 rounded-xl text-[10px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15 transition-colors cursor-pointer flex items-center gap-1" title="Acercar a AMBA y Gran La Plata">
                        <span class="material-symbols-outlined text-[15px]">zoom_in_map</span>
                        AMBA
                    </button>
                    <div class="w-px h-4 bg-slate-200 dark:bg-white/10"></div>
                    <button type="button" id="btn-map-zoom-in" class="size-8 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer" title="Acercar">
                        <span class="material-symbols-outlined text-[18px]">add</span>
                    </button>
                    <button type="button" id="btn-map-zoom-out" class="size-8 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer" title="Alejar">
                        <span class="material-symbols-outlined text-[18px]">remove</span>
                    </button>
                    <button type="button" id="btn-map-reset" class="size-8 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-emerald-600 hover:text-white flex items-center justify-center transition-colors cursor-pointer" title="Volver a toda la Provincia">
                        <span class="material-symbols-outlined text-[17px]">restart_alt</span>
                    </button>
                </div>
            </div>
        `;

        svgMounted = true;
        bindPersistentSvgEvents();
        return true;
    };

    // Actualiza estilos de todos los 135 polígonos suavemente en el DOM (sin destruir el SVG)
    const updatePolygonStyles = (triggerWave = false) => {
        const layer = document.getElementById('pba-layer-partidos');
        if (!layer) return;

        const isDark = document.documentElement.classList.contains('dark');
        const search = getSearchMatches();
        const paths = layer.querySelectorAll('.pba-partido');

        // Estilos CABA
        const cabaFill = isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(148, 163, 184, 0.25)';
        const cabaStroke = isDark ? 'rgba(148, 163, 184, 0.34)' : 'rgba(100, 116, 139, 0.45)';
        document.querySelectorAll('.pba-caba-path').forEach(el => {
            el.setAttribute('fill', cabaFill);
            el.setAttribute('stroke', cabaStroke);
            el.setAttribute('stroke-width', '0.9');
        });

        // Estilos etiqueta AMBA
        const ambaBox = document.getElementById('pba-layer-amba-box');
        if (ambaBox) {
            const hideAmbaBox = state.ambaFocus ||
                (state.level === 'municipios' && ['V', 'VI', 'VII', 'XII'].includes(state.selectedRegion)) ||
                Boolean(state.selectedPartidoId);
            ambaBox.style.opacity = hideAmbaBox ? '0' : '0.92';
            ambaBox.style.pointerEvents = hideAmbaBox ? 'none' : 'auto';
            const tagBg = ambaBox.querySelector('.pba-amba-tag-bg');
            const tagText = ambaBox.querySelector('.pba-amba-tag-text');
            if (tagBg) tagBg.setAttribute('fill', isDark ? '#0f172a' : '#ffffff');
            if (tagText) tagText.setAttribute('fill', isDark ? '#34d399' : '#059669');
        }

        const dimFill = isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(148, 163, 184, 0.16)';
        const dimStroke = isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(100, 116, 139, 0.18)';

        paths.forEach(path => {
            const pid = path.dataset.partidoId;
            const pname = path.dataset.partidoName;
            const reg = path.dataset.region;
            const zona = path.dataset.zona;
            const zp = ZONE_PALETTE[zona] || ZONE_PALETTE['ZONA 1'];
            const rs = REGION_STYLES[reg] || REGION_STYLES.I;

            const isSelectedPartido = state.selectedPartidoId === pid;
            const isHoveredPartido = state.hoveredPartidoId === pid;
            const isHoveredRegion = state.hoveredRegion === reg;
            const isHoveredZone = state.hoveredZone === zona;
            const isSearchHit = search.hasQuery && normText(pname).includes(normText(state.searchTerm));
            const isSearchDim = search.hasQuery && !search.matchedPartidoIds.has(pid);

            let fill = isDark ? zp.baseDark : zp.baseLight;
            let fillOpacity = 1;
            let stroke = isDark ? 'rgba(15, 23, 42, 0.85)' : 'rgba(255, 255, 255, 0.88)';
            let strokeOpacity = 0.7;
            let strokeWidth = 0.9;
            let isDimmed = false;
            let isHot = false;
            let shouldWave = false;

            if (state.level === 'provincia') {
                // Nivel 1: 3 Zonas unificadas con bordes internos sutiles
                fill = isDark ? zp.baseDark : zp.baseLight;
                stroke = zp.stroke;
                strokeOpacity = 0.24;
                strokeWidth = 0.75;

                if (isSearchDim) {
                    isDimmed = true;
                } else if (isSearchHit) {
                    fill = zp.active;
                    stroke = '#fbbf24';
                    strokeOpacity = 1;
                    strokeWidth = 2;
                    isHot = true;
                } else if (isHoveredZone) {
                    fill = isDark ? zp.hoverDark : zp.hoverLight;
                    stroke = zp.stroke;
                    strokeOpacity = 0.65;
                    strokeWidth = 1.1;
                }
            } else if (state.level === 'zona') {
                // Nivel 2: Zonas -> Regiones Sanitarias diferenciadas
                const inActiveZone = !state.activeZone || state.activeZone === zona;
                if (!inActiveZone || isSearchDim) {
                    isDimmed = true;
                } else {
                    fill = isDark ? rs.fillDark : rs.fillLight;
                    stroke = isDark ? 'rgba(15, 23, 42, 0.82)' : 'rgba(255, 255, 255, 0.85)';
                    strokeOpacity = 0.58;
                    strokeWidth = 0.95;
                    shouldWave = true;

                    if (isSearchHit) {
                        fill = rs.active;
                        stroke = '#fbbf24';
                        strokeOpacity = 1;
                        strokeWidth = 2;
                        isHot = true;
                    } else if (isHoveredRegion) {
                        fill = rs.active;
                        fillOpacity = 0.86;
                        stroke = '#ffffff';
                        strokeOpacity = 0.82;
                        strokeWidth = 1.3;
                    }
                }
            } else {
                // Nivel 3: Municipios diferenciados individualmente
                const inScope = state.ambaFocus
                    ? (PARTIDO_BY_ID[pid]?.a === 1 || (!state.selectedRegion && !state.activeZone))
                    : state.selectedRegion
                        ? reg === state.selectedRegion
                        : state.activeZone
                            ? zona === state.activeZone
                            : true;

                if (!inScope || isSearchDim) {
                    isDimmed = true;
                } else {
                    const shades = isDark ? zp.muniShadesDark : zp.muniShadesLight;
                    fill = shades[PARTIDO_SHADE_INDEX[pid] || 0];
                    stroke = isDark ? 'rgba(226, 232, 240, 0.45)' : 'rgba(255, 255, 255, 0.95)';
                    strokeOpacity = 0.9;
                    strokeWidth = 1.25;
                    shouldWave = true;

                    if (isSelectedPartido || isHoveredPartido) {
                        fill = rs.active;
                        fillOpacity = 0.95;
                        stroke = '#ffffff';
                        strokeOpacity = 1;
                        strokeWidth = 2.2;
                        isHot = true;
                    } else if (isSearchHit) {
                        fill = rs.active;
                        stroke = '#fbbf24';
                        strokeOpacity = 1;
                        strokeWidth = 2.1;
                        isHot = true;
                    }
                }
            }

            if (isDimmed) {
                fill = dimFill;
                fillOpacity = 0.85;
                stroke = dimStroke;
                strokeOpacity = 0.55;
                strokeWidth = 0.65;
            }

            path.setAttribute('fill', fill);
            path.setAttribute('fill-opacity', String(fillOpacity));
            path.setAttribute('stroke', stroke);
            path.setAttribute('stroke-opacity', String(strokeOpacity));
            path.setAttribute('stroke-width', String(strokeWidth));

            path.classList.toggle('pba-partido-hot', isHot);
            path.classList.toggle('pba-partido-match', Boolean(isSearchHit && !isSelectedPartido));

            if (triggerWave && shouldWave) {
                const cy = Number(path.dataset.cy) || 350;
                const delayMs = Math.round(((cy - 18) / 710) * 260);
                path.classList.remove('pba-wave-pop');
                path.style.animationDelay = `${Math.max(0, Math.min(280, delayMs))}ms`;
                void path.getBoundingClientRect();
                path.classList.add('pba-wave-pop');
            } else if (!triggerWave) {
                // No reinicia animación en simples hovers
            }
        });
    };

    // Renderiza las etiquetas/badges animados proporcionales al viewBox de destino
    const renderOverlays = (vb, animateEnter = true) => {
        const layer = document.getElementById('pba-layer-overlays');
        if (!layer) return;

        const isDark = document.documentElement.classList.contains('dark');
        const { byZone, byRegion } = getOrderStats();
        const search = getSearchMatches();
        // Factor de escala: asegura que texto y badges se vean siempre del mismo tamaño visual a cualquier zoom
        const scale = Math.max(0.06, vb.w / 580);
        const haloColor = isDark ? 'rgba(9, 13, 22, 0.94)' : 'rgba(255, 255, 255, 0.95)';

        let html = '';

        if (state.level === 'provincia') {
            // 3 Pills interactivos flotantes de ZONA I, II, III
            html = ZONAS_RESUMEN.map((zInfo, idx) => {
                const zp = ZONE_PALETTE[zInfo.zona];
                const pos = ZONE_PILL_ANCHORS[zInfo.zona];
                const ocCount = byZone[zInfo.zona] || 0;
                const muniCount = PBA_PARTIDOS.filter(p => p.z === zInfo.zona).length;
                const pillW = 108 * scale;
                const pillH = 38 * scale;
                const r = 12 * scale;
                const titleFs = 12.5 * scale;
                const subFs = 8.6 * scale;
                const delay = animateEnter ? idx * 75 : 0;

                return `
                    <g class="pba-overlay-item cursor-pointer" data-zone-pill="${zInfo.zona}"
                       style="animation-delay:${delay}ms">
                        <rect x="${pos.x - pillW / 2}" y="${pos.y - pillH / 2}" width="${pillW}" height="${pillH}" rx="${r}"
                              fill="${isDark ? 'rgba(11, 15, 25, 0.90)' : 'rgba(255, 255, 255, 0.95)'}"
                              stroke="${zp.stroke}" stroke-width="${1.6 * scale}" />
                        <circle cx="${pos.x - pillW / 2 + 13 * scale}" cy="${pos.y - 4.5 * scale}" r="${3.5 * scale}" fill="${zp.active}" />
                        <text x="${pos.x + 4 * scale}" y="${pos.y - 4 * scale}" text-anchor="middle" dominant-baseline="central"
                              fill="${isDark ? '#f8fafc' : '#0f172a'}" font-size="${titleFs}" font-weight="900" letter-spacing="0.06em">${zp.short}</text>
                        <text x="${pos.x}" y="${pos.y + 9.5 * scale}" text-anchor="middle" dominant-baseline="central"
                              fill="${isDark ? '#94a3b8' : '#475569'}" font-size="${subFs}" font-weight="700">${muniCount} mun. • ${ocCount} OC</text>
                    </g>
                `;
            }).join('');
        } else if (state.level === 'zona') {
            // Badges circulares de Regiones Sanitarias (de la Zona elegida, o de las 3 Zonas si no hay filtro)
            const regionsToShow = REGIONES_SANITARIAS.filter(r => !state.activeZone || r.zona === state.activeZone);

            html = regionsToShow.map((rInfo, idx) => {
                const reg = rInfo.region;
                const basePos = PBA_REGION_BADGE_OVERRIDES[reg] || PBA_REGION_LABELS[reg];
                if (!basePos) return '';
                const rs = REGION_STYLES[reg];
                const isDim = search.hasQuery && !search.matchedRegions.has(reg);
                const isDenseAmba = ['V', 'VI', 'VII', 'XII'].includes(reg) && scale > 0.55;
                const radius = (isDenseAmba ? 12.2 : 15.5) * scale;
                const fs = (isDenseAmba ? (reg.length >= 3 ? 8.2 : 9.8) : (reg.length >= 3 ? 9.5 : 11.5)) * scale;
                const subFs = 8.2 * scale;
                const ocCount = byRegion[reg] || 0;
                const delay = animateEnter ? idx * 45 : 0;

                return `
                    <g class="pba-overlay-item cursor-pointer" data-region-badge="${reg}"
                       opacity="${isDim ? 0.22 : 1}" style="animation-delay:${delay}ms">
                        <circle cx="${basePos.x}" cy="${basePos.y}" r="${radius}"
                                fill="${isDark ? 'rgba(11, 15, 25, 0.92)' : 'rgba(255, 255, 255, 0.96)'}"
                                stroke="${rs.stroke}" stroke-width="${1.9 * scale}" />
                        <text x="${basePos.x}" y="${basePos.y + 0.4 * scale}" text-anchor="middle" dominant-baseline="central"
                              fill="${isDark ? '#f8fafc' : '#0f172a'}" font-size="${fs}" font-weight="900" font-family="'JetBrains Mono', monospace">${reg}</text>
                        ${!isDenseAmba ? `
                            <text x="${basePos.x}" y="${basePos.y + radius + 9 * scale}" text-anchor="middle" dominant-baseline="central"
                                  fill="${isDark ? '#e2e8f0' : '#0f172a'}" font-size="${subFs}" font-weight="800"
                                  style="paint-order: stroke; stroke: ${haloColor}; stroke-width: ${3 * scale}px; stroke-linejoin: round;">${rInfo.partidos.length} mun.${ocCount > 0 ? ` • ${ocCount} OC` : ''}</text>
                        ` : ''}
                    </g>
                `;
            }).join('');
        } else {
            // Nivel 3: Etiquetas de Municipios + anillo pulsante si hay un municipio seleccionado
            const visiblePartidos = PBA_PARTIDOS.filter(p => {
                if (state.selectedPartidoId === p.id) return true;
                if (search.hasQuery && normText(p.n).includes(normText(state.searchTerm))) return true;
                if (state.ambaFocus) return p.a === 1;
                if (state.selectedRegion) return p.r === state.selectedRegion;
                if (state.activeZone) {
                    // En Zona 3 (18 municipios) mostramos todos; en Zona 1/2 sin región mostramos anclas para limpieza visual
                    if (state.activeZone === 'ZONA 3') return p.z === 'ZONA 3';
                    return p.z === state.activeZone && PROVINCE_MUNI_ANCHORS.has(p.n);
                }
                return PROVINCE_MUNI_ANCHORS.has(p.n);
            });

            const labelsHtml = visiblePartidos.map((p, idx) => {
                const isSelected = state.selectedPartidoId === p.id;
                const isHit = search.hasQuery && normText(p.n).includes(normText(state.searchTerm));
                const showShort = (state.ambaFocus || ['V', 'VI', 'VII', 'IV'].includes(state.selectedRegion)) && !isSelected;
                const labelText = showShort ? (SHORT_PARTIDO_LABELS[p.n] || p.n) : p.n;
                const off = (state.ambaFocus || ['V', 'VI', 'VII'].includes(state.selectedRegion))
                    ? (PBA_MUNI_LABEL_OFFSETS[p.n] || { dx: 0, dy: 0 })
                    : { dx: 0, dy: 0 };

                const lx = p.x + off.dx;
                const ly = p.y + off.dy;
                const baseFs = isSelected ? 12.2 : (state.selectedRegion || state.ambaFocus ? 10.2 : 9.4);
                const fs = baseFs * scale;
                const delay = animateEnter ? Math.min(320, idx * 24) : 0;

                return `
                    <g class="pba-overlay-item" pointer-events="none" style="animation-delay:${delay}ms">
                        <text x="${lx.toFixed(2)}" y="${ly.toFixed(2)}" text-anchor="middle" dominant-baseline="central"
                              fill="${isSelected ? '#ffffff' : (isHit ? '#fbbf24' : (isDark ? '#f1f5f9' : '#0f172a'))}"
                              font-size="${fs.toFixed(2)}" font-weight="${isSelected || isHit ? '900' : '700'}"
                              style="paint-order: stroke; stroke: ${haloColor}; stroke-width: ${(3.2 * scale).toFixed(2)}px; stroke-linejoin: round;">${escapeHtml(labelText)}</text>
                    </g>
                `;
            }).join('');

            // Etiqueta CABA discreta cuando miramos AMBA o regiones lindantes
            const showCabaLabel = state.ambaFocus || ['V', 'VI', 'VII', 'XII'].includes(state.selectedRegion);
            const cabaLabelHtml = showCabaLabel ? `
                <text x="424.5" y="140.2" text-anchor="middle" dominant-baseline="central" pointer-events="none"
                      fill="${isDark ? 'rgba(203,213,225,0.55)' : 'rgba(71,85,105,0.65)'}"
                      font-size="${(9.5 * scale).toFixed(2)}" font-weight="900" letter-spacing="0.14em">CABA</text>
            ` : '';

            // Anillo pulsante sobre el municipio seleccionado
            let pulseHtml = '';
            if (state.selectedPartidoId && PARTIDO_BY_ID[state.selectedPartidoId]) {
                const sp = PARTIDO_BY_ID[state.selectedPartidoId];
                const rs = REGION_STYLES[sp.r] || REGION_STYLES.I;
                pulseHtml = `
                    <g pointer-events="none">
                        <circle cx="${sp.x}" cy="${sp.y}" r="${12 * scale}" fill="none" stroke="${rs.stroke}"
                                stroke-width="${2 * scale}" class="pba-pulse-ring" />
                        <circle cx="${sp.x}" cy="${sp.y}" r="${3.2 * scale}" fill="#ffffff" stroke="${rs.active}" stroke-width="${1.5 * scale}" />
                    </g>
                `;
            }

            html = cabaLabelHtml + pulseHtml + labelsHtml;
        }

        layer.innerHTML = html;

        // Eventos en los pills de Zona y badges de Región
        layer.querySelectorAll('[data-zone-pill]').forEach(el => {
            el.addEventListener('click', (e) => {
                e.stopPropagation();
                drillToZone(el.dataset.zonePill);
            });
            el.addEventListener('mouseenter', () => {
                state.hoveredZone = el.dataset.zonePill;
                updatePolygonStyles(false);
            });
            el.addEventListener('mouseleave', () => {
                state.hoveredZone = null;
                updatePolygonStyles(false);
            });
        });

        layer.querySelectorAll('[data-region-badge]').forEach(el => {
            el.addEventListener('click', (e) => {
                e.stopPropagation();
                drillToRegion(el.dataset.regionBadge);
            });
            el.addEventListener('mouseenter', () => {
                state.hoveredRegion = el.dataset.regionBadge;
                updatePolygonStyles(false);
            });
            el.addEventListener('mouseleave', () => {
                state.hoveredRegion = null;
                updatePolygonStyles(false);
            });
        });
    };

    // --- Acciones de navegación animada entre niveles ---
    const triggerTransition = ({ immediate = false, wave = true, forceWave = false } = {}) => {
        if (!ensureSvgMounted()) return;
        const nextVb = getDesiredViewBox();
        const transitionKey = `${state.level}|${state.activeZone || ''}|${state.selectedRegion || ''}|${state.selectedPartidoId || ''}|${state.ambaFocus ? 1 : 0}`;
        const changedLevelOrScope = transitionKey !== lastTransitionKey;
        lastTransitionKey = transitionKey;

        const overlays = document.getElementById('pba-layer-overlays');
        if (overlayTimerId) {
            clearTimeout(overlayTimerId);
            overlayTimerId = null;
        }

        updatePolygonStyles(wave && (changedLevelOrScope || forceWave));
        animateCameraTo(nextVb, 640, immediate);

        if (!immediate && (changedLevelOrScope || forceWave) && overlays) {
            overlays.style.opacity = '0';
            overlayTimerId = setTimeout(() => {
                renderOverlays(nextVb, true);
                overlays.style.opacity = '1';
                overlayTimerId = null;
            }, 220);
        } else {
            renderOverlays(nextVb, changedLevelOrScope);
            if (overlays) overlays.style.opacity = '1';
        }

        updateControlsUI();
        renderBreadcrumbs();
        renderSidebarList();
        renderInspector();
    };

    const drillToProvince = () => {
        state.level = 'provincia';
        state.activeZone = null;
        state.selectedRegion = null;
        state.selectedPartidoId = null;
        state.ambaFocus = false;
        state.manualZoomFactor = 1;
        hideTooltip();
        triggerTransition({ wave: true });
    };

    const drillToZone = (zona = null) => {
        state.level = 'zona';
        state.activeZone = zona;
        state.selectedRegion = null;
        state.selectedPartidoId = null;
        state.ambaFocus = false;
        state.manualZoomFactor = 1;
        hideTooltip();
        triggerTransition({ wave: true });
    };

    const drillToRegion = (region) => {
        const regObj = REGIONES_SANITARIAS.find(r => r.region === region);
        if (!regObj) return;
        state.level = 'municipios';
        state.activeZone = regObj.zona;
        state.selectedRegion = region;
        state.selectedPartidoId = null;
        state.ambaFocus = false;
        state.manualZoomFactor = 1;
        hideTooltip();
        triggerTransition({ wave: true });
    };

    const drillToMunicipiosMode = () => {
        state.level = 'municipios';
        state.selectedPartidoId = null;
        state.manualZoomFactor = 1;
        // Si ya eligió ZONA 3 (que solo tiene Región XI), acercamos directo a Región XI
        if (state.activeZone === 'ZONA 3' && !state.selectedRegion) {
            state.selectedRegion = 'XI';
        }
        hideTooltip();
        triggerTransition({ wave: true });
    };

    const drillToPartido = (partidoId) => {
        const p = PARTIDO_BY_ID[partidoId];
        if (!p) return;
        state.level = 'municipios';
        state.activeZone = p.z;
        state.selectedRegion = p.r;
        state.selectedPartidoId = state.selectedPartidoId === partidoId ? null : partidoId;
        state.ambaFocus = false;
        state.manualZoomFactor = 1;
        hideTooltip();
        triggerTransition({ wave: true });
    };

    const focusAmba = () => {
        state.level = 'municipios';
        state.activeZone = null;
        state.selectedRegion = null;
        state.selectedPartidoId = null;
        state.ambaFocus = true;
        state.manualZoomFactor = 1;
        hideTooltip();
        triggerTransition({ wave: true });
    };

    // Vuelve un paso atrás en la jerarquía (Municipio -> Región -> Zona -> Provincia)
    const stepBack = () => {
        if (state.selectedPartidoId) {
            state.selectedPartidoId = null;
            state.manualZoomFactor = 1;
            triggerTransition({ wave: false });
            return true;
        }
        if (state.ambaFocus) {
            drillToProvince();
            return true;
        }
        if (state.level === 'municipios' && state.selectedRegion) {
            drillToZone(state.activeZone);
            return true;
        }
        if (state.level === 'municipios') {
            drillToZone(state.activeZone);
            return true;
        }
        if (state.level === 'zona') {
            drillToProvince();
            return true;
        }
        return false;
    };

    // --- UI del Stepper, Tarjetas de Zona y Breadcrumbs ---
    const updateControlsUI = () => {
        const { byZone } = getOrderStats();

        // Stepper superior: 1. Provincia -> 2. Zonas -> 3. Municipios
        document.querySelectorAll('[data-mapa-level-btn]').forEach(btn => {
            const lvl = btn.dataset.mapaLevelBtn;
            const active = state.level === lvl;
            btn.className = active
                ? 'px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-emerald-600 text-white shadow-md shadow-emerald-600/25 cursor-pointer transition-all flex items-center gap-1.5'
                : 'px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer transition-all flex items-center gap-1.5';
        });

        // Tarjetas ZONA I / II / III en panel izquierdo
        document.querySelectorAll('[data-mapa-zone-card]').forEach(card => {
            const z = card.dataset.mapaZoneCard;
            const isSelected = state.activeZone === z;
            const countBadge = card.querySelector('[data-zone-oc-count]');
            if (countBadge) {
                const c = byZone[z] || 0;
                countBadge.textContent = `${c} OC${c === 1 ? '' : 's'}`;
            }

            card.classList.toggle('ring-2', isSelected);
            if (z === 'ZONA 1') card.classList.toggle('ring-emerald-400', isSelected);
            if (z === 'ZONA 2') card.classList.toggle('ring-blue-400', isSelected);
            if (z === 'ZONA 3') card.classList.toggle('ring-purple-400', isSelected);
            card.classList.toggle('opacity-45', Boolean(state.activeZone) && !isSelected);
        });

        // Botón rápido AMBA
        const ambaBtn = document.getElementById('btn-map-quick-amba');
        if (ambaBtn) {
            ambaBtn.classList.toggle('bg-emerald-600', state.ambaFocus);
            ambaBtn.classList.toggle('text-white', state.ambaFocus);
        }
    };

    const renderBreadcrumbs = () => {
        const container = document.getElementById(breadcrumbsId);
        if (!container) return;

        const crumbs = [
            { label: 'Provincia PBA', action: 'provincia', active: state.level === 'provincia' && !state.ambaFocus }
        ];

        if (state.ambaFocus) {
            crumbs.push({ label: 'Zoom AMBA y Gran La Plata', action: 'amba', active: true });
        } else {
            if (state.activeZone) {
                const zp = ZONE_PALETTE[state.activeZone];
                crumbs.push({
                    label: zp ? zp.label : state.activeZone,
                    action: 'zona',
                    active: state.level === 'zona' && !state.selectedRegion
                });
            } else if (state.level === 'zona') {
                crumbs.push({ label: 'Todas las Zonas', action: 'zona', active: true });
            }

            if (state.selectedRegion) {
                crumbs.push({
                    label: `Región ${state.selectedRegion} (Municipios)`,
                    action: 'region',
                    active: !state.selectedPartidoId
                });
            } else if (state.level === 'municipios') {
                crumbs.push({ label: 'Municipios', action: 'municipios', active: true });
            }

            if (state.selectedPartidoId && PARTIDO_BY_ID[state.selectedPartidoId]) {
                crumbs.push({
                    label: PARTIDO_BY_ID[state.selectedPartidoId].n,
                    action: 'partido',
                    active: true
                });
            }
        }

        const canGoBack = state.level !== 'provincia' || state.ambaFocus || Boolean(state.selectedPartidoId);
        const levelHint = state.level === 'provincia'
            ? 'Clic en una Zona para acercar'
            : state.level === 'zona'
                ? 'Clic en una Región para ver sus Municipios'
                : state.selectedPartidoId
                    ? 'Municipio enfocado'
                    : 'Clic en un Municipio para enfocar';

        container.innerHTML = `
            <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-1.5 flex-wrap min-w-0">
                    ${canGoBack ? `
                        <button type="button" id="btn-mapa-step-back" class="h-7 px-2.5 rounded-lg bg-slate-200/80 dark:bg-slate-800 hover:bg-emerald-600 hover:text-white text-slate-700 dark:text-slate-200 text-[10px] font-black uppercase tracking-wider flex items-center gap-1 transition-all cursor-pointer shrink-0">
                            <span class="material-symbols-outlined text-[14px]">arrow_back</span>
                            Volver
                        </button>
                    ` : ''}
                    <nav class="flex items-center gap-1 flex-wrap text-[11px]">
                        ${crumbs.map((c, idx) => `
                            ${idx > 0 ? '<span class="material-symbols-outlined text-[14px] text-slate-400">chevron_right</span>' : ''}
                            <button type="button" data-crumb-action="${c.action}" class="pba-crumb-enter px-2 py-0.5 rounded-md font-black uppercase tracking-wider transition-colors cursor-pointer ${
                                c.active
                                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800'
                            }">${escapeHtml(c.label)}</button>
                        `).join('')}
                    </nav>
                </div>
                <span class="hidden sm:inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    <span class="size-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                    ${levelHint}
                </span>
            </div>
        `;

        document.getElementById('btn-mapa-step-back')?.addEventListener('click', stepBack);
        container.querySelectorAll('[data-crumb-action]').forEach(btn => {
            btn.addEventListener('click', () => {
                const act = btn.dataset.crumbAction;
                if (act === 'provincia') drillToProvince();
                else if (act === 'zona') drillToZone(state.activeZone);
                else if (act === 'region' && state.selectedRegion) drillToRegion(state.selectedRegion);
            });
        });
    };

    // Panel izquierdo sincronizado con el nivel actual (Provincia -> Zonas -> Municipios)
    const renderSidebarList = () => {
        const container = document.getElementById(regionsListId);
        if (!container) return;

        const q = normText(state.searchTerm);
        const { byRegion } = getOrderStats();

        // Si estamos en Nivel Municipios con una Región elegida (y sin búsqueda global) -> mostrar grilla interactiva de sus Municipios
        if (state.level === 'municipios' && state.selectedRegion && !q) {
            const regObj = REGIONES_SANITARIAS.find(r => r.region === state.selectedRegion);
            if (regObj) {
                const zc = getZonaColors(regObj.zona);
                const partidosRegion = PBA_PARTIDOS
                    .filter(p => p.r === regObj.region)
                    .sort((a, b) => a.n.localeCompare(b.n, 'es'));

                container.innerHTML = `
                    <div class="pba-panel-fade space-y-2.5">
                        <div class="p-3 rounded-2xl bg-slate-100/90 dark:bg-black/35 border border-slate-200 dark:border-white/10 flex items-center justify-between gap-2">
                            <div>
                                <div class="flex items-center gap-1.5">
                                    <span class="size-2 rounded-full ${zc.dot}"></span>
                                    <span class="text-xs font-black uppercase text-slate-900 dark:text-white">Región Sanitaria ${regObj.region}</span>
                                </div>
                                <p class="text-[10px] font-bold text-slate-400 mt-0.5">${partidosRegion.length} municipios • Tocá uno para enfocar</p>
                            </div>
                            <button type="button" id="btn-sidebar-back-regions" class="px-2.5 py-1 rounded-lg bg-slate-200/80 dark:bg-slate-800 hover:bg-emerald-600 hover:text-white text-slate-600 dark:text-slate-300 text-[10px] font-black uppercase tracking-wider transition-colors cursor-pointer">
                                Regiones
                            </button>
                        </div>
                        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-1.5">
                            ${partidosRegion.map(p => {
                                const isSel = state.selectedPartidoId === p.id;
                                return `
                                    <button type="button" data-sidebar-partido="${p.id}" class="text-left px-3 py-2 rounded-xl border text-[11px] font-bold transition-all cursor-pointer flex items-center justify-between gap-2 ${
                                        isSel
                                            ? 'bg-emerald-500/20 border-emerald-500 text-emerald-700 dark:text-emerald-300 font-black shadow-sm'
                                            : 'bg-slate-50/90 dark:bg-black/25 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-emerald-500/45 hover:bg-emerald-500/5'
                                    }">
                                        <span class="truncate">${escapeHtml(p.n)}</span>
                                        <span class="material-symbols-outlined text-[14px] ${isSel ? 'text-emerald-500' : 'text-slate-400 opacity-60'}">${isSel ? 'my_location' : 'chevron_right'}</span>
                                    </button>
                                `;
                            }).join('')}
                        </div>
                    </div>
                `;

                document.getElementById('btn-sidebar-back-regions')?.addEventListener('click', () => drillToZone(regObj.zona));

                container.querySelectorAll('[data-sidebar-partido]').forEach(btn => {
                    btn.addEventListener('click', () => drillToPartido(btn.dataset.sidebarPartido));
                    btn.addEventListener('mouseenter', () => {
                        state.hoveredPartidoId = btn.dataset.sidebarPartido;
                        updatePolygonStyles(false);
                    });
                    btn.addEventListener('mouseleave', () => {
                        state.hoveredPartidoId = null;
                        updatePolygonStyles(false);
                    });
                });
                return;
            }
        }

        // Vista de Regiones Sanitarias (filtrada por búsqueda y/o Zona activa)
        const filtered = REGIONES_SANITARIAS.filter(r => {
            if (!q && state.activeZone && r.zona !== state.activeZone) return false;
            if (!q) return true;
            const regNorm = normText(r.region);
            return regNorm === q ||
                `region ${regNorm}`.includes(q) ||
                `region sanitaria ${regNorm}`.includes(q) ||
                normText(r.zona).includes(q) ||
                r.partidos.some(p => normText(p).includes(q));
        });

        if (filtered.length === 0) {
            container.innerHTML = `
                <div class="py-10 text-center text-slate-400">
                    <span class="material-symbols-outlined text-3xl opacity-50 mb-1 block">location_off</span>
                    <p class="text-xs font-bold">No se encontró ningún municipio o región con "${escapeHtml(state.searchTerm)}".</p>
                </div>
            `;
            return;
        }

        container.innerHTML = `<div class="pba-panel-fade space-y-2">${filtered.map(r => {
            const isSelected = state.selectedRegion === r.region;
            const zc = getZonaColors(r.zona);
            const ocCount = byRegion[r.region] || 0;

            // Si hay búsqueda activa, mostramos los municipios coincidentes como botones clicables para volar directo
            const matchedPartidos = q
                ? PBA_PARTIDOS.filter(p => p.r === r.region && normText(p.n).includes(q))
                : [];

            const partidosPreview = r.partidos.map(pName => {
                const hit = q && normText(pName).includes(q);
                return hit
                    ? `<span class="px-1.5 py-0.5 rounded bg-amber-500/25 text-amber-600 dark:text-amber-300 font-black">${escapeHtml(pName)}</span>`
                    : `<span>${escapeHtml(pName)}</span>`;
            }).join(' <span class="opacity-40">•</span> ');

            return `
                <div data-region-card="${r.region}" class="w-full text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
                    isSelected
                        ? 'bg-emerald-500/10 border-emerald-500/50 shadow-md'
                        : 'bg-slate-50/90 dark:bg-black/25 border-slate-200 dark:border-slate-800 hover:border-emerald-500/40'
                }">
                    <div class="flex items-center justify-between gap-2 mb-1.5">
                        <div class="flex items-center gap-2">
                            <span class="size-2 rounded-full ${zc.dot}"></span>
                            <span class="text-xs font-black text-slate-900 dark:text-white uppercase">Región Sanitaria ${r.region}</span>
                        </div>
                        <div class="flex items-center gap-1.5">
                            ${ocCount > 0 ? `<span class="px-1.5 py-0.5 rounded text-[9px] font-black bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300">${ocCount} OC</span>` : ''}
                            <span class="px-2 py-0.5 rounded text-[9px] font-black uppercase border ${zc.badge}">${r.zona}</span>
                        </div>
                    </div>
                    <p class="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">${partidosPreview}</p>
                    ${matchedPartidos.length > 0 ? `
                        <div class="flex flex-wrap gap-1.5 mt-2.5 pt-2 border-t border-slate-200/70 dark:border-white/5">
                            ${matchedPartidos.slice(0, 6).map(mp => `
                                <button type="button" data-fly-partido="${mp.id}" class="px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-emerald-600 text-amber-600 dark:text-amber-300 hover:text-white text-[10px] font-black uppercase tracking-wider flex items-center gap-1 transition-colors cursor-pointer">
                                    <span class="material-symbols-outlined text-[13px]">near_me</span>
                                    Ir a ${escapeHtml(mp.n)}
                                </button>
                            `).join('')}
                        </div>
                    ` : ''}
                </div>
            `;
        }).join('')}</div>`;

        container.querySelectorAll('[data-region-card]').forEach(card => {
            card.addEventListener('click', (e) => {
                if (e.target.closest('[data-fly-partido]')) return;
                drillToRegion(card.dataset.regionCard);
            });
            card.addEventListener('mouseenter', () => {
                state.hoveredRegion = card.dataset.regionCard;
                updatePolygonStyles(false);
            });
            card.addEventListener('mouseleave', () => {
                state.hoveredRegion = null;
                updatePolygonStyles(false);
            });
        });

        container.querySelectorAll('[data-fly-partido]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                drillToPartido(btn.dataset.flyPartido);
            });
        });
    };

    const renderInspector = () => {
        const el = document.getElementById(inspectorId);
        if (!el) return;

        const { byZone, byRegion } = getOrderStats();

        if (state.level === 'provincia' && !state.ambaFocus) {
            el.innerHTML = `
                <div class="flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div class="flex items-center gap-2 text-slate-500 dark:text-slate-400">
                        <span class="material-symbols-outlined text-emerald-500 text-[18px]">touch_app</span>
                        <span>Hacé clic en una <strong>Zona</strong> para acercar a sus Regiones Sanitarias, y luego en una <strong>Región</strong> para explorar cada <strong>Municipio</strong>.</span>
                    </div>
                    <div class="flex items-center gap-3 text-[10px] font-black uppercase tracking-wider text-slate-400">
                        <span class="flex items-center gap-1.5"><span class="size-2.5 rounded-full bg-emerald-500"></span>Zona I</span>
                        <span class="flex items-center gap-1.5"><span class="size-2.5 rounded-full bg-blue-500"></span>Zona II</span>
                        <span class="flex items-center gap-1.5"><span class="size-2.5 rounded-full bg-purple-500"></span>Zona III</span>
                    </div>
                </div>
            `;
            return;
        }

        const regObj = state.selectedRegion ? REGIONES_SANITARIAS.find(r => r.region === state.selectedRegion) : null;
        const partidoObj = state.selectedPartidoId ? PARTIDO_BY_ID[state.selectedPartidoId] : null;
        const targetZone = regObj ? regObj.zona : state.activeZone;
        const zc = getZonaColors(targetZone);
        const zoneOCs = targetZone ? (byZone[targetZone] || 0) : 0;
        const regOCs = regObj ? (byRegion[regObj.region] || 0) : 0;

        el.innerHTML = `
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div class="flex items-center gap-2.5 flex-wrap min-w-0">
                    ${targetZone ? `<span class="px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider border ${zc.badge}">${escapeHtml(targetZone)}</span>` : ''}
                    ${state.ambaFocus ? `<span class="px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">AMBA • 33 Municipios</span>` : ''}
                    ${regObj ? `<span class="text-xs font-black text-slate-900 dark:text-white uppercase">Región Sanitaria ${escapeHtml(regObj.region)}</span>` : ''}
                    ${partidoObj ? `<span class="px-2.5 py-0.5 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/30 text-[11px] font-black">${escapeHtml(partidoObj.n)}</span>` : ''}
                    <span class="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        ${regObj
                            ? `${regObj.partidos.length} municipios • ${regOCs} OC en región`
                            : targetZone
                                ? `${PBA_PARTIDOS.filter(p => p.z === targetZone).length} municipios • ${zoneOCs} OC en ${targetZone}`
                                : 'Hacé clic en cualquier municipio para enfocarlo'}
                    </span>
                </div>
                <div class="flex items-center gap-2 shrink-0 flex-wrap">
                    ${typeof onFilterOrdersByZone === 'function' && targetZone ? `
                        <button type="button" id="btn-mapa-filter-orders" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors">
                            <span class="material-symbols-outlined text-[15px]">filter_alt</span>
                            Ver órdenes de ${escapeHtml(targetZone)} (${zoneOCs})
                        </button>
                    ` : ''}
                    <button type="button" id="btn-mapa-clear-selection" class="px-2.5 py-1.5 rounded-xl bg-slate-200/80 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-[10px] font-black uppercase tracking-wider cursor-pointer transition-colors">
                        Vista Provincia
                    </button>
                </div>
            </div>
        `;

        document.getElementById('btn-mapa-filter-orders')?.addEventListener('click', () => {
            if (typeof onFilterOrdersByZone === 'function' && targetZone) onFilterOrdersByZone(targetZone);
        });
        document.getElementById('btn-mapa-clear-selection')?.addEventListener('click', drillToProvince);
    };

    // --- Tooltip flotante contextual según el nivel ---
    const showTooltip = (evt, partidoName, region, zona) => {
        const tooltip = document.getElementById(tooltipId);
        const stage = document.getElementById(stageContainerId);
        if (!tooltip || !stage) return;

        const { byZone, byRegion } = getOrderStats();
        const zc = getZonaColors(zona);
        const zp = ZONE_PALETTE[zona] || ZONE_PALETTE['ZONA 1'];
        const regObj = REGIONES_SANITARIAS.find(r => r.region === region);
        const regCount = byRegion[region] || 0;
        const zoneCount = byZone[zona] || 0;

        if (state.level === 'provincia') {
            const muniCount = PBA_PARTIDOS.filter(p => p.z === zona).length;
            tooltip.innerHTML = `
                <div class="flex items-center justify-between gap-3 mb-1">
                    <span class="text-xs font-black text-slate-900 dark:text-white">${escapeHtml(zp.label)}</span>
                    <span class="px-1.5 py-0.5 rounded text-[9px] font-black uppercase border ${zc.badge}">Reg. ${escapeHtml(zp.regiones)}</span>
                </div>
                <p class="text-[10px] font-bold text-slate-500 dark:text-slate-400">${muniCount} municipios • ${zoneCount} OC${zoneCount === 1 ? '' : 's'}</p>
                <p class="text-[9px] font-black uppercase tracking-wider text-emerald-500 mt-1.5 pt-1.5 border-t border-slate-200/70 dark:border-white/10">Clic para explorar esta Zona →</p>
            `;
        } else if (state.level === 'zona') {
            tooltip.innerHTML = `
                <div class="flex items-center justify-between gap-3 mb-1">
                    <span class="text-xs font-black text-slate-900 dark:text-white">Región Sanitaria ${escapeHtml(region)}</span>
                    <span class="px-1.5 py-0.5 rounded text-[9px] font-black uppercase border ${zc.badge}">${escapeHtml(zona)}</span>
                </div>
                <p class="text-[10px] font-bold text-slate-500 dark:text-slate-400">${escapeHtml(partidoName)} • ${regObj ? regObj.partidos.length : 0} municipios</p>
                <p class="text-[9px] font-black uppercase tracking-wider text-emerald-500 mt-1.5 pt-1.5 border-t border-slate-200/70 dark:border-white/10">Clic para acercar a Municipios →</p>
            `;
        } else {
            tooltip.innerHTML = `
                <div class="flex items-center justify-between gap-3 mb-1">
                    <span class="text-xs font-black text-slate-900 dark:text-white">${escapeHtml(partidoName)}</span>
                    <span class="px-1.5 py-0.5 rounded text-[9px] font-black uppercase border ${zc.badge}">${escapeHtml(zona)}</span>
                </div>
                <p class="text-[10px] font-bold text-slate-500 dark:text-slate-400">Región Sanitaria ${escapeHtml(region)}</p>
                <div class="flex items-center gap-2 mt-1.5 pt-1.5 border-t border-slate-200/70 dark:border-white/10 text-[10px] font-bold text-slate-500 dark:text-slate-300">
                    <span>Zona: <strong>${zoneCount} OC</strong></span>
                    <span class="opacity-40">•</span>
                    <span>Región: <strong>${regCount} OC</strong></span>
                </div>
            `;
        }

        tooltip.classList.remove('hidden');

        const rect = stage.parentElement ? stage.parentElement.getBoundingClientRect() : stage.getBoundingClientRect();
        const pad = 14;
        let left = evt.clientX - rect.left + pad;
        let top = evt.clientY - rect.top + pad;
        const tw = tooltip.offsetWidth || 220;
        const th = tooltip.offsetHeight || 82;
        if (left + tw > rect.width - 8) left = Math.max(8, evt.clientX - rect.left - tw - pad);
        if (top + th > rect.height - 8) top = Math.max(8, evt.clientY - rect.top - th - pad);
        tooltip.style.left = `${left}px`;
        tooltip.style.top = `${top}px`;
    };

    const hideTooltip = () => {
        document.getElementById(tooltipId)?.classList.add('hidden');
    };

    // Eventos del SVG persistente (enlazados una única vez)
    const bindPersistentSvgEvents = () => {
        const layer = document.getElementById('pba-layer-partidos');
        if (!layer) return;

        layer.querySelectorAll('.pba-partido').forEach(path => {
            path.addEventListener('mouseenter', (e) => {
                const pid = path.dataset.partidoId;
                const reg = path.dataset.region;
                const zona = path.dataset.zona;
                const pname = path.dataset.partidoName;

                state.hoveredPartidoId = pid;
                state.hoveredRegion = reg;
                state.hoveredZone = zona;
                updatePolygonStyles(false);
                showTooltip(e, pname, reg, zona);
            });

            path.addEventListener('mousemove', (e) => {
                showTooltip(e, path.dataset.partidoName, path.dataset.region, path.dataset.zona);
            });

            path.addEventListener('mouseleave', () => {
                state.hoveredPartidoId = null;
                state.hoveredRegion = null;
                state.hoveredZone = null;
                updatePolygonStyles(false);
                hideTooltip();
            });

            path.addEventListener('click', () => {
                const pid = path.dataset.partidoId;
                const reg = path.dataset.region;
                const zona = path.dataset.zona;

                if (state.level === 'provincia') {
                    // Provincia -> Zona (animado)
                    drillToZone(zona);
                } else if (state.level === 'zona') {
                    // Si clickea otra zona atenuada, cambia a esa zona; si clickea en su zona, baja a Municipios de esa Región
                    if (state.activeZone && zona !== state.activeZone) {
                        drillToZone(zona);
                    } else {
                        drillToRegion(reg);
                    }
                } else {
                    // En Municipios: si está en otra región atenuada, vuela a esa región; si no, enfoca el municipio
                    if (state.selectedRegion && reg !== state.selectedRegion && !state.ambaFocus) {
                        drillToRegion(reg);
                    } else {
                        drillToPartido(pid);
                    }
                }
            });
        });

        document.getElementById('pba-layer-amba-box')?.addEventListener('click', (e) => {
            e.stopPropagation();
            focusAmba();
        });

        document.getElementById('btn-map-quick-amba')?.addEventListener('click', () => {
            if (state.ambaFocus) drillToProvince();
            else focusAmba();
        });

        document.getElementById('btn-map-zoom-in')?.addEventListener('click', () => {
            state.manualZoomFactor = Math.min(3.2, state.manualZoomFactor * 1.32);
            const nextVb = getDesiredViewBox();
            animateCameraTo(nextVb, 420);
            setTimeout(() => renderOverlays(nextVb, false), 160);
        });

        document.getElementById('btn-map-zoom-out')?.addEventListener('click', () => {
            state.manualZoomFactor = Math.max(0.75, state.manualZoomFactor / 1.32);
            const nextVb = getDesiredViewBox();
            animateCameraTo(nextVb, 420);
            setTimeout(() => renderOverlays(nextVb, false), 160);
        });

        document.getElementById('btn-map-reset')?.addEventListener('click', drillToProvince);
    };

    const init = () => {
        ensureSvgMounted();

        // Buscador (con Enter para volar directo al primer municipio coincidente)
        const searchInput = document.getElementById(searchInputId);
        const clearBtn = document.getElementById('btn-mapa-clear-search');
        searchInput?.addEventListener('input', (e) => {
            state.searchTerm = e.target.value || '';
            clearBtn?.classList.toggle('hidden', !state.searchTerm);
            updatePolygonStyles(false);
            renderOverlays(targetVb, false);
            renderSidebarList();
        });
        searchInput?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                const m = getSearchMatches();
                if (m.firstPartido) {
                    drillToPartido(m.firstPartido.id);
                } else if (m.matchedRegions.size === 1) {
                    drillToRegion(Array.from(m.matchedRegions)[0]);
                }
            }
        });
        clearBtn?.addEventListener('click', () => {
            if (searchInput) searchInput.value = '';
            state.searchTerm = '';
            clearBtn.classList.add('hidden');
            updatePolygonStyles(false);
            renderOverlays(targetVb, false);
            renderSidebarList();
        });

        // Stepper de niveles: 1. Provincia | 2. Zonas | 3. Municipios
        document.querySelectorAll('[data-mapa-level-btn]').forEach(btn => {
            btn.addEventListener('click', () => {
                const lvl = btn.dataset.mapaLevelBtn;
                if (lvl === 'provincia') {
                    drillToProvince();
                } else if (lvl === 'zona') {
                    drillToZone(state.activeZone);
                } else if (lvl === 'municipios') {
                    drillToMunicipiosMode();
                }
            });
        });

        // Tarjetas clicables de ZONA I / II / III
        document.querySelectorAll('[data-mapa-zone-card]').forEach(card => {
            card.addEventListener('click', () => {
                const z = card.dataset.mapaZoneCard;
                if (state.activeZone === z && state.level === 'zona') {
                    drillToProvince();
                } else {
                    drillToZone(z);
                }
            });
            card.addEventListener('mouseenter', () => {
                if (state.level === 'provincia') {
                    state.hoveredZone = card.dataset.mapaZoneCard;
                    updatePolygonStyles(false);
                }
            });
            card.addEventListener('mouseleave', () => {
                if (state.level === 'provincia') {
                    state.hoveredZone = null;
                    updatePolygonStyles(false);
                }
            });
        });

        // Observar cambios de tema Claro/Oscuro
        const observer = new MutationObserver(() => {
            updatePolygonStyles(false);
            renderOverlays(targetVb, false);
        });
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

        // Recalcular aspecto suavemente si cambia el tamaño de ventana
        window.addEventListener('resize', () => {
            const viewEl = document.getElementById('view-mapa');
            if (viewEl && !viewEl.classList.contains('hidden')) {
                animateCameraTo(getDesiredViewBox(), 260);
            }
        });

        triggerTransition({ immediate: true, wave: false });
    };

    const render = () => {
        ensureSvgMounted();
        // Al abrir la vista Mapa desde oculto, el stage ahora tiene dimensiones reales -> recalcular encuadre suave
        requestAnimationFrame(() => {
            triggerTransition({ immediate: false, wave: true, forceWave: true });
        });
    };

    const setOrders = (orders) => {
        state.orders = Array.isArray(orders) ? orders : [];
        updateControlsUI();
        renderOverlays(targetVb, false);
        renderSidebarList();
        renderInspector();
    };

    return {
        init,
        render,
        setOrders,
        stepBack
    };
}
