// admin.js - Módulo Admin Global (Usuarios, Permisos, Seguridad y Configuración)
import { initializeApp, getApps } from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js';
import { getAuth, createUserWithEmailAndPassword as createSecondaryUser, signOut as signOutSecondary } from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js';
import {
    auth, db, onAuthStateChanged,
    doc, getDoc, setDoc, updateDoc, collection, getDocs, query, where, orderBy, onSnapshot, serverTimestamp
} from '../../supervisor/js/firebase-config.js';

// Dueño principal del sistema (siempre tiene acceso al tile Admin aunque no esté en su lista apps)
const OWNER_EMAILS = ['santiagoezequielgil@gmail.com'];
const ADMIN_CONFIG_PATH = ['system', 'admin_config'];
const OD_CLOUD_FUNCTION_URL = 'https://us-central1-cajas-secuela.cloudfunctions.net/refrescarTokenOneDrive';
const OD_SEED_TIMESTAMP = new Date('2026-11-03T12:00:00Z').getTime();
const OD_INITIAL_TOKEN = 'M.C501_BL2.0.U.MsaArtifacts.-CqObiN744T10f4vcaQjWbLIt!IpYYGVMKpbBQKxbqh4HyaAgUGSKPz*Lmmt8nqEm3u5UG8HKMJouHsZEtQyI8rjD*4rG4EHey!TxTedIQIeuigRDdXMUBKi8FKKAEuVpV34lrfAkzpbIvcaOajL9Ibr4OqhEcIw0P3IYoXRIIp!7j*SDXGGpRBeqn7SpiUes7QR!k2EAJn*2muW1Bvu1maQ*6gSzW3Z!64CNca6WfBaUHuLHfJiHHeTqJAGrYsxwBl3qwHtFb4nJRL0C2b3E2z9VjJ5ujaY9J3au9NpmfKhhQ3PDVcG9GGAMRd!WISvJvjZfYACN3SG5ogMuzxKAPU7jyVGnmtgcXNfTmOy7xzRt';

// Instancia secundaria de Firebase para crear usuarios sin cerrar la sesión del Admin
const FIREBASE_CONFIG = {
    apiKey: 'AIzaSyBtj9fa0St2IMZgo4jfNPsz_3EMVtioyGU',
    authDomain: 'cajas-secuela.firebaseapp.com',
    projectId: 'cajas-secuela',
    storageBucket: 'cajas-secuela.firebasestorage.app',
    messagingSenderId: '551056516132',
    appId: '1:551056516132:web:88b9da72dd8dd1a8e7a4b1',
    measurementId: 'G-SZDRGMZS4X'
};

function getSecondaryAuth() {
    const existing = getApps().find(a => a.name === 'admin_user_creator');
    const secApp = existing || initializeApp(FIREBASE_CONFIG, 'admin_user_creator');
    return getAuth(secApp);
}

// --- SHA-256 determinístico (funciona en HTTPS, localhost y HTTP LAN) ---
function sha256Hex(ascii) {
    const rightRotate = (value, amount) => (value >>> amount) | (value << (32 - amount));
    const maxWord = Math.pow(2, 32);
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
    for (let i = 0; i < bytes.length; i++) words[i >> 2] |= bytes[i] << ((3 - (i % 4)) * 8);
    words[bytes.length >> 2] |= 0x80 << ((3 - (bytes.length % 4)) * 8);
    words[(((bytes.length + 8) >> 6) << 4) + 14] = Math.floor(bitLen / maxWord);
    words[(((bytes.length + 8) >> 6) << 4) + 15] = bitLen >>> 0;

    const w = new Array(64);
    for (let j = 0; j < words.length; j += 16) {
        let a = hash[0], b = hash[1], c = hash[2], d = hash[3];
        let e = hash[4], f = hash[5], g = hash[6], h = hash[7];
        for (let i = 0; i < 64; i++) {
            if (i < 16) w[i] = words[j + i] | 0;
            else {
                const s0 = rightRotate(w[i - 15], 7) ^ rightRotate(w[i - 15], 18) ^ (w[i - 15] >>> 3);
                const s1 = rightRotate(w[i - 2], 17) ^ rightRotate(w[i - 2], 19) ^ (w[i - 2] >>> 10);
                w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
            }
            const S1 = rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25);
            const ch = (e & f) ^ ((~e) & g);
            const t1 = (h + S1 + ch + k[i] + w[i]) | 0;
            const S0 = rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22);
            const maj = (a & b) ^ (a & c) ^ (b & c);
            const t2 = (S0 + maj) | 0;
            h = g; g = f; f = e; e = (d + t1) | 0;
            d = c; c = b; b = a; a = (t1 + t2) | 0;
        }
        hash[0] = (hash[0] + a) | 0; hash[1] = (hash[1] + b) | 0;
        hash[2] = (hash[2] + c) | 0; hash[3] = (hash[3] + d) | 0;
        hash[4] = (hash[4] + e) | 0; hash[5] = (hash[5] + f) | 0;
        hash[6] = (hash[6] + g) | 0; hash[7] = (hash[7] + h) | 0;
    }
    return hash.map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
}

