import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import { addDoc, collection, doc, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import appJson from "../app.json";
import { CANAL_CHAMADAS, PADRAO_VIBRACAO_TOQUE, montarEventoAcesso } from "./acessosLogica";

// Acessos ao app (histórico + sessão/online), registro do token de push
// e confirmação dos alertas da equipe de Frotas. A presença/localização
// continua em presenca.js, sem nenhuma gravação extra aqui além do
// heartbeat de sessão a cada 2 min com o app em primeiro plano.

const dadosAparelho = () => ({
  plataforma: Platform.OS,
  versaoSistema: String(Platform.Version ?? ""),
});

export async function registrarEventoAcesso(db, { driverId, profile, tipo }) {
  if (!db || !driverId) return;
  await addDoc(collection(db, "acessos_app"), {
    ...montarEventoAcesso({ driverId, profile, tipo, ...dadosAparelho() }),
    criadoEm: serverTimestamp(),
  });
}

// Sessão do condutor: um documento por matrícula. O heartbeat (2 min)
// alimenta o "online agora" do painel web; sair ou ir para segundo
// plano marca online=false. O token de push fica aqui para a Cloud
// Function conseguir tocar o aparelho com o app fechado.
export async function atualizarSessaoApp(
  db,
  { driverId, profile, online = true, ultimoAcesso = false, tipoAcesso = "", expoPushToken },
) {
  if (!db || !driverId) return;
  const patch = {
    driverId,
    matricula: String(profile?.matricula || "").slice(0, 20),
    nome: String(profile?.nome || "").slice(0, 150),
    online: Boolean(online),
    ultimoHeartbeat: serverTimestamp(),
    atualizadoEm: serverTimestamp(),
    ...dadosAparelho(),
  };
  if (ultimoAcesso) {
    patch.ultimoAcessoEm = serverTimestamp();
    patch.ultimoTipoAcesso = ["login", "abertura", "logout"].includes(tipoAcesso)
      ? tipoAcesso
      : "abertura";
  }
  if (expoPushToken !== undefined) {
    patch.expoPushToken = String(expoPushToken || "");
    patch.tokenAtualizadoEm = serverTimestamp();
  }
  await setDoc(doc(db, "sessoes_app", driverId), patch, { merge: true });
}

let notificacoesConfiguradas = false;

export async function configurarNotificacoes() {
  if (notificacoesConfiguradas) return;
  notificacoesConfiguradas = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync(CANAL_CHAMADAS, {
      name: "Chamadas da equipe de Frotas",
      importance: Notifications.AndroidImportance.MAX,
      sound: "default",
      vibrationPattern: PADRAO_VIBRACAO_TOQUE,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      bypassDnd: false,
    });
  }
}

// Pede permissão e devolve o Expo push token do aparelho (ou "" se o
// condutor negar, estiver em emulador/Expo Go ou sem credencial FCM).
export async function obterExpoPushToken() {
  try {
    await configurarNotificacoes();
    const atual = await Notifications.getPermissionsAsync();
    let status = atual.status;
    if (status !== "granted") {
      const pedido = await Notifications.requestPermissionsAsync();
      status = pedido.status;
    }
    if (status !== "granted") return "";
    const projectId = appJson?.expo?.extra?.eas?.projectId;
    const token = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined,
    );
    return String(token?.data || "");
  } catch {
    return "";
  }
}

export async function marcarAlertaVisto(db, alerta) {
  if (!db || !alerta?.id || alerta.status !== "enviado") return;
  await updateDoc(doc(db, "alertas_condutor", alerta.id), {
    status: "visto",
    vistoEm: serverTimestamp(),
    atualizadoEm: serverTimestamp(),
  });
}

export async function confirmarAlerta(db, alerta) {
  if (!db || !alerta?.id) return;
  const patch = {
    status: "confirmado",
    confirmadoEm: serverTimestamp(),
    atualizadoEm: serverTimestamp(),
  };
  if (!alerta.vistoEm) patch.vistoEm = serverTimestamp();
  await updateDoc(doc(db, "alertas_condutor", alerta.id), patch);
}
