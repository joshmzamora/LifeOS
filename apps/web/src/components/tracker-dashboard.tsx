"use client";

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

const STORAGE_KEY = "lifeos.trackers.v1";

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

  { id: "study", name: "Study", category: "School", type: "time", unit: "hr", goal: 2, logs: {} },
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
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { trackers: cloneDefaults() };
    const parsed = JSON.parse(raw) as Partial<TrackerState>;
    if (!Array.isArray(parsed.trackers)) return { trackers: cloneDefaults() };
    return { trackers: parsed.trackers };
  } catch {
    return { trackers: cloneDefaults() };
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

export function TrackerDashboard() {
  const [state, setState] = useState<TrackerState>(() => ({ trackers: cloneDefaults() }));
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

  useEffect(() => {
    setState(readState());
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [ready, state]);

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
  }

  const dateLabel = new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date());

  return (
    <main className="tracker-app">
      <header className="tracker-topbar">
        <div className="tracker-brand">
          <span className="tracker-brand-mark" aria-hidden="true">L</span>
          <span>LifeOS</span>
        </div>
        <button className="tracker-add-button" type="button" onClick={() => setAddOpen(true)}>
          <Plus size={17} aria-hidden="true" /> Add tracker
        </button>
      </header>

      <div className="tracker-page">
        <section className="tracker-hero">
          <div>
            <p className="tracker-date">{dateLabel}</p>
            <h1>Trackers</h1>
            <p className="tracker-subtitle">Keep the little parts of college life from piling up.</p>
          </div>
          <button className="tracker-reset" type="button" onClick={resetToday}>
            <RotateCcw size={15} aria-hidden="true" /> Reset today
          </button>
        </section>

        <section className="tracker-summary" aria-label="Today summary">
          <div className="summary-card">
            <span>Today</span>
            <strong>{completedDaily}<small> / {dailyTrackers.length}</small></strong>
            <p>daily trackers on target</p>
          </div>
          <div className="summary-card" data-tone={attentionCount > 0 ? "attention" : "good"}>
            <span>Needs attention</span>
            <strong>{attentionCount}</strong>
            <p>{attentionCount === 1 ? "thing to handle" : "things to handle"}</p>
          </div>
          <div className="summary-card">
            <span>Everything</span>
            <strong>{state.trackers.length}</strong>
            <p>trackers across your life</p>
          </div>
        </section>

        <nav className="tracker-filters" aria-label="Tracker filters">
          {["All", "Needs attention", ...categories].map((item) => (
            <button
              key={item}
              type="button"
              data-active={filter === item}
              onClick={() => setFilter(item)}
            >
              {item}
              {item === "Needs attention" && attentionCount > 0 && <span>{attentionCount}</span>}
            </button>
          ))}
        </nav>

        <div className="tracker-groups">
          {grouped.map(([group, trackers]) => (
            <section className="tracker-group" key={group}>
              <div className="tracker-group-heading">
                <h2>{group}</h2>
                <span>{trackers.length}</span>
              </div>
              <div className="tracker-grid">
                {trackers.map((tracker) => {
                  const value = trackerValue(tracker, today);
                  const attention = isAttention(tracker, today);
                  const targetMet = tracker.type === "done"
                    ? value >= 1
                    : tracker.goal !== undefined && value >= tracker.goal;

                  return (
                    <article className="tracker-card" key={tracker.id} data-attention={attention} data-complete={targetMet}>
                      <div className="tracker-card-copy">
                        <div className="tracker-card-title-row">
                          <h3>{tracker.name}</h3>
                          {tracker.custom && (
                            <button
                              className="tracker-remove"
                              type="button"
                              aria-label={`Remove ${tracker.name}`}
                              onClick={() => removeTracker(tracker.id)}
                            >
                              <X size={14} aria-hidden="true" />
                            </button>
                          )}
                        </div>

                        {tracker.type === "done" && (
                          <p>{value >= 1 ? "Done today" : "Not done yet"}</p>
                        )}

                        {(tracker.type === "number" || tracker.type === "time") && (
                          <p>
                            {tracker.goal !== undefined
                              ? `${formatNumber(value)} / ${formatNumber(tracker.goal)} ${tracker.unit ?? ""}`
                              : `${formatNumber(value)} ${tracker.unit ?? ""}`}
                          </p>
                        )}

                        {tracker.type === "lastDone" && (
                          <p>{lastDoneLabel(tracker)} <span>· {dueLabel(tracker)}</span></p>
                        )}
                      </div>

                      <div className="tracker-control">
                        {tracker.type === "done" && (
                          <button
                            className="done-control"
                            type="button"
                            data-checked={value >= 1}
                            onClick={() => setTodayValue(tracker.id, value >= 1 ? 0 : 1)}
                            aria-label={`${value >= 1 ? "Unmark" : "Mark"} ${tracker.name}`}
                          >
                            <Check size={19} aria-hidden="true" />
                          </button>
                        )}

                        {(tracker.type === "number" || tracker.type === "time") && (
                          <div className="stepper-control">
                            <button
                              type="button"
                              aria-label={`Decrease ${tracker.name}`}
                              onClick={() => setTodayValue(tracker.id, value - (tracker.type === "time" ? 0.5 : 1))}
                            >
                              <Minus size={16} aria-hidden="true" />
                            </button>
                            <input
                              aria-label={`${tracker.name} value`}
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step={tracker.type === "time" ? "0.5" : "1"}
                              value={value}
                              onChange={(event) => setTodayValue(tracker.id, Number(event.target.value) || 0)}
                            />
                            <button
                              type="button"
                              aria-label={`Increase ${tracker.name}`}
                              onClick={() => setTodayValue(tracker.id, value + (tracker.type === "time" ? 0.5 : 1))}
                            >
                              <Plus size={16} aria-hidden="true" />
                            </button>
                          </div>
                        )}

                        {tracker.type === "lastDone" && (
                          <button className="last-done-control" type="button" onClick={() => markDone(tracker.id)}>
                            <Check size={15} aria-hidden="true" /> Done now
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}

          {grouped.length === 0 && (
            <div className="tracker-empty">
              <strong>Nothing needs attention.</strong>
              <p>You’re caught up.</p>
            </div>
          )}
        </div>
      </div>

      {addOpen && (
        <div className="tracker-dialog-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.currentTarget === event.target) setAddOpen(false);
        }}>
          <section className="tracker-dialog" role="dialog" aria-modal="true" aria-labelledby="add-tracker-title">
            <div className="tracker-dialog-heading">
              <div>
                <p>New tracker</p>
                <h2 id="add-tracker-title">Track anything</h2>
              </div>
              <button type="button" aria-label="Close" onClick={() => setAddOpen(false)}><X size={18} /></button>
            </div>

            <label>
              Name
              <input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="Vacuum, vitamins, club meeting…" />
            </label>

            <label>
              Category
              <input value={category} onChange={(event) => setCategory(event.target.value)} placeholder="Room" />
            </label>

            <label>
              Type
              <span className="tracker-select-wrap">
                <select value={type} onChange={(event) => setType(event.target.value as TrackerType)}>
                  <option value="done">Done / not done</option>
                  <option value="number">Number</option>
                  <option value="time">Time</option>
                  <option value="lastDone">Last done</option>
                </select>
                <ChevronDown size={16} aria-hidden="true" />
              </span>
            </label>

            {(type === "number" || type === "time") && (
              <div className="tracker-dialog-row">
                <label>
                  Goal
                  <input type="number" min="0" step={type === "time" ? "0.5" : "1"} value={goal} onChange={(event) => setGoal(Number(event.target.value) || 0)} />
                </label>
                <label>
                  Unit
                  <input value={unit} onChange={(event) => setUnit(event.target.value)} placeholder={type === "time" ? "hr" : "x"} />
                </label>
              </div>
            )}

            {type === "lastDone" && (
              <label>
                Repeat every
                <span className="tracker-inline-field">
                  <input type="number" min="1" value={intervalDays} onChange={(event) => setIntervalDays(Number(event.target.value) || 1)} />
                  <span>days</span>
                </span>
              </label>
            )}

            <div className="tracker-dialog-actions">
              <button type="button" className="secondary" onClick={() => setAddOpen(false)}>Cancel</button>
              <button type="button" className="primary" onClick={addTracker} disabled={!name.trim()}>Add tracker</button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
