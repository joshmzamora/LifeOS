import type { ExecutionRecord, PlannedBlock, Task } from "@lifeos/core";
import type { SqlExecutorLike } from "./schema";

type SqlScalar = string | number | null | ArrayBuffer | ArrayBufferView;

type BlockExecutionStatus = "pending" | "started" | "completed" | "partial" | "skipped" | "cancelled";
export type ExecutionAction = "start" | "complete" | "partial" | "skip";

interface PlannedBlockRow extends Record<string, SqlScalar> {
  id: string;
  plan_id: string;
  entity_type: PlannedBlock["entityType"];
  entity_id: string;
  start_at: string;
  end_at: string;
  reason: string | null;
  state: PlannedBlock["state"];
  plan_status: string;
}

interface ExecutionRow extends Record<string, SqlScalar> {
  id: string;
  entity_type: ExecutionRecord["entityType"];
  entity_id: string;
  planned_block_id: string | null;
  occurrence_key: string | null;
  started_at: string | null;
  ended_at: string | null;
  status: ExecutionRecord["status"];
  actual_minutes: number | null;
  metrics: string | null;
  recorded_at: string;
  source: ExecutionRecord["source"];
}

interface EntityRow extends Record<string, SqlScalar> {
  payload: string;
}

interface SystemStateRow extends Record<string, SqlScalar> {
  payload: string;
}

export interface ExecutionStorage {
  sql: SqlExecutorLike;
  transaction<T>(callback: () => T): T;
}

export interface ExecutionActionInput {
  plannedBlockId: string;
  action: ExecutionAction;
  actualMinutes?: number;
}

export interface ExecutionActionResult {
  record: ExecutionRecord;
  records: ExecutionRecord[];
  task?: Task;
  idempotent: boolean;
}

export interface ExecutionMutationHooks {
  onApplied?(result: ExecutionActionResult, input: ExecutionActionInput): void;
}

export class ExecutionTransitionError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409,
    readonly code: string,
  ) {
    super(message);
    this.name = "ExecutionTransitionError";
  }
}

function rowToRecord(row: ExecutionRow): ExecutionRecord {
  return {
    id: row.id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    plannedBlockId: row.planned_block_id ?? undefined,
    occurrenceKey: row.occurrence_key ?? undefined,
    startedAt: row.started_at ?? undefined,
    endedAt: row.ended_at ?? undefined,
    status: row.status,
    actualMinutes: row.actual_minutes ?? undefined,
    metrics: row.metrics ? (JSON.parse(row.metrics) as Record<string, number>) : undefined,
    recordedAt: row.recorded_at,
    source: row.source,
  };
}

function readBlock(sql: SqlExecutorLike, blockId: string): PlannedBlockRow | null {
  return (
    sql
      .exec<PlannedBlockRow>(
        `SELECT pb.id, pb.plan_id, pb.entity_type, pb.entity_id, pb.start_at, pb.end_at,
                pb.reason, pb.state, p.status AS plan_status
         FROM planned_blocks pb
         JOIN plans p ON p.id = pb.plan_id
         WHERE pb.id = ?
         LIMIT 1`,
        blockId,
      )
      .toArray()[0] ?? null
  );
}

function readBlockRecords(sql: SqlExecutorLike, blockId: string): ExecutionRecord[] {
  return sql
    .exec<ExecutionRow>(
      `SELECT id, entity_type, entity_id, planned_block_id, occurrence_key,
              started_at, ended_at, status, actual_minutes, metrics, recorded_at, source
       FROM execution_history
       WHERE planned_block_id = ?
       ORDER BY recorded_at ASC, id ASC`,
      blockId,
    )
    .toArray()
    .map(rowToRecord);
}

export function readActivePlanExecution(sql: SqlExecutorLike): ExecutionRecord[] {
  return sql
    .exec<ExecutionRow>(
      `SELECT e.id, e.entity_type, e.entity_id, e.planned_block_id, e.occurrence_key,
              e.started_at, e.ended_at, e.status, e.actual_minutes, e.metrics,
              e.recorded_at, e.source
       FROM execution_history e
       JOIN planned_blocks pb ON pb.id = e.planned_block_id
       JOIN plans p ON p.id = pb.plan_id
       WHERE p.status = 'active'
       ORDER BY e.recorded_at ASC, e.id ASC`,
    )
    .toArray()
    .map(rowToRecord);
}

function planningTimezone(sql: SqlExecutorLike): string {
  const row = sql
    .exec<SystemStateRow>(
      "SELECT payload FROM system_state WHERE namespace = 'planning_preferences' LIMIT 1",
    )
    .toArray()[0];
  if (!row) return "UTC";
  try {
    const parsed = JSON.parse(row.payload) as { timezone?: unknown };
    return typeof parsed.timezone === "string" && parsed.timezone ? parsed.timezone : "UTC";
  } catch {
    return "UTC";
  }
}

