import { useMemo, useState } from "react";
import { ArrowRight, CarFront, CheckCircle2, ClipboardCheck, Gauge, MapPin, Radar, Search, ShieldAlert, Target, Users, Wrench } from "lucide-react";

const groups = [
  { id: "gestao", label: "Gestão de Frotas", description: "Cadastros e gestão operacional.", icon: CarFront, tone: "blue", items: [["Objetivos","objetivo",Target,"Metas do ciclo"],["Equipe","equipe",Users,"Gestão da equipe"],["Veículos","checklist:veiculo",CarFront,"Cadastro e documentação CRLV"],["Multas","checklist:multas",ShieldAlert,"Infrações e prazos"],["Condutores","condutores",Users,"Cadastro e conformidade"],["Bases Operacionais EIXO","bases_operacionais",MapPin,"Mapa e cercas geográficas"],["Monitoramento em Tempo Real","monitoramento_tempo_real",Radar,"Bases e cercas no mapa ao vivo"]] },
  { id: "manutencao", label: "Gestão de Manutenção", description: "Preventiva (PPCM) e corretiva — OS, disponibilidade e histórico.", icon: Wrench, tone: "amber", items: [["Manutenção", "checklist:manutencao", Wrench, "Preventiva, corretiva e prazos"], ["Checklists", "checklist:checklist", ClipboardCheck, "Inspeções e não conformidades"], ["Pneus", "checklist:pneus", Target, "Controle e histórico operacional"]] },
  { id: "operacao", label: "Operação e abastecimento", description: "Abastecimento e execução diária da frota.", icon: Gauge, tone: "green", items: [["Abastecimento", "abastecimento:paineis:painel_abastecimento", Gauge, "Volume, valor e transações"]] }
];
const normalize = value => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();


export default function HomeHub({ onNavigate }) {
  const [search, setSearch] = useState("");
  const [activeGroup, setActiveGroup] = useState("todos");
  const filteredGroups = useMemo(() => groups.map(group => ({ ...group, items: group.items.filter(([name, route, Icon, description]) => normalize(`${name} ${description}`).includes(normalize(search))) })).filter(group => activeGroup === "todos" || group.id === activeGroup), [activeGroup, search]);
  return <main className="home-dashboard">
    <section className="home-workspace-head"><div><span className="home-section-kicker">CENTRAL DE TRABALHO</span><h2>Por onde você quer começar?</h2><p>Selecione um módulo ou pesquise uma rotina de negócio.</p></div><label className="home-search"><Search size={18}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Buscar módulo..."/></label></section>
    <nav className="home-filters" aria-label="Filtrar módulos"><button className={activeGroup === "todos" ? "active" : ""} onClick={() => setActiveGroup("todos")}>Todos os módulos</button>{groups.map(group => <button key={group.id} className={activeGroup === group.id ? "active" : ""} onClick={() => setActiveGroup(group.id)}><group.icon size={15}/>{group.label}</button>)}</nav>
    <section className="home-module-grid">{filteredGroups.map(group => <article className={`home-module-section ${group.tone}`} key={group.id}><div className="home-module-heading"><span className="home-module-icon"><group.icon size={19}/></span><div><h3>{group.label}</h3><p>{group.description}</p></div><span className="home-module-count">{group.items.length} módulos</span></div><div className="home-module-cards">{group.items.map(([name, route, Icon, description]) => <button className="home-module-card" key={name} onClick={() => onNavigate(route)}><span className="home-card-icon"><Icon size={19}/></span><span><b>{name}</b><small>{description}</small></span><ArrowRight size={16}/></button>)}</div></article>)}</section>
    <footer className="home-dashboard-footer"><span><CheckCircle2 size={14}/> Dados apresentados conforme a base carregada</span><span>ERP DE FROTAS · EIXO SP</span></footer>
  </main>;
}
