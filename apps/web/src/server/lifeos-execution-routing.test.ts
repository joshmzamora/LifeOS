import { describe, expect, it } from "vitest";
import {
  canonicalLifeOSUserName,
  handleExecutionRequest,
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
    const headers = new Headers(init?.headers);
    expect(url).toBe("https://lifeos.internal/execution");
    expect(headers.get(OWNER_SUBJECT_HEADER)).toBe(this.owner);
    return Response.json({ owner: this.owner, records: [] });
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

describe("authenticated execution routing", () => {
  it("rejects unauthenticated execution access", async () => {
    const response = await handleExecutionRequest(
      new Request("https://lifeos.test/api/execution", { method: "POST", body: "{}" }),
      deps(null, new Map()),
    );
    expect(response.status).toBe(401);
  });

  it("strictly isolates execution reads and writes by authenticated user", async () => {
    const first = new FakeStub("user_a");
    const second = new FakeStub("user_b");
    const stubs = new Map([
      [canonicalLifeOSUserName("user_a"), first],
      [canonicalLifeOSUserName("user_b"), second],
    ]);

    await handleExecutionRequest(
      new Request("https://lifeos.test/api/execution", {
        method: "POST",
        headers: { [OWNER_SUBJECT_HEADER]: "user_b" },
        body: JSON.stringify({ plannedBlockId: "block-a", action: "start" }),
      }),
      deps("user_a", stubs),
    );
    await handleExecutionRequest(
      new Request("https://lifeos.test/api/execution"),
      deps("user_b", stubs),
    );

    expect(first.calls).toHaveLength(1);
    expect(first.calls[0]?.init?.method).toBe("POST");
    expect(second.calls).toHaveLength(1);
    expect(second.calls[0]?.init?.method).toBe("GET");
  });
});
