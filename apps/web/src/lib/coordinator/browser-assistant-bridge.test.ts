import { describe, expect, it } from "vitest";
import {
  browserAssistantProviderFromEndpoint,
  parseBrowserAssistantResponse,
} from "./browser-assistant-bridge";

describe("browser assistant bridge", () => {
  it("recognizes supported signed-in assistant websites", () => {
    expect(browserAssistantProviderFromEndpoint("https://chatgpt.com")).toBe("chatgpt");
    expect(browserAssistantProviderFromEndpoint("https://gemini.google.com/app")).toBe("gemini");
    expect(browserAssistantProviderFromEndpoint("https://claude.ai/new")).toBe("claude");
    expect(browserAssistantProviderFromEndpoint("https://copilot.microsoft.com/")).toBe("copilot");
    expect(browserAssistantProviderFromEndpoint("https://www.perplexity.ai/")).toBe("perplexity");
    expect(browserAssistantProviderFromEndpoint("https://models.example.test/v1")).toBeUndefined();
  });

  it("parses a direct LifeOS interpretation", () => {
    expect(parseBrowserAssistantResponse(JSON.stringify({
      kind: "create_task",
      summary: "Create a study task",
      title: "Study for test",
      estimatedMinutes: 180,
      confidence: 0.95,
    }))).toMatchObject({
      kind: "create_task",
      title: "Study for test",
      estimatedMinutes: 180,
    });
  });

  it("accepts a copied fenced or protocol-wrapped JSON response", () => {
    const result = parseBrowserAssistantResponse(`\`\`\`json
{"protocol":"lifeos-command-v1","result":{"kind":"what_now","summary":"Find the next planned session","confidence":1}}
\`\`\``);
    expect(result).toEqual({
      kind: "what_now",
      summary: "Find the next planned session",
      confidence: 1,
    });
  });

  it("rejects prose that does not contain a safe LifeOS object", () => {
    expect(() => parseBrowserAssistantResponse("Sure, I can help with that.")).toThrow(/JSON LifeOS interpretation/);
  });
});
