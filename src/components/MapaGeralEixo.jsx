import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { addDoc, collection, deleteDoc, doc, getDocs, limit, onSnapshot, orderBy, query, serverTimestamp, updateDoc } from "firebase/firestore";
import { registrarAuditoria } from "../utils/auditoria.js";
import { auth, db } from "../services/firebase";
import { googleHybrid } from "../services/googleHybrid";
import { AlertTriangle } from "lucide-react";
import malha from "../data/malhaEixo.json";
import pontosLote30 from "../data/pontosLote30.json";

// Mapa geral da operação Eixo SP: Google Satélite híbrido (satélite com
// nomes de ruas, cidades e rodovias) com as linhas dos trechos das 12
// rodovias da concessão Piracicaba–Panorama (1.273 km), as cercas das
// bases operacionais e a presença dos condutores — cada camada ligável.
// Traçado oficial ARTESP (KMZ da malha Eixo, simplificado), cores como no mapa
// institucional: SP-225/SP-310 em amarelo, demais trechos em roxo.

const escapeHtml = (v) =>
  String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// Status operacional do veículo Cobli para ícone, filtros e dashboards.
function statusVeiculo(v, agora = Date.now()) {
  const posicaoEm = v?.posicaoEm ? new Date(v.posicaoEm).getTime() : NaN;
  if (!Number.isFinite(v?.latitude) || !Number.isFinite(v?.longitude)) return "semPosicao";
  if (!Number.isFinite(posicaoEm) || agora - posicaoEm > 15 * 60 * 1000) return "desatualizado";
  if (!v.ignicaoLigada) return "desligado";
  if (Number.isFinite(v.velocidadeKmh) && v.velocidadeKmh > 5) return "movimento";
  return "paradoLigado";
}
// Nome do motorista: ID da Cobli nunca aparece como nome.
const nomeMotorista = (v) => {
  const nome = String(v?.ultimoMotorista || "").trim();
  if (!nome || /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(nome) || /^\d{6,}$/.test(nome)) return "";
  return nome;
};
const STATUS = {
  movimento: { rotulo: "Em movimento", cor: "#16a34a" },
  paradoLigado: { rotulo: "Parado, ignição ligada", cor: "#d97706" },
  desligado: { rotulo: "Desligado", cor: "#475569" },
  desatualizado: { rotulo: "Posição desatualizada", cor: "#94a3b8" },
  semPosicao: { rotulo: "Sem posição", cor: "#cbd5e1" },
};
// Ícone profissional: pino com silhueta de veículo em SVG na cor do status
// e placa embaixo. Sem emoji.
function iconeVeiculo(v, status, selecionado) {
  const cor = STATUS[status].cor;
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
    html: `<div style="display:flex;flex-direction:column;align-items:center;gap:1px;
      ${selecionado ? "filter:drop-shadow(0 0 5px #facc15)" : ""}">
      ${desenho}
      <div style="background:rgba(16,29,66,.95);color:#fff;border:1.5px solid #fff;
        border-radius:999px;padding:1px 8px;font:800 11px system-ui,sans-serif;white-space:nowrap;
        letter-spacing:.4px">${escapeHtml(v.placa || v.id)}</div>
    </div>`,
    iconSize: [72, 58],
    iconAnchor: [36, 40],
  });
}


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
// Erro da Cobli nunca aparece em HTML bruto: o banner mostra só o código
// HTTP e o significado; o log técnico fica atrás de "Ver detalhes".
function resumoErroCobli(erro) {
  const texto = String(erro || "");
  const codigo = (texto.match(/\b(4\d\d|5\d\d)\b/) || [])[1] || "";
  const significado = {
    "401": "Não autorizado",
    "403": "Acesso negado",
    "404": "Recurso não encontrado",
    "429": "Limite de requisições",
  }[codigo] || (codigo.startsWith("5") ? "Instabilidade no servidor da Cobli" : "");
  return { codigo, significado };
}

function fencePoints(base) {
  return (Array.isArray(base?.vertices) ? base.vertices : [])
    .filter((p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng))
    .map((p) => [p.lat, p.lng]);
}

