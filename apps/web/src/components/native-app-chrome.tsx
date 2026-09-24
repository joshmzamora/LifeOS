"use client";

import { useEffect } from "react";
import { LIFEOS_CORE_NAVIGATE_EVENT, type AppView } from "@/components/navigation";
import {
  EDGE_BACK_START_PX,
  gestureIntent,
  resistedTaskSwipe,
  shouldCommitEdgeBack,
  taskSwipeAction,
} from "@/lib/pwa/native-touch-gestures";

const COMPACT_ENTER_PX = 18;
const COMPACT_EXIT_PX = 8;
const KEYBOARD_ENTER_PX = 96;
const KEYBOARD_EXIT_PX = 54;
const VIEW_IDS: readonly AppView[] = ["today", "week", "upcoming", "todo", "roommates", "utd", "more", "settings"];
const VIEW_HISTORY_LIMIT = 12;

type NativeView = AppView;
type CoalescedPointerEvent = PointerEvent & {
  getCoalescedEvents?: () => PointerEvent[];
};

interface EdgeBackGesture {
  pointerId: number;
  startX: number;
  startY: number;
  lastX: number;
  previousX: number;
  lastAt: number;
  previousAt: number;
  viewportWidth: number;
  view: HTMLElement;
  locked: boolean;
}

interface TaskSwipeGesture {
  pointerId: number;
  startX: number;
  startY: number;
  lastX: number;
  previousX: number;
  lastAt: number;
  previousAt: number;
  row: HTMLElement;
  content: HTMLElement[];
  locked: boolean;
}