const PASS_SALT = 'terian_admin_global_v1::';
const hashAdminPassword = (plain) => sha256Hex(PASS_SALT + String(plain || ''));
const DEFAULT_ADMIN_PASS = '48482094';
const DEFAULT_ADMIN_HASH = hashAdminPassword(DEFAULT_ADMIN_PASS);
const SESSION_UNLOCK_KEY = 'terian_admin_unlock_hash_v1';

// --- Estado global ---
let currentUser = null;
let currentUserName = 'Admin';
let fallbackRedirectUrl = '../login.html';
let adminPassHash = DEFAULT_ADMIN_HASH;
let isDefaultPass = true;
let passUpdatedBy = '';
let passUpdatedAt = '';
let adminUnlocked = false;
let initializedData = false;
let unsubscribeConfig = null;

let allUsers = [];
let sectorsList = [];
let sectorNames = {};
let usersSearch = '';
let usersFilterApp = 'todas';

const formatSectorLabel = (code) => {
    const c = String(code || '').trim();
    if (!c) return '';
    const name = sectorNames[c];
    return name ? `${c} — ${name}` : c;
};

// --- Helpers ---
const escapeHtml = (str) => String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const showToast = (msg, type = 'success') => {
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
    text.textContent = msg;
    requestAnimationFrame(() => toast.classList.remove('translate-y-24', 'opacity-0'));
    clearTimeout(window._adminToastTimer);
    window._adminToastTimer = setTimeout(() => toast.classList.add('translate-y-24', 'opacity-0'), 3500);
};

const getRedirectForUser = (userData) => {
    const apps = Array.isArray(userData?.apps) ? userData.apps : [];
    const role = userData?.role || 'operario';
    if (apps.includes('trazabilidad') || !Array.isArray(userData?.apps)) {
        const folder = role === 'supervisor' ? 'supervisor' : role === 'mantenimiento' ? 'mantenimiento' : 'operario';
        return `../${folder}/menu.html`;
    }
    if (apps.includes('pedidos')) return '../pedidos-internos/menu.html';
    if (apps.includes('deposito')) return '../deposito/menu.html';
    if (apps.includes('flujos')) return '../flujos/index.html';
    if (apps.includes('ordenes_compra')) return '../ordenes-compra/index.html';
    return '../login.html';
};

// --- Tabs ---
const switchTab = (tabName) => {
    ['usuarios', 'registrar', 'sistema'].forEach(t => {
        const panel = document.getElementById(`tab-${t}`);
        if (panel) panel.classList.toggle('hidden', t !== tabName);
    });
    document.querySelectorAll('.admin-tab-btn').forEach(btn => {
        const active = btn.dataset.adminTab === tabName;
        btn.className = active
            ? 'admin-tab-btn px-4 py-2 rounded-xl text-[11px] font-black uppercase tracking-wider bg-violet-600 text-white shadow-md shadow-violet-600/20 flex items-center gap-2 transition-all cursor-pointer'
            : 'admin-tab-btn px-4 py-2 rounded-xl text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 flex items-center gap-2 transition-all cursor-pointer';
    });
};

// --- Desbloqueo / Bloqueo con contraseña maestra ---
const showLockScreen = () => {
    const lock = document.getElementById('admin-lock-screen');
    const shell = document.getElementById('admin-shell');
    if (shell) {
        shell.classList.add('hidden');
        shell.classList.remove('flex');
    }
    if (lock) {
        lock.classList.remove('hidden');
        lock.classList.add('flex');
    }
    const input = document.getElementById('input-admin-pass');
    if (input) {
        input.value = '';
        input.type = 'password';
        setTimeout(() => input.focus(), 80);
    }
    document.getElementById('admin-unlock-error')?.classList.add('hidden');
};

const unlockAdminPanel = async () => {
    adminUnlocked = true;
    try { sessionStorage.setItem(SESSION_UNLOCK_KEY, adminPassHash); } catch (_) {}

    const lock = document.getElementById('admin-lock-screen');
    const shell = document.getElementById('admin-shell');
    if (lock) {
        lock.classList.add('hidden');
        lock.classList.remove('flex');
    }
    if (shell) {
        shell.classList.remove('hidden');
        shell.classList.add('flex');
    }

    if (!initializedData) {
        initializedData = true;
        await Promise.all([loadSectors(), loadAllUsers(), loadOneDriveStatus()]);
    }
    renderPassConfigUI();
};

const lockAdminPanel = () => {
    adminUnlocked = false;
    try { sessionStorage.removeItem(SESSION_UNLOCK_KEY); } catch (_) {}
    showLockScreen();
    showToast('Panel Admin bloqueado', 'info');
};

const isSessionUnlocked = () => {
    if (adminUnlocked) return true;
    try {
        return sessionStorage.getItem(SESSION_UNLOCK_KEY) === adminPassHash;
    } catch (_) {
        return false;
    }
};

