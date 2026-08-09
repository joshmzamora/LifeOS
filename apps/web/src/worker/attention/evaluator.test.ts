import type {
  EntityRelationship,
  Event,
  ExecutionRecord,
  Plan,
  PlannedBlock,
  Project,
  Task,
} from "@lifeos/core";
import { describe, expect, it } from "vitest";
import type { PlanningControlState } from "../automatic-replanning";
import type { PersistedPlan } from "../plan-orchestration";
import { evaluateAttentionCandidates, type AttentionEvaluationInput } from "./evaluator";

const NOW = "2026-08-09T12:00:00.000Z";

function task(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    estimatedMinutes: 30,
    priority: "normal",
    schedulingType: "flexible",
    completed: false,
    createdAt: "2026-08-01T12:00:00.000Z",
    updatedAt: "2026-08-01T12:00:00.000Z",
    ...overrides,
  };
}

function event(id: string, start: string, end: string): Event {
  return {
    id,
    title: id,
    start,
    end,
    category: "personal",
    schedulingType: "fixed",
    createdAt: "2026-08-01T12:00:00.000Z",
    updatedAt: "2026-08-01T12:00:00.000Z",
  };
}

function project(id: string, overrides: Partial<Project> = {}): Project {
  return {
    id,
    title: id,
    status: "active",
    priority: "normal",
    createdAt: "2026-08-01T12:00:00.000Z",
    updatedAt: "2026-08-01T12:00:00.000Z",
    ...overrides,
  };
}

function basePlanningControl(): Pick<PlanningControlState, "publishedRevision" | "lastChange" | "lastPublishedUnscheduled"> {
  return {
    publishedRevision: 2,
    lastPublishedUnscheduled: [],
  };
}

function input(overrides: Partial<AttentionEvaluationInput> = {}): AttentionEvaluationInput {
  return {
    now: NOW,
    timezone: "UTC",
    tasks: [],
    events: [],
    projects: [],
    relationships: [],
    activePlan: null,
    executionRecords: [],
    planningControl: basePlanningControl(),
    lastSeenPublishedRevision: 2,
    ...overrides,
  };
}

function activePlan(block: PlannedBlock): PersistedPlan {
  const plan: Plan = {
    id: "plan-2",
    windowStart: "2026-08-09T00:00:00.000Z",
    windowEnd: "2026-08-16T00:00:00.000Z",
    generatedAt: "2026-08-09T11:00:00.000Z",
    schedulerVersion: "deterministic-v3",
    inputFingerprint: "fingerprint",
    status: "active",
  };
  return { plan, blocks: [block] };
}

describe("deterministic attention evaluator", () => {
  it("can surface all eight deterministic attention kinds", () => {
    const overdue = task("overdue", { due: "2026-08-09T11:00:00.000Z", priority: "high" });
    const upcoming = task("upcoming", { due: "2026-08-09T18:00:00.000Z" });
    const unscheduled = task("unscheduled", { priority: "high", due: "2026-08-11T12:00:00.000Z" });
    const prep = task("prep");
    const prepEvent = event("exam", "2026-08-09T17:00:00.000Z", "2026-08-09T18:00:00.000Z");
    const conflictA = event("conflict-a", "2026-08-09T14:00:00.000Z", "2026-08-09T16:00:00.000Z");
    const conflictB = event("conflict-b", "2026-08-09T15:00:00.000Z", "2026-08-09T17:00:00.000Z");
    const relationship: EntityRelationship = {
      id: "rel-prep",
      type: "supports",
      from: { entityType: "task", entityId: prep.id },
      to: { entityType: "event", entityId: prepEvent.id },
      createdAt: "2026-08-01T12:00:00.000Z",
    };
    const block: PlannedBlock = {
      id: "block-risk",
      planId: "plan-2",
      entityType: "task",
      entityId: "block-task",
      start: "2026-08-09T12:10:00.000Z",
      end: "2026-08-09T12:40:00.000Z",
      state: "planned",
    };

    const planningControl: Pick<PlanningControlState, "publishedRevision" | "lastChange" | "lastPublishedUnscheduled"> = {
      publishedRevision: 2,
      lastPublishedUnscheduled: [{
        entityType: "task",
        entityId: unscheduled.id,
        code: "no_available_capacity",
        message: "No available capacity remains in the planning window.",
      }],
      lastChange: {
        previousPlanId: "plan-1",
        planId: "plan-2",
        planningStateVersion: 4,
        publishedRevision: 2,
        evaluatedAt: "2026-08-09T11:00:00.000Z",
        triggerCodes: ["task_changed"],
        affectedEntities: [{ entityType: "task", entityId: unscheduled.id }],
        changes: [{
          identity: "task:unscheduled",
          kind: "became_unscheduled",
          entityType: "task",
          entityId: unscheduled.id,
          reasonCodes: ["task_changed"],
        }],
        unscheduled: [],
      },
    };

    const result = evaluateAttentionCandidates(input({
      tasks: [overdue, upcoming, unscheduled, prep, task("block-task")],
      events: [prepEvent, conflictA, conflictB],
      projects: [project("blocked-project", { status: "blocked", priority: "critical" })],
      relationships: [relationship],
      activePlan: activePlan(block),
      planningControl,
      lastSeenPublishedRevision: 1,
    }));

    expect(new Set(result.candidates.map((candidate) => candidate.kind))).toEqual(new Set([
      "upcoming_deadline",
      "overdue_work",
      "preparation_need",
      "schedule_conflict",
      "unscheduled_high_priority",
      "plan_changed",
      "missed_at_risk_block",
      "important_follow_up",
    ]));
    expect(result.nextEvaluationAt).toBeDefined();
  });

  it("applies task dominance so overdue work suppresses a lower-ranked unscheduled alert", () => {
    const high = task("high", { priority: "high", due: "2026-08-09T11:00:00.000Z" });
    const result = evaluateAttentionCandidates(input({
      tasks: [high],
      planningControl: {
        publishedRevision: 1,
        lastPublishedUnscheduled: [{
          entityType: "task",
          entityId: high.id,
          code: "no_available_capacity",
          message: "No available capacity remains.",
        }],
      },
      lastSeenPublishedRevision: 1,
    }));

    expect(result.candidates.filter((candidate) => candidate.sourceId === high.id).map((candidate) => candidate.kind)).toEqual([
      "overdue_work",
    ]);
  });

  it("does not treat started or terminal planned blocks as missed or at risk", () => {
    const block: PlannedBlock = {
      id: "block-1",
      planId: "plan-2",
      entityType: "task",
      entityId: "task-1",
      start: "2026-08-09T11:50:00.000Z",
      end: "2026-08-09T12:30:00.000Z",
      state: "planned",
    };
    const started: ExecutionRecord = {
      id: "exec-start",
      entityType: "task",
      entityId: "task-1",
      plannedBlockId: block.id,
      occurrenceKey: "task:task-1",
      startedAt: "2026-08-09T11:51:00.000Z",
      status: "started",
      recordedAt: "2026-08-09T11:51:00.000Z",
      source: "user",
    };
    expect(evaluateAttentionCandidates(input({ activePlan: activePlan(block), executionRecords: [started] })).candidates).toEqual([]);
  });
});
