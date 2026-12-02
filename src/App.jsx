import { useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { Activity, ArrowDownToLine, Bell, Check, ChevronDown, ChevronRight, CircleHelp, ClipboardCheck, ClipboardList, CloudUpload, Database, Download, Eye, FileSpreadsheet, FileText, Fuel, LayoutDashboard, LogIn, LogOut, Plus, Save, Search, ShieldCheck, Target, Trash2, Upload, Users, X } from "lucide-react";
import { metas as baseMetas } from "./data/metas";
import DriversPanel from "./components/DriversPanel.jsx";
import FleetHub from "./components/FleetHub.jsx";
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
  const [page, setPage] = useState("dashboard");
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

  useEffect(() => onAuthStateChanged(auth, current => {
    setUser(current);
    setAuthReady(true);
  }), []);

  useEffect(() => {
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
  }, []);

  const greenCount = records.length;
  const menu = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "condutores", label: "Condutores", icon: ClipboardList },
    ...FLEET_MENU.map(group => ({ ...group, icon: group.id === "abastecimento" ? Fuel : group.id === "alertas" ? Bell : ClipboardCheck })),
    { id: "objetivo", label: "Objetivos", icon: Target },
    { id: "equipe", label: "Equipe", icon: Users }
  ];
  const activeMenuLabel = page.includes(":") ? fleetPageLabel(page) : (menu.find(entry => entry.id === page)?.label || "Gestão integrada");
  const isFleetPage = page.startsWith("abastecimento:") || page.startsWith("alertas:") || page.startsWith("checklist:");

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
            ...row, _importBatch: batchId, _importedAt: new Date().toISOString(), _source: "NextFleet"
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
          origemBase: "NextFleet",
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
    a.href = url; a.download = "Farol_Multas_NextFleet.csv"; a.click(); URL.revokeObjectURL(url);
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

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><img src={LOGO} alt="EIXO SP"/><span/><div><b>FAROL DAS METAS</b><small>EQUIPE DANIEL · 2026</small></div></div>
      <div className="team-tag"><i/> EQUIPE DANIEL <small>ACESSO POR LINK</small></div>
      <p className="nav-caption">MÓDULOS DA GESTÃO</p>
      <nav className="main-navigation">{menu.map(entry => {
        const Icon = entry.icon;
        if (!entry.sections && !entry.items) return <button key={entry.id} className={page === entry.id ? "nav-item active" : "nav-item"} onClick={() => setPage(entry.id)}><Icon size={18}/>{entry.label}<ChevronRight size={15}/></button>;
        const expanded = Boolean(expandedMenus[entry.id]);
        const active = page.startsWith(entry.id + ":");
        return <div className="nav-group" key={entry.id}>
          <button className={active ? "nav-item nav-group-trigger active" : "nav-item nav-group-trigger"} onClick={() => setExpandedMenus(old => ({ ...old, [entry.id]: !old[entry.id] }))}><Icon size={18}/>{entry.label}<ChevronDown className={expanded ? "nav-chevron expanded" : "nav-chevron"} size={14}/></button>
          {expanded && <div className="nav-submenu">
            {entry.sections ? entry.sections.map(section => <div className="nav-subsection" key={section.id}><small>{section.label}</small>{section.items.map(([id,label]) => { const route = entry.id + ":" + section.id + ":" + id; return <button key={id} className={page === route ? "nav-subitem active" : "nav-subitem"} onClick={() => setPage(route)}>{label}</button>; })}</div>) : <div className="nav-subsection checklist-links">{entry.items.map(([id,label]) => { const route = entry.id + ":" + id; return <button key={id} className={page === route ? "nav-subitem active" : "nav-subitem"} onClick={() => setPage(route)}>{label}</button>; })}</div>}
          </div>}
        </div>;
      })}</nav>
      <div className="sidebar-bottom"><div className="side-note"><ShieldCheck/><b>Dados centralizados</b><p>Atualizações salvas no Firestore para consulta da equipe.</p></div><div className="side-user"><div>GF</div><span><b>Gestão de Frotas</b><small>Farol 2026</small></span></div></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><div><span>FAROL DAS METAS</span><b>/ {activeMenuLabel}</b></div><div className="top-actions"><span className="today">{today}</span>{canEdit ? <button onClick={() => signOut(auth)}><LogOut size={15}/> Sair</button> : <button onClick={() => setLoginOpen(true)}><LogIn size={15}/> Entrar</button>}<div className="avatar">GF</div></div></header>
      <div className="content-area">
        <section className="page-heading"><div><div className="eyebrow"><i/> EIXO SP · EQUIPE DANIEL</div><h1>{isFleetPage ? activeMenuLabel : page === "dashboard" ? "Visão geral das metas" : page === "objetivo" ? "Objetivos do ciclo 2026" : page === "condutores" ? "Farol de condutores" : "Gestão da equipe"}</h1><p>{isFleetPage ? "Gestão integrada da frota · NextFleet + Cobli + Ticket Log." : page === "dashboard" ? "Indicadores para acompanhar resultados e orientar decisões." : page === "objetivo" ? "Cadastro fiel às definições gerenciais, sem criar critérios automaticamente." : page === "condutores" ? "Auditoria operacional de condutores com regras e dados da planilha." : "Integrantes, fotos e mensagens da equipe responsável."}</p></div>{page === "dashboard" && <button className="outline-btn" onClick={exportFines} disabled={!records.length}><ArrowDownToLine size={16}/> Exportar multas</button>}</section>
        {loadError && <div className="alert warning">{loadError}</div>}
        {loadingData && <div className="loading-line">Carregando informações do Firestore…</div>}

        {page === "dashboard" && <>
          <section className="summary-grid">
            <article className="summary-card primary-card"><span>REGISTROS DE MULTAS IMPORTADOS</span><strong>{fmt(records.length)}</strong><small>Base importada do NextFleet</small></article>
            <article className="summary-card"><span>CONTROLADAS NESTA META</span><strong>{fmt(greenCount)}</strong><small>Todo registro importado conta como controlado</small></article>
            <article className="summary-card"><span>OBJETIVOS CADASTRADOS</span><strong>{String(objectives.length).padStart(2, "0")}</strong><small>Peso cadastrado: {fmt(objectives.reduce((n, x) => n + Number(x.peso || 0), 0))} pontos</small></article>
          </section>
          <section className="panel traffic-panel">
            <div className="section-title"><div><h2>Farol de controle de multas</h2><p>Indicador baseado exclusivamente nos registros importados do NextFleet.</p></div><span className="definition-tag">REGRA DEFINIDA</span></div>
            <div className="traffic-grid">
              <button className="traffic-card green-card" onClick={() => setSelectedTraffic("green")}><span className="light green-light"/><span><b>Verde · Controladas</b><small>Todos os registros importados</small></span><strong>{fmt(greenCount)}</strong><ChevronRight/></button>
              <button className="traffic-card yellow-card" onClick={() => setSelectedTraffic("yellow")}><span className="light yellow-light"/><span><b>Amarelo · A definir</b><small>Critério ainda não estabelecido</small></span><strong>—</strong><ChevronRight/></button>
              <button className="traffic-card red-card" onClick={() => setSelectedTraffic("red")}><span className="light red-light"/><span><b>Vermelho · A definir</b><small>Critério ainda não estabelecido</small></span><strong>—</strong><ChevronRight/></button>
            </div>
            <p className="rule-note"><ShieldCheck size={16}/> Para esta meta, importar a multa do NextFleet é suficiente para contabilizá-la como controlada. Isso não significa que o processo esteja encerrado ou que a multa esteja quitada.</p>
          </section>
          <section className="panel paste-panel">
            <div className="section-title"><div><h2>Atualizar dados do NextFleet</h2><p>Copie no Excel a tabela com cabeçalho, selecione as células e cole aqui.</p></div><span className="cloud-mark"><Database size={19}/> FIRESTORE</span></div>
            <textarea className="paste-box" value={paste} onChange={e => { setPaste(e.target.value); setPreview(null); setImportMessage(""); }} placeholder="Cole aqui os dados copiados do Excel (cabeçalho + linhas)…" disabled={!canEdit}/>
            <div className="paste-actions"><small>{paste ? paste.split(/\r?\n/).filter(Boolean).length + " linhas coladas" : "As colunas originais serão preservadas."}</small><div><button className="outline-btn" onClick={inspectPaste} disabled={!paste.trim() || !canEdit}>Validar prévia</button><button className="solid-btn" onClick={importPasted} disabled={!preview || !canEdit || savingImport}><Save size={16}/>{savingImport ? "Gravando…" : "Importar para o Firestore"}</button></div></div>
            {preview && <div className="preview-box"><div className="preview-head"><b>Prévia da importação</b><span>{fmt(preview.rows.length)} registros · {preview.headers.length} colunas</span></div><div className="table-scroll"><table><thead><tr>{preview.headers.slice(0, 7).map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>{preview.rows.slice(0, 5).map((row, i) => <tr key={i}>{preview.headers.slice(0, 7).map(h => <td key={h}>{String(row[h] ?? "")}</td>)}</tr>)}</tbody></table></div><small>Mostrando até 7 colunas e 5 linhas. A importação preserva todas as colunas e linhas não vazias.</small></div>}
            {importMessage && <p className="feedback">{importMessage}</p>}
            {!canEdit && <p className="permission-note">Entre com uma conta autorizada para colar, importar ou alterar informações.</p>}
          </section>

          <section className="panel document-panel">
            <div className="section-title">
              <div><h2>Gestão de documentação da frota</h2><p>Controle o CRLV por placa, com arquivo armazenado no Firebase.</p></div>
              <span className="definition-tag">{fmt(vehicleDocs.length)} veículos · {fmt(attachedCrvlCount)} CRLVs anexados</span>
            </div>
            <div className="vehicle-base-import">
              <div><b>Base de veículos</b><small>Importe a planilha NextFleet para cadastrar as placas e seus dados documentais.</small></div>
              <input ref={vehicleBaseInput} type="file" accept=".xlsx,.xls,.csv,.txt" hidden disabled={!canEdit || vehicleImporting} onChange={e => { const file = e.target.files?.[0]; if (file) importVehicleBase(file); }} />
              <button className="outline-btn" onClick={() => vehicleBaseInput.current?.click()} disabled={!canEdit || vehicleImporting}><FileSpreadsheet size={15}/>{vehicleImporting ? "Importando base…" : "Importar base NextFleet"}</button>
            </div>
            {vehicleImportMessage && <p className="feedback">{vehicleImportMessage}</p>}
            <div className="document-upload-grid">
              <Field label="Placa do veículo" value={docPlate} onChange={setDocPlate} placeholder="ABC1D23" />
              <label className="field document-file-field">
                <span>Arquivo CRLV · PDF ou imagem · até 15 MB</span>
                <input ref={crlvFileInput} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={!canEdit || savingCrvl} onChange={e => { setDocFile(e.target.files?.[0] || null); setCrvlMessage(""); }} />
              </label>
              <button className="solid-btn document-save-btn" onClick={saveCrvl} disabled={!canEdit || savingCrvl}>
                <Upload size={15}/>{savingCrvl ? "Enviando…" : "Anexar / atualizar CRLV"}
              </button>
            </div>
            {docFile && <p className="selected-file"><FileText size={14}/>{docFile.name} · {(docFile.size / (1024 * 1024)).toFixed(2)} MB</p>}
            {crvlMessage && <p className="feedback">{crvlMessage}</p>}
            {!canEdit && <p className="permission-note">Entre com uma conta autorizada para anexar ou substituir CRLVs.</p>}
            <div className="document-list-head">
              <b>Documentos por placa</b>
              <label className="document-search"><Search size={15}/><input value={docSearch} onChange={e => setDocSearch(e.target.value)} placeholder="Buscar placa…" /></label>
            </div>
            {filteredVehicleDocs.length ? <div className="table-scroll document-table">
              <table><thead><tr><th>Placa</th><th>Documento</th><th>Última atualização</th><th>Arquivo atual</th><th>Versões</th><th>Ações</th></tr></thead>
                <tbody>{filteredVehicleDocs.map(item => <tr key={item.id}>
                  <td><b>{item.placa}</b></td>
                  <td><span className={item.crlv?.storagePath ? "document-status" : "document-status document-status-pending"}>{item.crlv?.storagePath ? "CRLV anexado" : "CRLV pendente"}</span></td>
                  <td>{item.crlv?.updatedAt ? new Date(item.crlv.updatedAt).toLocaleDateString("pt-BR") : "—"}</td>
                  <td>{item.crlv?.fileName || "CRLV"}</td>
                  <td>{fmt(item.crlvHistory?.length || (item.crlv?.storagePath ? 1 : 0))}</td>
                  <td><div className="document-row-actions">
                    {canEdit && item.crlv?.storagePath && <><button onClick={() => openCrvl(item, false)}><Eye size={13}/> Visualizar</button><button onClick={() => openCrvl(item, true)}><Download size={13}/> Baixar</button></>}
                    {canEdit && (item.crlvHistory?.length || 0) > 0 && <button onClick={() => setSelectedVehicleHistory(item)}><ClipboardList size={13}/> Histórico</button>}
                    {canEdit && <button onClick={() => { setDocPlate(item.placa); setCrvlMessage("Selecione o novo arquivo e clique em Anexar / atualizar CRLV."); crlvFileInput.current?.click(); }}><Upload size={13}/> Substituir</button>}
                  </div></td>
                </tr>)}</tbody>
              </table>
            </div> : <div className="document-empty"><FileText size={22}/><b>{docSearch ? "Nenhuma placa encontrada" : "Nenhum CRLV anexado ainda"}</b><span>{docSearch ? "Confira a placa digitada." : "Informe a placa e selecione o primeiro arquivo para iniciar o controle."}</span></div>}
            <small className="document-footnote">A base cadastra todos os veículos encontrados na planilha; a ausência de arquivo mantém o CRLV como pendente. O arquivo é vinculado à placa. Ao anexar uma nova versão para a mesma placa, o arquivo anterior permanece disponível no histórico.</small>
          </section>

          <section className="panel objective-overview"><div className="section-title"><div><h2>Objetivos do ciclo</h2><p>Pesos e descrições cadastrados para acompanhamento.</p></div><button className="text-btn" onClick={() => setPage("objetivo")}>Ver objetivos <ChevronRight size={15}/></button></div><div className="objective-list">{objectives.map(item => <div key={item.id} className="objective-line"><div className="objective-number">{item.numero}</div><div><b>{item.titulo}</b><small>{item.descricao}</small></div><strong>{fmt(item.peso)} pts</strong></div>)}</div></section>
        </>}

        {page === "condutores" && <DriversPanel canEdit={canEdit}/>}
        {isFleetPage && <FleetHub page={page} canEdit={canEdit} user={user} onLogin={() => setLoginOpen(true)}/>}

        {page === "objetivo" && <section className="panel objective-panel"><div className="section-title"><div><h2>Objetivos cadastrados</h2><p>Os campos refletem o que a gestão definiu. Só altere com a definição oficial em mãos.</p></div>{canEdit && <button className="solid-btn" onClick={() => openObjective()}><Plus size={16}/> Novo objetivo</button>}</div><div className="objective-cards">{objectives.map(item => <article className="objective-card" key={item.id}><div className="objective-card-top"><span>OBJETIVO {item.numero}</span><b>{fmt(item.peso)} pontos</b></div><h3>{item.titulo}</h3><p>{item.descricao}</p><dl><div><dt>Indicador / evidência</dt><dd>{item.indicador || item.evidencia || "Não detalhado no cadastro original."}</dd></div><div><dt>Meta definida</dt><dd>{item.meta || "Não detalhada no cadastro original."}</dd></div><div><dt>Critério de avaliação</dt><dd>{item.criterio || "Aguardando definição oficial da gestão."}</dd></div></dl>{canEdit && <div className="card-actions"><button onClick={() => openObjective(item)}>Editar</button><button className="delete-btn" onClick={() => deleteObjective(item.id)}><Trash2 size={14}/> Excluir</button></div>}</article>)}</div>{canEdit && <button className="solid-btn save-objectives" onClick={saveObjectives}><Save size={15}/> Salvar alterações</button>}</section>}

        {page === "equipe" && <section className="panel team-panel"><div className="section-title"><div><h2>Equipe Daniel</h2><p>Gerencie integrantes, funções, fotos e frases. Salve para publicar as alterações.</p></div>{canEdit ? <div className="inline-actions"><button className="outline-btn" onClick={addMember}><Plus size={15}/> Adicionar integrante</button><button className="solid-btn" onClick={saveTeam} disabled={savingTeam}><Save size={15}/>{savingTeam ? "Salvando…" : "Salvar equipe"}</button></div> : <button className="outline-btn" onClick={() => setLoginOpen(true)}>Entrar para editar</button>}</div><div className="team-grid">{team.map(person => <article className="member-card" key={person.id}><label className="photo-frame">{photos[person.id] ? <img src={photos[person.id]} alt={person.name}/> : <div><CloudUpload/><b>Foto 3 × 4</b></div>}<input type="file" accept="image/png,image/jpeg,image/webp" disabled={!canEdit} onChange={e => { const file = e.target.files?.[0]; if (file) { if (file.size > 5 * 1024 * 1024) { setTeamMessage("A foto deve ter no máximo 5 MB."); return; } setPhotoFiles(old => ({ ...old, [person.id]: file })); setPhotos(old => ({ ...old, [person.id]: URL.createObjectURL(file) })); } }}/></label>{canEdit ? <><Field label="Nome" value={person.name} onChange={v => updateMember(person.id, "name", v)}/><Field label="Função" value={person.role} onChange={v => updateMember(person.id, "role", v)}/><label className="field"><span>Frase individual</span><textarea value={phrases[person.id] || ""} maxLength={120} onChange={e => setPhrases(old => ({ ...old, [person.id]: e.target.value }))}/></label><button className="delete-btn remove-member" onClick={() => removeMember(person.id)}><Trash2 size={14}/> Excluir integrante</button></> : <><h3>{person.name}</h3><span className="member-role">{person.role}</span><p className="member-phrase">{phrases[person.id] || ""}</p></>}</article>)}</div>{teamMessage && <p className="feedback">{teamMessage}</p>}<p className="permission-note">{canEdit ? "Conectado como " + user.email : "Visualização pública. Apenas Daniel, Valter e Rafael podem editar."}</p></section>}
        <footer className="page-footer">FAROL DAS METAS · EQUIPE DANIEL <span>2026 · EIXO SP</span></footer>
      </div>
    </main>

    {selectedVehicleHistory && <div className="modal-backdrop" onClick={() => setSelectedVehicleHistory(null)}><section className="detail-modal vehicle-history-modal" onClick={e => e.stopPropagation()}><button className="modal-close" onClick={() => setSelectedVehicleHistory(null)}><X/></button><div className="eyebrow">HISTÓRICO DOCUMENTAL</div><h2>CRLV · {selectedVehicleHistory.placa}</h2><p>Versões anteriores são mantidas no Storage; anexar um novo arquivo não apaga o histórico.</p><div className="vehicle-history-list">{[...(selectedVehicleHistory.crlvHistory || [])].reverse().map((version, index) => <div key={version.storagePath || index}><span><b>{version.fileName || "CRLV"}</b><small>{version.updatedAt ? new Date(version.updatedAt).toLocaleString("pt-BR") : "Data não informada"} · {(Number(version.size || 0) / (1024 * 1024)).toFixed(2)} MB</small></span><div className="document-row-actions"><button onClick={() => openCrvl({ ...selectedVehicleHistory, crlv: version })}><Eye size={13}/> Visualizar</button><button onClick={() => openCrvl({ ...selectedVehicleHistory, crlv: version }, true)}><Download size={13}/> Baixar</button></div></div>)}</div><button className="outline-btn modal-done" onClick={() => setSelectedVehicleHistory(null)}>Fechar</button></section></div>}

    {selectedTraffic && <div className="modal-backdrop" onClick={() => setSelectedTraffic(null)}><section className="detail-modal" onClick={e => e.stopPropagation()}><button className="modal-close" onClick={() => setSelectedTraffic(null)}><X/></button><div className="eyebrow">DETALHAMENTO DO FAROL</div><h2>{selectedTraffic === "green" ? "Multas contabilizadas como controladas" : selectedTraffic === "yellow" ? "Amarelo — critério pendente" : "Vermelho — critério pendente"}</h2>{selectedTraffic === "green" ? <><p>{fmt(selectedRecords.length)} registros importados do NextFleet. Todos contam para esta meta conforme a regra definida.</p><div className="table-scroll detail-table"><table><thead><tr>{Object.keys(selectedRecords[0] || {}).filter(k => !k.startsWith("_") && k !== "id").slice(0, 6).map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>{selectedRecords.slice(0, 250).map(row => <tr key={row.id}>{Object.keys(row).filter(k => !k.startsWith("_") && k !== "id").slice(0, 6).map(h => <td key={h}>{String(row[h] ?? "")}</td>)}</tr>)}</tbody></table></div>{selectedRecords.length > 250 && <small>Exibindo os primeiros 250 registros. Exporte a base para consultar todos.</small>}</> : <div className="pending-criteria"><CircleHelp/><b>Esta faixa ainda não possui regra definida.</b><p>Os registros não serão classificados como amarelos ou vermelhos até que a gestão estabeleça os critérios.</p></div>}<button className="outline-btn modal-done" onClick={() => setSelectedTraffic(null)}>Fechar</button></section></div>}

    {objectiveForm && <div className="modal-backdrop" onClick={() => setObjectiveForm(null)}><form className="detail-modal edit-modal" onSubmit={commitObjective} onClick={e => e.stopPropagation()}><button type="button" className="modal-close" onClick={() => setObjectiveForm(null)}><X/></button><h2>{objectives.some(x => x.id === objectiveForm.id) ? "Editar objetivo" : "Novo objetivo"}</h2><p>Preencha somente com as informações oficiais fornecidas pela gestão.</p><Field label="Título" value={objectiveForm.titulo} onChange={v => setObjectiveForm(o => ({ ...o, titulo: v }))}/><Field label="Descrição oficial" value={objectiveForm.descricao} onChange={v => setObjectiveForm(o => ({ ...o, descricao: v }))}/><Field label="Indicador / evidência" value={objectiveForm.indicador || objectiveForm.evidencia} onChange={v => setObjectiveForm(o => ({ ...o, indicador: v }))}/><Field label="Meta definida" value={objectiveForm.meta} onChange={v => setObjectiveForm(o => ({ ...o, meta: v }))}/><Field label="Peso em pontos" type="number" value={objectiveForm.peso} onChange={v => setObjectiveForm(o => ({ ...o, peso: Number(v) }))}/><label className="field"><span>Critério oficial de avaliação</span><textarea value={objectiveForm.criterio || ""} onChange={e => setObjectiveForm(o => ({ ...o, criterio: e.target.value }))}/></label><button className="solid-btn" type="submit"><Save size={15}/> Salvar objetivo</button></form></div>}

    {loginOpen && <div className="modal-backdrop" onClick={() => setLoginOpen(false)}><form className="detail-modal login-modal" onSubmit={login} onClick={e => e.stopPropagation()}><button type="button" className="modal-close" onClick={() => setLoginOpen(false)}><X/></button><ShieldCheck size={28}/><h2>Acesso da equipe</h2><p>Entre com uma das contas autorizadas para editar o painel.</p><Field label="E-mail" type="email" value={email} onChange={setEmail}/><Field label="Senha" type="password" value={password} onChange={setPassword}/>{loginError && <p className="error-text">{loginError}</p>}<button className="solid-btn" type="submit" disabled={!authReady || !isFirebaseConfigured}>Entrar</button><small>O acesso é individual e controlado pelo Firebase Authentication.</small></form></div>}
  </div>;
}
