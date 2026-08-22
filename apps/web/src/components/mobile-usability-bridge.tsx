"use client";

import { useEffect } from "react";

type TaskSwipeGesture = {
  pointerId: number;
  row: HTMLElement;
  startX: number;
  startY: number;
  lastX: number;
  previousX: number;
  lastAt: number;
  previousAt: number;
  locked: boolean;
};

const MOBILE_SELECTION_SURFACE = '.today-view, [data-week-calendar="true"], [data-todo-view="true"]';

function standaloneMobile(): boolean {
  return document.documentElement.dataset.lifeosStandalone === "true"
    && window.matchMedia("(max-width: 720px)").matches;
}

function haptic(pattern: number | number[] = 5): void {
  if (!standaloneMobile() || !navigator.vibrate) return;
  navigator.vibrate(pattern);
}

function taskRow(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  return target.closest<HTMLElement>('[data-todo-task="true"]');
}

function taskSwipeExcluded(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return true;
  if (target.closest("input, select, textarea, [contenteditable='true'], [role='menu']")) return true;
  const button = target.closest<HTMLButtonElement>("button");
  if (!button) return false;
  const label = button.getAttribute("aria-label") ?? "";
  return /^(Complete|Mark incomplete|More actions|Clear search)/i.test(label)
    || button.getAttribute("role") === "menuitem";
}

function taskContent(row: HTMLElement): HTMLElement[] {
  return Array.from(row.children).filter((child): child is HTMLElement => child instanceof HTMLElement);
}

function prepareTaskRows(): void {
  for (const row of document.querySelectorAll<HTMLElement>('[data-todo-task="true"]')) {
    row.style.gridTemplateColumns = "48px minmax(0, 1fr) 44px";
    row.style.columnGap = "0";
  }
}

function clearTaskTransform(row: HTMLElement, immediate = false): void {
  for (const element of taskContent(row)) {
    element.style.transition = immediate ? "none" : "transform 150ms cubic-bezier(.22,.72,.2,1)";
    element.style.transform = "translate3d(0,0,0)";
  }
  window.setTimeout(() => {
    if (!row.isConnected) return;
    for (const element of taskContent(row)) {
      element.style.removeProperty("transition");
      element.style.removeProperty("transform");
      element.style.removeProperty("will-change");
    }
    delete row.dataset.lifeosMobileSwiping;
    delete row.dataset.lifeosMobileSwipeDirection;
    delete row.dataset.lifeosMobileSwipeCommitting;
    delete row.dataset.lifeosMobileSwipeLeading;
    delete row.dataset.lifeosMobileSwipeTrailing;
  }, immediate ? 0 : 160);
}

function moveTask(row: HTMLElement, x: number): void {
  for (const element of taskContent(row)) {
    element.style.willChange = "transform";
    element.style.transition = "none";
    element.style.transform = `translate3d(${x}px,0,0)`;
  }
}

function selectedDayStripButton(root: HTMLElement): HTMLButtonElement | null {
  return root.querySelector<HTMLButtonElement>('[class*="dayStrip"] button[aria-pressed="true"]');
}

function mutationTouchesSelectionSurface(mutation: MutationRecord): boolean {
  const target = mutation.target;
  if (!(target instanceof Element)) return false;

  if (mutation.type === "attributes") {
    if (mutation.attributeName === "data-selected") {
      return target.matches('.today-view .day-strip .day-chip');
    }
    if (mutation.attributeName === "aria-pressed") {
      return Boolean(target.closest('[data-week-calendar="true"] [class*="dayStrip"]'));
    }
    if (mutation.attributeName === "data-active-view") {
      return target.matches('.primary-nav[data-active-view]');
    }
    return false;
  }

  if (mutation.type !== "childList") return false;
  if (target.closest(MOBILE_SELECTION_SURFACE)) return true;
  return [...mutation.addedNodes, ...mutation.removedNodes].some((node) => {
    if (!(node instanceof Element)) return false;
    return node.matches(MOBILE_SELECTION_SURFACE)
      || Boolean(node.querySelector(MOBILE_SELECTION_SURFACE));
  });
}

function scrollSelectedCards(): void {
  if (!standaloneMobile()) return;
  prepareTaskRows();

  const todaySelected = document.querySelector<HTMLElement>('.today-view .day-strip .day-chip[data-selected="true"]');
  todaySelected?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });

  const weekRoot = document.querySelector<HTMLElement>('[data-week-calendar="true"]');
  const weekSelected = weekRoot ? selectedDayStripButton(weekRoot) : null;
  weekSelected?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  weekRoot?.querySelector<HTMLElement>("header h1")?.setAttribute("aria-label", "Week");
}

