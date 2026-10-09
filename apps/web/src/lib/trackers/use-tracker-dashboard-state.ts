"use client";

import { useEffect, useRef, useState } from "react";
import {
  CLASS_MEETINGS,
  STARTER_TRACKER_IDS,
  cloneTrackerTemplates,
  trackerDayKey,
  type StudyState,
  type Tracker,
  type TrackerState,
} from "@/lib/trackers/tracker-model";
import {
  readStudyState,
  readTrackerState,
  saveStudyState,
  saveTrackerState,
} from "@/lib/trackers/tracker-storage";

interface UndoState {
  label: string;
  trackers: TrackerState;
  study: StudyState;
}

export function useTrackerDashboardState() {
  const [state, setState] = useState<TrackerState>(() => ({ trackers: [], setupComplete: false, version: 2 }));
  const [starterIds, setStarterIds] = useState<string[]>(STARTER_TRACKER_IDS);
  const [studyState, setStudyState] = useState<StudyState>({});
  const [selectedCourseId, setSelectedCourseId] = useState("phys2325");
  const [ready, setReady] = useState(false);
  const [undo, setUndo] = useState<UndoState | null>(null);
  const stateRef = useRef(state);
  const studyStateRef = useRef(studyState);
  const today = trackerDayKey();

  useEffect(() => { stateRef.current = state; }, [state]);
  useEffect(() => { studyStateRef.current = studyState; }, [studyState]);

  useEffect(() => {
    if (!undo) return;
    const timer = window.setTimeout(() => setUndo(null), 6_000);
    return () => window.clearTimeout(timer);
  }, [undo]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setState(readTrackerState());
      setStudyState(readStudyState());
      const firstTodayCourse = CLASS_MEETINGS.find((meeting) => meeting.day === new Date().getDay())?.courseId;
      if (firstTodayCourse) setSelectedCourseId(firstTodayCourse);
      setReady(true);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const refreshTrackers = () => setState(readTrackerState());
    window.addEventListener("lifeos:tracker-updated", refreshTrackers);
    return () => window.removeEventListener("lifeos:tracker-updated", refreshTrackers);
  }, []);

  useEffect(() => {
    if (ready) saveTrackerState(state);
  }, [ready, state]);

  useEffect(() => {
    if (ready) saveStudyState(studyState);
  }, [ready, studyState]);

  function commitTrackers(label: string, update: (current: TrackerState) => TrackerState) {
    const previous = stateRef.current;
    const next = update(previous);
    setUndo({ label, trackers: previous, study: studyStateRef.current });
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
    updateTracker(id, `${tracker?.name ?? "Tracker"} completed`, (item) => ({
      ...item,
      lastDone: today,
      logs: { ...item.logs, [today]: 1 },
    }));
  }

  function changeStudy(courseId: string, delta: number) {
    const previous = studyStateRef.current;
    const todayState = previous[today] ?? {};
    const nextValue = Math.max(0, Math.round(((todayState[courseId] ?? 0) + delta) * 2) / 2);
    const next = { ...previous, [today]: { ...todayState, [courseId]: nextValue } };
    setUndo({ label: "Study time updated", trackers: stateRef.current, study: previous });
    studyStateRef.current = next;
    setStudyState(next);
  }

  function resetToday() {
    setUndo({ label: "Today reset", trackers: stateRef.current, study: studyStateRef.current });
    const nextTrackers = {
      ...stateRef.current,
      trackers: stateRef.current.trackers.map((tracker) => {
        if (!(today in tracker.logs)) return tracker;
        const logs = { ...tracker.logs };
        delete logs[today];
        return { ...tracker, logs };
      }),
    };
    const nextStudy = { ...studyStateRef.current };
    delete nextStudy[today];
    stateRef.current = nextTrackers;
    studyStateRef.current = nextStudy;
    setState(nextTrackers);
    setStudyState(nextStudy);
  }

  function undoLastChange() {
    if (!undo) return;
    stateRef.current = undo.trackers;
    studyStateRef.current = undo.study;
    setState(undo.trackers);
    setStudyState(undo.study);
    setUndo(null);
  }

  function toggleStarter(id: string) {
    setStarterIds((current) => current.includes(id)
      ? current.filter((value) => value !== id)
      : [...current, id]);
  }

  function finishSetup(ids: string[]) {
    setState({ trackers: cloneTrackerTemplates(ids), setupComplete: true, version: 2 });
  }

  return {
    state,
    studyState,
    selectedCourseId,
    setSelectedCourseId,
    ready,
    starterIds,
    undo,
    today,
    commitTrackers,
    setTodayValue,
    markDone,
    changeStudy,
    resetToday,
    undoLastChange,
    toggleStarter,
    finishSetup,
  };
}
