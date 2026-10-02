"use client";
import { profileSessionStorage } from "@/lib/storage/profile-storage";

import { useEffect } from "react";

type CoreView = "today" | "todo" | "week" | "inbox" | "settings";

type TodoBackGesture = {
  pointerId: number;
  targetView: CoreView;
  view: HTMLElement;
  startX: number;
  startY: number;
  lastX: number;
  lastAt: number;
  previousX: number;
  previousAt: number;
  locked: boolean;
};

const CORE_INDEX: Record<CoreView, number> = {
  today: 0,
  todo: 1,
  week: 2,
  inbox: 3,
  settings: 4,
};

const TODO_ROW = '[data-lifeos-task-row="true"]';
const TODO_MORE = '[data-lifeos-task-more="true"]';
const TODO_EDIT = '[data-lifeos-task-edit="true"]';
const TODO_TOGGLE = '[data-lifeos-task-toggle="true"]';
const PREVIOUS_TODO_VIEW_KEY = "lifeos.native.previous-before-todo.v1";

function standaloneTouchShell(): boolean {
  return document.documentElement.dataset.lifeosStandalone === "true"
    && window.matchMedia("(max-width: 1024px)").matches;
}

function isCoreView(value: string | undefined | null): value is CoreView {
  return value === "today" || value === "todo" || value === "week" || value === "inbox" || value === "settings";
}

function coreNav(): HTMLElement | null {
  return document.querySelector<HTMLElement>(".mobile-nav-wrap .primary-nav[data-active-view]")
    ?? document.querySelector<HTMLElement>(".sidebar .primary-nav[data-active-view]");
}

function readCoreView(): CoreView | null {
  const value = coreNav()?.dataset.activeView;
  return isCoreView(value) ? value : null;
}

function activateCoreView(view: CoreView): void {
  const index = CORE_INDEX[view];
  const button = document.querySelector<HTMLButtonElement>(`.mobile-nav-wrap .nav-item[data-index="${index}"]`)
    ?? document.querySelector<HTMLButtonElement>(`.sidebar .nav-item[data-index="${index}"]`);
  button?.click();
}

function haptic(pattern: number | number[]): void {
  if (!standaloneTouchShell()) return;
  navigator.vibrate?.(pattern);
}

function editorTarget(target: EventTarget | null): target is HTMLElement {
  return target instanceof HTMLElement
    && target.matches("input, textarea, select, [contenteditable='true']");
}

function taskTitle(row: HTMLElement): string {
  const body = row.querySelector<HTMLElement>(TODO_EDIT);
  const firstText = body?.querySelector<HTMLElement>("span")?.textContent?.trim();
  return firstText || "Task";
}

function annotateNativeInputs(): void {
  const search = document.querySelector<HTMLInputElement>('input[aria-label="Search tasks"]');
  if (search) {
    search.enterKeyHint = "search";
    search.inputMode = "search";
    search.autocomplete = "off";
    search.setAttribute("autocorrect", "off");
    search.setAttribute("data-lifeos-native-search", "true");
  }

  document.querySelectorAll<HTMLInputElement>('.add-sheet input[name="title"]').forEach((input) => {
    input.enterKeyHint = "next";
    input.autocapitalize = "sentences";
    input.setAttribute("data-lifeos-native-input", "true");
  });

  document.querySelectorAll<HTMLElement>(".add-sheet input, .add-sheet textarea, .add-sheet select").forEach((input) => {
    input.dataset.lifeosNativeInput = "true";
  });
}

function resetTodoBack(gesture: TodoBackGesture, animate = true): void {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const duration = animate && !reduced ? 175 : 0;
  gesture.view.style.transition = duration
    ? "transform 175ms cubic-bezier(.22,.72,.2,1), opacity 145ms ease, box-shadow 145ms ease"
    : "none";
  gesture.view.style.transform = "translate3d(0,0,0)";
  gesture.view.style.opacity = "1";
  gesture.view.style.boxShadow = "none";
  delete gesture.view.dataset.lifeosTodoBackActive;

  const indicator = document.querySelector<HTMLElement>(".lifeos-edge-back-indicator");
  if (indicator) {
    indicator.style.transition = duration
      ? "transform 150ms cubic-bezier(.22,.72,.2,1), opacity 110ms ease"
      : "none";
    indicator.style.opacity = "0";
    indicator.style.transform = "translate3d(-24px,-50%,0) scale(.82)";
  }

  window.setTimeout(() => {
    if (gesture.view.isConnected) {
      gesture.view.style.removeProperty("transition");
      gesture.view.style.removeProperty("transform");
      gesture.view.style.removeProperty("opacity");
      gesture.view.style.removeProperty("box-shadow");
    }
    indicator?.style.removeProperty("transition");
  }, duration + 12);
}

