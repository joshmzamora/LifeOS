"use client";

import { Check, ChevronDown, Minus, Plus, RefreshCw, RotateCcw, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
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

type TrackerType = "done" | "number" | "time" | "lastDone";

type Tracker = {
  id: string;
  name: string;
  category: string;
  type: TrackerType;
  unit?: string;
  goal?: number;
  intervalDays?: number;
  logs: Record<string, number>;
  lastDone?: string;
  custom?: boolean;
};

type TrackerState = { trackers: Tracker[] };
type StudyState = Record<string, Record<string, number>>;

type Course = {
  id: string;
  code: string;
  name: string;
};

type ClassMeeting = {
  courseId: string;
  day: number;
  start: string;
  end: string;
  location: string;
  label?: string;
};

const STORAGE_KEY = "lifeos.trackers.v1";
const STUDY_STORAGE_KEY = "lifeos.study.v1";
const OUTLOOK_SELECTED_KEY = "lifeos.outlook.study.calendars.v1";

const COURSES: Course[] = [
  { id: "ecs1210", code: "ECS 1210", name: "Foundations of Engineering and CS I" },
  { id: "lit1311", code: "LIT 1311", name: "Introduction to Literary Studies" },
  { id: "entp4v00", code: "ENTP 4V00", name: "Innovation & Entrepreneurship Scholars I" },
  { id: "engr2300", code: "ENGR 2300", name: "Linear Algebra for Engineers" },
  { id: "phys2325", code: "PHYS 2325", name: "Mechanics" },
  { id: "ecs1100", code: "ECS 1100", name: "Introduction to Engineering and CS" },
  { id: "phys2125", code: "PHYS 2125", name: "Physics Laboratory I" },
  { id: "hons3199", code: "HONS 3199", name: "Honors College" },
  { id: "math2415", code: "MATH 2415", name: "Calculus III" },
];

const CLASS_MEETINGS: ClassMeeting[] = [
  { courseId: "ecs1210", day: 1, start: "10:00 AM", end: "11:15 AM", location: "ECSS 2.303" },
  { courseId: "ecs1210", day: 3, start: "10:00 AM", end: "11:15 AM", location: "ECSS 2.303" },
  { courseId: "lit1311", day: 1, start: "2:30 PM", end: "3:45 PM", location: "Online" },
  { courseId: "lit1311", day: 3, start: "2:30 PM", end: "3:45 PM", location: "Online" },
  { courseId: "entp4v00", day: 1, start: "5:00 PM", end: "5:50 PM", location: "JSOM 2.804" },
  { courseId: "engr2300", day: 2, start: "8:30 AM", end: "9:45 AM", location: "ECSN 2.126" },
  { courseId: "engr2300", day: 4, start: "8:30 AM", end: "9:45 AM", location: "ECSN 2.126" },
  { courseId: "phys2325", day: 2, start: "2:30 PM", end: "3:45 PM", location: "SCI 1.220" },
  { courseId: "phys2325", day: 4, start: "2:30 PM", end: "3:45 PM", location: "SCI 1.220" },
  { courseId: "engr2300", day: 2, start: "7:00 PM", end: "7:50 PM", location: "ECSN 2.126", label: "Evening meeting" },
  { courseId: "ecs1100", day: 3, start: "5:30 PM", end: "6:45 PM", location: "ECSW 3.315" },
  { courseId: "phys2125", day: 4, start: "7:00 PM", end: "9:45 PM", location: "SCI 1.119" },
  { courseId: "hons3199", day: 5, start: "11:00 AM", end: "11:50 AM", location: "JO 3.536" },
  { courseId: "phys2325", day: 5, start: "3:30 PM", end: "4:20 PM", location: "SCI 1.210", label: "Friday meeting" },
];

const DEFAULT_TRACKERS: Tracker[] = [
  { id: "gym", name: "Gym", category: "Health", type: "done", logs: {} },
  { id: "water", name: "Water", category: "Health", type: "number", unit: "cups", goal: 8, logs: {} },
  { id: "sleep", name: "Sleep", category: "Health", type: "time", unit: "hr", goal: 8, logs: {} },
  { id: "weight", name: "Weight", category: "Health", type: "number", unit: "lb", logs: {} },
  { id: "shower", name: "Shower", category: "Hygiene", type: "done", logs: {} },
  { id: "brush", name: "Brush teeth", category: "Hygiene", type: "number", unit: "x", goal: 2, logs: {} },
  { id: "floss", name: "Floss", category: "Hygiene", type: "done", logs: {} },
  { id: "skincare", name: "Skincare", category: "Hygiene", type: "done", logs: {} },
  { id: "laundry", name: "Laundry", category: "Room", type: "lastDone", intervalDays: 7, logs: {} },
  { id: "trash", name: "Take out trash", category: "Room", type: "lastDone", intervalDays: 3, logs: {} },
  { id: "dishes", name: "Dishes", category: "Room", type: "lastDone", intervalDays: 1, logs: {} },
  { id: "clean-room", name: "Clean room", category: "Room", type: "lastDone", intervalDays: 7, logs: {} },
  { id: "sheets", name: "Wash sheets", category: "Room", type: "lastDone", intervalDays: 14, logs: {} },
  { id: "towels", name: "Wash towels", category: "Room", type: "lastDone", intervalDays: 7, logs: {} },
  { id: "bathroom", name: "Clean bathroom", category: "Room", type: "lastDone", intervalDays: 7, logs: {} },
  { id: "notes", name: "Review notes", category: "School", type: "done", logs: {} },
  { id: "bag", name: "Pack bag", category: "School", type: "done", logs: {} },
  { id: "meals", name: "Meals", category: "Food", type: "number", unit: "meals", goal: 3, logs: {} },
  { id: "groceries", name: "Groceries", category: "Food", type: "lastDone", intervalDays: 7, logs: {} },
  { id: "bottle", name: "Clean water bottle", category: "Food", type: "lastDone", intervalDays: 3, logs: {} },
  { id: "devices", name: "Charge devices", category: "Maintenance", type: "done", logs: {} },
  { id: "desk", name: "Clean desk", category: "Maintenance", type: "lastDone", intervalDays: 4, logs: {} },
  { id: "toiletries", name: "Restock toiletries", category: "Maintenance", type: "lastDone", intervalDays: 30, logs: {} },
  { id: "call-home", name: "Call home", category: "Life", type: "lastDone", intervalDays: 7, logs: {} },
  { id: "reading", name: "Read", category: "Life", type: "time", unit: "hr", goal: 0.5, logs: {} },
];

function dayKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function cloneDefaults(): Tracker[] {
  return DEFAULT_TRACKERS.map((tracker) => ({ ...tracker, logs: {} }));
}

function readTrackerState(): TrackerState {
  if (typeof window === "undefined") return { trackers: cloneDefaults() };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { trackers: cloneDefaults() };
    const parsed = JSON.parse(raw) as Partial<TrackerState>;
    if (!Array.isArray(parsed.trackers)) return { trackers: cloneDefaults() };
    const saved = parsed.trackers.filter((tracker) => tracker.id !== "study");
    const savedIds = new Set(saved.map((tracker) => tracker.id));
    return { trackers: [...saved, ...cloneDefaults().filter((tracker) => !savedIds.has(tracker.id))] };
  } catch {
    return { trackers: cloneDefaults() };
  }
}

