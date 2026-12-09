import { getApp, getApps, initializeApp } from "firebase/app";
import {
  getAuth,
  initializeAuth,
  getReactNativePersistence,
  connectAuthEmulator,
} from "firebase/auth";
import { getFirestore, connectFirestoreEmulator } from "firebase/firestore";
import { getStorage, connectStorageEmulator } from "firebase/storage";
import AsyncStorage from "@react-native-async-storage/async-storage";

const publicDefaults = {
  apiKey: "AIzaSyBX8zVo6GZaghQer6mQetlBJG5w6sH41HE",
  authDomain: "faroldasmetaseixo.firebaseapp.com",
  projectId: "faroldasmetaseixo",
  storageBucket: "faroldasmetaseixo.firebasestorage.app",
  messagingSenderId: "549584145820",
  appId: "1:549584145820:web:5abd21607a2a88b54f0c59",
};

const config = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY || publicDefaults.apiKey,
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN || publicDefaults.authDomain,
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID || publicDefaults.projectId,
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET || publicDefaults.storageBucket,
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || publicDefaults.messagingSenderId,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID || publicDefaults.appId,
};

export const firebaseApp = getApps().length ? getApp() : initializeApp(config);

let authInstance;
try {
  authInstance = initializeAuth(firebaseApp, {
    persistence: getReactNativePersistence(AsyncStorage),
  });
} catch (error) {
  if (error?.code !== "auth/already-initialized") throw error;
  authInstance = getAuth(firebaseApp);
}

export const auth = authInstance;
export const db = getFirestore(firebaseApp);
export const storage = getStorage(firebaseApp);

if (__DEV__ && process.env.EXPO_PUBLIC_FIREBASE_EMULATORS === "true" &&
    !globalThis.__eixoMobileEmulatorsConnected) {
  const host = process.env.EXPO_PUBLIC_FIREBASE_EMULATOR_HOST || "10.0.2.2";
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, host, 8080);
  connectStorageEmulator(storage, host, 9199);
  globalThis.__eixoMobileEmulatorsConnected = true;
}
