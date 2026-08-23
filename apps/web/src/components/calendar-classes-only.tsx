"use client";

import { useEffect } from "react";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";

const CLASS_CATEGORY = "UT Dallas";
const CALENDAR_ROOT = '[data-week-calendar="true"]';
const TIMED_ENTRY_SELECTOR = 'section[aria-label="Week calendar"] div[aria-label$="timeline. Double-click, or touch and hold, empty time to add an event."] > button';
const ALL_DAY_ENTRY_SELECTOR = 'section[aria-label="Week calendar"] [class*="allDayColumn"] > button';

function activeClassTitles(): Set<string> {
  try {
    const profile = resolvePersonalProfile(window.localStorage);
    return new Set(
      (profile?.events ?? [])
        .filter((event) => event.category === CLASS_CATEGORY)
        .map((event) => event.title.trim())
        .filter(Boolean),
    );
  } catch {
    return new Set();
  }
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
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("pageshow", schedule);
    schedule();

    return () => {
      observer.disconnect();
      window.removeEventListener("pageshow", schedule);
      if (frame) window.cancelAnimationFrame(frame);
      const root = document.querySelector<HTMLElement>(CALENDAR_ROOT);
      if (root) delete root.dataset.classesOnly;
    };
  }, []);

  return null;
}
