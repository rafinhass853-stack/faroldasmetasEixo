import {useEffect,useRef,useState} from "react";
import L from "leaflet";
import {googleHybrid} from "../services/googleHybrid";
import "leaflet/dist/leaflet.css";
import {collection,onSnapshot,doc,setDoc,deleteDoc} from "firebase/firestore";
import {db} from "../services/firebase";
import "./BasesOperacionais.css";
import malha from "../data/malhaEixo.json";
const blank=()=>({nome:"",cidade:"",bairro:"",endereco:"",tipo:"base",telefone:"",cnpj:"",rodovia:"",km:"",sentido:"",vertices:[]});
const norm=v=>String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const points=b=>(b?.vertices||[]).filter(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lng)).map(p=>[p.lat,p.lng]);
export default function BasesOperacionais({canEdit}){
 const host=useRef(null),map=useRef(null),layer=useRef(null),draftLayer=useRef(null);
 const [rows,setRows]=useState([]),[search,setSearch]=useState(""),[selected,setSelected]=useState(null),[draft,setDraft]=useState(null),[drawing,setDrawing]=useState(false),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 useEffect(()=>{if(!db||!canEdit)return;return onSnapshot(collection(db,"bases_operacionais"),s=>setRows(s.docs.map(d=>({...d.data(),id:d.id}))),e=>setMessage(e.message));},[canEdit]);
 useEffect(()=>{const m=L.map(host.current).setView([-22.1,-48.1],7);map.current=m;
 googleHybrid(L,m).catch(e=>setMessage(e.message));
 for(const rodovia of malha.rodovias){const cor=["SP-225","SP-310"].includes(rodovia.ref)?"#facc15":"#a855f7";
for(const trecho of rodovia.trechos)L.polyline(trecho,{color:cor,weight:3,opacity:.85}).addTo(m);}
layer.current=L.layerGroup().addTo(m);draftLayer.current=L.layerGroup().addTo(m);
 const ro=new ResizeObserver(()=>m.invalidateSize());ro.observe(host.current);return()=>{ro.disconnect();m.remove();map.current=null;};},[]);
 function focus(b){const p=points(b);if(p.length)map.current?.fitBounds(L.latLngBounds(p),{padding:[35,35],maxZoom:18});}
 function choose(b){setSelected(b.id);setDraft(null);setDrawing(false);focus(b);}
 useEffect(()=>{if(!layer.current)return;layer.current.clearLayers();rows.forEach(b=>{const p=points(b);if(p.length<3)return;const poly=L.polygon(p,{color:b.id===selected?"#ffcf00":"#38bdf8",weight:3,fillOpacity:.18}).addTo(layer.current);const label=document.createElement("span");label.textContent=b.nome;poly.bindTooltip(label);poly.on("click",()=>{if(!drawing)choose(b);});});},[rows,selected,drawing]);
 useEffect(()=>{const m=map.current;if(!m||!drawing||!canEdit)return;const click=e=>setDraft(old=>old&&old.vertices.length<500?{...old,vertices:[...old.vertices,{lat:e.latlng.lat,lng:e.latlng.lng}]}:old);m.on("click",click);return()=>m.off("click",click);},[drawing,canEdit]);
 useEffect(()=>{const g=draftLayer.current;if(!g)return;g.clearLayers();const p=points(draft);if(p.length>1)(p.length>2?L.polygon(p,{color:"#facc15",dashArray:"5 4"}):L.polyline(p,{color:"#facc15"})).addTo(g);p.forEach((v,i)=>{const marker=L.marker(v,{draggable:canEdit,icon:L.divIcon({className:"base-vertex",html:"",iconSize:[13,13]})}).addTo(g);marker.on("dragend",()=>{const q=marker.getLatLng();setDraft(old=>old?{...old,vertices:old.vertices.map((x,j)=>i===j?{lat:q.lat,lng:q.lng}:x)}:old);});});},[draft,canEdit]);
 async function save(){if(!canEdit||!draft||busy)return;const {nome,cidade,bairro,endereco,tipo,telefone,cnpj,rodovia,km,sentido,vertices}=draft;if(!nome.trim()||!cidade.trim()||vertices.length<3||new Set(vertices.map(p=>p.lat+","+p.lng)).size<3){setMessage("Informe nome, cidade e pelo menos três vértices distintos.");return;}setBusy(true);try{const ref=draft.id?doc(db,"bases_operacionais",draft.id):doc(collection(db,"bases_operacionais"));const dados={nome:nome.trim(),cidade:cidade.trim(),bairro:bairro.trim(),endereco:endereco.trim(),tipo:tipo||"base",telefone:(telefone||"").trim(),cnpj:(cnpj||"").trim(),rodovia:rodovia||"",km:km||"",sentido:sentido||"",vertices,atualizadoEm:new Date().toISOString()};
await setDoc(ref,dados);
const centro=vertices.reduce((a,v)=>({lat:a.lat+v.lat/vertices.length,lng:a.lng+v.lng/vertices.length}),{lat:0,lng:0});
await setDoc(doc(db,"postos_combustivel",ref.id),{...dados,latitude:centro.lat,longitude:centro.lng,raioMetros:300},{merge:true});setSelected(ref.id);setDraft(null);setDrawing(false);setMessage("Base salva.");}catch(e){setMessage(e.message);}finally{setBusy(false);}}
 async function remove(){if(!canEdit||!selected||!window.confirm("Excluir esta base e sua cerca?"))return;try{await deleteDoc(doc(db,"bases_operacionais",selected));await deleteDoc(doc(db,"postos_combustivel",selected)).catch(()=>{});setSelected(null);setMessage("Base excluída.");}catch(e){setMessage(e.message);}}
 const current=rows.find(b=>b.id===selected);
 return <><section className="bases-workspace"><aside className="panel bases-side"><h3>Locais e cercas ({rows.length})</h3><input aria-label="Pesquisar bases" placeholder="Nome, cidade ou bairro" value={search} onChange={e=>setSearch(e.target.value)}/>{canEdit&&<button className="solid-btn" onClick={()=>{setSelected(null);setDraft(blank());setDrawing(true);setMessage("");}}>+ Novo local / cerca</button>}<div className="bases-list">{rows.filter(b=>norm([b.nome,b.cidade,b.bairro].join(" ")).includes(norm(search))).map(b=><button key={b.id} className={selected===b.id?"base-item active":"base-item"} onClick={()=>choose(b)}><strong>{b.nome}</strong><small>{({base:"Base",posto:"Posto",oficina:"Oficina",borracharia:"Borracharia",lavador:"Lavador",sau:"SAU",outro:"Parceiro"})[b.tipo||"base"]} · {b.cidade}{b.telefone?" · "+b.telefone:""}</small></button>)}</div>{current&&!draft&&canEdit&&<div className="bases-actions"><button className="outline-btn" onClick={()=>{setDraft({...blank(),...current});setDrawing(false);focus(current);}}>Editar</button><button className="outline-btn" onClick={remove}>Excluir</button></div>}{draft&&canEdit&&<div className="bases-form"><label className="field"><span>Tipo do local</span><select value={draft.tipo||"base"} onChange={e=>setDraft(old=>({...old,tipo:e.target.value}))}>
<option value="base">Base operacional</option><option value="posto">Posto de gasolina</option>
<option value="oficina">Oficina</option><option value="borracharia">Borracharia</option>
<option value="lavador">Lavador de veículos</option><option value="sau">SAU</option>
<option value="outro">Outro parceiro</option></select></label>
{[["nome","Nome do local"],["telefone","Telefone"],["cidade","Cidade"],["bairro","Bairro"],["endereco","Endereço"],["cnpj","CNPJ (opcional)"],["rodovia","Rodovia (ex.: SP-310)"],["km","KM"],["sentido","Sentido"]].map(([k,label])=><label className="field" key={k}><span>{label}</span><input maxLength={150} value={draft[k]} onChange={e=>setDraft(old=>({...old,[k]:e.target.value}))}/></label>)}<p>{draft.vertices.length} vértices. Clique no mapa para adicionar pontos e arraste os vértices para ajustar.</p><button className="outline-btn" onClick={()=>setDrawing(v=>!v)}>{drawing?"Finalizar desenho":"Adicionar vértices"}</button><button className="outline-btn" onClick={()=>setDraft(old=>({...old,vertices:old.vertices.slice(0,-1)}))}>Desfazer último ponto</button><button className="outline-btn" onClick={()=>setDraft(old=>({...old,vertices:[]}))}>Redesenhar cerca</button><button className="solid-btn" disabled={busy} onClick={save}>Salvar local e cerca</button><button className="outline-btn" onClick={()=>{setDraft(null);setDrawing(false);}}>Cancelar</button></div>}<p role="status">{message}</p></aside><div className="bases-map" ref={host}/></section></>;
}