"use client";
import { profileLocalStorage, profileStorageEventKey } from "@/lib/storage/profile-storage";

import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import {
  APPEARANCE_CHANGE_EVENT,
  APPEARANCE_RESOLVED_EVENT,
  APPEARANCE_STORAGE_KEY,
  loadAppearance,
  resolvedAppearance,
  saveAppearance,
} from "@/lib/preferences/appearance";

function subscribe(onStoreChange: () => void): () => void {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const onStorage = (event: StorageEvent) => {
    if (profileStorageEventKey(event.key) === APPEARANCE_STORAGE_KEY) onStoreChange();
  };

  window.addEventListener(APPEARANCE_CHANGE_EVENT, onStoreChange);
  window.addEventListener(APPEARANCE_RESOLVED_EVENT, onStoreChange);
  window.addEventListener("storage", onStorage);
  media.addEventListener("change", onStoreChange);

  return () => {
    window.removeEventListener(APPEARANCE_CHANGE_EVENT, onStoreChange);
    window.removeEventListener(APPEARANCE_RESOLVED_EVENT, onStoreChange);
    window.removeEventListener("storage", onStorage);
    media.removeEventListener("change", onStoreChange);
  };
}

function clientTheme(): "light" | "dark" {
  return resolvedAppearance(
    loadAppearance(profileLocalStorage()),
    window.matchMedia("(prefers-color-scheme: dark)").matches,
  );
}

function serverTheme(): "light" | "dark" {
  return "dark";
}

export function AppearanceQuickToggle() {
  const theme = useSyncExternalStore(subscribe, clientTheme, serverTheme);
  const next = theme === "dark" ? "light" : "dark";
  const Icon = theme === "dark" ? Sun : Moon;

  return (
    <button
      className="sidebar-theme-toggle"
      type="button"
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
      onClick={() => saveAppearance(next)}
    >
      <Icon aria-hidden="true" size={16} strokeWidth={1.9} />
      <span>{next === "light" ? "Light mode" : "Dark mode"}</span>
    </button>
  );
}
