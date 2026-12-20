import { useEffect, useMemo, useState } from "react";
import { collection, limit, onSnapshot, orderBy, query } from "firebase/firestore";
import { History, RefreshCw, Search } from "lucide-react";
import { db } from "../services/firebase";

// Auditoria: quem fez o quê. Trilha append-only da coleção 'auditoria'
// ({acao, entidade, entidadeId, detalhe, usuario, criadoEm, criadoEmLocal}),
// gravada nas ações críticas do ADM. Aqui é só consulta: os 200 registros
// mais recentes, com busca e filtro por entidade.

const norm = (v) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

function fmtDataHora(row) {
  const d = row.criadoEm?.toDate
    ? row.criadoEm.toDate()
    : row.criadoEmLocal
      ? new Date(row.criadoEmLocal)
      : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "—";
}

export default function AuditoriaGestao({ canEdit, user }) {
  const [registros, setRegistros] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [busca, setBusca] = useState("");
  const [entidade, setEntidade] = useState("todas");
  const [recarregar, setRecarregar] = useState(0);

  useEffect(() => {
    if (!db) {
      setCarregando(false);
      setErro("Firebase não configurado neste ambiente.");
      return undefined;
    }
    setCarregando(true);
    const cancelar = onSnapshot(
      query(collection(db, "auditoria"), orderBy("criadoEm", "desc"), limit(1000)),
      (snap) => {
        setRegistros(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        setCarregando(false);
        setErro("");
      },
      () => {
        setCarregando(false);
        setErro("Não foi possível consultar a auditoria. Verifique a conexão e tente atualizar.");
      },
    );
    return cancelar;
  }, [recarregar]);

  const entidades = useMemo(
    () => [...new Set(registros.map((r) => r.entidade).filter(Boolean))].sort(),
    [registros],
  );

  const visiveis = useMemo(() => {
    const termo = norm(busca).trim();
    return registros.filter((r) => {
      if (entidade !== "todas" && r.entidade !== entidade) return false;
      if (!termo) return true;
      const texto = norm([r.usuario, r.acao, r.entidade, r.entidadeId, r.detalhe].join(" "));
      return termo.split(/\s+/).every((parte) => texto.includes(parte));
    });
  }, [registros, busca, entidade]);

  return (
    <section className="fleet-page">
      <div className="fleet-toolbar">
        <div>
          <span className="fleet-kicker">
            <History size={15} /> AUDITORIA
          </span>
          <h2>Quem fez o quê</h2>
          <p>
            Registro de quem fez cada alteração importante no sistema — aprovações, conferências
            e mudanças de etapa, com o login de quem fez e quando.
          </p>
        </div>
        <button className="fleet-refresh" type="button" onClick={() => setRecarregar((n) => n + 1)}>
          <RefreshCw size={14} /> Atualizar
        </button>
      </div>

      {!canEdit && (
        <div className="panel">
          <p>Entre com uma conta ADM para consultar a auditoria.</p>
        </div>
      )}

      <div className="panel">
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "end" }}>
          <label style={{ display: "grid", gap: 4, fontSize: 13, flex: "1 1 260px" }}>
            <span>
              <Search size={13} /> Buscar por login, ação ou detalhe
            </span>
            <input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Ex.: rafael@eixo.com, aprovou reserva, placa…"
              aria-label="Buscar na auditoria"
            />
          </label>
          <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
            <span>Tipo de registro</span>
            <select value={entidade} onChange={(e) => setEntidade(e.target.value)} aria-label="Filtrar por tipo de registro">
              <option value="todas">Todos</option>
              {entidades.map((e) => (
                <option key={e} value={e}>
                  {e}
                </option>
              ))}
            </select>
          </label>
        </div>

        {erro && (
          <p role="status" style={{ marginTop: 12 }}>
            {erro}
          </p>
        )}

        {carregando ? (
          <p style={{ marginTop: 16 }}>Carregando registros de auditoria…</p>
        ) : registros.length === 0 ? (
          <p style={{ marginTop: 16 }}>
            Ainda não há registros de auditoria. Assim que alguém aprovar uma reserva, conferir
            um documento ou avançar uma multa, a alteração aparece aqui com o login de quem fez.
          </p>
        ) : visiveis.length === 0 ? (
          <p style={{ marginTop: 16 }}>
            Nenhum registro encontrado para essa busca nos 200 mais recentes. Tente outro termo
            ou limpe o filtro.
          </p>
        ) : (
          <>
            <p style={{ marginTop: 16, fontSize: 13 }}>
              Mostrando {visiveis.length} de {registros.length} registros mais recentes
              {user?.email ? ` · você está como ${user.email}` : ""}.
            </p>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Data e hora</th>
                    <th>Quem fez (login)</th>
                    <th>Ação</th>
                    <th>Registro</th>
                    <th>Detalhe</th>
                  </tr>
                </thead>
                <tbody>
                  {visiveis.map((r) => (
                    <tr key={r.id}>
                      <td>{fmtDataHora(r)}</td>
                      <td>{r.usuario || "—"}</td>
                      <td>{r.acao || "—"}</td>
                      <td>
                        {r.entidade || "—"}
                        {r.entidadeId ? ` · ${r.entidadeId}` : ""}
                      </td>
                      <td>{r.detalhe || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
