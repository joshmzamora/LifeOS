import type {
  EntityRelationship,
  EntityType,
  Event,
  ExecutionRecord,
  LifeOSEntity,
  PlannedBlock,
  Task,
} from "@lifeos/core";
import {
  AI_CAPABILITY_REGISTRY,
  AI_CONTEXT_POLICY_REGISTRY,
  AI_PROMPT_REGISTRY,
  AIContractError,
  assertNoOwnershipSelectors,
  isAICapabilityId,
  validateAIProposalDraft,
  type AICapabilityId,
  type AIToolName,
  type AISchedulePreview,
  type ProposedMutation,
} from "./contracts";
import { applyProposedMutations } from "./mutations";
import { planningStatusView } from "../automatic-replanning";
import { readActivePlanExecution } from "../execution-orchestration";
import {
  evaluatePersistedPlan,
  readActivePlan,
  readPlanningPreferences,
  type SchedulerStorage,
} from "../plan-orchestration";
import type { SqlExecutorLike } from "../schema";

type SqlScalar = string | number | null | ArrayBuffer | ArrayBufferView;

interface EntityRow extends Record<string, SqlScalar> {
  entity_type: EntityType;
  id: string;
  payload: string;
  updated_at: string;
}

interface RelationshipRow extends Record<string, SqlScalar> {
  id: string;
  relationship_type: EntityRelationship["type"];
  from_type: EntityType;
  from_id: string;
  to_type: EntityType;
  to_id: string;
  role: string | null;
  created_at: string;
}

interface ExecutionAggregateRow extends Record<string, SqlScalar> {
  status: ExecutionRecord["status"];
  count: number;
  actual_minutes: number;
}

export const MAX_AI_TOOL_ENTITY_RESULTS = 50;
export const MAX_AI_TOOL_IDS = 50;
export const MAX_AI_EXECUTION_DAYS = 30;
export const MAX_AI_RELATIONSHIPS = 50;

const ENTITY_TYPES: EntityType[] = [
  "event",
  "task",
  "routine",
  "goal",
  "project",
  "course",
  "habit",
  "health_metric",
  "constraint",
];

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new AIContractError("Tool input must be an object", "invalid_tool_input");
  }
  return value as Record<string, unknown>;
}

function parseEntity(row: EntityRow): LifeOSEntity {
  return JSON.parse(row.payload) as LifeOSEntity;
}

function allEntityRows(sql: SqlExecutorLike): EntityRow[] {
  return sql
    .exec<EntityRow>(
      `SELECT entity_type, id, payload, updated_at
       FROM entities ORDER BY entity_type ASC, id ASC`,
    )
    .toArray();
}

function localDateKey(iso: string, timezone: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) throw new AIContractError("Timestamp is invalid", "invalid_timestamp");
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function blockTerminalStatus(records: ExecutionRecord[], blockId: string): ExecutionRecord["status"] | undefined {
  return [...records]
    .reverse()
    .find(
      (record) =>
        record.plannedBlockId === blockId &&
        ["completed", "partial", "skipped", "cancelled"].includes(record.status),
    )?.status;
}

function blockStarted(records: ExecutionRecord[], blockId: string): boolean {
  return records.some((record) => record.plannedBlockId === blockId && record.status === "started") && !blockTerminalStatus(records, blockId);
}

function blockMinutes(block: PlannedBlock): number {
  return Math.max(0, Math.round((Date.parse(block.end) - Date.parse(block.start)) / 60_000));
}

export function getCurrentPlanTool(sql: SqlExecutorLike) {
  return {
    active: readActivePlan(sql),
    planning: planningStatusView(sql),
  };
}