function localDateKey(iso: string, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(iso));
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
}

function occurrenceKey(block: PlannedBlockRow, timezone: string): string {
  return block.entity_type === "routine"
    ? `routine:${block.entity_id}:${localDateKey(block.start_at, timezone)}`
    : `task:${block.entity_id}`;
}

function plannedMinutes(block: PlannedBlockRow): number {
  return Math.max(1, Math.round((Date.parse(block.end_at) - Date.parse(block.start_at)) / 60_000));
}

function validateDuration(action: ExecutionAction, value: number | undefined, blockMinutes: number): number | undefined {
  if (action === "start" || action === "skip") {
    if (value !== undefined) {
      throw new ExecutionTransitionError("This action does not accept actualMinutes", 400, "unexpected_duration");
    }
    return undefined;
  }

  if (action === "partial") {
    if (!Number.isInteger(value) || (value ?? 0) <= 0 || (value ?? 0) >= blockMinutes) {
      throw new ExecutionTransitionError(
        `Partial duration must be a whole number between 1 and ${Math.max(1, blockMinutes - 1)} minutes`,
        400,
        "invalid_partial_duration",
      );
    }
    return value;
  }

  if (value === undefined) return blockMinutes;
  if (!Number.isInteger(value) || value <= 0) {
    throw new ExecutionTransitionError("Completion duration must be a positive whole number of minutes", 400, "invalid_duration");
  }
  return value;
}

function terminalRecord(records: ExecutionRecord[]): ExecutionRecord | undefined {
  return [...records]
    .reverse()
    .find(
      (record) =>
        record.status === "completed" ||
        record.status === "partial" ||
        record.status === "skipped" ||
        record.status === "cancelled",
    );
}

function startedRecord(records: ExecutionRecord[]): ExecutionRecord | undefined {
  return records.find((record) => record.status === "started");
}

function statusFor(records: ExecutionRecord[]): BlockExecutionStatus {
  const terminal = terminalRecord(records);
  if (terminal?.status === "completed") return "completed";
  if (terminal?.status === "partial") return "partial";
  if (terminal?.status === "skipped") return "skipped";
  if (terminal?.status === "cancelled") return "cancelled";
  return startedRecord(records) ? "started" : "pending";
}

function entityExists(sql: SqlExecutorLike, block: PlannedBlockRow): boolean {
  return (
    sql
      .exec<EntityRow>(
        "SELECT payload FROM entities WHERE entity_type = ? AND id = ? LIMIT 1",
        block.entity_type,
        block.entity_id,
      )
      .toArray().length > 0
  );
}

