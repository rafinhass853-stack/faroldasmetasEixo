import {formatDateBR} from "../utils/formatDateBR.js";
import {useEffect,useMemo,useState} from "react";
import {collectionGroup,getDocs} from "firebase/firestore";
import {db} from "../services/firebase";
import {ResponsiveContainer,BarChart,Bar,XAxis,YAxis,Tooltip,CartesianGrid} from "recharts";
import "./FleetModuleWorkspace.css";
import KpiCards from "./ui/KpiCards.jsx";
const TYPES=[["cnh","CNH"],["extrato_pontuacao","Extrato de pontuação"],["termo_veiculo","Termo de uso do veículo"],["termo_boton","Termo do iButton"]];
const norm=v=>String(v??"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"");
function daysLeft(value){const br=formatDateBR(value,"");const m=br.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);if(!m)return null;const t=Date.UTC(+m[3],+m[2]-1,+m[1]);const d=new Date(t);if(d.getUTCDate()!==+m[1]||d.getUTCMonth()!==+m[2]-1)return null;const n=new Date();return Math.round((t-Date.UTC(n.getFullYear(),n.getMonth(),n.getDate()))/86400000);}
function points(value){if(value===null||value===undefined||String(value).trim()==="")return null;const n=Number(value);return Number.isFinite(n)&&n>=0?n:null;}
const official=r=>points(r["Consulta CNH Pontuação Ativa"]);
const fleet=r=>points(r["Total Pontuação Ativa CNH Frota"]??r.pontuacaoAtiva);
const expiry=r=>daysLeft(r["Validade CNH"]||r.validadeCnh);
const CHECKS=[
 ["expired","CNH vencida",r=>expiry(r)!==null&&expiry(r)<0],
 ["soon","CNH a vencer em 60 dias",r=>expiry(r)!==null&&expiry(r)>=0&&expiry(r)<=60],
 ["unknown","CNH sem validade informada",r=>expiry(r)===null],
 ["pointsUnknown","Sem pontuação oficial informada",r=>official(r)===null||!r["Consulta CNH Data"]],
 ["pointsAttention","Atenção: 15 pontos ou mais",r=>official(r)!==null&&official(r)>=15],
 ["fleetPoints","Com pontos de infrações da frota",r=>fleet(r)>0]
];
export default function DriverComplianceDashboard({records=[],canEdit,onOpenProfile}){
 const [docs,setDocs]=useState(null),[error,setError]=useState(""),[filter,setFilter]=useState(""),[refresh,setRefresh]=useState(0);
 useEffect(()=>{if(!canEdit||!db){setDocs(null);return;}let active=true;setDocs(null);setError("");getDocs(collectionGroup(db,"documentos")).then(snap=>{if(!active)return;const ids=new Set(records.map(r=>String(r.id)));const mapped=new Map();for(const d of snap.docs){const parts=d.ref.path.split("/");if(parts.length!==4||parts[0]!=="condutores"||!ids.has(parts[1]))continue;const row=d.data();if(!TYPES.some(([key])=>key===row.tipo))continue;const key=parts[1]+":"+row.tipo;const prev=mapped.get(key);if(!prev||Number(row.criadoEmLocal||0)>Number(prev.criadoEmLocal||0))mapped.set(key,row);}setDocs(mapped);}).catch(e=>{if(active)setError("Documentos não disponíveis: "+(e.code||e.message));});return()=>{active=false;};},[records,canEdit,refresh]);
 const active=useMemo(()=>records.filter(r=>norm(r.Status||"ATIVO")==="ativo"),[records]);
 const metrics=useMemo(()=>TYPES.map(([key,label])=>({key,label,missing:docs?active.filter(r=>docs.get(r.id+":"+key)?.status!=="Regular").length:null})),[active,docs]);
 const noCost=active.filter(r=>!String(r["Centro Custo"]||r.centroCusto||"").trim()).length;
 const check=CHECKS.find(([key])=>key===filter);
 const filtered=check?active.filter(check[2]):filter==="centro"?active.filter(r=>!String(r["Centro Custo"]||r.centroCusto||"").trim()):filter&&docs?active.filter(r=>docs.get(r.id+":"+filter)?.status!=="Regular"):[];
 return <section className="panel" style={{margin:"14px 0",padding:18}}><header style={{display:"flex",justifyContent:"space-between",gap:12,flexWrap:"wrap",alignItems:"center"}}><div><h3>Dashboard · conformidade dos condutores</h3><p>Documentos obrigatórios e centros de custo dos cadastros ativos</p></div><button className="outline-btn" type="button" onClick={()=>setRefresh(v=>v+1)}>Atualizar documentos</button></header>
 <KpiCards items={[{label:"Conforme",value:active.filter(r=>{const e=expiry(r);return e!==null&&e>60}).length,hint:"CNH válida por mais de 60 dias",tone:"regular"},{label:"Atenção · CNH vence em 60 dias",value:active.filter(r=>{const e=expiry(r);return e!==null&&e>=0&&e<=60}).length,hint:"Renovação próxima",tone:"attention"},{label:"Crítico · CNH vencida",value:active.filter(r=>{const e=expiry(r);return e!==null&&e<0}).length,hint:"Não pode dirigir",tone:"critical"}]} /> <div className="fm-metrics"><article><small>Condutores ativos</small><strong>{active.length.toLocaleString("pt-BR")}</strong></article>{metrics.map(m=><button type="button" key={m.key} className="outline-btn" onClick={()=>setFilter(filter===m.key?"":m.key)} disabled={m.missing===null}><small>{m.label} pendente</small><strong style={{display:"block",fontSize:24}}>{m.missing===null?"—":m.missing}</strong></button>)}<button type="button" className="outline-btn" onClick={()=>setFilter(filter==="centro"?"":"centro")}><small>Sem centro de custo</small><strong style={{display:"block",fontSize:24}}>{noCost}</strong></button></div>
 <h4>Habilitação e pontuação</h4><div className="fm-metrics">{CHECKS.map(([key,label,test])=><button key={key} type="button" className="outline-btn" onClick={()=>setFilter(filter===key?"":key)}><small>{label}</small><strong style={{display:"block",fontSize:24}}>{active.filter(test).length}</strong></button>)}</div><p><small>15 pontos é um alerta operacional, não um limite legal. Pontos do extrato oficial e pontos registrados na frota são exibidos separadamente para evitar dupla contagem. Anexar um extrato não atualiza automaticamente seu saldo.</small></p>{error&&<p role="alert">{error}</p>}{docs?<div style={{height:260}}><ResponsiveContainer width="100%" height="100%"><BarChart data={metrics}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="label" tick={{fontSize:10}} interval={0}/><YAxis allowDecimals={false}/><Tooltip/><Bar dataKey="missing" name="Pendências" fill="#303894"/></BarChart></ResponsiveContainer></div>:<p>Consultando documentação...</p>}
 {filter&&<div style={{maxHeight:360,overflow:"auto",marginTop:12}}><h4>{check?.[1]||"Pendências"} — {filtered.length} condutores</h4>{filtered.map(r=><div key={r.id} style={{display:"flex",justifyContent:"space-between",gap:10,borderBottom:"1px solid #cbd5e1",padding:8}}><span>{r.Nome||"Sem nome"} · {r["Matrícula"]||"Sem matrícula"}{check&&<small style={{display:"block"}}>CNH: {formatDateBR(r["Validade CNH"]||r.validadeCnh)} · Extrato: {official(r)??"—"} pontos · Consulta: {formatDateBR(r["Consulta CNH Data"])} · Frota: {fleet(r)??"—"} pontos</small>}</span><button className="outline-btn" onClick={()=>onOpenProfile?.(r.id)}>Abrir cadastro</button></div>)}</div>}
 <small>Um documento só é considerado regular após aprovação. Documentos ausentes, aguardando análise ou reprovados permanecem pendentes.</small></section>;
}
