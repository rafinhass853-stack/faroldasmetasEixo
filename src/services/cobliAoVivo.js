import { auth } from "./firebase";

// Veículos em tempo real direto da Cobli via Function proxy (cache 60s),
// sem ler posicoes_cobli do Firestore (decisão Rafael 29/12/2026).
// painel=true traz também velocidade (8 dias) e ociosidade (30 dias)
// direto da Cobli, com cache de 5 min no servidor.
export async function buscarCobliAoVivo({ painel = false } = {}) {
  const token = await auth?.currentUser?.getIdToken();
  const r = await fetch(
    `https://us-central1-faroldasmetaseixo.cloudfunctions.net/cobliAoVivo${painel ? "?painel=1" : ""}`,
    { headers: token ? { Authorization: `Bearer ${token}` } : {} },
  );
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(dados.error || `Cobli HTTP ${r.status}`);
  return dados;
}
