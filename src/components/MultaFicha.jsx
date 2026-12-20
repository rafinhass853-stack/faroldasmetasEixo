import { useEffect, useState } from "react";
import { collection, getDocs, query, where } from "firebase/firestore";
import { db } from "../services/firebase";

// Página própria da multa: /farol/multa/AIT
export default function MultaFicha({ ait, canEdit, onBack }) {
  const [multa, setMulta] = useState(null);
  const [info, setInfo] = useState("Carregando multa…");
  useEffect(() => {
    (async () => {
      try {
        const snap = await getDocs(query(collection(db, "fleet_operacoes"),
          where("dados.ait", "==", ait)));
        const achada = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
          .find((m) => m.tipo === "modulo_multas");
        if (!achada) { setInfo(`Multa AIT ${ait} não encontrada.`); return; }
        setMulta(achada);
      } catch (e) { setInfo(e.message); }
    })();
  }, [ait]);
  if (!canEdit) return <section className="panel" style={{ padding: 20 }}><p>Entre com uma conta ADM.</p></section>;
  if (!multa) return <section className="panel" style={{ padding: 20 }}><p role="status">{info}</p></section>;
  const d = multa.dados || {};
  const campos = [
    ["AIT", d.ait], ["Placa", d.placa], ["Condutor infrator", d.condutor],
    ["Matrícula", d.matricula], ["Código", d.codigo], ["Descrição", d.descricao],
    ["Gravidade", d.gravidade], ["Pontos", d.pontos], ["Valor", d.valor],
    ["Valor com desconto", d.valorComDesconto], ["Data da infração", d.dataInfracao],
    ["Hora", d.horaInfracao], ["Município/UF", d.municipio], ["Local", d.local],
    ["Órgão", d.orgao], ["Locadora", d.veiculoLocadora === "Sim" ? d.locadora : "Próprio"],
    ["Unidade", d.unidade], ["Centro de custo", d.centroCusto],
    ["Etapa", d.etapa || multa.etapa], ["Prazo apresentar condutor", d.prazoApresentarCondutor || d.prazo],
    ["Origem da identificação", d.origemIdentificacao],
    ["Evidências", d.evidenciasIdentificacao],
    ["Anotação inicial", d.anotacaoInicial],
  ];
  return (
    <section className="panel" style={{ padding: 20 }}>
      <button type="button" className="outline-btn" onClick={onBack}>← Voltar às multas</button>
      <button type="button" className="solid-btn" style={{ marginLeft: 10 }}
        onClick={() => { sessionStorage.setItem("editarMultaAit", ait); onBack(); }}>
        Editar esta multa
      </button>
      <h2 style={{ fontSize: 30, margin: "14px 0 4px" }}>Multa {d.ait || ait}</h2>
      <p style={{ color: "#64748b" }}>{d.placa} · {d.descricao || ""}</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,230px),1fr))", gap: 12 }}>
        {campos.filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => (
          <div key={k} style={{ background: "#0B1120", borderRadius: 14, padding: 14, color: "#e5edff" }}>
            <small style={{ color: "#FACC15", fontWeight: 800 }}>{k}</small>
            <div style={{ fontWeight: 700, marginTop: 4 }}>{String(v)}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
