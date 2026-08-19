import type { ClarificationQuestion, LifeOSCommand } from "@lifeos/commands";
import type { LifeOSSnapshot, Task, WorkSession } from "@lifeos/core";
import type { SchedulerWindow } from "@lifeos/scheduler";
import { createManualCommand } from "@/lib/commands/life-change-client";
import { getWhatNow } from "@/lib/planning/what-now";
import { planningRulesForPreferences, type LifeOSPreferences } from "@/lib/preferences/preferences";
import type {
  BrowserCommandAdapter,
  CoordinatorPendingClarification,
  CoordinatorResult,
  CoordinatorUnderstanding,
} from "./types";

const MINUTE = 60_000;

function localDayWindow(date: Date, preferences: LifeOSPreferences): SchedulerWindow {
  const start = new Date(date);
  const [startHours, startMinutes] = preferences.planningDayStart.split(":").map(Number);
  start.setHours(startHours, startMinutes, 0, 0);
  const end = new Date(date);
  const [endHours, endMinutes] = preferences.planningDayEnd.split(":").map(Number);
  end.setHours(endHours, endMinutes, 0, 0);
  if (end <= start) end.setDate(end.getDate() + 1);
  return { start: start.toISOString(), end: end.toISOString() };
}

function namedDay(text: string, now: Date): Date | undefined {
  if (/\bday after tomorrow\b/i.test(text)) {
    const value = new Date(now);
    value.setDate(value.getDate() + 2);
    return value;
  }
  const relativeDays = /\bin\s+(\d+|one|two|three|four|five|six|seven)\s+days?\b/i.exec(text);
  if (relativeDays) {
    const words: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
    const value = new Date(now);
    value.setDate(value.getDate() + (words[relativeDays[1].toLowerCase()] ?? Number(relativeDays[1])));
    return value;
  }
  if (/\btomorrow\b/i.test(text)) {
    const value = new Date(now);
    value.setDate(value.getDate() + 1);
    return value;
  }
  if (/\btoday|tonight|morning|afternoon|evening\b/i.test(text)) return new Date(now);
  const names = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const index = names.findIndex((name) => new RegExp(`\\b${name}\\b`, "i").test(text));
  if (index < 0) return undefined;
  const value = new Date(now);
  let delta = (index - value.getDay() + 7) % 7;
  if (delta === 0 && new RegExp(`\\bnext\\s+${names[index]}\\b`, "i").test(text)) delta = 7;
  value.setDate(value.getDate() + delta);
  return value;
}

function dateHintFromText(text: string): CoordinatorUnderstanding["dateHint"] {
  if (/\btonight\b/i.test(text)) return "tonight";
  if (/\b(?:this\s+)?morning\b/i.test(text)) return "morning";
  if (/\b(?:this\s+)?afternoon\b/i.test(text)) return "afternoon";
  if (/\b(?:this\s+)?evening\b|\bnight\b/i.test(text)) return "evening";
  if (/\btomorrow\b/i.test(text)) return "tomorrow";
  if (/\btoday\b/i.test(text)) return "today";
  return undefined;
}

function durationMinutes(text: string): number | undefined {
  if (/\bhalf\s+(?:an?\s+)?hour\b/i.test(text)) return 30;
  if (/\bquarter\s+(?:of\s+)?(?:an?\s+)?hour\b/i.test(text)) return 15;
  const match = /(\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight)\s*(hours?|hrs?|minutes?|mins?)\b/i.exec(text);
  if (!match) return undefined;
  const words: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
  const amount = words[match[1].toLowerCase()] ?? Number(match[1]);
  return /hour|hr/i.test(match[2]) ? Math.round(amount * 60) : Math.round(amount);
}

function isoAt(date: Date, hours: number, minutes = 0): string {
  const value = new Date(date);
  value.setHours(hours, minutes, 0, 0);
  return value.toISOString();
}

function dueFromText(text: string, now: Date, requireDeadlineCue = true): string | undefined {
  const date = namedDay(text, now);
  if (!date || (requireDeadlineCue && !/\bby|before|due\b/i.test(text))) return undefined;
  if (/\bbefore\b/i.test(text)) date.setHours(0, 0, 0, 0);
  else date.setHours(23, 59, 59, 999);
  return date.toISOString();
}