function readStudyState(): StudyState {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STUDY_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) as unknown : null;
    return parsed && typeof parsed === "object" ? parsed as StudyState : {};
  } catch {
    return {};
  }
}

function readSelectedCalendars(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(OUTLOOK_SELECTED_KEY);
    const parsed = raw ? JSON.parse(raw) as unknown : null;
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : [];
  } catch {
    return [];
  }
}

function daysSince(value?: string): number | null {
  if (!value) return null;
  const then = new Date(`${value}T12:00:00`);
  const today = new Date(`${dayKey()}T12:00:00`);
  if (!Number.isFinite(then.getTime())) return null;
  return Math.max(0, Math.floor((today.getTime() - then.getTime()) / 86_400_000));
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1).replace(/\.0$/, "");
}

function trackerValue(tracker: Tracker, today: string): number {
  return tracker.logs[today] ?? 0;
}

function isAttention(tracker: Tracker, today: string): boolean {
  if (tracker.type === "lastDone") {
    const age = daysSince(tracker.lastDone);
    return age === null || age >= (tracker.intervalDays ?? 1);
  }
  if (tracker.type === "done") return trackerValue(tracker, today) < 1;
  return tracker.goal !== undefined && trackerValue(tracker, today) < tracker.goal;
}

function lastDoneLabel(tracker: Tracker): string {
  const age = daysSince(tracker.lastDone);
  if (age === null) return "Not logged yet";
  if (age === 0) return "Today";
  if (age === 1) return "Yesterday";
  return `${age} days ago`;
}

