import type { AIProviderId } from "./provider-config";

export type AIProviderErrorCode =
  | "provider_timeout"
  | "provider_rate_limited"
  | "provider_auth"
  | "provider_invalid_request"
  | "provider_overloaded"
  | "provider_server_error"
  | "provider_malformed_response"
  | "provider_unavailable"
  | "provider_secret_missing"
  | "ai_refusal"
  | "ai_budget_exceeded"
  | "ai_rate_limited"
  | "ai_concurrency_limited"
  | "ai_tool_limit_exceeded"
  | "ai_tool_unauthorized"
  | "ai_malformed_structured_output";

export class AIProviderError extends Error {
  constructor(
    message: string,
    readonly code: AIProviderErrorCode,
    readonly provider?: AIProviderId,
    readonly status = 502,
    readonly retryable = false,
  ) {
    super(message);
    this.name = "AIProviderError";
  }
}

export function providerHttpError(
  provider: AIProviderId,
  status: number,
  message = "Provider request failed",
): AIProviderError {
  if (status === 401 || status === 403) {
    return new AIProviderError(message, "provider_auth", provider, 503, false);
  }
  if (status === 408) {
    return new AIProviderError(message, "provider_timeout", provider, 503, true);
  }
  if (status === 429) {
    return new AIProviderError(message, "provider_rate_limited", provider, 503, true);
  }
  if (status === 529) {
    return new AIProviderError(message, "provider_overloaded", provider, 503, true);
  }
  if (status >= 500) {
    return new AIProviderError(message, "provider_server_error", provider, 503, true);
  }
  return new AIProviderError(message, "provider_invalid_request", provider, 502, false);
}

export function isFallbackEligible(error: unknown): boolean {
  if (!(error instanceof AIProviderError)) return false;
  return error.code !== "ai_refusal" && (
    error.retryable ||
    error.code === "provider_auth" ||
    error.code === "provider_secret_missing" ||
    error.code === "provider_unavailable"
  );
}

export function errorPublicView(error: unknown) {
  if (error instanceof AIProviderError) {
    return { error: error.message, code: error.code, status: error.status };
  }
  return { error: "AI generation failed", code: "provider_unavailable", status: 503 };
}
