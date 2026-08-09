import {
  AI_CAPABILITY_REGISTRY,
  AI_CONTEXT_POLICY_REGISTRY,
  AI_PROMPT_REGISTRY,
  AI_STRUCTURED_OUTPUT_VERSION,
  AIContractError,
  isAICapabilityId,
  validateAIProposalDraft,
  type AICapabilityId,
  type AIProposal,
  type AIProposalDraft,
  type AIProposalStatus,
} from "./contracts";
import {
  applyProposedMutations,
  assertMutationResourceVersionsFresh,
  captureMutationResourceVersions,
  mergePlanningChanges,
} from "./mutations";
import { previewScheduleImpact } from "./tools";
import {
  enqueuePlanningChange,
  planningStatusView,
} from "../automatic-replanning";
import type { SchedulerStorage } from "../plan-orchestration";
import type { SqlExecutorLike } from "../schema";

type SqlScalar = string | number | null | ArrayBuffer | ArrayBufferView;

interface AIProposalRow extends Record<string, SqlScalar> {
  id: string;
  request_id: string;
  capability_id: string;
  prompt_version: string;
  context_version: string;
  structured_output_version: string;
  status: AIProposalStatus;
  source_planning_state_version: number;
  source_published_revision: number;
  payload: string;
  created_at: string;
  updated_at: string;
  approved_at: string | null;
  rejected_at: string | null;
  applied_at: string | null;
}

export interface CreateAIProposalInput {
  capabilityId: AICapabilityId;
  draft: AIProposalDraft | unknown;
}

export interface AIProposalTransitionResult {
  proposal: AIProposal;
  idempotent: boolean;
  replanEnqueued?: boolean;
}

function validIso(at: string): string {
  if (!Number.isFinite(Date.parse(at))) throw new AIContractError("Proposal timestamp is invalid", "invalid_timestamp");
  return new Date(Date.parse(at)).toISOString();
}

function rowToProposal(row: AIProposalRow): AIProposal {
  const proposal = JSON.parse(row.payload) as AIProposal;
  return {
    ...proposal,
    status: row.status,
    updatedAt: row.updated_at,
    approvedAt: row.approved_at ?? undefined,
    rejectedAt: row.rejected_at ?? undefined,
    appliedAt: row.applied_at ?? undefined,
  };
}

export function readAIProposal(sql: SqlExecutorLike, id: string): AIProposal | null {
  const row = sql
    .exec<AIProposalRow>(
      `SELECT id, request_id, capability_id, prompt_version, context_version,
              structured_output_version, status, source_planning_state_version,
              source_published_revision, payload, created_at, updated_at,
              approved_at, rejected_at, applied_at
       FROM ai_proposals WHERE id = ? LIMIT 1`,
      id,
    )
    .toArray()[0];
  return row ? rowToProposal(row) : null;
}

export function listAIProposals(sql: SqlExecutorLike, limit = 25): AIProposal[] {
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new AIContractError("Proposal list limit must be between 1 and 50", "tool_bound_exceeded");
  }
  return sql
    .exec<AIProposalRow>(
      `SELECT id, request_id, capability_id, prompt_version, context_version,
              structured_output_version, status, source_planning_state_version,
              source_published_revision, payload, created_at, updated_at,
              approved_at, rejected_at, applied_at
       FROM ai_proposals
       ORDER BY created_at DESC, id ASC
       LIMIT ?`,
      limit,
    )
    .toArray()
    .map(rowToProposal);
}

function insertAudit(
  sql: SqlExecutorLike,
  at: string,
  actor: "user" | "ai",
  action: string,
  proposal: Pick<AIProposal, "id" | "requestId">,
  payload?: unknown,
): void {
  sql.exec(
    `INSERT INTO audit_history
     (id, occurred_at, actor, action, entity_type, entity_id, payload)
     VALUES (?, ?, ?, ?, 'ai_proposal', ?, ?)`,
    crypto.randomUUID(),
    at,
    actor,
    action,
    proposal.id,
    JSON.stringify({ proposalId: proposal.id, requestId: proposal.requestId, ...(payload ? { payload } : {}) }),
  );
}

