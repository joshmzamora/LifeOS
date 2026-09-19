import type { Task } from "@lifeos/core";

export const SHARED_TODO_WORKSPACE = "lifeos-shared-josh-todos-v1";
export interface TodoSnapshot { revision: number; tasks: Task[] }
export type TodoOperation = {
  id: string;
  queuedAt?: number;
  taskId: string;
  kind: "create" | "import" | "update" | "delete" | "restore";
  patch: Partial<Task>;
};

export function parseTodoOperation(value: unknown): TodoOperation | null {
  if (!value || typeof value !== "object") return null;
  const op = value as TodoOperation;
  if (typeof op.id !== "string" || !/^[\w:-]{1,160}$/.test(op.id)
    || typeof op.taskId !== "string" || !/^[\w:-]{1,160}$/.test(op.taskId)
    || !["create", "import", "update", "delete", "restore"].includes(op.kind)
    || !op.patch || typeof op.patch !== "object") return null;
  const patch: Partial<Task> = {};
  if (op.patch.title !== undefined) {
    if (typeof op.patch.title !== "string" || !op.patch.title.trim() || op.patch.title.length > 500) return null;
    patch.title = op.patch.title.trim();
  }
  if ((op.kind === "create" || op.kind === "import" || op.kind === "restore") && !patch.title) return null;
  if (op.patch.completed !== undefined) {
    if (typeof op.patch.completed !== "boolean") return null;
    patch.completed = op.patch.completed;
  }
  if (op.patch.notes !== undefined) {
    if (typeof op.patch.notes !== "string" || op.patch.notes.length > 20000) return null;
    patch.notes = op.patch.notes;
  }
  if (op.patch.due !== undefined) {
    if (typeof op.patch.due !== "string" || !Number.isFinite(Date.parse(op.patch.due))) return null;
    patch.due = op.patch.due;
  }
  if (op.patch.estimatedMinutes !== undefined) {
    if (!Number.isFinite(op.patch.estimatedMinutes) || op.patch.estimatedMinutes <= 0) return null;
    patch.estimatedMinutes = op.patch.estimatedMinutes;
  }
  if (op.patch.priority !== undefined) {
    if (!["low", "normal", "high"].includes(op.patch.priority)) return null;
    patch.priority = op.patch.priority;
  }
  if (op.patch.schedulingType !== undefined) {
    if (!["fixed", "flexible", "optional"].includes(op.patch.schedulingType)) return null;
    patch.schedulingType = op.patch.schedulingType;
  }
  return { id: op.id, taskId: op.taskId, kind: op.kind, patch, queuedAt: Number.isFinite(op.queuedAt) ? op.queuedAt : 0 };
}

/** Field patches preserve unrelated concurrent edits; imports never overwrite shared edits. */
export function projectTodo(tasks: Task[], op: TodoOperation, now: string): Task[] {
  const existing = tasks.find(task => task.id === op.taskId);
  if (op.kind === "delete") return tasks.filter(task => task.id !== op.taskId);
  if ((op.kind === "create" || op.kind === "import" || op.kind === "restore") && existing) return tasks;
  if (op.kind === "update" && !existing) return tasks;
  const task: Task = {
    id: op.taskId, title: "", completed: false, priority: "normal", schedulingType: "flexible",
    createdAt: now, updatedAt: now, ...existing, ...op.patch,
  };
  task.updatedAt = now;
  if (op.patch.completed !== undefined) task.completedAt = op.patch.completed ? now : undefined;
  return existing ? tasks.map(item => item.id === task.id ? task : item) : [...tasks, task];
}
