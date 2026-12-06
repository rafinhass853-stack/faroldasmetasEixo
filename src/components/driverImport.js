import * as XLSX from "xlsx";

export const CONDUTOR_COLUMNS = `id|Nome|Matrícula|Status|Grupo Economico|Status Condutor|Cargo|Cargo Agrupador|Cargo Sub Agrupador|Aplicação|Habilitado à Dirigir|Dirige Veículo Frota|Tipo Condutor Veículo|Documentação|Condutor Principal|Placa Veículo|Locadora Veículo|Permite Uso Pool Veículos|Permite Uso Carona Corporativa|Tipo Veículo|Situação Veículo|Condutor Secundário|Placa Veículo Secundário|Pertence Multi Condutores|Multi Condutores Grupo|Cargo Elegível à Veículo|Categoria Veículo Conforme Cargo|Região|Sub Região|Unidade|Base Gestão|Base Operacional|Divisão|Vice Presidência|Diretoria|Gerencia|Coordenação|Supervisão|Centro Custo|Centro Custo Descrição|Ordem Custeio|Telefone|CPF|RG|Data Nascimento|Idade|Endereço|Município|UF|RFID|Número Ibutton|Informação Adicional 1|Informação Adicional 2|Tipo Vínculo|Data Admissão|Data Demissão|Tempo Empresa|Em Afastamento|Motivo Afastamento|Inicio Afastamento|Término Afastamento|Possui Responsáveis|Curso Direção Defensiva|Número CNH|Categoria CNH|Validade CNH|Data Primeira CNH|Data Emissão CNH|UF CNH|CNH Exerce Atividade Remunerada|CNH Renach|Observação CNH|CNH Vencimento Status|CNH Validada|Data Última Atualização CNH|Tipo Atualização CNH|Tem Exame Toxicológico|Exame Toxicológico Validade|Tem Chamado INC|Data Ultima INC|Status Solicitação INC|Termo Responsabilidade|Quantidade Infrações Frota|Total Pontuação CNH Frota|Total Pontuação Ativa CNH Frota|Tem Recorte Assinatura CNH|Consulta CNH Pontuação Ativa|Consulta CNH Data|Consulta CNH Suspensa|Consulta CNH Impedimento|Consulta CNH Observação|Tem Extrato Pontuação CNH|Valor Total Infrações Frota (R$)|Data Última Infração Empresa|Banco|Banco Agência|Banco Conta|Banco Operação|Email|Copiar Email|Tem Acesso Sistema|Token Acesso|Nível de Acesso|Delegado Para Usuário Id|Responsável Imediato|Responsável 2º Nível|Responsável 3º Nível|Responsável 4º Nível|Responsável 5º Nível|Responsável 6º Nível|Data Último Abastecimento|Placa Último Abastecimento|Atualizado em|Atualizado Por`.split("|");

export const BOOL_FIELDS = new Set([
  "Em Afastamento","Possui Responsáveis","Habilitado à Dirigir","CNH Exerce Atividade Remunerada",
  "Tem Recorte Assinatura CNH","Tem Exame Toxicológico","Curso Direção Defensiva","Termo Responsabilidade",
  "Documentação","Dirige Veículo Frota","Cargo Elegível à Veículo","Condutor Principal",
  "Permite Uso Pool Veículos","Permite Uso Carona Corporativa",
  "Pertence Multi Condutores","Consulta CNH Suspensa","Tem Extrato Pontuação CNH",
  "Tem Acesso Sistema","Consulta CNH Impedimento"
]);

