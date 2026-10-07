import { profileLocalStorage } from "@/lib/storage/profile-storage";

const DISPLAY_MODE_STORAGE_KEY = "lifeos.upcoming-display.v3";

export type UpcomingDisplayMode = "for-you" | "week" | "agenda";

export function restoreUpcomingDisplayMode(): UpcomingDisplayMode {
  try {
    const saved = profileLocalStorage().getItem(DISPLAY_MODE_STORAGE_KEY);
    if (saved === "for-you" || saved === "week" || saved === "agenda") return saved;
  } catch {
    // Preference is optional.
  }
  return "for-you";
}

export function saveUpcomingDisplayMode(mode: UpcomingDisplayMode): void {
  try {
    profileLocalStorage().setItem(DISPLAY_MODE_STORAGE_KEY, mode);
  } catch {
    // Preference is optional.
  }
}
