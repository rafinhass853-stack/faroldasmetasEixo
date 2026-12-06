import {useState} from "react";
import JSZip from "jszip";
import {collection,doc,getDoc,getDocs,setDoc,serverTimestamp} from "firebase/firestore";
import {getMetadata,ref,uploadBytesResumable} from "firebase/storage";
import {db,storage} from "../services/firebase";
import {readCrlvPdf} from "../utils/crlvPdf";

const MAX_ZIP_BYTES = 750 * 1024 * 1024;
const MAX_PDF_BYTES = 15 * 1024 * 1024;
const MAX_PDFS = 750;
const plate = value => String(value || "").toUpperCase().replace(/[^A-Z0-9]/g,"");
const ident = value => String(value || "").toUpperCase().replace(/[^A-Z0-9]/g,"");
const clean = value => String(value || "").trim();
const validValue = value => value !== undefined && value !== null && clean(value) !== "";
const displayError = error => error?.message || String(error);
const dateISO = value => {
  const match = String(value || "").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return match ? match[3] + "-" + match[2] + "-" + match[1] : "";
};
async function sha256(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,"0")).join("");
}
function indexVehicles(records) {
  const byPlate = new Map(), byRenavam = new Map(), byChassi = new Map();
  records.forEach(record => {
    const p = plate(record.placa || record.id);
    if (p) byPlate.set(p, record);
    const r = clean(record.renavam || record.dadosCrlv?.renavam || record.dadosDocumentais?.renavam).replace(/\D/g,"");
    if (r) byRenavam.set(r, record);
    const c = ident(record.chassi || record.dadosCrlv?.chassi || record.dadosDocumentais?.chassi);
    if (c) byChassi.set(c, record);
  });
  return {byPlate,byRenavam,byChassi};
}
function classify(data, checksum, archivePath, index, alreadySeen) {
  const item = {id:checksum,archivePath,nome:archivePath.split("/").pop(),...data,alertas:[...(data.alertas || [])],tipo:"novo",motivo:"",gravado:false};
  if (alreadySeen.has(checksum)) {
    item.tipo = "duplicado";
    item.motivo = "Mesmo PDF repetido dentro do ZIP";
    return item;
  }
  alreadySeen.add(checksum);
  if (data.incompletos.length) {
    item.tipo = "revisao";
    item.motivo = "Campos essenciais não identificados: " + data.incompletos.join(", ");
    return item;
  }
  const byPlate = index.byPlate.get(data.placa);
  const byRenavam = index.byRenavam.get(data.renavam);
  const byChassi = index.byChassi.get(data.chassi);
  const matches = [byPlate,byRenavam,byChassi].filter(Boolean);
  if (matches.some(m => m.id !== matches[0].id)) {
    item.tipo = "revisao";
    item.motivo = "Placa, RENAVAM e chassi apontam para cadastros diferentes";
    return item;
  }
  if (byPlate && ((byPlate.renavam && clean(byPlate.renavam).replace(/\D/g,"") !== data.renavam) ||
    (byPlate.chassi && ident(byPlate.chassi) !== data.chassi))) {
    item.tipo = "revisao";
    item.motivo = "Placa existente com RENAVAM ou chassi divergente";
    return item;
  }
  if ((byRenavam && plate(byRenavam.placa || byRenavam.id) !== data.placa) ||
    (byChassi && plate(byChassi.placa || byChassi.id) !== data.placa)) {
    item.tipo = "revisao";
    item.motivo = "RENAVAM ou chassi já vinculado a outra placa";
    return item;
  }
  item.tipo = byPlate ? "existente" : "novo";
  item.veiculoId = byPlate?.id || data.placa;
  if (byPlate?.exercicioCrlv && Number(byPlate.exercicioCrlv) > Number(data.exercicioCrlv))
    item.alertas.push("Documento anterior ao exercício já cadastrado: somente histórico");
  return item;
}

