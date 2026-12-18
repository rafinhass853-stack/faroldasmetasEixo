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
  const cor = CORES[status];
  return L.divIcon({
    className: "",
    html: `<div style="display:flex;flex-direction:column;align-items:center;gap:3px">
      <div style="width:38px;height:38px;border-radius:50%;
        background:radial-gradient(circle at 32% 28%, #ffffff 0%, ${cor} 42%, ${cor} 100%);
        border:3px solid #ffffff;box-shadow:0 3px 10px rgba(16,29,66,.55);
        display:flex;align-items:center;justify-content:center">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="#ffffff">
          <path d="M12 2.2c1.9 0 3.1 1 3.7 2.6l1.1 3c1.5.5 2.4 1.7 2.4 3.4v6.1c0 1-.8 1.8-1.8 1.8h-.9c-.8 0-1.4-.6-1.4-1.4v-.9H8.9v.9c0 .8-.6 1.4-1.4 1.4h-.9c-1 0-1.8-.8-1.8-1.8v-6.1c0-1.7.9-2.9 2.4-3.4l1.1-3c.6-1.6 1.8-2.6 3.7-2.6zm0 2.4c-.9 0-1.5.4-1.9 1.4l-.9 2.4h5.6L13.9 6c-.4-1-1-1.4-1.9-1.4zM7.6 13.2a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm8.8 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z"/>
        </svg>
      </div>
      <div style="background:rgba(16,29,66,.95);color:#fff;border:1.5px solid rgba(255,255,255,.85);
        border-radius:999px;padding:1px 8px;font:800 11px system-ui,sans-serif;white-space:nowrap;
        letter-spacing:.4px;box-shadow:0 2px 6px rgba(16,29,66,.5)">${esc(v.placa)}</div></div>`,
    iconSize: [64, 62], iconAnchor: [32, 40],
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
    desenharMenuCercas();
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
  const ICONES = { posto: "⛽", oficina: "🔧", base: "🏢", outro: "📍" };
  for (const p of dados.postos || []) {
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
