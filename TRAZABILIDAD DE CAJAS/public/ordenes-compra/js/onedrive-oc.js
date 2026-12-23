// onedrive-oc.js - Subida, descarga y borrado de documentos de Órdenes de Compra en OneDrive
import { db, doc, getDoc, setDoc } from '../../supervisor/js/firebase-config.js';

const CLOUD_FUNCTION_URL = "https://us-central1-cajas-secuela.cloudfunctions.net/refrescarTokenOneDrive";
const FALLBACK_REFRESH_TOKEN = "M.C501_BL2.0.U.MsaArtifacts.-CqObiN744T10f4vcaQjWbLIt!IpYYGVMKpbBQKxbqh4HyaAgUGSKPz*Lmmt8nqEm3u5UG8HKMJouHsZEtQyI8rjD*4rG4EHey!TxTedIQIeuigRDdXMUBKi8FKKAEuVpV34lrfAkzpbIvcaOajL9Ibr4OqhEcIw0P3IYoXRIIp!7j*SDXGGpRBeqn7SpiUes7QR!k2EAJn*2muW1Bvu1maQ*6gSzW3Z!64CNca6WfBaUHuLHfJiHHeTqJAGrYsxwBl3qwHtFb4nJRL0C2b3E2z9VjJ5ujaY9J3au9NpmfKhhQ3PDVcG9GGAMRd!WISvJvjZfYACN3SG5ogMuzxKAPU7jyVGnmtgcXNfTmOy7xzRt";

export const OC_ROOT_FOLDER = "02-ORDENES-DE-COMPRA";

let cachedAccessToken = null;
let cachedAccessTokenExpiry = 0;

export function sanitizeSegment(text) {
    return String(text || 'SIN_NOMBRE')
        .trim()
        .replace(/[<>:"/\\|?*\x00-\x1F]/g, '-')
        .replace(/\s+/g, ' ')
        .replace(/^\.+|\.+$/g, '')
        .slice(0, 120) || 'ARCHIVO';
}

async function readRefreshTokenFromFirebase() {
    try {
        const snap = await getDoc(doc(db, 'system', 'onedrive_config'));
        if (snap.exists()) {
            const d = snap.data();
            if (d && d.refreshToken) return d.refreshToken;
        }
    } catch (err) {
        console.warn('[OC OneDrive] No se pudo leer token desde Firebase:', err);
    }
    return null;
}

async function saveRefreshTokenToFirebase(newRefreshToken) {
    try {
        await setDoc(doc(db, 'system', 'onedrive_config'), {
            refreshToken: newRefreshToken,
            updatedAt: Date.now(),
            updatedIso: new Date().toISOString()
        }, { merge: true });
    } catch (err) {
        console.warn('[OC OneDrive] No se pudo guardar token renovado en Firebase:', err);
    }
}

export async function getOneDriveAccessToken(forceRefresh = false) {
    if (!forceRefresh && cachedAccessToken && Date.now() < cachedAccessTokenExpiry) {
        return cachedAccessToken;
    }

    const candidates = [];
    const fbToken = await readRefreshTokenFromFirebase();
    if (fbToken) candidates.push(fbToken);

    const lsToken = localStorage.getItem('od_refresh_token');
    if (lsToken && !candidates.includes(lsToken)) candidates.push(lsToken);

    if (!candidates.includes(FALLBACK_REFRESH_TOKEN)) candidates.push(FALLBACK_REFRESH_TOKEN);

    let lastError = null;
    for (const refreshToken of candidates) {
        try {
            const res = await fetch(CLOUD_FUNCTION_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ refreshToken })
            });
            const data = await res.json();
            if (data && !data.error && data.access_token) {
                cachedAccessToken = data.access_token;
                const expiresIn = Number(data.expires_in) || 3500;
                cachedAccessTokenExpiry = Date.now() + Math.max(60, expiresIn - 180) * 1000;

                if (data.refresh_token) {
                    try {
                        localStorage.setItem('od_refresh_token', data.refresh_token);
                    } catch (_) {}
                    saveRefreshTokenToFirebase(data.refresh_token);
                }
                return cachedAccessToken;
            }
            lastError = new Error(data?.error?.message || data?.error || 'Error al obtener token de OneDrive');
        } catch (err) {
            lastError = err;
        }
    }

    throw lastError || new Error('No se pudo conectar con OneDrive. Revisá el token desde Panel Supervisor.');
}

