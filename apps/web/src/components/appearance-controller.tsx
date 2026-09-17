"use client";

import { useEffect } from "react";
import {
  APPEARANCE_CHANGE_EVENT,
  APPEARANCE_STORAGE_KEY,
  applyAppearance,
  loadAppearance,
  type LifeOSAppearance,
} from "@/lib/preferences/appearance";

const MOBILE_APPEARANCE_QUERY = "(max-width: 720px), (hover: none) and (pointer: coarse)";

export function AppearanceController() {
  useEffect(() => {
    const colorScheme = window.matchMedia("(prefers-color-scheme: dark)");
    const mobile = window.matchMedia(MOBILE_APPEARANCE_QUERY);

    const effectiveAppearance = (preferred: LifeOSAppearance): LifeOSAppearance =>
      mobile.matches ? "system" : preferred;
    const sync = () => applyAppearance(effectiveAppearance(loadAppearance(window.localStorage)));
    const onAppearanceChange = (event: Event) => {
      const detail = (event as CustomEvent<LifeOSAppearance>).detail;
      if (detail) applyAppearance(effectiveAppearance(detail));
      else sync();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === APPEARANCE_STORAGE_KEY) sync();
    };

    sync();
    colorScheme.addEventListener("change", sync);
    mobile.addEventListener("change", sync);
    window.addEventListener(APPEARANCE_CHANGE_EVENT, onAppearanceChange);
    window.addEventListener("storage", onStorage);

    return () => {
      colorScheme.removeEventListener("change", sync);
      mobile.removeEventListener("change", sync);
      window.removeEventListener(APPEARANCE_CHANGE_EVENT, onAppearanceChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return null;
}