const RUNTIME_NATIVE_STYLES = `
@media (max-width: 1024px) {
  html[data-lifeos-standalone="true"] .view-header {
    cursor: default;
  }

  html[data-lifeos-standalone="true"] .workspace[data-lifeos-scrolled="true"] .view-header :where(h1, .eyebrow) {
    cursor: pointer;
  }

  html[data-lifeos-standalone="true"] .add-sheet[data-lifeos-dragging="true"] {
    contain: layout paint;
  }

  html[data-lifeos-standalone="true"] .sheet-backdrop:has(.add-sheet[data-lifeos-dragging="true"]) {
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }

  html[data-lifeos-standalone="true"] .add-sheet[data-lifeos-dragging="true"] .sheet-header {
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    background: var(--surface);
  }

  html[data-lifeos-standalone="true"][data-lifeos-keyboard="true"] .sheet-backdrop {
    padding-bottom: var(--lifeos-keyboard-inset, 0px);
  }

  html[data-lifeos-standalone="true"][data-lifeos-keyboard="true"] .add-sheet {
    height: calc(var(--lifeos-visual-viewport-height, 100dvh) - max(env(safe-area-inset-top), 8px));
    max-height: calc(var(--lifeos-visual-viewport-height, 100dvh) - max(env(safe-area-inset-top), 8px));
    scroll-padding-bottom: 84px;
  }

  html[data-lifeos-standalone="true"][data-lifeos-keyboard="true"] .add-sheet .form-actions {
    padding-bottom: 12px;
  }

  html[data-lifeos-standalone="true"][data-lifeos-keyboard="true"] .mobile-nav-wrap,
  html[data-lifeos-standalone="true"][data-lifeos-keyboard="true"] .mobile-quick-add {
    transform: translate3d(0, calc(100% + 36px), 0) scale(.96);
    opacity: 0;
    pointer-events: none;
  }

  html[data-lifeos-standalone="true"][data-lifeos-keyboard="true"] .workspace > .change-receipt {
    transform: translate3d(0, 18px, 0) scale(.96);
    opacity: 0;
    pointer-events: none;
  }

  html[data-lifeos-standalone="true"] .lifeos-edge-back-indicator {
    width: 38px;
    height: 38px;
    position: fixed;
    top: 50%;
    left: 7px;
    z-index: 47;
    display: grid;
    place-items: center;
    border: 1px solid var(--line);
    border-radius: 50%;
    background: color-mix(in srgb, var(--surface) 88%, transparent);
    color: var(--ink);
    box-shadow: 0 8px 22px color-mix(in srgb, #000 14%, transparent), inset 0 1px 0 color-mix(in srgb, var(--ink) 8%, transparent);
    backdrop-filter: blur(16px) saturate(150%);
    -webkit-backdrop-filter: blur(16px) saturate(150%);
    opacity: 0;
    transform: translate3d(-24px,-50%,0) scale(.82);
    pointer-events: none;
    will-change: transform, opacity;
  }

  html[data-lifeos-standalone="true"] .lifeos-edge-back-indicator::before {
    content: "";
    width: 9px;
    height: 9px;
    border-left: 2px solid currentColor;
    border-bottom: 2px solid currentColor;
    transform: translateX(2px) rotate(45deg);
  }

  html[data-lifeos-standalone="true"] :where([data-lifeos-task-row="true"], .task-list > li, .inbox-list > li) {
    position: relative;
    overflow: hidden;
    isolation: isolate;
    touch-action: pan-y;
  }

  html[data-lifeos-standalone="true"] :where([data-lifeos-task-row="true"], .task-list > li, .inbox-list > li)::before,
  html[data-lifeos-standalone="true"] :where([data-lifeos-task-row="true"], .task-list > li, .inbox-list > li)::after {
    position: absolute;
    top: 50%;
    z-index: 3;
    min-width: 66px;
    height: 36px;
    display: grid;
    place-items: center;
    padding: 0 12px;
    border-radius: 12px;
    font-size: 11px;
    font-weight: 750;
    letter-spacing: .01em;
    opacity: 0;
    pointer-events: none;
    transform: translate3d(0,-50%,0) scale(.84);
    transition: opacity 80ms ease-out, transform 100ms cubic-bezier(.2,.9,.2,1.08);
  }

  html[data-lifeos-standalone="true"] :where([data-lifeos-task-row="true"], .task-list > li, .inbox-list > li)::before {
    content: attr(data-lifeos-swipe-leading-label);
    left: 8px;
    background: var(--ink);
    color: var(--paper);
    box-shadow: 0 5px 14px color-mix(in srgb, #000 18%, transparent), inset 0 1px 0 color-mix(in srgb, var(--paper) 12%, transparent);
  }

  html[data-lifeos-standalone="true"] :where([data-lifeos-task-row="true"], .task-list > li, .inbox-list > li)::after {
    content: attr(data-lifeos-swipe-trailing-label);
    right: 8px;
    border: 1px solid var(--line-dark);
    background: color-mix(in srgb, var(--surface-raised) 92%, transparent);
    color: var(--ink);
    box-shadow: 0 5px 14px color-mix(in srgb, #000 12%, transparent), inset 0 1px 0 color-mix(in srgb, var(--ink) 6%, transparent);
  }

  html[data-lifeos-standalone="true"] :where([data-lifeos-task-row="true"], .task-list > li, .inbox-list > li)[data-lifeos-swipe-direction="leading"]::before,
  html[data-lifeos-standalone="true"] :where([data-lifeos-task-row="true"], .task-list > li, .inbox-list > li)[data-lifeos-swipe-direction="trailing"]::after {
    opacity: 1;
    transform: translate3d(0,-50%,0) scale(1);
  }

  html[data-lifeos-standalone="true"] :where([data-lifeos-task-row="true"], .task-list > li, .inbox-list > li)[data-lifeos-swipe-committing="true"]::before,
  html[data-lifeos-standalone="true"] :where([data-lifeos-task-row="true"], .task-list > li, .inbox-list > li)[data-lifeos-swipe-committing="true"]::after {
    transform: translate3d(0,-50%,0) scale(1.06);
  }
}

@media (prefers-reduced-motion: reduce) {
  html[data-lifeos-standalone="true"][data-lifeos-keyboard="true"] .mobile-nav-wrap,
  html[data-lifeos-standalone="true"][data-lifeos-keyboard="true"] .mobile-quick-add,
  html[data-lifeos-standalone="true"][data-lifeos-keyboard="true"] .workspace > .change-receipt,
  html[data-lifeos-standalone="true"] .lifeos-edge-back-indicator,
  html[data-lifeos-standalone="true"] :where([data-lifeos-task-row="true"], .task-list > li, .inbox-list > li)::before,
  html[data-lifeos-standalone="true"] :where([data-lifeos-task-row="true"], .task-list > li, .inbox-list > li)::after {
    transition: none !important;
  }
}
`;

