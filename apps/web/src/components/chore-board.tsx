"use client";
import { displayDate } from "@/lib/dates/display-date";

import type { Task } from "@lifeos/core";
import { Bell, BellOff, Check, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { NewTaskInput } from "@/lib/hooks/use-lifeos-store";
import { ensureNotificationPermission, readNotificationPermission } from "@/lib/permissions/browser-permissions";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import styles from "./chore-board.module.css";

type ChoreFrequency = "daily" | "weekly" | "biweekly" | "monthly";
type ChoreScope = "personal" | "shared";
type ChoreAssignee = "josh" | "joel" | "arav" | "unassigned";
type ChoreView = "mine" | "all" | ChoreAssignee;

type ChoreMeta = {
  scope: ChoreScope;
  frequency: ChoreFrequency;
  assignee: ChoreAssignee;
  seedId?: string;
};

type ChoreSeed = ChoreMeta & { id: string; title: string };

interface ChoreBoardProps {
  tasks: Task[];
  onCreateTask(input: NewTaskInput, completed?: boolean, silent?: boolean): Promise<void>;
  onToggleTask(id: string): void;
  onEditTask(id: string): void;
  onDeleteTask(id: string): Promise<void>;
}

const CHORE_LIST_MARKER = "LifeOS list: chores";
const CHORE_SCOPE_PREFIX = "LifeOS chore scope: ";
const CHORE_FREQUENCY_PREFIX = "LifeOS chore frequency: ";
const CHORE_ASSIGNEE_PREFIX = "LifeOS chore assignee: ";
const CHORE_SEED_PREFIX = "LifeOS chore seed: ";
const CHORE_SEED_STORAGE_KEY = "lifeos.chores.seeded.v1";
const CHORE_ALERTS_STORAGE_KEY = "lifeos.chores.alerts.v1";
const CHORE_VIEW_STORAGE_KEY = "lifeos.chores.view.v1";
const CHORE_ALERT_SENT_PREFIX = "lifeos.chores.alert-sent.v1";

const PROFILES: Array<{ id: Exclude<ChoreAssignee, "unassigned">; label: string }> = [
  { id: "josh", label: "Josh" },
  { id: "joel", label: "Joel" },
  { id: "arav", label: "Arav" },
];

const FREQUENCIES: Array<{ id: ChoreFrequency; label: string }> = [
  { id: "daily", label: "Daily" },
  { id: "weekly", label: "Weekly" },
  { id: "biweekly", label: "Every 2 weeks" },
  { id: "monthly", label: "Monthly" },
];

const CHORE_SEEDS: ChoreSeed[] = [
  { id: "clean-bedroom", title: "Clean bedroom", scope: "personal", frequency: "weekly", assignee: "josh" },
  { id: "dust-room-desk", title: "Dust room/desk", scope: "personal", frequency: "weekly", assignee: "josh" },
  { id: "vacuum-room", title: "Vacuum/sweep room", scope: "personal", frequency: "weekly", assignee: "josh" },
  { id: "change-bedsheets", title: "Change bedsheets", scope: "personal", frequency: "weekly", assignee: "josh" },
  { id: "laundry", title: "Do laundry", scope: "personal", frequency: "weekly", assignee: "josh" },
  { id: "personal-trash", title: "Take out personal trash", scope: "personal", frequency: "weekly", assignee: "josh" },
  { id: "clean-toilet", title: "Clean toilet", scope: "shared", frequency: "weekly", assignee: "unassigned" },
  { id: "clean-shower", title: "Clean shower", scope: "shared", frequency: "weekly", assignee: "unassigned" },
  { id: "bathroom-floor", title: "Clean bathroom floor", scope: "shared", frequency: "weekly", assignee: "unassigned" },
  { id: "sink-vanity", title: "Clean sink/vanity area", scope: "shared", frequency: "weekly", assignee: "unassigned" },
  { id: "mirrors", title: "Clean mirrors", scope: "shared", frequency: "biweekly", assignee: "unassigned" },
  { id: "living-room-trash", title: "Take out living room trash", scope: "shared", frequency: "weekly", assignee: "unassigned" },
  { id: "vacuum-living-area", title: "Vacuum/sweep living area", scope: "shared", frequency: "weekly", assignee: "unassigned" },
  { id: "mop-common-area", title: "Mop living area/bathroom", scope: "shared", frequency: "biweekly", assignee: "unassigned" },
  { id: "dust-living-area", title: "Dust living area", scope: "shared", frequency: "monthly", assignee: "unassigned" },
  { id: "shared-surfaces", title: "Wipe shared counters/surfaces", scope: "shared", frequency: "weekly", assignee: "unassigned" },
];

const RESERVED_NOTE_PREFIXES = [
  "LifeOS list: ",
  CHORE_SCOPE_PREFIX,
  CHORE_FREQUENCY_PREFIX,
  CHORE_ASSIGNEE_PREFIX,
  CHORE_SEED_PREFIX,
];

function isChore(task: Task): boolean {
  return task.notes?.includes(CHORE_LIST_MARKER) === true;
}

function readNoteValue(notes: string | undefined, prefix: string): string | undefined {
  return notes?.split("\n").find((line) => line.startsWith(prefix))?.slice(prefix.length).trim();
}

function choreMeta(task: Task): ChoreMeta {
  const rawScope = readNoteValue(task.notes, CHORE_SCOPE_PREFIX);
  const rawFrequency = readNoteValue(task.notes, CHORE_FREQUENCY_PREFIX);
  const rawAssignee = readNoteValue(task.notes, CHORE_ASSIGNEE_PREFIX);
  const scope: ChoreScope = rawScope === "personal" ? "personal" : "shared";
  const frequency: ChoreFrequency = rawFrequency === "daily" || rawFrequency === "biweekly" || rawFrequency === "monthly"
    ? rawFrequency
    : "weekly";
  const assignee: ChoreAssignee = rawAssignee === "josh" || rawAssignee === "joel" || rawAssignee === "arav"
    ? rawAssignee
    : "unassigned";
  return { scope, frequency, assignee, seedId: readNoteValue(task.notes, CHORE_SEED_PREFIX) };
}

function userNotes(notes: string | undefined): string | undefined {
  const value = notes?.split("\n")
    .filter((line) => !RESERVED_NOTE_PREFIXES.some((prefix) => line.startsWith(prefix)))
    .join("\n")
    .trim();
  return value || undefined;
}

function buildChoreNotes(meta: ChoreMeta, existingNotes?: string): string {
  return [
    CHORE_LIST_MARKER,
    `${CHORE_SCOPE_PREFIX}${meta.scope}`,
    `${CHORE_FREQUENCY_PREFIX}${meta.frequency}`,
    `${CHORE_ASSIGNEE_PREFIX}${meta.assignee}`,
    meta.seedId ? `${CHORE_SEED_PREFIX}${meta.seedId}` : undefined,
    userNotes(existingNotes),
  ].filter(Boolean).join("\n");
}

function nextDue(frequency: ChoreFrequency, from = new Date()): string {
  const next = new Date(from);
  if (!Number.isFinite(next.getTime())) return nextDue(frequency, new Date());
  if (frequency === "daily") next.setDate(next.getDate() + 1);
  else if (frequency === "weekly") next.setDate(next.getDate() + 7);
  else if (frequency === "biweekly") next.setDate(next.getDate() + 14);
  else next.setMonth(next.getMonth() + 1);
  next.setHours(20, 0, 0, 0);
  return next.toISOString();
}

function frequencyLabel(frequency: ChoreFrequency): string {
  return FREQUENCIES.find((item) => item.id === frequency)?.label ?? "Weekly";
}

function assigneeLabel(assignee: ChoreAssignee): string {
  if (assignee === "unassigned") return "Unassigned";
  return PROFILES.find((profile) => profile.id === assignee)?.label ?? assignee;
}

function startOfToday(): number {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return now.getTime();
}

function isOverdue(task: Task): boolean {
  if (!task.due || task.completed) return false;
  const due = Date.parse(task.due);
  return Number.isFinite(due) && due < startOfToday();
}

function dueText(task: Task): string {
  if (!task.due) return "No due date";
  const due = new Date(task.due);
  if (!Number.isFinite(due.getTime())) return "No due date";
  const today = startOfToday();
  const dueDay = new Date(due.getFullYear(), due.getMonth(), due.getDate()).getTime();
  if (dueDay < today) return "Overdue";
  return displayDate(due);
}

function isDueNow(task: Task): boolean {
  if (!task.due || task.completed) return false;
  const due = new Date(task.due);
  if (!Number.isFinite(due.getTime())) return false;
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);
  return due.getTime() <= endOfToday.getTime();
}

