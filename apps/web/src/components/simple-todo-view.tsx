"use client";

import type { Task, WorkSession } from "@lifeos/core";
import { CalendarRange, Check, Clock3, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { TrackerDashboardV2 } from "@/components/tracker-dashboard-v2";
import type { NewTaskInput } from "@/lib/hooks/use-lifeos-store";
import { JOSH_FALL_2026_COURSES } from "@/lib/personalization/josh-courses";
import styles from "./simple-todo-view.module.css";

type TodoTab = "academic" | "personal" | "chores" | "daily";
type TodoList = "personal" | "chores" | `academic:${string}`;
type LegacyItem = { id: string; text: string; done: boolean };
type LegacyState = { academic?: Record<string, LegacyItem[]>; personal?: LegacyItem[] };

const LEGACY_STORAGE_KEY = "lifeos.simple-todo.v1";
const TODO_TAB_STORAGE_KEY = "lifeos.simple-todo.active-tab.v1";
const LIST_PREFIX = "LifeOS list: ";
const LEGACY_PREFIX = "Legacy To Do ID: ";

interface SimpleTodoViewProps {
  tasks: Task[];
  workSessions: WorkSession[];
  onCreateTask(input: NewTaskInput, completed?: boolean, silent?: boolean): Promise<void>;
  onToggleTask(id: string): void;
  onEditTask(id: string): void;
  onDeleteTask(id: string): Promise<void>;
  onAddDetailed(): void;
  onPlanDay(): Promise<void>;
}

function isTodoTab(value: string | null): value is TodoTab {
  return value === "academic" || value === "personal" || value === "chores" || value === "daily";
}

function listMarker(list: TodoList): string {
  return `${LIST_PREFIX}${list}`;
}

function belongsTo(task: Task, list: TodoList): boolean {
  if (task.notes?.includes(listMarker(list))) return true;
  return list === "personal" && !task.notes?.includes(LIST_PREFIX);
}

function dueLabel(task: Task): string | null {
  if (!task.due) return null;
  const due = new Date(task.due);
  return Number.isFinite(due.getTime())
    ? due.toLocaleDateString(undefined, { month: "short", day: "numeric" })
    : null;
}

function readLegacyState(): LegacyState | null {
  try {
    const raw = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    return raw ? JSON.parse(raw) as LegacyState : null;
  } catch {
    return null;
  }
}

export function SimpleTodoView({ tasks, workSessions, onCreateTask, onToggleTask, onEditTask, onDeleteTask, onAddDetailed, onPlanDay }: SimpleTodoViewProps) {
  const [tab, setTab] = useState<TodoTab>("academic");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [personalDraft, setPersonalDraft] = useState("");
  const [choresDraft, setChoresDraft] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const migrated = useRef(new Set<string>());

  useEffect(() => {
    try {
      const savedTab = window.localStorage.getItem(TODO_TAB_STORAGE_KEY);
      if (isTodoTab(savedTab)) setTab(savedTab);
    } catch {
      // Remembering the active tab is a convenience; To Do still works without local storage.
    }
  }, []);

  useEffect(() => {
    const legacy = readLegacyState();
    if (!legacy) return;
    const candidates: Array<{ item: LegacyItem; list: "personal" | `academic:${string}` }> = [
      ...(legacy.personal ?? []).map((item) => ({ item, list: "personal" as const })),
      ...Object.entries(legacy.academic ?? {}).flatMap(([courseId, items]) =>
        (Array.isArray(items) ? items : []).map((item) => ({ item, list: `academic:${courseId}` as const }))),
    ];
    const pending = candidates.filter(({ item }) => !migrated.current.has(item.id)
      && !tasks.some((task) => task.notes?.includes(`${LEGACY_PREFIX}${item.id}`)));
    if (pending.length === 0) return;
    let cancelled = false;
    const migrate = async () => {
      for (const { item, list } of pending) {
        if (cancelled) return;
        migrated.current.add(item.id);
        try {
          await onCreateTask({ title: item.text, priority: "normal", schedulingType: "flexible", notes: `${listMarker(list)}\n${LEGACY_PREFIX}${item.id}` }, item.done, true);
        } catch {
          migrated.current.delete(item.id);
          return;
        }
      }
    };
    void migrate();
    return () => { cancelled = true; };
  }, [onCreateTask, tasks]);

  const plannedTaskIds = useMemo(() => new Set(workSessions
    .filter((session) => session.status === "planned" || session.status === "in_progress")
    .map((session) => session.taskId)), [workSessions]);

  function changeTab(nextTab: TodoTab) {
    setTab(nextTab);
    try {
      window.localStorage.setItem(TODO_TAB_STORAGE_KEY, nextTab);
    } catch {
      // Keep navigation responsive even if storage is unavailable.
    }
  }

  async function addTask(text: string, list: TodoList, draftKey: string) {
    const title = text.trim();
    if (!title || busy) return;
    setBusy(draftKey);
    setMessage(null);
    try {
      await onCreateTask({ title, priority: "normal", schedulingType: "flexible", notes: listMarker(list) });
      if (list === "personal") setPersonalDraft("");
      else if (list === "chores") setChoresDraft("");
      else setDrafts((current) => ({ ...current, [draftKey]: "" }));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "That task could not be added.");
    } finally {
      setBusy(null);
    }
  }

  async function planDay() {
    setBusy("plan");
    setMessage(null);
    try {
      await onPlanDay();
      setMessage("Open tasks were fitted around your calendar.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "LifeOS needs more detail before planning your day.");
    } finally {
      setBusy(null);
    }
  }

  function renderTask(task: Task) {
    const due = dueLabel(task);
    const planned = plannedTaskIds.has(task.id);
    return (
      <li className={styles.item} key={task.id} data-done={task.completed}>
        <button className={styles.check} type="button" onClick={() => onToggleTask(task.id)} aria-label={task.completed ? "Mark incomplete" : "Mark complete"}>
          {task.completed ? <Check aria-hidden="true" size={13} strokeWidth={3} /> : null}
        </button>
        <button className={styles.itemText} type="button" onClick={() => onEditTask(task.id)}>
          <span>{task.title}</span>
          <small>{due ? `Due ${due}` : "No deadline"}{task.estimatedMinutes ? ` · ${task.estimatedMinutes} min` : " · Add estimate"}{planned ? " · Planned" : ""}</small>
        </button>
        <button className={styles.delete} type="button" onClick={() => void onDeleteTask(task.id)} aria-label={`Delete ${task.title}`}><Trash2 aria-hidden="true" size={15} /></button>
      </li>
    );
  }

  function renderList(items: Task[], list: TodoList, draft: string, draftKey: string, label: string) {
    const open = items.filter((item) => !item.completed);
    const completed = items.filter((item) => item.completed);
    return (
      <>
        <ul className={styles.list}>
          {open.map(renderTask)}
          <li className={styles.addRow}>
            <span className={styles.bullet} aria-hidden="true">•</span>
            <input
              value={draft}
              onChange={(event) => {
                if (list === "personal") setPersonalDraft(event.target.value);
                else if (list === "chores") setChoresDraft(event.target.value);
                else setDrafts((current) => ({ ...current, [draftKey]: event.target.value }));
              }}
              onKeyDown={(event) => { if (event.key === "Enter") void addTask(draft, list, draftKey); }}
              placeholder={list === "chores" ? "Add chore" : "Add task"}
              aria-label={`Add ${list === "chores" ? "chore" : "task"} to ${label}`}
            />
            <button type="button" disabled={busy === draftKey} onClick={() => void addTask(draft, list, draftKey)} aria-label={`Add ${list === "chores" ? "chore" : "task"} to ${label}`}><Plus aria-hidden="true" size={16} /></button>
          </li>
        </ul>
        {completed.length > 0 && <details className={styles.completed}><summary>Completed <span>{completed.length}</span></summary><ul className={styles.list}>{completed.map(renderTask)}</ul></details>}
      </>
    );
  }

  return (
    <div className={`view ${styles.view}`} data-simple-todo-view="true">
      <header className={styles.header}>
        <div><h1>To Do</h1><p>Capture it once, then place it on your calendar when it matters.</p></div>
        <div className={styles.headerActions}>
          <button type="button" onClick={() => void planDay()} disabled={busy === "plan"}><CalendarRange size={15} /> {busy === "plan" ? "Planning…" : "Plan day"}</button>
          <button type="button" onClick={onAddDetailed}><Plus size={15} /> Details</button>
        </div>
      </header>
      <div className={styles.tabs} role="tablist" aria-label="To do sections">
        {(["academic", "personal", "chores", "daily"] as const).map((item) => <button key={item} type="button" role="tab" aria-selected={tab === item} data-active={tab === item} onClick={() => changeTab(item)}>{item === "academic" ? "Academic" : item === "personal" ? "Personal" : item === "chores" ? "Chores" : "Daily"}</button>)}
      </div>
      {message && <p className={styles.message} role="status">{message}</p>}

      {tab === "academic" && <main className={styles.document} role="tabpanel">{JOSH_FALL_2026_COURSES.map((course) => {
        const list = `academic:${course.id}` as const;
        return <section className={styles.section} key={course.id}><div className={styles.courseHeading}><h2>{course.code}</h2>{course.title !== course.code ? <span>{course.title}</span> : null}</div>{renderList(tasks.filter((task) => belongsTo(task, list)), list, drafts[course.id] ?? "", course.id, course.code)}</section>;
      })}</main>}

      {tab === "personal" && <main className={styles.document} role="tabpanel"><section className={styles.section}><div className={styles.personalHeading}><h2>Personal</h2></div>{renderList(tasks.filter((task) => belongsTo(task, "personal")), "personal", personalDraft, "personal", "Personal")}</section></main>}

      {tab === "chores" && <main className={styles.document} role="tabpanel"><section className={styles.section}><div className={styles.personalHeading}><h2>Chores</h2></div>{renderList(tasks.filter((task) => belongsTo(task, "chores")), "chores", choresDraft, "chores", "Chores")}</section></main>}

      {tab === "daily" && <main className={`${styles.document} ${styles.daily}`} role="tabpanel"><div className={styles.dailyIntro}><Clock3 size={17} /><span><strong>Keep this lightweight.</strong> Track only signals that change what you do next.</span></div><TrackerDashboardV2 embedded compact showStudyPanel={false} /></main>}
    </div>
  );
}
