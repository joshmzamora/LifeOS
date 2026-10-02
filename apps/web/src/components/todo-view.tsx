"use client";
import { profileSessionStorage } from "@/lib/storage/profile-storage";

import type { Task, WorkSession } from "@lifeos/core";
import { taskEffortSummary } from "@lifeos/core";
import {
  ArrowUpDown,
  CalendarDays,
  Check,
  ChevronDown,
  Circle,
  Clock3,
  Flag,
  ListFilter,
  Menu,
  MoreHorizontal,
  PanelRight,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ConfirmActionSheet } from "@/components/confirm-action-sheet";
import {
  filterTodoTasks,
  groupTodoTasks,
  sortTodoTasks,
  todoBucket,
  todoDueLabel,
  type TodoFilter,
  type TodoSort,
} from "@/lib/todo/todo-view-model";
import styles from "./todo-view.module.css";

interface TodoViewProps {
  tasks: Task[];
  workSessions: WorkSession[];
  onAdd(): void;
  onToggleTask(id: string): void;
  onEditTask(id: string): void;
  onDeleteTask(id: string): Promise<void>;
}

const FILTERS: Array<{ id: TodoFilter; label: string }> = [
  { id: "open", label: "All" },
  { id: "today", label: "Today" },
  { id: "upcoming", label: "Upcoming" },
  { id: "anytime", label: "Anytime" },
  { id: "completed", label: "Completed" },
];

const SORTS: Array<{ id: TodoSort; label: string }> = [
  { id: "smart", label: "Smart" },
  { id: "due", label: "Due date" },
  { id: "priority", label: "Priority" },
  { id: "created", label: "Newest" },
];

const FILTER_STORAGE_KEY = "lifeos.todo-filter.v1";
const SORT_STORAGE_KEY = "lifeos.todo-sort.v1";

function initialFilter(): TodoFilter {
  if (typeof window === "undefined") return "open";
  try {
    const value = profileSessionStorage().getItem(FILTER_STORAGE_KEY);
    return FILTERS.some((item) => item.id === value) ? value as TodoFilter : "open";
  } catch {
    return "open";
  }
}

function initialSort(): TodoSort {
  if (typeof window === "undefined") return "smart";
  try {
    const value = profileSessionStorage().getItem(SORT_STORAGE_KEY);
    return SORTS.some((item) => item.id === value) ? value as TodoSort : "smart";
  } catch {
    return "smart";
  }
}

function nextPlannedSession(taskId: string, sessions: WorkSession[], now: Date): WorkSession | undefined {
  return sessions
    .filter((session) => session.taskId === taskId && (session.status === "planned" || session.status === "in_progress"))
    .filter((session) => new Date(session.plannedEnd).getTime() >= now.getTime())
    .sort((left, right) => Date.parse(left.plannedStart) - Date.parse(right.plannedStart))[0];
}

function sessionLabel(session: WorkSession, now: Date): string {
  if (session.status === "in_progress") return "In progress";
  const start = new Date(session.plannedStart);
  const sameDay = start.toDateString() === now.toDateString();
  const day = sameDay ? "Today" : start.toLocaleDateString("en", { weekday: "short" });
  return `${day} ${start.toLocaleTimeString("en", { hour: "numeric", minute: "2-digit" })}`;
}

function priorityLabel(priority: Task["priority"]): string {
  if (priority === "normal") return "Normal";
  return `${priority[0].toUpperCase()}${priority.slice(1)}`;
}

