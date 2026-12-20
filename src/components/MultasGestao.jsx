import { useEffect, useMemo, useState } from "react";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  setDoc,
  where,
} from "firebase/firestore";
import { getDownloadURL, ref, uploadBytes, uploadBytesResumable } from "firebase/storage";
import {
  AlertTriangle,
  BellRing,
  CarFront,
  CheckCircle2,
  ClipboardList,
  FileCheck2,
  FileUp,
  Landmark,
  PenLine,
  ReceiptText,
  Search,
  ShieldCheck,
  UserSearch,
  Wallet,
} from "lucide-react";
import { auth, db, storage } from "../services/firebase";
import { classifyFine, valorDaInfracao, fineCatalog } from "../data/fineCatalog";
import { aitKey, aitDocId } from "../utils/aitKey.js";
import { termoDescontoHtml, termoRecusaNicHtml, abrirTermo } from "../utils/termoMulta.js";
import { registrarAuditoria } from "../utils/auditoria.js";
import FineDashboard from "./FineDashboard.jsx";
import FineBulkImport from "./FineBulkImport.jsx";

// Gestão completa de multas (web): recebimento pelo ADM, identificação
// automática do infrator a partir de reservas/checklists/abastecimentos/
// viagens (com correção manual), coleta de assinaturas com travas de
// documentos, apresentação ao órgão, envio ao RH, boleto, pagamento pelo
// financeiro e conferência do desconto em folha até a conclusão.
//
// Registros em fleet_operacoes (tipo 'modulo_multas'), compatível com as
// multas antigas/importadas: etapa derivada do status quando necessário.
// dados.condutorId + dados.matricula são a chave para o infrator ver a
// multa no app pela matrícula.

const ETAPAS = [
  "Recebida",
  "Infrator identificado",
  "Coletando assinaturas",
  "Assinaturas coletadas",
  "Enviada ao RH",
  "Aguardando boleto",
  "Boleto recebido",
  "Paga pelo financeiro",
  "Desconto conferido",
  "Concluída",
];

// [tipo, rótulo, obrigatório?, opcional?] — os opcionais aparecem para
// anexar quando existirem, sem travar nenhuma etapa.
const DOCUMENTOS = [
  ["notificacao", "Notificação da multa recebida", () => true],
  ["foto_infracao", "Foto da infração", () => false, true],
  ["resumo_infracao", "Resumo da infração", () => false, true],
  ["cnh_condutor", "CNH do condutor", () => false, true],
  ["assinatura_locadora", "Assinatura de responsabilidade da locadora", (d) => d.veiculoLocadora === "Sim"],
  ["autorizacao_desconto", "Autorização de desconto em folha assinada (termo de desconto)", (d) => d.escolhaCondutor !== "recusa_nic"],
  ["termo_recusa_nic", "Termo de recusa de indicação (NIC) assinado — substitui a autorização de desconto separada", (d) => d.escolhaCondutor === "recusa_nic"],
  ["assinatura_multa", "Assinatura da multa (fora do portal)", (d) => d.canal !== "Portal"],
  ["termo_gerado_desconto", "Termo de desconto gerado pelo sistema (cópia no Storage)", () => false],
  ["termo_gerado_recusa", "Termo de recusa (NIC) gerado pelo sistema (cópia no Storage)", () => false],
  ["boleto", "Boleto da multa", () => true],
  ["documento_pagamento", "Documento para pagamento", () => false, true],
  ["comprovante_pagamento", "Comprovante de pagamento (financeiro)", () => true],
  ["recurso_defesa", "Recurso / defesa", () => false, true],
];

// Órgãos autuadores para autocomplete (código | nome). Código só onde
// conhecido; os demais entram pelo nome e o ADM completa se precisar.
const ORGAOS_AUTUADORES = [
  "126200 | DER-SP",
  "DER-RJ", "DER-MG", "DER-PR", "DER-SC", "DER-RS", "DER-BA", "DER-GO", "DER-ES",
  "DETRAN-SP", "DETRAN-RJ", "DETRAN-MG", "DETRAN-PR", "DETRAN-SC", "DETRAN-RS",
  "DETRAN-BA", "DETRAN-GO", "DETRAN-ES", "DETRAN-DF",
  "PRF - Polícia Rodoviária Federal",
  "ANTT - Agência Nacional de Transportes Terrestres",
  "DNIT - Departamento Nacional de Infraestrutura de Transportes",
  "Prefeitura Municipal",
  "CET - Companhia de Engenharia de Tráfego",
];

// Status administrativo (parecer) — acompanha o processo sem substituir
// as 10 etapas do fluxo.
const STATUS_ADMINISTRATIVOS = [
  "ABERTO | ADMINISTRATIVO FROTA",
  "IDENTIFICAÇÃO DO CONDUTOR",
  "REGISTRO DA AUTUAÇÃO JUNTO AO ÓRGÃO",
  "AGUARDANDO ASSINATURA DO CONDUTOR",
  "ENVIADO AO RH",
  "AGUARDANDO BOLETO",
  "PAGAMENTO AO ÓRGÃO",
  "DESCONTO EM FOLHA",
  "RECURSO EM ANÁLISE",
  "CONCLUÍDO",
  "CANCELADO",
];

const TIPOS_ENVIO_CONDUTOR = [
  "NÃO INFORMADO", "PRESENCIAL", "VIA CORREIOS", "E-MAIL MANUAL", "VIA API SISTEMA ÓRGÃO",
];

const MAX_BYTES = 15 * 1024 * 1024;
const MIME_OK = ["application/pdf", "image/jpeg", "image/png"];

const norm = (v) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
const placaNorm = (v) => String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const numero = (v) => {
  const s = String(v ?? "").replace(/[^0-9,.-]/g, "");
  const n = Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
  return Number.isFinite(n) ? n : 0;
};
const moeda = (v) =>
  numero(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const arredonda = (v) => Math.round(numero(v) * 100) / 100;

// Valores calculados do recebimento: com desconto = 80% do valor (editável),
// total = com desconto + taxa administrativa + juros, total do funcionário
// acompanha o total (editável) e parcela = total do funcionário / parcelas.
function calcularValores(dados) {
  const valor = numero(dados.valor);
  const valorComDesconto =
    dados.valorComDesconto !== "" && dados.valorComDesconto != null
      ? arredonda(dados.valorComDesconto)
      : arredonda(valor * 0.8);
  const taxaAdministrativa = arredonda(dados.taxaAdministrativa);
  const juros = arredonda(dados.juros);
  const valorTotal = arredonda(valorComDesconto + taxaAdministrativa + juros);
  const valorTotalFuncionario =
    dados.valorTotalFuncionario !== "" && dados.valorTotalFuncionario != null
      ? arredonda(dados.valorTotalFuncionario)
      : valorTotal;
  const parcelas = Math.min(12, Math.max(1, Math.round(numero(dados.parcelas)) || 1));
  const valorParcela = arredonda(valorTotalFuncionario / parcelas);
  return { valorComDesconto, taxaAdministrativa, juros, valorTotal, valorTotalFuncionario, parcelas, valorParcela };
}

// Protocolo de abertura: AAAAMMDD + sequencial derivado do timestamp.
function gerarProtocolo(agora = new Date()) {
  const data = `${agora.getFullYear()}${String(agora.getMonth() + 1).padStart(2, "0")}${String(agora.getDate()).padStart(2, "0")}`;
  return `${data}${String(agora.getTime()).slice(-6)}`;
}

// Origem da identificação em texto curto a partir das evidências já
// registradas (reserva/checklist/abastecimento/viagem ou manual).
function origemIdentificacaoTexto(dados) {
  if (!dados?.condutor) return "Condutor ainda não identificado";
  const evidencias = String(dados.evidenciasIdentificacao || "");
  const fonte = ["Reserva de veículo", "Checklist", "Abastecimento", "Registro de viagem"]
    .find((f) => evidencias.includes(f));
  if (dados.origemIdentificacao === "Automática" && fonte)
    return `Identificado pelo sistema a partir de: ${fonte.toLowerCase()}`;
  if (dados.origemIdentificacao === "Manual") return "Identificação manual pelo ADM";
  return dados.origemIdentificacao || "Origem não registrada";
}

function toDate(value) {
  if (!value) return null;
  if (value?.toDate) return value.toDate();
  const s = String(value);
  const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:[ T](\d{2}):(\d{2}))?/);
  if (br) return new Date(+br[3], +br[2] - 1, +br[1], +(br[4] || 0), +(br[5] || 0));
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}
function fmtData(value) {
  const d = toDate(value);
  return d ? d.toLocaleDateString("pt-BR") : "—";
}
function fmtDataHora(value) {
  const d = toDate(value);
  return d
    ? d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : "—";
}
function dataHoraInfracao(dados) {
  const base = toDate(dados?.dataInfracao);
  if (!base) return null;
  const hora = String(dados?.horaInfracao || "").match(/^(\d{2}):(\d{2})/);
  if (hora && base.getHours() === 0 && base.getMinutes() === 0) {
    base.setHours(+hora[1], +hora[2], 0, 0);
  }
  return base;
}

// Etapa atual, compatível com status antigos/importados.
function etapaDe(row) {
  const status = String(row?.status || "");
  if (ETAPAS.includes(status) || status === "Cancelada") return status;
  if (status === "Concluído") return "Concluída";
  if (status === "Cancelado") return "Cancelada";
  return "Recebida";
}

// Alerta do prazo de apresentação do condutor ao órgão.
function alertaPrazo(row) {
  const dados = row.dados || {};
  if (dados.escolhaCondutor === "recusa_nic") return null; // recusa: não apresenta ao órgão
  if (String(dados.apresentado || "").toUpperCase() === "SIM") return null;
  if (["Concluída", "Cancelada"].includes(etapaDe(row))) return null;
  const prazo = toDate(dados.prazo);
  if (!prazo) return { nivel: "sem-prazo", texto: "Sem prazo de apresentação" };
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const limite = new Date(prazo);
  limite.setHours(0, 0, 0, 0);
  const dias = Math.round((limite - hoje) / 86400000);
  if (dias < 0) return { nivel: "vencido", texto: `Apresentação vencida há ${-dias} dia(s)` };
  if (dias <= 5) return { nivel: "vencendo", texto: dias === 0 ? "Apresentação vence hoje" : `Apresentação vence em ${dias} dia(s)` };
  return null;
}

function docObrigatorio(tipo, dados) {
  const def = DOCUMENTOS.find(([t]) => t === tipo);
  return def ? def[2](dados || {}) : false;
}
function temDoc(dados, tipo) {
  return Boolean(dados?.documentos?.[tipo]?.path);
}

// Travas: o que falta para a multa entrar na etapa alvo.
function pendenciasParaEtapa(dados, alvo) {
  const faltas = [];
  const idx = ETAPAS.indexOf(alvo);
  const exige = (etapa) => idx >= ETAPAS.indexOf(etapa);
  if (exige("Infrator identificado")) {
    if (!temDoc(dados, "notificacao")) faltas.push("anexar a notificação da multa recebida");
    if (!dados.condutorId && !dados.condutor) faltas.push("identificar o infrator (condutor)");
  }
  if (exige("Assinaturas coletadas")) {
    if (docObrigatorio("assinatura_locadora", dados) && !temDoc(dados, "assinatura_locadora"))
      faltas.push("anexar a assinatura de responsabilidade da locadora");
    if (dados.escolhaCondutor === "recusa_nic") {
      if (!temDoc(dados, "termo_recusa_nic"))
        faltas.push("anexar o termo de recusa de indicação (NIC) assinado (substitui a autorização de desconto separada)");
    } else if (!temDoc(dados, "autorizacao_desconto")) {
      faltas.push("anexar a autorização de desconto em folha assinada");
    }
    if (docObrigatorio("assinatura_multa", dados) && !temDoc(dados, "assinatura_multa"))
      faltas.push("anexar a assinatura da multa (canal fora do portal)");
  }
  if (exige("Enviada ao RH")) {
    if (!dados.dataEnvioRH) faltas.push("informar a data de envio ao RH");
    if (!String(dados.protocoloRH || "").trim()) faltas.push("informar o protocolo do RH");
  }
  if (exige("Boleto recebido")) {
    if (!temDoc(dados, "boleto")) faltas.push("anexar o boleto da multa");
    if (!numero(dados.valorBoleto)) faltas.push("informar o valor do boleto");
    if (!dados.vencimentoBoleto) faltas.push("informar o vencimento do boleto");
  }
  if (exige("Paga pelo financeiro")) {
    if (!temDoc(dados, "comprovante_pagamento")) faltas.push("anexar o comprovante de pagamento");
    if (!dados.dataPagamento) faltas.push("informar a data do pagamento pelo financeiro");
  }
  if (exige("Desconto conferido")) {
    if (dados.rhDescontou !== "Sim") faltas.push("confirmar que o RH descontou do funcionário");
    if (!numero(dados.valorDescontado)) faltas.push("informar o valor descontado");
    if (!dados.competenciaDesconto) faltas.push("informar a competência do desconto");
  }
  if (exige("Concluída")) {
    // Recusa de indicação com termo assinado é a própria justificativa:
    // não exige apresentação ao órgão.
    const recusaAssinada = dados.escolhaCondutor === "recusa_nic" && temDoc(dados, "termo_recusa_nic");
    const apresentado = String(dados.apresentado || "").toUpperCase() === "SIM";
    if (!recusaAssinada) {
    if (!apresentado && !String(dados.justificativaNaoApresentado || "").trim())
      faltas.push("apresentar o condutor ao órgão (com data/protocolo) ou registrar a justificativa");
    if (apresentado && !dados.dataApresentacao) faltas.push("informar a data de apresentação/envio");
    const canal = dados.canalIndicacao || "PROTOCOLO_OFICIAL";
    if (apresentado && canal === "PROTOCOLO_OFICIAL" && !String(dados.protocoloOrgao || "").trim())
      faltas.push("informar o protocolo de apresentação ao órgão");
    if (apresentado && canal === "PORTAL_LW" && !temDoc(dados, "comprovante_portal_lw"))
      faltas.push("anexar print/comprovante do Portal LW");
    if (apresentado && canal === "LOCADORA_CDT" && !temDoc(dados, "evidencia_locadora_cdt"))
      faltas.push("anexar evidência da locadora (CDT)");
    }
  }
  return faltas;
}

const campo = { display: "grid", gap: 4, fontSize: 13 };
const grade = { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(210px,1fr))", gap: 12 };

