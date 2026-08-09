import { describe, expect, it } from "vitest";
import type { AIProposal } from "@/worker/ai/contracts";
import { AssistantApiError } from "./assistant-client";
import {
  ASSISTANT_CAPABILITIES,
  applicationStatusMessage,
  assistantErrorMessage,
  buildProposalReviewModel,
} from "./assistant-ui-model";

function proposal(): AIProposal {
  return {
    id: "proposal-1",
    requestId: "request-1",
    capabilityId: "help_prioritize",
    promptVersion: "prompt@1",
    contextVersion: "context@1",
    structuredOutputVersion: "lifeos-ai-proposal-v1",
    createdAt: "2026-08-09T12:00:00.000Z",
    updatedAt: "2026-08-09T12:00:00.000Z",
    status: "pending_review",
    title: "Protect calculus prep",
    rationale: "The exam is tomorrow and the task is still open.",
    assumptions: ["The 90-minute estimate is still accurate."],
    mutations: [
      {
        type: "update_entity",
        entityType: "task",
        entityId: "task-calc",
        expectedUpdatedAt: "2026-08-09T11:00:00.000Z",
        changes: { priority: "high" },
      },
      {
        type: "update_planning_preferences",
        changes: { defaultMinimumBreakMinutes: 15 },
      },
    ],
    sourceState: {
      planningStateVersion: 4,
      publishedRevision: 2,
      relevantResourceVersions: [],
    },
    schedulePreview: {
      inputFingerprint: "fingerprint",
      blocks: [
        {
          entityType: "task",
          entityId: "task-calc",
          start: "2026-08-09T14:00:00.000Z",
          end: "2026-08-09T15:30:00.000Z",
          reason: "Due soon",
        },
      ],
      unscheduled: [
        {
          entityType: "task",
          entityId: "task-low",
          code: "no_available_capacity",
          message: "No valid time remains.",
        },
      ],
      diagnostics: [{ code: "fixed_commitment_conflict", message: "Two fixed events overlap." }],
    },
  };
}

describe("assistant UI model", () => {
  it("exposes all registered end-user capabilities without provider/model choices", () => {
    expect(ASSISTANT_CAPABILITIES.map((item) => item.id)).toEqual([
      "explain_day",
      "help_prioritize",
      "break_down_task",
      "plan_goal_project",
      "review_week",
      "resolve_overloaded_day",
    ]);
    expect(JSON.stringify(ASSISTANT_CAPABILITIES)).not.toMatch(/provider|model/i);
  });

  it("renders rationale, exact mutations, and schedule-impact counts for review", () => {
    const model = buildProposalReviewModel(proposal());
    expect(model.title).toBe("Protect calculus prep");
    expect(model.rationale).toContain("exam is tomorrow");
    expect(model.mutations).toHaveLength(2);
    expect(model.mutations[0]?.detail).toContain('"priority": "high"');
    expect(model.mutations[1]?.detail).toContain('"defaultMinimumBreakMinutes": 15');
    expect(model.scheduledCount).toBe(1);
    expect(model.unscheduledCount).toBe(1);
    expect(model.diagnosticsCount).toBe(1);
  });

  it("surfaces stale, provider, budget, and rate errors with actionable copy", () => {
    expect(assistantErrorMessage(new AssistantApiError("raw", "proposal_stale", 409))).toContain("stale");
    expect(assistantErrorMessage(new AssistantApiError("raw", "provider_unavailable", 503))).toContain("temporarily unavailable");
    expect(assistantErrorMessage(new AssistantApiError("raw", "ai_budget_exceeded", 429))).toContain("budget");
    expect(assistantErrorMessage(new AssistantApiError("raw", "ai_rate_limited", 429))).toContain("request limit");
  });

  it("reports application and automatic-replanning outcomes distinctly", () => {
    expect(applicationStatusMessage(true)).toContain("replanning");
    expect(applicationStatusMessage(false)).toContain("No schedule replan");
  });
});