function insertRecord(sql: SqlExecutorLike, record: ExecutionRecord): void {
  sql.exec(
    `INSERT INTO execution_history
     (id, entity_type, entity_id, planned_block_id, occurrence_key, started_at, ended_at,
      status, actual_minutes, metrics, recorded_at, source)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    record.id,
    record.entityType,
    record.entityId,
    record.plannedBlockId ?? null,
    record.occurrenceKey ?? null,
    record.startedAt ?? null,
    record.endedAt ?? null,
    record.status,
    record.actualMinutes ?? null,
    record.metrics ? JSON.stringify(record.metrics) : null,
    record.recordedAt,
    record.source,
  );
}

function synchronizeCompletedTask(
  sql: SqlExecutorLike,
  block: PlannedBlockRow,
  record: ExecutionRecord,
): Task | undefined {
  if (block.entity_type !== "task") return undefined;
  const row = sql
    .exec<EntityRow>(
      "SELECT payload FROM entities WHERE entity_type = 'task' AND id = ? LIMIT 1",
      block.entity_id,
    )
    .toArray()[0];
  if (!row) return undefined;

  const task = JSON.parse(row.payload) as Task;
  const updated: Task = {
    ...task,
    completed: true,
    updatedAt: record.recordedAt,
    actual: {
      ...task.actual,
      startedAt: record.startedAt ?? task.actual?.startedAt,
      completedAt: record.endedAt ?? record.recordedAt,
      actualMinutes: record.actualMinutes,
    },
  };
  const payload = JSON.stringify(updated);
  sql.exec(
    "UPDATE entities SET payload = ?, updated_at = ? WHERE entity_type = 'task' AND id = ?",
    payload,
    updated.updatedAt,
    updated.id,
  );
  sql.exec(
    `INSERT INTO audit_history
     (id, occurred_at, actor, action, entity_type, entity_id, payload)
     VALUES (?, ?, 'user', 'execution_complete', 'task', ?, ?)`,
    crypto.randomUUID(),
    record.recordedAt,
    updated.id,
    payload,
  );
  return updated;
}

function assertBlockExecutable(block: PlannedBlockRow | null): asserts block is PlannedBlockRow {
  if (!block) throw new ExecutionTransitionError("Planned block was not found", 404, "block_not_found");
  if (block.plan_status !== "active" || block.state !== "planned") {
    throw new ExecutionTransitionError("Only blocks in the active plan can be executed", 409, "block_not_active");
  }
}

function idempotentTerminal(
  terminal: ExecutionRecord,
  action: ExecutionAction,
  normalizedMinutes: number | undefined,
): ExecutionRecord | null {
  const expected = action === "complete" ? "completed" : action === "partial" ? "partial" : action === "skip" ? "skipped" : null;
  if (!expected || terminal.status !== expected) return null;
  if ((action === "complete" || action === "partial") && terminal.actualMinutes !== normalizedMinutes) return null;
  return terminal;
}

export function applyExecutionAction(
  storage: ExecutionStorage,
  input: ExecutionActionInput,
  at = new Date().toISOString(),
  hooks: ExecutionMutationHooks = {},
): ExecutionActionResult {
  if (!input || typeof input.plannedBlockId !== "string" || !input.plannedBlockId) {
    throw new ExecutionTransitionError("plannedBlockId is required", 400, "invalid_block_reference");
  }
  if (!["start", "complete", "partial", "skip"].includes(input.action)) {
    throw new ExecutionTransitionError("Unsupported execution action", 400, "invalid_action");
  }
  if (!Number.isFinite(Date.parse(at))) {
    throw new ExecutionTransitionError("Execution timestamp is invalid", 400, "invalid_timestamp");
  }

  return storage.transaction(() => {
    const block = readBlock(storage.sql, input.plannedBlockId);
    assertBlockExecutable(block);
    if (!entityExists(storage.sql, block)) {
      throw new ExecutionTransitionError("The planned entity no longer exists", 409, "entity_missing");
    }

    const duration = validateDuration(input.action, input.actualMinutes, plannedMinutes(block));
    const existing = readBlockRecords(storage.sql, block.id);
    const terminal = terminalRecord(existing);
    const started = startedRecord(existing);

    if (terminal) {
      const duplicate = idempotentTerminal(terminal, input.action, duration);
      if (duplicate) {
        return { record: duplicate, records: existing, idempotent: true };
      }
      throw new ExecutionTransitionError(
        `Block is already ${terminal.status}`,
        409,
        "terminal_transition",
      );
    }

    if (input.action === "start" && started) {
      return { record: started, records: existing, idempotent: true };
    }
    if (input.action === "start") {
      const record: ExecutionRecord = {
        id: crypto.randomUUID(),
        entityType: block.entity_type,
        entityId: block.entity_id,
        plannedBlockId: block.id,
        occurrenceKey: occurrenceKey(block, planningTimezone(storage.sql)),
        startedAt: at,
        status: "started",
        recordedAt: at,
        source: "user",
      };
      insertRecord(storage.sql, record);
      const result = { record, records: [...existing, record], idempotent: false };
      hooks.onApplied?.(result, input);
      return result;
    }

    if (input.action === "skip") {
      if (started) {
        throw new ExecutionTransitionError("A started block cannot be skipped", 409, "started_block_cannot_skip");
      }
      const record: ExecutionRecord = {
        id: crypto.randomUUID(),
        entityType: block.entity_type,
        entityId: block.entity_id,
        plannedBlockId: block.id,
        occurrenceKey: occurrenceKey(block, planningTimezone(storage.sql)),
        endedAt: at,
        status: "skipped",
        recordedAt: at,
        source: "user",
      };
      insertRecord(storage.sql, record);
      const result = { record, records: [...existing, record], idempotent: false };
      hooks.onApplied?.(result, input);
      return result;
    }

    if (!started) {
      throw new ExecutionTransitionError(
        "Start the block before completing it",
        409,
        "block_not_started",
      );
    }

    const record: ExecutionRecord = {
      id: crypto.randomUUID(),
      entityType: block.entity_type,
      entityId: block.entity_id,
      plannedBlockId: block.id,
      occurrenceKey: started.occurrenceKey ?? occurrenceKey(block, planningTimezone(storage.sql)),
      startedAt: started.startedAt,
      endedAt: at,
      status: input.action === "complete" ? "completed" : "partial",
      actualMinutes: duration,
      recordedAt: at,
      source: "user",
    };
    insertRecord(storage.sql, record);
    const task = record.status === "completed" ? synchronizeCompletedTask(storage.sql, block, record) : undefined;
    const result = { record, records: [...existing, record], task, idempotent: false };
    hooks.onApplied?.(result, input);
    return result;
  });
}

export function executionStatusForBlock(records: ExecutionRecord[], blockId: string): BlockExecutionStatus {
  return statusFor(records.filter((record) => record.plannedBlockId === blockId));
}
