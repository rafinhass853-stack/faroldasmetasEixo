import { useEffect, useMemo, useState } from "react";
import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { getBlob, ref, uploadBytesResumable } from "firebase/storage";
import {
  CalendarCheck2,
  Camera,
  ClipboardCheck,
  FileUp,
  Fuel,
  MapPin,
  ShieldCheck,
} from "lucide-react";
import { db, storage } from "../services/firebase";
import { mediaConsumo, pendenciasCadastro } from "../utils/cadastroCondutor.js";
import { registrarAuditoria } from "../utils/auditoria.js";

// Gestão (web) do fluxo mobile do condutor: reservas de veículo pool,
// abastecimentos registrados no app, checklists de retirada/devolução e
// modelos de termos publicados para download no aplicativo.
//
// A aprovação de reserva é transacional e cria "slots" de 30 minutos em
// `reservas_slots` com id determinístico: dois gestores aprovando reservas
// sobrepostas do mesmo veículo disputam os mesmos documentos, e a segunda
// transação aborta sem gravar nada.

const SLOT_MS = 30 * 60 * 1000;
const MAX_SLOTS = 336; // 7 dias de slots de 30 min

const MODELOS = [
  ["termo_veiculo", "Termo de Responsabilidade — Uso e Guarda de Veículos"],
  ["termo_boton", "Termo de Responsabilidade — Uso e Guarda de Identificador (Boton) Telemetria"],
];

const TABS = [
  ["reservas", "Reservas"],
  ["abastecimentos", "Abastecimentos do app"],
  ["checklists", "Checklists"],
  ["modelos", "Modelos de termos"],
];

