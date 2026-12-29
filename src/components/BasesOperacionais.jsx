import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import { mapaGratuito } from "../services/mapaGratuito";
import "leaflet/dist/leaflet.css";
import { collection, onSnapshot, doc, setDoc, deleteDoc } from "firebase/firestore";
import { db } from "../services/firebase";
import "./BasesOperacionais.css";
import malha from "../data/malhaEixo.json";
import sausRef from "../data/sausEixo.json"; // só calibração km/cidade, não cadastra SAU

// Tela /farol/bases-operacionais: cadastro de POSTOS DE COMBUSTÍVEL da malha
// rodoviária Eixo, com cerca no mapa e preços do dia (gasolina, etanol,
// diesel S10 e Arla). Grava em bases_operacionais (cerca) e espelha em
// postos_combustivel, que é o que o app do condutor e o Mapa geral leem.
// Locais antigos de outro tipo (base, oficina etc.) ficam preservados na
// coleção e nas camadas do mapa — esta tela lista só os postos.

// Lista Ticket Log: cada item com preço e data próprios (precosTicket).
// Campos antigos espelhados p/ app/Mapa geral: gasolina comum, etanol,
// diesel S-10 comum e Arla 32.
const PRECOS_TICKET = [
  ["gasolinaComum", "Gasolina Comum", "precoGasolina"],
  ["gasolinaAditivada", "Gasolina Aditivada", null],
  ["gasolinaPremium", "Gasolina Premium", null],
  ["etanol", "Etanol", "precoEtanol"],
  ["diesel", "Diesel", null],
  ["dieselAditivado", "Diesel Aditivado", null],
  ["dieselS10Comum", "Diesel S-10 Comum", "precoDieselS10"],
  ["dieselS10Aditivado", "Diesel S-10 Aditivado", null],
  ["arla32", "Arla 32", "precoArla"],
  ["arla32Galao", "Arla 32 Galão", null],
];
const ticketVazio = () => Object.fromEntries(PRECOS_TICKET.map(([k]) => [k, { valor: "", data: "" }]));
const blank = () => ({
  nome: "", cidade: "", endereco: "", telefone: "", cnpj: "",
  rodovia: "", km: "", sentido: "", vertices: [],
  precosTicket: ticketVazio(),
});
const norm = (v) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const points = (b) => (b?.vertices || []).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng)).map((p) => [p.lat, p.lng]);
const parsePreco = (v) => {
  const n = Number(String(v ?? "").replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) / 1000 : null;
};
const fmtPreco = (v) => (Number(v) > 0 ? `R$ ${Number(v).toFixed(2).replace(".", ",")}` : "—");
const fmtData = (v) => {
  if (!v) return "—";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString("pt-BR");
};


