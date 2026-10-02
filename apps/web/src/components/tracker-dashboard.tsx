"use client";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

import { Check, ChevronDown, Minus, Plus, RotateCcw, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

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

type TrackerState = {
  trackers: Tracker[];
};

type StudyState = Record<string, Record<string, number>>;

type Course = {
  id: string;
  code: string;
  name: string;
  location?: string;
  online?: boolean;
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

const COURSES: Course[] = [
  { id: "ecs1210", code: "ECS 1210", name: "Foundations of Engineering and CS I", location: "ECSS 2.303" },
  { id: "lit1311", code: "LIT 1311", name: "Introduction to Literary Studies" },
  { id: "entp4v00", code: "ENTP 4V00", name: "Innovation & Entrepreneurship Scholars I", location: "JSOM 2.804" },
  { id: "engr2300", code: "ENGR 2300", name: "Linear Algebra for Engineers", location: "ECSN 2.126" },
  { id: "phys2325", code: "PHYS 2325", name: "Mechanics", location: "SCI 1.220" },
  { id: "ecs1100", code: "ECS 1100", name: "Introduction to Engineering and CS", location: "ECSW 3.315" },
  { id: "phys2125", code: "PHYS 2125", name: "Physics Laboratory I", location: "SCI 1.119" },
  { id: "hons3199", code: "HONS 3199", name: "Honors College", location: "JO 3.536" },
  { id: "math2415", code: "MATH 2415", name: "Calculus III", online: true },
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

function readState(): TrackerState {
  if (typeof window === "undefined") return { trackers: cloneDefaults() };
  try {
    const raw = profileLocalStorage().getItem(STORAGE_KEY);
    if (!raw) return { trackers: cloneDefaults() };
    const parsed = JSON.parse(raw) as Partial<TrackerState>;
    if (!Array.isArray(parsed.trackers)) return { trackers: cloneDefaults() };

    const saved = parsed.trackers.filter((tracker) => tracker.id !== "study");
    const savedIds = new Set(saved.map((tracker) => tracker.id));
    const missingDefaults = cloneDefaults().filter((tracker) => !savedIds.has(tracker.id));
    return { trackers: [...saved, ...missingDefaults] };
  } catch {
    return { trackers: cloneDefaults() };
  }
}

function readStudyState(): StudyState {
  if (typeof window === "undefined") return {};
  try {
    const raw = profileLocalStorage().getItem(STUDY_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? parsed as StudyState : {};
  } catch {
    return {};
  }
}

function daysSince(value?: string): number | null {
  if (!value) return null;
  const then = new Date(`${value}T12:00:00`);
  if (Number.isNaN(then.getTime())) return null;
  const today = new Date(`${dayKey()}T12:00:00`);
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
  if (tracker.goal === undefined) return false;
  return trackerValue(tracker, today) < tracker.goal;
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

export function TrackerDashboard() {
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

  const today = dayKey();
  const weekday = new Date().getDay();

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const nextState = readState();
      const nextStudy = readStudyState();
      setState(nextState);
      setStudyState(nextStudy);

      const firstTodayCourse = CLASS_MEETINGS.find((meeting) => meeting.day === new Date().getDay())?.courseId;
      if (firstTodayCourse) setSelectedCourseId(firstTodayCourse);
      setReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!ready) return;
    profileLocalStorage().setItem(STORAGE_KEY, JSON.stringify(state));
  }, [ready, state]);

  useEffect(() => {
    if (!ready) return;
    profileLocalStorage().setItem(STUDY_STORAGE_KEY, JSON.stringify(studyState));
  }, [ready, studyState]);

  const categories = useMemo(
    () => Array.from(new Set(state.trackers.map((tracker) => tracker.category))),
    [state.trackers],
  );

  const attentionCount = useMemo(
    () => state.trackers.filter((tracker) => isAttention(tracker, today)).length,
    [state.trackers, today],
  );

  const dailyTrackers = useMemo(
    () => state.trackers.filter((tracker) => tracker.type !== "lastDone"),
    [state.trackers],
  );

  const completedDaily = useMemo(
    () => dailyTrackers.filter((tracker) => {
      const value = trackerValue(tracker, today);
      if (tracker.type === "done") return value >= 1;
      return tracker.goal === undefined ? value > 0 : value >= tracker.goal;
    }).length,
    [dailyTrackers, today],
  );

  const todayMeetings = useMemo(
    () => CLASS_MEETINGS.filter((meeting) => meeting.day === weekday),
    [weekday],
  );

  const studyToday = studyState[today] ?? {};
  const studyTotal = Object.values(studyToday).reduce((sum, value) => sum + value, 0);

  const visible = useMemo(() => {
    if (filter === "All") return state.trackers;
    if (filter === "Needs attention") return state.trackers.filter((tracker) => isAttention(tracker, today));
    return state.trackers.filter((tracker) => tracker.category === filter);
  }, [filter, state.trackers, today]);

  const grouped = useMemo(() => {
    const map = new Map<string, Tracker[]>();
    visible.forEach((tracker) => {
      const list = map.get(tracker.category) ?? [];
      list.push(tracker);
      map.set(tracker.category, list);
    });
    return Array.from(map.entries());
  }, [visible]);

  function updateTracker(id: string, update: (tracker: Tracker) => Tracker) {
    setState((current) => ({
      trackers: current.trackers.map((tracker) => tracker.id === id ? update(tracker) : tracker),
    }));
  }

  function setTodayValue(id: string, value: number) {
    updateTracker(id, (tracker) => ({
      ...tracker,
      logs: { ...tracker.logs, [today]: Math.max(0, value) },
    }));
  }

  function markDone(id: string) {
    updateTracker(id, (tracker) => ({
      ...tracker,
      lastDone: today,
      logs: { ...tracker.logs, [today]: 1 },
    }));
  }

  function changeStudy(courseId: string, delta: number) {
    setStudyState((current) => {
      const todayState = current[today] ?? {};
      const nextValue = Math.max(0, Math.round(((todayState[courseId] ?? 0) + delta) * 2) / 2);
      return {
        ...current,
        [today]: {
          ...todayState,
          [courseId]: nextValue,
        },
      };
    });
  }

  function addTracker() {
    const trimmed = name.trim();
    if (!trimmed) return;
    const id = `custom-${Date.now()}`;
    const tracker: Tracker = {
      id,
      name: trimmed,
      category: category.trim() || "Life",
      type,
      logs: {},
      custom: true,
      ...(type === "number" || type === "time" ? {
        unit: unit.trim() || (type === "time" ? "hr" : "x"),
        goal: Math.max(0, goal),
      } : {}),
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

  function removeTracker(id: string) {
    setState((current) => ({ trackers: current.trackers.filter((tracker) => tracker.id !== id) }));
  }

  function resetToday() {
    setState((current) => ({
      trackers: current.trackers.map((tracker) => {
        if (!(today in tracker.logs)) return tracker;
        const logs = { ...tracker.logs };
        delete logs[today];
        return { ...tracker, logs };
      }),
    }));
    setStudyState((current) => {
      const next = { ...current };
      delete next[today];
      return next;
    });
  }

  const dateLabel = new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date());

  const showStudy = filter === "All" || filter === "School";

  return (
    <main className="tracker-app">
      <header className="tracker-topbar">
        <div className="tracker-brand">
          <span className="tracker-brand-mark" aria-hidden="true">L</span>
          <span>LifeOS</span>
          <span className="tracker-page-name">Trackers</span>
        </div>
        <button className="tracker-add-button" type="button" onClick={() => setAddOpen(true)}>
          <Plus size={16} aria-hidden="true" /> <span>Add tracker</span>
        </button>
      </header>

      <div className="tracker-page">
        <section className="tracker-heading">
          <div>
            <h1>Trackers</h1>
            <p>{dateLabel}</p>
          </div>
          <div className="tracker-heading-meta">
            <span><strong>{completedDaily}</strong> of {dailyTrackers.length} daily on target</span>
            <span><strong>{attentionCount}</strong> need attention</span>
            <button className="tracker-reset" type="button" onClick={resetToday}>
              <RotateCcw size={14} aria-hidden="true" /> Reset today
            </button>
          </div>
        </section>

        <nav className="tracker-filters" aria-label="Tracker filters">
          {["All", "Needs attention", ...categories].map((item) => (
            <button key={item} type="button" data-active={filter === item} onClick={() => setFilter(item)}>
              {item}
              {item === "Needs attention" && attentionCount > 0 && <span>{attentionCount}</span>}
            </button>
          ))}
        </nav>

        {showStudy && (
          <section className="study-panel">
            <div className="section-title-row">
              <div>
                <h2>Study</h2>
                <p>Uses your Fall 2026 class schedule.</p>
              </div>
              <strong>{formatNumber(studyTotal)} hr today</strong>
            </div>

            <div className="study-layout">
              <div className="study-schedule">
                <h3>Today&apos;s classes</h3>
                {todayMeetings.length > 0 ? (
                  <div className="class-list">
                    {todayMeetings.map((meeting, index) => {
                      const course = courseById(meeting.courseId);
                      if (!course) return null;
                      return (
                        <div className="class-row" key={`${meeting.courseId}-${meeting.start}-${index}`}>
                          <div className="class-time">{meeting.start}<span>{meeting.end}</span></div>
                          <div className="class-details">
                            <strong>{course.code}</strong>
                            <span>{meeting.label ?? course.name}</span>
                          </div>
                          <span className="class-location">{meeting.location}</span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="study-empty-note">No scheduled UTD classes today.</p>
                )}
                <div className="online-course-note">
                  <strong>MATH 2415</strong>
                  <span>Calculus III · Dallas College online</span>
                </div>
              </div>

              <div className="study-log">
                <h3>Log study time</h3>
                <label className="study-course-select">
                  <span>Course</span>
                  <span className="tracker-select-wrap">
                    <select value={selectedCourseId} onChange={(event) => setSelectedCourseId(event.target.value)}>
                      {COURSES.map((course) => <option value={course.id} key={course.id}>{course.code} · {course.name}</option>)}
                    </select>
                    <ChevronDown size={15} aria-hidden="true" />
                  </span>
                </label>
                <div className="study-log-control">
                  <button type="button" onClick={() => changeStudy(selectedCourseId, -0.5)} aria-label="Subtract 30 minutes">
                    <Minus size={16} aria-hidden="true" /> 30m
                  </button>
                  <strong>{formatNumber(studyToday[selectedCourseId] ?? 0)} hr</strong>
                  <button type="button" onClick={() => changeStudy(selectedCourseId, 0.5)} aria-label="Add 30 minutes">
                    <Plus size={16} aria-hidden="true" /> 30m
                  </button>
                </div>
                {studyTotal > 0 && (
                  <div className="study-breakdown">
                    {COURSES.filter((course) => (studyToday[course.id] ?? 0) > 0).map((course) => (
                      <div key={course.id}><span>{course.code}</span><strong>{formatNumber(studyToday[course.id])} hr</strong></div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        <div className="tracker-groups">
          {grouped.map(([group, trackers]) => (
            <section className="tracker-group" key={group}>
              <div className="tracker-group-heading">
                <h2>{group}</h2>
                <span>{trackers.length}</span>
              </div>
              <div className="tracker-list">
                {trackers.map((tracker) => {
                  const value = trackerValue(tracker, today);
                  const attention = isAttention(tracker, today);
                  const targetMet = tracker.type === "done"
                    ? value >= 1
                    : tracker.goal !== undefined && value >= tracker.goal;

                  return (
                    <article className="tracker-row" key={tracker.id} data-attention={attention} data-complete={targetMet}>
                      <div className="tracker-row-copy">
                        <div className="tracker-row-title">
                          <h3>{tracker.name}</h3>
                          {tracker.custom && (
                            <button className="tracker-remove" type="button" aria-label={`Remove ${tracker.name}`} onClick={() => removeTracker(tracker.id)}>
                              <X size={13} aria-hidden="true" />
                            </button>
                          )}
                        </div>
                        {tracker.type === "done" && <p>{value >= 1 ? "Done today" : "Not done yet"}</p>}
                        {(tracker.type === "number" || tracker.type === "time") && (
                          <p>{tracker.goal !== undefined
                            ? `${formatNumber(value)} / ${formatNumber(tracker.goal)} ${tracker.unit ?? ""}`
                            : `${formatNumber(value)} ${tracker.unit ?? ""}`}</p>
                        )}
                        {tracker.type === "lastDone" && <p>{lastDoneLabel(tracker)} <span>· {dueLabel(tracker)}</span></p>}
                      </div>

                      <div className="tracker-control">
                        {tracker.type === "done" && (
                          <button className="done-control" type="button" data-checked={value >= 1} onClick={() => setTodayValue(tracker.id, value >= 1 ? 0 : 1)} aria-label={`${value >= 1 ? "Unmark" : "Mark"} ${tracker.name}`}>
                            <Check size={18} aria-hidden="true" />
                          </button>
                        )}
                        {(tracker.type === "number" || tracker.type === "time") && (
                          <div className="stepper-control">
                            <button type="button" aria-label={`Decrease ${tracker.name}`} onClick={() => setTodayValue(tracker.id, value - (tracker.type === "time" ? 0.5 : 1))}><Minus size={15} aria-hidden="true" /></button>
                            <input aria-label={`${tracker.name} value`} type="number" inputMode="decimal" min="0" step={tracker.type === "time" ? "0.5" : "1"} value={value} onChange={(event) => setTodayValue(tracker.id, Number(event.target.value) || 0)} />
                            <button type="button" aria-label={`Increase ${tracker.name}`} onClick={() => setTodayValue(tracker.id, value + (tracker.type === "time" ? 0.5 : 1))}><Plus size={15} aria-hidden="true" /></button>
                          </div>
                        )}
                        {tracker.type === "lastDone" && (
                          <button className="last-done-control" type="button" onClick={() => markDone(tracker.id)}><Check size={14} aria-hidden="true" /> Done</button>
                        )}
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
        <div className="tracker-dialog-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.currentTarget === event.target) setAddOpen(false);
        }}>
          <section className="tracker-dialog" role="dialog" aria-modal="true" aria-labelledby="add-tracker-title">
            <div className="tracker-dialog-heading">
              <div><p>New tracker</p><h2 id="add-tracker-title">Add tracker</h2></div>
              <button type="button" aria-label="Close" onClick={() => setAddOpen(false)}><X size={18} /></button>
            </div>
            <label>Name<input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="Vacuum, vitamins, club meeting…" /></label>
            <label>Category<input value={category} onChange={(event) => setCategory(event.target.value)} placeholder="Room" /></label>
            <label>Type<span className="tracker-select-wrap"><select value={type} onChange={(event) => setType(event.target.value as TrackerType)}><option value="done">Done / not done</option><option value="number">Number</option><option value="time">Time</option><option value="lastDone">Last done</option></select><ChevronDown size={16} aria-hidden="true" /></span></label>
            {(type === "number" || type === "time") && (
              <div className="tracker-dialog-row">
                <label>Goal<input type="number" min="0" step={type === "time" ? "0.5" : "1"} value={goal} onChange={(event) => setGoal(Number(event.target.value) || 0)} /></label>
                <label>Unit<input value={unit} onChange={(event) => setUnit(event.target.value)} placeholder={type === "time" ? "hr" : "x"} /></label>
              </div>
            )}
            {type === "lastDone" && <label>Repeat every<span className="tracker-inline-field"><input type="number" min="1" value={intervalDays} onChange={(event) => setIntervalDays(Number(event.target.value) || 1)} /><span>days</span></span></label>}
            <div className="tracker-dialog-actions"><button type="button" className="secondary" onClick={() => setAddOpen(false)}>Cancel</button><button type="button" className="primary" onClick={addTracker} disabled={!name.trim()}>Add tracker</button></div>
          </section>
        </div>
      )}
    </main>
  );
}
