"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  STARTER_TRACKER_IDS,
  cloneTrackerTemplates,
  completeTrackerOnDay,
  clearTrackerDay,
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
import { useLocalDay } from "@/lib/dates/use-local-day";
import { browserActiveProfileId } from "@/lib/personalization/profile-access";
import { studyScheduleFor } from "@/lib/trackers/study-schedule";

interface UndoState {
  label: string;
  trackers: TrackerState;
  study: StudyState;
}

export function useTrackerDashboardState() {
  const [state, setState] = useState<TrackerState>(() => ({ trackers: [], setupComplete: false, version: 2 }));
  const [starterIds, setStarterIds] = useState<string[]>(STARTER_TRACKER_IDS);
  const [studyState, setStudyState] = useState<StudyState>({});
  const [schedule] = useState(() => studyScheduleFor(browserActiveProfileId()));
  const [selectedCourseId, setSelectedCourseId] = useState(schedule.courses[0]?.id ?? "");
  const [ready, setReady] = useState(false);
  const [undo, setUndo] = useState<UndoState | null>(null);
  const stateRef = useRef(state);
  const studyStateRef = useRef(studyState);
  // React Activity re-runs every effect when a hidden Track screen returns. Only
  // write state changed here, or the retained copy would replace newer saved data.
  const storedState = useRef(state);
  const storedStudy = useRef(studyState);
  const today = useLocalDay();

  useEffect(() => { stateRef.current = state; }, [state]);
  useEffect(() => { studyStateRef.current = studyState; }, [studyState]);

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
      storedStudy.current = readStudyState();
      setStudyState(storedStudy.current);
      const firstTodayCourse = schedule.meetings.find((meeting) => meeting.day === new Date().getDay())?.courseId;
      if (firstTodayCourse) setSelectedCourseId(firstTodayCourse);
      setReady(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [loadTrackers, schedule]);

  useEffect(() => {
    window.addEventListener("lifeos:tracker-updated", loadTrackers);
    return () => window.removeEventListener("lifeos:tracker-updated", loadTrackers);
  }, [loadTrackers]);

  useEffect(() => {
    if (!ready || state === storedState.current) return;
    saveTrackerState(state);
    storedState.current = state;
  }, [ready, state]);

  useEffect(() => {
    if (!ready || studyState === storedStudy.current) return;
    saveStudyState(studyState);
    storedStudy.current = studyState;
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
    updateTracker(id, `${tracker?.name ?? "Tracker"} completed`, (item) => completeTrackerOnDay(item, today));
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
      trackers: stateRef.current.trackers.map((tracker) => clearTrackerDay(tracker, today)),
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
    studyState,
    schedule,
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