// Automação pela cerca: centro -> trecho mais próximo da malha (rodovia),
// km estimado calibrando a distância ao longo do traçado com os SAUs de
// referência da mesma rodovia, cidade do SAU mais próximo da mesma rodovia.
const R_TERRA = 6371000;
const distM = (a, b) => {
  const dLat = (b[0] - a[0]) * Math.PI / 180, dLng = (b[1] - a[1]) * Math.PI / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * Math.PI / 180) * Math.cos(b[0] * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R_TERRA * Math.asin(Math.sqrt(h));
};
// Projeta ponto no traçado: retorna {distanciaM, arcoM} (arco desde o início do trecho)
function projetar(ponto, trecho) {
  let arco = 0, melhor = null;
  for (let i = 0; i < trecho.length - 1; i++) {
    const a = trecho[i], b = trecho[i + 1], seg = distM(a, b);
    const kx = Math.cos(ponto[0] * Math.PI / 180);
    const ax = (a[1] - ponto[1]) * kx, ay = a[0] - ponto[0];
    const bx = (b[1] - ponto[1]) * kx, by = b[0] - ponto[0];
    const dx = bx - ax, dy = by - ay;
    const t = dx * dx + dy * dy ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy))) : 0;
    const proj = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const d = distM(ponto, proj);
    if (!melhor || d < melhor.distanciaM) melhor = { distanciaM: d, arcoM: arco + seg * t };
    arco += seg;
  }
  return melhor;
}
function localizarNaMalha(centro) {
  let melhor = null;
  for (const rodovia of malha.rodovias) {
    for (const trecho of rodovia.trechos) {
      const pr = projetar(centro, trecho);
      if (pr && (!melhor || pr.distanciaM < melhor.distanciaM))
        melhor = { ...pr, rodovia: rodovia.ref, trecho };
    }
  }
  if (!melhor) return null;
  // Km: calibra arco->km com SAUs da mesma rodovia projetados no mesmo trecho;
  // sem SAU no trecho, usa o SAU mais próximo da rodovia como referência de distância.
  let km = null;
  const refs = sausRef.filter((x) => x.rodovia === melhor.rodovia && Number.isFinite(Number(String(x.km).replace(",", "."))));
  const noTrecho = refs.map((x) => ({ km: Number(String(x.km).replace(",", ".")), pr: projetar([x.latitude, x.longitude], melhor.trecho) }))
    .filter((x) => x.pr && x.pr.distanciaM < 3000);
  if (noTrecho.length >= 2) {
    const [a, b] = [noTrecho[0], noTrecho[noTrecho.length - 1]];
    if (Math.abs(b.pr.arcoM - a.pr.arcoM) > 1000)
      km = a.km + (melhor.arcoM - a.pr.arcoM) * (b.km - a.km) / (b.pr.arcoM - a.pr.arcoM);
  } else if (noTrecho.length === 1) {
    // direção desconhecida com 1 referência: estima pelo SAU mais próximo em linha reta
    const x = noTrecho[0];
    km = x.km + Math.sign(melhor.arcoM - x.pr.arcoM || 1) * Math.abs(melhor.arcoM - x.pr.arcoM) / 1000;
  }
  const sauPerto = refs.map((x) => ({ ...x, d: distM(centro, [x.latitude, x.longitude]) }))
    .sort((a, b) => a.d - b.d)[0];
  return {
    rodovia: melhor.rodovia,
    km: km != null && km > 0 ? String(Math.round(km * 10) / 10).replace(".", ",") : "",
    cidade: sauPerto && sauPerto.d < 12000 ? sauPerto.cidade : "",
    distanciaM: Math.round(melhor.distanciaM),
  };
}
const hojeLocal = () => new Date().toLocaleDateString("en-CA"); // yyyy-mm-dd local
// Cerca automática em volta do ponto marcado (raio ~100 m, 12 pontos).
const cercaAutomatica = (lat, lng, raioM = 100) => Array.from({ length: 12 }, (_, i) => {
  const a = (i / 12) * 2 * Math.PI;
  return {
    lat: lat + (raioM * Math.cos(a)) / 111320,
    lng: lng + (raioM * Math.sin(a)) / (111320 * Math.cos(lat * Math.PI / 180)),
  };
});
const semCerca = (b) => points(b).length < 3 && Number.isFinite(Number(b.latitude)) && Number.isFinite(Number(b.longitude));
const incompleto = (b) => !String(b.nome || "").trim() || !String(b.cidade || "").trim()
  || !(Number(b.precoGasolina) > 0 || Number(b.precoEtanol) > 0 || Number(b.precoDieselS10) > 0 || Object.keys(b.precosTicket || {}).length);

