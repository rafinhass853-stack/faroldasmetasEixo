import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { googleHybrid } from "./services/googleHybrid";
import malha from "./data/malhaEixo.json";
import sausEixo from "./data/sausEixo.json";

// Link compartilhado para gestores (somente leitura), estilo Power BI:
// slides alternando sozinhos a cada 20s — mapa ao vivo, ociosidade da
// frota, sem posicionar +48h, rodando sem identificação e top 10
// velocidade. Clicar numa aba pausa a rotação naquele slide.

const map = L.map("map").setView([-22.2, -49.2], 7);
googleHybrid(L, map).catch(() => {
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "© OpenStreetMap",
  }).addTo(map);
});
for (const rodovia of malha.rodovias) {
  const cor = ["SP-225", "SP-310"].includes(rodovia.ref) ? "#facc15" : "#a855f7";
  for (const trecho of rodovia.trechos) {
    L.polyline(trecho, { color: cor, weight: 3, opacity: 0.85 }).addTo(map);
  }
}
const layer = L.layerGroup().addTo(map);
const cercasLayer = L.layerGroup().addTo(map);
let dados = { veiculos: [], ociosos: [], semPosicao: [], semIdentificacao: [], topVelocidade: [] };
let filtro = "";

const statusDe = (v) => {
  const posicaoEm = v.posicaoEm ? new Date(v.posicaoEm).getTime() : NaN;
  if (!Number.isFinite(posicaoEm) || Date.now() - posicaoEm > 15 * 60 * 1000) return "desatualizado";
  if (!v.ignicaoLigada) return "desligado";
  if (Number.isFinite(v.velocidadeKmh) && v.velocidadeKmh > 5) return "movimento";
  return "paradoLigado";
};
const CORES = { movimento: "#16a34a", paradoLigado: "#d97706", desligado: "#475569", desatualizado: "#94a3b8" };
const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function iconeVeiculo(v, status) {
  const cor = CORES[status];
  const pesado = /pesad|caminh/i.test(`${v.porteCobli || ""} ${v.tipoVeiculo || ""}`);
  const desenho = (pesado ? `<svg width="64" height="32" viewBox="0 0 64 32">
        <rect x="2" y="13" width="34" height="3.4" fill="#1d7fd1" stroke="#101d42" stroke-width="1.2"/>
        <path d="M36 16.4 L36 4 Q36 2.4 37.8 2.4 L46 2.4 L46 16.4 Z" fill="#1d7fd1" stroke="#101d42" stroke-width="1.4"/>
        <path d="M46 16.4 L46 5.4 Q46 4 47.4 3.8 L54 3.2 Q56.4 3 57.8 5 L61 10.4 Q62 12 62 14 L62 16.4 Z" fill="#ffffff" stroke="#101d42" stroke-width="1.4"/>
        <path d="M48 5.4 L53.6 5 L56.8 9.6 L48 9.6 Z" fill="#bfe3f7" stroke="#101d42" stroke-width=".8"/>
        <text x="53.6" y="14.6" font-size="4.6" font-weight="900" fill="#101d42" text-anchor="middle">EIXO</text>
        <g stroke="#d92323" stroke-width="2"><path d="M4 20 l3-3 M9 20 l3-3 M14 20 l3-3 M19 20 l3-3 M24 20 l3-3 M29 20 l3-3 M48 20 l3-3 M53 20 l3-3 M58 20 l3-3"/></g>
        <circle cx="12" cy="23" r="4.2" fill="#1f2937" stroke="#fff" stroke-width="1.4"/><circle cx="12" cy="23" r="1.7" fill="#d1d5db"/>
        <circle cx="52" cy="23" r="4.2" fill="#1f2937" stroke="#fff" stroke-width="1.4"/><circle cx="52" cy="23" r="1.7" fill="#d1d5db"/>
        <circle cx="60" cy="3.4" r="3.6" fill="COR" stroke="#fff" stroke-width="1.6"/>
      </svg>` : `<svg width="54" height="30" viewBox="0 0 54 30">
        <path d="M6 20 L9 12 Q10 9 14 8.6 L20 3.4 Q21 2.4 23 2.4 L34 2.4 Q36 2.4 37.4 3.8 L42 8.6 Q48 9.4 49.4 13 L50 20 Z" fill="#ffffff" stroke="#101d42" stroke-width="1.6"/>
        <path d="M6 20 L9 12 Q10 9 14 8.6 L17 5.8 L17 20 Z" fill="#1d7fd1"/>
        <path d="M21 4.6 L26.5 4.6 L26.5 8.4 L18.6 8.4 Z M28.5 4.6 L33.6 4.6 L37.6 8.4 L28.5 8.4 Z" fill="#bfe3f7" stroke="#101d42" stroke-width=".8"/>
        <text x="27" y="15.5" font-size="5.2" font-weight="900" fill="#101d42" text-anchor="middle">EIXO</text>
        <g stroke="#d92323" stroke-width="2"><path d="M7 21.5 l3-3 M12 21.5 l3-3 M17 21.5 l3-3 M22 21.5 l3-3 M27 21.5 l3-3 M32 21.5 l3-3 M37 21.5 l3-3 M42 21.5 l3-3"/></g>
        <circle cx="15" cy="23" r="4" fill="#1f2937" stroke="#fff" stroke-width="1.4"/><circle cx="15" cy="23" r="1.6" fill="#d1d5db"/>
        <circle cx="41" cy="23" r="4" fill="#1f2937" stroke="#fff" stroke-width="1.4"/><circle cx="41" cy="23" r="1.6" fill="#d1d5db"/>
        <circle cx="50" cy="4" r="4" fill="COR" stroke="#fff" stroke-width="1.6"/>
      </svg>`).replace("COR", cor);
  return L.divIcon({
    className: "",
    html: `<div style="display:flex;flex-direction:column;align-items:center;gap:2px;
      ">
      ${desenho}
      <div style="background:rgba(16,29,66,.95);color:#fff;border:1.5px solid #fff;
        border-radius:999px;padding:1px 8px;font:800 11px system-ui,sans-serif;white-space:nowrap;
        letter-spacing:.4px">${esc(v.placa)}</div>
    </div>`,
    iconSize: [72, 52],
    iconAnchor: [36, 34],
  });
}

