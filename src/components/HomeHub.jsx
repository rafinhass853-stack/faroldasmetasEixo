import { useEffect, useMemo, useState } from "react";
import { collection, getDocs } from "firebase/firestore";
import { Activity, ArrowRight, Bell, Bus, CarFront, ClipboardCheck, Clock3, CreditCard, FileText, Fuel, Gauge, HardHat, LayoutGrid, Map, Search, Settings, ShieldAlert, Star, UserPlus, Users, Wrench, Wallet, Route, CircleDollarSign, Package, ListTodo, CalendarClock, SlidersHorizontal, Home, X } from "lucide-react";
import { db } from "../services/firebase";

const modules = [
 ["Abastecimento","abastecimento:paineis:painel_abastecimento",Fuel,"Combustível, cartões e bombas"],
 ["Alertas","alertas:listas:base_gestao",Bell,"Bases e distribuição de alertas"],
 ["Cadastro","condutores",FileText,"Cadastros e dados mestres"],
 ["Checklist","checklist:condutor",ClipboardCheck,"Rotinas e conferências"],
 ["Compartilhamento Veículo Pool","checklist:compartilhamento_veiculo_pool",Bus,"Disponibilidade e uso compartilhado","NOVO"],
 ["Condutor","condutores",Users,"Cadastro e auditoria de condutores"],
 ["Configuração","equipe",Settings,"Parâmetros e equipe"],
 ["Desconto","checklist:desconto",CircleDollarSign,"Descontos e lançamentos"],
 ["Despesas","checklist:despesas",Wallet,"Despesas operacionais"],
 ["Equipamento Veículo","checklist:equipamento_veiculo",Package,"Equipamentos e dispositivos"],
 ["Manutenção","checklist:manutencao",Wrench,"Preventiva, corretiva e ordens de serviço"],
 ["Medição Faturamento","checklist:medicao_faturamento",FileText,"Medições e conferência"],
 ["Multas","dashboard",ShieldAlert,"Controle e acompanhamento"],
 ["Orçamento Veículo","checklist:orcamento_veiculos",CircleDollarSign,"Planejamento de custos"],
 ["Pedágio","checklist:pedagio",CreditCard,"Passagens e cobranças"],
 ["Pneus","checklist:pneus",CarFront,"Controle e movimentação"],
 ["Roteirização","checklist:roteirizacao",Route,"Planejamento de rotas"],
 ["Solicitações","checklist:solicitacoes",ListTodo,"Solicitações operacionais"],
 ["Tarefa","checklist:tarefa",CalendarClock,"Prazos e responsáveis"],
 ["Telemetria","checklist:telemetria",Gauge,"Monitoramento e eventos da frota","NOVO"],
 ["Veículo","checklist:veiculo",CarFront,"Cadastro e documentação"]
];
const recent = [
 ["Home","dashboard",Home],["Novo Condutor","condutores",UserPlus],
 ["Cadastrar Novos Condutores em Lote","condutores",Users],
 ["Condutores","condutores",Users],["Alterar/Cadastrar Dados Condutor em Lote","condutores",SlidersHorizontal]
];
const norm = v => String(v ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim();

export default function HomeHub({canEdit,user,globalSearch="",recordsCount,vehicleCount,crlvCount,onNavigate,onLogin}) {
 const [driverTerm,setDriverTerm]=useState("");
 const [featureTerm,setFeatureTerm]=useState("");
 const [drivers,setDrivers]=useState([]);
 const [driverBusy,setDriverBusy]=useState(false);
 const [favorites,setFavorites]=useState(()=>{try{return JSON.parse(window.localStorage.getItem("farol-favorites")||'["Abastecimento","Condutores","Multas","Veículo"]')}catch{return ["Abastecimento","Condutores","Multas","Veículo"]}});
 const [showDriverResults,setShowDriverResults]=useState(false);
 useEffect(()=>{let alive=true;if(!canEdit||!db)return;setDriverBusy(true);getDocs(collection(db,"condutores_farol")).then(s=>{if(alive)setDrivers(s.docs.map(d=>({id:d.id,...d.data()})));}).catch(()=>{}).finally(()=>{if(alive)setDriverBusy(false);});return()=>{alive=false};},[canEdit]);
 useEffect(()=>{try{window.localStorage.setItem("farol-favorites",JSON.stringify(favorites))}catch{}},[favorites]);
 useEffect(()=>{if(globalSearch){setDriverTerm(globalSearch);setShowDriverResults(globalSearch.trim().length>=2)}},[globalSearch]);
 const matchedDrivers=useMemo(()=>{const q=norm(driverTerm);if(q.length<2)return[];return drivers.filter(d=>{const fields=[d.nome,d.Nome,d.condutor,d.name,d.matricula,d.Matrícula,d.cpf,d.CPF,d.email,d.Email,d.id];return norm(fields.join(" ")).includes(q)}).slice(0,8)},[drivers,driverTerm]);
 const visibleModules=useMemo(()=>modules.filter(m=>norm(m[0]+" "+m[3]).includes(norm(featureTerm))),[featureTerm]);
 const favoriteModules=modules.filter(m=>favorites.includes(m[0]));
 const toggleFavorite=name=>setFavorites(old=>old.includes(name)?old.filter(x=>x!==name):[...old,name]);
 return <div className="home-hub">
  <section className="home-welcome"><div><span className="home-kicker"><Activity size={14}/> CENTRAL DE GESTÃO INTEGRADA</span><h1>Gestão de Frotas</h1><p>Visão centralizada da operação, cadastros e indicadores da frota EIXO SP.</p></div><div className="home-kpis"><div><small>Veículos cadastrados</small><b>{Number(vehicleCount||0).toLocaleString("pt-BR")}</b></div><div><small>CRLVs anexados</small><b>{Number(crlvCount||0).toLocaleString("pt-BR")}</b></div><div><small>Multas importadas</small><b>{Number(recordsCount||0).toLocaleString("pt-BR")}</b></div></div></section>
  <section className="home-search-row">
   <div className="quick-driver-search"><label><Search size={17}/><input value={driverTerm} onFocus={()=>setShowDriverResults(true)} onChange={e=>{setDriverTerm(e.target.value);setShowDriverResults(true)}} placeholder="Buscar condutor por nome, matrícula, CPF, e-mail ou ID"/></label>{showDriverResults&&driverTerm.length>=2&&<div className="driver-search-results">{!canEdit?<p>Entre com uma conta autorizada para pesquisar a base de condutores.</p>:driverBusy?<p>Consultando condutores…</p>:matchedDrivers.length?matchedDrivers.map((d,i)=><button key={d.id||i} onClick={()=>{onNavigate("condutores");setShowDriverResults(false)}}><b>{d.nome||d.Nome||d.condutor||d.name||"Condutor"}</b><small>{d.matricula||d.Matrícula||d.cpf||d.CPF||d.email||d.Email||d.id}</small></button>):<p>Nenhum condutor encontrado para essa busca.</p>}</div>}</div>
   <label className="feature-search"><Search size={17}/><input value={featureTerm} onChange={e=>setFeatureTerm(e.target.value)} placeholder="Buscar funcionalidades ou módulos…"/></label>
  </section>
  <section className="shortcuts-section"><div className="home-section-title"><div><Activity size={17}/><h2>Atalhos rápidos</h2></div><span>ACESSO OPERACIONAL</span></div><div className="shortcut-grid">
   {[["Postos em funcionamento","abastecimento:paineis:painel_abastecimento","⛽"],["Compensação de emissões","objetivo","♧"],["Pesquisar Postos","abastecimento:paineis:painel_abastecimento","⌕"],["Roteirizador","checklist:roteirizacao","➤"],["Veículo Temporário","checklist:veiculo","▣"],["Veículo","checklist:veiculo","▤"],["Alteração de Limite","alertas:listas:base_gestao","↕"],["Editar acessos","equipe","⚙"]].map(([label,route,symbol])=><button key={label} onClick={()=>onNavigate(route)}><span>{symbol}</span><b>{label}</b><ArrowRight size={13}/></button>)}
  </div></section>
  <section className="recent-section"><div className="home-section-title"><div><Clock3 size={17}/><h2>Atividades Recentes</h2></div><span>ACESSO RÁPIDO</span></div><div className="recent-actions">{recent.map(([label,route,Icon])=><button key={label} onClick={()=>onNavigate(route)}><Icon size={17}/><span>{label}</span><ArrowRight size={14}/></button>)}</div></section>
  <section className="favorites-section"><div className="home-section-title"><div><Star size={17}/><h2>Meus Favoritos</h2></div><span>PERSONALIZÁVEL</span></div>{favoriteModules.length?<div className="favorite-chips">{favoriteModules.map(m=><button key={m[0]} onClick={()=>onNavigate(m[1])}><Star size={13}/>{m[0]}</button>)}</div>:<p className="home-muted">Clique na estrela de um módulo para adicioná-lo aos favoritos.</p>}</section>
  <section className="modules-section"><div className="home-section-title"><div><LayoutGrid size={18}/><h2>Módulos</h2></div><span>{visibleModules.length} DISPONÍVEIS NO MENU</span></div><div className="module-grid">{visibleModules.map(([name,route,Icon,desc,badge])=><article className="module-tile" key={name}><button className="module-open" onClick={()=>onNavigate(route)}><span className="module-icon"><Icon size={21}/></span><span className="module-copy"><b>{name}</b><small>{desc}</small></span>{badge&&<em>{badge}</em>}<ArrowRight className="module-arrow" size={16}/></button><button className={favorites.includes(name)?"module-star selected":"module-star"} title="Adicionar ou remover dos favoritos" onClick={()=>toggleFavorite(name)}><Star size={15} fill={favorites.includes(name)?"currentColor":"none"}/></button></article>)}</div></section>
  <footer className="home-footer">GESTÃO DE FROTAS EIXO SP <span>OPERAÇÃO · TELEMETRIA</span><span>ABASTECIMENTO · EFICIÊNCIA</span></footer>
 </div>;
}
