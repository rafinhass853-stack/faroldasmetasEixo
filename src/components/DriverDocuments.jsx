import { formatDateBR } from "../utils/formatDateBR.js";
import {useEffect,useState} from "react";
import {collection,doc,getDoc,getDocs,setDoc,serverTimestamp,updateDoc} from "firebase/firestore";
import {LIMITE_PONTOS_CNH,normalizarCodigoIbutton,termoBotonDesatualizado} from "../utils/cadastroCondutor.js";
import {ref,uploadBytesResumable,getBlob} from "firebase/storage";
import {auth,db,storage} from "../services/firebase";
import {registrarAuditoria} from "../utils/auditoria.js";
const types=[["cnh","CNH"],["extrato_pontuacao","Extrato de pontuação CNH"],["termo_veiculo","Termo de Responsabilidade — Uso e Guarda de Veículos"],["termo_boton","Termo de Responsabilidade — Uso e Guarda de Identificador (Boton) Telemetria"]];
export default function DriverDocuments({driverId,canEdit}){
const [rows,setRows]=useState([]),[busy,setBusy]=useState(false),[progress,setProgress]=useState(0),[message,setMessage]=useState(""),[condutor,setCondutor]=useState(null);
async function load(){try{const [s,c]=await Promise.all([getDocs(collection(db,"condutores",driverId,"documentos")),getDoc(doc(db,"condutores",driverId))]);setRows(s.docs.map(d=>({id:d.id,...d.data()})));setCondutor(c.exists()?c.data():null);}catch(e){setMessage(e.message);}}
useEffect(()=>{setRows([]);setMessage("");if(driverId&&canEdit)load();},[driverId,canEdit]);
async function upload(type,file){if(!file||!canEdit||busy)return;if(!["application/pdf","image/jpeg","image/png"].includes(file.type)||file.size>=15*1024*1024){setMessage("Selecione PDF, JPG ou PNG com menos de 15 MB.");return;}
 let metadados={};
 if(type==="termo_boton"){
  const codigo=window.prompt("Código do iButton deste termo assinado (ex.: TKUA):",condutor?.["Número Ibutton"]||"");
  if(codigo===null){setMessage("Envio cancelado: informe o código do iButton do termo.");return;}
  metadados.ibuttonCodigo=normalizarCodigoIbutton(codigo);
 }
 if(type.startsWith("termo")){
  const tipo=window.prompt("Tipo de assinatura: caneta, govbr ou certificado_digital","caneta");
  if(tipo===null){setMessage("Envio cancelado: declare o tipo de assinatura.");return;}
  metadados.tipoAssinatura=["caneta","govbr","certificado_digital"].includes(tipo.trim())?tipo.trim():"caneta";
 }setBusy(true);setProgress(0);setMessage("");try{const d=doc(collection(db,"condutores",driverId,"documentos"));const path="condutores/"+driverId+"/"+type+"/"+d.id;const task=uploadBytesResumable(ref(storage,path),file,{contentType:file.type});await new Promise((resolve,reject)=>task.on("state_changed",s=>setProgress(Math.round(s.bytesTransferred/s.totalBytes*100)),reject,resolve));await setDoc(d,{tipo:type,nome:file.name,path,status:"Aguardando conferência",...metadados,criadoEm:serverTimestamp(),criadoEmLocal:Date.now()});registrarAuditoria({user:auth?.currentUser,acao:"Anexar documento do condutor",entidade:"condutores/documentos",entidadeId:driverId,detalhe:`Documento ${type} (${file.name})`});await load();setMessage("Arquivo enviado. Confira a assinatura antes de aprovar.");}catch(e){setMessage("Falha: "+e.message);}finally{setBusy(false);}}
async function review(row,status){if(!canEdit)return;
 // Conferir o extrato alimenta a trava de pontuação: o gestor lê os pontos
 // no documento e informa; >= limite bloqueia o condutor para reserva.
 let pontos=null;
 if(status==="Regular"&&row.tipo==="extrato_pontuacao"){
  const resposta=window.prompt("Pontuação ativa atual da CNH conforme o extrato (somente número):","");
  if(resposta===null){setMessage("Conferência cancelada: informe a pontuação do extrato para aprovar.");return;}
  pontos=Number(String(resposta).trim().replace(",","."));
  if(!Number.isFinite(pontos)||pontos<0){setMessage("Pontuação inválida: informe um número maior ou igual a zero.");return;}
 }
 let codigoTermo="";
 if(status==="Regular"&&row.tipo==="termo_boton"){
  codigoTermo=normalizarCodigoIbutton(row.ibuttonCodigo);
  if(!codigoTermo){
   const resposta=window.prompt("Código do iButton deste termo assinado (ex.: TKUA):",condutor?.["Número Ibutton"]||"");
   if(resposta===null){setMessage("Conferência cancelada: informe o código do iButton do termo.");return;}
   codigoTermo=normalizarCodigoIbutton(resposta);
   if(!codigoTermo){setMessage("Código do iButton inválido.");return;}
  }
 }
 try{
  await setDoc(doc(db,"condutores",driverId,"documentos",row.id),{status,conferidoEm:serverTimestamp(),...(codigoTermo?{ibuttonCodigo:codigoTermo}:{})},{merge:true});
  if(codigoTermo){
   // Grava o código conferido: se o iButton atual mudar depois, o
   // cadastro acusa termo desatualizado e cobra novo termo assinado.
   await updateDoc(doc(db,"condutores",driverId),{termoBotonIbuttonCodigo:codigoTermo});
   const atual=normalizarCodigoIbutton(condutor?.["Número Ibutton"]);
   setMessage(atual&&atual!==codigoTermo?`ALERTA: termo conferido é do iButton ${codigoTermo}, mas o cadastro está com ${atual} — termo desatualizado, condutor precisa assinar novo termo.`:`Termo do iButton ${codigoTermo} conferido como Regular.`);
  }
  if(pontos!==null){
   await updateDoc(doc(db,"condutores",driverId),{"Total Pontuação Ativa CNH Frota":pontos,"Consulta CNH Data":new Date().toISOString().slice(0,10)});
   setMessage(pontos>=LIMITE_PONTOS_CNH?`ALERTA: ${pontos} pontos na CNH — risco de perder a carteira (limite ${LIMITE_PONTOS_CNH}). Condutor bloqueado para reserva até regularizar.`:`Extrato conferido: ${pontos} pontos ativos na CNH, abaixo do limite de ${LIMITE_PONTOS_CNH}.`);
  }
  registrarAuditoria({user:auth?.currentUser,acao:status==="Regular"?"Aprovar conferência de documento":"Reprovar conferência de documento",entidade:"condutores/documentos",entidadeId:driverId,detalhe:`Documento ${row.tipo} (${row.nome||""})${pontos!==null?` · pontuação CNH informada: ${pontos}`:""}${codigoTermo?` · iButton do termo: ${codigoTermo}`:""}${row.tipoAssinatura?` · assinatura: ${row.tipoAssinatura}`:""}`});
  await load();
 }catch(e){setMessage(e.message);}}
async function download(row){try{const blob=await getBlob(ref(storage,row.path));const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=row.nome;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){setMessage("Falha ao baixar: "+e.message);}}
if(!canEdit||!driverId)return null;
const termoInfo=termoBotonDesatualizado(condutor,rows);
const rotuloAssinatura={caneta:"caneta",govbr:"gov.br",certificado_digital:"certificado digital"};
const conformes=types.filter(([type])=>rows.some(r=>r.tipo===type&&r.status==="Regular")).length;
return <section style={{padding:"18px 0",background:"#0B1120",borderRadius:20,paddingLeft:18,paddingRight:18,color:"#e5edff",margin:"14px 0"}}><h3 style={{color:"#FACC15"}}>Conformidade e documentos obrigatórios — {conformes}/4 ({Math.round(conformes/4*100)}%)</h3><p>Envie os documentos completos. A aprovação exige conferência pela equipe de Frotas. No app, o condutor baixa o termo já preenchido, assina a caneta ou pelo gov.br/digital e sobe o arquivo assinado.</p>
{condutor&&<p><strong>iButton atual:</strong> {condutor["Número Ibutton"]||"não cadastrado"}{condutor.termoBotonIbuttonCodigo?<> · <strong>Termo conferido:</strong> {condutor.termoBotonIbuttonCodigo}</>:null}</p>}
{termoInfo.desatualizado&&<p role="alert" style={{color:"#b42318",fontWeight:700}}>⚠️ Termo do iButton desatualizado — assine o novo termo com o código {termoInfo.codigoAtual}. Condutor bloqueado para reserva até o novo termo ser conferido.</p>}{message&&<p role="status">{message}</p>}{busy&&<progress max="100" value={progress}/>}<div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(240px,1fr))",gap:12}}>{types.map(([type,label])=>{const history=rows.filter(r=>r.tipo===type).sort((a,b)=>b.criadoEmLocal-a.criadoEmLocal);const st=history[0]?.status;const cor=st==="Regular"?"#22c55e":st?"#f59e0b":"#ef4444";const rot=st==="Regular"?"🟢 OK / vigente":st?"🟡 "+st:"🔴 Faltando";
return <article key={type} style={{background:"#111827",border:"2px solid "+cor,borderRadius:16,padding:16}}><h4 style={{color:"#fff",marginTop:0}}>{label}</h4><p style={{color:cor,fontWeight:800}}>{rot}</p><label> Anexar documento {type.startsWith("termo")?"assinado":""}<input type="file" accept=".pdf,.jpg,.jpeg,.png" disabled={busy} onChange={e=>{upload(type,e.target.files[0]);e.target.value="";}}/></label>{history.map((r,i)=><div key={r.id} style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center",marginTop:10}}><span>{i===0?"Atual":"Histórico"} · {r.nome} · {r.status} · {formatDateBR(r.criadoEm||r.criadoEmLocal)}{r.ibuttonCodigo?` · iButton ${r.ibuttonCodigo}`:""}{r.placa?` · placa ${r.placa}`:""}{r.categoriaVeiculo?` · categoria ${r.categoriaVeiculo}`:""}{r.tipoAssinatura?` · assinatura ${rotuloAssinatura[r.tipoAssinatura]||r.tipoAssinatura}`:""}{r.geradoPeloApp?" · gerado pelo app":""}{r.modeloManual?" · modelo em branco preenchido à mão":""}{r.semVeiculoFisico?" · sem veículo físico designado":""}</span><button type="button" className="outline-btn" onClick={()=>download(r)}>Baixar</button>{i===0&&<><button type="button" className="outline-btn" onClick={()=>review(r,"Regular")}>Aprovar conferência</button><button type="button" className="outline-btn" onClick={()=>review(r,"Reprovado")}>Reprovar</button></>}</div>)}</article>})}</div></section>;
}