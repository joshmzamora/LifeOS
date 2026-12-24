import type { Task } from "@lifeos/core";
import { displayDate } from "@/lib/dates/display-date";
import type { NewTaskInput } from "@/lib/hooks/use-lifeos-store";

export type ChoreFrequency = "once" | "daily" | "weekly" | "biweekly" | "monthly";
export type ChoreScope = "personal" | "shared";
export type ChoreAssignee = "josh" | "joel" | "arav" | "unassigned";
export type ChoreView = "mine" | "all" | ChoreAssignee;

export interface ChoreMeta {
  scope: ChoreScope;
  frequency: ChoreFrequency;
  assignee: ChoreAssignee;
  seedId?: string;
}

const CHORE_LIST_MARKER = "LifeOS list: chores";
const CHORE_SCOPE_PREFIX = "LifeOS chore scope: ";
const CHORE_FREQUENCY_PREFIX = "LifeOS chore frequency: ";
const CHORE_ASSIGNEE_PREFIX = "LifeOS chore assignee: ";
const CHORE_SEED_PREFIX = "LifeOS chore seed: ";

export const CHORE_PROFILES: Array<{ id: Exclude<ChoreAssignee, "unassigned">; label: string }> = [
  { id: "josh", label: "Josh" },
  { id: "joel", label: "Joel" },
  { id: "arav", label: "Arav" },
];

export const CHORE_FREQUENCIES: Array<{ id: ChoreFrequency; label: string }> = [
  { id: "once", label: "Once" },
  { id: "daily", label: "Daily" },
  { id: "weekly", label: "Weekly" },
  { id: "biweekly", label: "Every 2 weeks" },
  { id: "monthly", label: "Monthly" },
];

const RESERVED_NOTE_PREFIXES = [
  "LifeOS list: ",
  CHORE_SCOPE_PREFIX,
  CHORE_FREQUENCY_PREFIX,
  CHORE_ASSIGNEE_PREFIX,
  CHORE_SEED_PREFIX,
];

function readNoteValue(notes: string | undefined, prefix: string): string | undefined {
  return notes?.split("\n").find((line) => line.startsWith(prefix))?.slice(prefix.length).trim();
}

function userNotes(notes: string | undefined): string | undefined {
  const value = notes?.split("\n")
    .filter((line) => !RESERVED_NOTE_PREFIXES.some((prefix) => line.startsWith(prefix)))
    .join("\n")
    .trim();
  return value || undefined;
}

function startOfToday(): number {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return now.getTime();
}

export function isChore(task: Task): boolean {
  return task.notes?.includes(CHORE_LIST_MARKER) === true;
}

export function choreMeta(task: Task): ChoreMeta {
  const rawScope = readNoteValue(task.notes, CHORE_SCOPE_PREFIX);
  const rawFrequency = readNoteValue(task.notes, CHORE_FREQUENCY_PREFIX);
  const rawAssignee = readNoteValue(task.notes, CHORE_ASSIGNEE_PREFIX);
  const scope: ChoreScope = rawScope === "personal" ? "personal" : "shared";
  const frequency: ChoreFrequency = rawFrequency === "once" || rawFrequency === "daily" || rawFrequency === "biweekly" || rawFrequency === "monthly"
    ? rawFrequency
    : "weekly";
  const assignee: ChoreAssignee = rawAssignee === "josh" || rawAssignee === "joel" || rawAssignee === "arav"
    ? rawAssignee
    : "unassigned";
  return { scope, frequency, assignee, seedId: readNoteValue(task.notes, CHORE_SEED_PREFIX) };
}

export function buildChoreNotes(meta: ChoreMeta, existingNotes?: string): string {
  return [
    CHORE_LIST_MARKER,
    `${CHORE_SCOPE_PREFIX}${meta.scope}`,
    `${CHORE_FREQUENCY_PREFIX}${meta.frequency}`,
    `${CHORE_ASSIGNEE_PREFIX}${meta.assignee}`,
    meta.seedId ? `${CHORE_SEED_PREFIX}${meta.seedId}` : undefined,
    userNotes(existingNotes),
  ].filter(Boolean).join("\n");
}

export function nextChoreDue(frequency: ChoreFrequency, from = new Date()): string {
  const next = new Date(from);
  if (!Number.isFinite(next.getTime())) return nextChoreDue(frequency, new Date());
  if (frequency === "once") return firstChoreDue(next);
  if (frequency === "daily") next.setDate(next.getDate() + 1);
  else if (frequency === "weekly") next.setDate(next.getDate() + 7);
  else if (frequency === "biweekly") next.setDate(next.getDate() + 14);
  else {
    // Setting the month on the 31st can skip a short month, so stop at its last day.
    const day = next.getDate();
    next.setMonth(next.getMonth() + 1, 1);
    next.setDate(Math.min(day, new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()));
  }
  next.setHours(20, 0, 0, 0);
  return next.toISOString();
}

/** A new chore is for today. Its repeats are counted from when it gets done. */
export function firstChoreDue(now = new Date()): string {
  const due = new Date(now);
  due.setHours(20, 0, 0, 0);
  // Added late in the evening, it is still for today.
  if (due.getTime() <= now.getTime()) due.setHours(23, 59, 0, 0);
  return due.toISOString();
}

const dayStart = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
const daysFrom = (from: Date, to: Date) => Math.round((dayStart(to) - dayStart(from)) / 86_400_000);
const dueDate = (task: Task): Date | null => {
  const due = new Date(task.due ?? "");
  return Number.isFinite(due.getTime()) ? due : null;
};

