import { useEffect, type ReactNode } from "react";
import { Icon } from "./Icon";

export interface SheetProps {
  title?: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: "auto" | "tall" | "full";
  testId?: string;
  variant?: "sheet" | "center";
}

export function Sheet({
  title,
  subtitle,
  onClose,
  children,
  footer,
  size = "auto",
  testId,
  variant = "sheet",
}: SheetProps) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className={`overlay ${variant === "center" ? "overlay-center" : "overlay-sheet"}`}
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className={`sheet sheet-${size} ${variant === "center" ? "sheet-center" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title ?? "面板"}
        data-testid={testId}
      >
        {variant === "sheet" && <div className="sheet-grabber" aria-hidden="true" />}
        {(title || subtitle) && (
          <header className="sheet-header">
            <div>
              {title && <h2 className="sheet-title">{title}</h2>}
              {subtitle && <p className="sheet-subtitle">{subtitle}</p>}
            </div>
            <button type="button" className="icon-button" aria-label="关闭" onClick={onClose}>
              <Icon name="close" size={20} />
            </button>
          </header>
        )}
        <div className="sheet-body">{children}</div>
        {footer && <footer className="sheet-footer">{footer}</footer>}
      </section>
    </div>
  );
}
