// Helpers partilhados de conformidade (gestão por exceção).
// Não alteram regras de negócio: apenas classificam uma data de validade
// já existente no cadastro em Conforme / Atenção / Crítico.
export function parseBRDate(value) {
  const s = String(value ?? "").trim();
  const br = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (br) return `${br[3]}-${br[2].padStart(2, "0")}-${br[1].padStart(2, "0")}`;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return "";
}

export function daysUntil(value) {
  const iso = parseBRDate(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const target = Date.parse(`${iso}T00:00:00Z`);
  if (!Number.isFinite(target)) return null;
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target - today) / 86400000);
}

// Semáforo de conformidade: Verde = Conforme, Âmbar = vence em 30 dias,
// Vermelho = vencido. `null` (sem data) é "sem informação", não conforme.
export function complianceStatus(value) {
  const days = daysUntil(value);
  if (days === null) return "unknown";
  if (days < 0) return "critical";
  if (days <= 30) return "attention";
  return "regular";
}

export const COMPLIANCE_LABEL = {
  regular: "Conforme",
  attention: "Atenção · vence em 30 dias",
  critical: "Crítico · vencido",
  unknown: "Sem validade informada",
};

export function summarizeCompliance(dates) {
  const out = { regular: 0, attention: 0, critical: 0, unknown: 0, total: 0 };
  for (const d of dates || []) {
    out.total += 1;
    out[complianceStatus(d)] += 1;
  }
  return out;
}
