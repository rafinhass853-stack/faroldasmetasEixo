import { AlertTriangle, BarChart3, Bell, CarFront, ClipboardCheck, FileText, Gauge, LayoutDashboard, LogIn, LogOut, Users, Upload, Wrench } from "lucide-react";
const sidebarGroups = [
  ["VISÃO GERAL", [["Início", "dashboard", LayoutDashboard], ["Visão geral", "visibilidade:geral", BarChart3]]],
  ["GESTÃO DE ATIVOS", [["Veículos", "checklist:veiculo", CarFront], ["Condutores", "condutores", Users], ["Multas", "checklist:multas", AlertTriangle], ["Importação e auditoria", "migracao", Upload]]],
  ["OPERAÇÃO", [["Checklists", "checklist:checklist", ClipboardCheck], ["Manutenção", "checklist:manutencao", Wrench], ["Abastecimento", "abastecimento:paineis:painel_abastecimento", Gauge]]]
];
export default function AppShell({dark,sidebarCollapsed,setSidebarCollapsed,LOGO,page,setPage,globalSearchRef,globalSearch,setGlobalSearch,user,setDark,notificationsOpen,setNotificationsOpen,records,exportFines,initials,canEdit,onLogout,setLoginOpen,children,dialogs}){
  return <div data-farol-theme={dark?"dark":"light"} className={sidebarCollapsed ? "app-shell new-shell sidebar-is-collapsed" : "app-shell new-shell"}>
    <main className="main-area">
      <aside className={sidebarCollapsed ? "unified-sidebar collapsed" : "unified-sidebar"}>
        <div className="sidebar-brand"><img src={LOGO} alt="EIXO SP"/>{!sidebarCollapsed && <span><b>FROTA UNIFICADA</b><small>EIXO SP · OPERAÇÕES</small></span>}</div>
        <button className="sidebar-collapse" onClick={() => setSidebarCollapsed(v => !v)}>{sidebarCollapsed ? "☰  Menu" : "☰  Menu · Recolher"}</button>
        {sidebarGroups.map(([group,links])=><div key={group}><div className="sidebar-caption">{group}</div>{links.map(([label,route,Icon])=><button key={label} title={label} className={page===route?"sidebar-link active":"sidebar-link"} onClick={()=>{setPage(route);setSidebarCollapsed(false)}}><span className="sidebar-symbol"><Icon size={14}/></span>{!sidebarCollapsed&&<span>{label}</span>}</button>)}</div>)}
        {!sidebarCollapsed && <div className="sidebar-bottom-note"><b>GESTÃO CONECTADA</b><small>EIXO SP · GESTÃO DE FROTAS</small></div>}
      </aside>
      <header className="new-topbar compact-topbar">
        <div className="compact-brand-group">
          <button className="top-menu-trigger menu-hamburger" aria-label="Abrir navegação" title="Abrir navegação" onClick={()=>setSidebarCollapsed(v=>!v)}><span>☰</span></button>
          <button className="new-brand compact-brand" onClick={()=>setPage("dashboard")}><img src={LOGO} alt="EIXO SP"/><span><b>GESTÃO DE FROTAS</b></span></button>
        </div>
        <input className="farol-search" ref={globalSearchRef} aria-label="Buscar funcionalidades" placeholder="Buscar funcionalidades · Ctrl+K" value={globalSearch} onChange={e=>{setGlobalSearch(e.target.value);if(page!=="dashboard")setPage("dashboard");}}/><div className="compact-topbar-user">{(user?.displayName || user?.email?.split("@")[0] || "USUÁRIO").toUpperCase()}</div>
        <div className="new-user-area compact-user-actions"><button className="top-icon-button" title="Alternar tema" aria-label="Alternar tema" onClick={()=>setDark(v=>!v)}>{dark?"☀":"☾"}</button>
          <button className="top-icon-button" title="Notificações" onClick={()=>setNotificationsOpen(v=>!v)}><Bell size={17}/>{records.length>0&&<i/>}</button>
          {notificationsOpen&&<div className="notification-popover"><b>Notificações</b><p>Nenhuma notificação pendente.</p></div>}
          <button className="top-icon-button" title="Exportar relatório de multas" onClick={exportFines} disabled={!records.length}><FileText size={16}/></button>
          <button className="top-icon-button compact-profile" title={user?.email||"Perfil"}><span className="user-avatar">{initials(user?.email||"GF")}</span></button>
          {canEdit ? <button className="top-icon-button" title="Sair" onClick={onLogout}><LogOut size={17}/></button> : <button className="top-icon-button" title="Entrar" onClick={()=>setLoginOpen(true)}><LogIn size={17}/></button>}
        </div>
      </header>

      <div className="content-area">{children}</div>
    </main>
    {dialogs}
  </div>;
}
