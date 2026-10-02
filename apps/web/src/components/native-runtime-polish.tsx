"use client";
import { profileSessionStorage } from "@/lib/storage/profile-storage";

import { useEffect } from "react";

type CoreView = "today" | "todo" | "week" | "inbox" | "settings";

type ActionSheetDrag = {
  pointerId: number;
  sheet: HTMLElement;
  layer: HTMLElement;
  startY: number;
  lastY: number;
  lastAt: number;
  previousY: number;
  previousAt: number;
};

const SCROLL_KEY = "lifeos.native.tab-scroll.v1";
const TOUCH_QUERY = "(max-width: 1024px)";

function standaloneLifeOS(): boolean {
  return document.documentElement.dataset.lifeosStandalone === "true";
}

function currentCoreView(): CoreView | null {
  const value = document.querySelector<HTMLElement>(".mobile-nav-wrap .primary-nav[data-active-view]")?.dataset.activeView
    ?? document.querySelector<HTMLElement>(".sidebar .primary-nav[data-active-view]")?.dataset.activeView;
  return value === "today" || value === "todo" || value === "week" || value === "inbox" || value === "settings"
    ? value
    : null;
}

function workspace(): HTMLElement | null {
  return document.querySelector<HTMLElement>(".workspace");
}

function navButtonView(button: HTMLButtonElement): CoreView | null {
  const label = button.textContent?.replace(/\s+/g, " ").trim().toLowerCase();
  if (label === "today") return "today";
  if (label === "to do") return "todo";
  if (label === "week" || label === "calendar") return "week";
  return null;
}

