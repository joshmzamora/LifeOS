import type { LifeOSSnapshot, Task, WorkSession } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import { DEFAULT_PREFERENCES } from "@/lib/preferences/preferences";
import {
  deterministicUnderstanding,
  interpretCoordinatorInput,
  resolveCoordinatorUnderstanding,
} from "./browser-command-interpreter";

const NOW = new Date("2026-08-10T14:00:00.000Z");

function task(): Task {
  return { id: "task-1", title: "Physics homework", due: "2026-08-13T23:59:59.999Z", estimatedMinutes: 180, priority: "normal", schedulingType: "flexible", completed: false, createdAt: NOW.toISOString(), updatedAt: NOW.toISOString() };
}

function session(): WorkSession {
  return {
    id: "session-1", taskId: "task-1", plannedStart: "2026-08-10T16:00:00.000Z", plannedEnd: "2026-08-10T17:00:00.000Z", status: "planned",
    createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(), planFingerprint: "plan",
    planningWindow: { start: "2026-08-10T12:00:00.000Z", end: "2026-08-10T22:00:00.000Z" },
    chunk: { index: 0, count: 1, plannedMinutes: 60 }, schedulerReason: "Scheduled.", provenance: { kind: "scheduler" },
  };
}

const snapshot: LifeOSSnapshot = { schemaVersion: 2, events: [], tasks: [task()], routines: [], workSessions: [session()] };

