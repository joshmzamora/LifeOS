"use client";

import { useEffect } from "react";
import {
  adjacentCalendarDayTarget,
  calendarSwipeDirection,
  layoutCalendarOverlaps,
  type CalendarDayDirection,
} from "@/lib/planning/week-native-navigation";

type SwipeState = {
  pointerId: number;
  startX: number;
  startY: number;
};

const DAY_ANIMATION_MS = 190;

function weekRoot(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-week-calendar="true"]');
}

function calendarSection(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('section[aria-label="Week calendar"]');
}

function dayTabs(root: HTMLElement): HTMLButtonElement[] {
  const section = calendarSection(root);
  if (!section) return [];
  return Array.from(section.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')).slice(0, 7);
}

function selectedDayIndex(root: HTMLElement): number {
  return dayTabs(root).findIndex((button) => button.getAttribute("aria-pressed") === "true");
}

function dayColumnsForLayout(root: HTMLElement): HTMLElement[] {
  return Array.from(calendarSection(root)?.querySelectorAll<HTMLElement>(
    'div[aria-label$="touch and hold, empty time to add an event."]',
  ) ?? []);
}

function timelineScroller(root: HTMLElement): HTMLElement | null {
  const dayColumn = dayColumnsForLayout(root)[0];
  return dayColumn?.parentElement?.parentElement?.parentElement ?? null;
}

function currentTimeLine(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('[aria-label^="Current time "]');
}

function afterCalendarCommit(callback: () => void, frames = 3): void {
  const run = (remaining: number) => {
    if (remaining <= 0) {
      callback();
      return;
    }
    window.requestAnimationFrame(() => run(remaining - 1));
  };
  run(frames);
}

function setDayDirection(root: HTMLElement, direction: CalendarDayDirection): void {
  root.dataset.nativeDayDirection = direction > 0 ? "forward" : "backward";
  window.setTimeout(() => {
    if (root.dataset.nativeDayDirection) delete root.dataset.nativeDayDirection;
  }, DAY_ANIMATION_MS + 40);
}

function centerCurrentTime(root: HTMLElement, behavior: ScrollBehavior = "smooth"): void {
  const scroller = timelineScroller(root);
  const line = currentTimeLine(root);
  if (!scroller || !line) return;
  const target = Math.max(0, line.offsetTop - scroller.clientHeight * 0.38);
  scroller.scrollTo({ top: target, behavior });
}

function todayButton(root: HTMLElement): HTMLButtonElement | null {
  return Array.from(root.querySelectorAll<HTMLButtonElement>("button"))
    .find((button) => button.textContent?.trim() === "Today") ?? null;
}

function selectedAddButton(root: HTMLElement): HTMLButtonElement | null {
  return root.querySelector<HTMLButtonElement>('button[aria-label^="Add on "]');
}

function goToToday(root: HTMLElement): void {
  const button = todayButton(root);
  if (!button) return;
  button.click();
  afterCalendarCommit(() => {
    const nextRoot = weekRoot();
    if (nextRoot) centerCurrentTime(nextRoot);
  }, 4);
}

function navigateOneDay(root: HTMLElement, direction: CalendarDayDirection): void {
  const current = selectedDayIndex(root);
  if (current < 0) return;
  const target = adjacentCalendarDayTarget(current, direction);
  setDayDirection(root, direction);

  if (target.weekOffset === 0) {
    dayTabs(root)[target.dayIndex]?.click();
    return;
  }

  const weekButton = root.querySelector<HTMLButtonElement>(
    target.weekOffset > 0 ? 'button[aria-label="Next week"]' : 'button[aria-label="Previous week"]',
  );
  if (!weekButton) return;
  weekButton.click();
  afterCalendarCommit(() => {
    const nextRoot = weekRoot();
    if (!nextRoot) return;
    setDayDirection(nextRoot, direction);
    dayTabs(nextRoot)[target.dayIndex]?.click();
  }, 4);
}

function nowButton(root: HTMLElement): HTMLButtonElement | null {
  return calendarSection(root)?.querySelector<HTMLButtonElement>(".week-native-now-jump") ?? null;
}

function updateNowButton(root: HTMLElement): void {
  const section = calendarSection(root);
  const scroller = timelineScroller(root);
  const line = currentTimeLine(root);
  if (!section || !scroller || !line) {
    nowButton(root)?.remove();
    return;
  }

  let button = nowButton(root);
  if (!button) {
    button = document.createElement("button");
    button.type = "button";
    button.className = "week-native-now-jump";
    button.textContent = "Now";
    button.setAttribute("aria-label", "Jump to the current time");
    button.addEventListener("click", () => {
      const currentRoot = weekRoot();
      if (currentRoot) goToToday(currentRoot);
    });
    section.append(button);
  }

  const scrollerRect = scroller.getBoundingClientRect();
  const lineRect = line.getBoundingClientRect();
  const hiddenDay = lineRect.width === 0 || lineRect.height === 0;
  const outside = hiddenDay
    || lineRect.top < scrollerRect.top + 22
    || lineRect.top > scrollerRect.bottom - 22;
  button.dataset.visible = outside ? "true" : "false";
}

function percent(value: number): string {
  return `${Number(value.toFixed(3))}%`;
}

function layoutOverlappingEntries(root: HTMLElement): void {
  for (const column of dayColumnsForLayout(root)) {
    const buttons = Array.from(column.children).filter(
      (element): element is HTMLButtonElement =>
        element instanceof HTMLButtonElement && !element.classList.contains("lifeos-calendar-routine"),
    );
    const items = buttons.flatMap((button) => {
      const top = Number.parseFloat(button.style.top);
      const height = Number.parseFloat(button.style.height);
      if (!Number.isFinite(top) || !Number.isFinite(height) || height <= 0) return [];
      return [{ value: button, start: top, end: top + height }];
    });
    const layout = layoutCalendarOverlaps(items);
    for (const item of layout) {
      const outer = 4;
      const usable = 92;
      const gap = item.laneCount > 1 ? 1.5 : 0;
      const laneWidth = (usable - gap * (item.laneCount - 1)) / item.laneCount;
      const left = outer + item.lane * (laneWidth + gap);
      const nextLeft = percent(left);
      const nextWidth = percent(laneWidth);
      const nextZ = String(2 + item.lane);
      if (item.value.style.left !== nextLeft) item.value.style.left = nextLeft;
      if (item.value.style.width !== nextWidth) item.value.style.width = nextWidth;
      if (item.value.style.zIndex !== nextZ) item.value.style.zIndex = nextZ;
      if (item.laneCount > 1) item.value.dataset.nativeOverlap = "true";
      else delete item.value.dataset.nativeOverlap;
    }
  }
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest("input, textarea, select, [contenteditable='true']"));
}

