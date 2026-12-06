import { useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { Activity, ArrowDownToLine, ArrowRight, Bell, Check, ChevronDown, ChevronRight, CircleHelp, ClipboardCheck, ClipboardList, CloudUpload, Database, Download, Eye, FileSpreadsheet, FileText, Fuel, LayoutDashboard, LogIn, LogOut, Plus, Save, Search, ShieldCheck, Target, Trash2, Upload, Users, X } from "lucide-react";
import { metas as baseMetas } from "./data/metas";
import DriversPanel from "./components/DriversPanel.jsx";
import FleetHub from "./components/FleetHub.jsx";
import HomeHub from "./components/HomeHub.jsx";
import FleetOverview from "./components/FleetOverview.jsx";
import { FLEET_MENU, fleetPageLabel } from "./data/fleetMenu.js";
import { auth, db, storage, isFirebaseConfigured } from "./services/firebase";
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { collection, doc, getDoc, getDocs, setDoc, writeBatch } from "firebase/firestore";
import { getBlob, getDownloadURL, ref, uploadBytes } from "firebase/storage";

const EDITORS = ["daniel@eixo.com", "rafael@eixo.com", "valter@eixo.com"];
const LOGO = "https://eixosp.com.br/wp-content/themes/EixoSP/img/logo-top.png";
const DEFAULT_TEAM = [
  { id: "daniel", name: "Daniel", role: "Supervisor", initials: "DA" },
  { id: "valter", name: "Valter", role: "Analista", initials: "VA" },
  { id: "rafael", name: "Rafael", role: "Analista", initials: "RA" }
];
const DEFAULT_PHRASES = {
  daniel: "Liderança que inspira resultados.",
  valter: "Acompanhamento que transforma metas em evolução.",
  rafael: "Foco, colaboração e resultado todos os dias."
};
const fmt = value => Number(value || 0).toLocaleString("pt-BR");
const initials = name => String(name || "").trim().split(/\s+/).slice(0, 2).map(x => x[0] || "").join("").toUpperCase();
const hash = value => {
  let h = 2166136261;
  for (const char of String(value)) { h ^= char.charCodeAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
};
const normalize = value => String(value ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const pageToSlug = page => String(page || "dashboard").startsWith("condutor:")
  ? "/farol/condutor/" + encodeURIComponent(String(page).slice("condutor:".length))
  : "/farol/" + String(page || "dashboard").split(":").map(part =>
    normalize(part).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
  ).join("/");
const slugToPage = pathname => {
  const driverPrefix = "/farol/condutor/";
  if (pathname.startsWith(driverPrefix)) return "condutor:" + decodeURIComponent(pathname.slice(driverPrefix.length));
  const prefix = "/farol/";
  if (!pathname.startsWith(prefix)) return "dashboard";
  return pathname.slice(prefix.length).split("/").filter(Boolean)
    .map(part => part.replace(/-/g, "_")).join(":") || "dashboard";
};
function parsePasted(text) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter(line => line.trim() !== "");
  if (lines.length < 2) return { headers: [], rows: [] };
  const first = lines[0];
  const delimiter = first.includes("\t") ? "\t" : first.includes(";") ? ";" : ",";
  const split = line => {
    const cells = []; let current = ""; let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"') {
        if (quoted && line[i + 1] === '"') { current += '"'; i++; }
        else quoted = !quoted;
      } else if (char === delimiter && !quoted) { cells.push(current.trim()); current = ""; }
      else current += char;
    }
    cells.push(current.trim());
    return cells;
  };
  const headers = split(lines[0]).map((h, i) => h || `Coluna ${i + 1}`);
  const rows = lines.slice(1).map(split).filter(cells => cells.some(v => v !== "")).map(cells => {
    const row = {};
    headers.forEach((header, i) => { row[header] = cells[i] ?? ""; });
    return row;
  });
  return { headers, rows };
}
function rowKey(row, index) {
  const keyHeader = Object.keys(row).find(k => ["ait", "numero ait", "nº ait", "id", "codigo", "código"].includes(normalize(k)));
  const keyValue = keyHeader ? String(row[keyHeader] ?? "").trim() : "";
  return keyValue ? hash("key:" + keyValue) : hash(JSON.stringify(row) + ":" + index);
}
function Field({ label, value, onChange, type = "text", placeholder = "" }) {
  return <label className="field"><span>{label}</span><input type={type} value={value ?? ""} placeholder={placeholder} onChange={e => onChange(e.target.value)} /></label>;
}

