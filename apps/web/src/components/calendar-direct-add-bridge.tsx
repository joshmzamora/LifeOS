"use client";
import { profileLocalStorage, profileSessionStorage } from "@/lib/storage/profile-storage";

import { useEffect } from "react";

const SELECTED_DATE_STORAGE_KEY = "lifeos.selected-date.v1";
const MANUAL_CLASS_TITLES_STORAGE_KEY = "lifeos.calendar-class-titles.v1";
const MANUAL_CLASS_TITLES_CHANGE_EVENT = "lifeos:calendar-class-titles-change";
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
    return Boolean(profileSessionStorage().getItem(SELECTED_DATE_STORAGE_KEY));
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
    const parsed: unknown = JSON.parse(profileLocalStorage().getItem(MANUAL_CLASS_TITLES_STORAGE_KEY) ?? "[]");
    const titles: string[] = Array.isArray(parsed)
      ? parsed.filter((value: unknown): value is string => typeof value === "string")
      : [];
    if (titles.includes(normalized)) return;
    profileLocalStorage().setItem(MANUAL_CLASS_TITLES_STORAGE_KEY, JSON.stringify([...titles, normalized]));
    window.dispatchEvent(new CustomEvent(MANUAL_CLASS_TITLES_CHANGE_EVENT));
  } catch {
    // Calendar quick-add remains usable even if local storage is unavailable.
  }
}

function visibleProposalSheet(): HTMLElement | null {
  const title = document.querySelector<HTMLElement>("#proposal-sheet-title");
  if (!title || title.textContent?.trim() !== "Check this change") return null;
  const sheet = title.closest<HTMLElement>(".add-sheet");
  return sheet && sheet.getClientRects().length > 0 ? sheet : null;
}

/** Calendar Add always means Event. To Do keeps its Task / Shopping picker. */
export function CalendarDirectAddBridge() {
  useEffect(() => {
    let pendingQuickAddTitle: string | null = null;
    let pendingAppliedTitle: string | null = null;
    let frame = 0;

    const syncQuickAdd = () => {
      frame = 0;
      decorateCalendarEventSheet();

      const proposalSheet = visibleProposalSheet();
      if (pendingAppliedTitle && !proposalSheet) {
        // AddItemSheet keeps the proposal open when applying fails and only
        // closes it after onApplyProposal resolves. Persist the class title
        // after that close so a failed quick-add never pollutes the filter.
        rememberManualClassTitle(pendingAppliedTitle);
        pendingAppliedTitle = null;
      }

      if (!pendingQuickAddTitle || !visibleCalendar() || !proposalSheet) return;
      const apply = proposalSheet.querySelector<HTMLButtonElement>("button.button-primary");
      if (!apply || apply.disabled || !apply.textContent?.includes("Apply changes")) return;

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
      pendingAppliedTitle = title;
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
      pendingAppliedTitle = null;
      scheduleSync();
    };

    const handleClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;

      if (pendingAppliedTitle) {
        const proposalSheet = target.closest<HTMLElement>(".add-sheet");
        const proposalButton = target.closest<HTMLButtonElement>("button");
        if (
          proposalSheet?.querySelector("#proposal-sheet-title") &&
          proposalButton &&
          !(proposalButton.classList.contains("button-primary") && proposalButton.textContent?.includes("Apply changes"))
        ) {
          // The user explicitly left or edited a failed review. Do not treat
          // that proposal disappearing as a successful apply.
          pendingAppliedTitle = null;
        }
      }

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

    const handleMouseDown = (event: MouseEvent) => {
      if (!pendingAppliedTitle || !(event.target instanceof HTMLElement)) return;
      if (!event.target.classList.contains("sheet-backdrop")) return;
      const proposalSheet = visibleProposalSheet();
      const apply = proposalSheet?.querySelector<HTMLButtonElement>("button.button-primary");
      if (proposalSheet && apply && !apply.disabled) pendingAppliedTitle = null;
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !pendingAppliedTitle) return;
      const proposalSheet = visibleProposalSheet();
      const apply = proposalSheet?.querySelector<HTMLButtonElement>("button.button-primary");
      if (proposalSheet && apply && !apply.disabled) pendingAppliedTitle = null;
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
    window.addEventListener("mousedown", handleMouseDown, true);
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("submit", handleSubmit, true);
    scheduleSync();
    return () => {
      window.removeEventListener("click", handleClick, true);
      window.removeEventListener("mousedown", handleMouseDown, true);
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("submit", handleSubmit, true);
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return null;
}