function desenharCercas() {
  cercasLayer.clearLayers();
  for (const base of dados.bases || []) {
    const vertices = (base.vertices || [])
      .map((v) => [Number(v.lat ?? v.latitude), Number(v.lng ?? v.longitude)])
      .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
    if (vertices.length < 3) continue;
    L.polygon(vertices, { color: "#2563eb", weight: 2, fillColor: "#3b82f6", fillOpacity: 0.12 })
      .bindTooltip(base.nome || "Base", { permanent: true, direction: "center",
        className: "cerca-rotulo" })
      .addTo(cercasLayer);
  }
  for (const posto of [...(dados.postos || []), ...sausEixo]) {
    L.circle([posto.latitude, posto.longitude], { radius: posto.raioMetros || 300,
      color: "#b45309", weight: 2, fillColor: "#f59e0b", fillOpacity: 0.15 }).addTo(cercasLayer);
    const precos = [["Gasolina", posto.precoGasolina], ["Etanol", posto.precoEtanol],
      ["Diesel S10", posto.precoDieselS10], ["Diesel S500", posto.precoDieselS500]]
      .filter(([, v]) => Number(v) > 0)
      .map(([n, v]) => `${n}: R$ ${Number(v).toFixed(2)}`).join("<br/>");
    L.marker([posto.latitude, posto.longitude], { icon: L.divIcon({ className: "",
      html: `<div style="background:#b45309;color:#fff;border:2px solid #fff;border-radius:999px;
        padding:2px 9px;font:800 11px system-ui,sans-serif;white-space:nowrap;
        box-shadow:0 2px 8px rgba(16,29,66,.5)">${{ posto: "⛽", oficina: "🔧", base: "🏢", sau: "🆘", outro: "📍" }[posto.tipo] || "📍"} ${esc(posto.nome || "Ponto de apoio")}</div>`,
      iconSize: [90, 24], iconAnchor: [45, 12] }) })
      .bindPopup(`<strong>${esc(posto.nome || "Posto")}</strong><br/>${esc(posto.rodovia)} km ${esc(posto.km || "—")} ${esc(posto.sentido || "")}`
        + `${precos ? `<br/>${precos}` : ""}`)
      .addTo(cercasLayer);
  }
}

