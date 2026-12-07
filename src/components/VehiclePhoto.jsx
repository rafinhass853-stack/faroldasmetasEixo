import {useEffect,useState} from "react";
import {CarFront} from "lucide-react";
import {getBlob,ref} from "firebase/storage";
import {storage} from "../services/firebase";
export default function VehiclePhoto({path,preview,large=false}){
 const [url,setUrl]=useState("");
 useEffect(()=>{let active=true,objectUrl="";setUrl("");if(path&&!preview){getBlob(ref(storage,path)).then(blob=>{if(active){objectUrl=URL.createObjectURL(blob);setUrl(objectUrl);}}).catch(()=>{});}return()=>{active=false;if(objectUrl)URL.revokeObjectURL(objectUrl);};},[path,preview]);
 return <div style={{width:large?"min(100%,360px)":64,height:large?200:64,borderRadius:12,overflow:"hidden",background:"#e7e8f1",color:"#303894",display:"grid",placeItems:"center",flexShrink:0}}>{preview||url?<img src={preview||url} alt="Foto do veículo" style={{width:"100%",height:"100%",objectFit:"cover"}}/>:<CarFront size={large?48:24}/>}</div>;
}
