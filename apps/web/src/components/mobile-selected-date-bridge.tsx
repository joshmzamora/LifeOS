"use client";

import { useEffect } from "react";

const SELECTED_DATE_STORAGE_KEY = "lifeos.selected-date.v1";

function standalonePhone(): boolean {
  return document.documentElement.dataset.lifeosStandalone === "true"
    && window.matchMedia("(max-width: 720px)").matches;
}

function selectedDateContext(): { value: string; label: string } | null {
  try {
    const stored = window.sessionStorage.getItem(SELECTED_DATE_STORAGE_KEY);
    if (!stored) return null;
    const date = new Date(stored);
    if (!Number.isFinite(date.getTime())) return null;
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return {
      value: `${year}-${month}-${day}`,
      label: date.toLocaleDateString("en", { weekday: "short", month: "short", day: "numeric" }),
    };
  } catch {
    return null;
  }
}

function applySelectedDate(): void {
  const sheet = document.querySelector<HTMLElement>(".sheet-backdrop .add-sheet");
  if (!sheet) return;
  const heading = sheet.querySelector<HTMLElement>("#add-sheet-title")?.textContent?.trim().toLowerCase();
  if (heading !== "new event" && heading !== "new task") return;
  if (sheet.dataset.lifeosSelectedDateApplied === heading) return;

  const selectedDate = selectedDateContext();
  if (!selectedDate) return;
  const input = sheet.querySelector<HTMLInputElement>(heading === "new event" ? 'input[name="date"]' : 'input[name="due"]');
  if (!input) return;

  input.value = selectedDate.value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
  sheet.dataset.lifeosSelectedDateApplied = heading;
  sheet.querySelector<HTMLElement>(".sheet-header")?.setAttribute("data-lifeos-selected-date-label", selectedDate.label);
}

export function MobileSelectedDateBridge() {
  useEffect(() => {
    if (!standalonePhone()) return;

    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        applySelectedDate();
      });
    };

    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
    schedule();
    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return null;
}
