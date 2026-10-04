import type { Task } from "@lifeos/core";

export type TodoList = "personal" | `academic:${string}`;
export type TodoDueState = "overdue" | "today" | "upcoming" | "none";

export const TODO_LIST_PREFIX = "LifeOS list: ";
export const TODO_ORDER_PREFIX = "LifeOS order: ";
export const TODO_LEGACY_ID_PREFIX = "Legacy To Do ID: ";

const DAY_MS = 24 * 60 * 60 * 1_000;
const PRIORITY_WEIGHT: Record<Task["priority"], number> = {
  high: 0,
  normal: 1,
  low: 2,
};

export interface TodoTaskModel {
  personal: Task[];
  academic: Map<string, Task[]>;
  completed: Task[];
  openCount: number;
  personalOpenCount: number;
  academicOpenCount: number;
}

export function todoListMarker(list: TodoList): string {
  return `${TODO_LIST_PREFIX}${list}`;
}

export function todoTaskList(task: Task): TodoList | null {
  const line = task.notes?.split("\n").find(value => value.startsWith(TODO_LIST_PREFIX));
  if (!line) return "personal";

  const value = line.slice(TODO_LIST_PREFIX.length).trim();
  if (value === "personal") return "personal";
  return value.startsWith("academic:") ? value as `academic:${string}` : null;
}

export function todoTaskOrder(task: Task): number | null {
  const line = task.notes?.split("\n").find(value => value.startsWith(TODO_ORDER_PREFIX));
  if (!line) return null;

  const value = Number(line.slice(TODO_ORDER_PREFIX.length).trim());
  return Number.isFinite(value) ? value : null;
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
  if (due < today + DAY_MS) return "today";
  return "upcoming";
}

export function compareTodoTasks(left: Task, right: Task): number {
  const leftOrder = todoTaskOrder(left);
  const rightOrder = todoTaskOrder(right);
  if (leftOrder !== null || rightOrder !== null) {
    if (leftOrder === null) return 1;
    if (rightOrder === null) return -1;
    if (leftOrder !== rightOrder) return leftOrder - rightOrder;
  }

  const leftDue = todoDueTime(left);
  const rightDue = todoDueTime(right);
  if (leftDue !== null || rightDue !== null) {
    if (leftDue === null) return 1;
    if (rightDue === null) return -1;
    if (leftDue !== rightDue) return leftDue - rightDue;
  }

  const priorityDifference = PRIORITY_WEIGHT[left.priority] - PRIORITY_WEIGHT[right.priority];
  if (priorityDifference !== 0) return priorityDifference;

  return left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id);
}

export function sortTodoTasks(tasks: Task[]): Task[] {
  return [...tasks].sort(compareTodoTasks);
}

/**
 * Build the view model from persisted task metadata.
 *
 * Tasks without a list marker are intentionally treated as personal for backward
 * compatibility. Unknown future list markers are ignored rather than silently
 * moving those tasks into Personal.
 */
export function buildTodoTaskModel(tasks: Task[]): TodoTaskModel {
  const personal: Task[] = [];
  const academic = new Map<string, Task[]>();
  const completed: Task[] = [];
  let openCount = 0;
  let personalOpenCount = 0;
  let academicOpenCount = 0;

  for (const task of tasks) {
    const list = todoTaskList(task);
    if (!list) continue;

    if (task.completed) {
      completed.push(task);
      continue;
    }

    openCount += 1;
    if (list === "personal") {
      personal.push(task);
      personalOpenCount += 1;
      continue;
    }

    const courseId = list.slice("academic:".length);
    const courseTasks = academic.get(courseId) ?? [];
    courseTasks.push(task);
    academic.set(courseId, courseTasks);
    academicOpenCount += 1;
  }

  personal.sort(compareTodoTasks);
  for (const [courseId, courseTasks] of academic) {
    academic.set(courseId, sortTodoTasks(courseTasks));
  }
  completed.sort((left, right) =>
    (right.completedAt ?? right.updatedAt).localeCompare(left.completedAt ?? left.updatedAt));

  return {
    personal,
    academic,
    completed,
    openCount,
    personalOpenCount,
    academicOpenCount,
  };
}
