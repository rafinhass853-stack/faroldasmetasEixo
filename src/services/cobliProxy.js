// Proxy gratuito da Cobli (Cloudflare Worker, ver cloudflare-worker/).
// A chave da Cobli NUNCA vai para o navegador: ela fica como secret no
// Worker, que valida o login Firebase (ADM/condutor) antes de consultar
// a Cobli. Sem faturamento Google, as Cloud Functions param — este é o
// caminho de tempo real sem custo (decisão Rafael 29/12/2026).
//
// URL pública do Worker (não é segredo). Preencher quando o Worker for
// publicado; até lá, dá para testar definindo no navegador:
//   localStorage.setItem("farolCobliProxyUrl", "https://farol-cobli.<conta>.workers.dev")
export const COBLI_PROXY_URL = "";

export function cobliProxyBase() {
  const salvo = typeof localStorage !== "undefined"
    ? localStorage.getItem("farolCobliProxyUrl")
    : "";
  const base = String(
    import.meta.env?.VITE_COBLI_PROXY_URL || salvo || COBLI_PROXY_URL || "",
  ).trim().replace(/\/$/, "");
  if (!base) {
    throw new Error(
      "Tempo real Cobli aguardando o proxy gratuito (Cloudflare Worker). "
      + "Publique o Worker de cloudflare-worker/ e informe a URL — "
      + "sem faturamento Google, a chave não pode ir para o navegador.",
    );
  }
  return base;
}

export async function cobliProxyFetch(caminho, opcoes = {}) {
  const resposta = await fetch(cobliProxyBase() + caminho, opcoes);
  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok) throw new Error(dados.error || dados.erro || `Cobli HTTP ${resposta.status}`);
  return dados;
}