describe("browser coordinator interpreter", () => {
  it("extracts a scheduled task without a provider", async () => {
    const result = await interpretCoordinatorInput({
      text: "I need to finish the safety report before Friday. It’ll take two hours.",
      snapshot,
      preferences: DEFAULT_PREFERENCES,
      now: NOW,
    });
    expect(result.kind).toBe("command");
    if (result.kind !== "command") return;
    expect(result.intent).toMatchObject({
      kind: "create_task",
      task: { title: "the safety report", estimatedMinutes: 120 },
    });
    if (result.intent.kind === "create_task") expect(result.intent.schedule?.window.start).toBe(NOW.toISOString());
    expect(result.command.input).toEqual({ modality: "text" });
    expect(result.command.source.clientKind).toBe("local_interpreter");
  });

  it("maps running behind to a bounded afternoon replan", async () => {
    const result = await interpretCoordinatorInput({ text: "I’m running behind. Replan my afternoon.", snapshot, preferences: DEFAULT_PREFERENCES, now: NOW });
    expect(result.kind).toBe("command");
    if (result.kind !== "command" || result.intent.kind !== "replan_schedule") return;
    expect(Date.parse(result.intent.window.start)).toBeGreaterThanOrEqual(NOW.getTime());
    expect(new Date(result.intent.window.end).getDate()).toBe(NOW.getDate());
  });

  it("understands a natural effort-first task statement", async () => {
    const result = await interpretCoordinatorInput({
      text: "I have three hours of physics due Thursday",
      snapshot,
      preferences: DEFAULT_PREFERENCES,
      now: NOW,
    });
    expect(result.kind).toBe("command");
    if (result.kind !== "command") return;
    expect(result.intent).toMatchObject({
      kind: "create_task",
      task: { title: "physics", estimatedMinutes: 180 },
    });
    if (result.intent.kind !== "create_task") return;
    expect(new Date(result.intent.task.due!).getDay()).toBe(4);
  });

  it("resolves a fuzzy task title to the exact planned WorkSession", async () => {
    const result = await interpretCoordinatorInput({ text: "Move physcs to tomorrow.", snapshot, preferences: DEFAULT_PREFERENCES, now: NOW });
    expect(result.kind).toBe("command");
    if (result.kind !== "command") return;
    expect(result.intent).toMatchObject({ kind: "defer_work_session", workSessionId: "session-1" });
  });

  it("answers What Now locally instead of creating a mutation", async () => {
    const result = await interpretCoordinatorInput({ text: "What should I do now?", snapshot, preferences: DEFAULT_PREFERENCES, now: NOW });
    expect(result.kind).toBe("answer");
  });

  it("asks only for essential missing task information", () => {
    const understanding = deterministicUnderstanding("I need to finish the report", NOW);
    const result = resolveCoordinatorUnderstanding(understanding, "I need to finish the report", snapshot, DEFAULT_PREFERENCES, NOW, "deterministic");
    expect(result.kind).toBe("clarification");
    if (result.kind !== "clarification") return;
    expect(result.questions.map((item) => item.answersPath)).toEqual(["task.estimatedMinutes"]);
    expect(result.pending.understanding).toMatchObject({ kind: "create_task", title: "the report" });
  });

  it("continues clarifications without making the user repeat the request", async () => {
    const first = await interpretCoordinatorInput({
      text: "I need to finish the report",
      snapshot,
      preferences: DEFAULT_PREFERENCES,
      now: NOW,
      conversationId: "conversation-1",
    });
    expect(first.kind).toBe("clarification");
    if (first.kind !== "clarification") return;

    const second = await interpretCoordinatorInput({
      text: "About two hours",
      snapshot,
      preferences: DEFAULT_PREFERENCES,
      now: NOW,
      pending: first.pending,
    });
    expect(second.kind).toBe("clarification");
    if (second.kind !== "clarification") return;
    expect(second.questions.map((item) => item.answersPath)).toEqual(["task.due"]);
    expect(second.pending.understanding).toMatchObject({ title: "the report", estimatedMinutes: 120 });

    const third = await interpretCoordinatorInput({
      text: "Friday",
      snapshot,
      preferences: DEFAULT_PREFERENCES,
      now: NOW,
      pending: second.pending,
    });
    expect(third.kind).toBe("command");
    if (third.kind !== "command") return;
    expect(third.intent).toMatchObject({
      kind: "create_task",
      task: { title: "the report", estimatedMinutes: 120 },
    });
    expect(third.command.conversationId).toBe("conversation-1");
    expect(third.command.input).toEqual({ modality: "text" });
  });

  it("can act on the WorkSession referenced by a previous What Now answer", async () => {
    const whatNow = await interpretCoordinatorInput({ text: "What should I do now?", snapshot, preferences: DEFAULT_PREFERENCES, now: NOW });
    expect(whatNow.kind).toBe("answer");
    if (whatNow.kind !== "answer") return;
    expect(whatNow.referencedWorkSessionId).toBe("session-1");

    const moveIt = await interpretCoordinatorInput({
      text: "Move it to tomorrow",
      snapshot,
      preferences: DEFAULT_PREFERENCES,
      now: NOW,
      referencedWorkSessionId: whatNow.referencedWorkSessionId,
    });
    expect(moveIt.kind).toBe("command");
    if (moveIt.kind !== "command") return;
    expect(moveIt.intent).toMatchObject({ kind: "defer_work_session", workSessionId: "session-1" });
  });

  it("uses conversational pronouns for Skip and completion", async () => {
    const skipped = await interpretCoordinatorInput({
      text: "skip it",
      snapshot,
      preferences: DEFAULT_PREFERENCES,
      now: NOW,
      referencedWorkSessionId: "session-1",
    });
    expect(skipped.kind).toBe("command");
    if (skipped.kind !== "command") return;
    expect(skipped.intent).toMatchObject({ kind: "skip_work_session", workSessionId: "session-1" });

    const activeSnapshot: LifeOSSnapshot = {
      ...snapshot,
      workSessions: [{ ...session(), status: "in_progress", actual: { startedAt: NOW.toISOString() } }],
    };
    const completed = await interpretCoordinatorInput({
      text: "I finished that early",
      snapshot: activeSnapshot,
      preferences: DEFAULT_PREFERENCES,
      now: new Date(NOW.getTime() + 20 * 60_000),
      referencedWorkSessionId: "session-1",
    });
    expect(completed.kind).toBe("command");
    if (completed.kind !== "command") return;
    expect(completed.intent).toMatchObject({ kind: "complete_work_session", workSessionId: "session-1" });
  });

  it("asks one focused question when fuzzy entity resolution is ambiguous", async () => {
    const otherTask = { ...task(), id: "task-2", title: "Physics lab" };
    const otherSession = { ...session(), id: "session-2", taskId: otherTask.id, plannedStart: "2026-08-10T18:00:00.000Z", plannedEnd: "2026-08-10T19:00:00.000Z" };
    const result = await interpretCoordinatorInput({
      text: "skip physics",
      snapshot: { ...snapshot, tasks: [...snapshot.tasks, otherTask], workSessions: [...snapshot.workSessions, otherSession] },
      preferences: DEFAULT_PREFERENCES,
      now: NOW,
    });
    expect(result.kind).toBe("clarification");
    if (result.kind !== "clarification") return;
    expect(result.questions).toHaveLength(1);
    expect(result.questions[0].question).toContain("Physics homework");
    expect(result.questions[0].question).toContain("Physics lab");

    const resolved = await interpretCoordinatorInput({
      text: "Physics lab",
      snapshot: { ...snapshot, tasks: [...snapshot.tasks, otherTask], workSessions: [...snapshot.workSessions, otherSession] },
      preferences: DEFAULT_PREFERENCES,
      now: NOW,
      pending: result.pending,
    });
    expect(resolved.kind).toBe("command");
    if (resolved.kind !== "command") return;
    expect(resolved.intent).toMatchObject({ kind: "skip_work_session", workSessionId: "session-2" });
  });

  it("moves flexible work out of a requested free period", async () => {
    const friday = new Date(NOW);
    friday.setDate(friday.getDate() + ((5 - friday.getDay() + 7) % 7));
    friday.setHours(19, 0, 0, 0);
    const fridaySession = {
      ...session(),
      plannedStart: friday.toISOString(),
      plannedEnd: new Date(friday.getTime() + 60 * 60_000).toISOString(),
    };
    const result = await interpretCoordinatorInput({
      text: "make Friday night free",
      snapshot: { ...snapshot, workSessions: [fridaySession] },
      preferences: DEFAULT_PREFERENCES,
      now: NOW,
    });
    expect(result.kind).toBe("command");
    if (result.kind !== "command" || result.intent.kind !== "clear_schedule_window") return;
    expect(Date.parse(result.intent.protectedWindow.start)).toBeLessThan(Date.parse(fridaySession.plannedStart));
    expect(Date.parse(result.intent.protectedWindow.end)).toBeGreaterThanOrEqual(Date.parse(fridaySession.plannedEnd));
  });

  it("clearly reports when a requested period is already free", async () => {
    const result = await interpretCoordinatorInput({
      text: "make Friday night free",
      snapshot: { ...snapshot, workSessions: [] },
      preferences: DEFAULT_PREFERENCES,
      now: NOW,
    });
    expect(result).toMatchObject({ kind: "answer", title: "No change needed" });
  });

  it("treats a bare current weekday as today rather than next week", () => {
    const understanding = deterministicUnderstanding("I have two hours of physics due Monday", NOW);
    expect(understanding.kind).toBe("create_task");
    expect(new Date(understanding.due!).toDateString()).toBe(NOW.toDateString());
  });

  it("resolves conversational relative deadlines deterministically", () => {
    const inTwoDays = deterministicUnderstanding("I have one hour of writing due in two days", NOW);
    const dayAfterTomorrow = deterministicUnderstanding("I have one hour of reading due the day after tomorrow", NOW);
    expect(inTwoDays.kind).toBe("create_task");
    expect(dayAfterTomorrow.kind).toBe("create_task");
    expect(new Date(inTwoDays.due!).getDate()).toBe(new Date(dayAfterTomorrow.due!).getDate());
    expect(new Date(inTwoDays.due!).getTime()).toBeGreaterThan(NOW.getTime());
  });

  it("lets a user change topics during a clarification", async () => {
    const first = await interpretCoordinatorInput({ text: "I need to finish the report", snapshot, preferences: DEFAULT_PREFERENCES, now: NOW });
    expect(first.kind).toBe("clarification");
    if (first.kind !== "clarification") return;
    const changedTopic = await interpretCoordinatorInput({
      text: "What should I do now?",
      snapshot,
      preferences: DEFAULT_PREFERENCES,
      now: NOW,
      pending: first.pending,
    });
    expect(changedTopic.kind).toBe("answer");
  });

  it("can use a replaceable browser adapter while preserving typed command validation", async () => {
    const result = await interpretCoordinatorInput({
      text: "push it",
      snapshot,
      preferences: DEFAULT_PREFERENCES,
      now: NOW,
      adapter: {
        id: "browser:test-provider",
        async interpret() {
          return { kind: "skip_work_session", summary: "Skip Physics.", target: "Physics", confidence: 0.99 };
        },
      },
    });
    expect(result.kind).toBe("command");
    if (result.kind !== "command") return;
    expect(result.command.source).toMatchObject({ clientKind: "remote_interpreter", implementation: "browser-command-adapter" });
    expect(result.intent).toEqual({ kind: "skip_work_session", workSessionId: "session-1", reason: "Skipped from the LifeOS coordinator." });
  });

  it("falls back to deterministic interpretation when an optional model is unavailable", async () => {
    const result = await interpretCoordinatorInput({
      text: "What should I do now?",
      snapshot,
      preferences: DEFAULT_PREFERENCES,
      now: NOW,
      adapter: { id: "browser:offline", async interpret() { throw new Error("offline"); } },
    });
    expect(result).toMatchObject({ kind: "answer", adapter: "deterministic fallback" });
  });
});
