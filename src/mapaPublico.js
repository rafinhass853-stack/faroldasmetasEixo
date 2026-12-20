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
const mapOciosidade = L.map("map-ociosidade").setView([-22.2, -49.2], 7);
googleHybrid(L, mapOciosidade).catch(() => {
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "© OpenStreetMap",
  }).addTo(mapOciosidade);
});
const layerOciosidade = L.layerGroup().addTo(mapOciosidade);
const cercasLayer = L.layerGroup(); // só aparece ao abrir Cercas e cadastros
let dados = { veiculos: [], ociosos: [], semPosicao: [], semIdentificacao: [], topVelocidade: [] };
let filtro = "";

const statusDe = (v) => {
  const posicaoEm = v.posicaoEm ? new Date(v.posicaoEm).getTime() : NaN;
  if (!Number.isFinite(posicaoEm) || Date.now() - posicaoEm > 15 * 60 * 1000) return "desatualizado";
  if (!v.ignicaoLigada) return "desligado";
  if (Number.isFinite(v.velocidadeKmh) && v.velocidadeKmh > 5) return v.motorista ? "movimento" : "semIdentificacao";
  return "paradoLigado";
};
const CORES = { movimento: "#16a34a", paradoLigado: "#d97706", desligado: "#475569", desatualizado: "#94a3b8", semIdentificacao: "#dc2626" };
const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const formatarDuracao = (minutos) => {
  const total = Math.max(0, Math.floor(Number(minutos) || 0));
  const dias = Math.floor(total / 1440);
  const horas = Math.floor((total % 1440) / 60);
  const min = total % 60;
  const partes = [];
  if (dias) partes.push(`${dias} ${dias === 1 ? "dia" : "dias"}`);
  if (horas) partes.push(`${horas} ${horas === 1 ? "hora" : "horas"}`);
  if (min || !partes.length) partes.push(`${min} min`);
  return partes.join(" ");
};
function iconeVeiculo(v, status) {
  const cor = CORES[status];
  const pesado = /pesad|caminh/i.test(`${v.porteCobli || ""} ${v.tipoVeiculo || ""}`);
  const glifo = pesado
    ? '<path d="M7 17V8h11v9M18 11h4l3 3v3h-7" fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/><circle cx="10" cy="19" r="1.8" fill="#fff"/><circle cx="21" cy="19" r="1.8" fill="#fff"/>'
    : '<path d="M6 17l1.6-5A2 2 0 0 1 9.5 10.5h5A2 2 0 0 1 16.4 12L18 17M5 17h14v2.5h-2M5 19.5h2" fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/><circle cx="8.5" cy="19.5" r="1.6" fill="#fff"/><circle cx="15.5" cy="19.5" r="1.6" fill="#fff"/>';
  const desenho = `<svg width="40" height="40" viewBox="0 0 32 32">
      <path d="M16 30s-10-8.6-10-16a10 10 0 0 1 20 0c0 7.4-10 16-10 16Z" fill="${cor}" stroke="#fff" stroke-width="1.6"/>
      <g transform="translate(4,1) scale(0.78)">${glifo}</g>
    </svg>`;
  return L.divIcon({
    className: "",
    html: `<div style="display:flex;flex-direction:column;align-items:center;gap:1px">
      ${desenho}
      <div style="background:rgba(16,29,66,.95);color:#fff;border:1.5px solid #fff;
        border-radius:999px;padding:1px 8px;font:800 11px system-ui,sans-serif;white-space:nowrap;
        letter-spacing:.4px">${esc(v.placa)}</div>
    </div>`,
    iconSize: [72, 58],
    iconAnchor: [36, 40],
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
    if (busca && !String(v.placa).toUpperCase().includes(busca)) continue;
    mostrados += 1;
    L.marker([v.latitude, v.longitude], { icon: iconeVeiculo(v, status) })
      .bindPopup(`<div style="min-width:230px;font-size:13px">
        <strong style="font-size:16px">${esc(v.placa)}</strong>
        ${esc([v.marca, v.modelo, v.anoModelo].filter(Boolean).join(" "))}<br/>
        <strong>Status:</strong> ${{ movimento: "Em movimento", semIdentificacao: "Rodando sem identificação", paradoLigado: "Parado com ignição ligada",
          desligado: "Desligado", desatualizado: "Posição desatualizada" }[status]}<br/>
        <strong>Motorista:</strong> ${v.motorista ? "Identificado" : "Não identificado"}<br/>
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
  const status = dados.statusCobli || {};
  const ultima = status.ultimaSincronizacaoEm ? new Date(status.ultimaSincronizacaoEm) : null;
  const idade = ultima ? Math.max(0, Math.floor((Date.now() - ultima.getTime()) / 60000)) : null;
  const saude = status.errosUltimaSincronizacao > 0 ? "atenção na Cobli" : idade === null ? "status indisponível" : idade > 15 ? "dados desatualizados" : "Cobli online";
  document.getElementById("status").textContent =
    `${mostrados} com posição · ${saude} · ${idade === null ? "sem horário" : idade === 0 ? "sincronizado agora" : `sincronizado há ${idade} min`}`;
}

const cartao = (pos, placa, detalhe, valor, alerta = false) =>
  `<div class="cartao"><div style="display:flex;align-items:center;gap:14px">
     <div class="pos">${pos}</div>
     <div><div class="placa">${esc(placa)}</div><div class="detalhe">${esc(detalhe)}</div></div>
   </div><div class="valor ${alerta ? "alerta" : ""}">${esc(valor)}</div></div>`;

function desenharPaineis() {
  document.getElementById("painel-ociosidade").innerHTML =
    `<h2>Ociosidade da frota — alerta</h2><p>${dados.ociosos.length} veículo(s) parados com ignição ligada há mais de 15 min · verificar veículo e dispositivo</p>`
    + (dados.ociosos.length
      ? dados.ociosos.map((o, i) => cartao(i + 1, o.placa,
          (o.motorista || "Sem identificação") + (o.minutos > 240 && !o.motorista ? " · SUSPEITO — verificar dispositivo/veículo esquecido ligado" : ""), formatarDuracao(o.minutos), o.minutos > 15)).join("")

      : `<div class="vazio">Ninguém acima de 15 minutos parado ligado. ✅</div>`)
    + [1,7,15,30].map((dias)=>{
        const rotulo={1:"Hoje",7:"Semanal",15:"Quinzenal",30:"Mensal"}[dias];
        const per=(dados.ociosidadePeriodos||{})[dias]||{veiculos:[],condutores:[]};
        return `<h2 style="margin-top:22px">Top 10 ociosidade — ${rotulo}</h2>`
          + `<p>Por veículo</p>`
          + (per.veiculos.length?per.veiculos.map((x,i)=>cartao(i+1,x.nome,`${x.eventos||0} evento(s) acima de 15 min`,formatarDuracao(x.minutos))).join(""):`<div class="vazio">Sem episódios no período.</div>`)
          + `<p>Por grupo de identificação (nomes ocultos no link público)</p>`
          + (per.condutores.length?per.condutores.map((x,i)=>cartao(i+1,x.nome,`${x.eventos||0} evento(s) acima de 15 min`,formatarDuracao(x.minutos))).join(""):`<div class="vazio">Sem episódios no período.</div>`);
      }).join("");

  layerOciosidade.clearLayers();
  const pontosOciosos = [];
  for (const o of dados.ociosos || []) {
    const v = (dados.veiculos || []).find((x) => x.placa === o.placa);
    if (v && Number.isFinite(v.latitude) && Number.isFinite(v.longitude)) {
      L.marker([v.latitude, v.longitude], { icon: iconeVeiculo(v, "paradoLigado") })
        .bindPopup(`<b>${esc(v.placa)}</b><br>${esc(o.motorista || "Sem identificação")}`)
        .addTo(layerOciosidade);
      pontosOciosos.push([v.latitude, v.longitude]);
    }
  }
  if (pontosOciosos.length) {
    setTimeout(() => {
      mapOciosidade.invalidateSize();
      mapOciosidade.fitBounds(pontosOciosos, { padding: [40, 40], maxZoom: 11 });
    }, 300);
  }
  document.getElementById("painel-semposicao").innerHTML =
    `<h2>Sem atualização há mais de 48 horas</h2><p>${dados.semPosicao.length} veículo(s) · ação: verificar veículo/dispositivo e fazer a troca</p>`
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

  const secaoVel=(titulo,lista,detalhe)=>`<h3 style="margin:18px 0 8px">${titulo}</h3>`
    +(lista&&lista.length?lista.map((x,i)=>cartao(i+1,x.placa||x.motorista,detalhe(x),
      `${x.eventos} evento(s) · máx ${Math.round(x.maxima)} km/h`,true)).join("")
      :`<div class="vazio">Sem eventos registrados ainda.</div>`);
  const classes=dados.topVelocidadeClasses||{};
  document.getElementById("painel-velocidade").innerHTML =
    `<h2>Top 10 velocidade</h2><p>Eventos acima do limite por 30s+ · placa, quantidade de eventos e velocidade máxima registrada</p>`
    + secaoVel("Veículos leves (limite 110 km/h)",classes.Leve?.veiculos,
        (x)=>x.motorista||"Sem identificação")
    + secaoVel("Condutores — leves (110 km/h)",classes.Leve?.condutores,
        (x)=>x.motorista)
    + secaoVel("Veículos pesados (limite 90 km/h)",classes.Pesado?.veiculos,
        (x)=>x.motorista||"Sem identificação")
    + secaoVel("Condutores — pesados (90 km/h)",classes.Pesado?.condutores,
        (x)=>x.motorista);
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
    document.getElementById("status").textContent = "Não foi possível carregar os dados da Cobli.";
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
document.getElementById("botao-cercas").addEventListener("click", () => {
  const menu = document.getElementById("menu-cercas");
  menu.classList.toggle("aberto");
  if (menu.classList.contains("aberto")) cercasLayer.addTo(map);
  else map.removeLayer(cercasLayer);
});
