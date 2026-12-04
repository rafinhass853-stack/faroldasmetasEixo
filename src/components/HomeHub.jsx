import { useEffect, useMemo, useState } from "react";
import { collection, getDocs } from "firebase/firestore";
import { Activity, ArrowRight, Bell, Bus, CarFront, ClipboardCheck, Clock3, CreditCard, FileText, Fuel, Gauge, LayoutGrid, Map, Search, Settings, ShieldAlert, Star, UserPlus, Users, Wrench, Wallet, Route, CircleDollarSign, Package, ListTodo, CalendarClock, SlidersHorizontal, Home, Info, Filter, UserRound, X } from "lucide-react";
import { db } from "../services/firebase";

const modules = [
 ["Abastecimento","abastecimento:paineis:painel_abastecimento",Fuel,"Combustível e cartões"],
 ["Alertas","alertas:listas:base_gestao",Bell,"Alertas operacionais"],
 ["Cadastro","checklist:cadastro",FileText,"Cadastros e dados mestres"],
 ["Checklist","checklist:checklist",ClipboardCheck,"Rotinas e conferências"],
 ["Compartilhamento Veículo Pool","checklist:compartilhamento_veiculo_pool",Bus,"Uso compartilhado"],
 ["Condutor","condutores",Users,"Cadastro e auditoria","NOVO"],
 ["Configuração","equipe",Settings,"Parâmetros do sistema"],
 ["Desconto","checklist:desconto",CircleDollarSign,"Descontos e lançamentos"],
 ["Despesas","checklist:despesas",Wallet,"Despesas operacionais"],
 ["Equipamentos Veículos","checklist:equipamento_veiculo",Package,"Dispositivos e equipamentos"],
 ["Manutenção","checklist:manutencao",Wrench,"Ordens de serviço"],
 ["Medição Faturamento","checklist:medicao_faturamento",FileText,"Medições e conferência"],
 ["Multas","checklist:multas",ShieldAlert,"Controle de infrações"],
 ["Orçamento Veículo","checklist:orcamento_veiculos",CircleDollarSign,"Planejamento de custos"],
 ["Pedágio","checklist:pedagio",CreditCard,"Passagens e cobranças"],
 ["Pneus","checklist:pneus",CarFront,"Controle de pneus"],
 ["Roteirização","checklist:roteirizacao",Route,"Planejamento de rotas"],
 ["Solicitações","checklist:solicitacoes",ListTodo,"Solicitações operacionais"],
 ["Tarefa","checklist:tarefa",CalendarClock,"Prazos e responsáveis"],
 ["Telemetria","checklist:telemetria",Gauge,"Monitoramento da frota"],
 ["Veículo","checklist:veiculo",CarFront,"Cadastro e documentação","NOVO"]
];
const recent = [
 ["Home","dashboard",Home],["Novo Condutor","condutores",UserPlus],
 ["Cadastrar Novos Condutores em Lote","condutores",Users],
 ["Condutores","condutores",Users],["Alterar/Cadastrar Dados Condutor em Lote","condutores",SlidersHorizontal]
];
const quickFilters = [
 ["Condutor",Users],["Veículo",CarFront],["Cartão",CreditCard],
 ["Manutenção",Wrench],["Financeiro",Wallet],["Multas",ShieldAlert]
];
const norm = v => String(v ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim();

export default function HomeHub({canEdit,user,globalSearch="",recordsCount,vehicleCount,crlvCount,onNavigate,onLogin}) {
 const [driverTerm,setDriverTerm]=useState("");
 const [featureTerm,setFeatureTerm]=useState("");
 const [drivers,setDrivers]=useState([]);
 const [driverBusy,setDriverBusy]=useState(false);
 const [favorites,setFavorites]=useState(()=>{try{return JSON.parse(window.localStorage.getItem("farol-favorites")||'["Abastecimento","Condutor","Multas","Veículo"]')}catch{return ["Abastecimento","Condutor","Multas","Veículo"]}});
 const [showDriverResults,setShowDriverResults]=useState(false);
 const [onlyFavorites,setOnlyFavorites]=useState(false);
 useEffect(()=>{let alive=true;if(!canEdit||!db)return;setDriverBusy(true);getDocs(collection(db,"condutores_farol")).then(s=>{if(alive)setDrivers(s.docs.map(d=>({id:d.id,...d.data()})));}).catch(()=>{}).finally(()=>{if(alive)setDriverBusy(false);});return()=>{alive=false};},[canEdit]);
 useEffect(()=>{try{window.localStorage.setItem("farol-favorites",JSON.stringify(favorites))}catch{}},[favorites]);
 useEffect(()=>{if(globalSearch){setDriverTerm(globalSearch);setShowDriverResults(globalSearch.trim().length>=2)}},[globalSearch]);
 const matchedDrivers=useMemo(()=>{const q=norm(driverTerm);if(q.length<2)return[];return drivers.filter(d=>{const fields=[d.nome,d.Nome,d.condutor,d.name,d.matricula,d.Matrícula,d.cpf,d.CPF,d.email,d.Email,d.id];return norm(fields.join(" ")).includes(q)}).slice(0,8)},[drivers,driverTerm]);
 const visibleModules=useMemo(()=>modules.filter(m=>norm(m[0]+" "+m[3]).includes(norm(featureTerm))&&(!onlyFavorites||favorites.includes(m[0]))),[featureTerm,onlyFavorites,favorites]);
 const favoriteModules=modules.filter(m=>favorites.includes(m[0]));
 const toggleFavorite=name=>setFavorites(old=>old.includes(name)?old.filter(x=>x!==name):[...old,name]);
 const openSearch=()=>{const q=norm(driverTerm);const module=modules.find(m=>norm(m[0]).includes(q)||norm(m[3]).includes(q));if(module){onNavigate(module[1]);setShowDriverResults(false)}else if(q.length>=2){onNavigate("condutores");setShowDriverResults(false)}};
 return <div className="home-hub menu-home">
  <section className="home-search-row menu-quick-search">
   <div className="quick-filter-icons">{quickFilters.map(([label,Icon])=><button key={label} title={label} onClick={()=>setFeatureTerm(label)} className={norm(featureTerm)===norm(label)?"quick-filter active": "quick-filter"}><Icon size={16}/><span>{label}</span></button>)}</div>
   <div className="quick-driver-search"><label><Search size={17}/><input value={driverTerm} onFocus={()=>setShowDriverResults(true)} onChange={e=>{setDriverTerm(e.target.value);setShowDriverResults(true)}} onKeyDown={e=>{if(e.key==="Enter")openSearch()}} placeholder="Buscar por condutor, placa, CPF ou matrícula..."/><button className="quick-search-action" onClick={openSearch} aria-label="Pesquisar"><Search size={17}/></button></label>{showDriverResults&&driverTerm.length>=2&&<div className="driver-search-results">{!canEdit?<p>Entre com uma conta autorizada para pesquisar a base de condutores.</p>:driverBusy?<p>Consultando condutores…</p>:matchedDrivers.length?matchedDrivers.map((d,i)=><button key={d.id||i} onClick={()=>{onNavigate("condutores");setShowDriverResults(false)}}><b>{d.nome||d.Nome||d.condutor||d.name||"Condutor"}</b><small>{d.matricula||d.Matrícula||d.cpf||d.CPF||d.email||d.Email||d.id}</small></button>):<p>Nenhum condutor encontrado para essa busca.</p>}</div>}</div>
   <label className="active-filter"><input type="checkbox" checked={onlyFavorites} onChange={e=>setOnlyFavorites(e.target.checked)}/><span>Somente favoritos</span></label>
  </section>
  <section className="home-welcome menu-welcome"><div><span className="home-kicker"><Activity size={14}/> CENTRAL DE GESTÃO INTEGRADA</span><h1>Menu Principal</h1><p>Acesse os módulos e funcionalidades da gestão de frotas EIXO SP.</p></div><div className="home-kpis"><div><small>Veículos cadastrados</small><b>{Number(vehicleCount||0).toLocaleString("pt-BR")}</b></div><div><small>CRLVs anexados</small><b>{Number(crlvCount||0).toLocaleString("pt-BR")}</b></div><div><small>Multas importadas</small><b>{Number(recordsCount||0).toLocaleString("pt-BR")}</b></div></div></section>
  <section className="favorites-section menu-section">
   <div className="menu-section-heading"><div><h2>Meus Favoritos</h2><Info size={14}/><span>Fixe os módulos mais utilizados pela estrela.</span></div><span>{favoriteModules.length} FIXADOS</span></div>
   {favoriteModules.length?<div className="module-grid menu-module-grid favorite-module-grid">{favoriteModules.map(([name,route,Icon,desc,badge])=><article className="module-tile menu-module-tile" key={name}><button className={favorites.includes(name)?"module-star selected":"module-star"} title="Remover dos favoritos" onClick={()=>toggleFavorite(name)}><Star size={14} fill="currentColor"/></button><button className="module-open" onClick={()=>onNavigate(route)}><span className="module-icon"><Icon size={24}/></span><span className="module-copy"><b>{name}</b></span>{badge&&<em>{badge}</em>}</button></article>)}</div>:<p className="home-muted">Nenhum favorito fixado. Use a estrela nos cards abaixo.</p>}
  </section>
  <section className="modules-section menu-section">
   <div className="menu-section-heading menu-functions-heading"><div><h2>Funcionalidades do Sistema</h2><span>Explore os módulos disponíveis na plataforma.</span></div><label className="feature-search menu-feature-search"><Search size={16}/><input value={featureTerm} onChange={e=>setFeatureTerm(e.target.value)} placeholder="Qual funcionalidade você procura?"/>{featureTerm&&<button onClick={()=>setFeatureTerm("")} aria-label="Limpar filtro"><X size={14}/></button>}</label></div>
   <div className="module-grid menu-module-grid">{visibleModules.map(([name,route,Icon,desc,badge])=><article className="module-tile menu-module-tile" key={name}><button className={favorites.includes(name)?"module-star selected":"module-star"} title={favorites.includes(name)?"Remover dos favoritos":"Adicionar aos favoritos"} onClick={()=>toggleFavorite(name)}><Star size={14} fill={favorites.includes(name)?"currentColor":"none"}/></button><button className="module-open" onClick={()=>onNavigate(route)}><span className="module-icon"><Icon size={25}/></span><span className="module-copy"><b>{name}</b></span>{badge&&<em>{badge}</em>}</button></article>)}</div>
   {!visibleModules.length&&<p className="home-muted menu-no-results">Nenhum módulo encontrado com esse filtro.</p>}
  </section>
  <footer className="home-footer menu-footer">GESTÃO DE FROTAS EIXO SP <span>PLATAFORMA OPERACIONAL</span><span>FAROL DE PRODUTIVIDADE · 2026</span></footer>
 </div>;
}
