"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { SETTLE_MS } from "@/components/modal-sheet";
import { confirmActionSheetStyles as styles } from "@/components/lifeos-style-classes";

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

const FOCUSABLE_SELECTOR = [
  "button:not(:disabled)",
  "[href]",
  "input:not(:disabled)",
  "select:not(:disabled)",
  "textarea:not(:disabled)",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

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
  const panel = useRef<HTMLElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const openedAt = useRef(0);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    openedAt.current = performance.now();
    const focusTimer = window.setTimeout(() => {
      const target = cancelButton.current?.disabled ? panel.current : cancelButton.current;
      target?.focus({ preventScroll: true });
    }, 0);
    return () => {
      window.clearTimeout(focusTimer);
      previous?.focus({ preventScroll: true });
    };
  }, [open]);

  // Disabled actions cannot retain keyboard focus while a request is in flight.
  // Keep focus in the dialog, then return it to Cancel if the request finishes.
  useEffect(() => {
    if (!open) return;
    if (pending) {
      panel.current?.focus({ preventScroll: true });
    } else if (document.activeElement === panel.current) {
      cancelButton.current?.focus({ preventScroll: true });
    }
  }, [open, pending]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        // Keep the confirmation's Escape from reaching the editor or page beneath it.
        event.preventDefault();
        event.stopPropagation();
        if (!pending) onCancel();
        return;
      }
      if (event.key !== "Tab") return;

      const dialog = panel.current;
      if (!dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !dialog.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !dialog.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [open, pending, onCancel]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className={styles.backdrop}
      role="presentation"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget && !pending && performance.now() - openedAt.current >= SETTLE_MS) onCancel();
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
