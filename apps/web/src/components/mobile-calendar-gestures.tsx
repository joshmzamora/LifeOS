"use client";

import { useEffect } from "react";
import { LIFEOS_CORE_VIEW_CHANGED_EVENT } from "@/components/navigation";

const MOBILE_QUERY = "(max-width: 720px)";
const DAY_SWIPE_DISTANCE = 72;
const TAP_DISTANCE = 9;
const TAP_MAX_MS = 320;

function activeCalendarGestureView(): "week" | "roommates" | null {
  const view = document.documentElement.dataset.lifeosActiveView;
  return view === "week" || view === "roommates" ? view : null;
}

type CalendarPointer = {
  pointerId: number;
  startX: number;
  startY: number;
  startedAt: number;
  column: HTMLElement;
};

function weekRoot(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-week-calendar="true"]');
}

function dayTabs(root: HTMLElement): HTMLButtonElement[] {
  return Array.from(
    root.querySelectorAll<HTMLButtonElement>(
      'section[aria-label="Week calendar"] button[class*="dayTab"]',
    ),
  );
}

function selectedDayIndex(root: HTMLElement): number {
  return dayTabs(root).findIndex(
    (tab) => tab.dataset.selected === "true" || tab.getAttribute("aria-pressed") === "true",
  );
}

function selectedDayIdentity(root: HTMLElement): string {
  const tabs = dayTabs(root);
  const selected = tabs.find(
    (tab) => tab.dataset.selected === "true" || tab.getAttribute("aria-pressed") === "true",
  );
  const title = root.querySelector("header h1")?.textContent ?? "";
  const range = root.querySelector<HTMLElement>('header [class*="range"]')?.textContent ?? "";
  return `${title}|${range}|${selected?.textContent ?? ""}`;
}

function vibrate(pattern: number | number[]): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // Haptics are optional.
  }
}