export function NativeSystemBehavior() {
  useEffect(() => {
    if (!standaloneTouchShell()) return;

    const root = document.documentElement;
    let lastCoreView = readCoreView();
    let todoBackTarget: CoreView | null = null;
    let edgeZone: HTMLDivElement | null = null;
    let edgeGesture: TodoBackGesture | null = null;
    let actionLayer: HTMLDivElement | null = null;
    let originalMenuBypass = false;
    let syncFrame = 0;

    try {
      const stored = profileSessionStorage().getItem(PREVIOUS_TODO_VIEW_KEY);
      if (lastCoreView === "todo" && isCoreView(stored) && stored !== "todo") todoBackTarget = stored;
    } catch {
      // Session history is only a convenience for native-style back navigation.
    }

    const closeTaskActions = () => {
      actionLayer?.remove();
      actionLayer = null;
      delete root.dataset.lifeosTaskActionSheet;
    };

    const syncEdgeZone = () => {
      const todoActive = readCoreView() === "todo" || root.dataset.lifeosTodoView === "true";
      if (!todoActive || !todoBackTarget) {
        edgeZone?.remove();
        edgeZone = null;
        return;
      }
      if (edgeZone?.isConnected) return;
      edgeZone = document.createElement("div");
      // The day-strip class intentionally opts this narrow edge target out of
      // the older generic edge-back handler so To Do can restore its real
      // previous tab instead of guessing from stale core-view history.
      edgeZone.className = "lifeos-todo-edge-zone day-strip";
      edgeZone.setAttribute("aria-hidden", "true");
      document.body.appendChild(edgeZone);
    };

    const syncCoreHistory = () => {
      const next = readCoreView();
      if (next && next !== lastCoreView) {
        if (next === "todo" && lastCoreView && lastCoreView !== "todo") {
          todoBackTarget = lastCoreView;
          try {
            profileSessionStorage().setItem(PREVIOUS_TODO_VIEW_KEY, lastCoreView);
          } catch {
            // Optional state only.
          }
        } else if (next !== "todo") {
          todoBackTarget = null;
        }
        lastCoreView = next;
      }
      syncEdgeZone();
      annotateNativeInputs();
    };

    const scheduleSync = () => {
      if (syncFrame) return;
      syncFrame = window.requestAnimationFrame(() => {
        syncFrame = 0;
        syncCoreHistory();
      });
    };

    const bodyObserver = new MutationObserver(scheduleSync);
    bodyObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-active-view"],
    });
    const rootObserver = new MutationObserver(scheduleSync);
    rootObserver.observe(root, {
      attributes: true,
      attributeFilter: ["data-lifeos-todo-view"],
    });
    scheduleSync();

    const deleteThroughExistingFlow = (row: HTMLElement) => {
      closeTaskActions();
      const more = row.querySelector<HTMLButtonElement>(TODO_MORE);
      if (!more) return;

      root.dataset.lifeosPreparingTaskDelete = "true";
      originalMenuBypass = true;
      more.click();
      originalMenuBypass = false;

      let attempts = 0;
      const triggerDelete = () => {
        const menu = row.querySelector<HTMLElement>('[role="menu"]');
        const deleteButton = Array.from(menu?.querySelectorAll<HTMLButtonElement>("button") ?? [])
          .find((button) => button.textContent?.trim().toLowerCase().includes("delete"));
        if (deleteButton) {
          deleteButton.click();
          delete root.dataset.lifeosPreparingTaskDelete;
          return;
        }
        attempts += 1;
        if (attempts <= 5) {
          window.requestAnimationFrame(triggerDelete);
        } else {
          delete root.dataset.lifeosPreparingTaskDelete;
          if (row.querySelector<HTMLElement>('[role="menu"]')) {
            originalMenuBypass = true;
            more.click();
            originalMenuBypass = false;
          }
        }
      };
      window.requestAnimationFrame(triggerDelete);
    };

    const openTaskActions = (row: HTMLElement) => {
      closeTaskActions();

      const layer = document.createElement("div");
      layer.className = "lifeos-task-action-layer";
      layer.setAttribute("role", "presentation");

      const sheet = document.createElement("section");
      sheet.className = "lifeos-task-action-sheet";
      sheet.setAttribute("role", "dialog");
      sheet.setAttribute("aria-modal", "true");
      sheet.setAttribute("aria-label", `Actions for ${taskTitle(row)}`);

      const grabber = document.createElement("span");
      grabber.className = "lifeos-task-action-grabber";
      grabber.setAttribute("aria-hidden", "true");
      sheet.appendChild(grabber);

      const header = document.createElement("header");
      const title = document.createElement("strong");
      title.textContent = taskTitle(row);
      const hint = document.createElement("small");
      hint.textContent = "Task actions";
      header.append(title, hint);
      sheet.appendChild(header);

      const actions = document.createElement("div");
      actions.className = "lifeos-task-action-list";

      const addAction = (label: string, kind: "normal" | "danger", action: () => void) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        button.dataset.kind = kind;
        button.addEventListener("click", () => {
          haptic(kind === "danger" ? [8, 24, 10] : 8);
          action();
        });
        actions.appendChild(button);
        return button;
      };

      const completed = row.dataset.completed === "true";
      const firstAction = addAction(completed ? "Reopen" : "Complete", "normal", () => {
        closeTaskActions();
        row.querySelector<HTMLButtonElement>(TODO_TOGGLE)?.click();
      });
      addAction("Edit", "normal", () => {
        closeTaskActions();
        row.querySelector<HTMLButtonElement>(TODO_EDIT)?.click();
      });
      addAction("Delete", "danger", () => deleteThroughExistingFlow(row));
      sheet.appendChild(actions);

      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "lifeos-task-action-cancel";
      cancel.textContent = "Cancel";
      cancel.addEventListener("click", () => {
        haptic(6);
        closeTaskActions();
      });
      sheet.appendChild(cancel);

      layer.addEventListener("pointerdown", (event) => {
        if (event.target === layer) closeTaskActions();
      });
      layer.appendChild(sheet);
      document.body.appendChild(layer);
      actionLayer = layer;
      root.dataset.lifeosTaskActionSheet = "true";
      window.requestAnimationFrame(() => firstAction.focus({ preventScroll: true }));
    };

    const onClickCapture = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const more = target.closest<HTMLButtonElement>(TODO_MORE);
      if (!more || originalMenuBypass) return;
      const row = more.closest<HTMLElement>(TODO_ROW);
      if (!row) return;
      event.preventDefault();
      event.stopPropagation();
      openTaskActions(row);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (actionLayer) {
        event.preventDefault();
        closeTaskActions();
        return;
      }
      const active = document.activeElement;
      if (editorTarget(active)) active.blur();
    };

    const onPointerDown = (event: PointerEvent) => {
      if (!event.isPrimary) return;
      const target = event.target;
      if (!(target instanceof Element)) return;

      if (target.closest(".lifeos-todo-edge-zone") && todoBackTarget && !edgeGesture) {
        const view = document.querySelector<HTMLElement>('[data-todo-view="true"]');
        if (!view) return;
        event.preventDefault();
        edgeGesture = {
          pointerId: event.pointerId,
          targetView: todoBackTarget,
          view,
          startX: event.clientX,
          startY: event.clientY,
          lastX: event.clientX,
          lastAt: event.timeStamp,
          previousX: event.clientX,
          previousAt: event.timeStamp,
          locked: false,
        };
        return;
      }

      const active = document.activeElement;
      if (!editorTarget(active)) return;
      if (target.closest("input, textarea, select, [contenteditable='true'], button, a, [role='button']")) return;
      if (target.closest(".workspace, .add-sheet")) active.blur();
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!edgeGesture || edgeGesture.pointerId !== event.pointerId) return;
      const gesture = edgeGesture;
      const dx = event.clientX - gesture.startX;
      const dy = event.clientY - gesture.startY;

      if (!gesture.locked) {
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx) * 1.2) {
          edgeGesture = null;
          resetTodoBack(gesture, false);
          return;
        }
        if (dx < 9 || Math.abs(dx) < Math.abs(dy) * 1.15) return;
        gesture.locked = true;
        gesture.view.dataset.lifeosTodoBackActive = "true";
        gesture.view.style.willChange = "transform, opacity";
        gesture.view.style.transition = "none";
      }

      event.preventDefault();
      gesture.previousX = gesture.lastX;
      gesture.previousAt = gesture.lastAt;
      gesture.lastX = event.clientX;
      gesture.lastAt = event.timeStamp;

      const width = Math.max(1, window.visualViewport?.width ?? window.innerWidth);
      const distance = Math.max(0, dx);
      const progress = Math.min(1, distance / Math.max(120, width * .32));
      gesture.view.style.transform = `translate3d(${Math.min(distance * .88, width * .44)}px,0,0)`;
      gesture.view.style.opacity = String(1 - progress * .075);
      gesture.view.style.boxShadow = `-20px 0 38px rgba(25,32,30,${0.04 + progress * .08})`;

      const indicator = document.querySelector<HTMLElement>(".lifeos-edge-back-indicator");
      if (indicator) {
        indicator.style.transition = "none";
        indicator.style.opacity = String(Math.min(.96, .18 + progress * .82));
        indicator.style.transform = `translate3d(${Math.min(10, -18 + progress * 28)}px,-50%,0) scale(${.84 + progress * .16})`;
      }
    };

    const finishEdge = (event: PointerEvent, cancelled = false) => {
      if (!edgeGesture || edgeGesture.pointerId !== event.pointerId) return;
      const gesture = edgeGesture;
      edgeGesture = null;
      if (cancelled || !gesture.locked) {
        resetTodoBack(gesture, !cancelled);
        return;
      }

      const dx = Math.max(0, event.clientX - gesture.startX);
      const elapsed = Math.max(1, gesture.lastAt - gesture.previousAt);
      const velocity = (gesture.lastX - gesture.previousX) / elapsed;
      const width = Math.max(1, window.visualViewport?.width ?? window.innerWidth);
      const commit = dx >= Math.min(118, width * .28) || (dx >= 42 && velocity >= .48);
      if (!commit) {
        resetTodoBack(gesture);
        return;
      }

      haptic(9);
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const duration = reduced ? 0 : 145;
      gesture.view.style.transition = duration
        ? "transform 145ms cubic-bezier(.22,.72,.2,1), opacity 120ms ease"
        : "none";
      gesture.view.style.transform = `translate3d(${Math.max(220, width * .64)}px,0,0)`;
      gesture.view.style.opacity = ".72";
      const indicator = document.querySelector<HTMLElement>(".lifeos-edge-back-indicator");
      if (indicator) {
        indicator.style.transition = duration ? "opacity 90ms ease, transform 120ms ease" : "none";
        indicator.style.opacity = "0";
        indicator.style.transform = "translate3d(16px,-50%,0) scale(1.04)";
      }

      window.setTimeout(() => {
        activateCoreView(gesture.targetView);
        todoBackTarget = null;
        syncEdgeZone();
        resetTodoBack(gesture, false);
      }, duration);
    };

    const onPointerUp = (event: PointerEvent) => finishEdge(event, false);
    const onPointerCancel = (event: PointerEvent) => finishEdge(event, true);

    document.addEventListener("click", onClickCapture, true);
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("pointerdown", onPointerDown, { capture: true, passive: false });
    document.addEventListener("pointermove", onPointerMove, { capture: true, passive: false });
    document.addEventListener("pointerup", onPointerUp, { capture: true, passive: true });
    document.addEventListener("pointercancel", onPointerCancel, { capture: true, passive: true });

    return () => {
      bodyObserver.disconnect();
      rootObserver.disconnect();
      if (syncFrame) window.cancelAnimationFrame(syncFrame);
      closeTaskActions();
      edgeZone?.remove();
      edgeZone = null;
      if (edgeGesture) resetTodoBack(edgeGesture, false);
      document.removeEventListener("click", onClickCapture, true);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("pointermove", onPointerMove, true);
      document.removeEventListener("pointerup", onPointerUp, true);
      document.removeEventListener("pointercancel", onPointerCancel, true);
      delete root.dataset.lifeosTaskActionSheet;
      delete root.dataset.lifeosPreparingTaskDelete;
    };
  }, []);

  return null;
}
