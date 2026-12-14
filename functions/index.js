const {onRequest}=require("firebase-functions/v2/https");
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
