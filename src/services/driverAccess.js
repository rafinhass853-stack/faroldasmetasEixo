import { auth } from "./firebase";

const defaultBase = "https://us-central1-faroldasmetaseixo.cloudfunctions.net";
const configuredBase = import.meta.env.VITE_FIREBASE_FUNCTIONS_BASE_URL || defaultBase;
const baseUrl = configuredBase.replace(/\/+$/, "");

async function call(name, data, secure = false) {
  if (!auth) throw new Error("Firebase Authentication indisponível.");
  const headers = { "Content-Type": "application/json" };
  if (secure) {
    if (!auth.currentUser) throw new Error("Faça login com uma conta administradora.");
    headers.Authorization = "Bearer " + await auth.currentUser.getIdToken();
  }
  const res = await fetch(`${baseUrl}/${name}`, {
    method: "POST",
    headers,
    body: JSON.stringify(data),
  });
  const result = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(result.error || `Falha no serviço (${res.status}).`);
  return result;
}

export async function driverToken(matricula, senha) {
  const result = await call("driverLogin", { matricula: String(matricula).trim(), senha });
  return result.token;
}

export async function manageDriverAccess(driverId, role, senha) {
  return call("manageDriverAccess", { driverId, role, ...(senha ? { senha } : {}) }, true);
}
