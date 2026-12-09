import { getApp, getApps, initializeApp } from "firebase/app";
import { getAuth, connectAuthEmulator } from "firebase/auth";
import { getFirestore, connectFirestoreEmulator } from "firebase/firestore";
import { getStorage, connectStorageEmulator } from "firebase/storage";
import { getAnalytics, isSupported } from "firebase/analytics";

// Esses identificadores sao PUBLICOS do cliente Firebase; credenciais de servico
// e segredos devem existir somente no backend/ambiente de deploy.
const publicDefaults = {
  apiKey: "AIzaSyBX8zVo6GZaghQer6mQetlBJG5w6sH41HE",
  authDomain: "faroldasmetaseixo.firebaseapp.com",
  projectId: "faroldasmetaseixo",
  storageBucket: "faroldasmetaseixo.firebasestorage.app",
  messagingSenderId: "549584145820",
  appId: "1:549584145820:web:5abd21607a2a88b54f0c59",
  measurementId: "G-RH9KS37JPK",
};

export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || publicDefaults.apiKey,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || publicDefaults.authDomain,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || publicDefaults.projectId,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || publicDefaults.storageBucket,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || publicDefaults.messagingSenderId,
  appId: import.meta.env.VITE_FIREBASE_APP_ID || publicDefaults.appId,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || publicDefaults.measurementId,
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.appId && firebaseConfig.projectId
);

export const firebaseApp = isFirebaseConfigured
  ? (getApps().length ? getApp() : initializeApp(firebaseConfig))
  : null;
export const auth = firebaseApp ? getAuth(firebaseApp) : null;
export const db = firebaseApp ? getFirestore(firebaseApp) : null;
export const storage = firebaseApp ? getStorage(firebaseApp) : null;
export let analytics = null;

const emulatorMode = import.meta.env.DEV && import.meta.env.VITE_FIREBASE_EMULATORS === "true";
if (emulatorMode && auth && db && storage && !globalThis.__eixoWebEmulatorsConnected) {
  const host = import.meta.env.VITE_FIREBASE_EMULATOR_HOST || "127.0.0.1";
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, host, 8080);
  connectStorageEmulator(storage, host, 9199);
  globalThis.__eixoWebEmulatorsConnected = true;
}

if (firebaseApp && typeof window !== "undefined" && !emulatorMode) {
  isSupported()
    .then((supported) => {
      if (supported) analytics = getAnalytics(firebaseApp);
    })
    .catch(() => {
      // Analytics e opcional e nao deve bloquear o restante do sistema.
    });
}
