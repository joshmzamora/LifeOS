import { describe, expect, it } from "vitest";
import {
  canonicalLifeOSUserName,
  handleAttentionRequest,
  OWNER_SUBJECT_HEADER,
  type RouteDependencies,
  type StubLike,
} from "./lifeos-routing";

class FakeStub implements StubLike {
  calls: Array<{ url: string; init?: RequestInit }> = [];

  constructor(private readonly owner: string) {}

  async fetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    this.calls.push({ url: input.toString(), init });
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

describe("authenticated attention routing", () => {
  it("rejects unauthenticated attention access", async () => {
    const response = await handleAttentionRequest(
      new Request("https://lifeos.test/api/attention"),
      dependencies(null, new Map()),
      "/attention",
    );
    expect(response.status).toBe(401);
  });

  it("routes attention and push-subscription access only to the authenticated user's canonical Durable Object", async () => {
    const first = new FakeStub("user_a");
    const second = new FakeStub("user_b");
    const stubs = new Map([
      [canonicalLifeOSUserName("user_a"), first],
      [canonicalLifeOSUserName("user_b"), second],
    ]);

    await handleAttentionRequest(
      new Request("https://lifeos.test/api/attention?userId=user_b&workspaceId=other", {
        headers: { [OWNER_SUBJECT_HEADER]: "user_b" },
      }),
      dependencies("user_a", stubs),
      "/attention",
    );
    await handleAttentionRequest(
      new Request("https://lifeos.test/api/attention/push-subscriptions", {
        method: "POST",
        headers: { [OWNER_SUBJECT_HEADER]: "user_a" },
        body: JSON.stringify({ endpoint: "https://push.example/b" }),
      }),
      dependencies("user_b", stubs),
      "/attention/push-subscriptions",
    );

    expect(first.calls).toHaveLength(1);
    expect(first.calls[0]?.url).toBe("https://lifeos.internal/attention");
    expect(second.calls).toHaveLength(1);
    expect(second.calls[0]?.url).toBe("https://lifeos.internal/attention/push-subscriptions");
  });
});