export default function CrlvZipImporter({canEdit,onImported}) {
  const [results,setResults] = useState([]);
  const [processing,setProcessing] = useState(false);
  const [saving,setSaving] = useState(false);
  const [scanned,setScanned] = useState(0);
  const [sent,setSent] = useState(0);
  const [message,setMessage] = useState("");
  const [fileName,setFileName] = useState("");
  const [pdfCount,setPdfCount] = useState(0);
  const [ignored,setIgnored] = useState(0);
  const [progressBytes,setProgressBytes] = useState(0);
  const [currentFile,setCurrentFile] = useState("");
  // Referências dos arquivos ficam na memória desta tela, nunca no Firestore.
  const [archive,setArchive] = useState(null);
  const counts = {
    novo:results.filter(r=>r.tipo==="novo").length,
    existente:results.filter(r=>r.tipo==="existente").length,
    revisao:results.filter(r=>r.tipo==="revisao").length,
    duplicado:results.filter(r=>r.tipo==="duplicado").length,
    falha:results.filter(r=>r.tipo==="falha").length,
    alerta:results.filter(r=>r.alertas?.length && ["novo","existente"].includes(r.tipo)).length
  };
  async function inspect(file) {
    if (!file || !canEdit || processing || saving) return;
    setResults([]);setArchive(null);setScanned(0);setPdfCount(0);
    setSent(0);setIgnored(0);setFileName(file.name);setMessage("");
    if (!/\.zip$/i.test(file.name) || file.size > MAX_ZIP_BYTES) {
      setMessage("Selecione um arquivo .ZIP de até 750 MB.");return;
    }
    setProcessing(true);
    const found=[];
    try {
      if (!db || !storage) throw Error("Firebase não está configurado.");
      const zip = await JSZip.loadAsync(await file.arrayBuffer(),{checkCRC32:false});
      const entries = Object.values(zip.files).filter(f=>!f.dir);
      const candidates = entries.filter(f=>/\.pdf$/i.test(f.name) && !f.name.startsWith("__MACOSX/"));
      setIgnored(entries.length-candidates.length);
      if (!candidates.length) throw Error("Nenhum arquivo PDF encontrado no ZIP.");
      if (candidates.length > MAX_PDFS) throw Error("Este importador aceita até " + MAX_PDFS + " PDFs por ZIP.");
      setPdfCount(candidates.length);
      const [fleetSnap,archiveSnap] = await Promise.all([
        getDocs(collection(db,"veiculos")),getDocs(collection(db,"documentacao_veiculos"))
      ]);
      const fleet = fleetSnap.docs.map(d=>({id:d.id,...d.data()}));
      const index = indexVehicles(fleet);
      const archivePlates = new Set(archiveSnap.docs.map(d=>plate(d.data().placa || d.id)));
      const hashes = new Set();
      for (const entry of candidates) {
        setCurrentFile(entry.name);
        try {
          if (entry._data?.uncompressedSize > MAX_PDF_BYTES)
            throw Error("PDF maior que 15 MB.");
          const bytes = await entry.async("uint8array");
          if (bytes.length > MAX_PDF_BYTES) throw Error("PDF maior que 15 MB.");
          const hash = await sha256(bytes);
          const extracted = await readCrlvPdf(bytes);
          const row = classify(extracted,hash,entry.name,index,hashes);
          if (row.tipo==="novo" && archivePlates.has(row.placa))
            row.alertas.push("Placa já presente na base documental auxiliar; cadastro mestre será vinculado pela placa");
          found.push(row);
        } catch(error) {
          found.push({id:entry.name,nome:entry.name.split("/").pop(),archivePath:entry.name,
            tipo:"falha",motivo:displayError(error),alertas:[],gravado:false});
        }
        setScanned(found.length);
        if (found.length % 10 === 0) setResults([...found]);
      }
      setResults([...found]);
      setArchive(zip);
      setMessage("Análise concluída. Revise as divergências e confirme somente os documentos válidos. Nenhuma alteração foi gravada.");
    } catch (error) {
      setMessage("Não foi possível preparar o ZIP: " + displayError(error));
      setResults([]);
    } finally {
      setProcessing(false);setCurrentFile("");
    }
  }

  async function persist(row,entry) {
    const bytes = await entry.async("uint8array");
    const checksum = await sha256(bytes);
    if (checksum !== row.id) throw Error("PDF foi alterado desde a prévia.");
    const id = row.veiculoId || row.placa;
    const vehicleRef = doc(db,"veiculos",id);
    const snap = await getDoc(vehicleRef);
    const existing = snap.exists() ? snap.data() : {};
    const originalPlate = plate(existing.placa || snap.id);
    if (snap.exists() && originalPlate !== row.placa) throw Error("Placa do cadastro mudou. Reanalise o arquivo.");
    if ((existing.renavam && clean(existing.renavam).replace(/\D/g,"") !== row.renavam) ||
      (existing.chassi && ident(existing.chassi) !== row.chassi))
      throw Error("Conflito de RENAVAM/chassi detectado ao salvar; documento não gravado.");
    const documentRef = doc(db,"veiculos",id,"documentos","crlv_" + checksum);
    const exists = await getDoc(documentRef);
    if (exists.exists()) return "duplicado";
    const storagePath = "veiculos/" + id + "/crlv/" + checksum + ".pdf";
    const objectRef = ref(storage,storagePath);
    let uploaded = false;
    try { await getMetadata(objectRef);uploaded = true; }
    catch(error) { if (error.code !== "storage/object-not-found") throw error; }
    if (!uploaded) {
      const task = uploadBytesResumable(objectRef,bytes,{contentType:"application/pdf",
        customMetadata:{sha256:checksum,placa:row.placa,exercicio:row.exercicioCrlv}});
      await new Promise((resolve,reject)=>task.on("state_changed",state=>{
        setProgressBytes(Math.round(100*state.bytesTransferred/Math.max(1,state.totalBytes)));
      },reject,resolve));
    }
    // Dados operacionais (prefixo, status, locadora, centro de custo etc.) não são sobrescritos.
    const patch = {placa:row.placa,atualizadoEm:new Date().toISOString(),origemCrlv:"Importação ZIP"};
    const fields = ["renavam","chassi","modelo","marca","anoFabricacao","anoModelo",
      "cor","combustivel","categoria","especieTipo"];
    fields.forEach(key=>{if (validValue(row[key]) && !validValue(existing[key])) patch[key]=row[key];});
    const currentYear = Number(existing.exercicioCrlv || 0);
    const incomingYear = Number(row.exercicioCrlv || 0);
    if (incomingYear >= currentYear) {
      patch.exercicioCrlv = row.exercicioCrlv;
      patch.statusCrlv = row.alertas.length ? "A conferir — alertas" : "Aguardando conferência";
      patch.alertasCrlv = row.alertas;
      patch.observacoesCrlv = row.observacoesCrlv || "";
      patch.proprietarioCrlv = row.proprietario || "";
      patch.dadosCrlv = Object.fromEntries(Object.entries(row)
        .filter(([key,value])=>!["id","tipo","nome","archivePath","alertas","incompletos","gravado","veiculoId","motivo"].includes(key)
          && ["string","number"].includes(typeof value)));
    }
    await setDoc(vehicleRef,patch,{merge:true});
    await setDoc(documentRef,{
      tipo:"crlv",nome:row.nome,path:storagePath,sha256:checksum,
      referencia:row.exercicioCrlv,emissao:dateISO(row.dataDocumento),
      validade:"",status:row.alertas.length?"Aguardando conferência — alertas":"Aguardando conferência",
      alertas:row.alertas,observacoes:row.observacoesCrlv || "",
      origem:"Importação ZIP",criadoEm:serverTimestamp(),criadoEmLocal:Date.now()
    },{merge:true});
    return "salvo";
  }

  async function confirm() {
    if (!canEdit || saving || processing || !archive) return;
    const pending = results.filter(r=>["novo","existente"].includes(r.tipo) && !r.gravado);
    if (!pending.length) {setMessage("Não há documentos pendentes de gravação.");return;}
    if (!window.confirm("Confirmar a importação de " + pending.length +
      " PDFs? Os registros serão criados/atualizados e os alertas preservados.")) return;
    setSaving(true);setSent(0);setProgressBytes(0);
    let success=0,duplicates=0,failures=0;
    const output = [...results];
    // Um por vez: evita excesso de conexões/leituras e limita uso de memória.
    for (const row of [...pending].sort((a,b)=>Number(a.exercicioCrlv)-Number(b.exercicioCrlv))) {
      setCurrentFile(row.nome);setProgressBytes(0);
      const i = output.findIndex(x=>x.id===row.id && x.archivePath===row.archivePath);
      try {
        const entry = archive.file(row.archivePath);
        if (!entry) throw Error("Arquivo ausente do ZIP.");
        const outcome = await persist(row,entry);
        output[i] = {...output[i],gravado:true,tipo:outcome==="duplicado"?"duplicado":output[i].tipo,
          motivo:outcome==="duplicado"?"Documento já anexado":output[i].motivo};
        if (outcome==="duplicado") duplicates++;else success++;
      } catch(error) {
        failures++;
        output[i] = {...output[i],tipo:"falha_gravacao",motivo:displayError(error)};
      }
      setSent(success+duplicates+failures);
      setResults([...output]);
    }
    setSaving(false);setArchive(null);setCurrentFile("");
    setMessage(success+" documentos gravados; "+duplicates+" duplicados ignorados; "+
      failures+" falhas ao gravar. Para tentar novamente as falhas, selecione o ZIP outra vez.");
    try {await onImported?.();}catch(error){setMessage(old=>old+" Atualize a página para recarregar a frota.");}
  }
  const approved = counts.novo + counts.existente;
  return <section className="panel" style={{padding:20,margin:"16px 0",border:"1px solid #dce5ef",borderRadius:14}}>
    <h3>Importar CRLV em massa — pasta ZIP</h3>
    <p>Selecione um ZIP com até {MAX_PDFS} documentos PDF (incluindo subpastas). O cadastro será conferido pela placa, RENAVAM e chassi; documentos antigos e restrições são importados com alerta.</p>
    <label className="field" style={{maxWidth:500}}>
      <span>Selecionar arquivo ZIP com os PDFs</span>
      <input type="file" accept=".zip,application/zip,application/x-zip-compressed"
        disabled={!canEdit || processing || saving}
        onChange={event=>{const file=event.target.files?.[0];event.target.value="";inspect(file);}}/>
    </label>
    {!canEdit&&<p>Entre com uma conta autorizada para importar documentos.</p>}
    {fileName&&<p><strong>Arquivo:</strong> {fileName} · {pdfCount} PDFs · {ignored} outros itens ignorados</p>}
    {(processing||saving)&&<div role="status">
      <p>{processing?"Analisando":"Enviando"}: {currentFile}</p>
      <progress style={{width:"100%"}} value={processing?scanned:sent} max={processing?pdfCount||1:approved||1}/>
      <p>{processing?scanned:sent} de {processing?pdfCount:approved} documentos {processing?"analisados":"processados"}
        {saving?" · upload atual "+progressBytes+"%":""}</p>
    </div>}
    {message&&<p role="status">{message}</p>}
    {results.length>0&&<>
      <div style={{display:"flex",gap:12,flexWrap:"wrap",margin:"16px 0"}}>
        {[["Novos",counts.novo],["Existentes",counts.existente],["Com alerta",counts.alerta],
          ["Revisar",counts.revisao],["Duplicados",counts.duplicado],["Falhas",counts.falha]].map(([label,value])=>
          <div key={label} style={{padding:12,border:"1px solid #dce5ef",borderRadius:10,minWidth:112}}>
            <small>{label}</small><div style={{fontSize:23,fontWeight:700}}>{value}</div>
          </div>)}
      </div>
      <div style={{maxHeight:350,overflow:"auto",border:"1px solid #e3e8f0",borderRadius:8}}>
        <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
          <thead><tr><th>Arquivo</th><th>Placa</th><th>Exercício</th><th>Ação</th><th>Alertas / motivo</th></tr></thead>
          <tbody>{results.map((r,i)=><tr key={r.id+"-"+i} style={{borderTop:"1px solid #edf0f4"}}>
            <td style={{padding:8}}>{r.nome}</td><td>{r.placa||"—"}</td><td>{r.exercicioCrlv||"—"}</td>
            <td>{r.gravado?"Concluído":r.tipo==="novo"?"Criar":r.tipo==="existente"?"Atualizar":r.tipo==="revisao"?"Revisar":r.tipo==="duplicado"?"Ignorar":"Falha"}</td>
            <td style={{color:r.alertas?.length?"#9a6700":undefined}}>{[...(r.alertas||[]),r.motivo].filter(Boolean).join(" · ")||"—"}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p><strong>Atenção:</strong> uma divergência de identificação bloqueia apenas o PDF correspondente. Exercício anterior não comprova sozinho atraso legal; o sistema pede conferência.</p>
      <button className="solid-btn" type="button" disabled={!canEdit||processing||saving||!archive||approved===0}
        onClick={confirm}>Confirmar importação de {approved} PDF(s)</button>
    </>}
    <p style={{fontSize:12,color:"#64748b",marginTop:12}}>Mantenha esta página aberta até o envio terminar. PDFs sem texto pesquisável ficam para revisão; nenhum dado é criado para arquivos ilegíveis.</p>
  </section>;
}
