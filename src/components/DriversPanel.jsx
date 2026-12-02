import { useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { collection, doc, getDocs, writeBatch } from "firebase/firestore";
import { AlertTriangle, CheckCircle2, CircleHelp, FileSpreadsheet, RefreshCw, Search, ShieldAlert, Upload, Users } from "lucide-react";
import { db } from "../services/firebase";

const clean = value => String(value ?? "").trim();
const norm = value => clean(value).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const fmt = value => Number(value || 0).toLocaleString("pt-BR");
const headerIndex = (headers, names) => headers.findIndex(h => names.includes(norm(h)));
const getCell = (row, headers, names) => {
  const index = headerIndex(headers, names);
  return index < 0 ? "" : clean(row[index]);
};
const normalizeMatricula = value => {
  const raw = clean(value).replace(/^'+/, "").replace(/\s/g, "");
  if (/^\d+$/.test(raw)) return String(Number(raw));
  return raw.toUpperCase();
};
const parseDate = value => {
  if (!value) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  const text = clean(value);
  const br = text.match(/^(\d{1,2})[/. -](\d{1,2})[/. -](\d{4})$/);
  if (br) return new Date(Number(br[3]), Number(br[2]) - 1, Number(br[1]));
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
};
const pointsValue = value => {
  const parsed = Number(String(value ?? "0").replace(",", ".").replace(/[^0-9.-]/g, ""));
  return Number.isFinite(parsed) ? parsed : 0;
};
const hash = value => {
  let h = 2166136261;
  for (const char of String(value)) { h ^= char.charCodeAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
};
function classify(row, headers, duplicate) {
  const imported = getCell(row, headers, ["prioridade operacional", "prioridade"]);
  const valid = ["bloqueio", "critica", "atencao", "ok"].find(value => norm(imported) === value);
  if (valid) return valid.toUpperCase() === "CRITICA" ? "CRÍTICA" : valid.toUpperCase() === "ATENCAO" ? "ATENÇÃO" : valid.toUpperCase();

  const rhAudit = getCell(row, headers, ["auditoria rh"]);
  const rhStatus = getCell(row, headers, ["situacao no rh", "situação no rh"]);
  const cnhAlert = norm(getCell(row, headers, ["alerta cnh"]));
  const cnhDate = parseDate(getCell(row, headers, ["validade cnh"]));
  const points = pointsValue(getCell(row, headers, ["pontos cnh ativos", "pontos ativos", "pontuacao cnh"]));
  const cobli = norm(getCell(row, headers, ["auditoria cobli"]));
  const ticket = norm(getCell(row, headers, ["auditoria ticket log"]));
  const term = norm(getCell(row, headers, ["auditoria termo", "termo responsabilidade"]));
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = cnhDate ? Math.ceil((cnhDate - today) / 86400000) : null;
  const expired = cnhAlert.includes("vencida") || (days !== null && days < 0);
  const missingValidity = cnhAlert.includes("sem validade") || (!cnhDate && !cnhAlert);
  const dueSoon = cnhAlert.includes("30 dias") || cnhAlert.includes("31 60") || (days !== null && days >= 0 && days <= 60);
  const rhProblem = (rhAudit && norm(rhAudit) !== "ok") || (rhStatus && !["ativo", "ok"].includes(norm(rhStatus)));
  if (rhProblem || expired || points >= 20) return "BLOQUEIO";
  if (duplicate || (cobli && !["ok", "n a", "na"].includes(cobli)) || (ticket && ticket !== "ok") || (term && !["ok", "sim"].includes(term)) || missingValidity) return "CRÍTICA";
  if (dueSoon) return "ATENÇÃO";
  return "SEM CLASSIFICAÇÃO";
}
const priorities = [
  { id: "BLOQUEIO", label: "Bloqueio", tone: "block", hint: "RH irregular, CNH vencida ou pontuação ≥20", icon: ShieldAlert },
  { id: "CRÍTICA", label: "Crítica", tone: "critical", hint: "Duplicidade ou cadastro/documento pendente", icon: AlertTriangle },
  { id: "ATENÇÃO", label: "Atenção", tone: "attention", hint: "CNH vence em até 60 dias", icon: CircleHelp },
  { id: "OK", label: "OK", tone: "ok", hint: "Sem pendências identificadas pelas regras da planilha", icon: CheckCircle2 },
  { id: "SEM CLASSIFICAÇÃO", label: "Sem classificação", tone: "neutral", hint: "Dados insuficientes para aplicar as regras", icon: CircleHelp }
];

export default function DriversPanel({ canEdit }) {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [workbook, setWorkbook] = useState(null);
  const [sheetName, setSheetName] = useState("");
  const [preview, setPreview] = useState(null);
  const [importing, setImporting] = useState(false);
  const [filter, setFilter] = useState("TODOS");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(null);

  async function loadRecords() {
    if (!db) { setMessage("Firebase não configurado."); setLoading(false); return; }
    if (!canEdit) { setRecords([]); setMessage("Entre com uma conta autorizada para consultar a base de condutores."); setLoading(false); return; }
    setLoading(true);
    try {
      const snapshot = await getDocs(collection(db, "condutores_farol"));
      setRecords(snapshot.docs.map(item => ({ id: item.id, ...item.data() })));
      setMessage("");
    } catch (error) {
      console.error(error);
      setMessage("Não foi possível carregar a base de condutores. Confira as regras do Firestore.");
    } finally { setLoading(false); }
  }
  useEffect(() => { loadRecords(); }, [canEdit]);

  async function readWorkbook(file) {
    if (!file) return;
    setPreview(null);
    setMessage("");
    try {
      const book = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
      setWorkbook(book);
      const preferred = book.SheetNames.find(name => norm(name) === "gestao cadastros") || book.SheetNames.find(name => norm(name).includes("condutor")) || book.SheetNames[0];
      setSheetName(preferred);
      setMessage("Planilha carregada. Confira a aba selecionada e gere a prévia antes de gravar.");
    } catch (error) {
      console.error(error);
      setMessage("Não foi possível ler o arquivo. Envie uma planilha .xlsx ou .xls válida.");
    }
  }

  function preparePreview() {
    if (!workbook || !sheetName) return;
    const sheet = workbook.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: false });
    const headerRowIndex = matrix.findIndex(row => {
      const values = row.map(norm);
      return values.includes("matricula condutor") && values.includes("nome condutor");
    });
    if (headerRowIndex < 0) {
      setPreview(null);
      setMessage("Não encontrei o cabeçalho 'Matrícula Condutor' e 'Nome Condutor' nesta aba. Selecione a aba Gestão Cadastros.");
      return;
    }
    const seenHeaders = new Map();
    const headers = matrix[headerRowIndex].map((value, index) => {
      const base = clean(value) || `Coluna ${index + 1}`;
      const key = norm(base);
      const count = (seenHeaders.get(key) || 0) + 1;
      seenHeaders.set(key, count);
      return count === 1 ? base : `${base} [coluna ${index + 1}]`;
    });
    const rows = matrix.slice(headerRowIndex + 1)
      .filter(row => getCell(row, headers, ["matricula condutor"]) || getCell(row, headers, ["nome condutor"]))
      .map((row, sourceIndex) => {
        const matricula = getCell(row, headers, ["matricula condutor"]);
        const nome = getCell(row, headers, ["nome condutor"]);
        const matriculaNormalizada = normalizeMatricula(matricula);
        return { matricula, matriculaNormalizada, nome, sourceIndex, raw: Object.fromEntries(headers.map((header, index) => [header, clean(row[index])])), sourceRow: row };
      });
    if (!rows.length) { setPreview(null); setMessage("A aba foi localizada, mas não encontrei registros de condutores abaixo do cabeçalho."); return; }
    const frequencies = rows.reduce((acc, item) => { const key = item.matriculaNormalizada; if (key) acc[key] = (acc[key] || 0) + 1; return acc; }, {});
    const prepared = rows.map(item => {
      const duplicate = Boolean(item.matriculaNormalizada && frequencies[item.matriculaNormalizada] > 1);
      return {
        ...item,
        prioridade: classify(item.sourceRow, headers, duplicate),
        duplicada: duplicate,
        cnh: getCell(item.sourceRow, headers, ["validade cnh"]),
        alertaCnh: getCell(item.sourceRow, headers, ["alerta cnh"]),
        rh: getCell(item.sourceRow, headers, ["auditoria rh", "situacao no rh"]),
        pendencias: getCell(item.sourceRow, headers, ["pendencias consolidadas"])
      };
    });
    setPreview({ rows: prepared, sheetName, headers: headers.filter((h, i) => clean(matrix[headerRowIndex][i])) });
    setMessage(`Prévia pronta: ${fmt(prepared.length)} condutores. Nenhum registro foi gravado.`);
  }

  async function importDrivers() {
    if (!canEdit || !preview || !db) return;
    setImporting(true);
    setMessage("");
    try {
      const importedAt = new Date().toISOString();
      for (let start = 0; start < preview.rows.length; start += 400) {
        const batch = writeBatch(db);
        preview.rows.slice(start, start + 400).forEach(item => {
          const id = hash(`${item.matriculaNormalizada}|${norm(item.nome)}|${item.sourceIndex}`);
          batch.set(doc(db, "condutores_farol", id), {
            matricula: item.matricula,
            matriculaNormalizada: item.matriculaNormalizada,
            nome: item.nome,
            prioridade: item.prioridade,
            duplicada: item.duplicada,
            alertaCnh: item.alertaCnh,
            validadeCnh: item.cnh,
            auditoriaRh: item.rh,
            pendencias: item.pendencias,
            dadosOriginais: item.raw,
            origemAba: preview.sheetName,
            linhaOrigem: item.sourceIndex + 1,
            atualizadoEm: importedAt
          }, { merge: true });
        });
        await batch.commit();
      }
      await loadRecords();
      setPreview(null);
      setWorkbook(null);
      setSheetName("");
      setMessage(`Importação concluída: ${fmt(preview.rows.length)} registros processados. Nenhum registro existente foi excluído.`);
    } catch (error) {
      console.error(error);
      setMessage(`Falha na importação (${error.code || "erro"}). Confira a conexão antes de repetir; lotes anteriores podem já ter sido gravados.`);
    } finally { setImporting(false); }
  }

  const counts = useMemo(() => priorities.reduce((acc, item) => {
    acc[item.id] = records.filter(record => record.prioridade === item.id).length;
    return acc;
  }, {}), [records]);
  const filtered = useMemo(() => {
    const term = norm(search);
    return records.filter(record => (filter === "TODOS" || record.prioridade === filter) && (!term || norm(record.nome).includes(term) || norm(record.matricula).includes(term)));
  }, [records, filter, search]);

  return <section className="drivers-page">
    <div className="drivers-toolbar">
      <div><div className="drivers-kicker"><Users size={15}/> AUDITORIA OPERACIONAL · GESTÃO CADASTROS</div><h2>Farol de condutores</h2><p>Prioridades operacionais importadas da planilha, com consulta individual e trilha dos dados de origem.</p></div>
      <button className="drivers-refresh" onClick={loadRecords} disabled={loading}><RefreshCw size={15}/> Atualizar base</button>
    </div>

    <div className="drivers-summary">
      <button className={filter === "TODOS" ? "driver-count active" : "driver-count"} onClick={() => setFilter("TODOS")}><span>Condutores cadastrados</span><strong>{fmt(records.length)}</strong><small>Base atualmente no sistema</small></button>
      {priorities.map(item => {
        const Icon = item.icon;
        return <button key={item.id} className={`driver-count ${item.tone} ${filter === item.id ? "active" : ""}`} onClick={() => setFilter(filter === item.id ? "TODOS" : item.id)}>
          <span><Icon size={14}/>{item.label}</span><strong>{fmt(counts[item.id] || 0)}</strong><small>{item.hint}</small>
        </button>;
      })}
    </div>

    <div className="drivers-import panel">
      <div className="section-title"><div><h3>Atualizar auditoria pela planilha</h3><p>Selecione a planilha que contém a aba Gestão Cadastros. A importação preserva os campos originais.</p></div><span className="definition-tag">IMPORTAÇÃO COM PRÉVIA</span></div>
      <div className="drivers-import-controls">
        <label className="drivers-file"><FileSpreadsheet size={17}/><span>Selecionar planilha (.xlsx / .xls)</span><input type="file" accept=".xlsx,.xls" disabled={!canEdit || importing} onChange={event => readWorkbook(event.target.files?.[0])}/></label>
        {workbook && <label className="drivers-sheet"><span>Aba</span><select value={sheetName} onChange={event => { setSheetName(event.target.value); setPreview(null); }}><option value="">Selecione</option>{workbook.SheetNames.map(name => <option key={name} value={name}>{name}</option>)}</select></label>}
        <button className="solid-btn" onClick={preparePreview} disabled={!canEdit || !workbook || !sheetName || importing}>Gerar prévia</button>
        <button className="solid-btn" onClick={importDrivers} disabled={!canEdit || !preview || importing}><Upload size={15}/>{importing ? "Importando…" : "Confirmar importação"}</button>
      </div>
      {preview && <div className="drivers-preview"><b>Prévia: {fmt(preview.rows.length)} registros · {preview.sheetName}</b><div className="drivers-preview-stats">{priorities.map(item => <span key={item.id}>{item.label}: <strong>{fmt(preview.rows.filter(row => row.prioridade === item.id).length)}</strong></span>)}</div><div className="table-scroll drivers-preview-table"><table><thead><tr><th>Matrícula</th><th>Condutor</th><th>Prioridade</th><th>Validade CNH</th></tr></thead><tbody>{preview.rows.slice(0, 8).map((row, index) => <tr key={`${row.matriculaNormalizada}-${index}`}><td>{row.matricula || "—"}</td><td>{row.nome || "—"}</td><td>{row.prioridade}</td><td>{row.cnh || row.alertaCnh || "—"}</td></tr>)}</tbody></table></div><small>Mostrando até 8 linhas. Os dados só serão gravados após clicar em “Confirmar importação”. A chave usa matrícula, nome e posição na planilha; nenhum registro existente é excluído.</small></div>}
      {!canEdit && <p className="permission-note">Entre com uma conta autorizada para importar ou alterar a base.</p>}
    </div>

    {message && <div className="feedback drivers-message">{message}</div>}

    <div className="panel drivers-table-panel">
      <div className="section-title"><div><h3>{filter === "TODOS" ? "Todos os condutores" : `Condutores · ${filter}`}</h3><p>{fmt(filtered.length)} registros encontrados. Clique em uma linha para consultar os campos originais.</p></div><label className="drivers-search"><Search size={15}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Buscar nome ou matrícula"/></label></div>
      {loading ? <div className="document-empty">Carregando condutores…</div> : filtered.length ? <div className="table-scroll"><table className="drivers-table"><thead><tr><th>Matrícula</th><th>Condutor</th><th>Prioridade</th><th>Validade CNH</th><th>Auditoria RH</th><th>Duplicidade</th></tr></thead><tbody>{filtered.slice(0, 500).map(item => <tr key={item.id} onClick={() => setSelected(item)}><td>{item.matricula || "—"}</td><td><b>{item.nome || "Sem nome"}</b></td><td><span className={`priority-pill ${norm(item.prioridade).replace(/\s/g, "-")}`}>{item.prioridade}</span></td><td>{item.validadeCnh || item.alertaCnh || "—"}</td><td>{item.auditoriaRh || "—"}</td><td>{item.duplicada ? "Sim" : "Não"}</td></tr>)}</tbody></table>{filtered.length > 500 && <small className="drivers-limit">Exibindo 500 registros. Refine a busca para localizar outros.</small>}</div> : <div className="document-empty"><Users size={22}/><b>Nenhum condutor para exibir</b><span>Importe a aba Gestão Cadastros da planilha para iniciar a auditoria.</span></div>}
    </div>

    {selected && <div className="modal-backdrop" onClick={() => setSelected(null)}><section className="detail-modal driver-detail" onClick={event => event.stopPropagation()}><button className="modal-close" onClick={() => setSelected(null)}>×</button><div className="eyebrow">FICHA DO CONDUTOR</div><h2>{selected.nome}</h2><p>Matrícula {selected.matricula || "não informada"} · {selected.prioridade}</p><div className="driver-source-fields">{Object.entries(selected.dadosOriginais || {}).filter(([, value]) => clean(value)).map(([key, value]) => <div key={key}><span>{key}</span><b>{value}</b></div>)}</div><button className="outline-btn modal-done" onClick={() => setSelected(null)}>Fechar</button></section></div>}
  </section>;
}
