import {
  AIContractError,
  AI_PROPOSAL_SCHEMA_VERSION,
  validateAIProposalDraft,
  type AIProposalDraft,
  type ProposedMutation,
} from "./contracts";
import { AIProviderError } from "./provider-errors";

const MUTATION_TYPES: ProposedMutation["type"][] = [
  "create_entity",
  "update_entity",
  "delete_entity",
  "create_relationship",
  "delete_relationship",
  "update_planning_preferences",
];

export const AI_PROVIDER_PROPOSAL_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  properties: {
    schemaVersion: { type: "integer", enum: [AI_PROPOSAL_SCHEMA_VERSION] },
    title: { type: "string", minLength: 1, maxLength: 500 },
    rationale: { type: "string", minLength: 1, maxLength: 4000 },
    mutations: {
      type: "array",
      minItems: 1,
      maxItems: 20,
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          type: { type: "string", enum: MUTATION_TYPES },
          json: { type: "string", minLength: 2, maxLength: 50_000 },
        },
        required: ["type", "json"],
      },
    },
    assumptions: {
      type: "array",
      maxItems: 20,
      items: { type: "string", maxLength: 500 },
    },
  },
  required: ["schemaVersion", "title", "rationale", "mutations", "assumptions"],
};

interface ProviderProposalEnvelope {
  schemaVersion: number;
  title: string;
  rationale: string;
  mutations: Array<{ type: ProposedMutation["type"]; json: string }>;
  assumptions: string[];
}

function asObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new AIProviderError(
      "Provider returned malformed structured output",
      "ai_malformed_structured_output",
      undefined,
      502,
      false,
    );
  }
  return value as Record<string, unknown>;
}

export function translateProviderProposalOutput(value: unknown): AIProposalDraft {
  const object = asObject(value);
  if (
    object.schemaVersion !== AI_PROPOSAL_SCHEMA_VERSION ||
    typeof object.title !== "string" ||
    typeof object.rationale !== "string" ||
    !Array.isArray(object.mutations) ||
    !Array.isArray(object.assumptions)
  ) {
    throw new AIProviderError(
      "Provider returned malformed proposal output",
      "ai_malformed_structured_output",
      undefined,
      502,
      false,
    );
  }

  const mutations: unknown[] = object.mutations.map((raw) => {
    const item = asObject(raw);
    if (
      typeof item.type !== "string" ||
      !MUTATION_TYPES.includes(item.type as ProposedMutation["type"]) ||
      typeof item.json !== "string"
    ) {
      throw new AIProviderError(
        "Provider returned malformed proposal mutation",
        "ai_malformed_structured_output",
        undefined,
        502,
        false,
      );
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(item.json);
    } catch {
      throw new AIProviderError(
        "Provider returned invalid proposal mutation JSON",
        "ai_malformed_structured_output",
        undefined,
        502,
        false,
      );
    }
    const mutation = asObject(parsed);
    if (mutation.type !== item.type) {
      throw new AIProviderError(
        "Provider proposal mutation type does not match its payload",
        "ai_malformed_structured_output",
        undefined,
        502,
        false,
      );
    }
    return mutation;
  });

  try {
    return validateAIProposalDraft({
      schemaVersion: object.schemaVersion,
      title: object.title,
      rationale: object.rationale,
      mutations,
      assumptions: object.assumptions,
    });
  } catch (error) {
    if (error instanceof AIContractError) {
      throw new AIProviderError(
        `Provider proposal failed LifeOS validation: ${error.message}`,
        "ai_malformed_structured_output",
        undefined,
        502,
        false,
      );
    }
    throw error;
  }
}
