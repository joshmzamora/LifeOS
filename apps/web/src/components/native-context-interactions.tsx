"use client";

import { useCallback, useEffect, useState } from "react";
import {
  EDGE_BACK_START_PX,
  gestureIntent,
} from "@/lib/pwa/native-touch-gestures";
import {
  contextMenuPosition,
  LONG_PRESS_ARM_MS,
  LONG_PRESS_DELAY_MS,
  resistedSessionSwipe,
  sessionSwipeAction,
  shouldCancelLongPress,
  type SessionSwipeAction,
} from "@/lib/pwa/native-context-interactions";

interface ContextAction {
  label: string;
  destructive: boolean;
  button: HTMLButtonElement;
}

interface ContextMenuState {
  title: string;
  left: number;
  top: number;
  width: number;
  source: HTMLElement;
  actions: ContextAction[];
}

interface LongPressCandidate {
  pointerId: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  row: HTMLElement;
  armTimer: number | null;
  menuTimer: number | null;
}

interface SessionSwipeGesture {
  pointerId: number;
  startX: number;
  startY: number;
  lastX: number;
  previousX: number;
  lastAt: number;
  previousAt: number;
  row: HTMLElement;
  content: HTMLElement;
  primary: HTMLButtonElement | null;
  move: HTMLButtonElement | null;
  locked: boolean;
}

type CoalescedPointerEvent = PointerEvent & {
  getCoalescedEvents?: () => PointerEvent[];
};

const CONTEXT_ROW_SELECTOR = ".task-list > li, .inbox-list > li, .timeline-item";

