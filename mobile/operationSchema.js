// Contrato compartilhado de módulos. Não concede permissões: quem autoriza é
// o Firestore/Storage (condutor só acessa os próprios dados, vinculados à
// matrícula pelo claim driverId). Manutenção continua rascunho local;
// reserva, checklist, abastecimento e documentos gravam de verdade e entram
// para conferência/aprovação do gestor na web.
export const mobileModules = [
  { id: "consulta", title: "Consulta rápida de ativo", description: "CRLV, tacógrafo, fumaça preta e disponibilidade por placa", status: "active" },
  { id: "manutencao", title: "Manutenção & ocorrências", description: "Corretiva com descrição e checklist de preventiva", status: "active" },
  { id: "abastecimento", title: "Abastecimento & KM", description: "Hodômetro, litros e valores", status: "active" },
  { id: "pendencias", title: "Minhas pendências", description: "Documentos, notificações e rascunhos salvos no aparelho", status: "active" },
  { id: "documentos", title: "Meus documentos", description: "CNH, extrato e termos", status: "active" },
  { id: "reservas", title: "Reserva de carro", description: "Disponibilidade, aprovação e Outlook", status: "active" },
  { id: "checklist", title: "Checklist", description: "Retirada e devolução com fotos", status: "active" },
  { id: "veiculo", title: "Meu veículo", description: "Histórico e consumo", status: "planned" },
  { id: "multas", title: "Minhas multas", description: "Infrações e documentos", status: "planned" },
  { id: "viagens", title: "Minhas viagens", description: "Retirada e devolução", status: "planned" },
  { id: "notificacoes", title: "Notificações", description: "Avisos e pendências", status: "planned" },
];

// Fluxos de campo: cada aba tem os campos que o motorista/técnico usa em pátio.
export const fieldFlows = {
  consulta: { title: "Consulta rápida de ativo", hint: "Digite a placa para ver CRLV, tacógrafo, fumaça preta e disponibilidade." },
  manutencao: { title: "Manutenção & ocorrências", hint: "Descreva a falha. O registro fica salvo como rascunho no aparelho até a validação de um editor." },
  abastecimento: { title: "Registrar abastecimento", hint: "Foto do hodômetro, trava de km e localização exata no registro." },
  pendencias: { title: "Minhas pendências", hint: "Seus dados, notificações e rascunhos salvos neste aparelho." },
};

export const checklistPhotos = ["hodometro", "frente", "lateralDireita", "lateralEsquerda", "traseira", "teto", "pneus"];
export const checklistPreventiva = [
  "Nível de óleo e fluidos",
  "Pneus e calibragem",
  "Iluminação e sinalização",
  "Freios",
  "Documentos a bordo",
  "Itens de segurança (triângulo, extintor, macaco)",
];
export const documentTypes = ["cnh", "extrato_pontuacao", "termo_veiculo", "termo_ibutton"];
export const maintenanceTypes = ["Corretiva", "Preventiva", "Inspeção"];

export function fuelTotal(liters, price) {
  const l = Number(liters), p = Number(price);
  return Number.isFinite(l) && Number.isFinite(p) && l > 0 && p > 0 ? Math.round(l * p * 100) / 100 : null;
}
export function fuelAverage(previousKm, currentKm, liters) {
  const d = Number(currentKm) - Number(previousKm), l = Number(liters);
  return Number.isFinite(d) && Number.isFinite(l) && d > 0 && l > 0 ? d / l : null;
}
// Classificação local de vencimento (mesma regra do web: 30 dias).
export function daysUntilMobile(isoDate) {
  if (!/^\d{4}-\d{2}-\d{2}/.test(String(isoDate || "").slice(0, 10))) return null;
  const target = Date.parse(`${String(isoDate).slice(0, 10)}T00:00:00Z`);
  const now = new Date();
  return Math.round((target - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
}
export function plateId(plate) {
  return String(plate || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}
