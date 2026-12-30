// app.js - Módulo Órdenes de Compra (Ministerio de Salud PBA)
import {
    auth, db, onAuthStateChanged,
    doc, getDoc, setDoc, collection, query, orderBy, onSnapshot,
    addDoc, updateDoc, deleteDoc, serverTimestamp
} from '../../supervisor/js/firebase-config.js';
import {
    OC_ROOT_FOLDER,
    sanitizeSegment,
    uploadFileToOneDrive,
    fetchOneDriveFileBlob,
    deleteOneDriveFile
} from './onedrive-oc.js';
import {
    MINISTERIO_DEFAULTS,
    CATALOGO_RENGLONES,
    ZONAS_RESUMEN,
    getZonaByRegion,
    getRenglonesByZona,
    findRenglonByNumber
} from './ministerio-data.js';
import { createInteractivePbaMap } from './mapa-pba.js?v=2.0';

// --- Hash SHA-256 determinístico en JS puro (funciona en HTTPS, localhost y HTTP LAN) ---
function sha256Hex(ascii) {
    const rightRotate = (value, amount) => (value >>> amount) | (value << (32 - amount));
    const maxWord = Math.pow(2, 32);
    let result = '';
    const words = [];
    const bytes = new TextEncoder().encode(String(ascii));
    const bitLen = bytes.length * 8;

    const hash = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
        0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
    ];
    const k = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
        0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
        0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];

    for (let i = 0; i < bytes.length; i++) {
        words[i >> 2] |= bytes[i] << ((3 - (i % 4)) * 8);
    }
    words[bytes.length >> 2] |= 0x80 << ((3 - (bytes.length % 4)) * 8);
    words[(((bytes.length + 8) >> 6) << 4) + 14] = Math.floor(bitLen / maxWord);
    words[(((bytes.length + 8) >> 6) << 4) + 15] = bitLen >>> 0;

    const w = new Array(64);
    for (let j = 0; j < words.length; j += 16) {
        let a = hash[0], b = hash[1], c = hash[2], d = hash[3];
        let e = hash[4], f = hash[5], g = hash[6], h = hash[7];

        for (let i = 0; i < 64; i++) {
            if (i < 16) {
                w[i] = words[j + i] | 0;
            } else {
                const s0 = rightRotate(w[i - 15], 7) ^ rightRotate(w[i - 15], 18) ^ (w[i - 15] >>> 3);
                const s1 = rightRotate(w[i - 2], 17) ^ rightRotate(w[i - 2], 19) ^ (w[i - 2] >>> 10);
                w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
            }
            const S1 = rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25);
            const ch = (e & f) ^ ((~e) & g);
            const temp1 = (h + S1 + ch + k[i] + w[i]) | 0;
            const S0 = rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22);
            const maj = (a & b) ^ (a & c) ^ (b & c);
            const temp2 = (S0 + maj) | 0;

            h = g; g = f; f = e; e = (d + temp1) | 0;
            d = c; c = b; b = a; a = (temp1 + temp2) | 0;
        }
        hash[0] = (hash[0] + a) | 0; hash[1] = (hash[1] + b) | 0;
        hash[2] = (hash[2] + c) | 0; hash[3] = (hash[3] + d) | 0;
        hash[4] = (hash[4] + e) | 0; hash[5] = (hash[5] + f) | 0;
        hash[6] = (hash[6] + g) | 0; hash[7] = (hash[7] + h) | 0;
    }

    for (let i = 0; i < hash.length; i++) {
        result += (hash[i] >>> 0).toString(16).padStart(8, '0');
    }
    return result;
}

const PASS_SALT = 'villalba_oc_facturacion_v1::';
const hashBillingPassword = (plain) => sha256Hex(PASS_SALT + String(plain || ''));
const DEFAULT_BILLING_PASS = '1234';
const DEFAULT_BILLING_HASH = hashBillingPassword(DEFAULT_BILLING_PASS);
const SESSION_UNLOCK_KEY = 'oc_fact_unlock_hash_v1';
const CONFIG_DOC_PATH = ['system', 'ordenes_compra_config'];

// --- Estado global ---
let currentUser = null;
let currentUserName = 'Usuario';
let isAdmin = false; // Supervisor/Admin ve todo; Operario solo ve lo suyo. NUNCA se expone el rol al operario en la UI.

let allOrders = [];
let selectedOrderId = null;
let activeView = 'ordenes'; // 'ordenes' | 'mapa' | 'facturacion' | 'config'
let activeFactTab = 'resumen'; // 'resumen' | 'detalle' | 'cupos'

let filterEstado = 'todos';
let filterZona = 'todas';
let filterCupoZona = 'todas';
let searchTerm = '';

// Filtros internos de Facturación por OC
let factDetalleSearch = '';
let factDetalleZona = 'todas';
let factDetalleEstado = 'todos';

let unsubscribeOrders = null;
let unsubscribeConfig = null;
let currentViewerBlobUrl = null;
let pbaMapController = null;

// Estado de configuración (sincronizado con Firestore system/ordenes_compra_config)
let moduleConfig = {
    facturacionPassHash: DEFAULT_BILLING_HASH,
    isDefaultPassword: true,
    rememberSession: true,
    showFactBtnToAll: true,
    defaultProceso: MINISTERIO_DEFAULTS.proceso,
    defaultExpediente: MINISTERIO_DEFAULTS.expediente,
    defaultSuc: MINISTERIO_DEFAULTS.suc,
    passUpdatedBy: '',
    passUpdatedAt: ''
};
let facturacionUnlocked = false;

// Drafts de renglones dentro de modales
let ocRenglonesDraft = [];
let ocRenglonesDirty = false;
let remitoRenglonesDraft = [];

const syncOcModalMontoVisibility = () => {
    const unlocked = isFacturacionUnlocked();
    const editBox = document.getElementById('oc-monto-editable-box');
    const lockedBox = document.getElementById('oc-monto-locked-box');
    if (editBox) editBox.classList.toggle('hidden', !unlocked);
    if (lockedBox) lockedBox.classList.toggle('hidden', unlocked);
    return unlocked;
};

// --- Helpers ---
const showToast = (message, type = 'success') => {
    const toast = document.getElementById('toast');
    const icon = document.getElementById('toast-icon');
    const text = document.getElementById('toast-text');
    if (!toast || !icon || !text) return;

    toast.className = 'fixed bottom-6 right-6 z-[200] px-5 py-3.5 rounded-2xl shadow-2xl flex items-center gap-2.5 text-xs font-black uppercase tracking-wider transform transition-all duration-300 pointer-events-none';
    if (type === 'error') {
        toast.classList.add('bg-rose-600', 'text-white');
        icon.textContent = 'error';
    } else if (type === 'info') {
        toast.classList.add('bg-blue-600', 'text-white');
        icon.textContent = 'sync';
    } else {
        toast.classList.add('bg-emerald-600', 'text-white');
        icon.textContent = 'check_circle';
    }
    text.textContent = message;

    requestAnimationFrame(() => {
        toast.classList.remove('translate-y-24', 'opacity-0');
    });

    clearTimeout(window._ocToastTimer);
    window._ocToastTimer = setTimeout(() => {
        toast.classList.add('translate-y-24', 'opacity-0');
    }, 3600);
};

const openModal = (id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove('hidden');
    el.classList.add('flex');
};

const closeModal = (id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.add('hidden');
    el.classList.remove('flex');
};

const formatDateShort = (dateStr) => {
    if (!dateStr) return '-';
    const parts = String(dateStr).split('-');
    if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
    return dateStr;
};

const MONTH_SHORT_ES = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];
const formatMonthTag = (dateStr) => {
    if (!dateStr) return '';
    const parts = String(dateStr).split('-');
    if (parts.length >= 2) {
        const m = parseInt(parts[1], 10);
        if (m >= 1 && m <= 12) return `${MONTH_SHORT_ES[m - 1]} ${parts[0]}`;
    }
    return '';
};

const formatDateTimeAR = (isoStr) => {
    if (!isoStr) return '';
    try {
        const d = new Date(isoStr);
        if (Number.isNaN(d.getTime())) return '';
        return d.toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' });
    } catch (_) {
        return '';
    }
};

const formatCurrency = (val) => {
    const num = Number(val) || 0;
    return '$ ' + num.toLocaleString('es-AR', { maximumFractionDigits: 0 });
};

const formatCurrencyCompact = (val) => {
    const num = Number(val) || 0;
    if (Math.abs(num) >= 1_000_000_000) return `$ ${(num / 1_000_000_000).toFixed(2)}B`;
    if (Math.abs(num) >= 1_000_000) return `$ ${(num / 1_000_000).toFixed(1)}M`;
    return formatCurrency(num);
};

const formatBytes = (bytes) => {
    const b = Number(bytes) || 0;
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
    return `${(b / (1024 * 1024)).toFixed(2)} MB`;
};

const escapeHtml = (str) => String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const getEstadoBadgeClass = (estado) => {
    switch (estado) {
        case 'Completa':
            return 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30';
        case 'Parcial':
            return 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30';
        case 'Cerrada':
            return 'bg-slate-500/15 text-slate-500 dark:text-slate-400 border-slate-500/30';
        default:
            return 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30';
    }
};

const getZonaBadgeClass = (zona) => {
    if (zona === 'ZONA 1') return 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30';
    if (zona === 'ZONA 2') return 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30';
    if (zona === 'ZONA 3') return 'bg-purple-500/15 text-purple-600 dark:text-purple-400 border-purple-500/30';
    return 'bg-slate-200/70 dark:bg-slate-800 text-slate-400 border-slate-300 dark:border-slate-700';
};

const getFileIconInfo = (mimeType = '', fileName = '') => {
    const lower = String(fileName).toLowerCase();
    if (mimeType.includes('pdf') || lower.endsWith('.pdf')) {
        return { icon: 'picture_as_pdf', color: 'text-rose-500 bg-rose-500/10' };
    }
    if (mimeType.startsWith('image/') || /\.(png|jpg|jpeg|webp|gif)$/.test(lower)) {
        return { icon: 'image', color: 'text-sky-500 bg-sky-500/10' };
    }
    if (/\.(xls|xlsx|csv)$/.test(lower)) {
        return { icon: 'table_chart', color: 'text-emerald-500 bg-emerald-500/10' };
    }
    return { icon: 'description', color: 'text-indigo-500 bg-indigo-500/10' };
};

/**
 * Filtra remitos visibles para el usuario actual en la vista principal:
 * - Admin/Supervisor ve todos.
 * - Operario solo ve los remitos que él mismo subió (o aquellos que contienen documentos subidos por él).
 */
const getVisibleRemitosForOrder = (order) => {
    const remitos = Array.isArray(order?.remitos) ? order.remitos : [];
    if (isAdmin) return remitos;
    const uid = currentUser?.uid;
    if (!uid) return [];
    return remitos
        .filter(r => r.creadoPorUid === uid || (Array.isArray(r.documentos) && r.documentos.some(d => d.uploadedByUid === uid)))
        .map(r => ({
            ...r,
            documentos: (Array.isArray(r.documentos) ? r.documentos : []).filter(d => d.uploadedByUid === uid)
        }));
};

// --- Seguridad / Desbloqueo del Dashboard de Facturación ---
const isFacturacionUnlocked = () => {
    if (facturacionUnlocked) return true;
    if (moduleConfig.rememberSession) {
        try {
            const saved = sessionStorage.getItem(SESSION_UNLOCK_KEY);
            if (saved && saved === moduleConfig.facturacionPassHash) {
                facturacionUnlocked = true;
                return true;
            }
        } catch (_) {}
    }
    return false;
};

const updateFacturacionLockUI = () => {
    const lockIcon = document.getElementById('facturacion-lock-icon');
    const btnOpen = document.getElementById('btn-open-facturacion');
    const unlocked = isFacturacionUnlocked();

    if (lockIcon) {
        lockIcon.textContent = unlocked ? 'lock_open' : 'lock';
    }
    if (btnOpen) {
        const shouldShow = isAdmin || moduleConfig.showFactBtnToAll !== false;
        btnOpen.classList.toggle('hidden', !shouldShow);
        btnOpen.classList.toggle('flex', shouldShow);
    }
};

const lockFacturacion = (notify = true) => {
    facturacionUnlocked = false;
    try {
        sessionStorage.removeItem(SESSION_UNLOCK_KEY);
    } catch (_) {}
    updateFacturacionLockUI();
    if (activeView === 'facturacion') {
        switchView('ordenes');
    }
    if (notify) showToast('Dashboard de Facturación bloqueado', 'info');
};

const requestFacturacionAccess = () => {
    if (!isAdmin && moduleConfig.showFactBtnToAll === false) return;
    if (isFacturacionUnlocked()) {
        switchView('facturacion');
        return;
    }

    const input = document.getElementById('input-facturacion-pass');
    const errEl = document.getElementById('facturacion-auth-error');
    if (input) {
        input.value = '';
        input.type = 'password';
    }
    errEl?.classList.add('hidden');
    openModal('modal-facturacion-auth');
    setTimeout(() => input?.focus(), 60);
};

// --- Navegación entre vistas ---
const switchView = (viewName) => {
    if (viewName === 'config' && !isAdmin) return;
    if (viewName === 'facturacion' && !isFacturacionUnlocked()) {
        requestFacturacionAccess();
        return;
    }

    // Si salimos de Facturación y no está activado "recordar sesión", re-bloquear
    if (activeView === 'facturacion' && viewName !== 'facturacion' && !moduleConfig.rememberSession) {
        facturacionUnlocked = false;
        try { sessionStorage.removeItem(SESSION_UNLOCK_KEY); } catch (_) {}
        updateFacturacionLockUI();
    }

    activeView = viewName;

    const mapViews = {
        ordenes: 'view-ordenes',
        mapa: 'view-mapa',
        facturacion: 'view-facturacion',
        config: 'view-supervisor-config'
    };

    Object.entries(mapViews).forEach(([key, id]) => {
        const el = document.getElementById(id);
        if (!el) return;
        const active = key === viewName;
        el.classList.toggle('hidden', !active);
        el.classList.toggle('flex', active);
    });

    // Marcar botón de configuración si estamos en config
    const btnCfg = document.getElementById('btn-supervisor-config');
    if (btnCfg && isAdmin) {
        btnCfg.classList.toggle('bg-indigo-600', viewName === 'config');
        btnCfg.classList.toggle('text-white', viewName === 'config');
    }

    if (viewName === 'mapa' && pbaMapController) {
        pbaMapController.render();
    }
    if (viewName === 'facturacion') {
        renderFacturacionDashboard();
    }
    if (viewName === 'config' && isAdmin) {
        renderSupervisorConfigUI();
    }
};

const switchFactTab = (tabName) => {
    activeFactTab = tabName;
    ['resumen', 'detalle', 'cupos'].forEach(t => {
        const el = document.getElementById(`fact-subview-${t}`);
        if (!el) return;
        el.classList.toggle('hidden', t !== tabName);
        el.classList.toggle('flex', t === tabName);
    });

    document.querySelectorAll('.fact-tab-btn').forEach(btn => {
        const active = btn.dataset.factTab === tabName;
        btn.className = active
            ? 'fact-tab-btn px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-indigo-600 text-white shadow-sm cursor-pointer transition-all'
            : 'fact-tab-btn px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer transition-all';
    });

    renderFacturacionDashboard();
};

