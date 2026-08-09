import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { Task } from "@lifeos/core";
import { AIContractError } from "./contracts";
import { applyAIProposal, createAIProposal } from "./proposals";
import { AIProviderError } from "./provider-errors";
import {
  AI_MODEL_PROFILE_TARGETS,
  type AIProviderRuntimeConfig,
} from "./provider-config";
import { AIProviderRouter } from "./provider-router";
import { translateProviderProposalOutput } from "./provider-structured-output";
import { assertProviderToolAuthorized, providerToolDefinitions } from "./tool-definitions";
import {
  beginAIUserGeneration,
  finishAIUserGeneration,
  readAIUserUsage,
  reserveAIUserCost,
  type DeploymentBudgetReservation,
  type DeploymentBudgetStore,
} from "./usage-controls";
import { OpenAIResponsesProvider, normalizeOpenAIResponse } from "./providers/openai";
import { AnthropicMessagesProvider, normalizeAnthropicResponse } from "./providers/anthropic";
import { ensureLifeOSSchema, type SqlCursorLike, type SqlExecutorLike } from "../schema";
import type { SchedulerStorage } from "../plan-orchestration";

type SqlValue = string | number | null | ArrayBuffer | ArrayBufferView;

class NodeSqlExecutor implements SqlExecutorLike {
  constructor(private readonly database: DatabaseSync) {}

  exec<T extends Record<string, SqlValue>>(query: string, ...bindings: SqlValue[]): SqlCursorLike<T> {
    if (bindings.length === 0) {
      if (/^\s*(SELECT|PRAGMA|WITH)\b/i.test(query)) {
        return cursor(this.database.prepare(query).all() as T[]);
      }
      this.database.exec(query);
      return cursor<T>([]);
    }
    const statement = this.database.prepare(query);
    const parameters = bindings as Array<string | number | null | Uint8Array>;
    if (/^\s*(SELECT|PRAGMA|WITH)\b/i.test(query)) {
      return cursor(statement.all(...parameters) as T[]);
    }
    statement.run(...parameters);
    return cursor<T>([]);
  }
}

function cursor<T>(rows: T[]): SqlCursorLike<T> {
  return {
    toArray: () => rows,
    one: () => {
      if (rows.length !== 1) throw new Error(`Expected one row, received ${rows.length}`);
      return rows[0]!;
    },
  };
}

class NodeStorage implements SchedulerStorage {
  readonly sql: NodeSqlExecutor;

  constructor(readonly database = new DatabaseSync(":memory:")) {
    this.sql = new NodeSqlExecutor(database);
    ensureLifeOSSchema(this.sql);
    this.sql.exec(
      `INSERT INTO system_state (namespace, payload, updated_at)
       VALUES ('planning_preferences', ?, ?)`,
      JSON.stringify({
        timezone: "UTC",
        dayStartsAt: "07:00",
        dayEndsAt: "22:00",
        defaultMinimumBreakMinutes: 0,
      }),
      BASE,
    );
  }

  transaction<T>(callback: () => T): T {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const result = callback();
      this.database.exec("COMMIT");
      return result;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }
}

class MemoryBudgetStore implements DeploymentBudgetStore {
  reservations = new Map<string, DeploymentBudgetReservation>();
  committed = new Map<string, number>();
  reject = false;

  async reserve(input: DeploymentBudgetReservation): Promise<void> {
    if (this.reject) throw new AIProviderError("deployment budget", "ai_budget_exceeded", undefined, 429);
    this.reservations.set(input.id, input);
  }

  async commit(id: string, actualMicrousd: number): Promise<void> {
    this.committed.set(id, actualMicrousd);
  }

  async release(id: string): Promise<void> {
    this.reservations.delete(id);
  }
}

const BASE = "2026-08-10T06:00:00.000Z";

const CONFIG: AIProviderRuntimeConfig = {
  openAIKey: "openai-secret",
  anthropicKey: "anthropic-secret",
  timeoutMs: 5_000,
  attemptsPerProvider: 2,
  maxToolRounds: 4,
  maxToolCalls: 8,
  maxOutputTokens: 512,
  maxUserPromptChars: 8_000,
  perUserRequestsPerMinute: 6,
  perUserDailyBudgetMicrousd: 10_000_000,
  deploymentDailyBudgetMicrousd: 50_000_000,
  perGenerationBudgetMicrousd: 10_000_000,
};