const DATE_FIELDS = new Set([
  "Data Nascimento","Data Admissão","Data Demissão","Inicio Afastamento","Término Afastamento",
  "Validade CNH","Data Primeira CNH","Data Emissão CNH","Data Última Atualização CNH",
  "Exame Toxicológico Validade","Data Último Abastecimento","Data Última Infração Empresa",
  "Consulta CNH Data","Data Ultima INC","Atualizado em"
]);
const norm = value => String(value ?? "").trim().toLowerCase()
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const digits = value => String(value ?? "").replace(/\D/g, "");
const textValue = value => {
  if (value == null) return "";
  if (typeof value === "number" && Number.isFinite(value)) return Number.isInteger(value) ? String(value) : String(value).replace(/\.0+$/, "");
  return String(value).trim().replace(/^'/, "").trim();
};
function excelDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === "number" && value > 0 && value < 100000) {
    const parts = XLSX.SSF.parse_date_code(value);
    if (parts) return new Date(parts.y, parts.m - 1, parts.d, parts.H || 0, parts.M || 0, Math.floor(parts.S || 0));
  }
  return null;
}
function isoDate(value) {
  if (value == null || value === "") return null;
  const dateObj = excelDate(value);
  if (dateObj) {
    const y = dateObj.getFullYear(), m = String(dateObj.getMonth()+1).padStart(2,"0"), d = String(dateObj.getDate()).padStart(2,"0");
    const hh = String(dateObj.getHours()).padStart(2,"0"), mm = String(dateObj.getMinutes()).padStart(2,"0"), ss = String(dateObj.getSeconds()).padStart(2,"0");
    return /[T ]\d{1,2}:\d{2}/.test(String(value)) || (value instanceof Date && (value.getHours() || value.getMinutes() || value.getSeconds()))
      ? `${y}-${m}-${d}T${hh}:${mm}:${ss}` : `${y}-${m}-${d}`;
  }
  const s = textValue(value);
  if (!s || /^(00\/00\/0000|0{4}-0{2}-0{2})/.test(s)) return null;
  let match = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (match) {
    const [,dd,mm,yyyy,hh,mi,ss] = match;
    const day=Number(dd), month=Number(mm), year=Number(yyyy);
    const check=new Date(year,month-1,day);
    if(check.getFullYear()!==year||check.getMonth()!==month-1||check.getDate()!==day)return null;
    const base=`${yyyy}-${mm.padStart(2,"0")}-${dd.padStart(2,"0")}`;
    return hh ? `${base}T${hh.padStart(2,"0")}:${mi}:${(ss||"00").padStart(2,"0")}` : base;
  }
  match=s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if(match){const [,y,m,d,hh,mi,ss]=match;const check=new Date(+y,+m-1,+d);if(check.getFullYear()!==+y||check.getMonth()!==+m-1||check.getDate()!==+d)return null;return hh?`${y}-${m}-${d}T${hh}:${mi}:${(ss||"00")}`:`${y}-${m}-${d}`;}
  return null;
}
function normalizeCell(field, value) {
  if (value == null || value === "") return DATE_FIELDS.has(field) ? null : "";
  if (DATE_FIELDS.has(field)) return isoDate(value);
  if (BOOL_FIELDS.has(field)) {
    const v = norm(value);
    return ["sim","s","yes","true","1"].includes(v);
  }
  if (field === "CPF") return digits(textValue(value));
  if (field === "Telefone") {
    if (typeof value === "number" && Number.isFinite(value)) return String(Math.trunc(value));
    const phone=textValue(value).replace(/\.0+$/, "");
    if (/^-?\d+(?:\.\d+)?e[+-]?\d+$/i.test(phone)) { const n=Number(phone); return Number.isFinite(n) ? String(Math.trunc(n)) : phone; }
    return digits(phone);
  }
  const v=textValue(value);
  if(["Quantidade Infrações Frota","Total Pontuação Ativa CNH Frota","Valor Total Infrações Frota (R$)"].includes(field)){const t=v.replace(/R\$|\s/g,"");const n=Number(t.includes(",")?t.replace(/\./g,"").replace(",","."):t);return Number.isFinite(n)?n:null;}
  if(field==="Email"||field==="Copiar Email")return v.toLowerCase();
  if(field==="Informação Adicional 1")return v;
  if(["Matrícula","Centro Custo","Número CNH","CNH Renach"].includes(field))return v;
  return v.toLocaleUpperCase("pt-BR");
}
function readCsv(text) {
  const lines = String(text).replace(/^\uFEFF/,"").split(/\r?\n/);
  const first = lines.find(line => line.trim()) || "";
  const candidates = [",",";","\t"];
  const delimiter = candidates.sort((a,b)=>(first.split(b).length-first.split(a).length))[0];
  const rows=[]; let row=[], cell="", quoted=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}
    else if(c===delimiter&&!quoted){row.push(cell);cell="";}
    else if((c==="\n"||c==="\r")&&!quoted){if(c==="\r"&&text[i+1]==="\n")i++;row.push(cell);if(row.some(v=>String(v).trim()))rows.push(row);row=[];cell="";}
    else cell+=c;
  }
  row.push(cell);if(row.some(v=>String(v).trim()))rows.push(row);
  return rows;
}

