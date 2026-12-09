// Cards de KPI com semáforo de conformidade.
// items: [{ label, value, hint, tone: "regular"|"attention"|"critical"|"neutral", onClick }]
export default function KpiCards({ items = [], ariaLabel = "Indicadores de conformidade" }) {
  return (
    <div className="ds-kpi-grid" role="group" aria-label={ariaLabel}>
      {items.map((item) => {
        const inner = (
          <>
            <small>{item.label}</small>
            <strong className="tabular-nums">{item.value ?? "—"}</strong>
            {item.hint ? <span>{item.hint}</span> : null}
          </>
        );
        const cls = `ds-kpi${item.tone ? ` ds-kpi--${item.tone}` : ""}`;
        return item.onClick ? (
          <button key={item.label} type="button" className={cls} onClick={item.onClick}>
            {inner}
          </button>
        ) : (
          <article key={item.label} className={cls}>
            {inner}
          </article>
        );
      })}
    </div>
  );
}
