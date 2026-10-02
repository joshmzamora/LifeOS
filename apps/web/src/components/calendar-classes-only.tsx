"use client";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

import { useEffect } from "react";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";

const CLASS_CATEGORY = "UT Dallas";
const MANUAL_CLASS_TITLES_STORAGE_KEY = "lifeos.calendar-class-titles.v1";
const MANUAL_CLASS_TITLES_CHANGE_EVENT = "lifeos:calendar-class-titles-change";
const CALENDAR_ROOT = '[data-week-calendar="true"]';
const TIMED_ENTRY_SELECTOR = 'section[aria-label="Week calendar"] div[aria-label$="timeline. Double-click, or touch and hold, empty time to add an event."] > button';
const ALL_DAY_ENTRY_SELECTOR = 'section[aria-label="Week calendar"] [class*="allDayColumn"] > button';

function activeClassTitles(): Set<string> {
  const titles = new Set<string>();

  try {
    const profile = resolvePersonalProfile(profileLocalStorage());
    for (const event of profile?.events ?? []) {
      if (event.category === CLASS_CATEGORY && event.title.trim()) titles.add(event.title.trim());
    }
  } catch {
    // A damaged profile should not prevent manually saved class titles from working.
  }

  try {
    const saved = JSON.parse(profileLocalStorage().getItem(MANUAL_CLASS_TITLES_STORAGE_KEY) ?? "[]");
    if (Array.isArray(saved)) {
      for (const value of saved) {
        if (typeof value === "string" && value.trim()) titles.add(value.trim());
      }
    }
  } catch {
    // Ignore only the malformed manual-title value; profile classes stay usable.
  }

  return titles;
}

function entryTitle(button: HTMLButtonElement): string {
  return (button.querySelector("strong")?.textContent ?? button.textContent ?? "").trim();
}

function setEntryVisible(button: HTMLButtonElement, visible: boolean): void {
  if (visible) {
    button.style.removeProperty("display");
    button.removeAttribute("aria-hidden");
    button.removeAttribute("tabindex");
    delete button.dataset.lifeosClassFiltered;
    return;
  }

  button.style.setProperty("display", "none", "important");
  button.setAttribute("aria-hidden", "true");
  button.tabIndex = -1;
  button.dataset.lifeosClassFiltered = "true";
}

function enforceClassesOnly(): void {
  const root = document.querySelector<HTMLElement>(CALENDAR_ROOT);
  if (!root) return;

  root.dataset.classesOnly = "true";
  const titles = activeClassTitles();

  const modeGroup = root.querySelector<HTMLElement>('[role="group"][aria-label="Week view mode"]');
  const modeButtons = Array.from(modeGroup?.querySelectorAll<HTMLButtonElement>("button") ?? []);
  const calendarButton = modeButtons.find((button) => button.textContent?.trim().startsWith("Calendar"));
  const workloadButton = modeButtons.find((button) => button.textContent?.trim().startsWith("Workload"));

  if (workloadButton) {
    workloadButton.style.setProperty("display", "none", "important");
    workloadButton.setAttribute("aria-hidden", "true");
    workloadButton.tabIndex = -1;
    if (workloadButton.dataset.active === "true") {
      calendarButton?.click();
      return;
    }
  }

  for (const button of root.querySelectorAll<HTMLButtonElement>(`${TIMED_ENTRY_SELECTOR}, ${ALL_DAY_ENTRY_SELECTOR}`)) {
    setEntryVisible(button, titles.has(entryTitle(button)));
  }

  for (const routine of root.querySelectorAll<HTMLElement>(".lifeos-calendar-routine")) {
    routine.style.setProperty("display", "none", "important");
    routine.setAttribute("aria-hidden", "true");
  }

  // Avoid dots that still summarize hidden non-class entries.
  for (const dots of root.querySelectorAll<HTMLElement>('[class*="dayDots"]')) {
    dots.style.setProperty("visibility", "hidden", "important");
  }
}

function updateManualClassTitles(event: Event): void {
  if (!(event instanceof CustomEvent) || !event.detail || typeof event.detail !== "object") return;

  try {
    const parsed: unknown = JSON.parse(profileLocalStorage().getItem(MANUAL_CLASS_TITLES_STORAGE_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return;
    const titles = parsed.filter((value: unknown): value is string => typeof value === "string");
    const detail = event.detail as Record<string, unknown>;

    if (
      detail.type === "rename" &&
      typeof detail.previousTitle === "string" &&
      typeof detail.nextTitle === "string" &&
      titles.includes(detail.previousTitle)
    ) {
      const next = titles.map((title) => title === detail.previousTitle ? detail.nextTitle as string : title);
      profileLocalStorage().setItem(MANUAL_CLASS_TITLES_STORAGE_KEY, JSON.stringify([...new Set(next)]));
    } else if (detail.type === "delete" && typeof detail.title === "string" && titles.includes(detail.title)) {
      profileLocalStorage().setItem(
        MANUAL_CLASS_TITLES_STORAGE_KEY,
        JSON.stringify(titles.filter((title) => title !== detail.title)),
      );
    }
  } catch {
    // The calendar still refreshes from its current profile and visible DOM state.
  }
}

export function CalendarClassesOnly() {
  useEffect(() => {
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        enforceClassesOnly();
      });
    };

    const observer = new MutationObserver(schedule);
    const handleManualTitlesChange = (event: Event) => {
      updateManualClassTitles(event);
      schedule();
    };
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("pageshow", schedule);
    window.addEventListener("storage", schedule);
    window.addEventListener(MANUAL_CLASS_TITLES_CHANGE_EVENT, handleManualTitlesChange);
    schedule();

    return () => {
      observer.disconnect();
      window.removeEventListener("pageshow", schedule);
      window.removeEventListener("storage", schedule);
      window.removeEventListener(MANUAL_CLASS_TITLES_CHANGE_EVENT, handleManualTitlesChange);
      if (frame) window.cancelAnimationFrame(frame);
      const root = document.querySelector<HTMLElement>(CALENDAR_ROOT);
      if (root) delete root.dataset.classesOnly;
    };
  }, []);

  return null;
}
