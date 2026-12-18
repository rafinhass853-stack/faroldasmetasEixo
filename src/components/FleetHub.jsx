import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { addDoc, collection, doc, getDocs, setDoc, writeBatch } from "firebase/firestore";
import { Activity, ArrowDownToLine, Bell, CheckCircle2, ClipboardList, Database, FileSpreadsheet, Fuel, Gauge, MapPin, Plus, RefreshCw, Save, Search, ShieldCheck, Upload, Users, Wrench } from "lucide-react";
import { db } from "../services/firebase";
import { ALERT_CATEGORIES, FLEET_MENU, fleetPageLabel } from "../data/fleetMenu";
import { salvarArquivoOriginal } from "../utils/arquivoOriginal.js";
// Módulos pesados sob demanda (code splitting).
const MultasGestao = lazy(() => import("./MultasGestao.jsx"));
const ReservasGestao = lazy(() => import("./ReservasGestao.jsx"));
const SolicitacoesGestao = lazy(() => import("./SolicitacoesGestao.jsx"));
const FleetModuleWorkspace = lazy(() => import("./FleetModuleWorkspace.jsx"));
const VehicleImport = lazy(() => import("./CadastroVeiculosCrlv"));
const CarregandoModulo = () => <p className="feedback">Carregando módulo…</p>;
import KpiCards from "./ui/KpiCards.jsx";
import SlideOverDrawer from "./ui/SlideOverDrawer.jsx";
import StatusBadge from "./ui/StatusBadge.jsx";