export default function App() {
  const [page, setPageState] = useState(() => slugToPage(window.location.pathname));
  const setPage = nextPage => {
    setPageState(nextPage);
    const nextUrl = pageToSlug(nextPage);
    if (window.location.pathname !== nextUrl) window.history.pushState({ page: nextPage }, "", nextUrl);
  };
  const [openTopMenu, setOpenTopMenu] = useState("");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [selectedGroup, setSelectedGroup] = useState("Todos os grupos");
  const [selectedUnit, setSelectedUnit] = useState("");
  const [globalSearch, setGlobalSearch] = useState("");
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const globalSearchRef = useRef(null);
  const [expandedMenus, setExpandedMenus] = useState({ abastecimento: true, alertas: false, checklist: false });
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [team, setTeam] = useState(DEFAULT_TEAM);
  const [phrases, setPhrases] = useState(DEFAULT_PHRASES);
  const [photos, setPhotos] = useState({});
  const [photoFiles, setPhotoFiles] = useState({});
  const [teamMessage, setTeamMessage] = useState("");
  const [savingTeam, setSavingTeam] = useState(false);
  const [objectives, setObjectives] = useState(baseMetas);
  const [objectiveForm, setObjectiveForm] = useState(null);
  const [records, setRecords] = useState([]);
  const [vehicleDocs, setVehicleDocs] = useState([]);
  const [selectedVehicleHistory, setSelectedVehicleHistory] = useState(null);
  const [docPlate, setDocPlate] = useState("");
  const [docFile, setDocFile] = useState(null);
  const [docSearch, setDocSearch] = useState("");
  const [savingCrvl, setSavingCrvl] = useState(false);
  const [crvlMessage, setCrvlMessage] = useState("");
  const [vehicleImporting, setVehicleImporting] = useState(false);
  const [vehicleImportMessage, setVehicleImportMessage] = useState("");
  const [paste, setPaste] = useState("");
  const [preview, setPreview] = useState(null);
  const [importMessage, setImportMessage] = useState("");
  const [savingImport, setSavingImport] = useState(false);
  const [selectedTraffic, setSelectedTraffic] = useState(null);
  const [loadingData, setLoadingData] = useState(true);
  const [loadError, setLoadError] = useState("");
  const fileInput = useRef(null);
  const crlvFileInput = useRef(null);
  const vehicleBaseInput = useRef(null);
  const canEdit = Boolean(user?.email && EDITORS.includes(user.email.toLowerCase()));
  const today = new Intl.DateTimeFormat("pt-BR", { dateStyle: "full" }).format(new Date());
  const isDriverProfilePage = page.startsWith("condutor:");
  const driverProfileId = isDriverProfilePage ? page.slice("condutor:".length) : "";

  useEffect(() => {
    const handlePopState = () => setPageState(slugToPage(window.location.pathname));
    window.addEventListener("popstate", handlePopState);
    if (window.location.pathname === "/" || window.location.pathname === "/index.html") {
      window.history.replaceState({ page: "dashboard" }, "", pageToSlug("dashboard"));
    }
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    const handleShortcut = event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        globalSearchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  useEffect(() => onAuthStateChanged(auth, async current => {
    if (current && !EDITORS.includes(current.email?.toLowerCase())) {
      await signOut(auth);
      setUser(null);
    } else {
      setUser(current);
    }
    setAuthReady(true);
  }), []);

  useEffect(() => {
    if (!authReady || !user) { setLoadingData(false); return; }
    if (!db) { setLoadingData(false); setLoadError("Firebase não configurado."); return; }
    let alive = true;
    (async () => {
      try {
        const [teamSnap, objectiveSnap, finesSnap, vehicleDocsSnap] = await Promise.all([
          getDoc(doc(db, "publicConfig", "team")),
          getDoc(doc(db, "publicConfig", "objectives")),
          getDocs(collection(db, "multas_importadas")),
          getDocs(collection(db, "documentacao_veiculos"))
        ]);
        if (!alive) return;
        if (teamSnap.exists()) {
          const data = teamSnap.data();
          if (Array.isArray(data.members)) setTeam(data.members);
          if (data.phrases) setPhrases(old => ({ ...old, ...data.phrases }));
          if (data.photos) setPhotos(data.photos);
        }
        if (objectiveSnap.exists() && Array.isArray(objectiveSnap.data().items)) setObjectives(objectiveSnap.data().items);
        setRecords(finesSnap.docs.map(s => ({ id: s.id, ...s.data() })));
        setVehicleDocs(vehicleDocsSnap.docs.map(s => ({ id: s.id, ...s.data() })));
      } catch (error) {
        console.error("Erro ao carregar Farol:", error);
        if (alive) setLoadError("Não foi possível carregar os dados do Firestore. Verifique as regras e a conexão.");
      } finally { if (alive) setLoadingData(false); }
    })();
    return () => { alive = false; };
  }, [authReady, user]);

  const greenCount = records.length;
  const menu = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "condutores", label: "Condutores", icon: ClipboardList },
    ...FLEET_MENU.map(group => ({ ...group, icon: group.id === "abastecimento" ? Fuel : group.id === "alertas" ? Bell : ClipboardCheck })),
    { id: "objetivo", label: "Objetivos", icon: Target },
    { id: "equipe", label: "Equipe", icon: Users }
  ];
  const activeMenuLabel = page === "visibilidade:geral" ? "Visão geral dos dados" : page.includes(":") ? fleetPageLabel(page) : (menu.find(entry => entry.id === page)?.label || "Gestão integrada");
  const isFleetPage = page.startsWith("abastecimento:") || page.startsWith("alertas:") || page.startsWith("checklist:");
  const isOverviewPage = page === "visibilidade:geral";

  async function login(event) {
    event.preventDefault(); setLoginError("");
    try {
      const credential = await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
      if (!EDITORS.includes(credential.user.email?.toLowerCase())) {
        await signOut(auth); throw new Error("Este e-mail não tem permissão para editar.");
      }
      setLoginOpen(false); setPassword("");
    } catch (error) {
      setLoginError(error.code === "auth/invalid-credential" ? "E-mail ou senha incorretos." : error.message || "Não foi possível entrar.");
    }
  }

  async function saveTeam() {
    if (!canEdit || !db || !storage) return;
    setSavingTeam(true); setTeamMessage("");
    try {
      const nextPhotos = { ...photos };
      for (const [id, file] of Object.entries(photoFiles)) {
        const imageRef = ref(storage, `team-photos/${id}/profile`);
        await uploadBytes(imageRef, file, { contentType: file.type, cacheControl: "public,max-age=3600" });
        nextPhotos[id] = await getDownloadURL(imageRef);
      }
      await setDoc(doc(db, "publicConfig", "team"), {
        members: team, phrases, photos: nextPhotos, updatedAt: new Date().toISOString(), updatedBy: user.email
      });
      setPhotos(nextPhotos); setPhotoFiles({});
      setTeamMessage("Equipe salva. Alterações e fotos estão disponíveis nos próximos acessos.");
    } catch (error) {
      console.error(error); setTeamMessage(`Falha ao salvar (${error.code || "erro"}). Confira as regras do Firestore e Storage.`);
    } finally { setSavingTeam(false); }
  }

  async function saveObjectives() {
    if (!canEdit || !db) return;
    try {
      await setDoc(doc(db, "publicConfig", "objectives"), { items: objectives, updatedAt: new Date().toISOString(), updatedBy: user.email });
      setImportMessage("Objetivos salvos no Firestore.");
    } catch (error) {
      console.error(error); setImportMessage(`Não foi possível salvar os objetivos (${error.code || "erro"}).`);
    }
  }

  function addMember() {
    const id = crypto.randomUUID();
    setTeam(old => [...old, { id, name: "Novo integrante", role: "Integrante", initials: "NI" }]);
    setPhrases(old => ({ ...old, [id]: "" }));
  }
  function removeMember(id) {
    if (!window.confirm("Excluir este integrante da equipe?")) return;
    setTeam(old => old.filter(p => p.id !== id));
    setPhrases(old => { const next = { ...old }; delete next[id]; return next; });
    setPhotoFiles(old => { const next = { ...old }; delete next[id]; return next; });
    setPhotos(old => { const next = { ...old }; delete next[id]; return next; });
  }
  function updateMember(id, key, value) {
    setTeam(old => old.map(p => p.id === id ? { ...p, [key]: value, ...(key === "name" ? { initials: initials(value) } : {}) } : p));
  }
  function openObjective(item = null) {
    setObjectiveForm(item ? { ...item } : { id: crypto.randomUUID(), numero: String(objectives.length + 1).padStart(2, "0"), titulo: "", peso: 0, descricao: "", evidencia: "", indicador: "", meta: "", criterio: "" });
  }
  async function commitObjective(event) {
    event.preventDefault();
    if (!objectiveForm.titulo.trim()) return;
    const next = objectives.some(x => x.id === objectiveForm.id)
      ? objectives.map(x => x.id === objectiveForm.id ? objectiveForm : x)
      : [...objectives, objectiveForm];
    setObjectives(next); setObjectiveForm(null);
    try {
      await setDoc(doc(db, "publicConfig", "objectives"), { items: next, updatedAt: new Date().toISOString(), updatedBy: user.email });
    } catch (error) {
      console.error(error); setImportMessage(`Falha ao gravar objetivo (${error.code || "erro"}).`); setObjectives(objectives);
    }
  }
  async function deleteObjective(id) {
    if (!window.confirm("Excluir este objetivo?")) return;
    const next = objectives.filter(x => x.id !== id);
    setObjectives(next);
    try { await setDoc(doc(db, "publicConfig", "objectives"), { items: next, updatedAt: new Date().toISOString(), updatedBy: user.email }); }
    catch (error) { console.error(error); setImportMessage("Não foi possível excluir o objetivo."); setObjectives(objectives); }
  }

  function inspectPaste() {
    const parsed = parsePasted(paste);
    if (!parsed.headers.length || !parsed.rows.length) {
      setPreview(null); setImportMessage("Cole a linha de cabeçalho e pelo menos um registro copiado do Excel."); return;
    }
    setPreview(parsed); setImportMessage(`Prévia validada: ${parsed.rows.length.toLocaleString("pt-BR")} registros e ${parsed.headers.length} colunas. Nenhum dado foi gravado ainda.`);
  }
  async function importPasted() {
    if (!canEdit || !preview || !db) return;
    setSavingImport(true); setImportMessage("");
    try {
      const batchId = crypto.randomUUID();
      for (let start = 0; start < preview.rows.length; start += 450) {
        const batch = writeBatch(db);
        preview.rows.slice(start, start + 450).forEach((row, offset) => {
          const rowIndex = start + offset;
          const id = rowKey(row, rowIndex);
          batch.set(doc(db, "multas_importadas", id), {
            ...row, _importBatch: batchId, _importedAt: new Date().toISOString(), _source: "Importação externa"
          }, { merge: true });
        });
        await batch.commit();
      }
      const snap = await getDocs(collection(db, "multas_importadas"));
      setRecords(snap.docs.map(s => ({ id: s.id, ...s.data() })));
      setImportMessage(`Importação concluída: ${preview.rows.length.toLocaleString("pt-BR")} linhas processadas. Registros gravados no Firestore.`);
      setPaste(""); setPreview(null);
    } catch (error) {
      console.error("Falha na importação:", error);
      setImportMessage(`Falha ao importar (${error.code || "erro"}). Os lotes anteriores podem já ter sido gravados; confira a lista antes de repetir.`);
    } finally { setSavingImport(false); }
  }

  async function importVehicleBase(file) {
    if (!canEdit || !db || !file) return;
    setVehicleImporting(true);
    setVehicleImportMessage("Lendo planilha e preparando os veículos…");
    try {
      const extension = file.name.toLowerCase().split(".").pop();
      let rows = [];
      if (["xlsx", "xls"].includes(extension)) {
        const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: false });
        const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
        rows = XLSX.utils.sheet_to_json(firstSheet, { defval: "", raw: false });
      } else {
        rows = parsePasted(await file.text()).rows;
      }
      if (!rows.length || !Object.keys(rows[0]).some(key => normalize(key) === "placa")) {
        throw new Error("Não encontrei a coluna Placa na primeira aba/linha da planilha.");
      }

      const metadataFields = {
        "Nº Frota": "numeroFrota", "Status": "status", "Modelo": "modelo",
        "Versão": "versao", "Modelo Completo": "modeloCompleto", "Cor": "cor",
        "Marca": "marca", "Propriedade": "propriedade", "Status Veículo": "statusVeiculo",
        "Tipo Veículo": "tipoVeiculo", "Tipo Frota": "tipoFrota", "Aplicação": "aplicacao",
        "Categoria": "categoria", "Região": "regiao", "Sub Região": "subRegiao",
        "Unidade": "unidade", "Base Gestão": "baseGestao", "Base Operacional": "baseOperacional",
        "UF Emplacamento": "ufEmplacamento"
      };
      const documentFields = {
        "Licenciamento Ano Exercício (IPVA)": "ipvaAnoExercicio",
        "Licenciamento Isento (IPVA)": "ipvaIsento",
        "Licenciamento Status Pagamento (IPVA)": "ipvaStatusPagamento",
        "Licencimento Data Vencto (IPVA)": "ipvaDataVencimento",
        "Licencimento Data Pagto (IPVA)": "ipvaDataPagamento",
        "Licenciamento Valor (IPVA)": "ipvaValor",
        "Licenciamento Valor": "licenciamentoValor",
        "Documento Data Limite (CRLV)": "crlvDataLimite",
        "Documento Ano (CRLV)": "crlvAno",
        "Documento Ano Arquivo (CRLV)": "crlvAnoArquivo",
        "Seguro Ano": "seguroAno",
        "Seguro Corporativo": "seguroCorporativo",
        "Seguro Inicio Vigência": "seguroInicioVigencia",
        "Seguro Fim Vigência": "seguroFimVigencia",
        "Seguro Parcelamento": "seguroParcelamento",
        "Seguro Parcela Vencida": "seguroParcelaVencida",
        "Isento Rodízio Placa": "isentoRodizio",
        "Isento Rodízio Placa Data Vencimento": "rodizioDataVencimento",
        "GNV": "gnv",
        "GNV Validade": "gnvValidade",
        "Tacografo": "tacografo",
        "Tacografo Tipo": "tacografoTipo",
        "Tacografo Número Certificado": "tacografoNumeroCertificado",
        "Tacografo Data Validade": "tacografoDataValidade",
        "Fumaça Preta Data Inspeção": "fumacaPretaDataInspecao",
        "Fumaça Preta Data Limite": "fumacaPretaDataLimite",
        "Nível Blindagem": "blindagemNivel",
        "Blindagem Data Instalação": "blindagemDataInstalacao",
        "Blindagem Garantia em Meses": "blindagemGarantiaMeses",
        "Blindagem Data Final Garantia": "blindagemDataFinalGarantia"
      };
      const pickFields = (row, mapping) => Object.fromEntries(
        Object.entries(mapping).map(([source, target]) => [target, String(row[source] ?? "").trim()]).filter(([, value]) => value !== "")
      );
      const imported = [];
      const seen = new Set();
      for (const row of rows) {
        const plateEntry = Object.entries(row).find(([key]) => normalize(key) === "placa");
        const placa = String(plateEntry?.[1] ?? "").trim().toUpperCase().replace(/\s+/g, "");
        if (!placa || seen.has(placa)) continue;
        seen.add(placa);
        imported.push({
          id: placa.replace(/[^A-Z0-9]/g, ""),
          placa,
          veiculo: pickFields(row, metadataFields),
          dadosDocumentais: pickFields(row, documentFields),
          baseImportada: true,
          origemBase: "Base importada",
          baseAtualizadaEm: new Date().toISOString()
        });
      }
      if (!imported.length) throw new Error("Nenhuma placa válida foi encontrada.");
      for (let start = 0; start < imported.length; start += 400) {
        const batch = writeBatch(db);
        imported.slice(start, start + 400).forEach(item => {
          const { id, ...data } = item;
          batch.set(doc(db, "documentacao_veiculos", id), data, { merge: true });
        });
        await batch.commit();
        setVehicleImportMessage(`Gravando veículos no Firestore… ${Math.min(start + 400, imported.length)} de ${imported.length}`);
      }
      const snapshot = await getDocs(collection(db, "documentacao_veiculos"));
      setVehicleDocs(snapshot.docs.map(s => ({ id: s.id, ...s.data() })));
      setVehicleImportMessage(`Importação concluída: ${imported.length} veículos cadastrados/atualizados. CRLVs já anexados foram preservados.`);
    } catch (error) {
      console.error("Falha ao importar base de veículos:", error);
      setVehicleImportMessage(error.message || "Não foi possível importar a base de veículos.");
    } finally {
      setVehicleImporting(false);
      if (vehicleBaseInput.current) vehicleBaseInput.current.value = "";
    }
  }

  async function saveCrvl() {
    const placa = docPlate.trim().toUpperCase().replace(/\s+/g, "");
    if (!canEdit || !db || !storage) {
      setCrvlMessage("Entre com uma conta autorizada para anexar documentos.");
      return;
    }
    if (!placa) {
      setCrvlMessage("Informe a placa do veículo.");
      return;
    }
    if (!docFile) {
      setCrvlMessage("Selecione o arquivo do CRLV.");
      return;
    }
    const allowedTypes = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
    if (!allowedTypes.includes(docFile.type)) {
      setCrvlMessage("Formato não permitido. Anexe PDF, JPG, PNG ou WEBP.");
      return;
    }
    if (docFile.size > 15 * 1024 * 1024) {
      setCrvlMessage("O arquivo deve ter no máximo 15 MB.");
      return;
    }

    const plateId = placa.replace(/[^A-Z0-9]/g, "");
    setSavingCrvl(true);
    setCrvlMessage("");
    try {
      const existingSnapshot = await getDoc(doc(db, "documentacao_veiculos", plateId));
      const existingRecord = existingSnapshot.exists() ? existingSnapshot.data() : vehicleDocs.find(item => item.id === plateId);
      const previousHistory = Array.isArray(existingRecord?.crlvHistory)
        ? existingRecord.crlvHistory
        : existingRecord?.crlv?.storagePath ? [existingRecord.crlv] : [];
      const safeFileName = docFile.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100);
      const fileRef = ref(storage, `crlv/${plateId}/${Date.now()}-${safeFileName}`);
      await uploadBytes(fileRef, docFile, {
        contentType: docFile.type,
        cacheControl: "private,max-age=3600"
      });
      const nextCrvl = {
        fileName: docFile.name,
        storagePath: fileRef.fullPath,
        contentType: docFile.type,
        size: docFile.size,
        updatedAt: new Date().toISOString(),
        updatedBy: user?.email || ""
      };
      const savedRecord = {
        placa,
        crlv: nextCrvl,
        crlvHistory: [...previousHistory, nextCrvl],
        updatedAt: new Date().toISOString()
      };
      await setDoc(doc(db, "documentacao_veiculos", plateId), savedRecord, { merge: true });
      setVehicleDocs(old => [ { id: plateId, ...savedRecord }, ...old.filter(item => item.id !== plateId) ]);
      setDocPlate("");
      setDocFile(null);
      if (crlvFileInput.current) crlvFileInput.current.value = "";
      setCrvlMessage(`CRLV da placa ${placa} salvo com sucesso. Para atualizar, basta anexar o novo arquivo usando a mesma placa.`);
    } catch (error) {
      console.error("Falha ao salvar CRLV:", error);
      setCrvlMessage(`Não foi possível salvar o CRLV (${error.code || "erro"}). Confira a conexão e as regras do Firebase.`);
    } finally {
      setSavingCrvl(false);
    }
  }

  async function openCrvl(item, download = false) {
    if (!canEdit || !item.crlv?.storagePath) {
      setCrvlMessage("A visualização do CRLV está disponível somente para usuários autorizados.");
      return;
    }
    const viewer = download ? null : window.open("about:blank", "_blank");
    try {
      const blob = await getBlob(ref(storage, item.crlv.storagePath));
      const objectUrl = URL.createObjectURL(blob);
      if (download) {
        const link = document.createElement("a");
        link.href = objectUrl;
        link.download = item.crlv.fileName || `CRLV-${item.placa}`;
        document.body.appendChild(link);
        link.click();
        link.remove();
      } else if (viewer) {
        viewer.location.href = objectUrl;
      } else {
        const link = document.createElement("a");
        link.href = objectUrl;
        link.target = "_blank";
        link.rel = "noreferrer";
        document.body.appendChild(link);
        link.click();
        link.remove();
      }
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
    } catch (error) {
      if (viewer) viewer.close();
      console.error("Falha ao abrir CRLV:", error);
      setCrvlMessage(`Não foi possível abrir o CRLV da placa ${item.placa} (${error.code || "erro"}).`);
    }
  }

  function exportFines() {
    const headers = records.length ? Object.keys(records[0]).filter(k => !k.startsWith("_") && k !== "id") : [];
    const escape = value => '"' + String(value ?? "").replace(/"/g, '""') + '"';
    const csv = [headers.map(escape).join(";"), ...records.map(r => headers.map(h => escape(r[h])).join(";"))].join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob); const a = document.createElement("a");
    a.href = url; a.download = "Farol_Multas_EixoSP.csv"; a.click(); URL.revokeObjectURL(url);
  }

  const selectedRecords = useMemo(() => {
    if (!selectedTraffic || selectedTraffic === "green") return records;
    return [];
  }, [selectedTraffic, records]);
  const attachedCrvlCount = vehicleDocs.filter(item => item.crlv?.storagePath).length;
  const filteredVehicleDocs = useMemo(() => {
    const term = normalize(docSearch);
    return vehicleDocs.filter(item => normalize(item.placa).includes(term));
  }, [vehicleDocs, docSearch]);

  if (!authReady) return <div className="fleet-login-loading"><div className="fleet-login-spinner"/><span>Preparando ambiente seguro…</span></div>;

  if (!user) return <main className="fleet-login-page">
    <section className="fleet-login-visual">
      <div className="fleet-login-brand"><img src={LOGO} alt="EIXO SP"/><span>GESTÃO DE FROTAS</span></div>
      <div className="fleet-login-visual-copy">
        <span className="fleet-login-kicker"><i/> CENTRAL DE GESTÃO OPERACIONAL</span>
        <h1>Gestão de frota<br/><em>Eixo SP</em></h1>
        <p>Mais controle, informação e eficiência para movimentar nossa operação.</p>
      </div>
      <div className="fleet-login-art" aria-hidden="true">
        <div className="fleet-login-orbit orbit-one"/><div className="fleet-login-orbit orbit-two"/>
        <div className="fleet-login-road"><span/><span/><span/></div>
        <div className="fleet-login-vehicle"><div className="vehicle-window"/><div className="vehicle-wheel wheel-left"/><div className="vehicle-wheel wheel-right"/></div>
        <div className="fleet-login-stat stat-one"><b>+</b><span>CONTROLE</span></div>
        <div className="fleet-login-stat stat-two"><b>24/7</b><span>VISIBILIDADE</span></div>
      </div>
      <div className="fleet-login-footer">EIXO SP <span>•</span> GESTÃO INTEGRADA DE FROTAS</div>
    </section>
    <section className="fleet-login-panel">
      <form className="fleet-login-card" onSubmit={login}>
        <div className="fleet-login-mobile-brand"><img src={LOGO} alt="EIXO SP"/></div>
        <div className="fleet-login-icon"><ShieldCheck size={25}/></div>
        <span className="fleet-login-overline">ACESSO À PLATAFORMA</span>
        <h2>Bem-vindo</h2>
        <p>Entre com seu e-mail e senha para continuar.</p>
        <label className="fleet-login-field"><span>E-mail</span><div><Users size={17}/><input type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} placeholder="seu.email@eixosp.com.br" required/></div></label>
        <label className="fleet-login-field"><span>Senha</span><div><ShieldCheck size={17}/><input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Digite sua senha" required/></div></label>
        {loginError && <div className="fleet-login-error" role="alert">{loginError}</div>}
        <button className="fleet-login-submit" type="submit" disabled={!isFirebaseConfigured}><span>Entrar na plataforma</span><LogIn size={18}/></button>
        <div className="fleet-login-secure"><ShieldCheck size={15}/><span>Acesso protegido e autenticado pelo Firebase</span></div>
        {!isFirebaseConfigured && <div className="fleet-login-error">Serviço de autenticação indisponível no momento.</div>}
      </form>
      <div className="fleet-login-panel-footer">© {new Date().getFullYear()} Eixo SP · Uso interno</div>
    </section>
  </main>;

  return <div className={sidebarCollapsed ? "app-shell new-shell sidebar-is-collapsed" : "app-shell new-shell"}>
    <main className="main-area">
      <aside className={sidebarCollapsed ? "unified-sidebar collapsed" : "unified-sidebar"}>
        <div className="sidebar-brand"><img src={LOGO} alt="EIXO SP"/>{!sidebarCollapsed && <span><b>FROTA UNIFICADA</b><small>EIXO SP · OPERAÇÕES</small></span>}</div>
        <button className="sidebar-collapse" onClick={() => setSidebarCollapsed(v => !v)}>{sidebarCollapsed ? "☰  Menu" : "☰  Menu · Recolher"}</button>
        <div className="sidebar-caption">PLATAFORMA</div>
        {[
          ["Assistente IA","dashboard"],["Início","dashboard"],["Cadastros","condutores"],["Financeiro","checklist:despesas"],["Operação / Operacional","abastecimento:paineis:painel_abastecimento"],["Segurança","alertas:listas:base_gestao"],["Eficiência","objetivo"],["Relatórios","dashboard"],["Outros painéis","dashboard"],["Regras","checklist:configuracao"],["Move for Good","dashboard"],["TED","dashboard"],["Integrações","checklist:configuracao"],["Fale Conosco","dashboard"]
        ].map(([label,route],i)=><button key={label} title={label} className={page===route?"sidebar-link active":"sidebar-link"} onClick={()=>setPage(route)}><span className="sidebar-symbol">{["✦","⌂","▤","$","⇄","⬡","◉","▥","▦","⚙","♧","⇧","⛓","?"][i]}</span>{!sidebarCollapsed && <span>{label}</span>}</button>)}
        <div className="sidebar-caption">MINHA FROTA</div>
        {[
          ["Veículos","checklist:veiculo"],["Grupos de veículos","checklist:veiculo"],["Dispositivos","checklist:equipamento_veiculo"],["Motoristas","condutores"],["Identificadores","checklist:equipamento_veiculo"],["Situação operacional","checklist:veiculo"],["Pedidos","checklist:solicitacoes"]
        ].map(([label,route])=><button key={label} title={label} className="sidebar-link" onClick={()=>setPage(route)}><span className="sidebar-symbol">◦</span>{!sidebarCollapsed && <span>{label}</span>}</button>)}
        {!sidebarCollapsed && <div className="sidebar-bottom-note"><b>GESTÃO CONECTADA</b><small>EIXO SP · GESTÃO DE FROTAS</small></div>}
      </aside>
      <header className="new-topbar">
        <button className="top-menu-trigger menu-hamburger" aria-label="Abrir menu de navegação" title="Abrir menu de navegação" onClick={()=>setOpenTopMenu(old=>old?"":"Recursos")}>☰</button>
        <button className="new-brand" onClick={() => setPage("dashboard")}><img src={LOGO} alt="EIXO SP"/><span><b>GESTÃO DE FROTAS</b><small>EIXO SP · CENTRAL OPERACIONAL</small></span></button>
        <div className="global-context">
          <label className="global-search"><Search size={16}/><input ref={globalSearchRef} value={globalSearch} onChange={e=>setGlobalSearch(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"){const q=normalize(globalSearch);const routes=[["condutor","condutores"],["motorista","condutores"],["multa","dashboard"],["abastecimento","abastecimento:paineis:painel_abastecimento"],["veiculo","checklist:veiculo"],["telemetria","checklist:telemetria"],["manutencao","checklist:manutencao"]];const hit=routes.find(([term])=>q.includes(term));setPage(hit?hit[1]:"dashboard");}}} placeholder="Procurar veículos, motoristas, menus, cadastros e muito mais..."/><kbd>Ctrl K</kbd></label>
          <select aria-label="Filtrar grupos" title="Filtrar grupos" value={selectedGroup} onChange={e=>setSelectedGroup(e.target.value)}><option>Filtrar grupos</option><option>Todos os grupos</option><option>Leves</option><option>Pesados</option><option>Administrativo</option><option>Operacional</option></select>
          <input className="unit-context-input" aria-label="Unidade, filial ou código" value={selectedUnit} onChange={e=>setSelectedUnit(e.target.value)} placeholder="Unidade / filial / código"/>
        </div>
        <nav className="top-menu">
          {[
            ["Recursos",[["Home","dashboard"],["Novo Condutor","condutores"],["Cadastrar Novos Condutores em Lote","condutores"],["Condutores","condutores"],["Alterar/Cadastrar Dados Condutor em Lote","condutores"]]],
            ["Módulos",[
              ["Abastecimento","abastecimento:paineis:painel_abastecimento"],
              ["Alertas","alertas:listas:base_gestao"],
              ["Cadastro","checklist:cadastro"],
              ["Checklist","checklist:checklist"],
              ["Compartilhamento veículo pool","checklist:compartilhamento_veiculo_pool"],
              ["Condutor","condutores"],
              ["Configuração","checklist:configuracao"],
              ["Desconto","checklist:desconto"],
              ["Despesas","checklist:despesas"],
              ["Equipamentos veículos","checklist:equipamento_veiculo"],
              ["Manutenção","checklist:manutencao"],
              ["Medição faturamento","checklist:medicao_faturamento"],
              ["Multas","checklist:multas"],
              ["Orçamento veículo","checklist:orcamento_veiculos"],
              ["Pedágio","checklist:pedagio"],
              ["Pneus","checklist:pneus"],
              ["Roteirização","checklist:roteirizacao"],
              ["Solicitações","checklist:solicitacoes"],
              ["Tarefa","checklist:tarefa"],
              ["Telemetria","checklist:telemetria"],
              ["Veículo","checklist:veiculo"]
            ]],
            ["Visibilidade",[["Visão geral dos dados","visibilidade:geral"],["Condutores","condutores"],["Objetivos","objetivo"]]],
            ["Configurações",[["Equipe e usuários","equipe"],["Parâmetros","checklist:configuracao"]]]
          ].map(([label,links])=><div className="top-menu-group" key={label}>
            <button className={openTopMenu===label?"top-menu-trigger open": "top-menu-trigger"} onClick={()=>setOpenTopMenu(old=>old===label?"":label)}>{label}<ChevronDown size={14}/></button>
            {openTopMenu===label&&<div className="top-menu-dropdown">{links.map(([name,route])=><button key={name} onClick={()=>{setPage(route);setOpenTopMenu("");}}>{name}<ArrowRight size={13}/></button>)}</div>}
          </div>)}
        </nav>
        <div className="new-user-area">
          <span className="topbar-user-name">{(user?.displayName || user?.email?.split("@")[0] || "USUÁRIO").toUpperCase()}</span>
          <span className="new-date">{today}</span>
          <button className="top-icon-button" title="Exportar relatório de multas" onClick={exportFines} disabled={!records.length}><Download size={15}/></button>
          <button className="top-icon-button" title="Notificações" onClick={()=>setNotificationsOpen(v=>!v)}>♧<i/></button>
          {notificationsOpen&&<div className="notification-popover"><b>Notificações</b><p>Nenhuma notificação pendente.</p></div>}
          {canEdit ? <button className="user-pill" onClick={() => signOut(auth)}><span className="user-avatar">{initials(user?.email || "GF")}</span><span><b>{user?.email?.split("@")[0]}</b><small>Atalhos do usuário · Sair</small></span><LogOut size={14}/></button> : <button className="user-pill" onClick={() => setLoginOpen(true)}><span className="user-avatar">GF</span><span><b>Gestão de Frotas</b><small>Atalhos do usuário · Entrar</small></span><LogIn size={14}/></button>}
        </div>
      </header>
      <div className="content-area">
        {page !== "dashboard" && <section className="page-heading"><div><div className="eyebrow"><i/> EIXO SP · CENTRAL DE FROTAS</div><h1>{isOverviewPage ? activeMenuLabel : isFleetPage ? activeMenuLabel : page === "objetivo" ? "Objetivos do ciclo 2026" : isDriverProfilePage ? "Ficha do condutor" : page === "condutores" ? "Condutores" : "Gestão da equipe"}</h1><p>{isOverviewPage ? "Consolidado quantitativo dos registros do Firestore." : isFleetPage ? "Gestão integrada da frota EIXO SP." : page === "objetivo" ? "Acompanhamento das metas e indicadores." : isDriverProfilePage ? "Consulta e manutenção individual do cadastro." : page === "condutores" ? "Pesquisa, auditoria e atualização dos cadastros." : "Configurações da equipe responsável."}</p></div>{page === "objetivo" && <button className="outline-btn" onClick={exportFines} disabled={!records.length}><ArrowDownToLine size={16}/> Exportar multas</button>}</section>}
        {loadError && <div className="alert warning">{loadError}</div>}
        {loadingData && <div className="loading-line">Carregando informações do Firestore…</div>}

        {page === "dashboard" && <HomeHub
          canEdit={canEdit}
          globalSearch={globalSearch}
          user={user}
          recordsCount={records.length}
          vehicleCount={vehicleDocs.length}
          crlvCount={attachedCrvlCount}
          onNavigate={setPage}
          onLogin={() => setLoginOpen(true)}
        />}

        {isOverviewPage && <FleetOverview db={db}/>}
        {(page === "condutores" || isDriverProfilePage) && <DriversPanel canEdit={canEdit} user={user} profileId={driverProfileId} onOpenProfile={id=>setPage("condutor:"+id)} onBackToList={()=>setPage("condutores")}/>}
        {isFleetPage && <FleetHub page={page} canEdit={canEdit} user={user} onLogin={() => setLoginOpen(true)}/>}

        {page === "objetivo" && <section className="panel objective-panel"><div className="section-title"><div><h2>Objetivos cadastrados</h2><p>Os campos refletem o que a gestão definiu. Só altere com a definição oficial em mãos.</p></div>{canEdit && <button className="solid-btn" onClick={() => openObjective()}><Plus size={16}/> Novo objetivo</button>}</div><div className="objective-cards">{objectives.map(item => <article className="objective-card" key={item.id}><div className="objective-card-top"><span>OBJETIVO {item.numero}</span><b>{fmt(item.peso)} pontos</b></div><h3>{item.titulo}</h3><p>{item.descricao}</p><dl><div><dt>Indicador / evidência</dt><dd>{item.indicador || item.evidencia || "Não detalhado no cadastro original."}</dd></div><div><dt>Meta definida</dt><dd>{item.meta || "Não detalhada no cadastro original."}</dd></div><div><dt>Critério de avaliação</dt><dd>{item.criterio || "Aguardando definição oficial da gestão."}</dd></div></dl>{canEdit && <div className="card-actions"><button onClick={() => openObjective(item)}>Editar</button><button className="delete-btn" onClick={() => deleteObjective(item.id)}><Trash2 size={14}/> Excluir</button></div>}</article>)}</div>{canEdit && <button className="solid-btn save-objectives" onClick={saveObjectives}><Save size={15}/> Salvar alterações</button>}</section>}

        {page === "equipe" && <section className="panel team-panel"><div className="section-title"><div><h2>Equipe Daniel</h2><p>Gerencie integrantes, funções, fotos e frases. Salve para publicar as alterações.</p></div>{canEdit ? <div className="inline-actions"><button className="outline-btn" onClick={addMember}><Plus size={15}/> Adicionar integrante</button><button className="solid-btn" onClick={saveTeam} disabled={savingTeam}><Save size={15}/>{savingTeam ? "Salvando…" : "Salvar equipe"}</button></div> : <button className="outline-btn" onClick={() => setLoginOpen(true)}>Entrar para editar</button>}</div><div className="team-grid">{team.map(person => <article className="member-card" key={person.id}><label className="photo-frame">{photos[person.id] ? <img src={photos[person.id]} alt={person.name}/> : <div><CloudUpload/><b>Foto 3 × 4</b></div>}<input type="file" accept="image/png,image/jpeg,image/webp" disabled={!canEdit} onChange={e => { const file = e.target.files?.[0]; if (file) { if (file.size > 5 * 1024 * 1024) { setTeamMessage("A foto deve ter no máximo 5 MB."); return; } setPhotoFiles(old => ({ ...old, [person.id]: file })); setPhotos(old => ({ ...old, [person.id]: URL.createObjectURL(file) })); } }}/></label>{canEdit ? <><Field label="Nome" value={person.name} onChange={v => updateMember(person.id, "name", v)}/><Field label="Função" value={person.role} onChange={v => updateMember(person.id, "role", v)}/><label className="field"><span>Frase individual</span><textarea value={phrases[person.id] || ""} maxLength={120} onChange={e => setPhrases(old => ({ ...old, [person.id]: e.target.value }))}/></label><button className="delete-btn remove-member" onClick={() => removeMember(person.id)}><Trash2 size={14}/> Excluir integrante</button></> : <><h3>{person.name}</h3><span className="member-role">{person.role}</span><p className="member-phrase">{phrases[person.id] || ""}</p></>}</article>)}</div>{teamMessage && <p className="feedback">{teamMessage}</p>}<p className="permission-note">{canEdit ? "Conectado como " + user.email : "Visualização pública. Apenas Daniel, Valter e Rafael podem editar."}</p></section>}
        <footer className="page-footer">FAROL DAS METAS · EQUIPE DANIEL <span>2026 · EIXO SP</span></footer>
      </div>
    </main>

    {selectedVehicleHistory && <div className="modal-backdrop" onClick={() => setSelectedVehicleHistory(null)}><section className="detail-modal vehicle-history-modal" onClick={e => e.stopPropagation()}><button className="modal-close" onClick={() => setSelectedVehicleHistory(null)}><X/></button><div className="eyebrow">HISTÓRICO DOCUMENTAL</div><h2>CRLV · {selectedVehicleHistory.placa}</h2><p>Versões anteriores são mantidas no Storage; anexar um novo arquivo não apaga o histórico.</p><div className="vehicle-history-list">{[...(selectedVehicleHistory.crlvHistory || [])].reverse().map((version, index) => <div key={version.storagePath || index}><span><b>{version.fileName || "CRLV"}</b><small>{version.updatedAt ? new Date(version.updatedAt).toLocaleString("pt-BR") : "Data não informada"} · {(Number(version.size || 0) / (1024 * 1024)).toFixed(2)} MB</small></span><div className="document-row-actions"><button onClick={() => openCrvl({ ...selectedVehicleHistory, crlv: version })}><Eye size={13}/> Visualizar</button><button onClick={() => openCrvl({ ...selectedVehicleHistory, crlv: version }, true)}><Download size={13}/> Baixar</button></div></div>)}</div><button className="outline-btn modal-done" onClick={() => setSelectedVehicleHistory(null)}>Fechar</button></section></div>}

    {selectedTraffic && <div className="modal-backdrop" onClick={() => setSelectedTraffic(null)}><section className="detail-modal" onClick={e => e.stopPropagation()}><button className="modal-close" onClick={() => setSelectedTraffic(null)}><X/></button><div className="eyebrow">DETALHAMENTO DO FAROL</div><h2>{selectedTraffic === "green" ? "Multas contabilizadas como controladas" : selectedTraffic === "yellow" ? "Amarelo — critério pendente" : "Vermelho — critério pendente"}</h2>{selectedTraffic === "green" ? <><p>{fmt(selectedRecords.length)} registros importados para o sistema. Todos contam para esta meta conforme a regra definida.</p><div className="table-scroll detail-table"><table><thead><tr>{Object.keys(selectedRecords[0] || {}).filter(k => !k.startsWith("_") && k !== "id").slice(0, 6).map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>{selectedRecords.slice(0, 250).map(row => <tr key={row.id}>{Object.keys(row).filter(k => !k.startsWith("_") && k !== "id").slice(0, 6).map(h => <td key={h}>{String(row[h] ?? "")}</td>)}</tr>)}</tbody></table></div>{selectedRecords.length > 250 && <small>Exibindo os primeiros 250 registros. Exporte a base para consultar todos.</small>}</> : <div className="pending-criteria"><CircleHelp/><b>Esta faixa ainda não possui regra definida.</b><p>Os registros não serão classificados como amarelos ou vermelhos até que a gestão estabeleça os critérios.</p></div>}<button className="outline-btn modal-done" onClick={() => setSelectedTraffic(null)}>Fechar</button></section></div>}

    {objectiveForm && <div className="modal-backdrop" onClick={() => setObjectiveForm(null)}><form className="detail-modal edit-modal" onSubmit={commitObjective} onClick={e => e.stopPropagation()}><button type="button" className="modal-close" onClick={() => setObjectiveForm(null)}><X/></button><h2>{objectives.some(x => x.id === objectiveForm.id) ? "Editar objetivo" : "Novo objetivo"}</h2><p>Preencha somente com as informações oficiais fornecidas pela gestão.</p><Field label="Título" value={objectiveForm.titulo} onChange={v => setObjectiveForm(o => ({ ...o, titulo: v }))}/><Field label="Descrição oficial" value={objectiveForm.descricao} onChange={v => setObjectiveForm(o => ({ ...o, descricao: v }))}/><Field label="Indicador / evidência" value={objectiveForm.indicador || objectiveForm.evidencia} onChange={v => setObjectiveForm(o => ({ ...o, indicador: v }))}/><Field label="Meta definida" value={objectiveForm.meta} onChange={v => setObjectiveForm(o => ({ ...o, meta: v }))}/><Field label="Peso em pontos" type="number" value={objectiveForm.peso} onChange={v => setObjectiveForm(o => ({ ...o, peso: Number(v) }))}/><label className="field"><span>Critério oficial de avaliação</span><textarea value={objectiveForm.criterio || ""} onChange={e => setObjectiveForm(o => ({ ...o, criterio: e.target.value }))}/></label><button className="solid-btn" type="submit"><Save size={15}/> Salvar objetivo</button></form></div>}

    {loginOpen && <div className="modal-backdrop" onClick={() => setLoginOpen(false)}><form className="detail-modal login-modal" onSubmit={login} onClick={e => e.stopPropagation()}><button type="button" className="modal-close" onClick={() => setLoginOpen(false)}><X/></button><ShieldCheck size={28}/><h2>Acesso da equipe</h2><p>Entre com uma das contas autorizadas para editar o painel.</p><Field label="E-mail" type="email" value={email} onChange={setEmail}/><Field label="Senha" type="password" value={password} onChange={setPassword}/>{loginError && <p className="error-text">{loginError}</p>}<button className="solid-btn" type="submit" disabled={!authReady || !isFirebaseConfigured}>Entrar</button><small>O acesso é individual e controlado pelo Firebase Authentication.</small></form></div>}
  </div>;
}
