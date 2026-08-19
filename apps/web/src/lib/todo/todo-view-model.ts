import type { Task } from "@lifeos/core";

export type TodoFilter = "open" | "today" | "upcoming" | "anytime" | "completed";
export type TodoSort = "smart" | "due" | "priority" | "created";
export type TodoBucket = "overdue" | "today" | "upcoming" | "anytime" | "completed";

export interface TodoGroup {
  id: TodoBucket;
  label: string;
  tasks: Task[];
}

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
  return 2;
}

export function todoBucket(task: Task, now = new Date()): TodoBucket {
  if (task.completed) return "completed";
  if (!task.due) return "anytime";
  const due = new Date(task.due);
  if (!Number.isFinite(due.getTime())) return "anytime";
  const dueKey = localDayKey(due);
  const todayKey = localDayKey(now);
  if (dueKey < todayKey) return "overdue";
  if (dueKey === todayKey) return "today";
  return "upcoming";
}

export function todoDueLabel(task: Task, now = new Date()): string {
  const bucket = todoBucket(task, now);
  if (bucket === "completed") return "Completed";
  if (bucket === "overdue") return "Overdue";
  if (bucket === "today") return "Today";
  if (bucket === "anytime") return "Anytime";

  const due = task.due ? new Date(task.due) : null;
  if (!due || !Number.isFinite(due.getTime())) return "Anytime";
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (localDayKey(due) === localDayKey(tomorrow)) return "Tomorrow";
  return due.toLocaleDateString("en", { month: "short", day: "numeric" });
}

export function filterTodoTasks(tasks: Task[], filter: TodoFilter, query: string, now = new Date()): Task[] {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  return tasks.filter((task) => {
    const bucket = todoBucket(task, now);
    const matchesFilter = filter === "open"
      ? bucket !== "completed"
      : filter === "today"
        ? bucket === "overdue" || bucket === "today"
        : filter === "upcoming"
          ? bucket === "upcoming"
          : filter === "anytime"
            ? bucket === "anytime"
            : bucket === "completed";
    if (!matchesFilter) return false;
    if (!normalizedQuery) return true;
    return `${task.title} ${task.notes ?? ""}`.toLocaleLowerCase().includes(normalizedQuery);
  });
}

export function sortTodoTasks(tasks: Task[], sort: TodoSort, now = new Date()): Task[] {
  const bucketRank: Record<TodoBucket, number> = {
    overdue: 0,
    today: 1,
    upcoming: 2,
    anytime: 3,
    completed: 4,
  };

  return [...tasks].sort((left, right) => {
    if (sort === "created") {
      const createdDifference = Date.parse(right.createdAt) - Date.parse(left.createdAt);
      if (Number.isFinite(createdDifference) && createdDifference !== 0) return createdDifference;
    }

    if (sort === "priority") {
      const priorityDifference = priorityRank(left) - priorityRank(right);
      if (priorityDifference !== 0) return priorityDifference;
    }

    if (sort === "smart") {
      const bucketDifference = bucketRank[todoBucket(left, now)] - bucketRank[todoBucket(right, now)];
      if (bucketDifference !== 0) return bucketDifference;
      const priorityDifference = priorityRank(left) - priorityRank(right);
      if (priorityDifference !== 0) return priorityDifference;
    }

    const dueDifference = dueTime(left) - dueTime(right);
    if (dueDifference !== 0 && Number.isFinite(dueDifference)) return dueDifference;
    if (dueDifference === Number.NEGATIVE_INFINITY) return -1;
    if (dueDifference === Number.POSITIVE_INFINITY) return 1;

    if (sort !== "priority") {
      const priorityDifference = priorityRank(left) - priorityRank(right);
      if (priorityDifference !== 0) return priorityDifference;
    }

    return left.title.localeCompare(right.title);
  });
}

export function groupTodoTasks(tasks: Task[], now = new Date()): TodoGroup[] {
  const order: Array<{ id: TodoBucket; label: string }> = [
    { id: "overdue", label: "Overdue" },
    { id: "today", label: "Today" },
    { id: "upcoming", label: "Upcoming" },
    { id: "anytime", label: "Anytime" },
    { id: "completed", label: "Completed" },
  ];
  return order
    .map(({ id, label }) => ({ id, label, tasks: tasks.filter((task) => todoBucket(task, now) === id) }))
    .filter((group) => group.tasks.length > 0);
}

export function todoCounts(tasks: Task[], now = new Date()) {
  const counts = { open: 0, today: 0, upcoming: 0, anytime: 0, completed: 0 };
  for (const task of tasks) {
    const bucket = todoBucket(task, now);
    if (bucket === "completed") {
      counts.completed += 1;
      continue;
    }
    counts.open += 1;
    if (bucket === "overdue" || bucket === "today") counts.today += 1;
    if (bucket === "upcoming") counts.upcoming += 1;
    if (bucket === "anytime") counts.anytime += 1;
  }
  return counts;
}
