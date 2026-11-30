import type { Task } from "@lifeos/core";

export interface TodoSnapshot { revision: number; tasks: Task[] }
export type TodoTaskPatch = Omit<Partial<Task>, "due" | "estimatedMinutes"> & { due?: string | null; estimatedMinutes?: number | null };
export type TodoOperation = {
  id: string;
  queuedAt?: number;
  taskId: string;
  kind: "create" | "import" | "update" | "delete" | "restore";
  patch: TodoTaskPatch;
};

/** Preserve unchanged row identities across full server snapshots. Compare
 * every persisted field, not just updatedAt: concurrent patches may share a
 * timestamp. Incoming order, additions and deletions always win. */
export function shareTodoTaskReferences(previous: Task[], incoming: Task[]): Task[] {
  const byId = new Map(previous.map(task => [task.id, task]));
  return incoming.map(task => {
    const old = byId.get(task.id);
    return old && (old === task || JSON.stringify(old) === JSON.stringify(task)) ? old : task;
  });
}

export function parseTodoOperation(value: unknown): TodoOperation | null {
  if (!value || typeof value !== "object") return null;
  const op = value as TodoOperation;
  if (typeof op.id !== "string" || !/^[\w:-]{1,160}$/.test(op.id)
    || typeof op.taskId !== "string" || !/^[\w:-]{1,160}$/.test(op.taskId)
    || !["create", "import", "update", "delete", "restore"].includes(op.kind)
    || !op.patch || typeof op.patch !== "object") return null;
  const patch: TodoTaskPatch = {};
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
    if (op.patch.due !== null && (typeof op.patch.due !== "string" || !Number.isFinite(Date.parse(op.patch.due)))) return null;
    patch.due = op.patch.due;
  }
  if (op.patch.estimatedMinutes !== undefined) {
    if (op.patch.estimatedMinutes !== null && (!Number.isFinite(op.patch.estimatedMinutes) || op.patch.estimatedMinutes <= 0)) return null;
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
  if (op.kind === "restore" || op.kind === "import") {
    for (const key of ["createdAt", "completedAt"] as const) {
      const date = op.patch[key];
      if (date !== undefined) {
        if (typeof date !== "string" || !Number.isFinite(Date.parse(date))) return null;
        patch[key] = date;
      }
    }
  }
  return { id: op.id, taskId: op.taskId, kind: op.kind, patch, queuedAt: Number.isFinite(op.queuedAt) ? op.queuedAt : 0 };
}

/** Field patches preserve unrelated concurrent edits; imports never overwrite shared edits. */
export function projectTodo(tasks: Task[], op: TodoOperation, now: string): Task[] {
  const existing = tasks.find(task => task.id === op.taskId);
  if (op.kind === "delete") return tasks.filter(task => task.id !== op.taskId);
  if ((op.kind === "create" || op.kind === "import" || op.kind === "restore") && existing) return tasks;
  if (op.kind === "update" && !existing) return tasks;
  const { due, estimatedMinutes, ...fields } = op.patch;
  const task: Task = {
    id: op.taskId, title: "", completed: false, priority: "normal", schedulingType: "flexible",
    createdAt: now, updatedAt: now, ...existing, ...fields,
    ...(due !== undefined ? { due: due ?? undefined } : {}),
    ...(estimatedMinutes !== undefined ? { estimatedMinutes: estimatedMinutes ?? undefined } : {}),
  };
  task.updatedAt = now;
  if (op.patch.completed !== undefined) task.completedAt = op.patch.completed
    ? op.patch.completedAt ?? (existing?.completed ? existing.completedAt : undefined) ?? now
    : undefined;
  return existing ? tasks.map(item => item.id === task.id ? task : item) : [...tasks, task];
}
