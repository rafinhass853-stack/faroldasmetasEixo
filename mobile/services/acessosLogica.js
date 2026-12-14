// Lógica pura de acessos ao app e alertas da equipe de Frotas.
// Sem imports nativos/Firebase para poder ser testada em Node.

export const HEARTBEAT_MS = 2 * 60 * 1000;
export const ONLINE_LIMITE_MS = 3 * 60 * 1000;
export const CANAL_CHAMADAS = "chamadas-frotas";
export const TITULO_ALERTA_PADRAO = "Chamada da equipe de Frotas";
export const PADRAO_VIBRACAO_TOQUE = [0, 800, 400, 800, 400, 1200, 600];

export function timestampParaMs(valor) {
  if (!valor) return null;
  if (typeof valor === "number" && Number.isFinite(valor)) return valor;
  if (valor instanceof Date) return valor.getTime();
  if (typeof valor.toMillis === "function") return valor.toMillis();
  if (typeof valor.toDate === "function") return valor.toDate().getTime();
  if (typeof valor.seconds === "number") {
    return valor.seconds * 1000 + Math.floor(Number(valor.nanoseconds || 0) / 1e6);
  }
  const parsed = Date.parse(String(valor));
  return Number.isNaN(parsed) ? null : parsed;
}

export function estaOnline(sessao, agora = Date.now()) {
  if (!sessao || sessao.online !== true) return false;
  const heartbeat = timestampParaMs(sessao.ultimoHeartbeat);
  return heartbeat !== null && agora - heartbeat >= 0 && agora - heartbeat < ONLINE_LIMITE_MS;
}

export function montarEventoAcesso({ driverId, profile, tipo, plataforma, versaoSistema }) {
  return {
    driverId: String(driverId || ""),
    matricula: String(profile?.matricula || "").slice(0, 20),
    nome: String(profile?.nome || "").slice(0, 150),
    tipo: ["login", "abertura", "logout"].includes(tipo) ? tipo : "abertura",
    plataforma: String(plataforma || "desconhecida").slice(0, 20),
    versaoSistema: String(versaoSistema ?? "").slice(0, 30),
  };
}

export function alertasPendentes(alertas) {
  return [...(alertas || [])]
    .filter((alerta) => alerta && ["enviado", "visto"].includes(alerta.status))
    .sort((a, b) => {
      const ta = timestampParaMs(a.criadoEm) ?? timestampParaMs(a.criadoEmLocal) ?? 0;
      const tb = timestampParaMs(b.criadoEm) ?? timestampParaMs(b.criadoEmLocal) ?? 0;
      return ta - tb;
    });
}

export function proximoAlerta(alertas, adiados = new Set()) {
  return alertasPendentes(alertas).find((alerta) => !adiados.has(alerta.id)) || null;
}

export function validarMensagemAlerta(mensagem) {
  const texto = String(mensagem || "").trim();
  if (!texto) return { ok: false, erro: "Escreva a mensagem do alerta." };
  if (texto.length > 500) return { ok: false, erro: "A mensagem deve ter no máximo 500 caracteres." };
  return { ok: true, mensagem: texto };
}
