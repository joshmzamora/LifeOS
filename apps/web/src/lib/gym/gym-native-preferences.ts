import { profileLocalStorage } from "@/lib/storage/profile-storage";

const PREFS_KEY = "lifeos.gym.native-prefs.v1";

export type NativeGymPrefs = {
  restAlerts: boolean;
  keepAwake: boolean;
};

const DEFAULT_PREFS: NativeGymPrefs = {
  restAlerts: false,
  keepAwake: true,
};

export function loadNativeGymPrefs(): NativeGymPrefs {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    const parsed = JSON.parse(profileLocalStorage().getItem(PREFS_KEY) ?? "null") as Partial<NativeGymPrefs> | null;
    return {
      restAlerts: false, // Legacy setting retained in stored shape; permission prompts are retired.
      keepAwake: parsed?.keepAwake !== false,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveNativeGymPrefs(preferences: NativeGymPrefs): void {
  try {
    profileLocalStorage().setItem(PREFS_KEY, JSON.stringify(preferences));
  } catch {
    // Preferences are non-critical if storage is unavailable.
  }
}
