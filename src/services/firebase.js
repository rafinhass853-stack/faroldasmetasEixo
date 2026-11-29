import { initializeApp, getApps } from "firebase/app";
import { getFirestore } from "firebase/firestore";
import { getAuth } from "firebase/auth";
import { getStorage } from "firebase/storage";
import { getAnalytics, isSupported } from "firebase/analytics";

// Configuração pública do aplicativo Web Firebase.
// Não depende de variáveis do GitHub Actions para compilar no Hosting.
const firebaseConfig = {
  apiKey: "AIzaSyBX8zVo6GZaghQer6mQetlBJG5w6sH41HE",
  authDomain: "faroldasmetaseixo.firebaseapp.com",
  projectId: "faroldasmetaseixo",
  storageBucket: "faroldasmetaseixo.firebasestorage.app",
  messagingSenderId: "549584145820",
  appId: "1:549584145820:web:5abd21607a2a88b54f0c59",
  measurementId: "G-RH9KS37JPK",
};

const configured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId);
export const firebaseApp = configured ? (getApps().length ? getApps()[0] : initializeApp(firebaseConfig)) : null;
export const db = firebaseApp ? getFirestore(firebaseApp) : null;
export const auth = firebaseApp ? getAuth(firebaseApp) : null;
export const storage = firebaseApp ? getStorage(firebaseApp, "gs://faroldasmetaseixo.firebasestorage.app") : null;
export let analytics = null;

if (firebaseApp && typeof window !== "undefined") {
  isSupported()
    .then((supported) => {
      if (supported) analytics = getAnalytics(firebaseApp);
    })
    .catch(() => {});
}

export const isFirebaseConfigured = configured;
