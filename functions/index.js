const {onRequest}=require("firebase-functions/v2/https");
const {onDocumentCreated}=require("firebase-functions/v2/firestore");
const {onSchedule}=require("firebase-functions/v2/scheduler");
const {defineSecret}=require("firebase-functions/params");
const {sincronizarEventosVelocidade,historicoVeiculoCobli,consolidadoVelocidadeCobli,buscarVeiculosAoVivo,sincronizarOciosidade,eventosVelocidadeCobli,ociosidadeCobli}=require("./cobli");
const {FieldValue}=require("firebase-admin/firestore");
const {initializeApp}=require("firebase-admin/app");
const {getFirestore}=require("firebase-admin/firestore");
const {getAuth}=require("firebase-admin/auth");
const {scryptSync,timingSafeEqual,createHash,randomBytes}=require("node:crypto");
const {normalizeMatricula,matriculaVariants,normalizeSenha,driverEmail,canonicalSenha6}=require("./normalize");
initializeApp();
const db=getFirestore();
exports.driverLogin=onRequest({region:"us-central1",cors:true,maxInstances:5},async(req,res)=>{
 if(req.method!=="POST")return res.status(405).end();
 const matriculaDigitada=String(req.body?.matricula||"").trim(),senhaDigitada=String(req.body?.senha||"");
 if(!/^\d{1,20}$/.test(matriculaDigitada)||!senhaDigitada)return res.status(401).json({error:"Credenciais inválidas"});
 // Login simplificado: o app entra direto no Firebase Auth com a conta
 // criada ao salvar a senha na web. APK antigo (token customizado) não
 // é mais usado — sem depender de Service Account Token Creator.
 return res.status(400).json({error:"Atualize o aplicativo para a versão nova e entre com matrícula e senha de 6 dígitos."});
});
exports.manageDriverAccess=onRequest({region:"us-central1",cors:true,maxInstances:5},async(req,res)=>{
 if(req.method!=="POST")return res.status(405).end();
 try{
 const actor=await getAuth().verifyIdToken(String(req.headers.authorization||"").replace(/^Bearer /,""),true);
 const legacy=["daniel@eixo.com","rafael@eixo.com","valter@eixo.com"].includes(actor.email);
 if(actor.firebase?.sign_in_provider!=="password" || (!legacy && actor.role!=="admin")) return res.status(403).json({error:"Sem permissão"});
 const {driverId,role,senha}=req.body||{};
 if(typeof driverId!=="string"||!driverId||driverId.includes("/")||role!=="condutor")return res.status(400).json({error:"Cadastro inválido"});
 if(senha!==undefined&&(typeof senha!=="string"||!/^\d{6}$/.test(senha)))return res.status(400).json({error:"A senha do app deve ter exatamente 6 dígitos numéricos (pode ser sequencial ou não)"});
 const record=db.collection("condutores").doc(driverId),access=record.collection("acesso_privado").doc("mobile");
 await db.runTransaction(async tx=>{const [d,a]=await Promise.all([tx.get(record),tx.get(access)]);if(!d.exists)throw Error("missing");if(!a.exists&&!senha)throw Error("password");const patch={role,ativo:true};if(senha){patch.salt=randomBytes(32).toString("hex");patch.hash=scryptSync(normalizeSenha(senha),patch.salt,64).toString("hex");}tx.set(access,patch,{merge:true});tx.update(record,{role});});
 const uid="driver_"+createHash("sha256").update(driverId).digest("hex");
 const snap=await record.get(),d=snap.data()||{},matricula=normalizeMatricula(d["Matrícula"]);
 if(!matricula)throw Error("matricula");
 const email=driverEmail(matricula),auth=getAuth();
 const dadosAuth={email,emailVerified:true,displayName:String(d.Nome||""),disabled:String(d.Status||"").toLowerCase()!=="ativo"};
 if(senha)dadosAuth.password=canonicalSenha6(senha);
 try{await auth.createUser({uid,...dadosAuth});}
 catch(e){if(e.code==="auth/uid-already-exists"||e.code==="auth/email-already-exists")await auth.updateUser(uid,dadosAuth);else throw e;}
 await auth.setCustomUserClaims(uid,{driverId,role:"condutor"});
 await db.collection("mobile_profiles").doc(uid).set({nome:String(d.Nome||""),matricula,cargo:String(d.Cargo||""),unidade:String(d.Unidade||""),centroCusto:String(d["Centro Custo"]||""),categoriaCnh:String(d["Categoria CNH"]||""),validadeCnh:String(d["Validade CNH"]||""),pontuacaoCnh:String(d["Total Pontuação Ativa CNH Frota"]??d["Consulta CNH Pontuação Ativa"]??""),statusCnh:String(d["CNH Vencimento Status"]||""),placaVeiculo:String(d["Placa Veículo"]||"")});
 try{await auth.revokeRefreshTokens(uid);}catch(e){if(e.code!=="auth/user-not-found")throw e;}
 return res.json({ok:true});
 }catch(e){return res.status(400).json({error:e.message==="password"?"Defina a senha de 6 dígitos para ativar o acesso":e.message==="matricula"?"Condutor sem matrícula cadastrada: informe a matrícula antes de salvar a senha":"Não foi possível atualizar o acesso ("+(e.code||e.message||"erro")+")"});}
});

