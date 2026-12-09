import { COMPLIANCE_LABEL } from "./compliance.js";

// Badge de status padronizado (semáforo). `status` aceita os tons
// "regular" | "attention" | "critical" | "unknown" ou um texto livre
// (ex.: "Ativo", "Vencido", "Pendente"), mapeado para o tom mais próximo.
const TEXT_TONE = [
  [/vencid|critic|bloquead|reprovad|faltante/i, "critical"],
  [/a vencer|aten|pendente|a conferir|aguardando|em an/i, "attention"],
  [/conform|regular|ativ|aprovad|conclu|ok/i, "regular"],
];

export function toneFor(value) {
  if (["regular", "attention", "critical", "unknown"].includes(value)) return value;
  const text = String(value ?? "");
  for (const [re, tone] of TEXT_TONE) if (re.test(text)) return tone;
  return "unknown";
}

export default function StatusBadge({ status, label, children }) {
  const tone = toneFor(status);
  const text = children ?? label ?? COMPLIANCE_LABEL[tone] ?? String(status ?? "");
  return (
    <span className="ds-badge" data-status={tone}>
      <i className="ds-badge-dot" aria-hidden="true" />
      {text}
    </span>
  );
}
