import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js';
import { getFirestore, doc, getDoc, setDoc, getDocs, collection, query, where, addDoc, serverTimestamp, onSnapshot, orderBy, limit, deleteDoc, startAfter, writeBatch } from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js';

// Import auth and helpers from the existing Principal App for single sign-on
import { auth, onAuthStateChanged, signOut, db as principalDb } from '../../supervisor/js/firebase-config.js';

// Initialize the NEW Deposito Firebase App
const firebaseConfig = {
  apiKey: "AIzaSyDMMWGdRufoYA7I3rMKv_PvySLjs5aGfTc",
  authDomain: "deposito-a7a3d.firebaseapp.com",
  projectId: "deposito-a7a3d",
  storageBucket: "deposito-a7a3d.firebasestorage.app",
  messagingSenderId: "452553052836",
  appId: "1:452553052836:web:2105ba44c33a175b5ccc31"
};

const appDeposito = initializeApp(firebaseConfig, "deposito_app");
const db = getFirestore(appDeposito);

// Rol-based redirection logic for Depósito
export const requireDepositoAuth = (allowedRoles = ['supervisor', 'operario']) => {
    return new Promise((resolve, reject) => {
        onAuthStateChanged(auth, async (user) => {
            if (!user) {
                window.location.href = '../login.html';
                reject('Unauthenticated');
                return;
            }
            
            try {
                // Fetch user role from the principal database!
                const userDoc = await getDoc(doc(principalDb, "users", user.uid));
                if (userDoc.exists()) {
                    const userData = userDoc.data();
                    const userApps = Array.isArray(userData.apps) ? userData.apps : [];
                    const role = userData.role_deposito || userData.role || 'operario';

                    localStorage.setItem('userApps', JSON.stringify(userApps));
                    localStorage.setItem('roleDeposito', role);
                    localStorage.setItem('userEmail', String(userData.email || user.email || '').toLowerCase());
                    if (userData.name) localStorage.setItem('userName', userData.name);
                    if (typeof window.refreshGlobalSidebar === 'function') window.refreshGlobalSidebar();

                    if (!userApps.includes('deposito')) {
                        if (userApps.includes('trazabilidad')) {
                            const f = userData.role === 'supervisor' ? 'supervisor' : userData.role === 'mantenimiento' ? 'mantenimiento' : 'operario';
                            window.location.href = `../${f}/menu.html`;
                        } else if (userApps.includes('pedidos')) {
                            window.location.href = '../pedidos-internos/menu.html';
                        } else if (userApps.includes('flujos')) {
                            window.location.href = '../flujos/index.html';
                        } else if (userApps.includes('ordenes_compra')) {
                            window.location.href = '../ordenes-compra/index.html';
                        } else {
                            window.location.href = '../login.html';
                        }
                        reject('Unauthorized');
                        return;
                    }

                    if (!allowedRoles.includes(role)) {
                        window.location.href = 'carga-datos.html';
                        reject('Unauthorized');
                    } else {
                        resolve({ user, userData: { ...userData, role } });
                    }
                } else {
                    window.location.href = '../login.html';
                    reject('Unauthorized');
                }
            } catch (error) {
                console.error(error);
                reject(error);
            }
        });
    });
};

export {
    auth,
    db, // Esto ahora apunta a deposito-a7a3d
    principalDb, // Exportamos también la principal por si acaso (para traer los usuarios en Auth)
    appDeposito as app,
    onAuthStateChanged,
    signOut,
    doc,
    getDoc,
    setDoc,
    getDocs,
    collection,
    query,
    where,
    addDoc,
    serverTimestamp,
    onSnapshot,
    orderBy,
    limit,
    deleteDoc,
    startAfter,
    writeBatch
};
