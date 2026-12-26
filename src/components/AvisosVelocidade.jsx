import { useEffect, useMemo, useState } from "react";
import { collection, doc, limit, onSnapshot, orderBy, query, updateDoc, arrayUnion } from "firebase/firestore";
import { AlertTriangle, BellRing, Copy, Search } from "lucide-react";
import { auth, db } from "../services/firebase";
import { registrarAuditoria } from "../utils/auditoria.js";

// Gestão de avisos de velocidade (pedido do gestor, início 21/12/2026):
// cada aviso ao condutor do Top 10 fica registrado com snapshot imutável
// dos eventos; na 3ª notificação, encaminha ao gestor decidir.
export const INICIO_GESTAO = "2026-12-21";
const fmtData = (v) => {
  const d = v?.toDate ? v.toDate() : v ? new Date(v) : null;
  return d && !Number.isNaN(d) ? d.toLocaleString("pt-BR") : "—";
};
const fmtBR = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "—");
export const chaveCondutor = (a) => String(a.matricula || a.condutor || "").trim().toUpperCase();

export default function AvisosVelocidade({ canEdit, user }) {
  const [avisos, setAvisos] = useState([]);
  const [busca, setBusca] = useState("");
  const [situacao, setSituacao] = useState("");
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [detalhe, setDetalhe] = useState(null);
  const [feedback, setFeedback] = useState("");
  useEffect(() => {
    if (!db) return undefined;
    return onSnapshot(
      query(collection(db, "avisos_velocidade"), orderBy("criadoEm", "desc"), limit(1000)),
      (s) => setAvisos(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => setFeedback("Não foi possível carregar os avisos. Entre como ADM e atualize a página.")
    );
  }, []);
  // Contador por condutor a partir de 21/12/2026 (ordem cronológica).
  const contadores = useMemo(() => {
    const mapa = new Map();
    [...avisos].reverse().forEach((a) => {
      const k = chaveCondutor(a);
      mapa.set(k, (mapa.get(k) || 0) + 1);
      a._numero = mapa.get(k);
    });
    return mapa;
  }, [avisos]);
  const filtrados = avisos.filter((a) =>
    (!busca || `${a.condutor} ${a.matricula || ""}`.toUpperCase().includes(busca.toUpperCase())) &&
    (!situacao || a.situacao === situacao) &&
    (!de || String(a.periodoInicio) >= de) && (!ate || String(a.periodoFim) <= ate));
  const mesAtual = new Date().toISOString().slice(0, 7);
  const avisadosMes = new Set(avisos.filter((a) => String(a.registradoEmISO || "").startsWith(mesAtual)).map(chaveCondutor)).size;
  const naSegunda = [...contadores.values()].filter((n) => n === 2).length;
  const naTerceira = [...contadores.values()].filter((n) => n >= 3).length;
  const reincidentes = [...contadores.values()].filter((n) => n >= 2).length;

  const mudarSituacao = async (a, nova) => {
    try {
      await updateDoc(doc(db, "avisos_velocidade", a.id), {
        situacao: nova, atualizadoEm: new Date().toISOString(),
        historicoSituacao: arrayUnion({ situacao: nova, em: new Date().toISOString(), por: auth?.currentUser?.email || user?.email || "" }),
      });
      registrarAuditoria({ user: auth?.currentUser || user, acao: "aviso_velocidade_situacao", entidade: "avisos_velocidade", entidadeId: a.id, detalhe: `${a.condutor} -> ${nova}` });
      setFeedback(`Situação de ${a.condutor} atualizada para ${nova}.`);
    } catch (e) { setFeedback(`Não salvou: ${e.message}`); }
  };
  const resumoGestor = (a) => {
    const historico = [...avisos].reverse().filter((x) => chaveCondutor(x) === chaveCondutor(a));
    const linhas = historico.map((x, idx) =>
      `${idx + 1}ª notificação — período ${fmtBR(x.periodoInicio)} a ${fmtBR(x.periodoFim)}: ${x.totalEventos} evento(s), máxima ${Math.round(x.velocidadeMaxima || 0)} km/h, placas ${(x.placas || []).join(", ")}, avisado em ${fmtData(x.registradoEmISO)}`);
    navigator.clipboard?.writeText(
`Encaminhamento ao gestor — reincidência em excesso de velocidade

Condutor: ${a.condutor}${a.matricula ? ` (matrícula ${a.matricula})` : ""} — veículos ${a.classe === "Pesado" ? "pesados (limite 90 km/h)" : "leves (limite 110 km/h)"}
Gestão de avisos iniciada em 21/12/2026. Este condutor atingiu a 3ª notificação:

${linhas.join("\n")}

Os eventos de cada período estão guardados no Farol (Avisos de velocidade) para consulta. Solicito orientação sobre a medida a adotar.`);
    setFeedback("Resumo para o gestor copiado.");
  };

  const card = { border: "1.5px solid #e2e8f0", background: "#fff", borderRadius: 16, padding: 16 };
  return (
    <section style={{ display: "grid", gap: 14 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 12 }}>
        {[["Condutores avisados no mês", avisadosMes], ["Na 2ª notificação", naSegunda],
          ["Na 3ª ou mais — gestor", naTerceira], ["Reincidentes (2+ avisos)", reincidentes]].map(([r, n]) => (
          <div key={r} style={card}><div style={{ fontSize: 28, fontWeight: 900, color: "#101d42" }}>{n}</div>
            <div style={{ color: "#64748b", fontSize: 13 }}>{r}</div></div>))}
      </div>
      <p style={{ color: "#64748b", fontSize: 13, margin: 0 }}>
        Gestão iniciada em 21/12/2026. Registre cada aviso pelo botão “Registrar aviso” no consolidado do Mapa geral;
        os eventos do período ficam guardados aqui. Na 3ª notificação, encaminhe ao gestor.
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}><Search size={16} />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Condutor ou matrícula" /></label>
        <select value={situacao} onChange={(e) => setSituacao(e.target.value)}>
          <option value="">Todas as situações</option><option value="avisado">Avisado</option>
          <option value="encaminhado_gestor">Encaminhado ao gestor</option><option value="resolvido">Resolvido</option>
        </select>
        <label style={{ fontSize: 13 }}>De <input type="date" value={de} onChange={(e) => setDe(e.target.value)} /></label>
        <label style={{ fontSize: 13 }}>Até <input type="date" value={ate} onChange={(e) => setAte(e.target.value)} /></label>
      </div>
      {feedback ? <p style={{ fontSize: 13.5, color: "#101d42", margin: 0 }}>{feedback}</p> : null}
      <div style={card}>
        {filtrados.length ? filtrados.map((a) => (
          <div key={a.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap",
            padding: "10px 0", borderTop: "1px solid #e2e8f0", fontSize: 13.5,
            ...(a._numero >= 3 && a.situacao === "avisado" ? { background: "#fef2f2" } : {}) }}>
            <span>
              <strong>{a.condutor}</strong>{a.matricula ? ` · matrícula ${a.matricula}` : ""} · {a.classe} ·{" "}
              <strong style={{ color: a._numero >= 3 ? "#b91c1c" : "#101d42" }}>{a._numero}ª notificação</strong>
              {a._numero >= 3 && a.situacao === "avisado" ? (
                <strong style={{ color: "#b91c1c" }}> <AlertTriangle size={14} style={{ verticalAlign: -2 }} /> Encaminhar ao gestor</strong>) : null}
              <br />Período {fmtBR(a.periodoInicio)} a {fmtBR(a.periodoFim)} · {a.totalEventos} evento(s) · máx {Math.round(a.velocidadeMaxima || 0)} km/h ·
              placas {(a.placas || []).join(", ")} · avisado em {fmtData(a.registradoEmISO)} por {a.registradoPor || "—"} · {a.canal || "—"} · situação: {a.situacao}
            </span>
            <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button type="button" className="outline-btn" onClick={() => setDetalhe(a)}>Ver eventos guardados</button>
              {a._numero >= 3 ? <button type="button" className="outline-btn" onClick={() => resumoGestor(a)}>
                <Copy size={14} /> Resumo p/ gestor</button> : null}
              {canEdit ? <select value={a.situacao} onChange={(e) => mudarSituacao(a, e.target.value)}>
                <option value="avisado">Avisado</option><option value="encaminhado_gestor">Encaminhado ao gestor</option>
                <option value="resolvido">Resolvido</option></select> : null}
            </span>
          </div>)) : <p style={{ margin: 0, fontSize: 13.5 }}>
            <BellRing size={16} style={{ verticalAlign: -3 }} /> Nenhum aviso registrado ainda. No Mapa geral, busque o consolidado e clique em “Registrar aviso” em cada condutor notificado.</p>}
      </div>
      {detalhe ? (
        <div style={{ position: "fixed", inset: 0, background: "rgba(11,21,51,.65)", zIndex: 2000, display: "flex",
          alignItems: "center", justifyContent: "center", padding: 16 }} onClick={() => setDetalhe(null)}>
          <div style={{ background: "#fff", borderRadius: 18, padding: 22, maxWidth: 860, width: "100%", maxHeight: "86vh", overflowY: "auto" }}
            onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <h3 style={{ margin: 0, color: "#101d42" }}>Eventos guardados — {detalhe.condutor}</h3>
              <button type="button" className="outline-btn" onClick={() => setDetalhe(null)}>Fechar</button>
            </div>
            <p style={{ color: "#64748b", fontSize: 13 }}>{detalhe.totalEventos} evento(s) · {fmtBR(detalhe.periodoInicio)} a {fmtBR(detalhe.periodoFim)} · snapshot do aviso, não muda</p>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
              <thead><tr>{["Data", "Hora", "Veículo", "Velocidade", "Limite", "Duração", "Localização"].map((h) =>
                <th key={h} style={{ textAlign: "left", padding: "8px 6px", borderBottom: "2px solid #e2e8f0" }}>{h}</th>)}</tr></thead>
              <tbody>{[...(detalhe.eventos || [])].sort((x, y) => new Date(x.eventoEm) - new Date(y.eventoEm)).map((e, i) => {
                const d = e.eventoEm ? new Date(e.eventoEm) : null;
                return <tr key={i}>
                  <td style={{ padding: "7px 6px", borderBottom: "1px solid #e2e8f0" }}>{d ? d.toLocaleDateString("pt-BR") : "—"}</td>
                  <td style={{ padding: "7px 6px", borderBottom: "1px solid #e2e8f0" }}>{d ? d.toLocaleTimeString("pt-BR") : "—"}</td>
                  <td style={{ padding: "7px 6px", borderBottom: "1px solid #e2e8f0", fontWeight: 800 }}>{e.placa || "—"}</td>
                  <td style={{ padding: "7px 6px", borderBottom: "1px solid #e2e8f0" }}>{Math.round(e.velocidadeKmh || 0)} km/h</td>
                  <td style={{ padding: "7px 6px", borderBottom: "1px solid #e2e8f0" }}>{e.limiteKmh || "—"} km/h</td>
                  <td style={{ padding: "7px 6px", borderBottom: "1px solid #e2e8f0" }}>{e.duracaoSegundos ? `${Math.round(e.duracaoSegundos)}s` : "—"}</td>
                  <td style={{ padding: "7px 6px", borderBottom: "1px solid #e2e8f0" }}>
                    {e.latitude && e.longitude ? <a target="_blank" rel="noreferrer"
                      href={`https://www.google.com/maps?q=${e.latitude},${e.longitude}`}>Ver no mapa</a> : "—"}</td>
                </tr>; })}</tbody>
            </table>
          </div>
        </div>) : null}
    </section>
  );
}
