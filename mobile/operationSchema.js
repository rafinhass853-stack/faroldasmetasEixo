// Contrato operacional do Mobile com fleet_operacoes na Web.
// Nunca usar estes validadores no lugar das regras de seguranca do Firebase.
export const mobileModules = [
  { id: "documentos", title: "Minha documentação", description: "CNH, extrato e termos", status: "planned" },
  { id: "reservas", title: "Agendar viagem", description: "Disponibilidade e aprovação", status: "planned" },
  { id: "checklist", title: "Checklist", description: "Inspeção vinculada ao veículo", status: "active" },
  { id: "abastecimento", title: "Abastecimento", description: "Hodômetro, litros e valores", status: "planned" },
  { id: "veiculo", title: "Meu veículo", description: "Histórico e consumo", status: "planned" },
  { id: "multas", title: "Minhas multas", description: "Infrações e documentos", status: "planned" },
  { id: "manutencao", title: "Manutenção", description: "Solicitações e planos de ação", status: "planned" },
  { id: "viagens", title: "Minhas viagens", description: "Retirada e devolução", status: "planned" },
  { id: "notificacoes", title: "Notificações", description: "Avisos e pendências", status: "planned" },
];

export const checklistPhotos = ["hodometro", "frente", "lateralDireita", "lateralEsquerda", "traseira", "teto", "pneus"];
export const documentTypes = ["cnh", "extrato_pontuacao", "termo_veiculo", "termo_ibutton"];
export const checklistKinds = ["Saída", "Retorno", "Inspeção periódica"];
export const conditions = ["OK", "Atenção", "Não se aplica"];
export const documentConditions = ["OK", "Pendente"];

export const emptyChecklist = () => ({
  tipo: "Saída",
  hodometro: "",
  pneus: "OK",
  iluminacao: "OK",
  documentos: "OK",
  observacoes: "",
});

export function validateChecklist(input, plate) {
  const errors = [];
  if (!/^[A-Z]{3}-?[0-9A-Z]{4}$/.test(String(plate || "").toUpperCase())) {
    errors.push("O veículo associado ao cadastro não tem uma placa válida.");
  }
  const km = Number(input.hodometro);
  if (!String(input.hodometro ?? "").trim() || !Number.isFinite(km) || km < 0 || km > 5000000) {
    errors.push("Informe um hodômetro entre 0 e 5.000.000 km.");
  }
  if (!checklistKinds.includes(input.tipo)) errors.push("Selecione um tipo de checklist válido.");
  if (!conditions.includes(input.pneus) || !conditions.includes(input.iluminacao)) {
    errors.push("Revise as condições dos pneus e da iluminação.");
  }
  if (!documentConditions.includes(input.documentos)) errors.push("Revise a documentação.");
  if (String(input.observacoes || "").length > 2000) {
    errors.push("As observações devem ter até 2.000 caracteres.");
  }
  return errors;
}

export function buildChecklistOperation({ input, profile, driverId, uid, timestamp }) {
  const placa = String(profile?.placaVeiculo || "").toUpperCase().trim();
  const errors = validateChecklist(input, placa);
  if (!driverId || !uid || errors.length) throw new Error(errors[0] || "Identificação do condutor ausente.");
  const updated = timestamp || new Date().toISOString();
  return {
    schemaVersion: 1,
    origem: "Mobile EIXO SP",
    tipo: "modulo_checklist",
    modulo: "checklist",
    titulo: "Checklist",
    condutorId: driverId,
    uid,
    status: "Pendente",
    dados: {
      placa,
      condutor: String(profile?.nome || "").slice(0, 150),
      data: updated.slice(0, 10),
      tipo: input.tipo,
      hodometro: Number(input.hodometro),
      pneus: input.pneus,
      iluminacao: input.iluminacao,
      documentos: input.documentos,
      observacoes: String(input.observacoes || "").trim(),
    },
    criadoEm: updated,
    atualizadoEm: updated,
  };
}

export function fuelTotal(liters, price) {
  const l = Number(liters), p = Number(price);
  return Number.isFinite(l) && Number.isFinite(p) && l > 0 && p > 0 ? Math.round(l * p * 100) / 100 : null;
}

export function fuelAverage(previousKm, currentKm, liters) {
  const d = Number(currentKm) - Number(previousKm), l = Number(liters);
  return Number.isFinite(d) && Number.isFinite(l) && d > 0 && l > 0 ? d / l : null;
}
