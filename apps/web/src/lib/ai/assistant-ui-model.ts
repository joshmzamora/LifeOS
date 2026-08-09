import type { AIProposal, ProposedMutation } from "@/worker/ai/contracts";
import { AssistantApiError, type AssistantCapabilityId } from "./assistant-client";

export const ASSISTANT_CAPABILITIES: Array<{
  id: AssistantCapabilityId;
  label: string;
  description: string;
}> = [
  { id: "explain_day", label: "Explain my day", description: "Understand today's plan and what matters now." },
  { id: "help_prioritize", label: "Help me prioritize", description: "Review priorities and propose explicit changes." },
  { id: "break_down_task", label: "Break down a task", description: "Turn a large task into reviewed, actionable steps." },
  { id: "plan_goal_project", label: "Plan a goal or project", description: "Propose tasks, routines, and relationships." },
  { id: "review_week", label: "Review my week", description: "Summarize execution and suggest reviewed improvements." },
  { id: "resolve_overloaded_day", label: "Fix an overloaded day", description: "Preview deterministic schedule impact before changes." },
];

export interface ProposalMutationRow {
  index: number;
  label: string;
  detail: string;
}

export interface ProposalReviewModel {
  title: string;
  rationale: string;
  assumptions: string[];
  mutations: ProposalMutationRow[];
  scheduledCount: number;
  unscheduledCount: number;
  diagnosticsCount: number;
}

function entityLabel(entityType: string): string {
  return entityType.replace(/_/g, " ");
}

export function mutationLabel(mutation: ProposedMutation): string {
  if (mutation.type === "create_entity") return `Create ${entityLabel(mutation.entityType)}: ${"title" in mutation.entity ? String(mutation.entity.title) : mutation.entity.id}`;
  if (mutation.type === "update_entity") return `Update ${entityLabel(mutation.entityType)} ${mutation.entityId}`;
  if (mutation.type === "delete_entity") return `Delete ${entityLabel(mutation.entityType)} ${mutation.entityId}`;
  if (mutation.type === "create_relationship") return `Create relationship ${mutation.relationship.type}`;
  if (mutation.type === "delete_relationship") return `Delete relationship ${mutation.relationshipId}`;
  return "Update planning preferences";
}

export function buildProposalReviewModel(proposal: AIProposal): ProposalReviewModel {
  return {
    title: proposal.title,
    rationale: proposal.rationale,
    assumptions: [...proposal.assumptions],
    mutations: proposal.mutations.map((mutation, index) => ({
      index: index + 1,
      label: mutationLabel(mutation),
      detail: JSON.stringify(mutation, null, 2),
    })),
    scheduledCount: proposal.schedulePreview.blocks.length,
    unscheduledCount: proposal.schedulePreview.unscheduled.length,
    diagnosticsCount: proposal.schedulePreview.diagnostics.length,
  };
}

const ERROR_COPY: Record<string, string> = {
  provider_secret_missing: "LifeOS AI is not configured yet.",
  provider_auth: "LifeOS AI provider access is unavailable.",
  provider_unavailable: "LifeOS AI is temporarily unavailable.",
  provider_timeout: "LifeOS AI took too long to respond. Try again.",
  provider_overloaded: "LifeOS AI is busy right now. Try again shortly.",
  provider_server_error: "LifeOS AI is temporarily unavailable.",
  provider_rate_limited: "The AI provider is rate-limited right now. Try again shortly.",
  ai_rate_limited: "You've reached the short-term LifeOS AI request limit. Try again shortly.",
  ai_concurrency_limited: "Another LifeOS AI request is already running.",
  ai_budget_exceeded: "The LifeOS AI budget limit has been reached for now.",
  ai_tool_limit_exceeded: "LifeOS AI could not finish within its safe tool limit.",
  ai_malformed_structured_output: "LifeOS AI returned a proposal that could not be safely reviewed.",
  proposal_stale: "This proposal is stale because your LifeOS data changed. Generate a fresh recommendation before approving it.",
  proposal_not_approved: "This proposal has not been approved yet.",
  invalid_proposal_transition: "This proposal can no longer be changed from its current state.",
  proposal_not_found: "This proposal is no longer available.",
  invalid_schema: "LifeOS could not validate this AI request safely.",
};

export function assistantErrorMessage(error: unknown): string {
  if (error instanceof AssistantApiError) return ERROR_COPY[error.code] ?? error.message;
  return error instanceof Error ? error.message : "LifeOS AI could not complete the request.";
}

export function applicationStatusMessage(replanEnqueued: boolean | undefined): string {
  return replanEnqueued
    ? "Changes applied. LifeOS is replanning from the approved domain changes."
    : "Changes applied. No schedule replan was required.";
}
