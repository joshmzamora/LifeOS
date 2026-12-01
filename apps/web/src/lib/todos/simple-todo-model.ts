/**
 * Canonical task list markers and sort rules; unmarked tasks remain Personal, unknown markers stay unknown.
 * See root AGENTS.md and docs/RUNTIME_DATA_FLOW.md for cross-file invariants.
 */
import type { Task } from "@lifeos/core";

export type TodoList = "personal" | `personal:${string}` | `academic:${string}`;
type TodoDueState = "overdue" | "today" | "upcoming" | "none";

const TODO_LIST_PREFIX = "LifeOS list: ";
const TODO_ORDER_PREFIX = "LifeOS order: ";
export const TODO_LEGACY_ID_PREFIX = "Legacy To Do ID: ";

export type TodoFocusFilter = "all" | "today" | "upcoming" | "overdue";
const PRIORITY_WEIGHT: Record<Task["priority"], number> = {
  high: 0,
  normal: 1,
  low: 2,
};

interface TodoTaskModel {
  personal: Task[];
  personalLists: Map<string, Task[]>;
  academic: Map<string, Task[]>;
  completed: Task[];
  openCount: number;
  personalOpenCount: number;
  academicOpenCount: number;
}

export function todoListMarker(list: TodoList): string {
  return `${TODO_LIST_PREFIX}${list}`;
}

export function todoSavedList(task: Task): string {
  const line = task.notes?.split("\n").find(value => value.startsWith(TODO_LIST_PREFIX));
  return line ? line.slice(TODO_LIST_PREFIX.length).trim() : "personal";
}

function recognizedTodoList(value: string): TodoList | null {
  if (value === "personal") return "personal";
  if (/^(academic|personal):.+$/.test(value)) return value as TodoList;
  return null;
}

export function todoTaskList(task: Task): TodoList | null {
  return recognizedTodoList(todoSavedList(task));
}

export function personalTodoList(name: string): TodoList {
  return `personal:${encodeURIComponent(name.trim())}`;
}

export function personalTodoListName(list: `personal:${string}`): string {
  const name = list.slice("personal:".length);
  try { return decodeURIComponent(name); } catch { return name; }
}

/** Recover populated lists from synced task markers when local list preferences are missing. */
export function personalTodoListNames(tasks: Task[], savedNames: string[]): string[] {
  const names = new Set(savedNames);
  for (const task of tasks) {
    const list = todoTaskList(task);
    if (list?.startsWith("personal:")) names.add(personalTodoListName(list as `personal:${string}`));
  }
  return [...names];
}

export function todoTasksInList(model: TodoTaskModel, list: TodoList): Task[] {
  if (list === "personal") return model.personal;
  if (list.startsWith("personal:")) return model.personalLists.get(list.slice("personal:".length)) ?? [];
  return model.academic.get(list.slice("academic:".length)) ?? [];
}

export function todoPlacedNotes(task: Task, list: TodoList, order: number): string {
  const rest = (task.notes ?? "")
    .split("\n")
    .filter(line => line && !line.startsWith(TODO_LIST_PREFIX) && !line.startsWith(TODO_ORDER_PREFIX));

  return [todoListMarker(list), `${TODO_ORDER_PREFIX}${order}`, ...rest].join("\n");
}