function sortChores(items: Task[]): Task[] {
  return [...items].sort((left, right) => {
    if (left.completed !== right.completed) return left.completed ? 1 : -1;
    if (isOverdue(left) !== isOverdue(right)) return isOverdue(left) ? -1 : 1;
    const leftDue = left.due ? Date.parse(left.due) : Number.POSITIVE_INFINITY;
    const rightDue = right.due ? Date.parse(right.due) : Number.POSITIVE_INFINITY;
    if (leftDue !== rightDue) return leftDue - rightDue;
    return left.title.localeCompare(right.title);
  });
}

function normalizeChoreView(value: string | null): ChoreView | null {
  return value === "mine" || value === "all" || value === "josh" || value === "joel" || value === "arav" || value === "unassigned"
    ? value
    : null;
}

function taskInput(task: Task, meta: ChoreMeta, due = task.due): NewTaskInput {
  return {
    title: task.title,
    due,
    estimatedMinutes: task.estimatedMinutes,
    priority: task.priority,
    schedulingType: task.schedulingType,
    notes: buildChoreNotes(meta, task.notes),
  };
}

export function ChoreBoard({ tasks, onCreateTask, onToggleTask, onEditTask, onDeleteTask }: ChoreBoardProps) {
  const [draft, setDraft] = useState("");
  const [scope, setScope] = useState<ChoreScope>("shared");
  const [frequency, setFrequency] = useState<ChoreFrequency>("weekly");
  const [assignee, setAssignee] = useState<ChoreAssignee>("unassigned");
  const [activeProfileId, setActiveProfileId] = useState<ChoreAssignee>("josh");
  const [view, setView] = useState<ChoreView>("mine");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const [permission, setPermission] = useState(() => readNotificationPermission());
  const seeded = useRef(false);

  const chores = useMemo(() => tasks.filter(isChore), [tasks]);
  const visibleChores = useMemo(() => chores.filter((task) => {
    const meta = choreMeta(task);
    if (view === "all") return true;
    if (view === "mine") return meta.assignee === activeProfileId;
    return meta.assignee === view;
  }), [activeProfileId, chores, view]);
  const personalChores = useMemo(() => visibleChores.filter((task) => choreMeta(task).scope === "personal"), [visibleChores]);
  const sharedChores = useMemo(() => visibleChores.filter((task) => choreMeta(task).scope === "shared"), [visibleChores]);
  const dueChores = useMemo(() => chores.filter((task) => {
    const meta = choreMeta(task);
    return isDueNow(task) && (meta.assignee === "unassigned" || meta.assignee === activeProfileId);
  }), [activeProfileId, chores]);

  useEffect(() => {
    let active = true;

    queueMicrotask(() => {
      if (!active) return;
      try {
        setActiveProfileId((resolvePersonalProfile(window.localStorage)?.id as ChoreAssignee | undefined) ?? "josh");
        setAlertsEnabled(window.localStorage.getItem(CHORE_ALERTS_STORAGE_KEY) !== "0");
        setView(normalizeChoreView(window.localStorage.getItem(CHORE_VIEW_STORAGE_KEY)) ?? "mine");
        setPermission(readNotificationPermission());
      } catch {
        setActiveProfileId("josh");
      }
    });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (seeded.current) return;
    let alreadySeeded = false;
    try {
      alreadySeeded = window.localStorage.getItem(CHORE_SEED_STORAGE_KEY) === "1";
    } catch {
      // The seed markers in task notes still prevent duplicates when storage is unavailable.
    }
    if (alreadySeeded) {
      seeded.current = true;
      return;
    }
    const existingSeedIds = new Set(chores.map((task) => choreMeta(task).seedId).filter(Boolean));
    const pending = CHORE_SEEDS.filter((item) => !existingSeedIds.has(item.id));
    if (pending.length === 0) {
      seeded.current = true;
      try { window.localStorage.setItem(CHORE_SEED_STORAGE_KEY, "1"); } catch { /* no-op */ }
      return;
    }
    seeded.current = true;
    const seedChores = async () => {
      try {
        for (const item of pending) {
          await onCreateTask({
            title: item.title,
            due: nextDue(item.frequency),
            priority: "normal",
            schedulingType: "flexible",
            notes: buildChoreNotes({ ...item, seedId: item.id }),
          }, false, true);
        }
        try { window.localStorage.setItem(CHORE_SEED_STORAGE_KEY, "1"); } catch { /* no-op */ }
      } catch (error) {
        seeded.current = false;
        setMessage(error instanceof Error ? error.message : "LifeOS could not add the starter chores.");
      }
    };
    void seedChores();
  }, [chores, onCreateTask]);

  useEffect(() => {
    if (!alertsEnabled || permission !== "granted" || dueChores.length === 0) return;
    const notify = async () => {
      for (const task of dueChores) {
        const dateKey = new Date().toISOString().slice(0, 10);
        const storageKey = `${CHORE_ALERT_SENT_PREFIX}.${task.id}.${dateKey}`;
        try {
          if (window.localStorage.getItem(storageKey) === "1") continue;
        } catch {
          // A duplicate alert is preferable to silently missing an overdue chore.
        }
        const meta = choreMeta(task);
        const body = `${assigneeLabel(meta.assignee)} · ${frequencyLabel(meta.frequency)} · ${dueText(task)}`;
        try {
          if ("serviceWorker" in navigator) {
            const registration = await navigator.serviceWorker.ready;
            await registration.showNotification(`Chore: ${task.title}`, {
              body,
              tag: `lifeos-chore-${task.id}`,
              data: { url: "/#todo" },
            });
          } else if (typeof Notification !== "undefined") {
            new Notification(`Chore: ${task.title}`, { body, tag: `lifeos-chore-${task.id}` });
          }
          try { window.localStorage.setItem(storageKey, "1"); } catch { /* no-op */ }
        } catch {
          // In-app due state remains visible even if the OS rejects a notification.
        }
      }
    };
    void notify();
    const timer = window.setInterval(() => void notify(), 30 * 60_000);
    const onFocus = () => void notify();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [alertsEnabled, dueChores, permission]);

  function changeView(nextView: ChoreView) {
    setView(nextView);
    try { window.localStorage.setItem(CHORE_VIEW_STORAGE_KEY, nextView); } catch { /* no-op */ }
  }

  async function addChore() {
    const title = draft.trim();
    if (!title || busy) return;
    setBusy("add");
    setMessage(null);
    try {
      await onCreateTask({
        title,
        due: nextDue(frequency),
        priority: "normal",
        schedulingType: "flexible",
        notes: buildChoreNotes({ scope, frequency, assignee }),
      });
      setDraft("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "That chore could not be added.");
    } finally {
      setBusy(null);
    }
  }

  async function replaceChore(task: Task, patch: Partial<Pick<ChoreMeta, "scope" | "frequency" | "assignee">>) {
    if (busy) return;
    const current = choreMeta(task);
    const nextMeta = { ...current, ...patch };
    const due = patch.frequency ? nextDue(nextMeta.frequency) : task.due;
    setBusy(task.id);
    setMessage(null);
    try {
      await onCreateTask(taskInput(task, nextMeta, due), false, true);
      await onDeleteTask(task.id);
      setEditingId(null);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "LifeOS could not update that chore.");
    } finally {
      setBusy(null);
    }
  }

  async function toggleChore(task: Task) {
    if (task.completed) {
      onToggleTask(task.id);
      return;
    }
    if (busy) return;
    const meta = choreMeta(task);
    setBusy(task.id);
    setMessage(null);
    try {
      const now = new Date();
      const anchor = task.due ? new Date(task.due) : now;
      const from = Number.isFinite(anchor.getTime()) && anchor.getTime() > now.getTime() ? anchor : now;
      await onCreateTask(taskInput(task, meta, nextDue(meta.frequency, from)), false, true);
      onToggleTask(task.id);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "LifeOS could not complete and roll this chore forward.");
    } finally {
      setBusy(null);
    }
  }

  async function enableAlerts() {
    const result = await ensureNotificationPermission();
    setPermission(result);
    if (result === "granted") {
      setAlertsEnabled(true);
      try { window.localStorage.setItem(CHORE_ALERTS_STORAGE_KEY, "1"); } catch { /* no-op */ }
      setMessage("Chore alerts are on for the active profile.");
    } else if (result === "denied") {
      setMessage("Notifications are blocked in your browser or system settings.");
    } else {
      setMessage("This browser could not enable chore notifications.");
    }
  }

  function muteAlerts() {
    setAlertsEnabled(false);
    try { window.localStorage.setItem(CHORE_ALERTS_STORAGE_KEY, "0"); } catch { /* no-op */ }
    setMessage("Chore alerts are muted on this device.");
  }

  function renderChore(task: Task) {
    const meta = choreMeta(task);
    const editing = editingId === task.id;
    return (
      <li className={styles.chore} key={task.id} data-done={task.completed} data-due={isDueNow(task) || undefined} data-overdue={isOverdue(task) || undefined}>
        <button className={styles.check} type="button" disabled={busy === task.id} onClick={() => void toggleChore(task)} aria-label={task.completed ? `Restore ${task.title}` : `Complete ${task.title}`}>
          {task.completed ? <Check aria-hidden="true" size={13} strokeWidth={3} /> : null}
        </button>
        <div className={styles.choreBody}>
          <button className={styles.titleButton} type="button" onClick={() => onEditTask(task.id)}>{task.title}</button>
          <div className={styles.metaRow}>
            <span className={styles.assigneeChip} data-unassigned={meta.assignee === "unassigned" || undefined}>{assigneeLabel(meta.assignee)}</span>
            <span className={styles.metaLine}>{frequencyLabel(meta.frequency)}</span>
            <span className={styles.dueLabel}>{dueText(task)}</span>
            {!task.completed && <button className={styles.editDetails} type="button" onClick={() => setEditingId(editing ? null : task.id)}>{editing ? "Done" : "Adjust"}</button>}
          </div>
          {!task.completed && editing && (
            <div className={styles.rowControls}>
              <label><span>Assigned</span><select value={meta.assignee} disabled={busy === task.id} onChange={(event) => void replaceChore(task, { assignee: event.target.value as ChoreAssignee })}>
                <option value="unassigned">Unassigned</option>
                {PROFILES.map((profile) => <option value={profile.id} key={profile.id}>{profile.label}</option>)}
              </select></label>
              <label><span>Repeat</span><select value={meta.frequency} disabled={busy === task.id} onChange={(event) => void replaceChore(task, { frequency: event.target.value as ChoreFrequency })}>
                {FREQUENCIES.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}
              </select></label>
              <label><span>Type</span><select value={meta.scope} disabled={busy === task.id} onChange={(event) => void replaceChore(task, { scope: event.target.value as ChoreScope })}>
                <option value="personal">Personal</option>
                <option value="shared">Shared</option>
              </select></label>
            </div>
          )}
        </div>
        <button className={styles.delete} type="button" disabled={busy === task.id} onClick={() => void onDeleteTask(task.id)} aria-label={`Delete ${task.title}`}><Trash2 aria-hidden="true" size={15} /></button>
      </li>
    );
  }

  function renderSection(title: string, items: Task[]) {
    const sorted = sortChores(items);
    const open = sorted.filter((task) => !task.completed);
    const completed = sorted.filter((task) => task.completed);
    return (
      <section className={styles.section}>
        <div className={styles.sectionHeading}><h3>{title}</h3><span>{open.length} open</span></div>
        {open.length > 0 ? <ul className={styles.list}>{open.map(renderChore)}</ul> : <p className={`${styles.empty} lifeos-empty`}>Nothing open here.</p>}
        {completed.length > 0 && <details className={styles.completed}><summary>Completed <span>{completed.length}</span></summary><ul className={styles.list}>{completed.map(renderChore)}</ul></details>}
      </section>
    );
  }

  const currentProfileLabel = assigneeLabel(activeProfileId);
  const alertOn = alertsEnabled && permission === "granted";
  const viewOptions: Array<{ id: ChoreView; label: string }> = [
    { id: "mine", label: `Mine (${currentProfileLabel})` },
    { id: "all", label: "Everyone" },
    ...PROFILES.map((profile) => ({ id: profile.id as ChoreView, label: profile.label })),
    { id: "unassigned", label: "Unassigned" },
  ];

  return (
    <div className={styles.board}>
      <div className={styles.topline}>
        <div><h2>Chores</h2><p>Recurring personal and suite chores. Completing one automatically creates its next occurrence.</p></div>
        <button className={styles.alertButton} type="button" onClick={() => alertOn ? muteAlerts() : void enableAlerts()}>
          {alertOn ? <Bell size={15} aria-hidden="true" /> : <BellOff size={15} aria-hidden="true" />}
          {alertOn ? "Alerts on" : "Enable alerts"}
        </button>
      </div>

      {dueChores.length > 0 && <div className={styles.dueBanner} role="status"><strong>{dueChores.length} chore{dueChores.length === 1 ? "" : "s"} due for {currentProfileLabel}</strong><span>{dueChores.slice(0, 3).map((task) => task.title).join(" · ")}{dueChores.length > 3 ? ` · +${dueChores.length - 3} more` : ""}</span></div>}
      {message && <p className={styles.message} role="status">{message}</p>}

      <nav className={`${styles.viewFilters} lifeos-filters`} aria-label="Filter chores by roommate">
        {viewOptions.map((option) => <button type="button" key={option.id} data-active={view === option.id} onClick={() => changeView(option.id)}>{option.label}</button>)}
      </nav>

      <div className={styles.composer}>
        <input value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void addChore(); }} placeholder="Add a chore" aria-label="Chore name" />
        <select value={scope} onChange={(event) => {
          const nextScope = event.target.value as ChoreScope;
          setScope(nextScope);
          if (nextScope === "personal" && assignee === "unassigned") setAssignee(activeProfileId === "unassigned" ? "josh" : activeProfileId);
        }} aria-label="Chore type"><option value="personal">Personal</option><option value="shared">Shared</option></select>
        <select value={assignee} onChange={(event) => setAssignee(event.target.value as ChoreAssignee)} aria-label="Assignee">
          <option value="unassigned">Unassigned</option>
          {PROFILES.map((profile) => <option value={profile.id} key={profile.id}>{profile.label}</option>)}
        </select>
        <select value={frequency} onChange={(event) => setFrequency(event.target.value as ChoreFrequency)} aria-label="Repeat frequency">
          {FREQUENCIES.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}
        </select>
        <button type="button" disabled={busy === "add" || !draft.trim()} onClick={() => void addChore()}><Plus size={15} aria-hidden="true" /> Add</button>
      </div>

      <div className={styles.sectionGrid}>
        {renderSection("Personal", personalChores)}
        {renderSection("Shared suite", sharedChores)}
      </div>
    </div>
  );
}