function desenharMapa() {
  layer.clearLayers();
  const busca = document.getElementById("busca").value.toUpperCase();
  let mostrados = 0;
  for (const v of dados.veiculos) {
    const status = statusDe(v);
    if (filtro && status !== filtro) continue;
    if (busca && !`${v.placa} ${v.motorista}`.toUpperCase().includes(busca)) continue;
    mostrados += 1;
    L.marker([v.latitude, v.longitude], { icon: iconeVeiculo(v, status) })
      .bindPopup(`<div style="min-width:230px;font-size:13px">
        <strong style="font-size:16px">${esc(v.placa)}</strong>
        ${esc([v.marca, v.modelo, v.anoModelo].filter(Boolean).join(" "))}<br/>
        <strong>Status:</strong> ${{ movimento: "Em movimento", paradoLigado: "Parado com ignição ligada",
          desligado: "Desligado", desatualizado: "Posição desatualizada" }[status]}<br/>
        <strong>Motorista:</strong> ${v.motorista ? esc(v.motorista) : "Não identificado"}
        ${v.motoristaMatricula ? ` (matrícula ${esc(v.motoristaMatricula)})` : ""}<br/>
        <strong>Ignição:</strong> ${v.ignicaoLigada ? "ligada" : "desligada"}
        ${Number.isFinite(v.velocidadeKmh) ? ` · <strong>${Math.round(v.velocidadeKmh)} km/h</strong>` : ""}<br/>
        ${v.paradoLigadoDesde && status === "paradoLigado"
          ? `<strong>Parado ligado há:</strong> ${Math.max(0, Math.floor((Date.now() - new Date(v.paradoLigadoDesde).getTime()) / 60000))} min<br/>` : ""}
        ${v.porteCobli || v.tipoVeiculo ? `<strong>Porte/tipo:</strong> ${esc([v.porteCobli, v.tipoVeiculo].filter(Boolean).join(" · "))}<br/>` : ""}
        ${v.combustivel ? `<strong>Combustível:</strong> ${esc(v.combustivel)}<br/>` : ""}
        <strong>Posição:</strong> ${v.posicaoEm ? new Date(v.posicaoEm).toLocaleString("pt-BR") : "—"}
        ${Number.isFinite(v.precisaoMetros) ? ` (±${Math.round(v.precisaoMetros)} m)` : ""}<br/>
        <strong>Coordenadas:</strong> ${v.latitude.toFixed(5)}, ${v.longitude.toFixed(5)}
        </div>`)
      .addTo(layer);
  }
  document.getElementById("status").textContent =
    `${mostrados} veículo(s) · atualizado às ${new Date().toLocaleTimeString("pt-BR")}`;
}

const cartao = (pos, placa, detalhe, valor, alerta = false) =>
  `<div class="cartao"><div style="display:flex;align-items:center;gap:14px">
     <div class="pos">${pos}</div>
     <div><div class="placa">${esc(placa)}</div><div class="detalhe">${esc(detalhe)}</div></div>
   </div><div class="valor ${alerta ? "alerta" : ""}">${esc(valor)}</div></div>`;

