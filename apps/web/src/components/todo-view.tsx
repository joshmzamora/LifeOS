"use client";

import type { Task, WorkSession } from "@lifeos/core";
import { taskEffortSummary } from "@lifeos/core";
import {
  CalendarDays,
  Check,
  ChevronDown,
  Circle,
  Clock3,
  Flag,
  Inbox,
  ListFilter,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Sparkles,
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
  todoCounts,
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
    const value = window.sessionStorage.getItem(FILTER_STORAGE_KEY);
    return FILTERS.some((item) => item.id === value) ? value as TodoFilter : "open";
  } catch {
    return "open";
  }
}

function initialSort(): TodoSort {
  if (typeof window === "undefined") return "smart";
  try {
    const value = window.sessionStorage.getItem(SORT_STORAGE_KEY);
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
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(FILTER_STORAGE_KEY, filter);
      window.sessionStorage.setItem(SORT_STORAGE_KEY, sort);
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
        if (query) setQuery("");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [query]);

  const counts = useMemo(() => todoCounts(tasks, now), [tasks, now]);
  const visible = useMemo(
    () => sortTodoTasks(filterTodoTasks(tasks, filter, query, now), sort, now),
    [filter, now, query, sort, tasks],
  );
  const groups = useMemo(() => groupTodoTasks(visible, now), [now, visible]);
  const openMinutes = useMemo(
    () => tasks.filter((task) => !task.completed).reduce((total, task) => total + (task.estimatedMinutes ?? 0), 0),
    [tasks],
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

  return (
    <div className={`view ${styles.view}`} data-todo-view="true">
      <header className={styles.header} data-todo-header="true">
        <div className={styles.titleBlock}>
          <p className={styles.eyebrow}>Tasks</p>
          <div className={styles.titleRow}>
            <h1>To Do</h1>
            <span className={styles.openBadge} data-todo-open-count="true">{counts.open}</span>
          </div>
          <p className={styles.subtitle}>A calm home for everything you need to get done.</p>
        </div>
        <button className={styles.primaryAdd} type="button" onClick={onAdd} data-todo-add="true">
          <Plus aria-hidden="true" size={18} />
          <span>New task</span>
        </button>
      </header>

      <section className={styles.summary} aria-label="Task summary" data-todo-summary="true">
        <button type="button" data-active={filter === "open"} onClick={() => setFilter("open")}>
          <span className={styles.summaryIcon}><Sparkles aria-hidden="true" size={17} /></span>
          <span><strong>{counts.open}</strong><small>Open</small></span>
        </button>
        <button type="button" data-active={filter === "today"} onClick={() => setFilter("today")}>
          <span className={styles.summaryIcon}><CalendarDays aria-hidden="true" size={17} /></span>
          <span><strong>{counts.today}</strong><small>Today</small></span>
        </button>
        <button type="button" data-active={filter === "upcoming"} onClick={() => setFilter("upcoming")}>
          <span className={styles.summaryIcon}><Clock3 aria-hidden="true" size={17} /></span>
          <span><strong>{counts.upcoming}</strong><small>Upcoming</small></span>
        </button>
        <button type="button" data-active={filter === "completed"} onClick={() => setFilter("completed")}>
          <span className={styles.summaryIcon}><Check aria-hidden="true" size={17} /></span>
          <span><strong>{counts.completed}</strong><small>Done</small></span>
        </button>
      </section>

      <div className={styles.toolbar} data-todo-toolbar="true">
        <div className={styles.filters} aria-label="Task filters" data-todo-filters="true">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              data-active={filter === item.id}
              aria-pressed={filter === item.id}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
              {item.id === "anytime" && counts.anytime > 0 ? <span>{counts.anytime}</span> : null}
            </button>
          ))}
        </div>
        <div className={styles.tools}>
          <label className={styles.search} data-todo-search="true">
            <Search aria-hidden="true" size={16} />
            <input
              ref={searchRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search tasks"
              aria-label="Search tasks"
            />
            {query ? (
              <button type="button" onClick={() => setQuery("")} aria-label="Clear search"><X aria-hidden="true" size={14} /></button>
            ) : <kbd>/</kbd>}
          </label>
          <label className={styles.sortControl} data-todo-sort="true">
            <ListFilter aria-hidden="true" size={15} />
            <span>{selectedSort}</span>
            <ChevronDown aria-hidden="true" size={14} />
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
                  <span className={styles.groupDot} />
                  <h2>{group.label}</h2>
                  <small>{group.tasks.length}</small>
                </div>
                {group.id === "upcoming" && <span>{openMinutes > 0 ? `${Math.round(openMinutes / 60 * 10) / 10}h open work` : "Future work"}</span>}
              </header>
              <div className={styles.list} data-todo-list="true">
                {group.tasks.map((task) => {
                  const dueBucket = todoBucket(task, now);
                  const dueLabel = todoDueLabel(task, now);
                  const effort = taskEffortSummary(task, workSessions);
                  const nextSession = nextPlannedSession(task.id, workSessions, now);
                  const progress = effort.estimatedMinutes > 0
                    ? Math.min(100, Math.round((effort.completedMinutes / effort.estimatedMinutes) * 100))
                    : 0;
                  const menuOpen = menuTaskId === task.id;

                  return (
                    <article className={styles.task} key={task.id} data-completed={task.completed} data-priority={task.priority} data-todo-task="true">
                      <button
                        className={styles.check}
                        type="button"
                        onClick={() => onToggleTask(task.id)}
                        aria-label={`${task.completed ? "Mark incomplete" : "Complete"}: ${task.title}`}
                      >
                        {task.completed ? <Check aria-hidden="true" size={15} strokeWidth={3} /> : <Circle aria-hidden="true" size={22} strokeWidth={1.6} />}
                      </button>

                      <button className={styles.taskBody} type="button" onClick={() => onEditTask(task.id)}>
                        <span className={styles.taskTitle}>{task.title}</span>
                        {task.notes ? <span className={styles.notes}>{task.notes}</span> : null}
                        <span className={styles.meta}>
                          <span className={styles.due} data-bucket={dueBucket}>{dueLabel}</span>
                          <span className={styles.priority} data-todo-meta="priority"><Flag aria-hidden="true" size={12} /> {priorityLabel(task.priority)}</span>
                          {task.estimatedMinutes ? <span className={styles.estimate} data-todo-meta="estimate"><Clock3 aria-hidden="true" size={12} /> {task.estimatedMinutes} min</span> : null}
                          <span className={styles.scheduleType} data-type={task.schedulingType} data-todo-meta="schedule-type">{task.schedulingType}</span>
                          {nextSession ? <span className={styles.session} data-todo-meta="session"><CalendarDays aria-hidden="true" size={12} /> {sessionLabel(nextSession, now)}</span> : null}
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
                          aria-label={`More actions for ${task.title}`}
                          aria-expanded={menuOpen}
                          onClick={() => setMenuTaskId(menuOpen ? null : task.id)}
                        >
                          <MoreHorizontal aria-hidden="true" size={19} />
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
                })}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <section className={styles.empty}>
          <span className={styles.emptyIcon}>{query ? <Search aria-hidden="true" size={25} /> : filter === "completed" ? <Check aria-hidden="true" size={25} /> : <Inbox aria-hidden="true" size={25} />}</span>
          <h2>{query ? "No matching tasks" : filter === "completed" ? "Nothing completed yet" : "You’re clear"}</h2>
          <p>{query ? "Try a different search or clear the filter." : filter === "completed" ? "Completed tasks will collect here without cluttering your active list." : "Add a task when something deserves your attention."}</p>
          {!query && filter !== "completed" ? <button type="button" onClick={onAdd}><Plus aria-hidden="true" size={16} /> Add task</button> : null}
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
