import { useEffect, useState } from "react";
import { collection, doc, getDoc, getDocs, query, setDoc, where } from "firebase/firestore";
import { db } from "../services/firebase";

// Ficha completa do veículo em página própria: /farol/veiculo/PLACA
// Todos os campos da planilha, editáveis, com inativar/ativar e motivo.
const placaId = (v) => String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

export default function VeiculoFicha({ placa, canEdit, onBack }) {
  const id = placaId(placa);
  const [ficha, setFicha] = useState(null);
  const [editando, setEditando] = useState({});
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [multas, setMultas] = useState([]);

  async function load() {
    try {
      const snap = await getDoc(doc(db, "veiculos", id));
      if (!snap.exists()) { setInfo(`Veículo ${id} não encontrado no cadastro.`); return; }
      const dados = { id: snap.id, ...snap.data() };
      setFicha(dados);
      setEditando({ ...(dados.dadosOriginais || dados) });
      const snapMultas = await getDocs(query(collection(db, "fleet_operacoes"),
        where("dados.placa", "in", [id, `${id.slice(0, 3)}-${id.slice(3)}`]))).catch(() => ({ docs: [] }));
      setMultas(snapMultas.docs.map((d) => d.data()).filter((m) => m.tipo === "modulo_multas"));
    } catch (e) { setInfo(e.message); }
  }
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!canEdit) return <section className="panel" style={{ padding: 20 }}><p>Entre com uma conta ADM.</p></section>;
  if (!ficha) return <section className="panel" style={{ padding: 20 }}><p role="status">{info || "Carregando ficha do veículo…"}</p></section>;

  const inativo = String(ficha.Status || "").toUpperCase() === "INATIVO";
  return (
    <section className="panel" style={{ padding: 20 }}>
      <button type="button" className="outline-btn" onClick={onBack}>← Voltar aos veículos</button>
      <h2 style={{ fontSize: 30, margin: "14px 0 4px", letterSpacing: ".5px" }}>{id}</h2>
      <p style={{ color: "#64748b", marginTop: 0 }}>
        {[ficha.marca || ficha.Marca, ficha.modelo || ficha["Modelo Completo"]].filter(Boolean).join(" · ")}
        {" · "}<strong style={{ color: inativo ? "#b42318" : "#15803d" }}>{inativo ? "INATIVO" : "ATIVO"}</strong>
        {ficha.motivoInativacao ? ` · Motivo: ${ficha.motivoInativacao}` : ""}
        {ficha.codigoDispositivoCobli ? ` · Dispositivo Cobli: ${ficha.codigoDispositivoCobli}` : ""}
      </p>
      {(() => {
        const classe = editando.ClassificacaoAtivo || "Veículo";
        const diesel = /diesel/i.test(String(editando.Combustivel || editando.combustivel || ""));
        const crlvOk = Boolean(ficha.crlvAnexado || ficha.pendenteCrlv === false && ficha.origemCadastro !== "Cobli");
        const fumacaOk = Boolean(editando["Fumaça Preta"] || editando.fumacaPretaAnexada);
        const badge = (txt, cor) => <span key={txt} style={{ background: cor, color: "#fff", borderRadius: 999, padding: "4px 12px", fontWeight: 800, fontSize: 13 }}>{txt}</span>;
        return <div style={{ background: "#0B1120", borderRadius: 18, padding: 18, margin: "14px 0", color: "#e5edff" }}>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <label style={{ fontWeight: 800, color: "#FACC15" }}>Classificação do ativo
              <select value={classe} style={{ marginLeft: 10, padding: "8px 12px", borderRadius: 10 }}
                onChange={(e) => setEditando({ ...editando, ClassificacaoAtivo: e.target.value })}>
                <option>Veículo</option><option>Implemento</option><option>Maquinário</option>
              </select></label>
            {classe !== "Maquinário" && (crlvOk ? badge("CRLV OK", "#22c55e") : badge("CRLV Pendente", "#ef4444"))}
            {diesel && (fumacaOk ? badge("Fumaça Preta OK", "#22c55e") : badge("Fumaça Preta Obrigatória", "#f59e0b"))}
            {crlvOk && (!diesel || fumacaOk) && badge("Documentação OK", "#2563EB")}
          </div>
          <div style={{ marginTop: 12, display: "grid", gap: 4, fontWeight: 600 }}>
            <span>{classe === "Maquinário" ? "✅ Nº de série/horímetro no lugar da placa" : crlvOk ? "✅ CRLV anexado" : "⏳ CRLV pendente — salve como rascunho até anexar"}</span>
            {diesel ? <span>{fumacaOk ? "✅ Laudo de fumaça preta registrado" : "⏳ Diesel: laudo de fumaça preta obrigatório (data do teste + validade)"}</span>
              : <span>✅ Combustível não diesel — fumaça preta não exigida</span>}
            <span>{classe === "Implemento" ? "ℹ️ Implemento: portas/passageiros/motor ocultos" : classe === "Maquinário" ? "ℹ️ Maquinário: Renavam/portas ocultos, foco em série e horímetro" : "ℹ️ Veículo: identificação completa"}</span>
          </div>
        </div>;
      })()}
      <div style={{ background: "#0B1120", borderRadius: 18, padding: 18, margin: "14px 0", color: "#e5edff" }}>
        <strong style={{ color: "#FACC15" }}>Multas deste veículo ({multas.length})</strong>
        {multas.length ? multas.map((m, i) => (
          <div key={i} style={{ marginTop: 8 }}>
            AIT {m.dados?.ait || "—"} · {m.dados?.descricao || m.dados?.codigo || ""} ·{" "}
            {m.dados?.dataInfracao || ""} · condutor {m.dados?.condutor || "a identificar"} ·{" "}
            etapa {m.dados?.etapa || m.etapa || "—"}
          </div>
        )) : <div style={{ marginTop: 8 }}>Nenhuma multa amarrada a esta placa.</div>}
      </div>
      <p role="status">{info}</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,230px),1fr))", gap: 12 }}>
        {Object.entries(editando)
          .filter(([k, v]) => {
            if (["dadosOriginais", "historicoStatus"].includes(k)) return false;
            if (!(typeof v === "string" || typeof v === "number")) return false;
            const classe = editando.ClassificacaoAtivo || "Veículo";
            const ocultos = classe === "Implemento"
              ? /porta|passageiro|motor|combust/i
              : classe === "Maquinário" ? /renavam|porta|passageiro/i : null;
            return !(ocultos && ocultos.test(k));
          })
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => (
            <label className="field" key={k}>
              <span>{k}</span>
              <input value={v ?? ""} disabled={k === "Placa" || k === "placa"}
                onChange={(e) => setEditando({ ...editando, [k]: e.target.value })} />
            </label>
          ))}
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 18 }}>
        <button type="button" className="solid-btn" disabled={busy} onClick={async () => {
          setBusy(true);
          try {
            const dados = { ...editando, atualizadoEm: new Date().toISOString() };
            await setDoc(doc(db, "veiculos", id), dados, { merge: true });
            await setDoc(doc(db, "documentacao_veiculos", id), dados, { merge: true });
            setInfo(`Cadastro de ${id} salvo.`);
            await load();
          } catch (e) { setInfo(e.message); }
          setBusy(false);
        }}>Salvar alterações</button>
        <button type="button" className="outline-btn" disabled={busy} onClick={async () => {
          let motivo = "";
          if (!inativo) {
            motivo = window.prompt("Motivo da inativação (ex.: vendido, devolvido à locadora, sinistro, leilão):", "") || "";
            if (!motivo.trim()) { setInfo("Informe o motivo para inativar o veículo."); return; }
          }
          if (!window.confirm(`${inativo ? "Reativar" : "Inativar"} o veículo ${id}?`)) return;
          setBusy(true);
          try {
            const dados = {
              Status: inativo ? "ATIVO" : "INATIVO",
              motivoInativacao: inativo ? "" : motivo.trim(),
              historicoStatus: [...(ficha.historicoStatus || []),
                { status: inativo ? "ATIVO" : "INATIVO", motivo: motivo.trim(), em: new Date().toISOString() }],
              atualizadoEm: new Date().toISOString(),
            };
            await setDoc(doc(db, "veiculos", id), dados, { merge: true });
            await setDoc(doc(db, "documentacao_veiculos", id), dados, { merge: true });
            setInfo(`Veículo ${id} ${inativo ? "reativado" : "inativado"}.`);
            await load();
          } catch (e) { setInfo(e.message); }
          setBusy(false);
        }}>{inativo ? "Reativar veículo" : "Inativar veículo"}</button>
      </div>
    </section>
  );
}
