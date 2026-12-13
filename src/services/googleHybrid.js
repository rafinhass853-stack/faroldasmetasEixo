export async function googleHybrid(L,map){
 const key=import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
 if(!key)throw new Error("Chave do mapa não configurada.");
 const response=await fetch("https://tile.googleapis.com/v1/createSession?key="+encodeURIComponent(key),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({mapType:"satellite",language:"pt-BR",region:"BR",layerTypes:["layerRoadmap"],overlay:false})});
 if(!response.ok){const body=await response.json().catch(()=>null);const detail=String(body?.error?.message||"Resposta sem detalhes").split(key).join("[chave omitida]");throw new Error("Google Maps (sessão): HTTP "+response.status+" — "+detail);}
 const session=await response.json();
 const tile=L.tileLayer("https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}?session="+encodeURIComponent(session.session)+"&key="+encodeURIComponent(key),{maxZoom:22,tileSize:session.tileWidth||256,attribution:"Google Maps"});
 tile.addTo(map);
 const logo=L.control({position:"bottomleft"});logo.onAdd=()=>{const img=L.DomUtil.create("img");img.src="https://maps.gstatic.com/mapfiles/api-3/images/google_white5.png";img.alt="Google Maps";img.style.cssText="width:66px;background:#fff;padding:4px;border-radius:3px";return img;};logo.addTo(map);
 let controller;const update=async()=>{controller?.abort();controller=new AbortController();const b=map.getBounds();const q=new URLSearchParams({session:session.session,key,zoom:String(map.getZoom()),north:String(b.getNorth()),south:String(b.getSouth()),east:String(b.getEast()),west:String(b.getWest())});try{const r=await fetch("https://tile.googleapis.com/tile/v1/viewport?"+q,{signal:controller.signal});if(r.ok){const v=await r.json();if(tile.options.attribution)map.attributionControl.removeAttribution(tile.options.attribution);tile.options.attribution=v.copyright||"Google Maps";map.attributionControl.addAttribution(tile.options.attribution);}}catch{}};map.on("moveend",update);map.on("unload",()=>controller?.abort());update();
}
