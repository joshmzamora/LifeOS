import type { AIModelProfileId, AIModelRequest, AIModelResponse, AIToolName, LifeOSAIProvider } from "./contracts";
import type { AIProviderToolDefinition } from "./tool-definitions";
import type { AIModelTarget } from "./provider-config";

export type ProviderConversationItem =
  | { type: "message"; role: "user" | "assistant"; content: string }
  | { type: "tool_call"; id: string; name: AIToolName; input: unknown }
  | { type: "tool_result"; id: string; name: AIToolName; output: string; isError?: boolean };

export interface AIProviderTurnRequest {
  modelProfile: AIModelProfileId;
  target: AIModelTarget;
  systemPrompt: string;
  conversation: ProviderConversationItem[];
  tools: AIProviderToolDefinition[];
  responseSchema?: Record<string, unknown>;
  requestId: string;
  maxOutputTokens: number;
}

export interface AIProviderTurnResponse extends AIModelResponse {
  provider: AIModelTarget["provider"];
  model: string;
  rawUsage: { inputTokens: number; outputTokens: number };
}

export interface AIProviderAdapter extends LifeOSAIProvider {
  readonly provider: AIModelTarget["provider"];
  generateTurn(request: AIProviderTurnRequest): Promise<AIProviderTurnResponse>;
  estimateRequestBytes(request: AIProviderTurnRequest): number;
}

export function basicTurnRequest(
  request: AIModelRequest,
  target: AIModelTarget,
  tools: AIProviderToolDefinition[],
  maxOutputTokens: number,
): AIProviderTurnRequest {
  return {
    modelProfile: request.modelProfile,
    target,
    systemPrompt: request.systemPrompt,
    conversation: request.messages.map((message) => ({
      type: "message" as const,
      role: message.role === "assistant" ? "assistant" as const : "user" as const,
      content: message.content,
    })),
    tools,
    responseSchema: request.responseSchema,
    requestId: request.metadata.requestId,
    maxOutputTokens,
  };
}