// Identificação automática: cruza placa + data/hora da infração com
// reservas (período cobrindo o horário = evidência mais forte), checklists,
// abastecimentos e registros de viagem próximos. Retorna candidatos
// pontuados com as evidências para o ADM confirmar ou corrigir.
async function buscarCandidatos(placa, quando) {
  const alvo = placaNorm(placa);
  if (!db || !alvo || !quando) return [];
  const variantes = [...new Set([alvo, alvo.replace(/^(.{3})(.+)$/, "$1-$2")])];
  const fontes = [
    ["reservas", "Reserva de veículo"],
    ["checklists_reserva", "Checklist"],
    ["abastecimentos_mobile", "Abastecimento"],
    ["registros_viagem", "Registro de viagem"],
  ];
  const porCondutor = new Map();
  const registrar = (driverId, nome, matricula, pontos, evidencia) => {
    if (!driverId && !matricula) return;
    const chave = driverId || "mat:" + matricula;
    const atual = porCondutor.get(chave) || {
      driverId: driverId || "",
      nome: nome || "",
      matricula: String(matricula || ""),
      pontos: 0,
      evidencias: [],
    };
    atual.pontos += pontos;
    if (!atual.nome && nome) atual.nome = nome;
    atual.evidencias.push(evidencia);
    porCondutor.set(chave, atual);
  };
  await Promise.all(
    fontes.map(async ([colecao, rotulo]) => {
      try {
        const snap = await getDocs(query(collection(db, colecao), where("placa", "in", variantes)));
        snap.docs.forEach((d) => {
          const r = d.data();
          if (colecao === "reservas") {
            if (!["Aprovada", "Em uso", "Devolvida"].includes(r.status)) return;
            const inicio = toDate(r.inicio);
            const fim = toDate(r.fim);
            if (inicio && fim && quando >= inicio && quando <= fim) {
              registrar(r.driverId, r.nomeCondutor, r.matricula, 100,
                `${rotulo} ${r.status.toLowerCase()} cobrindo o horário da infração (${fmtDataHora(inicio)} a ${fmtDataHora(fim)})`);
            }
            return;
          }
          const criado = toDate(r.criadoEm);
          if (!criado) return;
          const horas = Math.abs(quando - criado) / 3600000;
          if (horas > 72) return;
          const base = colecao === "checklists_reserva" ? 60 : colecao === "registros_viagem" ? 50 : 40;
          const pontos = Math.max(5, Math.round(base * (1 - horas / 96)));
          const detalhe =
            colecao === "checklists_reserva"
              ? ` ${r.tipo || ""} ${r.motivoChecklist || ""}`.trim()
              : colecao === "registros_viagem"
                ? ` ${r.operacao || ""}`.trim()
                : r.hodometro
                  ? ` hodômetro ${r.hodometro}`
                  : "";
          registrar(r.driverId, r.nomeCondutor, r.matricula, pontos,
            `${rotulo}${detalhe ? " (" + detalhe + ")" : ""} em ${fmtDataHora(criado)} (${horas < 1 ? "menos de 1h" : Math.round(horas) + "h"} da infração)`);
        });
      } catch (e) {
        // Fonte indisponível não impede a identificação manual.
      }
    })
  );
  return [...porCondutor.values()].sort((a, b) => b.pontos - a.pontos);
}