// --- Drawer de Detalle de Orden ---
const openOrderDrawer = (orderId) => {
    selectedOrderId = orderId;
    const order = allOrders.find(o => o.id === orderId);
    if (!order) return;

    const drawer = document.getElementById('drawer-oc-detail');
    const sub = document.getElementById('drawer-oc-subtitle');
    if (sub) sub.textContent = `Orden ${order.numero || ''}`;
    drawer?.classList.remove('hidden');
    document.body.classList.add('overflow-hidden');
    renderOrderDetail();
};

const closeOrderDrawer = () => {
    document.getElementById('drawer-oc-detail')?.classList.add('hidden');
    document.body.classList.remove('overflow-hidden');
};

// --- Visor / Descarga ---
const closeViewer = () => {
    closeModal('modal-viewer');
    const body = document.getElementById('viewer-body');
    if (body) body.innerHTML = '';
    if (currentViewerBlobUrl) {
        URL.revokeObjectURL(currentViewerBlobUrl);
        currentViewerBlobUrl = null;
    }
};

const openStaticImageViewer = (src, title) => {
    const titleEl = document.getElementById('viewer-title');
    const bodyEl = document.getElementById('viewer-body');
    const dlBtn = document.getElementById('viewer-download-btn');
    if (!titleEl || !bodyEl || !dlBtn) return;

    titleEl.textContent = title;
    dlBtn.href = src;
    dlBtn.download = title.replace(/\s+/g, '_') + '.webp';
    bodyEl.innerHTML = `<img src="${escapeHtml(src)}" alt="${escapeHtml(title)}" class="max-w-full max-h-full object-contain p-4 bg-white rounded-xl">`;
    openModal('modal-viewer');
};

const openFileDocument = async (fileMeta, forceDownload = false) => {
    if (!fileMeta || (!fileMeta.oneDriveId && !fileMeta.oneDrivePath)) {
        showToast('El archivo no está disponible.', 'error');
        return;
    }

    const fileName = fileMeta.fileName || fileMeta.name || 'documento';
    const mime = (fileMeta.mimeType || '').toLowerCase();
    const isPdf = mime.includes('pdf') || fileName.toLowerCase().endsWith('.pdf');
    const isImage = mime.startsWith('image/') || /\.(png|jpg|jpeg|webp|gif)$/.test(fileName.toLowerCase());

    if (!forceDownload && (isPdf || isImage)) {
        const titleEl = document.getElementById('viewer-title');
        const bodyEl = document.getElementById('viewer-body');
        const dlBtn = document.getElementById('viewer-download-btn');

        titleEl.textContent = fileName;
        bodyEl.innerHTML = `
            <div class="flex flex-col items-center justify-center gap-3 text-slate-400">
                <span class="material-symbols-outlined text-4xl animate-spin text-emerald-500">sync</span>
                <p class="text-xs font-black uppercase tracking-widest">Cargando archivo...</p>
            </div>
        `;
        dlBtn.href = '#';
        openModal('modal-viewer');

        try {
            const rawBlob = await fetchOneDriveFileBlob(fileMeta.oneDriveId, fileMeta.oneDrivePath);
            const typedBlob = isPdf ? new Blob([rawBlob], { type: 'application/pdf' }) : rawBlob;

            if (currentViewerBlobUrl) URL.revokeObjectURL(currentViewerBlobUrl);
            currentViewerBlobUrl = URL.createObjectURL(typedBlob);

            dlBtn.href = currentViewerBlobUrl;
            dlBtn.download = fileName;

            if (isPdf) {
                bodyEl.innerHTML = `<iframe src="${currentViewerBlobUrl}" class="w-full h-full border-0 bg-white"></iframe>`;
            } else {
                bodyEl.innerHTML = `<img src="${currentViewerBlobUrl}" alt="${escapeHtml(fileName)}" class="max-w-full max-h-full object-contain p-4">`;
            }
        } catch (err) {
            console.error(err);
            bodyEl.innerHTML = `
                <div class="p-8 text-center text-rose-500">
                    <span class="material-symbols-outlined text-4xl mb-2 block">error</span>
                    <p class="text-xs font-black uppercase tracking-widest">No se pudo cargar la vista previa</p>
                    <p class="text-xs text-slate-400 mt-1">${escapeHtml(err.message)}</p>
                </div>
            `;
        }
    } else {
        showToast('Descargando archivo...', 'info');
        try {
            const blob = await fetchOneDriveFileBlob(fileMeta.oneDriveId, fileMeta.oneDrivePath);
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = fileName;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 5000);
            showToast('Descarga iniciada');
        } catch (err) {
            console.error(err);
            showToast('Error al descargar archivo', 'error');
        }
    }
};

// --- KPIs (Vista Principal) ---
const updateKPIs = () => {
    const total = allOrders.length;
    const pendientes = allOrders.filter(o => o.estado === 'Pendiente' || o.estado === 'Parcial').length;

    document.getElementById('kpi-total-oc').textContent = total;
    document.getElementById('kpi-pendientes').textContent = pendientes;

    const kpi3Label = document.getElementById('kpi-3-label');
    const kpi3Value = document.getElementById('kpi-3-value');
    const kpi3Icon = document.getElementById('kpi-3-icon');
    const kpi4Label = document.getElementById('kpi-4-label');
    const kpi4Value = document.getElementById('kpi-4-value');

    if (isAdmin) {
        const completas = allOrders.filter(o => o.estado === 'Completa' || o.estado === 'Cerrada').length;
        const totalRemitos = allOrders.reduce((acc, o) => acc + (Array.isArray(o.remitos) ? o.remitos.length : 0), 0);
        kpi3Label.textContent = 'Completas / Cerradas';
        kpi3Value.textContent = completas;
        kpi3Icon.textContent = 'task_alt';
        kpi4Label.textContent = 'Remitos Cargados';
        kpi4Value.textContent = totalRemitos;
    } else {
        const myRemitos = allOrders.reduce((acc, o) => acc + getVisibleRemitosForOrder(o).length, 0);
        const myDocs = allOrders.reduce((acc, o) => acc + getVisibleRemitosForOrder(o).reduce((s, r) => s + (r.documentos?.length || 0), 0), 0);
        kpi3Label.textContent = 'Mis Documentos';
        kpi3Value.textContent = myDocs;
        kpi3Icon.textContent = 'description';
        kpi4Label.textContent = 'Mis Remitos';
        kpi4Value.textContent = myRemitos;
    }
};

// --- Listado por Líneas (Tabla) ---
const getFilteredOrders = () => {
    const term = searchTerm.trim().toLowerCase();
    return allOrders.filter(order => {
        if (filterEstado !== 'todos' && (order.estado || 'Pendiente') !== filterEstado) return false;
        if (filterZona === 'sin_zona' && order.zona) return false;
        if (filterZona !== 'todas' && filterZona !== 'sin_zona' && order.zona !== filterZona) return false;
        if (!term) return true;

        const renglonesMatch = (Array.isArray(order.renglones) ? order.renglones : []).some(r =>
            String(r.renglon || '').includes(term) ||
            (r.producto || '').toLowerCase().includes(term)
        );
        if (renglonesMatch) return true;

        const inOrder =
            (order.numero || '').toLowerCase().includes(term) ||
            (order.unidadEjecutora || order.proveedor || '').toLowerCase().includes(term) ||
            (order.proceso || '').toLowerCase().includes(term) ||
            (order.expediente || '').toLowerCase().includes(term) ||
            (order.zona || '').toLowerCase().includes(term) ||
            (order.regionSanitaria || '').toLowerCase().includes(term) ||
            (order.suc || '').toLowerCase().includes(term) ||
            (order.nPrd || '').toLowerCase().includes(term) ||
            (order.observaciones || '').toLowerCase().includes(term);

        if (inOrder) return true;

        const visibleRemitos = getVisibleRemitosForOrder(order);
        return visibleRemitos.some(r =>
            (r.numero || '').toLowerCase().includes(term) ||
            (r.factura || '').toLowerCase().includes(term) ||
            (r.nPrd || '').toLowerCase().includes(term) ||
            (r.observaciones || '').toLowerCase().includes(term) ||
            (Array.isArray(r.documentos) && r.documentos.some(d =>
                (d.tipo || '').toLowerCase().includes(term) ||
                (d.descripcion || '').toLowerCase().includes(term) ||
                (d.fileName || '').toLowerCase().includes(term)
            ))
        );
    });
};

