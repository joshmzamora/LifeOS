import type { Task } from "@lifeos/core";
import type { NewTaskInput } from "@/lib/hooks/use-lifeos-store";
import { choreMeta, choreTaskInput, nextChoreDue } from "./chore-model";
import { completeRecurringChore } from "./complete-recurring-chore";

interface ChoreActions {
  toggle(id: string): Promise<void>;
  create(input: NewTaskInput): Promise<void>;
}

/** Check or uncheck one private chore. Finishing a repeating one schedules the next. */
export async function toggleChoreTask(task: Task, chores: Task[], { toggle, create }: ChoreActions): Promise<void> {
  if (task.completed) return toggle(task.id);
  const meta = choreMeta(task);
  const current = new Date();
  const anchor = task.due ? new Date(task.due) : current;
  const from = Number.isFinite(anchor.getTime()) && anchor.getTime() > current.getTime() ? anchor : current;
  const due = nextChoreDue(meta.frequency, from);
  // Restoring a chore leaves its next occurrence in place, so don't add that one again.
  const scheduled = chores.some((other) => {
    const next = choreMeta(other);
    return other.id !== task.id && !other.completed && other.title === task.title
      && Date.parse(other.due ?? "") === Date.parse(due)
      && next.scope === meta.scope && next.frequency === meta.frequency && next.assignee === meta.assignee;
  });
  await completeRecurringChore({
    complete: () => toggle(task.id),
    createNext: async () => { if (!scheduled) await create(choreTaskInput(task, meta, due)); },
    restore: () => toggle(task.id),
  });
}
