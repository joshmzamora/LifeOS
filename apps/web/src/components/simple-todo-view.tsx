"use client";

import { displayDate } from "@/lib/dates/display-date";

import type { Task, WorkSession } from "@lifeos/core";
import { ArrowUp, Check, Clock3, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChoreBoard } from "@/components/chore-board";
import { TrackerDashboardV2 } from "@/components/tracker-dashboard-v2";
import type { NewTaskInput } from "@/lib/hooks/use-lifeos-store";
import { JOSH_FALL_2026_COURSES } from "@/lib/personalization/josh-courses";
import type { useSharedTodos } from "@/lib/hooks/use-shared-todos";
import styles from "./simple-todo-view.module.css";

type TodoTab = "academic" | "personal" | "roommates" | "daily";
type TodoList = "personal" | `academic:${string}`;
type QuickFilter = "all" | "today" | "overdue" | "week";
type LegacyItem = { id: string; text: string; done: boolean };
type LegacyState = { academic?: Record<string, LegacyItem[]>; personal?: LegacyItem[] };

const LEGACY_STORAGE_KEY = "lifeos.simple-todo.v1";
const TODO_TAB_STORAGE_KEY = "lifeos.simple-todo.active-tab.v1";
const TODO_FILTER_STORAGE_KEY = "lifeos.simple-todo.filter.v1";
const LIST_PREFIX = "LifeOS list: ";
const LEGACY_PREFIX = "Legacy To Do ID: ";
const DAY_MS = 24 * 60 * 60 * 1_000;

const QUICK_FILTERS: Array<{ id: QuickFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "today", label: "Today" },
  { id: "overdue", label: "Overdue" },
  { id: "week", label: "This week" },
];

interface SimpleTodoViewProps {
  shared: ReturnType<typeof useSharedTodos>;
  tasks: Task[];
  workSessions: WorkSession[];
  onCreateTask(input: NewTaskInput, completed?: boolean, silent?: boolean): Promise<void>;
  onToggleTask(id: string): void;
  onEditTask(id: string): void;
  onDeleteTask(id: string): Promise<void>;
  onAddDetailed(): void;
  onPlanDay(): Promise<void>;
}

function normalizeTodoTab(value: string | null): TodoTab | null {
  if (value === "chores") return "roommates";
  return value === "academic" || value === "personal" || value === "roommates" || value === "daily"
    ? value
    : null;
}

function normalizeQuickFilter(value: string | null): QuickFilter | null {
  return value === "all" || value === "today" || value === "overdue" || value === "week" ? value : null;
}

function listMarker(list: TodoList): string {
  return `${LIST_PREFIX}${list}`;
}

function belongsTo(task: Task, list: TodoList): boolean {
  if (task.notes?.includes(listMarker(list))) return true;
  return list === "personal" && !task.notes?.includes(LIST_PREFIX);
}

function startOfToday(now = Date.now()): number {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function dueTime(task: Task): number | null {
  if (!task.due) return null;
  const parsed = Date.parse(task.due);
  return Number.isFinite(parsed) ? parsed : null;
}

function taskDueState(task: Task, now = Date.now()): "overdue" | "today" | "upcoming" | "none" {
  const due = dueTime(task);
  if (due === null) return "none";
  const today = startOfToday(now);
  if (due < today) return "overdue";
  if (due < today + DAY_MS) return "today";
  return "upcoming";
}

function dueLabel(task: Task): string | null {
  const dueAt = dueTime(task);
  if (dueAt === null) return null;
  const due = new Date(dueAt);
  const state = taskDueState(task);
  if (state === "overdue") return "Overdue";
  return displayDate(due);
}

function taskMatchesFilter(task: Task, filter: QuickFilter, now = Date.now()): boolean {
  if (filter === "all") return true;
  if (task.completed) return false;
  const due = dueTime(task);
  if (due === null) return false;
  const today = startOfToday(now);
  if (filter === "overdue") return due < today;
  if (filter === "today") return due >= today && due < today + DAY_MS;
  return due >= today && due < today + 7 * DAY_MS;
}

function sortTasks(items: Task[]): Task[] {
  const priorityWeight = { high: 0, normal: 1, low: 2 } as const;
  return [...items].sort((left, right) => {
    const leftDue = dueTime(left);
    const rightDue = dueTime(right);
    if (leftDue !== null || rightDue !== null) {
      if (leftDue === null) return 1;
      if (rightDue === null) return -1;
      if (leftDue !== rightDue) return leftDue - rightDue;
    }
    const priorityDifference = priorityWeight[left.priority] - priorityWeight[right.priority];
    if (priorityDifference !== 0) return priorityDifference;
    return left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id);
  });
}

function readLegacyState(): LegacyState | null {
  try {
    const oldProfile = window.localStorage.getItem("lifeos.personal-profile.v1");
    if (oldProfile && oldProfile !== "josh") return null;
    const raw = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    return raw ? JSON.parse(raw) as LegacyState : null;
  } catch {
    return null;
  }
}

