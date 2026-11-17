"use client";

import { useEffect, useRef } from "react";

const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Focus and keyboard ownership for the two non-native modal surfaces which
 * must retain their existing backdrop and responsive sheet presentation.
 * Nested confirmations may suspend this trap while they own focus.
 */
export function useManagedModalKeyboard({
  open,
  selector,
  stage,
  initialSelector,
  suspended = false,
  onEscape,
}: {
  open: boolean;
  selector: string;
  stage: string;
  initialSelector?: string;
  suspended?: boolean;
  onEscape(): void;
}) {
  const escapeRef = useRef(onEscape);
  useEffect(() => { escapeRef.current = onEscape; }, [onEscape]);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => { if (opener?.isConnected) opener.focus({ preventScroll: true }); };
  }, [open]);

  useEffect(() => {
    if (!open || suspended) return;
    const frame = requestAnimationFrame(() => {
      const dialog = document.querySelector<HTMLElement>(selector);
      const preferred = initialSelector ? dialog?.querySelector<HTMLElement>(initialSelector) : null;
      (preferred ?? dialog)?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [open, stage, suspended, selector, initialSelector]);

  useEffect(() => {
    if (!open || suspended) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        escapeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = document.querySelector<HTMLElement>(selector);
      if (!dialog) return;
      const controls = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)]
        .filter((element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== "hidden");
      if (!controls.length) { event.preventDefault(); dialog.focus(); return; }
      const first = controls[0];
      const last = controls[controls.length - 1];
      const active = document.activeElement;
      if (!dialog.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && (active === first || active === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open, suspended, selector]);
}
