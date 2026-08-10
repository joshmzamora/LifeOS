import type { ApplyLifeChangeProposalResponse, LifeChangeProposal, LifeOSCommand } from "@lifeos/commands";
import type { LifeOSSnapshot, Task, WorkSession } from "@lifeos/core";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_PREFERENCES } from "@/lib/preferences/preferences";
import { handleNotificationAction } from "./notification-action-handler";
import type { NotificationAction, NotificationActionHandoff } from "./notification-actions";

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

function handoff(action: NotificationAction): NotificationActionHandoff {
  return { schemaVersion: 1, action, workSessionId: "session-1", deliveryId: `delivery:${action}` };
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
      snapshot: snapshot(), preferences: DEFAULT_PREFERENCES, propose, apply: vi.fn(),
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

  it("does not force stale or invalid state through the proposal pipeline", async () => {
    const propose = vi.fn();
    const result = await handleNotificationAction(handoff("start"), {
      snapshot: snapshot("completed"), preferences: DEFAULT_PREFERENCES, propose, apply: vi.fn(),
    });
    expect(result).toMatchObject({ kind: "stale", message: "Physics is already complete." });
    expect(propose).not.toHaveBeenCalled();
  });
});
