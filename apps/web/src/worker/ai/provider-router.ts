import type { SqlExecutorLike } from "../schema";
import { AnthropicMessagesProvider } from "./providers/anthropic";
import { OpenAIResponsesProvider } from "./providers/openai";
import {
  actualCostMicrousd,
  estimateUpperBoundMicrousd,
  modelTargets,
  type AIModelTarget,
  type AIProviderId,
  type AIProviderRuntimeConfig,
} from "./provider-config";
import { AIProviderError, isFallbackEligible } from "./provider-errors";
import type { AIProviderAdapter, AIProviderTurnRequest, AIProviderTurnResponse } from "./provider-types";
import {
  commitAIUserCost,
  currentBudgetDay,
  releaseAIUserCost,
  reserveAIUserCost,
  type DeploymentBudgetStore,
} from "./usage-controls";

export interface ProviderRouterDependencies {
  sql: SqlExecutorLike;
  budgetStore: DeploymentBudgetStore;
  config: AIProviderRuntimeConfig;
  fetchImpl?: typeof fetch;
}

export interface RoutedProviderResponse {
  response: AIProviderTurnResponse;
  provider: AIProviderId;
  generationSpentMicrousd: number;
}

export class AIProviderRouter {
  private readonly adapters: Record<AIProviderId, AIProviderAdapter>;

  constructor(private readonly deps: ProviderRouterDependencies) {
    this.adapters = {
      openai: new OpenAIResponsesProvider(
        deps.config.openAIKey ?? "",
        deps.config.timeoutMs,
        deps.config.maxOutputTokens,
        deps.fetchImpl,
      ),
      anthropic: new AnthropicMessagesProvider(
        deps.config.anthropicKey ?? "",
        deps.config.timeoutMs,
        deps.config.maxOutputTokens,
        deps.fetchImpl,
      ),
    };
  }

  async generateTurn(
    request: Omit<AIProviderTurnRequest, "target">,
    requestId: string,
    at: string,
    generationSpentMicrousd: number,
    preferredProvider?: AIProviderId,
  ): Promise<RoutedProviderResponse> {
    const targets = modelTargets(request.modelProfile);
    const candidates = this.candidates(targets.primary, targets.fallback, preferredProvider);
    let finalError: unknown;

    for (const target of candidates) {
      const adapter = this.adapters[target.provider];
      for (let attempt = 1; attempt <= this.deps.config.attemptsPerProvider; attempt += 1) {
        const turn: AIProviderTurnRequest = { ...request, target };
        const upperBound = estimateUpperBoundMicrousd(
          target,
          adapter.estimateRequestBytes(turn),
          turn.maxOutputTokens,
        );
        if (generationSpentMicrousd + upperBound > this.deps.config.perGenerationBudgetMicrousd) {
          throw new AIProviderError("Per-generation AI budget exceeded", "ai_budget_exceeded", undefined, 429);
        }

        const reservationId = crypto.randomUUID();
        reserveAIUserCost(this.deps.sql, requestId, upperBound, at, this.deps.config);
        try {
          await this.deps.budgetStore.reserve(
            {
              id: reservationId,
              budgetDay: currentBudgetDay(at),
              requestId,
              provider: target.provider,
              model: target.model,
              reservedMicrousd: upperBound,
            },
            this.deps.config.deploymentDailyBudgetMicrousd,
            at,
          );
        } catch (error) {
          releaseAIUserCost(this.deps.sql, requestId, upperBound, at);
          throw error;
        }

        try {
          const response = await adapter.generateTurn(turn);
          const actual = actualCostMicrousd(
            target,
            response.rawUsage.inputTokens,
            response.rawUsage.outputTokens,
          );
          commitAIUserCost(this.deps.sql, requestId, upperBound, actual, at);
          await this.deps.budgetStore.commit(reservationId, actual, at);
          insertUsageAudit(this.deps.sql, at, requestId, target, attempt, response, actual);
          return {
            response,
            provider: target.provider,
            generationSpentMicrousd: generationSpentMicrousd + actual,
          };
        } catch (error) {
          releaseAIUserCost(this.deps.sql, requestId, upperBound, at);
          await this.deps.budgetStore.release(reservationId, at).catch(() => undefined);
          finalError = error;
          insertFailureAudit(this.deps.sql, at, requestId, target, attempt, error);
          if (!(error instanceof AIProviderError) || !error.retryable || attempt >= this.deps.config.attemptsPerProvider) {
            break;
          }
        }
      }

      if (!isFallbackEligible(finalError)) throw finalError;
    }

    if (finalError instanceof Error) throw finalError;
    throw new AIProviderError("No AI provider is available", "provider_unavailable", undefined, 503, true);
  }

  private candidates(primary: AIModelTarget, fallback: AIModelTarget, preferred?: AIProviderId): AIModelTarget[] {
    if (preferred === fallback.provider) return [fallback];
    if (preferred === primary.provider) return [primary, fallback];
    return [primary, fallback];
  }
}

function insertUsageAudit(
  sql: SqlExecutorLike,
  at: string,
  requestId: string,
  target: AIModelTarget,
  attempt: number,
  response: AIProviderTurnResponse,
  actualMicrousd: number,
): void {
  sql.exec(
    `INSERT INTO audit_history
     (id, occurred_at, actor, action, entity_type, entity_id, payload)
     VALUES (?, ?, 'ai', 'ai_provider_usage', 'ai_request', ?, ?)`,
    crypto.randomUUID(),
    at,
    requestId,
    JSON.stringify({
      requestId,
      provider: target.provider,
      model: target.model,
      providerRequestId: response.providerRequestId,
      attempt,
      finishReason: response.finishReason,
      inputTokens: response.rawUsage.inputTokens,
      outputTokens: response.rawUsage.outputTokens,
      costMicrousd: actualMicrousd,
    }),
  );
}

function insertFailureAudit(
  sql: SqlExecutorLike,
  at: string,
  requestId: string,
  target: AIModelTarget,
  attempt: number,
  error: unknown,
): void {
  const normalized = error instanceof AIProviderError
    ? { code: error.code, retryable: error.retryable }
    : { code: "provider_unavailable", retryable: false };
  sql.exec(
    `INSERT INTO audit_history
     (id, occurred_at, actor, action, entity_type, entity_id, payload)
     VALUES (?, ?, 'ai', 'ai_provider_failure', 'ai_request', ?, ?)`,
    crypto.randomUUID(),
    at,
    requestId,
    JSON.stringify({
      requestId,
      provider: target.provider,
      model: target.model,
      attempt,
      ...normalized,
    }),
  );
}
