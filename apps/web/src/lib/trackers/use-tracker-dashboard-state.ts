"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  STARTER_TRACKER_IDS,
  cloneTrackerTemplates,
  completeTrackerOnDay,
  clearTrackerDay,
  type Tracker,
  type TrackerState,
} from "@/lib/trackers/tracker-model";
import {
  readTrackerState,
  saveTrackerState,
} from "@/lib/trackers/tracker-storage";
import { useLocalDay } from "@/lib/dates/use-local-day";

interface UndoState {
  label: string;
  trackers: TrackerState;
}

export function useTrackerDashboardState() {
  const [state, setState] = useState<TrackerState>(() => ({ trackers: [], setupComplete: false, version: 2 }));
  const [starterIds, setStarterIds] = useState<string[]>(STARTER_TRACKER_IDS);
  const [ready, setReady] = useState(false);
  const [undo, setUndo] = useState<UndoState | null>(null);
  const stateRef = useRef(state);
  // React Activity re-runs every effect when a hidden Track screen returns. Only
  // write state changed here, or the retained copy would replace newer saved data.
  const storedState = useRef(state);
  const today = useLocalDay();

  useEffect(() => { stateRef.current = state; }, [state]);

  useEffect(() => {
    if (!undo) return;
    const timer = window.setTimeout(() => setUndo(null), 6_000);
    return () => window.clearTimeout(timer);
  }, [undo]);

  const loadTrackers = useCallback(() => {
    storedState.current = readTrackerState();
    setState(storedState.current);
  }, []);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      loadTrackers();
      setReady(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [loadTrackers]);

  useEffect(() => {
    window.addEventListener("lifeos:tracker-updated", loadTrackers);
    return () => window.removeEventListener("lifeos:tracker-updated", loadTrackers);
  }, [loadTrackers]);

  useEffect(() => {
    if (!ready || state === storedState.current) return;
    saveTrackerState(state);
    storedState.current = state;
  }, [ready, state]);

  function commitTrackers(label: string, update: (current: TrackerState) => TrackerState) {
    const previous = stateRef.current;
    const next = update(previous);
    setUndo({ label, trackers: previous });
    stateRef.current = next;
    setState(next);
  }

  function updateTracker(id: string, label: string, update: (tracker: Tracker) => Tracker) {
    commitTrackers(label, (current) => ({
      ...current,
      trackers: current.trackers.map((tracker) => tracker.id === id ? update(tracker) : tracker),
    }));
  }

  function setTodayValue(id: string, value: number) {
    const tracker = stateRef.current.trackers.find((item) => item.id === id);
    updateTracker(id, `${tracker?.name ?? "Tracker"} updated`, (item) => ({
      ...item,
      logs: { ...item.logs, [today]: Math.max(0, value) },
    }));
  }

  function markDone(id: string) {
    const tracker = stateRef.current.trackers.find((item) => item.id === id);
    updateTracker(id, `${tracker?.name ?? "Tracker"} completed`, (item) => completeTrackerOnDay(item, today));
  }

  function resetToday() {
    setUndo({ label: "Today reset", trackers: stateRef.current });
    const nextTrackers = {
      ...stateRef.current,
      trackers: stateRef.current.trackers.map((tracker) => clearTrackerDay(tracker, today)),
    };
    stateRef.current = nextTrackers;
    setState(nextTrackers);
  }

  function undoLastChange() {
    if (!undo) return;
    stateRef.current = undo.trackers;
    setState(undo.trackers);
    setUndo(null);
  }

  function toggleStarter(id: string) {
    setStarterIds((current) => current.includes(id)
      ? current.filter((value) => value !== id)
      : [...current, id]);
  }

  function finishSetup(ids: string[]) {
    // Finishing a workout can log Gym before Track is set up.
    const logged = new Map(stateRef.current.trackers.map((tracker) => [tracker.id, tracker]));
    setState({
      trackers: cloneTrackerTemplates(ids).map((tracker) => logged.get(tracker.id) ?? tracker),
      setupComplete: true,
      version: 2,
    });
  }

  return {
    state,
    ready,
    starterIds,
    undo,
    today,
    commitTrackers,
    setTodayValue,
    markDone,
    resetToday,
    undoLastChange,
    toggleStarter,
    finishSetup,
  };
}
