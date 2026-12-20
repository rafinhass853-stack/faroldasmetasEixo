import { useEffect, useMemo, useState } from "react";
import {
  addDoc,
  collection,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  where,
} from "firebase/firestore";
import { BellRing, History, RefreshCw, Search, Smartphone, Users, X } from "lucide-react";
import { db } from "../services/firebase";
import { registrarAuditoria } from "../utils/auditoria";
import {
  MODELOS_ALERTA,
  montarRoster,
  resumirAcessos,
  rotuloStatusAlerta,
  rotuloTipoAcesso,
  timestampParaMs,
  validarAlerta,
} from "../utils/acessosApp";

// Painel "Acessos ao app": quem está no app agora (heartbeat de 2 min,
// online = sinal de menos de 3 min), histórico de logins/aberturas/
// saídas e o toque personalizado da equipe de Frotas. O alerta toca no
// celular do condutor (tela cheia + vibração; push se o app estiver
// fechado) e o ADM acompanha enviado → visto → confirmado.
// Leituras limitadas: 200 sessões, 200 acessos, 200 alertas e os
// primeiros 200 condutores do cadastro (busca direcionada por
// matrícula/nome encontra quem ficou fora dessa primeira página).

const norm = (v) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

function fmtDataHora(valor) {
  const ms = timestampParaMs(valor);
  return ms
    ? new Date(ms).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";
}

function fmtRelativo(valor, agora) {
  const ms = timestampParaMs(valor);
  if (!ms) return "nunca";
  const diff = Math.max(0, agora - ms);
  if (diff < 60 * 1000) return "agora há pouco";
  if (diff < 60 * 60 * 1000) return `há ${Math.floor(diff / 60000)} min`;
  if (diff < 24 * 60 * 60 * 1000) return `há ${Math.floor(diff / 3600000)} h`;
  return `há ${Math.floor(diff / 86400000)} dia(s)`;
}

function rotuloPush(alerta) {
  if (alerta.pushStatus === "nao_enviado_online") return "Tocando no app (condutor online)";
  if (alerta.pushStatus === "enviado") return "Notificação enviada (condutor offline)";
  if (alerta.pushStatus === "sem_token") return "Sem token de notificação neste aparelho";
  if (alerta.pushStatus === "erro") return "Falha ao enviar a notificação";
  return "Aguardando envio da notificação";
}

