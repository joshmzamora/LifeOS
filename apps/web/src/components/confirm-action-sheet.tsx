"use client";

import { useRef } from "react";
import { createPortal } from "react-dom";
import { confirmActionSheetStyles as styles } from "@/components/lifeos-style-classes";
import { useModalFocus } from "@/components/modal-sheet";

interface ConfirmActionSheetProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  pending?: boolean;
  destructive?: boolean;
  onConfirm(): void;
  onCancel(): void;
}

export function ConfirmActionSheet({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  pending = false,
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmActionSheetProps) {
  const cancelButton = useRef<HTMLButtonElement>(null);
  const panel = useModalFocus<HTMLElement>(open, {
    onClose: pending ? undefined : onCancel,
    initialFocusRef: cancelButton,
  });

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className={styles.backdrop}
      role="presentation"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget && !pending) onCancel();
      }}
    >
      <section
        ref={panel}
        className={styles.panel}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-action-title"
        aria-describedby="confirm-action-message"
        tabIndex={-1}
      >
        <div className={styles.copy}>
          <h2 id="confirm-action-title">{title}</h2>
          <p id="confirm-action-message">{message}</p>
        </div>
        <div className={styles.actions}>
          <button ref={cancelButton} type="button" onClick={onCancel} disabled={pending}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={destructive ? styles.destructive : undefined}
            onClick={onConfirm}
            disabled={pending}
          >
            {pending ? "Working…" : confirmLabel}
          </button>
        </div>
      </section>
    </div>,
    document.body,
  );
}
