import type { SqlExecutorLike } from "../schema";
import { AIProviderError } from "./provider-errors";
import type { AIProviderRuntimeConfig, AIProviderId } from "./provider-config";

const USAGE_NAMESPACE = "ai_provider_usage";
const ACTIVE_STALE_MS = 10 * 60_000;

type SqlScalar = string | number | null | ArrayBuffer | ArrayBufferView;

interface SystemStateRow extends Record<string, SqlScalar> {
  payload: string;
}

export interface AIUserUsageState {
  version: 1;
  minuteWindowStart: string;
  minuteRequestCount: number;
  budgetDay: string;
  dailyCommittedMicrousd: number;
  dailyReservedMicrousd: number;
  activeRequestId?: string;
  activeSince?: string;
}

export interface DeploymentBudgetReservation {
  id: string;
  budgetDay: string;
  requestId: string;
  provider: AIProviderId;
  model: string;
  reservedMicrousd: number;
}

export interface DeploymentBudgetStore {
  reserve(input: DeploymentBudgetReservation, dailyLimitMicrousd: number, at: string): Promise<void>;
  commit(id: string, actualMicrousd: number, at: string): Promise<void>;
  release(id: string, at: string): Promise<void>;
}

function dayKey(at: string): string {
  const time = Date.parse(at);
  if (!Number.isFinite(time)) throw new AIProviderError("AI usage timestamp is invalid", "provider_invalid_request", undefined, 400);
  return new Date(time).toISOString().slice(0, 10);
}

function defaultState(at: string): AIUserUsageState {
  return {
    version: 1,
    minuteWindowStart: at,
    minuteRequestCount: 0,
    budgetDay: dayKey(at),
    dailyCommittedMicrousd: 0,
    dailyReservedMicrousd: 0,
  };
}

export function readAIUserUsage(sql: SqlExecutorLike, at: string): AIUserUsageState {
  const row = sql
    .exec<SystemStateRow>(
      "SELECT payload FROM system_state WHERE namespace = ? LIMIT 1",
      USAGE_NAMESPACE,
    )
    .toArray()[0];
  if (!row) return defaultState(at);
  try {
    const parsed = JSON.parse(row.payload) as Partial<AIUserUsageState>;
    const state: AIUserUsageState = {
      version: 1,
      minuteWindowStart: typeof parsed.minuteWindowStart === "string" ? parsed.minuteWindowStart : at,
      minuteRequestCount: Number.isInteger(parsed.minuteRequestCount) ? Math.max(0, parsed.minuteRequestCount!) : 0,
      budgetDay: typeof parsed.budgetDay === "string" ? parsed.budgetDay : dayKey(at),
      dailyCommittedMicrousd: Number.isFinite(parsed.dailyCommittedMicrousd) ? Math.max(0, parsed.dailyCommittedMicrousd!) : 0,
      dailyReservedMicrousd: Number.isFinite(parsed.dailyReservedMicrousd) ? Math.max(0, parsed.dailyReservedMicrousd!) : 0,
      activeRequestId: parsed.activeRequestId,
      activeSince: parsed.activeSince,
    };
    if (state.budgetDay !== dayKey(at)) {
      state.budgetDay = dayKey(at);
      state.dailyCommittedMicrousd = 0;
      state.dailyReservedMicrousd = 0;
    }
    if (Date.parse(at) - Date.parse(state.minuteWindowStart) >= 60_000) {
      state.minuteWindowStart = at;
      state.minuteRequestCount = 0;
    }
    if (
      state.activeRequestId &&
      state.activeSince &&
      Date.parse(at) - Date.parse(state.activeSince) > ACTIVE_STALE_MS
    ) {
      state.activeRequestId = undefined;
      state.activeSince = undefined;
      state.dailyReservedMicrousd = 0;
    }
    return state;
  } catch {
    return defaultState(at);
  }
}