function calendarMutationNeedsRefresh(mutations: MutationRecord[]): boolean {
  return mutations.some((mutation) => {
    if (mutation.type === "childList") return true;
    if (mutation.attributeName === "aria-pressed") return true;
    if (mutation.attributeName !== "style") return false;
    const target = mutation.target;
    return target instanceof HTMLButtonElement
      && !target.classList.contains("lifeos-calendar-routine")
      && Boolean(target.parentElement?.matches('div[aria-label$="touch and hold, empty time to add an event."]'));
  });
}

export function WeekNativeCalendarBridge() {
  useEffect(() => {
    let attachedRoot: HTMLElement | null = null;
    let attachedScroller: HTMLElement | null = null;
    let swipe: SwipeState | null = null;
    let previousSelected = -1;
    let selectionTimer: number | undefined;

    const onPointerDown = (event: PointerEvent) => {
      if (!event.isPrimary) return;
      if (event.pointerType !== "touch" && event.pointerType !== "pen") return;
      if (!(event.target instanceof Element)) return;
      if (event.target.closest("button, .week-native-drag-ghost, .week-native-event-preview")) return;
      swipe = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY };
    };

    const onPointerUp = (event: PointerEvent) => {
      const start = swipe;
      if (!start || start.pointerId !== event.pointerId) return;
      swipe = null;
      if (!attachedRoot) return;
      if (!window.matchMedia("(max-width: 720px)").matches) return;
      const direction = calendarSwipeDirection(event.clientX - start.startX, event.clientY - start.startY);
      if (!direction) return;
      navigateOneDay(attachedRoot, direction);
      if (navigator.vibrate && document.documentElement.dataset.lifeosStandalone === "true") navigator.vibrate(5);
    };

    const onPointerCancel = (event: PointerEvent) => {
      if (swipe?.pointerId === event.pointerId) swipe = null;
    };

    const onScroll = () => {
      if (attachedRoot) updateNowButton(attachedRoot);
    };

    const attach = () => {
      const root = weekRoot();
      const scroller = root ? timelineScroller(root) : null;
      if (root === attachedRoot && scroller === attachedScroller) {
        if (root) {
          layoutOverlappingEntries(root);
          updateNowButton(root);
        }
        return;
      }

      if (attachedScroller) {
        attachedScroller.removeEventListener("pointerdown", onPointerDown);
        attachedScroller.removeEventListener("pointerup", onPointerUp);
        attachedScroller.removeEventListener("pointercancel", onPointerCancel);
        attachedScroller.removeEventListener("scroll", onScroll);
      }

      swipe = null;
      attachedRoot = root;
      attachedScroller = scroller;
      previousSelected = root ? selectedDayIndex(root) : -1;
      if (!root || !scroller) return;
      scroller.dataset.nativeDayPager = "true";
      scroller.addEventListener("pointerdown", onPointerDown);
      scroller.addEventListener("pointerup", onPointerUp);
      scroller.addEventListener("pointercancel", onPointerCancel);
      scroller.addEventListener("scroll", onScroll, { passive: true });
      layoutOverlappingEntries(root);
      updateNowButton(root);
    };

    const observer = new MutationObserver((mutations) => {
      if (!calendarMutationNeedsRefresh(mutations)) return;
      attach();
      if (!attachedRoot) return;
      const nextSelected = selectedDayIndex(attachedRoot);
      if (nextSelected >= 0 && previousSelected >= 0 && nextSelected !== previousSelected) {
        const direction: CalendarDayDirection = nextSelected > previousSelected ? 1 : -1;
        setDayDirection(attachedRoot, direction);
        if (selectionTimer !== undefined) window.clearTimeout(selectionTimer);
        const rootAtSelection = attachedRoot;
        selectionTimer = window.setTimeout(() => {
          const currentRoot = rootAtSelection.isConnected ? rootAtSelection : weekRoot();
          if (currentRoot) updateNowButton(currentRoot);
        }, DAY_ANIMATION_MS + 50);
      }
      previousSelected = nextSelected;
    });

    const onKeyDown = (event: KeyboardEvent) => {
      const root = weekRoot();
      if (!root || isTypingTarget(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        navigateOneDay(root, event.key === "ArrowRight" ? 1 : -1);
        return;
      }
      if (event.key.toLowerCase() === "t") {
        event.preventDefault();
        goToToday(root);
        return;
      }
      if (event.key.toLowerCase() === "n") {
        event.preventDefault();
        selectedAddButton(root)?.click();
      }
    };

    const onClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const root = event.target.closest<HTMLElement>('[data-week-calendar="true"]');
      if (!root) return;
      const button = event.target.closest<HTMLButtonElement>("button");
      if (button?.textContent?.trim() !== "Today") return;
      afterCalendarCommit(() => {
        const nextRoot = weekRoot();
        if (nextRoot) centerCurrentTime(nextRoot);
      }, 4);
    };

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-pressed", "style"],
    });
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("click", onClick, true);
    attach();

    return () => {
      observer.disconnect();
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("click", onClick, true);
      if (attachedScroller) {
        attachedScroller.removeEventListener("pointerdown", onPointerDown);
        attachedScroller.removeEventListener("pointerup", onPointerUp);
        attachedScroller.removeEventListener("pointercancel", onPointerCancel);
        attachedScroller.removeEventListener("scroll", onScroll);
      }
      if (selectionTimer !== undefined) window.clearTimeout(selectionTimer);
      if (attachedRoot) nowButton(attachedRoot)?.remove();
    };
  }, []);

  return null;
}