export function MobileUsabilityBridge() {
  useEffect(() => {
    if (!standaloneMobile()) return;

    let taskGesture: TaskSwipeGesture | null = null;
    let suppressedRow: HTMLElement | null = null;
    let suppressTaskClickUntil = 0;
    let frame = 0;

    const scheduleSelectedScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        scrollSelectedCards();
      });
    };

    const observer = new MutationObserver((mutations) => {
      if (mutations.some(mutationTouchesSelectionSurface)) scheduleSelectedScroll();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-selected", "aria-pressed", "data-active-view"],
    });
    scheduleSelectedScroll();

    const onPointerDown = (event: PointerEvent) => {
      if (!event.isPrimary || (event.pointerType !== "touch" && event.pointerType !== "pen")) return;

      const row = taskRow(event.target);
      if (!row || taskSwipeExcluded(event.target)) return;
      taskGesture = {
        pointerId: event.pointerId,
        row,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        previousX: event.clientX,
        lastAt: event.timeStamp,
        previousAt: event.timeStamp,
        locked: false,
      };
    };

    const onPointerMove = (event: PointerEvent) => {
      if (taskGesture?.pointerId !== event.pointerId) return;
      const gesture = taskGesture;
      const dx = event.clientX - gesture.startX;
      const dy = event.clientY - gesture.startY;
      if (!gesture.locked) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx) * 1.1) {
          taskGesture = null;
          clearTaskTransform(gesture.row, true);
          return;
        }
        if (Math.abs(dx) < 9 || Math.abs(dx) < Math.abs(dy) * 1.18) return;
        gesture.locked = true;
        gesture.row.dataset.lifeosMobileSwiping = "true";
        gesture.row.dataset.lifeosMobileSwipeLeading = gesture.row.dataset.completed === "true" ? "Reopen" : "Complete";
        gesture.row.dataset.lifeosMobileSwipeTrailing = "More";
      }

      event.preventDefault();
      gesture.previousX = gesture.lastX;
      gesture.previousAt = gesture.lastAt;
      gesture.lastX = event.clientX;
      gesture.lastAt = event.timeStamp;
      const limit = dx >= 0 ? 104 : -104;
      const resisted = Math.abs(dx) <= 78 ? dx : Math.sign(dx) * (78 + (Math.abs(dx) - 78) * .24);
      const x = dx >= 0 ? Math.min(limit, resisted) : Math.max(limit, resisted);
      gesture.row.dataset.lifeosMobileSwipeDirection = x >= 0 ? "leading" : "trailing";
      moveTask(gesture.row, x);
    };

    const finishTask = (event: PointerEvent) => {
      if (!taskGesture || taskGesture.pointerId !== event.pointerId) return false;
      const gesture = taskGesture;
      taskGesture = null;
      if (!gesture.locked) {
        clearTaskTransform(gesture.row, true);
        return false;
      }

      const dx = event.clientX - gesture.startX;
      const elapsed = Math.max(1, gesture.lastAt - gesture.previousAt);
      const velocity = (gesture.lastX - gesture.previousX) / elapsed;
      const commit = Math.abs(dx) >= 54 || (Math.abs(dx) >= 34 && Math.abs(velocity) >= .42);
      suppressedRow = gesture.row;
      suppressTaskClickUntil = performance.now() + 260;

      if (!commit) {
        clearTaskTransform(gesture.row);
        return true;
      }

      const leading = dx > 0;
      gesture.row.dataset.lifeosMobileSwipeCommitting = "true";
      moveTask(gesture.row, leading ? 92 : -92);
      for (const element of taskContent(gesture.row)) {
        element.style.transition = "transform 115ms cubic-bezier(.22,.72,.2,1)";
      }
      haptic(leading ? [7, 18, 7] : 6);

      window.setTimeout(() => {
        if (!gesture.row.isConnected) return;
        if (leading) {
          const toggle = Array.from(gesture.row.querySelectorAll<HTMLButtonElement>("button")).find((button) =>
            /^(Complete|Mark incomplete)/i.test(button.getAttribute("aria-label") ?? ""));
          toggle?.click();
        } else {
          gesture.row.querySelector<HTMLButtonElement>('button[aria-label^="More actions"]')?.click();
        }
      }, 70);
      window.setTimeout(() => clearTaskTransform(gesture.row), 122);
      return true;
    };

    const onPointerUp = (event: PointerEvent) => {
      if (!finishTask(event)) return;
      event.preventDefault();
      event.stopPropagation();
    };

    const onPointerCancel = (event: PointerEvent) => {
      if (taskGesture?.pointerId !== event.pointerId) return;
      const row = taskGesture.row;
      taskGesture = null;
      clearTaskTransform(row);
    };

    const onClickCapture = (event: MouseEvent) => {
      if (!event.isTrusted) return;
      const row = taskRow(event.target);
      if (row && row === suppressedRow && performance.now() < suppressTaskClickUntil) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    document.addEventListener("pointerdown", onPointerDown, { capture: true, passive: true });
    document.addEventListener("pointermove", onPointerMove, { capture: true, passive: false });
    document.addEventListener("pointerup", onPointerUp, { capture: true, passive: false });
    document.addEventListener("pointercancel", onPointerCancel, { capture: true, passive: true });
    document.addEventListener("click", onClickCapture, true);

    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("pointermove", onPointerMove, true);
      document.removeEventListener("pointerup", onPointerUp, true);
      document.removeEventListener("pointercancel", onPointerCancel, true);
      document.removeEventListener("click", onClickCapture, true);
      if (taskGesture) clearTaskTransform(taskGesture.row, true);
    };
  }, []);

  return null;
}
