import type {
  AuditEntry,
  LifeOSSnapshot,
  PlannedTiming,
  Routine,
  Task,
} from "@lifeos/core";
import type { ProposedTimeBlock } from "@lifeos/scheduler";
import {
  createWorkspaceSchedulePlan,
  parsePlanningRequestBody,
  PlanningInputError,
  type PlanningRequestBody,
} from "./planning";

export type ApplyPlanErrorCode =
  | "invalid_apply_request"
  | "invalid_plan_selection"
  | "stale_plan"
  | "plan_already_applied";

export interface AppliedPlanRecord {
  inputFingerprint: string;
  acceptedBlockIds: string[];
  appliedAt: string;
  blocks: ProposedTimeBlock[];
}

export interface AppliedEntityUpdate {
  entityType: "task" | "routine";
  entity: Task | Routine;
}

export interface PlanApplicationStore {
  getSnapshot(): LifeOSSnapshot | Promise<LifeOSSnapshot>;
  getAppliedPlan(inputFingerprint: string): AppliedPlanRecord | undefined | Promise<AppliedPlanRecord | undefined>;
  commitAppliedPlan(
    record: AppliedPlanRecord,
    entityUpdates: AppliedEntityUpdate[],
  ): void | Promise<void>;
}

export interface ApplyPlanRequestBody extends PlanningRequestBody {
  inputFingerprint: string;
  acceptedBlockIds: string[];
}

export interface ApplyPlanResponse {
  status: "applied" | "already_applied";
  inputFingerprint: string;
  acceptedBlockIds: string[];
  appliedAt: string;
  blocks: ProposedTimeBlock[];
}

class ApplyPlanInputError extends Error {
  constructor(
    readonly code: ApplyPlanErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ApplyPlanInputError";
  }
}

function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function normalizedIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.some((item) => typeof item !== "string" || !item)) {
    throw new ApplyPlanInputError(
      "invalid_apply_request",
      "acceptedBlockIds must contain at least one proposed block id.",
    );
  }
  const unique = [...new Set(value as string[])].sort();
  if (unique.length !== value.length) {
    throw new ApplyPlanInputError(
      "invalid_apply_request",
      "acceptedBlockIds must not contain duplicate block ids.",
    );
  }
  return unique;
}

export function parseApplyPlanRequestBody(value: unknown): ApplyPlanRequestBody {
  if (!isRecord(value)) {
    throw new ApplyPlanInputError("invalid_apply_request", "Apply plan request must be an object.");
  }
  if (typeof value.inputFingerprint !== "string" || !/^[0-9a-f]{16}$/.test(value.inputFingerprint)) {
    throw new ApplyPlanInputError(
      "invalid_apply_request",
      "inputFingerprint must identify a generated schedule plan.",
    );
  }

  let planning: PlanningRequestBody;
  try {
    planning = parsePlanningRequestBody({ window: value.window, rules: value.rules });
  } catch (error) {
    if (error instanceof PlanningInputError) {
      throw new ApplyPlanInputError("invalid_apply_request", error.message);
    }
    throw error;
  }

  return {
    ...planning,
    inputFingerprint: value.inputFingerprint,
    acceptedBlockIds: normalizedIds(value.acceptedBlockIds),
  };
}

