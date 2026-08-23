"use client";

import { useEffect } from "react";
import { WEEK_HOUR_HEIGHT } from "@/lib/planning/week-calendar-layout";
import styles from "./outlook-calendar-experience.module.css";

type CalendarView = "day" | "three" | "workweek" | "week";
type SlotGesture = {
  pointerId: number;
  pointerType: string;
  column: HTMLElement;
  startX: number;
  startY: number;
  lastY: number;
  moved: boolean;
  draft: HTMLElement | null;
};

const DESKTOP_VIEW_KEY = "lifeos.calendar.outlook-view.desktop.v1";
const MOBILE_VIEW_KEY = "lifeos.calendar.outlook-view.mobile.v1";
const SELECTED_DURATION_KEY = "lifeos.selected-date-duration-minutes.v1";
const MOBILE_QUERY = "(max-width: 720px)";

function weekRoot(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-week-calendar="true"]');
}

function calendarSection(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('section[aria-label="Week calendar"]');
}

function dayTabs(root: HTMLElement): HTMLButtonElement[] {
  return Array.from(calendarSection(root)?.querySelectorAll<HTMLButtonElement>('button[aria-pressed]') ?? []).slice(0, 7);
}

function dayColumns(root: HTMLElement): HTMLElement[] {
  return Array.from(calendarSection(root)?.querySelectorAll<HTMLElement>(
    'div[aria-label$="touch and hold, empty time to add an event."]',
  ) ?? []);
}

function allDayColumns(root: HTMLElement): HTMLElement[] {
  const rail = calendarSection(root)?.querySelector<HTMLElement>('[class*="allDayRail"]');
  const columns = rail?.querySelector<HTMLElement>('[class*="allDayColumns"]');
  return columns ? Array.from(columns.children).filter((item): item is HTMLElement => item instanceof HTMLElement) : [];
}

function selectedDayIndex(root: HTMLElement): number {
  const index = dayTabs(root).findIndex((button) => button.getAttribute("aria-pressed") === "true");
  return index >= 0 ? index : 0;
}

function isMobile(): boolean {
  return window.matchMedia(MOBILE_QUERY).matches;
}

function storageKey(): string {
  return isMobile() ? MOBILE_VIEW_KEY : DESKTOP_VIEW_KEY;
}

function loadView(): CalendarView {
  try {
    const value = window.localStorage.getItem(storageKey());
    if (value === "day" || value === "three" || value === "workweek" || value === "week") return value;
  } catch {
    // View persistence is optional.
  }
  return isMobile() ? "three" : "week";
}

function saveView(view: CalendarView): void {
  try {
    window.localStorage.setItem(storageKey(), view);
  } catch {
    // View persistence is optional.
  }
}

function visibleIndexes(root: HTMLElement, view: CalendarView): number[] {
  const columns = dayColumns(root);
  const selected = selectedDayIndex(root);
  if (view === "day") return [selected];
  if (view === "three") {
    const start = Math.min(Math.max(0, selected), Math.max(0, columns.length - 3));
    return [start, start + 1, start + 2].filter((index) => index < columns.length);
  }
  if (view === "workweek") {
    return columns.flatMap((column, index) => {
      const weekday = column.getAttribute("aria-label")?.split(",", 1)[0]?.trim();
      return weekday === "Saturday" || weekday === "Sunday" ? [] : [index];
    });
  }
  return columns.map((_, index) => index);
}

function setHidden(element: HTMLElement | undefined, hidden: boolean): void {
  if (!element) return;
  if (hidden && element.dataset.outlookHidden !== "true") element.dataset.outlookHidden = "true";
  if (!hidden && element.dataset.outlookHidden) delete element.dataset.outlookHidden;
}

function setGrid(element: HTMLElement | null, value: string): void {
  if (element && element.style.gridTemplateColumns !== value) element.style.gridTemplateColumns = value;
}

function syncToolbar(root: HTMLElement, view: CalendarView): void {
  for (const button of root.querySelectorAll<HTMLButtonElement>(".lifeos-outlook-calendar-toolbar [data-outlook-view]")) {
    const next = String(button.dataset.outlookView === view);
    if (button.dataset.active !== next) button.dataset.active = next;
    if (button.getAttribute("aria-pressed") !== next) button.setAttribute("aria-pressed", next);
  }
}