// Completa os campos oficiais vazios com os dados complementares do RH.
const SUPPLEMENT_ALIASES={
 "Matrícula":["Matricula","Matrícula3"],"Nome":["Nome3","Nome2","Nome9"],"Status":["Status2","Sit. Folha"],
 "Data Admissão":["Data Admissao"],"Data Demissão":["Dt. Demissao"],"Cargo":["Funcao Descricao"],
 "Centro Custo":["C Custo"],"Centro Custo Descrição":["C Custo Descricao"],"Diretoria":["Diretoria4"],
 "CPF":["CPF5","CPF4"],"Data Nascimento":["Data Nascimento6"],"Município":["Municipio de Trabalho","Municipio","Nome Muni"],
 "RG":["R.G."],"Responsável Imediato":["Gestor"],"Email":["Email8"],"Número CNH":["Numero Cart.Habil.","CNH"],
 "Categoria CNH":["Categoria CNH11","Categoria CNH6"],"Validade CNH":["Data de Validade CNH","Validade CNH7"],
 "Data Primeira CNH":["Primeira Habilitacao CNH","Data da primeira CNH"],"Data Emissão CNH":["Data Emissao CNH"],"UF CNH":["UF CNH10"]
};
function sourceSupplement(field,source){
 const get=name=>source.get(norm(name))??"";
 for(const alias of SUPPLEMENT_ALIASES[field]||[]){const value=get(alias);if(textValue(value)!=="")return value;}
 if(field==="Endereço"){
  const street=[textValue(get("Tipo Logradouro")),textValue(get("Endereco"))].filter(Boolean).join(" ");
  const parts=[[street,textValue(get("Numero"))].filter(Boolean).join(", "),[textValue(get("Complemento")),textValue(get("Bairro"))].filter(Boolean).join(" - "),[textValue(get("Municipio")),textValue(get("Estado"))].filter(Boolean).join(" - "),textValue(get("Cep"))?("CEP: "+textValue(get("Cep"))):""].filter(Boolean);
  return parts.join(", ").toLocaleUpperCase("pt-BR");
 }
 if(field==="Telefone"){
  const ddd=textValue(get("DDD Celular")),phone=textValue(get("Numero Celular"));
  if(ddd&&phone)return "("+ddd+") "+phone;
  const ddd2=textValue(get("DDD Telefone")),phone2=textValue(get("Telefone7"));
  if(ddd2&&phone2)return "("+ddd2+") "+phone2;
 }
 if(field==="UF"){const state=textValue(get("Estado"));if(/^[A-Za-z]{2}$/.test(state))return state;}
 return "";
}
export async function parseCondutoresFile(file) {
  const ext=String(file?.name||"").toLowerCase().split(".").pop();
  if(!["xlsx","xls","csv"].includes(ext))throw new Error("Formato inválido. Utilize XLSX, XLS ou CSV.");
  let rows=[],sheetName="CSV";
  if(ext==="csv") rows=readCsv(await file.text());
  else {
    const wb=XLSX.read(await file.arrayBuffer(),{type:"array",cellDates:true,raw:true});
    if(!wb.SheetNames.length)throw new Error("O arquivo não possui abas.");
    sheetName=wb.SheetNames.find(name=>norm(name)==="dados")||wb.SheetNames.find(name=>norm(name)==="condutores")||wb.SheetNames[0];
    rows=XLSX.utils.sheet_to_json(wb.Sheets[sheetName],{header:1,defval:"",raw:false,blankrows:false});
  }
  const headerIndex=rows.findIndex(row=>{
    const normalized=row.map(norm);
    return normalized.includes("nome")&&normalized.includes("cpf")&&normalized.includes("matricula")&&normalized.includes("id");
  });
  if(headerIndex<0)throw new Error("Cabeçalho não localizado. Esperado: id, Nome, CPF e Matrícula.");
  const headers=rows[headerIndex].map(v=>String(v??"").trim());
  const mismatches=CONDUTOR_COLUMNS.map((expected,index)=>({expected,actual:headers[index]||"",index:index+1})).filter(item=>norm(item.expected)!==norm(item.actual));
  if(headers.filter(Boolean).length<114||mismatches.length){const detail=mismatches.slice(0,5).map(item=>"coluna "+item.index+": esperado '"+item.expected+"', recebido '"+(item.actual||"vazio")+"'").join("; ");throw new Error("Layout incompatível: as 114 primeiras colunas devem seguir a ordem oficial. "+detail);}
  const indexes=new Map();
  headers.forEach((header,index)=>{const key=norm(header);if(key&&!indexes.has(key))indexes.set(key,index);});
  const dataRows=rows.slice(headerIndex+1).map((row,index)=>({row,line:headerIndex+index+2}))
    .filter(({row})=>row.some(value=>String(value??"").trim()!==""));
  if(dataRows.length>2000)throw new Error(`Limite excedido: foram encontradas ${dataRows.length} linhas. O máximo permitido é 2.000.`);
  const records=dataRows.map(({row,line})=>{
    const source=new Map();headers.forEach((header,index)=>{const key=norm(header),value=row[index]??"";if(key&&(!source.has(key)||textValue(source.get(key))===""))source.set(key,value);});
    const record={};
    CONDUTOR_COLUMNS.forEach(field=>{let value=source.get(norm(field));if(value===undefined||textValue(value)==="")value=sourceSupplement(field,source);record[field]=normalizeCell(field,value);});
    const dadosComplementares={};headers.slice(CONDUTOR_COLUMNS.length).forEach((header,index)=>{const value=row[CONDUTOR_COLUMNS.length+index];if(String(header||"").trim()&&String(value??"").trim()!=="")dadosComplementares[header]=textValue(value);});
    record.dadosComplementares=dadosComplementares;
    return {record,line};
  });
  return {records,sheetName,headersFound:headers.length,sourceColumnCount:headers.filter(Boolean).length,complementaryColumnCount:Math.max(0,headers.filter(Boolean).length-114),totalRows:records.length};
}
export function cpfDigits(value){return digits(value);}
export function stableDriverId(value){let h=2166136261;for(const c of String(value)){h^=c.charCodeAt(0);h=Math.imul(h,16777619);}return (h>>>0).toString(36);}
export function prepareDriverImport(parsed, existingRecords) {
  // O ID de origem da planilha é a chave prioritária; CPF e matrícula são alternativas.
  const byId=new Map(),byCpf=new Map(),byMatricula=new Map();
  (existingRecords||[]).forEach(item=>{
    const ids=[item.idExterno,item.idOrigem,item.dadosOriginais?.id,item.id].map(value=>String(value??"").trim()).filter(Boolean);
    ids.forEach(id=>{if(!byId.has(id))byId.set(id,item);});
    const cpf=digits(item.CPF||item.cpf||item.dadosOriginais?.CPF);
    if(cpf&&!byCpf.has(cpf))byCpf.set(cpf,item);
    const matricula=String(item["Matrícula"]||item.matricula||item.dadosOriginais?.["Matrícula"]||"").trim();
    if(matricula&&!byMatricula.has(norm(matricula)))byMatricula.set(norm(matricula),item);
  });
  const seen=new Set();
  return parsed.records.map(({record,line})=>{
    const external=String(record.id??"").trim();
    const cpf=digits(record.CPF),matricula=String(record["Matrícula"]||"").trim();
    const key=external?`id:${external}`:cpf?`cpf:${cpf}`:matricula?`matricula:${norm(matricula)}`:`linha:${line}:${stableDriverId(JSON.stringify(record))}`;
    let error="";
    if(cpf&&cpf.length!==11)error="CPF deve conter 11 dígitos.";
    else if(seen.has(key))error="Registro duplicado dentro do próprio arquivo.";
    if(key)seen.add(key);
    // Nunca cria um segundo cadastro quando o ID da planilha já existe.
    const existing=(external&&byId.get(external))||(cpf&&byCpf.get(cpf))||(matricula&&byMatricula.get(norm(matricula)))||null;
    const docId=existing?.id||external||cpf;
    if(!docId||docId.includes("/")||docId==="."||docId==="..")error="ID ou CPF válido obrigatório.";
    if(docId&&seen.has("doc:"+docId))error="Documento duplicado no arquivo.";
    if(docId)seen.add("doc:"+docId);
    const payload={};
    CONDUTOR_COLUMNS.forEach(field=>{
      const incoming=record[field];
      const empty=incoming===""||incoming===null||incoming===undefined;
      const existingValue=existing?.[field]??existing?.dadosOriginais?.[field];
      payload[field]=empty&&existingValue!==undefined&&existingValue!==null&&existingValue!==""?existingValue:incoming;
    });
    payload.id=external||existing?.idExterno||existing?.idOrigem||existing?.dadosOriginais?.id||"";
    payload.CPF=cpf||digits(existing?.CPF||"");
    payload.dadosComplementares={...(existing?.dadosComplementares||{}),...(record.dadosComplementares||{})};
    payload.dadosOriginais={...(existing?.dadosOriginais||{}),...Object.fromEntries(CONDUTOR_COLUMNS.map(field=>[field,payload[field]]))};
    return {...record,...payload,_line:line,_error:error,_duplicate:Boolean(error),_action:existing?"Atualizar":"Novo",_docId:docId};
  });
}

