import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { googleHybrid } from "./services/googleHybrid";
import malha from "./data/malhaEixo.json";

// Link compartilhado do Mapa geral (somente leitura): quem tiver o link
// vê a malha Eixo e os veículos ao vivo, com filtros. Os dados vêm da
// Function mapaPublico (posições atuais, sem contato/histórico).

const map = L.map("map").setView([-22.2, -49.2], 7);
googleHybrid(map).catch(() => {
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
let veiculos = [];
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

function desenhar() {
  layer.clearLayers();
  const busca = document.getElementById("busca").value.toUpperCase();
  let mostrados = 0;
  for (const v of veiculos) {
    const status = statusDe(v);
    if (filtro && status !== filtro) continue;
    if (busca && !`${v.placa} ${v.motorista}`.toUpperCase().includes(busca)) continue;
    mostrados += 1;
    const icone = L.divIcon({
      className: "",
      html: `<div style="display:flex;flex-direction:column;align-items:center;gap:2px">
        <div style="width:26px;height:26px;border-radius:50% 50% 50% 4px;transform:rotate(-45deg);
          background:${CORES[status]};border:2.5px solid #fff;box-shadow:0 2px 8px rgba(16,29,66,.55)"></div>
        <div style="background:rgba(16,29,66,.94);color:#fff;border-radius:999px;padding:1px 7px;
          font:700 10.5px system-ui,sans-serif;white-space:nowrap">${esc(v.placa)}</div></div>`,
      iconSize: [52, 46], iconAnchor: [26, 32],
    });
    L.marker([v.latitude, v.longitude], { icon: icone })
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

async function carregar() {
  try {
    const r = await fetch("https://us-central1-faroldasmetaseixo.cloudfunctions.net/mapaPublico");
    const dados = await r.json();
    veiculos = dados.veiculos || [];
    desenhar();
  } catch {
    document.getElementById("status").textContent = "Não foi possível carregar os veículos.";
  }
}
document.querySelectorAll(".filtro").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll(".filtro").forEach((x) => x.classList.remove("ativo"));
  b.classList.add("ativo");
  filtro = b.dataset.filtro;
  desenhar();
}));
document.getElementById("busca").addEventListener("input", desenhar);
carregar();
setInterval(carregar, 120000);