export default function MapaGeralEixo({ canEdit }) {
  const hostRef = useRef(null);
  const mapRef = useRef(null);
  const layersRef = useRef({});
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [bases, setBases] = useState([]);
  const [presenca, setPresenca] = useState([]);
  const [veiculos, setVeiculos] = useState([]);
  const [cadastroVeiculos, setCadastroVeiculos] = useState({});
  const [cobliStatus, setCobliStatus] = useState(null);
  const [eventosVelocidade, setEventosVelocidade] = useState([]);
  const [condutores, setCondutores] = useState([]);
  const [eventosOciosidade, setEventosOciosidade] = useState([]);
  const [postos, setPostos] = useState([]);
  const [periodoOciosidade, setPeriodoOciosidade] = useState(7);
  const [eventosModal, setEventosModal] = useState(null);
  const [periodoConsolidado, setPeriodoConsolidado] = useState(() => {
    const hoje = new Date(); const fmt = (d) => d.toISOString().slice(0, 10);
    const domingo = new Date(hoje); domingo.setDate(hoje.getDate() - hoje.getDay() - 7);
    const sabado = new Date(domingo); sabado.setDate(domingo.getDate() + 6);
    return { inicio: fmt(domingo), fim: fmt(sabado) };
  });
  const [consolidadoCobli, setConsolidadoCobli] = useState(null);
  const [buscandoConsolidado, setBuscandoConsolidado] = useState(false);
  const [erroConsolidado, setErroConsolidado] = useState("");
  const [feedbackAviso, setFeedbackAviso] = useState("");
  const [registrandoAviso, setRegistrandoAviso] = useState("");
  const [avisoRegistrado, setAvisoRegistrado] = useState({});
  const [mapaEvento, setMapaEvento] = useState(null);
  const [novoPosto, setNovoPosto] = useState({ nome: "", tipo: "posto", cidade: "", cnpj: "", telefone: "", rodovia: "SP-310", km: "", sentido: "", latitude: "", longitude: "", raioMetros: 300 });
  const [dataHistorico, setDataHistorico] = useState(() => new Date().toISOString().slice(0, 10));
  const [dataHistoricoFim, setDataHistoricoFim] = useState(() => new Date().toISOString().slice(0, 10));
  const [historicoCobli, setHistoricoCobli] = useState(null);
  const [buscandoHistorico, setBuscandoHistorico] = useState(false);
  const [erroHistorico, setErroHistorico] = useState("");
  const [historicoVeiculo, setHistoricoVeiculo] = useState([]);
  const [mostrar, setMostrar] = useState({ trechos: true, cercas: true, presenca: true, veiculos: true, postos: true, lote30: true });
  const [rodoviaSel, setRodoviaSel] = useState("");
  const [veiculoSel, setVeiculoSel] = useState("");
  const [filtroStatus, setFiltroStatus] = useState("");
  const [buscaPlaca, setBuscaPlaca] = useState("");
  const [filtroGestao, setFiltroGestao] = useState("");
  const [mostrarDetalheErroCobli, setMostrarDetalheErroCobli] = useState(false);

  useEffect(() => {
    if (!canEdit) return undefined;
    const un1 = onSnapshot(collection(db, "bases_operacionais"),
      (s) => setBases(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => {});
    const un2 = onSnapshot(collection(db, "presenca_condutores"),
      (s) => setPresenca(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => {});
    // Veículos direto da Cobli via proxy (cache 60s), sem Firestore:
    // gravar posição a cada sync era a maior fonte de custo.
    let vivo = true;
    const carregarCobli = async () => {
      try {
        const token = await auth?.currentUser?.getIdToken();
        const r = await fetch("https://us-central1-faroldasmetaseixo.cloudfunctions.net/cobliAoVivo",
          { headers: token ? { Authorization: `Bearer ${token}` } : {} });
        const dados = await r.json().catch(() => ({}));
        if (!vivo) return;
        if (Array.isArray(dados.veiculos)) {
          setVeiculos(dados.veiculos);
          setCobliStatus({ ultimaSincronizacaoEm: dados.geradoEm, veiculosNaCobli: dados.totalCobli, posicoesGravadas: dados.veiculos.length, erros: 0 });
        }
      } catch { /* mantém última lista */ }
    };
    carregarCobli();
    const timerCobli = setInterval(carregarCobli, 60000);
    const un3 = () => { vivo = false; clearInterval(timerCobli); };
    // Amarra Cobli x nosso cadastro pela placa: documentacao_veiculos tem
    // o ID = placa sem símbolos, o mesmo ID de posicoes_cobli.
    const un4 = onSnapshot(collection(db, "documentacao_veiculos"),
      (s) => setCadastroVeiculos(Object.fromEntries(s.docs.map((d) => [d.id, d.data()]))),
      () => {});
    const un5 = onSnapshot(doc(db, "integracoes", "cobli"),
      (s) => setCobliStatus(s.exists() ? s.data() : null),
      () => {});
    const un6 = onSnapshot(
      query(collection(db, "eventos_velocidade_cobli"), orderBy("eventoEm", "desc"), limit(1000)),
      (s) => setEventosVelocidade(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => {});
    const un7 = onSnapshot(collection(db, "condutores"),
      (s) => setCondutores(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => {});
    const un8 = onSnapshot(
      query(collection(db, "eventos_ociosidade"), orderBy("criadoEm", "desc"), limit(1000)),
      (s) => setEventosOciosidade(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => {});
    const un9 = onSnapshot(collection(db, "postos_combustivel"),
      (s) => setPostos(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => {});
    return () => { un1(); un2(); un3(); un4(); un5(); un6(); un7(); un8(); un9(); };
  }, [canEdit]);

  useEffect(() => {
    if (!canEdit || !hostRef.current) return undefined;
    const map = L.map(hostRef.current, { zoomControl: false }).setView([-22.2, -49.2], 7);
    L.control.zoom({ position: "bottomright" }).addTo(map);
    mapRef.current = map;
    layersRef.current = {
      trechos: L.layerGroup().addTo(map),
      cercas: L.layerGroup().addTo(map),
      presenca: L.layerGroup().addTo(map),
      veiculos: L.layerGroup().addTo(map),
      postos: L.layerGroup().addTo(map),
      lote30: L.layerGroup().addTo(map),
    };
    googleHybrid(L, map).catch((e) => setError(e.message || "Não foi possível carregar o mapa híbrido."));
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(hostRef.current);
    setReady(true);
    return () => { ro.disconnect(); setReady(false); map.remove(); mapRef.current = null; };
  }, [canEdit]);

  // Linhas dos trechos da malha.
  useEffect(() => {
    if (!ready || !layersRef.current.trechos) return;
    const layer = layersRef.current.trechos;
    layer.clearLayers();
    if (!mostrar.trechos) return;
    for (const rodovia of malha.rodovias) {
      const destaque = !rodoviaSel || rodoviaSel === rodovia.ref;
      for (const trecho of rodovia.trechos) {
        L.polyline(trecho, {
          color: rodovia.cor,
          weight: rodoviaSel === rodovia.ref ? 6 : 4,
          opacity: destaque ? 0.95 : 0.25,
        })
          .bindPopup(`<strong>${escapeHtml(rodovia.ref)}</strong> — ${escapeHtml(rodovia.nome)}<br/>Trecho administrado pela Eixo SP`)
          .addTo(layer);
      }
    }
  }, [ready, mostrar.trechos, rodoviaSel]);

  // Pontos do Lote 30: bases, SAUs, praças de pedágio e CCO.
  useEffect(() => {
    if (!ready || !layersRef.current.lote30) return;
    const layer = layersRef.current.lote30;
    layer.clearLayers();
    if (!mostrar.lote30) return;
    const CORES = { "Base Definitiva": "#2563eb", "SAU Definitivo": "#16a34a",
      "Praça de Pedágio": "#d97706", CCO: "#dc2626" };
    for (const ponto of pontosLote30) {
      L.circleMarker([ponto.lat, ponto.lng], { radius: 7, color: "#fff", weight: 2,
        fillColor: CORES[ponto.tipo] || "#475569", fillOpacity: 0.95 })
        .bindPopup(`<strong>${escapeHtml(ponto.nome)}</strong><br/>${escapeHtml(ponto.tipo)} · Lote 30`)
        .addTo(layer);
    }
  }, [ready, mostrar.lote30]);

  // Cercas das bases.
  useEffect(() => {
    if (!ready || !layersRef.current.cercas) return;
    const layer = layersRef.current.cercas;
    layer.clearLayers();
    if (!mostrar.cercas) return;
    for (const base of bases) {
      const pontos = fencePoints(base);
      if (pontos.length < 3) continue;
      L.polygon(pontos, { color: "#2563eb", weight: 2, fillColor: "#3b82f6", fillOpacity: 0.18 })
        .bindPopup(`<strong>${escapeHtml(base.nome || "Base operacional")}</strong>`)
        .addTo(layer);
    }
  }, [ready, mostrar.cercas, bases]);

  // Parceiros comerciais (posto, oficina, borracharia, lavador, SAU...)
  // com cerca circular no mapa.
  useEffect(() => {
    if (!ready || !layersRef.current.postos) return;
    const layer = layersRef.current.postos;
    layer.clearLayers();
    if (!mostrar.postos) return;
    const ICONES = { posto: "", oficina: "", borracharia: "", lavador: "", base: "", sau: "", outro: "" };
    for (const posto of postos) {
      const lat = Number(posto.latitude), lng = Number(posto.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      L.circle([lat, lng], { radius: Number(posto.raioMetros) || 300,
        color: "#b45309", weight: 2, fillColor: "#f59e0b", fillOpacity: 0.15 }).addTo(layer);
      const precos = [["Gasolina", posto.precoGasolina], ["Etanol", posto.precoEtanol],
        ["Diesel S10", posto.precoDieselS10], ["Diesel S500", posto.precoDieselS500], ["Arla", posto.precoArla]]
        .filter(([, v]) => Number(v) > 0)
        .map(([n, v]) => `${n}: R$ ${Number(v).toFixed(2)}`).join("<br/>");
      L.marker([lat, lng], { icon: L.divIcon({ className: "",
        html: `<div style="background:#b45309;color:#fff;border:2px solid #fff;border-radius:999px;
          padding:2px 9px;font:800 11px system-ui,sans-serif;white-space:nowrap;
          box-shadow:0 2px 8px rgba(16,29,66,.5)">${ICONES[posto.tipo] || ""} ${escapeHtml(posto.nome || "Parceiro")}</div>`,
        iconSize: [110, 24], iconAnchor: [55, 12] }) })
        .bindPopup(`<strong>${escapeHtml(posto.nome || "Parceiro")}</strong>${posto.cidade ? ` · ${escapeHtml(posto.cidade)}` : ""}`
          + `<br/>${escapeHtml(posto.rodovia || "")} km ${escapeHtml(posto.km || "—")} ${escapeHtml(posto.sentido || "")}`
          + `${posto.telefone ? `<br/>☎ ${escapeHtml(posto.telefone)}` : ""}`
          + `${posto.cnpj ? `<br/>CNPJ ${escapeHtml(posto.cnpj)}` : ""}`
          + `${precos ? `<br/>${precos}` : ""}`)
        .addTo(layer);
    }
  }, [ready, mostrar.postos, postos]);

  // Presença dos condutores.
  useEffect(() => {
    if (!ready || !layersRef.current.presenca) return;
    const layer = layersRef.current.presenca;
    layer.clearLayers();
    if (!mostrar.presenca) return;
    for (const p of presenca) {
      if (!Number.isFinite(p.latitude) || !Number.isFinite(p.longitude)) continue;
      L.circleMarker([p.latitude, p.longitude], {
        radius: 7, color: "#14532d", weight: 2, fillColor: "#22c55e", fillOpacity: 0.9,
      })
        .bindPopup(`<strong>${escapeHtml(p.nome || "Condutor")}</strong><br/>Matrícula ${escapeHtml(p.matricula || "")}`)
        .addTo(layer);
    }
  }, [ready, mostrar.presenca, presenca]);

  // Veículos da telemetria Cobli (direto via proxy, cache de 60s; antes
  // 2 minutos). Clicar seleciona e abre o painel com tudo do veículo.
  useEffect(() => {
    if (!ready || !layersRef.current.veiculos) return;
    const layer = layersRef.current.veiculos;
    layer.clearLayers();
    if (!mostrar.veiculos) return;
    const agora = Date.now();
    const busca = buscaPlaca.toUpperCase().replace(/[^A-Z0-9]/g, "");
    for (const v of veiculos) {
      const status = statusVeiculo(v, agora);
      if (status === "semPosicao") continue;
      // Modo solo: com um veículo selecionado, o mapa mostra só ele.
      if (veiculoSel && v.id !== veiculoSel) continue;
      if (filtroStatus && status !== filtroStatus) continue;
      if (busca && !String(v.id).includes(busca)
        && !String(nomeMotorista(v) || "").toUpperCase().includes(buscaPlaca.toUpperCase())) continue;
      if (filtroGestao === "semIdentificacao" && !(status === "movimento" && !nomeMotorista(v))) continue;
      if (filtroGestao === "foraCadastro" && cadastroVeiculos[v.id]) continue;
      if (filtroGestao === "leve" || filtroGestao === "pesado") {
        const cad = cadastroVeiculos[v.id] || {};
        const classe = cad.ClassificacaoVelocidade
          || (Number.isFinite(v.limiteVelocidadeKmh) && v.limiteVelocidadeKmh <= 90 ? "Pesado" : "Leve");
        if (classe.toLowerCase() !== filtroGestao) continue;
      }
      L.marker([v.latitude, v.longitude], {
        icon: iconeVeiculo(v, status, veiculoSel === v.id),
        zIndexOffset: veiculoSel === v.id ? 900 : 500,
      })
        .on("click", () => setVeiculoSel(v.id))
        .addTo(layer);
    }
  }, [ready, mostrar.veiculos, veiculos, veiculoSel, filtroStatus, buscaPlaca, filtroGestao, cadastroVeiculos]);

  const cercasValidas = useMemo(
    () => bases.filter((b) => fencePoints(b).length >= 3).length,
    [bases],
  );

  useEffect(() => {
    if (!ready || !veiculoSel || !mapRef.current) return;
    const v = veiculos.find((x) => x.id === veiculoSel);
    if (v && Number.isFinite(v.latitude) && Number.isFinite(v.longitude)) {
      mapRef.current.flyTo([v.latitude, v.longitude], Math.max(mapRef.current.getZoom(), 13));
    }
  }, [ready, veiculoSel, veiculos]);

  useEffect(() => {
    if (!canEdit || !veiculoSel) { setHistoricoVeiculo([]); return undefined; }
    const un = onSnapshot(
      query(collection(db, "posicoes_cobli", veiculoSel, "historico"),
        orderBy("registradoEm", "desc"), limit(500)),
      (s) => setHistoricoVeiculo(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => setHistoricoVeiculo([]));
    return un;
  }, [canEdit, veiculoSel]);

  const agoraDash = Date.now();
  const contadores = useMemo(() => {
    const c = { total: veiculos.length, movimento: 0, paradoLigado: 0, desligado: 0, desatualizado: 0, semPosicao: 0, semMotorista: 0, foraCadastro: 0 };
    for (const v of veiculos) {
      c[statusVeiculo(v, agoraDash)] += 1;
      if (statusVeiculo(v, agoraDash) === "movimento" && !nomeMotorista(v)) c.semMotorista += 1;
      if (!cadastroVeiculos[v.id]) c.foraCadastro += 1;
    }
    return c;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [veiculos, cadastroVeiculos]);
  const portes = useMemo(() => {
    const m = {};
    for (const v of veiculos) {
      const cad = cadastroVeiculos[v.id] || {};
      const porte = cad.Porte || cad.Categoria || cad.Classe || v.porteCobli || v.tipoVeiculo || "Não informado";
      m[porte] = (m[porte] || 0) + 1;
    }
    return Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [veiculos, cadastroVeiculos]);
  // Rodando sem identificação: em movimento e sem motorista = irregular.
  const semIdentificacao = useMemo(
    () => veiculos.filter((v) => statusVeiculo(v) === "movimento" && !nomeMotorista(v)),
    [veiculos],
  );
  // Top 10 infratores de velocidade da semana (eventos Cobli, duração
  // acima do limite já calculada pela Cobli). Leve = limite 110, pesado =
  // 90; a classificação manual no cadastro do veículo manda quando existe.
  const topInfratores = useMemo(() => {
    const corte = Date.now() - 24 * 60 * 60 * 1000;
    const grupos = { Leve: {}, Pesado: {} };
    for (const e of eventosVelocidade) {
      const quando = e.eventoEm ? new Date(e.eventoEm).getTime() : NaN;
      if (!Number.isFinite(quando) || quando < corte) continue;
      if (Number.isFinite(e.duracaoSegundos) && e.duracaoSegundos < 30) continue;
      const cad = cadastroVeiculos[e.placaId] || {};
      const classe = cad.ClassificacaoVelocidade === "Pesado" || cad.ClassificacaoVelocidade === "Leve"
        ? cad.ClassificacaoVelocidade
        : Number.isFinite(e.limiteKmh) && e.limiteKmh <= 90 ? "Pesado" : "Leve";
      const chave = e.placaId || e.placa || "sem-placa";
      const item = grupos[classe][chave] || (grupos[classe][chave] = {
        placa: e.placa || chave, placaId: e.placaId, eventos: 0, maiorVelocidade: 0, motorista: "",
      });
      item.eventos += 1;
      if (Number.isFinite(e.velocidadeKmh)) item.maiorVelocidade = Math.max(item.maiorVelocidade, e.velocidadeKmh);
      if (e.motorista) item.motorista = e.motorista;
    }
    const top = (g) => Object.values(g).sort((a, b) => b.eventos - a.eventos || b.maiorVelocidade - a.maiorVelocidade).slice(0, 10);
    return { Leve: top(grupos.Leve), Pesado: top(grupos.Pesado) };
  }, [eventosVelocidade, cadastroVeiculos]);


  const telefoneCondutor = (nome) => {
    const alvo = String(nome || "").trim().toUpperCase();
    const c = condutores.find((x) => String(x.Nome || x.nome || "").trim().toUpperCase() === alvo);
    const tel = String(c?.telefone || c?.celular || c?.Telefone || "").replace(/\D/g, "");
    return tel.length >= 10 ? (tel.startsWith("55") ? tel : `55${tel}`) : "";
  };
  const fmtBR = (iso) => iso ? iso.split("-").reverse().join("/") : "";
  const consolidadoSemanal = consolidadoCobli
    ? { inicio: fmtBR(consolidadoCobli.inicio), fim: fmtBR(consolidadoCobli.fim),
        Leve: consolidadoCobli.Leve || [], Pesado: consolidadoCobli.Pesado || [] }
    : { inicio: fmtBR(periodoConsolidado.inicio), fim: fmtBR(periodoConsolidado.fim), Leve: [], Pesado: [] };
  const buscarConsolidadoCobli = async (inicio = periodoConsolidado.inicio, fim = periodoConsolidado.fim) => {
    setBuscandoConsolidado(true); setErroConsolidado("");
    try {
      const token = await auth?.currentUser?.getIdToken();
      const resposta = await fetch(
        "https://us-central1-faroldasmetaseixo.cloudfunctions.net/consolidadoVelocidadeCobli",
        { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
          body: JSON.stringify({ inicio, fim }) });
      const dados = await resposta.json().catch(() => ({}));
      if (!resposta.ok) throw new Error(dados.error || `HTTP ${resposta.status}`);
      setConsolidadoCobli(dados);
    } catch (e) { setErroConsolidado(String(e?.message || e)); }
    finally { setBuscandoConsolidado(false); }
  };
  const atalhoPeriodo = (tipo) => {
    const hoje = new Date(); const fmt = (d) => d.toISOString().slice(0, 10);
    let inicio = new Date(hoje), fim = new Date(hoje);
    if (tipo === "semana") { inicio.setDate(hoje.getDate() - hoje.getDay()); fim.setDate(inicio.getDate() + 6); }
    if (tipo === "mes") { inicio = new Date(hoje.getFullYear(), hoje.getMonth(), 1); fim = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0); }
    if (tipo === "mesPassado") { inicio = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1); fim = new Date(hoje.getFullYear(), hoje.getMonth(), 0); }
    const p = { inicio: fmt(inicio), fim: fmt(fim) };
    setPeriodoConsolidado(p); buscarConsolidadoCobli(p.inicio, p.fim);
  };

  const registrarAviso = async (i, classe) => {
    const chave = `${classe}|${i.nome}|${consolidadoCobli?.inicio || periodoConsolidado.inicio}|${consolidadoCobli?.fim || periodoConsolidado.fim}`;
    if (registrandoAviso || avisoRegistrado[chave]?.feito) return;
    setRegistrandoAviso(chave);
    setFeedbackAviso(`Registrando aviso de ${i.nome}...`);
    setAvisoRegistrado((m) => ({ ...m, [chave]: { texto: "Registrando...", erro: false } }));
    try {
      const c = condutores.find((x) => String(x.Nome || x.nome || "").trim().toUpperCase() === String(i.nome).trim().toUpperCase());
      const matricula = String(c?.["Matrícula"] ?? c?.matricula ?? "").replace(/^0+(?=\d)/, "");
      const existentes = await getDocs(query(collection(db, "avisos_velocidade"), limit(1000)));
      const anteriores = existentes.docs.map((d) => d.data())
        .filter((a) => String(a.matricula || a.condutor || "").trim().toUpperCase() ===
          String(matricula || i.nome).trim().toUpperCase()).length;
      const ref = await addDoc(collection(db, "avisos_velocidade"), {
        condutor: i.nome, matricula, classe,
        periodoInicio: consolidadoCobli?.inicio || periodoConsolidado.inicio,
        periodoFim: consolidadoCobli?.fim || periodoConsolidado.fim,
        totalEventos: i.eventos, velocidadeMaxima: i.maiorVelocidade, placas: i.placas || [],
        eventos: (i.listaEventos || []).map((e) => ({
          eventoEm: e.eventoEm || null, placa: e.placa || "", velocidadeKmh: e.velocidadeKmh ?? null,
          limiteKmh: e.limiteKmh ?? null, duracaoSegundos: e.duracaoSegundos ?? null,
          latitude: e.latitude ?? null, longitude: e.longitude ?? null })),
        canal: telefoneCondutor(i.nome) ? "WhatsApp" : "Mensagem copiada",
        registradoPor: auth?.currentUser?.email || "",
        registradoEmISO: new Date().toISOString(), criadoEm: serverTimestamp(),
        situacao: "avisado",
        historicoSituacao: [{ situacao: "avisado", em: new Date().toISOString(), por: auth?.currentUser?.email || "" }],
      });
      registrarAuditoria({ user: auth?.currentUser, acao: "aviso_velocidade_registrado",
        entidade: "avisos_velocidade", entidadeId: ref.id,
        detalhe: `${i.nome} ${anteriores + 1}a notificacao ${i.eventos} eventos` });
      const texto = anteriores + 1 >= 3
        ? `Aviso registrado: ${anteriores + 1}ª notificação de ${i.nome} — encaminhar ao gestor (resumo em Avisos de velocidade).`
        : `Aviso registrado: ${anteriores + 1}ª notificação de ${i.nome}, eventos guardados.`;
      setFeedbackAviso(texto);
      setAvisoRegistrado((m) => ({ ...m, [chave]: { texto, erro: false, feito: true } }));
    } catch (e) {
      const texto = `Não registrou o aviso de ${i.nome}: ${e?.message || e}`;
      setFeedbackAviso(texto);
      setAvisoRegistrado((m) => { const n = { ...m }; delete n[chave]; return { ...n, [chave]: { texto, erro: true } }; });
    } finally { setRegistrandoAviso(""); }
  };

  const buscarHistoricoCobli = async () => {
    if (!veiculoSel) return;
    setBuscandoHistorico(true); setErroHistorico(""); setHistoricoCobli(null);
    try {
      const token = await auth?.currentUser?.getIdToken();
      const resposta = await fetch(
        "https://us-central1-faroldasmetaseixo.cloudfunctions.net/historicoVeiculoCobli",
        { method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
          body: JSON.stringify({ placaId: veiculoSel, inicio: dataHistorico, fim: dataHistoricoFim }) },
      );
      const dados = await resposta.json().catch(() => ({}));
      if (!resposta.ok) throw new Error(dados.error || `HTTP ${resposta.status}`);
      setHistoricoCobli(dados);
    } catch (e) {
      setErroHistorico(String(e?.message || e));
    } finally {
      setBuscandoHistorico(false);
    }
  };

  // Exportação do histórico do período (o que está na tela): Excel com
  // abas Trajetos/Eventos/Posições e PDF via janela de impressão.
  const linhasHistorico = () => {
    const fmtData = (v) => (v ? new Date(v).toLocaleString("pt-BR") : "");
    const trajetos = (historicoCobli?.trajetos || []).map((x) => ({
      Placa: detalhe?.placa || veiculoSel, Início: fmtData(x.inicio), Fim: fmtData(x.fim),
      Motorista: x.motorista || "Sem identificação",
      "Saída (cidade/endereço)": x.saida?.cidade || x.saida?.endereco || "",
      "Chegada (cidade/endereço)": x.chegada?.cidade || x.chegada?.endereco || "",
      "Distância (km)": x.distanciaKm ?? "", "Duração (min)": x.duracaoMin ?? "",
      "Parada (min)": x.paradaMin ?? "", "Motor ocioso (min)": x.ociosoMin ?? "",
      "Cerca/local da parada": x.cercaParada || "",
    }));
    const eventos = (historicoCobli?.eventosVelocidade || []).map((e) => ({
      Placa: detalhe?.placa || veiculoSel, "Data/hora": fmtData(e.eventoEm),
      Motorista: e.motorista || "Sem identificação",
      "Velocidade (km/h)": e.velocidadeKmh ?? "", "Limite (km/h)": e.limiteKmh ?? "",
      "Duração acima do limite (s)": e.duracaoSegundos ?? "", Severidade: e.severidade || "",
    }));
    const posicoes = historicoVeiculo
      .filter((h) => {
        const quando = h.posicaoEm ? new Date(h.posicaoEm)
          : h.registradoEm?.toDate ? h.registradoEm.toDate() : null;
        const dia = quando?.toISOString().slice(0, 10);
        return quando && dia >= dataHistorico && dia <= dataHistoricoFim;
      })
      .map((h) => ({
        Placa: detalhe?.placa || veiculoSel,
        "Data/hora": fmtData(h.posicaoEm || h.registradoEm?.toDate?.()),
        Motorista: h.motorista || "Sem identificação",
        "Velocidade (km/h)": h.velocidadeKmh ?? "",
        Latitude: h.latitude ?? "", Longitude: h.longitude ?? "",
      }));
    return { trajetos, eventos, posicoes };
  };
  const exportarExcel = async () => {
    const XLSX = await import("xlsx");
    const { trajetos, eventos, posicoes } = linhasHistorico();
    const wb = XLSX.utils.book_new();
    const aba = (linhas, nome) => XLSX.utils.book_append_sheet(
      wb, XLSX.utils.json_to_sheet(linhas.length ? linhas : [{ Aviso: "Sem registros no período" }]), nome);
    aba(trajetos, "Trajetos e paradas");
    aba(eventos, "Eventos de velocidade");
    aba(posicoes, "Posições");
    XLSX.writeFile(wb, `historico-${detalhe?.placa || veiculoSel}-${dataHistorico}-a-${dataHistoricoFim}.xlsx`);
  };
  const exportarPdf = () => {
    const { trajetos, eventos } = linhasHistorico();
    const tabela = (titulo, linhas) => {
      if (!linhas.length) return `<h2>${titulo}</h2><p>Sem registros no período.</p>`;
      const cols = Object.keys(linhas[0]);
      return `<h2>${titulo}</h2><table><thead><tr>${cols.map((c) => `<th>${escapeHtml(c)}</th>`).join("")}</tr></thead>`
        + `<tbody>${linhas.map((l) => `<tr>${cols.map((c) => `<td>${escapeHtml(l[c])}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    };
    const janela = window.open("", "_blank");
    if (!janela) return;
    janela.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
      <title>Histórico ${escapeHtml(detalhe?.placa || veiculoSel)}</title>
      <style>body{font-family:system-ui,sans-serif;color:#101d42;margin:28px}
      h1{font-size:19px}h2{font-size:15px;margin-top:22px}
      table{border-collapse:collapse;width:100%;font-size:11.5px}
      th,td{border:1px solid #cbd5e1;padding:4px 6px;text-align:left}
      th{background:#101d42;color:#fff}</style></head><body>
      <h1>Histórico do veículo ${escapeHtml(detalhe?.placa || veiculoSel)} — ${dataHistorico} a ${dataHistoricoFim}</h1>
      <p>Fonte: telemetria Cobli · Farol Eixo SP</p>
      ${tabela("Trajetos e paradas", trajetos)}
      ${tabela("Eventos de velocidade", eventos)}
      <script>window.onload=()=>window.print()<\/script></body></html>`);
    janela.document.close();
  };

  // Contato do condutor pelo cadastro (matrícula da Cobli ou nome).
  const contatoCondutor = (v) => {
    if (!v) return null;
    const matricula = String(v.motoristaMatricula || "").replace(/^0+(?=\d)/, "");
    return condutores.find((c) =>
      (matricula && String(c["Matrícula"] ?? c.matricula ?? "").replace(/^0+(?=\d)/, "") === matricula)
      || (nomeMotorista(v) && String(c.Nome || "").trim().toUpperCase()
        === String(nomeMotorista(v)).trim().toUpperCase())) || null;
  };
  // Alerta do gestor: parado com ignição ligada há mais de 15 minutos.
  const minutosParadoLigado = (v) => {
    if (!v?.paradoLigadoDesde || statusVeiculo(v) !== "paradoLigado") return null;
    const desde = new Date(v.paradoLigadoDesde).getTime();
    const minutos = Number.isFinite(desde) ? Math.floor((Date.now() - desde) / 60000) : null;
    return minutos !== null && minutos >= 0 && minutos < 24 * 60 ? minutos : null;
  };
  const alertasOciosos = useMemo(
    () => veiculos
      .map((v) => ({ v, minutos: minutosParadoLigado(v) }))
      .filter((x) => x.minutos !== null && x.minutos > 15)
      .sort((a, b) => b.minutos - a.minutos),
    [veiculos], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Sem posicionar há mais de 48h: verificar veículo/dispositivo e trocar.
  const semPosicionar48h = useMemo(() => {
    const corte = Date.now() - 48 * 60 * 60 * 1000;
    return veiculos
      .map((v) => ({ v, posicaoEm: v.posicaoEm ? new Date(v.posicaoEm).getTime() : NaN }))
      .filter((x) => !Number.isFinite(x.posicaoEm) || x.posicaoEm < corte)
      .sort((a, b) => (a.posicaoEm || 0) - (b.posicaoEm || 0));
  }, [veiculos]);
  // Ociosidade acumulada (parado ligado): amarrada no veículo e no
  // condutor, somando episódios encerrados + o episódio atual.
  const ociosidade = useMemo(() => {
    const porVeiculo = {}, porCondutor = {};
    const somar = (mapa, chave, minutos) => {
      if (!chave || minutos < 15) return;
      mapa[chave] = mapa[chave] || { eventos: 0, minutos: 0 };
      mapa[chave].eventos += 1;
      mapa[chave].minutos += minutos;
    };
    const corte = Date.now() - periodoOciosidade * 24 * 3600 * 1000;
    for (const e of eventosOciosidade) {
      if (e.inicio && new Date(e.inicio).getTime() < corte) continue;
      somar(porVeiculo, e.placa || e.placaId, e.minutos || 0);
      if (e.motorista) somar(porCondutor, e.motorista, e.minutos || 0);
    }
    const top = (m) => Object.entries(m)
      .sort((a, b) => b[1].eventos - a[1].eventos || b[1].minutos - a[1].minutos)
      .slice(0, 10);
    return { veiculos: top(porVeiculo), condutores: top(porCondutor) };
  }, [eventosOciosidade, veiculos, periodoOciosidade]); // eslint-disable-line react-hooks/exhaustive-deps

  const detalhe = veiculos.find((v) => v.id === veiculoSel) || null;
  const detalheCadastro = detalhe ? cadastroVeiculos[detalhe.id] : null;

  if (!canEdit) {
    return (
      <section className="panel" style={{ padding: 20 }}>
        <h2>Mapa geral da malha Eixo</h2>
        <p>Entre com uma conta ADM para ver o mapa.</p>
      </section>
    );
  }

  const toggle = (chave, rotulo) => (
    <label style={{ display: "inline-flex", gap: 7, alignItems: "center", fontWeight: 700, fontSize: 13,
      background: mostrar[chave] ? "#101d42" : "#fff", color: mostrar[chave] ? "#fff" : "#101d42",
      border: "1px solid #E2E8F0", borderRadius: 999, padding: "7px 14px", cursor: "pointer",
      boxShadow: "0 1px 2px rgba(16,29,66,.05)" }}>
      <input
        type="checkbox"
        checked={mostrar[chave]}
        onChange={(e) => setMostrar((m) => ({ ...m, [chave]: e.target.checked }))}
      />
      {rotulo}
    </label>
  );

  return (
    <section className="panel mapa-geral" style={{ padding: 16 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "center",
        background: "linear-gradient(120deg, #101d42 0%, #16295e 70%, #1d7fd1 130%)",
        borderRadius: 14, padding: "10px 16px", marginBottom: 10, color: "#fff",
        boxShadow: "0 10px 28px rgba(16,29,66,.28)" }}>
        <span style={{ background: "#fff", color: "#101d42", borderRadius: 10,
          padding: "3px 12px", fontWeight: 900, fontSize: 17, letterSpacing: ".5px" }}>
          EIXO<span style={{ color: "#1d7fd1" }}>[SP]</span>
        </span>
        <span style={{ fontSize: 15, fontWeight: 700 }}>Mapa geral da frota</span>
        <span style={{ fontSize: 13, opacity: .85 }}>
          Malha Piracicaba–Panorama · 1.273 km · 12 rodovias
        </span>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "center", marginBottom: 12,
        background: "#fff", border: "1px solid #e2e8f0", borderRadius: 14, padding: "10px 16px",
        boxShadow: "0 2px 10px rgba(16,29,66,.06)" }}>
        {toggle("trechos", "Trechos da Eixo")}
        {toggle("cercas", `Cercas das bases (${cercasValidas})`)}
        {toggle("presenca", `Condutores (${presenca.length})`)}
        {toggle("veiculos", `Veículos Cobli (${veiculos.length})`)}
        {toggle("lote30", `Bases/SAU/Praças/CCO (${pontosLote30.length})`)}
        <select
          value={rodoviaSel}
          onChange={(e) => setRodoviaSel(e.target.value)}
          aria-label="Destacar rodovia"
          style={{ padding: "6px 10px", borderRadius: 8 }}
        >
          <option value="">Todas as rodovias</option>
          {malha.rodovias.map((r) => (
            <option key={r.ref} value={r.ref}>{r.ref} — {r.nome}</option>
          ))}
        </select>
        <button type="button" className="outline-btn"
          onClick={() => {
            const link = `${window.location.origin}/mapa-publico.html`;
            navigator.clipboard?.writeText(link).catch(() => {});
            window.prompt("Link compartilhado do Mapa geral (quem tiver o link vê e filtra):", link);
          }}>
          Link compartilhado
        </button>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
        {[["", `Todos (${contadores.total})`, "#101d42"],
          ["movimento", `Em movimento (${contadores.movimento})`, STATUS.movimento.cor],
          ["paradoLigado", `Parados ligados (${contadores.paradoLigado})`, STATUS.paradoLigado.cor],
          ["desligado", `Desligados (${contadores.desligado})`, STATUS.desligado.cor],
          ["desatualizado", `Desatualizados (${contadores.desatualizado})`, STATUS.desatualizado.cor],
        ].map(([chave, rotulo, cor]) => (
          <button key={chave || "todos"} type="button" onClick={() => setFiltroStatus(chave)}
            style={{ border: "1px solid #E2E8F0", background: filtroStatus === chave ? "#101d42" : "#F8FAFC",
              color: filtroStatus === chave ? "#fff" : "#101d42", borderRadius: 12, padding: "10px 16px",
              fontWeight: 700, fontSize: 14, cursor: "pointer", flex: "1 1 150px",
              display: "inline-flex", alignItems: "center", gap: 8, justifyContent: "center",
              boxShadow: "0 1px 2px rgba(16,29,66,.06)", transition: "all .15s ease" }}>
            <span style={{ width: 9, height: 9, borderRadius: 999, background: cor, flexShrink: 0 }} />
            {rotulo}
          </button>
        ))}
        <input value={buscaPlaca} onChange={(e) => setBuscaPlaca(e.target.value)}
          placeholder="Buscar placa ou motorista…" aria-label="Buscar placa ou motorista"
          style={{ height: 40, padding: "0 14px", borderRadius: 10, border: "1px solid #E2E8F0", fontSize: 13, minWidth: 220 }} />
        {[["semIdentificacao", "Sem identificação"], ["foraCadastro", "Fora do cadastro"],
          ["leve", "Leves"], ["pesado", "Pesados"]].map(([chave, rotulo]) => (
          <button key={chave} type="button"
            onClick={() => setFiltroGestao(filtroGestao === chave ? "" : chave)}
            style={{ border: "1.5px solid #101d42", background: filtroGestao === chave ? "#101d42" : "#fff",
              color: filtroGestao === chave ? "#fff" : "#101d42", borderRadius: 999, padding: "4px 12px",
              fontWeight: 700, fontSize: 13, cursor: "pointer" }}>
            {rotulo}
          </button>
        ))}
        <span style={{ color: "#475569", fontSize: 13, alignSelf: "center" }}>
          Rodando sem identificação: <strong>{contadores.semMotorista}</strong>
          {" · "}Fora do cadastro Farol: <strong>{contadores.foraCadastro}</strong>
          {portes.length ? <>{" · "}Porte: {portes.map(([p, n]) => `${p} (${n})`).join(" · ")}</> : null}
        </span>
      </div>
      {error ? <p role="alert" style={{ color: "#b42318" }}>{error}</p> : null}
      {cobliStatus?.ultimoErro && (() => {
        const ultima = cobliStatus.ultimaSincronizacaoEm?.toDate
          ? cobliStatus.ultimaSincronizacaoEm.toDate().getTime() : 0;
        return !ultima || Date.now() - ultima > 10 * 60 * 1000;
      })() ? (() => {
        const { codigo, significado } = resumoErroCobli(cobliStatus.ultimoErro);
        const ultimaOk = cobliStatus.ultimaSincronizacaoEm?.toDate
          ? cobliStatus.ultimaSincronizacaoEm.toDate().toLocaleTimeString("pt-BR")
          : "";
        return (
          <div role="alert" style={{ display: "flex", gap: 10, alignItems: "flex-start",
            background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 12,
            padding: "10px 14px", margin: "0 0 10px", boxShadow: "0 1px 2px rgba(16,29,66,.06)" }}>
            <AlertTriangle size={18} strokeWidth={1.75} color="#b45309" style={{ flexShrink: 0, marginTop: 1 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 13.5, color: "#92400e" }}>
                Falha na sincronização com a Cobli{codigo ? ` (Erro ${codigo}${significado ? ` — ${significado}` : ""})` : ""}
              </div>
              <div style={{ fontSize: 12.5, color: "#78350f", marginTop: 2 }}>
                {ultimaOk ? <>Última sincronização bem-sucedida às {ultimaOk} · </> : null}
                {cobliStatus.posicoesGravadas ?? 0} de {cobliStatus.veiculosNaCobli ?? 0} veículos com posição
              </div>
              {mostrarDetalheErroCobli ? (
                <pre style={{ margin: "8px 0 0", padding: "8px 10px", background: "#fff",
                  border: "1px solid #fde68a", borderRadius: 8, fontSize: 11.5, color: "#475569",
                  whiteSpace: "pre-wrap", wordBreak: "break-word", maxHeight: 160, overflow: "auto" }}>
                  {String(cobliStatus.ultimoErro)}
                </pre>
              ) : null}
            </div>
            <button type="button" onClick={() => setMostrarDetalheErroCobli(!mostrarDetalheErroCobli)}
              style={{ flexShrink: 0, background: "#fff", border: "1px solid #f59e0b", color: "#92400e",
                borderRadius: 999, padding: "5px 12px", fontWeight: 700, fontSize: 12.5, cursor: "pointer" }}>
              {mostrarDetalheErroCobli ? "Ocultar detalhes" : "Ver detalhes"}
            </button>
          </div>
        );
      })() : null}
      <p style={{ color: "#475569", fontSize: 13, margin: "0 0 10px" }}>
        {cobliStatus?.ultimaSincronizacaoEm
          ? <>Cobli sincronizado às {cobliStatus.ultimaSincronizacaoEm.toDate
              ? cobliStatus.ultimaSincronizacaoEm.toDate().toLocaleTimeString("pt-BR")
              : ""} · {cobliStatus.posicoesGravadas ?? 0} de {cobliStatus.veiculosNaCobli ?? 0} veículos com posição
              {cobliStatus.semPosicao ? ` · ${cobliStatus.semPosicao} sem posição` : ""}
              {cobliStatus.erros ? ` · ${cobliStatus.erros} com erro` : ""} · </>
          : <>Cobli ainda sem sincronização registrada (a Function roda a cada 2 minutos; se continuar assim, falta o secret COBLI_API_KEY no cofre). </>}
        {veiculos.length
          ? <>{veiculos.filter((v) => cadastroVeiculos[v.id]).length} de {veiculos.length} placas amarradas ao cadastro de veículos do Farol
              {veiculos.some((v) => !cadastroVeiculos[v.id])
                ? <> · fora do cadastro: {veiculos.filter((v) => !cadastroVeiculos[v.id]).map((v) => v.placa || v.id).slice(0, 12).join(", ")}</>
                : null}</>
          : null}
      </p>
      <div style={{ display: "flex", gap: 12, alignItems: "stretch", flexWrap: "wrap" }}>
        <div ref={hostRef} style={{ flex: "1 1 560px", height: "72vh", minHeight: 480, borderRadius: 18, overflow: "hidden", boxShadow: "0 12px 32px rgba(16,29,66,.22)", border: "1px solid #e2e8f0" }} />
        {detalhe ? (
          <aside style={{ flex: "0 1 320px", minWidth: 270, border: "1px solid #e2e8f0", borderRadius: 18, padding: 18, background: "#fff", boxShadow: "0 10px 28px rgba(16,29,66,.14)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start" }}>
              <div>
                <div style={{ fontSize: 20, fontWeight: 800, color: "#101d42" }}>{detalhe.placa || detalhe.id}</div>
                <div style={{ color: "#475569", fontSize: 13 }}>
                  {[detalhe.marca, detalhe.modelo].filter(Boolean).join(" ") || "Veículo Cobli"}
                </div>
              </div>
              <button type="button" onClick={() => setVeiculoSel("")} aria-label="Fechar detalhe"
                style={{ border: "none", background: "none", fontSize: 18, cursor: "pointer", color: "#64748b" }}>✕</button>
            </div>
            <p style={{ margin: "10px 0", fontWeight: 700, color: STATUS[statusVeiculo(detalhe)].cor }}>
              ● {STATUS[statusVeiculo(detalhe)].rotulo}
              {Number.isFinite(detalhe.velocidadeKmh) ? ` · ${Math.round(detalhe.velocidadeKmh)} km/h` : ""}
            </p>
            <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "5px 12px", fontSize: 13.5, margin: 0 }}>
              <dt style={{ color: "#64748b" }}>Motorista</dt>
              <dd style={{ margin: 0, fontWeight: 600 }}>{nomeMotorista(detalhe) || "Não identificado"}</dd>
              {(() => {
                const contato = contatoCondutor(detalhe);
                const telefone = contato?.Telefone || contato?.Celular || "";
                const email = contato?.Email || contato?.["E-mail"] || "";
                const minutos = minutosParadoLigado(detalhe);
                return (<>
                  <dt style={{ color: "#64748b" }}>iButton do motorista</dt>
                  <dd style={{ margin: 0, fontWeight: 700 }}>
                    {[detalhe.codigoCurtoMotorista, contato?.codigoIbuttonCobli || contato?.["Número Ibutton"] || contato?.ibutton].filter(Boolean).join(" · ") || "—"}
                  </dd>
                  {telefone ? (<>
                    <dt style={{ color: "#64748b" }}>Telefone</dt>
                    <dd style={{ margin: 0 }}>
                      <a href={`tel:${String(telefone).replace(/\D/g, "")}`}>{telefone}</a>
                      {" · "}
                      <a href={`https://wa.me/55${String(telefone).replace(/\D/g, "")}`}
                        target="_blank" rel="noreferrer">WhatsApp</a>
                    </dd>
                  </>) : null}
                  {email ? (<>
                    <dt style={{ color: "#64748b" }}>E-mail</dt>
                    <dd style={{ margin: 0 }}><a href={`mailto:${email}`}>{email}</a></dd>
                  </>) : null}
                  {minutos !== null ? (<>
                    <dt style={{ color: "#64748b" }}>Parado ligado</dt>
                    <dd style={{ margin: 0, fontWeight: minutos > 15 ? 800 : 400,
                      color: minutos > 15 ? "#b45309" : "inherit" }}>
                      há {formatarDuracao(minutos)}{minutos > 15 ? " (acima de 15 min)" : ""}
                    </dd>
                  </>) : null}
                </>);
              })()}
              <dt style={{ color: "#64748b" }}>Ignição</dt>
              <dd style={{ margin: 0 }}>{detalhe.ignicaoLigada ? "Ligada" : "Desligada"}</dd>
              <dt style={{ color: "#64748b" }}>Posição de</dt>
              <dd style={{ margin: 0 }}>{detalhe.posicaoEm ? new Date(detalhe.posicaoEm).toLocaleString("pt-BR") : "—"}</dd>
              <dt style={{ color: "#64748b" }}>Precisão GPS</dt>
              <dd style={{ margin: 0 }}>{Number.isFinite(detalhe.precisaoMetros) ? `${Math.round(detalhe.precisaoMetros)} m` : "—"}</dd>
              <dt style={{ color: "#64748b" }}>Coordenadas</dt>
              <dd style={{ margin: 0 }}>{detalhe.latitude?.toFixed(5)}, {detalhe.longitude?.toFixed(5)}</dd>
              <dt style={{ color: "#64748b" }}>Cadastro Farol</dt>
              <dd style={{ margin: 0 }}>{detalheCadastro
                ? [detalheCadastro.Marca, detalheCadastro.Modelo, detalheCadastro["Ano Modelo"] || detalheCadastro.Ano].filter(Boolean).join(" ") || "Cadastrado"
                : "Não cadastrado"}</dd>
              {detalheCadastro?.Unidade || detalheCadastro?.Base ? (<>
                <dt style={{ color: "#64748b" }}>Unidade/Base</dt>
                <dd style={{ margin: 0 }}>{detalheCadastro.Unidade || detalheCadastro.Base}</dd>
              </>) : null}
              <dt style={{ color: "#64748b" }}>Dispositivo Cobli</dt>
              <dd style={{ margin: 0, fontWeight: 700 }}>
                {[detalhe.codigoDispositivoCobli, detalhe.cobliDeviceId || detalheCadastro?.cobliDeviceId].filter(Boolean).join(" · ") || "—"}
              </dd>
              {detalhe.porteCobli || detalhe.tipoVeiculo ? (<>
                <dt style={{ color: "#64748b" }}>Porte/Tipo</dt>
                <dd style={{ margin: 0 }}>{[detalhe.porteCobli, detalhe.tipoVeiculo].filter(Boolean).join(" · ")}</dd>
              </>) : null}
            </dl>
            {detalheCadastro ? (
              <div style={{ marginTop: 12, fontSize: 13.5 }}>
                <span style={{ color: "#64748b" }}>Classificação de velocidade: </span>
                {["Leve", "Pesado"].map((classe) => (
                  <button key={classe} type="button"
                    onClick={() => updateDoc(doc(db, "documentacao_veiculos", detalhe.id),
                      { ClassificacaoVelocidade: classe }).catch(() => {})}
                    style={{ marginRight: 6, borderRadius: 999, padding: "3px 12px", fontWeight: 700, cursor: "pointer",
                      border: "1.5px solid #101d42",
                      background: detalheCadastro.ClassificacaoVelocidade === classe ? "#101d42" : "#fff",
                      color: detalheCadastro.ClassificacaoVelocidade === classe ? "#fff" : "#101d42" }}>
                    {classe} ({classe === "Leve" ? "110" : "90"} km/h)
                  </button>
                ))}
              </div>
            ) : null}
            <div style={{ marginTop: 14, borderTop: "1.5px solid #e2e8f0", paddingTop: 12 }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: "#101d42", marginBottom: 8 }}>
                Histórico no período
                <div style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 6, flexWrap: "wrap" }}>
                  <input type="date" value={dataHistorico} onChange={(e) => setDataHistorico(e.target.value)}
                    aria-label="Data inicial"
                    style={{ padding: "4px 8px", borderRadius: 8, border: "1.5px solid #cbd5e1" }} />
                  <span style={{ color: "#64748b" }}>até</span>
                  <input type="date" value={dataHistoricoFim} onChange={(e) => setDataHistoricoFim(e.target.value)}
                    aria-label="Data final"
                    style={{ padding: "4px 8px", borderRadius: 8, border: "1.5px solid #cbd5e1" }} />
                  <button type="button" onClick={buscarHistoricoCobli} disabled={buscandoHistorico}
                    style={{ border: "none", background: "#101d42", color: "#fff", borderRadius: 999,
                      padding: "5px 14px", fontWeight: 700, cursor: "pointer", fontSize: 13 }}>
                    {buscandoHistorico ? "Buscando…" : "Buscar na Cobli"}
                  </button>
                  <button type="button" onClick={exportarExcel}
                    style={{ border: "1.5px solid #15803d", background: "#fff", color: "#15803d",
                      borderRadius: 999, padding: "5px 14px", fontWeight: 700, cursor: "pointer", fontSize: 13 }}>
                    Exportar Excel
                  </button>
                  <button type="button" onClick={exportarPdf}
                    style={{ border: "1.5px solid #b91c1c", background: "#fff", color: "#b91c1c",
                      borderRadius: 999, padding: "5px 14px", fontWeight: 700, cursor: "pointer", fontSize: 13 }}>
                    Exportar PDF
                  </button>
                </div>
                {erroHistorico ? <p style={{ color: "#b42318", fontSize: 12.5, margin: "6px 0 0" }}>
                  Não veio da Cobli: {erroHistorico}</p> : null}
                {historicoCobli ? (
                  <div style={{ fontWeight: 400, marginTop: 8 }}>
                    <p style={{ fontSize: 13, color: "#475569", margin: "0 0 6px" }}>
                      Trajetos/paradas: <strong>{historicoCobli.trajetos.length}</strong>
                      {" · "}Eventos de velocidade: <strong>{historicoCobli.eventosVelocidade.length}</strong>
                      {" · "}Motoristas no período: <strong>{
                        [...new Set(historicoCobli.trajetos.map((x) => x.motorista).filter(Boolean))].join(", ")
                        || "nenhum identificado"}</strong>
                    </p>
                    <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, maxHeight: 220, overflowY: "auto" }}>
                      {historicoCobli.trajetos.map((x, i) => (
                        <li key={i}>
                          {x.inicio ? new Date(x.inicio).toLocaleString("pt-BR") : ""}
                          {x.motorista ? ` · ${x.motorista}` : " · sem identificação"}
                          {x.saida?.cidade || x.saida?.endereco ? ` · ${x.saida.cidade || x.saida.endereco}` : ""}
                          {x.chegada?.cidade || x.chegada?.endereco ? ` → ${x.chegada.cidade || x.chegada.endereco}` : ""}
                          {Number.isFinite(x.distanciaKm) ? ` · ${x.distanciaKm.toFixed(1)} km` : ""}
                          {Number.isFinite(x.paradaMin) && x.paradaMin > 0 ? ` · parada ${Math.round(x.paradaMin)} min` : ""}
                          {x.cercaParada ? ` · ${x.cercaParada}` : ""}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
              {(() => {
                const pontos = historicoVeiculo.filter((h) => {
                  const quando = h.posicaoEm ? new Date(h.posicaoEm)
                    : h.registradoEm?.toDate ? h.registradoEm.toDate() : null;
                  const dia = quando?.toISOString().slice(0, 10);
                  return quando && dia >= dataHistorico && dia <= dataHistoricoFim;
                });
                const eventos = eventosVelocidade.filter((e) =>
                  e.placaId === detalhe.id && e.eventoEm
                  && new Date(e.eventoEm).toISOString().slice(0, 10) >= dataHistorico
                  && new Date(e.eventoEm).toISOString().slice(0, 10) <= dataHistoricoFim);
                return (<>
                  <p style={{ fontSize: 13, color: "#475569", margin: "0 0 6px" }}>
                    Posições/velocidade: <strong>{pontos.length}</strong> registros
                    {pontos.length ? ` · máx ${Math.round(Math.max(...pontos.map((h) => h.velocidadeKmh || 0)))} km/h` : ""}
                  </p>
                  {pontos.length ? (
                    <ul style={{ margin: "0 0 10px", paddingLeft: 18, fontSize: 12.5, maxHeight: 150, overflowY: "auto" }}>
                      {pontos.slice(0, 30).map((h) => (
                        <li key={h.id}>
                          {h.posicaoEm ? new Date(h.posicaoEm).toLocaleTimeString("pt-BR") : ""}
                          {Number.isFinite(h.velocidadeKmh) ? ` · ${Math.round(h.velocidadeKmh)} km/h` : ""}
                          {h.motorista ? ` · ${h.motorista}` : " · sem identificação"}
                        </li>
                      ))}
                    </ul>
                  ) : <p style={{ fontSize: 12.5, color: "#64748b", margin: "0 0 10px" }}>
                    Sem registros locais no período (histórico grava com o veículo em movimento, assim que a API Cobli responder).</p>}
                  <p style={{ fontSize: 13, color: "#475569", margin: "0 0 6px" }}>
                    Eventos de velocidade: <strong>{eventos.length}</strong>
                  </p>
                  {eventos.length ? (
                    <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5 }}>
                      {eventos.map((e) => (
                        <li key={e.id}>
                          {new Date(e.eventoEm).toLocaleTimeString("pt-BR")} · {Math.round(e.velocidadeKmh || 0)} km/h
                          {e.limiteKmh ? ` (limite ${e.limiteKmh})` : ""}
                          {e.duracaoSegundos ? ` · ${e.duracaoSegundos}s` : ""}
                          {e.motorista ? ` · ${e.motorista}` : " · sem identificação"}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </>);
              })()}
            </div>
          </aside>
        ) : null}
      </div>
      <section style={{ border: "1.5px solid #fde68a", background: "#fffbeb",
        borderRadius: 14, padding: 14, marginTop: 14 }}>
        <h3 style={{ margin: "0 0 6px", color: "#92400e", fontSize: 15 }}>
          Parados com ignição ligada ({veiculos.filter((v) => statusVeiculo(v) === "paradoLigado").length})
          {alertasOciosos.length ? ` · ${alertasOciosos.length} acima de 15 min` : ""}
        </h3>
        {veiculos.some((v) => statusVeiculo(v) === "paradoLigado") ? (
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, maxHeight: 180, overflowY: "auto" }}>
            {veiculos.filter((v) => statusVeiculo(v) === "paradoLigado")
              .map((v) => ({ v, minutos: minutosParadoLigado(v) }))
              .sort((a, b) => (b.minutos ?? -1) - (a.minutos ?? -1))
              .slice(0, 30)
              .map(({ v, minutos }) => (
                <li key={v.id}>
                  <button type="button" onClick={() => setVeiculoSel(v.id)}
                    style={{ border: "none", background: "none", padding: 0, fontWeight: 800,
                      color: minutos > 15 ? "#b45309" : "#92400e", cursor: "pointer", fontSize: 13.5 }}>
                    {v.placa || v.id}
                  </button>
                  {" "}parado ligado {minutos !== null ? <>há <strong>{formatarDuracao(minutos)}</strong>{minutos > 15 ? " " : ""}</> : "(mensurando…)"}
                  {nomeMotorista(v) ? ` · ${nomeMotorista(v)}` : " · sem identificação"}
                  {minutos > 240 && !nomeMotorista(v) ? <strong style={{ color: "#b91c1c" }}> · SUSPEITO — verificar dispositivo/veículo esquecido ligado</strong> : null}
                </li>
              ))}
          </ul>
        ) : <p style={{ fontSize: 13.5, margin: 0 }}>Nenhum veículo parado com ignição ligada agora.</p>}
      </section>
      {false && alertasOciosos.length ? (
        <section role="alert" style={{ border: "2px solid #d97706", background: "#fffbeb",
          borderRadius: 14, padding: 14, marginTop: 14 }}>
          <h3 style={{ margin: "0 0 6px", color: "#92400e", fontSize: 15 }}>
            Parado com ignição ligada há mais de 15 minutos ({alertasOciosos.length})
          </h3>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5 }}>
            {alertasOciosos.slice(0, 20).map(({ v, minutos }) => {
              const contato = contatoCondutor(v);
              const telefone = contato?.Telefone || contato?.Celular || "";
              return (
                <li key={v.id}>
                  <button type="button" onClick={() => setVeiculoSel(v.id)}
                    style={{ border: "none", background: "none", padding: 0, fontWeight: 800,
                      color: "#92400e", cursor: "pointer", fontSize: 13.5 }}>
                    {v.placa || v.id}
                  </button>
                  {" "}parado ligado há <strong>{formatarDuracao(minutos)}</strong>
                  {nomeMotorista(v) ? ` · ${nomeMotorista(v)}` : " · sem identificação"}
                  {telefone ? <> · <a href={`tel:${String(telefone).replace(/\D/g, "")}`}>{telefone}</a></> : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 14 }}>
        <section style={{ flex: "1 1 340px", border: "1.5px solid #e2e8f0", background: "#f8fafc", borderRadius: 16, padding: 16, boxShadow: "0 4px 16px rgba(16,29,66,.07)" }}>
          <h3 style={{ margin: "0 0 4px", color: "#101d42", fontSize: 15 }}>
            Sem posicionar há mais de 48 horas ({semPosicionar48h.length})
          </h3>
          <p style={{ color: "#64748b", fontSize: 12.5, margin: "0 0 8px" }}>
            Ação: verificar veículo e dispositivo e agendar manutenção ou troca. O mapa mostra só veículos com dispositivo Cobli; implementos sem rastreador ficam só no cadastro.
          </p>
          {semPosicionar48h.length ? (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, maxHeight: 180, overflowY: "auto" }}>
              {semPosicionar48h.slice(0, 30).map(({ v, posicaoEm }) => (
                <li key={v.id}>
                  <strong>{v.placa || v.id}</strong> {[v.marca, v.modelo].filter(Boolean).join(" ")}
                  {" · "}{Number.isFinite(posicaoEm)
                    ? `última posição ${new Date(posicaoEm).toLocaleString("pt-BR")}`
                    : "nunca posicionou"}
                  {" "}
                  <button type="button" className="outline-btn" style={{ padding: "2px 10px", fontSize: 12 }}
                    onClick={async () => {
                      const tipo = window.prompt("Ação: manutenção ou troca do dispositivo?", "manutenção");
                      if (!tipo) return;
                      await addDoc(collection(db, "fleet_operacoes"), {
                        tipo: "manutencao_dispositivo", modulo: "mapa_geral",
                        titulo: `Dispositivo Cobli ${v.placa || v.id}`,
                        status: "Agendada",
                        dados: { placa: v.placa || v.id, dispositivo: v.codigoDispositivoCobli || v.cobliDeviceId || "",
                          acao: tipo, ultimaPosicao: Number.isFinite(posicaoEm) ? new Date(posicaoEm).toISOString() : "" },
                        criadoEm: new Date().toISOString(),
                      });
                      window.alert(`Ação "${tipo}" agendada para ${v.placa || v.id}.`);
                    }}>Agendar manutenção/troca</button>
                </li>
              ))}
            </ul>
          ) : <p style={{ fontSize: 13.5, margin: 0 }}>Todos posicionando nas últimas 48h. </p>}
        </section>
        <section style={{ flex: "1 1 340px", border: "1.5px solid #fde68a", background: "#fffbeb", borderRadius: 16, padding: 16, boxShadow: "0 4px 16px rgba(16,29,66,.07)" }}>
          <details><summary style={{ cursor: "pointer", color: "#92400e", fontSize: 15, fontWeight: 800 }}>Ociosidade acumulada — ver histórico</summary>
          <p style={{ color: "#92400e", fontSize: 12.5, margin: "0 0 8px" }}>
            Top 10 por eventos acima de 15 min, amarrados no veículo e no condutor.
            No painel ao vivo só aparece quem passa de 15 min, para ligar e verificar;
            voltou a se movimentar, sai do painel e o episódio fica aqui.
          </p>
          <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
            {[[1, "Hoje"], [7, "Semanal"], [15, "Quinzenal"], [30, "Mensal"]].map(([dias, rotulo]) => (
              <button key={dias} type="button"
                className={periodoOciosidade === dias ? "primary-btn" : "outline-btn"}
                onClick={() => setPeriodoOciosidade(dias)}>{rotulo}</button>
            ))}
          </div>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 13.5 }}>
            <div>
              <strong>Por veículo</strong>
              <ol style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                {ociosidade.veiculos.map(([placa, v]) => <li key={placa}>{placa} · {v.eventos} evento(s) · {formatarDuracao(v.minutos)}</li>)}
              </ol>
            </div>
            <div>
              <strong>Por condutor</strong>
              <ol style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                {ociosidade.condutores.map(([nome, v]) => <li key={nome}>{nome} · {v.eventos} evento(s) · {formatarDuracao(v.minutos)}</li>)}
              </ol>
            </div>
          </div>
          {!ociosidade.veiculos.length ? <p style={{ fontSize: 13.5, margin: 0 }}>Sem ociosidade registrada ainda.</p> : null}
          </details>
        </section>
      </div>

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 14 }}>
        <section style={{ flex: "1 1 340px", border: "1.5px solid #fecaca", background: "#fef2f2", borderRadius: 16, padding: 16, boxShadow: "0 4px 16px rgba(16,29,66,.07)" }}>
          <h3 style={{ margin: "0 0 4px", color: "#991b1b", fontSize: 15 }}>
            Rodando sem identificação de motorista ({semIdentificacao.length})
          </h3>
          <p style={{ color: "#7f1d1d", fontSize: 12.5, margin: "0 0 8px" }}>
            Veículo em movimento tem que ter motorista identificado. Sem nome = irregular, resolver.
          </p>
          {semIdentificacao.length ? (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5 }}>
              {semIdentificacao.slice(0, 20).map((v) => (
                <li key={v.id}>
                  <button type="button" onClick={() => setVeiculoSel(v.id)}
                    style={{ border: "none", background: "none", padding: 0, fontWeight: 800, color: "#991b1b", cursor: "pointer", fontSize: 13.5 }}>
                    {v.placa || v.id}
                  </button>
                  {" "}{[v.marca, v.modelo].filter(Boolean).join(" ")}
                  {Number.isFinite(v.velocidadeKmh) ? ` · ${Math.round(v.velocidadeKmh)} km/h` : ""}
                </li>
              ))}
            </ul>
          ) : <p style={{ fontSize: 13.5, margin: 0 }}>Nenhum veículo em movimento sem identificação agora. </p>}
        </section>
        {["Leve", "Pesado"].map((classe) => (
          <section key={classe} style={{ flex: "1 1 300px", border: "1.5px solid #e2e8f0", background: "#f8fafc", borderRadius: 16, padding: 16, boxShadow: "0 4px 16px rgba(16,29,66,.07)" }}>
            <h3 style={{ margin: "0 0 4px", color: "#101d42", fontSize: 15 }}>
              Top 10 infratores — {classe === "Leve" ? "leves (110 km/h)" : "pesados (90 km/h)"}
            </h3>
            <p style={{ color: "#64748b", fontSize: 12.5, margin: "0 0 8px" }}>
              Eventos Cobli de hoje com 30s+ acima do limite.
            </p>
            {topInfratores[classe].length ? (
              <ol style={{ margin: 0, paddingLeft: 20, fontSize: 13.5 }}>
                {topInfratores[classe].map((i) => (
                  <li key={i.placaId || i.placa}>
                    <strong>{i.placa}</strong> · {i.eventos} evento{i.eventos > 1 ? "s" : ""}
                    {i.maiorVelocidade ? ` · máx ${Math.round(i.maiorVelocidade)} km/h` : ""}
                    {i.motorista ? ` · ${i.motorista}` : " · sem motorista"}
                  </li>
                ))}
              </ol>
            ) : <p style={{ fontSize: 13.5, margin: 0 }}>Sem eventos hoje.</p>}
          </section>
        ))}
      </div>
      <section style={{ marginTop: 14, border: "1.5px solid #e2e8f0", background: "#f8fafc", borderRadius: 16, padding: 16 }}>
        <details>
          <summary style={{ cursor: "pointer", fontWeight: 800, color: "#101d42" }}>
            Consolidado Cobli — top 10 condutores ({consolidadoSemanal.inicio} a {consolidadoSemanal.fim})
          </summary>
          <p style={{ color: "#64748b", fontSize: 12.5 }}>Extraído direto da Cobli no período filtrado (até 92 dias). Copie a mensagem de cada condutor e envie.</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", margin: "10px 0" }}>
            <label style={{ fontSize: 13 }}>De <input type="date" value={periodoConsolidado.inicio}
              onChange={(e) => setPeriodoConsolidado((p) => ({ ...p, inicio: e.target.value }))} /></label>
            <label style={{ fontSize: 13 }}>Até <input type="date" value={periodoConsolidado.fim}
              onChange={(e) => setPeriodoConsolidado((p) => ({ ...p, fim: e.target.value }))} /></label>
            <button type="button" className="outline-btn" disabled={buscandoConsolidado}
              onClick={() => buscarConsolidadoCobli()}>{buscandoConsolidado ? "Buscando na Cobli..." : "Buscar na Cobli"}</button>
            {[["hoje","Hoje"],["semana","Esta semana"],["mes","Este mês"],["mesPassado","Mês passado"]].map(([t,r]) => (
              <button key={t} type="button" className="outline-btn" disabled={buscandoConsolidado}
                onClick={() => atalhoPeriodo(t)}>{r}</button>))}
          </div>
          {erroConsolidado ? <p style={{ color: "#b91c1c", fontSize: 13 }}>{erroConsolidado}</p> : null}
          {feedbackAviso ? <p style={{ color: "#101d42", fontSize: 13, fontWeight: 700 }}>{feedbackAviso}</p> : null}
          {!consolidadoCobli && !buscandoConsolidado ? <p style={{ fontSize: 13.5 }}>Escolha o período e clique em Buscar na Cobli.</p> : null}
          {["Leve", "Pesado"].map((classe) => (
            <div key={classe}>
              <h4 style={{ margin: "14px 0 4px", color: "#101d42" }}>
                Top 10 motoristas — {classe === "Leve" ? "leves (110 km/h)" : "pesados (90 km/h)"}
              </h4>
              {consolidadoSemanal[classe].length ? consolidadoSemanal[classe].map((i) => (
            <div key={i.nome} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "8px 0", borderTop: "1px solid #e2e8f0", fontSize: 13.5 }}>
              <span><strong>{i.nome}</strong> · {i.eventos} evento(s) · máx {Math.round(i.maiorVelocidade)} km/h · {i.placas.join(", ")}</span>
              <span style={{ display: "flex", gap: 6 }}>
              {telefoneCondutor(i.nome) ? (
                <a className="outline-btn" style={{ textDecoration: "none" }} target="_blank" rel="noreferrer"
                  href={`https://wa.me/${telefoneCondutor(i.nome)}`}>WhatsApp</a>
              ) : null}
              <button type="button" className="outline-btn" onClick={() => setEventosModal(i)}>Ver eventos</button>
              {(() => { const chave = `${classe}|${i.nome}|${consolidadoCobli?.inicio || periodoConsolidado.inicio}|${consolidadoCobli?.fim || periodoConsolidado.fim}`; const st = avisoRegistrado[chave]; return (
              <span style={{ display: "inline-flex", flexDirection: "column", gap: 4 }}>
              <button type="button" className="outline-btn" disabled={registrandoAviso === chave || st?.feito}
                onClick={() => registrarAviso(i, classe)}>{registrandoAviso === chave ? "Registrando..." : st?.feito ? "Aviso registrado" : "Registrar aviso"}</button>
              {st ? <span style={{ fontSize: 12, fontWeight: 700, color: st.erro ? "#b91c1c" : "#166534", maxWidth: 260 }}>{st.texto}</span> : null}
              </span>); })()}
              <button type="button" className="outline-btn" onClick={() => {
                const linhas = [["Motorista","Placa","Data","Hora","Velocidade km/h","Limite km/h","Duração s","Latitude","Longitude","Localização"]];
                for (const e of i.listaEventos) {
                  const d = e.eventoEm ? new Date(e.eventoEm) : null;
                  linhas.push([i.nome, e.placa || "", d ? d.toLocaleDateString("pt-BR") : "", d ? d.toLocaleTimeString("pt-BR") : "",
                    e.velocidadeKmh ?? "", e.limiteKmh ?? "", e.duracaoSegundos ?? "", e.latitude ?? "", e.longitude ?? "",
                    e.latitude && e.longitude ? `https://www.google.com/maps?q=${e.latitude},${e.longitude}` : ""]);
                }
                const csv = linhas.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\n");
                const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
                const a = document.createElement("a");
                a.href = url; a.download = `eventos-velocidade-${i.nome.replace(/\s+/g, "-")}.csv`; a.click();
                URL.revokeObjectURL(url);
              }}>Baixar planilha</button>
              <button type="button" className="outline-btn" onClick={() => {
                const limite = i.limite <= 90 ? 90 : 110;
                const tipo = limite === 90 ? "pesados" : "leves";
                navigator.clipboard?.writeText(
`Prezado ${i.nome},

Informamos que, no período de ${consolidadoSemanal.inicio} até ${consolidadoSemanal.fim}, o sistema de telemetria registrou ${i.eventos} eventos de excesso de velocidade no veículo (${i.placas.join(", ")}) sob sua responsabilidade, com máxima atingida de ${Math.round(i.maiorVelocidade)} km/h.

Reforçamos que a velocidade máxima permitida para veículos ${tipo} na frota é de ${limite} km/h. O cumprimento dessas diretrizes é fundamental para a prevenção de acidentes e para a segurança de todos os usuários da via.

Contamos com sua atenção e comprometimento.`);
              }}>Copiar mensagem</button>
              </span>
            </div>
              )) : <p style={{ fontSize: 13.5 }}>Sem eventos de {classe === "Leve" ? "leves" : "pesados"} no consolidado.</p>}
            </div>
          ))}
        </details>
      </section>

      {eventosModal ? (
        <div style={{ position: "fixed", inset: 0, background: "rgba(11,21,51,.65)", zIndex: 2000,
          display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
          onClick={() => setEventosModal(null)}>
          <div style={{ background: "#fff", borderRadius: 18, padding: 22, maxWidth: 860, width: "100%",
            maxHeight: "86vh", overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0, color: "#101d42" }}>Eventos — {eventosModal.nome}</h3>
              <button type="button" className="outline-btn" onClick={() => setEventosModal(null)}>Fechar</button>
            </div>
            <p style={{ color: "#64748b", fontSize: 13 }}>
              {eventosModal.eventos} evento(s) · máx {Math.round(eventosModal.maiorVelocidade)} km/h · {consolidadoSemanal.inicio} a {consolidadoSemanal.fim}
            </p>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
              <thead><tr>{["Data", "Hora", "Veículo", "Velocidade", "Limite", "Duração", "Localização"].map((h) => (
                <th key={h} style={{ textAlign: "left", padding: "8px 6px", borderBottom: "2px solid #e2e8f0" }}>{h}</th>))}</tr></thead>
              <tbody>
                {[...eventosModal.listaEventos]
                  .sort((a, b) => new Date(a.eventoEm) - new Date(b.eventoEm))
                  .map((e, idx) => {
                    const d = e.eventoEm ? new Date(e.eventoEm) : null;
                    return (
                      <tr key={idx}>
                        <td style={{ padding: "7px 6px", borderBottom: "1px solid #e2e8f0" }}>{d ? d.toLocaleDateString("pt-BR") : "—"}</td>
                        <td style={{ padding: "7px 6px", borderBottom: "1px solid #e2e8f0" }}>{d ? d.toLocaleTimeString("pt-BR") : "—"}</td>
                        <td style={{ padding: "7px 6px", borderBottom: "1px solid #e2e8f0", fontWeight: 800 }}>{e.placa || "—"}</td>
                        <td style={{ padding: "7px 6px", borderBottom: "1px solid #e2e8f0" }}>{Math.round(e.velocidadeKmh || 0)} km/h</td>
                        <td style={{ padding: "7px 6px", borderBottom: "1px solid #e2e8f0" }}>{e.limiteKmh || "—"} km/h</td>
                        <td style={{ padding: "7px 6px", borderBottom: "1px solid #e2e8f0" }}>{e.duracaoSegundos ? `${Math.round(e.duracaoSegundos)}s` : "—"}</td>
                        <td style={{ padding: "7px 6px", borderBottom: "1px solid #e2e8f0" }}>
                          {e.latitude && e.longitude
                            ? <button type="button" onClick={() => setMapaEvento(e)}
                                style={{ background: "none", border: "none", color: "#1d7fd1", fontWeight: 800, cursor: "pointer", padding: 0, textDecoration: "underline" }}>Ver no mapa</button>
                            : "—"}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {mapaEvento ? (
        <div style={{ position: "fixed", inset: 0, background: "rgba(11,21,51,.75)", zIndex: 2100,
          display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
          onClick={() => setMapaEvento(null)}>
          <div style={{ background: "#fff", borderRadius: 18, padding: 18, maxWidth: 900, width: "100%" }}
            onClick={(ev) => ev.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <h3 style={{ margin: 0, color: "#101d42" }}>
                {mapaEvento.placa} · {Math.round(mapaEvento.velocidadeKmh || 0)} km/h · {mapaEvento.eventoEm ? new Date(mapaEvento.eventoEm).toLocaleString("pt-BR") : ""}
              </h3>
              <button type="button" className="outline-btn" onClick={() => setMapaEvento(null)}>Fechar</button>
            </div>
            <iframe title="Local do evento" style={{ width: "100%", height: 460, border: 0, borderRadius: 14 }}
              loading="lazy"
              src={`https://www.google.com/maps?q=${mapaEvento.latitude},${mapaEvento.longitude}&z=16&t=k&output=embed`} />
          </div>
        </div>
      ) : null}
      <p style={{ color: "#64748b", fontSize: 12.5, marginTop: 10 }}>
        Base Google Satélite híbrido (ruas, cidades e rodovias). Linhas amarelas: SP-225 e SP-310;
        roxas: demais trechos da concessão. Traçado oficial da ARTESP (dados abertos, KMZ Eixo) — não substitui o
        cadastro oficial de quilômetros da concessão.
      </p>
    </section>
  );
}