function desenharPaineis() {
  document.getElementById("painel-ociosidade").innerHTML =
    `<h2>Ociosidade da frota — alerta</h2><p>${dados.ociosos.length} veículo(s) parados com ignição ligada há mais de 15 min · ligar para o motorista e verificar</p>`
    + (dados.ociosos.length
      ? dados.ociosos.map((o, i) => cartao(i + 1, o.placa,
          o.motorista || "Sem identificação", `${o.minutos} min${o.minutos > 15 ? " ⚠️" : ""}`, o.minutos > 15)).join("")

      : `<div class="vazio">Ninguém acima de 15 minutos parado ligado. ✅</div>`);

  document.getElementById("painel-semposicao").innerHTML =
    `<h2>Sem posicionar há mais de 48 horas</h2><p>${dados.semPosicao.length} veículo(s) · ação: verificar veículo/dispositivo e fazer a troca</p>`
    + (dados.semPosicao.length
      ? dados.semPosicao.map((v, i) => cartao(i + 1, v.placa, v.modelo,
          v.posicaoEm ? new Date(v.posicaoEm).toLocaleDateString("pt-BR") : "nunca posicionou", true)).join("")

      : `<div class="vazio">Todos posicionando nas últimas 48h. ✅</div>`);

  document.getElementById("painel-semidentificacao").innerHTML =
    `<h2>Rodando sem identificação</h2><p>${dados.semIdentificacao.length} veículo(s) em movimento sem motorista identificado — irregular</p>`
    + (dados.semIdentificacao.length
      ? dados.semIdentificacao.map((v, i) =>
          cartao(i + 1, v.placa, "em movimento sem identificação", `${v.velocidadeKmh} km/h`, true)).join("")
      : `<div class="vazio">Nenhum veículo rodando sem identificação. ✅</div>`);

  document.getElementById("painel-velocidade").innerHTML =
    `<h2>Top 10 velocidade</h2><p>Eventos acima do limite por 30s+ (leves 110 · pesados 90), contabilizando automaticamente ao longo do dia</p>`
    + `<h3 style="margin:10px 0 8px">Por veículo</h3>`
    + (dados.topVelocidade.length
      ? dados.topVelocidade.map((v, i) => cartao(i + 1, v.placa,
          `${v.motorista || "Sem identificação"} · máxima ${Math.round(v.maxima)} km/h`,
          `${v.eventos} evento(s)`, true)).join("")
      : `<div class="vazio">Sem eventos de velocidade registrados ainda.</div>`)
    + `<h3 style="margin:18px 0 8px">Por condutor</h3>`
    + ((dados.topVelocidadeCondutores || []).length
      ? dados.topVelocidadeCondutores.map((c, i) => cartao(i + 1, c.motorista,
          `máxima ${Math.round(c.maxima)} km/h`, `${c.eventos} evento(s)`, true)).join("")
      : `<div class="vazio">Sem eventos por condutor ainda.</div>`);
}

async function carregar() {
  try {
    const r = await fetch("https://us-central1-faroldasmetaseixo.cloudfunctions.net/mapaPublico");
    dados = await r.json();
    desenharCercas();
    desenharMenuCercas();
    miniMapa("mapa-ociosidade", dados.ociosos || [], "#d97706");
    miniMapa("mapa-semidentificacao", dados.semIdentificacao || [], "#dc2626");
    desenharMapa();
    desenharPaineis();
  } catch {
    document.getElementById("status").textContent = "Não foi possível carregar os dados.";
  }
}

// Slides alternando (Power BI); clique numa aba fixa o slide.
const SLIDES = ["mapa", "ociosidade", "semposicao", "semidentificacao", "velocidade"];
let slideAtual = 0;
let rotacao = null;
function mostrarSlide(nome) {
  slideAtual = SLIDES.indexOf(nome);
  document.querySelectorAll(".slide").forEach((s) => s.classList.toggle("ativo", s.id === `slide-${nome}`));
  document.querySelectorAll(".aba").forEach((a) => a.classList.toggle("ativa", a.dataset.slide === nome));
  document.getElementById("filtros").style.display = nome === "mapa" ? "" : "none";
  if (nome === "mapa") setTimeout(() => map.invalidateSize(), 60);
  if (nome === "ociosidade") miniMapa("mapa-ociosidade", dados.ociosos || [], "#d97706");
  if (nome === "semidentificacao") miniMapa("mapa-semidentificacao", dados.semIdentificacao || [], "#dc2626");
}
function ligarRotacao() {
  clearInterval(rotacao);
  rotacao = setInterval(() => mostrarSlide(SLIDES[(slideAtual + 1) % SLIDES.length]), 20000);
}
let rotacaoAtiva = true;
document.querySelectorAll(".aba[data-slide]").forEach((a) => a.addEventListener("click", () => {
  mostrarSlide(a.dataset.slide);
  if (rotacaoAtiva) ligarRotacao();
}));
document.getElementById("botao-rotacao").addEventListener("click", (e) => {
  rotacaoAtiva = !rotacaoAtiva;
  if (rotacaoAtiva) {
    ligarRotacao();
    e.target.textContent = "⏸ Pausar slides";
  } else {
    clearInterval(rotacao);
    e.target.textContent = "▶ Ativar slides";
  }
});
document.querySelectorAll(".filtro").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll(".filtro").forEach((x) => x.classList.remove("ativo"));
  b.classList.add("ativo");
  filtro = b.dataset.filtro;
  desenharMapa();
}));
document.getElementById("busca").addEventListener("input", desenharMapa);
carregar();
setInterval(carregar, 120000);
ligarRotacao();

