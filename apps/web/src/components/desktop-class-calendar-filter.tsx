"use client";

import { useEffect } from "react";
import { layoutCalendarOverlaps } from "@/lib/planning/week-native-navigation";

const DESKTOP_QUERY = "(min-width: 721px)";
const DAY_COLUMN_SELECTOR = 'div[aria-label$="touch and hold, empty time to add an event."]';

function weekRoot(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-week-calendar="true"]');
}

function setHidden(element: HTMLElement, hidden: boolean): void {
  if (hidden) {
    if (element.dataset.desktopCalendarHidden !== "true") element.dataset.desktopCalendarHidden = "true";
  } else if (element.dataset.desktopCalendarHidden) {
    delete element.dataset.desktopCalendarHidden;
  }
}

function fixedClassButtons(column: HTMLElement): HTMLButtonElement[] {
  return Array.from(column.children).filter(
    (element): element is HTMLButtonElement =>
      element instanceof HTMLButtonElement
      && element.classList.contains("week-native-event")
      && element.dataset.type === "fixed",
  );
}

function layoutClasses(column: HTMLElement): void {
  const classes = fixedClassButtons(column);
  const items = classes.flatMap((button) => {
    const top = Number.parseFloat(button.style.top);
    const height = Number.parseFloat(button.style.height);
    if (!Number.isFinite(top) || !Number.isFinite(height) || height <= 0) return [];
    return [{ value: button, start: top, end: top + height }];
  });

  for (const item of layoutCalendarOverlaps(items)) {
    const outer = 4;
    const usable = 92;
    const gap = item.laneCount > 1 ? 1.5 : 0;
    const laneWidth = (usable - gap * (item.laneCount - 1)) / item.laneCount;
    const left = outer + item.lane * (laneWidth + gap);
    item.value.style.left = `${Number(left.toFixed(3))}%`;
    item.value.style.width = `${Number(laneWidth.toFixed(3))}%`;
    item.value.style.zIndex = String(2 + item.lane);
    item.value.dataset.desktopClassLayout = "true";
  }
}

function cleanAllDay(root: HTMLElement): void {
  const rail = root.querySelector<HTMLElement>('[class*="allDayRail"]');
  if (!rail) return;
  const buttons = Array.from(rail.querySelectorAll<HTMLButtonElement>("button[data-type]"));
  let visible = 0;
  for (const button of buttons) {
    const keep = button.dataset.type === "fixed";
    setHidden(button, !keep);
    if (keep) visible += 1;
  }
  rail.dataset.desktopCalendarEmpty = visible === 0 ? "true" : "false";
}

function forceCalendarMode(root: HTMLElement): void {
  if (root.querySelector('section[aria-label="Week calendar"]')) return;
  const calendarButton = Array.from(root.querySelectorAll<HTMLButtonElement>('[role="group"][aria-label="Week view mode"] button'))
    .find((button) => button.textContent?.trim().toLowerCase() === "calendar");
  calendarButton?.click();
}

function cleanDesktopCalendar(root: HTMLElement): void {
  root.dataset.desktopClassCalendar = "true";
  forceCalendarMode(root);

  for (const routine of root.querySelectorAll<HTMLElement>(".lifeos-calendar-routine")) setHidden(routine, true);
  root.querySelector<HTMLElement>(".lifeos-calendar-legend")?.setAttribute("data-desktop-calendar-hidden", "true");

  for (const column of root.querySelectorAll<HTMLElement>(DAY_COLUMN_SELECTOR)) {
    for (const child of Array.from(column.children)) {
      if (!(child instanceof HTMLButtonElement)) continue;
      const keep = child.classList.contains("week-native-event") && child.dataset.type === "fixed";
      setHidden(child, !keep);
    }
    layoutClasses(column);
  }

  cleanAllDay(root);
}

function clearDesktopMarkers(root: HTMLElement | null): void {
  if (!root) return;
  delete root.dataset.desktopClassCalendar;
  for (const element of root.querySelectorAll<HTMLElement>("[data-desktop-calendar-hidden]")) {
    delete element.dataset.desktopCalendarHidden;
  }
  root.querySelector<HTMLElement>('[class*="allDayRail"]')?.removeAttribute("data-desktop-calendar-empty");
}

export function DesktopClassCalendarFilter() {
  useEffect(() => {
    const media = window.matchMedia(DESKTOP_QUERY);
    let frame = 0;
    let attachedRoot: HTMLElement | null = null;

    try {
      window.localStorage.setItem("lifeos.week-mode.v1", "calendar");
      window.localStorage.setItem("lifeos.week-whole-day.v1", "false");
    } catch {
      // Desktop cleanup still works without persisted view preferences.
    }

    const sync = () => {
      frame = 0;
      const nextRoot = weekRoot();
      if (attachedRoot && attachedRoot !== nextRoot) clearDesktopMarkers(attachedRoot);
      attachedRoot = nextRoot;
      if (!nextRoot) return;
      if (!media.matches) {
        clearDesktopMarkers(nextRoot);
        return;
      }
      cleanDesktopCalendar(nextRoot);
    };

    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(sync);
    };

    const observer = new MutationObserver(schedule);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-pressed", "data-active-view", "data-type", "data-status"],
    });
    media.addEventListener("change", schedule);
    window.addEventListener("resize", schedule);
    schedule();

    return () => {
      observer.disconnect();
      media.removeEventListener("change", schedule);
      window.removeEventListener("resize", schedule);
      if (frame) window.cancelAnimationFrame(frame);
      clearDesktopMarkers(attachedRoot);
    };
  }, []);

  return null;
}
