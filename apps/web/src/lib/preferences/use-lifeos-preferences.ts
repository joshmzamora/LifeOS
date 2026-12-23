"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { PERSONAL_STATE_APPLIED_EVENT } from "@/lib/preferences/personal-state-events";
import {
  DEFAULT_PREFERENCES,
  PREFERENCES_STORAGE_KEY,
  loadPreferences,
  normalizePreferences,
  savePreferences,
  withLook,
  type LifeOSPreferences,
} from "@/lib/preferences/preferences";
import {
  profileLocalStorage,
  profileStorageEventKey,
} from "@/lib/storage/profile-storage";

const PreferencesContext = createContext<LifeOSPreferences>(DEFAULT_PREFERENCES);
/** The app shell owns the state; screens read it here instead of loading their own copy. */
export const PreferencesProvider = PreferencesContext.Provider;
export function usePreferences(): LifeOSPreferences {
  return useContext(PreferencesContext);
}

export function useLifeOSPreferences() {
  const [preferences, setPreferences] = useState<LifeOSPreferences>(DEFAULT_PREFERENCES);
  const [preferencesReady, setPreferencesReady] = useState(false);

  useEffect(() => {
    const onRemotePreferences = (event: Event) => {
      const detail = (event as CustomEvent<{ namespace: string; payload: unknown }>).detail;
      if (detail?.namespace === "preferences") setPreferences(normalizePreferences(withLook(detail.payload)));
    };
    const onStorage = (event: StorageEvent) => {
      if (profileStorageEventKey(event.key) === PREFERENCES_STORAGE_KEY) {
        setPreferences(loadPreferences(profileLocalStorage()));
      }
    };

    window.addEventListener(PERSONAL_STATE_APPLIED_EVENT, onRemotePreferences);
    window.addEventListener("storage", onStorage);
    const frame = window.requestAnimationFrame(() => {
      setPreferences(loadPreferences(profileLocalStorage()));
      setPreferencesReady(true);
    });

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener(PERSONAL_STATE_APPLIED_EVENT, onRemotePreferences);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const updatePreferences = useCallback((patch: Partial<LifeOSPreferences>) => {
    setPreferences((current) => {
      const next = normalizePreferences({ ...current, ...patch });
      savePreferences(profileLocalStorage(), next);
      return next;
    });
  }, []);

  return { preferences, preferencesReady, updatePreferences };
}