function startOfDay(now: number): number {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export function todoDueTime(task: Task): number | null {
  if (!task.due) return null;
  const parsed = Date.parse(task.due);
  return Number.isFinite(parsed) ? parsed : null;
}

export function todoDueState(task: Task, now = Date.now()): TodoDueState {
  const due = todoDueTime(task);
  if (due === null) return "none";

  const today = startOfDay(now);
  if (due < today) return "overdue";
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (due < tomorrow.getTime()) return "today";
  return "upcoming";
}

/** Open-task counts for the To Do header; completed and unknown-list tasks are excluded. */
export function todoOpenSummary(tasks: Task[], now = Date.now()): { open: number; overdue: number; today: number } {
  const summary = { open: 0, overdue: 0, today: 0 };
  for (const task of tasks) {
    if (task.completed || !todoTaskList(task)) continue;
    summary.open += 1;
    const state = todoDueState(task, now);
    if (state === "overdue") summary.overdue += 1;
    else if (state === "today") summary.today += 1;
  }
  return summary;
}

export interface TodoListPacing {
  overdue: number;
  /** Open tasks due from today through the next six days. */
  dueThisWeek: number;
  /** Earliest due time among `dueThisWeek`, when any. */
  nextDue: number | null;
  /** Summed estimates of overdue and this-week tasks; 0 when none are estimated. */
  estimatedMinutes: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Deadline pacing for one class list: what's overdue and due in the coming
 * week. Returns null when nothing open is dated in that window, so quiet
 * lists show no line. Estimates are optional; inline entry never sets one.
 */
export function todoListPacing(tasks: Task[], now = Date.now()): TodoListPacing | null {
  const today = startOfDay(now);
  const weekEnd = startOfDay(today + 7 * DAY_MS + DAY_MS / 2);
  const pacing: TodoListPacing = { overdue: 0, dueThisWeek: 0, nextDue: null, estimatedMinutes: 0 };
  for (const task of tasks) {
    if (task.completed) continue;
    const due = todoDueTime(task);
    if (due === null || due >= weekEnd) continue;
    if (due < today) pacing.overdue += 1;
    else {
      pacing.dueThisWeek += 1;
      if (pacing.nextDue === null || due < pacing.nextDue) pacing.nextDue = due;
    }
    const estimate = task.estimatedMinutes;
    if (typeof estimate === "number" && Number.isFinite(estimate) && estimate > 0) pacing.estimatedMinutes += estimate;
  }
  return pacing.overdue || pacing.dueThisWeek ? pacing : null;
}

/** "1 overdue · 2 due this week", "2 due this week · next Fri · ~2h left". */
export function todoListPacingLabel(pacing: TodoListPacing, now = Date.now()): string {
  const parts: string[] = [];
  if (pacing.overdue) parts.push(`${pacing.overdue} overdue`);
  if (pacing.dueThisWeek) parts.push(`${pacing.dueThisWeek} due this week`);
  if (!pacing.overdue && pacing.nextDue !== null) {
    const days = Math.round((startOfDay(pacing.nextDue) - startOfDay(now)) / DAY_MS);
    parts.push(days <= 0 ? "next today" : days === 1 ? "next tomorrow"
      : `next ${new Date(pacing.nextDue).toLocaleDateString(undefined, { weekday: "short" })}`);
  }
  if (pacing.estimatedMinutes > 0) {
    const minutes = Math.round(pacing.estimatedMinutes);
    const hours = Math.round(minutes / 30) / 2;
    parts.push(minutes < 60 ? `~${minutes}m left` : `~${Number.isInteger(hours) ? hours : hours.toFixed(1)}h left`);
  }
  return parts.join(" · ");
}

export function todoMatchesFocus(task: Task, filter: TodoFocusFilter, now = Date.now()): boolean {
  return !task.completed && todoTaskList(task) !== null && (filter === "all" || todoDueState(task, now) === filter);
}

/** Keep storage metadata out of editable human notes. */
export function todoHumanNotes(task: Task): string {
  return (task.notes ?? "").split("\n").filter(line => !line.startsWith(TODO_LIST_PREFIX) && !line.startsWith(TODO_ORDER_PREFIX) && !line.startsWith(TODO_LEGACY_ID_PREFIX)).join("\n").trim();
}

export function todoDetailNotes(task: Task, list: string, notes: string): string {
  const rest = (task.notes ?? "").split("\n").filter(line => !line.startsWith(TODO_LIST_PREFIX));
  return todoNotesWithDetails({ ...task, notes: [`${TODO_LIST_PREFIX}${list}`, ...rest].join("\n") }, notes);
}

export function todoNotesWithDetails(task: Task, notes: string): string {
  const metadata = (task.notes ?? "").split("\n").filter(line => line.startsWith(TODO_LIST_PREFIX) || line.startsWith(TODO_ORDER_PREFIX) || line.startsWith(TODO_LEGACY_ID_PREFIX));
  return [...metadata, notes.trim()].filter(Boolean).join("\n");
}

interface SortableTodoTask {
  task: Task;
  order: number | null;
  due: number | null;
}

/** Parse both list and order from the first matching metadata lines in one
 * scan. Completed tasks never need order/due keys for their separate sort. */
function todoModelMetadata(task: Task): { list: TodoList | null; order: number | null } {
  let savedList: string | undefined;
  let savedOrder: string | undefined;
  for (const line of task.notes?.split("\n") ?? []) {
    if (savedList === undefined && line.startsWith(TODO_LIST_PREFIX)) {
      savedList = line.slice(TODO_LIST_PREFIX.length).trim();
    }
    if (!task.completed && savedOrder === undefined && line.startsWith(TODO_ORDER_PREFIX)) {
      savedOrder = line.slice(TODO_ORDER_PREFIX.length).trim();
    }
    if (savedList !== undefined && (task.completed || savedOrder !== undefined)) break;
  }
  const value = savedOrder === undefined ? null : Number(savedOrder);
  return {
    list: recognizedTodoList(savedList ?? "personal"),
    order: value !== null && Number.isFinite(value) ? value : null,
  };
}

function compareTodoTasks(left: SortableTodoTask, right: SortableTodoTask): number {
  const leftOrder = left.order;
  const rightOrder = right.order;
  if (leftOrder !== null || rightOrder !== null) {
    if (leftOrder === null) return 1;
    if (rightOrder === null) return -1;
    if (leftOrder !== rightOrder) return leftOrder - rightOrder;
  }

  const leftDue = left.due;
  const rightDue = right.due;
  if (leftDue !== null || rightDue !== null) {
    if (leftDue === null) return 1;
    if (rightDue === null) return -1;
    if (leftDue !== rightDue) return leftDue - rightDue;
  }

  const priorityDifference = PRIORITY_WEIGHT[left.task.priority] - PRIORITY_WEIGHT[right.task.priority];
  if (priorityDifference !== 0) return priorityDifference;

  return left.task.createdAt.localeCompare(right.task.createdAt) || left.task.id.localeCompare(right.task.id);
}

function sortTodoTasks(tasks: SortableTodoTask[]): Task[] {
  return tasks.sort(compareTodoTasks).map(({ task }) => task);
}

/**
 * Build the view model from persisted task metadata.
 *
 * Tasks without a list marker are intentionally treated as personal for backward
 * compatibility. Unknown future list markers are ignored rather than silently
 * moving those tasks into Personal.
 */
export function buildTodoTaskModel(tasks: Task[]): TodoTaskModel {
  const personalTasks: SortableTodoTask[] = [];
  const personalListTasks = new Map<string, SortableTodoTask[]>();
  const academicTasks = new Map<string, SortableTodoTask[]>();
  const completed: Task[] = [];
  let openCount = 0;
  let personalOpenCount = 0;
  let academicOpenCount = 0;

  for (const task of tasks) {
    const { list, order } = todoModelMetadata(task);
    if (!list) continue;

    if (task.completed) {
      completed.push(task);
      continue;
    }

    // One parse per open task rather than re-splitting notes and re-parsing
    // dates for every comparison in the O(n log n) list sort.
    const sortable = { task, order, due: todoDueTime(task) };
    openCount += 1;
    if (list === "personal") {
      personalTasks.push(sortable);
      personalOpenCount += 1;
      continue;
    }

    if (list.startsWith("personal:")) {
      const id = list.slice("personal:".length);
      const items = personalListTasks.get(id) ?? [];
      items.push(sortable);
      personalListTasks.set(id, items);
      personalOpenCount += 1;
      continue;
    }

    const courseId = list.slice("academic:".length);
    const courseTasks = academicTasks.get(courseId) ?? [];
    courseTasks.push(sortable);
    academicTasks.set(courseId, courseTasks);
    academicOpenCount += 1;
  }

  const personal = sortTodoTasks(personalTasks);
  const personalLists = new Map<string, Task[]>();
  for (const [id, items] of personalListTasks) personalLists.set(id, sortTodoTasks(items));
  const academic = new Map<string, Task[]>();
  for (const [courseId, courseTasks] of academicTasks) {
    academic.set(courseId, sortTodoTasks(courseTasks));
  }
  completed.sort((left, right) =>
    (right.completedAt ?? right.updatedAt).localeCompare(left.completedAt ?? left.updatedAt));

  return {
    personal,
    personalLists,
    academic,
    completed,
    openCount,
    personalOpenCount,
    academicOpenCount,
  };
}
