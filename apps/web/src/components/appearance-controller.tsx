"use client";
import { profileLocalStorage, profileStorageEventKey } from "@/lib/storage/profile-storage";

import { useEffect } from "react";
import {
  APPEARANCE_CHANGE_EVENT,
  APPEARANCE_STORAGE_KEY,
  applyAppearance,
  loadAppearance,
  type LifeOSAppearance,
} from "@/lib/preferences/appearance";

export function AppearanceController() {
  useEffect(() => {
    const colorScheme = window.matchMedia("(prefers-color-scheme: dark)");

    const sync = () => applyAppearance(loadAppearance(profileLocalStorage()));
    const onAppearanceChange = (event: Event) => {
      const detail = (event as CustomEvent<LifeOSAppearance>).detail;
      if (detail) applyAppearance(detail);
      else sync();
    };
    const onStorage = (event: StorageEvent) => {
      if (profileStorageEventKey(event.key) === APPEARANCE_STORAGE_KEY) sync();
    };

    sync();
    colorScheme.addEventListener("change", sync);
    window.addEventListener(APPEARANCE_CHANGE_EVENT, onAppearanceChange);
    window.addEventListener("storage", onStorage);

    return () => {
      colorScheme.removeEventListener("change", sync);
      window.removeEventListener(APPEARANCE_CHANGE_EVENT, onAppearanceChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return null;
}
