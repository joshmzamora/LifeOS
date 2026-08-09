import type { AIProposal } from "@/worker/ai/contracts";

export type AssistantCapabilityId =
  | "explain_day"
  | "help_prioritize"
  | "break_down_task"
  | "plan_goal_project"
  | "review_week"
  | "resolve_overloaded_day";

export type AssistantGeneration =
  | { requestId: string; kind: "answer"; content: string }
  | { requestId: string; kind: "proposal"; proposal: AIProposal }
  | { requestId: string; kind: "refusal"; message: string };

export interface ProposalTransitionResult {
  proposal: AIProposal;
  idempotent: boolean;
  replanEnqueued?: boolean;
}

export class AssistantApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "AssistantApiError";
  }
}

async function parseResponse<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    throw new AssistantApiError(
      typeof body.error === "string" ? body.error : "LifeOS AI request failed.",
      typeof body.code === "string" ? body.code : "ai_request_failed",
      response.status,
    );
  }
  return body as T;
}

export async function generateAssistant(
  capabilityId: AssistantCapabilityId,
  message: string,
  fetchImpl: typeof fetch = fetch,
): Promise<AssistantGeneration> {
  const response = await fetchImpl("/api/ai/generate", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ capabilityId, message }),
  });
  const body = await parseResponse<Record<string, unknown>>(response);
  if (body.kind === "answer" && typeof body.requestId === "string" && typeof body.content === "string") {
    return { requestId: body.requestId, kind: "answer", content: body.content };
  }
  if (body.kind === "proposal" && typeof body.requestId === "string" && body.proposal && typeof body.proposal === "object") {
    return { requestId: body.requestId, kind: "proposal", proposal: body.proposal as AIProposal };
  }
  if (body.kind === "refusal" && typeof body.requestId === "string") {
    return {
      requestId: body.requestId,
      kind: "refusal",
      message: typeof body.message === "string" ? body.message : "LifeOS AI declined this request.",
    };
  }
  throw new AssistantApiError("LifeOS AI returned an invalid response.", "provider_malformed_response", 502);
}

async function transitionProposal(
  proposalId: string,
  action: "approve" | "reject" | "apply",
  fetchImpl: typeof fetch,
): Promise<ProposalTransitionResult> {
  const response = await fetchImpl("/api/ai/proposals", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ proposalId, action }),
  });
  return parseResponse<ProposalTransitionResult>(response);
}

export async function approveAndApplyProposal(
  proposalId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ProposalTransitionResult> {
  await transitionProposal(proposalId, "approve", fetchImpl);
  return transitionProposal(proposalId, "apply", fetchImpl);
}

export function rejectProposal(
  proposalId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ProposalTransitionResult> {
  return transitionProposal(proposalId, "reject", fetchImpl);
}
