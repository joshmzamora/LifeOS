import type { WeekMode } from "@/lib/planning/week-mode";
import { profileLocalStorage, profileSessionStorage } from "@/lib/storage/profile-storage";

const WEEK_ANCHOR_STORAGE_KEY = "lifeos.week-anchor.v1";
const WEEK_MODE_STORAGE_KEY = "lifeos.week-mode.v1";
const WEEK_WHOLE_DAY_STORAGE_KEY = "lifeos.week-whole-day.v1";
const SELECTED_DATE_STORAGE_KEY = "lifeos.selected-date.v1";
const SELECTED_DATE_HAS_TIME_KEY = "lifeos.selected-date-has-time.v1";
const SELECTED_DATE_DURATION_KEY = "lifeos.selected-date-duration-minutes.v1";

export function loadStoredWeekAnchor(): Date | null {
  try {
    const stored = profileSessionStorage().getItem(WEEK_ANCHOR_STORAGE_KEY);
    if (!stored) return null;
    const date = new Date(stored);
    return Number.isFinite(date.getTime()) ? date : null;
  } catch {
    return null;
  }
}

export function saveStoredWeekAnchor(date: Date): void {
  try {
    profileSessionStorage().setItem(WEEK_ANCHOR_STORAGE_KEY, date.toISOString());
  } catch {
    // Week restoration is optional.
  }
}

export function initialWeekMode(): WeekMode {
  if (typeof window === "undefined") return "calendar";
  try {
    return profileLocalStorage().getItem(WEEK_MODE_STORAGE_KEY) === "workload" ? "workload" : "calendar";
  } catch {
    return "calendar";
  }
}

export function saveWeekMode(mode: WeekMode): void {
  try {
    profileLocalStorage().setItem(WEEK_MODE_STORAGE_KEY, mode);
  } catch {
    // Display preference only.
  }
}

export function initialWholeDay(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return profileLocalStorage().getItem(WEEK_WHOLE_DAY_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function saveWholeDay(value: boolean): void {
  try {
    profileLocalStorage().setItem(WEEK_WHOLE_DAY_STORAGE_KEY, String(value));
  } catch {
    // Display preference only.
  }
}

export function saveAddContext(date: Date, hasTime: boolean, durationMinutes = 60): void {
  try {
    profileSessionStorage().setItem(SELECTED_DATE_STORAGE_KEY, date.toISOString());
    if (hasTime) {
      profileSessionStorage().setItem(SELECTED_DATE_HAS_TIME_KEY, "true");
      profileSessionStorage().setItem(SELECTED_DATE_DURATION_KEY, String(durationMinutes));
    } else {
      profileSessionStorage().removeItem(SELECTED_DATE_HAS_TIME_KEY);
      profileSessionStorage().removeItem(SELECTED_DATE_DURATION_KEY);
    }
  } catch {
    // Add still opens with normal defaults if session storage is unavailable.
  }
}