export default function AcessosAppGestao({ canEdit, user }) {
  const [sessoes, setSessoes] = useState([]);
  const [acessos, setAcessos] = useState([]);
  const [alertas, setAlertas] = useState([]);
  const [condutores, setCondutores] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [busca, setBusca] = useState("");
  const [filtroAcesso, setFiltroAcesso] = useState("todos");
  const [agora, setAgora] = useState(Date.now());
  const [recarregar, setRecarregar] = useState(0);

  const [selecionado, setSelecionado] = useState(null);
  const [titulo, setTitulo] = useState("Chamada da equipe de Frotas");
  const [mensagem, setMensagem] = useState(MODELOS_ALERTA[0]);
  const [confirmando, setConfirmando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [feedback, setFeedback] = useState("");

  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!db) {
      setCarregando(false);
      setErro("Firebase não configurado neste ambiente.");
      return undefined;
    }
    setCarregando(true);
    const falhas = [];
    const aoFalhar = (rotulo) => () => {
      falhas.push(rotulo);
      setErro(`Não foi possível consultar ${falhas.join(", ")}. Verifique a conexão e tente atualizar.`);
      setCarregando(false);
    };
    const cancelar = [
      onSnapshot(
        query(collection(db, "sessoes_app"), orderBy("ultimoHeartbeat", "desc"), limit(1000)),
        (snap) => {
          setSessoes(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
          setCarregando(false);
        },
        aoFalhar("as sessões do app"),
      ),
      onSnapshot(
        query(collection(db, "acessos_app"), orderBy("criadoEm", "desc"), limit(1000)),
        (snap) => setAcessos(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
        aoFalhar("o histórico de acessos"),
      ),
      onSnapshot(
        query(collection(db, "alertas_condutor"), orderBy("criadoEm", "desc"), limit(1000)),
        (snap) => setAlertas(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
        aoFalhar("os alertas enviados"),
      ),
    ];
    getDocs(query(collection(db, "condutores"), orderBy("Nome"), limit(1000)))
      .then((snap) => setCondutores(snap.docs.map((d) => ({ id: d.id, ...d.data() }))))
      .catch(aoFalhar("o cadastro de condutores"));
    return () => cancelar.forEach((fn) => fn());
  }, [recarregar]);

  const roster = useMemo(
    () => montarRoster({ condutores, sessoes, acessos, agora }),
    [condutores, sessoes, acessos, agora],
  );
  const resumo = useMemo(
    () => resumirAcessos({ roster, acessos, alertas, agora }),
    [roster, acessos, alertas, agora],
  );

  const rosterVisivel = useMemo(() => {
    const termo = norm(busca).trim();
    if (!termo) return roster;
    return roster.filter((r) =>
      norm(`${r.nome} ${r.matricula}`).includes(termo),
    );
  }, [roster, busca]);

  const acessosVisiveis = useMemo(() => {
    const termo = norm(busca).trim();
    return acessos.filter((a) => {
      if (filtroAcesso !== "todos" && a.tipo !== filtroAcesso) return false;
      if (!termo) return true;
      return norm(`${a.nome} ${a.matricula}`).includes(termo);
    });
  }, [acessos, busca, filtroAcesso]);

  // Busca direcionada: matrícula exata ou começo do nome, para achar e
  // tocar para condutor fora dos primeiros 200 do cadastro carregado.
  async function buscarCondutorDirecionado() {
    const termo = busca.trim();
    if (!termo || !db) return;
    try {
      const consultas = [
        getDocs(query(collection(db, "condutores"), where("Matrícula", "==", termo), limit(5))),
        getDocs(
          query(
            collection(db, "condutores"),
            where("Nome", ">=", termo),
            where("Nome", "<=", `${termo}\uf8ff`),
            limit(20),
          ),
        ),
      ];
      const snaps = await Promise.all(consultas);
      const encontrados = snaps.flatMap((snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      if (!encontrados.length) {
        setFeedback(`Nenhum condutor encontrado para “${termo}” no cadastro.`);
        return;
      }
      setCondutores((antes) => {
        const ids = new Set(antes.map((c) => c.id));
        return [...antes, ...encontrados.filter((c) => !ids.has(c.id))];
      });
      setFeedback(`${encontrados.length} condutor(es) encontrado(s) e incluído(s) na lista.`);
    } catch {
      setFeedback("Não foi possível buscar no cadastro agora. Tente novamente.");
    }
  }

  function prepararToque(linha) {
    setSelecionado(linha);
    setFeedback("");
    setConfirmando(false);
  }

  async function enviarAlerta() {
    const validacao = validarAlerta({ driverId: selecionado?.driverId, mensagem });
    if (!validacao.ok) {
      setFeedback(validacao.erro);
      setConfirmando(false);
      return;
    }
    setEnviando(true);
    setFeedback("");
    try {
      const ref = await addDoc(collection(db, "alertas_condutor"), {
        driverId: selecionado.driverId,
        matricula: String(selecionado.matricula || ""),
        nomeCondutor: String(selecionado.nome || ""),
        titulo: String(titulo || "Chamada da equipe de Frotas").trim().slice(0, 80),
        mensagem: validacao.mensagem,
        criadoPor: user?.email || "",
        criadoEm: serverTimestamp(),
        status: "enviado",
      });
      await registrarAuditoria({
        user,
        acao: "Enviou alerta/toque pelo app",
        entidade: "alertas_condutor",
        entidadeId: ref.id,
        detalhe: `${selecionado.nome} · matrícula ${selecionado.matricula || "—"} · ${validacao.mensagem}`,
      });
      setFeedback(
        selecionado.online
          ? `Toque enviado para ${selecionado.nome}: o celular está no app e a chamada abre na tela dele agora.`
          : `Toque enviado para ${selecionado.nome}: ele não está no app agora, então vai a notificação para o celular (se o aparelho já registrou o token) e a chamada aparece ao abrir o app.`,
      );
      setConfirmando(false);
    } catch {
      setFeedback("Não foi possível enviar o toque. Verifique a conexão e tente novamente.");
    } finally {
      setEnviando(false);
    }
  }

  const kpis = [
    ["Online agora", resumo.onlineAgora, "heartbeat de menos de 3 min"],
    ["Acessaram hoje", resumo.acessaramHoje, "condutores distintos nos 200 acessos recentes"],
    ["Nunca acessaram", resumo.nuncaAcessaram, "entre os condutores carregados nesta tela"],
    ["Alertas pendentes", resumo.alertasPendentes, "enviados e ainda não confirmados"],
  ];

  return (
    <section className="fleet-page">
      <div className="fleet-toolbar">
        <div>
          <span className="fleet-kicker">
            <Smartphone size={15} /> APP DO CONDUTOR
          </span>
          <h2>Acessos ao app e toque da equipe de Frotas</h2>
          <p>
            Veja quem está no app agora, o histórico de logins e envie uma chamada personalizada:
            o celular do condutor toca com a sua mensagem até ele confirmar.
          </p>
        </div>
        <button className="fleet-refresh" type="button" onClick={() => setRecarregar((n) => n + 1)}>
          <RefreshCw size={14} /> Atualizar
        </button>
      </div>

      {!canEdit && (
        <div className="panel">
          <p>Entre com uma conta ADM para consultar os acessos e enviar toques.</p>
        </div>
      )}

      <div className="summary-grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))" }}>
        {kpis.map(([rotulo, valor, detalhe]) => (
          <article className="summary-card" key={rotulo}>
            <span>{rotulo.toUpperCase()}</span>
            <strong>{valor}</strong>
            <small>{detalhe}</small>
          </article>
        ))}
      </div>

      <div className="panel">
        <div className="section-title">
          <div>
            <h2>
              <Users size={16} /> Quem está no app
            </h2>
            <p>
              Online = app aberto com sinal de menos de 3 minutos. Lista com os primeiros 200
              condutores do cadastro e as 200 sessões mais recentes; use a busca direcionada
              para achar quem ficou fora.
            </p>
          </div>
        </div>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "end" }}>
          <label style={{ display: "grid", gap: 4, fontSize: 13, flex: "1 1 280px" }}>
            <span>
              <Search size={13} /> Buscar por nome ou matrícula
            </span>
            <input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Ex.: Rafael, 7964…"
              aria-label="Buscar condutor"
            />
          </label>
          <button className="outline-btn" type="button" onClick={buscarCondutorDirecionado} disabled={!busca.trim()}>
            Buscar no cadastro
          </button>
        </div>

        {erro && (
          <p role="status" style={{ marginTop: 12 }}>
            {erro}
          </p>
        )}
        {feedback && (
          <p className="feedback" role="status" style={{ marginTop: 12 }}>
            {feedback}
          </p>
        )}

        {carregando ? (
          <p style={{ marginTop: 16 }}>Carregando acessos do app…</p>
        ) : rosterVisivel.length === 0 ? (
          <p style={{ marginTop: 16 }}>
            Nenhum condutor nesta lista ainda. Assim que alguém entrar no app novo, a sessão
            aparece aqui; para tocar para quem nunca acessou, busque a matrícula no cadastro.
          </p>
        ) : (
          <div className="table-scroll" style={{ marginTop: 16 }}>
            <table>
              <thead>
                <tr>
                  <th>Situação</th>
                  <th>Condutor</th>
                  <th>Matrícula</th>
                  <th>Último acesso</th>
                  <th>Último sinal do app</th>
                  <th>Aparelho</th>
                  <th>Chamada</th>
                </tr>
              </thead>
              <tbody>
                {rosterVisivel.map((linha) => (
                  <tr key={linha.driverId}>
                    <td>
                      <span
                        aria-hidden="true"
                        style={{
                          display: "inline-block",
                          width: 10,
                          height: 10,
                          borderRadius: "50%",
                          marginRight: 7,
                          background: linha.online ? "#12b76a" : linha.nuncaAcessou ? "#d0d5dd" : "#f79009",
                        }}
                      />
                      {linha.online ? "Online agora" : linha.nuncaAcessou ? "Nunca acessou" : "Offline"}
                    </td>
                    <td>{linha.nome}</td>
                    <td>{linha.matricula || "—"}</td>
                    <td>
                      {linha.ultimoAcessoEm
                        ? `${fmtDataHora(linha.ultimoAcessoEm)} (${fmtRelativo(linha.ultimoAcessoEm, agora)})`
                        : "—"}
                      {linha.ultimoTipoAcesso ? ` · ${rotuloTipoAcesso(linha.ultimoTipoAcesso)}` : ""}
                    </td>
                    <td>{linha.ultimoHeartbeatEm ? fmtRelativo(linha.ultimoHeartbeatEm, agora) : "—"}</td>
                    <td>
                      {linha.plataforma || "—"}
                      {linha.temPushToken ? " · notificação ativa" : ""}
                    </td>
                    <td>
                      <button className="solid-btn" type="button" disabled={!canEdit} onClick={() => prepararToque(linha)}>
                        <BellRing size={14} /> Tocar no app
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selecionado && (
        <div className="panel" aria-label="Enviar toque personalizado">
          <div className="section-title">
            <div>
              <h2>
                <BellRing size={16} /> Tocar para {selecionado.nome}
              </h2>
              <p>
                Matrícula {selecionado.matricula || "—"} ·{" "}
                {selecionado.online
                  ? "está no app agora: a chamada abre em tela cheia com vibração, sem notificação duplicada."
                  : "não está no app agora: vai notificação para o celular e a chamada aparece ao abrir o app."}
              </p>
            </div>
            <button className="outline-btn" type="button" onClick={() => setSelecionado(null)}>
              <X size={14} /> Fechar
            </button>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
            {MODELOS_ALERTA.map((modelo) => (
              <button
                key={modelo}
                type="button"
                className={mensagem === modelo ? "solid-btn" : "outline-btn"}
                onClick={() => setMensagem(modelo)}
              >
                {modelo}
              </button>
            ))}
          </div>

          <label className="field">
            <span>Título da chamada</span>
            <input value={titulo} maxLength={80} onChange={(e) => setTitulo(e.target.value)} />
          </label>
          <label className="field">
            <span>Mensagem personalizada ({mensagem.trim().length}/500)</span>
            <textarea
              value={mensagem}
              maxLength={500}
              onChange={(e) => setMensagem(e.target.value)}
              placeholder="Ex.: Preciso que você entre em contato imediatamente com o time de Frotas."
            />
          </label>

          {!confirmando ? (
            <button
              className="solid-btn"
              type="button"
              disabled={!canEdit || enviando || !mensagem.trim()}
              onClick={() => setConfirmando(true)}
            >
              <BellRing size={15} /> Revisar e tocar
            </button>
          ) : (
            <div className="feedback" role="alertdialog" aria-label="Confirmar envio do toque">
              <p style={{ marginTop: 0 }}>
                Confirmar o toque para <b>{selecionado.nome}</b> (matrícula{" "}
                {selecionado.matricula || "—"}) com a mensagem:
              </p>
              <p>
                <b>“{mensagem.trim()}”</b>
              </p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button className="solid-btn" type="button" disabled={enviando} onClick={enviarAlerta}>
                  {enviando ? "Tocando…" : "Confirmar e tocar agora"}
                </button>
                <button className="outline-btn" type="button" disabled={enviando} onClick={() => setConfirmando(false)}>
                  Voltar e editar
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="panel">
        <div className="section-title">
          <div>
            <h2>
              <BellRing size={16} /> Alertas enviados
            </h2>
            <p>Status de cada toque: enviado, visto e confirmado pelo condutor, com horários.</p>
          </div>
        </div>
        {alertas.length === 0 ? (
          <p>Nenhum alerta enviado ainda. Use “Tocar no app” na lista de condutores.</p>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Enviado em</th>
                  <th>Condutor</th>
                  <th>Mensagem</th>
                  <th>Status</th>
                  <th>Entrega</th>
                  <th>Visto em</th>
                  <th>Confirmado em</th>
                  <th>Quem enviou</th>
                </tr>
              </thead>
              <tbody>
                {alertas.map((alerta) => (
                  <tr key={alerta.id}>
                    <td>{fmtDataHora(alerta.criadoEm)}</td>
                    <td>
                      {alerta.nomeCondutor || "—"}
                      {alerta.matricula ? ` · ${alerta.matricula}` : ""}
                    </td>
                    <td style={{ whiteSpace: "normal", minWidth: 220 }}>{alerta.mensagem}</td>
                    <td>{rotuloStatusAlerta(alerta.status)}{alerta.resposta ? <div style={{ fontWeight: 700 }}>Resposta: {alerta.resposta}</div> : null}</td>
                    <td>{rotuloPush(alerta)}</td>
                    <td>{fmtDataHora(alerta.vistoEm)}</td>
                    <td>{fmtDataHora(alerta.confirmadoEm)}</td>
                    <td>{alerta.criadoPor || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="panel">
        <div className="section-title">
          <div>
            <h2>
              <History size={16} /> Histórico de logins
            </h2>
            <p>Os 200 acessos mais recentes ao app: login, abertura com sessão já ativa e saída.</p>
          </div>
          <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
            <span>Tipo de acesso</span>
            <select value={filtroAcesso} onChange={(e) => setFiltroAcesso(e.target.value)} aria-label="Filtrar tipo de acesso">
              <option value="todos">Todos</option>
              <option value="login">Login</option>
              <option value="abertura">Abertura do app</option>
              <option value="logout">Saiu do app</option>
            </select>
          </label>
        </div>
        {acessosVisiveis.length === 0 ? (
          <p>
            Nenhum acesso registrado ainda nesta consulta. O histórico começa quando os
            condutores abrirem o app novo.
          </p>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Data e hora</th>
                  <th>Condutor</th>
                  <th>Matrícula</th>
                  <th>Acesso</th>
                  <th>Aparelho</th>
                </tr>
              </thead>
              <tbody>
                {acessosVisiveis.map((acesso) => (
                  <tr key={acesso.id}>
                    <td>{fmtDataHora(acesso.criadoEm)}</td>
                    <td>{acesso.nome || "—"}</td>
                    <td>{acesso.matricula || "—"}</td>
                    <td>{rotuloTipoAcesso(acesso.tipo)}</td>
                    <td>
                      {acesso.plataforma || "—"}
                      {acesso.versaoSistema ? ` ${acesso.versaoSistema}` : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