const clean = value => String(value ?? "").trim();
const norm = value => clean(value).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const fmt = value => Number(value || 0).toLocaleString("pt-BR");
const slug = value => norm(value).replace(/\s+/g, "_").slice(0, 90);
const money = value => Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const rawValue = (row, names) => { const entry = Object.entries(row?.dadosOriginais || {}).find(([key]) => names.includes(norm(key))); return entry?.[1] ?? ""; };
const numeric = value => { const text = String(value ?? "0").replace(/R\$/g, "").replace(/\s/g, "").replace(/[^\d,.-]/g, ""); const normalized = text.includes(",") ? text.replace(/\./g, "").replace(",", ".") : text; const parsed = Number(normalized); return Number.isFinite(parsed) ? parsed : 0; };
const hash = value => { let h = 2166136261; for (const char of String(value)) { h ^= char.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
const sourceLabels = ["NextFleet", "Cobli", "Ticket Log", "Importação manual"];
const checklistDescription = {
  compartilhamento_veiculo_pool: "Gestão de compartilhamento, disponibilidade e utilização de veículos pool.",
  condutor: "Cadastro, vínculo com RH, habilitação, documentos e situação operacional do condutor.",
  configuracao: "Parâmetros e regras gerais dos módulos da gestão de frotas.",
  desconto: "Controle de descontos e lançamentos relacionados à utilização da frota.",
  despesas: "Despesas operacionais vinculadas a veículos, condutores e centros de custo.",
  equipamento_veiculo: "Equipamentos instalados ou vinculados ao veículo, incluindo dispositivos de telemetria.",
  manutencao: "Manutenções preventivas e corretivas, ordens de serviço, prazos e custos.",
  medicao_faturamento: "Medições, conferência de serviços e apoio ao faturamento.",
  multas: "Ciclo de multas, identificação do condutor, prazos, termos e acompanhamento.",
  orcamento_veiculos: "Orçamento, previsão e acompanhamento de custos da frota.",
  pedagio: "Passagens, cobranças e conciliação de pedágios.",
  pneus: "Controle de pneus, movimentações, vida útil e ocorrências.",
  roteirizacao: "Rotas, planejamento de deslocamentos e apoio operacional.",
  solicitacoes: "Solicitações operacionais e acompanhamento de atendimento.",
  tarefa: "Tarefas, responsáveis, prazos e andamento.",
  telemetria: "Eventos, viagens, comportamento de condução e indicadores Cobli.",
  veiculo: "Cadastro mestre, documentação, status, propriedade e histórico do veículo."
};
const checklistSources = {
  manutencao: "NextFleet + integração a avaliar com fornecedores/oficinas",
  abastecimento: "Ticket Log + bombas internas",
  telemetria: "Cobli",
  multas: "NextFleet",
  veiculo: "NextFleet como cadastro mestre"
};

function Field({ label, value, onChange, type = "text", placeholder = "" }) {
  return <label className="field"><span>{label}</span><input type={type} value={value ?? ""} onChange={event => onChange(event.target.value)} placeholder={placeholder}/></label>;
}

export default function FleetHub({ page, canEdit, user, onLogin }) {
  const [cadastros, setCadastros] = useState([]);
  const [operacoes, setOperacoes] = useState([]);
  const [veiculos, setVeiculos] = useState([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [workbook, setWorkbook] = useState(null);
  const [importFile, setImportFile] = useState(null);
  const [sheetName, setSheetName] = useState("");
  const [importPreview, setImportPreview] = useState(null);
  const [importing, setImporting] = useState(false);
  const [alertCategory, setAlertCategory] = useState("base_gestao");
 const [selectedRow, setSelectedRow] = useState(null);

  const parts = String(page || "").split(":");
  const group = parts[0] || "abastecimento";
  const section = parts[1] || "paineis";
  const item = parts[2] || "painel_abastecimento";
  const currentLabel = fleetPageLabel(page);
  const isAlerts = group === "alertas";
  const isChecklist = group === "checklist";
  const alertLabel = ALERT_CATEGORIES.find(x => x.id === (section === "listas" ? item : alertCategory))?.label || "Base gestão";
  const category = isAlerts ? (section === "listas" ? item : alertCategory) : item === "cartoes" || item === "novo_cartao" || item === "importar_cartoes" ? "cartoes_combustivel" : item === "bombas" || item === "nova_bomba" || item === "importar_bombas" ? "bombas_internas" : "";

  async function loadData() {
    if (!db || !canEdit) { setCadastros([]); setOperacoes([]); setVeiculos([]); return; }
    setLoading(true);
    try {
      const [cad, ops, fleet] = await Promise.all([
        getDocs(collection(db, "fleet_cadastros")),
        getDocs(collection(db, "fleet_operacoes")),
        getDocs(collection(db, "documentacao_veiculos"))
      ]);
      setCadastros(cad.docs.map(s => ({ id: s.id, ...s.data() })));
      setOperacoes(ops.docs.map(s => ({ id: s.id, ...s.data() })));
      setVeiculos(fleet.docs.map(s => ({ id: s.id, ...s.data() })));
      setMessage("");
    } catch (error) {
      console.error(error);
      setMessage("Não foi possível carregar os módulos integrados. Confira as regras do Firestore.");
    } finally { setLoading(false); }
  }
  useEffect(() => { loadData(); }, [canEdit]);

  const filteredCadastros = useMemo(() => cadastros.filter(row =>
    row.categoria === (isAlerts ? "alert_" + (section === "listas" ? item : alertCategory) : category) &&
    (!norm(search) || norm([row.nome, row.codigo, row.centroCusto, row.placa].join(" ")).includes(norm(search)))
  ), [cadastros, isAlerts, section, item, alertCategory, category, search]);

  const abastecimentos = operacoes.filter(row => row.tipo === "abastecimento");
  const transacoesCartao = operacoes.filter(row => row.tipo === "transacao_cartao");
  const transacoesBomba = operacoes.filter(row => row.tipo === "transacao_bomba");
  const litros = abastecimentos.reduce((sum, row) => sum + Number(row.litros || row.dadosOriginais?.Litros || 0), 0);
  const totalAbastecido = abastecimentos.reduce((sum, row) => sum + Number(row.valorTotal || row.dadosOriginais?.["Valor Total"] || 0), 0);

  function setValue(key, value) { setForm(old => ({ ...old, [key]: value })); }
  function resetForm() { setForm({}); }

  async function saveCadastro(event) {
    event.preventDefault();
    if (!canEdit || !db) return;
    const name = clean(form.nome || form.numeroCartao || form.identificacao || form.codigo);
    if (!name) { setMessage("Informe um nome ou identificador para salvar o cadastro."); return; }
    setSaving(true); setMessage("");
    try {
      const id = form.id || slug(form.codigo || form.numeroCartao || name) + "_" + slug(category || "alerta");
      const payload = {
        categoria: isAlerts ? "alert_" + (section === "listas" ? item : alertCategory) : category,
        nome: name,
        codigo: clean(form.codigo || form.numeroCartao || ""),
        placa: clean(form.placa).toUpperCase(),
        condutor: clean(form.condutor),
        centroCusto: clean(form.centroCusto),
        unidade: clean(form.unidade),
        local: clean(form.local),
        status: clean(form.status || "Ativo"),
        observacao: clean(form.observacao),
        origem: "Cadastro manual",
        atualizadoEm: new Date().toISOString(),
        atualizadoPor: user?.email || ""
      };
      await setDoc(doc(db, "fleet_cadastros", id), payload, { merge: true });
      await loadData(); resetForm(); setMessage("Cadastro salvo no repositório integrado.");
    } catch (error) {
      console.error(error); setMessage("Falha ao salvar cadastro (" + (error.code || "erro") + ").");
    } finally { setSaving(false); }
  }

  async function saveOperation(event) {
    event.preventDefault();
    if (!canEdit || !db) return;
    setSaving(true); setMessage("");
    try {
      const type = item === "nova_bomba" ? "bomba_interna" : item === "novo_cartao" ? "cartao_combustivel" : "abastecimento";
      const payload = {
        tipo: type,
        data: clean(form.data || new Date().toISOString().slice(0, 10)),
        placa: clean(form.placa).toUpperCase(),
        condutor: clean(form.condutor),
        identificacao: clean(form.identificacao || form.numeroCartao),
        unidade: clean(form.unidade),
        centroCusto: clean(form.centroCusto),
        hodometro: clean(form.hodometro),
        litros: Number(String(form.litros || "").replace(",", ".")) || 0,
        valorTotal: Number(String(form.valorTotal || "").replace(",", ".")) || 0,
        fornecedor: clean(form.fornecedor),
        observacao: clean(form.observacao),
        status: clean(form.status || "Ativo"),
        origem: type === "abastecimento" ? "Lançamento manual" : "Operação manual",
        criadoEm: new Date().toISOString(),
        criadoPor: user?.email || ""
      };
      await addDoc(collection(db, "fleet_operacoes"), payload);
      await loadData(); resetForm();
      setMessage("Operação registrada com sucesso.");
    } catch (error) {
      console.error(error); setMessage("Falha ao registrar operação (" + (error.code || "erro") + ").");
    } finally { setSaving(false); }
  }

  async function readImport(file) {
    if (!file) return;
    try {
      const XLSX = await import("xlsx");
      const book = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
      setWorkbook(book); setImportFile(file); setSheetName(book.SheetNames[0] || ""); setImportPreview(null);
      setMessage("Planilha carregada. Selecione a aba e gere a prévia antes de importar.");
    } catch (error) {
      console.error(error); setMessage("Não foi possível ler o arquivo. Utilize XLSX, XLS ou CSV.");
    }
  }

  async function prepareImport() {
    if (!workbook || !sheetName) return;
    const XLSX = await import("xlsx");
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: "", raw: false });
    if (!rows.length) { setMessage("A aba selecionada não contém registros."); setImportPreview(null); return; }
    setImportPreview(rows.map((raw, index) => ({ raw, index })));
    setMessage("Prévia pronta. Nenhum registro foi gravado.");
  }

  async function confirmImport() {
    if (!canEdit || !importPreview || !db) return;
    setImporting(true); setMessage("");
    try {
      // Preserva a planilha original no Storage ANTES de gravar os dados:
      // se o upload falhar, aborta sem importar nada.
      const moduloImportacao = isAlerts ? "alertas_" + alertCategory : group + "_" + item;
      const original = await salvarArquivoOriginal({
        modulo: moduloImportacao, file: importFile, user,
        linhas: importPreview.length, detalhe: "Aba: " + sheetName,
      });
      if (!original) throw new Error("Não foi possível preservar a planilha original no Storage. Importação abortada, nada foi gravado.");
      const batchId = crypto.randomUUID();
      const alertImport = isAlerts;
      const importCategory = alertImport ? "alert_" + alertCategory : item === "importar_bombas" ? "bombas_internas" : item === "importar_cartoes" ? "cartoes_combustivel" : "";
      if (item === "importar_transacoes") {
        for (let start = 0; start < importPreview.length; start += 350) {
          const batch = writeBatch(db);
          importPreview.slice(start, start + 350).forEach(({ raw, index }) => batch.set(doc(db, "fleet_operacoes", "ticket_" + hash(JSON.stringify(raw) + "|" + index)), {
            tipo: "transacao_cartao", dadosOriginais: raw, origem: "Ticket Log", loteImportacao: batchId,
            importacaoArquivoPath: original.path, importacaoArquivoNome: original.nome,
            importadoEm: new Date().toISOString(), importadoPor: user?.email || ""
          }, { merge: true }));
          await batch.commit();
        }
      } else {
        for (let start = 0; start < importPreview.length; start += 350) {
          const batch = (await import("firebase/firestore")).writeBatch(db);
          importPreview.slice(start, start + 350).forEach(({ raw, index }) => {
            const name = clean(raw.Nome || raw.nome || raw.Descricao || raw.Descrição || raw.Cartao || raw.Cartão || raw.Placa || raw.Codigo || raw.Código || "Registro " + (index + 1));
            const code = clean(raw.Codigo || raw.Código || raw.Cartao || raw.Cartão || raw.Numero || raw.Número || "");
            const id = slug(code || name) + "_" + slug(importCategory) + "_" + index;
            batch.set(doc(db, "fleet_cadastros", id), {
              categoria: importCategory, nome: name, codigo: code, dadosOriginais: raw,
              status: clean(raw.Status || raw.status || "Ativo"), origem: "Importação Excel",
              loteImportacao: batchId, importacaoArquivoPath: original.path, importacaoArquivoNome: original.nome,
              importadoEm: new Date().toISOString(), importadoPor: user?.email || ""
            }, { merge: true });
          });
          await batch.commit();
        }
      }
      await loadData(); setImportPreview(null); setWorkbook(null); setImportFile(null);
      setMessage("Importação concluída: " + fmt(importPreview.length) + " linhas processadas. Planilha original preservada no Storage (" + original.nome + ") e campos originais mantidos.");
    } catch (error) {
      console.error(error); setMessage("Falha na importação (" + (error.code || "erro") + "). Verifique o lote antes de repetir.");
    } finally { setImporting(false); }
  }

  function exportRows(rows, name) {
    const headers = [...new Set(rows.flatMap(row => Object.keys(row.dadosOriginais || row).filter(key => !["id", "dadosOriginais"].includes(key))))];
    const csv = [headers.join(";"), ...rows.map(row => headers.map(key => String(row.dadosOriginais?.[key] ?? row[key] ?? "").replace(/;/g, ",")).join(";"))].join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url);
  }

  const isOperationForm = section === "operacoes" && ["nova_bomba","novo_abastecimento","novo_cartao"].includes(item);
  const isImporter = section === "importadores";
  const isAlertRegistry = isAlerts && (section === "listas" || section === "operacoes");
  const isFuelRegistry = group === "abastecimento" && section === "listas" && ["cartoes","bombas"].includes(item);
  const listRows = item === "cartoes" ? cadastros.filter(x => x.categoria === "cartoes_combustivel") :
    item === "bombas" ? cadastros.filter(x => x.categoria === "bombas_internas") :
    item === "abastecimentos" ? abastecimentos :
    item === "transacoes_bombas" ? transacoesBomba : item === "emissao_frota" ? veiculos : [];
  const listTitle = item === "cartoes" ? "Cartões de combustível" : item === "bombas" ? "Bombas internas" :
    item === "abastecimentos" ? "Abastecimentos lançados" : item === "transacoes_bombas" ? "Transações de bombas internas" : "Emissão / frota";
  const isList = section === "listas";

  if (isChecklist && section === "veiculo") return <Suspense fallback={<CarregandoModulo/>}><VehicleImport canEdit={canEdit} user={user}/></Suspense>;
  // Reservas do app do condutor: aprovação, abastecimentos, checklists e modelos de termos.
  if (isChecklist && section === "compartilhamento_veiculo_pool") return <Suspense fallback={<CarregandoModulo/>}><ReservasGestao canEdit={canEdit} user={user}/><SolicitacoesGestao canEdit={canEdit} user={user}/></Suspense>;
  // Multas: fluxo completo recebimento -> infrator -> assinaturas -> RH -> boleto -> desconto.
  if (isChecklist && section === "multas") return <Suspense fallback={<CarregandoModulo/>}><MultasGestao canEdit={canEdit} user={user} records={operacoes} onRefresh={loadData}/></Suspense>;
  if (isChecklist) return <Suspense fallback={<CarregandoModulo/>}><FleetModuleWorkspace moduleId={section} records={operacoes} canEdit={canEdit} user={user} onRefresh={loadData}/></Suspense>;

  if (group === "abastecimento" && section === "paineis") {
    return <section className="fleet-page">
      <div className="fleet-toolbar"><div><span className="fleet-kicker"><Gauge size={15}/> ABASTECIMENTO · PAINEL</span><h2>Painel abastecimento</h2><p>Visão consolidada de lançamentos manuais e transações importadas do Ticket Log.</p></div><button className="fleet-refresh" onClick={loadData}><RefreshCw size={14}/> Atualizar</button></div>
      <KpiCards items={[{label:"Abastecimentos lançados",value:abastecimentos.length,hint:"Registros manuais no sistema",tone:"regular"},{label:"Transações Ticket Log",value:transacoesCartao.length,hint:"Linhas importadas, ainda sem conciliação",tone:"attention"}]} />      <div className="fleet-metrics"><article><span>Abastecimentos lançados</span><b>{fmt(abastecimentos.length)}</b><small>Registros manuais no sistema</small></article><article><span>Volume registrado</span><b>{fmt(litros)} L</b><small>Somatório dos lançamentos com litros preenchidos</small></article><article><span>Valor registrado</span><b>{money(totalAbastecido)}</b><small>Somatório dos valores lançados</small></article><article><span>Transações Ticket Log</span><b>{fmt(transacoesCartao.length)}</b><small>Linhas importadas, ainda sem conciliação</small></article></div>
      <div className="fleet-two-columns"><div className="panel"><h3>Cadastros de apoio</h3><div className="fleet-mini-stats"><span>Cartões ativos <b>{cadastros.filter(x => x.categoria === "cartoes_combustivel" && x.status !== "Inativo").length}</b></span><span>Bombas internas <b>{cadastros.filter(x => x.categoria === "bombas_internas").length}</b></span></div></div><div className="panel"><h3>Fontes de informação</h3><div className="fleet-source-list"><span><i className="source-dot nextfleet"/> NextFleet · cadastro de frota</span><span><i className="source-dot ticket"/> Ticket Log · cartões e transações</span><span><i className="source-dot cobli"/> Cobli · hodômetro/telemetria, sujeito à integração</span></div></div></div>
    </section>;
  }

  if (group === "abastecimento" && section === "listas" && item === "mapa") {
    const located = [...abastecimentos, ...transacoesCartao, ...transacoesBomba].map(row => ({ ...row, latitude: row.latitude || rawValue(row, ["latitude", "lat"]), longitude: row.longitude || rawValue(row, ["longitude", "long", "lng"]) })).filter(row => Number.isFinite(Number(row.latitude)) && Number.isFinite(Number(row.longitude)) && row.latitude && row.longitude);
    return <section className="fleet-page"><div className="fleet-toolbar"><div><span className="fleet-kicker"><MapPin size={15}/> ABASTECIMENTO · GEORREFERENCIAMENTO</span><h2>Mapa de abastecimento</h2><p>O mapa será alimentado por coordenadas das transações, bombas e postos.</p></div></div><div className="panel fleet-empty-map"><MapPin size={28}/><h3>{located.length ? "Localizações identificadas" : "Aguardando coordenadas de abastecimento"}</h3><p>{located.length ? fmt(located.length) + " registros possuem latitude e longitude. A camada cartográfica será habilitada na próxima etapa." : "As importações atuais ainda não forneceram latitude e longitude. Não exibimos pontos estimados para evitar localização incorreta."}</p><span>Campos esperados: latitude · longitude · endereço · data/hora</span></div></section>;
  }

  if (group === "abastecimento" && section === "operacoes" && isOperationForm) {
    const isPump = item === "nova_bomba";
    const isCard = item === "novo_cartao";
    const title = isPump ? "Cadastrar nova bomba interna" : isCard ? "Cadastrar novo cartão combustível" : "Cadastrar novo abastecimento";
    return <section className="fleet-page"><div className="fleet-toolbar"><div><span className="fleet-kicker"><Fuel size={15}/> ABASTECIMENTO · OPERAÇÃO</span><h2>{title}</h2><p>Registro centralizado com identificação da origem e histórico de criação.</p></div></div><form className="panel fleet-form" onSubmit={isPump || isCard ? saveCadastro : saveOperation}>
      {isPump ? <><Field label="Identificação da bomba" value={form.identificacao || ""} onChange={v => setValue("identificacao",v)} placeholder="Ex.: Bomba unidade X"/><Field label="Unidade" value={form.unidade || ""} onChange={v => setValue("unidade",v)}/><Field label="Local / endereço" value={form.local || ""} onChange={v => setValue("local",v)}/><Field label="Status" value={form.status || "Ativo"} onChange={v => setValue("status",v)}/></> :
      isCard ? <><Field label="Número / identificação do cartão" value={form.numeroCartao || ""} onChange={v => setValue("numeroCartao",v)}/><Field label="Placa vinculada" value={form.placa || ""} onChange={v => setValue("placa",v)}/><Field label="Condutor" value={form.condutor || ""} onChange={v => setValue("condutor",v)}/><Field label="Centro de custo" value={form.centroCusto || ""} onChange={v => setValue("centroCusto",v)}/>{isCard && <Field label="Status" value={form.status || "Ativo"} onChange={v => setValue("status",v)}/>}</> :
      <><Field label="Data do abastecimento" type="date" value={form.data || ""} onChange={v => setValue("data",v)}/><Field label="Placa" value={form.placa || ""} onChange={v => setValue("placa",v)}/><Field label="Condutor" value={form.condutor || ""} onChange={v => setValue("condutor",v)}/><Field label="Hodômetro" type="number" value={form.hodometro || ""} onChange={v => setValue("hodometro",v)}/><Field label="Litros" type="number" value={form.litros || ""} onChange={v => setValue("litros",v)}/><Field label="Valor total (R$)" type="number" value={form.valorTotal || ""} onChange={v => setValue("valorTotal",v)}/><Field label="Fornecedor / posto" value={form.fornecedor || ""} onChange={v => setValue("fornecedor",v)}/><Field label="Centro de custo" value={form.centroCusto || ""} onChange={v => setValue("centroCusto",v)}/></>}
      <label className="field fleet-wide"><span>Observação</span><textarea value={form.observacao || ""} onChange={e => setValue("observacao",e.target.value)} placeholder="Informações complementares"/></label>
      <div className="fleet-form-footer"><span>Origem registrada: {isCard || isPump ? "Cadastro manual" : "Operação manual"}</span><button className="solid-btn" type="submit" disabled={!canEdit || saving}><Save size={15}/>{saving ? "Salvando…" : "Salvar registro"}</button></div>
      {!canEdit && <p className="permission-note">Entre com uma conta autorizada para cadastrar.</p>}
    </form></section>;
  }

  if (isImporter) {
    const importLabel = isAlerts ? "Importar cadastros da estrutura organizacional" : item === "importar_bombas" ? "Cadastrar bombas internas em lote" : item === "importar_cartoes" ? "Importar cartões de combustível" : "Importar transações de cartão combustível";
    return <section className="fleet-page"><div className="fleet-toolbar"><div><span className="fleet-kicker"><FileSpreadsheet size={15}/> {isAlerts ? "ALERTAS · IMPORTADOR" : "ABASTECIMENTO · IMPORTADOR"}</span><h2>{importLabel}</h2><p>Selecione um arquivo Excel e confira a prévia antes de gravar os dados.</p></div><span className="fleet-status">IMPORTAÇÃO AUDITÁVEL</span></div>
      {isAlerts && <div className="panel fleet-import-category"><label className="field"><span>Lista de destino</span><select value={alertCategory} onChange={e => { setAlertCategory(e.target.value); setImportPreview(null); }}><option value="">Selecione a lista</option>{ALERT_CATEGORIES.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label></div>}
      <div className="panel fleet-import-box"><label className="fleet-file"><FileSpreadsheet size={20}/><span>Selecionar planilha .xlsx / .xls / .csv<input type="file" accept=".xlsx,.xls,.csv" disabled={!canEdit || importing} onChange={e => readImport(e.target.files?.[0])}/></span></label>
      {workbook && <label className="field"><span>Aba da planilha</span><select value={sheetName} onChange={e => { setSheetName(e.target.value); setImportPreview(null); }}>{workbook.SheetNames.map(name => <option key={name}>{name}</option>)}</select></label>}
      <button className="outline-btn" onClick={prepareImport} disabled={!canEdit || !workbook || !sheetName}>Gerar prévia</button>
      {importPreview && <><div className="fleet-preview-head"><b>Prévia validada</b><span>{fmt(importPreview.length)} linhas · {sheetName}</span></div><div className="table-scroll"><table><thead><tr>{Object.keys(importPreview[0].raw).slice(0,7).map(key=><th key={key}>{key}</th>)}</tr></thead><tbody>{importPreview.slice(0,8).map(row=><tr key={row.index}>{Object.values(row.raw).slice(0,7).map((value,index)=><td key={index}>{String(value ?? "")}</td>)}</tr>)}</tbody></table></div><small>Prévia limitada a 8 linhas e 7 colunas; a gravação preserva todas as colunas originais.</small><button className="solid-btn" onClick={confirmImport} disabled={!canEdit || importing}><Upload size={15}/>{importing ? "Importando…" : "Confirmar importação"}</button></>}
      </div>{message && <p className="feedback">{message}</p>}{!canEdit && <p className="permission-note">Entre com uma conta autorizada para importar.</p>}
    </section>;
  }

  if (isAlertRegistry || isFuelRegistry) {
    const title = isAlerts ? (section === "listas" ? alertLabel : "Cadastros de alertas") : listTitle;
    const currentCategory = isAlerts ? "alert_" + (section === "listas" ? item : alertCategory) : category;
    const rows = cadastros.filter(row => row.categoria === currentCategory && (!norm(search) || norm([row.nome,row.codigo,row.centroCusto,row.placa].join(" ")).includes(norm(search))));
    return <section className="fleet-page"><div className="fleet-toolbar"><div><span className="fleet-kicker"><Bell size={15}/> {isAlerts ? "ALERTAS · CADASTROS MESTRES" : "ABASTECIMENTO · CADASTROS"}</span><h2>{title}</h2><p>Cadastro centralizado, pesquisa rápida e histórico de origem.</p></div><button className="fleet-refresh" onClick={loadData}><RefreshCw size={14}/> Atualizar</button></div>
      {isAlerts && section === "operacoes" && <div className="fleet-category-grid">{ALERT_CATEGORIES.map(cat=><button key={cat.id} className={alertCategory===cat.id?"active":""} onClick={()=>setAlertCategory(cat.id)}>{cat.label}<span>{fmt(cadastros.filter(x=>x.categoria==="alert_"+cat.id).length)}</span></button>)}</div>}
      <div className="fleet-workspace-grid"><form className="panel fleet-form compact" onSubmit={saveCadastro}><h3>{form.id ? "Editar cadastro" : isAlerts ? "Novo registro organizacional" : item === "cartoes" ? "Novo cartão" : "Nova bomba interna"}</h3><Field label="Nome / identificação" value={form.nome || ""} onChange={v=>setValue("nome",v)}/><Field label="Código (opcional)" value={form.codigo || ""} onChange={v=>setValue("codigo",v)}/><Field label="Unidade / centro de custo" value={form.unidade || ""} onChange={v=>setValue("unidade",v)}/><Field label="Status" value={form.status || "Ativo"} onChange={v=>setValue("status",v)}/><button className="solid-btn" type="submit" disabled={!canEdit || saving}><Plus size={14}/> {saving ? "Salvando…" : form.id ? "Salvar alterações" : "Adicionar cadastro"}</button></form>
      <div className="panel fleet-table-panel"><div className="section-title"><div><h3>Registros cadastrados</h3><p>{fmt(rows.length)} registros encontrados</p></div><label className="drivers-search"><Search size={14}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Pesquisar…"/></label></div>{rows.length ? <div className="table-scroll"><table><thead><tr><th>Nome</th><th>Código</th><th>Unidade</th><th>Status</th><th>Origem</th><th>Ações</th></tr></thead><tbody>{rows.map(row=><tr key={row.id}><td>{row.nome}</td><td>{row.codigo || "—"}</td><td>{row.unidade || "—"}</td><td><span className="fleet-pill">{row.status || "Ativo"}</span></td><td>{row.origem || "—"}</td><td><button className="text-btn" onClick={() => setForm({ ...row, nome: row.nome || "", codigo: row.codigo || "", unidade: row.unidade || "", status: row.status || "Ativo" })}>Editar</button></td></tr>)}</tbody></table></div>:<div className="document-empty"><Database size={22}/><b>Nenhum cadastro nesta lista</b><span>Inclua o primeiro registro ou importe uma base.</span></div>}</div></div>
    </section>;
  }

  if (isList) {
    const rows = (item === "transacoes_bombas" ? transacoesBomba : item === "abastecimentos" ? abastecimentos : listRows).filter(row=>!norm(search)||norm([row.placa,row.nome,row.condutor,row.identificacao,row.descricao,...Object.values(row.dadosOriginais||{})].join(" ")).includes(norm(search)));
    return <section className="fleet-page"><div className="fleet-toolbar"><div><span className="fleet-kicker"><Database size={15}/> ABASTECIMENTO · LISTAS</span><h2>{item === "transacoes_bombas" ? "Transações de bombas internas" : listTitle}</h2><p>Consulta dos dados registrados e importados no repositório central.</p></div><button className="fleet-refresh" onClick={loadData}><RefreshCw size={14}/> Atualizar</button></div>
      {item === "emissao_frota" && <div className="fleet-pending-note"><ShieldCheck size={16}/><span><b>Emissão de frota</b>Consulta baseada na base de veículos já carregada no módulo documental. A emissão operacional depende de definição de campos e origem de dados.</span></div>}
      <div className="panel fleet-table-panel"><div className="section-title"><div><h3>{listTitle}</h3><p>{fmt(rows.length)} registros</p></div><label className="drivers-search"><Search size={14}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar placa ou registro"/></label><button className="outline-btn" onClick={()=>exportRows(rows,"Farol_"+item+".csv")} disabled={!rows.length}><ArrowDownToLine size={14}/> Exportar</button></div>{rows.length ? <div className="table-scroll"><table><thead><tr><th>Data</th><th>Identificação</th><th>Placa</th><th>Condutor</th><th>Volume / valor</th><th>Origem</th></tr></thead><tbody>{rows.map(row=><tr key={row.id} onClick={()=>setSelectedRow(row)} style={{cursor:"pointer"}}><td>{row.data || row.criadoEm || row.importadoEm || "—"}</td><td>{row.nome || row.identificacao || row.codigo || rawValue(row, ["numero cartao", "número cartão", "numero do cartao", "número do cartão", "cartao", "cartão"]) || row.id}</td><td>{row.placa || rawValue(row, ["placa"]) || "—"}</td><td>{row.condutor || rawValue(row, ["condutor", "motorista", "nome condutor"]) || "—"}</td><td>{row.litros ? fmt(row.litros)+" L" : row.valorTotal ? money(row.valorTotal) : "—"}</td><td>{row.origem || "—"}</td></tr>)}</tbody></table></div>:<div className="document-empty"><Fuel size={22}/><b>Sem registros nesta lista</b><span>Cadastros e importações aparecerão aqui depois de gravados.</span></div>}</div><SlideOverDrawer open={Boolean(selectedRow)} title={selectedRow?(selectedRow.nome||selectedRow.identificacao||selectedRow.placa||selectedRow.id):""} subtitle={selectedRow?`Origem: ${selectedRow.origem||"—"}`:""} onClose={()=>setSelectedRow(null)}>{selectedRow&&<div className="ds-dossier"><div><span>Placa</span><b>{selectedRow.placa||"—"}</b></div><div><span>Condutor</span><b>{selectedRow.condutor||"—"}</b></div><div><span>Data</span><b>{selectedRow.data||selectedRow.criadoEm||selectedRow.importadoEm||"—"}</b></div><div><span>Volume / valor</span><b>{selectedRow.litros?fmt(selectedRow.litros)+" L":selectedRow.valorTotal?money(selectedRow.valorTotal):"—"}</b></div><div><span>Status</span><StatusBadge status={selectedRow.status||"Ativo"} /></div></div>}</SlideOverDrawer>
    </section>;
  }

  return <section className="fleet-page"><div className="fleet-toolbar"><div><span className="fleet-kicker"><Activity size={15}/> CENTRAL DE GESTÃO INTEGRADA</span><h2>{currentLabel || "Gestão integrada"}</h2><p>Operação centralizada com fontes NextFleet, Cobli e Ticket Log.</p></div></div><div className="fleet-source-strip"><span><b>NextFleet</b> Sistema de cadastro mestre</span><span><b>Cobli</b> Telemetria e viagens</span><span><b>Ticket Log</b> Cartões e abastecimento</span></div><div className="panel fleet-pending-note"><ShieldCheck size={17}/><span><b>Integração por etapas</b>Os menus e repositórios estão sendo unificados. A sincronização automática com APIs externas depende de documentação, credenciais e permissões de cada fornecedor; até lá, os importadores preservam a origem e os dados originais.</span></div></section>;
}
