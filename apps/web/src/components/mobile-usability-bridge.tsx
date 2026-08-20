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

type WeekSwipeGesture = {
  pointerId: number;
  root: HTMLElement;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  startedAt: number;
};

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

function weekDayButtons(root: HTMLElement): HTMLButtonElement[] {
  const strip = root.querySelector<HTMLElement>('[class*="dayStrip"]');
  if (!strip) return [];
  return Array.from(strip.querySelectorAll<HTMLButtonElement>("button")).filter((button) => button.querySelector("strong"));
}

function selectWeekDay(root: HTMLElement, direction: -1 | 1): void {
  const buttons = weekDayButtons(root);
  const selected = selectedDayStripButton(root);
  const index = selected ? buttons.indexOf(selected) : -1;
  if (index < 0) return;
  const nextIndex = index + direction;
  if (buttons[nextIndex]) {
    buttons[nextIndex].click();
    haptic(5);
    return;
  }

  const weekButton = root.querySelector<HTMLButtonElement>(direction > 0
    ? 'button[aria-label="Next week"]'
    : 'button[aria-label="Previous week"]');
  if (!weekButton) return;
  weekButton.click();
  haptic(6);
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      const refreshed = document.querySelector<HTMLElement>('[data-week-calendar="true"]');
      if (!refreshed) return;
      const refreshedButtons = weekDayButtons(refreshed);
      refreshedButtons[direction > 0 ? 0 : refreshedButtons.length - 1]?.click();
    });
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
    let weekGesture: WeekSwipeGesture | null = null;
    let suppressedRow: HTMLElement | null = null;
    let suppressTaskClickUntil = 0;
    let suppressWeekClickUntil = 0;
    let frame = 0;

    const scheduleSelectedScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        scrollSelectedCards();
      });
    };

    const observer = new MutationObserver(scheduleSelectedScroll);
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
      if (row && !taskSwipeExcluded(event.target)) {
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
        return;
      }

      if (!(event.target instanceof Element)) return;
      const root = event.target.closest<HTMLElement>('[data-week-calendar="true"]');
      if (!root) return;
      const inDayStrip = Boolean(event.target.closest('[class*="dayStrip"]'));
      const inTimeline = Boolean(event.target.closest('[class*="timelineScroll"]'));
      if (!inDayStrip && !inTimeline) return;
      if (inTimeline && event.target.closest("button, input, select, textarea, [role='button']")) return;
      weekGesture = {
        pointerId: event.pointerId,
        root,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        startedAt: event.timeStamp,
      };
    };

    const onPointerMove = (event: PointerEvent) => {
      if (taskGesture?.pointerId === event.pointerId) {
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
        return;
      }

      if (weekGesture?.pointerId === event.pointerId) {
        weekGesture.lastX = event.clientX;
        weekGesture.lastY = event.clientY;
      }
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

    const finishWeek = (event: PointerEvent) => {
      if (!weekGesture || weekGesture.pointerId !== event.pointerId) return false;
      const gesture = weekGesture;
      weekGesture = null;
      const dx = event.clientX - gesture.startX;
      const dy = event.clientY - gesture.startY;
      const elapsed = Math.max(1, event.timeStamp - gesture.startedAt);
      const horizontal = Math.abs(dx) >= 44 && Math.abs(dx) > Math.abs(dy) * 1.35;
      const flick = Math.abs(dx) >= 30 && Math.abs(dx / elapsed) >= .42 && Math.abs(dx) > Math.abs(dy) * 1.45;
      if (!horizontal && !flick) return false;
      suppressWeekClickUntil = performance.now() + 220;
      selectWeekDay(gesture.root, dx < 0 ? 1 : -1);
      return true;
    };

    const onPointerUp = (event: PointerEvent) => {
      const handledTask = finishTask(event);
      const handledWeek = finishWeek(event);
      if (handledTask || handledWeek) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    const onPointerCancel = (event: PointerEvent) => {
      if (taskGesture?.pointerId === event.pointerId) {
        const row = taskGesture.row;
        taskGesture = null;
        clearTaskTransform(row);
      }
      if (weekGesture?.pointerId === event.pointerId) weekGesture = null;
    };

    const onClickCapture = (event: MouseEvent) => {
      if (!event.isTrusted) return;
      const now = performance.now();
      const row = taskRow(event.target);
      if (row && row === suppressedRow && now < suppressTaskClickUntil) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (now < suppressWeekClickUntil && event.target instanceof Element && event.target.closest('[data-week-calendar="true"] [class*="dayStrip"]')) {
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