// Toque da equipe de Frotas: push SOMENTE quando o condutor não está no
// app. Se a sessão tem heartbeat recente (< 3 min, online), a chamada é
// só dentro do app (tela cheia + vibração pelo listener) e nenhum push
// duplicado é enviado. Offline, envia pela Expo Push API para o token
// registrado em sessoes_app. Requer a credencial FCM configurada no
// EAS/Firebase (google-services.json / chave FCM V1 no Expo) para o
// push chegar com o app fechado no Android.
exports.enviarPushAlertaCondutor=onDocumentCreated({document:"alertas_condutor/{alertaId}",region:"us-central1",maxInstances:5},async(event)=>{
 const alerta=event.data?.data()||{},alertaId=event.params.alertaId;
 const ref=db.collection("alertas_condutor").doc(alertaId);
 const registrar=async(pushStatus,pushDetalhe="")=>{
  try{await ref.update({pushStatus,pushDetalhe:String(pushDetalhe||"").slice(0,300),pushTentadoEm:FieldValue.serverTimestamp()});}catch(e){console.error("push alerta: falha ao registrar status",e);}
 };
 try{
  if(!alerta.driverId)return registrar("erro","Alerta sem driverId");
  const sessaoSnap=await db.collection("sessoes_app").doc(String(alerta.driverId)).get();
  const sessao=sessaoSnap.exists?sessaoSnap.data()||{}:{};
  const heartbeat=sessao.ultimoHeartbeat?.toMillis?sessao.ultimoHeartbeat.toMillis():0;
  const online=sessao.online===true&&heartbeat>0&&Date.now()-heartbeat<3*60*1000;
  if(online)return registrar("nao_enviado_online","Condutor online no app: toque somente dentro do app");
  const token=String(sessao.expoPushToken||"");
  if(!/^(ExponentPushToken|ExpoPushToken)\[[^\]]+\]$/.test(token))return registrar("sem_token","Aparelho sem token de notificação registrado");
  const headers={"Content-Type":"application/json",Accept:"application/json"};
  if(process.env.EXPO_ACCESS_TOKEN)headers.Authorization="Bearer "+process.env.EXPO_ACCESS_TOKEN;
  const resposta=await fetch("https://exp.host/--/api/v2/push/send",{
   method:"POST",
   headers,
   body:JSON.stringify({
    to:token,
    title:String(alerta.titulo||"Chamada da equipe de Frotas").slice(0,80),
    body:String(alerta.mensagem||"A equipe de Frotas precisa falar com você.").slice(0,500),
    sound:"default",
    priority:"high",
    channelId:"chamadas-frotas",
    ttl:3600,
    data:{tipo:"alerta_condutor",alertaId},
   }),
  });
  const corpo=await resposta.json().catch(()=>({}));
  const ticket=Array.isArray(corpo.data)?corpo.data[0]:corpo.data;
  if(!resposta.ok||ticket?.status==="error"){
   const detalhe=ticket?.details?.error||ticket?.message||("HTTP "+resposta.status);
   if(ticket?.details?.error==="DeviceNotRegistered"){
    try{await db.collection("sessoes_app").doc(String(alerta.driverId)).update({expoPushToken:""});}catch(e){console.error("push alerta: falha ao limpar token",e);}
   }
   return registrar("erro",detalhe);
  }
  return registrar("enviado",ticket?.id?("Expo ticket "+ticket.id):"Push aceito pela Expo");
 }catch(e){
  console.error("push alerta: erro inesperado",e);
  return registrar("erro",e.code||e.message||"erro inesperado");
 }
});

