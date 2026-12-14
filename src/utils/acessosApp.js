// Lógica pura do painel web "Acessos ao app": quem está online, quem
// acessou hoje, quem nunca acessou (na base carregada) e status dos
// alertas enviados pela equipe de Frotas.

export const ONLINE_LIMITE_MS = 3 * 60 * 1000;

export const MODELOS_ALERTA = [
  "Preciso que você entre em contato imediatamente com o time de Frotas.",
  "Retorne à base assim que possível e procure a equipe de Frotas.",
  "Ligue para o seu gestor imediato agora, por favor.",
];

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

export function inicioDoDia(agora = Date.now()) {
  const d = new Date(agora);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function rotuloTipoAcesso(tipo) {
  return { login: "Login", abertura: "Abertura do app", logout: "Saiu do app" }[tipo] || tipo || "—";
}

export function rotuloStatusAlerta(status) {
  return {
    enviado: "Enviado — aguardando o condutor",
    visto: "Visto — ainda não confirmado",
    confirmado: "Confirmado pelo condutor",
  }[status] || status || "—";
}

function nomeCondutor(c) {
  return String(c?.Nome || c?.nome || c?.dadosOriginais?.["Nome Condutor"] || "");
}

function matriculaCondutor(c) {
  return String(c?.["Matrícula"] || c?.matricula || c?.dadosOriginais?.["Matrícula Condutor"] || "");
}

// Cruza cadastro (limitado a 200 na tela), sessões e últimos acessos.
// Condutores fora da base carregada não entram na conta de "nunca
// acessaram" — a tela declara esse limite.
export function montarRoster({ condutores = [], sessoes = [], acessos = [], agora = Date.now() }) {
  const sessaoPorDriver = new Map(sessoes.map((s) => [s.id || s.driverId, s]));
  const ultimoAcessoPorDriver = new Map();
  for (const acesso of acessos) {
    const atual = ultimoAcessoPorDriver.get(acesso.driverId);
    const quando = timestampParaMs(acesso.criadoEm) ?? 0;
    if (!atual || quando > (timestampParaMs(atual.criadoEm) ?? 0)) {
      ultimoAcessoPorDriver.set(acesso.driverId, acesso);
    }
  }

  const idsCadastro = new Set(condutores.map((c) => c.id));
  const linhasCadastro = condutores.map((condutor) => {
    const sessao = sessaoPorDriver.get(condutor.id) || null;
    const ultimoAcesso = ultimoAcessoPorDriver.get(condutor.id) || null;
    const ultimoAcessoEm =
      timestampParaMs(sessao?.ultimoAcessoEm) ?? timestampParaMs(ultimoAcesso?.criadoEm);
    return {
      driverId: condutor.id,
      nome: nomeCondutor(condutor) || sessao?.nome || ultimoAcesso?.nome || "Condutor",
      matricula: matriculaCondutor(condutor) || sessao?.matricula || ultimoAcesso?.matricula || "",
      statusCadastro: String(condutor.Status || condutor.status || ""),
      sessao,
      online: estaOnline(sessao, agora),
      nuncaAcessou: !sessao && !ultimoAcesso,
      ultimoAcessoEm,
      ultimoTipoAcesso: sessao?.ultimoTipoAcesso || ultimoAcesso?.tipo || "",
      ultimoHeartbeatEm: timestampParaMs(sessao?.ultimoHeartbeat),
      plataforma: sessao?.plataforma || ultimoAcesso?.plataforma || "",
      temPushToken: Boolean(sessao?.expoPushToken),
    };
  });

  // Quem tem sessão mas ficou fora dos 200 do cadastro também aparece,
  // para o ADM conseguir tocar para quem está no app agora.
  const linhasSessao = sessoes
    .filter((s) => !idsCadastro.has(s.id || s.driverId))
    .map((sessao) => {
      const driverId = sessao.id || sessao.driverId;
      const ultimoAcesso = ultimoAcessoPorDriver.get(driverId) || null;
      return {
        driverId,
        nome: sessao.nome || ultimoAcesso?.nome || "Condutor",
        matricula: sessao.matricula || ultimoAcesso?.matricula || "",
        statusCadastro: "",
        sessao,
        online: estaOnline(sessao, agora),
        nuncaAcessou: false,
        ultimoAcessoEm:
          timestampParaMs(sessao.ultimoAcessoEm) ?? timestampParaMs(ultimoAcesso?.criadoEm),
        ultimoTipoAcesso: sessao.ultimoTipoAcesso || ultimoAcesso?.tipo || "",
        ultimoHeartbeatEm: timestampParaMs(sessao.ultimoHeartbeat),
        plataforma: sessao.plataforma || "",
        temPushToken: Boolean(sessao.expoPushToken),
      };
    });

  return [...linhasCadastro, ...linhasSessao].sort((a, b) => {
    if (a.online !== b.online) return a.online ? -1 : 1;
    const ta = a.ultimoHeartbeatEm ?? a.ultimoAcessoEm ?? 0;
    const tb = b.ultimoHeartbeatEm ?? b.ultimoAcessoEm ?? 0;
    if (ta !== tb) return tb - ta;
    return a.nome.localeCompare(b.nome, "pt-BR");
  });
}

export function resumirAcessos({ roster = [], acessos = [], alertas = [], agora = Date.now() }) {
  const hoje = inicioDoDia(agora);
  const acessaramHoje = new Set(
    acessos
      .filter((a) => ["login", "abertura"].includes(a.tipo))
      .filter((a) => (timestampParaMs(a.criadoEm) ?? 0) >= hoje)
      .map((a) => a.driverId)
      .filter(Boolean),
  );
  return {
    onlineAgora: roster.filter((r) => r.online).length,
    acessaramHoje: acessaramHoje.size,
    nuncaAcessaram: roster.filter((r) => r.nuncaAcessou).length,
    alertasPendentes: alertas.filter((a) => ["enviado", "visto"].includes(a.status)).length,
  };
}

export function validarAlerta({ driverId, mensagem }) {
  if (!driverId) return { ok: false, erro: "Escolha o condutor que vai receber o toque." };
  const texto = String(mensagem || "").trim();
  if (!texto) return { ok: false, erro: "Escreva a mensagem personalizada." };
  if (texto.length > 500) return { ok: false, erro: "A mensagem deve ter no máximo 500 caracteres." };
  return { ok: true, mensagem: texto };
}