// --- Listener configuración Admin ---
const startAdminConfigListener = () => {
    if (unsubscribeConfig) unsubscribeConfig();
    return new Promise((resolve) => {
        let resolved = false;
        unsubscribeConfig = onSnapshot(doc(db, ...ADMIN_CONFIG_PATH), (snap) => {
            const prevHash = adminPassHash;
            if (snap.exists()) {
                const d = snap.data() || {};
                adminPassHash = d.adminPassHash || DEFAULT_ADMIN_HASH;
                isDefaultPass = adminPassHash === DEFAULT_ADMIN_HASH;
                passUpdatedBy = d.passUpdatedBy || '';
                passUpdatedAt = d.passUpdatedAt || '';
            } else {
                adminPassHash = DEFAULT_ADMIN_HASH;
                isDefaultPass = true;
            }

            if (prevHash && prevHash !== adminPassHash) {
                try {
                    if (sessionStorage.getItem(SESSION_UNLOCK_KEY) !== adminPassHash && adminUnlocked) {
                        adminUnlocked = false;
                        sessionStorage.removeItem(SESSION_UNLOCK_KEY);
                        showLockScreen();
                    }
                } catch (_) {}
            }
            renderPassConfigUI();
            if (!resolved) {
                resolved = true;
                resolve();
            }
        }, (err) => {
            console.warn('[Admin Config] Usando contraseña inicial:', err);
            if (!resolved) {
                resolved = true;
                resolve();
            }
        });
    });
};

const renderPassConfigUI = () => {
    const badge = document.getElementById('cfg-admin-pass-badge');
    const meta = document.getElementById('cfg-admin-pass-meta');
    if (badge) {
        if (isDefaultPass) {
            badge.textContent = 'Inicial';
            badge.className = 'px-2.5 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider bg-amber-500/15 text-amber-500 border border-amber-500/30 shrink-0';
        } else {
            badge.textContent = 'Personalizada';
            badge.className = 'px-2.5 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 shrink-0';
        }
    }
    if (meta) {
        let when = '';
        if (passUpdatedAt) {
            try { when = new Date(passUpdatedAt).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }); } catch (_) {}
        }
        meta.textContent = passUpdatedBy
            ? `Última modificación: ${passUpdatedBy}${when ? ` (${when})` : ''}. Almacenada con hash SHA-256 en Firestore.`
            : 'Almacenada con hash SHA-256 en Firestore. Podés cambiarla en cualquier momento.';
    }
};

// --- Usuarios ---
const loadAllUsers = async () => {
    const tbody = document.getElementById('users-tbody');
    try {
        const snap = await getDocs(collection(db, 'users'));
        allUsers = snap.docs.map(d => ({ id: d.id, ...d.data() }))
            .sort((a, b) => String(a.name || a.username || '').localeCompare(String(b.name || b.username || ''), 'es'));
        updateUsersKPIs();
        renderUsersTable();
    } catch (err) {
        console.error('Error cargando usuarios:', err);
        if (tbody) tbody.innerHTML = `<tr><td colspan="5" class="py-12 text-center text-rose-500 text-xs font-bold">Error al cargar usuarios.</td></tr>`;
    }
};

const getEffectiveApps = (u) => Array.isArray(u.apps) ? u.apps : [];

const updateUsersKPIs = () => {
    const total = allUsers.length;
    const tz = allUsers.filter(u => {
        const a = u.apps;
        return Array.isArray(a) ? a.includes('trazabilidad') : true; // Legacy sin campo apps entran a TZ
    }).length;
    const pd = allUsers.filter(u => getEffectiveApps(u).includes('pedidos')).length;
    const dp = allUsers.filter(u => getEffectiveApps(u).includes('deposito')).length;
    const fl = allUsers.filter(u => getEffectiveApps(u).includes('flujos')).length;
    const oc = allUsers.filter(u => getEffectiveApps(u).includes('ordenes_compra')).length;

    document.getElementById('kpi-users-total').textContent = total;
    document.getElementById('kpi-users-tz').textContent = tz;
    document.getElementById('kpi-users-pd').textContent = pd;
    document.getElementById('kpi-users-dp').textContent = dp;
    document.getElementById('kpi-users-fl-oc').textContent = `${fl} / ${oc}`;
};

