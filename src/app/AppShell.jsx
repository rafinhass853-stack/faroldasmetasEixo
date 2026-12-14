import { useState } from "react";
import { Bell, FileText, LayoutDashboard, LogOut, Moon, Sun, Search } from "lucide-react";
import "./AppShell.css";

export default function AppShell({dark,LOGO,page,setPage,globalSearchRef,globalSearch,setGlobalSearch,user,setDark,notificationsOpen,setNotificationsOpen,records,exportFines,initials,onLogout,children,dialogs}){
 const [profileOpen,setProfileOpen]=useState(false);
 const name=user?.displayName || user?.email?.split("@")[0] || "Usuário";
 return <div data-farol-theme={dark?"dark":"light"} className="app-shell new-shell erp-full-shell">
 <main className="main-area">
 <header className="erp-header">
 <button className="erp-brand" onClick={()=>setPage("dashboard")} aria-label="Central ERP"><img src={LOGO} alt="EIXO SP"/><span>GESTÃO DE FROTAS</span></button>
 <button className="erp-home" onClick={()=>setPage("dashboard")} aria-current={page==="dashboard"?"page":undefined}><LayoutDashboard size={18}/> Central ERP</button>
 <label className="erp-search" title="Atalho: Ctrl+K">
  <Search size={17}/>
  <input ref={globalSearchRef} value={globalSearch} onChange={event=>setGlobalSearch(event.target.value)} placeholder="Buscar condutor, placa ou módulo" aria-label="Buscar condutor, placa ou módulo" />
  <kbd>Ctrl K</kbd>
 </label>

 <div className="erp-actions">
 <button title="Alternar tema" aria-label="Alternar tema" onClick={()=>setDark(v=>!v)}>{dark?<Sun size={20}/>:<Moon size={20}/>}</button>
 <button title="Notificações" aria-label="Notificações" aria-expanded={notificationsOpen} onClick={()=>{setProfileOpen(false);setNotificationsOpen(v=>!v)}}><Bell size={20}/>{records.length>0&&<i className="erp-dot"/>}</button>
 {notificationsOpen&&<div className="erp-popover"><b>Notificações</b><p>{records.length ? records.length+" multas importadas na base." : "Nenhuma notificação pendente."}</p></div>}
 <button title="Exportar relatório de multas" aria-label="Exportar relatório de multas" onClick={exportFines} disabled={!records.length}><FileText size={20}/></button>
 <button className="erp-profile" title="Perfil" aria-label="Perfil" aria-expanded={profileOpen} onClick={()=>{setNotificationsOpen(false);setProfileOpen(v=>!v)}}><span className="erp-avatar">{initials(user?.email||"GF")}</span><span className="erp-name">{name}</span></button>
 {profileOpen&&<div className="erp-popover"><b>{name}</b><p>{user?.email}</p></div>}
 <button title="Sair" aria-label="Sair" onClick={onLogout}><LogOut size={20}/></button>
 </div></header>
 <div className="content-area">{children}</div>
 </main>{dialogs}</div>;
}
