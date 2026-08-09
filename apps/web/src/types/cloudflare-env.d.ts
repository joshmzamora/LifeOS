interface CloudflareEnv {
  AUTH_DB: D1Database;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  OPENAI_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;
  AI_PROVIDER_TIMEOUT_MS?: string;
  AI_PROVIDER_ATTEMPTS?: string;
  AI_MAX_TOOL_ROUNDS?: string;
  AI_MAX_TOOL_CALLS?: string;
  AI_MAX_OUTPUT_TOKENS?: string;
  AI_MAX_USER_PROMPT_CHARS?: string;
  AI_PER_USER_RPM?: string;
  AI_PER_USER_DAILY_BUDGET_USD?: string;
  AI_DEPLOYMENT_DAILY_BUDGET_USD?: string;
  AI_PER_GENERATION_BUDGET_USD?: string;
  VAPID_PRIVATE_JWK?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_SUBJECT?: string;
  PUSH_TTL_SECONDS?: string;
}
