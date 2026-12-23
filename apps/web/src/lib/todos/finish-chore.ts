import type { Task } from "@lifeos/core";
import type { NewTaskInput } from "@/lib/hooks/use-lifeos-store";
import { choreMeta, choreTaskInput, nextChoreDue, nextOccurrenceOf } from "./chore-model";
import { completeRecurringChore } from "./complete-recurring-chore";

interface ChoreActions {
  toggle(id: string): Promise<void>;
  create(input: NewTaskInput): Promise<void>;
  remove(id: string): Promise<void>;
}

/** Check or uncheck one private chore. Finishing a repeating one schedules the next, and taking it back removes that again. */
export async function toggleChoreTask(task: Task, chores: Task[], { toggle, create, remove }: ChoreActions): Promise<void> {
  if (task.completed) {
    const next = nextOccurrenceOf(task, chores);
    await toggle(task.id);
    if (next) await remove(next.id);
    return;
  }
  const meta = choreMeta(task);
  if (meta.frequency === "once") return toggle(task.id);
  const current = new Date();
  const anchor = task.due ? new Date(task.due) : current;
  const from = Number.isFinite(anchor.getTime()) && anchor.getTime() > current.getTime() ? anchor : current;
  const due = nextChoreDue(meta.frequency, from);
  // An earlier version left it in place when a chore was taken back, so don't add that one again.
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
