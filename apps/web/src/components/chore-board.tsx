"use client";
import { profileLocalStorage } from "@/lib/storage/profile-storage";
import type { Task } from "@lifeos/core";
import { Bell, BellOff, Check, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { NewTaskInput } from "@/lib/hooks/use-lifeos-store";
import { completeRecurringChore } from "@/lib/todos/complete-recurring-chore";
import {
  CHORE_FREQUENCIES as FREQUENCIES,
  CHORE_PROFILES as PROFILES,
  assigneeLabel,
  buildChoreNotes,
  choreMeta,
  choreTaskInput as taskInput,
  dueText,
  frequencyLabel,
  isChore,
  isChoreDueNow as isDueNow,
  isChoreOverdue as isOverdue,
  nextChoreDue as nextDue,
  normalizeChoreView,
  sortChores,
  type ChoreAssignee,
  type ChoreFrequency,
  type ChoreMeta,
  type ChoreScope,
  type ChoreView,
} from "@/lib/todos/chore-model";
import { ensureNotificationPermission, readNotificationPermission } from "@/lib/permissions/browser-permissions";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import styles from "./chore-board.module.css";

interface ChoreBoardProps {
  tasks: Task[];
  onCreateTask(input: NewTaskInput, completed?: boolean, silent?: boolean): Promise<void>;
  onToggleTask(id: string): Promise<void>;
  onUpdateTask(id: string, input: NewTaskInput): Promise<void>;
  onEditTask(id: string): void;
  onDeleteTask(id: string): Promise<void>;
}

const CHORE_ALERTS_STORAGE_KEY = "lifeos.chores.alerts.v1";
const CHORE_VIEW_STORAGE_KEY = "lifeos.chores.view.v1";
const CHORE_ALERT_SENT_PREFIX = "lifeos.chores.alert-sent.v1";

export function ChoreBoard({ tasks, onCreateTask, onToggleTask, onUpdateTask, onEditTask, onDeleteTask }: ChoreBoardProps) {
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
    const frame = window.requestAnimationFrame(() => {
      try {
        setActiveProfileId((resolvePersonalProfile(profileLocalStorage())?.id as ChoreAssignee | undefined) ?? "josh");
        setAlertsEnabled(profileLocalStorage().getItem(CHORE_ALERTS_STORAGE_KEY) !== "0");
        setView(normalizeChoreView(profileLocalStorage().getItem(CHORE_VIEW_STORAGE_KEY)) ?? "mine");
        setPermission(readNotificationPermission());
      } catch {
        setActiveProfileId("josh");
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!alertsEnabled || permission !== "granted" || dueChores.length === 0) return;
    const notify = async () => {
      for (const task of dueChores) {
        const dateKey = new Date().toISOString().slice(0, 10);
        const storageKey = `${CHORE_ALERT_SENT_PREFIX}.${task.id}.${dateKey}`;
        try {
          if (profileLocalStorage().getItem(storageKey) === "1") continue;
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
              data: { url: "/?view=roommates" },
            });
          } else if (typeof Notification !== "undefined") {
            new Notification(`Chore: ${task.title}`, { body, tag: `lifeos-chore-${task.id}` });
          }
          try { profileLocalStorage().setItem(storageKey, "1"); } catch { /* no-op */ }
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
    try { profileLocalStorage().setItem(CHORE_VIEW_STORAGE_KEY, nextView); } catch { /* no-op */ }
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
      await onUpdateTask(task.id, taskInput(task, nextMeta, due));
      setEditingId(null);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "LifeOS could not update that chore.");
    } finally {
      setBusy(null);
    }
  }

  async function toggleChore(task: Task) {
    if (busy) return;
    const meta = choreMeta(task);
    setBusy(task.id);
    setMessage(null);
    try {
      if (task.completed) {
        await onToggleTask(task.id);
        return;
      }
      const current = new Date();
      const anchor = task.due ? new Date(task.due) : current;
      const from = Number.isFinite(anchor.getTime()) && anchor.getTime() > current.getTime() ? anchor : current;
      await completeRecurringChore({
        complete: () => onToggleTask(task.id),
        createNext: () => onCreateTask(taskInput(task, meta, nextDue(meta.frequency, from)), false, true),
        restore: () => onToggleTask(task.id),
      });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "LifeOS could not complete and roll this chore forward.");
    } finally {
      setBusy(null);
    }
  }

  async function deleteChore(task: Task) {
    if (busy) return;
    setBusy(task.id);
    setMessage(null);
    try {
      await onDeleteTask(task.id);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "That chore could not be deleted.");
    } finally {
      setBusy(null);
    }
  }

  async function enableAlerts() {
    const result = await ensureNotificationPermission();
    setPermission(result);
    if (result === "granted") {
      setAlertsEnabled(true);
      try { profileLocalStorage().setItem(CHORE_ALERTS_STORAGE_KEY, "1"); } catch { /* no-op */ }
      setMessage("Chore alerts are on for the active profile.");
    } else if (result === "denied") {
      setMessage("Notifications are blocked in your browser or system settings.");
    } else {
      setMessage("This browser could not enable chore notifications.");
    }
  }

  function muteAlerts() {
    setAlertsEnabled(false);
    try { profileLocalStorage().setItem(CHORE_ALERTS_STORAGE_KEY, "0"); } catch { /* no-op */ }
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
        <button className={styles.delete} type="button" disabled={busy === task.id} onClick={() => void deleteChore(task)} aria-label={`Delete ${task.title}`}><Trash2 aria-hidden="true" size={15} /></button>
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
        {open.length > 0 ? <ul className={styles.list}>{open.map(renderChore)}</ul> : <p className={`${styles.empty} lifeos-empty`}>No {title.toLowerCase()} chores yet. Add one above when it becomes real.</p>}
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

      <label className={styles.mobileFilter}>
        <span>Show</span>
        <select aria-label="Show chores for" value={view} onChange={event => changeView(event.target.value as ChoreView)}>
          {viewOptions.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
        </select>
      </label>

      <nav className={`${styles.viewFilters} lifeos-filters`} aria-label="Filter chores by roommate">
        {viewOptions.map((option) => <button type="button" key={option.id} aria-pressed={view === option.id} data-active={view === option.id} onClick={() => changeView(option.id)}>{option.label}</button>)}
      </nav>

      <div className={styles.composer}>
        <input value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void addChore(); }} placeholder="Add a chore" aria-label="Chore name" />
        <button type="button" disabled={busy === "add" || !draft.trim()} onClick={() => void addChore()}><Plus size={15} aria-hidden="true" /> Add</button>
        <details className={styles.composerOptions}>
          <summary>Assignment and repeat</summary>
          <div>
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
          </div>
        </details>
      </div>

      <div className={styles.sectionGrid}>
        {renderSection("Personal", personalChores)}
        {renderSection("Shared suite", sharedChores)}
      </div>
    </div>
  );
}
