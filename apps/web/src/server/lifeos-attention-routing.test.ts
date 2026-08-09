import { describe, expect, it } from "vitest";
import {
  canonicalLifeOSUserName,
  OWNER_SUBJECT_HEADER,
  type RouteDependencies,
  type StubLike,
} from "./lifeos-routing";
import { handleAttentionRequest } from "./lifeos-attention-routing";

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

function deps(userId: string | null, stubs: Map<string, FakeStub>): RouteDependencies {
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
  it("rejects unauthenticated attention and subscription access", async () => {
    const response = await handleAttentionRequest(
      new Request("https://lifeos.test/api/attention"),
      deps(null, new Map()),
      "/attention",
    );
    expect(response.status).toBe(401);
  });

  it("strictly isolates attention state by authenticated user and replaces spoofed ownership", async () => {
    const a = new FakeStub("user_a");
    const b = new FakeStub("user_b");
    const stubs = new Map([
      [canonicalLifeOSUserName("user_a"), a],
      [canonicalLifeOSUserName("user_b"), b],
    ]);

    await handleAttentionRequest(
      new Request("https://lifeos.test/api/attention?includeResolved=true&limit=5", {
        headers: { [OWNER_SUBJECT_HEADER]: "user_b" },
      }),
      deps("user_a", stubs),
      "/attention",
    );
    await handleAttentionRequest(
      new Request("https://lifeos.test/api/attention/subscriptions", {
        method: "POST",
        headers: { [OWNER_SUBJECT_HEADER]: "user_a", "content-type": "application/json" },
        body: JSON.stringify({ endpoint: "https://push.example/b", keys: { p256dh: "p", auth: "a" } }),
      }),
      deps("user_b", stubs),
      "/attention/subscriptions",
    );

    expect(a.calls).toHaveLength(1);
    expect(a.calls[0]?.url).toBe("https://lifeos.internal/attention?includeResolved=true&limit=5");
    expect(b.calls).toHaveLength(1);
    expect(b.calls[0]?.url).toBe("https://lifeos.internal/attention/subscriptions");
    expect(b.calls[0]?.init?.method).toBe("POST");
  });
});
