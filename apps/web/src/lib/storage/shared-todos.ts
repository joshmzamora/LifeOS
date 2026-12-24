import type { Task } from "@lifeos/core";
import { mergeTodoNotes, TODO_NOTES_LIMIT, TODO_NOTES_PARTS, type TodoNotesPart } from "../todos/simple-todo-model";

export interface TodoSnapshot { revision: number; tasks: Task[] }
export type TodoTaskPatch = Omit<Partial<Task>, "due" | "estimatedMinutes"> & { due?: string | null; estimatedMinutes?: number | null };
export type TodoOperation = {
  id: string;
  queuedAt?: number;
  taskId: string;
  kind: "create" | "import" | "update" | "delete" | "restore";
  patch: TodoTaskPatch;
  /** Updates only: the parts of `patch.notes` the person changed. The rest stays as saved.
   * `patch.notes` is still the full text, and this stays outside `patch`, so a Worker or an
   * app from before this field replaces the notes as it always did and never saves the field. */
  notesParts?: TodoNotesPart[];
};

/** Compare all persisted data, including nested audit/source metadata and
 * future fields. Object key order is not part of the task's data. */
export function samePersistedValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right)
      && left.length === right.length
      && left.every((value, index) => samePersistedValue(value, right[index]));
  }
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const leftKeys = Object.keys(leftRecord);
  if (leftKeys.length !== Object.keys(rightRecord).length) return false;
  return leftKeys.every(key => Object.prototype.hasOwnProperty.call(rightRecord, key)
    && samePersistedValue(leftRecord[key], rightRecord[key]));
}

export function sameTodoTaskList(previous: Task[], incoming: Task[]): boolean {
  return previous === incoming || (previous.length === incoming.length
    && previous.every((task, index) => samePersistedValue(task, incoming[index])));
}

/** Preserve unchanged rows and the array itself across equivalent snapshots.
 * Incoming order, additions and deletions win, even with equal timestamps. */
export function shareTodoTaskReferences(previous: Task[], incoming: Task[]): Task[] {
  if (sameTodoTaskList(previous, incoming)) return previous;
  const byId = new Map(previous.map(task => [task.id, task]));
  let unchangedOrder = previous.length === incoming.length;
  const shared = incoming.map((task, index) => {
    const old = byId.get(task.id);
    const row = old && samePersistedValue(old, task) ? old : task;
    if (unchangedOrder && previous[index] !== row) unchangedOrder = false;
    return row;
  });
  return unchangedOrder ? previous : shared;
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
    if (typeof op.patch.notes !== "string" || op.patch.notes.length > TODO_NOTES_LIMIT) return null;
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
  const sentParts: unknown = op.notesParts;
  const notesParts = op.kind === "update" && patch.notes !== undefined && Array.isArray(sentParts)
    ? TODO_NOTES_PARTS.filter(part => sentParts.includes(part)) : [];
  return {
    id: op.id, taskId: op.taskId, kind: op.kind, patch, ...(notesParts.length ? { notesParts } : {}),
    queuedAt: Number.isFinite(op.queuedAt) ? op.queuedAt : 0,
  };
}

/** Field patches preserve unrelated concurrent edits; imports never overwrite shared edits. */
export function projectTodo(tasks: Task[], op: TodoOperation, now: string): Task[] {
  const existing = tasks.find(task => task.id === op.taskId);
  if (op.kind === "delete") return tasks.filter(task => task.id !== op.taskId);
  if ((op.kind === "create" || op.kind === "import" || op.kind === "restore") && existing) return tasks;
  if (op.kind === "update" && !existing) return tasks;
  const { due, estimatedMinutes, ...fields } = op.patch;
  if (existing && op.notesParts && fields.notes !== undefined) {
    const notes = mergeTodoNotes(existing.notes, fields.notes, op.notesParts);
    if (notes === undefined) delete fields.notes;
    else fields.notes = notes;
  }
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
