import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { googleHybrid } from "./services/googleHybrid";
import malha from "./data/malhaEixo.json";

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
  // Mesmo ícone profissional do Mapa geral: pino com veículo + placa.
  return L.divIcon({
    className: "",
    html: `<div style="display:flex;flex-direction:column;align-items:center;gap:2px">
      <svg width="34" height="42" viewBox="0 0 34 42">
        <path d="M17 41C17 41 2 24 2 14a15 15 0 1 1 30 0c0 10-15 27-15 27z"
          fill="${CORES[status]}" stroke="#ffffff" stroke-width="2.5"/>
        <g fill="#ffffff" transform="translate(7.5 7)">
          <rect x="1" y="7" width="17" height="6" rx="2"/>
          <path d="M4 7l2.5-4h6L15 7z"/>
          <circle cx="5" cy="14.5" r="2.2"/><circle cx="14" cy="14.5" r="2.2"/>
        </g>
      </svg>
      <div style="background:rgba(16,29,66,.94);color:#fff;border-radius:999px;padding:1px 8px;
        font:800 11px system-ui,sans-serif;white-space:nowrap">${esc(v.placa)}</div></div>`,
    iconSize: [64, 62], iconAnchor: [32, 44],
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
  for (const posto of dados.postos || []) {
    L.circle([posto.latitude, posto.longitude], { radius: posto.raioMetros || 300,
      color: "#b45309", weight: 2, fillColor: "#f59e0b", fillOpacity: 0.15 }).addTo(cercasLayer);
    const precos = [["Gasolina", posto.precoGasolina], ["Etanol", posto.precoEtanol],
      ["Diesel S10", posto.precoDieselS10], ["Diesel S500", posto.precoDieselS500]]
      .filter(([, v]) => Number(v) > 0)
      .map(([n, v]) => `${n}: R$ ${Number(v).toFixed(2)}`).join("<br/>");
    L.marker([posto.latitude, posto.longitude], { icon: L.divIcon({ className: "",
      html: `<div style="background:#b45309;color:#fff;border:2px solid #fff;border-radius:999px;
        padding:2px 9px;font:800 11px system-ui,sans-serif;white-space:nowrap;
        box-shadow:0 2px 8px rgba(16,29,66,.5)">⛽ ${esc(posto.nome || "Posto")}</div>`,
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
      .bindPopup(`<strong>${esc(v.placa)}</strong> ${esc([v.marca, v.modelo].filter(Boolean).join(" "))}<br/>`
        + `${v.ignicaoLigada ? "Ignição ligada" : "Ignição desligada"}`
        + `${Number.isFinite(v.velocidadeKmh) ? ` · ${Math.round(v.velocidadeKmh)} km/h` : ""}<br/>`
        + `${v.motorista ? `Motorista: ${esc(v.motorista)}<br/>` : "Sem identificação<br/>"}`
        + `Posição de ${v.posicaoEm ? new Date(v.posicaoEm).toLocaleString("pt-BR") : "—"}`)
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
      ? dados.ociosos.slice(0, 10).map((o, i) => cartao(i + 1, o.placa,
          o.motorista || "Sem identificação", `${o.minutos} min${o.minutos > 15 ? " ⚠️" : ""}`, o.minutos > 15)).join("")
        + (dados.ociosos.length > 10 ? `<p>…e mais ${dados.ociosos.length - 10} veículo(s) parados ligados.</p>` : "")
      : `<div class="vazio">Ninguém acima de 15 minutos parado ligado. ✅</div>`);

  document.getElementById("painel-semposicao").innerHTML =
    `<h2>Sem posicionar há mais de 48 horas</h2><p>${dados.semPosicao.length} veículo(s) · ação: verificar veículo/dispositivo e fazer a troca</p>`
    + (dados.semPosicao.length
      ? dados.semPosicao.slice(0, 10).map((v, i) => cartao(i + 1, v.placa, v.modelo,
          v.posicaoEm ? new Date(v.posicaoEm).toLocaleDateString("pt-BR") : "nunca posicionou", true)).join("")
        + (dados.semPosicao.length > 10 ? `<p>…e mais ${dados.semPosicao.length - 10} veículo(s).</p>` : "")
      : `<div class="vazio">Todos posicionando nas últimas 48h. ✅</div>`);

  document.getElementById("painel-semidentificacao").innerHTML =
    `<h2>Rodando sem identificação</h2><p>${dados.semIdentificacao.length} veículo(s) em movimento sem motorista identificado — irregular</p>`
    + (dados.semIdentificacao.length
      ? dados.semIdentificacao.slice(0, 10).map((v, i) =>
          cartao(i + 1, v.placa, "em movimento sem identificação", `${v.velocidadeKmh} km/h`, true)).join("")
      : `<div class="vazio">Nenhum veículo rodando sem identificação. ✅</div>`);

  document.getElementById("painel-velocidade").innerHTML =
    `<h2>Top 10 velocidade</h2><p>Eventos acima do limite por 30s+ (leves 110 · pesados 90), histórico acumulado</p>`
    + (dados.topVelocidade.length
      ? dados.topVelocidade.map((v, i) => cartao(i + 1, v.placa,
          `${v.motorista || "Sem identificação"} · máxima ${Math.round(v.maxima)} km/h`,
          `${v.eventos} evento(s)`, true)).join("")
      : `<div class="vazio">Sem eventos de velocidade registrados ainda.</div>`);
}

async function carregar() {
  try {
    const r = await fetch("https://us-central1-faroldasmetaseixo.cloudfunctions.net/mapaPublico");
    dados = await r.json();
    desenharCercas();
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
}
function ligarRotacao() {
  clearInterval(rotacao);
  rotacao = setInterval(() => mostrarSlide(SLIDES[(slideAtual + 1) % SLIDES.length]), 20000);
}
document.querySelectorAll(".aba").forEach((a) => a.addEventListener("click", () => {
  mostrarSlide(a.dataset.slide);
  ligarRotacao();
}));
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
