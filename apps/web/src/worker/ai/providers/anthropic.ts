import type { AIModelRequest, AIModelResponse, AIToolName } from "../contracts";
import { AIProviderError, providerHttpError } from "../provider-errors";
import { modelTargets } from "../provider-config";
import { providerToolDefinitions } from "../tool-definitions";
import { basicTurnRequest, type AIProviderAdapter, type AIProviderTurnRequest, type AIProviderTurnResponse, type ProviderConversationItem } from "../provider-types";

interface AnthropicResponse {
  id?: string;
  stop_reason?: string | null;
  stop_details?: { type?: string; explanation?: string | null } | null;
  content?: Array<Record<string, unknown>>;
  usage?: { input_tokens?: number; output_tokens?: number };
}

export class AnthropicMessagesProvider implements AIProviderAdapter {
  readonly provider = "anthropic" as const;

  constructor(
    private readonly apiKey: string,
    private readonly timeoutMs: number,
    private readonly maxOutputTokens: number,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async generate(request: AIModelRequest): Promise<AIModelResponse> {
    const target = modelTargets(request.modelProfile).fallback;
    if (target.provider !== "anthropic") {
      throw new AIProviderError("Anthropic is not configured for this model profile", "provider_invalid_request", "anthropic");
    }
    return this.generateTurn(
      basicTurnRequest(request, target, providerToolDefinitions(request.tools), this.maxOutputTokens),
    );
  }

  estimateRequestBytes(request: AIProviderTurnRequest): number {
    return new TextEncoder().encode(JSON.stringify(this.requestBody(request))).byteLength;
  }

  async generateTurn(request: AIProviderTurnRequest): Promise<AIProviderTurnResponse> {
    if (!this.apiKey) {
      throw new AIProviderError("Anthropic API key is not configured", "provider_secret_missing", "anthropic", 503, false);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response: Response;
    try {
      response = await this.fetchImpl("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "x-api-key": this.apiKey,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        body: JSON.stringify(this.requestBody(request)),
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) {
        throw new AIProviderError("Anthropic request timed out", "provider_timeout", "anthropic", 503, true);
      }
      throw new AIProviderError("Anthropic request failed", "provider_unavailable", "anthropic", 503, true);
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      throw providerHttpError("anthropic", response.status, `Anthropic returned HTTP ${response.status}`);
    }

    let payload: AnthropicResponse;
    try {
      payload = (await response.json()) as AnthropicResponse;
    } catch {
      throw new AIProviderError("Anthropic returned invalid JSON", "provider_malformed_response", "anthropic", 502, true);
    }
    return normalizeAnthropicResponse(payload, request.target.model);
  }

  private requestBody(request: AIProviderTurnRequest): Record<string, unknown> {
    return {
      model: request.target.model,
      max_tokens: request.maxOutputTokens,
      system: request.systemPrompt,
      messages: anthropicMessages(request.conversation),
      tools: request.tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        input_schema: tool.inputSchema,
        strict: true,
      })),
      tool_choice: request.tools.length > 0 ? { type: "auto", disable_parallel_tool_use: true } : undefined,
      output_config: request.responseSchema
        ? { format: { type: "json_schema", schema: request.responseSchema } }
        : undefined,
    };
  }
}

type AnthropicMessage = { role: "user" | "assistant"; content: Array<Record<string, unknown>> };

function anthropicMessages(items: ProviderConversationItem[]): AnthropicMessage[] {
  const messages: AnthropicMessage[] = [];
  const append = (role: "user" | "assistant", block: Record<string, unknown>) => {
    const last = messages[messages.length - 1];
    if (last?.role === role) last.content.push(block);
    else messages.push({ role, content: [block] });
  };

  for (const item of items) {
    if (item.type === "message") {
      append(item.role, { type: "text", text: item.content });
    } else if (item.type === "tool_call") {
      append("assistant", { type: "tool_use", id: item.id, name: item.name, input: item.input });
    } else {
      append("user", {
        type: "tool_result",
        tool_use_id: item.id,
        content: item.output,
        is_error: item.isError ?? false,
      });
    }
  }
  if (messages.length === 0 || messages[0]?.role !== "user") {
    messages.unshift({ role: "user", content: [{ type: "text", text: "Continue the LifeOS request." }] });
  }
  return messages;
}

export function normalizeAnthropicResponse(payload: AnthropicResponse, model: string): AIProviderTurnResponse {
  if (!payload || !Array.isArray(payload.content)) {
    throw new AIProviderError("Anthropic response is missing content", "provider_malformed_response", "anthropic", 502, true);
  }
  const inputTokens = Math.max(0, Number(payload.usage?.input_tokens ?? 0));
  const outputTokens = Math.max(0, Number(payload.usage?.output_tokens ?? 0));
  const text: string[] = [];
  const toolCalls: Array<{ id: string; name: AIToolName; input: unknown }> = [];

  for (const block of payload.content) {
    if (block.type === "text" && typeof block.text === "string") text.push(block.text);
    if (block.type === "tool_use") {
      if (typeof block.id !== "string" || typeof block.name !== "string" || !("input" in block)) {
        throw new AIProviderError("Anthropic returned malformed tool use", "provider_malformed_response", "anthropic", 502, true);
      }
      toolCalls.push({ id: block.id, name: block.name as AIToolName, input: block.input });
    }
  }

  if (payload.stop_reason === "refusal" || payload.stop_details?.type === "refusal") {
    return {
      provider: "anthropic",
      model,
      providerRequestId: payload.id,
      finishReason: "refusal",
      content: payload.stop_details?.explanation ?? (text.join("\n") || "Anthropic refused the request."),
      usage: { inputTokens, outputTokens },
      rawUsage: { inputTokens, outputTokens },
    };
  }
  if (toolCalls.length > 0 || payload.stop_reason === "tool_use") {
    return {
      provider: "anthropic",
      model,
      providerRequestId: payload.id,
      finishReason: "tool_call",
      content: text.join("\n") || undefined,
      toolCalls,
      usage: { inputTokens, outputTokens },
      rawUsage: { inputTokens, outputTokens },
    };
  }
  if (payload.stop_reason === "max_tokens") {
    return {
      provider: "anthropic",
      model,
      providerRequestId: payload.id,
      finishReason: "length",
      content: text.join("\n") || undefined,
      usage: { inputTokens, outputTokens },
      rawUsage: { inputTokens, outputTokens },
    };
  }
  const content = text.join("\n");
  let structuredOutput: unknown;
  if (content) {
    try {
      structuredOutput = JSON.parse(content);
    } catch {
      structuredOutput = undefined;
    }
  }
  return {
    provider: "anthropic",
    model,
    providerRequestId: payload.id,
    finishReason: "complete",
    content: content || undefined,
    structuredOutput,
    usage: { inputTokens, outputTokens },
    rawUsage: { inputTokens, outputTokens },
  };
}