/**
 * What belongs on today's list: what is due, what is still open from before, and what got done today.
 * The next round of a repeating chore exists as soon as this one is done, but it waits in `later`.
 */
export function choresForToday(tasks: Task[], now: Date): { today: Task[]; later: Task[] } {
  const today: Task[] = [];
  const later: Task[] = [];
  for (const task of tasks) {
    if (task.completed) {
      const done = new Date(task.completedAt ?? task.updatedAt);
      if (Number.isFinite(done.getTime()) && daysFrom(done, now) === 0) today.push(task);
      continue;
    }
    const due = dueDate(task);
    (due && daysFrom(now, due) > 0 ? later : today).push(task);
  }
  const order = (left: Task, right: Task) => (dueDate(left)?.getTime() ?? 0) - (dueDate(right)?.getTime() ?? 0) || left.title.localeCompare(right.title);
  return { today: today.sort((left, right) => Number(left.completed) - Number(right.completed) || order(left, right)), later: later.sort(order) };
}

/** When a chore that isn't for today comes up: "Tomorrow", "Wednesday", "Jan 6". */
export function dayAhead(task: Task, now: Date): string {
  const due = dueDate(task);
  if (!due) return "";
  const days = daysFrom(now, due);
  if (days === 1) return "Tomorrow";
  return days < 7 ? due.toLocaleDateString("en-US", { weekday: "long" }) : due.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** Beside a chore on today's list: how often, or since when it has been waiting. */
export function todayNote(task: Task, now: Date): string {
  const { frequency } = choreMeta(task);
  const due = dueDate(task);
  const waiting = due ? daysFrom(due, now) : 0;
  // A missed day of a daily chore is over; today's is all there is to do.
  if (task.completed || waiting <= 0 || frequency === "daily") return frequency === "once" ? "" : frequencyLabel(frequency);
  if (waiting === 1) return "Since yesterday";
  return `Since ${due!.toLocaleDateString("en-US", waiting < 7 ? { weekday: "long" } : { month: "short", day: "numeric" })}`;
}

/** When a repeating chore finished at `done` is due again. Done early, it keeps its day. */
export function roundAfter(task: Task, done: Date): string {
  const due = dueDate(task);
  return nextChoreDue(choreMeta(task).frequency, due && due > done ? due : done);
}

/** The repeat that finishing `task` added, so taking it back can remove it again. */
export function nextOccurrenceOf(task: Task, chores: Task[], nextDue?: string): Task | undefined {
  const meta = choreMeta(task);
  if (!task.completed || meta.frequency === "once") return undefined;
  const done = new Date(task.completedAt ?? task.updatedAt);
  if (!Number.isFinite(done.getTime())) return undefined;
  const next = Date.parse(nextDue ?? roundAfter(task, done));
  return chores.find((other) => {
    const theirs = choreMeta(other);
    return other.id !== task.id && !other.completed && other.title === task.title && Date.parse(other.due ?? "") === next
      && theirs.scope === meta.scope && theirs.frequency === meta.frequency && theirs.assignee === meta.assignee;
  });
}

export function frequencyLabel(frequency: ChoreFrequency): string {
  return CHORE_FREQUENCIES.find((item) => item.id === frequency)?.label ?? "Weekly";
}

export function assigneeLabel(assignee: ChoreAssignee): string {
  if (assignee === "unassigned") return "Unassigned";
  return CHORE_PROFILES.find((profile) => profile.id === assignee)?.label ?? assignee;
}

export function isChoreOverdue(task: Task): boolean {
  if (!task.due || task.completed) return false;
  const due = Date.parse(task.due);
  return Number.isFinite(due) && due < startOfToday();
}

export function dueText(task: Task): string {
  if (!task.due) return "No due date";
  const due = new Date(task.due);
  if (!Number.isFinite(due.getTime())) return "No due date";
  const today = startOfToday();
  const dueDay = new Date(due.getFullYear(), due.getMonth(), due.getDate()).getTime();
  if (dueDay < today) return "Overdue";
  return displayDate(due);
}

export function isChoreDueNow(task: Task): boolean {
  if (!task.due || task.completed) return false;
  const due = new Date(task.due);
  if (!Number.isFinite(due.getTime())) return false;
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);
  return due.getTime() <= endOfToday.getTime();
}

export function sortChores(items: Task[]): Task[] {
  return [...items].sort((left, right) => {
    if (left.completed !== right.completed) return left.completed ? 1 : -1;
    if (isChoreOverdue(left) !== isChoreOverdue(right)) return isChoreOverdue(left) ? -1 : 1;
    const leftDue = left.due ? Date.parse(left.due) : Number.POSITIVE_INFINITY;
    const rightDue = right.due ? Date.parse(right.due) : Number.POSITIVE_INFINITY;
    if (leftDue !== rightDue) return leftDue - rightDue;
    return left.title.localeCompare(right.title);
  });
}

export function normalizeChoreView(value: string | null): ChoreView | null {
  return value === "mine" || value === "all" || value === "josh" || value === "joel" || value === "arav" || value === "unassigned"
    ? value
    : null;
}

export function choreTaskInput(task: Task, meta: ChoreMeta, due = task.due): NewTaskInput {
  return {
    title: task.title,
    due,
    estimatedMinutes: task.estimatedMinutes,
    priority: task.priority,
    schedulingType: task.schedulingType,
    notes: buildChoreNotes(meta, task.notes),
  };
}
