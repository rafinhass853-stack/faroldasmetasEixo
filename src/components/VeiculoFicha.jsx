import { useEffect, useState } from "react";
import { doc, getDoc, setDoc } from "firebase/firestore";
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

  async function load() {
    try {
      const snap = await getDoc(doc(db, "veiculos", id));
      if (!snap.exists()) { setInfo(`Veículo ${id} não encontrado no cadastro.`); return; }
      const dados = { id: snap.id, ...snap.data() };
      setFicha(dados);
      setEditando({ ...(dados.dadosOriginais || dados) });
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
      <p role="status">{info}</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,230px),1fr))", gap: 12 }}>
        {Object.entries(editando)
          .filter(([k, v]) => !["dadosOriginais", "historicoStatus"].includes(k)
            && (typeof v === "string" || typeof v === "number"))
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