function applyView(root: HTMLElement, view: CalendarView): void {
  root.dataset.outlookCalendar = "true";
  root.dataset.outlookView = view;
  const tabs = dayTabs(root);
  const columns = dayColumns(root);
  const allDay = allDayColumns(root);
  if (columns.length === 0) {
    syncToolbar(root, view);
    return;
  }

  const visible = new Set(visibleIndexes(root, view));
  tabs.forEach((item, index) => setHidden(item, !visible.has(index)));
  columns.forEach((item, index) => setHidden(item, !visible.has(index)));
  allDay.forEach((item, index) => setHidden(item, !visible.has(index)));

  const count = Math.max(1, visible.size);
  setGrid(calendarSection(root)?.querySelector<HTMLElement>('[class*="dayStrip"]') ?? null, `var(--week-time-width) repeat(${count}, minmax(0, 1fr))`);
  setGrid(columns[0]?.parentElement ?? null, `repeat(${count}, minmax(0, 1fr))`);
  setGrid(allDay[0]?.parentElement ?? null, `repeat(${count}, minmax(0, 1fr))`);
  syncToolbar(root, view);
}

function calendarToolbar(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>(".lifeos-outlook-calendar-toolbar");
}

function createToolbar(root: HTMLElement, setView: (view: CalendarView) => void): void {
  if (calendarToolbar(root)) return;
  const element = document.createElement("div");
  element.className = "lifeos-outlook-calendar-toolbar";
  element.setAttribute("role", "toolbar");
  element.setAttribute("aria-label", "Calendar view controls");
  element.innerHTML = `
    <button type="button" class="lifeos-outlook-new-event" data-outlook-action="new-event">+ New event</button>
    <div class="lifeos-outlook-view-switch" role="group" aria-label="Calendar view">
      <button type="button" data-outlook-view="day" aria-pressed="false">Day</button>
      <button type="button" data-outlook-view="three" aria-pressed="false">3 days</button>
      <button type="button" data-outlook-view="workweek" aria-pressed="false">Work week</button>
      <button type="button" data-outlook-view="week" aria-pressed="false">Week</button>
    </div>
  `;
  element.addEventListener("click", (event) => {
    const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button") : null;
    if (!button) return;
    if (button.dataset.outlookAction === "new-event") {
      root.querySelector<HTMLButtonElement>('button[aria-label^="Add on "]')?.click();
      return;
    }
    const view = button.dataset.outlookView as CalendarView | undefined;
    if (view) setView(view);
  });
  const header = root.querySelector("header");
  if (header) header.insertAdjacentElement("afterend", element);
  else root.prepend(element);
}

function afterFrames(callback: () => void, frames = 3): void {
  const step = (remaining: number) => {
    if (remaining <= 0) return callback();
    window.requestAnimationFrame(() => step(remaining - 1));
  };
  step(frames);
}

function moveSelectedDays(root: HTMLElement, amount: number, view: CalendarView): void {
  const tabs = dayTabs(root);
  const raw = selectedDayIndex(root) + amount;
  if (raw >= 0 && raw < tabs.length) {
    tabs[raw]?.click();
    afterFrames(() => {
      const next = weekRoot();
      if (next) applyView(next, view);
    }, 2);
    return;
  }

  const targetIndex = raw < 0 ? ((raw % 7) + 7) % 7 : raw % 7;
  const selector = raw < 0 ? 'button[aria-label="Previous week"]' : 'button[aria-label="Next week"]';
  const button = root.querySelector<HTMLButtonElement>(selector);
  if (!button) return;
  button.dataset.outlookBypass = "true";
  button.click();
  afterFrames(() => {
    const next = weekRoot();
    if (!next) return;
    dayTabs(next)[targetIndex]?.click();
    afterFrames(() => {
      const settled = weekRoot();
      if (settled) applyView(settled, view);
    }, 2);
  });
}

function setDurationPreset(minutes?: number): void {
  try {
    if (minutes && minutes !== 60) window.sessionStorage.setItem(SELECTED_DURATION_KEY, String(minutes));
    else window.sessionStorage.removeItem(SELECTED_DURATION_KEY);
  } catch {
    // The event editor will use its normal one-hour default.
  }
}

function openAtPointer(column: HTMLElement, clientX: number, clientY: number, duration = 60): void {
  if (document.querySelector(".sheet-backdrop .add-sheet")) return;
  setDurationPreset(duration);
  column.dispatchEvent(new MouseEvent("dblclick", {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
    button: 0,
  }));
}

function drawDraft(gesture: SlotGesture, clientY: number): void {
  if (!gesture.draft) {
    gesture.draft = document.createElement("div");
    gesture.draft.className = "lifeos-outlook-slot-draft";
    gesture.draft.innerHTML = "<strong>New event</strong><span>Release to create</span>";
    gesture.column.append(gesture.draft);
  }
  const rect = gesture.column.getBoundingClientRect();
  const start = Math.max(0, Math.min(rect.height, gesture.startY - rect.top));
  const end = Math.max(0, Math.min(rect.height, clientY - rect.top));
  gesture.draft.style.top = `${Math.min(start, end)}px`;
  gesture.draft.style.height = `${Math.max(Math.abs(end - start), WEEK_HOUR_HEIGHT / 2)}px`;
}