function expectProviderCode(error: unknown, code: string): void {
  expect(error).toBeInstanceOf(AIProviderError);
  expect((error as AIProviderError).code).toBe(code);
}

function task(id: string): Task {
  return {
    id,
    title: id,
    estimatedMinutes: 60,
    priority: "normal",
    schedulingType: "flexible",
    completed: false,
    createdAt: BASE,
    updatedAt: BASE,
  };
}

function saveTask(storage: NodeStorage, value: Task): void {
  storage.sql.exec(
    "INSERT INTO entities (entity_type, id, payload, updated_at) VALUES ('task', ?, ?, ?)",
    value.id,
    JSON.stringify(value),
    value.updatedAt,
  );
}

describe("provider response normalization", () => {
  it("normalizes OpenAI function calls and refusals", () => {
    const tool = normalizeOpenAIResponse(
      {
        id: "resp_1",
        status: "completed",
        output: [{ type: "function_call", call_id: "call_1", name: "get_today_state", arguments: "{}" }],
        usage: { input_tokens: 20, output_tokens: 4 },
      },
      "gpt-5.6-luna",
    );
    expect(tool.finishReason).toBe("tool_call");
    expect(tool.toolCalls).toEqual([{ id: "call_1", name: "get_today_state", input: {} }]);

    const refusal = normalizeOpenAIResponse(
      {
        id: "resp_2",
        status: "completed",
        output: [{ type: "message", content: [{ type: "refusal", refusal: "Cannot assist." }] }],
        usage: { input_tokens: 5, output_tokens: 3 },
      },
      "gpt-5.6-luna",
    );
    expect(refusal.finishReason).toBe("refusal");
    expect(refusal.content).toBe("Cannot assist.");
  });

  it("normalizes Anthropic tool use and refusal stop reasons", () => {
    const tool = normalizeAnthropicResponse(
      {
        id: "msg_1",
        stop_reason: "tool_use",
        content: [{ type: "tool_use", id: "tool_1", name: "get_current_plan", input: {} }],
        usage: { input_tokens: 12, output_tokens: 3 },
      },
      "claude-haiku-4-5-20251001",
    );
    expect(tool.finishReason).toBe("tool_call");
    expect(tool.toolCalls).toEqual([{ id: "tool_1", name: "get_current_plan", input: {} }]);

    const refusal = normalizeAnthropicResponse(
      {
        id: "msg_2",
        stop_reason: "refusal",
        stop_details: { type: "refusal", explanation: "Policy refusal." },
        content: [],
        usage: { input_tokens: 8, output_tokens: 1 },
      },
      "claude-sonnet-5",
    );
    expect(refusal.finishReason).toBe("refusal");
    expect(refusal.content).toBe("Policy refusal.");
  });

  it("uses current strict API payload shapes without leaking secrets into bodies", async () => {
    let openAIInit: RequestInit | undefined;
    const openAI = new OpenAIResponsesProvider("openai-secret", 5_000, 512, async (_input, init) => {
      openAIInit = init;
      return Response.json({
        id: "resp",
        status: "completed",
        output: [{ type: "message", content: [{ type: "output_text", text: "ok" }] }],
        usage: { input_tokens: 2, output_tokens: 1 },
      });
    });
    await openAI.generateTurn({
      modelProfile: "quick_assistant",
      target: AI_MODEL_PROFILE_TARGETS.quick_assistant.primary,
      systemPrompt: "system",
      conversation: [{ type: "message", role: "user", content: "hello" }],
      tools: providerToolDefinitions(["get_current_plan"]),
      responseSchema: { type: "object", properties: {}, required: [], additionalProperties: false },
      requestId: "request",
      maxOutputTokens: 512,
    });
    const openAIBody = JSON.parse(String(openAIInit?.body)) as Record<string, unknown>;
    expect(openAIBody.store).toBe(false);
    expect((openAIBody.tools as Array<Record<string, unknown>>)[0]?.strict).toBe(true);
    expect((openAIBody.text as { format: { type: string } }).format.type).toBe("json_schema");
    expect(String(openAIInit?.body)).not.toContain("openai-secret");
    expect(new Headers(openAIInit?.headers).get("authorization")).toBe("Bearer openai-secret");

    let anthropicInit: RequestInit | undefined;
    const anthropic = new AnthropicMessagesProvider("anthropic-secret", 5_000, 512, async (_input, init) => {
      anthropicInit = init;
      return Response.json({
        id: "msg",
        stop_reason: "end_turn",
        content: [{ type: "text", text: "{}" }],
        usage: { input_tokens: 2, output_tokens: 1 },
      });
    });
    await anthropic.generateTurn({
      modelProfile: "quick_assistant",
      target: AI_MODEL_PROFILE_TARGETS.quick_assistant.fallback,
      systemPrompt: "system",
      conversation: [{ type: "message", role: "user", content: "hello" }],
      tools: providerToolDefinitions(["get_current_plan"]),
      responseSchema: { type: "object", properties: {}, required: [], additionalProperties: false },
      requestId: "request",
      maxOutputTokens: 512,
    });
    const anthropicBody = JSON.parse(String(anthropicInit?.body)) as Record<string, unknown>;
    expect((anthropicBody.tools as Array<Record<string, unknown>>)[0]?.strict).toBe(true);
    expect((anthropicBody.output_config as { format: { type: string } }).format.type).toBe("json_schema");
    expect(String(anthropicInit?.body)).not.toContain("anthropic-secret");
    expect(new Headers(anthropicInit?.headers).get("x-api-key")).toBe("anthropic-secret");
  });
});