function sameIds(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function plannedTimingFor(
  block: ProposedTimeBlock,
  inputFingerprint: string,
  appliedAt: string,
): PlannedTiming {
  return {
    blockId: block.id,
    start: block.start,
    end: block.end,
    planFingerprint: inputFingerprint,
    appliedAt,
    occurrenceDate: block.entityType === "routine" ? block.start.slice(0, 10) : undefined,
  };
}

function withPlannedTiming<T extends Task | Routine>(
  entity: T,
  blocks: ProposedTimeBlock[],
  inputFingerprint: string,
  appliedAt: string,
): T {
  const existing = entity.planned ?? [];
  const byBlockId = new Map(existing.map((timing) => [timing.blockId, timing]));
  for (const block of blocks) {
    byBlockId.set(block.id, plannedTimingFor(block, inputFingerprint, appliedAt));
  }

  const audit: AuditEntry = {
    id: `apply-${inputFingerprint}-${entity.id}`,
    at: appliedAt,
    actor: "scheduler",
    action: "apply_plan",
    summary: `${blocks.length} planned block${blocks.length === 1 ? "" : "s"} committed.`,
  };

  return {
    ...entity,
    planned: [...byBlockId.values()].sort(
      (a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end) || a.blockId.localeCompare(b.blockId),
    ),
    updatedAt: appliedAt,
    auditTrail: [...(entity.auditTrail ?? []).filter((entry) => entry.id !== audit.id), audit],
  };
}

function buildEntityUpdates(
  snapshot: LifeOSSnapshot,
  blocks: ProposedTimeBlock[],
  inputFingerprint: string,
  appliedAt: string,
): AppliedEntityUpdate[] {
  const grouped = new Map<string, ProposedTimeBlock[]>();
  for (const block of blocks) {
    const key = `${block.entityType}:${block.entityId}`;
    grouped.set(key, [...(grouped.get(key) ?? []), block]);
  }

  const updates: AppliedEntityUpdate[] = [];
  for (const [key, entityBlocks] of [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const [entityType, entityId] = key.split(":") as ["task" | "routine", string];
    if (entityType === "task") {
      const task = snapshot.tasks.find((item) => item.id === entityId);
      if (!task || task.completed) {
        throw new ApplyPlanInputError(
          "invalid_plan_selection",
          `Task ${entityId} is not an eligible plan target.`,
        );
      }
      updates.push({
        entityType,
        entity: withPlannedTiming(task, entityBlocks, inputFingerprint, appliedAt),
      });
      continue;
    }

    const routine = snapshot.routines.find((item) => item.id === entityId);
    if (!routine || !routine.active) {
      throw new ApplyPlanInputError(
        "invalid_plan_selection",
        `Routine ${entityId} is not an eligible plan target.`,
      );
    }
    updates.push({
      entityType,
      entity: withPlannedTiming(routine, entityBlocks, inputFingerprint, appliedAt),
    });
  }

  return updates;
}

export async function applyWorkspacePlan(
  body: ApplyPlanRequestBody,
  store: PlanApplicationStore,
  now: () => Date = () => new Date(),
): Promise<ApplyPlanResponse> {
  const acceptedBlockIds = [...body.acceptedBlockIds].sort();
  const existing = await store.getAppliedPlan(body.inputFingerprint);
  if (existing) {
    if (!sameIds(existing.acceptedBlockIds, acceptedBlockIds)) {
      throw new ApplyPlanInputError(
        "plan_already_applied",
        "This plan was already applied with a different accepted block selection.",
      );
    }
    return { status: "already_applied", ...existing };
  }

  const snapshot = await store.getSnapshot();
  const currentPlan = createWorkspaceSchedulePlan(snapshot, body);
  if (currentPlan.inputFingerprint !== body.inputFingerprint) {
    throw new ApplyPlanInputError(
      "stale_plan",
      "The workspace changed after this preview was generated. Build a new plan before applying it.",
    );
  }

  const canonicalBlocks = new Map(currentPlan.blocks.map((block) => [block.id, block]));
  const selectedBlocks = acceptedBlockIds.map((blockId) => canonicalBlocks.get(blockId));
  if (selectedBlocks.some((block) => !block)) {
    throw new ApplyPlanInputError(
      "invalid_plan_selection",
      "One or more accepted blocks are not part of the current canonical plan.",
    );
  }

  const blocks = (selectedBlocks as ProposedTimeBlock[]).sort(
    (a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end) || a.id.localeCompare(b.id),
  );
  const appliedAt = now().toISOString();
  const record: AppliedPlanRecord = {
    inputFingerprint: body.inputFingerprint,
    acceptedBlockIds,
    appliedAt,
    blocks,
  };
  const entityUpdates = buildEntityUpdates(snapshot, blocks, body.inputFingerprint, appliedAt);
  await store.commitAppliedPlan(record, entityUpdates);

  return { status: "applied", ...record };
}

export async function handleApplyPlanRequest(
  request: Request,
  store: PlanApplicationStore,
  now: () => Date = () => new Date(),
): Promise<Response> {
  if (request.method !== "POST") {
    return new Response(null, { status: 405, headers: { allow: "POST", "cache-control": "no-store" } });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return json({ code: "invalid_apply_request", error: "Apply plan request must contain valid JSON." }, 400);
  }

  try {
    const body = parseApplyPlanRequestBody(rawBody);
    return json(await applyWorkspacePlan(body, store, now));
  } catch (error) {
    if (error instanceof ApplyPlanInputError) {
      const status = error.code === "stale_plan" || error.code === "plan_already_applied" ? 409 : 400;
      return json({ code: error.code, error: error.message }, status);
    }
    if (error instanceof RangeError) {
      return json({ code: "invalid_apply_request", error: error.message }, 400);
    }
    throw error;
  }
}
