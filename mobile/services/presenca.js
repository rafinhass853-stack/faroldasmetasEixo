import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import { doc, serverTimestamp, setDoc } from "firebase/firestore";

// Presença do condutor vinculada à matrícula (driverId das claims).
// Regra de economia do Firestore aprovada: no máximo 1 gravação a cada
// 15 minutos e somente se o condutor se deslocou >= 100 m desde o último
// envio. Parado = zero escritas. Só com o aplicativo aberto (foreground).

const INTERVALO_VERIFICACAO_MS = 60 * 1000;
const INTERVALO_MINIMO_ENVIO_MS = 15 * 60 * 1000;
const DESLOCAMENTO_MINIMO_M = 100;

export function distanciaMetros(a, b) {
  if (!a || !b) return Infinity;
  const rad = (graus) => (graus * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const lat1 = rad(a.latitude);
  const lat2 = rad(b.latitude);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

async function garantirPermissao() {
  const atual = await Location.getForegroundPermissionsAsync();
  if (atual.status === "granted") return true;
  const pedido = await Location.requestForegroundPermissionsAsync();
  return pedido.status === "granted";
}

// Localização exata sob demanda (clique em "Registrar abastecimento" e
// envio do checklist). Fora da trava de 15 minutos da presença.
export async function capturarLocalizacaoExata() {
  const permitido = await garantirPermissao();
  if (!permitido) {
    throw new Error(
      "Permissão de localização negada. Ative a localização do aplicativo nas configurações do celular para registrar o local exato."
    );
  }
  const servicoAtivo = await Location.hasServicesEnabledAsync();
  if (!servicoAtivo) {
    throw new Error("O GPS do celular está desligado. Ative a localização do aparelho e tente novamente.");
  }
  try {
    const posicao = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Highest,
    });
    return {
      latitude: posicao.coords.latitude,
      longitude: posicao.coords.longitude,
      precisao: posicao.coords.accuracy != null ? Math.round(posicao.coords.accuracy) : null,
    };
  } catch (e) {
    throw new Error("Não foi possível obter a localização exata agora. Verifique o sinal de GPS e tente novamente.");
  }
}

export async function iniciarPresenca({ db, driverId, profile, onStatus }) {
  const avisar = (status) => {
    try {
      if (onStatus) onStatus(status);
    } catch (e) {
      // Callback de tela não pode derrubar o serviço de presença.
    }
  };
  if (!db || !driverId) {
    avisar({ estado: "erro" });
    return () => {};
  }
  const permitido = await garantirPermissao();
  if (!permitido) {
    avisar({ estado: "negada" });
    return () => {};
  }

  const chave = "eixo-sp-presenca-" + driverId;
  let ultimoEnvio = null;
  try {
    const bruto = await AsyncStorage.getItem(chave);
    if (bruto) ultimoEnvio = JSON.parse(bruto);
  } catch (e) {
    ultimoEnvio = null;
  }

  let parado = false;
  let enviando = false;

  async function verificar(primeira) {
    if (parado || enviando) return;
    enviando = true;
    try {
      const posicao = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const atual = {
        latitude: posicao.coords.latitude,
        longitude: posicao.coords.longitude,
        precisao: posicao.coords.accuracy != null ? Math.round(posicao.coords.accuracy) : null,
      };
      const agora = Date.now();
      const tempoOk =
        primeira || !ultimoEnvio || agora - Number(ultimoEnvio.enviadoEm || 0) >= INTERVALO_MINIMO_ENVIO_MS;
      const deslocou =
        primeira || !ultimoEnvio || distanciaMetros(ultimoEnvio, atual) >= DESLOCAMENTO_MINIMO_M;
      if (!tempoOk || !deslocou) {
        avisar({
          estado: "ativa",
          ultimaEnvioEm: ultimoEnvio ? ultimoEnvio.enviadoEm : null,
          latitude: atual.latitude,
          longitude: atual.longitude,
        });
        return;
      }
      await setDoc(doc(db, "presenca_condutores", driverId), {
        driverId,
        matricula: String(profile?.matricula || ""),
        nome: String(profile?.nome || ""),
        latitude: atual.latitude,
        longitude: atual.longitude,
        precisao: atual.precisao,
        atualizadoEm: serverTimestamp(),
        origem: "mobile",
      });
      ultimoEnvio = { ...atual, enviadoEm: agora };
      try {
        await AsyncStorage.setItem(chave, JSON.stringify(ultimoEnvio));
      } catch (e) {
        // Sem persistência local, a trava continua valendo em memória.
      }
      avisar({
        estado: "ativa",
        ultimaEnvioEm: agora,
        latitude: atual.latitude,
        longitude: atual.longitude,
      });
    } catch (e) {
      avisar({ estado: "erro", ultimaEnvioEm: ultimoEnvio ? ultimoEnvio.enviadoEm : null });
    } finally {
      enviando = false;
    }
  }

  await verificar(true);
  const temporizador = setInterval(() => verificar(false), INTERVALO_VERIFICACAO_MS);
  return function parar() {
    parado = true;
    clearInterval(temporizador);
  };
}
