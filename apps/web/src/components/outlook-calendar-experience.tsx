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
  const section = calendarSection(root);
  if (!section) return [];
  return Array.from(section.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')).slice(0, 7);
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

function mobileLayout(): boolean {
  return window.matchMedia(MOBILE_QUERY).matches;
}

function viewStorageKey(): string {
  return mobileLayout() ? MOBILE_VIEW_KEY : DESKTOP_VIEW_KEY;
}

function defaultView(): CalendarView {
  return mobileLayout() ? "day" : "week";
}

function loadView(): CalendarView {
  try {
    const value = window.localStorage.getItem(viewStorageKey());
    if (value === "day" || value === "three" || value === "workweek" || value === "week") return value;
  } catch {
    // Calendar view preference is optional.
  }
  return defaultView();
}

function saveView(view: CalendarView): void {
  try {
    window.localStorage.setItem(viewStorageKey(), view);
  } catch {
    // Calendar view preference is optional.
  }
}

function weekdayName(column: HTMLElement): string {
  return column.getAttribute("aria-label")?.split(",", 1)[0]?.trim() ?? "";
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
      const day = weekdayName(column);
      return day === "Saturday" || day === "Sunday" ? [] : [index];
    });
  }
  return columns.map((_, index) => index);
}

function setHidden(element: HTMLElement | undefined, hidden: boolean): void {
  if (!element) return;
  if (hidden && element.dataset.outlookHidden !== "true") element.dataset.outlookHidden = "true";
  if (!hidden && element.dataset.outlookHidden) delete element.dataset.outlookHidden;
}

function updateGrid(columns: HTMLElement | null, visibleCount: number): void {
  if (!columns) return;
  const next = `repeat(${Math.max(1, visibleCount)}, minmax(0, 1fr))`;
  if (columns.style.gridTemplateColumns !== next) columns.style.gridTemplateColumns = next;
}

function toolbar(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>(".lifeos-outlook-calendar-toolbar");
}

function syncToolbar(root: HTMLElement, view: CalendarView): void {
  for (const button of root.querySelectorAll<HTMLButtonElement>(".lifeos-outlook-calendar-toolbar [data-outlook-view]")) {
    const active = button.dataset.outlookView === view;
    const next = String(active);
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
  tabs.forEach((tab, index) => setHidden(tab, !visible.has(index)));
  columns.forEach((column, index) => setHidden(column, !visible.has(index)));
  allDay.forEach((column, index) => setHidden(column, !visible.has(index)));

  const count = Math.max(1, visible.size);
  const strip = calendarSection(root)?.querySelector<HTMLElement>('[class*="dayStrip"]');
  const stripColumns = `var(--week-time-width) repeat(${count}, minmax(0, 1fr))`;
  if (strip && strip.style.gridTemplateColumns !== stripColumns) strip.style.gridTemplateColumns = stripColumns;
  updateGrid(columns[0]?.parentElement ?? null, count);
  updateGrid(allDay[0]?.parentElement ?? null, count);
  syncToolbar(root, view);
}

function createToolbar(root: HTMLElement, onView: (view: CalendarView) => void): HTMLElement {
  const existing = toolbar(root);
  if (existing) return existing;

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
    if (view) onView(view);
  });

  const header = root.querySelector("header");
  if (header) header.insertAdjacentElement("afterend", element);
  else root.prepend(element);
  return element;
}

function afterCalendarCommit(callback: () => void, frames = 4): void {
  const run = (remaining: number) => {
    if (remaining <= 0) {
      callback();
      return;
    }
    window.requestAnimationFrame(() => run(remaining - 1));
  };
  run(frames);
}

