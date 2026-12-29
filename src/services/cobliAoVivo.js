import { auth } from "./firebase";
import { cobliProxyFetch } from "./cobliProxy";

// Veículos em tempo real direto da Cobli via proxy gratuito Cloudflare
// Worker (cache 60s), sem Firestore e sem Cloud Functions — faturamento
// Google bloqueado (decisão Rafael 29/12/2026). painel=true traz também
// velocidade (8 dias) e ociosidade (30 dias) direto da Cobli.
export async function buscarCobliAoVivo({ painel = false } = {}) {
  const token = await auth?.currentUser?.getIdToken();
  return cobliProxyFetch(`/cobliAoVivo${painel ? "?painel=1" : ""}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}
