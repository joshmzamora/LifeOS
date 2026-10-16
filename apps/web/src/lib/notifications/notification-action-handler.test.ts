import type { ApplyLifeChangeProposalResponse, LifeChangeProposal, LifeOSCommand } from "@lifeos/commands";
import type { LifeOSSnapshot, Task, WorkSession } from "@lifeos/core";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_PREFERENCES } from "@/lib/preferences/preferences";
import { handleNotificationAction } from "./notification-action-handler";
import { workSessionNotificationVersion, type NotificationAction, type NotificationActionHandoff } from "./notification-actions";
import { planAttentionFingerprint } from "./notification-coordinator";

const NOW = "2026-08-10T14:30:00.000Z";

function task(): Task {
  return { id: "task-1", title: "Physics", estimatedMinutes: 60, priority: "normal", schedulingType: "flexible", completed: false, createdAt: NOW, updatedAt: NOW };
}

function session(status: WorkSession["status"] = "planned"): WorkSession {
  return {
    id: "session-1",
    taskId: "task-1",
    plannedStart: "2026-08-10T14:00:00.000Z",
    plannedEnd: "2026-08-10T15:00:00.000Z",
    status,
    createdAt: NOW,
    updatedAt: NOW,
    planFingerprint: "plan",
    planningWindow: { start: "2026-08-10T12:00:00.000Z", end: "2026-08-10T22:00:00.000Z" },
    chunk: { index: 0, count: 1, plannedMinutes: 60 },
    schedulerReason: "Scheduled.",
    provenance: { kind: "scheduler" },
  };
}

function snapshot(status: WorkSession["status"] = "planned"): LifeOSSnapshot {
  return { schemaVersion: 2, events: [], tasks: [task()], routines: [], workSessions: [session(status)] };
}

function handoff(
  action: NotificationAction,
  currentSession = session(action === "complete" ? "in_progress" : "planned"),
): NotificationActionHandoff {
  return {
    schemaVersion: 1,
    action,
    workSessionId: "session-1",
    deliveryId: `delivery:${action}`,
    workSessionVersion: workSessionNotificationVersion(currentSession),
    notificationKind: action === "complete"
      ? "session_running_late"
      : action === "replan"
        ? "session_missed"
        : "session_upcoming",
    notificationIssuedAt: NOW,
    validUntil: "2026-08-10T22:00:00.000Z",
  };
}

function proposal(command: LifeOSCommand, confirmation: "required" | "not_required"): LifeChangeProposal {
  return {
    schemaVersion: 1,
    id: `proposal:${command.id}`,
    commandId: command.id,
    createdAt: command.receivedAt,
    status: "ready_for_review",
    understoodIntent: { kind: command.intent.kind, summary: command.interpretation.summary },
    baseline: { workspaceRevision: 0, stateFingerprint: "state" },
    missing: [],
    clarifications: [],
    mutations: [],
    schedulerActions: [],
    risk: { level: confirmation === "required" ? "schedule_impacting" : "routine_reversible", confirmation, reasons: [], reversible: true },
    provenance: { commandSource: command.source, defaultedFields: [] },
    audit: { correlationId: "correlation" },
    undo: { strategy: "exact_inverse_change_set", supported: true },
  };
}

function applied(): ApplyLifeChangeProposalResponse {
  return { status: "applied", proposalId: "proposal", changeSetId: "change", appliedAt: NOW, revision: 1, entityIds: ["session-1"], summary: "Applied 1 LifeOS change." };
}