function calendarScrollBehavior(): ScrollBehavior {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

function scrollSelectedDay(root: HTMLElement, behavior: ScrollBehavior = calendarScrollBehavior()): void {
  const scroller = root.querySelector<HTMLElement>('[class*="timelineScroll"]');
  const column = root.querySelector<HTMLElement>('[class*="dayColumn"][data-selected="true"]');
  if (!scroller || !column) return;

  const nowLine = column.querySelector<HTMLElement>('[class*="nowLine"]');
  const firstEvent = column.querySelector<HTMLElement>('button[class*="timedEvent"]');
  const target = nowLine ?? firstEvent;
  if (!target) {
    scroller.scrollTo({ top: 0, behavior });
    return;
  }

  const top = Math.max(0, target.offsetTop - Math.min(130, scroller.clientHeight * 0.24));
  scroller.scrollTo({ top, behavior });
}

function moveSelectedDay(root: HTMLElement, direction: -1 | 1): void {
  const tabs = dayTabs(root);
  const current = selectedDayIndex(root);
  if (tabs.length !== 7 || current < 0) return;

  const next = current + direction;
  if (next >= 0 && next < tabs.length) {
    tabs[next]?.click();
    vibrate(6);
    return;
  }

  const label = direction > 0 ? "Next week" : "Previous week";
  const navigation = root.querySelector<HTMLButtonElement>(`header button[aria-label="${label}"]`);
  const previousFirstDay = tabs[0]?.dataset.calendarDate;
  if (!navigation || !previousFirstDay) return;

  // Wait for the new week's day strip instead of guessing when React will
  // finish rendering. A fixed delay can select the old week's edge day.
  const targetIndex = direction > 0 ? 0 : 6;
  const observer = new MutationObserver(() => {
    if (!root.isConnected) {
      finish();
      return;
    }
    const updatedTabs = dayTabs(root);
    if (updatedTabs.length !== 7 || updatedTabs[0]?.dataset.calendarDate === previousFirstDay) return;
    finish();
    updatedTabs[targetIndex]?.click();
  });
  const timeoutId = window.setTimeout(() => observer.disconnect(), 2000);
  function finish() {
    observer.disconnect();
    window.clearTimeout(timeoutId);
  }
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-calendar-date"] });
  navigation.click();
  vibrate(7);
}

function autoScrollMobileCompare(panel: HTMLElement): void {
  if (panel.dataset.mobileCompareAutoScrolled === "true") return;
  panel.dataset.mobileCompareAutoScrolled = "true";

  window.setTimeout(() => {
    if (!panel.isConnected) return;
    const current = panel.querySelector<HTMLElement>('[class*="hourBlock"][data-current="true"]');
    const firstEvent = panel
      .querySelector<HTMLElement>('[class*="event"]')
      ?.closest<HTMLElement>('[class*="hourBlock"]');
    (current ?? firstEvent)?.scrollIntoView({ block: "start", behavior: calendarScrollBehavior() });
  }, 90);
}

function closeDesktopCompareMirror(): void {
  document
    .querySelector<HTMLButtonElement>('button[class*="calendar-profile-compare_backdrop"]')
    ?.click();
}

export function MobileCalendarGestures() {
  useEffect(() => {
    const media = window.matchMedia(MOBILE_QUERY);
    let pointer: CalendarPointer | null = null;
    let lastDay = "";
    let hadMobileCompare = false;
    let dayScrollTimer: number | undefined;
    let syncFrame = 0;
    let active = false;

    const handlePointerDown = (event: PointerEvent) => {
      if (!event.isPrimary) return;
      if (event.pointerType !== "touch" && event.pointerType !== "pen") return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target || target.closest("button")) return;

      const scroller = target.closest<HTMLElement>('[class*="timelineScroll"]');
      const root = scroller?.closest<HTMLElement>('[data-week-calendar="true"]');
      const column = target.closest<HTMLElement>('[class*="dayColumn"][data-selected="true"]');
      if (!root || !scroller || !column) return;

      pointer = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        startedAt: performance.now(),
        column,
      };
    };

    const handlePointerUp = (event: PointerEvent) => {
      const gesture = pointer;
      if (!gesture || gesture.pointerId !== event.pointerId) return;
      pointer = null;

      const dx = event.clientX - gesture.startX;
      const dy = event.clientY - gesture.startY;
      const distance = Math.hypot(dx, dy);
      const elapsed = performance.now() - gesture.startedAt;
      const root = gesture.column.closest<HTMLElement>('[data-week-calendar="true"]');
      if (!root) return;

      if (Math.abs(dx) >= DAY_SWIPE_DISTANCE && Math.abs(dx) > Math.abs(dy) * 1.35) {
        event.preventDefault();
        moveSelectedDay(root, dx < 0 ? 1 : -1);
        return;
      }

      const target = event.target instanceof Element ? event.target : null;
      if (
        distance <= TAP_DISTANCE &&
        elapsed <= TAP_MAX_MS &&
        target === gesture.column
      ) {
        const { clientX, clientY } = event;
        window.setTimeout(() => {
          if (!gesture.column.isConnected) return;
          gesture.column.dispatchEvent(
            new MouseEvent("dblclick", {
              bubbles: true,
              cancelable: true,
              clientX,
              clientY,
            }),
          );
        }, 0);
      }
    };

    const handlePointerCancel = (event: PointerEvent) => {
      if (pointer?.pointerId === event.pointerId) pointer = null;
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const mobilePanel = document.querySelector<HTMLElement>(
        'section[class*="mobile-calendar-profile-compare_panel"]',
      );
      if (!mobilePanel) return;

      const pickerClose = mobilePanel.querySelector<HTMLButtonElement>(
        'button[aria-label="Close people picker"]',
      );
      if (pickerClose) {
        pickerClose.click();
        event.preventDefault();
        return;
      }

      mobilePanel
        .querySelector<HTMLButtonElement>('button[aria-label="Close comparison"]')
        ?.click();
      event.preventDefault();
    };

    const sync = () => {
      const root = activeCalendarGestureView() === "week" ? weekRoot() : null;
      if (root) {
        const identity = selectedDayIdentity(root);
        if (identity && identity !== lastDay) {
          lastDay = identity;
          if (dayScrollTimer !== undefined) window.clearTimeout(dayScrollTimer);
          dayScrollTimer = window.setTimeout(() => scrollSelectedDay(root), 70);
        }
      }

      const mobileCompare = document.querySelector<HTMLElement>(
        'section[class*="mobile-calendar-profile-compare_panel"]',
      );
      if (mobileCompare) autoScrollMobileCompare(mobileCompare);
      if (hadMobileCompare && !mobileCompare) closeDesktopCompareMirror();
      hadMobileCompare = Boolean(mobileCompare);
    };

    // Several calendar DOM mutations often happen in one React commit. Scan
    // once on the next frame instead of re-querying the DOM for each mutation.
    const scheduleSync = () => {
      if (!active || syncFrame) return;
      syncFrame = window.requestAnimationFrame(() => {
        syncFrame = 0;
        if (active) sync();
      });
    };
    const observer = new MutationObserver(scheduleSync);

    const activate = () => {
      if (active || !media.matches || !activeCalendarGestureView()) return;
      active = true;
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["data-selected", "aria-pressed", "data-current", "data-active-view"],
      });
      document.addEventListener("pointerdown", handlePointerDown, true);
      document.addEventListener("pointerup", handlePointerUp, true);
      document.addEventListener("pointercancel", handlePointerCancel, true);
      window.addEventListener("keydown", handleKeyDown);
      window.addEventListener("resize", scheduleSync);
      sync();
    };

    const deactivate = () => {
      if (!active) return;
      active = false;
      observer.disconnect();
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("pointerup", handlePointerUp, true);
      document.removeEventListener("pointercancel", handlePointerCancel, true);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", scheduleSync);
      if (syncFrame) {
        window.cancelAnimationFrame(syncFrame);
        syncFrame = 0;
      }
      pointer = null;
      lastDay = "";
      hadMobileCompare = false;
      if (dayScrollTimer !== undefined) {
        window.clearTimeout(dayScrollTimer);
        dayScrollTimer = undefined;
      }
    };

    const handleContextChange = () => {
      if (media.matches && activeCalendarGestureView()) activate();
      else deactivate();
    };

    media.addEventListener?.("change", handleContextChange);
    window.addEventListener(LIFEOS_CORE_VIEW_CHANGED_EVENT, handleContextChange);
    handleContextChange();

    return () => {
      media.removeEventListener?.("change", handleContextChange);
      window.removeEventListener(LIFEOS_CORE_VIEW_CHANGED_EVENT, handleContextChange);
      deactivate();
    };
  }, []);

  return null;
}