export default function MultasGestao({ canEdit, user, records = [], onRefresh }) {
  const [aba, setAba] = useState("lista");
  const [busca, setBusca] = useState("");
  const [filtroEtapa, setFiltroEtapa] = useState("");
  const [filtroPrazo, setFiltroPrazo] = useState("");
  const [selecionadaId, setSelecionadaId] = useState(null);
  const [busy, setBusy] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");
  const [veiculos, setVeiculos] = useState([]);
  const [condutores, setCondutores] = useState([]);
  const [masterReady, setMasterReady] = useState(false);
  const [draft, setDraft] = useState({});
  const [editandoId, setEditandoId] = useState(null);
  const [candidatos, setCandidatos] = useState(null);
  const [buscaCondutor, setBuscaCondutor] = useState("");
  const [detalhe, setDetalhe] = useState({});
  const [locais, setLocais] = useState({}); // atualizações locais pós-salvar
  const [municipios, setMunicipios] = useState([]);
  const [novoRecurso, setNovoRecurso] = useState({ data: "", tipo: "", status: "Em análise", observacao: "" });
  const [novoParecer, setNovoParecer] = useState("");
  const [veiculoDoc, setVeiculoDoc] = useState(null); // documentacao_veiculos da placa selecionada

  const multas = useMemo(() => {
    const base = records.filter((r) => r.tipo === "modulo_multas");
    const porId = new Map(base.map((r) => [r.id, r]));
    Object.values(locais).forEach((r) => porId.set(r.id, r));
    return [...porId.values()].sort(
      (a, b) => (toDate(b.dados?.dataInfracao) || 0) - (toDate(a.dados?.dataInfracao) || 0)
    );
  }, [records, locais]);

  const selecionada = multas.find((m) => m.id === selecionadaId) || null;

  useEffect(() => {
    const ait = sessionStorage.getItem("editarMultaAit");
    if (ait && multas.length) {
      const achada = multas.find((m) => String(m.dados?.ait || "") === ait);
      if (achada) { sessionStorage.removeItem("editarMultaAit"); editarMulta(achada); }
    }
  }, [multas.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    fetch("https://servicodados.ibge.gov.br/api/v1/localidades/municipios?orderBy=nome")
      .then((r) => r.json())
      .then((lista) => setMunicipios((lista || []).map((m) =>
        `${m.nome} - ${m.microrregiao?.mesorregiao?.UF?.sigla || ""}`)))
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!canEdit || !db) return;
    let vivo = true;
    Promise.all([getDocs(collection(db, "veiculos")), getDocs(collection(db, "condutores"))])
      .then(([v, c]) => {
        if (!vivo) return;
        setVeiculos(v.docs.map((d) => ({ id: d.id, ...d.data() })));
        setCondutores(c.docs.map((d) => ({ id: d.id, ...d.data() })));
        setMasterReady(true);
      })
      .catch(() => vivo && setErro("Não foi possível consultar veículos e condutores cadastrados."));
    return () => { vivo = false; };
  }, [canEdit]);

  useEffect(() => {
    if (selecionada) setDetalhe({ ...(selecionada.dados || {}) });
    setCandidatos(null);
    setBuscaCondutor("");
    setNovoRecurso({ data: "", tipo: "", status: "Em análise", observacao: "" });
    setNovoParecer("");
    // Perfil do veículo: hodômetro (kmAtual) e dados da base documental
    // vêm de documentacao_veiculos/{placa} — uma leitura direcionada.
    setVeiculoDoc(null);
    const placa = placaNorm(selecionada?.dados?.placa);
    if (placa && db) {
      let vivo = true;
      getDoc(doc(db, "documentacao_veiculos", placa))
        .then((snap) => { if (vivo && snap.exists()) setVeiculoDoc(snap.data()); })
        .catch(() => {});
      return () => { vivo = false; };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selecionadaId]);

  const placaDe = (v) => placaNorm(v.placa || v.id);
  const nomeCondutor = (c) => c.Nome || c.nome || "";
  const matriculaCondutor = (c) => String(c["Matrícula"] ?? c.matricula ?? "");

  function aplicarLocal(row) {
    setLocais((atual) => ({ ...atual, [row.id]: row }));
  }

  async function salvarMulta(row, dados, status, historicoExtra, auditoria) {
    const agora = new Date().toISOString();
    const historico = [...(dados.historico || [])];
    if (historicoExtra) historico.push({ ...historicoExtra, em: agora, por: user?.email || "" });
    const payload = {
      tipo: "modulo_multas",
      modulo: "multas",
      titulo: "Multas",
      status,
      dados: { ...dados, historico },
      atualizadoEm: agora,
      atualizadoPor: user?.email || "",
      ...(row ? {} : { criadoEm: agora, origem: "Lançamento manual EIXO SP" }),
    };
    const id = row?.id || aitDocId(dados.ait);
    await setDoc(doc(db, "fleet_operacoes", id), payload, { merge: true });
    registrarAuditoria({
      user,
      acao: auditoria?.acao || "Salvar multa",
      entidade: "fleet_operacoes",
      entidadeId: id,
      detalhe: auditoria?.detalhe || `AIT ${dados.ait || ""} · placa ${dados.placa || ""} · matrícula ${dados.matricula || ""} · etapa ${status}`,
    });
    aplicarLocal({ ...(row || {}), id, ...payload });
    await onRefresh?.();
    return id;
  }

  // ---------- Recebimento / edição ----------
  function novaMulta() {
    setDraft({
      veiculoLocadora: "Não",
      canal: "Portal",
      escolhaCondutor: "indicacao",
      unidade: "1 - EIXO",
      tipoInfracao: "NOTIFICAÇÃO",
      parcelas: 1,
      tipoDesconto: "FOLHA DE PAGAMENTO",
      tipoEnvioCondutor: "NÃO INFORMADO",
    });
    setEditandoId(null);
    setCandidatos(null);
    setErro("");
    setMensagem("");
    setAba("nova");
  }
  function editarMulta(row) {
    setDraft({ ...(row.dados || {}) });
    setEditandoId(row.id);
    setCandidatos(null);
    setAba("nova");
  }
  // Mantém os calculados em sincronia enquanto o ADM não os edita à mão:
  // valor -> com desconto (80%); total -> total do funcionário.
  function sincronizarValores(atual, proximo, chave) {
    if (chave === "valor") {
      const descontoAnterior = arredonda(numero(atual.valor) * 0.8);
      if (!numero(atual.valorComDesconto) || arredonda(atual.valorComDesconto) === descontoAnterior)
        proximo.valorComDesconto = arredonda(numero(proximo.valor) * 0.8);
    }
    if (["valor", "valorComDesconto", "taxaAdministrativa", "juros"].includes(chave)) {
      const totalAnterior = calcularValores(atual).valorTotal;
      const totalNovo = calcularValores(proximo).valorTotal;
      if (!numero(atual.valorTotalFuncionario) || arredonda(atual.valorTotalFuncionario) === totalAnterior)
        proximo.valorTotalFuncionario = totalNovo;
    }
    return proximo;
  }

  function setCampo(chave, valor) {
    setDraft((atual) => {
      const proximo = { ...atual, [chave]: valor };
      if (chave === "codigo") {
        const classe = classifyFine(valor);
        if (classe) {
          proximo.pontos = classe.pontos;
          proximo.gravidade = classe.gravidade;
          proximo.descricao = classe.descricao;
          const valorAuto = valorDaInfracao(valor);
          if (valorAuto) {
            proximo.valor = valorAuto;
            proximo.valorComDesconto = Math.round(valorAuto * 0.8 * 100) / 100;
          }
          if (!String(atual.anotacaoInicial || "").trim())
            proximo.anotacaoInicial = `${String(valor).replace(/\D/g, "")} - ${classe.descricao}`;
        }
      }
      if (chave === "placa") {
        const veiculo = veiculos.find((v) => placaDe(v) === placaNorm(valor));
        if (veiculo) {
          proximo.modeloVeiculo = veiculo.modelo || veiculo["Modelo Completo"] || "";
          const cc = String(veiculo.centroCusto || veiculo["Centro Custo"] || "").replace(/^[\'"]+/, "");
          if (!String(atual.centroCusto || "").trim() && cc) proximo.centroCusto = cc;
          const loc = veiculo.locadora || veiculo.Locadora;
          if (loc) { proximo.locadora = loc; proximo.veiculoLocadora = "Sim"; }
          else { proximo.veiculoLocadora = "Não"; }
          const unidade = veiculo.Unidade || veiculo["Base Operacional"] || veiculo.unidade;
          if (!String(atual.unidade || "").trim() && unidade) proximo.unidade = unidade;
          // Condutor vinculado ao veículo já entra como sugestão de infrator.
          const condutorVinculado = veiculo.Condutor || veiculo.condutor;
          const matriculaVinculada = veiculo["Matrícula"] || veiculo.matriculaCondutor;
          if (condutorVinculado && !String(atual.condutor || "").trim()) {
            proximo.condutor = condutorVinculado;
            if (matriculaVinculada) proximo.matricula = String(matriculaVinculada).replace(/^'/, "");
          }
        }
      }
      return sincronizarValores(atual, proximo, chave);
    });
  }

  function setDetalheCampo(chave, valor) {
    setDetalhe((atual) => sincronizarValores(atual, { ...atual, [chave]: valor }, chave));
  }

  async function identificarAutomatico(dadosBase) {
    const quando = dataHoraInfracao(dadosBase);
    if (!dadosBase.placa || !quando) {
      setErro("Informe placa, data e horário da infração para identificar o infrator automaticamente.");
      return [];
    }
    setBusy("identificar");
    try {
      const achados = await buscarCandidatos(dadosBase.placa, quando);
      // Cobli: quem estava identificado no veículo na data/hora da infração
      try {
        const token = await auth?.currentUser?.getIdToken();
        const dia = quando.toISOString().slice(0, 10);
        const resp = await fetch(
          "https://us-central1-faroldasmetaseixo.cloudfunctions.net/historicoVeiculoCobli",
          { method: "POST",
            headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
            body: JSON.stringify({ placaId: placaNorm(dadosBase.placa), inicio: dia, fim: dia }) });
        const hist = await resp.json().catch(() => ({}));
        const trajetos = hist.trajetos || [];
        const cobrindo = trajetos.filter((x) => x.motorista
          && new Date(x.inicio) <= quando && new Date(x.fim) >= quando);
        const escolhido = cobrindo[0] || trajetos
          .filter((x) => x.motorista)
          .sort((a, b) => Math.abs(new Date(a.inicio) - quando) - Math.abs(new Date(b.inicio) - quando))[0];
        const extrairCidade = (loc) => {
          if (loc?.cidade) return loc.cidade;
          const end = String(loc?.endereco || "");
          const partes = end.split(",").map((x) => x.trim()).filter(Boolean);
          const comUf = partes.find((x) => /\s-\s[A-Z]{2}$/.test(x));
          if (comUf) return comUf;
          return partes.length >= 2 ? partes[partes.length - 2] : "";
        };
        const cidadeCobli = extrairCidade(escolhido?.chegada) || extrairCidade(escolhido?.saida);
        if (cidadeCobli && !dadosBase.municipio) {
          if (dadosBase === draft) setDraft((a) => ({ ...a, municipio: cidadeCobli }));
          else setDetalhe((a) => ({ ...a, municipio: cidadeCobli }));
        }
        if (escolhido?.motorista) {
          const cadastro = condutores.find((c) =>
            norm(nomeCondutor(c)) === norm(escolhido.motorista));
          achados.unshift({
            driverId: cadastro?.id || "",
            nome: escolhido.motorista,
            matricula: cadastro ? matriculaCondutor(cadastro) : (escolhido.matricula || ""),
            pontos: 100,
            evidencias: [`Cobli: identificado no veículo em ${new Date(escolhido.inicio).toLocaleString("pt-BR")}–${new Date(escolhido.fim).toLocaleTimeString("pt-BR")}`],
          });
        }
      } catch { /* Cobli indisponível: segue com evidências locais */ }
      setCandidatos(achados);
      if (achados.length && !dadosBase.condutor) {
        confirmarCandidato(achados[0], dadosBase === draft ? "draft" : "detalhe");
      }
      if (!achados.length)
        setMensagem("Nenhuma evidência automática (reserva/checklist/abastecimento/viagem) para esta placa no período. Identifique manualmente.");
      return achados;
    } finally {
      setBusy("");
    }
  }

  function confirmarCandidato(candidato, alvo) {
    const dados = {
      condutor: candidato.nome,
      condutorId: candidato.driverId,
      matricula: candidato.matricula,
      origemIdentificacao: "Automática",
      evidenciasIdentificacao: candidato.evidencias.join(" · "),
      identificadoPor: user?.email || "",
      dataIdentificacao: new Date().toISOString().slice(0, 10),
    };
    if (alvo === "draft") setDraft((atual) => ({ ...atual, ...dados }));
    else setDetalhe((atual) => ({ ...atual, ...dados }));
    setMensagem(`Infrator identificado: ${candidato.nome} (matrícula ${candidato.matricula}). Confira e salve.`);
  }
  function confirmarManual(condutor, alvo) {
    const dados = {
      condutor: nomeCondutor(condutor),
      condutorId: condutor.id,
      matricula: matriculaCondutor(condutor),
      origemIdentificacao: "Manual",
      evidenciasIdentificacao: "Identificação manual pelo ADM (correção/ausência de evidência automática).",
      identificadoPor: user?.email || "",
      dataIdentificacao: new Date().toISOString().slice(0, 10),
    };
    if (alvo === "draft") setDraft((atual) => ({ ...atual, ...dados }));
    else setDetalhe((atual) => ({ ...atual, ...dados }));
    setBuscaCondutor("");
    setMensagem(`Infrator definido manualmente: ${dados.condutor} (matrícula ${dados.matricula}). Confira e salve.`);
  }

  // Gera o termo (desconto ou recusa NIC) com os dados do cadastro do
  // infrator e abre a janela de impressão. Registra dados.termoGerado.
  async function gerarTermo(tipo, dados, row) {
    if (!dados.condutorId) {
      setErro("Identifique o infrator primeiro: o termo é gerado com nome e dados do cadastro dele.");
      return { ok: false, semCondutor: true };
    }
    setBusy("termo");
    try {
      const snap = await getDoc(doc(db, "condutores", dados.condutorId));
      const cadastro = snap.exists() ? snap.data() : null;
      const veiculo = veiculos.find((v) => placaDe(v) === placaNorm(dados.placa));
      const dadosTermo = {
        ...dados,
        ...calcularValores(dados),
        modeloVeiculo: dados.modeloVeiculo || veiculo?.modelo || "",
      };
      const html = tipo === "recusa_nic" ? termoRecusaNicHtml(dadosTermo, cadastro) : termoDescontoHtml(dadosTermo, cadastro);
      // Cópia do termo gerado fica salva no Storage e vinculada à multa:
      // nada se perde, mesmo se a janela de impressão for bloqueada.
      const tipoDoc = tipo === "recusa_nic" ? "termo_gerado_recusa" : "termo_gerado_desconto";
      const agora = new Date();
      const carimbo = agora.toISOString().slice(0, 10).replace(/-/g, "") + "_" +
        agora.toTimeString().slice(0, 8).replace(/:/g, "");
      const nomeArquivo = `${tipo === "recusa_nic" ? "termo_de_recusa_multa" : "termo_de_desconto_multa"}_${dados.matricula || "sem-matricula"}_${carimbo}.html`;
      const path = `multas/${row?.id || "sem-id"}/${nomeArquivo}`;
      await uploadBytes(ref(storage, path), new Blob([html], { type: "text/html" }), {
        contentType: "text/html",
      });
      const anterior = dados.documentos?.[tipoDoc];
      const novos = {
        ...dadosTermo,
        termoGerado: { tipo, em: new Date().toISOString(), por: user?.email || "" },
        historicoDocumentos: [
          ...(dados.historicoDocumentos || []),
          { termo: tipo, arquivo: nomeArquivo, em: new Date().toISOString(), por: user?.email || "" },
        ],
        documentos: {
          ...(dados.documentos || {}),
          [tipoDoc]: { nome: nomeArquivo, path, enviadoEm: new Date().toISOString(), enviadoPor: user?.email || "" },
        },
        documentosHistorico: [
          ...(dados.documentosHistorico || []),
          ...(anterior?.path
            ? [{ tipo: tipoDoc, ...anterior, substituidoEm: new Date().toISOString(), substituidoPor: user?.email || "" }]
            : []),
        ],
      };
      if (row) await salvarMulta(row, novos, etapaDe(row), null, {
        acao: tipo === "recusa_nic" ? "Gerar termo de recusa (NIC)" : "Gerar termo de desconto",
        detalhe: `AIT ${dados.ait || ""} · placa ${dados.placa || ""} · infrator ${dados.condutor || ""} matrícula ${dados.matricula || ""}`,
      });
      if (!abrirTermo(html)) {
        setErro("Termo gerado e salvo no Storage (documentos da multa), mas o navegador bloqueou a janela de impressão. Libere popups ou baixe a cópia nos documentos.");
        return { ok: false, bloqueado: true, dados: novos, semCadastro: !cadastro };
      }
      return { ok: true, dados: novos, semCadastro: !cadastro };
    } catch (e) {
      setErro("Não foi possível gerar o termo: " + (e.code || e.message || "erro"));
      return { ok: false };
    } finally {
      setBusy("");
    }
  }

  async function gerarTermoDetalhe(tipo) {
    if (!selecionada || !canEdit) return;
    setErro("");
    setMensagem("");
    const dados = { ...(selecionada.dados || {}), ...detalhe };
    const resultado = await gerarTermo(tipo, dados, selecionada);
    if (resultado.ok) {
      setDetalhe(resultado.dados);
      setMensagem(
        (tipo === "recusa_nic"
          ? "Termo de recusa de indicação (NIC) gerado com os dados do infrator e cópia salva no Storage. Imprima/salve em PDF, colha a assinatura e anexe a via assinada nos documentos."
          : "Termo de desconto gerado com os dados do infrator e cópia salva no Storage. Imprima/salve em PDF, colha a assinatura e anexe a via assinada nos documentos.") +
          (resultado.semCadastro ? " Atenção: cadastro do condutor não localizado — confira os dados do termo." : "")
      );
    }
  }

  async function salvarRecebimento(event) {
    event.preventDefault();
    if (!canEdit || !db) return;
    setErro("");
    setMensagem("");
    const dados = { ...draft, placa: placaNorm(draft.placa), ...calcularValores(draft) };
    if (!dados.prazoLocadora) dados.prazoLocadora = dados.prazo || "";
    if (!editandoId && !dados.protocolo) {
      dados.protocolo = gerarProtocolo();
      dados.dataAbertura = new Date().toISOString();
      dados.abertoPor = user?.email || "";
      if (!dados.statusAdministrativo) dados.statusAdministrativo = STATUS_ADMINISTRATIVOS[0];
    }
    if (!aitKey(dados.ait)) return setErro("Informe o AIT (auto de infração).");
    if (!dados.placa) return setErro("Selecione a placa do veículo.");
    if (masterReady && !veiculos.some((v) => placaDe(v) === dados.placa))
      return setErro("Selecione uma placa cadastrada.");
    if (!dados.dataInfracao || !dados.horaInfracao)
      return setErro("Informe a data e o horário da infração.");
    if (!dados.prazo) return setErro("Informe a data limite para apresentar o condutor ao órgão.");
    if (!String(dados.codigo || "").trim()) return setErro("Informe o código da infração.");
    if (dados.veiculoLocadora === "Sim" && !String(dados.locadora || "").trim())
      return setErro("Informe o nome da locadora (a assinatura de responsabilidade dela será obrigatória).");
    if (multas.some((m) => m.id !== editandoId && aitKey(m.dados?.ait) === aitKey(dados.ait)))
      return setErro("AIT já registrado. Abra a multa existente na lista.");
    setBusy("salvar");
    try {
      if (!editandoId) {
        // Trava de duplicidade sem baixar a coleção: id determinístico +
        // consulta direcionada pelo AIT (exato e normalizado) + lista local.
        const chaveAit = aitKey(dados.ait);
        const porId = await getDoc(doc(db, "fleet_operacoes", aitDocId(dados.ait)));
        if (porId.exists() && porId.data().tipo === "modulo_multas")
          throw new Error("AIT já registrado.");
        const candidatos = [...new Set([String(dados.ait).trim(), chaveAit])];
        const achados = await getDocs(
          query(collection(db, "fleet_operacoes"), where("dados.ait", "in", candidatos))
        );
        if (achados.docs.some((d) => d.data().tipo === "modulo_multas" && aitKey(d.data().dados?.ait) === chaveAit))
          throw new Error("AIT já registrado.");
        const id = await salvarMulta(null, dados, "Recebida", { etapa: "Recebida" }, {
          acao: "Receber multa",
          detalhe: `AIT ${dados.ait} · placa ${dados.placa} · código ${dados.codigo || ""}${dados.condutor ? ` · infrator ${dados.condutor} matrícula ${dados.matricula || ""} (${dados.origemIdentificacao || ""})` : " · infrator a identificar"}`,
        });
        setSelecionadaId(id);
        if (dados.condutorId) {
          // Termo gerado automaticamente ao salvar com o infrator identificado.
          const tipoTermo = dados.escolhaCondutor === "recusa_nic" ? "recusa_nic" : "desconto";
          const comHistorico = {
            ...dados,
            historico: [{ etapa: "Recebida", em: new Date().toISOString(), por: user?.email || "" }],
          };
          const resultado = await gerarTermo(tipoTermo, comHistorico, { id, status: "Recebida", dados: comHistorico });
          if (resultado.ok) {
            setMensagem(
              "Multa recebida e registrada. " +
                (tipoTermo === "recusa_nic"
                  ? "Termo de recusa de indicação (NIC) gerado automaticamente com os dados do infrator — imprima, colha a assinatura e anexe a via assinada."
                  : "Termo de desconto gerado automaticamente com os dados do infrator — imprima, colha a assinatura e anexe a via assinada.")
            );
          } else if (resultado.bloqueado) {
            setMensagem("Multa recebida e registrada. O termo foi gerado e salvo no Storage (documentos da multa), mas a janela de impressão foi bloqueada — baixe a cópia no detalhe ou libere popups.");
          } else {
            setMensagem("Multa recebida e registrada. Gere o termo pelo botão no detalhe da multa.");
          }
        } else {
          setMensagem("Multa recebida e registrada. Anexe a notificação e identifique o infrator para avançar.");
          await identificarAutomatico(dados);
        }
      } else {
        const row = multas.find((m) => m.id === editandoId);
        if (aitKey(row?.dados?.ait) !== aitKey(dados.ait))
          throw new Error("O AIT não pode ser alterado após o cadastro.");
        await salvarMulta(row, { ...(row.dados || {}), ...dados }, etapaDe(row), null, {
          acao: dados.condutorId && dados.condutorId !== row.dados?.condutorId ? "Identificar/alterar infrator" : "Atualizar dados da multa",
          detalhe: `AIT ${dados.ait} · placa ${dados.placa} · infrator ${dados.condutor || ""} matrícula ${dados.matricula || ""} (${dados.origemIdentificacao || ""})`,
        });
        setSelecionadaId(editandoId);
        setMensagem("Dados da multa atualizados.");
      }
      setAba("lista");
    } catch (e) {
      setErro(e.message || "Não foi possível salvar a multa.");
    } finally {
      setBusy("");
    }
  }

  // ---------- Documentos e etapas ----------
  async function enviarDocumento(tipo, file) {
    if (!file || !selecionada || !canEdit) return;
    if (!MIME_OK.includes(file.type) || file.size >= MAX_BYTES) {
      setErro("Selecione PDF, JPG ou PNG com menos de 15 MB.");
      return;
    }
    setBusy("doc-" + tipo);
    setErro("");
    try {
      const path = `multas/${selecionada.id}/${tipo}-${Date.now()}-${file.name}`;
      const task = uploadBytesResumable(ref(storage, path), file, { contentType: file.type });
      await new Promise((resolve, reject) => task.on("state_changed", null, reject, resolve));
      const documentosAtuais = {
        ...(selecionada.dados?.documentos || {}),
        ...(detalhe.documentos || {}),
      };
      const anterior = documentosAtuais[tipo];
      const dados = {
        ...(selecionada.dados || {}),
        ...detalhe,
        documentos: {
          ...documentosAtuais,
          [tipo]: { nome: file.name, path, enviadoEm: new Date().toISOString(), enviadoPor: user?.email || "" },
        },
        // Substituir não perde o anterior: vai para o histórico, com o
        // arquivo preservado no Storage e download disponível.
        documentosHistorico: [
          ...(detalhe.documentosHistorico || selecionada.dados?.documentosHistorico || []),
          ...(anterior?.path
            ? [{ tipo, ...anterior, substituidoEm: new Date().toISOString(), substituidoPor: user?.email || "" }]
            : []),
        ],
      };
      await salvarMulta(selecionada, dados, etapaDe(selecionada), null, {
        acao: "Anexar documento da multa",
        detalhe: `AIT ${dados.ait || ""} · placa ${dados.placa || ""} · documento ${tipo} (${file.name})`,
      });
      setDetalhe(dados);
      setMensagem("Documento anexado: " + file.name + (anterior?.path ? " O arquivo anterior foi preservado no histórico de documentos." : ""));
    } catch (e) {
      setErro("Falha no envio do documento: " + (e.code || e.message || "erro"));
    } finally {
      setBusy("");
    }
  }

  async function baixarDocumento(meta) {
    try {
      const url = await getDownloadURL(ref(storage, meta.path));
      window.open(url, "_blank", "noopener");
    } catch (e) {
      setErro("Não foi possível baixar o documento.");
    }
  }

  async function avancarEtapa() {
    if (!selecionada || !canEdit) return;
    const atual = etapaDe(selecionada);
    const idx = ETAPAS.indexOf(atual);
    if (idx < 0 || idx >= ETAPAS.length - 1) return;
    const alvo = ETAPAS[idx + 1];
    const dados = { ...(selecionada.dados || {}), ...detalhe };
    setErro("");
    setMensagem("");
    // Conferência do desconto: se o RH não descontou, registra e continua monitorando.
    if (alvo === "Desconto conferido" && dados.rhDescontou === "Não") {
      if (!dados.competenciaDesconto) return setErro("Informe a competência conferida para registrar que o RH ainda não descontou.");
      setBusy("etapa");
      try {
        const conferencias = [
          ...(dados.conferenciasDesconto || []),
          { em: new Date().toISOString(), por: user?.email || "", descontou: "Não", competencia: dados.competenciaDesconto, observacao: dados.observacaoDesconto || "" },
        ];
        const novos = { ...dados, conferenciasDesconto: conferencias, ultimaConferenciaDesconto: new Date().toISOString() };
        await salvarMulta(selecionada, novos, atual, { etapa: atual + " (RH ainda não descontou — monitorando)" }, {
          acao: "Conferir desconto (RH ainda não descontou)",
          detalhe: `AIT ${dados.ait || ""} · placa ${dados.placa || ""} · matrícula ${dados.matricula || ""} · competência ${dados.competenciaDesconto}`,
        });
        setDetalhe(novos);
        setMensagem("Registrado: RH ainda não descontou nesta competência. A multa segue em monitoramento do desconto.");
      } catch (e) {
        setErro(e.message || "Não foi possível registrar a conferência.");
      } finally {
        setBusy("");
      }
      return;
    }
    const faltas = pendenciasParaEtapa(dados, alvo);
    if (faltas.length) {
      setErro(`Para avançar para “${alvo}” falta: ${faltas.join("; ")}.`);
      return;
    }
    setBusy("etapa");
    try {
      await salvarMulta(selecionada, dados, alvo, { etapa: alvo }, {
        acao: "Avançar etapa da multa",
        detalhe: `AIT ${dados.ait || ""} · placa ${dados.placa || ""} · matrícula ${dados.matricula || ""} · ${atual} -> ${alvo}`,
      });
      setDetalhe(dados);
      setMensagem(`Multa avançou para “${alvo}”.`);
    } catch (e) {
      setErro(e.message || "Não foi possível avançar a etapa.");
    } finally {
      setBusy("");
    }
  }

  async function salvarDetalhe(mensagemOk) {
    if (!selecionada || !canEdit) return;
    setBusy("detalhe");
    setErro("");
    try {
      const dados = { ...(selecionada.dados || {}), ...detalhe };
      Object.assign(dados, calcularValores(dados));
      if (!dados.protocolo) {
        // Multa antiga/importada: protocolo nasce no primeiro salvamento.
        dados.protocolo = gerarProtocolo();
        dados.dataAbertura = dados.dataAbertura || selecionada.criadoEm || new Date().toISOString();
        dados.abertoPor = dados.abertoPor || user?.email || "";
      }
      await salvarMulta(selecionada, dados, etapaDe(selecionada), null, {
        acao: dados.condutorId && dados.condutorId !== selecionada.dados?.condutorId
          ? "Identificar/alterar infrator"
          : "Atualizar dados da multa",
        detalhe: `AIT ${dados.ait || ""} · placa ${dados.placa || ""} · infrator ${dados.condutor || ""} matrícula ${dados.matricula || ""} (${dados.origemIdentificacao || ""})`,
      });
      setDetalhe(dados);
      setMensagem(mensagemOk || "Alterações salvas.");
    } catch (e) {
      setErro(e.message || "Não foi possível salvar.");
    } finally {
      setBusy("");
    }
  }

  async function adicionarRecurso() {
    if (!selecionada || !canEdit) return;
    if (!novoRecurso.data || !String(novoRecurso.tipo || "").trim())
      return setErro("Informe a data e o tipo/motivo do recurso.");
    setBusy("recurso");
    setErro("");
    try {
      const dados = { ...(selecionada.dados || {}), ...detalhe };
      dados.recursos = [
        ...(dados.recursos || []),
        { ...novoRecurso, registradoEm: new Date().toISOString(), registradoPor: user?.email || "" },
      ];
      await salvarMulta(selecionada, dados, etapaDe(selecionada), null, {
        acao: "Registrar recurso da multa",
        detalhe: `AIT ${dados.ait || ""} · placa ${dados.placa || ""} · recurso ${novoRecurso.tipo} (${novoRecurso.status})`,
      });
      setDetalhe(dados);
      setNovoRecurso({ data: "", tipo: "", status: "Em análise", observacao: "" });
      setMensagem("Recurso registrado. Anexe a peça em Documentos > Recurso / defesa, se houver.");
    } catch (e) {
      setErro(e.message || "Não foi possível registrar o recurso.");
    } finally {
      setBusy("");
    }
  }

  async function adicionarParecer() {
    if (!selecionada || !canEdit) return;
    if (!String(novoParecer || "").trim()) return setErro("Escreva o parecer antes de registrar.");
    setBusy("parecer");
    setErro("");
    try {
      const dados = { ...(selecionada.dados || {}), ...detalhe };
      dados.pareceres = [
        ...(dados.pareceres || []),
        {
          em: new Date().toISOString(),
          autor: user?.email || "",
          texto: novoParecer.trim(),
          status: dados.statusAdministrativo || STATUS_ADMINISTRATIVOS[0],
        },
      ];
      await salvarMulta(selecionada, dados, etapaDe(selecionada), null, {
        acao: "Registrar parecer da multa",
        detalhe: `AIT ${dados.ait || ""} · placa ${dados.placa || ""} · status administrativo ${dados.statusAdministrativo || STATUS_ADMINISTRATIVOS[0]}`,
      });
      setDetalhe(dados);
      setNovoParecer("");
      setMensagem("Parecer registrado no histórico da multa.");
    } catch (e) {
      setErro(e.message || "Não foi possível registrar o parecer.");
    } finally {
      setBusy("");
    }
  }

  async function cancelarMulta() {
    if (!selecionada || !canEdit) return;
    const motivo = window.prompt("Motivo do cancelamento da multa:", "");
    if (motivo === null) return;
    setBusy("etapa");
    try {
      const dados = { ...(selecionada.dados || {}), ...detalhe, motivoCancelamento: motivo.trim() };
      await salvarMulta(selecionada, dados, "Cancelada", { etapa: "Cancelada" }, {
        acao: "Cancelar multa",
        detalhe: `AIT ${dados.ait || ""} · placa ${dados.placa || ""} · motivo: ${motivo.trim() || "não informado"}`,
      });
      setMensagem("Multa cancelada.");
    } catch (e) {
      setErro(e.message || "Não foi possível cancelar.");
    } finally {
      setBusy("");
    }
  }

  // ---------- Lista / KPIs ----------
  const visiveis = multas.filter((m) => {
    const d = m.dados || {};
    if (filtroEtapa && etapaDe(m) !== filtroEtapa) return false;
    if (filtroPrazo) {
      const dias = m.dados?.prazo ? (new Date(m.dados.prazo) - Date.now()) / 86400000 : null;
      if (filtroPrazo === "vencido" && !(dias !== null && dias < 0)) return false;
      if (filtroPrazo === "7dias" && !(dias !== null && dias >= 0 && dias <= 7)) return false;
      if (filtroPrazo === "semCondutor" && (m.dados?.condutorId || m.dados?.condutor)) return false;
    }
    if (!busca) return true;
    const termo = norm(busca);
    return [d.ait, d.placa, d.condutor, d.matricula, d.protocolo, d.unidade, d.gerencia, d.regiao, d.orgao, d.locadora, d.gravidade, d.municipio, etapaDe(m)].some((v) => norm(v).includes(termo));
  });
  const emAberto = multas.filter((m) => !["Concluída", "Cancelada"].includes(etapaDe(m)));
  const kpis = [
    ["Recebidas / em identificação", multas.filter((m) => ["Recebida", "Infrator identificado"].includes(etapaDe(m))).length, BellRing],
    ["Aguardando assinaturas", multas.filter((m) => etapaDe(m) === "Coletando assinaturas").length, PenLine],
    ["Prazo de apresentação vencendo/vencido", multas.filter((m) => alertaPrazo(m)).length, AlertTriangle],
    ["Aguardando boleto", multas.filter((m) => ["Enviada ao RH", "Aguardando boleto"].includes(etapaDe(m))).length, ReceiptText],
    ["Aguardando desconto do RH", multas.filter((m) => etapaDe(m) === "Paga pelo financeiro").length, Wallet],
    ["Concluídas", multas.filter((m) => etapaDe(m) === "Concluída").length, CheckCircle2],
    ["Valor líquido em aberto", moeda(emAberto.reduce((s, m) => s + numero(m.dados?.valorComDesconto ?? m.dados?.valorBoleto ?? m.dados?.valor), 0)), Landmark],
  ];

  const condutoresFiltrados = buscaCondutor.trim().length >= 3
    ? condutores
        .filter((c) => norm(nomeCondutor(c) + " " + matriculaCondutor(c)).includes(norm(buscaCondutor)))
        .slice(0, 12)
    : [];

  const blocoIdentificacao = (dadosAtual, alvo) => (
    <div className="panel" style={{ padding: 16, display: "grid", gap: 10 }}>
      <h4 style={{ margin: 0, display: "flex", gap: 8, alignItems: "center" }}>
        <UserSearch size={16} /> Identificação do infrator
      </h4>
      {dadosAtual.condutor ? (
        <p style={{ margin: 0 }}>
          <b>{dadosAtual.condutor}</b> · matrícula {dadosAtual.matricula || "—"} · origem{" "}
          {dadosAtual.origemIdentificacao || "—"}
          {dadosAtual.dataIdentificacao ? ` · ${fmtData(dadosAtual.dataIdentificacao)}` : ""}
          <br />
          <small>{dadosAtual.evidenciasIdentificacao || "Sem evidências registradas."}</small>
          <br />
          <small>O infrator vê esta multa no app pela matrícula {dadosAtual.matricula || "—"}.</small>
        </p>
      ) : (
        <p style={{ margin: 0 }}>Infrator ainda não identificado — a multa não avança sem isso.</p>
      )}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="outline-btn" disabled={!canEdit || busy === "identificar"}
          onClick={() => identificarAutomatico(dadosAtual)}>
          {busy === "identificar" ? "Buscando evidências…" : "Identificar automaticamente (Cobli + sistema)"}
        </button>
        {dadosAtual.condutor ? (
          <button type="button" className="outline-btn" disabled={!canEdit}
            onClick={() => {
              const limpo = { condutor: "", condutorId: "", matricula: "",
                origemIdentificacao: "", evidenciasIdentificacao: "" };
              if (alvo === "draft") setDraft((a) => ({ ...a, ...limpo }));
              else setDetalhe((a) => ({ ...a, ...limpo }));
              setMensagem("Infrator apagado. Busque outro condutor abaixo ou identifique automaticamente.");
            }}>
            Apagar infrator e inserir outro
          </button>
        ) : null}
      </div>
      {candidatos && candidatos.length > 0 && (
        <div style={{ display: "grid", gap: 8 }}>
          <b>Sugestões do sistema (confirme ou corrija abaixo):</b>
          {candidatos.map((c) => (
            <div key={c.driverId || c.matricula} style={{ border: "1px solid #d5dee9", borderRadius: 8, padding: 10 }}>
              <b>{c.nome || "Condutor"}</b> · matrícula {c.matricula} · força da evidência {c.pontos}
              <ul style={{ margin: "6px 0" }}>
                {c.evidencias.map((e, i) => <li key={i}>{e}</li>)}
              </ul>
              <button type="button" className="solid-btn" disabled={!canEdit}
                onClick={() => confirmarCandidato(c, alvo)}>
                Confirmar este infrator
              </button>
            </div>
          ))}
        </div>
      )}
      <label style={campo}>
        <span>Corrigir / identificar manualmente (nome ou matrícula)</span>
        <input value={buscaCondutor} onChange={(e) => setBuscaCondutor(e.target.value)}
          placeholder="Digite ao menos 3 caracteres" />
      </label>
      {condutoresFiltrados.map((c) => (
        <button key={c.id} type="button" className="outline-btn" disabled={!canEdit}
          onClick={() => confirmarManual(c, alvo)}>
          {nomeCondutor(c)} · matrícula {matriculaCondutor(c)}
        </button>
      ))}
    </div>
  );

  const etapaAtual = selecionada ? etapaDe(selecionada) : null;
  const proximaEtapa =
    etapaAtual && ETAPAS.includes(etapaAtual) && ETAPAS.indexOf(etapaAtual) < ETAPAS.length - 1
      ? ETAPAS[ETAPAS.indexOf(etapaAtual) + 1]
      : null;
  const faltasProxima = selecionada && proximaEtapa
    ? pendenciasParaEtapa({ ...(selecionada.dados || {}), ...detalhe }, proximaEtapa)
    : [];

  const centrosCustoConhecidos = [...new Set([
    ...multas.map((m) => m.dados?.centroCusto),
    ...veiculos.map((v) => v.centroCusto),
  ].map((v) => String(v || "").trim()).filter(Boolean))].sort();
  const rotuloVeiculo = (v) =>
    [placaDe(v), v.modelo, v.status, v.prefixo ? "Frota " + v.prefixo : "", v.centroCusto]
      .filter(Boolean).join(" | ");
  const veiculoDraft = veiculos.find((v) => placaDe(v) === placaNorm(draft.placa));
  const valoresDraft = calcularValores(draft);
  const valoresDetalhe = calcularValores(detalhe);

  // Perfis do detalhe, calculados sobre os registros carregados.
  const dadosSel = selecionada?.dados || {};
  const condutorCadastro = condutores.find(
    (c) => (dadosSel.condutorId && c.id === dadosSel.condutorId) ||
      (dadosSel.matricula && matriculaCondutor(c) === String(dadosSel.matricula))
  );
  const multasDoCondutor = dadosSel.condutorId || dadosSel.matricula
    ? multas.filter((m) =>
        (dadosSel.condutorId && m.dados?.condutorId === dadosSel.condutorId) ||
        (dadosSel.matricula && String(m.dados?.matricula || "") === String(dadosSel.matricula)))
    : [];
  const pontosDoCondutor = multasDoCondutor
    .filter((m) => etapaDe(m) !== "Cancelada")
    .reduce((s, m) => s + numero(m.dados?.pontos), 0);
  const veiculoCadastro = veiculos.find((v) => placaDe(v) === placaNorm(dadosSel.placa));
  const multasDaPlaca = dadosSel.placa
    ? multas.filter((m) => placaNorm(m.dados?.placa) === placaNorm(dadosSel.placa))
    : [];
  const recusaGerada =
    detalhe.termoGerado?.tipo === "recusa_nic" || Boolean(detalhe.documentos?.termo_gerado_recusa?.path);
  const sinalPrazo = (() => {
    const alerta = selecionada ? alertaPrazo(selecionada) : null;
    if (!selecionada) return null;
    if (alerta?.nivel === "vencido") return { cor: "#b3261e", texto: alerta.texto };
    if (alerta) return { cor: "#e6a817", texto: alerta.texto };
    if (dadosSel.escolhaCondutor === "recusa_nic") return { cor: "#2e7d32", texto: "Recusa de indicação — sem apresentação ao órgão" };
    if (String(dadosSel.apresentado || "").toUpperCase() === "SIM") return { cor: "#2e7d32", texto: "Condutor apresentado ao órgão" };
    return { cor: "#2e7d32", texto: "Prazo de apresentação em dia" };
  })();

  return (
    <section className="fleet-page">
      <div className="fleet-toolbar">
        <div>
          <span className="fleet-kicker"><ClipboardList size={15} /> GESTÃO DE ATIVOS · MULTAS</span>
          <h2>Multas</h2>
          <p>Recebimento, identificação do infrator, assinaturas, RH, boleto, pagamento e desconto — com travas de documentos em cada etapa.</p>
        </div>
        <button type="button" className="solid-btn" disabled={!canEdit} onClick={novaMulta}>
          <CarFront size={15} /> Receber nova multa
        </button>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "12px 0" }}>
        {[["lista", "Multas e etapas"], ["nova", editandoId ? "Editar multa" : "Receber multa"], ["painel", "Indicadores"], ["importar", "Importar em massa"]].map(([id, rotulo]) => (
          <button key={id} type="button" className={aba === id ? "solid-btn" : "outline-btn"}
            onClick={() => (id === "nova" && aba !== "nova" ? novaMulta() : setAba(id))}>
            {rotulo}
          </button>
        ))}
      </div>

      {mensagem && <p className="feedback" role="status">{mensagem}</p>}
      {erro && <p className="feedback" role="alert" style={{ color: "#b3261e" }}>{erro}</p>}
      {!canEdit && <p className="permission-note">Entre com uma conta autorizada para registrar e conduzir multas.</p>}

      {aba === "painel" && <FineDashboard records={multas} onFilter={(v) => { setBusca(String(v || "")); setAba("lista"); }} />}
      {aba === "importar" && <FineBulkImport canEdit={canEdit} user={user} onRefresh={onRefresh} />}

      {aba === "nova" && (
        <form className="panel multa-form" style={{ padding: 18, display: "grid", gap: 14 }} onSubmit={salvarRecebimento}>
          <h3 style={{ margin: 0 }}>{editandoId ? "Editar multa" : "Recebimento da multa"}</h3>

          <h4 style={{ margin: "6px 0 0" }}>Informação</h4>
          <div style={grade}>
            <label style={campo}><span>Placa* (digite para buscar)</span>
              <input list="multas-veiculos" disabled={!masterReady} value={draft.placa || ""}
                placeholder="Digite caracteres da placa"
                onChange={(e) => setCampo("placa", e.target.value.toUpperCase())} />
              <datalist id="multas-veiculos">
                {veiculos.map((v) => (
                  <option key={v.id} value={placaDe(v)} label={rotuloVeiculo(v)} />
                ))}
              </datalist>
              {veiculoDraft
                ? <small>{rotuloVeiculo(veiculoDraft)}</small>
                : draft.placa ? <small>Escolha uma placa cadastrada na lista.</small> : null}
            </label>
            <label style={campo}><span>Unidade</span>
              <input value={draft.unidade || ""} onChange={(e) => setCampo("unidade", e.target.value)} />
            </label>
            <label style={campo}><span>Centro de custo</span>
              <input list="multas-centros-custo" value={draft.centroCusto || ""}
                onChange={(e) => setCampo("centroCusto", e.target.value)} />
              <datalist id="multas-centros-custo">
                {centrosCustoConhecidos.map((cc) => <option key={cc} value={cc} />)}
              </datalist>
            </label>
          </div>
          <label style={campo}><span>Anotação inicial</span>
            <textarea rows={2} value={draft.anotacaoInicial || ""}
              placeholder="Ao escolher o código da infração, sugerimos código - descrição"
              onChange={(e) => setCampo("anotacaoInicial", e.target.value)} />
          </label>

          <h4 style={{ margin: "6px 0 0" }}>Dados Infração Trânsito</h4>
          <div style={grade}>
            <label style={campo}><span>Tipo infração</span>
              <select value={draft.tipoInfracao || "NOTIFICAÇÃO"} onChange={(e) => setCampo("tipoInfracao", e.target.value)}>
                <option>NOTIFICAÇÃO</option><option>MULTA</option><option>MULTA FORA DO PRAZO</option><option>AGRAVO</option><option>NIC</option><option>OUTRA</option>
              </select>
            </label>
            <label style={campo}><span>Número auto infração (AIT)*</span>
              <input value={draft.ait || ""} disabled={Boolean(editandoId)} onChange={(e) => setCampo("ait", e.target.value)} />
            </label>
            <label style={campo}><span>Data da infração*</span>
              <input type="date" value={String(draft.dataInfracao || "").slice(0, 10)} onChange={(e) => setCampo("dataInfracao", e.target.value)} />
            </label>
            <label style={campo}><span>Hora da infração*</span>
              <input type="time" value={draft.horaInfracao || ""} onChange={(e) => setCampo("horaInfracao", e.target.value)} />
            </label>
            <label style={campo}><span>Data limite apresentar condutor*</span>
              <input type="date" value={String(draft.prazo || "").slice(0, 10)} onChange={(e) => setCampo("prazo", e.target.value)} />
              {draft.prazo ? (() => {
                const dias = Math.ceil((new Date(draft.prazo) - Date.now()) / 86400000);
                return dias < 0
                  ? <small style={{ color: "#ef4444", fontWeight: 800 }}>Prazo vencido há {Math.abs(dias)} dia(s)</small>
                  : dias <= 7
                    ? <small style={{ color: "#f59e0b", fontWeight: 800 }}>Vence em {dias} dia(s)</small>
                    : <small style={{ color: "#22c55e", fontWeight: 700 }}>✓ {dias} dias restantes</small>;
              })() : null}
            </label>
            <label style={campo}><span>Expedido em</span>
              <input type="date" value={String(draft.expedidoEm || "").slice(0, 10)} onChange={(e) => setCampo("expedidoEm", e.target.value)} />
            </label>
            <label style={campo}><span>Recebido em</span>
              <input type="date" value={String(draft.recebidoEm || "").slice(0, 10)} onChange={(e) => setCampo("recebidoEm", e.target.value)} />
            </label>
            <label style={campo}><span>Data recebimento multa</span>
              <input type="date" value={String(draft.dataRecebimentoMulta || "").slice(0, 10)} onChange={(e) => setCampo("dataRecebimentoMulta", e.target.value)} />
            </label>
            <label style={campo}><span>Data vencimento multa</span>
              <input type="date" value={String(draft.dataVencimentoMulta || "").slice(0, 10)} onChange={(e) => setCampo("dataVencimentoMulta", e.target.value)} />
            </label>
            <label style={campo}><span>Código | Infração*</span>
              <input list="multas-codigos" value={draft.codigo || ""}
                disabled={!draft.dataInfracao}
                placeholder={draft.dataInfracao ? "Ex.: 74550" : "Informe a data da infração para carregar a lista"}
                onChange={(e) => setCampo("codigo", e.target.value)} />
              {!draft.dataInfracao ? <small style={{ color: "#f59e0b", fontWeight: 700 }}>
                Informe a data da infração para carregar a lista de códigos CTB.</small> : null}
              <datalist id="multas-codigos">
                {Object.entries(fineCatalog).map(([codigo, item]) => (
                  <option key={codigo} value={codigo} label={`${codigo} | ${item.descricao}`} />
                ))}
              </datalist>
            </label>
            <label style={campo}><span>Descrição da infração</span>
              <input value={draft.descricao || ""} onChange={(e) => setCampo("descricao", e.target.value)} />
            </label>
            <label style={campo}><span>Pontuação</span>
              <input type="number" step="1" min="0" value={draft.pontos ?? ""}
                placeholder="Automática pelo código"
                onChange={(e) => setCampo("pontos", e.target.value)} />
            </label>
            <label style={campo}><span>Gravidade</span>
              <input value={draft.gravidade || ""} disabled
                placeholder="Automática pelo código" />
              <datalist id="multas-gravidades">
                {["Leve", "Média", "Grave", "Gravíssima", "Não aplicável"].map((g) => <option key={g} value={g} />)}
              </datalist>
            </label>
          </div>

          <h4 style={{ margin: "6px 0 0" }}>Valores</h4>
          <div style={grade}>
            <label style={campo}><span>Valor (R$)</span>
              <input type="number" step="any" value={draft.valor || ""} onChange={(e) => setCampo("valor", e.target.value)} />
            </label>
            <label style={campo}><span>Desconto SNE</span>
              <select value={draft.descontoSne || "20"} onChange={(e) => {
                setCampo("descontoSne", e.target.value);
                const v = Number(draft.valor) || 0;
                if (v) setCampo("valorComDesconto", (v * (1 - Number(e.target.value) / 100)).toFixed(2));
              }}>
                <option value="0">Sem desconto</option>
                <option value="20">20% (pagamento antecipado)</option>
                <option value="40">40% (SNE)</option>
              </select>
            </label>
            <label style={campo}><span>Valor c/ desconto (R$)</span>
              <input type="number" step="any" value={draft.valorComDesconto ?? ""}
                placeholder={String(valoresDraft.valorComDesconto)}
                onChange={(e) => setCampo("valorComDesconto", e.target.value)} />
            </label>
            <label style={campo}><span>Taxa administrativa (R$)</span>
              <input type="number" step="any" value={draft.taxaAdministrativa || ""} onChange={(e) => setCampo("taxaAdministrativa", e.target.value)} />
            </label>
            <label style={campo}><span>Juros (R$)</span>
              <input type="number" step="any" value={draft.juros || ""} onChange={(e) => setCampo("juros", e.target.value)} />
            </label>
            <label style={campo}><span>Valor total (c/ desconto + taxa + juros)</span>
              <input readOnly value={moeda(valoresDraft.valorTotal)} />
            </label>
            <label style={campo}><span>Valor total funcionário (R$)</span>
              <input type="number" step="any" value={draft.valorTotalFuncionario ?? ""}
                placeholder={String(valoresDraft.valorTotal)}
                onChange={(e) => setCampo("valorTotalFuncionario", e.target.value)} />
            </label>
          </div>

          <h4 style={{ margin: "6px 0 0" }}>Órgão autuador e local</h4>
          <div style={grade}>
            <label style={campo}><span>Órgão autuador (código | nome)</span>
              <input list="multas-orgaos" value={draft.orgao || ""} placeholder="Ex.: 126200 | DER-SP"
                onChange={(e) => setCampo("orgao", e.target.value)} />
              <datalist id="multas-orgaos">
                {[...new Set([
                  ...(draft.municipio ? [`Prefeitura de ${String(draft.municipio).split(" - ")[0]}`] : []),
                  ...records.map((r) => r.dados?.orgao).filter(Boolean),
                  ...ORGAOS_AUTUADORES,
                ])].map((o) => <option key={o} value={o} />)}
              </datalist>
              <small>Não achou? Digite o órgão novo (ex.: Prefeitura de Bauru) e salve a multa — ele passa a aparecer nas sugestões das próximas.</small>
            </label>
            <label style={campo}><span>CNPJ do órgão</span>
              <input value={draft.cnpjOrgao || ""} placeholder="00.000.000/0000-00" inputMode="numeric"
                onChange={(e) => {
                  const d = e.target.value.replace(/\D/g, "").slice(0, 14);
                  const m = d.replace(/^(\d{2})(\d)/, "$1.$2")
                    .replace(/^(\d{2}\.\d{3})(\d)/, "$1.$2")
                    .replace(/^(\d{2}\.\d{3}\.\d{3})(\d)/, "$1/$2")
                    .replace(/^(\d{2}\.\d{3}\.\d{3}\/\d{4})(\d)/, "$1-$2");
                  setCampo("cnpjOrgao", m);
                }} />
            </label>
            <label style={campo}><span>Limite regulamento (km/h)</span>
              <input type="number" step="any" value={draft.limite || ""} onChange={(e) => setCampo("limite", e.target.value)} />
            </label>
            <label style={campo}><span>Medição realizada (km/h)</span>
              <input type="number" step="any" value={draft.medicao || ""} onChange={(e) => setCampo("medicao", e.target.value)} />
            </label>
            <label style={campo}><span>Valor considerado (km/h)</span>
              <input type="number" step="any" value={draft.considerado || ""} onChange={(e) => setCampo("considerado", e.target.value)} />
            </label>
            <label style={campo}><span>Local ocorrência</span>
              <input value={draft.local || ""} onChange={(e) => setCampo("local", e.target.value)} />
            </label>
            <label style={campo}><span>Município / UF (digite para buscar)</span>
              <input value={draft.municipio || ""} list="municipios-ibge"
                placeholder="Ex.: São Carlos - SP"
                onChange={(e) => setCampo("municipio", e.target.value)} />
              <datalist id="municipios-ibge">
                {municipios.map((m) => <option key={m} value={m} />)}
              </datalist>
            </label>
            <label style={campo}><span>Veículo da locadora?</span>
              <select value={draft.veiculoLocadora || "Não"} onChange={(e) => setCampo("veiculoLocadora", e.target.value)}>
                <option>Não</option><option>Sim</option>
              </select>
            </label>
            {draft.veiculoLocadora === "Sim" && (
              <label style={campo}><span>Nome da locadora*</span>
                <input value={draft.locadora || ""} onChange={(e) => setCampo("locadora", e.target.value)} />
              </label>
            )}
            <label style={campo}><span>Canal</span>
              <select value={draft.canal || "Portal"} onChange={(e) => setCampo("canal", e.target.value)}>
                <option>Portal</option><option>Fora do portal</option>
              </select>
            </label>
            <label style={campo}><span>Escolha do condutor</span>
              <select value={draft.escolhaCondutor || "indicacao"} onChange={(e) => setCampo("escolhaCondutor", e.target.value)}>
                <option value="indicacao">Indicar ao órgão + desconto em folha</option>
                <option value="recusa_nic">Recusa de indicação — pontos fora da CNH, aceita pagar a NIC</option>
              </select>
            </label>
            {draft.escolhaCondutor === "recusa_nic" && (
              <label style={campo}><span>Valor estimado da NIC (R$)</span>
                <input type="number" step="any" value={draft.valorNic || ""} placeholder={draft.valor || "Igual ao valor da multa"}
                  onChange={(e) => setCampo("valorNic", e.target.value)} />
              </label>
            )}
          </div>
          <small>
            Ao registrar, a multa ganha protocolo automático. Já com o infrator identificado, o termo é
            gerado automaticamente com nome e dados do cadastro dele: termo de desconto (indicação) ou
            termo de recusa com aceite da NIC.
          </small>
          {blocoIdentificacao(draft, "draft")}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="submit" className="solid-btn" disabled={!canEdit || busy === "salvar"}>
              {busy === "salvar" ? "Salvando…" : editandoId ? "Salvar alterações" : "Registrar recebimento"}
            </button>
            <button type="button" className="outline-btn" onClick={() => setAba("lista")}>Voltar à lista</button>
          </div>
          <small>Após registrar, anexe a notificação no detalhe da multa: sem notificação e sem infrator identificado ela não avança de etapa.</small>
        </form>
      )}

      {aba === "lista" && (
        <>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
            {kpis.map(([rotulo, valor, Icone]) => (
              <article key={rotulo} className="panel" style={{ padding: 14, minWidth: 160, flex: "1 1 160px" }}>
                <small style={{ display: "flex", gap: 6, alignItems: "center" }}><Icone size={14} /> {rotulo}</small>
                <strong style={{ fontSize: 22 }}>{valor}</strong>
              </article>
            ))}
          </div>

          {(() => {
            const abertas = multas.filter((m) => !["Concluída", "Cancelada"].includes(etapaDe(m)));
            const em7 = abertas.filter((m) => {
              const p = m.dados?.prazo ? (new Date(m.dados.prazo) - Date.now()) / 86400000 : 99;
              return p >= 0 && p <= 7;
            });
            const semCondutor = abertas.filter((m) => !m.dados?.condutorId && !m.dados?.condutor);
            const riscoNic = em7.filter((m) => !m.dados?.condutorId && !m.dados?.condutor);
            const valorAberto = abertas.reduce((s, m) => s + (Number(m.dados?.valorTotal || m.dados?.valor) || 0), 0);
            const economia = multas.reduce((s, m) => s + Math.max(0, (Number(m.dados?.valor) || 0) - (Number(m.dados?.valorComDesconto ?? m.dados?.valor) || 0)), 0);
            const cards = [
              ["Notificações abertas", abertas.length, "#38bdf8"],
              ["Prazos críticos (7 dias)", em7.length, "#f59e0b"],
              ["Valor total em aberto", moeda(valorAberto), "#f472b6"],
              ["Economia com descontos", moeda(economia), "#4ade80"],
              ["Sem condutor identificado", semCondutor.length, "#f87171"],
            ];
            return <>
              {riscoNic.length > 0 && (
                <div style={{ background: "#450a0a", border: "2px solid #ef4444", borderRadius: 16, padding: 16, marginBottom: 12, color: "#fecaca", fontWeight: 700 }}>
                  RISCO DE MULTA NIC: {riscoNic.length} notificação(ões) sem condutor identificado e com menos de 7 dias para o limite de apresentação: {riscoNic.map((m) => `${m.dados?.placa || "—"} (AIT ${m.dados?.ait || "—"}, limite ${fmtData(m.dados?.prazo)})`).join(" · ")}
                </div>
              )}
            </>;
          })()}

          {(() => {
            const agrupar = (fn) => {
              const mapa = {};
              for (const m of multas) {
                const chave = fn(m) || "Sem informação";
                mapa[chave] = mapa[chave] || { chave, qtd: 0, bruto: 0, liquido: 0 };
                mapa[chave].qtd += 1;
                mapa[chave].bruto += numero(m.dados?.valor);
                mapa[chave].liquido += numero(m.dados?.valorComDesconto ?? m.dados?.valor);
              }
              return Object.values(mapa).sort((a, b) => b.liquido - a.liquido).slice(0, 8);
            };
            const blocos = [
              ["Por gerência/unidade", agrupar((m) => m.dados?.gerencia || m.dados?.unidade)],
              ["Por região/base", agrupar((m) => m.dados?.regiao || m.dados?.base || m.dados?.municipio)],
              ["Por locadora", agrupar((m) => m.dados?.veiculoLocadora === "Sim" ? m.dados?.locadora : "Próprio")],
              ["Por etapa", agrupar((m) => etapaDe(m))],
              ["Por órgão autuador", agrupar((m) => m.dados?.orgao)],
              ["Por gravidade", agrupar((m) => m.dados?.gravidade)],
            ];
            const totalBruto = multas.reduce((s, m) => s + numero(m.dados?.valor), 0);
            const totalLiquido = multas.reduce((s, m) => s + numero(m.dados?.valorComDesconto ?? m.dados?.valor), 0);
            return (
              <div className="panel" style={{ padding: 16, display: "grid", gap: 14, marginBottom: 12 }}>
                <h3 style={{ margin: 0 }}>Dashboard de multas — {multas.length} infrações ·
                  bruto {moeda(totalBruto)} · líquido com desconto {moeda(totalLiquido)} ·
                  economia {moeda(totalBruto - totalLiquido)}</h3>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 14 }}>
                  {blocos.map(([titulo, linhas]) => (
                    <div key={titulo} style={{ background: "#0B1120", borderRadius: 16, padding: 14, color: "#e5edff" }}>
                      <strong style={{ color: "#FACC15" }}>{titulo}</strong>
                      {linhas.map((l) => (
                        <button key={l.chave} type="button"
                          style={{ display: "flex", justifyContent: "space-between", width: "100%",
                            background: "transparent", border: 0, color: "inherit", cursor: "pointer",
                            padding: "7px 0", borderBottom: "1px solid #1e293b", textAlign: "left" }}
                          onClick={() => setBusca(l.chave === "Sem informação" ? "" : l.chave)}>
                          <span>{l.chave} ({l.qtd})</span><strong>{moeda(l.liquido)}</strong>
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
                <small>Clique numa linha para filtrar a fila abaixo por aquele grupo.</small>
              </div>
            );
          })()}

          <div className="panel" style={{ padding: 16, display: "grid", gap: 12 }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              {[["", "Todas"], ["vencido", "Vencidos"], ["7dias", "≤ 7 dias"], ["semCondutor", "Sem condutor"]].map(([v, rotulo]) => (
                <button key={rotulo} type="button"
                  className={filtroPrazo === v ? "solid-btn" : "outline-btn"}
                  style={{ borderRadius: 999 }}
                  onClick={() => setFiltroPrazo(v)}>{rotulo}</button>
              ))}
              <label style={{ ...campo, flex: "1 1 240px" }}>
                <span><Search size={13} /> Buscar AIT, placa, condutor ou matrícula</span>
                <input value={busca} onChange={(e) => setBusca(e.target.value)} />
              </label>
              <button type="button" className="outline-btn" onClick={() => {
                const linhas = [["Protocolo","Placa","AIT","Etapa","Condutor","Matrícula","Prazo","Valor"],
                  ...visiveis.map((m) => { const d = m.dados || {}; return [d.protocolo||"", d.placa||"", d.ait||"", etapaDe(m), d.condutor||"", d.matricula||"", d.prazo||"", d.valorTotal||d.valor||""]; })];
                const csv = linhas.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\n");
                const a = document.createElement("a");
                a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
                a.download = "infracoes.csv"; a.click(); URL.revokeObjectURL(a.href);
              }}>Exportar Excel/CSV</button>
              <label style={campo}>
                <span>Prazo de indicação</span>
                <select value={filtroPrazo} onChange={(e) => setFiltroPrazo(e.target.value)}>
                  <option value="">Todos</option>
                  <option value="vencido">Prazo vencido</option>
                  <option value="7dias">Vence em até 7 dias</option>
                  <option value="semCondutor">Sem condutor identificado</option>
                </select>
              </label>
              <label style={campo}>
                <span>Etapa</span>
                <select value={filtroEtapa} onChange={(e) => setFiltroEtapa(e.target.value)}>
                  <option value="">Todas</option>
                  {[...ETAPAS, "Cancelada"].map((e) => <option key={e}>{e}</option>)}
                </select>
              </label>
            </div>
            {visiveis.length === 0 && <p>Nenhuma multa encontrada. Receba uma nova multa ou importe em massa.</p>}
            <div style={{ display: "grid", gap: 8 }}>
              {visiveis.map((m) => {
                const d = m.dados || {};
                const alerta = alertaPrazo(m);
                return (
                  <button key={m.id} type="button" className="outline-btn" style={{ textAlign: "left", display: "grid", gap: 2 }}
                    onClick={() => setSelecionadaId(m.id === selecionadaId ? null : m.id)}>
                    <span><b>{d.placa || "—"}</b> · AIT {d.ait || "—"}{d.protocolo ? ` · protocolo ${d.protocolo}` : ""} · {fmtDataHora(dataHoraInfracao(d))} · {moeda(d.valorBoleto || d.valor)}</span>
                    <span>{etapaDe(m)} · infrator: {d.condutor ? `${d.condutor} (matrícula ${d.matricula || "—"})` : "não identificado"} · prazo apresentação {fmtData(d.prazo)}{d.escolhaCondutor === "recusa_nic" ? " · Recusa de indicação — NIC" : ""}</span>
                    <span style={{ display: "flex", gap: 8 }}>
                      <span role="button" tabIndex={0} style={{ color: "#2563eb", fontWeight: 800 }}
                        onClick={(e) => { e.stopPropagation(); editarMulta(m); }}>Abrir e editar</span>
                      {" · "}
                      <span role="button" tabIndex={0} style={{ cursor: "pointer", fontWeight: 800 }}
                        onClick={(e) => { e.stopPropagation();
                          window.history.pushState({}, "", `/farol/checklist/multas/${encodeURIComponent(m.dados?.ait || "")}`);
                          window.dispatchEvent(new window.PopStateEvent("popstate")); }}>Página da multa</span>
                      <span role="button" tabIndex={0} style={{ color: "#0d9488", fontWeight: 700 }}
                        onClick={(e) => { e.stopPropagation(); navigator.clipboard?.writeText(d.protocolo || ""); }}>Protocolo</span>
                      <span role="button" tabIndex={0} style={{ color: "#0d9488", fontWeight: 700 }}
                        onClick={(e) => { e.stopPropagation(); navigator.clipboard?.writeText(d.placa || ""); }}>Placa</span>
                      {(() => { const dias = d.prazo ? Math.ceil((new Date(d.prazo) - Date.now()) / 86400000) : null;
                        if (dias === null || ["Concluída","Cancelada"].includes(etapaDe(m))) return null;
                        const [cor, rot] = dias < 0 ? ["#ef4444", "SLA vencido"] : dias <= 5 ? ["#f59e0b", `SLA ${dias}d`] : ["#22c55e", "SLA no prazo"];
                        return <span style={{ background: cor, color: "#fff", borderRadius: 999, padding: "2px 10px", fontSize: 12, fontWeight: 800 }}>{rot}</span>; })()}
                    </span>
                    {alerta && (
                      <span style={{ color: alerta.nivel === "vencido" ? "#b3261e" : "#9a6a00", fontWeight: 600 }}>
                        <AlertTriangle size={13} /> {alerta.texto}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {selecionada && (
            <div className="panel" style={{ padding: 18, display: "grid", gap: 14, marginTop: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap",
                position: "sticky", top: 0, zIndex: 5, background: "#0B1120", color: "#fff",
                borderRadius: 14, padding: "12px 16px" }}>
                <h3 style={{ margin: 0 }}>
                  {selecionada.dados?.placa} · AIT {selecionada.dados?.ait} · {etapaAtual}
                  {selecionada.dados?.prazo ? ` · prazo ${fmtData(selecionada.dados.prazo)} (${Math.ceil((new Date(selecionada.dados.prazo) - Date.now()) / 86400000)} dias)` : ""}
                </h3>
                <div style={{ display: "flex", gap: 8 }}>
                  <button type="button" className="outline-btn" disabled={!canEdit} onClick={() => editarMulta(selecionada)}>Editar dados</button>
                  {etapaAtual !== "Cancelada" && etapaAtual !== "Concluída" && (
                    <button type="button" className="outline-btn" disabled={!canEdit || busy === "etapa"} onClick={cancelarMulta}>Cancelar multa</button>
                  )}
                </div>
              </div>

              <ol style={{ display: "flex", gap: 6, flexWrap: "wrap", listStyle: "none", padding: 0, margin: 0 }}>
                {ETAPAS.map((etapa, i) => {
                  const idxAtual = ETAPAS.indexOf(etapaAtual);
                  const feita = idxAtual >= 0 && i < idxAtual;
                  const atual = etapa === etapaAtual;
                  return (
                    <li key={etapa} style={{
                      padding: "4px 10px", borderRadius: 999, fontSize: 12,
                      border: "1px solid " + (atual ? "#0b5cad" : "#d5dee9"),
                      background: atual ? "#0b5cad" : feita ? "#e3f2e7" : "transparent",
                      color: atual ? "#fff" : "inherit", fontWeight: atual ? 700 : 400,
                    }}>
                      {feita ? "✓ " : ""}{etapa}
                    </li>
                  );
                })}
              </ol>

              <div style={{ background: "#0b1533", borderRadius: 16, padding: 16, color: "#e8efff" }}>
                <b style={{ color: "#7cc4ff" }}>Arquivos que destravam cada etapa</b>
                <div style={{ display: "grid", gap: 6, marginTop: 10 }}>
                  {DOCUMENTOS.filter(([tipo, , obrig, opcional]) => !opcional && (obrig(dadosSel) || temDoc(dadosSel, tipo))).map(([tipo, rotulo]) => {
                    const tem = temDoc(dadosSel, tipo);
                    return <span key={tipo} style={{ fontWeight: 600, color: tem ? "#4ade80" : "#fbbf24" }}>
                      {tem ? "✅" : "⏳"} {rotulo}{tem ? "" : " — pendente, trava a evolução"}
                    </span>;
                  })}
                </div>
                {proximaEtapa
                  ? <small style={{ display: "block", marginTop: 10, color: faltasProxima.length ? "#fca5a5" : "#4ade80", fontWeight: 700 }}>
                      {faltasProxima.length
                        ? `Para avançar para “${proximaEtapa}” falta: ${faltasProxima.join("; ")}.`
                        : `Tudo certo para avançar para “${proximaEtapa}”.`}
                    </small>
                  : null}
              </div>

              <p style={{ margin: 0 }}>
                Infração {fmtDataHora(dataHoraInfracao(selecionada.dados))} · código {selecionada.dados?.codigo || "—"}
                {selecionada.dados?.descricao ? " · " + selecionada.dados.descricao : ""}
                {selecionada.dados?.gravidade ? ` · ${selecionada.dados.gravidade}` : ""}
                {selecionada.dados?.pontos ? ` · ${selecionada.dados.pontos} pontos` : ""}
                <br />
                Órgão {selecionada.dados?.orgao || "—"} · {selecionada.dados?.local || ""} {selecionada.dados?.municipio || ""}
                {selecionada.dados?.medicao ? ` · velocidade medida ${selecionada.dados.medicao} km/h, regulamentada ${selecionada.dados.limite || "—"} km/h, considerada ${selecionada.dados.considerado || "—"} km/h` : ""}
                <br />
                Valor {moeda(selecionada.dados?.valor)} · veículo {selecionada.dados?.veiculoLocadora === "Sim" ? `da locadora ${selecionada.dados?.locadora || ""}` : "próprio"} · canal {selecionada.dados?.canal || "—"}
              </p>

              <div style={{ display: "grid", gap: 4 }}>
                <span>
                  Protocolo <b>{dadosSel.protocolo || "—"}</b> · Id {selecionada.id} · Unidade {dadosSel.unidade || "—"}
                  {" "}· Centro de custo {dadosSel.centroCusto || "—"} · Abertura {fmtDataHora(dadosSel.dataAbertura || selecionada.criadoEm)}
                  {dadosSel.abertoPor ? ` por ${dadosSel.abertoPor}` : ""}
                </span>
                {sinalPrazo && (
                  <span style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 600 }}>
                    <span aria-hidden style={{ width: 12, height: 12, borderRadius: 999, background: sinalPrazo.cor, display: "inline-block" }} />
                    {sinalPrazo.texto} · limite apresentar condutor {fmtData(dadosSel.prazo)}
                  </span>
                )}
                <label style={{ ...campo, maxWidth: 320 }}><span>Data limite apresentar locadora</span>
                  <input type="date" value={String(detalhe.prazoLocadora || detalhe.prazo || "").slice(0, 10)}
                    onChange={(e) => setDetalheCampo("prazoLocadora", e.target.value)} />
                </label>
                {dadosSel.anotacaoInicial && <small>Anotação inicial: {dadosSel.anotacaoInicial}</small>}
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 12 }}>
                <div className="panel" style={{ padding: 16, display: "grid", gap: 4 }}>
                  <h4 style={{ margin: 0 }}>Perfil do Condutor</h4>
                  {dadosSel.condutor ? (
                    <>
                      <span><b>{dadosSel.condutor}</b> · matrícula {dadosSel.matricula || "—"}</span>
                      <span>Cargo: {condutorCadastro?.Cargo || "—"} · Responsável imediato: {condutorCadastro?.["Responsável Imediato"] || "—"}</span>
                      <span>
                        CNH: {condutorCadastro?.["Categoria CNH"] || "—"} · validade {fmtData(condutorCadastro?.["Validade CNH"])}
                        {condutorCadastro?.["CNH Vencimento Status"] ? ` · ${condutorCadastro["CNH Vencimento Status"]}` : ""}
                        {condutorCadastro?.Status ? ` · cadastro ${condutorCadastro.Status}` : ""}
                      </span>
                      <span>Origem da identificação: {origemIdentificacaoTexto(dadosSel)}</span>
                      <span>
                        Multas deste condutor nos registros carregados: <b>{multasDoCondutor.length}</b>
                        {" "}· pontos somados (sem canceladas): <b>{pontosDoCondutor}</b>
                      </span>
                    </>
                  ) : (
                    <span>Condutor ainda não identificado.</span>
                  )}
                </div>
                <div className="panel" style={{ padding: 16, display: "grid", gap: 4 }}>
                  <h4 style={{ margin: 0 }}>Perfil do Veículo</h4>
                  <span><b>{dadosSel.placa || "—"}</b> · {veiculoCadastro?.modelo || veiculoDoc?.veiculo?.modelo || dadosSel.modeloVeiculo || "modelo —"}</span>
                  <span>
                    Status: {veiculoCadastro?.status || veiculoDoc?.veiculo?.status || "—"}
                    {" "}· Ano: {veiculoCadastro?.anoModelo || veiculoCadastro?.anoFabricacao || veiculoCadastro?.dadosCrlv?.anoModelo || "—"}
                    {" "}· Cor: {veiculoCadastro?.cor || veiculoDoc?.veiculo?.cor || veiculoCadastro?.dadosCrlv?.cor || "—"}
                  </span>
                  <span>
                    Hodômetro (km atual registrado): {veiculoDoc?.kmAtual
                      ? `${numero(veiculoDoc.kmAtual).toLocaleString("pt-BR")} km`
                      : "—"}
                    {veiculoCadastro?.centroCusto ? ` · centro de custo ${veiculoCadastro.centroCusto}` : ""}
                  </span>
                  <span>Multas desta placa nos registros carregados: <b>{multasDaPlaca.length}</b></span>
                </div>
              </div>

              {blocoIdentificacao(detalhe, "detalhe")}
              <div>
                <button type="button" className="outline-btn" disabled={!canEdit || busy === "detalhe"}
                  onClick={() => salvarDetalhe("Identificação do infrator salva — ele já vê a multa no app pela matrícula.")}>
                  Salvar identificação
                </button>
              </div>

              <div className="panel" style={{ padding: 16, display: "grid", gap: 10 }}>
                <h4 style={{ margin: 0 }}>Condutor — desconto e envio</h4>
                <p style={{ margin: 0 }}>
                  {detalhe.condutor
                    ? <><b>{detalhe.condutor}</b> · matrícula {detalhe.matricula || "—"} · {origemIdentificacaoTexto(detalhe)}</>
                    : "Condutor ainda não identificado."}
                </p>
                <div style={grade}>
                  <label style={campo}><span>Valor total funcionário (R$)</span>
                    <input type="number" step="any" value={detalhe.valorTotalFuncionario ?? ""}
                      placeholder={String(valoresDetalhe.valorTotal)}
                      onChange={(e) => setDetalheCampo("valorTotalFuncionario", e.target.value)} />
                  </label>
                  <label style={campo}><span>Nº parcela</span>
                    <select value={String(valoresDetalhe.parcelas)}
                      onChange={(e) => setDetalheCampo("parcelas", Number(e.target.value))}>
                      {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                        <option key={n} value={n}>{n}x</option>
                      ))}
                    </select>
                  </label>
                  <label style={campo}><span>Valor parcela</span>
                    <input readOnly value={moeda(valoresDetalhe.valorParcela)} />
                  </label>
                  <label style={campo}><span>Descontar a partir de (mês)</span>
                    <input type="month" value={String(detalhe.descontarAPartirDe || "").slice(0, 7)}
                      onChange={(e) => setDetalheCampo("descontarAPartirDe", e.target.value)} />
                  </label>
                  <label style={campo}><span>Descontado valor condutor?</span>
                    <select value={detalhe.descontadoValorCondutor || ""}
                      onChange={(e) => setDetalheCampo("descontadoValorCondutor", e.target.value)}>
                      <option value="">A conferir</option><option>Sim</option><option>Não</option>
                    </select>
                  </label>
                  <label style={campo}><span>Tipo desconto</span>
                    <select value={detalhe.tipoDesconto || "FOLHA DE PAGAMENTO"}
                      onChange={(e) => setDetalheCampo("tipoDesconto", e.target.value)}>
                      <option>FOLHA DE PAGAMENTO</option><option>BOLETO</option><option>OUTRO</option>
                    </select>
                  </label>
                  <label style={campo}><span>Descontado em</span>
                    <input type="date" value={String(detalhe.descontadoEm || "").slice(0, 10)}
                      onChange={(e) => setDetalheCampo("descontadoEm", e.target.value)} />
                  </label>
                  <label style={campo}><span>Nº protocolo desconto folha</span>
                    <input value={detalhe.protocoloDescontoFolha || ""}
                      onChange={(e) => setDetalheCampo("protocoloDescontoFolha", e.target.value)} />
                  </label>
                  <label style={campo}><span>Nº processo interno</span>
                    <input value={detalhe.processoInterno || ""}
                      onChange={(e) => setDetalheCampo("processoInterno", e.target.value)} />
                  </label>
                  <label style={campo}><span>É o real infrator?</span>
                    <select value={detalhe.realInfrator || ""}
                      onChange={(e) => setDetalheCampo("realInfrator", e.target.value)}>
                      <option value="">Não informado</option><option>Sim</option><option>Não</option>
                    </select>
                  </label>
                  <label style={campo}><span>Pessoa terceira indicada</span>
                    <input value={detalhe.pessoaTerceiraIndicada || ""}
                      onChange={(e) => setDetalheCampo("pessoaTerceiraIndicada", e.target.value)} />
                  </label>
                  <label style={campo}><span>Apresentado condutor órgão?</span>
                    <select value={detalhe.apresentado || "Não"}
                      onChange={(e) => setDetalheCampo("apresentado", e.target.value)}>
                      <option>Não</option><option>Sim</option>
                    </select>
                  </label>
                  <label style={campo}><span>Condutor assinou?</span>
                    <select value={detalhe.condutorAssinou || ""}
                      onChange={(e) => setDetalheCampo("condutorAssinou", e.target.value)}>
                      <option value="">Não informado</option><option>Sim</option><option>Não</option>
                    </select>
                  </label>
                  <label style={campo}><span>Data recebimento multa assinada</span>
                    <input type="date" value={String(detalhe.dataRecebimentoMultaAssinada || "").slice(0, 10)}
                      onChange={(e) => setDetalheCampo("dataRecebimentoMultaAssinada", e.target.value)} />
                  </label>
                  <label style={campo}><span>Data recebimento recusa multa</span>
                    <input type="date" value={String(detalhe.dataRecebimentoRecusa || "").slice(0, 10)}
                      onChange={(e) => setDetalheCampo("dataRecebimentoRecusa", e.target.value)} />
                  </label>
                  <label style={campo}><span>Data identificação condutor</span>
                    <input type="date" value={String(detalhe.dataIdentificacao || "").slice(0, 10)}
                      onChange={(e) => setDetalheCampo("dataIdentificacao", e.target.value)} />
                  </label>
                  <label style={campo}><span>Data envio condutor</span>
                    <input type="date" value={String(detalhe.dataEnvioCondutor || "").slice(0, 10)}
                      onChange={(e) => setDetalheCampo("dataEnvioCondutor", e.target.value)} />
                  </label>
                  <label style={campo}><span>Tipo envio</span>
                    <select value={detalhe.tipoEnvioCondutor || "NÃO INFORMADO"}
                      onChange={(e) => setDetalheCampo("tipoEnvioCondutor", e.target.value)}>
                      {TIPOS_ENVIO_CONDUTOR.map((t) => <option key={t}>{t}</option>)}
                    </select>
                  </label>
                  <label style={campo}><span>Nº AR</span>
                    <input value={detalhe.numeroAR || ""}
                      onChange={(e) => setDetalheCampo("numeroAR", e.target.value)} />
                  </label>
                </div>
                <div>
                  <button type="button" className="outline-btn" disabled={!canEdit || busy === "detalhe"}
                    onClick={() => salvarDetalhe("Dados do condutor (desconto e envio) salvos.")}>
                    Salvar dados do condutor
                  </button>
                </div>
              </div>

              <div className="panel" style={{ padding: 16, display: "grid", gap: 10 }}>
                <h4 style={{ margin: 0, display: "flex", gap: 8, alignItems: "center" }}>
                  <PenLine size={16} /> Termo do condutor
                  {(detalhe.escolhaCondutor || "indicacao") === "recusa_nic" && (
                    <span style={{ background: "#fff3e0", color: "#9a6a00", borderRadius: 999, padding: "2px 10px", fontSize: 12, fontWeight: 700 }}>
                      Recusa de indicação — NIC
                    </span>
                  )}
                </h4>
                <p style={{ margin: 0 }}>
                  O termo sai preenchido com nome e dados do infrator do cadastro. Na indicação, ele
                  autoriza o desconto e a apresentação ao órgão (pontos na CNH). Na recusa, os pontos
                  não vão para a CNH e ele aceita pagar a multa + NIC — o termo de recusa assinado
                  substitui a autorização de desconto separada e dispensa a apresentação ao órgão.
                </p>
                <div style={grade}>
                  <label style={campo}><span>Escolha do condutor</span>
                    <select value={detalhe.escolhaCondutor || "indicacao"}
                      onChange={(e) => setDetalhe((a) => ({ ...a, escolhaCondutor: e.target.value }))}>
                      <option value="indicacao">Indicar ao órgão + desconto em folha</option>
                      <option value="recusa_nic">Recusa de indicação — pontos fora da CNH, aceita pagar a NIC</option>
                    </select>
                  </label>
                  {(detalhe.escolhaCondutor || "indicacao") === "recusa_nic" && (
                    <label style={campo}><span>Valor estimado da NIC (R$)</span>
                      <input type="number" step="any" value={detalhe.valorNic || ""}
                        placeholder={detalhe.valor || "Igual ao valor da multa"}
                        onChange={(e) => setDetalhe((a) => ({ ...a, valorNic: e.target.value }))} />
                    </label>
                  )}
                </div>
                {detalhe.termoGerado && (
                  <small>
                    Último termo gerado: {detalhe.termoGerado.tipo === "recusa_nic" ? "recusa de indicação (NIC)" : "desconto em folha"}
                    {" "}em {fmtDataHora(detalhe.termoGerado.em)} por {detalhe.termoGerado.por || "—"}.
                  </small>
                )}
                {recusaGerada && (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", background: "#fff3e0", borderRadius: 8, padding: 10 }}>
                    <span style={{ flex: "1 1 280px", fontWeight: 600 }}>
                      <AlertTriangle size={14} /> Termo de recusa já foi gerado — lembre-se de marcar se o
                      condutor assinou ou não (seção Condutor, campo “Condutor assinou?”).
                    </span>
                    {detalhe.documentos?.termo_gerado_recusa?.path && (
                      <button type="button" className="outline-btn"
                        onClick={() => baixarDocumento(detalhe.documentos.termo_gerado_recusa)}>
                        Baixar / visualizar termo gerado
                      </button>
                    )}
                  </div>
                )}
                {!detalhe.condutorId && (
                  <p style={{ margin: 0, color: "#9a6a00" }}>
                    Identifique o infrator acima para gerar o termo com os dados do cadastro dele.
                  </p>
                )}
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button type="button" className="solid-btn" disabled={!canEdit || !detalhe.condutorId || busy === "termo"}
                    onClick={() => gerarTermoDetalhe("desconto")}>
                    {busy === "termo" ? "Gerando…" : "Gerar termo de desconto"}
                  </button>
                  <button type="button" className="outline-btn" disabled={!canEdit || !detalhe.condutorId || busy === "termo"}
                    onClick={() => gerarTermoDetalhe("recusa_nic")}>
                    Gerar termo de recusa (NIC)
                  </button>
                  <button type="button" className="outline-btn" disabled={!canEdit || busy === "detalhe"}
                    onClick={() => salvarDetalhe("Escolha do condutor salva.")}>
                    Salvar escolha
                  </button>
                </div>
              </div>

              <div className="panel" style={{ padding: 16, display: "grid", gap: 10 }}>
                <h4 style={{ margin: 0, display: "flex", gap: 8, alignItems: "center" }}><FileCheck2 size={16} /> Documentos e travas</h4>
                {!temDoc({ ...(selecionada.dados || {}), ...detalhe }, "notificacao") && (
                  <p style={{ margin: 0, color: "#b3261e", fontWeight: 700 }}>
                    <AlertTriangle size={14} /> Notificação de infração deve ser carregada
                  </p>
                )}
                {DOCUMENTOS.map(([tipo, rotulo, , opcional]) => {
                  const meta = selecionada.dados?.documentos?.[tipo];
                  const obrigatorio = docObrigatorio(tipo, { ...(selecionada.dados || {}), ...detalhe });
                  return (
                    <div key={tipo} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", borderTop: "1px solid #eef2f7", paddingTop: 8 }}>
                      <span style={{ flex: "1 1 260px" }}>
                        {meta ? "✓ " : obrigatorio ? "⚠ " : "○ "}{rotulo}
                        {tipo.startsWith("termo_gerado") ? " (gerado pelo sistema)" : obrigatorio ? " (obrigatório)" : opcional ? " (opcional)" : " (não se aplica)"}
                        {meta ? <><br /><small>{meta.nome} · {fmtDataHora(meta.enviadoEm)} · {meta.enviadoPor}</small></> : null}
                      </span>
                      {meta && (
                        <button type="button" className="outline-btn" onClick={() => baixarDocumento(meta)}>Baixar</button>
                      )}
                      {!tipo.startsWith("termo_gerado") && (
                        <label className="outline-btn" style={{ cursor: canEdit ? "pointer" : "default" }}>
                          <FileUp size={13} /> {busy === "doc-" + tipo ? "Enviando…" : meta ? "Substituir" : "Anexar"}
                          <input type="file" accept=".pdf,.jpg,.jpeg,.png" hidden disabled={!canEdit || busy !== ""}
                            onChange={(e) => { enviarDocumento(tipo, e.target.files?.[0]); e.target.value = ""; }} />
                        </label>
                      )}
                    </div>
                  );
                })}
                {(detalhe.documentosHistorico || selecionada.dados?.documentosHistorico || []).length > 0 && (
                  <details style={{ borderTop: "1px solid #eef2f7", paddingTop: 8 }}>
                    <summary style={{ cursor: "pointer" }}>
                      Histórico de documentos substituídos ({(detalhe.documentosHistorico || selecionada.dados?.documentosHistorico || []).length}) — arquivos preservados no Storage
                    </summary>
                    {(detalhe.documentosHistorico || selecionada.dados?.documentosHistorico || []).map((item, i) => (
                      <div key={i} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", paddingTop: 8 }}>
                        <span style={{ flex: "1 1 260px" }}>
                          {DOCUMENTOS.find(([t]) => t === item.tipo)?.[1] || item.tipo}
                          <br /><small>{item.nome} · enviado {fmtDataHora(item.enviadoEm)} por {item.enviadoPor || "—"} · substituído {fmtDataHora(item.substituidoEm)} por {item.substituidoPor || "—"}</small>
                        </span>
                        {item.path && (
                          <button type="button" className="outline-btn" onClick={() => baixarDocumento(item)}>Baixar</button>
                        )}
                      </div>
                    ))}
                  </details>
                )}
              </div>

              <div className="panel" style={{ padding: 16, display: "grid", gap: 10 }}>
                <h4 style={{ margin: 0, display: "flex", gap: 8, alignItems: "center" }}><ShieldCheck size={16} /> Apresentação ao órgão</h4>
                {(detalhe.escolhaCondutor || "indicacao") === "recusa_nic" && (
                  <p style={{ margin: 0 }}>
                    <b>Recusa de indicação — NIC:</b> com o termo de recusa assinado anexado, não é
                    preciso apresentar o condutor ao órgão nem justificar para concluir.
                  </p>
                )}
                {alertaPrazo(selecionada) && (
                  <p style={{ margin: 0, color: alertaPrazo(selecionada).nivel === "vencido" ? "#b3261e" : "#9a6a00", fontWeight: 600 }}>
                    <AlertTriangle size={14} /> {alertaPrazo(selecionada).texto} (limite {fmtData(selecionada.dados?.prazo)})
                  </p>
                )}
                <div style={grade}>
                  <label style={campo}><span>Condutor apresentado ao órgão?</span>
                    <select value={detalhe.apresentado || "Não"} onChange={(e) => setDetalhe((a) => ({ ...a, apresentado: e.target.value }))}>
                      <option>Não</option><option>Sim</option>
                    </select>
                  </label>
                  <label style={campo}><span>Data da apresentação</span>
                    <input type="date" value={String(detalhe.dataApresentacao || "").slice(0, 10)}
                      onChange={(e) => setDetalhe((a) => ({ ...a, dataApresentacao: e.target.value }))} />
                  </label>
                  <label style={campo}><span>Canal de indicação/envio</span>
                    <select value={detalhe.canalIndicacao || "PROTOCOLO_OFICIAL"}
                      onChange={(e) => setDetalhe((a) => ({ ...a, canalIndicacao: e.target.value }))}>
                      <option value="PROTOCOLO_OFICIAL">Protocolo oficial</option>
                      <option value="PORTAL_LW">Portal LW (sem protocolo)</option>
                      <option value="LOCADORA_CDT">Locadora / Carteira Digital (CDT)</option>
                    </select>
                  </label>
                  <label style={campo}><span>Protocolo do órgão {detalhe.canalIndicacao && detalhe.canalIndicacao !== "PROTOCOLO_OFICIAL" ? "(dispensado neste canal)" : ""}</span>
                    <input value={detalhe.protocoloOrgao || ""} onChange={(e) => setDetalhe((a) => ({ ...a, protocoloOrgao: e.target.value }))} />
                  </label>
                  <label style={campo}><span>Justificativa se não apresentado</span>
                    <input value={detalhe.justificativaNaoApresentado || ""}
                      onChange={(e) => setDetalhe((a) => ({ ...a, justificativaNaoApresentado: e.target.value }))} />
                  </label>
                </div>
                <div>
                  <button type="button" className="outline-btn" disabled={!canEdit || busy === "detalhe"}
                    onClick={() => salvarDetalhe("Apresentação ao órgão salva.")}>
                    Salvar apresentação
                  </button>
                </div>
              </div>

              <div className="panel" style={{ padding: 16, display: "grid", gap: 10 }}>
                <h4 style={{ margin: 0, display: "flex", gap: 8, alignItems: "center" }}><Wallet size={16} /> RH, boleto, pagamento e desconto</h4>
                <div style={grade}>
                  <label style={campo}><span>Data de envio ao RH</span>
                    <input type="date" value={String(detalhe.dataEnvioRH || "").slice(0, 10)}
                      onChange={(e) => setDetalhe((a) => ({ ...a, dataEnvioRH: e.target.value }))} />
                  </label>
                  <label style={campo}><span>Protocolo RH</span>
                    <input value={detalhe.protocoloRH || ""} onChange={(e) => setDetalhe((a) => ({ ...a, protocoloRH: e.target.value }))} />
                  </label>
                  <label style={campo}><span>Valor do boleto (R$)</span>
                    <input type="number" step="any" value={detalhe.valorBoleto || ""}
                      onChange={(e) => setDetalhe((a) => ({ ...a, valorBoleto: e.target.value }))} />
                  </label>
                  <label style={campo}><span>Vencimento do boleto</span>
                    <input type="date" value={String(detalhe.vencimentoBoleto || "").slice(0, 10)}
                      onChange={(e) => setDetalhe((a) => ({ ...a, vencimentoBoleto: e.target.value }))} />
                  </label>
                  <label style={campo}><span>Data do pagamento (financeiro)</span>
                    <input type="date" value={String(detalhe.dataPagamento || "").slice(0, 10)}
                      onChange={(e) => setDetalhe((a) => ({ ...a, dataPagamento: e.target.value }))} />
                  </label>
                  <label style={campo}><span>RH descontou do funcionário?</span>
                    <select value={detalhe.rhDescontou || ""} onChange={(e) => setDetalhe((a) => ({ ...a, rhDescontou: e.target.value }))}>
                      <option value="">A conferir</option><option>Sim</option><option>Não</option>
                    </select>
                  </label>
                  <label style={campo}><span>Valor descontado (R$)</span>
                    <input type="number" step="any" value={detalhe.valorDescontado || ""}
                      onChange={(e) => setDetalhe((a) => ({ ...a, valorDescontado: e.target.value }))} />
                  </label>
                  <label style={campo}><span>Competência do desconto</span>
                    <input type="month" value={String(detalhe.competenciaDesconto || "").slice(0, 7)}
                      onChange={(e) => setDetalhe((a) => ({ ...a, competenciaDesconto: e.target.value }))} />
                  </label>
                  <label style={campo}><span>Observação da conferência</span>
                    <input value={detalhe.observacaoDesconto || ""}
                      onChange={(e) => setDetalhe((a) => ({ ...a, observacaoDesconto: e.target.value }))} />
                  </label>
                </div>
                {(selecionada.dados?.conferenciasDesconto || []).length > 0 && (
                  <small>
                    Conferências de desconto: {selecionada.dados.conferenciasDesconto
                      .map((c) => `${fmtData(c.em)} — ${c.descontou === "Sim" ? "descontou" : "ainda não descontou"} (${c.competencia || "sem competência"})`)
                      .join(" · ")}
                  </small>
                )}
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button type="button" className="outline-btn" disabled={!canEdit || busy === "detalhe"}
                    onClick={() => salvarDetalhe("Dados de RH/boleto/pagamento/desconto salvos.")}>
                    Salvar dados
                  </button>
                </div>
              </div>

              <div className="panel" style={{ padding: 16, display: "grid", gap: 10 }}>
                <h4 style={{ margin: 0, display: "flex", gap: 8, alignItems: "center" }}>
                  <Landmark size={16} /> Controle Pagamento / Envio Órgão/Locadora/Despachante
                </h4>
                <div style={grade}>
                  <label style={campo}><span>Tipo envio</span>
                    <select value={detalhe.envioTipo || ""}
                      onChange={(e) => setDetalheCampo("envioTipo", e.target.value)}>
                      <option value="">Não informado</option>
                      <option>ÓRGÃO</option><option>LOCADORA</option><option>DESPACHANTE</option>
                    </select>
                  </label>
                  <label style={campo}><span>Destinatário (órgão/locadora/despachante)</span>
                    <input value={detalhe.envioDestinatario || ""}
                      onChange={(e) => setDetalheCampo("envioDestinatario", e.target.value)} />
                  </label>
                  <label style={campo}><span>Data envio</span>
                    <input type="date" value={String(detalhe.dataEnvioOrgao || "").slice(0, 10)}
                      onChange={(e) => setDetalheCampo("dataEnvioOrgao", e.target.value)} />
                  </label>
                  <label style={campo}><span>Pago pela empresa?</span>
                    <select value={detalhe.pagoPelaEmpresa || ""}
                      onChange={(e) => setDetalheCampo("pagoPelaEmpresa", e.target.value)}>
                      <option value="">Não informado</option><option>Sim</option><option>Não</option>
                    </select>
                  </label>
                  <label style={campo}><span>Meio de pagamento</span>
                    <select value={detalhe.meioPagamento || ""}
                      onChange={(e) => setDetalheCampo("meioPagamento", e.target.value)}>
                      <option value="">Não informado</option>
                      <option>BOLETO</option><option>PIX</option><option>TRANSFERÊNCIA</option>
                      <option>DÉBITO EM CONTA</option><option>OUTRO</option>
                    </select>
                  </label>
                  <label style={campo}><span>Data pagamento</span>
                    <input type="date" value={String(detalhe.dataPagamento || "").slice(0, 10)}
                      onChange={(e) => setDetalheCampo("dataPagamento", e.target.value)} />
                  </label>
                  <label style={campo}><span>Nº pedido / lote</span>
                    <input value={detalhe.numeroPedidoLote || ""}
                      onChange={(e) => setDetalheCampo("numeroPedidoLote", e.target.value)} />
                  </label>
                  <label style={campo}><span>Comprovante pago?</span>
                    <select value={detalhe.comprovantePago || ""}
                      onChange={(e) => setDetalheCampo("comprovantePago", e.target.value)}>
                      <option value="">Não informado</option><option>Sim</option><option>Não</option>
                    </select>
                  </label>
                  <label style={campo}><span>Motivo não pagamento</span>
                    <input value={detalhe.motivoNaoPagamento || ""}
                      onChange={(e) => setDetalheCampo("motivoNaoPagamento", e.target.value)} />
                  </label>
                </div>
                <div>
                  <button type="button" className="outline-btn" disabled={!canEdit || busy === "detalhe"}
                    onClick={() => salvarDetalhe("Controle de pagamento/envio salvo.")}>
                    Salvar controle
                  </button>
                </div>
              </div>

              <div className="panel" style={{ padding: 16, display: "grid", gap: 10 }}>
                <h4 style={{ margin: 0 }}>Recurso</h4>
                {(detalhe.recursos || []).length === 0 ? (
                  <p style={{ margin: 0 }}>Nenhum recurso apresentado</p>
                ) : (
                  <div style={{ display: "grid", gap: 6 }}>
                    {(detalhe.recursos || []).map((r, i) => (
                      <span key={i}>
                        <b>{fmtData(r.data)}</b> · {r.tipo || "—"} · <b>{r.status || "Em análise"}</b>
                        {r.observacao ? ` · ${r.observacao}` : ""}
                        {r.registradoPor ? <small> (registrado por {r.registradoPor})</small> : null}
                      </span>
                    ))}
                  </div>
                )}
                <div style={grade}>
                  <label style={campo}><span>Data do recurso</span>
                    <input type="date" value={novoRecurso.data}
                      onChange={(e) => setNovoRecurso((a) => ({ ...a, data: e.target.value }))} />
                  </label>
                  <label style={campo}><span>Tipo / motivo</span>
                    <input value={novoRecurso.tipo} placeholder="Ex.: Defesa prévia, JARI, CETRAN"
                      onChange={(e) => setNovoRecurso((a) => ({ ...a, tipo: e.target.value }))} />
                  </label>
                  <label style={campo}><span>Status</span>
                    <select value={novoRecurso.status}
                      onChange={(e) => setNovoRecurso((a) => ({ ...a, status: e.target.value }))}>
                      <option>Em análise</option><option>Deferido</option><option>Indeferido</option>
                    </select>
                  </label>
                  <label style={campo}><span>Observação</span>
                    <input value={novoRecurso.observacao}
                      onChange={(e) => setNovoRecurso((a) => ({ ...a, observacao: e.target.value }))} />
                  </label>
                </div>
                <div>
                  <button type="button" className="outline-btn" disabled={!canEdit || busy === "recurso"}
                    onClick={adicionarRecurso}>
                    {busy === "recurso" ? "Registrando…" : "Adicionar recurso"}
                  </button>
                </div>
              </div>

              <div className="panel" style={{ padding: 16, display: "grid", gap: 10 }}>
                <h4 style={{ margin: 0 }}>Parecer</h4>
                <label style={{ ...campo, maxWidth: 460 }}><span>Status administrativo</span>
                  <select value={detalhe.statusAdministrativo || STATUS_ADMINISTRATIVOS[0]}
                    onChange={(e) => setDetalheCampo("statusAdministrativo", e.target.value)}>
                    {STATUS_ADMINISTRATIVOS.map((st) => <option key={st}>{st}</option>)}
                  </select>
                </label>
                {(detalhe.pareceres || []).length === 0 && (selecionada.dados?.historico || []).length === 0 && (
                  <p style={{ margin: 0 }}>Nenhum parecer registrado.</p>
                )}
                <div style={{ display: "grid", gap: 6 }}>
                  {(detalhe.pareceres || []).map((parecer, i) => (
                    <span key={"p" + i}>
                      <b>{fmtDataHora(parecer.em)}</b> · {parecer.autor || "—"}
                      {parecer.status ? ` · ${parecer.status}` : ""} — {parecer.texto}
                    </span>
                  ))}
                  {(selecionada.dados?.historico || []).map((h, i) => (
                    <span key={"h" + i} style={{ color: "#555" }}>
                      {fmtDataHora(h.em)} · {h.por || "—"} — etapa: {h.etapa}
                    </span>
                  ))}
                </div>
                <label style={campo}><span>Novo parecer</span>
                  <textarea rows={3} value={novoParecer}
                    placeholder="Registre a análise/encaminhamento administrativo"
                    onChange={(e) => setNovoParecer(e.target.value)} />
                </label>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button type="button" className="outline-btn" disabled={!canEdit || busy === "parecer"}
                    onClick={adicionarParecer}>
                    {busy === "parecer" ? "Registrando…" : "Registrar parecer"}
                  </button>
                  <button type="button" className="outline-btn" disabled={!canEdit || busy === "detalhe"}
                    onClick={() => salvarDetalhe("Status administrativo salvo.")}>
                    Salvar status administrativo
                  </button>
                </div>
              </div>

              {proximaEtapa ? (
                <div style={{ display: "grid", gap: 8 }}>
                  {faltasProxima.length > 0 && (
                    <p style={{ margin: 0, color: "#9a6a00" }}>
                      Para avançar para “{proximaEtapa}” falta: {faltasProxima.join("; ")}.
                    </p>
                  )}
                  <div>
                    <button type="button" className="solid-btn" disabled={!canEdit || busy === "etapa"} onClick={avancarEtapa}>
                      {busy === "etapa" ? "Avançando…" : `Avançar para “${proximaEtapa}”`}
                    </button>
                  </div>
                </div>
              ) : (
                <p style={{ margin: 0 }}><CheckCircle2 size={15} /> {etapaAtual === "Cancelada" ? "Multa cancelada." : "Fluxo concluído."}</p>
              )}

              {(selecionada.dados?.historico || []).length > 0 && (
                <small>
                  Histórico: {selecionada.dados.historico.map((h) => `${h.etapa} em ${fmtDataHora(h.em)} por ${h.por || "—"}`).join(" · ")}
                </small>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