export function getTodayStateTool(sql: SqlExecutorLike, at: string) {
  const atMs = Date.parse(at);
  if (!Number.isFinite(atMs)) throw new AIContractError("at must be a valid timestamp", "invalid_timestamp");
  const preferences = readPlanningPreferences(sql);
  const dateKey = localDateKey(at, preferences.timezone);
  const active = readActivePlan(sql);
  const records = readActivePlanExecution(sql);
  const activeBlocks = (active?.blocks ?? []).filter((block) => block.state === "planned");
  const actionable = activeBlocks.filter((block) => !blockTerminalStatus(records, block.id));
  const currentBlock = actionable.find(
    (block) => blockStarted(records, block.id) || (Date.parse(block.start) <= atMs && atMs < Date.parse(block.end)),
  );
  const nextBlocks = actionable
    .filter((block) => block.id !== currentBlock?.id && Date.parse(block.start) >= atMs)
    .sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id))
    .slice(0, 10);

  const rows = allEntityRows(sql);
  const fixedEvents = rows
    .filter((row) => row.entity_type === "event")
    .map((row) => parseEntity(row) as Event)
    .filter(
      (event) =>
        event.schedulingType === "fixed" &&
        (localDateKey(event.start, preferences.timezone) === dateKey ||
          localDateKey(event.end, preferences.timezone) === dateKey),
    )
    .sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id))
    .slice(0, 25);

  const overdueTasks = rows
    .filter((row) => row.entity_type === "task")
    .map((row) => parseEntity(row) as Task)
    .filter((task) => !task.completed && task.due !== undefined && Date.parse(task.due) < atMs)
    .sort((a, b) => (a.due ?? "").localeCompare(b.due ?? "") || a.id.localeCompare(b.id))
    .slice(0, 25);

  const terminal = activeBlocks
    .map((block) => ({ block, status: blockTerminalStatus(records, block.id) }))
    .filter((item) => item.status !== undefined);
  const actualMinutes = records
    .filter((record) => record.status === "completed" || record.status === "partial")
    .reduce((sum, record) => sum + (record.actualMinutes ?? 0), 0);

  return {
    at,
    timezone: preferences.timezone,
    currentBlock,
    nextBlocks,
    fixedEvents,
    overdueTasks,
    progress: {
      plannedBlocks: activeBlocks.length,
      completedBlocks: terminal.filter((item) => item.status === "completed").length,
      partialBlocks: terminal.filter((item) => item.status === "partial").length,
      skippedBlocks: terminal.filter((item) => item.status === "skipped" || item.status === "cancelled").length,
      plannedMinutes: activeBlocks.reduce((sum, block) => sum + blockMinutes(block), 0),
      actualMinutes,
    },
  };
}

export interface GetEntitiesInput {
  entityTypes: EntityType[];
  ids?: string[];
  status?: string;
  limit?: number;
}

export function getEntitiesTool(sql: SqlExecutorLike, input: unknown) {
  assertNoOwnershipSelectors(input);
  const value = object(input);
  if (!Array.isArray(value.entityTypes) || value.entityTypes.length === 0 || value.entityTypes.length > ENTITY_TYPES.length) {
    throw new AIContractError("entityTypes must contain 1-9 entity types", "invalid_tool_input");
  }
  const entityTypes = [...new Set(value.entityTypes)];
  if (entityTypes.some((type) => typeof type !== "string" || !ENTITY_TYPES.includes(type as EntityType))) {
    throw new AIContractError("entityTypes contains an unsupported type", "invalid_tool_input");
  }
  if (value.ids !== undefined && (!Array.isArray(value.ids) || value.ids.length > MAX_AI_TOOL_IDS || value.ids.some((id) => typeof id !== "string"))) {
    throw new AIContractError(`ids may contain at most ${MAX_AI_TOOL_IDS} strings`, "tool_bound_exceeded");
  }
  const limit = value.limit === undefined ? 25 : value.limit;
  if (!Number.isInteger(limit) || Number(limit) < 1 || Number(limit) > MAX_AI_TOOL_ENTITY_RESULTS) {
    throw new AIContractError(`limit must be between 1 and ${MAX_AI_TOOL_ENTITY_RESULTS}`, "tool_bound_exceeded");
  }
  if (value.status !== undefined && typeof value.status !== "string") {
    throw new AIContractError("status must be a string", "invalid_tool_input");
  }

  const typeSet = new Set(entityTypes as EntityType[]);
  const idSet = value.ids ? new Set(value.ids as string[]) : null;
  const filtered = allEntityRows(sql)
    .filter((row) => typeSet.has(row.entity_type) && (!idSet || idSet.has(row.id)))
    .map((row) => ({ entityType: row.entity_type, entity: parseEntity(row) }))
    .filter(({ entity }) => {
      if (value.status === undefined) return true;
      const status = (entity as unknown as Record<string, unknown>).status;
      return status === value.status;
    });

  return {
    items: filtered.slice(0, Number(limit)),
    truncated: filtered.length > Number(limit),
  };
}

