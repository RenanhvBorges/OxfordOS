"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui";

/**
 * Pop-up de confirmação (modal nativo <dialog>: foco preso, Esc fecha).
 * Usado antes de ações irreversíveis, como a decisão do cliente no portal.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  confirmVariant = "primary",
  pending = false,
  pendingLabel = "Registrando…",
  confirmDisabled = false,
  hideConfirm = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  children?: React.ReactNode;
  confirmLabel: string;
  confirmVariant?: "primary" | "danger" | "accent";
  pending?: boolean;
  pendingLabel?: string;
  /** Ex: motivo obrigatório ainda não preenchido. */
  confirmDisabled?: boolean;
  /** Ação indisponível: mostra só "Voltar". */
  hideConfirm?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!pending) onCancel();
      }}
      onClick={(e) => {
        // Clique no fundo escurecido fecha.
        if (e.target === ref.current && !pending) onCancel();
      }}
      className="m-auto w-[min(92vw,28rem)] rounded-xl border border-ink-200 bg-white p-0 shadow-xl backdrop:bg-ink-950/40"
    >
      <div className="p-6">
        <h2 className="font-display text-xl text-ink-950">{title}</h2>
        {children && <div className="mt-2 space-y-2 text-sm text-ink-600">{children}</div>}
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" onClick={onCancel} disabled={pending}>
            Voltar
          </Button>
          {!hideConfirm && (
            <Button
              variant={confirmVariant}
              onClick={onConfirm}
              disabled={pending || confirmDisabled}
            >
              {pending ? pendingLabel : confirmLabel}
            </Button>
          )}
        </div>
      </div>
    </dialog>
  );
}