describe("provider routing and controls", () => {
  it("rejects provider-requested tools outside the capability allowlist", () => {
    expect(() => assertProviderToolAuthorized("save_entity", ["get_current_plan"])).toThrowError(AIProviderError);
    try {
      assertProviderToolAuthorized("save_entity", ["get_current_plan"]);
    } catch (error) {
      expectProviderCode(error, "ai_tool_unauthorized");
    }
  });

  it("retries the primary provider then falls back to Anthropic", async () => {
    const storage = new NodeStorage();
    storage.transaction(() => beginAIUserGeneration(storage.sql, "request-1", BASE, CONFIG));
    const budget = new MemoryBudgetStore();
    let openAICalls = 0;
    let anthropicCalls = 0;
    const router = new AIProviderRouter({
      sql: storage.sql,
      budgetStore: budget,
      config: CONFIG,
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.includes("openai.com")) {
          openAICalls += 1;
          return new Response("failed", { status: 500 });
        }
        anthropicCalls += 1;
        return Response.json({
          id: "msg_fallback",
          stop_reason: "end_turn",
          content: [{ type: "text", text: "fallback answer" }],
          usage: { input_tokens: 10, output_tokens: 4 },
        });
      },
    });
    const result = await router.generateTurn(
      {
        modelProfile: "quick_assistant",
        systemPrompt: "system",
        conversation: [{ type: "message", role: "user", content: "hello" }],
        tools: [],
        requestId: "request-1",
        maxOutputTokens: 512,
      },
      "request-1",
      BASE,
      0,
    );
    expect(openAICalls).toBe(2);
    expect(anthropicCalls).toBe(1);
    expect(result.provider).toBe("anthropic");
    expect(result.response.content).toBe("fallback answer");
    storage.transaction(() => finishAIUserGeneration(storage.sql, "request-1", BASE));
    storage.database.close();
  });

  it("enforces per-user concurrency, rate, daily cost, and deployment budget before provider calls", async () => {
    const storage = new NodeStorage();
    const limited = { ...CONFIG, perUserRequestsPerMinute: 2, perUserDailyBudgetMicrousd: 100 };
    beginAIUserGeneration(storage.sql, "one", BASE, limited);
    expect(() => beginAIUserGeneration(storage.sql, "two", BASE, limited)).toThrowError(AIProviderError);
    finishAIUserGeneration(storage.sql, "one", BASE);
    beginAIUserGeneration(storage.sql, "two", BASE, limited);
    expect(() => reserveAIUserCost(storage.sql, "two", 101, BASE, limited)).toThrowError(AIProviderError);
    finishAIUserGeneration(storage.sql, "two", BASE);
    expect(() => beginAIUserGeneration(storage.sql, "three", BASE, limited)).toThrowError(AIProviderError);

    const budget = new MemoryBudgetStore();
    budget.reject = true;
    const wide = { ...CONFIG, perUserRequestsPerMinute: 10 };
    beginAIUserGeneration(storage.sql, "budget-request", "2026-08-10T06:02:00.000Z", wide);
    let fetchCalls = 0;
    const router = new AIProviderRouter({
      sql: storage.sql,
      budgetStore: budget,
      config: wide,
      fetchImpl: async () => {
        fetchCalls += 1;
        return Response.json({});
      },
    });
    await expect(
      router.generateTurn(
        {
          modelProfile: "quick_assistant",
          systemPrompt: "system",
          conversation: [{ type: "message", role: "user", content: "hello" }],
          tools: [],
          requestId: "budget-request",
          maxOutputTokens: 512,
        },
        "budget-request",
        "2026-08-10T06:02:00.000Z",
        0,
      ),
    ).rejects.toMatchObject({ code: "ai_budget_exceeded" });
    expect(fetchCalls).toBe(0);
    expect(readAIUserUsage(storage.sql, "2026-08-10T06:02:00.000Z").dailyReservedMicrousd).toBe(0);
    storage.database.close();
  });

  it("does not include provider secrets in usage/failure audit payloads", async () => {
    const storage = new NodeStorage();
    beginAIUserGeneration(storage.sql, "audit-request", BASE, CONFIG);
    const router = new AIProviderRouter({
      sql: storage.sql,
      budgetStore: new MemoryBudgetStore(),
      config: CONFIG,
      fetchImpl: async () => Response.json({
        id: "resp_audit",
        status: "completed",
        output: [{ type: "message", content: [{ type: "output_text", text: "ok" }] }],
        usage: { input_tokens: 10, output_tokens: 2 },
      }),
    });
    await router.generateTurn(
      {
        modelProfile: "quick_assistant",
        systemPrompt: "system",
        conversation: [{ type: "message", role: "user", content: "hello" }],
        tools: [],
        requestId: "audit-request",
        maxOutputTokens: 512,
      },
      "audit-request",
      BASE,
      0,
    );
    const audit = JSON.stringify(storage.database.prepare(
      "SELECT action, payload FROM audit_history WHERE action LIKE 'ai_provider_%' ORDER BY occurred_at",
    ).all());
    expect(audit).not.toContain("openai-secret");
    expect(audit).not.toContain("anthropic-secret");
    expect(audit).toContain("gpt-5.6-luna");
    storage.database.close();
  });
});

