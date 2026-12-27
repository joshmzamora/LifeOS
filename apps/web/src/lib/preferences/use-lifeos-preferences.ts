"use client";

import { createContext, useCallback, useContext, useLayoutEffect, useState } from "react";
import { lookOfIcon } from "@/lib/brand/first-launch";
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

  useLayoutEffect(() => {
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
    // Restore the saved dock in the same commit cycle as the first route.
    // Waiting a frame here mounts the destination with the wrong layout first.
    const restore = () => {
      const storage = profileLocalStorage();
      const saved = loadPreferences(storage);
      const look = lookOfIcon(window.localStorage, storage);
      const next = look ? { ...saved, ...look } : saved;
      if (look) savePreferences(storage, next);
      setPreferences(next);
      setPreferencesReady(true);
    };
    restore();

    return () => {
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