// Cobli: localização dos veículos. A chave vive no cofre do
// Firebase (Secret Manager: COBLI_API_KEY). Consultas em tempo real
// vão direto à Cobli pelo proxy (decisão Rafael 29/12/2026), sem
// passar pelo Firestore; a rodada de 5h só grava eventos novos de
// velocidade/ociosidade para histórico e avisos.
const cobliApiKey=defineSecret("COBLI_API_KEY");
// Proxy ao vivo: mapa lê a Cobli pelo navegador, cache 60s na Function,
// sem gravar posição no Firestore (custo). Só ADM.
exports.cobliAoVivo=onRequest({region:"us-central1",cors:true,maxInstances:3,secrets:[cobliApiKey],timeoutSeconds:120},async(req,res)=>{
 try{
  let actor;try{actor=await getAuth().verifyIdToken(String(req.headers.authorization||"").replace(/^Bearer\s+/i,""),true);}catch(e){return res.status(403).json({error:"Sem permissão"});}
  const legacy=["daniel@eixo.com","rafael@eixo.com","valter@eixo.com"].includes(actor.email);
  const adm=legacy||actor.role==="admin";
  if(actor.firebase?.sign_in_provider!=="password"||(!adm&&actor.role!=="condutor"))return res.status(403).json({error:"Sem permissão"});
  const dados=await buscarVeiculosAoVivo(cobliApiKey.value());
  res.set("Cache-Control","private, max-age=30");
  if(!adm){
   // Condutor (app Meu veículo): só o veículo identificado na matrícula
   // dele (e-mail interno matricula<N>@...), direto da Cobli, sem Firestore.
   const matricula=String(actor.email||"").match(/^matricula(\d+)@/i)?.[1]?.replace(/^0+(?=\d)/,"")||"";
   const veiculos=matricula?dados.veiculos.filter(v=>String(v.motoristaMatricula||"").replace(/^0+(?=\d)/,"")===matricula):[];
   return res.json({ok:true,veiculos,totalCobli:veiculos.length,geradoEm:dados.geradoEm});
  }
  if(req.query.painel==="1"){
   // Painéis do Mapa geral direto da Cobli (cache 5 min na Function):
   // velocidade dos últimos 8 dias e ociosidade de 30 dias, sem ler
   // eventos_velocidade_cobli/eventos_ociosidade do Firestore.
   const hojeLocal=new Date(Date.now()-3*3600000);
   const fmt=(d)=>d.toISOString().slice(0,10);
   const inicio=new Date(hojeLocal.getTime()-7*86400000);
   const [eventosVelocidade,eventosOciosidade]=await Promise.all([
    eventosVelocidadeCobli(cobliApiKey.value(),{inicio:fmt(inicio),fim:fmt(hojeLocal)}).catch(()=>[]),
    ociosidadeCobli(cobliApiKey.value(),{dias:30}).catch(()=>[]),
   ]);
   return res.json({ok:true,...dados,eventosVelocidade,eventosOciosidade});
  }
  return res.json({ok:true,...dados});
 }catch(e){return res.status(502).json({error:String(e?.message||e).slice(0,300)});}
});

// Diagnóstico público da integração Cobli: só contadores e horário da
// última sincronização/erro. Sem chave, sem placas, sem posições.
exports.statusCobli=onRequest({region:"us-central1",cors:true,maxInstances:2,secrets:[cobliApiKey],timeoutSeconds:120},async(req,res)=>{
 try{
  const dados=await buscarVeiculosAoVivo(cobliApiKey.value());
  return res.json({
   ultimaSincronizacaoEm:dados.geradoEm,geradoEm:dados.geradoEm,
   veiculosNaCobli:dados.totalCobli,posicoesGravadas:dados.veiculos.length,
   semPosicao:dados.veiculos.filter(v=>v.semPosicaoAtual).length,erros:0,
   ultimoErroEm:null,ultimoErro:null,fonte:"cobli-direto-sem-firestore",
  });
 }catch(e){return res.status(502).json({erro:String(e?.message||e).slice(0,300)});}
});

