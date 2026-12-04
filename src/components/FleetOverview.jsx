import { useCallback, useEffect, useMemo, useState } from "react";
import { collection, getCountFromServer, getDocs } from "firebase/firestore";
import { Activity, AlertTriangle, CarFront, ClipboardList, Database, Fuel, RefreshCw, Users, FileCheck2, Layers3 } from "lucide-react";

const SOURCES = [
  { id: "condutores_farol", label: "Condutores", description: "Cadastros de condutores", icon: Users },
  { id: "documentacao_veiculos", label: "Veículos", description: "Veículos e documentação / CRLV", icon: CarFront },
  { id: "multas_importadas", label: "Multas", description: "Multas importadas para controle", icon: AlertTriangle },
  { id: "fleet_cadastros", label: "Cadastros da gestão", description: "Abastecimento, alertas e bases auxiliares", icon: ClipboardList },
  { id: "fleet_operacoes", label: "Operações", description: "Lançamentos e movimentações operacionais", icon: Activity },
  { id: "publicConfig", label: "Configurações", description: "Documentos de parâmetros e configurações do sistema", icon: FileCheck2 }
];
const fmt = value => Number(value || 0).toLocaleString("pt-BR");

export default function FleetOverview({ db }) {
  const [counts, setCounts] = useState({});
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [updatedAt, setUpdatedAt] = useState(null);

  const load = useCallback(async () => {
    if (!db) { setError("Firebase não está configurado."); setLoading(false); return; }
    setLoading(true); setError("");
    try {
      const results = await Promise.all(SOURCES.map(async source => {
        const result = await getCountFromServer(collection(db, source.id));
        return [source.id, result.data().count];
      }));
      const fleetSnapshot = await getDocs(collection(db, "fleet_cadastros"));
      const grouped = new Map();
      fleetSnapshot.docs.forEach(snapshot => {
        const data = snapshot.data();
        const category = String(data.categoria || data.tipo || "Sem categoria").trim() || "Sem categoria";
        grouped.set(category, (grouped.get(category) || 0) + 1);
      });
      setCounts(Object.fromEntries(results));
      setCategories([...grouped.entries()].map(([name, count]) => ({ name, count })).sort((a,b) => b.count-a.count));
      setUpdatedAt(new Date());
    } catch (e) {
      console.error("Falha ao consolidar dados do Firestore:", e);
      setError("Não foi possível consultar todas as coleções. Verifique as regras de leitura do Firestore.");
    } finally { setLoading(false); }
  }, [db]);

  useEffect(() => { load(); }, [load]);
  const total = useMemo(() => Object.values(counts).reduce((sum, value) => sum + Number(value || 0), 0), [counts]);

  return <section className="fleet-overview">
    <div className="overview-intro">
      <div><div className="overview-eyebrow"><Database size={15}/> VISIBILIDADE · GESTÃO DE FROTA</div>
        <h2>Visão geral dos dados</h2>
        <p>Consolidado quantitativo dos registros armazenados no Firestore. Esta tela é somente para consulta.</p>
      </div>
      <button className="overview-refresh" onClick={load} disabled={loading}><RefreshCw size={15} className={loading ? "overview-spin" : ""}/>{loading ? "Atualizando…" : "Atualizar dados"}</button>
    </div>
    {error && <div className="overview-error"><AlertTriangle size={17}/>{error}</div>}
    <div className="overview-total">
      <div className="overview-total-icon"><Layers3 size={22}/></div>
      <div><span>TOTAL DE REGISTROS NAS COLEÇÕES MAPEADAS</span><strong>{loading && !Object.keys(counts).length ? "—" : fmt(total)}</strong><small>Somatório das seis coleções consultadas</small></div>
      <div className="overview-total-status">{loading ? "Consultando Firestore" : updatedAt ? "Dados atualizados" : "Aguardando consulta"}</div>
    </div>
    <div className="overview-grid">
      {SOURCES.map(source => { const Icon = source.icon; return <article className="overview-card" key={source.id}>
        <div className="overview-card-top"><span className="overview-card-icon"><Icon size={18}/></span><small>{source.id}</small></div>
        <h3>{source.label}</h3><strong>{loading && counts[source.id] === undefined ? "—" : fmt(counts[source.id])}</strong>
        <p>{source.description}</p>
      </article>; })}
    </div>
    <section className="overview-breakdown">
      <div className="overview-breakdown-heading"><div><h3>Composição dos cadastros da gestão</h3><p>Distribuição por categoria encontrada em <code>fleet_cadastros</code>.</p></div><span>{fmt(counts.fleet_cadastros)} registros</span></div>
      {loading && !categories.length ? <p className="overview-empty">Carregando categorias…</p> : categories.length ? <div className="overview-category-list">
        {categories.map(item => <div className="overview-category" key={item.name}><div><span>{item.name}</span><b>{fmt(item.count)}</b></div><div className="overview-bar"><i style={{width: (counts.fleet_cadastros ? item.count / counts.fleet_cadastros * 100 : 0) + "%"}}/></div></div>)}
      </div> : <p className="overview-empty">Nenhum cadastro encontrado nesta coleção.</p>}
    </section>
    <div className="overview-footnote"><FileCheck2 size={14}/><span>Consulta somente quantitativa: nenhum cadastro é alterado ou excluído. Atualizado em: {updatedAt ? updatedAt.toLocaleString("pt-BR") : "—"}.</span></div>
  </section>;
}
