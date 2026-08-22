"use client";

import { useEffect } from "react";

const MOBILE_QUERY = "(max-width: 720px)";
const FOCUS_SCROLL_TOP = 72;
const SCROLL_IDLE_MS = 520;

function isMobileCalendar(): boolean {
  return window.matchMedia(MOBILE_QUERY).matches;
}

function calendarRoot(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-week-calendar="true"]');
}

function timelineScroller(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('section[aria-label="Week calendar"] [class*="timelineScroll"]');
}

function selectedDayTab(root: HTMLElement): HTMLButtonElement | null {
  return root.querySelector<HTMLButtonElement>('section[aria-label="Week calendar"] button[aria-pressed="true"]');
}

function isWeekDaySelectionMutation(mutation: MutationRecord, root: HTMLElement | null): boolean {
  if (!root || mutation.type !== "attributes" || mutation.attributeName !== "aria-pressed") return false;
  const target = mutation.target;
  if (!(target instanceof HTMLButtonElement) || !root.contains(target)) return false;
  const section = target.closest('section[aria-label="Week calendar"]');
  if (!section || !root.contains(section)) return false;
  const dayTabs = Array.from(section.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')).slice(0, 7);
  return dayTabs.includes(target);
}

function centerSelectedDay(root: HTMLElement, behavior: ScrollBehavior = "smooth"): void {
  if (!isMobileCalendar()) return;
  selectedDayTab(root)?.scrollIntoView({ behavior, block: "nearest", inline: "center" });
}

function clearCalendarState(root: HTMLElement | null): void {
  if (root) {
    delete root.dataset.mobileCalendarFocus;
    delete root.dataset.mobileCalendarScrolling;
  }
  delete document.documentElement.dataset.lifeosCalendarScrolling;
}

export function MobileCalendarFocus() {
  useEffect(() => {
    let root: HTMLElement | null = null;
    let scroller: HTMLElement | null = null;
    let listeningScroller: HTMLElement | null = null;
    let scrollTimer: number | undefined;
    let centerFrame = 0;

    const stopScrollingState = () => {
      if (!root) return;
      delete root.dataset.mobileCalendarScrolling;
      delete document.documentElement.dataset.lifeosCalendarScrolling;
    };

    const syncFocusState = () => {
      if (!root || !scroller || !isMobileCalendar()) return;
      root.dataset.mobileCalendarFocus = scroller.scrollTop > FOCUS_SCROLL_TOP ? "true" : "false";
    };

    const onScroll = () => {
      if (!root || !scroller || !isMobileCalendar()) return;
      syncFocusState();
      root.dataset.mobileCalendarScrolling = "true";
      document.documentElement.dataset.lifeosCalendarScrolling = "true";
      if (scrollTimer !== undefined) window.clearTimeout(scrollTimer);
      scrollTimer = window.setTimeout(stopScrollingState, SCROLL_IDLE_MS);
    };

    const detachScrollListener = () => {
      if (!listeningScroller) return;
      listeningScroller.removeEventListener("scroll", onScroll);
      listeningScroller = null;
    };

    const scheduleCenter = (behavior: ScrollBehavior = "smooth") => {
      if (centerFrame) window.cancelAnimationFrame(centerFrame);
      centerFrame = window.requestAnimationFrame(() => {
        centerFrame = 0;
        if (root) centerSelectedDay(root, behavior);
      });
    };

    const attach = () => {
      const nextRoot = calendarRoot();
      const nextScroller = nextRoot ? timelineScroller(nextRoot) : null;
      const nodesChanged = nextRoot !== root || nextScroller !== scroller;

      if (nodesChanged) {
        detachScrollListener();
        clearCalendarState(root);
        root = nextRoot;
        scroller = nextScroller;
      }

      if (!root || !scroller || !isMobileCalendar()) {
        detachScrollListener();
        clearCalendarState(root);
        return;
      }

      if (listeningScroller !== scroller) {
        detachScrollListener();
        scroller.addEventListener("scroll", onScroll, { passive: true });
        listeningScroller = scroller;
      }

      syncFocusState();
      if (nodesChanged) scheduleCenter("auto");
    };

    const observer = new MutationObserver((mutations) => {
      const selectedChanged = mutations.some((mutation) => isWeekDaySelectionMutation(mutation, root));
      attach();
      if (selectedChanged && root) scheduleCenter();
    });

    const onResize = () => {
      attach();
      if (!isMobileCalendar()) return;
      syncFocusState();
      if (root) scheduleCenter("auto");
    };

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-pressed"],
    });
    window.addEventListener("resize", onResize);
    attach();

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", onResize);
      detachScrollListener();
      if (scrollTimer !== undefined) window.clearTimeout(scrollTimer);
      if (centerFrame) window.cancelAnimationFrame(centerFrame);
      clearCalendarState(root);
    };
  }, []);

  return null;
}
