import type { Task } from "@lifeos/core";

function localDayKey(value: Date): string {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}

function dueTime(task: Task): number {
  if (!task.due) return Number.POSITIVE_INFINITY;
  const value = Date.parse(task.due);
  return Number.isFinite(value) ? value : Number.POSITIVE_INFINITY;
}

function priorityRank(task: Task): number {
  if (task.priority === "high") return 0;
  if (task.priority === "normal") return 1;
  if (task.priority === "low") return 2;
  return 3;
}

/**
 * Today is the user's actual task hub: show every open task so undated work does
 * not disappear. When browsing another day, keep the list scoped to tasks due
 * on that date so the calendar view stays focused.
 */
export function tasksForTodayView(tasks: Task[], selectedDate: Date, now = new Date()): Task[] {
  const selectedKey = localDayKey(selectedDate);
  const todayKey = localDayKey(now);
  const browsingToday = selectedKey === todayKey;

  return tasks
    .filter((task) => {
      if (task.completed) return false;
      if (browsingToday) return true;
      if (!task.due) return false;
      const due = new Date(task.due);
      return Number.isFinite(due.getTime()) && localDayKey(due) === selectedKey;
    })
    .sort((left, right) => {
      const dueDifference = dueTime(left) - dueTime(right);
      if (dueDifference !== 0) return dueDifference;
      const priorityDifference = priorityRank(left) - priorityRank(right);
      if (priorityDifference !== 0) return priorityDifference;
      return left.title.localeCompare(right.title);
    });
}

export type TodoDueTone = "overdue" | "today" | "upcoming" | "anytime";

export function todoDueMeta(task: Task, now = new Date()): { label: string; tone: TodoDueTone } {
  if (!task.due) return { label: "Anytime", tone: "anytime" };
  const due = new Date(task.due);
  if (!Number.isFinite(due.getTime())) return { label: "Anytime", tone: "anytime" };

  const dueKey = localDayKey(due);
  const todayKey = localDayKey(now);
  if (dueKey < todayKey) return { label: "Overdue", tone: "overdue" };
  if (dueKey === todayKey) return { label: "Today", tone: "today" };

  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (dueKey === localDayKey(tomorrow)) return { label: "Tomorrow", tone: "upcoming" };

  return {
    label: due.toLocaleDateString("en", { month: "short", day: "numeric" }),
    tone: "upcoming",
  };
}
