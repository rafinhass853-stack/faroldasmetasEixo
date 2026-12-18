import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { collection, doc, onSnapshot } from "firebase/firestore";
import { db } from "../services/firebase";
import { googleHybrid } from "../services/googleHybrid";
import malha from "../data/malhaEixo.json";

// Mapa geral da operação Eixo SP: Google Satélite híbrido (satélite com
// nomes de ruas, cidades e rodovias) com as linhas dos trechos das 12
// rodovias da concessão Piracicaba–Panorama (1.273 km), as cercas das
// bases operacionais e a presença dos condutores — cada camada ligável.
// Traçado oficial ARTESP (KMZ da malha Eixo, simplificado), cores como no mapa
// institucional: SP-225/SP-310 em amarelo, demais trechos em roxo.

const escapeHtml = (v) =>
  String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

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
  const [mostrar, setMostrar] = useState({ trechos: true, cercas: true, presenca: true, veiculos: true });
  const [rodoviaSel, setRodoviaSel] = useState("");

  useEffect(() => {
    if (!canEdit) return undefined;
    const un1 = onSnapshot(collection(db, "bases_operacionais"),
      (s) => setBases(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => {});
    const un2 = onSnapshot(collection(db, "presenca_condutores"),
      (s) => setPresenca(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => {});
    const un3 = onSnapshot(collection(db, "posicoes_cobli"),
      (s) => setVeiculos(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => {});
    // Amarra Cobli x nosso cadastro pela placa: documentacao_veiculos tem
    // o ID = placa sem símbolos, o mesmo ID de posicoes_cobli.
    const un4 = onSnapshot(collection(db, "documentacao_veiculos"),
      (s) => setCadastroVeiculos(Object.fromEntries(s.docs.map((d) => [d.id, d.data()]))),
      () => {});
    const un5 = onSnapshot(doc(db, "integracoes", "cobli"),
      (s) => setCobliStatus(s.exists() ? s.data() : null),
      () => {});
    return () => { un1(); un2(); un3(); un4(); un5(); };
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

  // Veículos da telemetria Cobli (posicoes_cobli, sincronizado a cada
  // 2 minutos pela Cloud Function). Ícone de carro com a placa; verde com
  // ignição ligada, cinza desligado; selo de desatualizado se a posição
  // tiver mais de 15 minutos.
  useEffect(() => {
    if (!ready || !layersRef.current.veiculos) return;
    const layer = layersRef.current.veiculos;
    layer.clearLayers();
    if (!mostrar.veiculos) return;
    const agora = Date.now();
    for (const v of veiculos) {
      if (!Number.isFinite(v.latitude) || !Number.isFinite(v.longitude)) continue;
      const posicaoEm = v.posicaoEm ? new Date(v.posicaoEm).getTime() : NaN;
      const desatualizado = !Number.isFinite(posicaoEm) || agora - posicaoEm > 15 * 60 * 1000;
      const cor = desatualizado ? "#94a3b8" : v.ignicaoLigada ? "#16a34a" : "#475569";
      const icone = L.divIcon({
        className: "",
        html: `<div style="display:flex;flex-direction:column;align-items:center;gap:1px">
          <div style="width:26px;height:26px;border-radius:50%;background:${cor};border:2.5px solid #fff;box-shadow:0 1px 6px rgba(16,29,66,.55);display:flex;align-items:center;justify-content:center;color:#fff;font-size:14px">🚗</div>
          <div style="background:rgba(16,29,66,.92);color:#fff;border-radius:999px;padding:1px 7px;font:700 10.5px system-ui,sans-serif;white-space:nowrap">${escapeHtml(v.placa || v.id)}</div>
        </div>`,
        iconSize: [52, 44],
        iconAnchor: [26, 22],
      });
      const quando = Number.isFinite(posicaoEm)
        ? new Date(posicaoEm).toLocaleString("pt-BR")
        : "não informado";
      const cadastro = cadastroVeiculos[v.id];
      const infoCadastro = cadastro
        ? `Cadastro Farol: ${escapeHtml([cadastro.Marca, cadastro.Modelo, cadastro["Ano Modelo"] || cadastro.Ano].filter(Boolean).join(" ") || "veículo cadastrado")}` +
          `${cadastro.Unidade || cadastro.Base ? ` · ${escapeHtml(cadastro.Unidade || cadastro.Base)}` : ""}<br/>`
        : `⚠️ Placa não encontrada no cadastro de veículos do Farol<br/>`;
      L.marker([v.latitude, v.longitude], { icon: icone, zIndexOffset: 500 })
        .bindPopup(
          `<strong>${escapeHtml(v.placa || v.id)}</strong> ${escapeHtml([v.marca, v.modelo].filter(Boolean).join(" "))}<br/>` +
          `${v.ignicaoLigada ? "Ignição ligada" : "Ignição desligada"}` +
          `${Number.isFinite(v.velocidadeKmh) ? ` · ${Math.round(v.velocidadeKmh)} km/h` : ""}<br/>` +
          `${v.ultimoMotorista ? `Último motorista: ${escapeHtml(v.ultimoMotorista)}<br/>` : ""}` +
          `Posição de ${quando}${desatualizado ? " (desatualizada)" : ""}<br/>` + infoCadastro + `Fonte: Cobli`,
        )
        .addTo(layer);
    }
  }, [ready, mostrar.veiculos, veiculos, cadastroVeiculos]);

  const cercasValidas = useMemo(
    () => bases.filter((b) => fencePoints(b).length >= 3).length,
    [bases],
  );

  if (!canEdit) {
    return (
      <section className="panel" style={{ padding: 20 }}>
        <h2>Mapa geral da malha Eixo</h2>
        <p>Entre com uma conta ADM para ver o mapa.</p>
      </section>
    );
  }

  const toggle = (chave, rotulo) => (
    <label style={{ display: "inline-flex", gap: 6, alignItems: "center", fontWeight: 600 }}>
      <input
        type="checkbox"
        checked={mostrar[chave]}
        onChange={(e) => setMostrar((m) => ({ ...m, [chave]: e.target.checked }))}
      />
      {rotulo}
    </label>
  );

  return (
    <section className="panel" style={{ padding: 16 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "center", marginBottom: 12 }}>
        {toggle("trechos", "Trechos da Eixo")}
        {toggle("cercas", `Cercas das bases (${cercasValidas})`)}
        {toggle("presenca", `Condutores (${presenca.length})`)}
        {toggle("veiculos", `Veículos Cobli (${veiculos.length})`)}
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
        <span style={{ color: "#64748b", fontSize: 13 }}>
          Malha Piracicaba–Panorama · 1.273 km · 12 rodovias
        </span>
      </div>
      {error ? <p role="alert" style={{ color: "#b42318" }}>{error}</p> : null}
      <p style={{ color: "#475569", fontSize: 13, margin: "0 0 10px" }}>
        {cobliStatus?.ultimoErro
          ? <>⚠️ Última tentativa da Cobli falhou: {cobliStatus.ultimoErro}. </>
          : null}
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
      <div ref={hostRef} style={{ height: "72vh", minHeight: 480, borderRadius: 14, overflow: "hidden" }} />
      <p style={{ color: "#64748b", fontSize: 12.5, marginTop: 10 }}>
        Base Google Satélite híbrido (ruas, cidades e rodovias). Linhas amarelas: SP-225 e SP-310;
        roxas: demais trechos da concessão. Traçado oficial da ARTESP (dados abertos, KMZ Eixo) — não substitui o
        cadastro oficial de quilômetros da concessão.
      </p>
    </section>
  );
}
