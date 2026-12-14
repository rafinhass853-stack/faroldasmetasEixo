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
import { db, storage } from "../services/firebase";
import { classifyFine } from "../data/fineCatalog";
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

const DOCUMENTOS = [
  ["notificacao", "Notificação da multa recebida", () => true],
  ["assinatura_locadora", "Assinatura de responsabilidade da locadora", (d) => d.veiculoLocadora === "Sim"],
  ["autorizacao_desconto", "Autorização de desconto em folha assinada (termo de desconto)", (d) => d.escolhaCondutor !== "recusa_nic"],
  ["termo_recusa_nic", "Termo de recusa de indicação (NIC) assinado — substitui a autorização de desconto separada", (d) => d.escolhaCondutor === "recusa_nic"],
  ["assinatura_multa", "Assinatura da multa (fora do portal)", (d) => d.canal !== "Portal"],
  ["termo_gerado_desconto", "Termo de desconto gerado pelo sistema (cópia no Storage)", () => false],
  ["termo_gerado_recusa", "Termo de recusa (NIC) gerado pelo sistema (cópia no Storage)", () => false],
  ["boleto", "Boleto da multa", () => true],
  ["comprovante_pagamento", "Comprovante de pagamento (financeiro)", () => true],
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
    if (apresentado && !dados.dataApresentacao) faltas.push("informar a data de apresentação ao órgão");
    if (apresentado && !String(dados.protocoloOrgao || "").trim())
      faltas.push("informar o protocolo de apresentação ao órgão");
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
    setDraft({ veiculoLocadora: "Não", canal: "Portal", escolhaCondutor: "indicacao" });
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
  function setCampo(chave, valor) {
    setDraft((atual) => {
      const proximo = { ...atual, [chave]: valor };
      if (chave === "codigo") {
        const classe = classifyFine(valor);
        if (classe) Object.assign(proximo, classe);
      }
      return proximo;
    });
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
      setCandidatos(achados);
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
      const html = tipo === "recusa_nic" ? termoRecusaNicHtml(dados, cadastro) : termoDescontoHtml(dados, cadastro);
      // Cópia do termo gerado fica salva no Storage e vinculada à multa:
      // nada se perde, mesmo se a janela de impressão for bloqueada.
      const tipoDoc = tipo === "recusa_nic" ? "termo_gerado_recusa" : "termo_gerado_desconto";
      const nomeArquivo = `termo-gerado-${tipo}-${Date.now()}.html`;
      const path = `multas/${row?.id || "sem-id"}/${nomeArquivo}`;
      await uploadBytes(ref(storage, path), new Blob([html], { type: "text/html" }), {
        contentType: "text/html",
      });
      const anterior = dados.documentos?.[tipoDoc];
      const novos = {
        ...dados,
        termoGerado: { tipo, em: new Date().toISOString(), por: user?.email || "" },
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
    const dados = { ...draft, placa: placaNorm(draft.placa) };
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
    if (!busca) return true;
    const termo = norm(busca);
    return [d.ait, d.placa, d.condutor, d.matricula].some((v) => norm(v).includes(termo));
  });
  const emAberto = multas.filter((m) => !["Concluída", "Cancelada"].includes(etapaDe(m)));
  const kpis = [
    ["Recebidas / em identificação", multas.filter((m) => ["Recebida", "Infrator identificado"].includes(etapaDe(m))).length, BellRing],
    ["Aguardando assinaturas", multas.filter((m) => etapaDe(m) === "Coletando assinaturas").length, PenLine],
    ["Prazo de apresentação vencendo/vencido", multas.filter((m) => alertaPrazo(m)).length, AlertTriangle],
    ["Aguardando boleto", multas.filter((m) => ["Enviada ao RH", "Aguardando boleto"].includes(etapaDe(m))).length, ReceiptText],
    ["Aguardando desconto do RH", multas.filter((m) => etapaDe(m) === "Paga pelo financeiro").length, Wallet],
    ["Concluídas", multas.filter((m) => etapaDe(m) === "Concluída").length, CheckCircle2],
    ["Valor em aberto", moeda(emAberto.reduce((s, m) => s + numero(m.dados?.valorBoleto || m.dados?.valor), 0)), Landmark],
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
          {busy === "identificar" ? "Buscando evidências…" : "Identificar automaticamente"}
        </button>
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
        <form className="panel" style={{ padding: 18, display: "grid", gap: 14 }} onSubmit={salvarRecebimento}>
          <h3 style={{ margin: 0 }}>{editandoId ? "Editar multa" : "Recebimento da multa"}</h3>
          <div style={grade}>
            <label style={campo}><span>Placa*</span>
              <select disabled={!masterReady} value={draft.placa || ""} onChange={(e) => setCampo("placa", e.target.value)}>
                <option value="">Selecione veículo cadastrado</option>
                {veiculos.map((v) => (
                  <option key={v.id} value={placaDe(v)}>{placaDe(v)}{v.modelo ? " · " + v.modelo : ""}</option>
                ))}
              </select>
            </label>
            <label style={campo}><span>AIT (auto de infração)*</span>
              <input value={draft.ait || ""} disabled={Boolean(editandoId)} onChange={(e) => setCampo("ait", e.target.value)} />
            </label>
            <label style={campo}><span>Data da infração*</span>
              <input type="date" value={String(draft.dataInfracao || "").slice(0, 10)} onChange={(e) => setCampo("dataInfracao", e.target.value)} />
            </label>
            <label style={campo}><span>Horário da infração*</span>
              <input type="time" value={draft.horaInfracao || ""} onChange={(e) => setCampo("horaInfracao", e.target.value)} />
            </label>
            <label style={campo}><span>Data limite p/ apresentar condutor ao órgão*</span>
              <input type="date" value={String(draft.prazo || "").slice(0, 10)} onChange={(e) => setCampo("prazo", e.target.value)} />
            </label>
            <label style={campo}><span>Código da infração*</span>
              <input value={draft.codigo || ""} onChange={(e) => setCampo("codigo", e.target.value)} placeholder="Ex.: 74550" />
            </label>
            <label style={campo}><span>Descrição</span>
              <input value={draft.descricao || ""} onChange={(e) => setCampo("descricao", e.target.value)} />
            </label>
            <label style={campo}><span>Pontos / Gravidade</span>
              <input readOnly value={[draft.pontos ?? "", draft.gravidade || ""].filter((x) => x !== "").join(" · ")} placeholder="Preenchido pelo código" />
            </label>
            <label style={campo}><span>Órgão autuador</span>
              <input value={draft.orgao || ""} onChange={(e) => setCampo("orgao", e.target.value)} />
            </label>
            <label style={campo}><span>Local da ocorrência</span>
              <input value={draft.local || ""} onChange={(e) => setCampo("local", e.target.value)} />
            </label>
            <label style={campo}><span>Município / UF</span>
              <input value={draft.municipio || ""} onChange={(e) => setCampo("municipio", e.target.value)} />
            </label>
            <label style={campo}><span>Velocidade medida (km/h, se aplicável)</span>
              <input type="number" step="any" value={draft.medicao || ""} onChange={(e) => setCampo("medicao", e.target.value)} />
            </label>
            <label style={campo}><span>Velocidade regulamentada (km/h)</span>
              <input type="number" step="any" value={draft.limite || ""} onChange={(e) => setCampo("limite", e.target.value)} />
            </label>
            <label style={campo}><span>Velocidade considerada (km/h)</span>
              <input type="number" step="any" value={draft.considerado || ""} onChange={(e) => setCampo("considerado", e.target.value)} />
            </label>
            <label style={campo}><span>Valor da multa (R$)</span>
              <input type="number" step="any" value={draft.valor || ""} onChange={(e) => setCampo("valor", e.target.value)} />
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
            Ao registrar já com o infrator identificado, o termo é gerado automaticamente com nome e
            dados do cadastro dele: termo de desconto (indicação) ou termo de recusa com aceite da NIC.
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

          <div className="panel" style={{ padding: 16, display: "grid", gap: 12 }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <label style={{ ...campo, flex: "1 1 240px" }}>
                <span><Search size={13} /> Buscar AIT, placa, condutor ou matrícula</span>
                <input value={busca} onChange={(e) => setBusca(e.target.value)} />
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
                    <span><b>{d.placa || "—"}</b> · AIT {d.ait || "—"} · {fmtDataHora(dataHoraInfracao(d))} · {moeda(d.valorBoleto || d.valor)}</span>
                    <span>{etapaDe(m)} · infrator: {d.condutor ? `${d.condutor} (matrícula ${d.matricula || "—"})` : "não identificado"} · prazo apresentação {fmtData(d.prazo)}{d.escolhaCondutor === "recusa_nic" ? " · Recusa de indicação — NIC" : ""}</span>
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
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <h3 style={{ margin: 0 }}>
                  {selecionada.dados?.placa} · AIT {selecionada.dados?.ait} · {etapaAtual}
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

              {blocoIdentificacao(detalhe, "detalhe")}
              <div>
                <button type="button" className="outline-btn" disabled={!canEdit || busy === "detalhe"}
                  onClick={() => salvarDetalhe("Identificação do infrator salva — ele já vê a multa no app pela matrícula.")}>
                  Salvar identificação
                </button>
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
                {DOCUMENTOS.map(([tipo, rotulo]) => {
                  const meta = selecionada.dados?.documentos?.[tipo];
                  const obrigatorio = docObrigatorio(tipo, { ...(selecionada.dados || {}), ...detalhe });
                  return (
                    <div key={tipo} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", borderTop: "1px solid #eef2f7", paddingTop: 8 }}>
                      <span style={{ flex: "1 1 260px" }}>
                        {meta ? "✓ " : obrigatorio ? "⚠ " : "○ "}{rotulo}
                        {tipo.startsWith("termo_gerado") ? " (gerado pelo sistema)" : obrigatorio ? " (obrigatório)" : " (não se aplica)"}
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
                  <label style={campo}><span>Protocolo do órgão</span>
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