function encodeGraphPath(fullPath) {
    return fullPath
        .split('/')
        .filter(Boolean)
        .map(seg => encodeURIComponent(seg))
        .join('/');
}

/**
 * Sube cualquier archivo (PDF, imagen, Excel, etc.) a OneDrive.
 * Soporta archivos chicos (PUT directo) y grandes (> 3.8 MB mediante sesión de subida).
 */
export async function uploadFileToOneDrive(file, folderPath, customFileName = null) {
    if (!file) throw new Error('Archivo inválido.');

    const token = await getOneDriveAccessToken();
    const safeName = sanitizeSegment(customFileName || file.name);
    const fullPath = `${folderPath}/${safeName}`;
    const encodedPath = encodeGraphPath(fullPath);

    const SIMPLE_LIMIT = 3.8 * 1024 * 1024; // 3.8 MB

    let json = null;

    if (file.size <= SIMPLE_LIMIT) {
        const url = `https://graph.microsoft.com/v1.0/me/drive/root:/${encodedPath}:/content`;
        const res = await fetch(url, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': file.type || 'application/octet-stream'
            },
            body: file
        });

        if (!res.ok) {
            const errText = await res.text();
            throw new Error(`Error subiendo archivo (${res.status}): ${errText}`);
        }
        json = await res.json();
    } else {
        // Sesión de subida por bloques para archivos grandes (> 3.8 MB)
        const sessionUrl = `https://graph.microsoft.com/v1.0/me/drive/root:/${encodedPath}:/createUploadSession`;
        const sessionRes = await fetch(sessionUrl, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                item: { '@microsoft.graph.conflictBehavior': 'replace' }
            })
        });

        if (!sessionRes.ok) {
            const errText = await sessionRes.text();
            throw new Error(`Error creando sesión de subida (${sessionRes.status}): ${errText}`);
        }
        const sessionData = await sessionRes.json();
        const uploadUrl = sessionData.uploadUrl;

        const CHUNK_SIZE = 327680 * 10; // ~3.27 MB (múltiplo exacto de 320 KiB requerido por Graph)
        let start = 0;

        while (start < file.size) {
            const end = Math.min(start + CHUNK_SIZE, file.size);
            const chunk = file.slice(start, end);

            const chunkRes = await fetch(uploadUrl, {
                method: 'PUT',
                headers: {
                    'Content-Length': String(chunk.size),
                    'Content-Range': `bytes ${start}-${end - 1}/${file.size}`
                },
                body: chunk
            });

            if (!chunkRes.ok && chunkRes.status !== 202) {
                const errText = await chunkRes.text();
                throw new Error(`Error subiendo bloque (${chunkRes.status}): ${errText}`);
            }

            if (chunkRes.status === 200 || chunkRes.status === 201) {
                json = await chunkRes.json();
            }
            start = end;
        }
    }

    return {
        oneDriveId: json?.id || '',
        fileName: json?.name || safeName,
        size: file.size,
        mimeType: file.type || 'application/octet-stream',
        oneDrivePath: fullPath,
        webUrl: json?.webUrl || ''
    };
}

/**
 * Descarga el contenido binario (Blob) de un archivo en OneDrive usando Graph API.
 */
export async function fetchOneDriveFileBlob(oneDriveId, oneDrivePath = '') {
    const token = await getOneDriveAccessToken();
    const url = oneDriveId
        ? `https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(oneDriveId)}/content`
        : `https://graph.microsoft.com/v1.0/me/drive/root:/${encodeGraphPath(oneDrivePath)}:/content`;

    const res = await fetch(url, {
        method: 'GET',
        headers: { 'Authorization': `Bearer ${token}` }
    });

    if (!res.ok) {
        throw new Error(`No se pudo descargar el archivo (${res.status}).`);
    }

    return await res.blob();
}

/**
 * Elimina un archivo en OneDrive por su itemId (fallo silencioso si ya no existe).
 */
export async function deleteOneDriveFile(oneDriveId) {
    if (!oneDriveId) return;
    try {
        const token = await getOneDriveAccessToken();
        await fetch(`https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(oneDriveId)}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });
    } catch (err) {
        console.warn('[OC OneDrive] No se pudo borrar el archivo remoto:', err);
    }
}
