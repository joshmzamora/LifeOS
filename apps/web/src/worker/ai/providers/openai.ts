import type { AIModelRequest, AIModelResponse, AIToolName } from "../contracts";
import { AIProviderError, providerHttpError } from "../provider-errors";
import { modelTargets } from "../provider-config";
import { providerToolDefinitions } from "../tool-definitions";
import { basicTurnRequest, type AIProviderAdapter, type AIProviderTurnRequest, type AIProviderTurnResponse, type ProviderConversationItem } from "../provider-types";

interface OpenAIResponse {
  id?: string;
  status?: string;
  incomplete_details?: { reason?: string } | null;
  output?: Array<Record<string, unknown>>;
  usage?: { input_tokens?: number; output_tokens?: number };
}

export class OpenAIResponsesProvider implements AIProviderAdapter {
  readonly provider = "openai" as const;

  constructor(
    private readonly apiKey: string,
    private readonly timeoutMs: number,
    private readonly maxOutputTokens: number,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async generate(request: AIModelRequest): Promise<AIModelResponse> {
    const target = modelTargets(request.modelProfile).primary;
    if (target.provider !== "openai") {
      throw new AIProviderError("OpenAI is not configured for this model profile", "provider_invalid_request", "openai");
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
      throw new AIProviderError("OpenAI API key is not configured", "provider_secret_missing", "openai", 503, false);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response: Response;
    try {
      response = await this.fetchImpl("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(this.requestBody(request)),
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) {
        throw new AIProviderError("OpenAI request timed out", "provider_timeout", "openai", 503, true);
      }
      throw new AIProviderError("OpenAI request failed", "provider_unavailable", "openai", 503, true);
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      throw providerHttpError("openai", response.status, `OpenAI returned HTTP ${response.status}`);
    }

    let payload: OpenAIResponse;
    try {
      payload = (await response.json()) as OpenAIResponse;
    } catch {
      throw new AIProviderError("OpenAI returned invalid JSON", "provider_malformed_response", "openai", 502, true);
    }
    return normalizeOpenAIResponse(payload, request.target.model);
  }

  private requestBody(request: AIProviderTurnRequest): Record<string, unknown> {
    return {
      model: request.target.model,
      instructions: request.systemPrompt,
      input: request.conversation.flatMap(openAIInputItem),
      tools: request.tools.map((tool) => ({
        type: "function",
        name: tool.name,
        description: tool.description,
        parameters: tool.inputSchema,
        strict: true,
      })),
      tool_choice: request.tools.length > 0 ? "auto" : "none",
      parallel_tool_calls: false,
      max_output_tokens: request.maxOutputTokens,
      reasoning: request.target.reasoningEffort ? { effort: request.target.reasoningEffort } : undefined,
      text: request.responseSchema
        ? {
            format: {
              type: "json_schema",
              name: "lifeos_structured_output",
              schema: request.responseSchema,
              strict: true,
            },
          }
        : undefined,
      store: false,
    };
  }
}

function openAIInputItem(item: ProviderConversationItem): Record<string, unknown>[] {
  if (item.type === "message") {
    return [{ role: item.role, content: item.content }];
  }
  if (item.type === "tool_call") {
    return [{
      type: "function_call",
      call_id: item.id,
      name: item.name,
      arguments: JSON.stringify(item.input),
    }];
  }
  return [{
    type: "function_call_output",
    call_id: item.id,
    output: item.output,
  }];
}

export function normalizeOpenAIResponse(payload: OpenAIResponse, model: string): AIProviderTurnResponse {
  if (!payload || !Array.isArray(payload.output)) {
    throw new AIProviderError("OpenAI response is missing output", "provider_malformed_response", "openai", 502, true);
  }
  const toolCalls: Array<{ id: string; name: AIToolName; input: unknown }> = [];
  const text: string[] = [];
  let refusal: string | undefined;

  for (const item of payload.output) {
    if (item.type === "function_call") {
      if (typeof item.call_id !== "string" || typeof item.name !== "string" || typeof item.arguments !== "string") {
        throw new AIProviderError("OpenAI returned malformed function call", "provider_malformed_response", "openai", 502, true);
      }
      let input: unknown;
      try {
        input = JSON.parse(item.arguments);
      } catch {
        throw new AIProviderError("OpenAI returned invalid function arguments", "provider_malformed_response", "openai", 502, true);
      }
      toolCalls.push({ id: item.call_id, name: item.name as AIToolName, input });
      continue;
    }
    if (item.type !== "message" || !Array.isArray(item.content)) continue;
    for (const content of item.content as Array<Record<string, unknown>>) {
      if (content.type === "output_text" && typeof content.text === "string") text.push(content.text);
      if (content.type === "refusal" && typeof content.refusal === "string") refusal = content.refusal;
    }
  }

  const inputTokens = Math.max(0, Number(payload.usage?.input_tokens ?? 0));
  const outputTokens = Math.max(0, Number(payload.usage?.output_tokens ?? 0));
  if (refusal) {
    return {
      provider: "openai",
      model,
      providerRequestId: payload.id,
      finishReason: "refusal",
      content: refusal,
      usage: { inputTokens, outputTokens },
      rawUsage: { inputTokens, outputTokens },
    };
  }
  if (toolCalls.length > 0) {
    return {
      provider: "openai",
      model,
      providerRequestId: payload.id,
      finishReason: "tool_call",
      content: text.join("\n") || undefined,
      toolCalls,
      usage: { inputTokens, outputTokens },
      rawUsage: { inputTokens, outputTokens },
    };
  }
  if (payload.status === "incomplete" || payload.incomplete_details?.reason === "max_output_tokens") {
    return {
      provider: "openai",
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
    provider: "openai",
    model,
    providerRequestId: payload.id,
    finishReason: "complete",
    content: content || undefined,
    structuredOutput,
    usage: { inputTokens, outputTokens },
    rawUsage: { inputTokens, outputTokens },
  };
}
