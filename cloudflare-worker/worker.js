// Proxy gratuito Cobli — Cloudflare Worker (plano Free: 100 mil
// requisições/dia). Substitui as Cloud Functions no tempo real, sem
// faturamento Google (decisão Rafael 29/12/2026).
//
// Segurança:
// - A chave Cobli fica como SECRET do Worker (COBLI_API_KEY), nunca no
//   navegador, no app ou no repositório.
// - Endpoints de gestão exigem login Firebase válido (token conferido
//   pela assinatura pública do Google) e papel ADM; condutor só recebe
//   o veículo da matrícula dele.
// - /mapaPublico é o link dos gestores (somente leitura, decisão do
//   Rafael): resposta com cache de 60s para não multiplicar chamadas
//   à Cobli nem estourar a cota gratuita.
// - CORS só para o site do Farol e desenvolvimento local.
import cobli from "../functions/cobli.js";

const {
  buscarVeiculosAoVivo,
  eventosVelocidadeCobli,
  ociosidadeCobli,
  consolidadoVelocidadeCobli,
  historicoVeiculoCobli,
} = cobli;

const PROJETO = "faroldasmetaseixo";
const ADM_LEGADO = ["daniel@eixo.com", "rafael@eixo.com", "valter@eixo.com"];
const ORIGENS = [
  "https://faroldasmetaseixo.web.app",
  "https://faroldasmetaseixo.firebaseapp.com",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
];

function cors(req) {
  const origem = req.headers.get("origin") || "";
  const permitida = ORIGENS.includes(origem) ? origem : ORIGENS[0];
  return {
    "access-control-allow-origin": permitida,
    "access-control-allow-methods": "GET,POST,OPTIONS",
    "access-control-allow-headers": "authorization,content-type",
    vary: "origin",
  };
}

function json(req, dados, status = 200, extra = {}) {
  return new Response(JSON.stringify(dados), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...cors(req), ...extra },
  });
}

// --- Verificação do token Firebase (RS256, chaves públicas do Google) ---
let jwksCache = { em: 0, chaves: null };
async function chavesPublicas() {
  if (jwksCache.chaves && Date.now() - jwksCache.em < 3600000) return jwksCache.chaves;
  const r = await fetch(
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com",
  );
  if (!r.ok) throw new Error("Não foi possível validar o login agora.");
  const corpo = await r.json();
  jwksCache = { em: Date.now(), chaves: corpo.keys || [] };
  return jwksCache.chaves;
}
const b64url = (s) => {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
};
async function verificarToken(req) {
  const token = String(req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const partes = token.split(".");
  if (partes.length !== 3) throw new Error("Sem permissão");
  const cab = JSON.parse(new TextDecoder().decode(b64url(partes[0])));
  const payload = JSON.parse(new TextDecoder().decode(b64url(partes[1])));
  const agora = Math.floor(Date.now() / 1000);
  if (cab.alg !== "RS256" || payload.aud !== PROJETO
    || payload.iss !== `https://securetoken.google.com/${PROJETO}`
    || !(payload.exp > agora) || !(payload.iat <= agora + 300) || !payload.sub) {
    throw new Error("Sem permissão");
  }
  const jwk = (await chavesPublicas()).find((k) => k.kid === cab.kid);
  if (!jwk) throw new Error("Sem permissão");
  const chave = await crypto.subtle.importKey(
    "jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"],
  );
  const ok = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5", chave, b64url(partes[2]),
    new TextEncoder().encode(`${partes[0]}.${partes[1]}`),
  );
  if (!ok) throw new Error("Sem permissão");
  return payload;
}
const ehAdm = (u) => u.firebase?.sign_in_provider === "password"
  && (ADM_LEGADO.includes(u.email) || u.role === "admin");

