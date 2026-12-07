import {useEffect,useState} from "react";
const normalize = value => String(value ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
export const pageToSlug = page => String(page || "dashboard").startsWith("condutor:")
  ? "/farol/condutor/" + encodeURIComponent(String(page).slice("condutor:".length))
  : "/farol/" + String(page || "dashboard").split(":").map(part =>
    normalize(part).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
  ).join("/");
export const slugToPage = pathname => {
  const driverPrefix = "/farol/condutor/";
  if (pathname.startsWith(driverPrefix)) return "condutor:" + decodeURIComponent(pathname.slice(driverPrefix.length));
  const prefix = "/farol/";
  if (!pathname.startsWith(prefix)) return "dashboard";
  return pathname.slice(prefix.length).split("/").filter(Boolean)
    .map(part => part.replace(/-/g, "_")).join(":") || "dashboard";
};

export function useAppRoute(){
 const [page,setPageState]=useState(()=>slugToPage(window.location.pathname));
 const setPage=nextPage=>{setPageState(nextPage);const nextUrl=pageToSlug(nextPage);if(window.location.pathname!==nextUrl)window.history.pushState({page:nextPage},"",nextUrl);};
 useEffect(()=>{const handlePopState=()=>setPageState(slugToPage(window.location.pathname));window.addEventListener("popstate",handlePopState);if(window.location.pathname==="/"||window.location.pathname==="/index.html")window.history.replaceState({page:"dashboard"},"",pageToSlug("dashboard"));return()=>window.removeEventListener("popstate",handlePopState);},[]);
 return [page,setPage];
}