export function getRelatedContextTool(sql: SqlExecutorLike, input: unknown) {
  assertNoOwnershipSelectors(input);
  const value = object(input);
  if (typeof value.entityType !== "string" || !ENTITY_TYPES.includes(value.entityType as EntityType)) {
    throw new AIContractError("entityType is invalid", "invalid_tool_input");
  }
  if (typeof value.entityId !== "string" || !value.entityId) {
    throw new AIContractError("entityId is required", "invalid_tool_input");
  }
  const entityType = value.entityType as EntityType;
  const rootRow = allEntityRows(sql).find((row) => row.entity_type === entityType && row.id === value.entityId);
  if (!rootRow) throw new AIContractError("Entity was not found", "entity_not_found", 404);

  const rows = sql
    .exec<RelationshipRow>(
      `SELECT id, relationship_type, from_type, from_id, to_type, to_id, role, created_at
       FROM relationships
       WHERE (from_type = ? AND from_id = ?) OR (to_type = ? AND to_id = ?)
       ORDER BY id ASC
       LIMIT 51`,
      entityType,
      value.entityId,
      entityType,
      value.entityId,
    )
    .toArray();
  const selected = rows.slice(0, MAX_AI_RELATIONSHIPS);
  const relationships = selected.map((row) => ({
    id: row.id,
    type: row.relationship_type,
    from: { entityType: row.from_type, entityId: row.from_id },
    to: { entityType: row.to_type, entityId: row.to_id },
    role: row.role ?? undefined,
    createdAt: row.created_at,
  } satisfies EntityRelationship));

  const entityRows = allEntityRows(sql);
  const relatedKeys = new Set<string>();
  for (const relationship of relationships) {
    for (const endpoint of [relationship.from, relationship.to]) {
      if (endpoint.entityType !== entityType || endpoint.entityId !== value.entityId) {
        relatedKeys.add(`${endpoint.entityType}:${endpoint.entityId}`);
      }
    }
  }
  const relatedEntities = entityRows
    .filter((row) => relatedKeys.has(`${row.entity_type}:${row.id}`))
    .map((row) => ({ entityType: row.entity_type, entity: parseEntity(row) }))
    .slice(0, MAX_AI_RELATIONSHIPS);

  return {
    root: { entityType, entity: parseEntity(rootRow) },
    relationships,
    relatedEntities,
    truncated: rows.length > MAX_AI_RELATIONSHIPS,
  };
}

export function getExecutionSummaryTool(sql: SqlExecutorLike, input: unknown, at: string) {
  assertNoOwnershipSelectors(input);
  const value = object(input);
  const days = value.days === undefined ? 7 : value.days;
  if (!Number.isInteger(days) || Number(days) < 1 || Number(days) > MAX_AI_EXECUTION_DAYS) {
    throw new AIContractError(`days must be between 1 and ${MAX_AI_EXECUTION_DAYS}`, "tool_bound_exceeded");
  }
  const end = Date.parse(at);
  if (!Number.isFinite(end)) throw new AIContractError("at must be a valid timestamp", "invalid_timestamp");
  const start = new Date(end - Number(days) * 86_400_000).toISOString();
  const rows = sql
    .exec<ExecutionAggregateRow>(
      `SELECT status, COUNT(*) AS count, COALESCE(SUM(actual_minutes), 0) AS actual_minutes
       FROM execution_history
       WHERE recorded_at >= ? AND recorded_at <= ?
       GROUP BY status
       ORDER BY status ASC`,
      start,
      new Date(end).toISOString(),
    )
    .toArray();
  const counts: Record<ExecutionRecord["status"], number> = {
    started: 0,
    completed: 0,
    partial: 0,
    skipped: 0,
    cancelled: 0,
  };
  let actualMinutes = 0;
  for (const row of rows) {
    counts[row.status] = Number(row.count);
    actualMinutes += Number(row.actual_minutes);
  }
  return { start, end: new Date(end).toISOString(), days: Number(days), counts, actualMinutes };
}

class PreviewRollback extends Error {
  constructor(readonly preview: AISchedulePreview) {
    super("ROLLBACK_AI_PREVIEW");
    this.name = "PreviewRollback";
  }
}