function clearDraft(gesture: SlotGesture | null): void {
  gesture?.draft?.remove();
  if (gesture) gesture.draft = null;
}

function calendarEventButton(target: EventTarget | null): HTMLButtonElement | null {
  return target instanceof Element ? target.closest<HTMLButtonElement>("button.week-native-event") : null;
}

function typingTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && Boolean(target.closest("input, textarea, select, [contenteditable='true']"));
}

export function OutlookCalendarExperience() {
  useEffect(() => {
    let attachedRoot: HTMLElement | null = null;
    let currentView = loadView();
    let gesture: SlotGesture | null = null;

    const setView = (view: CalendarView) => {
      currentView = view;
      saveView(view);
      const root = weekRoot();
      if (root) applyView(root, view);
    };

    const attach = () => {
      const root = weekRoot();
      if (!root) return;
      attachedRoot = root;
      createToolbar(root, setView);
      applyView(root, currentView);
    };

    const observer = new MutationObserver(() => {
      const root = weekRoot();
      if (root !== attachedRoot) attach();
      else if (root) applyView(root, currentView);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    attach();

    const media = window.matchMedia(MOBILE_QUERY);
    const onMediaChange = () => {
      currentView = loadView();
      const root = weekRoot();
      if (root) applyView(root, currentView);
    };
    media.addEventListener("change", onMediaChange);

    const onClick = (event: MouseEvent) => {
      const root = weekRoot();
      if (!root) return;
      const target = event.target instanceof Element ? event.target : null;
      const navButton = target?.closest<HTMLButtonElement>('button[aria-label="Previous week"], button[aria-label="Next week"]');
      if (!navButton || navButton.dataset.outlookBypass === "true") {
        if (navButton) delete navButton.dataset.outlookBypass;
        return;
      }
      if (currentView === "week") return;
      event.preventDefault();
      event.stopPropagation();
      const amount = navButton.getAttribute("aria-label") === "Previous week" ? -visibleIndexes(root, currentView).length : visibleIndexes(root, currentView).length;
      moveSelectedDays(root, amount, currentView);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (typingTarget(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
      const root = weekRoot();
      if (!root) return;
      if (event.key.toLowerCase() === "n") {
        event.preventDefault();
        root.querySelector<HTMLButtonElement>('button[aria-label^="Add on "]')?.click();
        return;
      }
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        moveSelectedDays(root, event.key === "ArrowLeft" ? -1 : 1, currentView);
      }
    };

    const onPointerDown = (event: PointerEvent) => {
      const root = weekRoot();
      if (!root || event.button !== 0 || calendarEventButton(event.target)) return;
      const column = event.target instanceof Element ? event.target.closest<HTMLElement>('div[aria-label$="touch and hold, empty time to add an event."]') : null;
      if (!column) return;
      gesture = {
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        column,
        startX: event.clientX,
        startY: event.clientY,
        lastY: event.clientY,
        moved: false,
        draft: null,
      };
      column.setPointerCapture?.(event.pointerId);
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!gesture || gesture.pointerId !== event.pointerId) return;
      gesture.lastY = event.clientY;
      const distance = Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY);
      if (distance < 8) return;
      gesture.moved = true;
      drawDraft(gesture, event.clientY);
    };

    const finishGesture = (event: PointerEvent, cancelled = false) => {
      if (!gesture || gesture.pointerId !== event.pointerId) return;
      const current = gesture;
      gesture = null;
      clearDraft(current);
      if (cancelled || !current.moved) return;
      event.preventDefault();
      event.stopPropagation();
      const startY = Math.min(current.startY, current.lastY);
      const endY = Math.max(current.startY, current.lastY);
      const duration = Math.max(30, Math.round(((endY - startY) / WEEK_HOUR_HEIGHT) * 60 / 15) * 15);
      openAtPointer(current.column, current.startX, startY, duration);
    };

    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("pointermove", onPointerMove, true);
    document.addEventListener("pointerup", (event) => finishGesture(event), true);
    document.addEventListener("pointercancel", (event) => finishGesture(event, true), true);

    return () => {
      observer.disconnect();
      media.removeEventListener("change", onMediaChange);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("pointermove", onPointerMove, true);
      // Anonymous pointerup/cancel listeners are intentionally harmless for the component lifetime.
      clearDraft(gesture);
    };
  }, []);

  return <div className={styles.root} aria-hidden="true" />;
}