function exportDate(value,withTime=false){
 if(!value)return withTime?"00/00/0000 00:00:00":"00/00/0000";
 const parts=String(value).split("T"),date=parts[0].split("-");
 if(date.length!==3)return String(value);
 const time=(parts[1]||"00:00:00").slice(0,8);
 return date[2]+"/"+date[1]+"/"+date[0]+(withTime?" "+time:"");
}
export function buildNextFleetExport(records){
 const timeFields=new Set(["Data Última Atualização CNH","Data Último Abastecimento","Atualizado em"]);
 return [CONDUTOR_COLUMNS,...(records||[]).map(record=>CONDUTOR_COLUMNS.map(field=>{
  const value=record?.[field]??record?.dadosOriginais?.[field]??"";
  if(DATE_FIELDS.has(field))return exportDate(value,timeFields.has(field));
  if(BOOL_FIELDS.has(field)){if(value===""||value===null||value===undefined)return "";const yes=typeof value==="boolean"?value:["sim","s","yes","true","1"].includes(norm(value));return yes?"SIM":"NÃO";}
  if(["Matrícula","Centro Custo","Número CNH"].includes(field)&&value!=="")return String.fromCharCode(39)+String(value).replace(/^'/,"");
  if(field==="Email"||field==="Copiar Email")return String(value).toLowerCase();
  if(field==="Informação Adicional 1")return String(value);
  return typeof value==="string"?value.toLocaleUpperCase("pt-BR"):value;
 }))];
}

export function normalizedDriverFields(r){
 const mapping={idSistema:"id",nome:"Nome",matricula:"Matrícula",cpf:"CPF",rg:"RG",status:"Status",statusCondutor:"Status Condutor",cargo:"Cargo",unidade:"Unidade",divisao:"Divisão",centroCusto:"Centro Custo",centroCustoDescricao:"Centro Custo Descrição",telefone:"Telefone",email:"Email",numeroCnh:"Número CNH",categoriaCnh:"Categoria CNH",validadeCnh:"Validade CNH",statusCnh:"CNH Vencimento Status",numeroIbutton:"Número Ibutton",rfid:"RFID",placaVeiculo:"Placa Veículo",locadoraVeiculo:"Locadora Veículo",qtdInfracoes:"Quantidade Infrações Frota",pontuacaoAtiva:"Total Pontuação Ativa CNH Frota",valorTotalInfracoes:"Valor Total Infrações Frota (R$)",responsavelImediato:"Responsável Imediato",dataUltimoAbastecimento:"Data Último Abastecimento",placaUltimoAbastecimento:"Placa Último Abastecimento"};
 const out=Object.fromEntries(Object.entries(mapping).filter(([,f])=>r[f]!==undefined).map(([k,f])=>[k,normalizeCell(f,r[f])]));
 if(out.cpf!==undefined)out.cpfFormatado=out.cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/,"$1.$2.$3-$4");
 return out;
}