export function previewScheduleImpact(
  storage: SchedulerStorage,
  mutations: ProposedMutation[],
  at: string,
): AISchedulePreview {
  if (mutations.length === 0 || mutations.length > 20) {
    throw new AIContractError("preview requires 1-20 proposed mutations", "tool_bound_exceeded");
  }
  try {
    storage.transaction(() => {
      applyProposedMutations(storage.sql, mutations, at);
      const evaluation = evaluatePersistedPlan(storage, { asOf: at });
      const preview: AISchedulePreview = {
        inputFingerprint: evaluation.result.plan.inputFingerprint,
        blocks: evaluation.result.blocks.map((block) => ({
          entityType: block.entityType,
          entityId: block.entityId,
          start: block.start,
          end: block.end,
          reason: block.reason,
        })),
        unscheduled: evaluation.result.unscheduled.map((item) => ({
          entityType: item.entityType,
          entityId: item.entityId,
          occurrenceKey: item.occurrenceKey,
          code: item.code,
          message: item.message,
        })),
        diagnostics: evaluation.result.diagnostics.map((diagnostic) => ({
          code: diagnostic.code,
          message: diagnostic.message,
          entityIds: diagnostic.entityIds,
        })),
      };
      throw new PreviewRollback(preview);
    });
  } catch (error) {
    if (error instanceof PreviewRollback) return error.preview;
    throw error;
  }
  throw new Error("Schedule preview did not roll back");
}

export function invokeAITool(
  storage: SchedulerStorage,
  tool: AIToolName,
  input: unknown,
  at: string,
) {
  assertNoOwnershipSelectors(input);
  if (tool === "get_current_plan") {
    const value = object(input);
    if (Object.keys(value).length > 0) throw new AIContractError("get_current_plan does not accept parameters", "invalid_tool_input");
    return getCurrentPlanTool(storage.sql);
  }
  if (tool === "get_today_state") {
    const value = object(input);
    if (Object.keys(value).length > 0) throw new AIContractError("get_today_state does not accept parameters", "invalid_tool_input");
    return getTodayStateTool(storage.sql, at);
  }
  if (tool === "get_entities") return getEntitiesTool(storage.sql, input);
  if (tool === "get_related_context") return getRelatedContextTool(storage.sql, input);
  if (tool === "get_execution_summary") return getExecutionSummaryTool(storage.sql, input, at);
  if (tool === "preview_schedule_impact") {
    const value = object(input);
    if (!Array.isArray(value.mutations)) throw new AIContractError("preview mutations are required", "invalid_tool_input");
    const mutations = validateAIProposalDraft({
    schemaVersion: 1,
    title: "Schedule impact preview",
    rationale: "Validate a non-persisting deterministic scheduler preview.",
    mutations: value.mutations,
    assumptions: [],
  }).mutations;
  return previewScheduleImpact(storage, mutations, at);
  }
  throw new AIContractError("Unsupported AI tool", "unsupported_tool");
}

export function assembleAIContext(storage: SchedulerStorage, capabilityId: AICapabilityId, at: string) {
  if (!isAICapabilityId(capabilityId)) throw new AIContractError("Unsupported AI capability", "unsupported_capability");
  const capability = AI_CAPABILITY_REGISTRY[capabilityId];
  const prompt = AI_PROMPT_REGISTRY[capability.promptId];
  const policy = AI_CONTEXT_POLICY_REGISTRY[capability.contextPolicyId];
  const currentPlan = getCurrentPlanTool(storage.sql);
  const today = getTodayStateTool(storage.sql, at);
  const executionSummary = getExecutionSummaryTool(
    storage.sql,
    { days: Math.min(policy.maxExecutionDays, capabilityId === "review_week" ? 14 : 7) },
    at,
  );

  const includeStrategic = capabilityId !== "explain_day";
  const strategicEntities = includeStrategic
    ? getEntitiesTool(storage.sql, {
        entityTypes: ["task", "goal", "project", "course", "habit", "constraint"],
        limit: policy.maxEntityResults,
      })
    : undefined;

  return {
    contextVersion: `${policy.id}-v${policy.version}`,
    generatedAt: at,
    capability: {
      id: capability.id,
      modelProfile: capability.modelProfile,
      consequential: capability.consequential,
      allowedTools: [...policy.allowedTools],
    },
    prompt: {
      id: prompt.id,
      version: prompt.version,
      systemPrompt: prompt.template,
    },
    today,
    currentPlan,
    executionSummary,
    strategicEntities,
  };
}
