"use client";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

import { displayDate } from "@/lib/dates/display-date";

import type { Task, WorkSession } from "@lifeos/core";
import { ArrowUp, Check, ChevronDown, Clock3, GraduationCap, Plus, SlidersHorizontal, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TrackerDashboardV2 } from "@/components/tracker-dashboard-v2";
import type { NewTaskInput } from "@/lib/hooks/use-lifeos-store";
import type { useSharedTodos } from "@/lib/hooks/use-shared-todos";
import { loadAcademicWorkspace } from "@/lib/academics/academic-workspace";
import {
  TODO_LEGACY_ID_PREFIX,
  buildTodoTaskModel,
  todoDueState,
  todoDueTime,
  todoListMarker,
  todoPlacedNotes,
  todoTaskList,
  type TodoList,
} from "@/lib/todos/simple-todo-model";
import styles from "./simple-todo-view.module.css";

type TodoTab = "tasks" | "completed" | "daily";
type LegacyItem = { id: string; text: string; done: boolean };
type LegacyState = { academic?: Record<string, LegacyItem[]>; personal?: LegacyItem[] };
type CourseSection = { id: string; code: string; title: string };

const LEGACY_STORAGE_KEY = "lifeos.simple-todo.v1";
const TODO_TAB_STORAGE_KEY = "lifeos.simple-todo.active-tab.v1";
const CUSTOM_COURSES_STORAGE_KEY = "lifeos.simple-todo.custom-courses.v1";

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
  if (value === "chores" || value === "roommates") return "tasks";
  if (value === "academic" || value === "personal") return "tasks";
  return value === "tasks" || value === "completed" || value === "daily"
    ? value
    : null;
}

function dueLabel(task: Task): string | null {
  const dueAt = todoDueTime(task);
  if (dueAt === null) return null;
  const due = new Date(dueAt);
  if (todoDueState(task) === "overdue") return "Overdue";
  return displayDate(due);
}

function readLegacyState(): LegacyState | null {
  try {
    const oldProfile = profileLocalStorage().getItem("lifeos.personal-profile.v1");
    if (oldProfile && oldProfile !== "josh") return null;
    const raw = profileLocalStorage().getItem(LEGACY_STORAGE_KEY);
    return raw ? JSON.parse(raw) as LegacyState : null;
  } catch {
    return null;
  }
}

function customCourseId(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "class";
  return `custom-${slug}-${Date.now().toString(36)}`;
}

