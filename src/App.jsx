import { useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { Activity, ArrowLeft, ArrowUpRight, Bell, CalendarDays, CheckCircle2, ChevronDown, CircleHelp, ClipboardList, CloudUpload, Download, FileCheck2, FileClock, FileSpreadsheet, Fuel, Gauge, LayoutDashboard, Menu, Plus, Save, ShieldCheck, Target, Wallet, X } from "lucide-react";
import { metas } from "./data/metas";
import { auth, db, storage, isFirebaseConfigured } from "./services/firebase";
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { calcularFaixaPercentual, calcularMelhoriaRelativa, calcularPontosPonderados } from "./calculations/score";

const menu = [["Dashboard",LayoutDashboard,"inicio"],["Objetivos",Target,"metas"],["Equipe",Activity,"equipe"],["Atualização diária",CalendarDays,"atualizacao"],["Importar dados",CloudUpload,"importacao"],["Evidências",FileCheck2,"evidencias"],["Histórico",FileClock,"historico"],["Relatórios",FileSpreadsheet,"relatorios"]];
const initialTeam = [{id:"daniel",name:"Daniel",role:"Supervisor",initials:"DA"},{id:"valter",name:"Valter",role:"Analista",initials:"VA"},{id:"rafael",name:"Rafael",role:"Analista",initials:"RA"}];
const editorEmails = ["daniel@eixo.com","rafael@eixo.com","valter@eixo.com"];
const logoUrl = "https://eixosp.com.br/wp-content/themes/EixoSP/img/logo-top.png";
const traffic = record => !record ? "no-data" : record.pontosPercentuais>=51 ? "green" : record.pontosPercentuais>=31 ? "orange" : "red";
const icons = {multas:ClipboardList,telemetria:Gauge,documentacao:FileCheck2,combustiveis:Fuel,"notas-fiscais":Wallet};
const today = () => new Date().toISOString().slice(0,10);
const emptyForm = {data:today(),metaId:"multas",referencia:"",atual:"",total:"",concluido:"",observacao:""};
const pct = (a,b) => Number(b)>0 ? Number((Number(a)/Number(b)*100).toFixed(2)) : null;
const fmt = n => Number(n).toLocaleString("pt-BR",{maximumFractionDigits:2});
const dateFmt = v => v ? new Date(v+"T12:00:00").toLocaleDateString("pt-BR") : "—";

function calcRecord(meta, form) {
  let result;
  if (meta.unidade === "reducao_relativa") result = calcularMelhoriaRelativa(Number(form.referencia),Number(form.atual),5);
  else result = calcularFaixaPercentual(pct(form.concluido,form.total));
  const score = calcularPontosPonderados(meta.peso,result.pontosPercentuais);
  return {...result,score,percentual:meta.unidade==="reducao_relativa"?result.atingimento:pct(form.concluido,form.total)};
}

function Field({label,value,onChange,type="number",placeholder="0",hint}) {
 return <label className="field"><span>{label}</span><input type={type} value={value} onChange={e=>onChange(e.target.value)} placeholder={placeholder} min={type==="number"?"0":undefined} step={type==="number"?"any":undefined}/>{hint&&<small>{hint}</small>}</label>;
}

export default function App() {
 const [page,setPage]=useState("inicio");
 const [mobile,setMobile]=useState(false);
 const [help,setHelp]=useState(false);
 const [form,setForm]=useState(emptyForm);
 const [records,setRecords]=useState([]);
 const [files,setFiles]=useState([]);
 const [importInfo,setImportInfo]=useState(null);
 const [importError,setImportError]=useState("");
 const [teamPhotos,setTeamPhotos]=useState({});
 const [teamPhotoFiles,setTeamPhotoFiles]=useState({});
 const [teamPhrases,setTeamPhrases]=useState({daniel:"Liderança que inspira resultados.",valter:"Acompanhamento que transforma metas em evolução.",rafael:"Foco, colaboração e resultado todos os dias."});
 const [teamMembers,setTeamMembers]=useState(initialTeam);
 const [user,setUser]=useState(null);
 const [authReady,setAuthReady]=useState(false);
 const [loginOpen,setLoginOpen]=useState(false);
 const [loginEmail,setLoginEmail]=useState("");
 const [loginPassword,setLoginPassword]=useState("");
 const [loginError,setLoginError]=useState("");
 const [savingTeam,setSavingTeam]=useState(false);
 const [teamMessage,setTeamMessage]=useState("");
 const fileRef=useRef(null);
 const pageTitle=menu.find(x=>x[2]===page)?.[0]||"Detalhes da meta";
 const canEdit=Boolean(user?.email && editorEmails.includes(user.email.toLowerCase()));
 useEffect(()=>{
  if(!auth){setAuthReady(true);return;}
  return onAuthStateChanged(auth,async current=>{setUser(current);setAuthReady(true);});
 },[]);
 useEffect(()=>{
  if(!db)return;
  getDoc(doc(db,"publicConfig","team")).then(snap=>{
   if(!snap.exists())return;
   const data=snap.data();
   if(Array.isArray(data.members))setTeamMembers(initialTeam.map(base=>({...base,...(data.members.find(x=>x.id===base.id)||{})})));
   if(data.phrases)setTeamPhrases(old=>({...old,...data.phrases}));
   if(data.photos)setTeamPhotos(data.photos);
  }).catch(err=>console.error("Falha ao carregar equipe:",err));
 },[]);
 async function login(e){e.preventDefault();setLoginError("");try{if(!auth)throw new Error("Firebase não configurado.");const credential=await signInWithEmailAndPassword(auth,loginEmail.trim().toLowerCase(),loginPassword);if(!editorEmails.includes(credential.user.email?.toLowerCase())){await signOut(auth);throw new Error("Este e-mail não tem permissão para editar.");}setLoginOpen(false);setLoginPassword("");}catch(err){setLoginError(err.code==="auth/invalid-credential"?"E-mail ou senha incorretos.":err.message||"Não foi possível entrar.");}}
 async function saveTeam(){if(!canEdit){setTeamMessage("Entre com uma conta autorizada para salvar a equipe.");return;}if(!db||!storage){setTeamMessage("Firebase não está configurado corretamente. Confira as variáveis VITE_FIREBASE_* no GitHub.");return;}setSavingTeam(true);setTeamMessage("");try{const photos={...teamPhotos};for(const [id,file] of Object.entries(teamPhotoFiles)){const imageRef=ref(storage,`team-photos/${id}/profile`);await uploadBytes(imageRef,file,{contentType:file.type,cacheControl:"public,max-age=3600"});photos[id]=await getDownloadURL(imageRef);}await setDoc(doc(db,"publicConfig","team"),{members:teamMembers.map(({id,name,role,initials})=>({id,name,role,initials})),phrases:teamPhrases,photos,updatedAt:new Date().toISOString(),updatedBy:user.email});setTeamPhotos(photos);setTeamPhotoFiles({});setTeamMessage("Equipe salva! As fotos foram enviadas ao Firebase Storage e os endereços ficaram registrados no Firestore. Elas continuarão disponíveis nos próximos acessos.");}catch(err){console.error("Falha ao salvar equipe/fotos:",err);setTeamMessage(`Não foi possível salvar (${err.code||"erro"}). Confira as regras do Storage/Firestore e as permissões da conta.`);}finally{setSavingTeam(false);}}
 const activeMeta=metas.find(m=>m.id===form.metaId)||metas[0];
 const todayLabel=new Intl.DateTimeFormat("pt-BR",{dateStyle:"full"}).format(new Date());
 const latestByMeta=useMemo(()=>metas.map(m=>({meta:m,record:[...records].reverse().find(r=>r.metaId===m.id)})),[records]);
 const totalScore=latestByMeta.reduce((sum,x)=>sum+(x.record?.score||0),0);
 const completed=latestByMeta.filter(x=>x.record).length;

 function go(id){setPage(id);setMobile(false)}
 function update(key,value){setForm(old=>({...old,[key]:value}))}
 function saveRecord(e){
  e.preventDefault();
  const meta=metas.find(m=>m.id===form.metaId);
  const required=meta.unidade==="reducao_relativa" ? form.referencia!==""&&form.atual!=="" : form.total!==""&&form.concluido!=="";
  if(!required){alert("Preencha os indicadores obrigatórios antes de registrar.");return;}
  const result=calcRecord(meta,form);
  setRecords(old=>[...old,{...form,...result,metaTitulo:meta.titulo,id:crypto.randomUUID(),criadoEm:new Date().toISOString()}]);
  setPage("historico");
 }
 async function readImport(file){
  setImportError("");setImportInfo(null);
  if(!file)return;
  try{
   const data=await file.arrayBuffer();
   const wb=XLSX.read(data,{type:"array"});
   const sheets=wb.SheetNames.map(name=>{
    const rows=XLSX.utils.sheet_to_json(wb.Sheets[name],{defval:""});
    return {name,rows,count:rows.length,headers:rows.length?Object.keys(rows[0]):[]};
   });
   setImportInfo({name:file.name,sheets,total:sheets.reduce((n,s)=>n+s.count,0)});
  }catch{setImportError("Não foi possível ler esse arquivo. Confira se é um Excel ou CSV válido.");}
 }
 function exportReport(){
  const rows=records.map(r=>({Data:dateFmt(r.data),Meta:r.metaTitulo,Faixa:r.faixa,"Atingimento (%)":r.percentual,"Pontuação":r.score,Observações:r.observacao}));
  const ws=XLSX.utils.json_to_sheet(rows.length?rows:[{Aviso:"Nenhuma atualização registrada"}]);
  const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,"Histórico");
  XLSX.writeFile(wb,"Farol_Produtividade_2026.xlsx");
 }
 const notice=<div className="notice"><ShieldCheck size={20}/><div><b>Modo de preparação — dados ainda não sincronizados</b><p>Os lançamentos desta tela ficam apenas nesta sessão. A gravação permanente será habilitada após definir o acesso seguro ao Firestore e Storage.</p></div><small>AMBIENTE</small></div>;

 return <div className="shell">
  {mobile&&<button className="scrim" onClick={()=>setMobile(false)} aria-label="Fechar menu"/>}
  <aside className={mobile?"sidebar open":"sidebar"}>
   <div className="brand"><img className="eixo-logo" src={logoUrl} alt="EIXO SP"/><div className="brand-divider"/><div><b>FAROL DAS METAS</b><small>EQUIPE DANIEL · 2026</small></div><button className="close-menu" onClick={()=>setMobile(false)}><X size={18}/></button></div>
   <div className="unit"><i/> EQUIPE DANIEL <span className="public-label">ACESSO POR LINK</span></div><p className="nav-label">ACOMPANHAMENTO</p>
   <nav>{menu.map(([label,Icon,id])=><button key={id} onClick={()=>go(id)} className={page===id?"nav-link selected":"nav-link"}><Icon size={18}/>{label}</button>)}</nav>
   <div className="side-bottom"><div className="help-card"><CircleHelp size={19}/><b>Precisa de ajuda?</b><p>Veja orientações para atualizar seus indicadores.</p><button onClick={()=>setHelp(true)}>Ver orientações <ArrowUpRight size={14}/></button></div><div className="user"><div>GF</div><span><b>Gestão de Frotas</b><small>Responsável pelos dados</small></span></div></div>
  </aside>
  <main><header className="topbar"><div className="crumb"><button className="hamb" onClick={()=>setMobile(true)}><Menu size={20}/></button>Farol de Produtividade <span>/</span> <b>{pageTitle}</b></div><div className="top-right"><span><CalendarDays size={15}/>{todayLabel}</span>{canEdit?<button className="auth-action" onClick={()=>signOut(auth)}>Sair · {user.email}</button>:<button className="auth-action" onClick={()=>setLoginOpen(true)}>Entrar</button>}<div className="user-badge">GF</div></div></header>
   <div className="content">
    <section className="intro"><div><div className="eyebrow"><i/> FAROL DAS METAS · EQUIPE DANIEL</div><h1>{page==="inicio"?"Dashboard de objetivos":pageTitle}</h1><p>Visão executiva para priorizar ações, acompanhar desvios e tomar decisões.</p></div><button className="primary" onClick={()=>{setForm({...emptyForm});go("atualizacao")}}><Plus size={17}/> Nova atualização</button></section>
    {notice}
    <section className="panel team-panel"><div className="panel-head"><div><h2>Equipe Daniel</h2><p>Responsáveis pelo acompanhamento das metas</p></div><button onClick={()=>go("equipe")}>Gerenciar fotos <ArrowUpRight size={14}/></button></div><div className="team-row">{teamMembers.map(person=><div className="team-mini" key={person.id}>{teamPhotos[person.id]?<img src={teamPhotos[person.id]} alt={"Foto de "+person.name}/>:<div className="team-placeholder">{person.initials}</div>}<div className="team-mini-info"><span><b>{person.name}</b><small>{person.role}</small></span><div className="speech-bubble">{teamPhrases[person.id]}</div></div></div>)}</div></section>
    {page==="inicio"&&<><section className="stats"><article className="stat featured"><label>DESEMPENHO GERAL</label><strong>{completed?fmt(totalScore):"—"} <small>/ 100 pts</small></strong><span>{completed} de 5 metas com lançamento</span></article><article className="stat"><label>METAS CADASTRADAS</label><strong>05</strong><span>Peso total de <b>100 pontos</b></span></article><article className="stat"><label>ATUALIZAÇÕES</label><strong>{records.length.toString().padStart(2,"0")}</strong><span>Lançamentos nesta sessão</span></article><article className="stat"><label>EVIDÊNCIAS</label><strong>{files.length.toString().padStart(2,"0")}</strong><span>Arquivos selecionados nesta sessão</span></article></section>
     <section className="decision-strip"><div><span className="signal green-signal"/><b>{latestByMeta.filter(x=>traffic(x.record)==="green").length} no verde</b><small>Meta atingida</small></div><div><span className="signal orange-signal"/><b>{latestByMeta.filter(x=>traffic(x.record)==="orange").length} no laranja</b><small>Atenção / plano de ação</small></div><div><span className="signal red-signal"/><b>{latestByMeta.filter(x=>traffic(x.record)==="red").length} no vermelho</b><small>Prioridade imediata</small></div><div><span className="signal gray-signal"/><b>{latestByMeta.filter(x=>traffic(x.record)==="no-data").length} sem dados</b><small>Atualização necessária</small></div></section><section className="columns"><article className="panel"><div className="panel-head"><div><h2>Semáforo dos objetivos</h2><p>Leitura rápida para direcionar decisões da equipe</p></div><button onClick={()=>go("metas")}>Ver todas <ArrowUpRight size={15}/></button></div><div className="goals">{latestByMeta.map(({meta,record})=>{const Icon=icons[meta.id];return <button className="goal" key={meta.id} onClick={()=>{setForm(f=>({...f,metaId:meta.id}));go("atualizacao")}}><div className={"goal-icon "+meta.id}><Icon size={19}/></div><div className="goal-main"><div><b>{meta.titulo}</b><strong>{meta.peso} pts</strong></div><div className={"bar "+traffic(record)}><i style={{width:(record?.pontosPercentuais||0)+"%"}}/></div><small>{record?record.faixa+" · "+fmt(record.score)+" pontos":meta.descricao}</small></div><span className={"traffic-pill "+traffic(record)}>{traffic(record)==="green"?"VERDE":traffic(record)==="orange"?"LARANJA":traffic(record)==="red"?"VERMELHO":"SEM DADOS"}</span></button>})}</div></article>
     <article className="panel evolution"><div className="panel-head"><div><h2>Decisões e acompanhamento</h2><p>O que precisa de atenção neste ciclo</p></div><button onClick={()=>go("historico")}>Histórico <ArrowUpRight size={15}/></button></div>{latestByMeta.filter(x=>traffic(x.record)!=="green").length===0?<div className="decision-empty"><CheckCircle2/><b>Todos os objetivos atualizados estão no verde</b><small>Mantenha o acompanhamento periódico.</small></div>:<div className="decision-list">{latestByMeta.filter(x=>traffic(x.record)!=="green").map(({meta,record})=><div key={meta.id}><span className={"signal "+(traffic(record)==="red"?"red-signal":traffic(record)==="orange"?"orange-signal":"gray-signal")}/><div><b>{meta.titulo}</b><small>{record?record.faixa:"Sem atualização registrada"}</small></div><strong>{record?fmt(record.score)+" pts":"Atualizar"}</strong></div>)}</div>}<footer><i/> Critérios do farol <span>Verde ≥ 51% · Laranja 31–50% · Vermelho ≤ 30%</span></footer></article></section>
<section className="columns lower"><article className="panel"><div className="panel-head"><div><h2>Ações rápidas</h2><p>Alimente o farol com novos dados</p></div></div><div className="actions"><button onClick={()=>go("atualizacao")}><CalendarDays/><b>Atualização diária</b><small>Registrar resultado</small><ArrowUpRight/></button><button onClick={()=>go("importacao")}><CloudUpload/><b>Importar planilha</b><small>Excel ou CSV</small><ArrowUpRight/></button><button onClick={()=>go("evidencias")}><FileCheck2/><b>Anexar evidência</b><small>PDF, Excel ou imagem</small><ArrowUpRight/></button></div></article><article className="panel"><div className="panel-head"><div><h2>Critérios de avaliação</h2><p>Faixas definidas para o ciclo 2026</p></div><ShieldCheck/></div><div className="criteria"><p><i className="green"/><span><b>51% a 100%</b><small>100% da pontuação da meta</small></span></p><p><i className="yellow"/><span><b>31% a 50%</b><small>50% da pontuação da meta</small></span></p><p><i className="red"/><span><b>0% a 30%</b><small>0% da pontuação da meta</small></span></p></div></article></section></>}


    {page==="equipe"&&<section className="panel"><div className="panel-head"><div><h2>Equipe Daniel</h2><p>Edite nomes, fotos e frases individuais. Depois de escolher uma foto, clique em Salvar equipe para enviá-la ao Storage e mantê-la nos próximos acessos.</p></div>{canEdit?<button className="primary" onClick={saveTeam} disabled={savingTeam}><Save size={15}/>{savingTeam?"Salvando...":"Salvar equipe"}</button>:<button onClick={()=>setLoginOpen(true)}>Entrar para editar</button>}</div><div className="team-grid">{teamMembers.map(person=><article className="team-card" key={person.id}><label className="portrait-upload">{teamPhotos[person.id]?<img src={teamPhotos[person.id]} alt={"Foto de "+person.name}/>:<div className="portrait-empty"><CloudUpload/><b>Adicionar foto</b><small>Proporção 3 × 4</small></div>}<input type="file" accept="image/png,image/jpeg,image/webp" disabled={!canEdit} onChange={e=>{const file=e.target.files?.[0];if(file){if(file.size>5*1024*1024){setTeamMessage("A foto deve ter no máximo 5 MB.");return;}const url=URL.createObjectURL(file);setTeamPhotos(old=>({...old,[person.id]:url}));setTeamPhotoFiles(old=>({...old,[person.id]:file}));}}}/></label>{canEdit?<label className="field team-name-editor"><span>Nome</span><input value={person.name} maxLength="60" onChange={e=>setTeamMembers(old=>old.map(p=>p.id===person.id?{...p,name:e.target.value}:p))}/></label>:<h3>{person.name}</h3>}<span>{person.role}</span><label className="phrase-editor"><span>Frase de efeito</span><textarea rows="3" maxLength="120" disabled={!canEdit} value={teamPhrases[person.id]||""} onChange={e=>setTeamPhrases(old=>({...old,[person.id]:e.target.value}))} placeholder="Digite uma frase para aparecer no balão..."/><small>{(teamPhrases[person.id]||"").length}/120 caracteres</small></label><small>Equipe Daniel · Farol das Metas</small></article>)}</div>{teamMessage&&<p className="muted">{teamMessage}</p>}<p className="muted">{canEdit?"Você está conectado como "+user.email+". Salve as alterações para publicar nomes, fotos e frases para todos.":"A equipe pode ser visualizada por qualquer pessoa. Entre com uma das contas autorizadas para editar."}</p></section>}
    {page==="metas"&&<section className="panel"><div className="panel-head"><div><h2>Metas do ciclo 2026</h2><p>Critérios, pesos e indicadores de acompanhamento</p></div></div><div className="meta-grid">{metas.map(m=>{const Icon=icons[m.id];const r=[...records].reverse().find(x=>x.metaId===m.id);return <article className="meta-card" key={m.id}><div className={"goal-icon "+m.id}><Icon size={20}/></div><div className="meta-card-title"><span>META {m.numero}</span><b>{m.peso} pontos</b></div><h3>{m.titulo}</h3><p>{m.descricao}</p><div className="meta-evidence"><b>Evidência esperada</b><span>{m.evidencia}</span></div><div className="meta-result"><span>{r?("Último resultado: "+r.faixa):"Aguardando lançamento"}</span><button onClick={()=>{setForm({...emptyForm,metaId:m.id});go("atualizacao")}}>Atualizar <ArrowUpRight size={14}/></button></div></article>})}</div></section>}

    {page==="atualizacao"&&<section className="panel form-panel"><div className="panel-head"><div><h2>Registrar resultado da meta</h2><p>Informe os dados do período e a aplicação calcula a pontuação automaticamente.</p></div><span className="draft-tag">RASCUNHO DA SESSÃO</span></div><form onSubmit={saveRecord}><div className="form-grid"><label className="field"><span>Meta</span><select value={form.metaId} onChange={e=>update("metaId",e.target.value)}>{metas.map(m=><option value={m.id} key={m.id}>{m.numero} · {m.titulo}</option>)}</select></label><Field label="Data de referência" type="date" value={form.data} onChange={v=>update("data",v)}/></div><div className="selected-meta"><b>{activeMeta.titulo}</b><span>Peso: {activeMeta.peso} pontos · {activeMeta.unidade==="reducao_relativa"?"Melhoria relativa esperada: 5%":"Indicador percentual"}</span><p>{activeMeta.descricao}</p></div>
      {activeMeta.unidade==="reducao_relativa"?<div className="form-grid"><Field label="Valor de referência (período-base)" value={form.referencia} onChange={v=>update("referencia",v)} hint="Ex.: quantidade de alarmes no período-base"/><Field label="Valor atual" value={form.atual} onChange={v=>update("atual",v)} hint="Informe o mesmo indicador no período atual"/></div>:<div className="form-grid"><Field label={activeMeta.id==="multas"?"Total de multas recebidas":activeMeta.id==="documentacao"?"Total de documentos obrigatórios":"Total de NFs e rateios"} value={form.total} onChange={v=>update("total",v)}/><Field label={activeMeta.id==="multas"?"Processos controlados no NextFleet":activeMeta.id==="documentacao"?"Documentos válidos e atualizados":"NFs e rateios processados"} value={form.concluido} onChange={v=>update("concluido",v)}/></div>}
      <label className="field"><span>Observações do período</span><textarea rows="3" value={form.observacao} onChange={e=>update("observacao",e.target.value)} placeholder="Descreva ocorrências, justificativas ou ações realizadas..."/></label>
      <div className="form-actions"><button type="button" className="secondary" onClick={()=>go("metas")}>Cancelar</button><button className="primary" type="submit"><Save size={16}/> Registrar na sessão</button></div>
     </form></section>}

    {page==="importacao"&&<section className="panel"><div className="panel-head"><div><h2>Importar dados de planilhas</h2><p>Leia arquivos Excel e confira abas, colunas e quantidade de registros antes de qualquer gravação.</p></div><FileSpreadsheet/></div><div className="upload-zone" onClick={()=>fileRef.current?.click()}><input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" hidden onChange={e=>readImport(e.target.files?.[0])}/><CloudUpload size={30}/><b>Selecionar planilha</b><span>Arraste ou clique para escolher .xlsx, .xls ou .csv</span><small>Prévia de leitura; nenhuma informação será gravada.</small></div>{importError&&<p className="error-text">{importError}</p>}{importInfo&&<div className="import-result"><div className="import-summary"><CheckCircle2/><div><b>{importInfo.name}</b><span>{importInfo.sheets.length} abas encontradas · {importInfo.total} linhas de dados</span></div></div>{importInfo.sheets.map(s=><details className="sheet-preview" key={s.name} open><summary>{s.name}<span>{s.count} linhas · {s.headers.length} colunas</span></summary>{s.count? <div className="table-wrap"><table><thead><tr>{s.headers.slice(0,6).map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{s.rows.slice(0,4).map((row,i)=><tr key={i}>{s.headers.slice(0,6).map(h=><td key={h}>{String(row[h]??"")}</td>)}</tr>)}</tbody></table></div>:<p className="muted">Aba sem registros.</p>}</details>)}</div>}</section>}

    {page==="evidencias"&&<section className="panel"><div className="panel-head"><div><h2>Central de evidências</h2><p>Selecione documentos que comprovam os resultados de cada meta.</p></div><FileCheck2/></div><div className="upload-zone" onClick={()=>document.getElementById("evidence-input")?.click()}><input id="evidence-input" type="file" multiple accept=".pdf,.xlsx,.xls,.csv,.png,.jpg,.jpeg" hidden onChange={e=>setFiles(old=>[...old,...Array.from(e.target.files||[]).map(f=>({id:crypto.randomUUID(),name:f.name,size:f.size,type:f.type}))])}/><CloudUpload size={30}/><b>Adicionar evidências</b><span>PDF, Excel, CSV ou imagem</span><small>Arquivos selecionados ficam apenas nesta sessão; ainda não são enviados ao Storage.</small></div>{files.length>0&&<div className="file-list">{files.map(f=><div key={f.id}><FileCheck2/><span><b>{f.name}</b><small>{(f.size/1024).toFixed(0)} KB</small></span><button onClick={()=>setFiles(old=>old.filter(x=>x.id!==f.id))}>Remover</button></div>)}</div>}</section>}

    {page==="historico"&&<section className="panel"><div className="panel-head"><div><h2>Histórico de atualizações</h2><p>Registros realizados nesta sessão de trabalho.</p></div><span className="draft-tag">NÃO SINCRONIZADO</span></div>{records.length===0?<div className="empty-chart"><div><FileClock size={23}/></div><b>Nenhum lançamento registrado</b><p>As atualizações realizadas aparecerão aqui.</p><button className="primary" onClick={()=>go("atualizacao")}>Criar primeira atualização</button></div>:<div className="table-wrap"><table><thead><tr><th>Data</th><th>Meta</th><th>Resultado</th><th>Atingimento</th><th>Pontos</th><th>Observações</th></tr></thead><tbody>{[...records].reverse().map(r=><tr key={r.id}><td>{dateFmt(r.data)}</td><td>{r.metaTitulo}</td><td><span className="result-pill">{r.faixa}</span></td><td>{r.percentual===null?"—":fmt(r.percentual)+"%"}</td><td><b>{fmt(r.score)}</b></td><td>{r.observacao||"—"}</td></tr>)}</tbody></table></div>}</section>}

    {page==="relatorios"&&<section className="panel"><div className="panel-head"><div><h2>Relatórios e exportação</h2><p>Exporte os lançamentos realizados nesta sessão para Excel.</p></div><FileSpreadsheet/></div><div className="report-card"><div className="report-icon"><FileSpreadsheet/></div><div><b>Relatório de produtividade 2026</b><p>Planilha com data, meta, faixa de atingimento, pontuação e observações.</p><span>{records.length} lançamentos disponíveis</span></div><button className="primary" onClick={exportReport}><Download size={16}/> Exportar Excel</button></div><p className="muted">A exportação contém somente os registros disponíveis nesta sessão. A consolidação histórica será ativada após a conexão segura com o banco de dados.</p></section>}
    <footer className="page-footer">FAROL DAS METAS · EQUIPE DANIEL <span>2026 · EIXO SP</span></footer>
   </div>
  </main>
  {loginOpen&&<div className="modal-bg" onClick={()=>setLoginOpen(false)}><form className="modal login-modal" onSubmit={login} onClick={e=>e.stopPropagation()}><button type="button" className="modal-x" onClick={()=>setLoginOpen(false)}><X/></button><ShieldCheck size={28}/><h2>Acesso da equipe</h2><p>Entre com o e-mail autorizado para editar nomes, fotos e frases.</p><label className="field"><span>E-mail</span><input type="email" autoComplete="username" value={loginEmail} onChange={e=>setLoginEmail(e.target.value)} required/></label><label className="field"><span>Senha</span><input type="password" autoComplete="current-password" value={loginPassword} onChange={e=>setLoginPassword(e.target.value)} required/></label>{loginError&&<p className="error-text">{loginError}</p>}<button className="primary" type="submit" disabled={!authReady||!isFirebaseConfigured}>Entrar</button><small>O acesso é individual e controlado pelo Firebase.</small></form></div>}{help&&<div className="modal-bg" onClick={()=>setHelp(false)}><div className="modal" onClick={e=>e.stopPropagation()}><button className="modal-x" onClick={()=>setHelp(false)}><X/></button><CircleHelp size={28}/><h2>Orientações do Farol</h2><p>Registre os indicadores usando o mesmo critério e período da referência. Nas metas relativas, compare o valor atual com o período-base. Nas metas percentuais, informe o total e a quantidade concluída. Anexe evidências para comprovar os resultados. Nesta etapa, os dados são apenas prévias locais.</p><button className="primary" onClick={()=>setHelp(false)}>Entendi</button></div></div>}
 </div>;
}