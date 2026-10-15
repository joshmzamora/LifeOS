import type { Task } from "@lifeos/core";
import { parseTodoOperation, type TodoOperation, type TodoSnapshot } from "@/lib/storage/shared-todos";

/** Updated timestamps change naturally when a task import is committed. */
function taskContent(task: Task): string {
  return JSON.stringify({
    id: task.id, title: task.title, completed: task.completed,
    completedAt: task.completedAt ?? null, due: task.due ?? null,
    estimatedMinutes: task.estimatedMinutes ?? null, priority: task.priority,
    schedulingType: task.schedulingType, notes: task.notes ?? null,
    createdAt: task.createdAt,
  });
}

export function planTodoDeviceMerge(source: TodoSnapshot, target: TodoSnapshot): Task[] {
  const existing = new Map(target.tasks.map(task => [task.id, task]));
  const missing: Task[] = [];
  for (const task of source.tasks) {
    const current = existing.get(task.id);
    if (current) {
      if (taskContent(current) !== taskContent(task)) {
        throw new Error("Task conflict: “" + task.title + "” exists on both devices with different changes. Nothing will be overwritten; review the lists first.");
      }
      continue;
    }
    const candidate = parseTodoOperation({ id: "device-merge-check", taskId: task.id, kind: "import", patch: task });
    if (!candidate || task.title !== candidate.patch.title || task.notes !== candidate.patch.notes
      || task.estimatedMinutes !== candidate.patch.estimatedMinutes
      || task.due !== candidate.patch.due || task.priority !== candidate.patch.priority
      || task.schedulingType !== candidate.patch.schedulingType
      || task.completed !== candidate.patch.completed
      || task.createdAt !== candidate.patch.createdAt
      || task.completedAt !== candidate.patch.completedAt) {
      throw new Error("One task cannot be imported without changing its details. The original list is still safe.");
    }
    missing.push(task);
  }
  return missing;
}

export function verifyTodoDeviceMerge(source: TodoSnapshot, target: TodoSnapshot): void {
  if (planTodoDeviceMerge(source, target).length) {
    throw new Error("Some tasks did not reach the linked workspace. Nothing was deleted; retry when online.");
  }
}

export async function todoDeviceImportOperation(task: Task, sourceWorkspaceId: string): Promise<TodoOperation> {
  // Stable across retries and short enough for the server operation-ID validator.
  const bytes = new TextEncoder().encode(sourceWorkspaceId + ":" + task.id);
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))
    .map(value => value.toString(16).padStart(2, "0")).join("");
  const operation = parseTodoOperation({
    id: "device-merge:" + hash, taskId: task.id, kind: "import", patch: task,
  });
  if (!operation) throw new Error("Could not safely prepare a task import.");
  return operation;
}
