import type { Event, LifeOSSnapshot, Task, WorkSession } from "@lifeos/core";
import { getNextContext, type NextContext } from "./next-context";

export type ContextualActionKind =
  | "continue_session"
  | "attend_event"
  | "prepare_event"
  | "do_task"
  | "gym"
  | "review_note"
  | "open_time";

export interface ContextualSuggestion {
  id: string;
  kind: ContextualActionKind;
  title: string;
  detail: string;
  score: number;
  entityId?: string;
  startsAt?: string;
  endsAt?: string;
  availableMinutes?: number;
}

export interface ContextualGymOpportunity {
  routineId: string;
  routineName: string;
  estimatedMinutes: number;
  ready: boolean;
  reason: string;
}

export interface ContextualNoteOpportunity {
  noteId: string;
  title: string;
  relevance: number;
  reason: string;
}

export interface ContextualNowInput {
  snapshot: LifeOSSnapshot;
  now?: Date;
  gym?: ContextualGymOpportunity | null;
  note?: ContextualNoteOpportunity | null;
  transitionBufferMinutes?: number;
}

export interface ContextualNowResult {
  primary: ContextualSuggestion;
  alternatives: ContextualSuggestion[];
  nextContext: NextContext;
  freeMinutes: number | null;
}

const MIN_USEFUL_BLOCK_MINUTES = 15;

function time(value?: string): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function minutesBetween(start: number, end: number): number {
  return Math.max(0, Math.floor((end - start) / 60_000));
}

function freeMinutesBefore(next: NextContext, now: Date, bufferMinutes: number): number | null {
  const nextStart = time(next.start);
  if (next.kind !== "next" || nextStart === null) return next.kind === "open" ? Number.POSITIVE_INFINITY : 0;
  const leaveAt = time(next.leaveBy) ?? nextStart - bufferMinutes * 60_000;
  return minutesBetween(now.getTime(), leaveAt);
}

function taskUrgency(task: Task, now: Date): number {
  let score = task.priority === "high" ? 34 : task.priority === "normal" ? 18 : 8;
  const due = time(task.due);
  if (due !== null) {
    const hours = (due - now.getTime()) / 3_600_000;
    if (hours < 0) score += 90;
    else if (hours <= 6) score += 68;
    else if (hours <= 24) score += 52;
    else if (hours <= 72) score += 34;
    else if (hours <= 168) score += 18;
  }
  if (task.schedulingType === "fixed") score += 4;
  return score;
}

function taskSuggestion(task: Task, freeMinutes: number | null, now: Date): ContextualSuggestion | null {
  const estimate = Math.max(5, task.estimatedMinutes ?? 25);
  if (freeMinutes !== null && Number.isFinite(freeMinutes) && estimate > freeMinutes) return null;
  const due = time(task.due);
  const overdue = due !== null && due < now.getTime();
  const dueSoon = due !== null && due >= now.getTime() && due - now.getTime() <= 24 * 3_600_000;
  return {
    id: `task:${task.id}`,
    kind: "do_task",
    title: task.title,
    detail: overdue
      ? `Overdue · about ${estimate} min`
      : dueSoon
        ? `Due soon · about ${estimate} min`
        : `Fits this block · about ${estimate} min`,
    score: 130 + taskUrgency(task, now),
    entityId: task.id,
    availableMinutes: freeMinutes ?? undefined,
  };
}

function inProgressSession(snapshot: LifeOSSnapshot): WorkSession | undefined {
  return snapshot.workSessions
    .filter((session) => session.status === "in_progress")
    .sort((a, b) => a.plannedStart.localeCompare(b.plannedStart))[0];
}

function taskForSession(snapshot: LifeOSSnapshot, session: WorkSession): Task | undefined {
  return snapshot.tasks.find((task) => task.id === session.taskId);
}

function currentEvent(snapshot: LifeOSSnapshot, context: NextContext): Event | undefined {
  if (context.kind !== "current") return undefined;
  if (context.eventId) return snapshot.events.find((event) => event.id === context.eventId);
  return snapshot.events.find((event) => event.title === context.title && event.start <= (context.start ?? event.start));
}

function dedupeAndSort(suggestions: ContextualSuggestion[]): ContextualSuggestion[] {
  const seen = new Set<string>();
  return suggestions
    .filter((suggestion) => {
      if (seen.has(suggestion.id)) return false;
      seen.add(suggestion.id);
      return true;
    })
    .sort((left, right) => right.score - left.score || left.title.localeCompare(right.title));
}

