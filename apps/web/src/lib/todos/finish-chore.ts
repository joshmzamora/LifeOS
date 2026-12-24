/**
 * Checking off a private chore, or taking that back, changes the chore and its next round together.
 * The Worker and the offline queue both apply it with `applyChoreDone`, so a repeat, a lost reply
 * or a second device ends with the same single next round.
 */
import type { AtomicLifeOSIntent } from "@lifeos/commands";
import type { Task } from "@lifeos/core";
import { parseChoreTitle, type SharedChore } from "../storage/shared-suite";
import { setTaskCompletedEntity } from "../items/item-operations";
import { choreMeta, nextChoreDue, nextOccurrenceOf, roundAfter } from "./chore-model";

export type ChoreDoneIntent = Extract<AtomicLifeOSIntent, { kind: "set_chore_done" }>;

/** Every device gives the round after a chore the same ID, so it can only be added once. */
export function nextRoundId(id: string): string {
  const [first, round] = roundOf(id);
  return `${first}:round:${round + 1}`;
}

function roundOf(id: string): [first: string, round: number] {
  const [, first = id, round = "1"] = /^(.+):round:(\d+)$/.exec(id) ?? [];
  return [first, Number(round)];
}

/**
 * The suite's copy of a private chore: of this very round, or of an earlier round of a chore that
 * repeats there too. IDs decide, because two chores can share a name. A renamed one is its own chore.
 */
export function sharedCopyOf(task: Task, shared: SharedChore[]): SharedChore | undefined {
  const [first, round] = roundOf(task.id);
  const title = parseChoreTitle(task.title);
  const copies = shared.filter((chore) => chore.id.startsWith("task:") && chore.title === title);
  return copies.find((chore) => chore.id === `task:${task.id}`) ?? copies.find((chore) => {
    const [sourceFirst, sourceRound] = roundOf(chore.id.slice("task:".length));
    return sourceFirst === first && sourceRound < round && chore.repeat !== "once";
  });
}

/** Due dates are at 8 PM where the person is, which the Worker doesn't know, so they are sent along. */
export function choreDoneIntent(task: Task, done: boolean, now = new Date()): ChoreDoneIntent {
  const repeats = choreMeta(task).frequency !== "once";
  if (done) return { kind: "set_chore_done", taskId: task.id, done, ...(repeats ? { nextDue: roundAfter(task, now) } : {}) };
  const finished = new Date(task.completedAt ?? task.updatedAt);
  return {
    kind: "set_chore_done", taskId: task.id, done,
    ...(task.completed && repeats && Number.isFinite(finished.getTime()) ? { nextDue: roundAfter(task, finished) } : {}),
    ...(task.completed && task.completedAt ? { completedAt: task.completedAt } : {}),
  };
}

export function applyChoreDone(
  task: Task,
  tasks: Task[],
  { done, nextDue, completedAt }: Pick<ChoreDoneIntent, "done" | "nextDue" | "completedAt">,
  at: string,
): { task: Task; added?: Task; removed?: Task } {
  const next = tasks.find((other) => other.id === nextRoundId(task.id));
  if (done) {
    // Already done here or on another device, which also took care of the next round.
    if (task.completed) return { task };
    const updated = setTaskCompletedEntity(task, true, at);
    if (!nextDue || choreMeta(task).frequency === "once" || next || nextOccurrenceOf(updated, tasks, nextDue)) return { task: updated };
    return { task: updated, added: nextRound(task, nextDue, at) };
  }
  // Someone finished it again since the completion being taken back.
  if (!task.completed || (completedAt && task.completedAt !== completedAt)) return { task };
  // Rounds added by an earlier version have an unrelated ID, so those are found by what they say.
  const matching = nextOccurrenceOf(task, next ? [next] : tasks, nextDue);
  const untouched = next && !next.completed && next.updatedAt === next.createdAt ? next : undefined;
  return { task: setTaskCompletedEntity(task, false, at), removed: matching ?? untouched };
}

export function nextRound(task: Task, due: string, at: string): Task {
  return {
    id: nextRoundId(task.id),
    title: task.title,
    due,
    ...(task.estimatedMinutes === undefined ? {} : { estimatedMinutes: task.estimatedMinutes }),
    priority: task.priority,
    schedulingType: task.schedulingType,
    notes: task.notes,
    completed: false,
    createdAt: at,
    updatedAt: at,
  };
}

interface SavedChange { entityId: string; before: unknown; after: unknown }

/** Since then, only the Chores screen could finish a chore, and it always added the next round. */
const ROUNDS_ALWAYS_ADDED_SINCE = Date.parse("2026-11-30T00:00:00Z");
const DALLAS_WINTER_OFFSET_MS = 6 * 3_600_000;

/**
 * Finished repeating chores whose next round was never saved because Pod closed in between.
 * `history` is every saved change to a chore, oldest first. A round someone removed or shared was
 * created first, so any other chore that has had this one's name since it was added rules it out.
 */
export function droppedRounds(tasks: Task[], history: SavedChange[], at: string): Task[] {
  const name = (value: unknown) => (value as Task | null)?.title?.trim().toLowerCase();
  return tasks.flatMap((task) => {
    const { frequency } = choreMeta(task);
    const finished = Date.parse(task.completedAt ?? "");
    if (!task.completed || frequency === "once" || !(finished >= ROUNDS_ALWAYS_ADDED_SINCE)) return [];
    const added = history.findIndex((change) => change.entityId === task.id && change.before === null);
    const own = history.filter((change) => change.entityId === task.id);
    if (added < 0 || JSON.stringify(own.at(-1)?.after) !== JSON.stringify(task)) return [];
    const names = new Set(own.map((change) => name(change.after)));
    if (tasks.some((other) => other.id !== task.id && !other.completed && names.has(name(other)))) return [];
    if (history.slice(added).some((change) => change.entityId !== task.id && [change.before, change.after].some((side) => side && names.has(name(side))))) return [];
    // Count days in Dallas; the Worker's clock is UTC. These were all finished in winter.
    const from = new Date(Math.max(finished, Date.parse(task.due ?? "") || 0) - DALLAS_WINTER_OFFSET_MS);
    const due = new Date(nextChoreDue(frequency, new Date(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate(), 12)));
    return [nextRound(task, new Date(Date.UTC(due.getFullYear(), due.getMonth(), due.getDate(), 20) + DALLAS_WINTER_OFFSET_MS).toISOString(), at)];
  });
}
