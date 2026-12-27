"use client";

import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import {
  allGymExercises,
  announceGymSaved,
  createQuickWorkout,
  createWorkoutFromRoutine,
  distanceMeters,
  GYM_STORAGE_KEY,
  gymSaveMark,
  gymSnapshotIsCurrent,
  loadGymState,
  mergeLateGymEdits,
  resumeGymDraft,
  saveGymState,
  type ActiveGymWorkout,
  type GymState,
} from "@/lib/gym/gym-model";
import { withPlan } from "@/lib/gym/gym-coach";
import { profileStorageEventKey } from "@/lib/storage/profile-storage";
import { PERSONAL_STATE_APPLIED_EVENT } from "@/lib/preferences/personal-state-events";
import {
  saveNativeGymPrefs,
  type NativeGymPrefs,
} from "@/lib/gym/gym-native-preferences";
import { millisecondsUntilWorkoutMinuteChange, previousRoutineLog } from "@/lib/gym/gym-surface-helpers";
import { OPEN_GYM_EVENT, takePendingGymOpen, type GymOpenRequest } from "@/lib/gym/gym-open-request";
import type { GymView } from "@/components/gym-dashboard-views";

const CLOSE_GYM_EVENT = "lifeos:close-gym";

type WakeLockSentinelLike = {
  released: boolean;
  addEventListener?: (type: "release", listener: () => void, options: { once: true }) => void;
  release: () => Promise<void>;
};

type NavigatorWithWakeLock = Navigator & {
  wakeLock?: {
    request: (type: "screen") => Promise<WakeLockSentinelLike>;
  };
};

interface UseGymRuntimeInput {
  state: GymState;
  prefs: NativeGymPrefs;
  open: boolean;
  locationAutoOpenEnabled: boolean;
  setState: Dispatch<SetStateAction<GymState>>;
  setOpen: Dispatch<SetStateAction<boolean>>;
  setView: Dispatch<SetStateAction<GymView>>;
  setEditingRoutineId: Dispatch<SetStateAction<string | null>>;
}

