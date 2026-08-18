"use client";

import { useEffect } from "react";

interface ActiveSheetGesture {
  pointerId: number;
  sheet: HTMLElement;
  startY: number;
  lastY: number;
  lastAt: number;
  previousY: number;
  previousAt: number;
}

function standalonePhone(): boolean {
  return document.documentElement.dataset.lifeosStandalone === "true"
    && window.matchMedia("(max-width: 720px)").matches;
}

function resetSheet(sheet: HTMLElement): void {
  sheet.style.transition = "transform 220ms cubic-bezier(.22,.72,.2,1)";
  sheet.style.transform = "translate3d(0,0,0)";
  window.setTimeout(() => {
    sheet.style.removeProperty("transition");
    sheet.style.removeProperty("transform");
    sheet.style.removeProperty("will-change");
  }, 230);
}

export function MobileSheetGestures() {
  useEffect(() => {
    if (!standalonePhone()) return;

    const root = document.documentElement;
    let gesture: ActiveSheetGesture | null = null;

    const syncSheetState = () => {
      const open = Boolean(document.querySelector(".sheet-backdrop .add-sheet"));
      if (open) root.dataset.lifeosSheetOpen = "true";
      else delete root.dataset.lifeosSheetOpen;
    };

    const sheetObserver = new MutationObserver(syncSheetState);
    sheetObserver.observe(document.body, { childList: true, subtree: true });
    syncSheetState();

    const onPointerDown = (event: PointerEvent) => {
      if (!event.isPrimary || (event.pointerType !== "touch" && event.pointerType !== "pen")) return;
      if (!(event.target instanceof Element)) return;
      if (event.target.closest("button, input, textarea, select, a, [role='button']")) return;
      const sheet = event.target.closest<HTMLElement>(".add-sheet");
      if (!sheet) return;
      const rect = sheet.getBoundingClientRect();
      if (event.clientY - rect.top > 78) return;

      gesture = {
        pointerId: event.pointerId,
        sheet,
        startY: event.clientY,
        lastY: event.clientY,
        lastAt: event.timeStamp,
        previousY: event.clientY,
        previousAt: event.timeStamp,
      };
      sheet.style.willChange = "transform";
      sheet.style.transition = "none";
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!gesture || gesture.pointerId !== event.pointerId) return;
      const dy = event.clientY - gesture.startY;
      if (dy <= 0) {
        gesture.sheet.style.transform = "translate3d(0,0,0)";
        return;
      }
      gesture.previousY = gesture.lastY;
      gesture.previousAt = gesture.lastAt;
      gesture.lastY = event.clientY;
      gesture.lastAt = event.timeStamp;
      const resisted = Math.min(210, dy * .68);
      gesture.sheet.style.transform = `translate3d(0,${resisted}px,0)`;
    };

    const finish = (event: PointerEvent) => {
      if (!gesture || gesture.pointerId !== event.pointerId) return;
      const current = gesture;
      gesture = null;

      const dy = Math.max(0, current.lastY - current.startY);
      const elapsed = Math.max(8, current.lastAt - current.previousAt);
      const velocity = (current.lastY - current.previousY) / elapsed;
      const closeButton = current.sheet.querySelector<HTMLButtonElement>(
        'button[aria-label="Close"], button[aria-label^="Close "]',
      );
      const shouldDismiss = !closeButton?.disabled && (dy > 112 || (dy > 52 && velocity > .65));

      if (!shouldDismiss || !closeButton) {
        resetSheet(current.sheet);
        return;
      }

      current.sheet.style.transition = "transform 190ms cubic-bezier(.32,.72,0,1)";
      current.sheet.style.transform = "translate3d(0,105%,0)";
      window.setTimeout(() => closeButton.click(), 145);
    };

    const cancel = (event: PointerEvent) => {
      if (!gesture || gesture.pointerId !== event.pointerId) return;
      const sheet = gesture.sheet;
      gesture = null;
      resetSheet(sheet);
    };

    document.addEventListener("pointerdown", onPointerDown, { passive: true });
    document.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerup", finish, { passive: true });
    document.addEventListener("pointercancel", cancel, { passive: true });
    return () => {
      sheetObserver.disconnect();
      delete root.dataset.lifeosSheetOpen;
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerup", finish);
      document.removeEventListener("pointercancel", cancel);
    };
  }, []);

  return null;
}
