"use client";

import { useEffect } from "react";

const SELECTED_DATE_STORAGE_KEY = "lifeos.selected-date.v1";
const CALENDAR_ADD_CONTEXT_STORAGE_KEY = "lifeos.calendar-add-context.v1";
const SELECTED_DATE_HAS_TIME_KEY = "lifeos.selected-date-has-time.v1";
const SELECTED_DATE_DURATION_KEY = "lifeos.selected-date-duration-minutes.v1";

function inputTime(date: Date): string {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function selectedDurationMinutes(): number {
  try {
    const raw = window.sessionStorage.getItem(SELECTED_DATE_DURATION_KEY);
    const value = Number(raw);
    return Number.isFinite(value) && value >= 15 && value <= 12 * 60 ? value : 60;
  } catch {
    return 60;
  }
}

function selectedDateContext(): {
  value: string;
  label: string;
  hasTime: boolean;
  start?: string;
  end?: string;
} | null {
  try {
    // selected-date is also Calendar navigation state. Only apply it to an
    // editor when CalendarDirectAddBridge marked a one-time add preset.
    if (window.sessionStorage.getItem(CALENDAR_ADD_CONTEXT_STORAGE_KEY) !== "true") return null;
    const stored = window.sessionStorage.getItem(SELECTED_DATE_STORAGE_KEY);
    if (!stored) return null;
    const date = new Date(stored);
    if (!Number.isFinite(date.getTime())) return null;
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    const hasTime = window.sessionStorage.getItem(SELECTED_DATE_HAS_TIME_KEY) === "true";
    const end = new Date(date.getTime() + selectedDurationMinutes() * 60_000);
    return {
      value: `${year}-${month}-${day}`,
      label: hasTime
        ? `${date.toLocaleDateString("en", { weekday: "short", month: "short", day: "numeric" })} · ${date.toLocaleTimeString("en", { hour: "numeric", minute: "2-digit" })}`
        : date.toLocaleDateString("en", { weekday: "short", month: "short", day: "numeric" }),
      hasTime,
      start: hasTime ? inputTime(date) : undefined,
      end: hasTime ? inputTime(end) : undefined,
    };
  } catch {
    return null;
  }
}

function setInputValue(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function clearSelectedDatePreset(): void {
  try {
    // Preserve SELECTED_DATE_STORAGE_KEY because LifeOSApp owns it as the
    // current Calendar navigation date. Only the one-time editor preset is
    // consumed here.
    window.sessionStorage.removeItem(CALENDAR_ADD_CONTEXT_STORAGE_KEY);
    window.sessionStorage.removeItem(SELECTED_DATE_HAS_TIME_KEY);
    window.sessionStorage.removeItem(SELECTED_DATE_DURATION_KEY);
  } catch {
    // The applied values are already owned by the editor.
  }
}

function mutationTouchesAddSheet(mutation: MutationRecord): boolean {
  const target = mutation.target;
  if (target instanceof Element && target.closest(".sheet-backdrop .add-sheet")) return true;
  if (mutation.type !== "childList") return false;
  return [...mutation.addedNodes, ...mutation.removedNodes].some((node) => {
    if (!(node instanceof Element)) return false;
    return node.matches(".sheet-backdrop, .add-sheet")
      || Boolean(node.querySelector(".sheet-backdrop .add-sheet, .add-sheet"));
  });
}

function applySelectedDate(): void {
  const sheet = document.querySelector<HTMLElement>(".sheet-backdrop .add-sheet");
  if (!sheet) return;
  const heading = sheet.querySelector<HTMLElement>("#add-sheet-title")?.textContent?.trim().toLowerCase();
  if (heading !== "new event" && heading !== "new task") return;
  if (sheet.dataset.lifeosSelectedDateApplied === heading) return;

  const selectedDate = selectedDateContext();
  if (!selectedDate) return;
  const dateInput = sheet.querySelector<HTMLInputElement>(heading === "new event" ? 'input[name="date"]' : 'input[name="due"]');
  if (!dateInput) return;
  setInputValue(dateInput, selectedDate.value);

  if (heading === "new event" && selectedDate.hasTime && selectedDate.start && selectedDate.end) {
    const startInput = sheet.querySelector<HTMLInputElement>('input[name="start"]');
    const endInput = sheet.querySelector<HTMLInputElement>('input[name="end"]');
    if (startInput) setInputValue(startInput, selectedDate.start);
    if (endInput) setInputValue(endInput, selectedDate.end);
  }

  sheet.dataset.lifeosSelectedDateApplied = heading;
  sheet.querySelector<HTMLElement>(".sheet-header")?.setAttribute("data-lifeos-selected-date-label", selectedDate.label);
  clearSelectedDatePreset();
}

export function MobileSelectedDateBridge() {
  useEffect(() => {
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        applySelectedDate();
      });
    };

    const observer = new MutationObserver((mutations) => {
      if (!mutations.some(mutationTouchesAddSheet)) return;
      schedule();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    schedule();
    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return null;
}
