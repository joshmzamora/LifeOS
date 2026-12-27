import type { LoadSettings } from "./gym-coach";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

const PREFS_KEY = "lifeos.gym.native-prefs.v1";

export const GYM_PREFS_CHANGED = "lifeos:gym-prefs-changed";

function readEquipment(raw: unknown): LoadSettings | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
  const valid: LoadSettings = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!/^(kg|lb):.+/.test(key) || !value) continue;
    const { minimum, step } = value;
    if ([minimum, step].every(n => Number.isFinite(n) && n >= 0 && n <= 10000 && Math.round(n * 100) / 100 === n) && step >= 0.01) {
      valid[key] = { minimum, step };
    }
  }
  return Object.keys(valid).length ? valid : undefined;
}

export type NativeGymPrefs = {
  equipment?: LoadSettings;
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
      equipment: readEquipment(parsed?.equipment),
      restAlerts: false, // Legacy setting retained in stored shape; permission prompts are retired.
      keepAwake: parsed?.keepAwake !== false,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveNativeGymPrefs(preferences: NativeGymPrefs): boolean {
  try {
    const storage = profileLocalStorage();
    const raw = JSON.stringify(preferences);
    if (storage.getItem(PREFS_KEY) === raw) return true;
    storage.setItem(PREFS_KEY, raw);
    window.dispatchEvent(new Event(GYM_PREFS_CHANGED));
    return true;
  } catch {
    return false;
  }
}

// The way through a busy gym belongs to this device. Never put navigation in
// the synced workout or let an old bookmark change the order of exercises.
const PLACE_KEY = "lifeos.gym.place.v1";
type Place = { exerciseId: string; setId: string };
type Session = Pick<import("./gym-model").ActiveGymWorkout, "id" | "exercises">;

export function readWorkoutPlace(active: Session): { stop: Place | null; later: string[] } {
  const empty = { stop: null, later: [] };
  try {
    const raw = profileLocalStorage().getItem(PLACE_KEY);
    if (!raw) return empty;
    const saved = JSON.parse(raw);
    if (saved?.id !== active.id) return empty;
    const open = active.exercises.filter(item => item.sets.some(set => !set.completed));
    const exercise = open.find(item => item.id === saved.stop?.exerciseId);
    const set = exercise?.sets.find(item => item.id === saved.stop?.setId && !item.completed)
      ?? exercise?.sets.find(item => !item.completed);
    const later = Array.isArray(saved.later) ? saved.later.filter((id: unknown) =>
      typeof id === "string" && id !== exercise?.id && open.some(item => item.id === id)) : [];
    return { stop: exercise && set ? { exerciseId: exercise.id, setId: set.id } : null, later };
  } catch { return empty; }
}

export function saveWorkoutPlace(id: string, stop: Place | null, later: string[]) {
  try {
    profileLocalStorage().setItem(PLACE_KEY, JSON.stringify({ id, stop, later }));
  } catch { /* A full phone must still allow normal workout controls. */ }
}