function eventClockFromText(text: string): { hours: number; minutes: number } | undefined {
  const match = /\bat\s+(\d{1,2})(?::(\d{2}))?\s*([ap]m)?\b/i.exec(text)
    ?? /(?:^|\s)(\d{1,2})(?::(\d{2}))?\s*([ap]m)\b/i.exec(text)
    ?? /(?:^|\s)(\d{1,2}):(\d{2})(?=\s|$)/i.exec(text);
  if (!match) return undefined;
  let hours = Number(match[1]);
  const minutes = Number(match[2] ?? 0);
  const suffix = match[3]?.toLowerCase();
  if (suffix === "pm" && hours < 12) hours += 12;
  if (suffix === "am" && hours === 12) hours = 0;
  if (!suffix && hours >= 1 && hours <= 6 && !/\b(?:morning|a\.?m\.?)\b/i.test(text)) hours += 12;
  if (!suffix && hours < 12 && /\b(?:afternoon|evening|tonight|night)\b/i.test(text)) hours += 12;
  if (hours > 23 || minutes > 59) return undefined;
  return { hours, minutes };
}

function eventClockLabel(clock: { hours: number; minutes: number }): string {
  const date = new Date(2000, 0, 1, clock.hours, clock.minutes, 0, 0);
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function eventTimesFromText(text: string, now: Date): { start?: string; end?: string } {
  const date = namedDay(text, now);
  const clock = eventClockFromText(text);
  if (!date || !clock) return {};
  const start = new Date(date);
  start.setHours(clock.hours, clock.minutes, 0, 0);
  const length = durationMinutes(text);
  return {
    start: start.toISOString(),
    ...(length ? { end: new Date(start.getTime() + length * MINUTE).toISOString() } : {}),
  };
}

function cleanTarget(value: string): string {
  return value
    .replace(/\b(today|tomorrow|tonight|now|after\s+\d+(?::\d+)?(?:\s*[ap]m)?)\b/gi, "")
    .replace(/\b(?:early|already)\b/gi, "")
    .replace(/\s+/g, " ")
    .replace(/\b(?:to|until|after|on)\s*[.!?]*$/i, "")
    .replace(/[.!?]+$/g, "")
    .trim();
}

function taskTitleFromText(text: string): string | undefined {
  const need = /(?:i need to|remind me to|add (?:a )?task(?: to)?)\s+(.+?)(?=\s+(?:before|by|due)\b|[.!]|$)/i.exec(text)?.[1];
  if (need) return need.replace(/^(?:finish|complete|do)\s+/i, "").trim();

  const have = /\bi have\s+(.+?)(?=\s+(?:before|by|due)\b|[.!]|$)/i.exec(text)?.[1];
  if (!have) return undefined;
  return have
    .replace(/^(?:\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight)\s*(?:hours?|hrs?|minutes?|mins?)\s+(?:of\s+)?/i, "")
    .replace(/^(?:a|an|the)\s+/i, "")
    .replace(/^(?:finish|complete|do)\s+/i, "")
    .trim() || undefined;
}

function titleCaseEvent(value: string): string {
  const clean = value.replace(/\s+/g, " ").trim();
  if (!clean || clean !== clean.toLowerCase()) return clean;
  const small = new Set(["a", "an", "and", "at", "for", "in", "of", "on", "or", "the", "to"]);
  return clean.split(" ").map((word, index) => {
    if (!word) return word;
    if (index > 0 && small.has(word)) return word;
    return `${word[0].toUpperCase()}${word.slice(1)}`;
  }).join(" ");
}

function eventTitleFromText(text: string): string | undefined {
  const withoutCommand = text
    .replace(/^(?:please\s+)?(?:add|schedule|put)\s+(?:(?:an?|the)\s+)?(?:event\s+)?/i, "")
    .replace(/^(?:event|appointment)\s*[:\-]\s*/i, "");
  const value = withoutCommand
    .replace(/\b(?:on\s+)?(?:(?:this|next)\s+)?(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)(?:\s+\d{1,2}(?!:)(?!\s*(?:a\.?m\.?|p\.?m\.?)\b))?\b/gi, " ")
    .replace(/\b(?:on\s+)?(?:today|tomorrow|tonight)\b/gi, " ")
    .replace(/\b(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)\b/gi, " ")
    .replace(/\b(?:at\s+)?\d{1,2}:\d{2}\b/gi, " ")
    .replace(/\bfor\s+(?:half\s+(?:an?\s+)?hour|quarter\s+(?:of\s+)?(?:an?\s+)?hour|(?:\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight)\s*(?:hours?|hrs?|minutes?|mins?))\b/gi, " ")
    .replace(/\b(?:note|notes|details?)\s*[:\-].*$/i, " ")
    .replace(/\s+/g, " ")
    .replace(/^[,;:\-\s]+|[,;:\-\s]+$/g, "")
    .trim();
  return value ? titleCaseEvent(value) : undefined;
}

function eventNotesFromText(text: string): string | undefined {
  const match = /\b(?:note|notes|details?)\s*[:\-]\s*(.+)$/i.exec(text);
  return match?.[1]?.replace(/[.!?]+$/g, "").trim() || undefined;
}

function looksLikeBareEventRequest(text: string, now: Date): boolean {
  if (/\?$/.test(text) || /^(?:what|when|where|who|why|how|can|could|would|should|do|does|is|are)\b/i.test(text)) return false;
  const title = eventTitleFromText(text);
  if (!title) return false;
  const hasClock = Boolean(eventClockFromText(text));
  const hasDateAndEventCue = Boolean(namedDay(text, now))
    && /\b(?:event|meeting|appointment|class|call|interview|practice|dinner|lunch|brunch|reservation)\b/i.test(text);
  return hasClock || hasDateAndEventCue;
}

export function deterministicUnderstanding(text: string, now = new Date()): CoordinatorUnderstanding {
  const value = text.trim();
  if (/\bwhat (?:should i do|now)|what am i doing|what's next\b/i.test(value)) {
    return { kind: "what_now", summary: "Find the current or next LifeOS activity.", confidence: 1 };
  }
  if (
    /\b(?:make|keep|clear)\b.+\bfree\b/i.test(value) ||
    /\bmove\s+(?:the\s+)?rest\b/i.test(value)
  ) {
    return {
      kind: "clear_schedule_window",
      summary: "Move flexible work out of the requested time while preserving fixed commitments.",
      dateHint: dateHintFromText(value) ?? "today",
      confidence: 0.96,
    };
  }
  if (/\breplan|running behind|schedule drift\b/i.test(value)) {
    return {
      kind: "replan_schedule",
      summary: "Replan a bounded part of the schedule.",
      dateHint: dateHintFromText(value) ?? "today",
      confidence: 0.96,
    };
  }
  const actionMatch = /^(?:please\s+)?(move|push|defer|skip|start|finish|complete)\s+(.+)$/i.exec(value);
  if (actionMatch) {
    const verb = actionMatch[1].toLowerCase();
    const kind = verb === "move" || verb === "push" || verb === "defer"
      ? "defer_work_session"
      : verb === "skip"
        ? "skip_work_session"
        : verb === "start"
          ? "start_work_session"
          : "complete_work_session";
    return {
      kind,
      summary: `${verb[0].toUpperCase()}${verb.slice(1)} a matching WorkSession.`,
      target: cleanTarget(actionMatch[2]),
      dateHint: dateHintFromText(value),
      confidence: 0.94,
    };
  }
  const completion = /\bi\s+(?:finished|completed|am done(?:\s+with)?)\s*(.*)$/i.exec(value);
  if (completion) {
    return {
      kind: "complete_work_session",
      summary: "Complete the current WorkSession.",
      target: cleanTarget(completion[1]) || undefined,
      confidence: 0.88,
    };
  }
  if (/\bi need to|\bi have\b.*\b(?:due|by|before)\b|remind me to|add (?:a )?task/i.test(value)) {
    const title = taskTitleFromText(value);
    return {
      kind: "create_task",
      summary: "Create and schedule a task from the described outcome.",
      title,
      due: dueFromText(value, now),
      estimatedMinutes: durationMinutes(value),
      confidence: title ? 0.9 : 0.55,
    };
  }
  const explicitEvent = /\b(?:add|schedule|put)\b.*\b(?:event|meeting|appointment|class)\b/i.test(value);
  const naturalDatedAdd = /^(?:please\s+)?(?:add|schedule|put)\s+.+\b(?:today|tomorrow|tonight|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i.test(value);
  const bareDatedEvent = looksLikeBareEventRequest(value, now);
  if (explicitEvent || naturalDatedAdd || bareDatedEvent) {
    const times = eventTimesFromText(value, now);
    const title = eventTitleFromText(value);
    const notes = eventNotesFromText(value);
    return {
      kind: "create_event",
      summary: "Add a fixed calendar event.",
      title,
      ...times,
      notes,
      optionalDetailsResolved: Boolean(notes || /\bno\s+(?:extra\s+)?(?:details|notes)\b/i.test(value)),
      confidence: title && times.start ? 0.96 : title ? 0.84 : 0.55,
    };
  }
  return { kind: "unknown", summary: "More information is needed.", confidence: 0 };
}

function usefulTitleAnswer(text: string): string | undefined {
  const value = text
    .replace(/^(?:it(?:'s| is)?|the (?:task|event) is|call it)\s+/i, "")
    .replace(/[.!?]+$/g, "")
    .trim();
  if (!value || durationMinutes(value) || namedDay(value, new Date(0)) || /\b(?:at|by|before|due)\s+\d/i.test(value)) {
    return undefined;
  }
  return value;
}

function usefulEventTitleAnswer(text: string): string | undefined {
  const value = usefulTitleAnswer(text);
  return value ? titleCaseEvent(value) : undefined;
}

function isNoOptionalDetailsAnswer(text: string): boolean {
  return /^(?:no|none|nothing|nope|skip|that's it|thats it|no details|no notes)[.!]?$/i.test(text.trim());
}

function optionalDetailsAnswer(text: string): string | undefined {
  const value = text
    .replace(/^(?:note|notes|details?)\s*[:\-]?\s*/i, "")
    .replace(/[.!?]+$/g, "")
    .trim();
  return value || undefined;
}

function conversationalSubject(text: string): string | undefined {
  if (!text.trim() || text.length > 80 || /[?]/.test(text)) return undefined;
  const value = eventTitleFromText(text);
  if (!value || /^(?:yes|no|okay|ok|sure|thanks?|please)$/i.test(value)) return undefined;
  return value;
}

function isPronounTarget(value: string | undefined): boolean {
  return Boolean(value && /^(?:it|this|that|this one|that one|the session|the task)$/i.test(value.trim()));
}

/** Continue an incomplete command without making the user repeat the original request. */
export function continueCoordinatorUnderstanding(
  pending: CoordinatorUnderstanding,
  answer: string,
  now = new Date(),
  originalText = "",
): CoordinatorUnderstanding {
  const fresh = deterministicUnderstanding(answer, now);
  if (pending.kind === "unknown") {
    if (fresh.kind !== "unknown") return fresh;
    const combined = [originalText, answer].filter(Boolean).join(" ");
    const combinedUnderstanding = deterministicUnderstanding(combined, now);
    return combinedUnderstanding.kind === "unknown" ? fresh : combinedUnderstanding;
  }
  if (fresh.kind !== "unknown" && fresh.kind !== pending.kind) return fresh;
  if (pending.kind === "create_task") {
    return {
      ...pending,
      title: pending.title ?? usefulTitleAnswer(answer),
      estimatedMinutes: pending.estimatedMinutes ?? durationMinutes(answer),
      due: pending.due ?? dueFromText(answer, now, false),
      confidence: Math.max(pending.confidence, 0.9),
    };
  }
  if (pending.kind === "create_event") {
    const requiredAlreadyComplete = Boolean(pending.title && pending.start && pending.end);
    if (requiredAlreadyComplete && pending.optionalDetailsResolved !== true) {
      return {
        ...pending,
        notes: isNoOptionalDetailsAnswer(answer) ? pending.notes : optionalDetailsAnswer(answer),
        optionalDetailsResolved: true,
        confidence: Math.max(pending.confidence, 0.95),
      };
    }

    const combined = [originalText, answer].filter(Boolean).join(" ");
    const times = eventTimesFromText(combined, now);
    const length = durationMinutes(answer);
    const start = pending.start ?? times.start;
    const end = pending.end
      ?? times.end
      ?? (pending.start && length ? new Date(Date.parse(pending.start) + length * MINUTE).toISOString() : undefined);
    return {
      ...pending,
      title: pending.title ?? usefulEventTitleAnswer(answer),
      start,
      end,
      confidence: Math.max(pending.confidence, 0.9),
    };
  }
  if (
    pending.kind === "defer_work_session" ||
    pending.kind === "skip_work_session" ||
    pending.kind === "start_work_session" ||
    pending.kind === "complete_work_session"
  ) {
    return {
      ...pending,
      target: cleanTarget(answer) || pending.target,
      dateHint: pending.dateHint ?? dateHintFromText(answer),
      confidence: Math.max(pending.confidence, 0.9),
    };
  }
  return pending;
}

function normalized(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function editDistance(left: string, right: string): number {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      current[rightIndex] = Math.min(
        current[rightIndex - 1] + 1,
        previous[rightIndex] + 1,
        previous[rightIndex - 1] + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1),
      );
    }
    previous.splice(0, previous.length, ...current);
  }
  return previous[right.length];
}

function titleMatchScore(target: string, title: string): number {
  const needle = normalized(target);
  const candidate = normalized(title);
  if (!needle || !candidate) return 0;
  if (needle === candidate) return 1;
  if (candidate.includes(needle) || needle.includes(candidate)) return 0.92;
  const targetWords = new Set(needle.split(" ").filter((word) => word.length > 1));
  const titleWords = new Set(candidate.split(" ").filter((word) => word.length > 1));
  const overlap = [...targetWords].filter((word) => titleWords.has(word)).length;
  const wordScore = targetWords.size ? overlap / targetWords.size : 0;
  const fuzzyWordScore = targetWords.size
    ? [...targetWords].reduce((total, word) => {
        const closest = [...titleWords].reduce((best, candidateWord) =>
          Math.max(best, 1 - editDistance(word, candidateWord) / Math.max(word.length, candidateWord.length)), 0);
        return total + closest;
      }, 0) / targetWords.size
    : 0;
  const distanceScore = 1 - editDistance(needle, candidate) / Math.max(needle.length, candidate.length);
  return Math.max(wordScore * 0.85, fuzzyWordScore * 0.85, distanceScore * 0.75);
}

type SessionResolution =
  | { kind: "resolved"; session: WorkSession }
  | { kind: "ambiguous"; candidates: WorkSession[] }
  | { kind: "none"; candidates: WorkSession[] };

function sessionPriority(session: WorkSession, now: Date): number {
  if (session.status === "in_progress") return 0;
  if (Date.parse(session.plannedStart) <= now.getTime() && Date.parse(session.plannedEnd) > now.getTime()) return 1;
  if (Date.parse(session.plannedStart) >= now.getTime()) return 2;
  return 3;
}

function matchingSession(
  snapshot: LifeOSSnapshot,
  target: string | undefined,
  statuses: WorkSession["status"][],
  now: Date,
  referencedWorkSessionId?: string,
): SessionResolution {
  const taskById = new Map(snapshot.tasks.map((task) => [task.id, task]));
  const candidates = snapshot.workSessions
    .filter((session) => statuses.includes(session.status))
    .sort((left, right) => sessionPriority(left, now) - sessionPriority(right, now) || left.plannedStart.localeCompare(right.plannedStart) || left.id.localeCompare(right.id));
  if (referencedWorkSessionId && (!target || /^(?:it|this|that|the session)$/i.test(target))) {
    const referenced = candidates.find((session) => session.id === referencedWorkSessionId);
    if (referenced) return { kind: "resolved", session: referenced };
  }
  if (!target) {
    const active = candidates.filter((session) => sessionPriority(session, now) <= 1);
    if (active.length === 1) return { kind: "resolved", session: active[0] };
    if (candidates.length === 1) return { kind: "resolved", session: candidates[0] };
    return candidates.length ? { kind: "ambiguous", candidates } : { kind: "none", candidates };
  }
  if (isPronounTarget(target)) {
    return candidates.length ? { kind: "ambiguous", candidates } : { kind: "none", candidates };
  }
  const scored = candidates
    .map((session) => ({ session, score: titleMatchScore(target, taskById.get(session.taskId)?.title ?? "") }))
    .filter((item) => item.score >= 0.5)
    .sort((left, right) => right.score - left.score || sessionPriority(left.session, now) - sessionPriority(right.session, now) || left.session.id.localeCompare(right.session.id));
  if (!scored.length) return { kind: "none", candidates };
  if (scored.length > 1 && scored[0].score - scored[1].score < 0.12 && scored[0].session.taskId !== scored[1].session.taskId) {
    return { kind: "ambiguous", candidates: scored.slice(0, 3).map((item) => item.session) };
  }
  return { kind: "resolved", session: scored[0].session };
}

function clarification(
  id: string,
  question: string,
  answersPath: string,
  answerKind: ClarificationQuestion["answerKind"] = "text",
): ClarificationQuestion {
  return { id, question, answersPath, answerKind };
}

function requestedPeriodWindow(
  text: string,
  understanding: CoordinatorUnderstanding,
  preferences: LifeOSPreferences,
  now: Date,
): SchedulerWindow | undefined {
  const date = namedDay(text, now) ?? now;
  const day = localDayWindow(date, preferences);
  const hint = understanding.dateHint ?? dateHintFromText(text);
  if (hint === "morning") day.end = isoAt(date, 12);
  if (hint === "afternoon") {
    day.start = isoAt(date, 12);
    day.end = isoAt(date, 18);
  }
  if (hint === "tonight" || hint === "evening") day.start = isoAt(date, 18);
  if (/\brest\b/i.test(text) && date.toDateString() === now.toDateString()) {
    day.start = new Date(Math.max(Date.parse(day.start), now.getTime())).toISOString();
  }
  return Date.parse(day.end) > Date.parse(day.start) ? day : undefined;
}

function sessionTaskNames(snapshot: LifeOSSnapshot, sessions: WorkSession[]): string[] {
  const names = new Map(snapshot.tasks.map((task) => [task.id, task.title]));
  return [...new Set(sessions.map((session) => names.get(session.taskId) ?? "Untitled task"))];
}

function reschedulingWindow(
  snapshot: LifeOSSnapshot,
  sessions: WorkSession[],
  protectedWindow: SchedulerWindow,
  now: Date,
): SchedulerWindow {
  const taskById = new Map(snapshot.tasks.map((task) => [task.id, task]));
  const fallbackEnd = Date.parse(protectedWindow.end) + 7 * 24 * 60 * MINUTE;
  const relevantDeadlines = sessions
    .map((session) => taskById.get(session.taskId)?.due)
    .filter((due): due is string => Boolean(due) && Number.isFinite(Date.parse(due!)))
    .map(Date.parse);
  const latestEnd = Math.max(fallbackEnd, ...relevantDeadlines);
  return { start: now.toISOString(), end: new Date(latestEnd).toISOString() };
}

function commandResult(
  intent: LifeOSCommand["intent"],
  understanding: CoordinatorUnderstanding,
  adapter: string,
  conversationId: string,
): CoordinatorResult {
  const command = createManualCommand(intent, understanding.summary);
  command.conversationId = conversationId;
  command.input = { modality: "text" };
  command.source = {
    clientId: "lifeos-browser-coordinator",
    clientKind: adapter.startsWith("deterministic") ? "local_interpreter" : "remote_interpreter",
    implementation: "browser-command-adapter",
  };
  return { kind: "command", command, intent, adapter };
}

export function resolveCoordinatorUnderstanding(
  understanding: CoordinatorUnderstanding,
  text: string,
  snapshot: LifeOSSnapshot,
  preferences: LifeOSPreferences,
  now: Date,
  adapter: string,
  options: {
    conversationId?: string;
    originalText?: string;
    referencedWorkSessionId?: string;
  } = {},
): CoordinatorResult {
  const conversationId = options.conversationId ?? crypto.randomUUID();
  const pending = (): CoordinatorPendingClarification => ({
    conversationId,
    originalText: options.originalText ?? text,
    understanding,
  });
  if (understanding.kind === "what_now") {
    const answer = getWhatNow(snapshot, now);
    if (answer.kind === "open") return { kind: "answer", title: "You’re clear right now", message: answer.message, adapter };
    return {
      kind: "answer",
      title: answer.title,
      message: `${answer.kind === "next_item" ? "Next" : "Now"}: ${new Date(answer.start).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}–${new Date(answer.end).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`,
      adapter,
      ...("taskId" in answer ? { referencedWorkSessionId: answer.id } : {}),
    };
  }

  if (understanding.kind === "create_task") {
    const question = !understanding.title
      ? clarification("task-title", "What do you need to get done?", "task.title")
      : !understanding.estimatedMinutes
        ? clarification("task-effort", "About how long will it take?", "task.estimatedMinutes", "duration")
        : !understanding.due
          ? clarification("task-due", "When does it need to be finished?", "task.due", "date")
          : undefined;
    if (question) return { kind: "clarification", summary: understanding.summary, questions: [question], adapter, pending: pending() };
    const dueDate = new Date(understanding.due!);
    return commandResult({
      kind: "create_task",
      task: {
        title: understanding.title,
        due: understanding.due,
        estimatedMinutes: understanding.estimatedMinutes,
        priority: "normal",
        schedulingType: "flexible",
      },
      schedule: {
        window: { start: now.toISOString(), end: dueDate.toISOString() },
        rules: planningRulesForPreferences(preferences),
      },
    }, understanding, adapter, conversationId);
  }

  if (understanding.kind === "create_event") {
    const mentionedDate = namedDay(text, now);
    const clock = eventClockFromText(text);
    const dateLabel = mentionedDate?.toLocaleDateString("en", { weekday: "long", month: "short", day: "numeric" });
    const question = !understanding.title
      ? clarification("event-title", "What should I call the event?", "event.title")
      : !understanding.start
        ? !mentionedDate && clock
          ? clarification("event-date", `What day is ${understanding.title}? I have ${eventClockLabel(clock)}.`, "event.start", "date")
          : dateLabel
            ? clarification("event-start", `What time should ${understanding.title} start on ${dateLabel}?`, "event.start", "time")
            : clarification("event-start", `What day and time should ${understanding.title} start?`, "event.start", "time")
        : !understanding.end
          ? clarification("event-duration", `How long should ${understanding.title} last?`, "event.end", "duration")
          : understanding.optionalDetailsResolved !== true
            ? clarification("event-details", `Anything else to add to ${understanding.title}? You can add a room, location, or note, or say “no”.`, "event.notes")
            : undefined;
    if (question) return { kind: "clarification", summary: understanding.summary, questions: [question], adapter, pending: pending() };
    return commandResult({
      kind: "create_event",
      event: {
        title: understanding.title,
        start: understanding.start,
        end: understanding.end,
        category: "Personal",
        schedulingType: "fixed",
        notes: understanding.notes,
      },
    }, understanding, adapter, conversationId);
  }

  if (understanding.kind === "replan_schedule") {
    const date = namedDay(text, now) ?? now;
    const window = requestedPeriodWindow(text, understanding, preferences, now) ?? localDayWindow(date, preferences);
    if (Date.parse(window.start) < now.getTime() && date.toDateString() === now.toDateString()) {
      window.start = now.toISOString();
    }
    if (Date.parse(window.end) <= Date.parse(window.start)) {
      return { kind: "answer", title: "That time has passed", message: "There is no remaining planning window to replan. Tell me which future period you want to change.", adapter };
    }
    return commandResult({ kind: "replan_schedule", window, rules: planningRulesForPreferences(preferences) }, understanding, adapter, conversationId);
  }

  if (understanding.kind === "clear_schedule_window") {
    const protectedWindow = requestedPeriodWindow(text, understanding, preferences, now);
    if (!protectedWindow) {
      return { kind: "answer", title: "That time has passed", message: "There is no remaining time in that period to clear. Tell me which future period you want free.", adapter };
    }
    const movable = snapshot.workSessions.filter((session) =>
      session.status === "planned" &&
      Date.parse(session.plannedStart) < Date.parse(protectedWindow.end) &&
      Date.parse(session.plannedEnd) > Date.parse(protectedWindow.start));
    if (!movable.length) {
      const label = understanding.dateHint === "tonight" || understanding.dateHint === "evening" ? "That evening" : "That time";
      return { kind: "answer", title: "No change needed", message: `${label} is already free of planned work.`, adapter };
    }
    return commandResult({
      kind: "clear_schedule_window",
      protectedWindow,
      window: reschedulingWindow(snapshot, movable, protectedWindow, now),
      rules: planningRulesForPreferences(preferences),
    }, understanding, adapter, conversationId);
  }

  const statusMap: Partial<Record<CoordinatorUnderstanding["kind"], WorkSession["status"][]>> = {
    defer_work_session: ["planned"],
    skip_work_session: ["planned"],
    start_work_session: ["planned"],
    complete_work_session: ["in_progress", "planned"],
  };
  const statuses = statusMap[understanding.kind];
  if (statuses) {
    const resolution = matchingSession(snapshot, understanding.target, statuses, now, options.referencedWorkSessionId);
    if (resolution.kind === "none" && resolution.candidates.length === 0) {
      return { kind: "answer", title: "Nothing to change", message: "There is no matching scheduled work in a state where that action is valid.", adapter };
    }
    if (resolution.kind !== "resolved") {
      const names = sessionTaskNames(snapshot, resolution.candidates).slice(0, 3);
      const optionsText = names.length ? ` I found ${names.join(names.length === 2 ? " or " : ", ")}.` : "";
      return {
        kind: "clarification",
        summary: understanding.summary,
        questions: [clarification("session-target", `Which scheduled work do you mean?${optionsText}`, "workSessionId")],
        adapter,
        pending: pending(),
      };
    }
    const session = resolution.session;
    if (understanding.kind === "defer_work_session") {
      const targetDate = namedDay(text, now) ?? new Date(Date.parse(session.plannedStart) + 24 * 60 * MINUTE);
      const window = localDayWindow(targetDate, preferences);
      const notBefore = understanding.notBefore ?? (understanding.dateHint === "tonight" ? isoAt(targetDate, 18) : window.start);
      return commandResult({ kind: "defer_work_session", workSessionId: session.id, window, notBefore, rules: planningRulesForPreferences(preferences) }, understanding, adapter, conversationId);
    }
    const intent = understanding.kind === "skip_work_session"
      ? { kind: "skip_work_session" as const, workSessionId: session.id, reason: "Skipped from the LifeOS coordinator." }
      : understanding.kind === "start_work_session"
        ? { kind: "start_work_session" as const, workSessionId: session.id, startedAt: now.toISOString() }
        : { kind: "complete_work_session" as const, workSessionId: session.id, completedAt: now.toISOString() };
    return commandResult(intent, understanding, adapter, conversationId);
  }

  const subject = conversationalSubject(options.originalText ?? text);
  return {
    kind: "clarification",
    summary: understanding.summary,
    questions: [clarification(
      "intent",
      subject
        ? `What should I do with ${subject}? Give me a day or time to add it as an event, or tell me if it’s a task.`
        : "What would you like me to add or change?",
      "intent",
    )],
    adapter,
    pending: pending(),
  };
}

export async function interpretCoordinatorInput(options: {
  text: string;
  snapshot: LifeOSSnapshot;
  preferences: LifeOSPreferences;
  now?: Date;
  adapter?: BrowserCommandAdapter;
  pending?: CoordinatorPendingClarification;
  conversationId?: string;
  referencedWorkSessionId?: string;
  signal?: AbortSignal;
}): Promise<CoordinatorResult> {
  const now = options.now ?? new Date();
  const conversationId = options.pending?.conversationId ?? options.conversationId ?? crypto.randomUUID();
  const priorText = options.pending?.originalText ?? options.text;
  const cumulativeText = options.pending
    ? [options.pending.originalText, options.text].filter(Boolean).join(" ")
    : options.text;
  let understanding = options.pending
    ? continueCoordinatorUnderstanding(options.pending.understanding, options.text, now, options.pending.originalText)
    : deterministicUnderstanding(options.text, now);
  let adapter = "deterministic";

  if (options.adapter) {
    const deterministicUnderstandingBeforeModel = understanding;
    const allowModelOverride = deterministicUnderstandingBeforeModel.kind === "unknown"
      || isPronounTarget(deterministicUnderstandingBeforeModel.target);
    const context = JSON.stringify({
      now: now.toISOString(),
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      pendingUnderstanding: options.pending?.understanding,
      originalRequest: priorText,
      conversationSoFar: cumulativeText,
      tasks: options.snapshot.tasks.map((task: Task) => ({ id: task.id, title: task.title, due: task.due, completed: task.completed })),
      workSessions: options.snapshot.workSessions.map((session) => ({
        id: session.id,
        taskId: session.taskId,
        status: session.status,
        start: session.plannedStart,
        end: session.plannedEnd,
      })),
      events: options.snapshot.events.map((event) => ({ title: event.title, start: event.start, end: event.end })),
    });
    try {
      const modelUnderstanding = await options.adapter.interpret(options.text, context, options.signal);
      if (allowModelOverride) {
        understanding = modelUnderstanding;
        adapter = options.adapter.id;
      } else {
        // A recognized deterministic request keeps its user-stated facts. The
        // optional model may still run for availability/health, but it cannot
        // silently fill or rewrite event dates, times, durations, or notes.
        understanding = deterministicUnderstandingBeforeModel;
        adapter = "deterministic guarded";
      }
    } catch (error) {
      if (deterministicUnderstandingBeforeModel.kind === "unknown") throw error;
      understanding = deterministicUnderstandingBeforeModel;
      adapter = "deterministic fallback";
    }
  }
  return resolveCoordinatorUnderstanding(
    understanding,
    cumulativeText,
    options.snapshot,
    options.preferences,
    now,
    adapter,
    {
      conversationId,
      originalText: cumulativeText,
      referencedWorkSessionId: options.referencedWorkSessionId,
    },
  );
}