// Menu de cercas: lista os cadastros (bases e pontos de apoio) e voa até eles.
function desenharMenuCercas() {
  const lista = document.getElementById("lista-cercas");
  const itens = [];
  for (const base of dados.bases || []) {
    const vertices = (base.vertices || [])
      .map((v) => [Number(v.lat ?? v.latitude), Number(v.lng ?? v.longitude)])
      .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
    if (vertices.length) itens.push({ rotulo: `🏢 ${base.nome || "Base operacional"}`,
      lat: vertices[0][0], lng: vertices[0][1] });
  }
  const ICONES = { posto: "⛽", oficina: "🔧", base: "🏢", sau: "🆘", outro: "📍" };
  for (const p of [...(dados.postos || []), ...sausEixo]) {
    itens.push({ rotulo: `${ICONES[p.tipo] || "📍"} ${p.nome} · ${p.rodovia} km ${p.km || "—"}`,
      lat: p.latitude, lng: p.longitude });
  }
  lista.innerHTML = itens.length
    ? itens.map((item, i) => `<button class="cerca-item" data-i="${i}">${esc(item.rotulo)}</button>`).join("")
    : `<div style="padding:8px 10px;font-size:13px">Nenhum cadastro ainda.</div>`;
  lista.querySelectorAll(".cerca-item").forEach((b) => b.addEventListener("click", () => {
    const item = itens[Number(b.dataset.i)];
    mostrarSlide("mapa");
    map.flyTo([item.lat, item.lng], 14);
    document.getElementById("menu-cercas").classList.remove("aberto");
  }));
}
document.getElementById("botao-cercas").addEventListener("click", () =>
  document.getElementById("menu-cercas").classList.toggle("aberto"));

// Mini-mapas dos slides de evento: onde está cada veículo da lista.
const miniMapas = {};
function miniMapa(id, itens, cor) {
  if (!miniMapas[id]) {
    const m = L.map(id).setView([-22.2, -49.2], 7);
    googleHybrid(L, m).catch(() => L.tileLayer(
      "https://tile.openstreetmap.org/{z}/{x}/{y}.png").addTo(m));
    for (const rodovia of malha.rodovias) {
      const c = ["SP-225", "SP-310"].includes(rodovia.ref) ? "#facc15" : "#a855f7";
      for (const trecho of rodovia.trechos) L.polyline(trecho, { color: c, weight: 2.5 }).addTo(m);
    }
    miniMapas[id] = { m, layer: L.layerGroup().addTo(m) };
  }
  const { m, layer } = miniMapas[id];
  layer.clearLayers();
  const pontos = [];
  itens.forEach((item, i) => {
    if (!Number.isFinite(item.latitude) || !Number.isFinite(item.longitude)) return;
    pontos.push([item.latitude, item.longitude]);
    L.marker([item.latitude, item.longitude], { icon: L.divIcon({ className: "",
      html: `<div style="display:flex;flex-direction:column;align-items:center;gap:2px">
        <div style="width:30px;height:30px;border-radius:50%;background:${cor};color:#fff;
          border:2.5px solid #fff;box-shadow:0 3px 10px rgba(16,29,66,.55);
          display:flex;align-items:center;justify-content:center;font:900 14px system-ui">${i + 1}</div>
        <div style="background:rgba(16,29,66,.95);color:#fff;border:1.5px solid #fff;border-radius:999px;
          padding:1px 8px;font:800 11px system-ui;white-space:nowrap">${esc(item.placa)}</div></div>`,
      iconSize: [64, 52], iconAnchor: [32, 36] }) })
      .bindPopup(`<strong>${i + 1}. ${esc(item.placa)}</strong>`)
      .addTo(layer);
  });
  setTimeout(() => {
    m.invalidateSize();
    if (pontos.length) m.fitBounds(pontos, { padding: [40, 40], maxZoom: 11 });
  }, 80);
}
