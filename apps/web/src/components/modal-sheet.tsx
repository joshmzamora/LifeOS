"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** Native modal layer supplies focus containment, Escape and focus restoration. */
export function ModalSheet({ children, className = "", label, onClose, busy = false, calm = false }: {
  children: ReactNode; className?: string; label: string; onClose(): void; busy?: boolean;
  /** Focus the sheet instead of its first field, which would bring up the keyboard over a list. */
  calm?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedInside = useRef(false);
  useEffect(() => {
    const element = ref.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    element?.showModal();
    if (calm) element?.focus({ preventScroll: true });
    return () => { element?.close(); previous?.focus({ preventScroll: true }); };
  }, [calm]);
  return <dialog ref={ref} tabIndex={calm ? -1 : undefined} className={`lifeos-modal-sheet ${className}`} aria-label={label}
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
    onPointerDown={event => { pressedInside.current = event.target !== event.currentTarget; }}
    onClick={event => {
      // Selecting text and letting go outside the sheet also ends in a click on the dialog.
      if (busy || pressedInside.current || event.target !== event.currentTarget) return;
      const box = event.currentTarget.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) onClose();
    }}>{children}</dialog>;
}