function navigateSelectedDays(root: HTMLElement, amount: number, view: CalendarView): void {
  const tabs = dayTabs(root);
  const current = selectedDayIndex(root);
  const raw = current + amount;
  if (raw >= 0 && raw < tabs.length) {
    tabs[raw]?.click();
    afterCalendarCommit(() => {
      const nextRoot = weekRoot();
      if (nextRoot) applyView(nextRoot, view);
    }, 2);
    return;
  }

  const targetIndex = raw < 0 ? ((raw % 7) + 7) % 7 : raw % 7;
  const selector = raw < 0 ? 'button[aria-label="Previous week"]' : 'button[aria-label="Next week"]';
  const weekButton = root.querySelector<HTMLButtonElement>(selector);
  if (!weekButton) return;
  weekButton.dataset.outlookBypass = "true";
  weekButton.click();
  afterCalendarCommit(() => {
    const nextRoot = weekRoot();
    if (!nextRoot) return;
    dayTabs(nextRoot)[targetIndex]?.click();
    afterCalendarCommit(() => {
      const settled = weekRoot();
      if (settled) applyView(settled, view);
    }, 2);
  });
}

function clearDurationPreset(): void {
  try {
    window.sessionStorage.removeItem(SELECTED_DURATION_KEY);
  } catch {
    // A one-hour editor default remains available.
  }
}

function saveDurationPreset(minutes: number): void {
  try {
    window.sessionStorage.setItem(SELECTED_DURATION_KEY, String(minutes));
  } catch {
    // A one-hour editor default remains available.
  }
}

function launchAtPointer(column: HTMLElement, clientX: number, clientY: number, durationMinutes?: number): void {
  if (document.querySelector(".sheet-backdrop .add-sheet")) return;
  if (durationMinutes && durationMinutes !== 60) saveDurationPreset(durationMinutes);
  else clearDurationPreset();
  column.dispatchEvent(new MouseEvent("dblclick", {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
    button: 0,
  }));
}

function positionDraft(gesture: SlotGesture, clientY: number): void {
  if (!gesture.draft) {
    gesture.draft = document.createElement("div");
    gesture.draft.className = "lifeos-outlook-slot-draft";
    gesture.draft.innerHTML = "<strong>New event</strong><span>Release to create</span>";
    gesture.column.append(gesture.draft);
  }
  const rect = gesture.column.getBoundingClientRect();
  const start = Math.max(0, Math.min(rect.height, gesture.startY - rect.top));
  const end = Math.max(0, Math.min(rect.height, clientY - rect.top));
  const top = Math.min(start, end);
  const rawHeight = Math.max(Math.abs(end - start), WEEK_HOUR_HEIGHT / 2);
  gesture.draft.style.top = `${top}px`;
  gesture.draft.style.height = `${rawHeight}px`;
}

function removeDraft(gesture: SlotGesture | null): void {
  gesture?.draft?.remove();
  if (gesture) gesture.draft = null;
}

function eventButton(target: EventTarget | null): HTMLButtonElement | null {
  if (!(target instanceof Element)) return null;
  return target.closest<HTMLButtonElement>("button.week-native-event");
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest("input, textarea, select, [contenteditable='true']"));
}