function visibleFormControls(sheet: HTMLElement): HTMLElement[] {
  return Array.from(sheet.querySelectorAll<HTMLElement>("input, textarea, select, button"))
    .filter((element) => {
      if (element instanceof HTMLButtonElement && element.type === "button") return false;
      if (element instanceof HTMLInputElement && element.type === "hidden") return false;
      if (element.matches(":disabled")) return false;
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
}

function resetActionSheetDrag(drag: ActionSheetDrag, animate = true): void {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const duration = animate && !reduced ? 190 : 0;
  drag.sheet.style.transition = duration
    ? "transform 190ms cubic-bezier(.2,.88,.24,1.05)"
    : "none";
  drag.sheet.style.transform = "translate3d(0,0,0) scale(1)";
  drag.layer.style.transition = duration ? "background 150ms ease" : "none";
  drag.layer.style.backgroundColor = "";
  delete drag.sheet.dataset.lifeosActionDragging;
  window.setTimeout(() => {
    if (!drag.sheet.isConnected) return;
    drag.sheet.style.removeProperty("transition");
    drag.sheet.style.removeProperty("transform");
    drag.sheet.style.removeProperty("will-change");
    drag.layer.style.removeProperty("transition");
    drag.layer.style.removeProperty("background-color");
  }, duration + 12);
}

export function NativeRuntimePolish() {
  useEffect(() => {
    if (!standaloneLifeOS()) return;

    const media = window.matchMedia(TOUCH_QUERY);
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const positions: Partial<Record<CoreView, number>> = {};
    let activeView = currentCoreView();
    let syncFrame = 0;
    let actionDrag: ActionSheetDrag | null = null;

    try {
      const saved = JSON.parse(profileSessionStorage().getItem(SCROLL_KEY) ?? "{}") as Partial<Record<CoreView, number>>;
      for (const view of ["today", "todo", "week", "inbox", "settings"] as CoreView[]) {
        const value = saved[view];
        if (typeof value === "number" && Number.isFinite(value) && value >= 0) positions[view] = value;
      }
    } catch {
      // Scroll restoration remains useful even without storage.
    }

    const persistScroll = () => {
      const view = activeView;
      const surface = workspace();
      if (view && surface) positions[view] = surface.scrollTop;
      try {
        profileSessionStorage().setItem(SCROLL_KEY, JSON.stringify(positions));
      } catch {
        // Optional state only.
      }
    };

    const annotateFormInputs = () => {
      if (!media.matches) return;
      document.querySelectorAll<HTMLInputElement>('.add-sheet input[type="number"]').forEach((input) => {
        input.inputMode = "decimal";
      });
      document.querySelectorAll<HTMLInputElement>('.add-sheet input[type="date"]').forEach((input) => {
        input.enterKeyHint = "next";
      });
      document.querySelectorAll<HTMLInputElement>('.add-sheet input[type="time"]').forEach((input) => {
        input.enterKeyHint = "next";
      });
    };

    const syncView = () => {
      syncFrame = 0;
      if (!media.matches) return;
      annotateFormInputs();
      // The app navigation hook restores both browser and standalone scroll.
      if (document.documentElement.dataset.lifeosNavigationManaged === "true") {
        activeView = currentCoreView();
        return;
      }
      const next = currentCoreView();
      if (!next || next === activeView) return;

      const surface = workspace();
      if (surface && activeView) positions[activeView] = surface.scrollTop;
      activeView = next;
      const restore = positions[next] ?? 0;
      window.requestAnimationFrame(() => {
        if (!media.matches) return;
        const nextSurface = workspace();
        if (!nextSurface || currentCoreView() !== next) return;
        nextSurface.scrollTo({ top: restore, behavior: "auto" });
      });
    };

    const scheduleSync = () => {
      if (!media.matches || syncFrame) return;
      syncFrame = window.requestAnimationFrame(syncView);
    };

    const clearTouchState = () => {
      if (syncFrame) {
        window.cancelAnimationFrame(syncFrame);
        syncFrame = 0;
      }
      if (actionDrag) {
        resetActionSheetDrag(actionDrag, false);
        actionDrag = null;
      }
    };

    const onMediaChange = () => {
      if (media.matches) {
        activeView = currentCoreView();
        scheduleSync();
      } else {
        persistScroll();
        clearTouchState();
      }
    };

    const observer = new MutationObserver(scheduleSync);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-active-view"],
    });
    media.addEventListener("change", onMediaChange);
    scheduleSync();

    const onClick = (event: MouseEvent) => {
      if (!media.matches) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const button = target.closest<HTMLButtonElement>('nav[aria-label="Primary navigation"] > button');
      if (!button || button.getAttribute("aria-current") !== "page") return;
      const view = navButtonView(button);
      if (!view || view !== activeView) return;
      const surface = workspace();
      if (!surface || surface.scrollTop <= 8) return;
      window.requestAnimationFrame(() => {
        if (!media.matches) return;
        workspace()?.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
        positions[view] = 0;
      });
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (!media.matches || event.key !== "Enter" || event.isComposing) return;
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;

      if (target.matches('input[aria-label="Search tasks"]')) {
        event.preventDefault();
        target.blur();
        return;
      }

      if (!target.matches('.add-sheet input[name="title"]')) return;
      const sheet = target.closest<HTMLElement>(".add-sheet");
      if (!sheet) return;
      const controls = visibleFormControls(sheet);
      const index = controls.indexOf(target);
      const next = controls.slice(index + 1).find((control) => !control.matches('[aria-label="Close"], [aria-label^="Close "]'));
      if (!next) return;
      event.preventDefault();
      next.focus({ preventScroll: true });
      window.setTimeout(() => {
        if (media.matches) next.scrollIntoView({ block: "center", behavior: "auto" });
      }, 40);
    };

    const onPointerDown = (event: PointerEvent) => {
      if (!media.matches) return;
      if (!event.isPrimary || (event.pointerType !== "touch" && event.pointerType !== "pen")) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const sheet = target.closest<HTMLElement>(".lifeos-task-action-sheet");
      if (!sheet) return;
      if (!target.closest(".lifeos-task-action-grabber, .lifeos-task-action-sheet > header")) return;
      const layer = sheet.closest<HTMLElement>(".lifeos-task-action-layer");
      if (!layer) return;

      actionDrag = {
        pointerId: event.pointerId,
        sheet,
        layer,
        startY: event.clientY,
        lastY: event.clientY,
        lastAt: event.timeStamp,
        previousY: event.clientY,
        previousAt: event.timeStamp,
      };
      sheet.dataset.lifeosActionDragging = "true";
      sheet.style.willChange = "transform";
      sheet.style.transition = "none";
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!media.matches || !actionDrag || actionDrag.pointerId !== event.pointerId) return;
      event.preventDefault();
      actionDrag.previousY = actionDrag.lastY;
      actionDrag.previousAt = actionDrag.lastAt;
      actionDrag.lastY = event.clientY;
      actionDrag.lastAt = event.timeStamp;
      const raw = event.clientY - actionDrag.startY;
      const y = raw < 0 ? Math.max(-10, raw * .12) : raw < 170 ? raw : 170 + (raw - 170) * .28;
      const progress = Math.min(1, Math.max(0, y) / 220);
      actionDrag.sheet.style.transform = `translate3d(0,${y}px,0) scale(${Math.max(.982, 1 - progress * .018)})`;
      actionDrag.layer.style.backgroundColor = `rgba(20,25,23,${Math.max(.035, .16 - progress * .125)})`;
    };

    const finishActionDrag = (event: PointerEvent, cancelled = false) => {
      if (!actionDrag || actionDrag.pointerId !== event.pointerId) return;
      const current = actionDrag;
      actionDrag = null;
      if (!media.matches) {
        resetActionSheetDrag(current, false);
        return;
      }
      const dy = Math.max(0, current.lastY - current.startY);
      const elapsed = Math.max(1, current.lastAt - current.previousAt);
      const velocity = (current.lastY - current.previousY) / elapsed;
      const dismiss = !cancelled && (dy >= 92 || (dy >= 38 && velocity >= .55));
      if (!dismiss) {
        resetActionSheetDrag(current);
        return;
      }

      navigator.vibrate?.(8);
      const duration = reducedMotion ? 0 : 170;
      current.sheet.style.transition = duration ? "transform 170ms cubic-bezier(.32,.72,0,1), opacity 130ms ease" : "none";
      current.sheet.style.transform = "translate3d(0,115%,0) scale(.98)";
      current.sheet.style.opacity = ".72";
      current.layer.style.transition = duration ? "background 140ms ease" : "none";
      current.layer.style.backgroundColor = "rgba(20,25,23,0)";
      window.setTimeout(() => {
        current.sheet.querySelector<HTMLButtonElement>(".lifeos-task-action-cancel")?.click();
        resetActionSheetDrag(current, false);
      }, duration);
    };

    const onPointerUp = (event: PointerEvent) => finishActionDrag(event, false);
    const onPointerCancel = (event: PointerEvent) => finishActionDrag(event, true);
    const onPageHide = () => persistScroll();

    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("pointerdown", onPointerDown, { capture: true, passive: true });
    document.addEventListener("pointermove", onPointerMove, { capture: true, passive: false });
    document.addEventListener("pointerup", onPointerUp, { capture: true, passive: true });
    document.addEventListener("pointercancel", onPointerCancel, { capture: true, passive: true });
    window.addEventListener("pagehide", onPageHide);

    return () => {
      persistScroll();
      observer.disconnect();
      media.removeEventListener("change", onMediaChange);
      clearTouchState();
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("pointermove", onPointerMove, true);
      document.removeEventListener("pointerup", onPointerUp, true);
      document.removeEventListener("pointercancel", onPointerCancel, true);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, []);

  return null;
}