function insertProposal(sql: SqlExecutorLike, proposal: AIProposal): void {
  sql.exec(
    `INSERT INTO ai_proposals
     (id, request_id, capability_id, prompt_version, context_version,
      structured_output_version, status, source_planning_state_version,
      source_published_revision, payload, created_at, updated_at,
      approved_at, rejected_at, applied_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL)`,
    proposal.id,
    proposal.requestId,
    proposal.capabilityId,
    proposal.promptVersion,
    proposal.contextVersion,
    proposal.structuredOutputVersion,
    proposal.status,
    proposal.sourceState.planningStateVersion,
    proposal.sourceState.publishedRevision,
    JSON.stringify(proposal),
    proposal.createdAt,
    proposal.updatedAt,
  );
}

function updateProposalStatus(
  sql: SqlExecutorLike,
  proposal: AIProposal,
  status: AIProposalStatus,
  at: string,
): AIProposal {
  const next: AIProposal = {
    ...proposal,
    status,
    updatedAt: at,
    approvedAt: status === "approved" ? at : proposal.approvedAt,
    rejectedAt: status === "rejected" ? at : proposal.rejectedAt,
    appliedAt: status === "applied" ? at : proposal.appliedAt,
  };
  sql.exec(
    `UPDATE ai_proposals
     SET status = ?, payload = ?, updated_at = ?, approved_at = ?, rejected_at = ?, applied_at = ?
     WHERE id = ?`,
    next.status,
    JSON.stringify(next),
    next.updatedAt,
    next.approvedAt ?? null,
    next.rejectedAt ?? null,
    next.appliedAt ?? null,
    next.id,
  );
  return next;
}

function requireProposal(sql: SqlExecutorLike, id: string): AIProposal {
  const proposal = readAIProposal(sql, id);
  if (!proposal) throw new AIContractError("AI proposal was not found", "proposal_not_found", 404);
  return proposal;
}

export function assertAIProposalFresh(sql: SqlExecutorLike, proposal: AIProposal): void {
  const planning = planningStatusView(sql);
  if (
    planning.planningStateVersion !== proposal.sourceState.planningStateVersion ||
    planning.publishedRevision !== proposal.sourceState.publishedRevision
  ) {
    throw new AIContractError("AI proposal is stale because planning state changed", "proposal_stale", 409);
  }
  assertMutationResourceVersionsFresh(sql, proposal.sourceState.relevantResourceVersions);
}

export function createAIProposal(
  storage: SchedulerStorage,
  input: CreateAIProposalInput,
  at: string,
): AIProposal {
  const timestamp = validIso(at);
  if (!isAICapabilityId(input.capabilityId)) {
    throw new AIContractError("Unsupported AI capability", "unsupported_capability");
  }
  const draft = validateAIProposalDraft(input.draft);
  const capability = AI_CAPABILITY_REGISTRY[input.capabilityId];
  if (!capability.consequential) {
    throw new AIContractError("Read-only AI capabilities cannot create mutation proposals", "capability_read_only");
  }

  const preview = previewScheduleImpact(storage, draft.mutations, timestamp);
  const planning = planningStatusView(storage.sql);
  const prompt = AI_PROMPT_REGISTRY[capability.promptId];
  const context = AI_CONTEXT_POLICY_REGISTRY[capability.contextPolicyId];
  const proposal: AIProposal = {
    id: crypto.randomUUID(),
    requestId: crypto.randomUUID(),
    capabilityId: input.capabilityId,
    promptVersion: `${prompt.id}@${prompt.version}`,
    contextVersion: `${context.id}@${context.version}`,
    structuredOutputVersion: AI_STRUCTURED_OUTPUT_VERSION,
    createdAt: timestamp,
    updatedAt: timestamp,
    status: "pending_review",
    title: draft.title,
    rationale: draft.rationale,
    assumptions: [...draft.assumptions],
    mutations: draft.mutations,
    sourceState: {
      planningStateVersion: planning.planningStateVersion,
      publishedRevision: planning.publishedRevision,
      relevantResourceVersions: captureMutationResourceVersions(storage.sql, draft.mutations),
    },
    schedulePreview: preview,
  };

  storage.transaction(() => {
    insertProposal(storage.sql, proposal);
    insertAudit(storage.sql, timestamp, "ai", "ai_proposal_created", proposal, {
      capabilityId: proposal.capabilityId,
      promptVersion: proposal.promptVersion,
      contextVersion: proposal.contextVersion,
      mutationCount: proposal.mutations.length,
    });
  });
  return proposal;
}

