"use client";

import { useEffect } from "react";

type FeedbackKind = "selection" | "action" | "commit";

type TodoSwipe = {
  pointerId: number;
  row: HTMLElement;
  startX: number;
  startY: number;
  lastX: number;
  lastAt: number;
  previousX: number;
  previousAt: number;
  locked: boolean;
  thresholdFeedback: boolean;
};

type LongPress = {
  pointerId: number;
  row: HTMLElement;
  startX: number;
  startY: number;
  timer: number;
};

type MoreSheetDrag = {
  pointerId: number;
  sheet: HTMLElement;
  startY: number;
  lastY: number;
  lastAt: number;
  previousY: number;
  previousAt: number;
};

const TODO_ROW = '[data-lifeos-task-row="true"]';
const TOUCH_QUERY = "(max-width: 1024px)";
const SWIPE_THRESHOLD = 68;
const LONG_PRESS_MS = 430;

function standaloneLifeOS(): boolean {
  return document.documentElement.dataset.lifeosStandalone === "true";
}

function standaloneTouchApp(): boolean {
  return standaloneLifeOS() && window.matchMedia(TOUCH_QUERY).matches;
}

function feedback(kind: FeedbackKind): void {
  if (!standaloneTouchApp()) return;
  const vibrate = navigator.vibrate?.bind(navigator);
  if (!vibrate) return;
  if (kind === "selection") vibrate(7);
  else if (kind === "action") vibrate(10);
  else vibrate([10, 28, 14]);
}

function annotateTodoSurface(): void {
  const root = document.querySelector<HTMLElement>('[data-todo-view="true"]');
  if (!root) return;

  root.querySelectorAll<HTMLElement>("article").forEach((row) => {
    row.dataset.lifeosTaskRow = "true";
    const directButtons = Array.from(row.children).filter((child): child is HTMLButtonElement => child instanceof HTMLButtonElement);
    const toggle = directButtons.find((button) => /^(Complete|Mark incomplete):/.test(button.getAttribute("aria-label") ?? ""));
    const edit = directButtons.find((button) => button !== toggle);
    const more = row.querySelector<HTMLButtonElement>('button[aria-label^="More actions for "]');
    toggle?.setAttribute("data-lifeos-task-toggle", "true");
    edit?.setAttribute("data-lifeos-task-edit", "true");
    more?.setAttribute("data-lifeos-task-more", "true");
  });

  root.querySelectorAll<HTMLElement>('section[aria-label="Task summary"] > button').forEach((button) => {
    button.dataset.todoSummary = "true";
  });
  const filters = root.querySelector<HTMLElement>('div[aria-label="Task filters"]');
  if (filters) {
    filters.dataset.todoFilters = "true";
    filters.querySelectorAll<HTMLElement>("button").forEach((button) => {
      button.dataset.todoFilter = "true";
    });
    filters.parentElement?.setAttribute("data-todo-toolbar", "true");
  }
}

function resetSwipe(row: HTMLElement, animate = true): void {
  const body = row.querySelector<HTMLElement>('[data-lifeos-task-edit="true"]');
  const duration = animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 165 : 0;
  if (body) {
    body.style.transition = duration ? `transform ${duration}ms cubic-bezier(.22,.72,.2,1)` : "none";
    body.style.transform = "translate3d(0,0,0)";
  }
  delete row.dataset.lifeosTodoSwipe;
  delete row.dataset.lifeosTodoSwipeCommit;
  window.setTimeout(() => {
    if (!body?.isConnected) return;
    body.style.removeProperty("transition");
    body.style.removeProperty("transform");
    body.style.removeProperty("will-change");
  }, duration + 12);
}

function resetMoreSheet(sheet: HTMLElement, animate = true): void {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const duration = animate && !reduced ? 210 : 0;
  sheet.style.transition = duration ? `transform ${duration}ms cubic-bezier(.22,.72,.2,1.05)` : "none";
  sheet.style.transform = "translate3d(-50%,0,0)";
  delete sheet.dataset.lifeosMoreDragging;
  window.setTimeout(() => {
    if (!sheet.isConnected) return;
    sheet.style.removeProperty("transition");
    sheet.style.removeProperty("transform");
    sheet.style.removeProperty("will-change");
  }, duration + 12);
}

function resisted(delta: number): number {
  const sign = Math.sign(delta);
  const distance = Math.abs(delta);
  if (distance <= 84) return delta;
  return sign * (84 + Math.min(42, (distance - 84) * .32));
}