// Eventos de velocidade Cobli: sincroniza todo dia de manhã os últimos
// 8 dias; o relatório semanal (segunda) sai do Mapa geral, top 10 leves
// (110 km/h) e pesados (90 km/h).
exports.sincronizarVelocidadeCobli=onSchedule(
 {schedule:"every 5 hours",timeZone:"America/Sao_Paulo",region:"us-central1",secrets:[cobliApiKey],maxInstances:1,timeoutSeconds:300,memory:"512MiB"},
 async()=>{
  try{
   const resumo=await sincronizarEventosVelocidade(db,cobliApiKey.value(),FieldValue);
   console.log("Cobli velocidade sincronizado:",JSON.stringify(resumo));
   const ocio=await sincronizarOciosidade(db,cobliApiKey.value(),FieldValue);
   console.log("Cobli ociosidade sincronizada:",JSON.stringify(ocio));
  }catch(e){
   console.error("Cobli velocidade falhou:",e);
   await db.collection("integracoes").doc("cobli_velocidade").set(
    {ultimoErroEm:FieldValue.serverTimestamp(),ultimoErro:String(e?.message||e).slice(0,300)},
    {merge:true});
  }
 }
);

// Histórico do veículo por período (Mapa geral): só ADM, busca na hora
// na API Cobli trajetos/paradas/motoristas/eventos entre as datas.
exports.historicoVeiculoCobli=onRequest(
 {region:"us-central1",cors:true,maxInstances:5,secrets:[cobliApiKey],timeoutSeconds:120},
 async(req,res)=>{
  if(req.method!=="POST")return res.status(405).end();
  try{
   const actor=await getAuth().verifyIdToken(String(req.headers.authorization||"").replace(/^Bearer\s+/i,""),true);
   const legacy=["daniel@eixo.com","rafael@eixo.com","valter@eixo.com"].includes(actor.email);
   if(actor.firebase?.sign_in_provider!=="password"||(!legacy&&actor.role!=="admin"))
    return res.status(403).json({error:"Sem permissão"});
   const {placaId,inicio,fim}=req.body||{};
   if(!/^[A-Z0-9]{5,8}$/.test(String(placaId||""))
     ||!/^\d{4}-\d{2}-\d{2}$/.test(String(inicio||""))
     ||!/^\d{4}-\d{2}-\d{2}$/.test(String(fim||""))||inicio>fim)
    return res.status(400).json({error:"Informe placa e período válido (de–até)"});
   const aoVivo=await buscarVeiculosAoVivo(cobliApiKey.value()).catch(()=>({veiculos:[]}));
   const cobliVehicleId=String(aoVivo.veiculos.find(v=>v.id===placaId)?.cobliVehicleId||"");
   const resultado=await historicoVeiculoCobli(cobliApiKey.value(),{cobliVehicleId,inicio,fim});
   return res.json({ok:true,...resultado});
  }catch(e){
   return res.status(502).json({error:String(e?.message||e).slice(0,300)});
  }
 });


// Consolidado de velocidade sob demanda (Mapa geral): só ADM, busca
// direto na Cobli no período filtrado, sem gravar no Firestore.
exports.consolidadoVelocidadeCobli=onRequest(
 {region:"us-central1",cors:true,maxInstances:5,secrets:[cobliApiKey],timeoutSeconds:300},
 async(req,res)=>{
  if(req.method!=="POST")return res.status(405).end();
  try{
   const actor=await getAuth().verifyIdToken(String(req.headers.authorization||"").replace(/^Bearer\s+/i,""),true);
   const legacy=["daniel@eixo.com","rafael@eixo.com","valter@eixo.com"].includes(actor.email);
   if(actor.firebase?.sign_in_provider!=="password"||(!legacy&&actor.role!=="admin"))
    return res.status(403).json({error:"Sem permissão"});
   const {inicio,fim}=req.body||{};
   const dias=(Date.parse(fim)-Date.parse(inicio))/86400000;
   if(!/^\d{4}-\d{2}-\d{2}$/.test(String(inicio||""))||!/^\d{4}-\d{2}-\d{2}$/.test(String(fim||""))
     ||inicio>fim||!(dias<=92))
    return res.status(400).json({error:"Informe período válido de até 92 dias"});
   const resultado=await consolidadoVelocidadeCobli(cobliApiKey.value(),{inicio,fim});
   return res.json({ok:true,...resultado});
  }catch(e){return res.status(502).json({error:String(e?.message||e).slice(0,300)});}
 });

