"use client";
import { Check, ChevronDown, Minus, Plus, RefreshCw, RotateCcw, Undo2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  beginOutlookCalendarAuthorization,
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
  CLASS_MEETINGS,
  COURSES,
  DEFAULT_TRACKERS,
  STARTER_TRACKER_IDS,
  cloneTrackerTemplates as cloneTemplates,
  courseById,
  dueLabel,
  formatTrackerNumber as formatNumber,
  hasTrackerLog,
  isDailyTarget,
  lastDoneLabel,
  recurringDueState,
  targetProgress,
  trackerDayKey as dayKey,
  trackerNeedsAttention as isAttention,
  trackerValue,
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

type UndoState = {
  label: string;
  trackers: TrackerState;
  study: StudyState;
};

type TrackerControlProps = {
  tracker: Tracker;
  value: number;
  onValue: (value: number) => void;
  onDone: () => void;
};

function TrackerControl({ tracker, value, onValue, onDone }: TrackerControlProps) {
  const step = tracker.type === "time" ? 0.5 : 1;

  if (tracker.type === "done") {
    return (
      <button className="done-control" type="button" data-checked={value >= 1} onClick={() => onValue(value >= 1 ? 0 : 1)} aria-label={`${value >= 1 ? "Unmark" : "Mark"} ${tracker.name}`}>
        <Check size={18} aria-hidden="true" />
      </button>
    );
  }

  if (tracker.type === "lastDone") {
    return <button className="last-done-control" type="button" onClick={onDone}><Check size={14} aria-hidden="true" /> Done</button>;
  }

  return (
    <div className="stepper-control">
      <button type="button" onClick={() => onValue(value - step)} aria-label={`Decrease ${tracker.name}`}><Minus size={15} aria-hidden="true" /></button>
      <input aria-label={`${tracker.name} value`} type="number" inputMode="decimal" min="0" step={step} value={value} onChange={(event) => onValue(Number(event.target.value) || 0)} />
      <button type="button" onClick={() => onValue(value + step)} aria-label={`Increase ${tracker.name}`}><Plus size={15} aria-hidden="true" /></button>
    </div>
  );
}

function formatEventTime(event: OutlookCalendarEvent): { start: string; end: string } {
  if (event.allDay) return { start: "All day", end: "" };
  const formatter = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
  return { start: formatter.format(new Date(event.start)), end: formatter.format(new Date(event.end)) };
}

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
  const weekday = new Date().getDay();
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
  const fallbackMeetings = useMemo(() => CLASS_MEETINGS.filter((meeting) => meeting.day === weekday), [weekday]);
  const studyToday = studyState[today] ?? {};
  const studyTotal = Object.values(studyToday).reduce((sum, value) => sum + value, 0);
  const showStudy = showStudyPanel && (filter === "All" || filter === "School");
  const useLiveOutlook = outlook.connected && selectedCalendarIds.length > 0 && !outlookError;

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
      <main className={`tracker-app${embedded ? " tracker-app--embedded" : ""}${compact ? " tracker-app--compact" : ""}`}>
        {!embedded && <header className="tracker-topbar"><div className="tracker-brand"><span className="tracker-brand-mark" aria-hidden="true">L</span><span>LifeOS</span><span className="tracker-page-name">Trackers</span></div></header>}
        <div className="tracker-page">
          {!ready ? (
            <section className="tracker-setup tracker-setup-loading" aria-label="Loading trackers"><span /><span /><span /></section>
          ) : (
            <section className="tracker-setup" aria-labelledby="tracker-setup-title">
              <div className="tracker-setup-copy">
                <span>Start small</span>
                <h1 id="tracker-setup-title">What is worth tracking?</h1>
                <p>Pick a few signals that genuinely help. You can add, remove, or change them whenever your routine changes.</p>
              </div>
              <div className="tracker-template-grid" role="group" aria-label="Tracker templates">
                {DEFAULT_TRACKERS.map((tracker) => {
                  const selected = starterIds.includes(tracker.id);
                  return (
                    <button type="button" key={tracker.id} data-selected={selected} aria-pressed={selected} onClick={() => toggleStarter(tracker.id)}>
                      <span className="tracker-template-check"><Check size={14} aria-hidden="true" /></span>
                      <strong>{tracker.name}</strong>
                      <small>{tracker.category}</small>
                    </button>
                  );
                })}
              </div>
              <div className="tracker-setup-actions">
                <button type="button" className="tracker-start-empty" onClick={() => finishSetup([])}>Start empty</button>
                <button type="button" className="tracker-start-selected" onClick={() => finishSetup(starterIds)} disabled={starterIds.length === 0}>Start with {starterIds.length}</button>
              </div>
              <p className="tracker-setup-note">Recurring chores will not be marked overdue until you record their first baseline.</p>
            </section>
          )}
        </div>
      </main>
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
          <section className="study-panel">
            <div className="section-title-row">
              <div><h2>Study</h2><p>{useLiveOutlook ? "Using your selected Outlook calendars." : "Using your Fall 2026 schedule."}</p></div>
              <div className="study-title-actions">
                <strong>{formatNumber(studyTotal)} hr today</strong>
                <button className="outlook-source-button" type="button" onClick={() => setOutlookOpen(true)}>
                  {outlook.connected ? `Outlook · ${selectedCalendarIds.length}` : "Connect Outlook"}
                </button>
              </div>
            </div>

            {outlookError && <div className="outlook-inline-error">Outlook unavailable. Using Fall 2026 fallback. <button type="button" onClick={() => setOutlookOpen(true)}>Details</button></div>}

            <div className="study-layout">
              <div className="study-schedule">
                <h3>{useLiveOutlook ? "Today from Outlook" : "Today's classes"}</h3>
                {useLiveOutlook ? (
                  outlookEvents.length > 0 ? (
                    <div className="class-list">
                      {outlookEvents.map((event) => {
                        const time = formatEventTime(event);
                        return (
                          <div className="class-row" key={`${event.calendarId}-${event.id}`}>
                            <div className="class-time">{time.start}{time.end && <span>{time.end}</span>}</div>
                            <div className="class-details"><strong>{event.title}</strong><span>{event.calendarName}</span></div>
                            <span className="class-location">{event.location || ""}</span>
                          </div>
                        );
                      })}
                    </div>
                  ) : <p className="study-empty-note">No events today in the selected Outlook calendars.</p>
                ) : fallbackMeetings.length > 0 ? (
                  <div className="class-list">
                    {fallbackMeetings.map((meeting, index) => {
                      const course = courseById(meeting.courseId);
                      if (!course) return null;
                      return (
                        <div className="class-row" key={`${meeting.courseId}-${meeting.start}-${index}`}>
                          <div className="class-time">{meeting.start}<span>{meeting.end}</span></div>
                          <div className="class-details"><strong>{course.code}</strong><span>{meeting.label ?? course.name}</span></div>
                          <span className="class-location">{meeting.location}</span>
                        </div>
                      );
                    })}
                  </div>
                ) : <p className="study-empty-note">No scheduled UTD classes today.</p>}
                {!useLiveOutlook && <div className="online-course-note"><strong>MATH 2415</strong><span>Calculus III · Dallas College online</span></div>}
              </div>

              <div className="study-log">
                <h3>Log study time</h3>
                <label className="study-course-select"><span>Course</span><span className="tracker-select-wrap"><select value={selectedCourseId} onChange={(event) => setSelectedCourseId(event.target.value)}>{COURSES.map((course) => <option value={course.id} key={course.id}>{course.code} · {course.name}</option>)}</select><ChevronDown size={15} aria-hidden="true" /></span></label>
                <div className="study-log-control"><button type="button" onClick={() => changeStudy(selectedCourseId, -0.5)}><Minus size={16} aria-hidden="true" /> 30m</button><strong>{formatNumber(studyToday[selectedCourseId] ?? 0)} hr</strong><button type="button" onClick={() => changeStudy(selectedCourseId, 0.5)}><Plus size={16} aria-hidden="true" /> 30m</button></div>
                {studyTotal > 0 && <div className="study-breakdown">{COURSES.filter((course) => (studyToday[course.id] ?? 0) > 0).map((course) => <div key={course.id}><span>{course.code}</span><strong>{formatNumber(studyToday[course.id])} hr</strong></div>)}</div>}
              </div>
            </div>
          </section>
        )}

        <div className="tracker-groups">
          {grouped.map(([group, trackers]) => (
            <section className="tracker-group" key={group}>
              <div className="tracker-group-heading"><h2>{group}</h2><span>{trackers.length}</span></div>
              <div className="tracker-list">
                {trackers.map((tracker) => {
                  const value = trackerValue(tracker, today);
                  const attention = isAttention(tracker, today);
                  const targetMet = tracker.type === "done" ? value >= 1 : tracker.goal !== undefined && value >= tracker.goal;
                  return (
                    <article
                      className="tracker-row"
                      key={tracker.id}
                      data-attention={attention}
                      data-complete={targetMet}
                      data-quick-log={(compact && tracker.type === "done") || undefined}
                      onClick={(event) => {
                        if (!compact || tracker.type !== "done") return;
                        if ((event.target as HTMLElement).closest("button, input, select, textarea, a")) return;
                        setTodayValue(tracker.id, value >= 1 ? 0 : 1);
                      }}
                    >
                      <div className="tracker-row-copy">
                        <div className="tracker-row-title"><h3>{tracker.name}</h3><button className="tracker-remove" type="button" aria-label={`Remove ${tracker.name}`} onClick={() => commitTrackers(`${tracker.name} removed`, (current) => ({ ...current, trackers: current.trackers.filter((item) => item.id !== tracker.id) }))}><X size={13} aria-hidden="true" /></button></div>
                        {tracker.type === "done" && <p>{value >= 1 ? "Done today" : "Not done yet"}</p>}
                        {(tracker.type === "number" || tracker.type === "time") && <p>{tracker.goal !== undefined ? `${formatNumber(value)} / ${formatNumber(tracker.goal)} ${tracker.unit ?? ""}` : hasTrackerLog(tracker, today) ? `${formatNumber(value)} ${tracker.unit ?? ""}` : "Not logged"}</p>}
                        {tracker.type === "lastDone" && <p>{lastDoneLabel(tracker)} <span data-due={dueById.get(tracker.id)?.kind}>· {dueLabel(tracker)}</span></p>}
                      </div>
                      <div className="tracker-week" aria-label={`${tracker.name} seven day history`}>
                        {recentDays.map((day) => (
                          <span key={day.key} data-complete={targetProgress(tracker, day.key) >= 1} title={`${day.label} ${targetProgress(tracker, day.key) >= 1 ? "complete" : "not complete"}`}>
                            {day.label}
                          </span>
                        ))}
                      </div>
                      <div className="tracker-control">
                        <TrackerControl tracker={tracker} value={value} onValue={(next) => setTodayValue(tracker.id, next)} onDone={() => markDone(tracker.id)} />
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
          {grouped.length === 0 && <div className="tracker-empty"><strong>Nothing needs attention.</strong><p>You&apos;re caught up.</p></div>}
        </div>
      </div>

      {undo && <div className="tracker-undo" role="status"><span>{undo.label}</span><button type="button" onClick={undoLastChange}><Undo2 size={15} aria-hidden="true" /> Undo</button></div>}

      {addOpen && (
        <div className="tracker-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) setAddOpen(false); }}>
          <section className="tracker-dialog" role="dialog" aria-modal="true" aria-labelledby="add-tracker-title">
            <div className="tracker-dialog-heading"><div><p>New tracker</p><h2 id="add-tracker-title">Add tracker</h2></div><button type="button" aria-label="Close" onClick={() => setAddOpen(false)}><X size={18} /></button></div>
            <label>Name<input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="Vacuum, vitamins, club meeting…" /></label>
            <label>Category<input value={category} onChange={(event) => setCategory(event.target.value)} placeholder="Room" /></label>
            <label>Type<span className="tracker-select-wrap"><select value={type} onChange={(event) => setType(event.target.value as TrackerType)}><option value="done">Done / not done</option><option value="number">Number</option><option value="time">Time</option><option value="lastDone">Last done</option></select><ChevronDown size={16} aria-hidden="true" /></span></label>
            {(type === "number" || type === "time") && <div className="tracker-dialog-row"><label>Goal<input type="number" min="0" step={type === "time" ? "0.5" : "1"} value={goal} onChange={(event) => setGoal(Number(event.target.value) || 0)} /></label><label>Unit<input value={unit} onChange={(event) => setUnit(event.target.value)} placeholder={type === "time" ? "hr" : "x"} /></label></div>}
            {type === "lastDone" && <label>Repeat every<span className="tracker-inline-field"><input type="number" min="1" value={intervalDays} onChange={(event) => setIntervalDays(Number(event.target.value) || 1)} /><span>days</span></span></label>}
            <div className="tracker-dialog-actions"><button type="button" className="secondary" onClick={() => setAddOpen(false)}>Cancel</button><button type="button" className="primary" onClick={addTracker} disabled={!name.trim()}>Add tracker</button></div>
          </section>
        </div>
      )}

      {outlookOpen && (
        <div className="tracker-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) setOutlookOpen(false); }}>
          <section className="tracker-dialog outlook-dialog" role="dialog" aria-modal="true" aria-labelledby="outlook-title">
            <div className="tracker-dialog-heading"><div><p>Study source</p><h2 id="outlook-title">Outlook calendars</h2></div><button type="button" aria-label="Close" onClick={() => setOutlookOpen(false)}><X size={18} /></button></div>

            {!outlook.configured ? (
              <div className="outlook-setup-copy"><strong>Outlook is not configured yet.</strong><p>LifeOS needs its Microsoft application ID configured once before this button can work.</p></div>
            ) : !outlook.connected ? (
              <div className="outlook-connect-copy"><p>Connect only your calendar. LifeOS requests read-only basic calendar access. No email, contacts, or event editing.</p><button className="outlook-connect-button" type="button" onClick={() => void beginOutlookCalendarAuthorization()}>Connect Outlook</button></div>
            ) : (
              <>
                <div className="outlook-account-row"><div><strong>Connected</strong>{outlook.accountLabel && <span>{outlook.accountLabel}</span>}</div><button type="button" onClick={() => void loadOutlookCalendars()} disabled={outlookLoading}><RefreshCw size={14} aria-hidden="true" /> Refresh</button></div>
                <div className="outlook-permission-note">Choose only the calendars LifeOS should use for Study.</div>
                <div className="outlook-calendar-list">
                  {outlookCalendars.map((calendar) => (
                    <label key={calendar.id}><input type="checkbox" checked={selectedCalendarIds.includes(calendar.id)} onChange={() => toggleCalendar(calendar.id)} /><span>{calendar.name}</span></label>
                  ))}
                  {!outlookLoading && outlookCalendars.length === 0 && <p>No calendars found.</p>}
                </div>
                {outlookError && <p className="outlook-dialog-error">{outlookError}</p>}
                <div className="outlook-dialog-footer"><button type="button" className="outlook-disconnect" onClick={handleDisconnect}>Disconnect</button><button type="button" className="outlook-done" onClick={() => setOutlookOpen(false)}>Done</button></div>
              </>
            )}
          </section>
        </div>
      )}
    </main>
  );
}

