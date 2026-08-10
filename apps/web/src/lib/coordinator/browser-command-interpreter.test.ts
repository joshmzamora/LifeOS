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

  it("resolves a fuzzy task title to the exact planned WorkSession", async () => {
    const result = await interpretCoordinatorInput({ text: "Move physics to tomorrow.", snapshot, preferences: DEFAULT_PREFERENCES, now: NOW });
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
    expect(result.questions.map((item) => item.answersPath)).toEqual(["task.estimatedMinutes", "task.due"]);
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
    expect(result.intent).toEqual({ kind: "skip_work_session", workSessionId: "session-1", reason: "push it" });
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