describe("provider output authority boundary", () => {
  it("rejects malformed structured output", () => {
    expect(() => translateProviderProposalOutput({ schemaVersion: 1, title: "x" })).toThrowError(AIProviderError);
    expect(() =>
      translateProviderProposalOutput({
        schemaVersion: 1,
        title: "x",
        rationale: "x",
        assumptions: [],
        mutations: [{ type: "update_entity", json: "not json" }],
      }),
    ).toThrowError(AIProviderError);
  });

  it("turns provider output only into a pending proposal and cannot bypass explicit approval", () => {
    const storage = new NodeStorage();
    saveTask(storage, task("task-provider"));
    const envelope = {
      schemaVersion: 1,
      title: "Raise task priority",
      rationale: "The provider recommends review of a priority change.",
      assumptions: [],
      mutations: [{
        type: "update_entity",
        json: JSON.stringify({
          type: "update_entity",
          entityType: "task",
          entityId: "task-provider",
          expectedUpdatedAt: BASE,
          changes: { priority: "high" },
        }),
      }],
    };
    const draft = translateProviderProposalOutput(envelope);
    const proposal = createAIProposal(storage, { capabilityId: "help_prioritize", draft }, BASE);
    const before = JSON.parse((storage.database.prepare(
      "SELECT payload FROM entities WHERE entity_type = 'task' AND id = 'task-provider'",
    ).get() as { payload: string }).payload) as Task;
    expect(proposal.status).toBe("pending_review");
    expect(before.priority).toBe("normal");
    expect(() => applyAIProposal(storage, proposal.id, "2026-08-10T06:01:00.000Z")).toThrowError(AIContractError);
    const after = JSON.parse((storage.database.prepare(
      "SELECT payload FROM entities WHERE entity_type = 'task' AND id = 'task-provider'",
    ).get() as { payload: string }).payload) as Task;
    expect(after.priority).toBe("normal");
    storage.database.close();
  });
});
