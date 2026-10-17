"use client";
import { profileLocalStorage, profileStorageEventKey } from "@/lib/storage/profile-storage";

import { useEffect } from "react";
import {
  APPEARANCE_CHANGE_EVENT,
  APPEARANCE_RESOLVED_EVENT,
  APPEARANCE_STORAGE_KEY,
  applyAppearance,
  loadAppearance,
  type LifeOSAppearance,
} from "@/lib/preferences/appearance";

export function AppearanceController() {
  useEffect(() => {
    const colorScheme = window.matchMedia("(prefers-color-scheme: dark)");

    let previous = document.documentElement.dataset.lifeosTheme;
    const notify = (current: "light" | "dark") => {
      if (current !== previous) {
        previous = current;
        window.dispatchEvent(new Event(APPEARANCE_RESOLVED_EVENT));
      }
    };
    const sync = () => notify(applyAppearance(loadAppearance(profileLocalStorage())));
    const onAppearanceChange = (event: Event) => {
      const detail = (event as CustomEvent<LifeOSAppearance>).detail;
      if (detail) notify(applyAppearance(detail));
      else sync();
    };
    const onStorage = (event: StorageEvent) => {
      if (profileStorageEventKey(event.key) === APPEARANCE_STORAGE_KEY) sync();
    };

    sync();
    colorScheme.addEventListener("change", sync);
    const interval = window.setInterval(sync, 60_000);
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("pageshow", sync);
    window.addEventListener("focus", sync);
    window.addEventListener(APPEARANCE_CHANGE_EVENT, onAppearanceChange);
    window.addEventListener("storage", onStorage);

    return () => {
      colorScheme.removeEventListener("change", sync);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("pageshow", sync);
      window.removeEventListener("focus", sync);
      window.removeEventListener(APPEARANCE_CHANGE_EVENT, onAppearanceChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return null;
}
