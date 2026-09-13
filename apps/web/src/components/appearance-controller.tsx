"use client";

import { useLayoutEffect } from "react";
import {
  APPEARANCE_CHANGE_EVENT,
  APPEARANCE_STORAGE_KEY,
  applyAppearance,
  loadAppearance,
  type LifeOSAppearance,
} from "@/lib/preferences/appearance";

export function AppearanceController() {
  useLayoutEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");

    const sync = () => applyAppearance(loadAppearance(window.localStorage));
    const onAppearanceChange = (event: Event) => {
      const detail = (event as CustomEvent<LifeOSAppearance>).detail;
      if (detail) applyAppearance(detail);
      else sync();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === APPEARANCE_STORAGE_KEY) sync();
    };

    sync();
    media.addEventListener("change", sync);
    window.addEventListener(APPEARANCE_CHANGE_EVENT, onAppearanceChange);
    window.addEventListener("storage", onStorage);

    return () => {
      media.removeEventListener("change", sync);
      window.removeEventListener(APPEARANCE_CHANGE_EVENT, onAppearanceChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return null;
}
