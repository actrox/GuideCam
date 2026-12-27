import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Sheet } from "./Sheet";

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((value: boolean) => void) | null>(null);

  const confirm = useCallback<ConfirmFn>((next) => {
    resolver.current?.(false);
    setOptions(next);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const close = useCallback((value: boolean) => {
    resolver.current?.(value);
    resolver.current = null;
    setOptions(null);
  }, []);

  const api = useMemo(() => confirm, [confirm]);

  return (
    <ConfirmContext.Provider value={api}>
      {children}
      {options && (
        <Sheet
          title={options.title}
          onClose={() => close(false)}
          variant="center"
          testId="confirm-dialog"
          footer={
            <div className="button-row">
              <button type="button" className="btn btn-ghost" onClick={() => close(false)}>
                {options.cancelLabel ?? "取消"}
              </button>
              <button
                type="button"
                className={`btn ${options.danger ? "btn-danger" : "btn-primary"}`}
                onClick={() => close(true)}
              >
                {options.confirmLabel ?? "确定"}
              </button>
            </div>
          }
        >
          <p className="confirm-message">{options.message}</p>
        </Sheet>
      )}
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error("useConfirm must be used inside ConfirmProvider");
  return ctx;
}
