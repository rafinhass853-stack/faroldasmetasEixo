import { formatDateBR } from "../utils/formatDateBR.js";
import ModuleOverviewDashboard from "./ModuleOverviewDashboard.jsx";
import { useEffect, useMemo, useState } from "react";
import { collection, doc, setDoc } from "firebase/firestore";
import { ClipboardList, Search, Plus, Save, Pencil, RefreshCw, BarChart3, BookOpen, ListFilter } from "lucide-react";
import { db } from "../services/firebase";
import { MODULE_SCHEMAS, REFERENCE_MANUAL, moduleFields } from "../data/fleetModuleSchemas";
import "./FleetModuleWorkspace.css";

const letters=value=>String(value??"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"");
const number=value=>{const clean=String(value??"").replace(/[^0-9,.-]/g,"");const n=Number(clean.includes(",")?clean.replace(/\./g,"").replace(",","."):clean);return Number.isFinite(n)?n:0;};
const formatNumber=value=>Number(value||0).toLocaleString("pt-BR");
const formatMoney=value=>Number(value||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
export default function FleetModuleWorkspace({moduleId,records=[],canEdit,user,onRefresh}){
 const schema=MODULE_SCHEMAS[moduleId]||MODULE_SCHEMAS.cadastro;
 const fields=useMemo(()=>moduleFields(schema),[schema]);
 const [view,setView]=useState("registros"),[query,setQuery]=useState(""),[draft,setDraft]=useState({}),[editingId,setEditingId]=useState(null),[busy,setBusy]=useState(false),[feedback,setFeedback]=useState("");
 useEffect(()=>{setView("registros");setDraft({});setEditingId(null);setFeedback("");setQuery("");},[moduleId]);
 const rows=useMemo(()=>records.filter(r=>r.tipo==="modulo_"+moduleId),[records,moduleId]);
 const visible=useMemo(()=>rows.filter(row=>!query||letters(Object.values(row.dados||{}).join(" ")).includes(letters(query))||letters(row.status).includes(letters(query))),[rows,query]);
 const totalValue=rows.reduce((a,r)=>a+number(r.dados?.valor||r.dados?.valorPrevisto||0),0);
 const pending=rows.filter(r=>!["Concluído","Cancelado","Inativo","Devolvida"].includes(r.status)).length;
 function newRecord(){setDraft({});setEditingId(null);setFeedback("");setView("editar");}
 function editRecord(row){setDraft({...row.dados});setEditingId(row.id);setFeedback("");setView("editar");}
 async function save(event){event.preventDefault();if(!canEdit||!db)return;const populated=Object.values(draft).some(v=>String(v??"").trim());if(!populated){setFeedback("Preencha pelo menos um campo antes de salvar.");return;}if(moduleId==="multas"&&(!draft.ait?.trim()||!draft.placa?.trim()||!draft.dataInfracao)){setFeedback("Informe AIT, placa e data da infração.");return;}setBusy(true);setFeedback("");try{const reference=editingId?doc(db,"fleet_operacoes",editingId):doc(collection(db,"fleet_operacoes"));const status=moduleId==="multas"?(rows.find(r=>r.id===editingId)?.status||"Rascunho"):String(draft.status||draft.situacaoReserva||"Pendente");await setDoc(reference,{tipo:"modulo_"+moduleId,modulo:moduleId,titulo:schema.label,status,dados:Object.fromEntries(Object.entries(draft).map(([k,v])=>[k,v??""])),atualizadoEm:new Date().toISOString(),atualizadoPor:user?.email||"Usuário",origem:"Lançamento manual EIXO SP",...(editingId?{}:{criadoEm:new Date().toISOString()})},{merge:true});await onRefresh?.();setView("registros");setDraft({});setEditingId(null);setFeedback("Registro salvo com sucesso.");}catch(error){setFeedback("Não foi possível gravar o registro: "+(error.code||error.message||"falha no Firestore"));}finally{setBusy(false);}}
 const tabs=[["registros","Registros",ListFilter],["editar",editingId?"Editar registro":"Novo registro",Plus],["painel","Indicadores",BarChart3],["referencia","Referências",BookOpen]];
 return <section className="fleet-page fm-workspace">
  <div className="fleet-toolbar"><div><span className="fleet-kicker"><ClipboardList size={15}/> GESTÃO DE FROTAS · EIXO SP</span><h2>{schema.label}</h2><p>{schema.subtitle}</p></div><button className="outline-btn" onClick={()=>onRefresh?.()}><RefreshCw size={15}/> Atualizar</button></div>
  <div className="fm-tabs">{tabs.map(([id,label,Icon])=><button key={id} type="button" className={view===id?"active":""} onClick={()=>{if(id==="editar"&&view!=="editar")newRecord();else setView(id)}}><Icon size={15}/>{label}</button>)}</div>
  {feedback&&<div className="feedback fm-feedback" role="status">{feedback}</div>}
  <ModuleOverviewDashboard records={rows} onFilter={setQuery} />
  {moduleId==="condutor"&&<div className="panel fm-note"><b>Cadastro mestre de condutores</b><p>A ficha oficial com as 114 colunas, importação XLS e histórico de atualizações fica no módulo Condutor.</p><a href="/farol/condutores">Abrir cadastro de condutores</a></div>}
  {moduleId==="veiculo"&&<div className="panel fm-note"><b>Base-mãe de veículos</b><p>Esta área permite estruturar registros operacionais. Não substitui a base de documentação veicular já existente nem migra cadastros automaticamente.</p></div>}
  {view==="registros"&&<div className="panel fm-panel">
    <div className="fm-panel-head"><div><h3>Registros de {schema.label.toLowerCase()}</h3><p>{formatNumber(visible.length)} registros encontrados</p></div><label className="fm-search"><Search size={15}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Buscar nos registros"/></label></div>
    {visible.length?<div className="table-scroll"><table><thead><tr><th>Identificação</th><th>Data</th><th>Placa</th><th>Situação</th><th>Responsável</th><th>Ações</th></tr></thead><tbody>{visible.map(row=><tr key={row.id}><td>{row.dados?.nome||row.dados?.identificacao||row.dados?.titulo||row.dados?.ordemServico||row.dados?.ait||row.dados?.placa||row.id}</td><td>{formatDateBR(row.dados?.data||row.dados?.dataInfracao||row.criadoEm)}</td><td>{row.dados?.placa||"—"}</td><td>{row.status||"Pendente"}</td><td>{row.dados?.responsavel||row.dados?.condutor||"—"}</td><td><button className="outline-btn" onClick={()=>editRecord(row)}><Pencil size={13}/> Abrir</button></td></tr>)}</tbody></table></div>:<div className="document-empty"><ClipboardList size={22}/><b>Nenhum registro neste módulo</b><span>Cadastre uma operação manual ou conecte uma fonte de dados futuramente.</span></div>}
  </div>}
  {view==="editar"&&<form className="panel fm-panel" onSubmit={save}><div className="fm-panel-head"><div><h3>{editingId?"Editar registro":"Novo registro"} · {schema.label}</h3><p>Os campos abaixo são específicos desta atividade. Registros serão gravados na coleção fleet_operacoes.</p></div></div>
    {moduleId==="multas"&&<p>Fase inicial: lançamento em rascunho. A conclusão, envio formal ao RH e transições documentais ainda não estão habilitados.</p>}{schema.sections.map(section=><div className="fm-form-section" key={section.title}><h4>{section.title}</h4><div className="fm-fields">{section.fields.map(field=><label className={field.type==="textarea"?"fm-field fm-field-wide":"fm-field"} key={field.key}><span>{field.label}</span>{field.type==="select"?<select value={draft[field.key]??""} onChange={e=>setDraft(old=>({...old,[field.key]:e.target.value}))}><option value="">Selecione</option>{field.options.map(opt=><option key={opt} value={opt}>{opt}</option>)}</select>:field.type==="textarea"?<textarea rows={3} value={draft[field.key]??""} onChange={e=>setDraft(old=>({...old,[field.key]:e.target.value}))}/>:<input type={field.type} step={field.type==="number"?"any":undefined} value={draft[field.key]??""} onChange={e=>setDraft(old=>({...old,[field.key]:e.target.value}))}/>}</label>)}</div></div>)}
    <div className="fm-actions"><button type="button" className="outline-btn" onClick={()=>setView("registros")}>Cancelar</button><button className="solid-btn" type="submit" disabled={busy||!canEdit}><Save size={15}/>{busy?"Salvando…":"Salvar registro"}</button></div>{!canEdit&&<p>É necessário entrar com uma conta autorizada para gravar dados.</p>}
  </form>}
  {view==="painel"&&<div className="fm-metrics"><article><small>Registros cadastrados</small><strong>{formatNumber(rows.length)}</strong><span>Base operacional do módulo</span></article><article><small>Em acompanhamento</small><strong>{formatNumber(pending)}</strong><span>Não concluídos nem cancelados</span></article><article><small>Valores registrados</small><strong>{formatMoney(totalValue)}</strong><span>Quando o campo de valor estiver preenchido</span></article></div>}
  {view==="referencia"&&<div className="panel fm-panel"><h3>Referências de estrutura</h3><p>O manual público do aplicativo NextFleet para Nextcloud orientou a organização de veículos, lançamentos, manutenção, custos, lembretes e reservas. Os formulários acima foram adaptados para a EIXO SP, não importados daquele aplicativo.</p><a href={REFERENCE_MANUAL+"/"+schema.reference} target="_blank" rel="noopener noreferrer">Consultar seção relevante do manual</a><p>Integrações com NextFleet corporativo, Cobli e Ticket Log não são ativadas apenas pela criação destes campos.</p></div>}
 </section>;
}
