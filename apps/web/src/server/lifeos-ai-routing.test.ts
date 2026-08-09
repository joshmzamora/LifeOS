import { describe, expect, it } from "vitest";
import {
  canonicalLifeOSUserName,
  handleAIRequest,
  OWNER_SUBJECT_HEADER,
  type RouteDependencies,
  type StubLike,
} from "./lifeos-routing";

class FakeStub implements StubLike {
  calls: Array<{ url: string; init?: RequestInit }> = [];

  constructor(private readonly owner: string) {}

  async fetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = input.toString();
    this.calls.push({ url, init });
    expect(new Headers(init?.headers).get(OWNER_SUBJECT_HEADER)).toBe(this.owner);
    return Response.json({ owner: this.owner });
  }
}

function dependencies(userId: string | null, stubs: Map<string, FakeStub>): RouteDependencies {
  return {
    getAuthenticatedUserId: async () => userId,
    resolveStub: (name) => {
      const stub = stubs.get(name);
      if (!stub) throw new Error(`Missing stub ${name}`);
      return stub;
    },
  };
}

describe("authenticated AI routing", () => {
  it("rejects unauthenticated AI access", async () => {
    const response = await handleAIRequest(
      new Request("https://lifeos.test/api/ai/context", { method: "POST", body: "{}" }),
      dependencies(null, new Map()),
      "/ai/context",
    );
    expect(response.status).toBe(401);
  });

  it("strictly isolates AI tools and proposals to the authenticated user's Durable Object", async () => {
    const first = new FakeStub("user_a");
    const second = new FakeStub("user_b");
    const stubs = new Map([
      [canonicalLifeOSUserName("user_a"), first],
      [canonicalLifeOSUserName("user_b"), second],
    ]);

    const spoofed = new Request("https://lifeos.test/api/ai/tool?userId=user_b&workspaceId=other", {
      method: "POST",
      headers: { [OWNER_SUBJECT_HEADER]: "user_b" },
      body: JSON.stringify({ tool: "get_current_plan", input: {} }),
    });
    await handleAIRequest(spoofed, dependencies("user_a", stubs), "/ai/tool");
    await handleAIRequest(
      new Request("https://lifeos.test/api/ai/proposals?proposalId=proposal-a&userId=user_a"),
      dependencies("user_b", stubs),
      "/ai/proposals",
    );

    expect(first.calls).toHaveLength(1);
    expect(first.calls[0]?.url).toBe("https://lifeos.internal/ai/tool");
    expect(second.calls).toHaveLength(1);
    expect(second.calls[0]?.url).toBe("https://lifeos.internal/ai/proposals?proposalId=proposal-a");
  });

  it("routes generation only to the authenticated user's canonical Durable Object", async () => {
    const first = new FakeStub("user_a");
    const second = new FakeStub("user_b");
    const stubs = new Map([
      [canonicalLifeOSUserName("user_a"), first],
      [canonicalLifeOSUserName("user_b"), second],
    ]);

    const spoofed = new Request("https://lifeos.test/api/ai/generate?userId=user_b&workspaceId=other", {
      method: "POST",
      headers: { [OWNER_SUBJECT_HEADER]: "user_b" },
      body: JSON.stringify({
        capabilityId: "explain_day",
        message: "What should I do next?",
        userId: "user_b",
      }),
    });
    await handleAIRequest(spoofed, dependencies("user_a", stubs), "/ai/generate");

    expect(first.calls).toHaveLength(1);
    expect(first.calls[0]?.url).toBe("https://lifeos.internal/ai/generate");
    expect(await new Request("https://lifeos.internal", first.calls[0]?.init).text()).toContain('"userId":"user_b"');
    expect(second.calls).toHaveLength(0);
  });
});
