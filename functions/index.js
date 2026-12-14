const {onRequest}=require("firebase-functions/v2/https");
const {initializeApp}=require("firebase-admin/app");
const {getFirestore}=require("firebase-admin/firestore");
const {getAuth}=require("firebase-admin/auth");
const {scryptSync,timingSafeEqual,createHash,randomBytes}=require("node:crypto");
const {normalizeMatricula,matriculaVariants,normalizeSenha}=require("./normalize");
initializeApp();
const db=getFirestore();
exports.driverLogin=onRequest({region:"us-central1",cors:true,maxInstances:5},async(req,res)=>{
 if(req.method!=="POST")return res.status(405).end();
 const matriculaDigitada=String(req.body?.matricula||"").trim(),senhaDigitada=String(req.body?.senha||"");
 const matricula=normalizeMatricula(matriculaDigitada),senha=normalizeSenha(senhaDigitada);
 if(!/^\d{1,20}$/.test(matriculaDigitada)||!matricula||!senhaDigitada||senhaDigitada.length>128)return res.status(401).json({error:"Credenciais inválidas"});
 const key=createHash("sha256").update(matricula).digest("hex");
 try{
 const limit=db.collection("mobile_login_limits").doc(key);
 const allowed=await db.runTransaction(async tx=>{const snap=await tx.get(limit);const old=snap.data()||{};const now=Date.now();const count=now-(old.start||0)<900000?(old.count||0):0;if(count>=5)return false;tx.set(limit,{start:count?old.start:now,count:count+1});return true;});
 if(!allowed)return res.status(429).json({error:"Tente novamente mais tarde"});
 const found=await db.collection("condutores").where("Matrícula","in",matriculaVariants(matriculaDigitada)).limit(10).get();
 const docs=found.docs.filter(doc=>normalizeMatricula(doc.data()["Matrícula"])===matricula);
 if(docs.length!==1)return res.status(401).json({error:"Credenciais inválidas"});
 const record=docs[0],d=record.data();
 const access=(await record.ref.collection("acesso_privado").doc("mobile").get()).data();
 if(!access||access.ativo!==true||String(d.Status||"").toLowerCase()!=="ativo"||!access.salt||!access.hash)return res.status(401).json({error:"Credenciais inválidas"});
 const expected=Buffer.from(access.hash,"hex");
 const confere=candidata=>{const actual=scryptSync(candidata,access.salt,64);return expected.length===actual.length&&timingSafeEqual(expected,actual);};
 if(!confere(senha)&&!(senhaDigitada!==senha&&confere(senhaDigitada)))return res.status(401).json({error:"Credenciais inválidas"});
 const uid="driver_"+createHash("sha256").update(record.id).digest("hex");
 await db.collection("mobile_profiles").doc(uid).set({nome:String(d.Nome||""),matricula,cargo:String(d.Cargo||""),unidade:String(d.Unidade||""),centroCusto:String(d["Centro Custo"]||""),categoriaCnh:String(d["Categoria CNH"]||""),validadeCnh:String(d["Validade CNH"]||""),pontuacaoCnh:String(d["Total Pontuação Ativa CNH Frota"]??d["Consulta CNH Pontuação Ativa"]??""),statusCnh:String(d["CNH Vencimento Status"]||""),placaVeiculo:String(d["Placa Veículo"]||"")});
 const token=await getAuth().createCustomToken(uid,{driverId:record.id,role:"condutor"});
 return res.json({token});
 }catch(e){console.error("driverLogin",e.code||"internal");return res.status(500).json({error:"Serviço indisponível"});}
});

exports.manageDriverAccess=onRequest({region:"us-central1",cors:true,maxInstances:5},async(req,res)=>{
 if(req.method!=="POST")return res.status(405).end();
 try{
 const actor=await getAuth().verifyIdToken(String(req.headers.authorization||"").replace(/^Bearer /,""),true);
 const legacy=["daniel@eixo.com","rafael@eixo.com","valter@eixo.com"].includes(actor.email);
 if(actor.firebase?.sign_in_provider!=="password" || (!legacy && actor.role!=="admin")) return res.status(403).json({error:"Sem permissão"});
 const {driverId,role,senha}=req.body||{};
 if(typeof driverId!=="string"||!driverId||driverId.includes("/")||role!=="condutor")return res.status(400).json({error:"Cadastro inválido"});
 if(senha!==undefined&&(typeof senha!=="string"||senha.length<4||senha.length>128||senha==="Mudar@123"))return res.status(400).json({error:"Informe senha individual de 4 a 128 caracteres (pode ser PIN numérico)"});
 const record=db.collection("condutores").doc(driverId),access=record.collection("acesso_privado").doc("mobile");
 await db.runTransaction(async tx=>{const [d,a]=await Promise.all([tx.get(record),tx.get(access)]);if(!d.exists)throw Error("missing");if(!a.exists&&!senha)throw Error("password");const patch={role,ativo:true};if(senha){patch.salt=randomBytes(32).toString("hex");patch.hash=scryptSync(normalizeSenha(senha),patch.salt,64).toString("hex");}tx.set(access,patch,{merge:true});tx.update(record,{role});});
 const uid="driver_"+createHash("sha256").update(driverId).digest("hex");try{await getAuth().revokeRefreshTokens(uid);}catch(e){if(e.code!=="auth/user-not-found")throw e;}
 return res.json({ok:true});
 }catch(e){return res.status(400).json({error:e.message==="password"?"Defina uma senha individual para ativar o acesso":"Não foi possível atualizar o acesso"});}
});
