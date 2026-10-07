"use client";
import { Plus, RotateCcw, Undo2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  completeOutlookCalendarAuthorization,
  disconnectOutlookCalendar,
  fetchSelectedOutlookEvents,
  getOutlookCalendarConnectionState,
  listOutlookCalendars,
  type OutlookCalendarChoice,
  type OutlookCalendarConnectionState,
  type OutlookCalendarEvent,
} from "@/lib/integrations/outlook/outlook-calendar-access";
import {
  STARTER_TRACKER_IDS,
  cloneTrackerTemplates as cloneTemplates,
  hasTrackerLog,
  isDailyTarget,
  recurringDueState,
  targetProgress,
  trackerDayKey as dayKey,
  trackerNeedsAttention as isAttention,
  type StudyState,
  type Tracker,
  type TrackerState,
  type TrackerType,
} from "@/lib/trackers/tracker-model";
import {
  readSelectedCalendars,
  readStudyState,
  readTrackerState,
  saveSelectedCalendars,
  saveStudyState,
  saveTrackerState,
} from "@/lib/trackers/tracker-storage";
import {
  AddTrackerDialog,
  OutlookCalendarDialog,
  TrackerControl,
} from "@/components/tracker-dashboard-controls";
import { TrackerStudyPanel } from "@/components/tracker-study-panel";
import { TrackerGroups, TrackerSetupView } from "@/components/tracker-dashboard-sections";

type UndoState = {
  label: string;
  trackers: TrackerState;
  study: StudyState;
};

interface TrackerDashboardV2Props {
  embedded?: boolean;
  showStudyPanel?: boolean;
  compact?: boolean;
}

