import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { googleHybrid } from "./services/googleHybrid";
import malha from "./data/malhaEixo.json";

// Mapa da tela "Mapa e cercas" do app do condutor (WebView).
// Mensagens do app (postMessage, JSON):
//   { type: "bases", rows: [{ id, nome, vertices: [{lat,lng}] }], selected }
//   { type: "localizacao", lat, lng, precisao, centralizar }
// Mesma camada de tiles da web (Google Satellite Hybrid), sem novas
// APIs/credenciais. A posição do condutor é só exibida aqui — nada é
// gravado a partir desta página.

// Controles grandes e tocáveis no celular: zoom no canto superior
// direito (o cartão de status do app cobre a parte de baixo do mapa) e
// atribuição discreta no canto superior esquerdo.
const map = L.map("map", { zoomControl: false, attributionControl: false })
  .setView([-22.1, -48.1], 7);
L.control.zoom({ position: "topright" }).addTo(map);
L.control.attribution({ position: "topleft", prefix: false }).addTo(map);
const group = L.layerGroup().addTo(map);

// Malha rodoviária da concessão Eixo SP (mesmo traçado oficial ARTESP do
// Mapa geral da web): SP-225/SP-310 em amarelo, demais trechos em roxo.
// Fica sob as cercas e sob o marcador do condutor; botão no mapa liga e
// desliga. A localização atual do aparelho já chega por postMessage
// ("localizacao") e é desenhada por cima das linhas.
const malhaGroup = L.layerGroup().addTo(map);
for (const rodovia of malha.rodovias) {
  for (const trecho of rodovia.trechos) {
    const linha = L.polyline(trecho, {
      color: rodovia.cor,
      weight: 4,
      opacity: 0.95,
    }).addTo(malhaGroup);
    const rotulo = document.createElement("span");
    rotulo.textContent = `${rodovia.ref} — ${rodovia.nome}`;
    linha.bindPopup(rotulo);
  }
}
const controleMalha = L.control({ position: "topleft" });
controleMalha.onAdd = () => {
  const caixa = L.DomUtil.create("label");
  caixa.style.cssText =
    "display:flex;align-items:center;gap:7px;margin-top:34px;padding:9px 12px;" +
    "background:rgba(255,255,255,0.96);border-radius:999px;box-shadow:0 2px 10px rgba(16,29,66,0.35);" +
    "font:700 13px system-ui,sans-serif;color:#101d42;cursor:pointer";
  const check = document.createElement("input");
  check.type = "checkbox";
  check.checked = true;
  check.style.cssText = "width:18px;height:18px;accent-color:#101d42";
  check.addEventListener("change", () => {
    if (check.checked) malhaGroup.addTo(map);
    else malhaGroup.remove();
  });
  caixa.append(check, document.createTextNode("Malha Eixo"));
  L.DomEvent.disableClickPropagation(caixa);
  return caixa;
};
controleMalha.addTo(map);
googleHybrid(L, map).catch((e) => {
  document.getElementById("error").textContent = e.message;
});

let assinaturaBases = "";
let marcador = null;
let circuloPrecisao = null;

function desenharBases(data) {
  // Só redesenha/reenquadra quando a lista ou a seleção muda — assim a
  // posição ao vivo não fica brigando com o enquadramento das cercas.
  const assinatura = JSON.stringify([
    data.selected || "",
    (data.rows || []).map((b) => [b.id, b.nome, (b.vertices || []).length]),
  ]);
  if (assinatura === assinaturaBases) return;
  assinaturaBases = assinatura;

  group.clearLayers();
  const all = [];
  let chosen;
  for (const b of data.rows || []) {
    const p = (b.vertices || [])
      .filter((v) => Number.isFinite(v.lat) && Number.isFinite(v.lng))
      .map((v) => [v.lat, v.lng]);
    if (p.length < 3) continue;
    const selecionada = b.id === data.selected;
    // Identidade EIXO: cerca azul-marinho; selecionada em amarelo.
    const poly = L.polygon(p, {
      color: selecionada ? "#facc15" : "#101d42",
      weight: selecionada ? 3.5 : 2.5,
      fillColor: selecionada ? "#facc15" : "#101d42",
      fillOpacity: selecionada ? 0.3 : 0.2,
    }).addTo(group);
    const label = document.createElement("span");
    label.textContent = b.nome;
    poly.bindTooltip(label, selecionada
      ? { permanent: true, direction: "center", className: "cerca-rotulo" }
      : { className: "cerca-rotulo" });
    // Ponto central da base para identificar a cerca de longe.
    const centro = p.reduce(
      (acc, [lat, lng]) => [acc[0] + lat / p.length, acc[1] + lng / p.length],
      [0, 0]
    );
    L.circleMarker(centro, {
      radius: selecionada ? 7 : 5,
      color: "#ffffff",
      weight: 2,
      fillColor: selecionada ? "#facc15" : "#101d42",
      fillOpacity: 1,
    }).addTo(group);
    all.push(...p);
    if (selecionada) chosen = poly.getBounds();
  }
  if (chosen || all.length) {
    map.fitBounds(chosen || L.latLngBounds(all), { padding: [20, 20], maxZoom: 18 });
  }
}

function desenharLocalizacao(data) {
  const { lat, lng, precisao, centralizar } = data;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
  const posicao = [lat, lng];

  if (!marcador) {
    marcador = L.marker(posicao, {
      icon: L.divIcon({
        className: "condutor-posicao",
        html: '<span class="condutor-pulso"></span><span class="condutor-ponto"></span>',
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      }),
      zIndexOffset: 1000,
    }).addTo(map);
    const label = document.createElement("span");
    label.textContent = "Você está aqui";
    marcador.bindTooltip(label);
  } else {
    marcador.setLatLng(posicao);
  }

  if (Number.isFinite(precisao) && precisao > 0) {
    if (!circuloPrecisao) {
      circuloPrecisao = L.circle(posicao, {
        radius: precisao,
        color: "#2563eb",
        weight: 1,
        fillColor: "#2563eb",
        fillOpacity: 0.15,
      }).addTo(map);
    } else {
      circuloPrecisao.setLatLng(posicao);
      circuloPrecisao.setRadius(precisao);
    }
  } else if (circuloPrecisao) {
    circuloPrecisao.remove();
    circuloPrecisao = null;
  }

  if (centralizar) {
    map.setView(posicao, Math.max(map.getZoom(), 16));
  }
}

function receive(e) {
  try {
    const data = JSON.parse(e.data);
    if (data.type === "bases") desenharBases(data);
    else if (data.type === "localizacao") desenharLocalizacao(data);
  } catch {
    // Mensagem que não é nossa: ignora.
  }
}

window.addEventListener("message", receive);
document.addEventListener("message", receive);
window.ReactNativeWebView?.postMessage("ready");
