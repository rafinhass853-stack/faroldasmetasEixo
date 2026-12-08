import {useMemo,useState} from "react";
import {ResponsiveContainer,BarChart,Bar,XAxis,YAxis,Tooltip,CartesianGrid} from "recharts";
const states=["Pendente","Em andamento","Concluído","Cancelado"];
const clean=s=>String(s??"").trim().toLowerCase();
export default function ModuleOverviewDashboard({records=[],onFilter}){
 const [state,setState]=useState(null);
 const data=useMemo(()=>states.map(name=>({name,total:records.filter(r=>clean(r.status)===clean(name)).length})),[records]);
 const pending=records.filter(r=>!["concluído","cancelado","inativo","devolvida"].includes(clean(r.status))).length;
 const centers=new Set(records.map(r=>String(r.dados?.centroCusto||"").trim()).filter(Boolean));
 return <section className="panel" style={{padding:16,margin:"12px 0"}}><h3>Dashboard do módulo</h3><div className="fm-metrics">{[["Registros",records.length],["Em acompanhamento",pending],["Centros de custo",centers.size],["Sem centro de custo",records.filter(r=>!String(r.dados?.centroCusto||"").trim()).length]].map(([label,n])=><article key={label}><small>{label}</small><strong>{n}</strong></article>)}</div><div style={{height:220}}><ResponsiveContainer width="100%" height="100%"><BarChart data={data}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="name"/><YAxis allowDecimals={false}/><Tooltip/><Bar dataKey="total" fill="#303894" name="Registros"/></BarChart></ResponsiveContainer></div><div style={{display:"flex",gap:8,flexWrap:"wrap"}}>{states.map(s=><button type="button" key={s} className={state===s?"solid-btn":"outline-btn"} onClick={()=>{const next=state===s?null:s;setState(next);onFilter?.(next||"");}}>{s}</button>)}</div></section>;
}
