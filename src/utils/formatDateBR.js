export function formatDateBR(value, fallback="—") {
 if(value==null||value==="")return fallback;
 if(typeof value?.toDate==="function")value=value.toDate();
 if(value instanceof Date||typeof value==="number"){const d=new Date(value);return Number.isNaN(d.getTime())?fallback:new Intl.DateTimeFormat("pt-BR",{day:"2-digit",month:"2-digit",year:"numeric",timeZone:"America/Sao_Paulo"}).format(d);}
 const s=String(value).trim();let m=s.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T| )/);
 if(m)return m[1]==="0000"?fallback:m[3]+"/"+m[2]+"/"+m[1];
 m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:$| )/);
 if(m)return m[3]==="0000"?fallback:m[1].padStart(2,"0")+"/"+m[2].padStart(2,"0")+"/"+m[3];
 return s;
}