export function SimpleTodoView({ shared, workSessions, onEditTask }: SimpleTodoViewProps) {
  const tasks = shared.tasks;
  const mutate = shared.mutate;
  const onCreateTask = useCallback(async (input: NewTaskInput, completed = false) => {
    const legacyId = input.notes?.split("\n").find(line => line.startsWith(LEGACY_PREFIX))?.slice(LEGACY_PREFIX.length);
    const id = legacyId ? "legacy:" + legacyId : crypto.randomUUID();
    await mutate(legacyId ? "import" : "create", id, { ...input, completed });
  }, [mutate]);
  const onToggleTask = (id: string) => { const task = tasks.find(item => item.id === id); if (task) void mutate("update", id, { completed: !task.completed }).catch(error => setMessage(error.message)); };
  const onDeleteTask = async (id: string) => { try { await mutate("delete", id, {}); } catch (error) { setMessage(error instanceof Error ? error.message : "Could not delete task."); } };
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [tab, setTab] = useState<TodoTab>("academic");
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [personalDraft, setPersonalDraft] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const migrated = useRef(new Set<string>());

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
    try {
      const savedTab = normalizeTodoTab(window.localStorage.getItem(TODO_TAB_STORAGE_KEY));
      const savedFilter = normalizeQuickFilter(window.localStorage.getItem(TODO_FILTER_STORAGE_KEY));
      if (savedTab) {
        setTab(savedTab);
        if (savedTab === "roommates") window.localStorage.setItem(TODO_TAB_STORAGE_KEY, savedTab);
      }
      if (savedFilter) setQuickFilter(savedFilter);
    } catch {
      // Remembering view state is a convenience; To Do still works without local storage.
    }
    });
    return () => cancelAnimationFrame(frame);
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
          await onCreateTask({ title: item.text, priority: "normal", schedulingType: "flexible", notes: `${listMarker(list)}\n${LEGACY_PREFIX}${item.id}` }, item.done);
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

  const currentTabTasks = useMemo(() => {
    if (tab === "personal") return tasks.filter((task) => belongsTo(task, "personal"));
    if (tab === "academic") return tasks.filter((task) => JOSH_FALL_2026_COURSES.some((course) => belongsTo(task, `academic:${course.id}`)));
    return [];
  }, [tab, tasks]);

  const filterCounts = useMemo(() => Object.fromEntries(QUICK_FILTERS.map(({ id }) => [
    id,
    currentTabTasks.filter((task) => !task.completed && taskMatchesFilter(task, id)).length,
  ])) as Record<QuickFilter, number>, [currentTabTasks]);

  function changeTab(nextTab: TodoTab) {
    setTab(nextTab);
    try {
      window.localStorage.setItem(TODO_TAB_STORAGE_KEY, nextTab);
    } catch {
      // Keep navigation responsive even if storage is unavailable.
    }
  }

  function changeQuickFilter(nextFilter: QuickFilter) {
    setQuickFilter(nextFilter);
    try {
      window.localStorage.setItem(TODO_FILTER_STORAGE_KEY, nextFilter);
    } catch {
      // Filtering remains usable when storage is unavailable.
    }
  }

  async function addTask(text: string, list: TodoList, draftKey: string) {
    const title = text.trim();
    if (!title || busy === draftKey) return;
    setBusy(draftKey);
    setMessage(null);
    try {
      await onCreateTask({ title, priority: "normal", schedulingType: "flexible", notes: listMarker(list) });
      if (list === "personal") setPersonalDraft("");
      else setDrafts((current) => ({ ...current, [draftKey]: "" }));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "That task could not be added.");
    } finally {
      setBusy(null);
    }
  }

  function renderTask(task: Task) {
    const due = dueLabel(task);
    const planned = plannedTaskIds.has(task.id);
    const dueState = taskDueState(task);
    const metadata = [due, task.priority === "high" ? "High priority" : null, task.estimatedMinutes ? `${task.estimatedMinutes} min` : null, planned ? "Planned" : null].filter(Boolean).join(" · ");
    return (
      <li className={styles.item} key={task.id} data-done={task.completed} data-due-state={dueState} data-priority={task.priority}>
        <button className={styles.check} type="button" onClick={() => onToggleTask(task.id)} aria-label={task.completed ? "Mark incomplete" : "Mark complete"}>
          {task.completed ? <Check aria-hidden="true" size={13} strokeWidth={3} /> : null}
        </button>
        {editingId === task.id ? <input className={styles.inlineTitle} autoFocus value={editingTitle} maxLength={500} aria-label="Edit task title" onChange={event => setEditingTitle(event.target.value)} onBlur={() => {
          if (editingTitle.trim() && editingTitle.trim() !== task.title) {
            void mutate("update", task.id, { title: editingTitle }).then(() => setEditingId(null)).catch(error => setMessage(error.message));
          } else setEditingId(null);
        }} onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing) event.currentTarget.blur(); if (event.key === "Escape") setEditingId(null); }} /> : <button className={styles.itemText} type="button" onClick={() => { setEditingId(task.id); setEditingTitle(task.title); }}>
          <span>{task.title}</span>
          {metadata && <small>{metadata}</small>}
        </button>}
        <button className={styles.delete} type="button" onClick={() => void onDeleteTask(task.id)} aria-label={`Delete ${task.title}`}><Trash2 aria-hidden="true" size={15} /></button>
      </li>
    );
  }

  function renderList(items: Task[], list: TodoList, draft: string, draftKey: string, label: string) {
    const open = sortTasks(items.filter((item) => !item.completed && taskMatchesFilter(item, quickFilter)));
    const completed = quickFilter === "all" ? sortTasks(items.filter((item) => item.completed)) : [];
    return (
      <>
        <ul className={styles.list}>
          {open.map(renderTask)}
          {open.length === 0 && quickFilter !== "all" && <li className={`${styles.filterEmpty} lifeos-empty`}>Nothing {quickFilter === "overdue" ? "overdue" : quickFilter === "today" ? "due today" : "due this week"}.</li>}
          <li className={styles.addRow}>
            <span className={styles.bullet} aria-hidden="true"><Plus size={18} /></span>
            <input
              value={draft}
              onChange={(event) => {
                if (list === "personal") setPersonalDraft(event.target.value);
                else setDrafts((current) => ({ ...current, [draftKey]: event.target.value }));
              }}
              maxLength={500}
              onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); void addTask(draft, list, draftKey); } }}
              placeholder="Add a task…"
              aria-label={`Add task to ${label}`}
            />
            <button type="button" disabled={!draft.trim() || busy === draftKey} onClick={() => void addTask(draft, list, draftKey)} aria-label={`Add task to ${label}`}><ArrowUp aria-hidden="true" size={17} /></button>
          </li>
        </ul>
        {completed.length > 0 && <details className={styles.completed}><summary>Completed <span>{completed.length}</span></summary><ul className={styles.list}>{completed.map(renderTask)}</ul></details>}
      </>
    );
  }

  const showQuickFilters = tab === "academic" || tab === "personal";
  const openCount = tasks.filter(task => !task.completed).length;
  const saved = shared.status.startsWith("All changes saved");

  return (
    <div className={`view ${styles.view}`} data-simple-todo-view="true">
      <header className={styles.header}>
        <div><h1>To Do</h1><div className={styles.subtitle}>Josh’s list <span aria-hidden="true">·</span> {openCount} open</div></div>
        <button className={styles.syncStatus} data-saved={saved} type="button" onClick={() => void shared.retry()} aria-label={`Retry task sync. ${shared.status}`} title={shared.status}><span className={styles.statusDot} aria-hidden="true" /><span role="status">{saved ? "All saved" : shared.status}</span></button>
      </header>
      <div className={styles.tabs} role="tablist" aria-label="To do sections">
        {(["academic", "personal", "roommates", "daily"] as const).map((item) => <button key={item} type="button" role="tab" aria-selected={tab === item} data-active={tab === item} onClick={() => changeTab(item)}>{item === "academic" ? "Academic" : item === "personal" ? "Personal" : item === "roommates" ? "Roommates" : "Daily"}</button>)}
      </div>

      {showQuickFilters && (
        <nav className={styles.quickFilters} aria-label="Filter tasks by due date">
          {QUICK_FILTERS.map((filter) => (
            <button type="button" key={filter.id} aria-pressed={quickFilter === filter.id} data-active={quickFilter === filter.id} onClick={() => changeQuickFilter(filter.id)}>
              {filter.label}{filter.id !== "all" && filterCounts[filter.id] > 0 ? <span>{filterCounts[filter.id]}</span> : null}
            </button>
          ))}
        </nav>
      )}

      {message && <p className={styles.message} role="status">{message}</p>}

      {tab === "academic" && <main className={styles.document} role="tabpanel">{JOSH_FALL_2026_COURSES.map((course) => {
        const list = `academic:${course.id}` as const;
        const courseTasks = tasks.filter(task => belongsTo(task, list));
        const remaining = courseTasks.filter(task => !task.completed).length;
        return <section className={styles.section} key={course.id}><div className={styles.courseHeading}><div><h2>{course.code}</h2>{course.title !== course.code ? <p>{course.title}</p> : null}</div><span className={styles.sectionCount} aria-label={`${remaining} open tasks`}>{remaining}</span></div>{renderList(courseTasks, list, drafts[course.id] ?? "", course.id, course.code)}</section>;
      })}</main>}

      {tab === "personal" && <main className={styles.document} role="tabpanel"><section className={styles.section}><div className={styles.personalHeading}><h2>Personal</h2></div>{renderList(tasks.filter((task) => belongsTo(task, "personal")), "personal", personalDraft, "personal", "Personal")}</section></main>}

      {tab === "roommates" && <main className={styles.document} role="tabpanel"><ChoreBoard tasks={tasks} onCreateTask={onCreateTask} onToggleTask={onToggleTask} onEditTask={onEditTask} onDeleteTask={onDeleteTask} /></main>}

      {tab === "daily" && <main className={`${styles.document} ${styles.daily}`} role="tabpanel"><div className={styles.dailyIntro}><Clock3 size={17} /><span><strong>Keep this lightweight.</strong> Track only signals that change what you do next.</span></div><TrackerDashboardV2 embedded compact showStudyPanel={false} /></main>}
    </div>
  );
}