const renderOrderTable = () => {
    const tbody = document.getElementById('oc-table-tbody');
    const countText = document.getElementById('oc-list-count-text');
    const clearBtn = document.getElementById('btn-clear-oc-filters');
    if (!tbody) return;

    const filtered = getFilteredOrders();
    const hasFilters = Boolean(searchTerm.trim() || filterZona !== 'todas' || filterEstado !== 'todos');

    if (countText) {
        countText.textContent = `Mostrando ${filtered.length} de ${allOrders.length} ${allOrders.length === 1 ? 'orden' : 'órdenes'}`;
    }
    clearBtn?.classList.toggle('hidden', !hasFilters);

    const colSpan = 7;

    if (filtered.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="${colSpan}" class="py-16 px-4 text-center text-slate-400">
                    <span class="material-symbols-outlined text-4xl opacity-45 mb-2 block">inventory_2</span>
                    <p class="text-xs font-black uppercase tracking-widest text-slate-500 dark:text-slate-300">No hay órdenes que coincidan con el filtro</p>
                    <p class="text-[11px] text-slate-400 mt-1">${hasFilters ? 'Probá ajustando o limpiando los filtros de búsqueda.' : 'Todavía no hay órdenes de compra cargadas.'}</p>
                </td>
            </tr>
        `;
        return;
    }

    tbody.innerHTML = filtered.map(order => {
        const visibleRemitos = getVisibleRemitosForOrder(order);
        const totalDocs = visibleRemitos.reduce((sum, r) => sum + (Array.isArray(r.documentos) ? r.documentos.length : 0), 0);
        const estado = order.estado || 'Pendiente';
        const hasPdf = Boolean(order.pdfOrden && (order.pdfOrden.oneDriveId || order.pdfOrden.oneDrivePath));
        const unidad = order.unidadEjecutora || order.proveedor || 'Sin unidad ejecutora';
        const renglones = Array.isArray(order.renglones) ? order.renglones : [];
        const totalUnidades = renglones.reduce((s, r) => s + (Number(r.cantidad) || 0), 0);
        const monthTag = formatMonthTag(order.fecha);

        // Resumen compacto de renglones (estilo líneas auditadas)
        const renglonesSummary = renglones.length > 0
            ? renglones.slice(0, 3).map(r => `${Number(r.cantidad) || 0}u Reng. #${r.renglon} (${String(r.producto || '').slice(0, 34)}${(r.producto || '').length > 34 ? '…' : ''})`).join(' | ')
              + (renglones.length > 3 ? ` | +${renglones.length - 3} más` : '')
            : (order.observaciones || '');

        // Chips de remitos / facturas vinculados
        const chips = [];
        visibleRemitos.slice(0, 3).forEach(rem => {
            const rtoLabel = /^RTO\b/i.test(rem.numero || '') ? rem.numero : `RTO ${rem.numero}`;
            chips.push(`<span class="inline-flex items-center whitespace-nowrap px-2 py-0.5 rounded-md text-[10px] font-mono font-black bg-blue-500/15 text-blue-600 dark:text-blue-300 border border-blue-500/25">${escapeHtml(rtoLabel)}</span>`);
            if (rem.factura) {
                const fcLabel = /^FC[\s-]/i.test(rem.factura) ? rem.factura : `FC ${rem.factura}`;
                chips.push(`<span class="inline-flex items-center whitespace-nowrap px-2 py-0.5 rounded-md text-[10px] font-mono font-black bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/25">${escapeHtml(fcLabel)}</span>`);
            }
        });
        if (visibleRemitos.length > 3) {
            chips.push(`<span class="inline-flex items-center whitespace-nowrap px-2 py-0.5 rounded-md text-[10px] font-black bg-slate-200/80 dark:bg-slate-800 text-slate-500 dark:text-slate-300">+${visibleRemitos.length - 3} rem.</span>`);
        }
        if (totalDocs > 0) {
            chips.push(`<span class="inline-flex items-center whitespace-nowrap px-2 py-0.5 rounded-md text-[10px] font-black bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border border-indigo-500/25">${totalDocs} doc${totalDocs === 1 ? '' : 's'}</span>`);
        }
        const remitosColHtml = chips.length > 0
            ? `<div class="flex flex-wrap gap-1">${chips.join('')}</div>`
            : `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-200/60 dark:bg-slate-800/80 text-slate-400">Sin remitos</span>`;

        return `
            <tr data-row-order-id="${order.id}" class="oc-table-row group hover:bg-emerald-500/[0.05] dark:hover:bg-white/[0.03] transition-colors cursor-pointer">
                <!-- Fecha -->
                <td class="py-3.5 px-4 align-top whitespace-nowrap">
                    <p class="font-mono text-xs font-bold text-slate-800 dark:text-slate-200">${formatDateShort(order.fecha)}</p>
                    ${monthTag ? `<p class="text-[10px] font-black uppercase tracking-wider text-slate-400 mt-0.5">${monthTag}</p>` : ''}
                </td>

                <!-- N° Orden / SUC -->
                <td class="py-3.5 px-4 align-top whitespace-nowrap">
                    <p class="font-mono text-[13px] font-black text-slate-900 dark:text-white tracking-wider group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">${escapeHtml(order.numero)}</p>
                    <div class="flex items-center gap-1.5 mt-1 flex-wrap">
                        ${order.suc ? `<span class="px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300">SUC: ${escapeHtml(order.suc)}</span>` : ''}
                        ${order.nPrd ? `<span class="px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-slate-200/80 dark:bg-slate-800 text-slate-500 dark:text-slate-400">PRD: ${escapeHtml(order.nPrd)}</span>` : ''}
                    </div>
                </td>

                <!-- Unidad Ejecutora / Renglones -->
                <td class="py-3.5 px-4 align-top">
                    <p class="text-xs font-black text-slate-800 dark:text-slate-100 leading-snug">${escapeHtml(unidad)}</p>
                    <div class="flex items-center gap-1.5 mt-1 flex-wrap">
                        ${renglones.length > 0 ? `<span class="px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">${renglones.length} reng. • ${totalUnidades} uds</span>` : ''}
                        ${order.proceso ? `<span class="text-[10px] font-mono text-slate-400">${escapeHtml(order.proceso)}</span>` : ''}
                    </div>
                    ${renglonesSummary ? `<p class="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2 leading-relaxed">${escapeHtml(renglonesSummary)}</p>` : ''}
                </td>

                <!-- Zona / Región -->
                <td class="py-3.5 px-4 align-top whitespace-nowrap">
                    ${order.zona
                        ? `<span class="inline-flex px-2 py-0.5 rounded-md text-[10px] font-black uppercase border ${getZonaBadgeClass(order.zona)}">${escapeHtml(order.zona)}</span>`
                        : `<span class="inline-flex px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-200/70 dark:bg-slate-800 text-slate-400">Sin zona</span>`
                    }
                    ${order.regionSanitaria ? `<p class="text-[10px] font-bold text-slate-400 mt-1">Región ${escapeHtml(order.regionSanitaria)}</p>` : ''}
                </td>

                <!-- Estado -->
                <td class="py-3.5 px-4 align-top whitespace-nowrap">
                    <span class="inline-flex px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider border ${getEstadoBadgeClass(estado)}">${escapeHtml(estado)}</span>
                </td>

                <!-- Remitos / Facturas -->
                <td class="py-3.5 px-4 align-top">
                    ${remitosColHtml}
                </td>

                <!-- Acciones -->
                <td class="py-3.5 px-4 align-top text-right whitespace-nowrap">
                    <div class="inline-flex items-center justify-end gap-1.5">
                        ${hasPdf ? `
                            <button type="button" data-quick-pdf="${order.id}" class="px-2.5 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-600 text-rose-600 dark:text-rose-400 hover:text-white border border-rose-500/25 text-[10px] font-black uppercase tracking-wider flex items-center gap-1 transition-all cursor-pointer" title="Ver PDF de la Orden">
                                <span class="material-symbols-outlined text-[14px]">picture_as_pdf</span>
                                PDF
                            </button>
                        ` : ''}
                        <button type="button" data-open-detail="${order.id}" class="px-3 py-1.5 rounded-xl bg-blue-500/15 hover:bg-villalba-blue text-blue-600 dark:text-blue-400 hover:text-white border border-blue-500/25 text-[10px] font-black uppercase tracking-wider flex items-center gap-1 transition-all cursor-pointer">
                            <span class="material-symbols-outlined text-[14px]">visibility</span>
                            Ver Detalle
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');

    tbody.querySelectorAll('.oc-table-row').forEach(tr => {
        tr.addEventListener('click', (e) => {
            if (e.target.closest('button, a')) return;
            openOrderDrawer(tr.dataset.rowOrderId);
        });
    });

    tbody.querySelectorAll('[data-open-detail]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            openOrderDrawer(btn.dataset.openDetail);
        });
    });

    tbody.querySelectorAll('[data-quick-pdf]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const order = allOrders.find(o => o.id === btn.dataset.quickPdf);
            if (order?.pdfOrden) openFileDocument(order.pdfOrden, false);
        });
    });
};

// --- Detalle de Orden de Compra (dentro del Drawer Deslizable) ---
const renderOrderDetail = () => {
    const contentEl = document.getElementById('oc-detail-content');
    const drawer = document.getElementById('drawer-oc-detail');
    if (!contentEl) return;

    const order = allOrders.find(o => o.id === selectedOrderId);
    if (!order) {
        if (drawer && !drawer.classList.contains('hidden')) closeOrderDrawer();
        contentEl.innerHTML = '';
        return;
    }

    const sub = document.getElementById('drawer-oc-subtitle');
    if (sub) sub.textContent = `Orden ${order.numero || ''}`;

    const estado = order.estado || 'Pendiente';
    const visibleRemitos = getVisibleRemitosForOrder(order);
    const hasPdf = Boolean(order.pdfOrden && (order.pdfOrden.oneDriveId || order.pdfOrden.oneDrivePath));
    const unidad = order.unidadEjecutora || order.proveedor || 'Sin unidad ejecutora';
    const renglonesOC = Array.isArray(order.renglones) ? order.renglones : [];

    const adminOrderControls = isAdmin ? `
        <div class="flex items-center gap-2 shrink-0">
            <select id="detail-estado-select" class="h-9 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-black uppercase tracking-wider text-slate-800 dark:text-white outline-none cursor-pointer">
                <option value="Pendiente" ${estado === 'Pendiente' ? 'selected' : ''}>Pendiente</option>
                <option value="Parcial" ${estado === 'Parcial' ? 'selected' : ''}>Parcial</option>
                <option value="Completa" ${estado === 'Completa' ? 'selected' : ''}>Completa</option>
                <option value="Cerrada" ${estado === 'Cerrada' ? 'selected' : ''}>Cerrada</option>
            </select>
            <button type="button" id="btn-edit-oc" class="size-9 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-blue-500 hover:text-white text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors cursor-pointer" title="Editar orden">
                <span class="material-symbols-outlined text-[18px]">edit</span>
            </button>
            <button type="button" id="btn-delete-oc" class="size-9 rounded-xl bg-rose-500/10 hover:bg-rose-500 text-rose-500 hover:text-white flex items-center justify-center transition-colors cursor-pointer" title="Eliminar orden">
                <span class="material-symbols-outlined text-[18px]">delete</span>
            </button>
        </div>
    ` : `
        <span class="px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-widest border ${getEstadoBadgeClass(estado)} shrink-0">${escapeHtml(estado)}</span>
    `;

    const metaCards = `
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div class="p-3 rounded-xl bg-slate-50 dark:bg-black/25 border border-slate-200/70 dark:border-slate-800">
                <p class="text-[9px] font-black uppercase tracking-widest text-slate-400">Proceso / Expediente</p>
                <p class="text-[11px] font-black text-slate-800 dark:text-slate-100 mt-0.5 truncate">${escapeHtml(order.proceso || '-')}</p>
                <p class="text-[9px] font-mono text-slate-400 truncate mt-0.5" title="${escapeHtml(order.expediente || '')}">${escapeHtml(order.expediente || '-')}</p>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 dark:bg-black/25 border border-slate-200/70 dark:border-slate-800">
                <p class="text-[9px] font-black uppercase tracking-widest text-slate-400">Zona / Región</p>
                <p class="text-xs font-black text-slate-800 dark:text-slate-100 mt-0.5">${escapeHtml(order.zona || 'Sin asignar')}</p>
                <p class="text-[10px] font-bold text-slate-400 mt-0.5">${order.regionSanitaria ? `Región Sanitaria ${escapeHtml(order.regionSanitaria)}` : '-'}</p>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 dark:bg-black/25 border border-slate-200/70 dark:border-slate-800">
                <p class="text-[9px] font-black uppercase tracking-widest text-slate-400">SUC / N° PRD</p>
                <p class="text-xs font-black text-slate-800 dark:text-slate-100 mt-0.5">${escapeHtml(order.suc || '-')}</p>
                <p class="text-[10px] font-bold text-slate-400 mt-0.5">PRD: ${escapeHtml(order.nPrd || '-')}</p>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 dark:bg-black/25 border border-slate-200/70 dark:border-slate-800">
                <p class="text-[9px] font-black uppercase tracking-widest text-slate-400">Fecha OC</p>
                <p class="text-xs font-black text-slate-800 dark:text-slate-100 mt-1">${formatDateShort(order.fecha)}</p>
            </div>
        </div>
    `;

    const renglonesOCSection = renglonesOC.length > 0 ? `
        <div>
            <h3 class="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 mb-2">Renglones Pedidos en esta OC (${renglonesOC.length})</h3>
            <div class="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                <table class="w-full text-left border-collapse text-xs">
                    <thead class="bg-slate-100 dark:bg-slate-900/80 text-[9px] font-black uppercase tracking-wider text-slate-500">
                        <tr>
                            <th class="py-2 px-3">Renglón</th>
                            <th class="py-2 px-3">Producto</th>
                            <th class="py-2 px-3 text-center">Cant. OC</th>
                        </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-200/60 dark:divide-slate-800">
                        ${renglonesOC.map(r => `
                            <tr>
                                <td class="py-2 px-3 font-mono font-black text-emerald-600 dark:text-emerald-400">#${escapeHtml(r.renglon)}</td>
                                <td class="py-2 px-3 font-bold text-slate-700 dark:text-slate-200">${escapeHtml(r.producto)}</td>
                                <td class="py-2 px-3 text-center font-black">${Number(r.cantidad) || 0}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        </div>
    ` : '';

    const pdfSectionHtml = hasPdf ? `
        <div class="p-4 rounded-2xl bg-rose-500/5 border border-rose-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0">
                <div class="size-11 rounded-xl bg-rose-500/15 text-rose-500 flex items-center justify-center shrink-0">
                    <span class="material-symbols-outlined text-2xl">picture_as_pdf</span>
                </div>
                <div class="min-w-0">
                    <p class="text-xs font-black text-slate-900 dark:text-white truncate">${escapeHtml(order.pdfOrden.fileName || 'Orden de Compra.pdf')}</p>
                    <p class="text-[10px] font-bold text-slate-400 uppercase mt-0.5">
                        ${formatBytes(order.pdfOrden.size)} • Subido por ${escapeHtml(order.pdfOrden.uploadedBy || 'Usuario')}
                    </p>
                </div>
            </div>
            <div class="flex items-center gap-2 shrink-0 flex-wrap">
                <button type="button" id="btn-view-oc-pdf" class="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors">
                    <span class="material-symbols-outlined text-[16px]">visibility</span>
                    Ver PDF
                </button>
                <button type="button" id="btn-download-oc-pdf" class="px-3 py-2 rounded-xl bg-slate-200/80 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors">
                    <span class="material-symbols-outlined text-[16px]">download</span>
                </button>
                ${isAdmin ? `
                    <label class="px-3 py-2 rounded-xl bg-slate-200/80 dark:bg-slate-800 hover:bg-emerald-600 hover:text-white text-slate-600 dark:text-slate-300 text-[11px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer transition-colors" title="Reemplazar PDF">
                        <span class="material-symbols-outlined text-[16px]">upload</span>
                        <input type="file" id="input-replace-oc-pdf" accept=".pdf,application/pdf" class="hidden">
                    </label>
                ` : ''}
            </div>
        </div>
    ` : `
        <div class="p-4 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div class="flex items-center gap-3">
                <div class="size-10 rounded-xl bg-slate-200/70 dark:bg-slate-800 text-slate-400 flex items-center justify-center">
                    <span class="material-symbols-outlined">picture_as_pdf</span>
                </div>
                <div>
                    <p class="text-xs font-black text-slate-600 dark:text-slate-300 uppercase">PDF de la Orden de Compra</p>
                    <p class="text-[11px] text-slate-400">Todavía no se adjuntó el PDF de esta orden.</p>
                </div>
            </div>
            ${isAdmin ? `
                <label class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors shrink-0">
                    <span class="material-symbols-outlined text-[16px]">upload_file</span>
                    Subir PDF
                    <input type="file" id="input-replace-oc-pdf" accept=".pdf,application/pdf" class="hidden">
                </label>
            ` : ''}
        </div>
    `;

    const remitosHtml = visibleRemitos.length === 0 ? `
        <div class="py-10 px-4 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700/80 text-center text-slate-400">
            <span class="material-symbols-outlined text-3xl opacity-50 mb-1.5 block">local_shipping</span>
            <p class="text-xs font-black uppercase tracking-widest">Sin remitos cargados</p>
            <p class="text-[11px] mt-1">Usá el botón "Agregar Remito" para vincular uno o varios remitos a esta orden.</p>
        </div>
    ` : visibleRemitos.map(rem => {
        const docs = Array.isArray(rem.documentos) ? rem.documentos : [];
        const remRenglones = Array.isArray(rem.renglonesEntregados) ? rem.renglonesEntregados : [];
        const canDeleteRemito = isAdmin || (currentUser && rem.creadoPorUid === currentUser.uid);

        const remRenglonesHtml = remRenglones.length > 0 ? `
            <div class="flex items-center gap-1.5 flex-wrap pt-1">
                ${remRenglones.map(rr => `
                    <span class="px-2 py-0.5 rounded-md text-[10px] font-black bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                        Reng. #${escapeHtml(rr.renglon)}: ${Number(rr.cantidad) || 0} ud(s)
                    </span>
                `).join('')}
            </div>
        ` : '';

        const docsHtml = docs.length === 0 ? `
            <p class="text-[11px] italic text-slate-400 py-2">Sin documentos adjuntos en este remito.</p>
        ` : docs.map(docItem => {
            const iconInfo = getFileIconInfo(docItem.mimeType, docItem.fileName);
            const canDeleteDoc = isAdmin || (currentUser && docItem.uploadedByUid === currentUser.uid);
            return `
                <div class="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-slate-50 dark:bg-black/25 border border-slate-200/80 dark:border-slate-800">
                    <div class="flex items-center gap-2.5 min-w-0">
                        <div class="size-9 rounded-lg ${iconInfo.color} flex items-center justify-center shrink-0">
                            <span class="material-symbols-outlined text-[18px]">${iconInfo.icon}</span>
                        </div>
                        <div class="min-w-0">
                            <div class="flex items-center gap-1.5 flex-wrap">
                                <span class="px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-indigo-500/10 text-indigo-500 border border-indigo-500/20">${escapeHtml(docItem.tipo || 'Documento')}</span>
                                <span class="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">${escapeHtml(docItem.descripcion || docItem.fileName)}</span>
                            </div>
                            <p class="text-[10px] text-slate-400 truncate mt-0.5">
                                ${escapeHtml(docItem.fileName)} • ${formatBytes(docItem.size)}${isAdmin ? ` • ${escapeHtml(docItem.uploadedBy || '')}` : ''}
                            </p>
                        </div>
                    </div>
                    <div class="flex items-center gap-1 shrink-0">
                        <button type="button" data-action="view-doc" data-remito-id="${rem.id}" data-doc-id="${docItem.id}" class="size-8 rounded-lg hover:bg-blue-500/15 text-blue-500 flex items-center justify-center cursor-pointer transition-colors" title="Ver documento">
                            <span class="material-symbols-outlined text-[18px]">visibility</span>
                        </button>
                        <button type="button" data-action="download-doc" data-remito-id="${rem.id}" data-doc-id="${docItem.id}" class="size-8 rounded-lg hover:bg-emerald-500/15 text-emerald-500 flex items-center justify-center cursor-pointer transition-colors" title="Descargar">
                            <span class="material-symbols-outlined text-[18px]">download</span>
                        </button>
                        ${canDeleteDoc ? `
                            <button type="button" data-action="delete-doc" data-remito-id="${rem.id}" data-doc-id="${docItem.id}" class="size-8 rounded-lg hover:bg-rose-500/15 text-rose-500 flex items-center justify-center cursor-pointer transition-colors" title="Eliminar documento">
                                <span class="material-symbols-outlined text-[18px]">delete</span>
                            </button>
                        ` : ''}
                    </div>
                </div>
            `;
        }).join('');

        return `
            <div class="rounded-2xl bg-slate-50/70 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-2 pb-3 border-b border-slate-200/70 dark:border-slate-800">
                    <div class="space-y-1">
                        <div class="flex items-center gap-2 flex-wrap">
                            <span class="material-symbols-outlined text-blue-500 text-[18px]">local_shipping</span>
                            <span class="font-mono text-sm font-black text-slate-900 dark:text-white tracking-wider">${escapeHtml(rem.numero)}</span>
                            <span class="text-[10px] font-bold text-slate-400 uppercase">• ${formatDateShort(rem.fecha)}</span>
                            ${rem.factura ? `<span class="px-2 py-0.5 rounded text-[9px] font-black uppercase bg-amber-500/10 text-amber-500 border border-amber-500/20">FC: ${escapeHtml(rem.factura)}</span>` : ''}
                            ${rem.nPrd ? `<span class="px-2 py-0.5 rounded text-[9px] font-black uppercase bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-300">PRD: ${escapeHtml(rem.nPrd)}</span>` : ''}
                        </div>
                        ${isAdmin && rem.creadoPor ? `<p class="text-[10px] font-bold text-slate-400 uppercase">Cargado por: ${escapeHtml(rem.creadoPor)}</p>` : ''}
                        ${rem.observaciones ? `<p class="text-xs text-slate-500 dark:text-slate-400">${escapeHtml(rem.observaciones)}</p>` : ''}
                        ${remRenglonesHtml}
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                        <button type="button" data-action="add-doc" data-remito-id="${rem.id}" class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer transition-colors">
                            <span class="material-symbols-outlined text-[15px]">attach_file</span>
                            Adjuntar Doc
                        </button>
                        ${canDeleteRemito ? `
                            <button type="button" data-action="delete-remito" data-remito-id="${rem.id}" class="size-8 rounded-xl bg-rose-500/10 hover:bg-rose-500 text-rose-500 hover:text-white flex items-center justify-center cursor-pointer transition-colors" title="Eliminar remito">
                                <span class="material-symbols-outlined text-[16px]">delete</span>
                            </button>
                        ` : ''}
                    </div>
                </div>

                <div class="space-y-2">
                    <p class="text-[10px] font-black uppercase tracking-widest text-slate-400">Documentos adjuntos (${docs.length})</p>
                    ${docsHtml}
                </div>
            </div>
        `;
    }).join('');

    contentEl.innerHTML = `
        <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div class="min-w-0">
                <span class="font-mono text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-wider">${escapeHtml(order.numero)}</span>
                <p class="text-xs sm:text-sm font-bold text-emerald-600 dark:text-emerald-400 mt-1">${escapeHtml(unidad)}</p>
                ${order.observaciones ? `<p class="text-xs text-slate-600 dark:text-slate-300 mt-2.5 bg-slate-100 dark:bg-black/20 px-3 py-2 rounded-xl border border-slate-200/70 dark:border-slate-800">${escapeHtml(order.observaciones)}</p>` : ''}
            </div>
            ${adminOrderControls}
        </div>

        ${metaCards}
        ${renglonesOCSection}

        <div>
            <h3 class="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 mb-2">Documento de la Orden de Compra</h3>
            ${pdfSectionHtml}
        </div>

        <div class="space-y-3">
            <div class="flex items-center justify-between gap-2">
                <h3 class="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">Remitos Asociados (${visibleRemitos.length})</h3>
                <button type="button" id="btn-add-remito" class="px-3.5 py-2 rounded-xl bg-villalba-blue hover:bg-blue-600 text-white text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-md shadow-blue-500/20 cursor-pointer transition-all active:scale-95">
                    <span class="material-symbols-outlined text-[16px]">add</span>
                    Agregar Remito
                </button>
            </div>
            <div class="space-y-3">${remitosHtml}</div>
        </div>
    `;

    bindDetailEvents(order);
};

// --- Cálculo de Cupos por Zona ---
const computeCuposData = () => {
    const pedidoPorRenglon = {};
    const entregadoPorRenglon = {};

    allOrders.forEach(order => {
        (Array.isArray(order.renglones) ? order.renglones : []).forEach(r => {
            const key = Number(r.renglon);
            pedidoPorRenglon[key] = (pedidoPorRenglon[key] || 0) + (Number(r.cantidad) || 0);
        });
        (Array.isArray(order.remitos) ? order.remitos : []).forEach(rem => {
            (Array.isArray(rem.renglonesEntregados) ? rem.renglonesEntregados : []).forEach(rr => {
                const key = Number(rr.renglon);
                entregadoPorRenglon[key] = (entregadoPorRenglon[key] || 0) + (Number(rr.cantidad) || 0);
            });
        });
    });

    return CATALOGO_RENGLONES.map(item => {
        const pedidoOC = pedidoPorRenglon[item.renglon] || 0;
        const entregadoRemitos = entregadoPorRenglon[item.renglon] || 0;
        return {
            ...item,
            pedidoOC,
            saldoOC: item.cantidadAdjudicada - pedidoOC,
            entregadoRemitos,
            saldoRemitos: item.cantidadAdjudicada - entregadoRemitos,
            montoAdjudicado: item.cantidadAdjudicada * item.precioUnitario,
            montoOC: pedidoOC * item.precioUnitario,
            montoRemitos: entregadoRemitos * item.precioUnitario
        };
    });
};

const renderCuposView = () => {
    const summaryEl = document.getElementById('cupos-summary-cards');
    const tbodyEl = document.getElementById('cupos-tbody');
    if (!summaryEl || !tbodyEl) return;

    const rows = computeCuposData().filter(r => filterCupoZona === 'todas' || r.zona === filterCupoZona);

    const totalAdj = rows.reduce((s, r) => s + r.cantidadAdjudicada, 0);
    const totalPedOC = rows.reduce((s, r) => s + r.pedidoOC, 0);
    const totalEntRem = rows.reduce((s, r) => s + r.entregadoRemitos, 0);
    const totalMontoAdj = rows.reduce((s, r) => s + r.montoAdjudicado, 0);
    const totalMontoOC = rows.reduce((s, r) => s + r.montoOC, 0);
    const totalMontoRem = rows.reduce((s, r) => s + r.montoRemitos, 0);

    summaryEl.innerHTML = `
        <div class="p-4 rounded-2xl bg-slate-50 dark:bg-black/25 border border-slate-200 dark:border-slate-800">
            <p class="text-[10px] font-black uppercase tracking-widest text-slate-400">Cupo Adjudicado</p>
            <p class="text-xl font-black text-slate-900 dark:text-white mt-1">${totalAdj} uds</p>
            <p class="text-[10px] font-bold text-slate-400 mt-0.5">${formatCurrency(totalMontoAdj)}</p>
        </div>
        <div class="p-4 rounded-2xl bg-blue-500/10 border border-blue-500/25">
            <p class="text-[10px] font-black uppercase tracking-widest text-blue-500">Pedido en OC</p>
            <p class="text-xl font-black text-blue-600 dark:text-blue-400 mt-1">${totalPedOC} uds</p>
            <p class="text-[10px] font-bold text-blue-500/80 mt-0.5">${formatCurrency(totalMontoOC)} • Saldo: ${totalAdj - totalPedOC}</p>
        </div>
        <div class="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25">
            <p class="text-[10px] font-black uppercase tracking-widest text-emerald-500">Entregado en Remitos</p>
            <p class="text-xl font-black text-emerald-600 dark:text-emerald-400 mt-1">${totalEntRem} uds</p>
            <p class="text-[10px] font-bold text-emerald-500/80 mt-0.5">${formatCurrency(totalMontoRem)} • Saldo: ${totalAdj - totalEntRem}</p>
        </div>
        <div class="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/25">
            <p class="text-[10px] font-black uppercase tracking-widest text-amber-500">Pendiente de Entregar (OC vs RTO)</p>
            <p class="text-xl font-black text-amber-600 dark:text-amber-400 mt-1">${Math.max(0, totalPedOC - totalEntRem)} uds</p>
            <p class="text-[10px] font-bold text-amber-500/80 mt-0.5">Diferencia entre OC y Remitos</p>
        </div>
    `;

    const saldoClass = (saldo, total) => {
        if (saldo < 0) return 'text-rose-500 font-black';
        if (saldo === 0 || (total > 0 && saldo / total <= 0.2)) return 'text-amber-500 font-black';
        return 'text-slate-700 dark:text-slate-200 font-black';
    };

    tbodyEl.innerHTML = rows.map(r => `
        <tr class="hover:bg-slate-50 dark:hover:bg-white/5 transition-colors">
            <td class="py-2.5 px-2.5 whitespace-nowrap">
                <span class="inline-flex whitespace-nowrap px-2 py-0.5 rounded text-[9px] font-black uppercase border ${getZonaBadgeClass(r.zona)}">${r.zona}</span>
            </td>
            <td class="py-2.5 px-2 text-center font-mono font-black text-slate-800 dark:text-white">${r.renglon}</td>
            <td class="py-2.5 px-2.5">
                <p class="font-bold text-slate-800 dark:text-slate-100 leading-snug">${escapeHtml(r.producto)}</p>
            </td>
            <td class="py-2.5 px-2.5 text-right font-mono font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap">${formatCurrency(r.precioUnitario)}</td>
            <td class="py-2.5 px-2 text-center font-black text-slate-900 dark:text-white">${r.cantidadAdjudicada}</td>
            <td class="py-2.5 px-2 text-center font-black text-blue-600 dark:text-blue-400 bg-blue-500/5">${r.pedidoOC}</td>
            <td class="py-2.5 px-2 text-center bg-blue-500/[0.02] ${saldoClass(r.saldoOC, r.cantidadAdjudicada)}">${r.saldoOC}</td>
            <td class="py-2.5 px-2 text-center font-black text-emerald-600 dark:text-emerald-400 bg-emerald-500/5">${r.entregadoRemitos}</td>
            <td class="py-2.5 px-2 text-center bg-emerald-500/[0.02] ${saldoClass(r.saldoRemitos, r.cantidadAdjudicada)}">${r.saldoRemitos}</td>
        </tr>
    `).join('');
};

// --- Dashboard de Facturación ---
const getOrderBillingMeta = (order) => {
    const remitos = Array.isArray(order.remitos) ? order.remitos : [];
    const facturas = [];
    const prds = [];
    if (order.nPrd) prds.push(order.nPrd);

    let hasFacturaDoc = false;
    remitos.forEach(r => {
        if (r.factura) facturas.push(r.factura);
        if (r.nPrd && !prds.includes(r.nPrd)) prds.push(r.nPrd);
        if (Array.isArray(r.documentos) && r.documentos.some(d => d.tipo === 'Factura')) {
            hasFacturaDoc = true;
        }
    });

    const isFacturada = facturas.length > 0 || hasFacturaDoc;
    const hasRemitos = remitos.length > 0;
    const status = isFacturada
        ? 'facturada'
        : hasRemitos
            ? 'remito_sin_factura'
            : 'pendiente';

    return { remitos, facturas, prds, isFacturada, hasRemitos, status };
};

const renderFacturacionDashboard = () => {
    if (!isFacturacionUnlocked()) return;

    if (activeFactTab === 'cupos') {
        renderCuposView();
        return;
    }

    if (activeFactTab === 'detalle') {
        renderFacturacionDetalleTable();
        return;
    }

    // --- Sub-tab Resumen Financiero ---
    const cupos = computeCuposData();
    const totalAdjudicado = cupos.reduce((s, r) => s + r.montoAdjudicado, 0);
    const totalEntregadoValuado = cupos.reduce((s, r) => s + r.montoRemitos, 0);
    const totalMontoOCs = allOrders.reduce((s, o) => s + (Number(o.monto) || 0), 0);

    let montoFacturado = 0;
    let countFacturadas = 0;
    let countFacturas = 0;
    let montoRemitoSinFac = 0;
    let countRemitoSinFac = 0;
    let totalRemitos = 0;

    allOrders.forEach(o => {
        const m = getOrderBillingMeta(o);
        const monto = Number(o.monto) || 0;
        totalRemitos += m.remitos.length;
        countFacturas += m.facturas.length;
        if (m.isFacturada) {
            montoFacturado += monto;
            countFacturadas += 1;
        } else if (m.hasRemitos) {
            montoRemitoSinFac += monto;
            countRemitoSinFac += 1;
        }
    });

    const pctEjecucionOC = totalAdjudicado > 0 ? ((totalMontoOCs / totalAdjudicado) * 100).toFixed(1) : '0.0';
    const saldoAdjudicado = Math.max(0, totalAdjudicado - totalMontoOCs);

    const kpiGrid = document.getElementById('fact-kpi-grid');
    if (kpiGrid) {
        kpiGrid.innerHTML = `
            <div class="glass-panel rounded-2xl p-4 border-l-4 border-l-slate-400 min-w-0">
                <p class="text-[10px] font-black uppercase tracking-widest text-slate-400 truncate">Adjudicado Licitación</p>
                <p class="text-base sm:text-lg font-black font-mono text-slate-900 dark:text-white mt-1 whitespace-nowrap">${formatCurrency(totalAdjudicado)}</p>
                <p class="text-[10px] font-bold text-slate-400 mt-1">${CATALOGO_RENGLONES.length} renglones en 3 zonas</p>
            </div>
            <div class="glass-panel rounded-2xl p-4 border-l-4 border-l-emerald-500 min-w-0">
                <p class="text-[10px] font-black uppercase tracking-widest text-emerald-500 truncate">Total Pedido en OCs</p>
                <p class="text-base sm:text-lg font-black font-mono text-emerald-600 dark:text-emerald-400 mt-1 whitespace-nowrap">${formatCurrency(totalMontoOCs)}</p>
                <p class="text-[10px] font-bold text-slate-400 mt-1">${allOrders.length} OCs • ${pctEjecucionOC}% ejecutado</p>
            </div>
            <div class="glass-panel rounded-2xl p-4 border-l-4 border-l-blue-500 min-w-0">
                <p class="text-[10px] font-black uppercase tracking-widest text-blue-500 truncate">Entregado (Remitos)</p>
                <p class="text-base sm:text-lg font-black font-mono text-blue-600 dark:text-blue-400 mt-1 whitespace-nowrap">${formatCurrency(totalEntregadoValuado)}</p>
                <p class="text-[10px] font-bold text-slate-400 mt-1">${totalRemitos} remito${totalRemitos === 1 ? '' : 's'} cargado${totalRemitos === 1 ? '' : 's'}</p>
            </div>
            <div class="glass-panel rounded-2xl p-4 border-l-4 border-l-indigo-500 min-w-0">
                <p class="text-[10px] font-black uppercase tracking-widest text-indigo-500 truncate">OCs Facturadas</p>
                <p class="text-base sm:text-lg font-black font-mono text-indigo-600 dark:text-indigo-400 mt-1 whitespace-nowrap">${formatCurrency(montoFacturado)}</p>
                <p class="text-[10px] font-bold text-slate-400 mt-1">${countFacturadas} OC${countFacturadas === 1 ? '' : 's'} • ${countFacturas} factura${countFacturas === 1 ? '' : 's'}</p>
            </div>
            <div class="glass-panel rounded-2xl p-4 border-l-4 border-l-amber-500 min-w-0">
                <p class="text-[10px] font-black uppercase tracking-widest text-amber-500 truncate">Saldo Adjudicado</p>
                <p class="text-base sm:text-lg font-black font-mono text-amber-600 dark:text-amber-400 mt-1 whitespace-nowrap">${formatCurrency(saldoAdjudicado)}</p>
                <p class="text-[10px] font-bold text-slate-400 mt-1">${countRemitoSinFac > 0 ? `${countRemitoSinFac} OC c/ remito sin FC` : 'Disponible para nuevas OCs'}</p>
            </div>
        `;
    }

    // Desglose por Zona
    const zonasEl = document.getElementById('fact-zonas-breakdown');
    if (zonasEl) {
        const barColors = {
            'ZONA 1': { bar: 'bg-emerald-500', barSoft: 'bg-emerald-500/35', text: 'text-emerald-500', badge: getZonaBadgeClass('ZONA 1') },
            'ZONA 2': { bar: 'bg-blue-500', barSoft: 'bg-blue-500/35', text: 'text-blue-500', badge: getZonaBadgeClass('ZONA 2') },
            'ZONA 3': { bar: 'bg-purple-500', barSoft: 'bg-purple-500/35', text: 'text-purple-500', badge: getZonaBadgeClass('ZONA 3') }
        };

        const sinZonaOrders = allOrders.filter(o => !o.zona);
        const sinZonaMonto = sinZonaOrders.reduce((s, o) => s + (Number(o.monto) || 0), 0);

        zonasEl.innerHTML = ZONAS_RESUMEN.map(zInfo => {
            const zCupos = cupos.filter(c => c.zona === zInfo.zona);
            const zAdj = zCupos.reduce((s, c) => s + c.montoAdjudicado, 0);
            const zRemVal = zCupos.reduce((s, c) => s + c.montoRemitos, 0);
            const zOrders = allOrders.filter(o => o.zona === zInfo.zona);
            const zOC = zOrders.reduce((s, o) => s + (Number(o.monto) || 0), 0);
            const zFac = zOrders.filter(o => getOrderBillingMeta(o).isFacturada).reduce((s, o) => s + (Number(o.monto) || 0), 0);
            const pctOC = zAdj > 0 ? Math.min(100, (zOC / zAdj) * 100) : 0;
            const pctRem = zAdj > 0 ? Math.min(100, (zRemVal / zAdj) * 100) : 0;
            const c = barColors[zInfo.zona];

            return `
                <div class="p-4 rounded-2xl bg-slate-50/90 dark:bg-black/25 border border-slate-200/80 dark:border-white/5 space-y-2.5">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <div class="flex items-center gap-2">
                            <span class="px-2 py-0.5 rounded-md text-[10px] font-black uppercase border ${c.badge}">${zInfo.zona}</span>
                            <span class="text-[11px] font-bold text-slate-500 dark:text-slate-400">Regiones ${zInfo.regiones.join(', ')}</span>
                            <span class="text-[10px] font-black px-2 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300">${zOrders.length} OC${zOrders.length === 1 ? '' : 's'}</span>
                        </div>
                        <span class="font-mono text-xs font-black ${c.text}">${pctOC.toFixed(1)}% ejecutado</span>
                    </div>

                    <div class="h-2.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden relative">
                        <div class="h-full ${c.barSoft} rounded-full transition-all duration-500" style="width: ${pctOC.toFixed(2)}%"></div>
                        <div class="h-full ${c.bar} rounded-full absolute top-0 left-0 transition-all duration-500" style="width: ${pctRem.toFixed(2)}%"></div>
                    </div>

                    <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                        <div>
                            <span class="text-[9px] font-black uppercase text-slate-400 block">Adjudicado</span>
                            <span class="font-mono font-bold text-slate-700 dark:text-slate-200">${formatCurrencyCompact(zAdj)}</span>
                        </div>
                        <div>
                            <span class="text-[9px] font-black uppercase text-slate-400 block">Pedido en OCs</span>
                            <span class="font-mono font-black ${c.text}">${formatCurrency(zOC)}</span>
                        </div>
                        <div>
                            <span class="text-[9px] font-black uppercase text-slate-400 block">Entregado RTO</span>
                            <span class="font-mono font-bold text-slate-700 dark:text-slate-200">${formatCurrency(zRemVal)}</span>
                        </div>
                        <div>
                            <span class="text-[9px] font-black uppercase text-slate-400 block">Facturado</span>
                            <span class="font-mono font-bold text-indigo-500">${formatCurrency(zFac)}</span>
                        </div>
                    </div>
                </div>
            `;
        }).join('') + (sinZonaOrders.length > 0 ? `
            <div class="p-3.5 rounded-2xl bg-amber-500/5 border border-amber-500/20 flex items-center justify-between gap-2 text-xs">
                <span class="font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                    <span class="material-symbols-outlined text-[16px]">warning</span>
                    ${sinZonaOrders.length} orden${sinZonaOrders.length === 1 ? '' : 'es'} sin Zona asignada
                </span>
                <span class="font-mono font-black text-amber-600 dark:text-amber-400">${formatCurrency(sinZonaMonto)}</span>
            </div>
        ` : '');
    }

    // Distribución por Estado y Facturación
    const estadosEl = document.getElementById('fact-estados-breakdown');
    if (estadosEl) {
        const estadosList = ['Pendiente', 'Parcial', 'Completa', 'Cerrada'];
        const estadoColors = {
            Pendiente: 'bg-amber-500',
            Parcial: 'bg-blue-500',
            Completa: 'bg-emerald-500',
            Cerrada: 'bg-slate-500'
        };

        const estadosHtml = estadosList.map(est => {
            const list = allOrders.filter(o => (o.estado || 'Pendiente') === est);
            const monto = list.reduce((s, o) => s + (Number(o.monto) || 0), 0);
            const pct = allOrders.length > 0 ? (list.length / allOrders.length) * 100 : 0;
            return `
                <div class="p-3 rounded-2xl bg-slate-50/90 dark:bg-black/25 border border-slate-200/80 dark:border-white/5 space-y-1.5">
                    <div class="flex items-center justify-between text-xs">
                        <span class="px-2 py-0.5 rounded text-[10px] font-black uppercase border ${getEstadoBadgeClass(est)}">${est}</span>
                        <div class="text-right">
                            <span class="font-black text-slate-900 dark:text-white">${list.length} OC</span>
                            <span class="text-slate-400 mx-1">•</span>
                            <span class="font-mono font-bold text-slate-600 dark:text-slate-300">${formatCurrency(monto)}</span>
                        </div>
                    </div>
                    <div class="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div class="h-full ${estadoColors[est]} rounded-full" style="width: ${pct.toFixed(1)}%"></div>
                    </div>
                </div>
            `;
        }).join('');

        const pendingFacMonto = Math.max(0, totalMontoOCs - montoFacturado);
        estadosEl.innerHTML = `
            ${estadosHtml}
            <div class="mt-2 pt-3 border-t border-slate-200 dark:border-white/5 grid grid-cols-2 gap-2.5">
                <div class="p-3 rounded-2xl bg-indigo-500/10 border border-indigo-500/20">
                    <p class="text-[9px] font-black uppercase tracking-widest text-indigo-500">Facturado</p>
                    <p class="font-mono text-sm font-black text-indigo-600 dark:text-indigo-400 mt-1">${formatCurrency(montoFacturado)}</p>
                    <p class="text-[10px] font-bold text-slate-400">${countFacturadas} de ${allOrders.length} OCs</p>
                </div>
                <div class="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/20">
                    <p class="text-[9px] font-black uppercase tracking-widest text-amber-500">Sin Factura</p>
                    <p class="font-mono text-sm font-black text-amber-600 dark:text-amber-400 mt-1">${formatCurrency(pendingFacMonto)}</p>
                    <p class="text-[10px] font-bold text-slate-400">${allOrders.length - countFacturadas} OCs (${formatCurrencyCompact(montoRemitoSinFac)} c/ RTO)</p>
                </div>
            </div>
        `;
    }

    // Evolución Mensual
    const mensualEl = document.getElementById('fact-mensual-chart');
    if (mensualEl) {
        const byMonth = {};
        allOrders.forEach(o => {
            const key = (o.fecha && String(o.fecha).length >= 7) ? String(o.fecha).slice(0, 7) : 'Sin fecha';
            if (!byMonth[key]) byMonth[key] = { key, count: 0, monto: 0, facturado: 0 };
            byMonth[key].count += 1;
            const m = Number(o.monto) || 0;
            byMonth[key].monto += m;
            if (getOrderBillingMeta(o).isFacturada) byMonth[key].facturado += m;
        });

        const months = Object.values(byMonth).sort((a, b) => a.key.localeCompare(b.key));
        if (months.length === 0) {
            mensualEl.innerHTML = `<p class="text-xs text-slate-400 text-center py-6">Todavía no hay datos mensuales para graficar.</p>`;
        } else {
            const maxMonto = Math.max(1, ...months.map(m => m.monto));
            mensualEl.innerHTML = `
                <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                    ${months.map(m => {
                        const pct = Math.max(6, (m.monto / maxMonto) * 100);
                        const pctFac = m.monto > 0 ? (m.facturado / m.monto) * 100 : 0;
                        const label = m.key === 'Sin fecha' ? 'Sin fecha' : formatMonthTag(`${m.key}-01`);
                        return `
                            <div class="p-3.5 rounded-2xl bg-slate-50 dark:bg-black/25 border border-slate-200/80 dark:border-white/5 space-y-2">
                                <div class="flex items-center justify-between gap-2">
                                    <span class="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">${escapeHtml(label)}</span>
                                    <span class="px-2 py-0.5 rounded text-[10px] font-black bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">${m.count} OC${m.count === 1 ? '' : 's'}</span>
                                </div>
                                <p class="font-mono text-sm font-black text-emerald-600 dark:text-emerald-400">${formatCurrency(m.monto)}</p>
                                <div class="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                                    <div class="h-full bg-gradient-to-r from-emerald-500 to-teal-400 rounded-full" style="width: ${pct.toFixed(1)}%"></div>
                                </div>
                                <p class="text-[10px] font-bold text-slate-400">Facturado: <span class="text-indigo-500 font-mono">${formatCurrency(m.facturado)}</span> (${pctFac.toFixed(0)}%)</p>
                            </div>
                        `;
                    }).join('')}
                </div>
            `;
        }
    }
};

const renderFacturacionDetalleTable = () => {
    const tbody = document.getElementById('fact-detalle-tbody');
    if (!tbody) return;

    const term = factDetalleSearch.trim().toLowerCase();
    const filtered = allOrders.filter(o => {
        if (factDetalleZona !== 'todas' && o.zona !== factDetalleZona) return false;
        const meta = getOrderBillingMeta(o);
        if (factDetalleEstado === 'facturada' && !meta.isFacturada) return false;
        if (factDetalleEstado === 'pendiente' && meta.isFacturada) return false;
        if (factDetalleEstado === 'remito_sin_factura' && meta.status !== 'remito_sin_factura') return false;

        if (!term) return true;
        return (o.numero || '').toLowerCase().includes(term) ||
            (o.unidadEjecutora || o.proveedor || '').toLowerCase().includes(term) ||
            meta.remitos.some(r => (r.numero || '').toLowerCase().includes(term)) ||
            meta.facturas.some(f => f.toLowerCase().includes(term)) ||
            meta.prds.some(p => p.toLowerCase().includes(term));
    });

    if (filtered.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="9" class="py-14 text-center text-slate-400 text-xs font-bold">No hay órdenes que coincidan con el filtro seleccionado.</td>
            </tr>
        `;
        return;
    }

    tbody.innerHTML = filtered.map(order => {
        const meta = getOrderBillingMeta(order);
        const unidad = order.unidadEjecutora || order.proveedor || '-';
        const statusBadge = meta.isFacturada
            ? `<span class="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">Facturada</span>`
            : meta.hasRemitos
                ? `<span class="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-amber-500/15 text-amber-500 border border-amber-500/30">Pend. Factura</span>`
                : `<span class="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-slate-500/15 text-slate-400 border border-slate-500/25">Sin Entrega</span>`;

        return `
            <tr class="hover:bg-indigo-500/[0.04] dark:hover:bg-white/[0.03] transition-colors">
                <td class="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">${formatDateShort(order.fecha)}</td>
                <td class="py-3 px-4 font-mono font-black text-slate-900 dark:text-white whitespace-nowrap">${escapeHtml(order.numero)}</td>
                <td class="py-3 px-4 font-bold text-slate-700 dark:text-slate-200 max-w-[260px] truncate" title="${escapeHtml(unidad)}">${escapeHtml(unidad)}</td>
                <td class="py-3 px-4 whitespace-nowrap">
                    ${order.zona ? `<span class="px-2 py-0.5 rounded text-[9px] font-black uppercase border ${getZonaBadgeClass(order.zona)}">${escapeHtml(order.zona)}</span>` : '<span class="text-slate-400">-</span>'}
                </td>
                <td class="py-3 px-4 text-right font-mono font-black text-emerald-600 dark:text-emerald-400 whitespace-nowrap">${formatCurrency(order.monto)}</td>
                <td class="py-3 px-4">
                    ${meta.remitos.length > 0
                        ? `<div class="flex flex-wrap gap-1">${meta.remitos.map(r => `<span class="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-blue-500/10 text-blue-500">${escapeHtml(r.numero)}</span>`).join('')}</div>`
                        : '<span class="text-[11px] text-slate-400">Sin remitos</span>'
                    }
                </td>
                <td class="py-3 px-4">
                    <div class="flex flex-wrap gap-1">
                        ${meta.facturas.map(f => `<span class="inline-flex whitespace-nowrap px-1.5 py-0.5 rounded text-[10px] font-mono font-black bg-amber-500/15 text-amber-500">${escapeHtml(/^FC[\s-]/i.test(f) ? f : `FC ${f}`)}</span>`).join('')}
                        ${meta.prds.map(p => `<span class="inline-flex whitespace-nowrap px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-300">${escapeHtml(/^PRD[\s-]/i.test(p) ? p : `PRD ${p}`)}</span>`).join('')}
                        ${meta.facturas.length === 0 && meta.prds.length === 0 ? '<span class="text-[11px] text-slate-400">-</span>' : ''}
                    </div>
                </td>
                <td class="py-3 px-4 whitespace-nowrap">${statusBadge}</td>
                <td class="py-3 px-4 text-right whitespace-nowrap">
                    <button type="button" data-fact-open-oc="${order.id}" class="px-2.5 py-1 rounded-lg bg-indigo-500/15 hover:bg-indigo-600 text-indigo-500 hover:text-white text-[10px] font-black uppercase tracking-wider transition-colors cursor-pointer">
                        Ver OC
                    </button>
                </td>
            </tr>
        `;
    }).join('');

    tbody.querySelectorAll('[data-fact-open-oc]').forEach(btn => {
        btn.addEventListener('click', () => openOrderDrawer(btn.dataset.factOpenOc));
    });
};

// --- Configuración de Supervisor (exclusivo isAdmin) ---
const renderSupervisorConfigUI = () => {
    if (!isAdmin) return;

    const statusBadge = document.getElementById('cfg-pass-status');
    const metaEl = document.getElementById('cfg-pass-meta');
    const chkRemember = document.getElementById('cfg-remember-session');
    const chkShowAll = document.getElementById('cfg-show-fact-btn-all');
    const defProceso = document.getElementById('cfg-def-proceso');
    const defExpediente = document.getElementById('cfg-def-expediente');
    const defSuc = document.getElementById('cfg-def-suc');

    if (statusBadge) {
        if (moduleConfig.isDefaultPassword) {
            statusBadge.textContent = 'Por defecto (1234)';
            statusBadge.className = 'px-2.5 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider bg-amber-500/15 text-amber-500 border border-amber-500/30 shrink-0';
        } else {
            statusBadge.textContent = 'Personalizada';
            statusBadge.className = 'px-2.5 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 shrink-0';
        }
    }

    if (metaEl) {
        const when = formatDateTimeAR(moduleConfig.passUpdatedAt);
        metaEl.textContent = moduleConfig.passUpdatedBy
            ? `Última modificación: ${moduleConfig.passUpdatedBy}${when ? ` (${when})` : ''}. Almacenada con hash SHA-256 en Firestore.`
            : 'Contraseña inicial activa (1234). Podés cambiarla en cualquier momento desde este panel.';
    }

    if (chkRemember) chkRemember.checked = moduleConfig.rememberSession !== false;
    if (chkShowAll) chkShowAll.checked = moduleConfig.showFactBtnToAll !== false;
    if (defProceso) defProceso.value = moduleConfig.defaultProceso || MINISTERIO_DEFAULTS.proceso;
    if (defExpediente) defExpediente.value = moduleConfig.defaultExpediente || MINISTERIO_DEFAULTS.expediente;
    if (defSuc) defSuc.value = moduleConfig.defaultSuc || MINISTERIO_DEFAULTS.suc;
};

const startConfigListener = () => {
    if (unsubscribeConfig) unsubscribeConfig();
    unsubscribeConfig = onSnapshot(doc(db, ...CONFIG_DOC_PATH), (snap) => {
        const prevHash = moduleConfig.facturacionPassHash;
        if (snap.exists()) {
            const d = snap.data() || {};
            moduleConfig = {
                facturacionPassHash: d.facturacionPassHash || DEFAULT_BILLING_HASH,
                isDefaultPassword: d.facturacionPassHash ? (d.facturacionPassHash === DEFAULT_BILLING_HASH) : true,
                rememberSession: d.rememberSession !== false,
                showFactBtnToAll: d.showFactBtnToAll !== false,
                defaultProceso: d.defaultProceso || MINISTERIO_DEFAULTS.proceso,
                defaultExpediente: d.defaultExpediente || MINISTERIO_DEFAULTS.expediente,
                defaultSuc: d.defaultSuc || MINISTERIO_DEFAULTS.suc,
                passUpdatedBy: d.passUpdatedBy || '',
                passUpdatedAt: d.passUpdatedAt || ''
            };
        } else {
            moduleConfig.facturacionPassHash = DEFAULT_BILLING_HASH;
            moduleConfig.isDefaultPassword = true;
        }

        // Si cambió la contraseña en otro dispositivo/sesión, re-bloquear
        if (prevHash && prevHash !== moduleConfig.facturacionPassHash) {
            try {
                const stored = sessionStorage.getItem(SESSION_UNLOCK_KEY);
                if (stored !== moduleConfig.facturacionPassHash) {
                    facturacionUnlocked = false;
                    sessionStorage.removeItem(SESSION_UNLOCK_KEY);
                    if (activeView === 'facturacion') switchView('ordenes');
                }
            } catch (_) {}
        }

        const headerSub = document.getElementById('header-licitacion-subtitle');
        if (headerSub) {
            headerSub.textContent = `Ministerio de Salud PBA • Licitación ${moduleConfig.defaultProceso}`;
        }

        updateFacturacionLockUI();
        if (isAdmin && activeView === 'config') renderSupervisorConfigUI();
    }, (err) => {
        console.warn('[OC Config] Usando configuración local por defecto:', err);
    });
};

// --- Exportar Excel (.xlsx) ---
const exportToExcel = () => {
    if (!isAdmin) return;
    if (typeof window.XLSX === 'undefined') {
        showToast('Librería de Excel aún cargando...', 'error');
        return;
    }

    const wb = window.XLSX.utils.book_new();

    const seguimientoRows = allOrders.map(order => {
        const remitos = Array.isArray(order.remitos) ? order.remitos : [];
        const rtoList = remitos.map(r => r.numero).filter(Boolean).join(', ');
        const facList = remitos.map(r => r.factura).filter(Boolean).join(', ');
        const prdSet = new Set();
        if (order.nPrd) prdSet.add(order.nPrd);
        remitos.forEach(r => { if (r.nPrd) prdSet.add(r.nPrd); });

        return {
            'Número documento contractual': order.numero || '',
            'Nombre documento contractual': order.nombreDocumento || MINISTERIO_DEFAULTS.nombreDocumento,
            'Número proceso de compra': order.proceso || moduleConfig.defaultProceso,
            'Número expediente': order.expediente || moduleConfig.defaultExpediente,
            'Unidad Ejecutora': order.unidadEjecutora || order.proveedor || '',
            'Razon Social': order.razonSocial || MINISTERIO_DEFAULTS.razonSocial,
            'CUIT': order.cuit || MINISTERIO_DEFAULTS.cuit,
            'Monto': Number(order.monto) || 0,
            'SUC': order.suc || '',
            'RTO': rtoList,
            'FACTURA': facList,
            'N PRD': Array.from(prdSet).join(', '),
            'ESTADO': order.estado || 'Pendiente',
            'ZONA': order.zona || '',
            'REGIÓN SANITARIA': order.regionSanitaria || '',
            'FECHA': formatDateShort(order.fecha)
        };
    });

    const ws1 = window.XLSX.utils.json_to_sheet(seguimientoRows);
    window.XLSX.utils.book_append_sheet(wb, ws1, 'Seguimiento OC');

    const cuposRows = computeCuposData().map(r => ({
        'ZONA': r.zona,
        'RENGLÓN': r.renglon,
        'PRODUCTO': r.producto,
        'PRECIO UNITARIO': r.precioUnitario,
        'CUPO ADJUDICADO': r.cantidadAdjudicada,
        'PEDIDO EN OC': r.pedidoOC,
        'SALDO SEGÚN OC': r.saldoOC,
        'ENTREGADO EN REMITOS': r.entregadoRemitos,
        'SALDO SEGÚN REMITOS': r.saldoRemitos,
        'MONTO EJECUTADO (OC)': r.montoOC,
        'MONTO ENTREGADO (REMITOS)': r.montoRemitos
    }));

    const ws2 = window.XLSX.utils.json_to_sheet(cuposRows);
    window.XLSX.utils.book_append_sheet(wb, ws2, 'Cupos por Zona');

    const today = new Date().toISOString().split('T')[0];
    window.XLSX.writeFile(wb, `Seguimiento_OC_Ministerio_${today}.xlsx`);
    showToast('Excel exportado correctamente');
};

// --- Helpers de Drafts de Renglones en Modales ---
const populateRenglonSelect = (selectId, zonaFilter = '', includePrice = false) => {
    const sel = document.getElementById(selectId);
    if (!sel) return;
    const list = getRenglonesByZona(zonaFilter);
    sel.innerHTML = list.map(r => `
        <option value="${r.renglon}">
            [${r.zona}] Reng. ${r.renglon} — ${r.producto.slice(0, 48)}${includePrice ? ` (${formatCurrency(r.precioUnitario)})` : ''}
        </option>
    `).join('');
};

const renderOCRenglonesDraft = () => {
    const container = document.getElementById('oc-renglones-draft-list');
    if (!container) return;

    if (ocRenglonesDraft.length === 0) {
        container.innerHTML = `<p class="text-[11px] text-slate-400 italic">Sin renglones cargados todavía.</p>`;
        return;
    }

    const showPrices = isFacturacionUnlocked();
    container.innerHTML = ocRenglonesDraft.map((item, idx) => `
        <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs">
            <div class="min-w-0">
                <span class="font-mono font-black text-emerald-500">#${item.renglon}</span>
                <span class="font-bold text-slate-700 dark:text-slate-200 ml-1">${escapeHtml(item.producto)}</span>
            </div>
            <div class="flex items-center gap-2 shrink-0">
                <span class="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-black">${item.cantidad} ud(s)</span>
                ${showPrices ? `<span class="font-mono text-[11px] font-bold text-slate-500">${formatCurrency(item.cantidad * item.precioUnitario)}</span>` : ''}
                <button type="button" data-remove-oc-renglon="${idx}" class="text-rose-500 hover:text-rose-400 cursor-pointer">
                    <span class="material-symbols-outlined text-[16px]">close</span>
                </button>
            </div>
        </div>
    `).join('');

    container.querySelectorAll('[data-remove-oc-renglon]').forEach(btn => {
        btn.addEventListener('click', () => {
            ocRenglonesDraft.splice(Number(btn.dataset.removeOcRenglon), 1);
            ocRenglonesDirty = true;
            renderOCRenglonesDraft();
            if (isFacturacionUnlocked()) {
                const sum = ocRenglonesDraft.reduce((s, i) => s + (i.cantidad * i.precioUnitario), 0);
                if (ocRenglonesDraft.length > 0) document.getElementById('oc-monto').value = sum;
            }
        });
    });
};

const renderRemitoRenglonesDraft = () => {
    const container = document.getElementById('remito-renglones-draft-list');
    if (!container) return;

    if (remitoRenglonesDraft.length === 0) {
        container.innerHTML = `<p class="text-[11px] text-slate-400 italic">Podés agregar las cantidades entregadas por renglón.</p>`;
        return;
    }

    container.innerHTML = remitoRenglonesDraft.map((item, idx) => `
        <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs">
            <div class="min-w-0">
                <span class="font-mono font-black text-blue-500">#${item.renglon}</span>
                <span class="font-bold text-slate-700 dark:text-slate-200 ml-1">${escapeHtml(item.producto)}</span>
            </div>
            <div class="flex items-center gap-2 shrink-0">
                <span class="px-2 py-0.5 rounded bg-blue-500/10 text-blue-500 font-black">${item.cantidad} ud(s)</span>
                <button type="button" data-remove-rem-renglon="${idx}" class="text-rose-500 hover:text-rose-400 cursor-pointer">
                    <span class="material-symbols-outlined text-[16px]">close</span>
                </button>
            </div>
        </div>
    `).join('');

    container.querySelectorAll('[data-remove-rem-renglon]').forEach(btn => {
        btn.addEventListener('click', () => {
            remitoRenglonesDraft.splice(Number(btn.dataset.removeRemRenglon), 1);
            renderRemitoRenglonesDraft();
        });
    });
};

// --- Eventos de Detalle ---
const bindDetailEvents = (order) => {
    document.getElementById('detail-estado-select')?.addEventListener('change', async (e) => {
        if (!isAdmin) return;
        try {
            await updateDoc(doc(db, 'ordenes_compra', order.id), {
                estado: e.target.value,
                updatedAt: serverTimestamp()
            });
            showToast(`Estado actualizado a ${e.target.value}`);
        } catch (err) {
            console.error(err);
            showToast('Error al cambiar estado', 'error');
        }
    });

    document.getElementById('btn-edit-oc')?.addEventListener('click', () => {
        if (!isAdmin) return;
        document.getElementById('modal-oc-title').textContent = `Editar Orden ${order.numero}`;
        document.getElementById('oc-edit-id').value = order.id;
        document.getElementById('oc-numero').value = order.numero || '';
        document.getElementById('oc-fecha').value = order.fecha || '';
        document.getElementById('oc-unidad').value = order.unidadEjecutora || order.proveedor || '';
        document.getElementById('oc-proceso').value = order.proceso || moduleConfig.defaultProceso;
        document.getElementById('oc-expediente').value = order.expediente || moduleConfig.defaultExpediente;
        document.getElementById('oc-region').value = order.regionSanitaria || '';
        document.getElementById('oc-zona').value = order.zona || '';
        document.getElementById('oc-suc').value = order.suc || moduleConfig.defaultSuc;
        document.getElementById('oc-nprd').value = order.nPrd || '';
        const unlocked = syncOcModalMontoVisibility();
        document.getElementById('oc-monto').value = unlocked ? (Number(order.monto) || '') : '';
        document.getElementById('oc-estado').value = order.estado || 'Pendiente';
        document.getElementById('oc-observaciones').value = order.observaciones || '';
        document.getElementById('oc-pdf-file').value = '';

        ocRenglonesDraft = Array.isArray(order.renglones) ? order.renglones.map(r => ({ ...r })) : [];
        ocRenglonesDirty = false;
        populateRenglonSelect('oc-add-renglon-select', order.zona || '', unlocked);
        renderOCRenglonesDraft();
        openModal('modal-oc');
    });

    document.getElementById('btn-delete-oc')?.addEventListener('click', async () => {
        if (!isAdmin) return;
        if (!confirm(`¿Seguro que querés eliminar la Orden de Compra "${order.numero}" y todos sus remitos asociados?`)) return;
        try {
            showToast('Eliminando orden...', 'info');
            if (order.pdfOrden?.oneDriveId) await deleteOneDriveFile(order.pdfOrden.oneDriveId);
            for (const r of (order.remitos || [])) {
                for (const d of (r.documentos || [])) {
                    if (d.oneDriveId) await deleteOneDriveFile(d.oneDriveId);
                }
            }
            await deleteDoc(doc(db, 'ordenes_compra', order.id));
            selectedOrderId = null;
            closeOrderDrawer();
            showToast('Orden eliminada correctamente');
        } catch (err) {
            console.error(err);
            showToast('Error al eliminar la orden', 'error');
        }
    });

    document.getElementById('btn-view-oc-pdf')?.addEventListener('click', () => openFileDocument(order.pdfOrden, false));
    document.getElementById('btn-download-oc-pdf')?.addEventListener('click', () => openFileDocument(order.pdfOrden, true));

    document.getElementById('input-replace-oc-pdf')?.addEventListener('change', async (e) => {
        if (!isAdmin) return;
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            showToast('Subiendo PDF de la orden...', 'info');
            const folder = `${OC_ROOT_FOLDER}/${sanitizeSegment(order.numero)}`;
            const uploaded = await uploadFileToOneDrive(file, folder, `OC_${sanitizeSegment(order.numero)}_${Date.now()}.pdf`);
            if (order.pdfOrden?.oneDriveId) await deleteOneDriveFile(order.pdfOrden.oneDriveId);
            await updateDoc(doc(db, 'ordenes_compra', order.id), {
                pdfOrden: {
                    ...uploaded,
                    fileName: file.name,
                    uploadedAt: new Date().toISOString(),
                    uploadedBy: currentUserName,
                    uploadedByUid: currentUser?.uid || ''
                },
                updatedAt: serverTimestamp()
            });
            showToast('PDF de la orden actualizado');
        } catch (err) {
            console.error(err);
            showToast(err.message || 'Error al subir PDF', 'error');
        } finally {
            e.target.value = '';
        }
    });

    document.getElementById('btn-add-remito')?.addEventListener('click', () => {
        document.getElementById('form-remito').reset();
        document.getElementById('remito-fecha').value = new Date().toISOString().split('T')[0];
        remitoRenglonesDraft = [];
        populateRenglonSelect('remito-add-renglon-select', order.zona || '', false);
        renderRemitoRenglonesDraft();
        openModal('modal-remito');
    });

    const detailContent = document.getElementById('oc-detail-content');
    detailContent.querySelectorAll('[data-action]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const action = btn.dataset.action;
            const remitoId = btn.dataset.remitoId;
            const docId = btn.dataset.docId;
            const allRemitos = Array.isArray(order.remitos) ? [...order.remitos] : [];
            const remIndex = allRemitos.findIndex(r => r.id === remitoId);
            if (remIndex === -1) return;
            const remito = allRemitos[remIndex];

            if (action === 'add-doc') {
                document.getElementById('form-doc').reset();
                document.getElementById('doc-remito-id').value = remitoId;
                document.getElementById('modal-doc-subtitle').textContent = `Orden ${order.numero} • Remito ${remito.numero}`;
                openModal('modal-doc');
                return;
            }

            if (action === 'delete-remito') {
                const canDelete = isAdmin || (currentUser && remito.creadoPorUid === currentUser.uid);
                if (!canDelete) return;
                if (!confirm(`¿Eliminar el remito "${remito.numero}" y todos sus documentos adjuntos?`)) return;
                try {
                    showToast('Eliminando remito...', 'info');
                    for (const d of (remito.documentos || [])) {
                        if (d.oneDriveId) await deleteOneDriveFile(d.oneDriveId);
                    }
                    allRemitos.splice(remIndex, 1);
                    await updateDoc(doc(db, 'ordenes_compra', order.id), {
                        remitos: allRemitos,
                        updatedAt: serverTimestamp()
                    });
                    showToast('Remito eliminado');
                } catch (err) {
                    console.error(err);
                    showToast('Error al eliminar remito', 'error');
                }
                return;
            }

            const docs = Array.isArray(remito.documentos) ? [...remito.documentos] : [];
            const docIndex = docs.findIndex(d => d.id === docId);
            if (docIndex === -1) return;
            const targetDoc = docs[docIndex];

            if (action === 'view-doc') {
                openFileDocument(targetDoc, false);
            } else if (action === 'download-doc') {
                openFileDocument(targetDoc, true);
            } else if (action === 'delete-doc') {
                const canDelete = isAdmin || (currentUser && targetDoc.uploadedByUid === currentUser.uid);
                if (!canDelete) return;
                if (!confirm(`¿Eliminar el documento "${targetDoc.fileName}"?`)) return;
                try {
                    showToast('Eliminando documento...', 'info');
                    if (targetDoc.oneDriveId) await deleteOneDriveFile(targetDoc.oneDriveId);
                    docs.splice(docIndex, 1);
                    allRemitos[remIndex] = { ...remito, documentos: docs };
                    await updateDoc(doc(db, 'ordenes_compra', order.id), {
                        remitos: allRemitos,
                        updatedAt: serverTimestamp()
                    });
                    showToast('Documento eliminado');
                } catch (err) {
                    console.error(err);
                    showToast('Error al eliminar documento', 'error');
                }
            }
        });
    });
};

// --- Inicialización de Formularios, Filtros y Navegación ---
const initForms = () => {
    // Cerrar modales
    document.querySelectorAll('[data-close-modal]').forEach(btn => {
        btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });
    document.getElementById('btn-close-viewer')?.addEventListener('click', closeViewer);

    // Cerrar drawer detalle OC
    document.getElementById('btn-close-drawer')?.addEventListener('click', closeOrderDrawer);
    document.getElementById('drawer-oc-backdrop')?.addEventListener('click', closeOrderDrawer);

    // Botones "Volver a Órdenes"
    document.querySelectorAll('[data-back-ordenes]').forEach(btn => {
        btn.addEventListener('click', () => switchView('ordenes'));
    });

    // Los 2 botones de la barra de filtros: Mapa + Dashboard Facturación
    document.getElementById('btn-open-mapa')?.addEventListener('click', () => switchView('mapa'));
    document.getElementById('btn-open-facturacion')?.addEventListener('click', requestFacturacionAccess);

    // Imagen oficial PBA dentro del visor modal
    document.getElementById('btn-mapa-ver-imagen-oficial')?.addEventListener('click', () => {
        openStaticImageViewer('assets/mapa-zonas-pba.webp', 'Mapa Oficial Regiones Sanitarias PBA');
    });

    // Botón Configuración de Supervisor (header y dashboard)
    document.getElementById('btn-supervisor-config')?.addEventListener('click', () => {
        if (!isAdmin) return;
        switchView(activeView === 'config' ? 'ordenes' : 'config');
    });
    document.getElementById('btn-fact-to-config')?.addEventListener('click', () => {
        if (!isAdmin) return;
        switchView('config');
    });

    // Botón Bloquear Dashboard de Facturación
    document.getElementById('btn-lock-facturacion')?.addEventListener('click', () => lockFacturacion(true));

    // Sub-pestañas Dashboard de Facturación
    document.querySelectorAll('.fact-tab-btn').forEach(btn => {
        btn.addEventListener('click', () => switchFactTab(btn.dataset.factTab));
    });

    // Toggle mostrar/ocultar contraseña en todos los inputs con data-toggle-pass
    document.querySelectorAll('[data-toggle-pass]').forEach(btn => {
        btn.addEventListener('click', () => {
            const target = document.getElementById(btn.dataset.togglePass);
            const icon = btn.querySelector('.material-symbols-outlined');
            if (!target) return;
            const show = target.type === 'password';
            target.type = show ? 'text' : 'password';
            if (icon) icon.textContent = show ? 'visibility_off' : 'visibility';
        });
    });

    // Submit autenticación Dashboard de Facturación
    document.getElementById('form-facturacion-auth')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const input = document.getElementById('input-facturacion-pass');
        const errEl = document.getElementById('facturacion-auth-error');
        const card = document.getElementById('modal-facturacion-card');
        const entered = input?.value || '';

        if (hashBillingPassword(entered) === moduleConfig.facturacionPassHash) {
            facturacionUnlocked = true;
            if (moduleConfig.rememberSession) {
                try { sessionStorage.setItem(SESSION_UNLOCK_KEY, moduleConfig.facturacionPassHash); } catch (_) {}
            }
            updateFacturacionLockUI();
            closeModal('modal-facturacion-auth');
            switchView('facturacion');
            showToast('Dashboard de Facturación desbloqueado');
        } else {
            errEl?.classList.remove('hidden');
            if (card) {
                card.classList.remove('animate-shake');
                void card.offsetWidth;
                card.classList.add('animate-shake');
            }
            input?.select();
        }
    });

    // Configuración de Supervisor: cambiar contraseña del Dashboard de Facturación
    document.getElementById('form-supervisor-pass')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!isAdmin) return;

        const newPass = document.getElementById('cfg-new-pass')?.value || '';
        const confirmPass = document.getElementById('cfg-confirm-pass')?.value || '';
        const feedback = document.getElementById('cfg-pass-feedback');
        const btn = document.getElementById('btn-save-cfg-pass');

        const showErr = (msg) => {
            if (!feedback) return;
            feedback.textContent = msg;
            feedback.className = 'text-xs font-bold text-rose-500';
            feedback.classList.remove('hidden');
        };

        if (newPass.length < 4) {
            showErr('La contraseña debe tener al menos 4 caracteres.');
            return;
        }
        if (newPass !== confirmPass) {
            showErr('Las contraseñas no coinciden.');
            return;
        }

        feedback?.classList.add('hidden');
        if (btn) btn.disabled = true;

        try {
            const newHash = hashBillingPassword(newPass);
            await setDoc(doc(db, ...CONFIG_DOC_PATH), {
                facturacionPassHash: newHash,
                passUpdatedBy: currentUserName,
                passUpdatedAt: new Date().toISOString(),
                updatedAt: serverTimestamp()
            }, { merge: true });

            // Si el supervisor ya estaba desbloqueado, actualizar token de sesión
            if (facturacionUnlocked && moduleConfig.rememberSession) {
                try { sessionStorage.setItem(SESSION_UNLOCK_KEY, newHash); } catch (_) {}
            }

            document.getElementById('form-supervisor-pass')?.reset();
            showToast('Contraseña del Dashboard actualizada');
        } catch (err) {
            console.error(err);
            showErr('No se pudo guardar la contraseña. Intentá de nuevo.');
            showToast('Error al guardar contraseña', 'error');
        } finally {
            if (btn) btn.disabled = false;
        }
    });

    // Restablecer contraseña a 1234
    document.getElementById('btn-reset-cfg-pass')?.addEventListener('click', async () => {
        if (!isAdmin) return;
        if (!confirm('¿Restablecer la contraseña del Dashboard de Facturación al valor por defecto "1234"?')) return;

        try {
            await setDoc(doc(db, ...CONFIG_DOC_PATH), {
                facturacionPassHash: DEFAULT_BILLING_HASH,
                passUpdatedBy: currentUserName,
                passUpdatedAt: new Date().toISOString(),
                updatedAt: serverTimestamp()
            }, { merge: true });
            showToast('Contraseña restablecida a 1234');
        } catch (err) {
            console.error(err);
            showToast('Error al restablecer contraseña', 'error');
        }
    });

    // Guardar Políticas de Acceso
    document.getElementById('btn-save-cfg-policies')?.addEventListener('click', async () => {
        if (!isAdmin) return;
        const rememberSession = Boolean(document.getElementById('cfg-remember-session')?.checked);
        const showFactBtnToAll = Boolean(document.getElementById('cfg-show-fact-btn-all')?.checked);

        try {
            await setDoc(doc(db, ...CONFIG_DOC_PATH), {
                rememberSession,
                showFactBtnToAll,
                updatedAt: serverTimestamp()
            }, { merge: true });

            if (!rememberSession) {
                try { sessionStorage.removeItem(SESSION_UNLOCK_KEY); } catch (_) {}
            }
            showToast('Políticas de acceso guardadas');
        } catch (err) {
            console.error(err);
            showToast('Error al guardar políticas', 'error');
        }
    });

    // Guardar Valores por Defecto de Licitación
    document.getElementById('form-supervisor-defaults')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!isAdmin) return;

        const defaultProceso = (document.getElementById('cfg-def-proceso')?.value || '').trim() || MINISTERIO_DEFAULTS.proceso;
        const defaultExpediente = (document.getElementById('cfg-def-expediente')?.value || '').trim() || MINISTERIO_DEFAULTS.expediente;
        const defaultSuc = (document.getElementById('cfg-def-suc')?.value || '').trim().toUpperCase() || MINISTERIO_DEFAULTS.suc;

        try {
            await setDoc(doc(db, ...CONFIG_DOC_PATH), {
                defaultProceso,
                defaultExpediente,
                defaultSuc,
                updatedAt: serverTimestamp()
            }, { merge: true });
            showToast('Valores por defecto actualizados');
        } catch (err) {
            console.error(err);
            showToast('Error al guardar valores', 'error');
        }
    });

    // Exportar Excel (admin)
    document.getElementById('btn-export-excel')?.addEventListener('click', exportToExcel);

    // Nueva Orden (admin)
    document.getElementById('btn-nueva-oc')?.addEventListener('click', () => {
        if (!isAdmin) return;
        document.getElementById('form-oc').reset();
        document.getElementById('oc-edit-id').value = '';
        document.getElementById('modal-oc-title').textContent = 'Nueva Orden de Compra';
        document.getElementById('oc-fecha').value = new Date().toISOString().split('T')[0];
        document.getElementById('oc-proceso').value = moduleConfig.defaultProceso || MINISTERIO_DEFAULTS.proceso;
        document.getElementById('oc-expediente').value = moduleConfig.defaultExpediente || MINISTERIO_DEFAULTS.expediente;
        document.getElementById('oc-suc').value = moduleConfig.defaultSuc || MINISTERIO_DEFAULTS.suc;
        document.getElementById('oc-estado').value = 'Pendiente';

        ocRenglonesDraft = [];
        ocRenglonesDirty = false;
        const unlocked = syncOcModalMontoVisibility();
        populateRenglonSelect('oc-add-renglon-select', '', unlocked);
        renderOCRenglonesDraft();
        openModal('modal-oc');
    });

    // Al elegir Región Sanitaria, asigna Zona automáticamente
    document.getElementById('oc-region')?.addEventListener('change', (e) => {
        const z = getZonaByRegion(e.target.value);
        if (z) {
            document.getElementById('oc-zona').value = z;
            populateRenglonSelect('oc-add-renglon-select', z, isFacturacionUnlocked());
        }
    });

    document.getElementById('oc-zona')?.addEventListener('change', (e) => {
        populateRenglonSelect('oc-add-renglon-select', e.target.value, isFacturacionUnlocked());
    });

    // Agregar renglón al draft de la OC
    document.getElementById('btn-oc-add-renglon')?.addEventListener('click', () => {
        const num = Number(document.getElementById('oc-add-renglon-select').value);
        const qty = Math.max(1, parseInt(document.getElementById('oc-add-renglon-qty').value, 10) || 1);
        const found = findRenglonByNumber(num);
        if (!found) return;

        const existing = ocRenglonesDraft.find(i => i.renglon === found.renglon);
        if (existing) {
            existing.cantidad += qty;
        } else {
            ocRenglonesDraft.push({
                renglon: found.renglon,
                zona: found.zona,
                producto: found.producto,
                precioUnitario: found.precioUnitario,
                cantidad: qty
            });
        }
        ocRenglonesDirty = true;
        const zonaEl = document.getElementById('oc-zona');
        if (zonaEl && !zonaEl.value) zonaEl.value = found.zona;

        renderOCRenglonesDraft();
        if (isFacturacionUnlocked()) {
            const total = ocRenglonesDraft.reduce((s, i) => s + (i.cantidad * i.precioUnitario), 0);
            document.getElementById('oc-monto').value = total;
        }
        document.getElementById('oc-add-renglon-qty').value = 1;
    });

    // Agregar renglón al draft del Remito
    document.getElementById('btn-remito-add-renglon')?.addEventListener('click', () => {
        const num = Number(document.getElementById('remito-add-renglon-select').value);
        const qty = Math.max(1, parseInt(document.getElementById('remito-add-renglon-qty').value, 10) || 1);
        const found = findRenglonByNumber(num);
        if (!found) return;

        const existing = remitoRenglonesDraft.find(i => i.renglon === found.renglon);
        if (existing) {
            existing.cantidad += qty;
        } else {
            remitoRenglonesDraft.push({
                renglon: found.renglon,
                zona: found.zona,
                producto: found.producto,
                cantidad: qty
            });
        }
        renderRemitoRenglonesDraft();
        document.getElementById('remito-add-renglon-qty').value = 1;
    });

    // Guardar Orden de Compra
    document.getElementById('form-oc')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!isAdmin) return;

        const editId = document.getElementById('oc-edit-id').value.trim();
        const numero = document.getElementById('oc-numero').value.trim().toUpperCase();
        const fecha = document.getElementById('oc-fecha').value;
        const unidadEjecutora = document.getElementById('oc-unidad').value.trim();
        const proceso = document.getElementById('oc-proceso').value.trim() || moduleConfig.defaultProceso;
        const expediente = document.getElementById('oc-expediente').value.trim() || moduleConfig.defaultExpediente;
        const regionSanitaria = document.getElementById('oc-region').value;
        const zona = document.getElementById('oc-zona').value || getZonaByRegion(regionSanitaria);
        const suc = document.getElementById('oc-suc').value.trim().toUpperCase();
        const nPrd = document.getElementById('oc-nprd').value.trim().toUpperCase();
        const draftMontoSum = ocRenglonesDraft.reduce((s, i) => s + (i.cantidad * i.precioUnitario), 0);
        let monto = 0;
        if (isFacturacionUnlocked()) {
            const montoRaw = Number(document.getElementById('oc-monto').value) || 0;
            monto = montoRaw > 0 ? montoRaw : draftMontoSum;
        } else if (editId) {
            const existingOrder = allOrders.find(o => o.id === editId);
            monto = (ocRenglonesDirty && ocRenglonesDraft.length > 0)
                ? draftMontoSum
                : (Number(existingOrder?.monto) || 0);
        } else {
            monto = draftMontoSum;
        }
        const estado = document.getElementById('oc-estado').value;
        const observaciones = document.getElementById('oc-observaciones').value.trim();
        const pdfFile = document.getElementById('oc-pdf-file').files?.[0] || null;
        const btn = document.getElementById('btn-submit-oc');

        if (!numero || !unidadEjecutora || !fecha) return;

        btn.disabled = true;
        btn.innerHTML = '<span class="material-symbols-outlined text-[16px] animate-spin">sync</span> Guardando...';

        try {
            let pdfOrdenMeta = null;
            if (pdfFile) {
                const folder = `${OC_ROOT_FOLDER}/${sanitizeSegment(numero)}`;
                const uploaded = await uploadFileToOneDrive(pdfFile, folder, `OC_${sanitizeSegment(numero)}_${Date.now()}.pdf`);
                pdfOrdenMeta = {
                    ...uploaded,
                    fileName: pdfFile.name,
                    uploadedAt: new Date().toISOString(),
                    uploadedBy: currentUserName,
                    uploadedByUid: currentUser?.uid || ''
                };
            }

            const basePayload = {
                numero,
                nombreDocumento: `Orden de compra generada por Proceso Nº ${proceso}`,
                proceso,
                expediente,
                unidadEjecutora,
                proveedor: unidadEjecutora,
                razonSocial: MINISTERIO_DEFAULTS.razonSocial,
                cuit: MINISTERIO_DEFAULTS.cuit,
                regionSanitaria,
                zona,
                suc,
                nPrd,
                monto,
                fecha,
                estado,
                observaciones,
                renglones: ocRenglonesDraft,
                updatedAt: serverTimestamp()
            };

            if (editId) {
                const existing = allOrders.find(o => o.id === editId);
                if (pdfOrdenMeta) {
                    if (existing?.pdfOrden?.oneDriveId) await deleteOneDriveFile(existing.pdfOrden.oneDriveId);
                    basePayload.pdfOrden = pdfOrdenMeta;
                }
                await updateDoc(doc(db, 'ordenes_compra', editId), basePayload);
                showToast('Orden actualizada correctamente');
            } else {
                const docRef = await addDoc(collection(db, 'ordenes_compra'), {
                    ...basePayload,
                    pdfOrden: pdfOrdenMeta,
                    remitos: [],
                    createdAt: serverTimestamp(),
                    createdBy: currentUserName,
                    createdByUid: currentUser?.uid || ''
                });
                selectedOrderId = docRef.id;
                showToast('Orden de compra creada');
            }

            closeModal('modal-oc');
        } catch (err) {
            console.error(err);
            showToast(err.message || 'Error al guardar orden', 'error');
        } finally {
            btn.disabled = false;
            btn.innerHTML = '<span class="material-symbols-outlined text-[16px]">save</span> Guardar Orden';
        }
    });

    // Guardar Remito
    document.getElementById('form-remito')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const order = allOrders.find(o => o.id === selectedOrderId);
        if (!order) return;

        const numero = document.getElementById('remito-numero').value.trim().toUpperCase();
        const fecha = document.getElementById('remito-fecha').value;
        const factura = document.getElementById('remito-factura').value.trim().toUpperCase();
        const nPrd = document.getElementById('remito-nprd').value.trim().toUpperCase();
        const observaciones = document.getElementById('remito-observaciones').value.trim();
        const file = document.getElementById('remito-file').files?.[0] || null;
        const btn = document.getElementById('btn-submit-remito');

        if (!numero || !fecha) return;

        btn.disabled = true;
        btn.innerHTML = '<span class="material-symbols-outlined text-[16px] animate-spin">sync</span> Guardando...';

        try {
            const remitoId = `rem_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
            const documentos = [];

            if (file) {
                const folder = `${OC_ROOT_FOLDER}/${sanitizeSegment(order.numero)}/REMITO-${sanitizeSegment(numero)}`;
                const ext = file.name.includes('.') ? '.' + file.name.split('.').pop() : '';
                const uploaded = await uploadFileToOneDrive(file, folder, `REMITO_${sanitizeSegment(numero)}_${Date.now()}${ext}`);
                documentos.push({
                    id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                    tipo: 'Remito',
                    descripcion: `Remito ${numero}`,
                    ...uploaded,
                    fileName: file.name,
                    uploadedAt: new Date().toISOString(),
                    uploadedBy: currentUserName,
                    uploadedByUid: currentUser?.uid || ''
                });
            }

            const existingRemitos = Array.isArray(order.remitos) ? [...order.remitos] : [];
            existingRemitos.push({
                id: remitoId,
                numero,
                fecha,
                factura,
                nPrd,
                observaciones,
                renglonesEntregados: remitoRenglonesDraft,
                creadoPor: currentUserName,
                creadoPorUid: currentUser?.uid || '',
                creadoEn: new Date().toISOString(),
                documentos
            });

            await updateDoc(doc(db, 'ordenes_compra', order.id), {
                remitos: existingRemitos,
                updatedAt: serverTimestamp()
            });

            closeModal('modal-remito');
            showToast(`Remito ${numero} agregado`);
        } catch (err) {
            console.error(err);
            showToast(err.message || 'Error al agregar remito', 'error');
        } finally {
            btn.disabled = false;
            btn.innerHTML = '<span class="material-symbols-outlined text-[16px]">add_circle</span> Guardar Remito';
        }
    });

    // Adjuntar Documentos a un Remito
    document.getElementById('form-doc')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const order = allOrders.find(o => o.id === selectedOrderId);
        const remitoId = document.getElementById('doc-remito-id').value;
        if (!order || !remitoId) return;

        const tipo = document.getElementById('doc-tipo').value;
        const descripcion = document.getElementById('doc-descripcion').value.trim();
        const files = Array.from(document.getElementById('doc-files').files || []);
        const btn = document.getElementById('btn-submit-doc');

        if (files.length === 0) return;

        const allRemitos = Array.isArray(order.remitos) ? [...order.remitos] : [];
        const remIndex = allRemitos.findIndex(r => r.id === remitoId);
        if (remIndex === -1) return;

        btn.disabled = true;
        btn.innerHTML = '<span class="material-symbols-outlined text-[16px] animate-spin">sync</span> Subiendo...';

        try {
            const remito = allRemitos[remIndex];
            const folder = `${OC_ROOT_FOLDER}/${sanitizeSegment(order.numero)}/REMITO-${sanitizeSegment(remito.numero)}`;
            const existingDocs = Array.isArray(remito.documentos) ? [...remito.documentos] : [];

            for (const file of files) {
                const ext = file.name.includes('.') ? '.' + file.name.split('.').pop() : '';
                const base = sanitizeSegment(file.name.replace(/\.[^/.]+$/, ''));
                const uploaded = await uploadFileToOneDrive(file, folder, `${sanitizeSegment(tipo)}_${base}_${Date.now()}${ext}`);
                existingDocs.push({
                    id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                    tipo,
                    descripcion: descripcion || file.name,
                    ...uploaded,
                    fileName: file.name,
                    uploadedAt: new Date().toISOString(),
                    uploadedBy: currentUserName,
                    uploadedByUid: currentUser?.uid || ''
                });
            }

            allRemitos[remIndex] = { ...remito, documentos: existingDocs };
            await updateDoc(doc(db, 'ordenes_compra', order.id), {
                remitos: allRemitos,
                updatedAt: serverTimestamp()
            });

            closeModal('modal-doc');
            showToast(files.length === 1 ? 'Documento adjuntado' : `${files.length} documentos adjuntados`);
        } catch (err) {
            console.error(err);
            showToast(err.message || 'Error al subir documentos', 'error');
        } finally {
            btn.disabled = false;
            btn.innerHTML = '<span class="material-symbols-outlined text-[16px]">upload_file</span> Subir Documentos';
        }
    });

    // Filtros tabla principal
    document.getElementById('search-oc-input')?.addEventListener('input', (e) => {
        searchTerm = e.target.value || '';
        renderOrderTable();
    });

    document.getElementById('filter-zona-select')?.addEventListener('change', (e) => {
        filterZona = e.target.value || 'todas';
        renderOrderTable();
    });

    document.getElementById('filter-estado-select')?.addEventListener('change', (e) => {
        filterEstado = e.target.value || 'todos';
        renderOrderTable();
    });

    document.getElementById('btn-clear-oc-filters')?.addEventListener('click', () => {
        searchTerm = '';
        filterZona = 'todas';
        filterEstado = 'todos';
        const s = document.getElementById('search-oc-input');
        const z = document.getElementById('filter-zona-select');
        const es = document.getElementById('filter-estado-select');
        if (s) s.value = '';
        if (z) z.value = 'todas';
        if (es) es.value = 'todos';
        renderOrderTable();
    });

    // Filtros Facturación por OC
    document.getElementById('fact-detalle-search')?.addEventListener('input', (e) => {
        factDetalleSearch = e.target.value || '';
        renderFacturacionDetalleTable();
    });
    document.getElementById('fact-detalle-zona')?.addEventListener('change', (e) => {
        factDetalleZona = e.target.value || 'todas';
        renderFacturacionDetalleTable();
    });
    document.getElementById('fact-detalle-estado')?.addEventListener('change', (e) => {
        factDetalleEstado = e.target.value || 'todos';
        renderFacturacionDetalleTable();
    });

    // Botones filtro Cupos por Zona
    document.querySelectorAll('.cupo-zona-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            filterCupoZona = btn.dataset.cupoZona || 'todas';
            document.querySelectorAll('.cupo-zona-btn').forEach(b => {
                const active = b.dataset.cupoZona === filterCupoZona;
                b.className = active
                    ? 'cupo-zona-btn px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider bg-emerald-600 text-white cursor-pointer whitespace-nowrap'
                    : 'cupo-zona-btn px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-300 cursor-pointer whitespace-nowrap';
            });
            renderCuposView();
        });
    });

    // Inicializar Mapa Interactivo PBA
    pbaMapController = createInteractivePbaMap({
        onFilterOrdersByZone: (zona) => {
            filterZona = zona;
            const zSel = document.getElementById('filter-zona-select');
            if (zSel) zSel.value = zona;
            switchView('ordenes');
            renderOrderTable();
            showToast(`Mostrando órdenes de ${zona}`, 'info');
        }
    });
    pbaMapController.init();

    // Tecla Escape cierra modales/drawer en orden de prioridad
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        const viewer = document.getElementById('modal-viewer');
        if (viewer && !viewer.classList.contains('hidden')) {
            closeViewer();
            return;
        }
        const authModal = document.getElementById('modal-facturacion-auth');
        if (authModal && !authModal.classList.contains('hidden')) {
            closeModal('modal-facturacion-auth');
            return;
        }
        for (const id of ['modal-doc', 'modal-remito', 'modal-oc']) {
            const m = document.getElementById(id);
            if (m && !m.classList.contains('hidden')) {
                closeModal(id);
                return;
            }
        }
        const drawer = document.getElementById('drawer-oc-detail');
        if (drawer && !drawer.classList.contains('hidden')) {
            closeOrderDrawer();
            return;
        }
        if (activeView === 'mapa' && pbaMapController?.stepBack) {
            pbaMapController.stepBack();
        }
    });
};

