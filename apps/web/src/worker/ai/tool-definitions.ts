import { validateAIProposalDraft, type AIToolName } from "./contracts";
import { AIProviderError } from "./provider-errors";

export interface AIProviderToolDefinition {
  name: AIToolName;
  description: string;
  inputSchema: Record<string, unknown>;
}

const EMPTY_OBJECT_SCHEMA = {
  type: "object",
  properties: {},
  required: [],
  additionalProperties: false,
} as const;

export const AI_PROVIDER_TOOL_DEFINITIONS: Record<AIToolName, AIProviderToolDefinition> = {
  get_current_plan: {
    name: "get_current_plan",
    description: "Read the authenticated user's active deterministic LifeOS plan and planning status. Takes no arguments.",
    inputSchema: EMPTY_OBJECT_SCHEMA,
  },
  get_today_state: {
    name: "get_today_state",
    description: "Read the authenticated user's current actionable block, next blocks, fixed events, overdue tasks, and execution progress. Takes no arguments.",
    inputSchema: EMPTY_OBJECT_SCHEMA,
  },
  get_entities: {
    name: "get_entities",
    description: "Read a bounded set of LifeOS domain entities belonging to the authenticated user.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        entityTypes: {
          type: "array",
          minItems: 1,
          maxItems: 9,
          items: {
            type: "string",
            enum: ["event", "task", "routine", "goal", "project", "course", "habit", "health_metric", "constraint"],
          },
        },
        ids: {
          anyOf: [
            { type: "array", maxItems: 50, items: { type: "string", maxLength: 200 } },
            { type: "null" },
          ],
        },
        status: { anyOf: [{ type: "string", maxLength: 100 }, { type: "null" }] },
        limit: { anyOf: [{ type: "integer", minimum: 1, maximum: 50 }, { type: "null" }] },
      },
      required: ["entityTypes", "ids", "status", "limit"],
    },
  },
  get_related_context: {
    name: "get_related_context",
    description: "Read bounded relationships and related entities for one authenticated user's LifeOS entity.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        entityType: {
          type: "string",
          enum: ["event", "task", "routine", "goal", "project", "course", "habit", "health_metric", "constraint"],
        },
        entityId: { type: "string", minLength: 1, maxLength: 200 },
      },
      required: ["entityType", "entityId"],
    },
  },
  get_execution_summary: {
    name: "get_execution_summary",
    description: "Read aggregate execution counts and actual minutes for a bounded recent period.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        days: { type: "integer", minimum: 1, maximum: 30 },
      },
      required: ["days"],
    },
  },
  preview_schedule_impact: {
    name: "preview_schedule_impact",
    description: "Run a non-persisting deterministic schedule preview for a proposed LifeOS mutation draft. proposalJson must be a JSON string containing the complete LifeOS proposal draft; it is validated by the application before simulation.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        proposalJson: { type: "string", minLength: 2, maxLength: 50000 },
      },
      required: ["proposalJson"],
    },
  },
};

export function providerToolDefinitions(names: AIToolName[]): AIProviderToolDefinition[] {
  return names.map((name) => AI_PROVIDER_TOOL_DEFINITIONS[name]);
}

export function assertProviderToolAuthorized(tool: string, allowed: AIToolName[]): asserts tool is AIToolName {
  if (!allowed.includes(tool as AIToolName)) {
    throw new AIProviderError(`Provider requested unauthorized tool: ${tool}`, "ai_tool_unauthorized", undefined, 403, false);
  }
}

export function translateProviderToolInput(name: AIToolName, input: unknown): unknown {
  if (name !== "preview_schedule_impact") return compactNullableToolInput(input);
  if (!input || typeof input !== "object" || Array.isArray(input)) return input;
  const value = input as Record<string, unknown>;
  if (typeof value.proposalJson !== "string") return input;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value.proposalJson);
  } catch {
    throw new AIProviderError("Provider returned invalid schedule-preview proposal JSON", "provider_malformed_response", undefined, 502, false);
  }
  try {
    const draft = validateAIProposalDraft(parsed);
    return { mutations: draft.mutations };
  } catch (error) {
    if (error instanceof AIProviderError) throw error;
    throw new AIProviderError("Provider returned invalid schedule-preview proposal", "provider_malformed_response", undefined, 502, false);
  }
}

function compactNullableToolInput(input: unknown): unknown {
  if (!input || typeof input !== "object" || Array.isArray(input)) return input;
  const entries = Object.entries(input as Record<string, unknown>).filter(([, value]) => value !== null);
  return Object.fromEntries(entries);
}