export function TodoView({ tasks, workSessions, onAdd, onToggleTask, onEditTask, onDeleteTask }: TodoViewProps) {
  const [now, setNow] = useState(() => new Date());
  const [filter, setFilter] = useState<TodoFilter>(initialFilter);
  const [sort, setSort] = useState<TodoSort>(initialSort);
  const [query, setQuery] = useState("");
  const [menuTaskId, setMenuTaskId] = useState<string | null>(null);
  const [deleteTask, setDeleteTask] = useState<Task | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [completedOpen, setCompletedOpen] = useState(true);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const mobileSearchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    try {
      profileSessionStorage().setItem(FILTER_STORAGE_KEY, filter);
      profileSessionStorage().setItem(SORT_STORAGE_KEY, sort);
    } catch {
      // Remembering the view is optional.
    }
  }, [filter, sort]);

  useEffect(() => {
    const closeMenu = (event: PointerEvent) => {
      if (!(event.target instanceof Element)) return;
      if (!event.target.closest("[data-todo-menu-root]")) setMenuTaskId(null);
    };
    document.addEventListener("pointerdown", closeMenu);
    return () => document.removeEventListener("pointerdown", closeMenu);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      const editable = target instanceof Element && Boolean(target.closest("input, textarea, select, [contenteditable='true']"));
      if (event.key === "/" && !editable) {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (event.key === "Escape") {
        setMenuTaskId(null);
        setMobileSearchOpen(false);
        if (query) setQuery("");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [query]);

  useEffect(() => {
    if (!mobileSearchOpen) return;
    const frame = window.requestAnimationFrame(() => mobileSearchRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [mobileSearchOpen]);

  const visible = useMemo(
    () => sortTodoTasks(filterTodoTasks(tasks, filter, query, now), sort, now),
    [filter, now, query, sort, tasks],
  );
  const groups = useMemo(() => groupTodoTasks(visible, now), [now, visible]);
  const completedTasks = useMemo(
    () => sortTodoTasks(filterTodoTasks(tasks, "completed", query, now), sort, now),
    [now, query, sort, tasks],
  );

  async function confirmDeleteTask() {
    if (!deleteTask || deleting) return;
    setDeleting(true);
    try {
      await onDeleteTask(deleteTask.id);
      setDeleteTask(null);
      setMenuTaskId(null);
    } finally {
      setDeleting(false);
    }
  }

  const selectedSort = SORTS.find((item) => item.id === sort)?.label ?? "Smart";

  const renderTask = (task: Task) => {
    const dueBucket = todoBucket(task, now);
    const dueLabel = todoDueLabel(task, now);
    const effort = taskEffortSummary(task, workSessions);
    const nextSession = nextPlannedSession(task.id, workSessions, now);
    const progress = effort.estimatedMinutes > 0
      ? Math.min(100, Math.round((effort.completedMinutes / effort.estimatedMinutes) * 100))
      : 0;
    const menuOpen = menuTaskId === task.id;

    return (
      <article
        className={styles.task}
        key={task.id}
        data-completed={task.completed}
        data-priority={task.priority}
        data-todo-task="true"
      >
        <button
          className={styles.check}
          type="button"
          onClick={() => onToggleTask(task.id)}
          aria-label={`${task.completed ? "Mark incomplete" : "Complete"}: ${task.title}`}
        >
          {task.completed
            ? <Check aria-hidden="true" size={14} strokeWidth={3} />
            : <Circle aria-hidden="true" size={21} strokeWidth={1.5} />}
        </button>

        <button className={styles.taskBody} type="button" onClick={() => onEditTask(task.id)}>
          <span className={styles.taskTitle}>{task.title}</span>
          {task.notes ? <span className={styles.notes}>{task.notes}</span> : null}
          <span className={styles.meta}>
            <span className={styles.due} data-bucket={dueBucket}>{dueLabel}</span>
            {task.priority !== "normal" ? (
              <span className={styles.priority} data-todo-meta="priority">
                <Flag aria-hidden="true" size={11} /> {priorityLabel(task.priority)}
              </span>
            ) : null}
            {task.estimatedMinutes ? (
              <span className={styles.estimate} data-todo-meta="estimate">
                <Clock3 aria-hidden="true" size={11} /> {task.estimatedMinutes} min
              </span>
            ) : null}
            {nextSession ? (
              <span className={styles.session} data-todo-meta="session">
                <CalendarDays aria-hidden="true" size={11} /> {sessionLabel(nextSession, now)}
              </span>
            ) : null}
          </span>
          {effort.estimatedMinutes > 0 && (effort.completedMinutes > 0 || effort.committedMinutes > 0) ? (
            <span className={styles.effort} data-todo-effort="true" aria-label={`${progress}% of estimated effort completed`}>
              <span><i style={{ width: `${progress}%` }} /></span>
              <small>{effort.completedMinutes}m done{effort.committedMinutes > 0 ? ` · ${effort.committedMinutes}m planned` : ""}</small>
            </span>
          ) : null}
        </button>

        <div className={styles.menuRoot} data-todo-menu-root>
          <button
            className={styles.more}
            type="button"
            aria-label={`Task actions for ${task.title}`}
            aria-expanded={menuOpen}
            onClick={() => setMenuTaskId(menuOpen ? null : task.id)}
          >
            <span data-todo-desktop-more="true"><MoreHorizontal aria-hidden="true" size={18} /></span>
            <span data-todo-mobile-star="true"><Star aria-hidden="true" size={23} fill={menuOpen ? "currentColor" : "none"} /></span>
          </button>
          {menuOpen && (
            <div className={styles.menu} role="menu" data-todo-menu="true">
              <button type="button" role="menuitem" onClick={() => { setMenuTaskId(null); onEditTask(task.id); }}>
                <Pencil aria-hidden="true" size={15} /> Edit
              </button>
              <button type="button" role="menuitem" className={styles.menuDanger} onClick={() => setDeleteTask(task)}>
                <Trash2 aria-hidden="true" size={15} /> Delete
              </button>
            </div>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className={`view ${styles.view}`} data-todo-view="true">
      <header className={styles.header}>
        <div className={styles.titleRow}>
          <h1>To Do</h1>
        </div>
        <button className={styles.primaryAdd} type="button" onClick={onAdd} data-todo-add="true">
          <Plus aria-hidden="true" size={17} />
          <span>Add task</span>
        </button>
      </header>

      <div data-outlook-todo-sectionbar="true">
        <button
          type="button"
          data-outlook-todo-menu="true"
          aria-label="Open LifeOS menu"
          onClick={() => window.dispatchEvent(new Event("lifeos:open-mobile-drawer"))}
        >
          <Menu aria-hidden="true" size={26} />
        </button>
        <strong>Tasks</strong>
        <span data-outlook-todo-spacer="true" />
        <label data-outlook-todo-sort="true" aria-label={`Sort tasks: ${selectedSort}`}>
          <ArrowUpDown aria-hidden="true" size={23} />
          <select value={sort} onChange={(event) => setSort(event.target.value as TodoSort)} aria-label="Sort tasks">
            {SORTS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <button
          type="button"
          data-outlook-todo-search-toggle="true"
          aria-label="Search tasks"
          aria-expanded={mobileSearchOpen}
          onClick={() => setMobileSearchOpen((current) => !current)}
        >
          <PanelRight aria-hidden="true" size={23} />
        </button>
      </div>

      {mobileSearchOpen && (
        <label data-outlook-todo-mobile-search="true">
          <Search aria-hidden="true" size={20} />
          <input
            ref={mobileSearchRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search tasks"
            aria-label="Search tasks"
          />
          {query ? (
            <button type="button" onClick={() => setQuery("")} aria-label="Clear search">
              <X aria-hidden="true" size={18} />
            </button>
          ) : null}
        </label>
      )}

      <button type="button" data-outlook-todo-add="true" data-todo-add="true" onClick={onAdd}>
        <Plus aria-hidden="true" size={25} />
        <span>Add a task</span>
      </button>

      <div className={styles.toolbar}>
        <div className={styles.filters} aria-label="Task filters">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              data-active={filter === item.id}
              aria-pressed={filter === item.id}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className={styles.tools}>
          <label className={styles.search} data-todo-search="true">
            <Search aria-hidden="true" size={15} />
            <input
              ref={searchRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search"
              aria-label="Search tasks"
            />
            {query ? (
              <button type="button" onClick={() => setQuery("")} aria-label="Clear search">
                <X aria-hidden="true" size={14} />
              </button>
            ) : <kbd>/</kbd>}
          </label>
          <label className={styles.sortControl} data-todo-sort="true">
            <ListFilter aria-hidden="true" size={15} />
            <span>{selectedSort}</span>
            <ChevronDown aria-hidden="true" size={13} />
            <select value={sort} onChange={(event) => setSort(event.target.value as TodoSort)} aria-label="Sort tasks">
              {SORTS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>
        </div>
      </div>

      {visible.length > 0 ? (
        <div className={styles.groups} data-todo-groups="true">
          {groups.map((group) => (
            <section className={styles.group} key={group.id} data-group={group.id} data-todo-group="true">
              <header className={styles.groupHeader}>
                <div>
                  <h2>{group.label}</h2>
                  <small>{group.tasks.length}</small>
                </div>
              </header>
              <div className={styles.list} data-todo-list="true">
                {group.tasks.map(renderTask)}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <section className={styles.empty}>
          <h2>{query ? "No matching tasks" : filter === "completed" ? "No completed tasks" : "No tasks"}</h2>
          <p>{query ? "Try another search." : filter === "completed" ? "Completed tasks will appear here." : "Add something when it needs your attention."}</p>
          {!query && filter !== "completed" ? (
            <button type="button" onClick={onAdd} data-todo-add="true"><Plus aria-hidden="true" size={15} /> Add task</button>
          ) : null}
        </section>
      )}

      {filter !== "completed" && completedTasks.length > 0 && (
        <section data-outlook-todo-completed="true">
          <button
            type="button"
            data-outlook-todo-completed-toggle="true"
            aria-expanded={completedOpen}
            onClick={() => setCompletedOpen((current) => !current)}
          >
            <ChevronDown aria-hidden="true" size={22} data-open={completedOpen} />
            <strong>Completed</strong>
            <span>{completedTasks.length}</span>
          </button>
          {completedOpen && <div data-outlook-todo-completed-list="true">{completedTasks.map(renderTask)}</div>}
        </section>
      )}

      <ConfirmActionSheet
        open={deleteTask !== null}
        title="Delete task?"
        message={deleteTask ? `“${deleteTask.title}” will be removed. This cannot be undone.` : ""}
        confirmLabel="Delete Task"
        destructive
        pending={deleting}
        onCancel={() => setDeleteTask(null)}
        onConfirm={() => void confirmDeleteTask()}
      />
    </div>
  );
}