const CONTEXT_STYLES = `
@media (max-width: 1024px) {
  html[data-lifeos-standalone="true"] :where(.task-list > li, .inbox-list > li, .timeline-item:has(button)) {
    -webkit-touch-callout: none;
    user-select: none;
    -webkit-user-select: none;
  }

  html[data-lifeos-standalone="true"] :where(.task-list > li, .inbox-list > li, .timeline-item:has(button))[data-lifeos-long-press-armed="true"] {
    transition: transform 100ms cubic-bezier(.22,.72,.2,1), box-shadow 100ms ease, opacity 100ms ease;
    transform: scale(.985);
    box-shadow: 0 7px 20px rgba(25,32,30,.08);
    opacity: .985;
  }

  html[data-lifeos-standalone="true"] :where(.task-list > li, .inbox-list > li, .timeline-item:has(button))[data-lifeos-context-source="true"] {
    position: relative;
    z-index: 51;
    transform: scale(.972);
    box-shadow: 0 14px 34px rgba(25,32,30,.14);
    opacity: .94;
  }

  html[data-lifeos-standalone="true"] .timeline-item[data-work-session-id] {
    position: relative;
    isolation: isolate;
    touch-action: pan-y;
  }

  html[data-lifeos-standalone="true"] .timeline-item[data-work-session-id]::before,
  html[data-lifeos-standalone="true"] .timeline-item[data-work-session-id]::after {
    position: absolute;
    top: 50%;
    z-index: 0;
    min-width: 66px;
    height: 34px;
    display: grid;
    place-items: center;
    padding: 0 11px;
    border-radius: 12px;
    font-size: 11px;
    font-weight: 760;
    letter-spacing: .01em;
    opacity: 0;
    pointer-events: none;
    transform: translate3d(0,-50%,0) scale(.86);
    transition: opacity 80ms ease-out, transform 100ms cubic-bezier(.2,.9,.2,1.08);
  }

  html[data-lifeos-standalone="true"] .timeline-item[data-work-session-id]::before {
    content: attr(data-lifeos-session-swipe-leading-label);
    left: 72px;
    background: var(--green);
    color: white;
    box-shadow: 0 5px 14px rgba(23,63,56,.2), inset 0 1px 0 rgba(255,255,255,.24);
  }

  html[data-lifeos-standalone="true"] .timeline-item[data-work-session-id]::after {
    content: attr(data-lifeos-session-swipe-trailing-label);
    right: 8px;
    border: 1px solid rgba(255,255,255,.72);
    background: rgba(246,247,242,.94);
    color: var(--green);
    box-shadow: 0 5px 14px rgba(25,32,30,.12), inset 0 1px 0 rgba(255,255,255,.9);
  }

  html[data-lifeos-standalone="true"] .timeline-item[data-work-session-id][data-lifeos-session-swipe-direction="leading"]::before,
  html[data-lifeos-standalone="true"] .timeline-item[data-work-session-id][data-lifeos-session-swipe-direction="trailing"]::after {
    opacity: 1;
    transform: translate3d(0,-50%,0) scale(1);
  }

  html[data-lifeos-standalone="true"] .timeline-item[data-work-session-id][data-lifeos-session-swipe-committing="true"]::before,
  html[data-lifeos-standalone="true"] .timeline-item[data-work-session-id][data-lifeos-session-swipe-committing="true"]::after {
    transform: translate3d(0,-50%,0) scale(1.06);
  }

  html[data-lifeos-standalone="true"] .timeline-item[data-work-session-id] > .timeline-content {
    position: relative;
    z-index: 1;
  }

  html[data-lifeos-standalone="true"] .lifeos-context-layer {
    position: fixed;
    inset: 0;
    z-index: 90;
    background: rgba(24,29,27,.08);
    touch-action: none;
    animation: lifeos-context-scrim-in 105ms ease-out both;
  }

  html[data-lifeos-standalone="true"] .lifeos-context-menu {
    position: fixed;
    overflow: hidden;
    border: 1px solid rgba(255,255,255,.74);
    border-radius: 19px;
    background: rgba(247,247,242,.9);
    color: var(--ink);
    box-shadow: 0 18px 48px rgba(25,32,30,.18), inset 0 1px 0 rgba(255,255,255,.92);
    backdrop-filter: blur(24px) saturate(155%);
    -webkit-backdrop-filter: blur(24px) saturate(155%);
    transform-origin: 50% 50%;
    animation: lifeos-context-menu-in 145ms cubic-bezier(.2,.88,.24,1.08) both;
  }

  html[data-lifeos-standalone="true"] .lifeos-context-title {
    min-height: 46px;
    display: flex;
    align-items: center;
    padding: 11px 14px 9px;
    border-bottom: 1px solid rgba(55,65,61,.09);
    font-size: 12px;
    font-weight: 760;
    line-height: 1.2;
    color: color-mix(in srgb, var(--ink) 72%, transparent);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  html[data-lifeos-standalone="true"] .lifeos-context-action {
    width: 100%;
    min-height: 46px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 0 14px;
    border: 0;
    border-bottom: 1px solid rgba(55,65,61,.08);
    border-radius: 0;
    background: transparent;
    color: var(--ink);
    font: inherit;
    font-size: 15px;
    font-weight: 590;
    text-align: left;
  }

  html[data-lifeos-standalone="true"] .lifeos-context-action:last-child {
    border-bottom: 0;
  }

  html[data-lifeos-standalone="true"] .lifeos-context-action:active {
    background: rgba(40,69,61,.09);
  }

  html[data-lifeos-standalone="true"] .lifeos-context-action[data-destructive="true"] {
    color: #b42318;
  }

  html[data-lifeos-standalone="true"] .lifeos-context-action::after {
    content: "›";
    font-size: 22px;
    font-weight: 400;
    line-height: 1;
    opacity: .38;
  }
}

@keyframes lifeos-context-menu-in {
  from { opacity: 0; transform: scale(.92) translate3d(0,5px,0); }
  to { opacity: 1; transform: scale(1) translate3d(0,0,0); }
}

@keyframes lifeos-context-scrim-in {
  from { opacity: 0; }
  to { opacity: 1; }
}

@media (prefers-reduced-motion: reduce) {
  html[data-lifeos-standalone="true"] :where(.task-list > li, .inbox-list > li, .timeline-item:has(button))[data-lifeos-long-press-armed="true"],
  html[data-lifeos-standalone="true"] .timeline-item[data-work-session-id]::before,
  html[data-lifeos-standalone="true"] .timeline-item[data-work-session-id]::after,
  html[data-lifeos-standalone="true"] .lifeos-context-layer,
  html[data-lifeos-standalone="true"] .lifeos-context-menu {
    transition: none !important;
    animation: none !important;
  }
}
`;