function writeAIUserUsage(sql: SqlExecutorLike, state: AIUserUsageState, at: string): void {
  sql.exec(
    `INSERT INTO system_state (namespace, payload, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT (namespace) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
    USAGE_NAMESPACE,
    JSON.stringify(state),
    at,
  );
}

export function beginAIUserGeneration(
  sql: SqlExecutorLike,
  requestId: string,
  at: string,
  config: AIProviderRuntimeConfig,
): AIUserUsageState {
  const state = readAIUserUsage(sql, at);
  if (state.activeRequestId && state.activeRequestId !== requestId) {
    throw new AIProviderError("Another AI generation is already active", "ai_concurrency_limited", undefined, 429);
  }
  if (!state.activeRequestId && state.minuteRequestCount >= config.perUserRequestsPerMinute) {
    throw new AIProviderError("AI request rate limit exceeded", "ai_rate_limited", undefined, 429);
  }
  if (state.dailyCommittedMicrousd + state.dailyReservedMicrousd >= config.perUserDailyBudgetMicrousd) {
    throw new AIProviderError("Daily AI budget exceeded", "ai_budget_exceeded", undefined, 429);
  }
  if (!state.activeRequestId) state.minuteRequestCount += 1;
  state.activeRequestId = requestId;
  state.activeSince = at;
  writeAIUserUsage(sql, state, at);
  return state;
}

export function reserveAIUserCost(
  sql: SqlExecutorLike,
  requestId: string,
  amountMicrousd: number,
  at: string,
  config: AIProviderRuntimeConfig,
): void {
  const state = readAIUserUsage(sql, at);
  if (state.activeRequestId !== requestId) {
    throw new AIProviderError("AI generation ownership changed", "ai_concurrency_limited", undefined, 409);
  }
  if (
    state.dailyCommittedMicrousd + state.dailyReservedMicrousd + amountMicrousd >
    config.perUserDailyBudgetMicrousd
  ) {
    throw new AIProviderError("Daily AI budget exceeded", "ai_budget_exceeded", undefined, 429);
  }
  state.dailyReservedMicrousd += amountMicrousd;
  writeAIUserUsage(sql, state, at);
}

export function commitAIUserCost(
  sql: SqlExecutorLike,
  requestId: string,
  reservedMicrousd: number,
  actualMicrousd: number,
  at: string,
): void {
  const state = readAIUserUsage(sql, at);
  if (state.activeRequestId !== requestId) return;
  state.dailyReservedMicrousd = Math.max(0, state.dailyReservedMicrousd - reservedMicrousd);
  state.dailyCommittedMicrousd += Math.max(0, actualMicrousd);
  writeAIUserUsage(sql, state, at);
}

export function releaseAIUserCost(
  sql: SqlExecutorLike,
  requestId: string,
  reservedMicrousd: number,
  at: string,
): void {
  const state = readAIUserUsage(sql, at);
  if (state.activeRequestId !== requestId) return;
  state.dailyReservedMicrousd = Math.max(0, state.dailyReservedMicrousd - reservedMicrousd);
  writeAIUserUsage(sql, state, at);
}

export function finishAIUserGeneration(sql: SqlExecutorLike, requestId: string, at: string): void {
  const state = readAIUserUsage(sql, at);
  if (state.activeRequestId !== requestId) return;
  state.activeRequestId = undefined;
  state.activeSince = undefined;
  state.dailyReservedMicrousd = 0;
  writeAIUserUsage(sql, state, at);
}

export class D1DeploymentBudgetStore implements DeploymentBudgetStore {
  constructor(private readonly db: D1Database) {}

  async reserve(input: DeploymentBudgetReservation, dailyLimitMicrousd: number, at: string): Promise<void> {
    const result = await this.db
      .prepare(
        `INSERT INTO ai_provider_budget_reservations
         (reservation_id, budget_day, request_id, provider, model, reserved_microusd,
          actual_microusd, status, created_at, updated_at)
         SELECT ?, ?, ?, ?, ?, ?, NULL, 'reserved', ?, ?
         WHERE (
           SELECT COALESCE(SUM(
             CASE WHEN status = 'committed' THEN COALESCE(actual_microusd, 0)
                  WHEN status = 'reserved' THEN reserved_microusd
                  ELSE 0 END
           ), 0)
           FROM ai_provider_budget_reservations
           WHERE budget_day = ? AND status IN ('reserved', 'committed')
         ) + ? <= ?`,
      )
      .bind(
        input.id,
        input.budgetDay,
        input.requestId,
        input.provider,
        input.model,
        input.reservedMicrousd,
        at,
        at,
        input.budgetDay,
        input.reservedMicrousd,
        dailyLimitMicrousd,
      )
      .run();
    if (Number(result.meta?.changes ?? 0) !== 1) {
      throw new AIProviderError("Deployment AI budget exceeded", "ai_budget_exceeded", undefined, 429);
    }
  }

  async commit(id: string, actualMicrousd: number, at: string): Promise<void> {
    await this.db
      .prepare(
        `UPDATE ai_provider_budget_reservations
         SET actual_microusd = ?, status = 'committed', updated_at = ?
         WHERE reservation_id = ? AND status = 'reserved'`,
      )
      .bind(Math.max(0, actualMicrousd), at, id)
      .run();
  }

  async release(id: string, at: string): Promise<void> {
    await this.db
      .prepare(
        `UPDATE ai_provider_budget_reservations
         SET status = 'released', updated_at = ?
         WHERE reservation_id = ? AND status = 'reserved'`,
      )
      .bind(at, id)
      .run();
  }
}

export function currentBudgetDay(at: string): string {
  return dayKey(at);
}