describe("notification action handling", () => {
  it.each([
    ["start", "planned", "start_work_session"],
    ["complete", "in_progress", "complete_work_session"],
    ["skip", "planned", "skip_work_session"],
  ] as const)("routes %s through proposal and immediate application", async (action, status, intentKind) => {
    const apply = vi.fn(async () => applied());
    const propose = vi.fn(async (command: LifeOSCommand) => proposal(command, "not_required"));
    const result = await handleNotificationAction(handoff(action), {
      snapshot: snapshot(status),
      preferences: DEFAULT_PREFERENCES,
      now: () => new Date(NOW),
      propose,
      apply,
    });
    expect(result.kind).toBe("applied");
    expect(propose.mock.calls[0][0].intent.kind).toBe(intentKind);
    expect(apply).toHaveBeenCalledOnce();
  });

  it("opens the existing defer flow without choosing a hidden time", async () => {
    const propose = vi.fn();
    const result = await handleNotificationAction(handoff("move_later"), {
      snapshot: snapshot(),
      preferences: DEFAULT_PREFERENCES,
      now: () => new Date(NOW),
      propose,
      apply: vi.fn(),
    });
    expect(result).toMatchObject({ kind: "defer", session: { id: "session-1" } });
    expect(propose).not.toHaveBeenCalled();
  });

  it("requests bounded deterministic replanning and returns review", async () => {
    const propose = vi.fn(async (command: LifeOSCommand) => proposal(command, "required"));
    const result = await handleNotificationAction(handoff("replan"), {
      snapshot: snapshot(),
      preferences: DEFAULT_PREFERENCES,
      now: () => new Date(NOW),
      propose,
      apply: vi.fn(),
    });
    expect(result.kind).toBe("review");
    expect(propose.mock.calls[0][0].intent).toMatchObject({
      kind: "replan_schedule",
      window: { start: NOW },
    });
  });

  it("anchors a future plan-attention replan to the affected session's day", async () => {
    const future = session();
    future.plannedStart = "2026-08-12T14:00:00.000Z";
    future.plannedEnd = "2026-08-12T15:00:00.000Z";
    const futureSnapshot = snapshot();
    futureSnapshot.workSessions = [future];
    const propose = vi.fn(async (command: LifeOSCommand) => proposal(command, "required"));

    await handleNotificationAction(handoff("replan", future), {
      snapshot: futureSnapshot,
      preferences: DEFAULT_PREFERENCES,
      now: () => new Date(NOW),
      propose,
      apply: vi.fn(),
    });

    const intent = propose.mock.calls[0][0].intent;
    expect(intent.kind).toBe("replan_schedule");
    if (intent.kind !== "replan_schedule") throw new Error("Expected a replan command.");
    expect(Date.parse(future.plannedStart)).toBeGreaterThanOrEqual(Date.parse(intent.window.start));
    expect(Date.parse(future.plannedStart)).toBeLessThan(Date.parse(intent.window.end));
    expect(intent.window.start).not.toBe(NOW);
  });

  it("replans the current day rather than a missed session's past day", async () => {
    const past = session();
    past.plannedStart = "2026-08-09T14:00:00.000Z";
    past.plannedEnd = "2026-08-09T15:00:00.000Z";
    const current = snapshot();
    current.workSessions = [past];
    const propose = vi.fn(async (command: LifeOSCommand) => proposal(command, "required"));

    await handleNotificationAction(handoff("replan", past), {
      snapshot: current,
      preferences: DEFAULT_PREFERENCES,
      now: () => new Date(NOW),
      propose,
      apply: vi.fn(),
    });

    expect(propose.mock.calls[0][0].intent).toMatchObject({
      kind: "replan_schedule",
      window: { start: NOW },
    });
  });

  it("does not force stale or invalid state through the proposal pipeline", async () => {
    const propose = vi.fn();
    const result = await handleNotificationAction(handoff("start"), {
      snapshot: snapshot("completed"), preferences: DEFAULT_PREFERENCES, propose, apply: vi.fn(),
    });
    expect(result).toMatchObject({ kind: "stale", message: "Physics is already complete." });
    expect(propose).not.toHaveBeenCalled();
  });

  it("rejects an old notification after a still-planned session moves", async () => {
    const moved = session();
    moved.plannedStart = "2026-08-10T18:00:00.000Z";
    moved.plannedEnd = "2026-08-10T19:00:00.000Z";
    moved.updatedAt = "2026-08-10T15:00:00.000Z";
    const current = snapshot();
    current.workSessions = [moved];
    const propose = vi.fn();

    const result = await handleNotificationAction(handoff("start"), {
      snapshot: current,
      preferences: DEFAULT_PREFERENCES,
      propose,
      apply: vi.fn(),
    });

    expect(result).toMatchObject({ kind: "stale", session: { id: "session-1" } });
    expect(propose).not.toHaveBeenCalled();
  });

  it("rejects an already-displayed notification after its action window expires", async () => {
    const propose = vi.fn();
    const result = await handleNotificationAction({ ...handoff("start"), validUntil: NOW }, {
      snapshot: snapshot(),
      preferences: DEFAULT_PREFERENCES,
      now: () => new Date(NOW),
      propose,
      apply: vi.fn(),
    });

    expect(result.kind).toBe("stale");
    expect(propose).not.toHaveBeenCalled();
  });

  it("rejects an old plan-attention action after its conflict is resolved", async () => {
    const first = session();
    const second = session();
    second.id = "session-2";
    second.taskId = "task-2";
    second.plannedStart = "2026-08-10T14:30:00.000Z";
    second.plannedEnd = "2026-08-10T15:30:00.000Z";
    const conflicted = snapshot();
    conflicted.tasks = [task(), { ...task(), id: "task-2", title: "Chemistry" }];
    conflicted.workSessions = [first, second];
    const old = {
      ...handoff("replan", first),
      notificationKind: "plan_attention" as const,
      contextVersion: planAttentionFingerprint(conflicted),
    };
    const propose = vi.fn();

    const result = await handleNotificationAction(old, {
      snapshot: snapshot(),
      preferences: DEFAULT_PREFERENCES,
      propose,
      apply: vi.fn(),
    });

    expect(result.kind).toBe("stale");
    expect(propose).not.toHaveBeenCalled();
  });
});