export function recommendNow(input: ContextualNowInput): ContextualNowResult {
  const now = input.now ?? new Date();
  const nextContext = getNextContext(input.snapshot, now);
  const freeMinutes = freeMinutesBefore(nextContext, now, input.transitionBufferMinutes ?? 10);
  const suggestions: ContextualSuggestion[] = [];

  const activeSession = inProgressSession(input.snapshot);
  if (activeSession) {
    const task = taskForSession(input.snapshot, activeSession);
    suggestions.push({
      id: `session:${activeSession.id}`,
      kind: "continue_session",
      title: task?.title ?? "Continue current work",
      detail: "Already in progress",
      score: 1_000,
      entityId: activeSession.id,
      startsAt: activeSession.plannedStart,
      endsAt: activeSession.plannedEnd,
    });
  }

  if (nextContext.kind === "current") {
    const event = currentEvent(input.snapshot, nextContext);
    suggestions.push({
      id: `event:${event?.id ?? nextContext.title}:current`,
      kind: "attend_event",
      title: nextContext.title,
      detail: nextContext.location ? `Now · ${nextContext.location}` : "Happening now",
      score: 900,
      entityId: event?.id ?? nextContext.eventId,
      startsAt: nextContext.start,
      endsAt: nextContext.end,
    });
  } else if (nextContext.kind === "next" && (nextContext.minutesUntilStart ?? Number.POSITIVE_INFINITY) <= 30) {
    suggestions.push({
      id: `event:${nextContext.eventId ?? nextContext.title}:prepare`,
      kind: "prepare_event",
      title: nextContext.title,
      detail: nextContext.leaveBy
        ? `Leave by ${new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(nextContext.leaveBy))}`
        : `Starts in ${nextContext.minutesUntilStart} min`,
      score: 760,
      entityId: nextContext.eventId,
      startsAt: nextContext.start,
      endsAt: nextContext.end,
    });
  }

  const usableFreeMinutes = freeMinutes === null || !Number.isFinite(freeMinutes) ? null : freeMinutes;
  if (usableFreeMinutes === null || usableFreeMinutes >= MIN_USEFUL_BLOCK_MINUTES) {
    const taskCandidates = input.snapshot.tasks
      .filter((task) => !task.completed)
      .sort((left, right) => taskUrgency(right, now) - taskUrgency(left, now) || left.title.localeCompare(right.title));
    for (const task of taskCandidates) {
      const suggestion = taskSuggestion(task, usableFreeMinutes, now);
      if (suggestion) suggestions.push(suggestion);
      if (suggestions.filter((item) => item.kind === "do_task").length >= 3) break;
    }

    if (input.gym?.ready && (usableFreeMinutes === null || input.gym.estimatedMinutes <= usableFreeMinutes)) {
      suggestions.push({
        id: `gym:${input.gym.routineId}`,
        kind: "gym",
        title: input.gym.routineName,
        detail: input.gym.reason,
        score: 150,
        entityId: input.gym.routineId,
        availableMinutes: usableFreeMinutes ?? undefined,
      });
    }
  }

  if (input.note && input.note.relevance >= 0.55) {
    suggestions.push({
      id: `note:${input.note.noteId}`,
      kind: "review_note",
      title: input.note.title,
      detail: input.note.reason,
      score: 105 + Math.round(input.note.relevance * 40),
      entityId: input.note.noteId,
    });
  }

  if (nextContext.kind === "next") {
    suggestions.push({
      id: `event:${nextContext.eventId ?? nextContext.title}:next`,
      kind: "prepare_event",
      title: nextContext.title,
      detail: `Next fixed item${nextContext.minutesUntilStart !== undefined ? ` · ${nextContext.minutesUntilStart} min` : ""}`,
      score: 80,
      entityId: nextContext.eventId,
      startsAt: nextContext.start,
      endsAt: nextContext.end,
    });
  }

  suggestions.push({
    id: "open-time",
    kind: "open_time",
    title: "Keep the time open",
    detail: usableFreeMinutes === null ? "No urgent commitment needs this block" : `${usableFreeMinutes} min available`,
    score: 1,
    availableMinutes: usableFreeMinutes ?? undefined,
  });

  const ranked = dedupeAndSort(suggestions);
  return {
    primary: ranked[0],
    alternatives: ranked.slice(1, 3),
    nextContext,
    freeMinutes: freeMinutes !== null && Number.isFinite(freeMinutes) ? freeMinutes : null,
  };
}
