// app.js - Módulo Órdenes de Compra (Ministerio de Salud PBA)
import {
    auth, db, onAuthStateChanged,
    doc, getDoc, collection, query, orderBy, onSnapshot,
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
    REGIONES_SANITARIAS,
    CATALOGO_RENGLONES,
    getZonaByRegion,
    getRenglonesByZona,
    findRenglonByNumber
} from './ministerio-data.js';

let currentUser = null;
let currentUserName = 'Usuario';
let isAdmin = false; // Supervisor/Admin ve todo; Operario solo ve lo suyo. NUNCA se expone el rol en la UI.

let allOrders = [];
let selectedOrderId = null;
let activeTab = 'ordenes';
let filterEstado = 'todos';
let filterZona = 'todas';
let filterCupoZona = 'todas';
let searchTerm = '';
let mapaSearchTerm = '';
let unsubscribeOrders = null;
let currentViewerBlobUrl = null;

// Drafts de renglones dentro de modales
let ocRenglonesDraft = [];
let remitoRenglonesDraft = [];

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

const formatCurrency = (val) => {
    const num = Number(val) || 0;
    return '$ ' + num.toLocaleString('es-AR', { maximumFractionDigits: 0 });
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
 * Filtra remitos visibles para el usuario actual:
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

// --- Pestañas ---
const switchTab = (tabName) => {
    if (tabName === 'cupos' && !isAdmin) return;
    activeTab = tabName;

    document.getElementById('view-ordenes')?.classList.toggle('hidden', tabName !== 'ordenes');
    document.getElementById('view-ordenes')?.classList.toggle('flex', tabName === 'ordenes');

    document.getElementById('view-cupos')?.classList.toggle('hidden', tabName !== 'cupos');
    document.getElementById('view-cupos')?.classList.toggle('flex', tabName === 'cupos');

    document.getElementById('view-mapa')?.classList.toggle('hidden', tabName !== 'mapa');
    document.getElementById('view-mapa')?.classList.toggle('flex', tabName === 'mapa');

    document.querySelectorAll('.main-tab-btn').forEach(btn => {
        if (btn.id === 'tab-btn-cupos' && !isAdmin) return;
        const isActive = btn.dataset.tab === tabName;
        btn.className = isActive
            ? 'main-tab-btn px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 bg-emerald-600 text-white shadow-md cursor-pointer transition-all'
            : 'main-tab-btn px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 text-slate-500 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer transition-all';
    });

    if (tabName === 'cupos') renderCuposView();
    if (tabName === 'mapa') renderMapaRegiones();
};

// --- KPIs ---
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
        const totalMonto = allOrders.reduce((acc, o) => acc + (Number(o.monto) || 0), 0);
        const totalRemitos = allOrders.reduce((acc, o) => acc + (Array.isArray(o.remitos) ? o.remitos.length : 0), 0);
        kpi3Label.textContent = 'Monto Total OCs';
        kpi3Value.textContent = formatCurrency(totalMonto);
        kpi3Icon.textContent = 'payments';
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

// --- Listado de Órdenes ---
const getFilteredOrders = () => {
    const term = searchTerm.trim().toLowerCase();
    return allOrders.filter(order => {
        if (filterEstado !== 'todos' && (order.estado || 'Pendiente') !== filterEstado) return false;
        if (filterZona === 'sin_zona' && order.zona) return false;
        if (filterZona !== 'todas' && filterZona !== 'sin_zona' && order.zona !== filterZona) return false;
        if (!term) return true;

        const inOrder =
            (order.numero || '').toLowerCase().includes(term) ||
            (order.unidadEjecutora || order.proveedor || '').toLowerCase().includes(term) ||
            (order.proceso || '').toLowerCase().includes(term) ||
            (order.expediente || '').toLowerCase().includes(term) ||
            (order.zona || '').toLowerCase().includes(term) ||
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

const renderOrderList = () => {
    const container = document.getElementById('oc-list-container');
    const countEl = document.getElementById('oc-list-count');
    const filtered = getFilteredOrders();

    countEl.textContent = filtered.length;

    if (filtered.length === 0) {
        container.innerHTML = `
            <div class="py-14 px-4 text-center text-slate-400">
                <span class="material-symbols-outlined text-3xl opacity-50 mb-2 block">inventory_2</span>
                <p class="text-[11px] font-black uppercase tracking-widest">No hay órdenes para mostrar</p>
            </div>
        `;
        return;
    }

    container.innerHTML = filtered.map(order => {
        const isSelected = order.id === selectedOrderId;
        const visibleRemitos = getVisibleRemitosForOrder(order);
        const totalDocs = visibleRemitos.reduce((sum, r) => sum + (Array.isArray(r.documentos) ? r.documentos.length : 0), 0);
        const estado = order.estado || 'Pendiente';
        const hasPdf = Boolean(order.pdfOrden && (order.pdfOrden.oneDriveId || order.pdfOrden.oneDrivePath));
        const unidad = order.unidadEjecutora || order.proveedor || 'Sin unidad ejecutora';

        return `
            <button type="button" data-order-id="${order.id}" class="oc-list-item w-full text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                isSelected
                    ? 'bg-emerald-500/10 border-emerald-500/60 shadow-md'
                    : 'bg-white/70 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800 hover:border-emerald-500/40'
            }">
                <div class="flex items-start justify-between gap-2">
                    <span class="font-mono text-sm font-black text-slate-900 dark:text-white tracking-wider">${escapeHtml(order.numero)}</span>
                    <span class="px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-widest border ${getEstadoBadgeClass(estado)}">${escapeHtml(estado)}</span>
                </div>
                <p class="text-[11px] font-bold text-slate-600 dark:text-slate-300 mt-1 truncate" title="${escapeHtml(unidad)}">${escapeHtml(unidad)}</p>
                <div class="flex items-center gap-1.5 mt-2 flex-wrap">
                    ${order.zona ? `<span class="px-1.5 py-0.5 rounded text-[9px] font-black uppercase border ${getZonaBadgeClass(order.zona)}">${escapeHtml(order.zona)}${order.regionSanitaria ? ` • Reg. ${escapeHtml(order.regionSanitaria)}` : ''}</span>` : ''}
                    ${order.suc ? `<span class="px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-300">SUC: ${escapeHtml(order.suc)}</span>` : ''}
                    ${isAdmin && Number(order.monto) > 0 ? `<span class="px-1.5 py-0.5 rounded text-[9px] font-black bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">${formatCurrency(order.monto)}</span>` : ''}
                </div>
                <div class="flex items-center justify-between gap-2 mt-3 pt-2.5 border-t border-slate-200/70 dark:border-slate-800/80">
                    <span class="text-[10px] font-bold text-slate-400">${formatDateShort(order.fecha)}</span>
                    <div class="flex items-center gap-1.5 flex-wrap justify-end">
                        <span class="px-2 py-0.5 rounded text-[9px] font-black uppercase ${hasPdf ? 'bg-rose-500/10 text-rose-500' : 'bg-slate-200/70 dark:bg-slate-800 text-slate-400'}">
                            ${hasPdf ? 'PDF OC' : 'Sin PDF'}
                        </span>
                        <span class="px-2 py-0.5 rounded text-[9px] font-black uppercase bg-blue-500/10 text-blue-500">
                            ${visibleRemitos.length} Rem.
                        </span>
                        <span class="px-2 py-0.5 rounded text-[9px] font-black uppercase bg-indigo-500/10 text-indigo-500">
                            ${totalDocs} Doc.
                        </span>
                    </div>
                </div>
            </button>
        `;
    }).join('');

    container.querySelectorAll('.oc-list-item').forEach(btn => {
        btn.addEventListener('click', () => {
            selectedOrderId = btn.dataset.orderId;
            renderOrderList();
            renderOrderDetail();
        });
    });
};

// --- Detalle de Orden de Compra ---
const renderOrderDetail = () => {
    const emptyEl = document.getElementById('oc-detail-empty');
    const contentEl = document.getElementById('oc-detail-content');

    const order = allOrders.find(o => o.id === selectedOrderId);
    if (!order) {
        emptyEl.classList.remove('hidden');
        contentEl.classList.add('hidden');
        contentEl.classList.remove('flex');
        return;
    }

    emptyEl.classList.add('hidden');
    contentEl.classList.remove('hidden');
    contentEl.classList.add('flex');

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

    // Metadata grid (monto solo visible si isAdmin)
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
            ${isAdmin ? `
                <div class="p-3 rounded-xl bg-emerald-500/5 border border-emerald-500/20">
                    <p class="text-[9px] font-black uppercase tracking-widest text-emerald-600 dark:text-emerald-400">Monto OC</p>
                    <p class="text-sm font-black text-emerald-600 dark:text-emerald-400 mt-1">${Number(order.monto) > 0 ? formatCurrency(order.monto) : '-'}</p>
                </div>
            ` : `
                <div class="p-3 rounded-xl bg-slate-50 dark:bg-black/25 border border-slate-200/70 dark:border-slate-800">
                    <p class="text-[9px] font-black uppercase tracking-widest text-slate-400">Fecha OC</p>
                    <p class="text-xs font-black text-slate-800 dark:text-slate-100 mt-1">${formatDateShort(order.fecha)}</p>
                </div>
            `}
        </div>
    `;

    // Renglones de la OC (si tiene)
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
                            ${isAdmin ? '<th class="py-2 px-3 text-right">Subtotal</th>' : ''}
                        </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-200/60 dark:divide-slate-800">
                        ${renglonesOC.map(r => `
                            <tr>
                                <td class="py-2 px-3 font-mono font-black text-emerald-600 dark:text-emerald-400">#${escapeHtml(r.renglon)}</td>
                                <td class="py-2 px-3 font-bold text-slate-700 dark:text-slate-200">${escapeHtml(r.producto)}</td>
                                <td class="py-2 px-3 text-center font-black">${Number(r.cantidad) || 0}</td>
                                ${isAdmin ? `<td class="py-2 px-3 text-right font-mono font-bold text-slate-600 dark:text-slate-300">${formatCurrency((Number(r.cantidad) || 0) * (Number(r.precioUnitario) || 0))}</td>` : ''}
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        </div>
    ` : '';

    // PDF de la Orden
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

    // Remitos (filtrados para operario)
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
            <div class="rounded-2xl bg-white/70 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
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

// --- Cálculo y Renderizado de Cupos por Zona (2 columnas: Pedido en OC vs Entregado en Remitos) ---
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
    if (!isAdmin) return;
    const rows = computeCuposData().filter(r => filterCupoZona === 'todas' || r.zona === filterCupoZona);

    const totalAdj = rows.reduce((s, r) => s + r.cantidadAdjudicada, 0);
    const totalPedOC = rows.reduce((s, r) => s + r.pedidoOC, 0);
    const totalEntRem = rows.reduce((s, r) => s + r.entregadoRemitos, 0);
    const totalMontoAdj = rows.reduce((s, r) => s + r.montoAdjudicado, 0);
    const totalMontoOC = rows.reduce((s, r) => s + r.montoOC, 0);
    const totalMontoRem = rows.reduce((s, r) => s + r.montoRemitos, 0);

    document.getElementById('cupos-summary-cards').innerHTML = `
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

    document.getElementById('cupos-tbody').innerHTML = rows.map(r => `
        <tr class="hover:bg-slate-50 dark:hover:bg-white/5 transition-colors">
            <td class="py-3 px-3">
                <span class="px-2 py-0.5 rounded text-[9px] font-black uppercase border ${getZonaBadgeClass(r.zona)}">${r.zona}</span>
            </td>
            <td class="py-3 px-3 text-center font-mono font-black text-slate-800 dark:text-white">${r.renglon}</td>
            <td class="py-3 px-3">
                <p class="font-bold text-slate-800 dark:text-slate-100 leading-snug">${escapeHtml(r.producto)}</p>
            </td>
            <td class="py-3 px-3 text-right font-mono font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap">${formatCurrency(r.precioUnitario)}</td>
            <td class="py-3 px-3 text-center font-black text-slate-900 dark:text-white">${r.cantidadAdjudicada}</td>
            <td class="py-3 px-3 text-center font-black text-blue-600 dark:text-blue-400 bg-blue-500/5">${r.pedidoOC}</td>
            <td class="py-3 px-3 text-center bg-blue-500/[0.02] ${saldoClass(r.saldoOC, r.cantidadAdjudicada)}">${r.saldoOC}</td>
            <td class="py-3 px-3 text-center font-black text-emerald-600 dark:text-emerald-400 bg-emerald-500/5">${r.entregadoRemitos}</td>
            <td class="py-3 px-3 text-center bg-emerald-500/[0.02] ${saldoClass(r.saldoRemitos, r.cantidadAdjudicada)}">${r.saldoRemitos}</td>
        </tr>
    `).join('');
};

// --- Mapa Zonas PBA ---
const renderMapaRegiones = () => {
    const container = document.getElementById('mapa-regiones-list');
    if (!container) return;
    const term = mapaSearchTerm.trim().toLowerCase();

    const filtered = REGIONES_SANITARIAS.filter(r => {
        if (!term) return true;
        return r.region.toLowerCase() === term ||
            `region ${r.region}`.toLowerCase().includes(term) ||
            `región ${r.region}`.toLowerCase().includes(term) ||
            r.zona.toLowerCase().includes(term) ||
            r.partidos.some(p => p.toLowerCase().includes(term));
    });

    if (filtered.length === 0) {
        container.innerHTML = `<p class="text-xs text-slate-400 text-center py-8">No se encontró ningún partido o región con "${escapeHtml(term)}".</p>`;
        return;
    }

    container.innerHTML = filtered.map(r => `
        <div class="p-3 rounded-xl bg-slate-50 dark:bg-black/25 border border-slate-200 dark:border-slate-800">
            <div class="flex items-center justify-between gap-2 mb-1.5">
                <span class="text-xs font-black text-slate-900 dark:text-white uppercase">Región Sanitaria ${r.region}</span>
                <span class="px-2 py-0.5 rounded text-[9px] font-black uppercase border ${getZonaBadgeClass(r.zona)}">${r.zona}</span>
            </div>
            <p class="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">${escapeHtml(r.partidos.join(' • '))}</p>
        </div>
    `).join('');
};

// --- Exportar Excel (.xlsx) ---
const exportToExcel = () => {
    if (!isAdmin) return;
    if (typeof window.XLSX === 'undefined') {
        showToast('Librería de Excel aún cargando...', 'error');
        return;
    }

    const wb = window.XLSX.utils.book_new();

    // Hoja 1: Seguimiento Órdenes de Compra (mismas columnas oficiales del Ministerio)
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
            'Número proceso de compra': order.proceso || MINISTERIO_DEFAULTS.proceso,
            'Número expediente': order.expediente || MINISTERIO_DEFAULTS.expediente,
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

    // Hoja 2: Cupos por Zona (con las 2 columnas separadas: Pedido en OC vs Entregado en Remitos)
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

    container.innerHTML = ocRenglonesDraft.map((item, idx) => `
        <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs">
            <div class="min-w-0">
                <span class="font-mono font-black text-emerald-500">#${item.renglon}</span>
                <span class="font-bold text-slate-700 dark:text-slate-200 ml-1">${escapeHtml(item.producto)}</span>
            </div>
            <div class="flex items-center gap-2 shrink-0">
                <span class="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-black">${item.cantidad} ud(s)</span>
                <span class="font-mono text-[11px] font-bold text-slate-500">${formatCurrency(item.cantidad * item.precioUnitario)}</span>
                <button type="button" data-remove-oc-renglon="${idx}" class="text-rose-500 hover:text-rose-400 cursor-pointer">
                    <span class="material-symbols-outlined text-[16px]">close</span>
                </button>
            </div>
        </div>
    `).join('');

    container.querySelectorAll('[data-remove-oc-renglon]').forEach(btn => {
        btn.addEventListener('click', () => {
            ocRenglonesDraft.splice(Number(btn.dataset.removeOcRenglon), 1);
            renderOCRenglonesDraft();
            const sum = ocRenglonesDraft.reduce((s, i) => s + (i.cantidad * i.precioUnitario), 0);
            if (ocRenglonesDraft.length > 0) document.getElementById('oc-monto').value = sum;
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
        document.getElementById('oc-proceso').value = order.proceso || MINISTERIO_DEFAULTS.proceso;
        document.getElementById('oc-expediente').value = order.expediente || MINISTERIO_DEFAULTS.expediente;
        document.getElementById('oc-region').value = order.regionSanitaria || '';
        document.getElementById('oc-zona').value = order.zona || '';
        document.getElementById('oc-suc').value = order.suc || MINISTERIO_DEFAULTS.suc;
        document.getElementById('oc-nprd').value = order.nPrd || '';
        document.getElementById('oc-monto').value = Number(order.monto) || '';
        document.getElementById('oc-estado').value = order.estado || 'Pendiente';
        document.getElementById('oc-observaciones').value = order.observaciones || '';
        document.getElementById('oc-pdf-file').value = '';

        ocRenglonesDraft = Array.isArray(order.renglones) ? order.renglones.map(r => ({ ...r })) : [];
        populateRenglonSelect('oc-add-renglon-select', order.zona || '', true);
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

// --- Inicialización de Formularios y Filtros ---
const initForms = () => {
    document.querySelectorAll('[data-close-modal]').forEach(btn => {
        btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });
    document.getElementById('btn-close-viewer')?.addEventListener('click', closeViewer);

    // Tabs
    document.querySelectorAll('.main-tab-btn').forEach(btn => {
        btn.addEventListener('click', () => switchTab(btn.dataset.tab));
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
        document.getElementById('oc-proceso').value = MINISTERIO_DEFAULTS.proceso;
        document.getElementById('oc-expediente').value = MINISTERIO_DEFAULTS.expediente;
        document.getElementById('oc-suc').value = MINISTERIO_DEFAULTS.suc;
        document.getElementById('oc-estado').value = 'Pendiente';

        ocRenglonesDraft = [];
        populateRenglonSelect('oc-add-renglon-select', '', true);
        renderOCRenglonesDraft();
        openModal('modal-oc');
    });

    // Al elegir Región Sanitaria, asigna Zona automáticamente y actualiza los renglones
    document.getElementById('oc-region')?.addEventListener('change', (e) => {
        const z = getZonaByRegion(e.target.value);
        if (z) {
            document.getElementById('oc-zona').value = z;
            populateRenglonSelect('oc-add-renglon-select', z, true);
        }
    });

    document.getElementById('oc-zona')?.addEventListener('change', (e) => {
        populateRenglonSelect('oc-add-renglon-select', e.target.value, true);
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
        // Si la OC no tenía zona, asignársela del renglón
        const zonaEl = document.getElementById('oc-zona');
        if (zonaEl && !zonaEl.value) zonaEl.value = found.zona;

        renderOCRenglonesDraft();
        const total = ocRenglonesDraft.reduce((s, i) => s + (i.cantidad * i.precioUnitario), 0);
        document.getElementById('oc-monto').value = total;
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
        const proceso = document.getElementById('oc-proceso').value.trim() || MINISTERIO_DEFAULTS.proceso;
        const expediente = document.getElementById('oc-expediente').value.trim() || MINISTERIO_DEFAULTS.expediente;
        const regionSanitaria = document.getElementById('oc-region').value;
        const zona = document.getElementById('oc-zona').value || getZonaByRegion(regionSanitaria);
        const suc = document.getElementById('oc-suc').value.trim().toUpperCase();
        const nPrd = document.getElementById('oc-nprd').value.trim().toUpperCase();
        const montoRaw = Number(document.getElementById('oc-monto').value) || 0;
        const monto = montoRaw > 0 ? montoRaw : ocRenglonesDraft.reduce((s, i) => s + (i.cantidad * i.precioUnitario), 0);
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

    // Filtros
    document.getElementById('search-oc-input')?.addEventListener('input', (e) => {
        searchTerm = e.target.value || '';
        renderOrderList();
    });

    document.getElementById('filter-zona-select')?.addEventListener('change', (e) => {
        filterZona = e.target.value || 'todas';
        renderOrderList();
    });

    document.getElementById('filter-estado-select')?.addEventListener('change', (e) => {
        filterEstado = e.target.value || 'todos';
        renderOrderList();
    });

    document.querySelectorAll('.cupo-zona-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            filterCupoZona = btn.dataset.cupoZona || 'todas';
            document.querySelectorAll('.cupo-zona-btn').forEach(b => {
                const active = b.dataset.cupoZona === filterCupoZona;
                b.className = active
                    ? 'cupo-zona-btn px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider bg-emerald-600 text-white cursor-pointer'
                    : 'cupo-zona-btn px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-300 cursor-pointer';
            });
            renderCuposView();
        });
    });

    document.getElementById('mapa-search-input')?.addEventListener('input', (e) => {
        mapaSearchTerm = e.target.value || '';
        renderMapaRegiones();
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closeViewer();
            closeModal('modal-oc');
            closeModal('modal-remito');
            closeModal('modal-doc');
        }
    });
};

// --- Listener Firestore ---
const startOrdersListener = () => {
    if (unsubscribeOrders) unsubscribeOrders();
    const q = query(collection(db, 'ordenes_compra'), orderBy('createdAt', 'desc'));
    unsubscribeOrders = onSnapshot(q, (snapshot) => {
        allOrders = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
        updateKPIs();
        renderOrderList();
        renderOrderDetail();
        if (activeTab === 'cupos' && isAdmin) renderCuposView();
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

            // Controles exclusivos de Admin/Supervisor (sin mencionar ningún rol en la UI)
            const btnNueva = document.getElementById('btn-nueva-oc');
            const btnExport = document.getElementById('btn-export-excel');
            const tabCupos = document.getElementById('tab-btn-cupos');

            if (isAdmin) {
                btnNueva?.classList.remove('hidden');
                btnNueva?.classList.add('flex');
                btnExport?.classList.remove('hidden');
                btnExport?.classList.add('flex');
                tabCupos?.classList.remove('hidden');
                tabCupos?.classList.add('flex');
            } else {
                btnNueva?.remove();
                btnExport?.remove();
                tabCupos?.remove();
                document.getElementById('view-cupos')?.remove();
            }

            document.getElementById('auth-gate-overlay')?.classList.add('hidden');
            const shell = document.getElementById('app-shell');
            if (shell) {
                shell.classList.remove('hidden');
                shell.classList.add('flex');
            }

            renderMapaRegiones();
            startOrdersListener();
        } catch (err) {
            console.error('Error verificando acceso a Órdenes de Compra:', err);
            window.location.href = '../login.html';
        }
    });
});