// --- Link dos gestores: painéis calculados direto da Cobli ---
async function mapaPublico(apiKey) {
  const aoVivo = await buscarVeiculosAoVivo(apiKey).catch(() => ({ veiculos: [], totalCobli: 0, geradoEm: null }));
  const agora = Date.now();
  const veiculos = aoVivo.veiculos.filter((v) => Number.isFinite(v.latitude)).map((v) => ({
    placa: v.placa, modelo: v.modelo || "", marca: v.marca || "",
    latitude: v.latitude, longitude: v.longitude,
    velocidadeKmh: v.velocidadeKmh ?? null, ignicaoLigada: v.ignicaoLigada === true,
    motorista: v.ultimoMotorista || "", motoristaMatricula: v.motoristaMatricula || "",
    posicaoEm: v.posicaoEm || null, porteCobli: v.porteCobli || "",
    tipoVeiculo: v.tipoVeiculo || "", anoModelo: v.anoModelo || "",
    combustivel: v.combustivel || "", direcaoGraus: v.direcaoGraus ?? null,
    precisaoMetros: v.precisaoMetros ?? null, gpsStatus: v.gpsStatus || "",
    paradoLigadoDesde: v.paradoLigadoDesde || null,
  }));
  const minutosParado = (v) => {
    if (!v.paradoLigadoDesde || !v.ignicaoLigada || v.velocidadeKmh > 5) return null;
    const recente = v.posicaoEm && agora - new Date(v.posicaoEm).getTime() < 15 * 60000;
    const min = Math.floor((agora - new Date(v.paradoLigadoDesde).getTime()) / 60000);
    return recente && min >= 0 && min < 24 * 60 ? min : null;
  };
  const ociosos = aoVivo.veiculos.map((v) => ({
    placa: v.placa, motorista: v.ultimoMotorista || "",
    motoristaMatricula: v.motoristaMatricula || "",
    latitude: v.latitude ?? null, longitude: v.longitude ?? null,
    minutos: minutosParado(v),
  })).filter((x) => x.minutos !== null && x.minutos > 15)
    .sort((a, b) => b.minutos - a.minutos);
  const semPosicao = aoVivo.veiculos.map((v) => ({
    placa: v.placa, modelo: [v.marca, v.modelo].filter(Boolean).join(" "),
    posicaoEm: v.posicaoEm || null,
  })).filter((x) => !x.posicaoEm || agora - new Date(x.posicaoEm).getTime() > 48 * 3600000)
    .sort((a, b) => String(a.posicaoEm || "").localeCompare(String(b.posicaoEm || "")));
  const semIdentificacao = aoVivo.veiculos
    .filter((v) => v.ignicaoLigada && v.velocidadeKmh > 5 && !v.ultimoMotorista
      && v.posicaoEm && agora - new Date(v.posicaoEm).getTime() <= 15 * 60000)
    .map((v) => ({
      placa: v.placa, velocidadeKmh: Math.round(v.velocidadeKmh || 0),
      latitude: v.latitude ?? null, longitude: v.longitude ?? null,
    })).sort((a, b) => b.velocidadeKmh - a.velocidadeKmh);

  const hojeLocal = new Date(agora - 3 * 3600000);
  const fmt = (d) => d.toISOString().slice(0, 10);
  const segunda = new Date(Date.UTC(
    hojeLocal.getUTCFullYear(), hojeLocal.getUTCMonth(),
    hojeLocal.getUTCDate() - ((hojeLocal.getUTCDay() + 6) % 7),
  ));
  const [eventos, episodios] = await Promise.all([
    eventosVelocidadeCobli(apiKey, { inicio: fmt(segunda), fim: fmt(hojeLocal) }).catch(() => []),
    ociosidadeCobli(apiKey, { dias: 30 }).catch(() => []),
  ]);
  const validos = eventos.filter((e) => (e.duracaoSegundos || 0) >= 30);
  const agrupar = (lista, chave, montar) => {
    const mapa = {};
    for (const e of lista) {
      const k = chave(e);
      if (!k) continue;
      mapa[k] = mapa[k] || montar(e);
      mapa[k].eventos += 1;
      mapa[k].maxima = Math.max(mapa[k].maxima, e.velocidadeKmh || 0);
      if (e.motorista) mapa[k].motorista = e.motorista;
    }
    return Object.values(mapa)
      .sort((a, b) => b.eventos - a.eventos || b.maxima - a.maxima).slice(0, 10);
  };
  const topVelocidade = agrupar(validos, (e) => e.placa,
    (e) => ({ placa: e.placa, eventos: 0, maxima: 0, motorista: e.motorista || "", limite: e.limiteKmh || 0 }));
  const topVelocidadeCondutores = agrupar(validos.filter((e) => e.motorista), (e) => e.motorista,
    (e) => ({ motorista: e.motorista, eventos: 0, maxima: 0 }));
  const topVelocidadeClasses = {};
  for (const classe of ["Leve", "Pesado"]) {
    const limite = classe === "Leve" ? 110 : 90;
    const daClasse = validos.filter((e) => (e.limiteKmh || limite) === limite);
    topVelocidadeClasses[classe] = {
      veiculos: agrupar(daClasse, (e) => e.placa,
        (e) => ({ placa: e.placa, motorista: e.motorista || "", eventos: 0, maxima: 0 })),
      condutores: agrupar(daClasse.filter((e) => e.motorista),
        (e) => `${e.motorista}|${e.placa || ""}`,
        (e) => ({ motorista: e.motorista, placa: e.placa || "", eventos: 0, maxima: 0 })),
    };
  }
  const ociosidadePeriodos = {};
  for (const dias of [1, 7, 15, 30]) {
    const corte = agora - dias * 86400000;
    const doPeriodo = episodios.filter((e) => (e.minutos || 0) >= 15
      && new Date(e.fim || 0).getTime() >= corte);
    const top = (chave) => {
      const mapa = {};
      for (const e of doPeriodo) {
        const k = chave(e);
        if (!k) continue;
        mapa[k] = mapa[k] || { nome: k, eventos: 0, minutos: 0 };
        mapa[k].eventos += 1;
        mapa[k].minutos += e.minutos || 0;
      }
      return Object.values(mapa)
        .sort((a, b) => b.eventos - a.eventos || b.minutos - a.minutos).slice(0, 10);
    };
    ociosidadePeriodos[dias] = {
      veiculos: top((e) => e.placa), condutores: top((e) => e.motorista),
    };
  }
  return {
    veiculos, ociosos, semPosicao, semIdentificacao,
    topVelocidade, topVelocidadeCondutores, topVelocidadeClasses,
    ociosidadePeriodos,
    // Sem Firestore no caminho: cercas/postos/contador de visitantes
    // ficam fora do link até voltarem por outra via gratuita.
    bases: [], postos: [], visitantesAgora: 1, visitantesLocais: [],
    statusCobli: {
      ultimaSincronizacaoEm: aoVivo.geradoEm || null,
      veiculosCadastrados: aoVivo.totalCobli || 0,
      veiculosComTelemetria: veiculos.length,
      errosUltimaSincronizacao: 0, ultimaFalhaEm: null,
      ultimaSincronizacaoVelocidadeEm: aoVivo.geradoEm || null,
      eventosVelocidade: eventos.length,
    },
    geradoEm: new Date().toISOString(),
  };
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
    if (url.pathname === "/saude") return json(req, { ok: true, chaveConfigurada: Boolean(env.COBLI_API_KEY) });
    if (!env.COBLI_API_KEY) {
      return json(req, { error: "Proxy sem a chave Cobli configurada (secret COBLI_API_KEY)." }, 500);
    }
    try {
      if (url.pathname === "/mapaPublico") {
        // Cache de borda 60s: muitos gestores, uma chamada à Cobli.
        const cache = caches.default;
        const chaveCache = new Request(url.origin + "/mapaPublico");
        const emCache = await cache.match(chaveCache);
        if (emCache) {
          const dados = await emCache.json();
          return json(req, dados);
        }
        const dados = await mapaPublico(env.COBLI_API_KEY);
        await cache.put(chaveCache, new Response(JSON.stringify(dados), {
          headers: { "content-type": "application/json", "cache-control": "max-age=60" },
        }));
        return json(req, dados);
      }
      if (url.pathname === "/statusCobli") {
        const dados = await buscarVeiculosAoVivo(env.COBLI_API_KEY);
        return json(req, {
          ultimaSincronizacaoEm: dados.geradoEm, geradoEm: dados.geradoEm,
          veiculosNaCobli: dados.totalCobli, posicoesGravadas: dados.veiculos.length,
          semPosicao: dados.veiculos.filter((v) => v.semPosicaoAtual).length,
          erros: 0, ultimoErroEm: null, ultimoErro: null,
          fonte: "cobli-direto-proxy-gratuito",
        });
      }
      // Daqui para baixo: só com login Firebase válido.
      let usuario;
      try { usuario = await verificarToken(req); } catch { return json(req, { error: "Sem permissão" }, 403); }
      const adm = ehAdm(usuario);
      if (url.pathname === "/cobliAoVivo") {
        if (!adm && usuario.role !== "condutor") return json(req, { error: "Sem permissão" }, 403);
        const dados = await buscarVeiculosAoVivo(env.COBLI_API_KEY);
        if (!adm) {
          const matricula = String(usuario.email || "")
            .match(/^matricula(\d+)@/i)?.[1]?.replace(/^0+(?=\d)/, "") || "";
          const veiculos = matricula
            ? dados.veiculos.filter((v) => String(v.motoristaMatricula || "")
              .replace(/^0+(?=\d)/, "") === matricula)
            : [];
          return json(req, { ok: true, veiculos, totalCobli: veiculos.length, geradoEm: dados.geradoEm });
        }
        if (url.searchParams.get("painel") === "1") {
          const hojeLocal = new Date(Date.now() - 3 * 3600000);
          const fmt = (d) => d.toISOString().slice(0, 10);
          const inicio = new Date(hojeLocal.getTime() - 7 * 86400000);
          const [eventosVelocidade, eventosOciosidade] = await Promise.all([
            eventosVelocidadeCobli(env.COBLI_API_KEY, { inicio: fmt(inicio), fim: fmt(hojeLocal) }).catch(() => []),
            ociosidadeCobli(env.COBLI_API_KEY, { dias: 30 }).catch(() => []),
          ]);
          return json(req, { ok: true, ...dados, eventosVelocidade, eventosOciosidade });
        }
        return json(req, { ok: true, ...dados });
      }
      if (!adm) return json(req, { error: "Sem permissão" }, 403);
      if (url.pathname === "/historicoVeiculoCobli" && req.method === "POST") {
        const { placaId, inicio, fim } = await req.json().catch(() => ({}));
        if (!/^[A-Z0-9]{5,8}$/.test(String(placaId || ""))
          || !/^\d{4}-\d{2}-\d{2}$/.test(String(inicio || ""))
          || !/^\d{4}-\d{2}-\d{2}$/.test(String(fim || "")) || inicio > fim) {
          return json(req, { error: "Informe placa e período válido (de–até)" }, 400);
        }
        const aoVivo = await buscarVeiculosAoVivo(env.COBLI_API_KEY).catch(() => ({ veiculos: [] }));
        const cobliVehicleId = String(
          aoVivo.veiculos.find((v) => v.id === placaId)?.cobliVehicleId || "",
        );
        const resultado = await historicoVeiculoCobli(env.COBLI_API_KEY, { cobliVehicleId, inicio, fim });
        return json(req, { ok: true, ...resultado });
      }
      if (url.pathname === "/consolidadoVelocidadeCobli" && req.method === "POST") {
        const { inicio, fim } = await req.json().catch(() => ({}));
        const dias = (Date.parse(fim) - Date.parse(inicio)) / 86400000;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(inicio || ""))
          || !/^\d{4}-\d{2}-\d{2}$/.test(String(fim || ""))
          || inicio > fim || !(dias <= 92)) {
          return json(req, { error: "Informe período válido de até 92 dias" }, 400);
        }
        const resultado = await consolidadoVelocidadeCobli(env.COBLI_API_KEY, { inicio, fim });
        return json(req, { ok: true, ...resultado });
      }
      return json(req, { error: "Rota não encontrada" }, 404);
    } catch (e) {
      return json(req, { error: String(e?.message || e).slice(0, 300) }, 502);
    }
  },
};
