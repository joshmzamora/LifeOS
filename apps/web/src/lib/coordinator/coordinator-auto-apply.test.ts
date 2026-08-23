import type { AtomicLifeOSIntent, LifeChangeProposal } from "@lifeos/commands";
import { describe, expect, it } from "vitest";
import { coordinatorAppliedSummary, shouldAutoApplyCoordinatorProposal } from "./coordinator-auto-apply";

const eventIntent: AtomicLifeOSIntent = {
  kind: "create_event",
  event: {
    title: "Sirius Hall Meeting",
    start: "2026-08-23T16:30:00-05:00",
    end: "2026-08-23T17:30:00-05:00",
    category: "Personal",
    schedulingType: "fixed",
  },
};

function proposal(overrides: Partial<LifeChangeProposal> = {}): LifeChangeProposal {
  return {
    schemaVersion: 1,
    id: "proposal-1",
    commandId: "command-1",
    createdAt: "2026-08-18T20:44:00.000Z",
    status: "ready_for_review",
    understoodIntent: { kind: "create_event", summary: "Add Sirius Hall Meeting." },
    baseline: { workspaceRevision: 1, stateFingerprint: "state" },
    missing: [],
    clarifications: [],
    mutations: [{
      kind: "entity_change",
      entityType: "event",
      entityId: "event-1",
      before: null,
      after: {
        id: "event-1",
        title: "Sirius Hall Meeting",
        start: "2026-08-23T16:30:00.000Z",
        end: "2026-08-23T17:30:00.000Z",
        category: "Personal",
        schedulingType: "fixed",
        createdAt: "2026-08-18T20:44:00.000Z",
        updatedAt: "2026-08-18T20:44:00.000Z",
      },
      reason: "Create the requested event.",
    }],
    schedulerActions: [],
    risk: { level: "schedule_impacting", confirmation: "required", reasons: [], reversible: true },
    provenance: { commandSource: { clientId: "test", clientKind: "local_interpreter" }, defaultedFields: [] },
    audit: { correlationId: "correlation" },
    undo: { strategy: "exact_inverse_change_set", supported: true },
    ...overrides,
  };
}

describe("coordinator proposal auto-apply", () => {
  it("auto-applies an isolated reversible event creation", () => {
    expect(shouldAutoApplyCoordinatorProposal(proposal(), eventIntent)).toBe(true);
  });

  it("does not auto-apply event requests with scheduler side effects", () => {
    expect(shouldAutoApplyCoordinatorProposal(proposal({
      schedulerActions: [{
        kind: "replan",
        window: { start: "2026-08-23T08:00:00.000Z", end: "2026-08-23T22:00:00.000Z" },
        bounded: true,
        inputFingerprint: "plan",
        proposedBlockIds: [],
      }],
    }), eventIntent)).toBe(false);
  });

  it("does not auto-apply an event proposal that edits an existing entity", () => {
    const base = proposal();
    expect(shouldAutoApplyCoordinatorProposal({
      ...base,
      mutations: base.mutations.map((change) => ({ ...change, before: change.after })),
    }, eventIntent)).toBe(false);
  });

  it("preserves existing not-required proposal behavior", () => {
    const intent: AtomicLifeOSIntent = { kind: "skip_work_session", workSessionId: "session-1" };
    expect(shouldAutoApplyCoordinatorProposal(proposal({
      risk: { level: "routine_reversible", confirmation: "not_required", reasons: [], reversible: true },
    }), intent)).toBe(true);
  });

  it("uses a concrete event receipt with the actual time range", () => {
    const summary = coordinatorAppliedSummary(eventIntent, "Applied 1 LifeOS change.");
    expect(summary).toContain("Added Sirius Hall Meeting");
    expect(summary).toContain("Aug 23");
    expect(summary).toContain("4:30");
    expect(summary).toContain("5:30");
  });
});
