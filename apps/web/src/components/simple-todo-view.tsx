"use client";

import { displayDate } from "@/lib/dates/display-date";

import type { Task, WorkSession } from "@lifeos/core";
import { ArrowUp, Check, Clock3, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChoreBoard } from "@/components/chore-board";
import { TrackerDashboardV2 } from "@/components/tracker-dashboard-v2";
import type { NewTaskInput } from "@/lib/hooks/use-lifeos-store";
import type { useSharedTodos } from "@/lib/hooks/use-shared-todos";
import { JOSH_FALL_2026_COURSES } from "@/lib/personalization/josh-courses";
import styles from "./simple-todo-view.module.css";

type TodoTab = "tasks" | "roommates" | "completed" | "daily";
type TodoList = "personal" | `academic:${string}`;
type LegacyItem = { id: string; text: string; done: boolean };
type LegacyState = { academic?: Record<string, LegacyItem[]>; personal?: LegacyItem[] };
type CourseSection = { id: string; code: string; title: string };

const LEGACY_STORAGE_KEY = "lifeos.simple-todo.v1";
const TODO_TAB_STORAGE_KEY = "lifeos.simple-todo.active-tab.v1";
const CUSTOM_COURSES_STORAGE_KEY = "lifeos.simple-todo.custom-courses.v1";
const LIST_PREFIX = "LifeOS list: ";
const LEGACY_PREFIX = "Legacy To Do ID: ";
const DAY_MS = 24 * 60 * 60 * 1_000;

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
  if (value === "academic" || value === "personal") return "tasks";
  return value === "tasks" || value === "roommates" || value === "completed" || value === "daily"
    ? value
    : null;
}

function listMarker(list: TodoList): string {
  return `${LIST_PREFIX}${list}`;
}

function belongsTo(task: Task, list: TodoList): boolean {
  if (task.notes?.includes(listMarker(list))) return true;
  return list === "personal" && !task.notes?.includes(LIST_PREFIX);
}

function readCustomCourses(): CourseSection[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_COURSES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((value) => {
      if (!value || typeof value !== "object") return [];
      const candidate = value as Partial<CourseSection>;
      if (typeof candidate.id !== "string" || typeof candidate.code !== "string") return [];
      const code = candidate.code.trim();
      if (!code) return [];
      const title = typeof candidate.title === "string" && candidate.title.trim() ? candidate.title.trim() : code;
      return [{ id: candidate.id, code, title }];
    });
  } catch {
    return [];
  }
}