function latestPointerSample(event: PointerEvent): PointerEvent {
  const samples = (event as CoalescedPointerEvent).getCoalescedEvents?.();
  return samples && samples.length > 0 ? samples[samples.length - 1] : event;
}

function interactiveTarget(target: EventTarget | null): boolean {
  return target instanceof Element
    && Boolean(target.closest("button, a, input, select, textarea, [role='button'], [contenteditable='true']"));
}

function normalizeButtonText(button: HTMLButtonElement): string {
  return button.textContent?.replace(/\s+/g, " ").trim() ?? "";
}

function buttonWithText(row: HTMLElement, labels: string[]): HTMLButtonElement | null {
  const wanted = new Set(labels);
  return Array.from(row.querySelectorAll<HTMLButtonElement>("button"))
    .find((button) => wanted.has(normalizeButtonText(button))) ?? null;
}

function actionsForRow(row: HTMLElement): ContextAction[] {
  if (row.matches(".task-list > li, .inbox-list > li")) {
    const actions: ContextAction[] = [];
    const toggle = row.querySelector<HTMLButtonElement>(".task-check");
    const edit = row.querySelector<HTMLButtonElement>('button[aria-label^="Edit "]');
    const remove = row.querySelector<HTMLButtonElement>('button[aria-label^="Delete "]');
    if (toggle) {
      actions.push({
        label: row.dataset.completed === "true" ? "Reopen" : "Complete",
        destructive: false,
        button: toggle,
      });
    }
    if (edit) actions.push({ label: "Edit", destructive: false, button: edit });
    if (remove) actions.push({ label: "Delete", destructive: true, button: remove });
    return actions;
  }

  if (row.dataset.workSessionId) {
    const actions: ContextAction[] = [];
    for (const label of ["Start", "Complete", "Move", "Skip"]) {
      const button = buttonWithText(row, [label]);
      if (button) actions.push({ label, destructive: false, button });
    }
    return actions;
  }

  const edit = row.querySelector<HTMLButtonElement>('button[aria-label^="Edit "]');
  const remove = row.querySelector<HTMLButtonElement>('button[aria-label^="Delete "]');
  return [
    ...(edit ? [{ label: "Edit", destructive: false, button: edit }] : []),
    ...(remove ? [{ label: "Delete", destructive: true, button: remove }] : []),
  ];
}

function contextRow(target: Element): HTMLElement | null {
  const row = target.closest<HTMLElement>(CONTEXT_ROW_SELECTOR);
  if (!row || actionsForRow(row).length === 0) return null;
  return row;
}

function rowTitle(row: HTMLElement): string {
  return row.querySelector<HTMLElement>("h3, strong")?.textContent?.trim() || "Actions";
}

function clearLongPress(candidate: LongPressCandidate): void {
  if (candidate.armTimer !== null) window.clearTimeout(candidate.armTimer);
  if (candidate.menuTimer !== null) window.clearTimeout(candidate.menuTimer);
  candidate.armTimer = null;
  candidate.menuTimer = null;
  if (candidate.row.dataset.lifeosContextSource !== "true") {
    delete candidate.row.dataset.lifeosLongPressArmed;
    delete candidate.row.dataset.lifeosLongPressFired;
  }
}

