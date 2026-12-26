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
