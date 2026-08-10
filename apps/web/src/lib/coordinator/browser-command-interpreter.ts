import type { ClarificationQuestion, LifeOSCommand } from "@lifeos/commands";
import type { LifeOSSnapshot, Task, WorkSession } from "@lifeos/core";
import type { SchedulerWindow } from "@lifeos/scheduler";
import { createManualCommand } from "@/lib/commands/life-change-client";
import { getWhatNow } from "@/lib/planning/what-now";
import { planningRulesForPreferences, type LifeOSPreferences } from "@/lib/preferences/preferences";
import type {
  BrowserCommandAdapter,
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
  if (/\btomorrow\b/i.test(text)) {
    const value = new Date(now);
    value.setDate(value.getDate() + 1);
    return value;
  }
  if (/\btoday|tonight|afternoon\b/i.test(text)) return new Date(now);
  const names = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const index = names.findIndex((name) => new RegExp(`\\b${name}\\b`, "i").test(text));
  if (index < 0) return undefined;
  const value = new Date(now);
  let delta = (index - value.getDay() + 7) % 7;
  if (delta === 0) delta = 7;
  value.setDate(value.getDate() + delta);
  return value;
}

function durationMinutes(text: string): number | undefined {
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

function dueFromText(text: string, now: Date): string | undefined {
  const date = namedDay(text, now);
  if (!date || !/\bby|before|due\b/i.test(text)) return undefined;
  date.setHours(23, 59, 59, 999);
  return date.toISOString();
}

function eventTimesFromText(text: string, now: Date): { start?: string; end?: string } {
  const date = namedDay(text, now);
  const match = /\bat\s+(\d{1,2})(?::(\d{2}))?\s*([ap]m)?\b/i.exec(text);
  if (!date || !match) return {};
  let hours = Number(match[1]);
  const minutes = Number(match[2] ?? 0);
  const suffix = match[3]?.toLowerCase();
  if (suffix === "pm" && hours < 12) hours += 12;
  if (suffix === "am" && hours === 12) hours = 0;
  if (hours > 23 || minutes > 59) return {};
  const start = new Date(date);
  start.setHours(hours, minutes, 0, 0);
  const length = durationMinutes(text) ?? 60;
  return { start: start.toISOString(), end: new Date(start.getTime() + length * MINUTE).toISOString() };
}

function cleanTarget(value: string): string {
  return value
    .replace(/\b(today|tomorrow|tonight|now|after\s+\d+(?::\d+)?(?:\s*[ap]m)?)\b/gi, "")
    .replace(/\s+/g, " ")
    .replace(/\b(?:to|until|after|on)\s*[.!?]*$/i, "")
    .replace(/[.!?]+$/g, "")
    .trim();
}

export function deterministicUnderstanding(text: string, now = new Date()): CoordinatorUnderstanding {
  const value = text.trim();
  if (/\bwhat (?:should i do|now)|what am i doing|what's next\b/i.test(value)) {
    return { kind: "what_now", summary: "Find the current or next LifeOS activity.", confidence: 1 };
  }
  if (/\breplan|running behind|schedule drift|move the rest\b/i.test(value)) {
    return {
      kind: "replan_schedule",
      summary: "Replan a bounded part of the schedule.",
      dateHint: /afternoon/i.test(value) ? "afternoon" : /tonight/i.test(value) ? "tonight" : "today",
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
      dateHint: /tomorrow/i.test(value) ? "tomorrow" : /tonight/i.test(value) ? "tonight" : /today/i.test(value) ? "today" : undefined,
      confidence: 0.94,
    };
  }
  if (/\bi (?:finished|completed|am done)\b/i.test(value)) {
    return { kind: "complete_work_session", summary: "Complete the current WorkSession.", confidence: 0.88 };
  }
  if (/\bi need to|remind me to|add (?:a )?task/i.test(value)) {
    const titleMatch = /(?:i need to|remind me to|add (?:a )?task(?: to)?)\s+(.+?)(?=\s+(?:before|by|due)\b|[.!]|$)/i.exec(value);
    return {
      kind: "create_task",
      summary: "Create and schedule a task from the described outcome.",
      title: titleMatch?.[1]?.replace(/^(?:finish|complete|do)\s+/i, "").trim(),
      due: dueFromText(value, now),
      estimatedMinutes: durationMinutes(value),
      confidence: titleMatch ? 0.9 : 0.55,
    };
  }
  if (/\b(?:add|schedule)\b.*\b(?:event|meeting|appointment|class)\b/i.test(value)) {
    const times = eventTimesFromText(value, now);
    const title = /(?:add|schedule)\s+(?:an?\s+)?(?:event\s+)?(.+?)(?=\s+(?:today|tomorrow|on\s+\w+|at\s+\d)|$)/i.exec(value)?.[1];
    return {
      kind: "create_event",
      summary: "Add a fixed calendar event.",
      title: title?.trim(),
      ...times,
      confidence: title && times.start ? 0.9 : 0.55,
    };
  }
  return { kind: "unknown", summary: "More information is needed.", confidence: 0 };
}

function normalized(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function matchingSession(
  snapshot: LifeOSSnapshot,
  target: string | undefined,
  statuses: WorkSession["status"][],
  now: Date,
): WorkSession | undefined {
  const taskById = new Map(snapshot.tasks.map((task) => [task.id, task]));
  const candidates = snapshot.workSessions
    .filter((session) => statuses.includes(session.status))
    .sort((a, b) => Date.parse(a.plannedStart) - Date.parse(b.plannedStart));
  if (!target) {
    return candidates.find((session) => Date.parse(session.plannedEnd) >= now.getTime()) ?? candidates[0];
  }
  const needle = normalized(target);
  return candidates.find((session) => {
    const title = normalized(taskById.get(session.taskId)?.title ?? "");
    return title.includes(needle) || needle.includes(title);
  });
}

function clarification(id: string, question: string, answersPath: string): ClarificationQuestion {
  return { id, question, answersPath, answerKind: "text" };
}

function commandResult(
  intent: LifeOSCommand["intent"],
  understanding: CoordinatorUnderstanding,
  adapter: string,
): CoordinatorResult {
  const command = createManualCommand(intent, understanding.summary);
  command.input = { modality: "text" };
  command.source = {
    clientId: "lifeos-browser-coordinator",
    clientKind: adapter === "deterministic" ? "local_interpreter" : "remote_interpreter",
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
): CoordinatorResult {
  if (understanding.kind === "what_now") {
    const answer = getWhatNow(snapshot, now);
    if (answer.kind === "open") return { kind: "answer", title: "You’re clear right now", message: answer.message, adapter };
    return {
      kind: "answer",
      title: answer.title,
      message: `${answer.kind === "next_item" ? "Next" : "Now"}: ${new Date(answer.start).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}–${new Date(answer.end).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`,
      adapter,
    };
  }

  if (understanding.kind === "create_task") {
    const questions: ClarificationQuestion[] = [];
    if (!understanding.title) questions.push(clarification("task-title", "What do you need to get done?", "task.title"));
    if (!understanding.estimatedMinutes) questions.push(clarification("task-effort", "About how long will it take?", "task.estimatedMinutes"));
    if (!understanding.due) questions.push(clarification("task-due", "When does it need to be finished?", "task.due"));
    if (questions.length > 0) return { kind: "clarification", summary: understanding.summary, questions, adapter };
    const dueDate = new Date(understanding.due!);
    const windowStart = new Date(now);
    windowStart.setHours(0, 0, 0, 0);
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
        window: { start: windowStart.toISOString(), end: dueDate.toISOString() },
        rules: planningRulesForPreferences(preferences),
      },
    }, understanding, adapter);
  }

  if (understanding.kind === "create_event") {
    const questions: ClarificationQuestion[] = [];
    if (!understanding.title) questions.push(clarification("event-title", "What is the event?", "event.title"));
    if (!understanding.start) questions.push(clarification("event-start", "When does it start?", "event.start"));
    if (!understanding.end) questions.push(clarification("event-end", "When does it end, or how long is it?", "event.end"));
    if (questions.length > 0) return { kind: "clarification", summary: understanding.summary, questions, adapter };
    return commandResult({
      kind: "create_event",
      event: {
        title: understanding.title,
        start: understanding.start,
        end: understanding.end,
        category: "Personal",
        schedulingType: "fixed",
      },
    }, understanding, adapter);
  }

  if (understanding.kind === "replan_schedule") {
    const date = namedDay(text, now) ?? now;
    const window = localDayWindow(date, preferences);
    if (understanding.dateHint === "afternoon") window.start = isoAt(date, 12);
    if (understanding.dateHint === "tonight") window.start = isoAt(date, 18);
    if (Date.parse(window.start) < now.getTime() && date.toDateString() === now.toDateString()) {
      window.start = now.toISOString();
    }
    return commandResult({ kind: "replan_schedule", window, rules: planningRulesForPreferences(preferences) }, understanding, adapter);
  }

  const statusMap: Partial<Record<CoordinatorUnderstanding["kind"], WorkSession["status"][]>> = {
    defer_work_session: ["planned"],
    skip_work_session: ["planned"],
    start_work_session: ["planned"],
    complete_work_session: ["in_progress", "planned"],
  };
  const statuses = statusMap[understanding.kind];
  if (statuses) {
    const session = matchingSession(snapshot, understanding.target, statuses, now);
    if (!session) return {
      kind: "clarification",
      summary: understanding.summary,
      questions: [clarification("session-target", "Which scheduled work session do you mean?", "workSessionId")],
      adapter,
    };
    if (understanding.kind === "defer_work_session") {
      const targetDate = namedDay(text, now) ?? new Date(Date.parse(session.plannedStart) + 24 * 60 * MINUTE);
      const window = localDayWindow(targetDate, preferences);
      const notBefore = understanding.notBefore ?? (understanding.dateHint === "tonight" ? isoAt(targetDate, 18) : window.start);
      return commandResult({ kind: "defer_work_session", workSessionId: session.id, window, notBefore, rules: planningRulesForPreferences(preferences) }, understanding, adapter);
    }
    const intent = understanding.kind === "skip_work_session"
      ? { kind: "skip_work_session" as const, workSessionId: session.id, reason: text }
      : understanding.kind === "start_work_session"
        ? { kind: "start_work_session" as const, workSessionId: session.id, startedAt: now.toISOString() }
        : { kind: "complete_work_session" as const, workSessionId: session.id, completedAt: now.toISOString() };
    return commandResult(intent, understanding, adapter);
  }

  return {
    kind: "clarification",
    summary: understanding.summary,
    questions: [clarification("intent", "What would you like LifeOS to change?", "intent")],
    adapter,
  };
}

export async function interpretCoordinatorInput(options: {
  text: string;
  snapshot: LifeOSSnapshot;
  preferences: LifeOSPreferences;
  now?: Date;
  adapter?: BrowserCommandAdapter;
  signal?: AbortSignal;
}): Promise<CoordinatorResult> {
  const now = options.now ?? new Date();
  let understanding = deterministicUnderstanding(options.text, now);
  let adapter = "deterministic";
  if (options.adapter) {
    const context = JSON.stringify({
      now: now.toISOString(),
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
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
      understanding = await options.adapter.interpret(options.text, context, options.signal);
      adapter = options.adapter.id;
    } catch (error) {
      if (understanding.kind === "unknown") throw error;
      adapter = "deterministic fallback";
    }
  }
  return resolveCoordinatorUnderstanding(understanding, options.text, options.snapshot, options.preferences, now, adapter);
}