function clearSessionSwipeStyles(gesture: SessionSwipeGesture): void {
  gesture.content.style.removeProperty("transform");
  gesture.content.style.removeProperty("transition");
  gesture.content.style.removeProperty("will-change");
  delete gesture.row.dataset.lifeosSessionSwipeActive;
  delete gesture.row.dataset.lifeosSessionSwipeDirection;
  delete gesture.row.dataset.lifeosSessionSwipeCommitting;
  delete gesture.row.dataset.lifeosSessionSwipeLeadingLabel;
  delete gesture.row.dataset.lifeosSessionSwipeTrailingLabel;
}

export function NativeContextInteractions() {
  const [menu, setMenu] = useState<ContextMenuState | null>(null);

  const dismissMenu = useCallback(() => {
    setMenu((current) => {
      if (current) {
        delete current.source.dataset.lifeosContextSource;
        delete current.source.dataset.lifeosLongPressArmed;
        delete current.source.dataset.lifeosLongPressFired;
      }
      return null;
    });
  }, []);

  useEffect(() => {
    if (!menu) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismissMenu();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dismissMenu, menu]);

  useEffect(() => {
    const root = document.documentElement;
    if (root.dataset.lifeosStandalone !== "true") return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let longPress: LongPressCandidate | null = null;
    let sessionSwipe: SessionSwipeGesture | null = null;
    let suppressClickUntil = 0;

    const closeOpenMenu = () => {
      setMenu((current) => {
        if (current) {
          delete current.source.dataset.lifeosContextSource;
          delete current.source.dataset.lifeosLongPressArmed;
          delete current.source.dataset.lifeosLongPressFired;
        }
        return null;
      });
    };

    const cancelLongPress = () => {
      if (!longPress) return;
      const candidate = longPress;
      longPress = null;
      clearLongPress(candidate);
    };

    const finishSessionSwipe = (gesture: SessionSwipeGesture, action: SessionSwipeAction) => {
      const direction = action === "primary" ? 1 : action === "move" ? -1 : 0;
      const duration = reducedMotion ? 0 : action ? 115 : 170;
      const targetX = action ? direction * 96 : 0;
      gesture.row.dataset.lifeosSessionSwipeCommitting = action ? "true" : "false";
      gesture.content.style.transition = duration > 0
        ? `transform ${duration}ms cubic-bezier(.22,.72,.2,1)`
        : "none";
      gesture.content.style.transform = `translate3d(${targetX}px,0,0)`;

      const actionDelay = action && !reducedMotion ? 72 : 0;
      window.setTimeout(() => {
        const button = action === "primary" ? gesture.primary : action === "move" ? gesture.move : null;
        if (button?.isConnected) button.click();
      }, actionDelay);

      window.setTimeout(() => {
        if (!gesture.row.isConnected || !gesture.content.isConnected) return;
        gesture.content.style.transition = reducedMotion ? "none" : "transform 150ms cubic-bezier(.22,.72,.2,1)";
        gesture.content.style.transform = "translate3d(0,0,0)";
        window.setTimeout(() => {
          if (gesture.row.isConnected) clearSessionSwipeStyles(gesture);
        }, reducedMotion ? 0 : 158);
      }, action ? actionDelay + 44 : duration);
    };

    const armLongPress = (candidate: LongPressCandidate) => {
      candidate.armTimer = window.setTimeout(() => {
        if (longPress !== candidate || sessionSwipe?.locked) return;
        candidate.row.dataset.lifeosLongPressArmed = "true";
        candidate.armTimer = null;
      }, LONG_PRESS_ARM_MS);

      candidate.menuTimer = window.setTimeout(() => {
        if (longPress !== candidate || sessionSwipe?.locked) return;
        const actions = actionsForRow(candidate.row);
        if (actions.length === 0) {
          cancelLongPress();
          return;
        }

        longPress = null;
        if (candidate.armTimer !== null) window.clearTimeout(candidate.armTimer);
        candidate.armTimer = null;
        candidate.menuTimer = null;
        sessionSwipe = null;
        candidate.row.dataset.lifeosLongPressArmed = "true";
        candidate.row.dataset.lifeosLongPressFired = "true";
        candidate.row.dataset.lifeosContextSource = "true";

        const viewportWidth = Math.max(1, window.visualViewport?.width ?? window.innerWidth);
        const viewportHeight = Math.max(1, window.visualViewport?.height ?? window.innerHeight);
        const position = contextMenuPosition(
          candidate.lastX,
          candidate.lastY,
          viewportWidth,
          viewportHeight,
          actions.length,
        );
        suppressClickUntil = performance.now() + 520;
        setMenu((current) => {
          if (current && current.source !== candidate.row) {
            delete current.source.dataset.lifeosContextSource;
            delete current.source.dataset.lifeosLongPressArmed;
            delete current.source.dataset.lifeosLongPressFired;
          }
          return {
            title: rowTitle(candidate.row),
            source: candidate.row,
            actions,
            ...position,
          };
        });
      }, LONG_PRESS_DELAY_MS);
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (!event.isPrimary || (event.pointerType !== "touch" && event.pointerType !== "pen")) return;
      if (root.dataset.lifeosKeyboard === "true") return;
      const target = event.target;
      if (!(target instanceof Element) || target.closest(".lifeos-context-layer")) return;

      closeOpenMenu();
      cancelLongPress();
      if (sessionSwipe) {
        clearSessionSwipeStyles(sessionSwipe);
        sessionSwipe = null;
      }

      if (event.clientX <= EDGE_BACK_START_PX + 8 || interactiveTarget(target)) return;
      const row = contextRow(target);
      if (!row) return;

      const candidate: LongPressCandidate = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        row,
        armTimer: null,
        menuTimer: null,
      };
      longPress = candidate;
      armLongPress(candidate);

      if (!row.dataset.workSessionId) return;
      const content = row.querySelector<HTMLElement>(":scope > .timeline-content");
      if (!content) return;
      const primary = buttonWithText(row, ["Start", "Complete"]);
      const move = buttonWithText(row, ["Move"]);
      if (!primary && !move) return;
      sessionSwipe = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        previousX: event.clientX,
        lastAt: event.timeStamp,
        previousAt: event.timeStamp,
        row,
        content,
        primary,
        move,
        locked: false,
      };
    };

    const handlePointerMove = (event: PointerEvent) => {
      const sample = latestPointerSample(event);

      if (longPress?.pointerId === event.pointerId) {
        longPress.lastX = sample.clientX;
        longPress.lastY = sample.clientY;
      }

      if (sessionSwipe?.pointerId === event.pointerId) {
        const gesture = sessionSwipe;
        const dx = sample.clientX - gesture.startX;
        const dy = sample.clientY - gesture.startY;
        if (!gesture.locked) {
          const intent = gestureIntent(dx, dy);
          if (intent === "vertical") {
            sessionSwipe = null;
            cancelLongPress();
            clearSessionSwipeStyles(gesture);
            return;
          }
          if (intent === "horizontal") {
            gesture.locked = true;
            cancelLongPress();
            gesture.row.dataset.lifeosSessionSwipeActive = "true";
            gesture.row.dataset.lifeosSessionSwipeLeadingLabel = gesture.primary
              ? normalizeButtonText(gesture.primary)
              : "";
            gesture.row.dataset.lifeosSessionSwipeTrailingLabel = gesture.move ? "Move" : "";
            gesture.content.style.willChange = "transform";
            gesture.content.style.transition = "none";
          }
        }

        if (gesture.locked) {
          event.preventDefault();
          gesture.previousX = gesture.lastX;
          gesture.previousAt = gesture.lastAt;
          gesture.lastX = sample.clientX;
          gesture.lastAt = sample.timeStamp;
          const resisted = resistedSessionSwipe(dx, Boolean(gesture.primary), Boolean(gesture.move));
          gesture.row.dataset.lifeosSessionSwipeDirection = resisted >= 0 ? "leading" : "trailing";
          gesture.content.style.transform = `translate3d(${resisted}px,0,0)`;
          return;
        }
      }

      if (longPress?.pointerId !== event.pointerId) return;
      const dx = sample.clientX - longPress.startX;
      const dy = sample.clientY - longPress.startY;
      if (shouldCancelLongPress(dx, dy)) cancelLongPress();
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (sessionSwipe?.pointerId === event.pointerId) {
        const gesture = sessionSwipe;
        sessionSwipe = null;
        if (gesture.locked) {
          const sample = latestPointerSample(event);
          const dx = sample.clientX - gesture.startX;
          const elapsed = Math.max(1, gesture.lastAt - gesture.previousAt);
          const velocityX = (gesture.lastX - gesture.previousX) / elapsed;
          finishSessionSwipe(
            gesture,
            sessionSwipeAction(dx, velocityX, Boolean(gesture.primary), Boolean(gesture.move)),
          );
          return;
        }
        clearSessionSwipeStyles(gesture);
      }

      if (longPress?.pointerId === event.pointerId) cancelLongPress();
    };

    const handlePointerCancel = (event: PointerEvent) => {
      if (sessionSwipe?.pointerId === event.pointerId) {
        const gesture = sessionSwipe;
        sessionSwipe = null;
        finishSessionSwipe(gesture, null);
      }
      if (longPress?.pointerId === event.pointerId) cancelLongPress();
    };

    const handleContextMenu = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (contextRow(target)) event.preventDefault();
    };

    const handleClickCapture = (event: MouseEvent) => {
      if (performance.now() >= suppressClickUntil) return;
      const target = event.target;
      if (!(target instanceof Element) || target.closest(".lifeos-context-layer")) return;
      const row = target.closest<HTMLElement>(CONTEXT_ROW_SELECTOR);
      if (!row || row.dataset.lifeosLongPressFired !== "true") return;
      event.preventDefault();
      event.stopPropagation();
    };

    document.addEventListener("pointerdown", handlePointerDown, { passive: true, capture: true });
    document.addEventListener("pointermove", handlePointerMove, { passive: false, capture: true });
    document.addEventListener("pointerup", handlePointerUp, { passive: true, capture: true });
    document.addEventListener("pointercancel", handlePointerCancel, { passive: true, capture: true });
    document.addEventListener("contextmenu", handleContextMenu, { capture: true });
    document.addEventListener("click", handleClickCapture, { capture: true });
    window.addEventListener("resize", closeOpenMenu, { passive: true });
    window.visualViewport?.addEventListener("resize", closeOpenMenu, { passive: true });

    return () => {
      cancelLongPress();
      if (sessionSwipe) clearSessionSwipeStyles(sessionSwipe);
      closeOpenMenu();
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("pointermove", handlePointerMove, true);
      document.removeEventListener("pointerup", handlePointerUp, true);
      document.removeEventListener("pointercancel", handlePointerCancel, true);
      document.removeEventListener("contextmenu", handleContextMenu, true);
      document.removeEventListener("click", handleClickCapture, true);
      window.removeEventListener("resize", closeOpenMenu);
      window.visualViewport?.removeEventListener("resize", closeOpenMenu);
    };
  }, []);

  return (
    <>
      <style data-lifeos-native-context>{CONTEXT_STYLES}</style>
      {menu && (
        <div
          className="lifeos-context-layer"
          role="presentation"
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) dismissMenu();
          }}
        >
          <div
            className="lifeos-context-menu"
            role="menu"
            aria-label={`Actions for ${menu.title}`}
            style={{ left: menu.left, top: menu.top, width: menu.width }}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <div className="lifeos-context-title">{menu.title}</div>
            {menu.actions.map((action) => (
              <button
                className="lifeos-context-action"
                data-destructive={action.destructive ? "true" : "false"}
                key={`${action.label}:${action.button.getAttribute("aria-label") ?? action.button.textContent}`}
                type="button"
                role="menuitem"
                onClick={() => {
                  if (action.button.isConnected) action.button.click();
                  dismissMenu();
                }}
              >
                <span>{action.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
