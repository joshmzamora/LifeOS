"use client";
import { profileLocalStorage, profileStorageEventKey } from "@/lib/storage/profile-storage";

import { useSyncExternalStore, type KeyboardEvent } from "react";
import {
  APPEARANCE_CHANGE_EVENT,
  APPEARANCE_STORAGE_KEY,
  loadAppearance,
  saveAppearance,
  type LifeOSAppearance,
} from "@/lib/preferences/appearance";

const OPTIONS: Array<{ value: LifeOSAppearance; label: string }> = [
  { value: "sunset", label: "Auto" },
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

function subscribeToAppearance(onStoreChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (profileStorageEventKey(event.key) === APPEARANCE_STORAGE_KEY) onStoreChange();
  };
  window.addEventListener(APPEARANCE_CHANGE_EVENT, onStoreChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(APPEARANCE_CHANGE_EVENT, onStoreChange);
    window.removeEventListener("storage", onStorage);
  };
}

function clientAppearance(): LifeOSAppearance {
  return loadAppearance(profileLocalStorage());
}

function serverAppearance(): LifeOSAppearance {
  return "system";
}

export function AppearancePreference() {
  const appearance = useSyncExternalStore(subscribeToAppearance, clientAppearance, serverAppearance);

  function choose(next: LifeOSAppearance) {
    saveAppearance(next);
  }

  function handleKeys(event: KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const current = OPTIONS.findIndex((option) => option.value === appearance);
    const index = event.key === "Home" ? 0 : event.key === "End" ? OPTIONS.length - 1
      : (current + (["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 1) + OPTIONS.length) % OPTIONS.length;
    choose(OPTIONS[index].value);
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')[index]?.focus();
  }

  return (
    <div className="lifeos-segmented" role="radiogroup" aria-label="Appearance" onKeyDown={handleKeys}>
      {OPTIONS.map(({ value, label }) => (
        <button key={value} type="button" role="radio" aria-checked={appearance === value} tabIndex={appearance === value ? 0 : -1}
          data-active={appearance === value} title={value === "sunset" ? "Light and dark with the Dallas sun" : undefined} onClick={() => choose(value)}>{label}</button>
      ))}
    </div>
  );
}