export function NativeTactileBridge() {
  useEffect(() => {
    if (!standaloneLifeOS()) return;

    const media = window.matchMedia(TOUCH_QUERY);
    let swipe: TodoSwipe | null = null;
    let longPress: LongPress | null = null;
    let moreDrag: MoreSheetDrag | null = null;
    let suppressClickUntil = 0;
    let annotateFrame = 0;

    const scheduleAnnotation = () => {
      if (!media.matches || annotateFrame) return;
      annotateFrame = window.requestAnimationFrame(() => {
        annotateFrame = 0;
        if (media.matches) annotateTodoSurface();
      });
    };

    const cancelLongPress = () => {
      if (!longPress) return;
      window.clearTimeout(longPress.timer);
      delete longPress.row.dataset.lifeosLongPressArmed;
      longPress = null;
    };

    const clearActiveTouchState = () => {
      cancelLongPress();
      if (swipe) {
        resetSwipe(swipe.row, false);
        swipe = null;
      }
      if (moreDrag) {
        resetMoreSheet(moreDrag.sheet, false);
        moreDrag = null;
      }
      suppressClickUntil = 0;
    };

    const onMediaChange = () => {
      if (media.matches) {
        scheduleAnnotation();
        return;
      }
      if (annotateFrame) {
        window.cancelAnimationFrame(annotateFrame);
        annotateFrame = 0;
      }
      clearActiveTouchState();
    };

    const observer = new MutationObserver(() => {
      if (media.matches) scheduleAnnotation();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    media.addEventListener("change", onMediaChange);
    scheduleAnnotation();

    const onClick = (event: MouseEvent) => {
      if (!media.matches) return;
      if (event.detail > 0 && performance.now() < suppressClickUntil) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.detail === 0) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest('[data-lifeos-task-toggle="true"], .form-actions .button-primary, .button-primary')) {
        feedback("action");
        return;
      }
      if (target.closest('nav[aria-label="Primary navigation"] button, [data-todo-filter="true"], [data-todo-summary="true"], [data-lifeos-task-more="true"], [role="menuitem"]')) {
        feedback("selection");
      }
    };

    const onPointerDown = (event: PointerEvent) => {
      if (!media.matches) return;
      if (!event.isPrimary || (event.pointerType !== "touch" && event.pointerType !== "pen")) return;
      const target = event.target;
      if (!(target instanceof Element)) return;

      const moreSheet = target.closest<HTMLElement>('section[aria-label="More destinations"]');
      if (moreSheet && target.closest("header") && !target.closest("button")) {
        moreDrag = {
          pointerId: event.pointerId,
          sheet: moreSheet,
          startY: event.clientY,
          lastY: event.clientY,
          lastAt: event.timeStamp,
          previousY: event.clientY,
          previousAt: event.timeStamp,
        };
        moreSheet.dataset.lifeosMoreDragging = "true";
        moreSheet.style.willChange = "transform";
        moreSheet.style.transition = "none";
        return;
      }

      const row = target.closest<HTMLElement>(TODO_ROW);
      if (!row) return;
      const hardInteractive = target.closest('[data-lifeos-task-toggle="true"], [data-lifeos-task-more="true"], input, textarea, select, a, [contenteditable="true"]');
      if (hardInteractive) return;

      swipe = {
        pointerId: event.pointerId,
        row,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastAt: event.timeStamp,
        previousX: event.clientX,
        previousAt: event.timeStamp,
        locked: false,
        thresholdFeedback: false,
      };

      const timer = window.setTimeout(() => {
        if (!media.matches || !longPress || longPress.pointerId !== event.pointerId) return;
        const more = row.querySelector<HTMLButtonElement>('[data-lifeos-task-more="true"]');
        if (!more) return;
        row.dataset.lifeosLongPressArmed = "true";
        feedback("commit");
        suppressClickUntil = performance.now() + 500;
        more.click();
        window.setTimeout(() => delete row.dataset.lifeosLongPressArmed, 160);
        longPress = null;
        swipe = null;
      }, LONG_PRESS_MS);
      longPress = { pointerId: event.pointerId, row, startX: event.clientX, startY: event.clientY, timer };
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!media.matches) return;
      if (moreDrag?.pointerId === event.pointerId) {
        event.preventDefault();
        moreDrag.previousY = moreDrag.lastY;
        moreDrag.previousAt = moreDrag.lastAt;
        moreDrag.lastY = event.clientY;
        moreDrag.lastAt = event.timeStamp;
        const dy = event.clientY - moreDrag.startY;
        const y = dy < 0 ? Math.max(-10, dy * .12) : dy < 150 ? dy : 150 + (dy - 150) * .3;
        moreDrag.sheet.style.transform = `translate3d(-50%,${y}px,0)`;
        return;
      }

      if (longPress?.pointerId === event.pointerId) {
        if (Math.hypot(event.clientX - longPress.startX, event.clientY - longPress.startY) > 11) cancelLongPress();
      }
      if (!swipe || swipe.pointerId !== event.pointerId) return;

      const dx = event.clientX - swipe.startX;
      const dy = event.clientY - swipe.startY;
      if (!swipe.locked) {
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx) * 1.12) {
          const row = swipe.row;
          swipe = null;
          resetSwipe(row, false);
          return;
        }
        if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.18) return;
        swipe.locked = true;
        cancelLongPress();
        swipe.row.dataset.lifeosTodoSwipe = dx >= 0 ? "complete" : "edit";
        swipe.row.querySelector<HTMLElement>('[data-lifeos-task-edit="true"]')?.style.setProperty("will-change", "transform");
      }

      event.preventDefault();
      swipe.previousX = swipe.lastX;
      swipe.previousAt = swipe.lastAt;
      swipe.lastX = event.clientX;
      swipe.lastAt = event.timeStamp;
      const x = resisted(dx);
      swipe.row.dataset.lifeosTodoSwipe = x >= 0 ? "complete" : "edit";
      const body = swipe.row.querySelector<HTMLElement>('[data-lifeos-task-edit="true"]');
      if (body) {
        body.style.transition = "none";
        body.style.transform = `translate3d(${x}px,0,0)`;
      }
      if (!swipe.thresholdFeedback && Math.abs(x) >= SWIPE_THRESHOLD) {
        swipe.thresholdFeedback = true;
        feedback("selection");
      } else if (swipe.thresholdFeedback && Math.abs(x) < SWIPE_THRESHOLD - 14) {
        swipe.thresholdFeedback = false;
      }
    };

    const finish = (event: PointerEvent) => {
      if (!media.matches) return;
      if (moreDrag?.pointerId === event.pointerId) {
        const current = moreDrag;
        moreDrag = null;
        const dy = Math.max(0, current.lastY - current.startY);
        const elapsed = Math.max(1, current.lastAt - current.previousAt);
        const velocity = (current.lastY - current.previousY) / elapsed;
        if (dy < 84 && !(dy > 38 && velocity > .55)) {
          resetMoreSheet(current.sheet);
          return;
        }
        feedback("commit");
        current.sheet.style.transition = "transform 180ms cubic-bezier(.32,.72,0,1)";
        current.sheet.style.transform = "translate3d(-50%,115%,0)";
        window.setTimeout(() => {
          current.sheet.querySelector<HTMLButtonElement>('button[aria-label="Close More"]')?.click();
          resetMoreSheet(current.sheet, false);
        }, 145);
        return;
      }

      if (longPress?.pointerId === event.pointerId) cancelLongPress();
      if (!swipe || swipe.pointerId !== event.pointerId) return;
      const current = swipe;
      swipe = null;
      if (!current.locked) return;

      const dx = event.clientX - current.startX;
      const elapsed = Math.max(1, current.lastAt - current.previousAt);
      const velocity = (current.lastX - current.previousX) / elapsed;
      const commit = Math.abs(dx) >= SWIPE_THRESHOLD || (Math.abs(dx) >= 34 && Math.abs(velocity) >= .48);
      if (!commit) {
        resetSwipe(current.row);
        return;
      }

      const direction = dx >= 0 ? 1 : -1;
      current.row.dataset.lifeosTodoSwipeCommit = "true";
      const body = current.row.querySelector<HTMLElement>('[data-lifeos-task-edit="true"]');
      if (body) {
        body.style.transition = "transform 110ms cubic-bezier(.22,.72,.2,1)";
        body.style.transform = `translate3d(${direction * 92}px,0,0)`;
      }
      feedback("commit");
      suppressClickUntil = performance.now() + 260;
      window.setTimeout(() => {
        if (direction > 0) current.row.querySelector<HTMLButtonElement>('[data-lifeos-task-toggle="true"]')?.click();
        else current.row.querySelector<HTMLButtonElement>('[data-lifeos-task-edit="true"]')?.click();
        resetSwipe(current.row);
      }, 70);
    };

    const cancel = (event: PointerEvent) => {
      if (moreDrag?.pointerId === event.pointerId) {
        const sheet = moreDrag.sheet;
        moreDrag = null;
        resetMoreSheet(sheet);
      }
      if (longPress?.pointerId === event.pointerId) cancelLongPress();
      if (!swipe || swipe.pointerId !== event.pointerId) return;
      const row = swipe.row;
      swipe = null;
      resetSwipe(row);
    };

    document.addEventListener("click", onClick, true);
    document.addEventListener("pointerdown", onPointerDown, { passive: true, capture: true });
    document.addEventListener("pointermove", onPointerMove, { passive: false, capture: true });
    document.addEventListener("pointerup", finish, { passive: true, capture: true });
    document.addEventListener("pointercancel", cancel, { passive: true, capture: true });
    return () => {
      observer.disconnect();
      media.removeEventListener("change", onMediaChange);
      if (annotateFrame) window.cancelAnimationFrame(annotateFrame);
      clearActiveTouchState();
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("pointermove", onPointerMove, true);
      document.removeEventListener("pointerup", finish, true);
      document.removeEventListener("pointercancel", cancel, true);
    };
  }, []);

  return null;
}