export function TrackerDashboardV2({ embedded = false, showStudyPanel = true, compact = false }: TrackerDashboardV2Props = {}) {
  const [state, setState] = useState<TrackerState>(() => ({ trackers: [], setupComplete: false, version: 2 }));
  const [starterIds, setStarterIds] = useState<string[]>(STARTER_TRACKER_IDS);
  const [studyState, setStudyState] = useState<StudyState>({});
  const [selectedCourseId, setSelectedCourseId] = useState("phys2325");
  const [ready, setReady] = useState(false);
  const [filter, setFilter] = useState("Today");
  const [undo, setUndo] = useState<UndoState | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("Life");
  const [type, setType] = useState<TrackerType>("done");
  const [unit, setUnit] = useState("");
  const [goal, setGoal] = useState(1);
  const [intervalDays, setIntervalDays] = useState(7);

  const [outlook, setOutlook] = useState<OutlookCalendarConnectionState>({ configured: false, connected: false });
  const [outlookCalendars, setOutlookCalendars] = useState<OutlookCalendarChoice[]>([]);
  const [selectedCalendarIds, setSelectedCalendarIds] = useState<string[]>([]);
  const [outlookEvents, setOutlookEvents] = useState<OutlookCalendarEvent[]>([]);
  const [outlookOpen, setOutlookOpen] = useState(false);
  const [outlookLoading, setOutlookLoading] = useState(false);
  const [outlookError, setOutlookError] = useState("");

  const today = dayKey();
  const stateRef = useRef(state);
  const studyStateRef = useRef(studyState);

  useEffect(() => { stateRef.current = state; }, [state]);
  useEffect(() => { studyStateRef.current = studyState; }, [studyState]);
  useEffect(() => {
    if (!undo) return;
    const timer = window.setTimeout(() => setUndo(null), 6_000);
    return () => window.clearTimeout(timer);
  }, [undo]);

  const loadOutlookCalendars = useCallback(async () => {
    const connection = getOutlookCalendarConnectionState();
    setOutlook(connection);
    if (!connection.connected) {
      setOutlookCalendars([]);
      setOutlookEvents([]);
      return;
    }
    setOutlookLoading(true);
    setOutlookError("");
    try {
      const calendars = await listOutlookCalendars();
      setOutlookCalendars(calendars);
      setSelectedCalendarIds((current) => current.filter((id) => calendars.some((calendar) => calendar.id === id)));
    } catch (error) {
      setOutlookError(error instanceof Error ? error.message : "Could not read Outlook calendars.");
    } finally {
      setOutlookLoading(false);
    }
  }, []);

  const refreshOutlookEvents = useCallback(async (calendarIds: string[]) => {
    if (calendarIds.length === 0 || !getOutlookCalendarConnectionState().connected) {
      setOutlookEvents([]);
      return;
    }
    setOutlookLoading(true);
    setOutlookError("");
    try {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      const end = new Date(start);
      end.setDate(end.getDate() + 1);
      setOutlookEvents(await fetchSelectedOutlookEvents(calendarIds, start, end));
    } catch (error) {
      setOutlookError(error instanceof Error ? error.message : "Could not refresh Outlook.");
      setOutlook(getOutlookCalendarConnectionState());
    } finally {
      setOutlookLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const boot = async () => {
      setState(readTrackerState());
      setStudyState(readStudyState());
      const savedCalendars = readSelectedCalendars();
      setSelectedCalendarIds(savedCalendars);
      const firstTodayCourse = CLASS_MEETINGS.find((meeting) => meeting.day === new Date().getDay())?.courseId;
      if (firstTodayCourse) setSelectedCourseId(firstTodayCourse);
      setReady(true);

      try {
        const justConnected = await completeOutlookCalendarAuthorization();
        if (cancelled) return;
        setOutlook(getOutlookCalendarConnectionState());
        if (getOutlookCalendarConnectionState().connected) {
          const calendars = await listOutlookCalendars();
          if (cancelled) return;
          setOutlookCalendars(calendars);
          const validSaved = savedCalendars.filter((id) => calendars.some((calendar) => calendar.id === id));
          setSelectedCalendarIds(validSaved);
          if (justConnected) setOutlookOpen(true);
          if (validSaved.length > 0) await refreshOutlookEvents(validSaved);
        }
      } catch (error) {
        if (!cancelled) setOutlookError(error instanceof Error ? error.message : "Outlook connection failed.");
      }
    };
    void boot();
    return () => { cancelled = true; };
  }, [refreshOutlookEvents]);

  useEffect(() => {
    const refreshTrackers = () => setState(readTrackerState());
    window.addEventListener("lifeos:tracker-updated", refreshTrackers);
    return () => window.removeEventListener("lifeos:tracker-updated", refreshTrackers);
  }, []);

  useEffect(() => {
    if (!ready) return;
    saveTrackerState(state);
  }, [ready, state]);

  useEffect(() => {
    if (!ready) return;
    saveStudyState(studyState);
  }, [ready, studyState]);

  useEffect(() => {
    if (!ready) return;
    saveSelectedCalendars(selectedCalendarIds);
    const timer = window.setTimeout(() => void refreshOutlookEvents(selectedCalendarIds), 0);
    return () => window.clearTimeout(timer);
  }, [ready, refreshOutlookEvents, selectedCalendarIds]);

  useEffect(() => {
    if (!ready || selectedCalendarIds.length === 0 || !outlook.connected) return;
    const refresh = () => void refreshOutlookEvents(selectedCalendarIds);
    const interval = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
    };
  }, [outlook.connected, ready, refreshOutlookEvents, selectedCalendarIds]);

  const categories = useMemo(() => Array.from(new Set(state.trackers.map((tracker) => tracker.category))), [state.trackers]);
  const dueById = useMemo(() => new Map(state.trackers
    .filter((tracker) => tracker.type === "lastDone")
    .map((tracker) => [tracker.id, recurringDueState(tracker, new Date(`${today}T12:00:00`))])), [state.trackers, today]);
  const attentionCount = useMemo(() => state.trackers.filter((tracker) => isAttention(tracker, today)).length, [state.trackers, today]);
  const overdueCount = useMemo(() => [...dueById.values()].filter((due) => due.kind === "overdue").length, [dueById]);
  const dailyTrackers = useMemo(() => state.trackers.filter(isDailyTarget), [state.trackers]);
  const completedDaily = useMemo(() => dailyTrackers.filter((tracker) => targetProgress(tracker, today) >= 1).length, [dailyTrackers, today]);
  const recentDays = useMemo(() => Array.from({ length: 7 }, (_, index) => {
    const date = new Date(`${today}T12:00:00`);
    date.setDate(date.getDate() - (6 - index));
    return {
      key: dayKey(date),
      label: date.toLocaleDateString(undefined, { weekday: "narrow" }),
    };
  }), [today]);
  const studyToday = studyState[today] ?? {};
  const studyTotal = Object.values(studyToday).reduce((sum, value) => sum + value, 0);
  const showStudy = showStudyPanel && (filter === "All" || filter === "School");

  const visible = useMemo(() => {
    if (filter === "Today") return state.trackers.filter((tracker) => tracker.type !== "lastDone" || dueById.get(tracker.id)?.kind !== "not-due" || hasTrackerLog(tracker, today));
    if (filter === "All") return state.trackers;
    if (filter === "Needs attention") return state.trackers.filter((tracker) => isAttention(tracker, today));
    if (filter === "Overdue") return state.trackers.filter((tracker) => tracker.type === "lastDone" && dueById.get(tracker.id)?.kind === "overdue");
    return state.trackers.filter((tracker) => tracker.category === filter);
  }, [dueById, filter, state.trackers, today]);

  const grouped = useMemo(() => {
    const map = new Map<string, Tracker[]>();
    visible.forEach((tracker) => map.set(tracker.category, [...(map.get(tracker.category) ?? []), tracker]));
    return Array.from(map.entries());
  }, [visible]);

  function commitTrackers(label: string, update: (current: TrackerState) => TrackerState) {
    const previous = stateRef.current;
    const next = update(previous);
    setUndo({ label, trackers: previous, study: studyStateRef.current });
    stateRef.current = next;
    setState(next);
  }

  function updateTracker(id: string, label: string, update: (tracker: Tracker) => Tracker) {
    commitTrackers(label, (current) => ({ ...current, trackers: current.trackers.map((tracker) => tracker.id === id ? update(tracker) : tracker) }));
  }

  function setTodayValue(id: string, value: number) {
    const tracker = stateRef.current.trackers.find((item) => item.id === id);
    updateTracker(id, `${tracker?.name ?? "Tracker"} updated`, (item) => ({ ...item, logs: { ...item.logs, [today]: Math.max(0, value) } }));
  }

  function markDone(id: string) {
    const tracker = stateRef.current.trackers.find((item) => item.id === id);
    updateTracker(id, `${tracker?.name ?? "Tracker"} completed`, (item) => ({ ...item, lastDone: today, logs: { ...item.logs, [today]: 1 } }));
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

  function addTracker() {
    const trimmed = name.trim();
    if (!trimmed) return;
    const baseId = `custom-${trimmed.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "tracker"}`;
    const existingIds = new Set(stateRef.current.trackers.map((item) => item.id));
    let trackerId = baseId;
    let suffix = 2;
    while (existingIds.has(trackerId)) {
      trackerId = `${baseId}-${suffix}`;
      suffix += 1;
    }
    const tracker: Tracker = {
      id: trackerId,
      name: trimmed,
      category: category.trim() || "Life",
      type,
      logs: {},
      custom: true,
      createdAt: today,
      ...(type === "number" || type === "time" ? { unit: unit.trim() || (type === "time" ? "hr" : "x"), goal: Math.max(0, goal) } : {}),
      ...(type === "lastDone" ? { intervalDays: Math.max(1, Math.round(intervalDays)) } : {}),
    };
    commitTrackers(`${tracker.name} added`, (current) => ({ ...current, trackers: [...current.trackers, tracker] }));
    setName("");
    setType("done");
    setUnit("");
    setGoal(1);
    setIntervalDays(7);
    setAddOpen(false);
  }

  function resetToday() {
    setUndo({ label: "Today reset", trackers: stateRef.current, study: studyStateRef.current });
    const nextTrackers = { ...stateRef.current, trackers: stateRef.current.trackers.map((tracker) => {
      if (!(today in tracker.logs)) return tracker;
      const logs = { ...tracker.logs };
      delete logs[today];
      return { ...tracker, logs };
    }) };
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

  function toggleCalendar(id: string) {
    setSelectedCalendarIds((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  }

  function handleDisconnect() {
    disconnectOutlookCalendar();
    setOutlook(getOutlookCalendarConnectionState());
    setOutlookCalendars([]);
    setSelectedCalendarIds([]);
    setOutlookEvents([]);
    setOutlookError("");
    setOutlookOpen(false);
  }

  const dateLabel = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(new Date());

  function toggleStarter(id: string) {
    setStarterIds((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  }

  function finishSetup(ids: string[]) {
    setState({ trackers: cloneTemplates(ids), setupComplete: true, version: 2 });
  }

  if (!ready || !state.setupComplete) {
    return (
      <TrackerSetupView
        ready={ready}
        embedded={embedded}
        compact={compact}
        starterIds={starterIds}
        onToggleStarter={toggleStarter}
        onFinishSetup={finishSetup}
      />
    );
  }

  return (
    <main className={`tracker-app${embedded ? " tracker-app--embedded" : ""}${compact ? " tracker-app--compact" : ""}`}>
      {!embedded && <header className="tracker-topbar">
        <div className="tracker-brand"><span className="tracker-brand-mark" aria-hidden="true">L</span><span>LifeOS</span><span className="tracker-page-name">Trackers</span></div>
        <button className="tracker-add-button" type="button" onClick={() => setAddOpen(true)}><Plus size={16} aria-hidden="true" /><span>Add tracker</span></button>
      </header>}

      <div className="tracker-page">
        <section className="tracker-heading">
          <div><h1>{compact ? "Daily check-in" : "Track"}</h1><p>{dateLabel} · {completedDaily} of {dailyTrackers.length} daily items complete</p></div>
          <div className="tracker-heading-meta">
            {!compact && overdueCount > 0 && <span className="tracker-overdue-count"><strong>{overdueCount}</strong> overdue</span>}
            <button className="tracker-reset" type="button" aria-label="Reset today" onClick={resetToday}><RotateCcw size={14} aria-hidden="true" /><span>Reset today</span></button>
            {embedded && <button className="tracker-add-button" type="button" aria-label="Add tracker" onClick={() => setAddOpen(true)}><Plus size={16} aria-hidden="true" /><span>Add tracker</span></button>}
          </div>
        </section>

        <nav className="tracker-filters" aria-label="Tracker filters">
          {(compact ? ["Today", "All", ...categories] : ["Today", "Needs attention", "Overdue", "All", ...categories]).map((item) => (
            <button key={item} type="button" data-active={filter === item} onClick={() => setFilter(item)}>{item}{item === "Needs attention" && attentionCount > 0 && <span>{attentionCount}</span>}{item === "Overdue" && overdueCount > 0 && <span>{overdueCount}</span>}</button>
          ))}
        </nav>

        {showStudy && (
          <TrackerStudyPanel
            outlook={outlook}
            selectedCalendarIds={selectedCalendarIds}
            outlookError={outlookError}
            outlookEvents={outlookEvents}
            selectedCourseId={selectedCourseId}
            studyToday={studyToday}
            studyTotal={studyTotal}
            weekday={new Date().getDay()}
            onOpenOutlook={() => setOutlookOpen(true)}
            onSelectedCourseId={setSelectedCourseId}
            onChangeStudy={changeStudy}
          />
        )}

        <TrackerGroups
          grouped={grouped}
          today={today}
          recentDays={recentDays}
          compact={compact}
          onSetTodayValue={setTodayValue}
          onMarkDone={markDone}
          onRemove={(tracker) => commitTrackers(`${tracker.name} removed`, (current) => ({
            ...current,
            trackers: current.trackers.filter((item) => item.id !== tracker.id),
          }))}
        />

      </div>

      {undo && <div className="tracker-undo" role="status"><span>{undo.label}</span><button type="button" onClick={undoLastChange}><Undo2 size={15} aria-hidden="true" /> Undo</button></div>}

      {addOpen && (
        <AddTrackerDialog
          name={name}
          category={category}
          type={type}
          unit={unit}
          goal={goal}
          intervalDays={intervalDays}
          onNameChange={setName}
          onCategoryChange={setCategory}
          onTypeChange={setType}
          onUnitChange={setUnit}
          onGoalChange={setGoal}
          onIntervalDaysChange={setIntervalDays}
          onClose={() => setAddOpen(false)}
          onAdd={addTracker}
        />
      )}

      {outlookOpen && (
        <OutlookCalendarDialog
          outlook={outlook}
          calendars={outlookCalendars}
          selectedCalendarIds={selectedCalendarIds}
          loading={outlookLoading}
          error={outlookError}
          onClose={() => setOutlookOpen(false)}
          onRefresh={() => void loadOutlookCalendars()}
          onToggleCalendar={toggleCalendar}
          onDisconnect={handleDisconnect}
        />
      )}
    </main>
  );
}

