import React,{useEffect,useState,useRef} from "react";
import {View,Text,TextInput,Pressable} from "react-native";
import {WebView} from "react-native-webview";
import {collection,onSnapshot} from "firebase/firestore";
const norm=v=>String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
export default function BasesConsulta({db}){
 const [rows,setRows]=useState([]),[selected,setSelected]=useState(null),[query,setQuery]=useState(""),[error,setError]=useState("");
 useEffect(()=>onSnapshot(collection(db,"bases_operacionais"),s=>setRows(s.docs.map(d=>({...d.data(),id:d.id}))),e=>setError(e.message)),[db]);
 const web=useRef(null);const [ready,setReady]=useState(false);
 useEffect(()=>{if(ready)web.current?.postMessage(JSON.stringify({type:"bases",rows:rows.map(b=>({id:b.id,nome:b.nome,vertices:b.vertices||[]})),selected}));},[ready,rows,selected]);
 return <View style={{gap:10}}><Text style={{color:"#facc15",fontSize:19,fontWeight:"bold"}}>Bases Operacionais EIXO SP</Text><Text style={{color:"white"}}>Consulta de bases e cercas cadastradas.</Text><TextInput style={{backgroundColor:"white",padding:12,borderRadius:8}} placeholder="Nome, cidade ou bairro" value={query} onChangeText={setQuery}/>{error?<Text style={{color:"#fca5a5"}}>{error}</Text>:null}<View style={{height:380,borderRadius:10,overflow:"hidden"}}><WebView ref={web} source={{uri:"https://faroldasmetaseixo.web.app/mobile-bases.html"}} originWhitelist={["https://faroldasmetaseixo.web.app"]} javaScriptEnabled onMessage={e=>{if(e.nativeEvent.data==="ready")setReady(true);}} onError={()=>setError("Não foi possível carregar o mapa.")}/></View>{rows.filter(b=>norm([b.nome,b.cidade,b.bairro].join(" ")).includes(norm(query))).map(b=><Pressable key={b.id} onPress={()=>setSelected(b.id)} style={{padding:12,borderRadius:8,backgroundColor:selected===b.id?"#facc15":"#243b60"}}><Text style={{color:selected===b.id?"#14294c":"white",fontWeight:"bold"}}>{b.nome}</Text><Text style={{color:selected===b.id?"#14294c":"white"}}>{b.cidade} {b.bairro||""}</Text></Pressable>)}</View>;
}
