"use client";

import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import {
  createWorkoutFromRoutine,
  distanceMeters,
  loadGymState,
  saveGymState,
  type ActiveGymWorkout,
  type GymState,
} from "@/lib/gym/gym-model";
import { PERSONAL_STATE_APPLIED_EVENT } from "@/lib/preferences/personal-state-events";
import {
  saveNativeGymPrefs,
  type NativeGymPrefs,
} from "@/lib/gym/gym-native-preferences";
import { previousRoutineLog } from "@/lib/gym/gym-surface-helpers";
import type { GymView } from "@/components/gym-dashboard-views";

const OPEN_GYM_EVENT = "lifeos:open-gym";
const CLOSE_GYM_EVENT = "lifeos:close-gym";
const GYM_UPDATED_EVENT = "lifeos:gym-updated";

type WakeLockSentinelLike = {
  released: boolean;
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
}

export function useGymRuntime({
  state,
  prefs,
  open,
  locationAutoOpenEnabled,
  setState,
  setOpen,
  setView,
}: UseGymRuntimeInput) {
  const [clock, setClock] = useState(() => Date.now());
  const [atGym, setAtGym] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const initialStateRef = useRef(state);
  const notifiedRestEnd = useRef<number | null>(null);
  const active: ActiveGymWorkout | null = state.activeWorkout;

  useEffect(() => {
    // A mounted surface may start from a fallback while cloud hydration is
    // pending. Only persist actual changes, never that startup fallback.
    if (state === initialStateRef.current) return;
    const saved = saveGymState(state);
    setSaveFailed(!saved);
    if (saved) window.dispatchEvent(new Event(GYM_UPDATED_EVENT));
  }, [state]);

  // Personal-state sync already hydrates gym snapshots from the workspace
  // Durable Object. Keep this mounted workout surface aligned with that
  // hydration instead of writing a stale in-memory snapshot back to storage.
  useEffect(() => {
    const onApplied = (event: Event) => {
      const detail = (event as CustomEvent<{ namespace?: string }>).detail;
      if (detail?.namespace !== "gym") return;
      const hydrated = loadGymState();
      setState((current) => JSON.stringify(current) === JSON.stringify(hydrated) ? current : hydrated);
    };
    window.addEventListener(PERSONAL_STATE_APPLIED_EVENT, onApplied);
    return () => window.removeEventListener(PERSONAL_STATE_APPLIED_EVENT, onApplied);
  }, [setState]);

  useEffect(() => {
    saveNativeGymPrefs(prefs);
  }, [prefs]);

  useEffect(() => {
    const openGym = (event: Event) => {
      const nextState = loadGymState();
      const routineId = (event as CustomEvent<{ routineId?: string }>).detail?.routineId;
      const requestedRoutine = routineId
        ? nextState.routines.find((routine) => routine.id === routineId)
        : undefined;
      if (requestedRoutine && !nextState.activeWorkout) {
        nextState.activeWorkout = createWorkoutFromRoutine(
          requestedRoutine,
          nextState,
          previousRoutineLog(nextState, requestedRoutine.id),
        );
      }
      setState(nextState);
      setOpen(true);
      setView("workout");
    };

    const closeGym = () => setOpen(false);
    window.addEventListener(OPEN_GYM_EVENT, openGym);
    window.addEventListener(CLOSE_GYM_EVENT, closeGym);
    return () => {
      window.removeEventListener(OPEN_GYM_EVENT, openGym);
      window.removeEventListener(CLOSE_GYM_EVENT, closeGym);
    };
  }, [setOpen, setState, setView]);

  const activeWorkoutId = active?.id;
  useEffect(() => {
    if (!open || !activeWorkoutId) return;
    setClock(Date.now());
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") setClock(Date.now());
    }, 1_000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") setClock(Date.now());
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [open, activeWorkoutId]);

  useEffect(() => {
    const restEndsAt = active?.restEndsAt;
    if (!restEndsAt || restEndsAt > clock || notifiedRestEnd.current === restEndsAt) return;
    notifiedRestEnd.current = restEndsAt;
    navigator.vibrate?.([140, 60, 140]);
    // Rest feedback stays in-app; no OS notification permission prompts.
  }, [active?.restEndsAt, clock]);

  useEffect(() => {
    const releaseWakeLock = async () => {
      const current = wakeLockRef.current;
      wakeLockRef.current = null;
      if (current && !current.released) {
        try {
          await current.release();
        } catch {
          // Browser may release it automatically when backgrounded.
        }
      }
    };

    const requestWakeLock = async () => {
      if (!open || !active || !prefs.keepAwake || document.visibilityState !== "visible") {
        await releaseWakeLock();
        return;
      }
      if (wakeLockRef.current && !wakeLockRef.current.released) return;
      const wakeLock = (navigator as NavigatorWithWakeLock).wakeLock;
      if (!wakeLock) return;
      try {
        wakeLockRef.current = await wakeLock.request("screen");
      } catch {
        // Unsupported or blocked wake lock should never interrupt logging.
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") void requestWakeLock();
      else void releaseWakeLock();
    };

    void requestWakeLock();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      void releaseWakeLock();
    };
  }, [active, open, prefs.keepAwake]);

  useEffect(() => {
    const location = state.location;
    if (!locationAutoOpenEnabled || !location?.autoOpen || !navigator.geolocation) return;

    const checkLocation = () => {
      if (document.visibilityState !== "visible") return;
      navigator.geolocation.getCurrentPosition((position) => {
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
      window.clearInterval(timer);
      window.clearTimeout(initial);
      window.removeEventListener("focus", checkLocation);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [locationAutoOpenEnabled, setOpen, setView, state.location]);

  return { clock, atGym, setAtGym, saveFailed, refreshClock: () => setClock(Date.now()) };
}