// --- Listener Firestore Órdenes ---
const startOrdersListener = () => {
    if (unsubscribeOrders) unsubscribeOrders();
    const q = query(collection(db, 'ordenes_compra'), orderBy('createdAt', 'desc'));
    unsubscribeOrders = onSnapshot(q, (snapshot) => {
        allOrders = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
        updateKPIs();
        renderOrderTable();
        if (selectedOrderId) renderOrderDetail();
        if (pbaMapController) pbaMapController.setOrders(allOrders);
        if (activeView === 'facturacion' && isFacturacionUnlocked()) {
            renderFacturacionDashboard();
        }
    }, (error) => {
        console.error('Error cargando órdenes de compra:', error);
        showToast('Error al cargar órdenes de compra', 'error');
    });
};

// --- Auth Guard Estricto ---
document.addEventListener('DOMContentLoaded', () => {
    initForms();

    onAuthStateChanged(auth, async (user) => {
        if (!user) {
            window.location.href = '../login.html';
            return;
        }

        try {
            const userSnap = await getDoc(doc(db, 'users', user.uid));
            if (!userSnap.exists()) {
                window.location.href = '../login.html';
                return;
            }

            const userData = userSnap.data();
            const userApps = Array.isArray(userData.apps) ? userData.apps : [];

            localStorage.setItem('userApps', JSON.stringify(userApps));
            localStorage.setItem('userEmail', String(userData.email || user.email || '').toLowerCase());
            if (userData.name) localStorage.setItem('userName', userData.name);
            if (userData.role_ordenes_compra) {
                localStorage.setItem('roleOrdenesCompra', userData.role_ordenes_compra);
            } else {
                localStorage.removeItem('roleOrdenesCompra');
            }

            if (typeof window.refreshGlobalSidebar === 'function') {
                window.refreshGlobalSidebar();
            }

            if (!userApps.includes('ordenes_compra')) {
                if (userApps.includes('pedidos')) {
                    window.location.href = '../pedidos-internos/menu.html';
                } else if (userApps.includes('deposito')) {
                    window.location.href = '../deposito/menu.html';
                } else {
                    const roleFolder = userData.role === 'supervisor' ? 'supervisor' : userData.role === 'mantenimiento' ? 'mantenimiento' : 'operario';
                    window.location.href = `../${roleFolder}/menu.html`;
                }
                return;
            }

            currentUser = user;
            currentUserName = userData.name || user.email;
            isAdmin = userData.role_ordenes_compra === 'admin' || userData.role_ordenes_compra === 'supervisor';

            const nameEl = document.getElementById('header-user-name');
            if (nameEl) nameEl.textContent = currentUserName;

            // Controles exclusivos de Supervisor/Admin (se eliminan por completo del DOM si no es supervisor)
            const btnNueva = document.getElementById('btn-nueva-oc');
            const btnExport = document.getElementById('btn-export-excel');
            const btnConfig = document.getElementById('btn-supervisor-config');
            const btnFactCfg = document.getElementById('btn-fact-to-config');
            const linkAdminGlobal = document.getElementById('link-cfg-admin-global');
            const emailLower = String(userData.email || user.email || '').toLowerCase();
            const isSystemOwner = userApps.includes('admin') || emailLower === 'santiagoezequielgil@gmail.com';

            if (isAdmin) {
                btnNueva?.classList.remove('hidden');
                btnNueva?.classList.add('flex');
                btnExport?.classList.remove('hidden');
                btnExport?.classList.add('flex');
                btnConfig?.classList.remove('hidden');
                btnConfig?.classList.add('flex');
                btnFactCfg?.classList.remove('hidden');
                btnFactCfg?.classList.add('flex');
                if (isSystemOwner) {
                    linkAdminGlobal?.classList.remove('hidden');
                    linkAdminGlobal?.classList.add('flex');
                } else {
                    linkAdminGlobal?.remove();
                }
            } else {
                btnNueva?.remove();
                btnExport?.remove();
                btnConfig?.remove();
                btnFactCfg?.remove();
                linkAdminGlobal?.remove();
                document.getElementById('view-supervisor-config')?.remove();
            }

            document.getElementById('auth-gate-overlay')?.classList.add('hidden');
            const shell = document.getElementById('app-shell');
            if (shell) {
                shell.classList.remove('hidden');
                shell.classList.add('flex');
            }

            updateFacturacionLockUI();
            startConfigListener();
            startOrdersListener();
        } catch (err) {
            console.error('Error verificando acceso a Órdenes de Compra:', err);
            window.location.href = '../login.html';
        }
    });
});
