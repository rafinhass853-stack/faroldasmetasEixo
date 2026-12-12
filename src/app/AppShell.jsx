import { useState } from "react";
import { AlertTriangle, BarChart3, Bell, CarFront, ClipboardCheck, FileText, Gauge, LayoutDashboard, LogIn, LogOut, Users, Upload, Wrench } from "lucide-react";

// Catálogo de rotinas ERP: preserva as rotas e os módulos existentes.
const sidebarGroups = [
 ["ESTRATÉGICO", [
 ["Central ERP","dashboard",LayoutDashboard,null],
 ["Farol das Metas","visibilidade:geral",BarChart3,null],
 ["Objetivos","objetivo",BarChart3,null],
 ]],
 ["CADASTROS E ATIVOS", [
 ["Veículos","checklist:veiculo",CarFront,"vehicles"],
 ["Condutores","condutores",Users,"drivers"],
 ["Equipamentos","checklist:equipamento_veiculo",Wrench,null],
 ]],
 ["MOVIMENTAÇÕES", [
 ["Multas","checklist:multas",AlertTriangle,"fines"],
 ["Abastecimento","abastecimento:paineis:painel_abastecimento",Gauge,null],
 ["Telemetria","checklist:telemetria",Gauge,null],
 ["Veículos pool","checklist:compartilhamento_veiculo_pool",CarFront,null],
 ["Solicitações","checklist:solicitacoes",ClipboardCheck,null],
 ]],
 ["MANUTENÇÃO", [
 ["Manutenção","checklist:manutencao",Wrench,"maintenance"],
 ["Checklists","checklist:checklist",ClipboardCheck,null],
 ["Pneus","checklist:pneus",Gauge,null],
 ]],
 ["CUSTOS E CONTROLE", [
 ["Despesas","checklist:despesas",FileText,null],
 ["Pedágio","checklist:pedagio",FileText,null],
 ["Medição e faturamento","checklist:medicao_faturamento",FileText,null],
 ["Orçamentos","checklist:orcamento_veiculos",FileText,null],
 ]],
 ["ADMINISTRAÇÃO", [
 ["Importação e auditoria","migracao",Upload,null],
 ["Equipe","equipe",Users,null],
 ]],
];
 
export default function AppShell({dark,sidebarCollapsed,setSidebarCollapsed,LOGO,page,setPage,globalSearchRef,globalSearch,setGlobalSearch,user,setDark,notificationsOpen,setNotificationsOpen,records,exportFines,initials,canEdit,onLogout,setLoginOpen,children,dialogs,badgeCounts = {}}){
  const [period, setPeriod] = useState("todos");
  const [routineSearch, setRoutineSearch] = useState("");
  const normalize = v => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const visibleGroups = sidebarGroups.map(([group, links]) => [group, links.filter(([label]) => normalize(group + " " + label).includes(normalize(routineSearch)))]).filter(([, links]) => links.length);
  const badgeFor = (key) => {
    if (!key) return null;
    const n = Number(badgeCounts[key] || 0);
    if (!n) return null;
    return <span className="ds-sidebar-badge" title={`${n} pendências`}>{n > 99 ? "99+" : n}</span>;
  };
  return <div data-farol-theme={dark?"dark":"light"} className={sidebarCollapsed ? "app-shell new-shell sidebar-is-collapsed" : "app-shell new-shell"}>
    <main className="main-area">
      <aside className={sidebarCollapsed ? "unified-sidebar collapsed" : "unified-sidebar"}>
        <div className="sidebar-brand"><img src={LOGO} alt="EIXO SP"/>{!sidebarCollapsed && <span><b>ERP DE FROTAS</b><small>EIXO SP · OPERAÇÕES</small></span>}</div>
        <button className="sidebar-collapse" onClick={() => setSidebarCollapsed(v => !v)}>{sidebarCollapsed ? "☰  Menu" : "☰  Menu · Recolher"}</button>
        {!sidebarCollapsed && <input aria-label="Buscar rotina ERP" placeholder="Buscar rotina..." value={routineSearch} onChange={e=>setRoutineSearch(e.target.value)} style={{width:"calc(100% - 16px)",margin:"8px",padding:"8px",borderRadius:6}}/>}
        {visibleGroups.map(([group,links])=><div key={group}><div className="sidebar-caption">{group}</div>{links.map(([label,route,Icon,badgeKey])=><button key={label} title={label} className={page===route?"sidebar-link active":"sidebar-link"} onClick={()=>{setPage(route);setSidebarCollapsed(false)}}><span className="sidebar-symbol"><Icon size={14}/></span>{!sidebarCollapsed&&<><span>{label}</span>{badgeFor(badgeKey)}</>}</button>)}</div>)}
        {!sidebarCollapsed && <div className="sidebar-bottom-note"><b>GESTÃO INTEGRADA</b><small>EIXO SP · GESTÃO DE FROTAS</small></div>}
      </aside>
      <header className="new-topbar compact-topbar">
        <div className="compact-brand-group">
          <button className="top-menu-trigger menu-hamburger" aria-label="Abrir navegação" title="Abrir navegação" onClick={()=>setSidebarCollapsed(v=>!v)}><span>☰</span></button>
          <button className="new-brand compact-brand" onClick={()=>setPage("dashboard")}><img src={LOGO} alt="EIXO SP"/><span><b>GESTÃO DE FROTAS</b></span></button>
        </div>
        <input className="farol-search" ref={globalSearchRef} aria-label="Buscar por placa, motorista ou AIT" placeholder="Buscar placa, motorista ou AIT · Ctrl+K" value={globalSearch} onChange={e=>{setGlobalSearch(e.target.value);if(page!=="dashboard")setPage("dashboard");}}/>
        <select className="ds-period-select" aria-label="Período" value={period} onChange={e=>setPeriod(e.target.value)}>
          <option value="todos">Todos os períodos</option>
          <option value="30d">Últimos 30 dias</option>
          <option value="90d">Últimos 90 dias</option>
          <option value="ano">Este ano</option>
        </select>
        <div className="compact-topbar-user">{(user?.displayName || user?.email?.split("@")[0] || "USUÁRIO").toUpperCase()}</div>
        <div className="new-user-area compact-user-actions"><button className="top-icon-button" title="Alternar tema" aria-label="Alternar tema" onClick={()=>setDark(v=>!v)}>{dark?"☀":"☾"}</button>
          <button className="top-icon-button" title="Notificações" onClick={()=>setNotificationsOpen(v=>!v)}><Bell size={17}/>{records.length>0&&<i/>}</button>
          {notificationsOpen&&<div className="notification-popover"><b>Notificações</b><p>{records.length ? `${records.length} multas importadas na base.` : "Nenhuma notificação pendente."}</p></div>}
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
