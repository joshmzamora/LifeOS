"use client";

import { useEffect } from "react";

const EDITABLE = "input, textarea, select, [contenteditable='true']";
const INTERACTIVE = "button, input, select, textarea, a, [contenteditable='true']";

type KeyboardDrag = {
  editor: HTMLElement;
  pointerId: number;
  startX: number;
  startY: number;
};

type SheetDrag = {
  sheet: HTMLElement;
  backdrop: HTMLElement | null;
  sheetHeight: number;
  pointerId: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  previousY: number;
  previousAt: number;
  lastAt: number;
};

export function NativeSheetGestures() {
  useEffect(() => {
    const root = document.documentElement;
    const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const pendingTimeouts = new Map<HTMLElement, number>();
    let drag: SheetDrag | null = null;
    let keyboardDrag: KeyboardDrag | null = null;

    const later = (sheet: HTMLElement, callback: () => void, delay: number) => {
      const id = window.setTimeout(() => {
        pendingTimeouts.delete(sheet);
        callback();
      }, delay);
      pendingTimeouts.set(sheet, id);
    };

    const reset = (sheet: HTMLElement) => {
      sheet.removeAttribute("data-lifeos-dragging");
      sheet.style.removeProperty("transform");
      sheet.style.removeProperty("transition");
      sheet.style.removeProperty("--lifeos-sheet-drag-progress");
      const backdrop = sheet.closest(".sheet-backdrop") as HTMLElement | null;
      backdrop?.style.removeProperty("opacity");
      backdrop?.style.removeProperty("transition");
    };

    const focusedEditor = () => {
      const active = document.activeElement;
      return active instanceof HTMLElement && active.matches(EDITABLE) ? active : null;
    };

    const latestPointerSample = (event: PointerEvent) => {
      const coalesced = event.getCoalescedEvents?.();
      return coalesced?.length ? coalesced[coalesced.length - 1] : event;
    };

    const snapBack = (current: SheetDrag) => {
      const reducedMotion = motionPreference.matches;
      const distance = Math.max(0, current.lastY - current.startY);
      const duration = reducedMotion ? 0 : Math.min(360, 220 + distance * 0.55);

      current.sheet.style.transition = `transform ${duration}ms var(--ease)`;
      current.sheet.style.transform = "translate3d(0,0,0) scale(1)";
      current.sheet.style.setProperty("--lifeos-sheet-drag-progress", "0");

      if (current.backdrop) {
        current.backdrop.style.transition = `opacity ${reducedMotion ? 0 : Math.min(240, duration)}ms var(--ease)`;
        current.backdrop.style.opacity = "1";
      }

      later(current.sheet, () => reset(current.sheet), duration + 12);
    };

    const onPointerDown = (event: PointerEvent) => {
      if (root.dataset.lifeosStandalone !== "true") return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      // Only the initiating finger owns the gesture, including keyboard dismissal.
      if (drag || keyboardDrag) return;

      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;

      const editor = focusedEditor();
      const scrollSurface = target.closest(".workspace, .add-sheet");
      if (editor && scrollSurface && !target.closest(EDITABLE)) {
        keyboardDrag = {
          editor,
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
        };
      }

      const sheet = target.closest(".add-sheet") as HTMLElement | null;
      if (!sheet || target.closest(INTERACTIVE)) return;

      const header = target.closest(".add-sheet .sheet-header");
      const bounds = sheet.getBoundingClientRect();
      const inGrabZone = event.clientY >= bounds.top && event.clientY <= bounds.top + 48;
      if (!header && !inGrabZone) return;

      // A new drag supersedes the old settle/dismiss animation for this sheet.
      const pending = pendingTimeouts.get(sheet);
      if (pending !== undefined) {
        window.clearTimeout(pending);
        pendingTimeouts.delete(sheet);
        reset(sheet);
      }
      const now = performance.now();
      drag = {
        sheet,
        backdrop: sheet.closest(".sheet-backdrop") as HTMLElement | null,
        sheetHeight: Math.max(1, bounds.height),
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        previousY: event.clientY,
        previousAt: now,
        lastAt: now,
      };

      sheet.setAttribute("data-lifeos-dragging", "true");
      sheet.style.transition = "none";
      sheet.setPointerCapture?.(event.pointerId);
    };

    const onPointerMove = (event: PointerEvent) => {
      const sample = latestPointerSample(event);

      if (keyboardDrag?.pointerId === event.pointerId) {
        const deltaY = Math.abs(sample.clientY - keyboardDrag.startY);
        const deltaX = Math.abs(sample.clientX - keyboardDrag.startX);
        if (deltaY > 12 && deltaY > deltaX * 1.08) {
          keyboardDrag.editor.blur();
          keyboardDrag = null;
        }
      }

      if (!drag || drag.pointerId !== event.pointerId) return;

      const totalX = sample.clientX - drag.startX;
      const totalY = sample.clientY - drag.startY;
      if (Math.abs(totalX) > 10 && Math.abs(totalX) > Math.abs(totalY) * 1.15) {
        const current = drag;
        drag = null;
        snapBack(current);
        return;
      }

      event.preventDefault();
      const now = performance.now();
      drag.previousY = drag.lastY;
      drag.previousAt = drag.lastAt;
      drag.lastX = sample.clientX;
      drag.lastY = sample.clientY;
      drag.lastAt = now;

      const rawDelta = sample.clientY - drag.startY;
      const resisted = rawDelta < 0
        ? Math.max(-14, rawDelta * 0.12)
        : rawDelta < 160
          ? rawDelta
          : 160 + (rawDelta - 160) * 0.35;
      const downward = Math.max(0, resisted);
      const progress = Math.min(1, downward / Math.max(300, drag.sheetHeight * 0.45));

      drag.sheet.style.setProperty("--lifeos-sheet-drag-progress", String(progress));
      drag.sheet.style.transform = `translate3d(0,${resisted}px,0) scale(${Math.max(0.978, 1 - downward / 16000)})`;
      if (drag.backdrop) drag.backdrop.style.opacity = String(Math.max(0.14, 1 - progress * 0.86));
    };

    const finish = (event: PointerEvent) => {
      if (keyboardDrag?.pointerId === event.pointerId) keyboardDrag = null;
      if (!drag || drag.pointerId !== event.pointerId) return;

      const current = drag;
      drag = null;

      const delta = Math.max(0, current.lastY - current.startY);
      const sampleMs = Math.max(1, current.lastAt - current.previousAt);
      const velocity = Math.max(0, (current.lastY - current.previousY) / sampleMs);
      const threshold = Math.min(190, Math.max(112, current.sheetHeight * 0.18));
      const projected = delta + velocity * 190;
      const dismiss = projected >= threshold || (delta >= 48 && velocity >= 0.55);

      if (!dismiss) {
        snapBack(current);
        return;
      }

      const reducedMotion = motionPreference.matches;
      const duration = reducedMotion ? 0 : Math.max(165, Math.min(245, 235 - velocity * 45));
      current.sheet.style.transition = `transform ${duration}ms var(--ease)`;
      current.sheet.style.transform = "translate3d(0,105dvh,0) scale(.975)";
      current.sheet.style.setProperty("--lifeos-sheet-drag-progress", "1");

      if (current.backdrop) {
        current.backdrop.style.transition = `opacity ${reducedMotion ? 0 : Math.min(190, duration)}ms var(--ease)`;
        current.backdrop.style.opacity = "0";
      }

      later(current.sheet, () => {
        // A removed sheet must not dismiss whatever the user opened next.
        // Send Escape from the sheet: some editors listen on document, which never sees a window event.
        if (current.sheet.isConnected) current.sheet.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
        reset(current.sheet);
      }, duration + 4);
    };

    const cancel = (event: PointerEvent) => {
      if (keyboardDrag?.pointerId === event.pointerId) keyboardDrag = null;
      if (!drag || drag.pointerId !== event.pointerId) return;
      const current = drag;
      drag = null;
      snapBack(current);
    };

    document.addEventListener("pointerdown", onPointerDown, { passive: true });
    document.addEventListener("pointermove", onPointerMove, { passive: false });
    document.addEventListener("pointerup", finish, { passive: true });
    document.addEventListener("pointercancel", cancel, { passive: true });
    document.addEventListener("lostpointercapture", cancel, { passive: true });

    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerup", finish);
      document.removeEventListener("pointercancel", cancel);
      document.removeEventListener("lostpointercapture", cancel);
      for (const [sheet, timeout] of pendingTimeouts) {
        window.clearTimeout(timeout);
        reset(sheet);
      }
      pendingTimeouts.clear();
      if (drag) reset(drag.sheet);
    };
  }, []);

  return null;
}