function nativeView(value: string | undefined): NativeView | null {
  return VIEW_IDS.includes(value as NativeView) ? value as NativeView : null;
}

function latestPointerSample(event: PointerEvent): PointerEvent {
  const samples = (event as CoalescedPointerEvent).getCoalescedEvents?.();
  return samples && samples.length > 0 ? samples[samples.length - 1] : event;
}

function interactiveTarget(target: EventTarget | null): boolean {
  return target instanceof Element
    && Boolean(target.closest("button, a, input, select, textarea, [role='button'], [contenteditable='true']"));
}

function clearTaskSwipeStyles(gesture: TaskSwipeGesture): void {
  gesture.content.forEach((element) => {
    element.style.removeProperty("transform");
    element.style.removeProperty("transition");
    element.style.removeProperty("will-change");
  });
  delete gesture.row.dataset.lifeosSwipeActive;
  delete gesture.row.dataset.lifeosSwipeDirection;
  delete gesture.row.dataset.lifeosSwipeCommitting;
  delete gesture.row.dataset.lifeosSwipeLeadingLabel;
  delete gesture.row.dataset.lifeosSwipeTrailingLabel;
}

export function NativeAppChrome() {
  useEffect(() => {
    const root = document.documentElement;
    if (root.dataset.lifeosStandalone !== "true") return;

    let workspace: HTMLElement | null = null;
    let nav: HTMLElement | null = null;
    let observer: MutationObserver | null = null;
    let navObserver: MutationObserver | null = null;
    let scrollFrame = 0;
    let viewportFrame = 0;
    let compact = false;
    let keyboardOpen = false;
    let lastKeyboardInset = -1;
    let lastViewportHeight = -1;
    let currentView: NativeView | null = null;
    let backTarget: NativeView | null = null;
    let edgeBackGesture: EdgeBackGesture | null = null;
    let taskSwipeGesture: TaskSwipeGesture | null = null;
    const viewHistory: NativeView[] = [];

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const indicator = document.querySelector<HTMLElement>(".lifeos-edge-back-indicator");

    const syncCanGoBack = () => {
      root.dataset.lifeosCanGoBack = String(viewHistory.length > 0);
    };

    const syncActiveView = () => {
      if (!nav) return;
      const nextView = nativeView(nav.dataset.activeView);
      if (!nextView || nextView === currentView) return;

      if (backTarget === nextView) {
        currentView = nextView;
        backTarget = null;
      } else {
        if (currentView && viewHistory[viewHistory.length - 1] !== currentView) {
          viewHistory.push(currentView);
          if (viewHistory.length > VIEW_HISTORY_LIMIT) viewHistory.shift();
        }
        currentView = nextView;
      }
      syncCanGoBack();
    };

    const syncScroll = () => {
      scrollFrame = 0;
      if (!workspace) return;

      const nextCompact = compact
        ? workspace.scrollTop > COMPACT_EXIT_PX
        : workspace.scrollTop >= COMPACT_ENTER_PX;

      if (nextCompact === compact && workspace.dataset.lifeosScrolled) return;
      compact = nextCompact;
      workspace.dataset.lifeosScrolled = String(compact);
    };

    const queueScrollSync = () => {
      if (scrollFrame !== 0) return;
      scrollFrame = window.requestAnimationFrame(syncScroll);
    };

    const syncViewport = () => {
      viewportFrame = 0;
      const viewport = window.visualViewport;
      const viewportHeight = Math.round(viewport?.height ?? window.innerHeight);
      const viewportTop = Math.max(0, Math.round(viewport?.offsetTop ?? 0));
      const rawInset = Math.max(0, Math.round(window.innerHeight - viewportHeight - viewportTop));
      const nextKeyboardOpen = keyboardOpen
        ? rawInset > KEYBOARD_EXIT_PX
        : rawInset >= KEYBOARD_ENTER_PX;

      if (Math.abs(viewportHeight - lastViewportHeight) >= 1) {
        lastViewportHeight = viewportHeight;
        root.style.setProperty("--lifeos-visual-viewport-height", `${viewportHeight}px`);
      }
      if (Math.abs(rawInset - lastKeyboardInset) >= 1) {
        lastKeyboardInset = rawInset;
        root.style.setProperty("--lifeos-keyboard-inset", `${rawInset}px`);
      }
      if (nextKeyboardOpen !== keyboardOpen || !root.dataset.lifeosKeyboard) {
        keyboardOpen = nextKeyboardOpen;
        root.dataset.lifeosKeyboard = String(keyboardOpen);
      }
    };

    const queueViewportSync = () => {
      if (viewportFrame !== 0) return;
      viewportFrame = window.requestAnimationFrame(syncViewport);
    };

    const bindWorkspace = () => {
      const nextWorkspace = document.querySelector<HTMLElement>(".workspace");
      if (!nextWorkspace || nextWorkspace === workspace) return Boolean(nextWorkspace);

      workspace?.removeEventListener("scroll", queueScrollSync);
      workspace = nextWorkspace;
      compact = workspace.scrollTop >= COMPACT_ENTER_PX;
      workspace.dataset.lifeosScrolled = String(compact);
      workspace.addEventListener("scroll", queueScrollSync, { passive: true });
      return true;
    };

    const bindNav = () => {
      const nextNav = document.querySelector<HTMLElement>(".mobile-nav-wrap .primary-nav[data-active-view]");
      if (!nextNav || nextNav === nav) return Boolean(nextNav);

      navObserver?.disconnect();
      nav = nextNav;
      currentView = nativeView(nav.dataset.activeView);
      syncCanGoBack();
      navObserver = new MutationObserver(syncActiveView);
      navObserver.observe(nav, { attributes: true, attributeFilter: ["data-active-view"] });
      return true;
    };

    const bindNativeSurfaces = () => {
      const workspaceReady = bindWorkspace();
      const navReady = bindNav();
      if (!workspaceReady || !navReady) return false;
      observer?.disconnect();
      observer = null;
      return true;
    };

    if (!bindNativeSurfaces()) {
      observer = new MutationObserver(bindNativeSurfaces);
      observer.observe(document.body, { childList: true, subtree: true });
    }

    const handlePageShow = () => {
      if (!workspace || !document.contains(workspace) || !nav || !document.contains(nav)) bindNativeSurfaces();
      queueScrollSync();
      queueViewportSync();
    };

    const handleHeaderTap = (event: MouseEvent) => {
      if (!workspace || workspace.scrollTop <= COMPACT_EXIT_PX) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (!target.closest(".view-header")) return;
      if (target.closest("button, a, input, select, textarea, [role='button'], [contenteditable='true']")) return;
      workspace.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
    };

    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.matches("input, textarea, select, [contenteditable='true']")) return;

      window.setTimeout(() => {
        if (document.activeElement !== target || root.dataset.lifeosKeyboard !== "true") return;
        target.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "auto" });
      }, 120);
    };

    const resetEdgeBack = (gesture: EdgeBackGesture, animate = true) => {
      const duration = reducedMotion || !animate ? 0 : 170;
      gesture.view.style.transition = duration > 0
        ? "transform 170ms cubic-bezier(.22,.72,.2,1), opacity 140ms ease, box-shadow 140ms ease"
        : "none";
      gesture.view.style.transform = "translate3d(0,0,0)";
      gesture.view.style.opacity = "1";
      gesture.view.style.boxShadow = "none";
      if (indicator) {
        indicator.style.transition = duration > 0
          ? "transform 150ms cubic-bezier(.22,.72,.2,1), opacity 110ms ease"
          : "none";
        indicator.style.opacity = "0";
        indicator.style.transform = "translate3d(-24px,-50%,0) scale(.82)";
      }
      delete root.dataset.lifeosEdgeBack;
      window.setTimeout(() => {
        if (!gesture.view.isConnected) return;
        gesture.view.style.removeProperty("transition");
        gesture.view.style.removeProperty("transform");
        gesture.view.style.removeProperty("opacity");
        gesture.view.style.removeProperty("box-shadow");
        indicator?.style.removeProperty("transition");
      }, duration + 12);
    };

    const performBack = () => {
      const target = viewHistory.pop();
      if (!target) {
        syncCanGoBack();
        return;
      }
      backTarget = target;
      syncCanGoBack();
      window.dispatchEvent(new CustomEvent<AppView>(LIFEOS_CORE_NAVIGATE_EVENT, { detail: target }));
    };

    const finishTaskSwipe = (gesture: TaskSwipeGesture, commit: "toggle" | "edit" | null) => {
      const direction = commit === "toggle" ? 1 : commit === "edit" ? -1 : 0;
      const duration = reducedMotion ? 0 : commit ? 115 : 170;
      const targetX = commit ? direction * 96 : 0;
      gesture.row.dataset.lifeosSwipeCommitting = commit ? "true" : "false";
      gesture.content.forEach((element) => {
        element.style.transition = duration > 0
          ? `transform ${duration}ms cubic-bezier(.22,.72,.2,1)`
          : "none";
        element.style.transform = `translate3d(${targetX}px,0,0)`;
      });

      const actionDelay = commit && !reducedMotion ? 72 : 0;
      window.setTimeout(() => {
        if (commit === "toggle") {
          gesture.row.querySelector<HTMLButtonElement>('[data-lifeos-task-toggle="true"], .task-check')?.click();
        } else if (commit === "edit") {
          gesture.row.querySelector<HTMLButtonElement>('[data-lifeos-task-edit="true"], button[aria-label^="Edit "]')?.click();
        }
      }, actionDelay);

      window.setTimeout(() => {
        if (!gesture.row.isConnected) return;
        gesture.content.forEach((element) => {
          element.style.transition = reducedMotion ? "none" : "transform 150ms cubic-bezier(.22,.72,.2,1)";
          element.style.transform = "translate3d(0,0,0)";
        });
        window.setTimeout(() => {
          if (gesture.row.isConnected) clearTaskSwipeStyles(gesture);
        }, reducedMotion ? 0 : 158);
      }, commit ? actionDelay + 44 : duration);
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (!event.isPrimary || (event.pointerType !== "touch" && event.pointerType !== "pen")) return;
      if (root.dataset.lifeosKeyboard === "true") return;
      const target = event.target;
      if (!(target instanceof Element)) return;

      const edgeExcluded = target.closest(".mobile-nav-wrap, .add-sheet, .day-strip, .week-controls, input, textarea, select, [contenteditable='true']");
      if (
        event.clientX <= EDGE_BACK_START_PX
        && viewHistory.length > 0
        && !edgeExcluded
        && !edgeBackGesture
        && !taskSwipeGesture
      ) {
        const view = document.querySelector<HTMLElement>(".workspace > .view");
        if (!view) return;
        edgeBackGesture = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          lastX: event.clientX,
          previousX: event.clientX,
          lastAt: event.timeStamp,
          previousAt: event.timeStamp,
          viewportWidth: Math.max(1, window.visualViewport?.width ?? window.innerWidth),
          view,
          locked: false,
        };
        return;
      }

      if (event.clientX <= EDGE_BACK_START_PX + 8) return;
      const row = target.closest<HTMLElement>('[data-lifeos-task-row="true"], .task-list > li, .inbox-list > li');
      if (!row) return;
      if (target.closest('input, textarea, select, [contenteditable="true"], [data-lifeos-task-toggle="true"], [data-lifeos-task-delete="true"]')) return;
      if (interactiveTarget(target) && !target.closest('[data-lifeos-task-edit="true"]')) return;
      const content = Array.from(row.children).filter((element): element is HTMLElement => element instanceof HTMLElement);
      if (content.length === 0) return;
      taskSwipeGesture = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        previousX: event.clientX,
        lastAt: event.timeStamp,
        previousAt: event.timeStamp,
        row,
        content,
        locked: false,
      };
    };

    const handlePointerMove = (event: PointerEvent) => {
      const sample = latestPointerSample(event);

      if (edgeBackGesture?.pointerId === event.pointerId) {
        const gesture = edgeBackGesture;
        const dx = sample.clientX - gesture.startX;
        const dy = sample.clientY - gesture.startY;
        if (!gesture.locked) {
          const intent = gestureIntent(dx, dy);
          if (intent === "vertical" || dx < -4) {
            edgeBackGesture = null;
            resetEdgeBack(gesture, false);
            return;
          }
          if (intent !== "horizontal") return;
          gesture.locked = true;
          root.dataset.lifeosEdgeBack = "true";
          gesture.view.style.willChange = "transform, opacity";
          if (!reducedMotion) gesture.view.style.transition = "none";
        }

        event.preventDefault();
        gesture.previousX = gesture.lastX;
        gesture.previousAt = gesture.lastAt;
        gesture.lastX = sample.clientX;
        gesture.lastAt = sample.timeStamp;
        const distance = Math.max(0, dx);
        const progress = Math.min(1, distance / Math.max(120, gesture.viewportWidth * .32));
        if (!reducedMotion) {
          gesture.view.style.transform = `translate3d(${Math.min(distance * .88, gesture.viewportWidth * .42)}px,0,0)`;
          gesture.view.style.opacity = String(1 - progress * .08);
          gesture.view.style.boxShadow = `-18px 0 34px rgba(25,32,30,${0.04 + progress * .08})`;
        }
        if (indicator) {
          indicator.style.transition = "none";
          indicator.style.opacity = String(Math.min(.96, .16 + progress * .84));
          indicator.style.transform = `translate3d(${Math.min(10, -18 + progress * 28)}px,-50%,0) scale(${.84 + progress * .16})`;
        }
        return;
      }

      if (taskSwipeGesture?.pointerId !== event.pointerId) return;
      const gesture = taskSwipeGesture;
      const dx = sample.clientX - gesture.startX;
      const dy = sample.clientY - gesture.startY;
      if (!gesture.locked) {
        const intent = gestureIntent(dx, dy);
        if (intent === "vertical") {
          taskSwipeGesture = null;
          clearTaskSwipeStyles(gesture);
          return;
        }
        if (intent !== "horizontal") return;
        gesture.locked = true;
        gesture.row.dataset.lifeosSwipeActive = "true";
        gesture.row.dataset.lifeosSwipeLeadingLabel = gesture.row.dataset.lifeosTaskCompleted === "true" ? "Reopen" : "Complete";
        gesture.row.dataset.lifeosSwipeTrailingLabel = "Edit";
        gesture.content.forEach((element) => {
          element.style.willChange = "transform";
          element.style.transition = "none";
        });
      }

      event.preventDefault();
      gesture.previousX = gesture.lastX;
      gesture.previousAt = gesture.lastAt;
      gesture.lastX = sample.clientX;
      gesture.lastAt = sample.timeStamp;
      const resisted = resistedTaskSwipe(dx);
      gesture.row.dataset.lifeosSwipeDirection = resisted >= 0 ? "leading" : "trailing";
      gesture.content.forEach((element) => {
        element.style.transform = `translate3d(${resisted}px,0,0)`;
      });
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (edgeBackGesture?.pointerId === event.pointerId) {
        const gesture = edgeBackGesture;
        edgeBackGesture = null;
        if (!gesture.locked) {
          resetEdgeBack(gesture, false);
          return;
        }
        const sample = latestPointerSample(event);
        const dx = Math.max(0, sample.clientX - gesture.startX);
        const elapsed = Math.max(1, gesture.lastAt - gesture.previousAt);
        const velocityX = (gesture.lastX - gesture.previousX) / elapsed;
        if (!shouldCommitEdgeBack(dx, velocityX, gesture.viewportWidth)) {
          resetEdgeBack(gesture);
          return;
        }

        const duration = reducedMotion ? 0 : 145;
        gesture.view.style.transition = duration > 0
          ? "transform 145ms cubic-bezier(.22,.72,.2,1), opacity 120ms ease"
          : "none";
        gesture.view.style.transform = `translate3d(${Math.max(220, gesture.viewportWidth * .62)}px,0,0)`;
        gesture.view.style.opacity = ".72";
        if (indicator) {
          indicator.style.transition = duration > 0 ? "opacity 90ms ease, transform 120ms ease" : "none";
          indicator.style.opacity = "0";
          indicator.style.transform = "translate3d(16px,-50%,0) scale(1.04)";
        }
        window.setTimeout(() => {
          performBack();
          resetEdgeBack(gesture, false);
        }, duration);
        return;
      }

      if (taskSwipeGesture?.pointerId !== event.pointerId) return;
      const gesture = taskSwipeGesture;
      taskSwipeGesture = null;
      if (!gesture.locked) {
        clearTaskSwipeStyles(gesture);
        return;
      }
      const sample = latestPointerSample(event);
      const dx = sample.clientX - gesture.startX;
      const elapsed = Math.max(1, gesture.lastAt - gesture.previousAt);
      const velocityX = (gesture.lastX - gesture.previousX) / elapsed;
      finishTaskSwipe(gesture, taskSwipeAction(dx, velocityX));
    };

    const handlePointerCancel = (event: PointerEvent) => {
      if (edgeBackGesture?.pointerId === event.pointerId) {
        const gesture = edgeBackGesture;
        edgeBackGesture = null;
        resetEdgeBack(gesture);
      }
      if (taskSwipeGesture?.pointerId === event.pointerId) {
        const gesture = taskSwipeGesture;
        taskSwipeGesture = null;
        finishTaskSwipe(gesture, null);
      }
    };

    window.addEventListener("pageshow", handlePageShow, { passive: true });
    window.addEventListener("resize", queueViewportSync, { passive: true });
    window.addEventListener("orientationchange", queueViewportSync, { passive: true });
    window.visualViewport?.addEventListener("resize", queueViewportSync, { passive: true });
    window.visualViewport?.addEventListener("scroll", queueViewportSync, { passive: true });
    document.addEventListener("click", handleHeaderTap);
    document.addEventListener("focusin", handleFocusIn);
    document.addEventListener("pointerdown", handlePointerDown, { passive: true, capture: true });
    document.addEventListener("pointermove", handlePointerMove, { passive: false, capture: true });
    document.addEventListener("pointerup", handlePointerUp, { passive: true, capture: true });
    document.addEventListener("pointercancel", handlePointerCancel, { passive: true, capture: true });

    syncViewport();

    return () => {
      if (scrollFrame !== 0) window.cancelAnimationFrame(scrollFrame);
      if (viewportFrame !== 0) window.cancelAnimationFrame(viewportFrame);
      observer?.disconnect();
      navObserver?.disconnect();
      workspace?.removeEventListener("scroll", queueScrollSync);
      window.removeEventListener("pageshow", handlePageShow);
      window.removeEventListener("resize", queueViewportSync);
      window.removeEventListener("orientationchange", queueViewportSync);
      window.visualViewport?.removeEventListener("resize", queueViewportSync);
      window.visualViewport?.removeEventListener("scroll", queueViewportSync);
      document.removeEventListener("click", handleHeaderTap);
      document.removeEventListener("focusin", handleFocusIn);
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("pointermove", handlePointerMove, true);
      document.removeEventListener("pointerup", handlePointerUp, true);
      document.removeEventListener("pointercancel", handlePointerCancel, true);
      root.style.removeProperty("--lifeos-visual-viewport-height");
      root.style.removeProperty("--lifeos-keyboard-inset");
      delete root.dataset.lifeosKeyboard;
      delete root.dataset.lifeosCanGoBack;
      delete root.dataset.lifeosEdgeBack;
      if (edgeBackGesture) resetEdgeBack(edgeBackGesture, false);
      if (taskSwipeGesture) clearTaskSwipeStyles(taskSwipeGesture);
    };
  }, []);

  return (
    <>
      <style data-lifeos-native-runtime>{RUNTIME_NATIVE_STYLES}</style>
      <span className="lifeos-edge-back-indicator" aria-hidden="true" />
    </>
  );
}