export default function BasesOperacionais({ canEdit }) {
  const host = useRef(null), map = useRef(null), layer = useRef(null), draftLayer = useRef(null), autoRef = useRef({});
  const [bases, setBases] = useState([]), [postos, setPostos] = useState([]);
  const [search, setSearch] = useState(""), [selected, setSelected] = useState(null);
  const [draft, setDraft] = useState(null), [drawing, setDrawing] = useState(false);
  const [message, setMessage] = useState(""), [busy, setBusy] = useState(false);
  const [aba, setAba] = useState("cadastro"); // cadastro limpo primeiro; lista em aba separada

  useEffect(() => {
    if (!db || !canEdit) return;
    const un1 = onSnapshot(collection(db, "bases_operacionais"),
      (s) => setBases(s.docs.map((d) => ({ ...d.data(), id: d.id }))), (e) => setMessage(e.message));
    const un2 = onSnapshot(collection(db, "postos_combustivel"),
      (s) => setPostos(s.docs.map((d) => ({ ...d.data(), id: d.id }))), (e) => setMessage(e.message));
    return () => { un1(); un2(); };
  }, [canEdit]);

  // Postos = união das duas coleções (preço mais recente mora no espelho),
  // só tipo "posto". SAUs/bases antigos não são recriados nem apagados.
  const rows = useMemo(() => {
    const byId = new Map();
    for (const b of bases) if ((b.tipo || "base") === "posto") byId.set(b.id, { ...b });
    for (const p of postos) {
      if ((p.tipo || "posto") !== "posto") continue;
      const atual = byId.get(p.id) || {};
      byId.set(p.id, { ...atual, ...p, vertices: points(atual).length ? atual.vertices : p.vertices });
    }
    return [...byId.values()].sort((a, b) =>
      `${a.rodovia || ""}${String(a.km || "").padStart(6, "0")}${a.nome}`.localeCompare(`${b.rodovia || ""}${String(b.km || "").padStart(6, "0")}${b.nome}`));
  }, [bases, postos]);

  useEffect(() => {
    const m = L.map(host.current).setView([-22.1, -48.1], 7);
    map.current = m;
    mapaGratuito(L, m).catch((e) => setMessage(e.message));
    for (const rodovia of malha.rodovias) {
      const cor = ["SP-225", "SP-310"].includes(rodovia.ref) ? "#facc15" : "#a855f7";
      for (const trecho of rodovia.trechos) L.polyline(trecho, { color: cor, weight: 3, opacity: 0.85 }).addTo(m);
    }
    layer.current = L.layerGroup().addTo(m);
    draftLayer.current = L.layerGroup().addTo(m);
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(host.current);
    return () => { ro.disconnect(); m.remove(); map.current = null; };
  }, []);

  function focus(b) {
    const p = points(b);
    if (p.length) map.current?.fitBounds(L.latLngBounds(p), { padding: [35, 35], maxZoom: 18 });
    else if (Number.isFinite(Number(b.latitude)) && Number.isFinite(Number(b.longitude)))
      map.current?.setView([Number(b.latitude), Number(b.longitude)], 15);
  }
  function choose(b) { setSelected(b.id); setDraft(null); setDrawing(false); setAba("cadastrados"); focus(b); }

  useEffect(() => {
    if (!layer.current) return;
    layer.current.clearLayers();
    rows.forEach((b) => {
      const p = points(b);
      const label = document.createElement("span");
      label.textContent = b.nome;
      if (p.length >= 3) {
        const poly = L.polygon(p, { color: b.id === selected ? "#ffcf00" : "#b45309", weight: 3, fillColor: "#f59e0b", fillOpacity: 0.18 }).addTo(layer.current);
        poly.bindTooltip(label);
        poly.on("click", () => { if (!drawing) choose(b); });
      } else if (Number.isFinite(Number(b.latitude)) && Number.isFinite(Number(b.longitude))) {
        const marker = L.circleMarker([Number(b.latitude), Number(b.longitude)],
          { radius: 8, color: "#fff", weight: 2, fillColor: "#b45309", fillOpacity: 1 }).addTo(layer.current);
        marker.bindTooltip(label);
        marker.on("click", () => { if (!drawing) choose(b); });
      }
    });
  }, [rows, selected, drawing]);

  useEffect(() => {
    const m = map.current;
    if (!m || !drawing || !canEdit) return;
    const click = (e) => setDraft((old) => (old && old.vertices.length < 500
      ? { ...old, vertices: [...old.vertices, { lat: e.latlng.lat, lng: e.latlng.lng }] } : old));
    m.on("click", click);
    return () => m.off("click", click);
  }, [drawing, canEdit]);

  useEffect(() => {
    const g = draftLayer.current;
    if (!g) return;
    g.clearLayers();
    const p = points(draft);
    if (p.length > 1) (p.length > 2 ? L.polygon(p, { color: "#facc15", dashArray: "5 4" }) : L.polyline(p, { color: "#facc15" })).addTo(g);
    p.forEach((v, i) => {
      const marker = L.marker(v, { draggable: canEdit, icon: L.divIcon({ className: "base-vertex", html: "", iconSize: [13, 13] }) }).addTo(g);
      marker.on("dragend", () => {
        const q = marker.getLatLng();
        setDraft((old) => (old ? { ...old, vertices: old.vertices.map((x, j) => (i === j ? { lat: q.lat, lng: q.lng } : x)) } : old));
      });
    });
  }, [draft, canEdit]);


  // Cerca desenhada/ajustada -> preenche rodovia, km aproximado e cidade.
  // Não sobrescreve o que o usuário corrigiu na mão (só campo vazio ou valor automático anterior).
  useEffect(() => {
    const v = draft?.vertices || [];
    if (v.length < 3) return;
    const centro = [v.reduce((a, p) => a + p.lat, 0) / v.length, v.reduce((a, p) => a + p.lng, 0) / v.length];
    const loc = localizarNaMalha(centro);
    if (!loc) return;
    setDraft((old) => {
      if (!old) return old;
      const next = { ...old };
      for (const campo of ["rodovia", "km", "cidade"]) {
        if (loc[campo] && (!old[campo] || old[campo] === autoRef.current[campo])) next[campo] = loc[campo];
      }
      autoRef.current = { rodovia: loc.rodovia, km: loc.km, cidade: loc.cidade };
      return JSON.stringify(next) === JSON.stringify(old) ? old : next;
    });
  }, [draft?.vertices]);

  async function save() {
    if (!canEdit || !draft || busy) return;
    const vertices = draft.vertices || [];
    const temCerca = vertices.length >= 3 && new Set(vertices.map((p) => p.lat + "," + p.lng)).size >= 3;
    const existente = draft.id ? rows.find((r) => r.id === draft.id) : null;
    const temLocalizacao = temCerca || (existente && Number.isFinite(Number(existente.latitude)));
    if (!draft.nome.trim() || !draft.cidade.trim() || !temLocalizacao) {
      setMessage("Informe nome, cidade e desenhe a cerca do posto no mapa (pelo menos três pontos).");
      return;
    }
    setBusy(true);
    try {
      const precosTicket = {}, precos = {};
      for (const [chave, , espelho] of PRECOS_TICKET) {
        const item = draft.precosTicket?.[chave] || {};
        const valor = parsePreco(item.valor);
        if (valor) precosTicket[chave] = { valor, data: item.data || new Date().toISOString().slice(0, 10) };
        if (espelho) precos[espelho] = valor;
      }
      const agora = new Date().toISOString();
      const dados = {
        nome: draft.nome.trim(), cidade: draft.cidade.trim(), bairro: (draft.bairro || "").trim(),
        endereco: (draft.endereco || "").trim(), tipo: "posto", telefone: (draft.telefone || "").trim(),
        cnpj: (draft.cnpj || "").trim(), rodovia: draft.rodovia || "", km: draft.km || "",
        sentido: (draft.sentido || "").trim(), ...precos, precosTicket,
        precoAtualizadoEm: agora, atualizadoEm: agora,
      };
      const ref = draft.id ? doc(db, "postos_combustivel", draft.id) : doc(collection(db, "postos_combustivel"));
      if (temCerca) {
        await setDoc(doc(db, "bases_operacionais", ref.id), { ...dados, vertices });
        const centro = vertices.reduce((a, v) => ({ lat: a.lat + v.lat / vertices.length, lng: a.lng + v.lng / vertices.length }), { lat: 0, lng: 0 });
        await setDoc(ref, { ...dados, vertices, latitude: centro.lat, longitude: centro.lng, raioMetros: 300 }, { merge: true });
      } else {
        // Posto antigo sem cerca: atualiza cadastro/preços sem apagar localização.
        await setDoc(ref, dados, { merge: true });
      }
      setSelected(ref.id); setDraft(null); setDrawing(false); setAba("cadastrados");
      setMessage(`Posto salvo com preços de ${fmtData(agora)}.`);
    } catch (e) { setMessage(e.message); } finally { setBusy(false); }
  }

  const marcadosSemCerca = rows.filter(semCerca);
  async function gerarCercas() {
    if (!canEdit || busy || !marcadosSemCerca.length) return;
    setBusy(true);
    let feitos = 0;
    try {
      for (const b of marcadosSemCerca) {
        const vertices = cercaAutomatica(Number(b.latitude), Number(b.longitude));
        // Só a cerca: não inventa nome nem preço, não duplica quem já tem.
        await setDoc(doc(db, "postos_combustivel", b.id),
          { vertices, raioMetros: 100, cercaAutomatica: true, atualizadoEm: new Date().toISOString() }, { merge: true });
        feitos++;
      }
      setMessage(`Cercas geradas para ${feitos} posto(s) marcado(s). Complete nome/preços na aba de cadastrados.`);
      setAba("cadastrados");
    } catch (e) { setMessage(`${e.message} (${feitos} cerca(s) já gerada(s))`); } finally { setBusy(false); }
  }

  async function remove() {
    if (!canEdit || !selected || !window.confirm("Excluir este posto e sua cerca?")) return;
    try {
      await deleteDoc(doc(db, "postos_combustivel", selected));
      await deleteDoc(doc(db, "bases_operacionais", selected)).catch(() => {});
      setSelected(null); setMessage("Posto excluído.");
    } catch (e) { setMessage(e.message); }
  }

  const current = rows.find((b) => b.id === selected);
  const filtrados = rows.filter((b) => norm([b.nome, b.cidade, b.rodovia, b.km].join(" ")).includes(norm(search)));

  return (
    <section className="bases-workspace">
      <aside className="panel bases-side">
        <h3>Postos da malha</h3>
        <div className="bases-tabs" role="tablist">
          <button role="tab" aria-selected={aba === "cadastro"} className={aba === "cadastro" ? "base-tab active" : "base-tab"} onClick={() => setAba("cadastro")}>Novo cadastro</button>
          <button role="tab" aria-selected={aba === "cadastrados"} className={aba === "cadastrados" ? "base-tab active" : "base-tab"} onClick={() => setAba("cadastrados")}>Postos cadastrados ({rows.length})</button>
        </div>
        {aba === "cadastro" && !draft && (
          <>
            <p style={{ margin: 0, fontSize: 13 }}>
              Cadastre os postos dentro da malha rodoviária e lance os preços do dia —
              é o que o app do condutor usa para sugerir o posto mais barato.
            </p>
            {canEdit && (
              <button className="solid-btn" onClick={() => { setSelected(null); setDraft(blank()); setDrawing(true); setMessage("Clique no mapa para desenhar a cerca do posto."); }}>
                + Novo posto
              </button>
            )}
            {canEdit && marcadosSemCerca.length > 0 && (
              <button className="outline-btn" disabled={busy} onClick={gerarCercas}>
                {busy ? "Gerando cercas..." : `Gerar cercas dos postos marcados (${marcadosSemCerca.length} sem cerca)`}
              </button>
            )}
          </>
        )}
        {aba === "cadastrados" && (
          <>
        <input aria-label="Pesquisar postos" placeholder="Nome, cidade, rodovia ou km" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="bases-list">
          {filtrados.map((b) => (
            <button key={b.id} className={selected === b.id ? "base-item active" : "base-item"} onClick={() => choose(b)}>
              <strong>{b.nome || "Posto sem nome"}{incompleto(b) ? " — completar cadastro" : ""}</strong>
              <small>{[b.rodovia, b.km ? `km ${b.km}` : "", b.sentido, b.cidade].filter(Boolean).join(" · ")}{b.telefone ? ` · ${b.telefone}` : ""}</small>
              <small>
                Gasolina {fmtPreco(b.precoGasolina)} · Etanol {fmtPreco(b.precoEtanol)} · Diesel S10 {fmtPreco(b.precoDieselS10)} · Arla {fmtPreco(b.precoArla)}
              </small>
              <small>Preços de {fmtData(b.precoAtualizadoEm)}</small>
            </button>
          ))}
          {!filtrados.length && <p style={{ fontSize: 13.5, margin: 0 }}>Nenhum posto encontrado. Vá em “Novo cadastro” para cadastrar.</p>}
        </div>
        {current && !draft && canEdit && (
          <div className="bases-actions">
            <button className="outline-btn" onClick={() => {
              const precosTicket = ticketVazio();
              for (const [chave, , espelho] of PRECOS_TICKET) {
                const item = current.precosTicket?.[chave];
                const valor = item?.valor ?? (espelho ? current[espelho] : null);
                precosTicket[chave] = { valor: valor ? String(valor).replace(".", ",") : "",
                  data: item?.data || (current.precoAtualizadoEm || "").slice(0, 10) };
              }
              setDraft({ ...blank(), ...current, vertices: current.vertices || [], precosTicket });
              setDrawing(false); setAba("cadastro"); focus(current);
            }}>Editar posto e preços</button>
            <button className="outline-btn" onClick={remove}>Excluir</button>
          </div>
        )}
          </>
        )}
        {aba === "cadastro" && draft && canEdit && (
          <div className="bases-form">
            {[["nome", "Nome do posto"], ["telefone", "Telefone"], ["cidade", "Cidade (preenche pela cerca)"],
              ["endereco", "Endereço"], ["cnpj", "CNPJ (opcional)"]].map(([k, label]) => (
              <label className="field" key={k}><span>{label}</span>
                <input maxLength={150} value={draft[k] || ""} onChange={(e) => setDraft((old) => ({ ...old, [k]: e.target.value }))} />
              </label>
            ))}
            <label className="field"><span>Rodovia da malha</span>
              <select value={draft.rodovia || ""} onChange={(e) => setDraft((old) => ({ ...old, rodovia: e.target.value }))}>
                <option value="">Selecione</option>
                {malha.rodovias.map((r) => <option key={r.ref} value={r.ref}>{r.ref}</option>)}
              </select>
            </label>
            {[["km", "KM"], ["sentido", "Sentido (ex.: capital/interior)"]].map(([k, label]) => (
              <label className="field" key={k}><span>{label}</span>
                <input maxLength={60} value={draft[k] || ""} onChange={(e) => setDraft((old) => ({ ...old, [k]: e.target.value }))} />
              </label>
            ))}
            <strong style={{ fontSize: 13.5 }}>Preços Ticket Log (a data de atualização preenche sozinha)</strong>
            <div style={{ display: "grid", gap: 8 }}>
              {PRECOS_TICKET.map(([k, label]) => (
                <div key={k} style={{ display: "grid", gridTemplateColumns: "1fr 110px 140px", gap: 8, alignItems: "end" }}>
                  <span style={{ fontSize: 13 }}>{label}</span>
                  <label className="field"><span>R$</span>
                    <input inputMode="decimal" placeholder="0,00" value={draft.precosTicket?.[k]?.valor || ""}
                      onChange={(e) => setDraft((old) => ({ ...old, precosTicket: { ...old.precosTicket, [k]: { valor: e.target.value, data: e.target.value.trim() ? hojeLocal() : "" } } }))} />
                  </label>
                  <label className="field"><span>Atualizado em</span>
                    <input type="date" readOnly value={draft.precosTicket?.[k]?.data || ""} title="Preenche sozinho ao lançar o valor" />
                  </label>
                </div>
              ))}
            </div>
            <p>{draft.vertices.length} pontos da cerca. Clique no mapa para adicionar e arraste os pontos para ajustar.</p>
            <button className="outline-btn" onClick={() => setDrawing((v) => !v)}>{drawing ? "Finalizar desenho" : "Adicionar pontos da cerca"}</button>
            <button className="outline-btn" onClick={() => setDraft((old) => ({ ...old, vertices: old.vertices.slice(0, -1) }))}>Desfazer último ponto</button>
            <button className="outline-btn" onClick={() => setDraft((old) => ({ ...old, vertices: [] }))}>Redesenhar cerca</button>
            <button className="solid-btn" disabled={busy} onClick={save}>{busy ? "Salvando..." : "Salvar posto e preços"}</button>
            <p role="status" style={{ margin: 0 }}>{message}</p>
            <button className="outline-btn" onClick={() => { setDraft(null); setDrawing(false); }}>Cancelar</button>
          </div>
        )}
        {!draft && <p role="status" style={{ margin: 0 }}>{message}</p>}
      </aside>
      <div className="bases-map" ref={host} />
    </section>
  );
}