// Link compartilhado do Mapa geral (somente leitura): posições atuais
// dos veículos para quem tiver o link ver e filtrar. Sem contato de
// condutor, sem histórico, sem cadastro.
exports.mapaPublico=onRequest({region:"us-central1",cors:true,maxInstances:5,secrets:[cobliApiKey],timeoutSeconds:120},async(req,res)=>{
 try{
  const crypto=require("crypto");
  const ip=String(req.headers["x-forwarded-for"]||req.ip||"").split(",")[0].trim();
  const visitanteId=crypto.createHash("sha256").update(ip+"|"+String(req.headers["user-agent"]||"")).digest("hex").slice(0,24);
  const visitanteRef=db.collection("visitantes_mapa_publico").doc(visitanteId);
  const visitanteSnap=await visitanteRef.get().catch(()=>null);
  let cidade=visitanteSnap&&visitanteSnap.exists?String(visitanteSnap.data().cidade||""):"";
  if(!cidade&&ip){try{const r=await fetch("http://ip-api.com/json/"+encodeURIComponent(ip)+"?fields=status,city,regionName&lang=pt-BR",{signal:AbortSignal.timeout(1500)});const j=await r.json();if(j.status==="success")cidade=[j.city,j.regionName].filter(Boolean).join(" - ");}catch(e){}}
  const vistoAntes=visitanteSnap&&visitanteSnap.exists?Number(visitanteSnap.data().vistoEm||0):0;
  if(Date.now()-vistoAntes>60000)await visitanteRef.set(cidade?{vistoEm:Date.now(),cidade}:{vistoEm:Date.now()},{merge:true}).catch(()=>{});
  const visitantesSnap=await db.collection("visitantes_mapa_publico").where("vistoEm",">",Date.now()-360000).get().catch(()=>null);
  const visitantesAgora=visitantesSnap?visitantesSnap.size:1;const visitantesLocais=visitantesSnap?[...new Set(visitantesSnap.docs.map(d=>d.data().cidade).filter(Boolean))]:[];
  const aoVivo=await buscarVeiculosAoVivo(cobliApiKey.value()).catch(()=>({veiculos:[],totalCobli:0,geradoEm:null}));
  const snap={docs:aoVivo.veiculos.map(v=>({id:v.id,data:()=>v}))};
    const veiculos=snap.docs.map(d=>{const v=d.data();return{
   placa:v.placa||d.id,modelo:v.modelo||"",marca:v.marca||"",
   latitude:Number.isFinite(v.latitude)?v.latitude:null,
   longitude:Number.isFinite(v.longitude)?v.longitude:null,
   velocidadeKmh:Number.isFinite(v.velocidadeKmh)?v.velocidadeKmh:null,
   ignicaoLigada:v.ignicaoLigada===true,
   motorista:v.ultimoMotorista||"",motoristaMatricula:v.motoristaMatricula||"",posicaoEm:v.posicaoEm||null,porteCobli:v.porteCobli||"",tipoVeiculo:v.tipoVeiculo||"",
   anoModelo:v.anoModelo||"",combustivel:v.combustivel||"",
   direcaoGraus:v.direcaoGraus??null,
   precisaoMetros:v.precisaoMetros??null,gpsStatus:v.gpsStatus||"",
   paradoLigadoDesde:v.paradoLigadoDesde||null,
  };}).filter(v=>v.latitude!==null);
  // Painéis do link (Power BI): ociosidade, sem posição, sem
  // identificação e top 10 velocidade — calculados no servidor.
  const agora=Date.now();
  const todos=snap.docs.map(d=>({id:d.id,...d.data()}));
  const minutosParado=(v)=>{
    if(!v.paradoLigadoDesde||!v.ignicaoLigada||v.velocidadeKmh>5)return null;
    const posicaoRecente=v.posicaoEm&&agora-new Date(v.posicaoEm).getTime()<15*60000;
    const minutos=Math.floor((agora-new Date(v.paradoLigadoDesde).getTime())/60000);
    return posicaoRecente&&minutos>=0&&minutos<24*60?minutos:null;
  };
  const ociosos=todos.map(v=>({placa:v.placa||v.id,motorista:v.ultimoMotorista||"",motoristaMatricula:v.motoristaMatricula||"",
    latitude:Number.isFinite(v.latitude)?v.latitude:null,
    longitude:Number.isFinite(v.longitude)?v.longitude:null,
    minutos:minutosParado(v)})).filter(x=>x.minutos!==null&&x.minutos>15)
    .sort((a,b)=>b.minutos-a.minutos);
  const semPosicao=todos.map(v=>({placa:v.placa||v.id,
    modelo:[v.marca,v.modelo].filter(Boolean).join(" "),posicaoEm:v.posicaoEm||null}))
    .filter(x=>!x.posicaoEm||agora-new Date(x.posicaoEm).getTime()>48*3600*1000)
    .sort((a,b)=>String(a.posicaoEm||"").localeCompare(String(b.posicaoEm||"")));
  const semIdentificacao=todos.filter(v=>v.ignicaoLigada&&v.velocidadeKmh>5&&!v.ultimoMotorista&&v.posicaoEm&&Date.now()-new Date(v.posicaoEm).getTime()<=15*60*1000)
    .map(v=>({placa:v.placa||v.id,velocidadeKmh:Math.round(v.velocidadeKmh||0),
      latitude:Number.isFinite(v.latitude)?v.latitude:null,
      longitude:Number.isFinite(v.longitude)?v.longitude:null}))
    .sort((a,b)=>b.velocidadeKmh-a.velocidadeKmh);
  const _hojeLocal=new Date(Date.now()-3*3600000); // America/Sao_Paulo
  const diasDesdeSegunda=(_hojeLocal.getUTCDay()+6)%7;
  const segundaLocal=new Date(Date.UTC(_hojeLocal.getUTCFullYear(),_hojeLocal.getUTCMonth(),_hojeLocal.getUTCDate()-diasDesdeSegunda));
  const semanaInicio=segundaLocal.getTime()+3*3600000, semanaFim=Date.now()+86400000;
  const fmtData=(d)=>d.toISOString().slice(0,10);
  const eventosSemana=await eventosVelocidadeCobli(cobliApiKey.value(),{inicio:fmtData(segundaLocal),fim:fmtData(_hojeLocal)}).catch(()=>[]);
  const evSnap={docs:eventosSemana.map(e=>({data:()=>e}))};
  const naSemana=(e)=>{const q=e.eventoEm?new Date(e.eventoEm).getTime():NaN;
    return Number.isFinite(q)&&q>=semanaInicio&&q<semanaFim;};
  const porPlaca={};
  for(const d of evSnap.docs){const e=d.data();
    if((e.duracaoSegundos||0)<30||!naSemana(e))continue;
    const chave=e.placa||e.placaId;if(!chave)continue;
    porPlaca[chave]=porPlaca[chave]||{placa:chave,eventos:0,maxima:0,motorista:e.motorista||"",limite:e.limiteKmh||0};
    porPlaca[chave].eventos+=1;
    porPlaca[chave].maxima=Math.max(porPlaca[chave].maxima,e.velocidadeKmh||0);
    if(e.motorista)porPlaca[chave].motorista=e.motorista;
  }
  const topVelocidade=Object.values(porPlaca)
    .sort((a,b)=>b.eventos-a.eventos||b.maxima-a.maxima).slice(0,10);
  const porCondutor={};
  for(const d of evSnap.docs){const e=d.data();
    if((e.duracaoSegundos||0)<30||!e.motorista||!naSemana(e))continue;
    porCondutor[e.motorista]=porCondutor[e.motorista]||{motorista:e.motorista,eventos:0,maxima:0};
    porCondutor[e.motorista].eventos+=1;
    porCondutor[e.motorista].maxima=Math.max(porCondutor[e.motorista].maxima,e.velocidadeKmh||0);
  }
  const topVelocidadeCondutores=Object.values(porCondutor)
    .sort((a,b)=>b.eventos-a.eventos||b.maxima-a.maxima).slice(0,10);
  const topVelocidadeClasses={};
  for(const classe of ["Leve","Pesado"]){
    const limiteClasse=classe==="Leve"?110:90;
    const pv={}; const pc={};
    for(const d of evSnap.docs){const e=d.data();
      if((e.duracaoSegundos||0)<30||!naSemana(e))continue;
      if((e.limiteKmh||limiteClasse)!==limiteClasse)continue;
      const placa=e.placa||e.placaId;
      if(placa){pv[placa]=pv[placa]||{placa,motorista:e.motorista||"",eventos:0,maxima:0};
        pv[placa].eventos+=1; pv[placa].maxima=Math.max(pv[placa].maxima,e.velocidadeKmh||0);
        if(e.motorista)pv[placa].motorista=e.motorista;}
      if(e.motorista){const chave=e.motorista+"|"+(placa||"");
        pc[chave]=pc[chave]||{motorista:e.motorista,placa:placa||"",eventos:0,maxima:0};
        pc[chave].eventos+=1; pc[chave].maxima=Math.max(pc[chave].maxima,e.velocidadeKmh||0);}
    }
    const ord=(o)=>Object.values(o).sort((a,b)=>b.eventos-a.eventos||b.maxima-a.maxima).slice(0,10);
    topVelocidadeClasses[classe]={veiculos:ord(pv),condutores:ord(pc)};
  }
  const episodiosOcio=await ociosidadeCobli(cobliApiKey.value(),{dias:30}).catch(()=>[]);
  const ocSnap={docs:episodiosOcio.map(e=>({data:()=>e}))};
  const ociosidadePeriodos={};
  for(const dias of [1,7,15,30]){
    const corte=agora-dias*24*3600*1000; const pv={}; const pc={};
    for(const d of ocSnap.docs){const e=d.data();
      const fim=e.fim?.toDate?e.fim.toDate().getTime():new Date(e.fim||0).getTime();
      if(!Number.isFinite(fim)||fim<corte)continue;
      if((e.minutos||0)<15)continue;
      const placa=e.placa||e.placaId;
      if(placa){pv[placa]=pv[placa]||{eventos:0,minutos:0};pv[placa].eventos++;pv[placa].minutos+=(e.minutos||0);}
      if(e.motorista){const mot=e.motorista;
      pc[mot]=pc[mot]||{eventos:0,minutos:0};pc[mot].eventos++;pc[mot].minutos+=(e.minutos||0);}
    }
    const top=(o)=>Object.entries(o).sort((a,b)=>b[1].eventos-a[1].eventos||b[1].minutos-a[1].minutos).slice(0,10)
      .map(([nome,v])=>({nome,eventos:v.eventos,minutos:v.minutos}));
    ociosidadePeriodos[dias]={veiculos:top(pv),condutores:top(pc)};
  }
  if(!global.__cacheCadastroMapa||Date.now()-global.__cacheCadastroMapa.em>300000){
   const [bSnap,pSnap]=await Promise.all([
    db.collection("bases_operacionais").get().catch(()=>({docs:[]})),
    db.collection("postos_combustivel").get().catch(()=>({docs:[]})),
   ]);
   global.__cacheCadastroMapa={em:Date.now(),basesSnap:bSnap,postosSnap:pSnap};
  }
  const basesSnap=global.__cacheCadastroMapa.basesSnap;
  const bases=basesSnap.docs.map(d=>{const b=d.data();return{nome:b.nome||"",vertices:b.vertices||[]};});
  const postosSnap=global.__cacheCadastroMapa.postosSnap;
  const postos=postosSnap.docs.map(d=>{const p=d.data();return{
    nome:p.nome||"",tipo:p.tipo||"posto",rodovia:p.rodovia||"",km:p.km||"",sentido:p.sentido||"",
    latitude:Number(p.latitude),longitude:Number(p.longitude),
    raioMetros:Number(p.raioMetros)||300,
    precoGasolina:p.precoGasolina||null,precoEtanol:p.precoEtanol||null,
    precoDieselS10:p.precoDieselS10||null,precoDieselS500:p.precoDieselS500||null,precoArla:p.precoArla||null,precosTicket:p.precosTicket||null,
    precoAtualizadoEm:p.precoAtualizadoEm||null};})
    .filter(p=>Number.isFinite(p.latitude)&&Number.isFinite(p.longitude));
  return res.json({veiculos,visitantesAgora,visitantesLocais,ociosos,semPosicao,semIdentificacao,topVelocidade,topVelocidadeCondutores,topVelocidadeClasses,ociosidadePeriodos,bases,postos,
    statusCobli:{ultimaSincronizacaoEm:aoVivo.geradoEm||null,veiculosCadastrados:aoVivo.totalCobli||0,
      veiculosComTelemetria:veiculos.length,errosUltimaSincronizacao:0,
      ultimaFalhaEm:null,ultimaSincronizacaoVelocidadeEm:aoVivo.geradoEm||null,
      eventosVelocidade:eventosSemana.length},
    geradoEm:new Date().toISOString()});
 }catch(e){return res.status(500).json({erro:String(e?.message||e)});}
});







// redeploy mapa publico

// retry deploy

// republica functions faturamento regularizado

// republica mapa publico

// sonda combustivel segunda


// redeploy consultas tempo real Cobli direto 29/12/2026
// redeploy 2