export function SimpleTodoView({ shared, workSessions, onAddDetailed }: SimpleTodoViewProps) {
  const tasks = shared.tasks;
  const mutate = shared.mutate;
  const onCreateTask = useCallback(async (input: NewTaskInput, completed = false) => {
    const legacyId = input.notes?.split("\n").find(line => line.startsWith(TODO_LEGACY_ID_PREFIX))?.slice(TODO_LEGACY_ID_PREFIX.length);
    const id = legacyId ? "legacy:" + legacyId : crypto.randomUUID();
    await mutate(legacyId ? "import" : "create", id, { ...input, completed });
  }, [mutate]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [tab, setTab] = useState<TodoTab>("tasks");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [personalDraft, setPersonalDraft] = useState("");
  const [personalComposerOpen, setPersonalComposerOpen] = useState(false);
  const [customCourses, setCustomCourses] = useState<CourseSection[]>([]);
  const [profileCourses, setProfileCourses] = useState<CourseSection[]>([]);
  const [activeCourseId, setActiveCourseId] = useState<string | null>(null);
  const [addingClass, setAddingClass] = useState(false);
  const [classesOpen, setClassesOpen] = useState(false);
  const [classDraft, setClassDraft] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [undoDeleteVisible, setUndoDeleteVisible] = useState(false);
  const [completingIds, setCompletingIds] = useState<Set<string>>(() => new Set());
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const deletedTasks = useRef<Task[]>([]);
  const migrated = useRef(new Set<string>());
  const draftInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const classInputRef = useRef<HTMLInputElement | null>(null);

  const courses = useMemo<CourseSection[]>(() => [
    ...profileCourses,
    ...customCourses,
  ], [customCourses, profileCourses]);

  const tasksById = useMemo(() => new Map(tasks.map(task => [task.id, task])), [tasks]);

  const taskModel = useMemo(() => buildTodoTaskModel(tasks), [tasks]);

  const onToggleTask = useCallback((id: string) => {
    const task = tasksById.get(id);
    if (!task) return;

    if (task.completed) {
      void mutate("update", id, { completed: false }).catch(error => {
        setUndoDeleteVisible(false);
        setMessage(error.message);
      });
      return;
    }

    setCompletingIds(current => {
      if (current.has(id)) return current;
      const next = new Set(current);
      next.add(id);
      return next;
    });

    window.setTimeout(() => {
      void mutate("update", id, { completed: true })
        .catch(error => {
          setUndoDeleteVisible(false);
          setMessage(error.message);
        })
        .finally(() => setCompletingIds(current => {
          const next = new Set(current);
          next.delete(id);
          return next;
        }));
    }, 170);
  }, [mutate, tasksById]);

  const onDeleteTask = useCallback(async (id: string) => {
    const task = tasksById.get(id);
    if (!task) return;
    deletedTasks.current.push(task);
    try {
      await mutate("delete", id, {});
      setUndoDeleteVisible(true);
      setMessage(`Deleted “${task.title}”`);
    } catch (error) {
      const latest = deletedTasks.current.at(-1);
      if (latest?.id === id) deletedTasks.current.pop();
      setUndoDeleteVisible(false);
      setMessage(error instanceof Error ? error.message : "Could not delete task.");
    }
  }, [mutate, tasksById]);

  const undoLastDelete = useCallback(async () => {
    const task = deletedTasks.current.pop();
    if (!task) return;
    try {
      // Re-create with a fresh id so undo never depends on a deleted id being reusable server-side.
      await mutate("create", crypto.randomUUID(), task);
      setUndoDeleteVisible(false);
      setMessage(`Restored “${task.title}”`);
    } catch (error) {
      deletedTasks.current.push(task);
      setUndoDeleteVisible(true);
      setMessage(error instanceof Error ? error.message : "Could not restore task.");
    }
  }, [mutate]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const savedTab = normalizeTodoTab(profileLocalStorage().getItem(TODO_TAB_STORAGE_KEY));
        if (savedTab) {
          setTab(savedTab);
          profileLocalStorage().setItem(TODO_TAB_STORAGE_KEY, savedTab);
        }
        setCustomCourses(readCustomCourses());
        setProfileCourses(loadAcademicWorkspace(profileLocalStorage()).courses.map(({ id, code, title }) => ({ id, code, title })));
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
      && !tasks.some(task => task.notes?.includes(`${TODO_LEGACY_ID_PREFIX}${item.id}`)));
    if (pending.length === 0) return;
    let cancelled = false;
    const migrate = async () => {
      for (const { item, list } of pending) {
        if (cancelled) return;
        migrated.current.add(item.id);
        try {
          await onCreateTask({ title: item.text, priority: "normal", schedulingType: "flexible", notes: `${todoListMarker(list)}\n${TODO_LEGACY_ID_PREFIX}${item.id}` }, item.done);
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

  const composerKeys = useMemo(() => ["personal", ...courses.map(course => course.id)], [courses]);

  function focusComposer(key: string) {
    if (key === "personal") {
      setActiveCourseId(null);
      setPersonalComposerOpen(true);
    } else {
      setPersonalComposerOpen(false);
      setActiveCourseId(key);
    }
    window.requestAnimationFrame(() => draftInputRefs.current[key]?.focus());
  }

  function moveComposer(currentKey: string, direction: -1 | 1) {
    const currentIndex = composerKeys.indexOf(currentKey);
    if (currentIndex < 0) return;
    const nextIndex = (currentIndex + direction + composerKeys.length) % composerKeys.length;
    focusComposer(composerKeys[nextIndex]);
  }

  async function moveTask(draggedId: string, targetList: TodoList, beforeId?: string) {
    const dragged = tasksById.get(draggedId);
    const sourceList = dragged ? todoTaskList(dragged) : null;
    if (!dragged || !sourceList || dragged.completed) return;

    const sourceItems = sourceList === "personal"
      ? taskModel.personal
      : taskModel.academic.get(sourceList.slice("academic:".length)) ?? [];
    const targetItems = targetList === "personal"
      ? taskModel.personal
      : taskModel.academic.get(targetList.slice("academic:".length)) ?? [];

    const nextSource = sourceItems.filter(task => task.id !== draggedId);
    const nextTarget = sourceList === targetList
      ? [...nextSource]
      : targetItems.filter(task => task.id !== draggedId);
    const insertAt = beforeId ? nextTarget.findIndex(task => task.id === beforeId) : nextTarget.length;
    nextTarget.splice(insertAt < 0 ? nextTarget.length : insertAt, 0, dragged);

    const updates = new Map<string, { task: Task; list: TodoList; order: number }>();
    if (sourceList !== targetList) {
      nextSource.forEach((task, index) => updates.set(task.id, { task, list: sourceList, order: (index + 1) * 1000 }));
    }
    nextTarget.forEach((task, index) => updates.set(task.id, { task, list: targetList, order: (index + 1) * 1000 }));

    try {
      await Promise.all([...updates.values()].map(({ task, list, order }) =>
        mutate("update", task.id, { notes: todoPlacedNotes(task, list, order) })));
    } catch (error) {
      setUndoDeleteVisible(false);
      setMessage(error instanceof Error ? error.message : "Could not move task.");
    } finally {
      setDraggingId(null);
    }
  }

  function changeTab(nextTab: TodoTab) {
    setTab(nextTab);
    try {
      profileLocalStorage().setItem(TODO_TAB_STORAGE_KEY, nextTab);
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

  function removeCustomClass(course: CourseSection, openTasks: number) {
    if (!course.id.startsWith("custom-")) return;
    if (openTasks > 0) {
      setUndoDeleteVisible(false);
      setMessage(`Move or finish ${openTasks} task${openTasks === 1 ? "" : "s"} in ${course.code} first.`);
      return;
    }

    const next = customCourses.filter(item => item.id !== course.id);
    setCustomCourses(next);
    saveCustomCourses(next);
    setActiveCourseId(current => current === course.id ? null : current);
    setDrafts(current => {
      const nextDrafts = { ...current };
      delete nextDrafts[course.id];
      return nextDrafts;
    });
    setUndoDeleteVisible(false);
    setMessage(`Removed ${course.code}.`);
  }

  function focusTaskComposer() {
    focusComposer(activeCourseId ?? "personal");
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
      const targetKey = activeCourseId ?? "personal";
      if (targetKey === "personal") setPersonalComposerOpen(true);
      window.requestAnimationFrame(() => draftInputRefs.current[targetKey]?.focus());
    }

    window.addEventListener("keydown", handleQuickAdd);
    return () => window.removeEventListener("keydown", handleQuickAdd);
  }, [activeCourseId, tab]);

  async function addTask(text: string, list: TodoList, draftKey: string) {
    const title = text.trim();
    if (!title || busy === draftKey) return;
    setBusy(draftKey);
    setUndoDeleteVisible(false);
    setMessage(null);
    try {
      await onCreateTask({ title, priority: "normal", schedulingType: "flexible", notes: todoListMarker(list) });

      if (list === "personal") {
        setPersonalDraft("");
        setPersonalComposerOpen(true);
      } else {
        setDrafts(current => ({ ...current, [draftKey]: "" }));
        setActiveCourseId(draftKey);
        setClassesOpen(false);
      }

      window.requestAnimationFrame(() => {
        draftInputRefs.current[draftKey]?.focus();
      });
    } catch (error) {
      setUndoDeleteVisible(false);
      setMessage(error instanceof Error ? error.message : "That task could not be added.");
    } finally {
      setBusy(null);
    }
  }

  function renderTask(task: Task, list?: TodoList) {
    const due = dueLabel(task);
    const planned = plannedTaskIds.has(task.id);
    const dueState = todoDueState(task);
    const metadata = [due, task.priority === "high" ? "High" : null, task.estimatedMinutes ? `${task.estimatedMinutes}m` : null, planned ? "Planned" : null].filter(Boolean).join(" · ");
    return (
      <li
        className={styles.item}
        key={task.id}
        data-done={task.completed}
        data-lifeos-task-row="true"
        data-lifeos-task-completed={task.completed}
        data-completing={completingIds.has(task.id)}
        data-dragging={draggingId === task.id}
        data-editing={editingId === task.id}
        data-due-state={dueState}
        data-priority={task.priority}
        draggable={Boolean(list) && !task.completed && editingId !== task.id}
        onDragStart={event => {
          if (!list) return;
          setDraggingId(task.id);
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", task.id);
        }}
        onDragEnd={() => setDraggingId(null)}
        onDragOver={event => {
          if (!list || !draggingId || draggingId === task.id) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
        }}
        onDrop={event => {
          if (!list) return;
          event.preventDefault();
          event.stopPropagation();
          const draggedId = draggingId ?? event.dataTransfer.getData("text/plain");
          if (draggedId && draggedId !== task.id) void moveTask(draggedId, list, task.id);
        }}
      >
        <button className={styles.check} data-lifeos-task-toggle="true" type="button" onClick={() => onToggleTask(task.id)} aria-label={task.completed ? "Mark incomplete" : "Mark complete"}>
          {task.completed ? <Check aria-hidden="true" size={12} strokeWidth={3} /> : null}
        </button>
        {editingId === task.id ? <input className={styles.inlineTitle} autoFocus value={editingTitle} maxLength={500} aria-label="Edit task title" onChange={event => setEditingTitle(event.target.value)} onBlur={() => {
          if (editingTitle.trim() && editingTitle.trim() !== task.title) {
            void mutate("update", task.id, { title: editingTitle }).then(() => setEditingId(null)).catch(error => {
              setUndoDeleteVisible(false);
              setMessage(error.message);
            });
          } else setEditingId(null);
        }} onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing) event.currentTarget.blur(); if (event.key === "Escape") setEditingId(null); }} /> : <button className={styles.itemText} data-lifeos-task-edit="true" type="button" onClick={() => { setEditingId(task.id); setEditingTitle(task.title); }}>
          <span>{task.title}</span>
          {metadata && <small>{metadata}</small>}
        </button>}
        {editingId !== task.id ? (
          <button
            className={styles.deleteTask}
            data-lifeos-task-delete="true"
            type="button"
            aria-label={`Delete ${task.title}`}
            title="Delete task"
            onClick={() => void onDeleteTask(task.id)}
          >
            <Trash2 aria-hidden="true" size={14} strokeWidth={1.8} />
          </button>
        ) : <span className={styles.rowActionSpacer} aria-hidden="true" />}
      </li>
    );
  }

  function renderList(items: Task[], list: TodoList, draft: string, draftKey: string, label: string, showComposer: boolean) {
    return (
      <>
        <ul className={styles.list}>
          {items.map(task => renderTask(task, list))}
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
                onKeyDown={event => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    void addTask(draft, list, draftKey);
                    return;
                  }
                  if (!draft.trim() && (event.key === "ArrowDown" || event.key === "ArrowRight")) {
                    event.preventDefault();
                    moveComposer(draftKey, 1);
                    return;
                  }
                  if (!draft.trim() && (event.key === "ArrowUp" || event.key === "ArrowLeft")) {
                    event.preventDefault();
                    moveComposer(draftKey, -1);
                    return;
                  }
                  if (!draft.trim() && event.key === "Escape") {
                    event.preventDefault();
                    if (list === "personal") setPersonalComposerOpen(false);
                    else setActiveCourseId(current => current === draftKey ? null : current);
                  }
                }}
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
  const dueNowCount = [...personalTasks, ...taskModel.academic.values()].flat().filter(task => {
    const state = todoDueState(task);
    return state === "overdue" || state === "today";
  }).length;
  const activeCourseCount = [...taskModel.academic.values()].filter(courseTasks => courseTasks.length > 0).length;
  const visibleCourses = classesOpen
    ? courses
    : courses.filter(course => (taskModel.academic.get(course.id)?.length ?? 0) > 0 || activeCourseId === course.id);
  const undoAvailable = undoDeleteVisible;
  const saved = shared.status.startsWith("All changes saved");

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => {
      setMessage(null);
      setUndoDeleteVisible(false);
    }, undoAvailable ? 6000 : 2400);
    return () => window.clearTimeout(timer);
  }, [message, undoAvailable]);

  return (
    <div className={`view ${styles.view}`} data-simple-todo-view="true" data-active-tab={tab}>
      <header className={styles.header}>
        <div><span className={styles.eyebrow}>Your work</span><h1>To Do</h1><div className={styles.subtitle}>{openCount} open <span aria-hidden="true">·</span> {dueNowCount} due now</div></div>
        <button className={styles.syncStatus} data-saved={saved} type="button" onClick={() => void shared.retry()} aria-label={`Retry task sync. ${shared.status}`} title={shared.status}><span className={styles.statusDot} aria-hidden="true" /><span role="status">{saved ? "All saved" : shared.status}</span></button>
      </header>

      <div className={styles.tabs} role="tablist" aria-label="To do sections">
        {(["tasks", "completed", "daily"] as const).map(item => <button key={item} type="button" role="tab" aria-selected={tab === item} data-active={tab === item} onClick={() => changeTab(item)}>{item === "tasks" ? "Tasks" : item === "completed" ? "Completed" : "Track"}</button>)}
      </div>

      {tab === "tasks" && (
        <div className={styles.commandBar}>
          <div className={styles.docToolbar} role="toolbar" aria-label="To do actions">
            <button type="button" onClick={focusTaskComposer} aria-keyshortcuts="N"><Plus size={14} /> Task</button>
            <button type="button" onClick={onAddDetailed}><SlidersHorizontal size={14} /> Details</button>
            <button type="button" data-active={classesOpen || undefined} onClick={() => setClassesOpen(current => !current)}><GraduationCap size={14} /> Classes</button>
          </div>
        </div>
      )}

      {message && <div className={styles.message} role="status"><span>{message}</span>{undoAvailable ? <button type="button" onClick={() => void undoLastDelete()}>Undo</button> : null}</div>}

      {tab === "tasks" && (
        <main className={`${styles.document} ${styles.tasksDocument}`} role="tabpanel">
          <section
            className={styles.personalSection}
            onDragOver={event => { if (draggingId) event.preventDefault(); }}
            onDrop={event => {
              event.preventDefault();
              const draggedId = draggingId ?? event.dataTransfer.getData("text/plain");
              if (draggedId) void moveTask(draggedId, "personal");
            }}
          >
            <div className={styles.groupHeading}>
              <span>Personal</span>
              {personalOpenCount > 0 ? <small>{personalOpenCount}</small> : null}
              <button className={styles.headingAdd} type="button" onClick={() => focusComposer("personal")} aria-label="Add personal task" title="Add task">
                <Plus aria-hidden="true" size={14} />
              </button>
            </div>
            {renderList(personalTasks, "personal", personalDraft, "personal", "Personal", personalComposerOpen || personalTasks.length === 0)}
          </section>

          <section className={styles.academicBlock}>
            <div className={styles.groupHeading}>
              <span>Classes</span>
              {academicOpenCount > 0 ? <small>{academicOpenCount}</small> : null}
              <button className={styles.classesToggle} type="button" aria-expanded={classesOpen} onClick={() => setClassesOpen(current => !current)}>
                {classesOpen ? "Hide empty" : activeCourseCount > 0 ? "Choose class" : "Add class task"}
                <ChevronDown aria-hidden="true" size={14} data-open={classesOpen || undefined} />
              </button>
            </div>
            {!classesOpen && academicOpenCount === 0 ? (
              <button className={styles.emptyAcademic} type="button" onClick={() => setClassesOpen(true)}>
                <span>No class work pending</span>
                <small>Choose a class only when there is something to do.</small>
              </button>
            ) : (
            <div className={styles.academicDocument}>
              {visibleCourses.map(course => {
                const list = `academic:${course.id}` as const;
                const courseTasks = taskModel.academic.get(course.id) ?? [];
                const remaining = courseTasks.length;
                const active = activeCourseId === course.id;
                return (
                  <section
                    className={styles.section}
                    key={course.id}
                    data-active={active}
                    data-empty={remaining === 0}
                    onDragOver={event => { if (draggingId) event.preventDefault(); }}
                    onDrop={event => {
                      event.preventDefault();
                      const draggedId = draggingId ?? event.dataTransfer.getData("text/plain");
                      if (draggedId) void moveTask(draggedId, list);
                    }}
                  >
                    <div className={styles.courseHeadingRow}>
                      <button className={styles.courseHeading} type="button" data-active={active} title={course.title} onClick={() => focusComposer(course.id)}>
                        <span className={styles.courseLabel}>
                          <strong>{course.code}</strong>
                          {course.title !== course.code ? <small>{course.title}</small> : null}
                        </span>
                        {remaining > 0 ? <span className={styles.sectionCount} aria-label={`${remaining} open tasks`}>{remaining}</span> : null}
                      </button>
                      <button className={styles.headingAdd} type="button" onClick={() => focusComposer(course.id)} aria-label={`Add task to ${course.code}`} title="Add task">
                        <Plus aria-hidden="true" size={14} />
                      </button>
                      {course.id.startsWith("custom-") ? (
                        <button className={styles.removeSection} type="button" onClick={() => removeCustomClass(course, remaining)} aria-label={`Remove ${course.code}`} title={remaining > 0 ? "Finish or move tasks before removing this class" : "Remove class"}>
                          <X aria-hidden="true" size={13} />
                        </button>
                      ) : null}
                    </div>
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
              ) : (
                <button className={styles.addClassInline} type="button" onClick={openClassComposer}>
                  <Plus aria-hidden="true" size={13} /> Add class
                </button>
              )}
            </div>
            )}
          </section>
        </main>
      )}

      {tab === "completed" && (
        <main className={`${styles.document} ${styles.completedDocument}`} role="tabpanel">
          {completedTasks.length > 0
            ? <ul className={styles.list}>{completedTasks.map(task => renderTask(task))}</ul>
            : <p className={styles.completedEmpty}>Nothing completed yet.</p>}
        </main>
      )}

      {tab === "daily" && <main className={`${styles.document} ${styles.daily}`} role="tabpanel"><div className={styles.dailyIntro}><Clock3 size={17} /><span><strong>Keep this lightweight.</strong> Track only signals that change what you do next.</span></div><TrackerDashboardV2 embedded compact showStudyPanel={false} /></main>}
    </div>
  );
}
