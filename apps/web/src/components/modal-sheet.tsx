"use client";

import { useEffect, useRef, type ReactNode, type RefObject } from "react";

const MODAL_FOCUSABLE = [
  "button:not([disabled])",
  "a[href]",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

interface ModalFocusOptions {
  onClose?: () => void;
  initialFocusRef?: RefObject<HTMLElement | null>;
}

/** Shared focus behavior for custom LifeOS modal surfaces that cannot use <dialog>. */
export function useModalFocus<T extends HTMLElement>(
  open: boolean,
  options: ModalFocusOptions = {},
) {
  const dialogRef = useRef<T>(null);
  const onCloseRef = useRef(options.onClose);
  const initialFocusRef = useRef(options.initialFocusRef);

  useEffect(() => {
    onCloseRef.current = options.onClose;
    initialFocusRef.current = options.initialFocusRef;
  });

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = window.requestAnimationFrame(() => {
      const explicit = initialFocusRef.current?.current;
      const autofocus = dialog.querySelector<HTMLElement>("[autofocus]");
      const first = dialog.querySelector<HTMLElement>(MODAL_FOCUSABLE);
      (explicit ?? autofocus ?? first ?? dialog).focus({ preventScroll: true });
    });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && onCloseRef.current) {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(MODAL_FOCUSABLE));
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus({ preventScroll: true });
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !dialog.contains(active))) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!event.shiftKey && (active === last || !dialog.contains(active))) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown);
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [open]);

  return dialogRef;
}

/** Native modal layer supplies focus containment, Escape and focus restoration. */
export function ModalSheet({ children, className = "", label, onClose, busy = false }: {
  children: ReactNode; className?: string; label: string; onClose(): void; busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = ref.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    element?.showModal();
    return () => { element?.close(); previous?.focus({ preventScroll: true }); };
  }, []);
  return <dialog ref={ref} className={`lifeos-modal-sheet ${className}`} aria-label={label}
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
    onClick={event => {
      if (busy || event.target !== event.currentTarget) return;
      const box = event.currentTarget.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) onClose();
    }}>{children}</dialog>;
}
