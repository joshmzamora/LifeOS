"use client";
import { profileLocalStorage, profileSessionStorage } from "@/lib/storage/profile-storage";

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
    const value = profileLocalStorage().getItem(storageKey());
    if (value === "day" || value === "three" || value === "workweek" || value === "week") return value;
  } catch {
    // View persistence is optional.
  }
  return isMobile() ? "day" : "week";
}

function saveView(view: CalendarView): void {
  try {
    profileLocalStorage().setItem(storageKey(), view);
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

  const select = root.querySelector('[data-outlook-view-select="true"]') as HTMLSelectElement | null;
  if (select) {
    const nextValue = root.dataset.calendarScale === "month" ? "month" : view;
    if (select.value !== nextValue) select.value = nextValue;
  }
}

function applyView(root: HTMLElement, view: CalendarView): void {
  root.dataset.outlookCalendar = "true";
  root.dataset.outlookView = view;

  const title = root.querySelector<HTMLElement>(".lifeos-outlook-date-title");
  if (title && root.dataset.calendarScale === "week") {
    title.textContent = view === "day"
      ? (title.dataset.selectedTitle ?? title.textContent)
      : (title.dataset.weekTitle ?? title.textContent);
  }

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
    if (minutes && minutes !== 60) profileSessionStorage().setItem(SELECTED_DURATION_KEY, String(minutes));
    else profileSessionStorage().removeItem(SELECTED_DURATION_KEY);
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
    let wasMobile = isMobile();

    const setView = (view: CalendarView) => {
      currentView = view;
      saveView(view);
      const root = weekRoot();
      if (root) applyView(root, view);
    };

    const requestView = (view: CalendarView) => {
      const root = weekRoot();
      const select = root?.querySelector('[data-outlook-view-select="true"]') as HTMLSelectElement | null | undefined;
      if (root?.dataset.calendarScale === "month" && select) {
        select.value = view;
        select.dispatchEvent(new Event("change", { bubbles: true }));
        return;
      }
      setView(view);
    };

    const attach = () => {
      const root = weekRoot();
      attachedRoot = root;
      if (!root) return;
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

      const toolbarView = button.dataset.outlookView as CalendarView | undefined;
      if (toolbarView === "day" || toolbarView === "workweek" || toolbarView === "week") {
        setView(toolbarView);
      }

      const label = button.getAttribute("aria-label");
      if ((label !== "Previous week" && label !== "Next week") || (currentView !== "day" && currentView !== "three")) return;
      event.preventDefault();
      event.stopPropagation();
      const direction = label === "Next week" ? 1 : -1;
      moveSelectedDays(root, direction * (currentView === "three" ? 3 : 1), currentView);
    };

    const onChangeCapture = (event: Event) => {
      const root = attachedRoot;
      if (!root || !(event.target instanceof HTMLSelectElement) || !root.contains(event.target)) return;
      if (event.target.dataset.outlookViewSelect !== "true") return;
      const view = event.target.value as CalendarView | "month";
      if (view === "day" || view === "workweek" || view === "week") setView(view);
    };

    const onPointerDown = (event: PointerEvent) => {
      if (!event.isPrimary || event.button > 0 || !(event.target instanceof HTMLElement)) return;
      const root = attachedRoot;
      if (!root || !root.contains(event.target)) return;
      if (calendarEventButton(event.target) || event.target.closest("button, .week-native-event-preview, .week-native-drag-ghost")) return;
      const column = event.target.closest<HTMLElement>('div[aria-label$="touch and hold, empty time to add an event."]');
      if (!column || event.target !== column) return;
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
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!gesture || gesture.pointerId !== event.pointerId) return;
      gesture.lastY = event.clientY;
      const distance = Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY);
      if (distance < 8 && !gesture.moved) return;
      if (gesture.pointerType === "touch") {
        clearDraft(gesture);
        gesture = null;
        return;
      }
      gesture.moved = true;
      drawDraft(gesture, event.clientY);
      if (gesture.pointerType === "pen") event.preventDefault();
    };

    const finishGesture = (event: PointerEvent, cancelled = false) => {
      const active = gesture;
      if (!active || active.pointerId !== event.pointerId) return;
      gesture = null;
      clearDraft(active);
      if (cancelled || document.querySelector(".sheet-backdrop .add-sheet")) return;
      if (!active.moved) {
        openAtPointer(active.column, active.startX, active.startY);
        return;
      }
      const rawMinutes = (Math.abs(active.lastY - active.startY) / WEEK_HOUR_HEIGHT) * 60;
      const duration = Math.max(30, Math.min(8 * 60, Math.round(rawMinutes / 15) * 15));
      openAtPointer(active.column, active.startX, Math.min(active.startY, active.lastY), duration);
    };

    const onPointerUp = (event: PointerEvent) => finishGesture(event);
    const onPointerCancel = (event: PointerEvent) => finishGesture(event, true);

    const onDoubleClick = (event: MouseEvent) => {
      const button = calendarEventButton(event.target);
      if (!button || isMobile()) return;
      event.preventDefault();
      event.stopPropagation();
      button.click();
      afterFrames(() => document.querySelector<HTMLButtonElement>(".week-native-event-preview-edit")?.click(), 2);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const root = weekRoot();
      if (!root || typingTarget(event.target)) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "n") {
        event.preventDefault();
        root.querySelector<HTMLButtonElement>('button[aria-label^="Add on "]')?.click();
        return;
      }
      if (!event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "1") {
        event.preventDefault();
        requestView("day");
      } else if (event.key === "2") {
        event.preventDefault();
        requestView(isMobile() ? "three" : "workweek");
      } else if (event.key === "3") {
        event.preventDefault();
        requestView("week");
      }
    };

    const onResize = () => {
      const mobile = isMobile();
      if (mobile !== wasMobile) {
        wasMobile = mobile;
        currentView = loadView();
      }
      const root = weekRoot();
      if (root) applyView(root, currentView);
    };

    const observer = new MutationObserver((mutations) => {
      const root = weekRoot();
      if (root !== attachedRoot) return attach();
      if (root && mutations.some((item) => item.type === "childList" || item.attributeName === "aria-pressed" || item.attributeName === "data-calendar-scale")) applyView(root, currentView);
    });

    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-pressed", "data-calendar-scale"] });
    document.addEventListener("click", onClickCapture, true);
    document.addEventListener("change", onChangeCapture, true);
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
      clearDraft(gesture);
      document.removeEventListener("click", onClickCapture, true);
      document.removeEventListener("change", onChangeCapture, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("pointermove", onPointerMove, true);
      document.removeEventListener("pointerup", onPointerUp, true);
      document.removeEventListener("pointercancel", onPointerCancel, true);
      document.removeEventListener("dblclick", onDoubleClick, true);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
      calendarToolbar(attachedRoot ?? document.body)?.remove();
    };
  }, []);

  return <span className={styles.bridge} aria-hidden="true" />;
}