export function useGymRuntime({
  state,
  prefs,
  open,
  locationAutoOpenEnabled,
  setState,
  setOpen,
  setView,
  setEditingRoutineId,
}: UseGymRuntimeInput) {
  const [clock, setClock] = useState(() => Date.now());
  const [atGym, setAtGym] = useState(false);
  const [wakeStatus, setWakeStatus] = useState<"Requesting" | "Active" | "Unavailable" | "Paused">("Requesting");
  const [wakeAttempt, setWakeAttempt] = useState(0);
  const [saveFailed, setSaveFailed] = useState(false);
  // The state object browser storage already holds, and the one on screen.
  const persistedStateRef = useRef(state);
  const currentStateRef = useRef(state);
  /** Which save of browser storage that was, also for loaded states not on screen yet. */
  const persistedMarkRef = useRef<string | null>(null);
  const loadedMarksRef = useRef(new WeakMap<GymState, string>());
  const saveFailedRef = useRef(false);
  const active: ActiveGymWorkout | null = state.activeWorkout;

  useEffect(() => {
    // A mounted surface may start from a fallback while cloud hydration is
    // pending. Only persist actual changes, never that startup fallback. React
    // Activity also reruns this on reveal, when storage may hold newer data.
    currentStateRef.current = state;
    persistedMarkRef.current ??= gymSaveMark();
    const loadedMark = loadedMarksRef.current.get(state);
    if (loadedMark) {
      persistedStateRef.current = state;
      persistedMarkRef.current = loadedMark;
    }
    if (state === persistedStateRef.current) return;
    // Another tab, or a cloud copy that arrived while saving failed, saved something this
    // screen never showed. Add this screen's edits to it instead of replacing it.
    const next = gymSaveMark() === persistedMarkRef.current ? state
      : mergeLateGymEdits(loadGymState(), persistedStateRef.current, state);
    const saved = saveGymState(next);
    if (saved) {
      persistedStateRef.current = next;
      persistedMarkRef.current = gymSaveMark();
      if (next !== state) setState(next);
    }
    saveFailedRef.current = !saved;
    setSaveFailed(!saved);
    if (saved) announceGymSaved(next);
  }, [setState, state]);

  // Personal-state sync already hydrates gym snapshots from the workspace
  // Durable Object. Keep this mounted workout surface aligned with that
  // hydration instead of writing a stale in-memory snapshot back to storage.
  useEffect(() => {
    const adoptStored = () => {
      // Cloud refresh, another tab and Activity reveal all share this guard.
      if (saveFailedRef.current) return;
      if (currentStateRef.current === persistedStateRef.current && gymSnapshotIsCurrent(currentStateRef.current)) {
        persistedMarkRef.current = gymSaveMark();
        return;
      }
      const hydrated = loadGymState();
      if (JSON.stringify(currentStateRef.current) === JSON.stringify(hydrated)) {
        if (currentStateRef.current === persistedStateRef.current) persistedMarkRef.current = gymSaveMark();
        return;
      }
      // Storage already holds this exact data. Writing it back could undo an
      // edit another tab made in the meantime.
      loadedMarksRef.current.set(hydrated, gymSaveMark());
      const shown = persistedStateRef.current;
      // An edit of the last moment is not saved yet. Keep it on top.
      setState((current) => current === shown ? hydrated : mergeLateGymEdits(hydrated, shown, current));
      announceGymSaved(hydrated);
    };
    const onApplied = (event: Event) => {
      const detail = (event as CustomEvent<{ namespace?: string }>).detail;
      if (detail?.namespace === "gym") adoptStored();
    };
    const onStorage = (event: StorageEvent) => {
      if (profileStorageEventKey(event.key) === GYM_STORAGE_KEY) adoptStored();
    };
    // A retained Gym screen hears neither event while another tab is showing.
    adoptStored();
    window.addEventListener(PERSONAL_STATE_APPLIED_EVENT, onApplied);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(PERSONAL_STATE_APPLIED_EVENT, onApplied);
      window.removeEventListener("storage", onStorage);
    };
  }, [setState]);

  useEffect(() => {
    saveNativeGymPrefs(prefs);
  }, [prefs]);

  useEffect(() => {
    const openGym = (event: Event) => {
      // Clear a queued request when the listener is already mounted.
      takePendingGymOpen();
      // After a failed save the screen, not storage, has the latest sets.
      const current = currentStateRef.current;
      let nextState = saveFailedRef.current ? { ...current }
        : current === persistedStateRef.current && gymSnapshotIsCurrent(current) ? current : loadGymState();
      if (!saveFailedRef.current) {
        persistedStateRef.current = nextState;
        persistedMarkRef.current = gymSaveMark();
        loadedMarksRef.current.set(nextState, persistedMarkRef.current);
      }
      const { routineId, draftId, view = "workout", editRoutineId, quick } = (event as CustomEvent<GymOpenRequest>).detail ?? {};
      const requestedRoutine = routineId
        ? nextState.routines.find((routine) => routine.id === routineId)
        : undefined;
      if (requestedRoutine && !nextState.activeWorkout) {
        const workout = createWorkoutFromRoutine(
          requestedRoutine,
          nextState,
          previousRoutineLog(nextState, requestedRoutine.id),
        );
        nextState = { ...nextState, activeWorkout: withPlan(workout, nextState.history, nextState.unit, allGymExercises(nextState), prefs.equipment) };
      }
      if (quick && !nextState.activeWorkout) nextState = { ...nextState, activeWorkout: createQuickWorkout() };
      if (draftId) nextState = resumeGymDraft(nextState, draftId);
      // An unchanged state is the object just loaded, so reading history never writes the archive back.
      setState(nextState);
      setOpen(true);
      setEditingRoutineId(editRoutineId ?? null);
      setView(editRoutineId ? "routines" : view);
    };

    const closeGym = () => setOpen(false);
    window.addEventListener(OPEN_GYM_EVENT, openGym);
    window.addEventListener(CLOSE_GYM_EVENT, closeGym);
    const queued = takePendingGymOpen();
    if (queued) openGym(new CustomEvent(OPEN_GYM_EVENT, { detail: queued }));
    return () => {
      window.removeEventListener(OPEN_GYM_EVENT, openGym);
      window.removeEventListener(CLOSE_GYM_EVENT, closeGym);
    };
  }, [prefs.equipment, setEditingRoutineId, setOpen, setState, setView]);

  const activeWorkoutId = active?.id;
  const activeStartedAt = active?.startedAt;
  useEffect(() => {
    if (!open || !activeWorkoutId) return;
    // The only consumer renders a rounded minute label. Align to its actual
    // transition instead of rerendering every exercise card once per second.
    let timer = 0;
    const schedule = () => {
      timer = window.setTimeout(() => {
        if (document.visibilityState === "visible") setClock(Date.now());
        schedule();
      }, millisecondsUntilWorkoutMinuteChange(activeStartedAt ?? "", Date.now()));
    };
    schedule();
    const onVisibility = () => {
      if (document.visibilityState === "visible") setClock(Date.now());
    };
    // No timer ran while Gym was closed, so the last reading can be hours old.
    const reopened = window.setTimeout(onVisibility, 0);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(reopened);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [open, activeWorkoutId, activeStartedAt]);

  useEffect(() => {
    if (!open || !activeWorkoutId || !prefs.keepAwake) return;
    // Keep ownership within this effect so an obsolete request can never
    // overwrite a newer workout's lock. Set edits do not restart the effect.
    let disposed = false;
    let pending = false;
    let current: WakeLockSentinelLike | null = null;
    let away = false;
    const releaseWakeLock = async () => {
      const lock = current;
      current = null;
      if (lock && !lock.released) {
        try {
          await lock.release();
        } catch {
          // Browser may release it automatically when backgrounded.
        }
      }
    };

    const requestWakeLock = async () => {
      if (disposed || away || pending || document.visibilityState !== "visible") return;
      if (current && !current.released) return;
      const wakeLock = (navigator as NavigatorWithWakeLock).wakeLock;
      if (!wakeLock) { setWakeStatus("Unavailable"); return; }
      setWakeStatus("Requesting");
      pending = true;
      try {
        const lock = await wakeLock.request("screen");
        if (disposed || away || document.visibilityState !== "visible") {
          // Do not hold the request gate while release settles: the page may
          // become visible again and need a new lock in the meantime.
          void lock.release().catch(() => undefined);
        } else {
          current = lock;
          setWakeStatus(lock.released ? "Paused" : "Active");
          lock.addEventListener?.("release", () => {
            if (disposed || current !== lock) return;
            current = null;
            setWakeStatus("Paused");
          }, { once: true });
        }
      } catch {
        if (!disposed) setWakeStatus("Paused");
      } finally {
        pending = false;
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") void requestWakeLock();
      else void releaseWakeLock();
    };

    const hide = () => { away = true; void releaseWakeLock(); };
    const show = () => { away = false; onVisibility(); };
    void requestWakeLock();
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", show);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      disposed = true;
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", show);
      document.removeEventListener("visibilitychange", onVisibility);
      void releaseWakeLock();
    };
  }, [activeWorkoutId, open, prefs.keepAwake, wakeAttempt]);

  useEffect(() => {
    const location = state.location;
    if (!locationAutoOpenEnabled || !location?.autoOpen || !navigator.geolocation) return;

    // Ignore callbacks from an obsolete location request or an effect that
    // has been disabled/reconfigured while geolocation was still pending.
    let active = true;
    let latestRequest = 0;
    const checkLocation = () => {
      if (document.visibilityState !== "visible") return;
      const requestId = ++latestRequest;
      navigator.geolocation.getCurrentPosition((position) => {
        if (!active || requestId !== latestRequest || document.visibilityState !== "visible") return;
        const distance = distanceMeters(position.coords, location);
        const nearby = distance <= location.radiusMeters;
        setAtGym(nearby);
        if (nearby) {
          setOpen(true);
          setView("workout");
        }
      }, () => undefined, {
        enableHighAccuracy: false,
        maximumAge: 5 * 60_000,
        timeout: 8_000,
      });
    };

    const timer = window.setInterval(checkLocation, 3 * 60_000);
    const initial = window.setTimeout(checkLocation, 250);
    const onVisibility = () => {
      if (document.visibilityState === "visible") checkLocation();
    };
    window.addEventListener("focus", checkLocation);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      active = false;
      latestRequest++;
      window.clearInterval(timer);
      window.clearTimeout(initial);
      window.removeEventListener("focus", checkLocation);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [locationAutoOpenEnabled, setOpen, setView, state.location]);

  return { clock, atGym, setAtGym, saveFailed, wakeStatus, retryWake: () => setWakeAttempt(n => n + 1), refreshClock: () => setClock(Date.now()) };
}
