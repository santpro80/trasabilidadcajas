// app.js - Módulo Órdenes de Compra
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

let currentUser = null;
let currentUserName = 'Usuario';
let isAdmin = false; // Nunca se muestra en la UI (ninguno debe saber su rol)

let allOrders = [];
let selectedOrderId = null;
let filterEstado = 'todos';
let searchTerm = '';
let unsubscribeOrders = null;
let currentViewerBlobUrl = null;

// --- Helpers UI ---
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

// --- Visor / Descarga de Documentos ---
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
            const typedBlob = isPdf
                ? new Blob([rawBlob], { type: 'application/pdf' })
                : rawBlob;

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

// --- Renderizado de KPIs y Listado ---
const updateKPIs = () => {
    const total = allOrders.length;
    const pendientes = allOrders.filter(o => o.estado === 'Pendiente' || o.estado === 'Parcial').length;
    const completas = allOrders.filter(o => o.estado === 'Completa' || o.estado === 'Cerrada').length;
    const totalRemitos = allOrders.reduce((acc, o) => acc + (Array.isArray(o.remitos) ? o.remitos.length : 0), 0);

    document.getElementById('kpi-total-oc').textContent = total;
    document.getElementById('kpi-pendientes').textContent = pendientes;
    document.getElementById('kpi-completas').textContent = completas;
    document.getElementById('kpi-remitos').textContent = totalRemitos;
};

