"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import {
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

export function AppearancePreference() {
  const [appearance, setAppearance] = useState<LifeOSAppearance>("system");

  useEffect(() => {
    setAppearance(loadAppearance(window.localStorage));
  }, []);

  function choose(next: LifeOSAppearance) {
    setAppearance(next);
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
