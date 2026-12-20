import { useEffect, useMemo, useState } from "react";
import { collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp, updateDoc } from "firebase/firestore";
import { getBlob, ref } from "firebase/storage";
import { db, storage } from "../services/firebase";
import { registrarAuditoria } from "../utils/auditoria.js";

// Gestão das solicitações e registros enviados pelo app do condutor:
// solicitações (sinistro, manutenção, agendamento,
// atendimento), registros de viagem/hodômetro, pneus e documentos de veículo.
const ABAS = [
  ["solicitacoes", "Solicitações"],
  ["viagens", "Viagens / hodômetro"],
  ["pneus", "Pneus"],
  ["documentos", "Documentos de veículo"],
];
const COLECOES = {
  solicitacoes: "solicitacoes_mobile",
  viagens: "registros_viagem",
  pneus: "pneus_registros",
  documentos: "documentos_veiculo_mobile",
};

function formatarData(valor) {
  const data = valor?.toDate ? valor.toDate() : null;
  return data
    ? data.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : "—";
}

export default function SolicitacoesGestao({ canEdit, user }) {
  const [tab, setTab] = useState("solicitacoes");
  const [dados, setDados] = useState({ solicitacoes: [], viagens: [], pneus: [], documentos: [] });
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [busyId, setBusyId] = useState("");

  useEffect(() => {
    if (!db || !canEdit) {
      setLoading(false);
      return undefined;
    }
    const cancelamentos = Object.entries(COLECOES).map(([chave, colecao]) =>
      onSnapshot(
        query(collection(db, colecao), orderBy("criadoEm", "desc"), limit(1000)),
        (snap) => {
          setDados((atual) => ({ ...atual, [chave]: snap.docs.map((d) => ({ id: d.id, ...d.data() })) }));
          setLoading(false);
        },
        (error) => {
          setMessage(`Não foi possível carregar ${colecao}: ${error.message}`);
          setLoading(false);
        }
      )
    );
    return () => cancelamentos.forEach((cancelar) => cancelar());
  }, [canEdit]);

  const kpis = useMemo(
    () => ({
      solicitacoesAguardando: dados.solicitacoes.filter((x) => (x.status || "Solicitada") === "Solicitada").length,
      documentosAguardando: dados.documentos.filter((x) => x.status === "Aguardando conferência").length,
      viagens: dados.viagens.length,
      pneus: dados.pneus.length,
    }),
    [dados]
  );

  async function atualizar(colecao, id, patch, sucesso, detalhe) {
    if (!canEdit || busyId) return;
    setBusyId(id);
    setMessage("");
    try {
      await updateDoc(doc(db, colecao, id), {
        ...patch,
        atendidoPor: user?.email || "",
        atualizadoEm: serverTimestamp(),
      });
      registrarAuditoria({
        user,
        acao: colecao === "documentos_veiculo_mobile"
          ? `Conferir documento de veículo (${patch.status})`
          : `Alterar status de solicitação (${patch.status})`,
        entidade: colecao,
        entidadeId: id,
        detalhe: detalhe || "",
      });
      setMessage(sucesso);
    } catch (error) {
      setMessage(`Falha ao atualizar: ${error.code || error.message}`);
    } finally {
      setBusyId("");
    }
  }

  async function abrirArquivo(path, nome) {
    if (!path) return;
    setMessage("");
    try {
      const blob = await getBlob(ref(storage, path));
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = nome || "arquivo";
      a.target = "_blank";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (error) {
      setMessage(`Falha ao abrir arquivo: ${error.code || error.message}`);
    }
  }

  if (!canEdit) {
    return (
      <section className="fleet-page">
        <div className="panel">
          <h3>Solicitações do aplicativo</h3>
          <p>Área restrita a gestores autorizados. Entre com uma conta editora para atender as solicitações dos condutores.</p>
        </div>
      </section>
    );
  }

  return (
    <section className="fleet-page">
      <div className="fleet-toolbar">
        <div>
          <span className="fleet-kicker">APP DO CONDUTOR · SOLICITAÇÕES</span>
          <h2>Solicitações e registros do aplicativo</h2>
          <p>Sinistro, manutenção, agendamentos, viagens, pneus e documentos de veículo enviados pelo celular.</p>
        </div>
      </div>

      <div className="fleet-metrics">
        <article><span>Solicitações aguardando</span><b>{kpis.solicitacoesAguardando}</b><small>status Solicitada</small></article>
        <article><span>Documentos aguardando conferência</span><b>{kpis.documentosAguardando}</b><small>documentos de veículo do app</small></article>
        <article><span>Registros de viagem</span><b>{kpis.viagens}</b><small>saídas, retornos e check-ins</small></article>
        <article><span>Registros de pneus</span><b>{kpis.pneus}</b><small>sulco, pressão, troca e rodízio</small></article>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "14px 0" }}>
        {ABAS.map(([id, rotulo]) => (
          <button key={id} type="button" className={tab === id ? "solid-btn" : "outline-btn"} onClick={() => setTab(id)}>
            {rotulo}
          </button>
        ))}
      </div>
      {message && <p className="feedback">{message}</p>}
      {loading && <p>Carregando registros do aplicativo…</p>}

      {tab === "solicitacoes" && (
        <div className="panel">
          {!loading && dados.solicitacoes.length === 0 && <p>Nenhuma solicitação enviada pelo aplicativo até o momento.</p>}
          {dados.solicitacoes.map((item) => (
            <article key={item.id} style={{ borderTop: "1px solid #d5dee9", padding: "12px 0" }}>
              <h4 style={{ margin: "0 0 6px" }}>
                {item.titulo || item.tipo} {item.placa ? `· ${item.placa}` : ""} · {item.status || "Solicitada"}
              </h4>
              <p style={{ margin: "0 0 6px" }}>
                {item.nomeCondutor || "Condutor"} · matrícula {item.matricula || "—"} · {formatarData(item.criadoEm)}
                {item.dataPreferida ? ` · data preferida ${item.dataPreferida}` : ""}
              </p>
              <p style={{ margin: "0 0 8px" }}>{item.descricao}</p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="button" className="outline-btn" disabled={busyId === item.id} onClick={() => atualizar("solicitacoes_mobile", item.id, { status: "Em atendimento" }, "Solicitação marcada como em atendimento.", `${item.titulo || item.tipo || ""} · placa ${item.placa || ""} · matrícula ${item.matricula || ""}`)}>
                  Em atendimento
                </button>
                <button type="button" className="solid-btn" disabled={busyId === item.id} onClick={() => atualizar("solicitacoes_mobile", item.id, { status: "Concluída" }, "Solicitação concluída.", `${item.titulo || item.tipo || ""} · placa ${item.placa || ""} · matrícula ${item.matricula || ""}`)}>
                  Concluir
                </button>
                <button type="button" className="outline-btn" disabled={busyId === item.id} onClick={() => atualizar("solicitacoes_mobile", item.id, { status: "Recusada" }, "Solicitação recusada.", `${item.titulo || item.tipo || ""} · placa ${item.placa || ""} · matrícula ${item.matricula || ""}`)}>
                  Recusar
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {tab === "viagens" && (
        <div className="panel">
          {!loading && dados.viagens.length === 0 && <p>Nenhum registro de viagem enviado pelo aplicativo até o momento.</p>}
          {dados.viagens.map((item) => (
            <article key={item.id} style={{ borderTop: "1px solid #d5dee9", padding: "12px 0" }}>
              <h4 style={{ margin: "0 0 6px" }}>
                {item.operacao} · {item.placa} · {Number(item.hodometro || 0).toLocaleString("pt-BR")} km
              </h4>
              <p style={{ margin: "0 0 8px" }}>
                {item.nomeCondutor || "Condutor"} · matrícula {item.matricula || "—"} · {formatarData(item.criadoEm)}
                {item.destino ? ` · destino ${item.destino}` : ""} · uso a serviço: {item.usoServico || "—"}
              </p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {item.fotoPath && (
                  <button type="button" className="outline-btn" onClick={() => abrirArquivo(item.fotoPath, `viagem-${item.placa}.jpg`)}>
                    Ver foto
                  </button>
                )}
                {item.latitude && item.longitude ? (
                  <a
                    className="outline-btn"
                    href={`https://www.openstreetmap.org/?mlat=${item.latitude}&mlon=${item.longitude}#map=16/${item.latitude}/${item.longitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Ver no mapa
                  </a>
                ) : (
                  <span>Sem localização capturada</span>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {tab === "pneus" && (
        <div className="panel">
          {!loading && dados.pneus.length === 0 && <p>Nenhum registro de pneu enviado pelo aplicativo até o momento.</p>}
          {dados.pneus.map((item) => (
            <article key={item.id} style={{ borderTop: "1px solid #d5dee9", padding: "12px 0" }}>
              <h4 style={{ margin: "0 0 6px" }}>
                {item.acao} · {item.placa} · {item.posicao}
              </h4>
              <p style={{ margin: 0 }}>
                {item.nomeCondutor || "Condutor"} · matrícula {item.matricula || "—"} · {formatarData(item.criadoEm)}
                {item.sulcoMm ? ` · sulco ${item.sulcoMm} mm` : ""}
                {item.pressaoPsi ? ` · pressão ${item.pressaoPsi} PSI` : ""}
                {item.hodometro ? ` · ${Number(item.hodometro).toLocaleString("pt-BR")} km` : ""}
                {item.observacoes ? ` · ${item.observacoes}` : ""}
              </p>
            </article>
          ))}
        </div>
      )}

      {tab === "documentos" && (
        <div className="panel">
          {!loading && dados.documentos.length === 0 && <p>Nenhum documento de veículo enviado pelo aplicativo até o momento.</p>}
          {dados.documentos.map((item) => (
            <article key={item.id} style={{ borderTop: "1px solid #d5dee9", padding: "12px 0" }}>
              <h4 style={{ margin: "0 0 6px" }}>
                {item.tipoDocumento} · {item.placa} · {item.status}
              </h4>
              <p style={{ margin: "0 0 8px" }}>
                {item.nomeCondutor || "Condutor"} · matrícula {item.matricula || "—"} · {formatarData(item.criadoEm)} · {item.nome}
              </p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="button" className="outline-btn" onClick={() => abrirArquivo(item.path, item.nome)}>
                  Baixar arquivo
                </button>
                <button type="button" className="solid-btn" disabled={busyId === item.id} onClick={() => atualizar("documentos_veiculo_mobile", item.id, { status: "Regular" }, "Documento aprovado na conferência.", `${item.tipoDocumento || ""} · placa ${item.placa || ""} · matrícula ${item.matricula || ""}`)}>
                  Aprovar conferência
                </button>
                <button type="button" className="outline-btn" disabled={busyId === item.id} onClick={() => atualizar("documentos_veiculo_mobile", item.id, { status: "Reprovado" }, "Documento reprovado na conferência.", `${item.tipoDocumento || ""} · placa ${item.placa || ""} · matrícula ${item.matricula || ""}`)}>
                  Reprovar
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
