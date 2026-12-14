import { formatDateBR } from "../utils/formatDateBR.js";
import {useEffect,useState} from "react";
import {collection,doc,getDocs,setDoc,serverTimestamp,updateDoc} from "firebase/firestore";
import {LIMITE_PONTOS_CNH} from "../utils/cadastroCondutor.js";
import {ref,uploadBytesResumable,getBlob} from "firebase/storage";
import {auth,db,storage} from "../services/firebase";
import {registrarAuditoria} from "../utils/auditoria.js";
const types=[["cnh","CNH"],["extrato_pontuacao","Extrato de pontuação CNH"],["termo_veiculo","Termo de Responsabilidade — Uso e Guarda de Veículos"],["termo_boton","Termo de Responsabilidade — Uso e Guarda de Identificador (Boton) Telemetria"]];
export default function DriverDocuments({driverId,canEdit}){
const [rows,setRows]=useState([]),[busy,setBusy]=useState(false),[progress,setProgress]=useState(0),[message,setMessage]=useState("");
async function load(){try{const s=await getDocs(collection(db,"condutores",driverId,"documentos"));setRows(s.docs.map(d=>({id:d.id,...d.data()})));}catch(e){setMessage(e.message);}}
useEffect(()=>{setRows([]);setMessage("");if(driverId&&canEdit)load();},[driverId,canEdit]);
async function upload(type,file){if(!file||!canEdit||busy)return;if(!["application/pdf","image/jpeg","image/png"].includes(file.type)||file.size>=15*1024*1024){setMessage("Selecione PDF, JPG ou PNG com menos de 15 MB.");return;}setBusy(true);setProgress(0);setMessage("");try{const d=doc(collection(db,"condutores",driverId,"documentos"));const path="condutores/"+driverId+"/"+type+"/"+d.id;const task=uploadBytesResumable(ref(storage,path),file,{contentType:file.type});await new Promise((resolve,reject)=>task.on("state_changed",s=>setProgress(Math.round(s.bytesTransferred/s.totalBytes*100)),reject,resolve));await setDoc(d,{tipo:type,nome:file.name,path,status:"Aguardando conferência",criadoEm:serverTimestamp(),criadoEmLocal:Date.now()});registrarAuditoria({user:auth?.currentUser,acao:"Anexar documento do condutor",entidade:"condutores/documentos",entidadeId:driverId,detalhe:`Documento ${type} (${file.name})`});await load();setMessage("Arquivo enviado. Confira a assinatura antes de aprovar.");}catch(e){setMessage("Falha: "+e.message);}finally{setBusy(false);}}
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
 try{
  await setDoc(doc(db,"condutores",driverId,"documentos",row.id),{status,conferidoEm:serverTimestamp()},{merge:true});
  if(pontos!==null){
   await updateDoc(doc(db,"condutores",driverId),{"Total Pontuação Ativa CNH Frota":pontos,"Consulta CNH Data":new Date().toISOString().slice(0,10)});
   setMessage(pontos>=LIMITE_PONTOS_CNH?`ALERTA: ${pontos} pontos na CNH — risco de perder a carteira (limite ${LIMITE_PONTOS_CNH}). Condutor bloqueado para reserva até regularizar.`:`Extrato conferido: ${pontos} pontos ativos na CNH, abaixo do limite de ${LIMITE_PONTOS_CNH}.`);
  }
  registrarAuditoria({user:auth?.currentUser,acao:status==="Regular"?"Aprovar conferência de documento":"Reprovar conferência de documento",entidade:"condutores/documentos",entidadeId:driverId,detalhe:`Documento ${row.tipo} (${row.nome||""})${pontos!==null?` · pontuação CNH informada: ${pontos}`:""}`});
  await load();
 }catch(e){setMessage(e.message);}}
async function download(row){try{const blob=await getBlob(ref(storage,row.path));const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=row.nome;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){setMessage("Falha ao baixar: "+e.message);}}
if(!canEdit||!driverId)return null;
return <section style={{padding:"18px 0"}}><h3>Documentos e termos assinados</h3><p>Envie os documentos completos. A aprovação exige conferência pela equipe de Frotas.</p>{message&&<p role="status">{message}</p>}{busy&&<progress max="100" value={progress}/>}<div style={{display:"grid",gap:12}}>{types.map(([type,label])=>{const history=rows.filter(r=>r.tipo===type).sort((a,b)=>b.criadoEmLocal-a.criadoEmLocal);return <article key={type} style={{border:"1px solid #d5dee9",borderRadius:8,padding:14}}><h4>{label}</h4><p>{history[0]?.status||"Pendente"}</p><label> Anexar documento {type.startsWith("termo")?"assinado":""}<input type="file" accept=".pdf,.jpg,.jpeg,.png" disabled={busy} onChange={e=>{upload(type,e.target.files[0]);e.target.value="";}}/></label>{history.map((r,i)=><div key={r.id} style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center",marginTop:10}}><span>{i===0?"Atual":"Histórico"} · {r.nome} · {r.status} · {formatDateBR(r.criadoEm||r.criadoEmLocal)}</span><button type="button" className="outline-btn" onClick={()=>download(r)}>Baixar</button>{i===0&&<><button type="button" className="outline-btn" onClick={()=>review(r,"Regular")}>Aprovar conferência</button><button type="button" className="outline-btn" onClick={()=>review(r,"Reprovado")}>Reprovar</button></>}</div>)}</article>})}</div></section>;
}