function toDate(value) {
  if (!value) return null;
  const date = value?.toDate ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function fmtDateTime(value) {
  const date = toDate(value);
  if (!date) return "Não informado";
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function fmtNumber(value, digits = 0) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "—";
  return number.toLocaleString("pt-BR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fmtMoney(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "—";
  return number.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

const plateId = (placa) => String(placa || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

// Inícios dos slots de 30 min que cobrem [inicio, fim).
function slotStarts(inicioMs, fimMs) {
  const starts = [];
  for (let start = Math.floor(inicioMs / SLOT_MS) * SLOT_MS; start < fimMs; start += SLOT_MS) {
    starts.push(start);
    if (starts.length > MAX_SLOTS) break;
  }
  return starts;
}

const statusTone = (status) => {
  const value = String(status || "");
  if (/aprovada|regular|conferido|liberado|devolvida/i.test(value)) return "#15803d";
  if (/recusada|reprovado|bloqueado|cancelada/i.test(value)) return "#b42318";
  if (/solicitada|aguardando/i.test(value)) return "#b45309";
  return "#475569";
};

function StatusPill({ status }) {
  const tone = statusTone(status);
  return (
    <span
      style={{
        display: "inline-block",
        padding: "2px 10px",
        borderRadius: 999,
        border: `1px solid ${tone}`,
        color: tone,
        fontSize: 12,
        fontWeight: 700,
        whiteSpace: "nowrap",
      }}
    >
      {status || "Sem status"}
    </span>
  );
}

function Kpi({ label, value, hint }) {
  return (
    <article className="panel" style={{ padding: 16, minWidth: 180, flex: "1 1 180px" }}>
      <small style={{ display: "block", color: "#64748b", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4 }}>
        {label}
      </small>
      <strong style={{ display: "block", fontSize: 28, lineHeight: 1.2 }}>{value}</strong>
      <em style={{ color: "#64748b", fontStyle: "normal", fontSize: 13 }}>{hint}</em>
    </article>
  );
}

const rowStyle = {
  display: "flex",
  flexWrap: "wrap",
  gap: 12,
  alignItems: "flex-start",
  justifyContent: "space-between",
  border: "1px solid #d5dee9",
  borderRadius: 10,
  padding: 14,
};

const actionsStyle = { display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" };

export default function ReservasGestao({ canEdit, user }) {
  const [tab, setTab] = useState("reservas");
  const [reservas, setReservas] = useState([]);
  const [abastecimentos, setAbastecimentos] = useState([]);
  const [checklists, setChecklists] = useState([]);
  const [modelos, setModelos] = useState({});
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [busyId, setBusyId] = useState("");
  const [uploadProgress, setUploadProgress] = useState({});
  const [pendenciasPorCondutor, setPendenciasPorCondutor] = useState({});

  useEffect(() => {
    if (!canEdit || !db) {
      setLoading(false);
      return undefined;
    }
    const subscriptions = [
      onSnapshot(
        query(collection(db, "reservas"), orderBy("criadoEm", "desc"), limit(1000)),
        (snap) => {
          setReservas(snap.docs.map((item) => ({ id: item.id, ...item.data() })));
          setLoading(false);
        },
        (error) => {
          setMessage(`Não foi possível carregar as reservas: ${error.message}`);
          setLoading(false);
        },
      ),
      onSnapshot(
        query(collection(db, "abastecimentos_mobile"), orderBy("criadoEm", "desc"), limit(1000)),
        (snap) => setAbastecimentos(snap.docs.map((item) => ({ id: item.id, ...item.data() }))),
        (error) => setMessage(`Não foi possível carregar os abastecimentos do app: ${error.message}`),
      ),
      onSnapshot(
        query(collection(db, "checklists_reserva"), orderBy("criadoEm", "desc"), limit(1000)),
        (snap) => setChecklists(snap.docs.map((item) => ({ id: item.id, ...item.data() }))),
        (error) => setMessage(`Não foi possível carregar os checklists: ${error.message}`),
      ),
      onSnapshot(
        collection(db, "modelos_documentos"),
        (snap) =>
          setModelos(Object.fromEntries(snap.docs.map((item) => [item.id, { id: item.id, ...item.data() }]))),
        (error) => setMessage(`Não foi possível carregar os modelos de termos: ${error.message}`),
      ),
    ];
    return () => subscriptions.forEach((unsubscribe) => unsubscribe());
  }, [canEdit]);

  // Cadastro completo é trava para pegar carro: mostra as pendências nas
  // reservas solicitadas antes mesmo de o gestor tentar aprovar.
  useEffect(() => {
    if (!canEdit || !db) return undefined;
    const driverIds = [
      ...new Set(
        reservas
          .filter((r) => r.status === "Solicitada" && r.driverId)
          .map((r) => r.driverId),
      ),
    ].filter((driverId) => !(driverId in pendenciasPorCondutor));
    if (driverIds.length === 0) return undefined;
    let ativo = true;
    Promise.all(
      driverIds.map(async (driverId) => {
        try {
          const [condutorSnap, docsSnap] = await Promise.all([
            getDoc(doc(db, "condutores", driverId)),
            getDocs(collection(db, "condutores", driverId, "documentos")),
          ]);
          return [
            driverId,
            pendenciasCadastro(
              condutorSnap.exists() ? condutorSnap.data() : null,
              docsSnap.docs.map((item) => ({ id: item.id, ...item.data() })),
            ),
          ];
        } catch {
          return [driverId, null]; // falha de leitura não trava a tela; aprovação revalida
        }
      }),
    ).then((entradas) => {
      if (ativo) {
        setPendenciasPorCondutor((atual) => ({ ...atual, ...Object.fromEntries(entradas) }));
      }
    });
    return () => {
      ativo = false;
    };
  }, [reservas, canEdit]); // eslint-disable-line react-hooks/exhaustive-deps

  const medias = useMemo(() => mediaConsumo(abastecimentos), [abastecimentos]);
  const trechoPorAbastecimento = useMemo(() => {
    const mapa = {};
    medias.forEach((media) => media.trechos.forEach((trecho) => { mapa[trecho.id] = trecho.kmL; }));
    return mapa;
  }, [medias]);

  const kpis = useMemo(() => {
    const now = Date.now();
    return {
      aguardandoAprovacao: reservas.filter((r) => r.status === "Solicitada").length,
      aprovadasFuturas: reservas.filter(
        (r) => r.status === "Aprovada" && (toDate(r.fim)?.getTime() || 0) >= now,
      ).length,
      abastecimentosAguardando: abastecimentos.filter(
        (a) => a.status === "Aguardando conferência",
      ).length,
      checklistsBloqueados: checklists.filter(
        (c) => c.critico && /bloqueado/i.test(String(c.status || "")),
      ).length,
    };
  }, [reservas, abastecimentos, checklists]);

  async function runAction(id, action, successMessage, auditoria) {
    if (!canEdit || busyId) return;
    setBusyId(id);
    setMessage("");
    try {
      await action();
      if (auditoria) registrarAuditoria({ user, entidadeId: id, ...auditoria });
      if (successMessage) setMessage(successMessage);
    } catch (error) {
      setMessage(error.message || "Não foi possível concluir a ação.");
    } finally {
      setBusyId("");
    }
  }

  // Aprovação transacional: reserva os slots de 30 min do veículo e só
  // então marca a reserva como aprovada. Conflito aborta tudo.
  function approveReserva(reserva) {
    return runAction(
      reserva.id,
      async () => {
        // Trava de cadastro completo: sem celular, gestor imediato, CPF, RG,
        // CNH válida e em anexo, extrato conferido sem risco de perder a
        // carteira, termos assinados e iButton, não aprova.
        if (!reserva.driverId) throw new Error("Reserva sem condutor vinculado (matrícula).");
        const [condutorSnap, docsSnap] = await Promise.all([
          getDoc(doc(db, "condutores", reserva.driverId)),
          getDocs(collection(db, "condutores", reserva.driverId, "documentos")),
        ]);
        const pendencias = pendenciasCadastro(
          condutorSnap.exists() ? condutorSnap.data() : null,
          docsSnap.docs.map((item) => ({ id: item.id, ...item.data() })),
        );
        setPendenciasPorCondutor((atual) => ({ ...atual, [reserva.driverId]: pendencias }));
        if (pendencias.length > 0) {
          throw new Error(
            `Cadastro incompleto — ${reserva.nomeCondutor || "condutor"} não pode pegar carro. Pendências: ${pendencias.join("; ")}.`,
          );
        }
        const inicio = toDate(reserva.inicio);
        const fim = toDate(reserva.fim);
        if (!inicio || !fim || fim <= inicio) throw new Error("Reserva com período inválido.");
        const starts = slotStarts(inicio.getTime(), fim.getTime());
        if (starts.length > MAX_SLOTS) {
          throw new Error("Período maior que 7 dias: divida a reserva antes de aprovar.");
        }
        const placa = plateId(reserva.placa);
        if (!placa) throw new Error("Reserva sem placa válida.");
        // Só carros cadastrados: a placa precisa existir na base de veículos.
        const docVeiculoSnap = await getDoc(doc(db, "documentacao_veiculos", reserva.placaId || placa));
        if (!docVeiculoSnap.exists()) {
          throw new Error(`Veículo ${reserva.placa} não cadastrado na base de veículos. Cadastre o veículo antes de aprovar a reserva.`);
        }
        // Regra de veículo: diesel exige teste de fumaça preta anexado,
        // conferido (Regular) e dentro da validade para liberar o carro.
        const veiculoSnap = await getDoc(doc(db, "veiculos", placa));
        const veiculo = veiculoSnap.exists() ? veiculoSnap.data() : {};
        const combustivel = String(veiculo.combustivel || veiculo.dadosCrlv?.combustivel || "").toLowerCase();
        if (combustivel.includes("diesel")) {
          const fumacaSnap = await getDocs(collection(db, "veiculos", placa, "documentos"));
          const laudos = fumacaSnap.docs
            .map((item) => ({ id: item.id, ...item.data() }))
            .filter((item) => item.tipo === "fumaca_preta" && !item.config)
            .sort((a, b) => Number(b.criadoEmLocal || 0) - Number(a.criadoEmLocal || 0));
          const laudo = laudos[0];
          const vencido = laudo?.validade && new Date(laudo.validade + "T23:59:59") < new Date();
          if (!laudo || laudo.status !== "Regular" || vencido) {
            throw new Error(
              `Veículo ${reserva.placa} é a diesel e está sem teste de fumaça preta ${!laudo ? "anexado" : vencido ? "dentro da validade" : "conferido como Regular"}. Anexe e confira o laudo nos documentos do veículo antes de aprovar.`,
            );
          }
        }
        const reservaRef = doc(db, "reservas", reserva.id);
        const slotRefs = starts.map((start) =>
          doc(db, "reservas_slots", `${placa}_${Math.floor(start / 60000)}`),
        );
        await runTransaction(db, async (tx) => {
          const current = await tx.get(reservaRef);
          if (!current.exists()) throw new Error("Reserva não encontrada.");
          if (current.data().status !== "Solicitada") {
            throw new Error(`Reserva já está como “${current.data().status}” e não pode ser aprovada novamente.`);
          }
          const slots = await Promise.all(slotRefs.map((slotRef) => tx.get(slotRef)));
          const conflict = slots.find(
            (slot) => slot.exists() && slot.data().reservaId !== reserva.id,
          );
          if (conflict) {
            const when = fmtDateTime(conflict.data().inicioSlot);
            throw new Error(
              `Conflito de agenda: o veículo ${reserva.placa} já está reservado no período que inclui ${when}. Recuse ou peça outro horário/veículo.`,
            );
          }
          slotRefs.forEach((slotRef, index) => {
            tx.set(slotRef, {
              placa: reserva.placa,
              reservaId: reserva.id,
              inicioSlot: Timestamp.fromMillis(starts[index]),
              fimSlot: Timestamp.fromMillis(starts[index] + SLOT_MS),
            });
          });
          tx.update(reservaRef, {
            status: "Aprovada",
            aprovadoPor: user?.email || "",
            atualizadoEm: serverTimestamp(),
          });
        });
      },
      `Reserva do veículo ${reserva.placa} aprovada e agenda bloqueada no período.`,
      { acao: "Aprovar reserva", entidade: "reservas", detalhe: `Placa ${reserva.placa} · condutor ${reserva.nomeCondutor || ""} matrícula ${reserva.matricula || ""}` },
    );
  }

  function refuseReserva(reserva) {
    const motivo = window.prompt(
      `Motivo da recusa da reserva de ${reserva.nomeCondutor || "condutor"} (${reserva.placa}):`,
      "",
    );
    if (motivo === null) return;
    return runAction(
      reserva.id,
      () =>
        updateDoc(doc(db, "reservas", reserva.id), {
          status: "Recusada",
          motivoRecusa: motivo.trim(),
          atualizadoEm: serverTimestamp(),
        }),
      "Reserva recusada.",
      { acao: "Recusar reserva", entidade: "reservas", detalhe: `Placa ${reserva.placa} · matrícula ${reserva.matricula || ""} · motivo: ${motivo.trim() || "não informado"}` },
    );
  }

  // Reserva e devolução exigem checklist: retirada para entrar em uso,
  // devolução para encerrar. Checklist bloqueado por item crítico não vale
  // até o gestor liberar na aba Checklists.
  function checklistValido(reservaId, tipo) {
    return checklists.some(
      (item) =>
        item.reservaId === reservaId &&
        item.tipo === tipo &&
        !/bloqueado/i.test(String(item.status || "")),
    );
  }

  // Foto de confirmação do check-in (retirada) / check-out (devolução),
  // tirada na hora pelo condutor e ligada à reserva e ao checklist.
  function fotoConfirmacao(reserva, tipo) {
    const daReserva = tipo === "retirada" ? reserva.confirmacaoCheckin : reserva.confirmacaoCheckout;
    if (daReserva?.fotoPath) return daReserva.fotoPath;
    const doChecklist = checklists.find(
      (item) => item.reservaId === reserva.id && item.tipo === tipo && item.fotoConfirmacaoPath,
    );
    return doChecklist?.fotoConfirmacaoPath || "";
  }

  // Checklist antigo (anterior à foto de confirmação) continua válido,
  // com selo; checklist novo já nasce com a foto pelas regras do app.
  function semFotoConfirmacaoAnterior(reserva, tipo) {
    return checklistValido(reserva.id, tipo) && !fotoConfirmacao(reserva, tipo);
  }

  function marcarEmUso(reserva) {
    if (checklistValido(reserva.id, "retirada") && !fotoConfirmacao(reserva, "retirada")
        && checklists.some((item) => item.reservaId === reserva.id && item.tipo === "retirada" && item.fotoConfirmacaoTipo)) {
      setMessage(
        `Falta a foto de confirmação do check-in do veículo ${reserva.placa}: o condutor precisa confirmar a retirada com foto no app antes de o carro entrar em uso.`,
      );
      return undefined;
    }
    if (!checklistValido(reserva.id, "retirada")) {
      setMessage(
        `Falta o checklist de retirada do veículo ${reserva.placa}: o condutor precisa fazer o checklist no app (sem item crítico bloqueado) antes de pegar o carro.`,
      );
      return undefined;
    }
    return runAction(
      reserva.id,
      () =>
        updateDoc(doc(db, "reservas", reserva.id), {
          status: "Em uso",
          atualizadoEm: serverTimestamp(),
        }),
      `Veículo ${reserva.placa} em uso, com checklist de retirada registrado.`,
      { acao: "Marcar reserva em uso", entidade: "reservas", detalhe: `Placa ${reserva.placa} · matrícula ${reserva.matricula || ""}` },
    );
  }

  // Cancelar/devolver libera os slots para novas reservas do veículo.
  // Devolver exige checklist de devolução; cancelar continua livre.
  function releaseReserva(reserva, status) {
    if (status === "Devolvida" && checklistValido(reserva.id, "devolucao") && !fotoConfirmacao(reserva, "devolucao")
        && checklists.some((item) => item.reservaId === reserva.id && item.tipo === "devolucao" && item.fotoConfirmacaoTipo)) {
      setMessage(
        `Falta a foto de confirmação do check-out do veículo ${reserva.placa}: o condutor precisa confirmar a devolução com foto no app antes de encerrar a reserva.`,
      );
      return undefined;
    }
    if (status === "Devolvida" && !checklistValido(reserva.id, "devolucao")) {
      setMessage(
        `Falta o checklist de devolução do veículo ${reserva.placa}: o condutor precisa fazer o checklist de devolução no app (sem item crítico bloqueado) antes de encerrar a reserva.`,
      );
      return undefined;
    }
    return runAction(
      reserva.id,
      async () => {
        const slots = await getDocs(
          query(collection(db, "reservas_slots"), where("reservaId", "==", reserva.id)),
        );
        const batch = writeBatch(db);
        slots.docs.forEach((slot) => batch.delete(slot.ref));
        batch.update(doc(db, "reservas", reserva.id), {
          status,
          atualizadoEm: serverTimestamp(),
        });
        await batch.commit();
      },
      status === "Cancelada"
        ? "Reserva cancelada e horários liberados."
        : "Reserva marcada como devolvida e horários liberados.",
      { acao: status === "Cancelada" ? "Cancelar reserva" : "Marcar reserva devolvida", entidade: "reservas", detalhe: `Placa ${reserva.placa} · matrícula ${reserva.matricula || ""}` },
    );
  }

  function reviewAbastecimento(item, status) {
    return runAction(
      item.id,
      async () => {
        await updateDoc(doc(db, "abastecimentos_mobile", item.id), {
          status,
          conferidoPor: user?.email || "",
          conferidoEm: serverTimestamp(),
        });
        if (status !== "Regular" && item.placaId) {
          const veiculoRef = doc(db, "documentacao_veiculos", item.placaId);
          const veiculoSnap = await getDoc(veiculoRef).catch(() => null);
          if (veiculoSnap?.exists() && veiculoSnap.data().kmUltimoAbastecimentoId === item.id) {
            await updateDoc(veiculoRef, {
              kmAtual: Number(item.kmAnterior) || 0,
              kmUltimoAbastecimentoId: "",
              kmRevertidoEm: serverTimestamp(),
            }).catch(() => {});
          }
        }
      },
      status === "Regular" ? "Abastecimento conferido como regular." : "Abastecimento reprovado.",
      { acao: `Conferir abastecimento (${status})`, entidade: "abastecimentos_mobile", detalhe: `Placa ${item.placa || ""} · matrícula ${item.matricula || ""} · hodômetro ${item.hodometro || ""}` },
    );
  }

  function reviewChecklist(item, status) {
    return runAction(
      item.id,
      () =>
        updateDoc(doc(db, "checklists_reserva", item.id), {
          status,
          conferidoPor: user?.email || "",
          conferidoEm: serverTimestamp(),
        }),
      status === "Conferido"
        ? "Checklist conferido."
        : "Checklist liberado após revisão do gestor.",
      { acao: `Revisar checklist (${status})`, entidade: "checklists_reserva", detalhe: `Placa ${item.placa || ""} · matrícula ${item.matricula || ""} · tipo ${item.tipo || ""}` },
    );
  }

  async function openStorageFile(path, nome) {
    if (!path || !storage) return;
    setMessage("");
    try {
      const blob = await getBlob(ref(storage, path));
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.target = "_blank";
      anchor.rel = "noopener";
      anchor.download = nome || path.split("/").pop() || "arquivo";
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (error) {
      setMessage(`Falha ao abrir o arquivo: ${error.message}`);
    }
  }

  function uploadModelo(tipo, titulo, file) {
    if (!file || !canEdit || busyId) return;
    if (!["application/pdf", "image/jpeg", "image/png"].includes(file.type) || file.size >= 15 * 1024 * 1024) {
      setMessage("Selecione PDF, JPG ou PNG com menos de 15 MB.");
      return;
    }
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100);
    const path = `modelos/${tipo}/${Date.now()}-${safeName}`;
    return runAction(tipo, async () => {
      const task = uploadBytesResumable(ref(storage, path), file, { contentType: file.type });
      await new Promise((resolve, reject) =>
        task.on(
          "state_changed",
          (snap) =>
            setUploadProgress((old) => ({
              ...old,
              [tipo]: Math.round((snap.bytesTransferred / snap.totalBytes) * 100),
            })),
          reject,
          resolve,
        ),
      );
      // Substituir modelo não perde o anterior: a versão antiga fica no
      // histórico do documento, com o arquivo preservado no Storage.
      const atualSnap = await getDoc(doc(db, "modelos_documentos", tipo));
      const atual = atualSnap.exists() ? atualSnap.data() : null;
      const historico = [
        ...(Array.isArray(atual?.historico) ? atual.historico : []),
        ...(atual?.path
          ? [{
              nome: atual.nome || "",
              path: atual.path,
              atualizadoEm: atual.atualizadoEm?.toDate
                ? atual.atualizadoEm.toDate().toISOString()
                : atual.atualizadoEm || null,
              atualizadoPor: atual.atualizadoPor || "",
            }]
          : []),
      ];
      await setDoc(doc(db, "modelos_documentos", tipo), {
        tipo,
        titulo,
        nome: file.name,
        path,
        historico,
        atualizadoEm: serverTimestamp(),
        atualizadoPor: user?.email || "",
      });
      setUploadProgress((old) => ({ ...old, [tipo]: undefined }));
    }, `Modelo “${titulo}” publicado para download no aplicativo.`,
    { acao: "Publicar modelo de termo", entidade: "modelos_documentos", detalhe: `${titulo} · arquivo ${file.name}` });
  }

  if (!canEdit) {
    return (
      <section className="panel" style={{ padding: 24 }}>
        <ShieldCheck size={28} />
        <h2>Gestão de reservas restrita</h2>
        <p>Entre com uma conta de gestor/editor para aprovar reservas e conferir registros do aplicativo.</p>
      </section>
    );
  }

  return (
    <section className="fleet-page">
      <div className="fleet-toolbar">
        <div>
          <span className="fleet-kicker">
            <CalendarCheck2 size={15} /> VEÍCULO POOL · APLICATIVO DO CONDUTOR
          </span>
          <h2>Reservas e registros do app</h2>
          <p>Aprovação de reservas, conferência de abastecimentos e checklists, e modelos de termos.</p>
        </div>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginBottom: 16 }}>
        <Kpi label="Aguardando aprovação" value={kpis.aguardandoAprovacao} hint="reservas solicitadas pelo app" />
        <Kpi label="Aprovadas vigentes/futuras" value={kpis.aprovadasFuturas} hint="com agenda bloqueada por slots" />
        <Kpi label="Abastecimentos a conferir" value={kpis.abastecimentosAguardando} hint="registrados no aplicativo" />
        <Kpi label="Checklists bloqueados" value={kpis.checklistsBloqueados} hint="item crítico aguardando revisão" />
      </div>

      <div style={{ ...actionsStyle, marginBottom: 16 }} role="tablist" aria-label="Gestão do aplicativo">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? "solid-btn" : "outline-btn"}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {message && (
        <p className="feedback" role="status">
          {message}
        </p>
      )}
      {loading && <p>Carregando registros do aplicativo…</p>}

      {tab === "reservas" && (
        <div className="panel" style={{ padding: 18, display: "grid", gap: 12 }}>
          {!loading && reservas.length === 0 && (
            <p>Nenhuma reserva solicitada pelo aplicativo até o momento.</p>
          )}
          {reservas.map((reserva) => (
            <article key={reserva.id} style={rowStyle}>
              <div style={{ minWidth: 260, flex: "1 1 340px" }}>
                <strong>
                  {reserva.placa || "Placa não informada"}
                  {reserva.modelo ? ` · ${reserva.modelo}` : ""}
                </strong>{" "}
                <StatusPill status={reserva.status} />
                <p style={{ margin: "6px 0" }}>
                  {reserva.nomeCondutor || "Condutor não informado"}
                  {reserva.matricula ? ` · matrícula ${reserva.matricula}` : ""}
                </p>
                <p style={{ margin: "6px 0" }}>
                  {fmtDateTime(reserva.inicio)} → {fmtDateTime(reserva.fim)}
                </p>
                {(reserva.localRetirada || reserva.categoria || reserva.passageiros) && (
                  <p style={{ margin: "6px 0" }}>
                    {[
                      reserva.localRetirada ? `Local de retirada: ${reserva.localRetirada}` : "",
                      reserva.categoria ? `Categoria: ${reserva.categoria}` : "",
                      reserva.passageiros ? `Passageiros: ${reserva.passageiros}` : "",
                    ].filter(Boolean).join(" · ")}
                  </p>
                )}
                {(reserva.destino || reserva.motivo) && (
                  <p style={{ margin: "6px 0" }}>
                    {[reserva.destino ? `Destino: ${reserva.destino}` : "", reserva.motivo ? `Motivo: ${reserva.motivo}` : ""].filter(Boolean).join(" · ")}
                  </p>
                )}
                {reserva.status === "Recusada" && reserva.motivoRecusa && (
                  <p style={{ margin: "6px 0" }}>Motivo da recusa: {reserva.motivoRecusa}</p>
                )}
                {reserva.aprovadoPor && (
                  <small>Aprovada por {reserva.aprovadoPor}</small>
                )}
                {reserva.status === "Solicitada" && reserva.driverId in pendenciasPorCondutor && (
                  pendenciasPorCondutor[reserva.driverId]?.length ? (
                    <div style={{ margin: "8px 0", border: "1px solid #b42318", borderRadius: 8, padding: "8px 10px" }}>
                      <strong style={{ color: "#b42318" }}>
                        Cadastro incompleto — não pode pegar carro:
                      </strong>
                      <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                        {pendenciasPorCondutor[reserva.driverId].map((pendencia) => (
                          <li key={pendencia}>{pendencia}</li>
                        ))}
                      </ul>
                    </div>
                  ) : pendenciasPorCondutor[reserva.driverId] ? (
                    <p style={{ margin: "6px 0", color: "#15803d", fontWeight: 700 }}>
                      Cadastro completo — liberado para pegar carro.
                    </p>
                  ) : null
                )}
                {(reserva.status === "Aprovada" || reserva.status === "Em uso") && (
                  <p style={{ margin: "6px 0" }}>
                    Checklist de retirada: {checklistValido(reserva.id, "retirada") ? "registrado" : "pendente"} ·
                    Checklist de devolução: {checklistValido(reserva.id, "devolucao") ? "registrado" : "pendente"}
                  </p>
                )}
                {!reserva.placaId && (
                  <p style={{ margin: "6px 0", color: "#b54708", fontWeight: 700 }}>
                    ⚠ Reserva anterior à trava de veículo cadastrado — confira se a placa existe na base de veículos antes de aprovar.
                  </p>
                )}
                {(fotoConfirmacao(reserva, "retirada") || fotoConfirmacao(reserva, "devolucao")
                  || semFotoConfirmacaoAnterior(reserva, "retirada") || semFotoConfirmacaoAnterior(reserva, "devolucao")) && (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "6px 0" }}>
                    {fotoConfirmacao(reserva, "retirada") ? (
                      <button type="button" className="outline-btn" onClick={() => openStorageFile(fotoConfirmacao(reserva, "retirada"), `checkin-${reserva.placa}.jpg`)}>
                        📷 Foto do check-in (retirada)
                      </button>
                    ) : semFotoConfirmacaoAnterior(reserva, "retirada") ? (
                      <span style={{ color: "#b54708", fontWeight: 700 }}>Sem foto de confirmação do check-in (anterior)</span>
                    ) : null}
                    {fotoConfirmacao(reserva, "devolucao") ? (
                      <button type="button" className="outline-btn" onClick={() => openStorageFile(fotoConfirmacao(reserva, "devolucao"), `checkout-${reserva.placa}.jpg`)}>
                        📷 Foto do check-out (devolução)
                      </button>
                    ) : semFotoConfirmacaoAnterior(reserva, "devolucao") ? (
                      <span style={{ color: "#b54708", fontWeight: 700 }}>Sem foto de confirmação do check-out (anterior)</span>
                    ) : null}
                  </div>
                )}
              </div>
              <div style={actionsStyle}>
                {reserva.status === "Solicitada" && (
                  <>
                    <button
                      type="button"
                      className="solid-btn"
                      disabled={Boolean(busyId)}
                      onClick={() => approveReserva(reserva)}
                    >
                      {busyId === reserva.id ? "Aprovando…" : "Aprovar"}
                    </button>
                    <button
                      type="button"
                      className="outline-btn"
                      disabled={Boolean(busyId)}
                      onClick={() => refuseReserva(reserva)}
                    >
                      Recusar
                    </button>
                  </>
                )}
                {(reserva.status === "Aprovada" || reserva.status === "Em uso") && (
                  <>
                    {reserva.status === "Aprovada" && (
                      <button
                        type="button"
                        className="solid-btn"
                        disabled={Boolean(busyId)}
                        onClick={() => marcarEmUso(reserva)}
                      >
                        Marcar em uso
                      </button>
                    )}
                    <button
                      type="button"
                      className="solid-btn"
                      disabled={Boolean(busyId)}
                      onClick={() => releaseReserva(reserva, "Devolvida")}
                    >
                      Marcar devolvida
                    </button>
                    <button
                      type="button"
                      className="outline-btn"
                      disabled={Boolean(busyId)}
                      onClick={() => releaseReserva(reserva, "Cancelada")}
                    >
                      Cancelar reserva
                    </button>
                  </>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {tab === "abastecimentos" && (
        <div className="panel" style={{ padding: 18, display: "grid", gap: 12 }}>
          <div style={{ border: "1px solid #d5dee9", borderRadius: 10, padding: 14 }}>
            <strong>Média de consumo por veículo</strong>
            <p style={{ margin: "6px 0" }}>
              Hodômetro × litros entre abastecimentos consecutivos do app: km rodados ÷ litros
              do abastecimento seguinte.
            </p>
            {medias.length === 0 ? (
              <p style={{ margin: 0 }}>Sem abastecimentos registrados pelo aplicativo.</p>
            ) : (
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {medias.map((media) => (
                  <li key={media.placa}>
                    <strong>{media.placa}</strong>
                    {media.mediaKmL !== null
                      ? ` · média ${fmtNumber(media.mediaKmL, 2)} km/l · ${fmtNumber(media.kmRodados)} km rodados · ${fmtNumber(media.litros, 2)} L · último hodômetro ${fmtNumber(media.ultimoKm)} km`
                      : ` · sem dados suficientes para a média (precisa de ao menos 2 abastecimentos com hodômetro crescente) · último hodômetro ${fmtNumber(media.ultimoKm)} km`}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {!loading && abastecimentos.length === 0 && (
            <p>Nenhum abastecimento registrado pelo aplicativo até o momento.</p>
          )}
          {abastecimentos.map((item) => {
            const hasLocation = Number.isFinite(Number(item.latitude)) && Number.isFinite(Number(item.longitude));
            return (
              <article key={item.id} style={rowStyle}>
                <div style={{ minWidth: 260, flex: "1 1 340px" }}>
                  <strong>
                    <Fuel size={15} /> {item.placa || "Placa não informada"} · {fmtNumber(item.hodometro)} km
                  </strong>{" "}
                  <StatusPill status={item.status} />
                  <p style={{ margin: "6px 0" }}>
                    {item.nomeCondutor || "Condutor não informado"}
                    {item.matricula ? ` · matrícula ${item.matricula}` : ""} · {fmtDateTime(item.criadoEm)}
                  </p>
                  <p style={{ margin: "6px 0" }}>
                    {fmtNumber(item.litros, 2)} L
                    {item.combustivel ? ` · ${item.combustivel}` : ""}
                    {item.precoLitro ? ` · ${fmtMoney(item.precoLitro)}/L` : ""}
                    {item.valorTotal ? ` · total ${fmtMoney(item.valorTotal)}` : ""}
                    {item.posto ? ` · ${item.posto}` : ""}
                  </p>
                  <p style={{ margin: "6px 0" }}>
                    {trechoPorAbastecimento[item.id] !== undefined
                      ? `Média do trecho desde o abastecimento anterior: ${fmtNumber(trechoPorAbastecimento[item.id], 2)} km/l`
                      : "Média do trecho: sem abastecimento anterior deste veículo para comparar"}
                  </p>
                  {hasLocation && (
                    <p style={{ margin: "6px 0" }}>
                      <MapPin size={14} /> {Number(item.latitude).toFixed(6)}, {Number(item.longitude).toFixed(6)}
                      {item.precisao ? ` · precisão ±${fmtNumber(item.precisao)} m` : ""}
                    </p>
                  )}
                </div>
                <div style={actionsStyle}>
                  {item.fotoHodometroPath && (
                    <button
                      type="button"
                      className="outline-btn"
                      onClick={() => openStorageFile(item.fotoHodometroPath, `hodometro-${item.placa || item.id}.jpg`)}
                    >
                      <Camera size={15} /> Foto do hodômetro
                    </button>
                  )}
                  {hasLocation && (
                    <a
                      className="outline-btn"
                      href={`https://www.openstreetmap.org/?mlat=${item.latitude}&mlon=${item.longitude}#map=17/${item.latitude}/${item.longitude}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Ver no mapa
                    </a>
                  )}
                  {item.status === "Aguardando conferência" && (
                    <>
                      <button
                        type="button"
                        className="solid-btn"
                        disabled={Boolean(busyId)}
                        onClick={() => reviewAbastecimento(item, "Regular")}
                      >
                        Aprovar conferência
                      </button>
                      <button
                        type="button"
                        className="outline-btn"
                        disabled={Boolean(busyId)}
                        onClick={() => reviewAbastecimento(item, "Reprovado")}
                      >
                        Reprovar
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {tab === "checklists" && (
        <div className="panel" style={{ padding: 18, display: "grid", gap: 12 }}>
          {!loading && checklists.length === 0 && (
            <p>Nenhum checklist de reserva enviado pelo aplicativo até o momento.</p>
          )}
          {checklists.map((item) => {
            const respostas = Object.entries(item.respostas || {});
            const fotos = Object.entries(item.fotos || {}).filter(([, path]) => path);
            const bloqueado = item.critico && /bloqueado/i.test(String(item.status || ""));
            return (
              <article key={item.id} style={rowStyle}>
                <div style={{ minWidth: 280, flex: "1 1 380px" }}>
                  <strong>
                    <ClipboardCheck size={15} /> {item.placa || "Placa não informada"} ·{" "}
                    {item.motivoChecklist || (item.tipo === "devolucao" ? "Devolução" : "Retirada (check-in)")}
                  </strong>{" "}
                  <StatusPill status={item.status} />
                  <p style={{ margin: "6px 0" }}>
                    Matrícula {item.matricula || "não informada"} · {fmtDateTime(item.criadoEm)}
                    {item.hodometro !== undefined && item.hodometro !== null
                      ? ` · ${fmtNumber(item.hodometro)} km`
                      : ""}
                    {item.combustivelPct !== undefined && item.combustivelPct !== null
                      ? ` · combustível ${fmtNumber(item.combustivelPct)}%`
                      : ""}
                  </p>
                  {respostas.length > 0 && (
                    <ul style={{ margin: "6px 0", paddingLeft: 18 }}>
                      {respostas.map(([pergunta, resposta]) => (
                        <li key={pergunta}>
                          {pergunta}: <strong>{String(resposta)}</strong>
                        </li>
                      ))}
                    </ul>
                  )}
                  {item.observacoes && <p style={{ margin: "6px 0" }}>Observações: {item.observacoes}</p>}
                  {Number.isFinite(Number(item.latitude)) && Number(item.latitude) !== 0 && (
                    <p style={{ margin: "6px 0" }}>
                      <a href={`https://www.openstreetmap.org/?mlat=${item.latitude}&mlon=${item.longitude}#map=17/${item.latitude}/${item.longitude}`} target="_blank" rel="noreferrer">
                        Localização do checklist no mapa
                      </a>
                    </p>
                  )}
                  {fotos.length === 0 && <p style={{ margin: "6px 0" }}>Sem fotos anexadas.</p>}
                </div>
                <div style={actionsStyle}>
                  {fotos.map(([tipo, path]) => (
                    <button
                      key={tipo}
                      type="button"
                      className="outline-btn"
                      onClick={() => openStorageFile(path, `${tipo}-${item.placa || item.id}.jpg`)}
                    >
                      <Camera size={15} /> {tipo}
                    </button>
                  ))}
                  {bloqueado ? (
                    <button
                      type="button"
                      className="solid-btn"
                      disabled={Boolean(busyId)}
                      onClick={() => reviewChecklist(item, "Liberado após revisão")}
                    >
                      Liberar após revisão
                    </button>
                  ) : (
                    item.status !== "Conferido" && (
                      <button
                        type="button"
                        className="solid-btn"
                        disabled={Boolean(busyId)}
                        onClick={() => reviewChecklist(item, "Conferido")}
                      >
                        Marcar conferido
                      </button>
                    )
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {tab === "modelos" && (
        <div className="panel" style={{ padding: 18, display: "grid", gap: 12 }}>
          <p style={{ margin: 0 }}>
            Publique aqui os modelos oficiais. O condutor baixa o termo pelo aplicativo, assina e
            devolve o documento assinado na área “Meus documentos”.
          </p>
          {MODELOS.map(([tipo, titulo]) => {
            const modelo = modelos[tipo];
            const progress = uploadProgress[tipo];
            return (
              <article key={tipo} style={rowStyle}>
                <div style={{ minWidth: 280, flex: "1 1 380px" }}>
                  <strong>{titulo}</strong>
                  <p style={{ margin: "6px 0" }}>
                    {modelo
                      ? `${modelo.nome || "Arquivo publicado"} · atualizado em ${fmtDateTime(modelo.atualizadoEm)}${modelo.atualizadoPor ? ` por ${modelo.atualizadoPor}` : ""}`
                      : "Nenhum modelo publicado ainda — o condutor não consegue baixar este termo."}
                  </p>
                  {progress !== undefined && <progress max="100" value={progress} />}
                  {Array.isArray(modelo?.historico) && modelo.historico.length > 0 && (
                    <details>
                      <summary style={{ cursor: "pointer" }}>
                        {modelo.historico.length} versão(ões) anterior(es) preservada(s) no Storage
                      </summary>
                      {modelo.historico.map((versao, i) => (
                        <p key={i} style={{ margin: "6px 0", display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                          <span>
                            {versao.nome || "Arquivo anterior"} · atualizado em {fmtDateTime(versao.atualizadoEm)}
                            {versao.atualizadoPor ? ` por ${versao.atualizadoPor}` : ""}
                          </span>
                          {versao.path && (
                            <button type="button" className="outline-btn" onClick={() => openStorageFile(versao.path, versao.nome)}>
                              Baixar versão anterior
                            </button>
                          )}
                        </p>
                      ))}
                    </details>
                  )}
                </div>
                <div style={actionsStyle}>
                  {modelo?.path && (
                    <button
                      type="button"
                      className="outline-btn"
                      onClick={() => openStorageFile(modelo.path, modelo.nome)}
                    >
                      Baixar modelo atual
                    </button>
                  )}
                  <label className="solid-btn" style={{ cursor: busyId ? "wait" : "pointer" }}>
                    <FileUp size={15} /> {modelo ? "Substituir modelo" : "Publicar modelo"}
                    <input
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png"
                      disabled={Boolean(busyId)}
                      style={{ display: "none" }}
                      onChange={(event) => {
                        uploadModelo(tipo, titulo, event.target.files?.[0]);
                        event.target.value = "";
                      }}
                    />
                  </label>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
