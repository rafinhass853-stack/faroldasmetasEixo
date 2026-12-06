import { useState } from "react";
import { CarFront, Users, ShieldAlert, FolderCheck, FileText, Wrench, ClipboardCheck, CalendarClock, CircleDot, LayoutDashboard, ArrowRight, Search, Settings } from "lucide-react";
const groups=[
{title:"Gestão de Ativos",description:"Cadastros, conformidade e custos da frota",icon:CarFront,items:[
["Importação e auditoria","migracao",FileText,"Bases de referência e conferência cadastral"],
["Veículos","checklist:veiculo",CarFront,"Cadastro e documentação veicular"],
["Condutores","condutores",Users,"CNH, termos e vínculos"],
["Multas","checklist:multas",ShieldAlert,"Infrações e acompanhamento"],
["Documentação","checklist:veiculo",FolderCheck,"Documentos por veículo"],
["Contratos e locações","checklist:veiculo",FileText,"Consultar cadastro e dados contratuais"]]},
{title:"Gestão de Manutenção",description:"Inspeções, conservação e disponibilidade",icon:Wrench,items:[
["Checklists","checklist:checklist",ClipboardCheck,"Inspeções e não conformidades"],
["Manutenção","checklist:manutencao",CalendarClock,"Preventiva e corretiva"],
["Pneus","checklist:pneus",CircleDot,"Controle e histórico"]]}];
const norm=v=>String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
export default function HomeHub({recordsCount,vehicleCount,crlvCount,onNavigate}){
const [area,setArea]=useState("Menu"),[search,setSearch]=useState("");
return <main className="fleet-command" style={{width:"100%",maxWidth:1440,margin:"24px auto",color:"#172b4d"}}>
<style>{`
.fleet-command *{box-sizing:border-box}.fc-nav{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:20px}.fc-nav button{border:1px solid #dbe4ef;background:white;color:#334e68;border-radius:9px;padding:12px 18px;font-weight:700;cursor:pointer}.fc-nav button.active{background:#2457c5;color:white;border-color:#2457c5}.fc-hero{background:linear-gradient(120deg,#102a43,#2457c5);color:white;border-radius:16px;padding:30px;margin-bottom:20px}.fc-hero h1{color:white;margin:8px 0;font-size:30px}.fc-hero p{color:#dbeafe;margin:0}.fc-metrics,.fc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px}.fc-metric,.fc-tile{background:white;border:1px solid #dce5ef;border-radius:12px;padding:18px;text-align:left;color:#172b4d;cursor:pointer;box-shadow:0 3px 12px #102a4308}.fc-metric strong{display:block;font-size:28px;margin-top:8px}.fc-tile{display:flex;flex-direction:column;gap:10px;min-height:142px}.fc-tile:hover,.fc-metric:hover{border-color:#2457c5;box-shadow:0 5px 20px #2457c51a}.fc-tile svg{color:#2457c5}.fc-tile small,.fc-metric small{color:#526579}.fc-group{margin-top:28px}.fc-group h2{display:flex;align-items:center;gap:10px;font-size:21px;margin-bottom:5px}.fc-group p{color:#526579;margin:0 0 15px}.fc-search{display:flex;align-items:center;gap:10px;background:white;border:1px solid #dce5ef;border-radius:9px;padding:10px 14px;margin-top:22px}.fc-search input{width:100%;border:0;outline:none;background:transparent;color:#172b4d}.fc-footer{margin-top:30px;display:flex;gap:12px;flex-wrap:wrap}.fc-footer button{background:white;border:1px solid #dce5ef;border-radius:8px;padding:10px;color:#2457c5;cursor:pointer}
`}</style>
<nav className="fc-nav">{["Menu",...groups.map(g=>g.title)].map(n=><button key={n} className={area===n?"active":""} onClick={()=>{setArea(n);setSearch("")}}>{n}</button>)}</nav>
<section className="fc-hero"><small>EIXO SP · CENTRAL DE FROTAS</small><h1>{area==="Menu"?"Gestão de Frotas":area}</h1><p>{area==="Menu"?"Ativos regularizados. Frota disponível. Gestão integrada.":groups.find(g=>g.title===area)?.description}</p></section>
{area==="Menu"&&<div className="fc-metrics">{[["Veículos na base",vehicleCount,"checklist:veiculo"],["Multas importadas",recordsCount,"checklist:multas"],["CRLV anexados",crlvCount,"checklist:veiculo"]].map(([label,value,route])=><button className="fc-metric" key={label} onClick={()=>onNavigate(route)}><small>{label}</small><strong>{value??"—"}</strong></button>)}</div>}
<label className="fc-search"><Search size={19}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar funcionalidade..."/></label>
{groups.filter(g=>area==="Menu"||area===g.title).map(g=><section className="fc-group" key={g.title}><h2><g.icon size={23}/>{g.title}</h2><p>{g.description}</p><div className="fc-grid">{g.items.filter(([n,r,I,d])=>norm(n+" "+d).includes(norm(search))).map(([n,r,I,d])=><button className="fc-tile" key={n} onClick={()=>onNavigate(r)}><I size={29}/><b>{n}</b><small>{d}</small><ArrowRight size={16}/></button>)}</div></section>)}
<footer className="fc-footer"><button onClick={()=>onNavigate("visibilidade:geral")}>Visão geral dos dados</button><button onClick={()=>onNavigate("objetivo")}>Metas e indicadores</button><button onClick={()=>onNavigate("equipe")}>Configurações da equipe</button></footer></main>
}