const APP_BADGE_META = {
    trazabilidad:   { label: 'TZ', cls: 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30', title: 'Trazabilidad' },
    pedidos:        { label: 'PD', cls: 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30', title: 'Pedidos Internos' },
    deposito:       { label: 'DP', cls: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/30', title: 'Depósito' },
    flujos:         { label: 'FL', cls: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 border-cyan-500/30', title: 'Flujos y Procesos' },
    ordenes_compra: { label: 'OC', cls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30', title: 'Órdenes de Compra' },
    admin:          { label: 'AD', cls: 'bg-violet-500/15 text-violet-600 dark:text-violet-400 border-violet-500/30', title: 'Admin Global' }
};

const renderUsersTable = () => {
    const tbody = document.getElementById('users-tbody');
    const countEl = document.getElementById('users-count-text');
    if (!tbody) return;

    const term = usersSearch.trim().toLowerCase();
    const filtered = allUsers.filter(u => {
        if (usersFilterApp === 'legacy') {
            if (Array.isArray(u.apps)) return false;
        } else if (usersFilterApp !== 'todas') {
            if (!getEffectiveApps(u).includes(usersFilterApp)) return false;
        }
        if (!term) return true;
        return String(u.name || '').toLowerCase().includes(term) ||
            String(u.username || '').toLowerCase().includes(term) ||
            String(u.email || '').toLowerCase().includes(term);
    });

    if (countEl) countEl.textContent = `Mostrando ${filtered.length} de ${allUsers.length}`;

    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="py-12 text-center text-slate-400 text-xs font-bold">No se encontraron usuarios con ese filtro.</td></tr>`;
        return;
    }

    tbody.innerHTML = filtered.map(u => {
        const isLegacy = !Array.isArray(u.apps);
        const apps = getEffectiveApps(u);
        const badges = apps.map(a => {
            const m = APP_BADGE_META[a];
            if (!m) return '';
            return `<span title="${m.title}" class="inline-flex px-1.5 py-0.5 rounded text-[10px] font-black border ${m.cls}">${m.label}</span>`;
        }).join('') + (isLegacy ? `<span title="Usuario antiguo sin lista explícita (entra a Trazabilidad)" class="inline-flex px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-amber-500/15 text-amber-500 border border-amber-500/30">Legacy TZ</span>` : '');

        const roleParts = [];
        if (u.role) roleParts.push(`TZ: ${u.role}${u.sector ? ` (${formatSectorLabel(u.sector)})` : ''}`);
        if (u.role_pedidos) roleParts.push(`PD: ${u.role_pedidos}`);
        if (u.role_deposito) roleParts.push(`DP: ${u.role_deposito}`);
        if (u.role_ordenes_compra) roleParts.push(`OC: ${u.role_ordenes_compra}`);

        const initial = String(u.name || u.username || u.email || '?').charAt(0).toUpperCase();

        return `
            <tr data-edit-uid="${escapeHtml(u.id)}" class="hover:bg-violet-500/[0.04] dark:hover:bg-white/[0.03] transition-colors cursor-pointer">
                <td class="py-3 px-4">
                    <div class="flex items-center gap-3">
                        <div class="size-9 rounded-xl bg-violet-500/15 text-violet-600 dark:text-violet-400 font-black text-xs flex items-center justify-center shrink-0">${escapeHtml(initial)}</div>
                        <div class="min-w-0">
                            <p class="font-black text-slate-900 dark:text-white truncate">${escapeHtml(u.name || 'Sin nombre')}</p>
                            <p class="font-mono text-[10px] font-bold text-slate-400">@${escapeHtml(u.username || 'N/A')}</p>
                        </div>
                    </div>
                </td>
                <td class="py-3 px-4 text-slate-600 dark:text-slate-300 font-medium">${escapeHtml(u.email || '-')}</td>
                <td class="py-3 px-4">
                    <div class="flex flex-wrap gap-1">${badges || '<span class="text-[11px] text-slate-400">Sin apps</span>'}</div>
                </td>
                <td class="py-3 px-4">
                    <p class="text-[11px] font-bold text-slate-600 dark:text-slate-300 leading-snug">${escapeHtml(roleParts.join(' • ') || '-')}</p>
                </td>
                <td class="py-3 px-4 text-right">
                    <button type="button" data-btn-edit-uid="${escapeHtml(u.id)}" class="px-3 py-1.5 rounded-xl bg-violet-500/15 hover:bg-violet-600 text-violet-600 dark:text-violet-300 hover:text-white border border-violet-500/25 text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1 transition-all cursor-pointer">
                        <span class="material-symbols-outlined text-[14px]">edit</span>
                        Editar
                    </button>
                </td>
            </tr>
        `;
    }).join('');

    tbody.querySelectorAll('[data-edit-uid]').forEach(tr => {
        tr.addEventListener('click', (e) => {
            if (e.target.closest('button')) return;
            openEditUserDrawer(tr.dataset.editUid);
        });
    });
    tbody.querySelectorAll('[data-btn-edit-uid]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            openEditUserDrawer(btn.dataset.btnEditUid);
        });
    });
};

// --- Drawer editar usuario ---
const syncEditDrawerConfigSections = () => {
    document.getElementById('edit-cfg-trazabilidad')?.classList.toggle('hidden', !document.getElementById('edit-app-trazabilidad')?.checked);
    document.getElementById('edit-cfg-pedidos')?.classList.toggle('hidden', !document.getElementById('edit-app-pedidos')?.checked);
    document.getElementById('edit-cfg-deposito')?.classList.toggle('hidden', !document.getElementById('edit-app-deposito')?.checked);
    document.getElementById('edit-cfg-ordenes-compra')?.classList.toggle('hidden', !document.getElementById('edit-app-ordenes-compra')?.checked);
};

const openEditUserDrawer = (uid) => {
    const u = allUsers.find(x => x.id === uid);
    if (!u) return;

    document.getElementById('edit-user-id').value = u.id;
    document.getElementById('edit-drawer-title').textContent = u.name || 'Editar Usuario';
    document.getElementById('edit-drawer-subtitle').textContent = `@${u.username || 'N/A'} • ${u.email || ''}`;
    document.getElementById('edit-name').value = u.name || '';
    document.getElementById('edit-username').value = u.username || '';
    document.getElementById('edit-email').value = u.email || '';

    const apps = getEffectiveApps(u);
    const isLegacy = !Array.isArray(u.apps);
    document.getElementById('edit-app-trazabilidad').checked = isLegacy ? true : apps.includes('trazabilidad');
    document.getElementById('edit-app-pedidos').checked = apps.includes('pedidos');
    document.getElementById('edit-app-deposito').checked = apps.includes('deposito');
    document.getElementById('edit-app-flujos').checked = apps.includes('flujos');
    document.getElementById('edit-app-ordenes-compra').checked = apps.includes('ordenes_compra');
    document.getElementById('edit-app-admin').checked = apps.includes('admin');

    document.getElementById('edit-role').value = u.role || 'operario';
    document.getElementById('edit-sector').value = u.sector || '';
    document.getElementById('edit-role-pedidos').value = u.role_pedidos || 'operario';
    document.getElementById('edit-sector-pedidos').value = u.sector_pedidos || '';
    document.getElementById('edit-role-deposito').value = u.role_deposito || 'operario';
    document.getElementById('edit-role-ordenes-compra').value = u.role_ordenes_compra || 'operario';

    syncEditDrawerConfigSections();
    document.getElementById('drawer-edit-user')?.classList.remove('hidden');
    document.body.classList.add('overflow-hidden');
};

const closeEditUserDrawer = () => {
    document.getElementById('drawer-edit-user')?.classList.add('hidden');
    document.body.classList.remove('overflow-hidden');
};

// --- Sectores ---
const populateSectorSelects = () => {
    const regSel = document.getElementById('reg-tz-sector');
    const editSel = document.getElementById('edit-sector');
    const opts = '<option value="">Sin sector</option>' + sectorsList.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(formatSectorLabel(s))}</option>`).join('');
    if (regSel) regSel.innerHTML = '<option value="" disabled selected>Sector Trazabilidad...</option>' + sectorsList.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(formatSectorLabel(s))}</option>`).join('');
    if (editSel) editSel.innerHTML = opts;
};

const renderSectorsChips = () => {
    const box = document.getElementById('admin-sectors-chips');
    if (!box) return;
    box.innerHTML = sectorsList.map((s, idx) => `
        <span class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-500/10 border border-blue-500/25 text-blue-600 dark:text-blue-400 text-xs font-black uppercase">
            ${escapeHtml(formatSectorLabel(s))}
            <button type="button" data-del-sector="${idx}" class="hover:text-rose-500 cursor-pointer flex items-center" title="Quitar sector">
                <span class="material-symbols-outlined text-[14px]">close</span>
            </button>
        </span>
    `).join('') || '<span class="text-xs text-slate-400">Sin sectores configurados.</span>';

    box.querySelectorAll('[data-del-sector]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const idx = Number(btn.dataset.delSector);
            const code = sectorsList[idx];
            const label = formatSectorLabel(code);
            if (!confirm(`¿Quitar el sector "${label}" de la lista?`)) return;
            const nextList = sectorsList.filter((_, i) => i !== idx);
            const nextNames = { ...sectorNames };
            delete nextNames[code];
            try {
                await setDoc(doc(db, 'config', 'sectors_list'), { list: nextList, names: nextNames });
                sectorsList = nextList;
                sectorNames = nextNames;
                renderSectorsChips();
                populateSectorSelects();
                renderUsersTable();
                showToast(`Sector ${label} eliminado`);
            } catch (err) {
                showToast('Error al actualizar sectores', 'error');
            }
        });
    });
};

const loadSectors = async () => {
    try {
        const snap = await getDoc(doc(db, 'config', 'sectors_list'));
        if (snap.exists() && Array.isArray(snap.data().list)) {
            const data = snap.data();
            sectorsList = data.list;
            sectorNames = (data.names && typeof data.names === 'object') ? { ...data.names } : {};
        } else {
            sectorsList = ['002', '004', '005', '007', '008'];
            sectorNames = {};
            await setDoc(doc(db, 'config', 'sectors_list'), { list: sectorsList, names: sectorNames });
        }
        populateSectorSelects();
        renderSectorsChips();
        if (allUsers.length > 0) renderUsersTable();
    } catch (err) {
        console.error('Error cargando sectores:', err);
    }
};

// --- OneDrive Status (Global) ---
const loadOneDriveStatus = async () => {
    const pill = document.getElementById('admin-od-pill');
    const meta = document.getElementById('admin-od-meta');
    if (!pill || !meta) return;

    try {
        const snap = await getDoc(doc(db, 'system', 'onedrive_config'));
        const daysSinceSeed = Math.floor((Date.now() - OD_SEED_TIMESTAMP) / (1000 * 60 * 60 * 24));
        if (snap.exists()) {
            const d = snap.data() || {};
            const updatedStr = d.updatedIso ? new Date(d.updatedIso).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : 'Desconocida';
            if (daysSinceSeed >= 80) {
                pill.textContent = `Advertencia (${daysSinceSeed}d)`;
                pill.className = 'px-2.5 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider bg-amber-500/15 text-amber-500 border border-amber-500/30 shrink-0';
            } else {
                pill.textContent = 'Activo';
                pill.className = 'px-2.5 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 shrink-0';
            }
            meta.textContent = `Última auto-renovación en Firebase: ${updatedStr}. Días desde carga manual base: ${daysSinceSeed}.`;
        } else {
            pill.textContent = 'Sin doc en BD';
            pill.className = 'px-2.5 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider bg-amber-500/15 text-amber-500 border border-amber-500/30 shrink-0';
            meta.textContent = 'Se usa el token inicial embebido hasta la próxima renovación.';
        }
    } catch (err) {
        pill.textContent = 'Error';
        pill.className = 'px-2.5 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider bg-rose-500/15 text-rose-500 border border-rose-500/30 shrink-0';
        meta.textContent = err.message;
    }
};

// --- Bind Eventos UI ---
const bindEvents = () => {
    // Tabs
    document.querySelectorAll('.admin-tab-btn').forEach(btn => {
        btn.addEventListener('click', () => switchTab(btn.dataset.adminTab));
    });

    // Toggle ver/ocultar contraseña
    document.querySelectorAll('[data-toggle-pass]').forEach(btn => {
        btn.addEventListener('click', () => {
            const input = document.getElementById(btn.dataset.togglePass);
            const icon = btn.querySelector('.material-symbols-outlined');
            if (!input) return;
            const show = input.type === 'password';
            input.type = show ? 'text' : 'password';
            if (icon) icon.textContent = show ? 'visibility_off' : 'visibility';
        });
    });

    // Volver desde Lock Screen
    document.getElementById('btn-admin-back-home')?.addEventListener('click', () => {
        window.location.href = fallbackRedirectUrl;
    });

    // Bloquear manualmente
    document.getElementById('btn-admin-lock-now')?.addEventListener('click', lockAdminPanel);

    // Unlock submit
    document.getElementById('form-admin-unlock')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const input = document.getElementById('input-admin-pass');
        const errEl = document.getElementById('admin-unlock-error');
        const card = document.getElementById('admin-lock-card');
        const entered = input?.value || '';

        if (hashAdminPassword(entered) === adminPassHash) {
            errEl?.classList.add('hidden');
            await unlockAdminPanel();
            showToast('Panel Admin desbloqueado');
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

    // Filtros tabla usuarios
    document.getElementById('users-search-input')?.addEventListener('input', (e) => {
        usersSearch = e.target.value || '';
        renderUsersTable();
    });
    document.getElementById('users-filter-app')?.addEventListener('change', (e) => {
        usersFilterApp = e.target.value || 'todas';
        renderUsersTable();
    });
    document.getElementById('btn-reload-users')?.addEventListener('click', async () => {
        await loadAllUsers();
        showToast('Lista de usuarios actualizada', 'info');
    });

    // Drawer cerrar
    document.getElementById('btn-close-user-drawer')?.addEventListener('click', closeEditUserDrawer);
    document.getElementById('btn-cancel-user-drawer')?.addEventListener('click', closeEditUserDrawer);
    document.getElementById('drawer-user-backdrop')?.addEventListener('click', closeEditUserDrawer);

    // Checkboxes drawer editar
    ['edit-app-trazabilidad', 'edit-app-pedidos', 'edit-app-deposito', 'edit-app-ordenes-compra'].forEach(id => {
        document.getElementById(id)?.addEventListener('change', syncEditDrawerConfigSections);
    });

    // Guardar edición de usuario
    document.getElementById('form-edit-user')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const uid = document.getElementById('edit-user-id').value;
        if (!uid) return;

        const apps = [];
        if (document.getElementById('edit-app-trazabilidad').checked) apps.push('trazabilidad');
        if (document.getElementById('edit-app-pedidos').checked) apps.push('pedidos');
        if (document.getElementById('edit-app-deposito').checked) apps.push('deposito');
        if (document.getElementById('edit-app-flujos').checked) apps.push('flujos');
        if (document.getElementById('edit-app-ordenes-compra').checked) apps.push('ordenes_compra');
        if (document.getElementById('edit-app-admin').checked) apps.push('admin');

        const updates = {
            name: document.getElementById('edit-name').value.trim(),
            apps,
            role: document.getElementById('edit-role').value,
            sector: document.getElementById('edit-sector').value || '',
            role_pedidos: document.getElementById('edit-role-pedidos').value,
            sector_pedidos: document.getElementById('edit-sector-pedidos').value || '',
            role_deposito: document.getElementById('edit-role-deposito').value,
            role_ordenes_compra: document.getElementById('edit-role-ordenes-compra').value
        };

        const btn = document.getElementById('btn-save-user');
        btn.disabled = true;
        try {
            await updateDoc(doc(db, 'users', uid), updates);

            const idx = allUsers.findIndex(x => x.id === uid);
            if (idx !== -1) allUsers[idx] = { ...allUsers[idx], ...updates };

            if (currentUser && uid === currentUser.uid) {
                localStorage.setItem('userApps', JSON.stringify(apps));
                localStorage.setItem('userRole', updates.role);
                localStorage.setItem('rolePedidos', updates.role_pedidos);
                localStorage.setItem('roleDeposito', updates.role_deposito);
                localStorage.setItem('roleOrdenesCompra', updates.role_ordenes_compra);
                if (updates.name) localStorage.setItem('userName', updates.name);
                if (typeof window.refreshGlobalSidebar === 'function') window.refreshGlobalSidebar();
            }

            updateUsersKPIs();
            renderUsersTable();
            closeEditUserDrawer();
            showToast('Usuario actualizado correctamente');
        } catch (err) {
            console.error(err);
            showToast('Error al guardar cambios del usuario', 'error');
        } finally {
            btn.disabled = false;
        }
    });

    // Checkboxes registro nuevo usuario
    const syncRegConfigs = () => {
        document.getElementById('reg-cfg-trazabilidad')?.classList.toggle('hidden', !document.getElementById('reg-app-trazabilidad')?.checked);
        document.getElementById('reg-cfg-pedidos')?.classList.toggle('hidden', !document.getElementById('reg-app-pedidos')?.checked);
        document.getElementById('reg-cfg-deposito')?.classList.toggle('hidden', !document.getElementById('reg-app-deposito')?.checked);
        document.getElementById('reg-cfg-ordenes-compra')?.classList.toggle('hidden', !document.getElementById('reg-app-ordenes-compra')?.checked);
    };
    ['reg-app-trazabilidad', 'reg-app-pedidos', 'reg-app-deposito', 'reg-app-ordenes-compra'].forEach(id => {
        document.getElementById(id)?.addEventListener('change', syncRegConfigs);
    });

    // Registrar nuevo usuario con instancia secundaria (NO cierra sesión del Admin)
    document.getElementById('form-admin-register')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fb = document.getElementById('reg-feedback');
        const btn = document.getElementById('btn-submit-register');

        const setFb = (msg, ok = false) => {
            if (!fb) return;
            fb.textContent = msg;
            fb.className = `text-xs font-bold text-center ${ok ? 'text-emerald-500' : 'text-rose-500'}`;
            fb.classList.remove('hidden');
        };

        const apps = [];
        if (document.getElementById('reg-app-trazabilidad').checked) apps.push('trazabilidad');
        if (document.getElementById('reg-app-pedidos').checked) apps.push('pedidos');
        if (document.getElementById('reg-app-deposito').checked) apps.push('deposito');
        if (document.getElementById('reg-app-flujos').checked) apps.push('flujos');
        if (document.getElementById('reg-app-ordenes-compra').checked) apps.push('ordenes_compra');

        if (apps.length === 0) {
            setFb('Seleccioná al menos una aplicación.');
            return;
        }

        const name = document.getElementById('reg-name').value.trim();
        const username = document.getElementById('reg-username').value.toUpperCase().replace(/\s+/g, '');
        const email = document.getElementById('reg-email').value.trim();
        const password = document.getElementById('reg-password').value;
        const confirm = document.getElementById('reg-confirm-password').value;

        if (password !== confirm) {
            setFb('Las contraseñas no coinciden.');
            return;
        }
        if (!/^[A-Z0-9]+$/.test(username)) {
            setFb('El usuario solo puede contener letras y números.');
            return;
        }

        const userData = { name, username, email, apps };
        if (apps.includes('trazabilidad')) {
            const sec = document.getElementById('reg-tz-sector').value;
            const role = document.getElementById('reg-tz-role').value;
            if (!sec) { setFb('Elegí un sector para Trazabilidad.'); return; }
            userData.sector = sec;
            userData.role = role;
        }
        if (apps.includes('pedidos')) {
            const sec = document.getElementById('reg-pd-sector').value;
            if (!sec) { setFb('Elegí un sector para Pedidos Internos.'); return; }
            userData.sector_pedidos = sec;
            userData.role_pedidos = document.getElementById('reg-pd-role').value;
        }
        if (apps.includes('deposito')) {
            userData.role_deposito = document.getElementById('reg-dp-role').value;
        }
        if (apps.includes('ordenes_compra')) {
            userData.role_ordenes_compra = document.getElementById('reg-oc-role').value;
        }

        fb?.classList.add('hidden');
        btn.disabled = true;
        btn.innerHTML = '<span class="material-symbols-outlined text-[18px] animate-spin">sync</span> Creando...';

        try {
            const q = query(collection(db, 'users'), where('username', '==', username));
            const existing = await getDocs(q);
            if (!existing.empty) throw new Error('Ese nombre de usuario ya está en uso.');

            const secAuth = getSecondaryAuth();
            const cred = await createSecondaryUser(secAuth, email, password);
            const newUid = cred.user.uid;
            await signOutSecondary(secAuth);

            await setDoc(doc(db, 'users', newUid), userData);
            allUsers.push({ id: newUid, ...userData });
            allUsers.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'es'));
            updateUsersKPIs();
            renderUsersTable();

            document.getElementById('form-admin-register')?.reset();
            syncRegConfigs();
            setFb(`¡Usuario ${username} creado correctamente!`, true);
            showToast(`Usuario ${username} registrado`);
        } catch (err) {
            console.error(err);
            let msg = err.message || 'Error al registrar usuario.';
            if (err.code === 'auth/email-already-in-use') msg = 'Ese correo electrónico ya está registrado.';
            setFb(msg);
            showToast(msg, 'error');
        } finally {
            btn.disabled = false;
            btn.innerHTML = '<span class="material-symbols-outlined text-[18px]">person_add</span> Crear Usuario';
        }
    });

    // Cambiar contraseña maestra Admin
    document.getElementById('form-admin-pass')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const newPass = document.getElementById('cfg-admin-new-pass').value;
        const confirmPass = document.getElementById('cfg-admin-confirm-pass').value;
        const fb = document.getElementById('cfg-admin-pass-feedback');

        const showErr = (m) => {
            if (!fb) return;
            fb.textContent = m;
            fb.className = 'text-xs font-bold text-rose-500';
            fb.classList.remove('hidden');
        };
        if (newPass.length < 4) { showErr('Mínimo 4 caracteres.'); return; }
        if (newPass !== confirmPass) { showErr('Las contraseñas no coinciden.'); return; }

        fb?.classList.add('hidden');
        try {
            const newHash = hashAdminPassword(newPass);
            await setDoc(doc(db, ...ADMIN_CONFIG_PATH), {
                adminPassHash: newHash,
                passUpdatedBy: currentUserName,
                passUpdatedAt: new Date().toISOString(),
                updatedAt: serverTimestamp()
            }, { merge: true });
            try { sessionStorage.setItem(SESSION_UNLOCK_KEY, newHash); } catch (_) {}
            document.getElementById('form-admin-pass')?.reset();
            showToast('Contraseña Admin actualizada');
        } catch (err) {
            showErr('Error al guardar en Firebase.');
        }
    });

    document.getElementById('btn-reset-admin-pass')?.addEventListener('click', async () => {
        if (!confirm('¿Restablecer la contraseña del Panel Admin a la inicial?')) return;
        try {
            await setDoc(doc(db, ...ADMIN_CONFIG_PATH), {
                adminPassHash: DEFAULT_ADMIN_HASH,
                passUpdatedBy: currentUserName,
                passUpdatedAt: new Date().toISOString(),
                updatedAt: serverTimestamp()
            }, { merge: true });
            try { sessionStorage.setItem(SESSION_UNLOCK_KEY, DEFAULT_ADMIN_HASH); } catch (_) {}
            showToast('Contraseña restablecida');
        } catch (err) {
            showToast('Error al restablecer', 'error');
        }
    });

    // Guardar token OneDrive
    document.getElementById('btn-admin-save-od')?.addEventListener('click', async () => {
        const input = document.getElementById('admin-od-input');
        const btn = document.getElementById('btn-admin-save-od');
        const newTok = (input?.value || '').trim();
        if (!newTok) { showToast('Pegá un refresh token primero', 'error'); return; }

        btn.disabled = true;
        btn.textContent = 'Validando...';
        try {
            const res = await fetch(OD_CLOUD_FUNCTION_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ refreshToken: newTok })
            });
            const json = await res.json();
            if (json.error) {
                showToast('Token rechazado por Microsoft', 'error');
                return;
            }
            const finalTok = json.refresh_token || newTok;
            await setDoc(doc(db, 'system', 'onedrive_config'), {
                refreshToken: finalTok,
                seedToken: OD_INITIAL_TOKEN,
                manualOverride: true,
                updatedAt: Date.now(),
                updatedIso: new Date().toISOString()
            }, { merge: true });
            localStorage.setItem('od_refresh_token', finalTok);
            input.value = '';
            showToast('Token OneDrive actualizado en Firebase');
            await loadOneDriveStatus();
        } catch (err) {
            showToast('Error al validar token: ' + err.message, 'error');
        } finally {
            btn.disabled = false;
            btn.textContent = 'Validar y Guardar';
        }
    });

    // Agregar sector (con código y nombre opcional)
    document.getElementById('btn-admin-add-sector')?.addEventListener('click', async () => {
        const input = document.getElementById('admin-new-sector-input');
        const nameInput = document.getElementById('admin-new-sector-name-input');
        const val = (input?.value || '').trim().toUpperCase();
        const nameVal = (nameInput?.value || '').trim().toUpperCase();
        if (!val) return;
        if (sectorsList.includes(val)) {
            showToast('Ese sector ya existe', 'error');
            return;
        }
        const nextList = [...sectorsList, val].sort();
        const nextNames = { ...sectorNames };
        if (nameVal) nextNames[val] = nameVal;
        try {
            await setDoc(doc(db, 'config', 'sectors_list'), { list: nextList, names: nextNames });
            sectorsList = nextList;
            sectorNames = nextNames;
            input.value = '';
            if (nameInput) nameInput.value = '';
            renderSectorsChips();
            populateSectorSelects();
            renderUsersTable();
            showToast(`Sector ${formatSectorLabel(val)} agregado`);
        } catch (err) {
            showToast('Error al agregar sector', 'error');
        }
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeEditUserDrawer();
    });
};

// --- Bootstrap + Auth Guard Estricto ---
document.addEventListener('DOMContentLoaded', () => {
    bindEvents();

    onAuthStateChanged(auth, async (user) => {
        if (!user) {
            window.location.href = '../login.html';
            return;
        }

        try {
            const snap = await getDoc(doc(db, 'users', user.uid));
            if (!snap.exists()) {
                window.location.href = '../login.html';
                return;
            }

            const userData = snap.data();
            const userApps = Array.isArray(userData.apps) ? userData.apps : [];
            const emailLower = String(userData.email || user.email || '').toLowerCase();
            const isOwner = OWNER_EMAILS.includes(emailLower) || userApps.includes('admin');

            localStorage.setItem('userApps', JSON.stringify(userApps));
            localStorage.setItem('userEmail', emailLower);
            if (userData.name) localStorage.setItem('userName', userData.name);
            if (userData.role) localStorage.setItem('userRole', userData.role);
            if (typeof window.refreshGlobalSidebar === 'function') window.refreshGlobalSidebar();

            fallbackRedirectUrl = getRedirectForUser(userData);

            if (!isOwner) {
                window.location.href = fallbackRedirectUrl;
                return;
            }

            currentUser = user;
            currentUserName = userData.name || user.email;
            const nameEl = document.getElementById('header-user-name');
            if (nameEl) nameEl.textContent = currentUserName;

            await startAdminConfigListener();
            document.getElementById('auth-gate-overlay')?.classList.add('hidden');

            if (isSessionUnlocked()) {
                await unlockAdminPanel();
            } else {
                showLockScreen();
            }
        } catch (err) {
            console.error('Error verificando acceso a Admin Global:', err);
            window.location.href = '../login.html';
        }
    });
});
