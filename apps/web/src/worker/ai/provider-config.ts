import type { AIModelProfileId } from "./contracts";

export type AIProviderId = "openai" | "anthropic";

export interface AIModelTarget {
  provider: AIProviderId;
  model: string;
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
  reasoningEffort?: "none" | "low" | "medium" | "high";
}

export interface AIProviderRuntimeConfig {
  openAIKey?: string;
  anthropicKey?: string;
  timeoutMs: number;
  attemptsPerProvider: number;
  maxToolRounds: number;
  maxToolCalls: number;
  maxOutputTokens: number;
  maxUserPromptChars: number;
  perUserRequestsPerMinute: number;
  perUserDailyBudgetMicrousd: number;
  deploymentDailyBudgetMicrousd: number;
  perGenerationBudgetMicrousd: number;
}

const OPENAI_TERRA: AIModelTarget = {
  provider: "openai",
  model: "gpt-5.6-terra",
  inputUsdPerMillion: 2.5,
  outputUsdPerMillion: 15,
  reasoningEffort: "medium",
};

const OPENAI_LUNA: AIModelTarget = {
  provider: "openai",
  model: "gpt-5.6-luna",
  inputUsdPerMillion: 1,
  outputUsdPerMillion: 6,
  reasoningEffort: "low",
};

const ANTHROPIC_SONNET: AIModelTarget = {
  provider: "anthropic",
  model: "claude-sonnet-5",
  // Use standard list price rather than the temporary introductory discount
  // so budget enforcement remains conservative after the promotion ends.
  inputUsdPerMillion: 3,
  outputUsdPerMillion: 15,
};

const ANTHROPIC_HAIKU: AIModelTarget = {
  provider: "anthropic",
  model: "claude-haiku-4-5-20251001",
  inputUsdPerMillion: 1,
  outputUsdPerMillion: 5,
};

export const AI_MODEL_PROFILE_TARGETS: Record<
  AIModelProfileId,
  { primary: AIModelTarget; fallback: AIModelTarget }
> = {
  planner_reasoning: { primary: OPENAI_TERRA, fallback: ANTHROPIC_SONNET },
  quick_assistant: { primary: OPENAI_LUNA, fallback: ANTHROPIC_HAIKU },
  structured_extraction: { primary: OPENAI_LUNA, fallback: ANTHROPIC_HAIKU },
  summarization: { primary: OPENAI_LUNA, fallback: ANTHROPIC_HAIKU },
};

const DEFAULTS = {
  timeoutMs: 20_000,
  attemptsPerProvider: 2,
  maxToolRounds: 4,
  maxToolCalls: 8,
  maxOutputTokens: 2_048,
  maxUserPromptChars: 8_000,
  perUserRequestsPerMinute: 6,
  perUserDailyBudgetUsd: 2,
  deploymentDailyBudgetUsd: 20,
  perGenerationBudgetUsd: 0.25,
} as const;

function boundedInteger(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
}

function boundedUsd(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
}

export function usdToMicrousd(usd: number): number {
  return Math.max(0, Math.round(usd * 1_000_000));
}

export function loadAIProviderRuntimeConfig(env: CloudflareEnv): AIProviderRuntimeConfig {
  return {
    openAIKey: env.OPENAI_API_KEY,
    anthropicKey: env.ANTHROPIC_API_KEY,
    timeoutMs: boundedInteger(env.AI_PROVIDER_TIMEOUT_MS, DEFAULTS.timeoutMs, 1_000, 60_000),
    attemptsPerProvider: boundedInteger(env.AI_PROVIDER_ATTEMPTS, DEFAULTS.attemptsPerProvider, 1, 3),
    maxToolRounds: boundedInteger(env.AI_MAX_TOOL_ROUNDS, DEFAULTS.maxToolRounds, 1, 8),
    maxToolCalls: boundedInteger(env.AI_MAX_TOOL_CALLS, DEFAULTS.maxToolCalls, 1, 16),
    maxOutputTokens: boundedInteger(env.AI_MAX_OUTPUT_TOKENS, DEFAULTS.maxOutputTokens, 256, 8_192),
    maxUserPromptChars: boundedInteger(env.AI_MAX_USER_PROMPT_CHARS, DEFAULTS.maxUserPromptChars, 500, 20_000),
    perUserRequestsPerMinute: boundedInteger(
      env.AI_PER_USER_RPM,
      DEFAULTS.perUserRequestsPerMinute,
      1,
      60,
    ),
    perUserDailyBudgetMicrousd: usdToMicrousd(
      boundedUsd(env.AI_PER_USER_DAILY_BUDGET_USD, DEFAULTS.perUserDailyBudgetUsd, 0.01, 100),
    ),
    deploymentDailyBudgetMicrousd: usdToMicrousd(
      boundedUsd(env.AI_DEPLOYMENT_DAILY_BUDGET_USD, DEFAULTS.deploymentDailyBudgetUsd, 0.1, 10_000),
    ),
    perGenerationBudgetMicrousd: usdToMicrousd(
      boundedUsd(env.AI_PER_GENERATION_BUDGET_USD, DEFAULTS.perGenerationBudgetUsd, 0.01, 10),
    ),
  };
}

export function modelTargets(profile: AIModelProfileId) {
  return AI_MODEL_PROFILE_TARGETS[profile];
}

export function estimateUpperBoundMicrousd(
  target: AIModelTarget,
  serializedRequestBytes: number,
  maxOutputTokens: number,
): number {
  // Provider tokenizers cannot emit more input tokens than UTF-8 bytes for the serialized
  // request. This intentionally over-reserves rather than under-reserving.
  const inputTokensUpperBound = Math.max(1, serializedRequestBytes);
  const inputRate = inputTokensUpperBound > 272_000 && target.provider === "openai"
    ? target.inputUsdPerMillion * 2
    : target.inputUsdPerMillion;
  const outputRate = inputTokensUpperBound > 272_000 && target.provider === "openai"
    ? target.outputUsdPerMillion * 1.5
    : target.outputUsdPerMillion;
  return Math.ceil(
    (inputTokensUpperBound * inputRate + maxOutputTokens * outputRate),
  );
}

export function actualCostMicrousd(
  target: AIModelTarget,
  inputTokens: number,
  outputTokens: number,
): number {
  const inputRate = inputTokens > 272_000 && target.provider === "openai"
    ? target.inputUsdPerMillion * 2
    : target.inputUsdPerMillion;
  const outputRate = inputTokens > 272_000 && target.provider === "openai"
    ? target.outputUsdPerMillion * 1.5
    : target.outputUsdPerMillion;
  return Math.ceil(inputTokens * inputRate + outputTokens * outputRate);
}