function saveCustomCourses(courses: CourseSection[]): void {
  try {
    window.localStorage.setItem(CUSTOM_COURSES_STORAGE_KEY, JSON.stringify(courses));
  } catch {
    // Custom headings are a local UI preference; tasks still sync normally.
  }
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
  if (taskDueState(task) === "overdue") return "Overdue";
  return displayDate(due);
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

function customCourseId(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "class";
  return `custom-${slug}-${Date.now().toString(36)}`;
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
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [tab, setTab] = useState<TodoTab>("tasks");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [personalDraft, setPersonalDraft] = useState("");
  const [personalComposerOpen, setPersonalComposerOpen] = useState(false);
  const [customCourses, setCustomCourses] = useState<CourseSection[]>([]);
  const [activeCourseId, setActiveCourseId] = useState<string | null>(null);
  const [addingClass, setAddingClass] = useState(false);
  const [classDraft, setClassDraft] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const deletedTasks = useRef<Task[]>([]);
  const migrated = useRef(new Set<string>());
  const draftInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const classInputRef = useRef<HTMLInputElement | null>(null);

  const courses = useMemo<CourseSection[]>(() => [
    ...JOSH_FALL_2026_COURSES.map(course => ({ id: course.id, code: course.code, title: course.title })),
    ...customCourses,
  ], [customCourses]);

  const tasksById = useMemo(() => new Map(tasks.map(task => [task.id, task])), [tasks]);

  const taskModel = useMemo(() => {
    const personal: Task[] = [];
    const academic = new Map<string, Task[]>();
    const completed: Task[] = [];
    let openCount = 0;
    let personalOpenCount = 0;
    let academicOpenCount = 0;

    for (const task of tasks) {
      if (task.completed) {
        completed.push(task);
        continue;
      }

      openCount += 1;
      const academicMarker = task.notes?.split("\n").find(line => line.startsWith(`${LIST_PREFIX}academic:`));
      if (academicMarker) {
        const courseId = academicMarker.slice(`${LIST_PREFIX}academic:`.length).trim();
        const list = academic.get(courseId) ?? [];
        list.push(task);
        academic.set(courseId, list);
        academicOpenCount += 1;
      } else if (!task.notes?.includes(LIST_PREFIX) || task.notes?.includes(listMarker("personal"))) {
        personal.push(task);
        personalOpenCount += 1;
      }
    }

    personal.sort((left, right) => sortTasks([left, right])[0] === left ? -1 : 1);
    for (const [courseId, courseTasks] of academic) academic.set(courseId, sortTasks(courseTasks));
    completed.sort((left, right) => (right.completedAt ?? right.updatedAt).localeCompare(left.completedAt ?? left.updatedAt));

    return { personal, academic, completed, openCount, personalOpenCount, academicOpenCount };
  }, [tasks]);

  const onToggleTask = useCallback((id: string) => {
    const task = tasksById.get(id);
    if (task) void mutate("update", id, { completed: !task.completed }).catch(error => setMessage(error.message));
  }, [mutate, tasksById]);

  const onDeleteTask = useCallback(async (id: string) => {
    const task = tasksById.get(id);
    if (!task) return;
    deletedTasks.current.push(task);
    try {
      await mutate("delete", id, {});
      setMessage(`Deleted “${task.title}”`);
    } catch (error) {
      const latest = deletedTasks.current.at(-1);
      if (latest?.id === id) deletedTasks.current.pop();
      setMessage(error instanceof Error ? error.message : "Could not delete task.");
    }
  }, [mutate, tasksById]);

  const undoLastDelete = useCallback(async () => {
    const task = deletedTasks.current.pop();
    if (!task) return;
    try {
      // Re-create with a fresh id so undo never depends on a deleted id being reusable server-side.
      await mutate("create", crypto.randomUUID(), task);
      setMessage(`Restored “${task.title}”`);
    } catch (error) {
      deletedTasks.current.push(task);
      setMessage(error instanceof Error ? error.message : "Could not restore task.");
    }
  }, [mutate]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const savedTab = normalizeTodoTab(window.localStorage.getItem(TODO_TAB_STORAGE_KEY));
        if (savedTab) {
          setTab(savedTab);
          if (savedTab === "roommates") window.localStorage.setItem(TODO_TAB_STORAGE_KEY, savedTab);
        }
        setCustomCourses(readCustomCourses());
      } catch {
        // Remembering view state is a convenience; To Do still works without local storage.
      }
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (addingClass) classInputRef.current?.focus();
  }, [addingClass]);

  useEffect(() => {
    const legacy = readLegacyState();
    if (!legacy) return;
    const candidates: Array<{ item: LegacyItem; list: "personal" | `academic:${string}` }> = [
      ...(legacy.personal ?? []).map(item => ({ item, list: "personal" as const })),
      ...Object.entries(legacy.academic ?? {}).flatMap(([courseId, items]) =>
        (Array.isArray(items) ? items : []).map(item => ({ item, list: `academic:${courseId}` as const }))),
    ];
    const pending = candidates.filter(({ item }) => !migrated.current.has(item.id)
      && !tasks.some(task => task.notes?.includes(`${LEGACY_PREFIX}${item.id}`)));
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
    .filter(session => session.status === "planned" || session.status === "in_progress")
    .map(session => session.taskId)), [workSessions]);

  function changeTab(nextTab: TodoTab) {
    setTab(nextTab);
    try {
      window.localStorage.setItem(TODO_TAB_STORAGE_KEY, nextTab);
    } catch {
      // Keep navigation responsive even if storage is unavailable.
    }
  }

  function openClassComposer() {
    setClassDraft("");
    setAddingClass(true);
  }

  function addClass() {
    const title = classDraft.trim();
    if (!title) return;
    const existing = courses.find(course => course.code.toLowerCase() === title.toLowerCase());
    if (existing) {
      setActiveCourseId(existing.id);
      setClassDraft("");
      setAddingClass(false);
      window.requestAnimationFrame(() => draftInputRefs.current[existing.id]?.focus());
      return;
    }
    const course: CourseSection = { id: customCourseId(title), code: title, title };
    const next = [...customCourses, course];
    setCustomCourses(next);
    saveCustomCourses(next);
    setActiveCourseId(course.id);
    setClassDraft("");
    setAddingClass(false);
    window.requestAnimationFrame(() => draftInputRefs.current[course.id]?.focus());
  }

  function focusTaskComposer() {
    setActiveCourseId(null);
    setPersonalComposerOpen(true);
    window.requestAnimationFrame(() => draftInputRefs.current.personal?.focus());
  }

  useEffect(() => {
    function handleUndoDelete(event: KeyboardEvent) {
      const isUndo = (event.ctrlKey || event.metaKey)
        && !event.altKey
        && !event.shiftKey
        && (event.key.toLowerCase() === "z" || event.code === "KeyZ");
      if (!isUndo || deletedTasks.current.length === 0) return;
      event.preventDefault();
      event.stopPropagation();
      void undoLastDelete();
    }

    window.addEventListener("keydown", handleUndoDelete, true);
    return () => window.removeEventListener("keydown", handleUndoDelete, true);
  }, [undoLastDelete]);

  useEffect(() => {
    function handleQuickAdd(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key !== "n" && event.key !== "N") return;
      const target = event.target;
      if (target instanceof HTMLElement && target.closest("input, textarea, select, button, [contenteditable='true']")) return;
      if (tab !== "tasks") return;
      event.preventDefault();
      setActiveCourseId(null);
      setPersonalComposerOpen(true);
      window.requestAnimationFrame(() => draftInputRefs.current.personal?.focus());
    }

    window.addEventListener("keydown", handleQuickAdd);
    return () => window.removeEventListener("keydown", handleQuickAdd);
  }, [tab]);

  async function addTask(text: string, list: TodoList, draftKey: string) {
    const title = text.trim();
    if (!title || busy === draftKey) return;
    setBusy(draftKey);
    setMessage(null);
    try {
      await onCreateTask({ title, priority: "normal", schedulingType: "flexible", notes: listMarker(list) });
      if (list === "personal") setPersonalDraft("");
      else setDrafts(current => ({ ...current, [draftKey]: "" }));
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
    const metadata = [due, task.priority === "high" ? "High" : null, task.estimatedMinutes ? `${task.estimatedMinutes}m` : null, planned ? "Planned" : null].filter(Boolean).join(" · ");
    return (
      <li className={styles.item} key={task.id} data-done={task.completed} data-editing={editingId === task.id} data-due-state={dueState} data-priority={task.priority}>
        <button className={styles.check} type="button" onClick={() => onToggleTask(task.id)} aria-label={task.completed ? "Mark incomplete" : "Mark complete"}>
          {task.completed ? <Check aria-hidden="true" size={12} strokeWidth={3} /> : null}
        </button>
        {editingId === task.id ? <input className={styles.inlineTitle} autoFocus value={editingTitle} maxLength={500} aria-label="Edit task title" onChange={event => setEditingTitle(event.target.value)} onBlur={() => {
          if (editingTitle.trim() && editingTitle.trim() !== task.title) {
            void mutate("update", task.id, { title: editingTitle }).then(() => setEditingId(null)).catch(error => setMessage(error.message));
          } else setEditingId(null);
        }} onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing) event.currentTarget.blur(); if (event.key === "Escape") setEditingId(null); }} /> : <button className={styles.itemText} type="button" onClick={() => { setEditingId(task.id); setEditingTitle(task.title); }}>
          <span>{task.title}</span>
          {metadata && <small>{metadata}</small>}
        </button>}
        <button className={styles.delete} type="button" onClick={() => void onDeleteTask(task.id)} aria-label={`Delete ${task.title}`}><Trash2 aria-hidden="true" size={14} /></button>
      </li>
    );
  }

  function renderList(items: Task[], list: TodoList, draft: string, draftKey: string, label: string, showComposer: boolean) {
    return (
      <>
        <ul className={styles.list}>
          {items.map(renderTask)}
          {showComposer ? (
            <li className={styles.addRow}>
              <span className={styles.bullet} aria-hidden="true"><Plus size={14} strokeWidth={2} /></span>
              <input
                ref={node => { draftInputRefs.current[draftKey] = node; }}
                value={draft}
                onFocus={() => {
                  if (list === "personal") setPersonalComposerOpen(true);
                  else setActiveCourseId(draftKey);
                }}
                onBlur={() => {
                  if (draft.trim()) return;
                  if (list === "personal") setPersonalComposerOpen(false);
                  else setActiveCourseId(current => current === draftKey ? null : current);
                }}
                onChange={event => {
                  if (list === "personal") setPersonalDraft(event.target.value);
                  else setDrafts(current => ({ ...current, [draftKey]: event.target.value }));
                }}
                maxLength={500}
                onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); void addTask(draft, list, draftKey); } }}
                placeholder={list === "personal" ? "Add a personal task…" : `Add to ${label}…`}
                aria-label={`Add task to ${label}`}
              />
              <button type="button" disabled={!draft.trim() || busy === draftKey} onClick={() => void addTask(draft, list, draftKey)} aria-label={`Add task to ${label}`}><ArrowUp aria-hidden="true" size={15} /></button>
            </li>
          ) : null}
        </ul>
      </>
    );
  }

  const openCount = taskModel.openCount;
  const personalTasks = taskModel.personal;
  const personalOpenCount = taskModel.personalOpenCount;
  const academicOpenCount = taskModel.academicOpenCount;
  const completedTasks = taskModel.completed;
  const undoAvailable = deletedTasks.current.length > 0;
  const saved = shared.status.startsWith("All changes saved");

  useEffect(() => {
    if (!message || undoAvailable) return;
    const timer = window.setTimeout(() => setMessage(null), 2400);
    return () => window.clearTimeout(timer);
  }, [message, undoAvailable]);

  return (
    <div className={`view ${styles.view}`} data-simple-todo-view="true" data-active-tab={tab}>
      <header className={styles.header}>
        <div><h1>To Do</h1><div className={styles.subtitle}>Josh’s list <span aria-hidden="true">·</span> {openCount} open</div></div>
        <button className={styles.syncStatus} data-saved={saved} type="button" onClick={() => void shared.retry()} aria-label={`Retry task sync. ${shared.status}`} title={shared.status}><span className={styles.statusDot} aria-hidden="true" /><span role="status">{saved ? "All saved" : shared.status}</span></button>
      </header>

      <div className={styles.tabs} role="tablist" aria-label="To do sections">
        {(["tasks", "roommates", "completed", "daily"] as const).map(item => <button key={item} type="button" role="tab" aria-selected={tab === item} data-active={tab === item} onClick={() => changeTab(item)}>{item === "tasks" ? "Tasks" : item === "roommates" ? "Roommates" : item === "completed" ? "Completed" : "Daily"}</button>)}
      </div>

      {tab === "tasks" && (
        <div className={styles.commandBar}>
          <div className={styles.docToolbar} role="toolbar" aria-label="To do actions">
            <button type="button" onClick={focusTaskComposer} aria-keyshortcuts="N"><Plus size={14} /> Task</button>
            <button type="button" onClick={openClassComposer}><Plus size={14} /> Class</button>
          </div>
        </div>
      )}

      {message && <div className={styles.message} role="status"><span>{message}</span>{undoAvailable ? <button type="button" onClick={() => void undoLastDelete()}>Undo</button> : null}</div>}

      {tab === "tasks" && (
        <main className={`${styles.document} ${styles.tasksDocument}`} role="tabpanel">
          <section className={styles.personalSection}>
            <div className={styles.groupHeading}><span>Personal</span>{personalOpenCount > 0 ? <small>{personalOpenCount}</small> : null}</div>
            {renderList(personalTasks, "personal", personalDraft, "personal", "Personal", personalComposerOpen)}
          </section>

          <section className={styles.academicBlock}>
            <div className={styles.groupHeading}><span>Academic</span>{academicOpenCount > 0 ? <small>{academicOpenCount}</small> : null}</div>
            <div className={styles.academicDocument}>
              {courses.map(course => {
                const list = `academic:${course.id}` as const;
                const courseTasks = taskModel.academic.get(course.id) ?? [];
                const remaining = courseTasks.length;
                const active = activeCourseId === course.id;
                return (
                  <section className={styles.section} key={course.id} data-active={active} data-empty={remaining === 0}>
                    <button className={styles.courseHeading} type="button" data-active={active} title={course.title} onClick={() => {
                      setPersonalComposerOpen(false);
                      setActiveCourseId(course.id);
                      window.requestAnimationFrame(() => draftInputRefs.current[course.id]?.focus());
                    }}>
                      <span className={styles.courseLabel}>
                        <strong>{course.code}</strong>
                        {course.title !== course.code ? <small>{course.title}</small> : null}
                      </span>
                      {remaining > 0 ? <span className={styles.sectionCount} aria-label={`${remaining} open tasks`}>{remaining}</span> : null}
                    </button>
                    <div className={styles.nestedList}>
                      {renderList(courseTasks, list, drafts[course.id] ?? "", course.id, course.code, active)}
                    </div>
                  </section>
                );
              })}

              {addingClass ? (
                <div className={styles.classComposer}>
                  <span className={styles.classBullet} aria-hidden="true"><Plus size={14} strokeWidth={2} /></span>
                  <input
                    ref={classInputRef}
                    value={classDraft}
                    maxLength={120}
                    onChange={event => setClassDraft(event.target.value)}
                    onKeyDown={event => {
                      if (event.key === "Enter" && !event.nativeEvent.isComposing) addClass();
                      if (event.key === "Escape") setAddingClass(false);
                    }}
                    placeholder="Class name"
                    aria-label="New class name"
                  />
                  <button type="button" disabled={!classDraft.trim()} onClick={addClass}>Add</button>
                  <button type="button" onClick={() => setAddingClass(false)}>Cancel</button>
                </div>
              ) : null}
            </div>
          </section>
        </main>
      )}

      {tab === "roommates" && <main className={styles.document} role="tabpanel"><ChoreBoard tasks={tasks} onCreateTask={onCreateTask} onToggleTask={onToggleTask} onEditTask={onEditTask} onDeleteTask={onDeleteTask} /></main>}

      {tab === "completed" && (
        <main className={`${styles.document} ${styles.completedDocument}`} role="tabpanel">
          {completedTasks.length > 0
            ? <ul className={styles.list}>{completedTasks.map(renderTask)}</ul>
            : <p className={styles.completedEmpty}>Nothing completed yet.</p>}
        </main>
      )}

      {tab === "daily" && <main className={`${styles.document} ${styles.daily}`} role="tabpanel"><div className={styles.dailyIntro}><Clock3 size={17} /><span><strong>Keep this lightweight.</strong> Track only signals that change what you do next.</span></div><TrackerDashboardV2 embedded compact showStudyPanel={false} /></main>}
    </div>
  );
}
