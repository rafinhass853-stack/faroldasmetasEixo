import { auth } from "./firebase";

// As duas funções (driverLogin e manageDriverAccess) vivem em
// functions/index.js e precisam estar publicadas no Firebase
// (firebase deploy --only functions). Sem isso o endereço responde
// 404 em HTML — e a tela precisa dizer isso com clareza, em vez de
// mostrar um erro de leitura de JSON.
const base = "https://us-central1-faroldasmetaseixo.cloudfunctions.net/";

async function call(name, data, secure = false) {
  const headers = { "Content-Type": "application/json" };
  if (secure) {
    if (!auth.currentUser) throw new Error("Entre com a conta administrativa para salvar o acesso do condutor.");
    headers.Authorization = "Bearer " + (await auth.currentUser.getIdToken());
  }
  let res;
  try {
    res = await fetch(base + name, { method: "POST", headers, body: JSON.stringify(data) });
  } catch {
    throw new Error("Sem conexão com o serviço de acesso do app. Verifique a internet e tente novamente.");
  }
  const result = await res.json().catch(() => null);
  if (!res.ok) {
    if (result?.error) throw new Error(result.error);
    if (res.status === 404) {
      throw new Error("Serviço de acesso do app indisponível: a função " + name + " ainda não foi publicada no Firebase. Publique as Cloud Functions (plano Blaze) e tente novamente.");
    }
    throw new Error("Serviço de acesso do app indisponível no momento (erro " + res.status + "). Tente novamente em alguns minutos.");
  }
  if (!result) throw new Error("Resposta inválida do serviço de acesso do app. Tente novamente.");
  return result;
}

export async function driverToken(matricula, senha) {
  return (await call("driverLogin", { matricula: matricula.trim(), senha })).token;
}

export const manageDriverAccess = (driverId, role, senha) =>
  call("manageDriverAccess", { driverId, role, senha }, true);
