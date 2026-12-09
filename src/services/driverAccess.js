import {auth} from "./firebase";
const base="https://us-central1-faroldasmetaseixo.cloudfunctions.net/";
async function call(name,data,secure=false){const headers={"Content-Type":"application/json"};if(secure)headers.Authorization="Bearer "+await auth.currentUser.getIdToken();const res=await fetch(base+name,{method:"POST",headers,body:JSON.stringify(data)});const result=await res.json();if(!res.ok)throw new Error(result.error||"Falha no serviço");return result;}
export async function driverToken(matricula,senha){return (await call("driverLogin",{matricula:matricula.trim(),senha})).token;}
export const manageDriverAccess=(driverId,role,senha)=>call("manageDriverAccess",{driverId,role,senha},true);