export function OutlookCalendarExperience() {
  useEffect(() => {
    let attachedRoot: HTMLElement | null = null;
    let currentView = loadView();
    let slotGesture: SlotGesture | null = null;
    let previousMobile = mobileLayout();

    const setView = (view: CalendarView) => {
      currentView = view;
      saveView(view);
      const root = weekRoot();
      if (root) applyView(root, view);
    };

    const attach = () => {
      const root = weekRoot();
      if (!root) {
        attachedRoot = null;
        return;
      }
      attachedRoot = root;
      createToolbar(root, setView);
      applyView(root, currentView);
    };

    const onClickCapture = (event: MouseEvent) => {
      const root = attachedRoot;
      if (!root || !(event.target instanceof Element) || !root.contains(event.target)) return;
      const button = event.target.closest<HTMLButtonElement>("button");
      if (!button) return;
      if (button.dataset.outlookBypass === "true") {
        delete button.dataset.outlookBypass;
        return;
      }
      const label = button.getAttribute("aria-label");
      if (label !== "Previous week" && label !== "Next week") return;
      if (currentView !== "day" && currentView !== "three") return;
      event.preventDefault();
      event.stopPropagation();
      const direction = label === "Next week" ? 1 : -1;
      navigateSelectedDays(root, direction * (currentView === "three" ? 3 : 1), currentView);
    };

    const onPointerDown = (event: PointerEvent) => {
      if (!event.isPrimary || event.button > 0 || !(event.target instanceof HTMLElement)) return;
      const root = attachedRoot;
      if (!root || !root.contains(event.target)) return;
      if (eventButton(event.target) || event.target.closest("button, .week-native-event-preview, .week-native-drag-ghost")) return;
      const column = event.target.closest<HTMLElement>('div[aria-label$="touch and hold, empty time to add an event."]');
      if (!column || event.target !== column) return;
      slotGesture = {
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        column,
        startX: event.clientX,
        startY: event.clientY,
        lastY: event.clientY,
        moved: false,
        draft: null,
      };
    };

    const onPointerMove = (event: PointerEvent) => {
      const gesture = slotGesture;
      if (!gesture || gesture.pointerId !== event.pointerId) return;
      gesture.lastY = event.clientY;
      const distance = Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY);
      if (distance < 8 && !gesture.moved) return;
      gesture.moved = true;
      positionDraft(gesture, event.clientY);
      if (gesture.pointerType === "touch" || gesture.pointerType === "pen") event.preventDefault();
    };

    const finishSlotGesture = (event: PointerEvent, cancelled = false) => {
      const gesture = slotGesture;
      if (!gesture || gesture.pointerId !== event.pointerId) return;
      slotGesture = null;
      removeDraft(gesture);
      if (cancelled || document.querySelector(".sheet-backdrop .add-sheet")) return;
      const earlierY = Math.min(gesture.startY, gesture.lastY);
      if (!gesture.moved) {
        launchAtPointer(gesture.column, gesture.startX, gesture.startY, 60);
        return;
      }
      const rawMinutes = (Math.abs(gesture.lastY - gesture.startY) / WEEK_HOUR_HEIGHT) * 60;
      const duration = Math.max(30, Math.min(8 * 60, Math.round(rawMinutes / 15) * 15));
      launchAtPointer(gesture.column, gesture.startX, earlierY, duration);
    };

    const onPointerUp = (event: PointerEvent) => finishSlotGesture(event);
    const onPointerCancel = (event: PointerEvent) => finishSlotGesture(event, true);

    const onDoubleClick = (event: MouseEvent) => {
      const button = eventButton(event.target);
      if (!button || mobileLayout()) return;
      event.preventDefault();
      event.stopPropagation();
      button.click();
      afterCalendarCommit(() => document.querySelector<HTMLButtonElement>(".week-native-event-preview-edit")?.click(), 2);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const root = weekRoot();
      if (!root || isTypingTarget(event.target)) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "n") {
        event.preventDefault();
        root.querySelector<HTMLButtonElement>('button[aria-label^="Add on "]')?.click();
        return;
      }
      if (!event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "1") {
        event.preventDefault();
        setView("day");
      } else if (event.key === "2") {
        event.preventDefault();
        setView(mobileLayout() ? "three" : "workweek");
      } else if (event.key === "3") {
        event.preventDefault();
        setView("week");
      }
    };

    const onResize = () => {
      const nextMobile = mobileLayout();
      if (nextMobile !== previousMobile) {
        previousMobile = nextMobile;
        currentView = loadView();
      }
      const root = weekRoot();
      if (root) applyView(root, currentView);
    };

    const observer = new MutationObserver((mutations) => {
      const root = weekRoot();
      if (root !== attachedRoot) {
        attach();
        return;
      }
      if (!root) return;
      if (mutations.some((mutation) => mutation.type === "childList" || mutation.attributeName === "aria-pressed")) {
        applyView(root, currentView);
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-pressed"],
    });
    document.addEventListener("click", onClickCapture, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("pointermove", onPointerMove, { capture: true, passive: false });
    document.addEventListener("pointerup", onPointerUp, true);
    document.addEventListener("pointercancel", onPointerCancel, true);
    document.addEventListener("dblclick", onDoubleClick, true);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResize);
    attach();

    return () => {
      observer.disconnect();
      removeDraft(slotGesture);
      document.removeEventListener("click", onClickCapture, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("pointermove", onPointerMove, true);
      document.removeEventListener("pointerup", onPointerUp, true);
      document.removeEventListener("pointercancel", onPointerCancel, true);
      document.removeEventListener("dblclick", onDoubleClick, true);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
      toolbar(attachedRoot ?? document.body)?.remove();
    };
  }, []);

  return <span className={styles.bridge} aria-hidden="true" />;
}
