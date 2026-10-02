"use client";
import { profileLocalStorage, profileStorageEventKey } from "@/lib/storage/profile-storage";

import { Monitor, Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import {
  APPEARANCE_CHANGE_EVENT,
  APPEARANCE_STORAGE_KEY,
  loadAppearance,
  saveAppearance,
  type LifeOSAppearance,
} from "@/lib/preferences/appearance";
import styles from "./appearance-preference.module.css";

const OPTIONS: Array<{
  value: LifeOSAppearance;
  label: string;
  description: string;
  icon: typeof Monitor;
}> = [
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

  return (
    <div className={styles.grid} role="radiogroup" aria-label="Appearance">
      {OPTIONS.map(({ value, label, description, icon: Icon }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={appearance === value}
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
