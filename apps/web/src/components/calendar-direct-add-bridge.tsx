"use client";

import { useEffect } from "react";

const SELECTED_DATE_STORAGE_KEY = "lifeos.selected-date.v1";
const MANUAL_CLASS_TITLES_STORAGE_KEY = "lifeos.calendar-class-titles.v1";
const GENERIC_ADD_CLASSES = ["mobile-quick-add", "sidebar-add", "desktop-web-tool-primary"] as const;

function normalizeTitle(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLocaleLowerCase();
}

export function quickAddProposalMatchesTitle(pendingTitle: string, proposalTitles: Iterable<string>): boolean {
  const expected = normalizeTitle(pendingTitle);
  if (!expected) return false;
  for (const title of proposalTitles) {
    if (normalizeTitle(title) === expected) return true;
  }
  return false;
}

function visibleCalendar(): HTMLElement | null {
  const calendar = document.querySelector<HTMLElement>('[data-week-calendar="true"]');
  if (!calendar || calendar.getClientRects().length === 0) return null;
  return calendar;
}

function hasCalendarAddContext(): boolean {
  try {
    return Boolean(window.sessionStorage.getItem(SELECTED_DATE_STORAGE_KEY));
  } catch {
    return false;
  }
}

function letPresetClickReachReact(add: HTMLButtonElement): void {
  // AddFlowEnhancer listens at document capture and normally turns shared Add
  // controls into the Event / Task / Shopping picker. WeekView has already
  // chosen Event and stored the selected date/time, so briefly remove the
  // generic marker classes for this synchronous click. React still receives
  // the button click and opens the Event editor directly; classes are restored
  // before the browser gets a chance to paint.
  const removed = GENERIC_ADD_CLASSES.filter((className) => add.classList.contains(className));
  removed.forEach((className) => add.classList.remove(className));
  queueMicrotask(() => {
    removed.forEach((className) => add.classList.add(className));
  });
}

function calendarNewEventSheet(): HTMLElement | null {
  if (!visibleCalendar()) return null;
  for (const sheet of document.querySelectorAll<HTMLElement>(".add-sheet")) {
    if (sheet.getClientRects().length === 0) continue;
    if (sheet.querySelector<HTMLElement>("#add-sheet-title")?.textContent?.trim() === "New event") return sheet;
  }
  return null;
}

function decorateCalendarEventSheet(): void {
  const sheet = calendarNewEventSheet();
  if (!sheet) return;
  sheet.dataset.lifeosCalendarQuickAdd = "true";

  // Calendar already chose Event, so do not expose the generic Event / Task /
  // Shopping type switch inside this editor.
  const kindSwitch = sheet.querySelector<HTMLElement>(".kind-switch");
  if (kindSwitch) {
    kindSwitch.style.setProperty("display", "none", "important");
    kindSwitch.setAttribute("aria-hidden", "true");
  }

  const submit = sheet.querySelector<HTMLButtonElement>('form.item-form button[type="submit"].button-primary');
  if (submit) {
    const label = submit.disabled ? "Adding…" : "Add";
    if (submit.textContent !== label) submit.textContent = label;
  }
}

function rememberManualClassTitle(title: string): void {
  const normalized = title.trim();
  if (!normalized) return;
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(MANUAL_CLASS_TITLES_STORAGE_KEY) ?? "[]");
    const titles: string[] = Array.isArray(parsed)
      ? parsed.filter((value: unknown): value is string => typeof value === "string")
      : [];
    if (titles.includes(normalized)) return;
    window.localStorage.setItem(MANUAL_CLASS_TITLES_STORAGE_KEY, JSON.stringify([...titles, normalized]));
  } catch {
    // Calendar quick-add remains usable even if local storage is unavailable.
  }
}

/** Calendar Add always means Event. To Do keeps its Task / Shopping picker. */
export function CalendarDirectAddBridge() {
  useEffect(() => {
    let pendingQuickAddTitle: string | null = null;
    let frame = 0;

    const syncQuickAdd = () => {
      frame = 0;
      decorateCalendarEventSheet();

      if (!pendingQuickAddTitle || !visibleCalendar()) return;
      const proposalTitle = document.querySelector<HTMLElement>("#proposal-sheet-title");
      if (!proposalTitle || proposalTitle.textContent?.trim() !== "Check this change") return;
      const proposalSheet = proposalTitle.closest<HTMLElement>(".add-sheet");
      const apply = proposalSheet?.querySelector<HTMLButtonElement>("button.button-primary");
      if (!proposalSheet || !apply || apply.disabled || !apply.textContent?.includes("Apply changes")) return;

      const title = pendingQuickAddTitle;
      const proposalTitles = Array.from(proposalSheet.querySelectorAll<HTMLElement>("strong"))
        .map((element) => element.textContent ?? "");
      if (!quickAddProposalMatchesTitle(title, proposalTitles)) {
        // A different proposal means the quick-add submission no longer owns
        // the visible review sheet. Drop the stale auto-apply intent instead
        // of applying an unrelated change.
        pendingQuickAddTitle = null;
        return;
      }

      pendingQuickAddTitle = null;
      rememberManualClassTitle(title);
      apply.click();
    };

    const scheduleSync = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(syncQuickAdd);
    };

    const handleSubmit = (event: Event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      const sheet = form.closest<HTMLElement>(".add-sheet");
      if (!sheet || sheet !== calendarNewEventSheet()) return;
      pendingQuickAddTitle = form.querySelector<HTMLInputElement>('input[name="title"]')?.value.trim() || null;
      scheduleSync();
    };

    const handleClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;

      const add = target.closest<HTMLButtonElement>(
        ".mobile-quick-add, .sidebar-add, .desktop-web-tool-primary",
      );
      if (!add) return;

      const calendar = visibleCalendar();
      if (!calendar) return;

      // WeekView's slot/date launch path has already stored exactly where the
      // event belongs. Do not bounce it back through the Calendar header Add,
      // which loses the dragged time and can recurse into this bridge.
      if (hasCalendarAddContext()) {
        letPresetClickReachReact(add);
        return;
      }

      const eventAdd = calendar.querySelector<HTMLButtonElement>('button[aria-label^="Add on "]');
      if (!eventAdd) return;

      // Calendar always owns Add as an Event action. The Calendar header will
      // establish the selected-date context, and its relay will then pass
      // straight through to the Event editor on the next click.
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      eventAdd.click();
    };

    const observer = new MutationObserver(scheduleSync);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["disabled"],
    });

    // Capture at window level so this runs before AddFlowEnhancer's
    // document-level picker handler on both desktop and mobile.
    window.addEventListener("click", handleClick, true);
    window.addEventListener("submit", handleSubmit, true);
    scheduleSync();
    return () => {
      window.removeEventListener("click", handleClick, true);
      window.removeEventListener("submit", handleSubmit, true);
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return null;
}