export function approveAIProposal(
  storage: SchedulerStorage,
  proposalId: string,
  at: string,
): AIProposalTransitionResult {
  const timestamp = validIso(at);
  return storage.transaction(() => {
    const proposal = requireProposal(storage.sql, proposalId);
    if (proposal.status === "approved" || proposal.status === "applied") {
      return { proposal, idempotent: true };
    }
    if (proposal.status !== "pending_review") {
      throw new AIContractError(`Proposal cannot be approved from ${proposal.status}`, "invalid_proposal_transition", 409);
    }
    assertAIProposalFresh(storage.sql, proposal);
    const next = updateProposalStatus(storage.sql, proposal, "approved", timestamp);
    insertAudit(storage.sql, timestamp, "user", "ai_proposal_approved", next);
    return { proposal: next, idempotent: false };
  });
}

export function rejectAIProposal(
  storage: SchedulerStorage,
  proposalId: string,
  at: string,
): AIProposalTransitionResult {
  const timestamp = validIso(at);
  return storage.transaction(() => {
    const proposal = requireProposal(storage.sql, proposalId);
    if (proposal.status === "rejected") return { proposal, idempotent: true };
    if (proposal.status === "applied") {
      throw new AIContractError("Applied proposals cannot be rejected", "invalid_proposal_transition", 409);
    }
    if (proposal.status !== "pending_review" && proposal.status !== "approved") {
      throw new AIContractError(`Proposal cannot be rejected from ${proposal.status}`, "invalid_proposal_transition", 409);
    }
    const next = updateProposalStatus(storage.sql, proposal, "rejected", timestamp);
    insertAudit(storage.sql, timestamp, "user", "ai_proposal_rejected", next);
    return { proposal: next, idempotent: false };
  });
}

export function applyAIProposal(
  storage: SchedulerStorage,
  proposalId: string,
  at: string,
): AIProposalTransitionResult {
  const timestamp = validIso(at);
  return storage.transaction(() => {
    const proposal = requireProposal(storage.sql, proposalId);
    if (proposal.status === "applied") {
      return { proposal, idempotent: true, replanEnqueued: false };
    }
    if (proposal.status !== "approved") {
      throw new AIContractError("Proposal must be explicitly approved before application", "proposal_not_approved", 409);
    }
    assertAIProposalFresh(storage.sql, proposal);

    const batch = applyProposedMutations(storage.sql, proposal.mutations, timestamp);
    for (const mutation of batch.applied.filter((item) => item.changed)) {
      sqlAuditMutation(storage.sql, timestamp, proposal, mutation);
    }

    const mergedPlanningChange = mergePlanningChanges(batch.planningChanges);
    if (mergedPlanningChange) {
      enqueuePlanningChange(storage.sql, {
        ...mergedPlanningChange,
        changedFields: [...(mergedPlanningChange.changedFields ?? []), `ai_proposal:${proposal.id}`].sort(),
      }, timestamp);
    }

    const next = updateProposalStatus(storage.sql, proposal, "applied", timestamp);
    insertAudit(storage.sql, timestamp, "user", "ai_proposal_applied", next, {
      mutationCount: batch.applied.filter((item) => item.changed).length,
      replanEnqueued: mergedPlanningChange !== null,
    });
    return {
      proposal: next,
      idempotent: false,
      replanEnqueued: mergedPlanningChange !== null,
    };
  });
}

function sqlAuditMutation(
  sql: SqlExecutorLike,
  at: string,
  proposal: AIProposal,
  mutation: {
    mutation: unknown;
    resourceType: string;
    resourceId: string;
    entityType?: string;
  },
): void {
  sql.exec(
    `INSERT INTO audit_history
     (id, occurred_at, actor, action, entity_type, entity_id, payload)
     VALUES (?, ?, 'ai', 'ai_domain_mutation', ?, ?, ?)`,
    crypto.randomUUID(),
    at,
    mutation.entityType ?? mutation.resourceType,
    mutation.resourceId,
    JSON.stringify({
      proposalId: proposal.id,
      requestId: proposal.requestId,
      mutation: mutation.mutation,
    }),
  );
}
