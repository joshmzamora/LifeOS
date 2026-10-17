"use client";
import { profileLocalStorage, profileStorageEventKey } from "@/lib/storage/profile-storage";

import { Clock3, Monitor, Moon, Sun } from "lucide-react";
import { useSyncExternalStore, type KeyboardEvent } from "react";
import {
  APPEARANCE_CHANGE_EVENT,
  APPEARANCE_STORAGE_KEY,
  loadAppearance,
  saveAppearance,
  type LifeOSAppearance,
} from "@/lib/preferences/appearance";
import { appearancePreferenceStyles as styles } from "@/components/lifeos-style-classes";

const OPTIONS: Array<{
  value: LifeOSAppearance;
  label: string;
  description: string;
  icon: typeof Monitor;
}> = [
  { value: "sunset", label: "Auto", description: "Dallas sunrise and sunset", icon: Clock3 },
  { value: "system", label: "System", description: "Match this device", icon: Monitor },
  { value: "light", label: "Light", description: "Always use light mode", icon: Sun },
  { value: "dark", label: "Dark", description: "Always use dark mode", icon: Moon },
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
    <div className={styles.grid} role="radiogroup" aria-label="Appearance" onKeyDown={handleKeys}>
      {OPTIONS.map(({ value, label, description, icon: Icon }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={appearance === value}
          tabIndex={appearance === value ? 0 : -1}
          data-selected={appearance === value}
          onClick={() => choose(value)}
        >
          <span className={styles.icon}><Icon aria-hidden="true" size={18} /></span>
          <span className={styles.copy}>
            <strong>{label}</strong>
            <small>{description}</small>
          </span>
          <span className={styles.check} aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}