function dueLabel(tracker: Tracker): string {
  const age = daysSince(tracker.lastDone);
  const interval = tracker.intervalDays ?? 1;
  if (age === null) return "Due now";
  const remaining = interval - age;
  if (remaining <= 0) return age === interval ? "Due today" : `${Math.abs(remaining)}d overdue`;
  return `Due in ${remaining}d`;
}

function courseById(id: string): Course | undefined {
  return COURSES.find((course) => course.id === id);
}

function formatEventTime(event: OutlookCalendarEvent): { start: string; end: string } {
  if (event.allDay) return { start: "All day", end: "" };
  const formatter = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
  return { start: formatter.format(new Date(event.start)), end: formatter.format(new Date(event.end)) };
}

interface TrackerDashboardV2Props {
  embedded?: boolean;
  showStudyPanel?: boolean;
}

export function TrackerDashboardV2({ embedded = false, showStudyPanel = true }: TrackerDashboardV2Props = {}) {
  const [state, setState] = useState<TrackerState>(() => ({ trackers: cloneDefaults() }));
  const [studyState, setStudyState] = useState<StudyState>({});
  const [selectedCourseId, setSelectedCourseId] = useState("phys2325");
  const [ready, setReady] = useState(false);
  const [filter, setFilter] = useState("All");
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
      if (!cancelled) setReady(true);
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
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [ready, state]);

  useEffect(() => {
    if (!ready) return;
    window.localStorage.setItem(STUDY_STORAGE_KEY, JSON.stringify(studyState));
  }, [ready, studyState]);

  useEffect(() => {
    if (!ready) return;
    window.localStorage.setItem(OUTLOOK_SELECTED_KEY, JSON.stringify(selectedCalendarIds));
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
  const attentionCount = useMemo(() => state.trackers.filter((tracker) => isAttention(tracker, today)).length, [state.trackers, today]);
  const dailyTrackers = useMemo(() => state.trackers.filter((tracker) => tracker.type !== "lastDone"), [state.trackers]);
  const completedDaily = useMemo(() => dailyTrackers.filter((tracker) => {
    const value = trackerValue(tracker, today);
    if (tracker.type === "done") return value >= 1;
    return tracker.goal === undefined ? value > 0 : value >= tracker.goal;
  }).length, [dailyTrackers, today]);
  const fallbackMeetings = useMemo(() => CLASS_MEETINGS.filter((meeting) => meeting.day === weekday), [weekday]);
  const studyToday = studyState[today] ?? {};
  const studyTotal = Object.values(studyToday).reduce((sum, value) => sum + value, 0);
  const showStudy = showStudyPanel && (filter === "All" || filter === "School");
  const useLiveOutlook = outlook.connected && selectedCalendarIds.length > 0 && !outlookError;

  const visible = useMemo(() => {
    if (filter === "All") return state.trackers;
    if (filter === "Needs attention") return state.trackers.filter((tracker) => isAttention(tracker, today));
    return state.trackers.filter((tracker) => tracker.category === filter);
  }, [filter, state.trackers, today]);

  const grouped = useMemo(() => {
    const map = new Map<string, Tracker[]>();
    visible.forEach((tracker) => map.set(tracker.category, [...(map.get(tracker.category) ?? []), tracker]));
    return Array.from(map.entries());
  }, [visible]);

  function updateTracker(id: string, update: (tracker: Tracker) => Tracker) {
    setState((current) => ({ trackers: current.trackers.map((tracker) => tracker.id === id ? update(tracker) : tracker) }));
  }

  function setTodayValue(id: string, value: number) {
    updateTracker(id, (tracker) => ({ ...tracker, logs: { ...tracker.logs, [today]: Math.max(0, value) } }));
  }

  function markDone(id: string) {
    updateTracker(id, (tracker) => ({ ...tracker, lastDone: today, logs: { ...tracker.logs, [today]: 1 } }));
  }

  function changeStudy(courseId: string, delta: number) {
    setStudyState((current) => {
      const todayState = current[today] ?? {};
      const nextValue = Math.max(0, Math.round(((todayState[courseId] ?? 0) + delta) * 2) / 2);
      return { ...current, [today]: { ...todayState, [courseId]: nextValue } };
    });
  }

  function addTracker() {
    const trimmed = name.trim();
    if (!trimmed) return;
    const tracker: Tracker = {
      id: `custom-${Date.now()}`,
      name: trimmed,
      category: category.trim() || "Life",
      type,
      logs: {},
      custom: true,
      ...(type === "number" || type === "time" ? { unit: unit.trim() || (type === "time" ? "hr" : "x"), goal: Math.max(0, goal) } : {}),
      ...(type === "lastDone" ? { intervalDays: Math.max(1, Math.round(intervalDays)) } : {}),
    };
    setState((current) => ({ trackers: [...current.trackers, tracker] }));
    setName("");
    setType("done");
    setUnit("");
    setGoal(1);
    setIntervalDays(7);
    setAddOpen(false);
  }

  function resetToday() {
    setState((current) => ({ trackers: current.trackers.map((tracker) => {
      if (!(today in tracker.logs)) return tracker;
      const logs = { ...tracker.logs };
      delete logs[today];
      return { ...tracker, logs };
    }) }));
    setStudyState((current) => {
      const next = { ...current };
      delete next[today];
      return next;
    });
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

  return (
    <main className={`tracker-app${embedded ? " tracker-app--embedded" : ""}`}>
      {!embedded && <header className="tracker-topbar">
        <div className="tracker-brand"><span className="tracker-brand-mark" aria-hidden="true">L</span><span>LifeOS</span><span className="tracker-page-name">Trackers</span></div>
        <button className="tracker-add-button" type="button" onClick={() => setAddOpen(true)}><Plus size={16} aria-hidden="true" /><span>Add tracker</span></button>
      </header>}

      <div className="tracker-page">
        <section className="tracker-heading">
          <div><h1>{embedded ? "Daily tracker" : "Trackers"}</h1><p>{dateLabel}</p></div>
          <div className="tracker-heading-meta">
            <span><strong>{completedDaily}</strong> of {dailyTrackers.length} daily on target</span>
            <span><strong>{attentionCount}</strong> need attention</span>
            <button className="tracker-reset" type="button" onClick={resetToday}><RotateCcw size={14} aria-hidden="true" /> Reset today</button>
            {embedded && <button className="tracker-add-button" type="button" onClick={() => setAddOpen(true)}><Plus size={16} aria-hidden="true" /><span>Add tracker</span></button>}
          </div>
        </section>

        <nav className="tracker-filters" aria-label="Tracker filters">
          {["All", "Needs attention", ...categories].map((item) => (
            <button key={item} type="button" data-active={filter === item} onClick={() => setFilter(item)}>{item}{item === "Needs attention" && attentionCount > 0 && <span>{attentionCount}</span>}</button>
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
                    <article className="tracker-row" key={tracker.id} data-attention={attention} data-complete={targetMet}>
                      <div className="tracker-row-copy">
                        <div className="tracker-row-title"><h3>{tracker.name}</h3>{tracker.custom && <button className="tracker-remove" type="button" aria-label={`Remove ${tracker.name}`} onClick={() => setState((current) => ({ trackers: current.trackers.filter((item) => item.id !== tracker.id) }))}><X size={13} aria-hidden="true" /></button>}</div>
                        {tracker.type === "done" && <p>{value >= 1 ? "Done today" : "Not done yet"}</p>}
                        {(tracker.type === "number" || tracker.type === "time") && <p>{tracker.goal !== undefined ? `${formatNumber(value)} / ${formatNumber(tracker.goal)} ${tracker.unit ?? ""}` : `${formatNumber(value)} ${tracker.unit ?? ""}`}</p>}
                        {tracker.type === "lastDone" && <p>{lastDoneLabel(tracker)} <span>· {dueLabel(tracker)}</span></p>}
                      </div>
                      <div className="tracker-control">
                        {tracker.type === "done" && <button className="done-control" type="button" data-checked={value >= 1} onClick={() => setTodayValue(tracker.id, value >= 1 ? 0 : 1)} aria-label={`${value >= 1 ? "Unmark" : "Mark"} ${tracker.name}`}><Check size={18} aria-hidden="true" /></button>}
                        {(tracker.type === "number" || tracker.type === "time") && <div className="stepper-control"><button type="button" onClick={() => setTodayValue(tracker.id, value - (tracker.type === "time" ? 0.5 : 1))}><Minus size={15} aria-hidden="true" /></button><input aria-label={`${tracker.name} value`} type="number" inputMode="decimal" min="0" step={tracker.type === "time" ? "0.5" : "1"} value={value} onChange={(event) => setTodayValue(tracker.id, Number(event.target.value) || 0)} /><button type="button" onClick={() => setTodayValue(tracker.id, value + (tracker.type === "time" ? 0.5 : 1))}><Plus size={15} aria-hidden="true" /></button></div>}
                        {tracker.type === "lastDone" && <button className="last-done-control" type="button" onClick={() => markDone(tracker.id)}><Check size={14} aria-hidden="true" /> Done</button>}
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
