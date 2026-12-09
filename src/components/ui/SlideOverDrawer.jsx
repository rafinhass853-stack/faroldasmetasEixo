import { useEffect } from "react";

// Gaveta lateral (slide-over drawer): exibe o dossiê completo de um
// veículo, motorista ou multa sem tirar o usuário da tabela atual.
export default function SlideOverDrawer({ open, title, subtitle, onClose, children, footer }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === "Escape") onClose?.(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="ds-drawer-backdrop" onClick={onClose} role="presentation">
      <aside
        className="ds-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="ds-drawer-head">
          <div>
            <div className="eyebrow">DOSSIÊ</div>
            <h2>{title}</h2>
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          <button type="button" className="ds-drawer-close" onClick={onClose} aria-label="Fechar dossiê">
            ×
          </button>
        </header>
        <div className="ds-drawer-body">{children}</div>
        {footer ? <footer className="ds-drawer-foot">{footer}</footer> : null}
      </aside>
    </div>
  );
}