const getFilteredOrders = () => {
    const term = searchTerm.trim().toLowerCase();
    return allOrders.filter(order => {
        if (filterEstado !== 'todos' && (order.estado || 'Pendiente') !== filterEstado) {
            return false;
        }
        if (!term) return true;

        const inOrder =
            (order.numero || '').toLowerCase().includes(term) ||
            (order.proveedor || '').toLowerCase().includes(term) ||
            (order.observaciones || '').toLowerCase().includes(term) ||
            (order.pdfOrden?.fileName || '').toLowerCase().includes(term);

        if (inOrder) return true;

        const remitos = Array.isArray(order.remitos) ? order.remitos : [];
        return remitos.some(r =>
            (r.numero || '').toLowerCase().includes(term) ||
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
        const remitos = Array.isArray(order.remitos) ? order.remitos : [];
        const totalDocs = remitos.reduce((sum, r) => sum + (Array.isArray(r.documentos) ? r.documentos.length : 0), 0);
        const estado = order.estado || 'Pendiente';
        const hasPdf = Boolean(order.pdfOrden && (order.pdfOrden.oneDriveId || order.pdfOrden.oneDrivePath));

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
                <p class="text-xs font-bold text-slate-600 dark:text-slate-300 mt-1 truncate">${escapeHtml(order.proveedor || 'Sin proveedor')}</p>
                <div class="flex items-center justify-between gap-2 mt-3 pt-2.5 border-t border-slate-200/70 dark:border-slate-800/80">
                    <span class="text-[10px] font-bold text-slate-400">${formatDateShort(order.fecha)}</span>
                    <div class="flex items-center gap-1.5 flex-wrap justify-end">
                        <span class="px-2 py-0.5 rounded text-[9px] font-black uppercase ${hasPdf ? 'bg-rose-500/10 text-rose-500' : 'bg-slate-200/70 dark:bg-slate-800 text-slate-400'}">
                            ${hasPdf ? 'PDF OC' : 'Sin PDF'}
                        </span>
                        <span class="px-2 py-0.5 rounded text-[9px] font-black uppercase bg-blue-500/10 text-blue-500">
                            ${remitos.length} Rem.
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

// --- Renderizado de Detalle ---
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
    const remitos = Array.isArray(order.remitos) ? order.remitos : [];
    const hasPdf = Boolean(order.pdfOrden && (order.pdfOrden.oneDriveId || order.pdfOrden.oneDrivePath));

    const adminOrderControls = isAdmin ? `
        <div class="flex items-center gap-2">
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
        <span class="px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-widest border ${getEstadoBadgeClass(estado)}">${escapeHtml(estado)}</span>
    `;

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

    const remitosHtml = remitos.length === 0 ? `
        <div class="py-10 px-4 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700/80 text-center text-slate-400">
            <span class="material-symbols-outlined text-3xl opacity-50 mb-1.5 block">local_shipping</span>
            <p class="text-xs font-black uppercase tracking-widest">Sin remitos adjuntos todavía</p>
            <p class="text-[11px] mt-1">Usá el botón "Agregar Remito" para vincular uno o varios remitos a esta orden.</p>
        </div>
    ` : remitos.map(rem => {
        const docs = Array.isArray(rem.documentos) ? rem.documentos : [];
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
                                ${escapeHtml(docItem.fileName)} • ${formatBytes(docItem.size)} • ${escapeHtml(docItem.uploadedBy || '')}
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
                <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200/70 dark:border-slate-800">
                    <div>
                        <div class="flex items-center gap-2 flex-wrap">
                            <span class="material-symbols-outlined text-blue-500 text-[18px]">local_shipping</span>
                            <span class="font-mono text-sm font-black text-slate-900 dark:text-white tracking-wider">${escapeHtml(rem.numero)}</span>
                            <span class="text-[10px] font-bold text-slate-400 uppercase">• ${formatDateShort(rem.fecha)}</span>
                        </div>
                        ${rem.observaciones ? `<p class="text-xs text-slate-500 dark:text-slate-400 mt-1">${escapeHtml(rem.observaciones)}</p>` : ''}
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                        <button type="button" data-action="add-doc" data-remito-id="${rem.id}" data-remito-num="${escapeHtml(rem.numero)}" class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer transition-colors">
                            <span class="material-symbols-outlined text-[15px]">attach_file</span>
                            Adjuntar Doc
                        </button>
                        ${isAdmin ? `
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
        <!-- Cabecera de la Orden -->
        <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
            <div>
                <div class="flex items-center gap-2.5 flex-wrap">
                    <span class="font-mono text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-wider">${escapeHtml(order.numero)}</span>
                </div>
                <p class="text-sm font-bold text-emerald-600 dark:text-emerald-400 mt-1">${escapeHtml(order.proveedor || 'Sin proveedor')}</p>
                <p class="text-[11px] font-bold text-slate-400 uppercase tracking-wider mt-1">
                    Fecha: ${formatDateShort(order.fecha)} • Cargado por ${escapeHtml(order.createdBy || 'Usuario')}
                </p>
                ${order.observaciones ? `<p class="text-xs text-slate-600 dark:text-slate-300 mt-2.5 bg-slate-100 dark:bg-black/20 px-3 py-2 rounded-xl border border-slate-200/70 dark:border-slate-800">${escapeHtml(order.observaciones)}</p>` : ''}
            </div>
            ${adminOrderControls}
        </div>

        <!-- PDF de la Orden de Compra -->
        <div>
            <h3 class="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 mb-2.5">Documento de la Orden de Compra</h3>
            ${pdfSectionHtml}
        </div>

        <!-- Remitos y sus Documentos -->
        <div class="space-y-3">
            <div class="flex items-center justify-between gap-2">
                <h3 class="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">Remitos Asociados (${remitos.length})</h3>
                <button type="button" id="btn-add-remito" class="px-3.5 py-2 rounded-xl bg-villalba-blue hover:bg-blue-600 text-white text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-md shadow-blue-500/20 cursor-pointer transition-all active:scale-95">
                    <span class="material-symbols-outlined text-[16px]">add</span>
                    Agregar Remito
                </button>
            </div>
            <div class="space-y-3">
                ${remitosHtml}
            </div>
        </div>
    `;

    bindDetailEvents(order);
};

// --- Eventos del Panel de Detalle ---
const bindDetailEvents = (order) => {
    // Cambiar estado (admin)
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

    // Editar orden (admin)
    document.getElementById('btn-edit-oc')?.addEventListener('click', () => {
        if (!isAdmin) return;
        document.getElementById('modal-oc-title').textContent = `Editar Orden ${order.numero}`;
        document.getElementById('oc-edit-id').value = order.id;
        document.getElementById('oc-numero').value = order.numero || '';
        document.getElementById('oc-fecha').value = order.fecha || '';
        document.getElementById('oc-proveedor').value = order.proveedor || '';
        document.getElementById('oc-estado').value = order.estado || 'Pendiente';
        document.getElementById('oc-observaciones').value = order.observaciones || '';
        document.getElementById('oc-pdf-file').value = '';
        openModal('modal-oc');
    });

    // Eliminar orden (admin)
    document.getElementById('btn-delete-oc')?.addEventListener('click', async () => {
        if (!isAdmin) return;
        if (!confirm(`¿Seguro que querés eliminar la Orden de Compra "${order.numero}" y todos sus remitos asociados?`)) return;
        try {
            showToast('Eliminando orden...', 'info');
            if (order.pdfOrden?.oneDriveId) {
                await deleteOneDriveFile(order.pdfOrden.oneDriveId);
            }
            const remitos = Array.isArray(order.remitos) ? order.remitos : [];
            for (const r of remitos) {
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

    // Ver / Descargar PDF de la OC
    document.getElementById('btn-view-oc-pdf')?.addEventListener('click', () => {
        openFileDocument(order.pdfOrden, false);
    });
    document.getElementById('btn-download-oc-pdf')?.addEventListener('click', () => {
        openFileDocument(order.pdfOrden, true);
    });

    // Subir / Reemplazar PDF de la OC (admin)
    document.getElementById('input-replace-oc-pdf')?.addEventListener('change', async (e) => {
        if (!isAdmin) return;
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            showToast('Subiendo PDF de la orden...', 'info');
            const folder = `${OC_ROOT_FOLDER}/${sanitizeSegment(order.numero)}`;
            const uploaded = await uploadFileToOneDrive(file, folder, `OC_${sanitizeSegment(order.numero)}_${Date.now()}.pdf`);
            if (order.pdfOrden?.oneDriveId) {
                await deleteOneDriveFile(order.pdfOrden.oneDriveId);
            }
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

    // Abrir modal Agregar Remito
    document.getElementById('btn-add-remito')?.addEventListener('click', () => {
        document.getElementById('form-remito').reset();
        document.getElementById('remito-fecha').value = new Date().toISOString().split('T')[0];
        openModal('modal-remito');
    });

    // Eventos dentro de cada Remito (Adjuntar doc, ver/descargar/borrar doc, borrar remito)
    const detailContent = document.getElementById('oc-detail-content');
    detailContent.querySelectorAll('[data-action]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const action = btn.dataset.action;
            const remitoId = btn.dataset.remitoId;
            const docId = btn.dataset.docId;
            const remitos = Array.isArray(order.remitos) ? [...order.remitos] : [];
            const remIndex = remitos.findIndex(r => r.id === remitoId);
            if (remIndex === -1) return;
            const remito = remitos[remIndex];

            if (action === 'add-doc') {
                document.getElementById('form-doc').reset();
                document.getElementById('doc-remito-id').value = remitoId;
                document.getElementById('modal-doc-subtitle').textContent = `Orden ${order.numero} • Remito ${remito.numero}`;
                openModal('modal-doc');
                return;
            }

            if (action === 'delete-remito') {
                if (!isAdmin) return;
                if (!confirm(`¿Eliminar el remito "${remito.numero}" y todos sus documentos adjuntos?`)) return;
                try {
                    showToast('Eliminando remito...', 'info');
                    for (const d of (remito.documentos || [])) {
                        if (d.oneDriveId) await deleteOneDriveFile(d.oneDriveId);
                    }
                    remitos.splice(remIndex, 1);
                    await updateDoc(doc(db, 'ordenes_compra', order.id), {
                        remitos,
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
                    if (targetDoc.oneDriveId) {
                        await deleteOneDriveFile(targetDoc.oneDriveId);
                    }
                    docs.splice(docIndex, 1);
                    remitos[remIndex] = { ...remito, documentos: docs };
                    await updateDoc(doc(db, 'ordenes_compra', order.id), {
                        remitos,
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

// --- Formularios ---
const initForms = () => {
    // Cerrar modales
    document.querySelectorAll('[data-close-modal]').forEach(btn => {
        btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });
    document.getElementById('btn-close-viewer')?.addEventListener('click', closeViewer);

    // Botón Nueva Orden (solo admin)
    document.getElementById('btn-nueva-oc')?.addEventListener('click', () => {
        if (!isAdmin) return;
        document.getElementById('form-oc').reset();
        document.getElementById('oc-edit-id').value = '';
        document.getElementById('modal-oc-title').textContent = 'Nueva Orden de Compra';
        document.getElementById('oc-fecha').value = new Date().toISOString().split('T')[0];
        document.getElementById('oc-estado').value = 'Pendiente';
        openModal('modal-oc');
    });

    // Submit Orden de Compra (Crear o Editar)
    document.getElementById('form-oc')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!isAdmin) return;

        const editId = document.getElementById('oc-edit-id').value.trim();
        const numero = document.getElementById('oc-numero').value.trim().toUpperCase();
        const fecha = document.getElementById('oc-fecha').value;
        const proveedor = document.getElementById('oc-proveedor').value.trim();
        const estado = document.getElementById('oc-estado').value;
        const observaciones = document.getElementById('oc-observaciones').value.trim();
        const pdfFile = document.getElementById('oc-pdf-file').files?.[0] || null;
        const btn = document.getElementById('btn-submit-oc');

        if (!numero || !proveedor || !fecha) return;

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

            if (editId) {
                const existing = allOrders.find(o => o.id === editId);
                const payload = {
                    numero,
                    fecha,
                    proveedor,
                    estado,
                    observaciones,
                    updatedAt: serverTimestamp()
                };
                if (pdfOrdenMeta) {
                    if (existing?.pdfOrden?.oneDriveId) {
                        await deleteOneDriveFile(existing.pdfOrden.oneDriveId);
                    }
                    payload.pdfOrden = pdfOrdenMeta;
                }
                await updateDoc(doc(db, 'ordenes_compra', editId), payload);
                showToast('Orden actualizada correctamente');
            } else {
                const docRef = await addDoc(collection(db, 'ordenes_compra'), {
                    numero,
                    fecha,
                    proveedor,
                    estado,
                    observaciones,
                    pdfOrden: pdfOrdenMeta,
                    remitos: [],
                    createdAt: serverTimestamp(),
                    createdBy: currentUserName,
                    createdByUid: currentUser?.uid || '',
                    updatedAt: serverTimestamp()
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

    // Submit Agregar Remito
    document.getElementById('form-remito')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const order = allOrders.find(o => o.id === selectedOrderId);
        if (!order) return;

        const numero = document.getElementById('remito-numero').value.trim().toUpperCase();
        const fecha = document.getElementById('remito-fecha').value;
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
                observaciones,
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

    // Submit Adjuntar Documentos a un Remito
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

        const remitos = Array.isArray(order.remitos) ? [...order.remitos] : [];
        const remIndex = remitos.findIndex(r => r.id === remitoId);
        if (remIndex === -1) return;

        btn.disabled = true;
        btn.innerHTML = '<span class="material-symbols-outlined text-[16px] animate-spin">sync</span> Subiendo...';

        try {
            const remito = remitos[remIndex];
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

            remitos[remIndex] = { ...remito, documentos: existingDocs };

            await updateDoc(doc(db, 'ordenes_compra', order.id), {
                remitos,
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

    // Buscador y filtros
    document.getElementById('search-oc-input')?.addEventListener('input', (e) => {
        searchTerm = e.target.value || '';
        renderOrderList();
    });

    document.querySelectorAll('.estado-filter-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            filterEstado = btn.dataset.estado || 'todos';
            document.querySelectorAll('.estado-filter-btn').forEach(b => {
                if (b.dataset.estado === filterEstado) {
                    b.className = 'estado-filter-btn px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider bg-emerald-600 text-white cursor-pointer transition-all';
                } else {
                    b.className = 'estado-filter-btn px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer transition-all';
                }
            });
            renderOrderList();
        });
    });

    // ESC cierra modales
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closeViewer();
            closeModal('modal-oc');
            closeModal('modal-remito');
            closeModal('modal-doc');
        }
    });
};

// --- Listener Firestore en tiempo real ---
const startOrdersListener = () => {
    if (unsubscribeOrders) unsubscribeOrders();
    const q = query(collection(db, 'ordenes_compra'), orderBy('createdAt', 'desc'));
    unsubscribeOrders = onSnapshot(q, (snapshot) => {
        allOrders = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
        updateKPIs();
        renderOrderList();
        renderOrderDetail();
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

            // Bloqueo estricto: si NO tiene asignada la app, redirigir de inmediato sin mostrar nada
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
            isAdmin = userData.role_ordenes_compra === 'admin';

            // Mostrar nombre de usuario (SIN mostrar nunca el rol)
            const nameEl = document.getElementById('header-user-name');
            if (nameEl) nameEl.textContent = currentUserName;

            // Mostrar botón "Nueva Orden" solo si es admin (sin ningún texto que mencione roles)
            const btnNueva = document.getElementById('btn-nueva-oc');
            if (btnNueva) {
                if (isAdmin) {
                    btnNueva.classList.remove('hidden');
                    btnNueva.classList.add('flex');
                } else {
                    btnNueva.remove();
                }
            }

            // Revelar interfaz una vez validado
            document.getElementById('auth-gate-overlay')?.classList.add('hidden');
            const shell = document.getElementById('app-shell');
            if (shell) {
                shell.classList.remove('hidden');
                shell.classList.add('flex');
            }

            startOrdersListener();
        } catch (err) {
            console.error('Error verificando acceso a Órdenes de Compra:', err);
            window.location.href = '../login.html';
        }
    });
});
