import { profileLocalStorage } from "@/lib/storage/profile-storage";
import {
  DEFAULT_TRACKERS,
  type TrackerState,
} from "@/lib/trackers/tracker-model";

const STORAGE_KEY = "lifeos.trackers.v1";

export function readTrackerState(): TrackerState {
  if (typeof window === "undefined") return { trackers: [], setupComplete: false, version: 2 };
  try {
    const raw = profileLocalStorage().getItem(STORAGE_KEY);
    if (!raw) return { trackers: [], setupComplete: false, version: 2 };
    const parsed = JSON.parse(raw) as Partial<TrackerState>;
    if (!Array.isArray(parsed.trackers)) return { trackers: [], setupComplete: false, version: 2 };
    const defaultsById = new Map(DEFAULT_TRACKERS.map((tracker) => [tracker.id, tracker]));
    const saved = parsed.trackers
      .filter((tracker) => tracker.id !== "study")
      .map((tracker) => ({
        ...defaultsById.get(tracker.id),
        ...tracker,
        logs: tracker.logs && typeof tracker.logs === "object" ? tracker.logs : {},
      }));
    return { trackers: saved, setupComplete: parsed.setupComplete ?? true, version: 2 };
  } catch {
    return { trackers: [], setupComplete: false, version: 2 };
  }
}

export function saveTrackerState(state: TrackerState): void {
  profileLocalStorage().setItem(STORAGE_KEY, JSON.stringify(state));
}

export function markTrackerDoneForDate(trackerId: string, date: string): void {
  const state = readTrackerState();
  const template = DEFAULT_TRACKERS.find((tracker) => tracker.id === trackerId);
  const hasTracker = state.trackers.some((tracker) => tracker.id === trackerId);
  if (!hasTracker && (state.setupComplete || !template)) return;
  const trackers = state.trackers.map((tracker) => (
    tracker.id === trackerId
      ? { ...tracker, logs: { ...tracker.logs, [date]: 1 } }
      : tracker
  ));

  if (!hasTracker && template) {
    trackers.push({ ...template, logs: { [date]: 1 } });
  }

  saveTrackerState({ ...state, trackers });
}

