"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** The dialog is also the target for its own margin, so compare places: only a tap beside the sheet closes it. */
function isOutside(sheet: HTMLElement, { clientX, clientY }: { clientX: number; clientY: number }): boolean {
  const box = sheet.getBoundingClientRect();
  return clientX < box.left || clientX > box.right || clientY < box.top || clientY > box.bottom;
}

/** The second tap of a quick double tap lands beside the sheet the first one opened. */
export const SETTLE_MS = 400;
const DOUBLE_TAP_MS = 300;

/** Native modal layer supplies focus containment, Escape and focus restoration. */
export function ModalSheet({ children, className = "", label, onClose, busy = false, calm = false }: {
  children: ReactNode; className?: string; label: string; onClose(): void; busy?: boolean;
  /** Focus the sheet instead of its first field, which would bring up the keyboard over a list. */
  calm?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedInside = useRef(false);
  const typed = useRef(false);
  const openedAt = useRef(0);
  useEffect(() => {
    const element = ref.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    element?.showModal();
    typed.current = false;
    openedAt.current = performance.now();
    if (calm) element?.focus({ preventScroll: true });
    return () => { element?.close(); previous?.focus({ preventScroll: true }); };
  }, [calm]);
  return <dialog ref={ref} tabIndex={calm ? -1 : undefined} className={`lifeos-modal-sheet ${className}`} aria-label={label}
    // The same second tap can also land on whatever the sheet has there. A key press or a script has detail 0.
    // A result tapped after typing is a new gesture. Keep the backdrop guard independent.
    onInputCapture={event => {
      if (event.target instanceof HTMLInputElement && event.target.matches('input[type="search"], input[type="text"], input:not([type])')) typed.current = true;
    }}
    onClickCapture={event => { if (!typed.current && event.detail && performance.now() - openedAt.current < DOUBLE_TAP_MS) { event.preventDefault(); event.stopPropagation(); } }}
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
    onPointerDown={event => { pressedInside.current = event.target !== event.currentTarget || !isOutside(event.currentTarget, event); }}
    onClick={event => {
      // Selecting text and letting go outside the sheet also ends in a click on the dialog.
      if (busy || pressedInside.current || event.target !== event.currentTarget) return;
      if (performance.now() - openedAt.current < SETTLE_MS) return;
      if (isOutside(event.currentTarget, event)) onClose();
    }}>{children}</dialog>;
}
