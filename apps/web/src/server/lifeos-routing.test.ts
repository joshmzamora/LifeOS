import { describe, expect, it } from "vitest";
import {
  canonicalLifeOSUserName,
  handleDataRequest,
  handleLegacyMigrationRequest,
  handlePlanRequest,
  OWNER_SUBJECT_HEADER,
  type RouteDependencies,
  type StubLike,
} from "./lifeos-routing";

class FakeStub implements StubLike {
  calls: Array<{ url: string; init?: RequestInit }> = [];

  constructor(private responder: (url: string, init?: RequestInit) => Response | Promise<Response>) {}

  async fetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = input.toString();
    this.calls.push({ url, init });
    return this.responder(url, init);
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

describe("authenticated LifeOS routing", () => {
  it("rejects unauthenticated data access", async () => {
    const response = await handleDataRequest(
      new Request("https://lifeos.test/api/data"),
      deps(null, new Map()),
    );
    expect(response.status).toBe(401);
  });

  it("routes the same authenticated user deterministically", async () => {
    const userId = "user_123";
    const name = canonicalLifeOSUserName(userId);
    const stub = new FakeStub(() => new Response(null, { status: 204 }));
    const stubs = new Map([[name, stub]]);

    await handleDataRequest(new Request("https://lifeos.test/api/data"), deps(userId, stubs));
    await handleDataRequest(new Request("https://lifeos.test/api/data"), deps(userId, stubs));

    expect(stub.calls).toHaveLength(2);
  });

  it("rejects client ownership spoofing by replacing ownership headers", async () => {
    const userId = "user_real";
    const name = canonicalLifeOSUserName(userId);
    const stub = new FakeStub((_url, init) => {
      const headers = new Headers(init?.headers);
      expect(headers.get(OWNER_SUBJECT_HEADER)).toBe(userId);
      expect(headers.get("x-lifeos-workspace")).toBeNull();
      return new Response(null, { status: 204 });
    });
    const request = new Request("https://lifeos.test/api/data", {
      headers: {
        "x-lifeos-workspace": "attacker_workspace_123456",
        [OWNER_SUBJECT_HEADER]: "user_attacker",
      },
    });

    await handleDataRequest(request, deps(userId, new Map([[name, stub]])));
  });

  it("isolates different authenticated users to different Durable Objects", async () => {
    const first = new FakeStub(() => Response.json({ owner: "first" }));
    const second = new FakeStub(() => Response.json({ owner: "second" }));
    const stubs = new Map([
      [canonicalLifeOSUserName("user_a"), first],
      [canonicalLifeOSUserName("user_b"), second],
    ]);

    await handleDataRequest(new Request("https://lifeos.test/api/data"), deps("user_a", stubs));
    await handleDataRequest(new Request("https://lifeos.test/api/data"), deps("user_b", stubs));

    expect(first.calls).toHaveLength(1);
    expect(second.calls).toHaveLength(1);
  });

  it("rejects unauthenticated plan access", async () => {
    const response = await handlePlanRequest(
      new Request("https://lifeos.test/api/plan"),
      deps(null, new Map()),
    );
    expect(response.status).toBe(401);
  });

  it("strictly isolates plan retrieval and regeneration by authenticated user", async () => {
    const first = new FakeStub((url, init) => {
      expect(url).toBe("https://lifeos.internal/plan");
      expect(new Headers(init?.headers).get(OWNER_SUBJECT_HEADER)).toBe("user_a");
      return Response.json({ owner: "user_a" });
    });
    const second = new FakeStub((url, init) => {
      expect(url).toBe("https://lifeos.internal/plan");
      expect(new Headers(init?.headers).get(OWNER_SUBJECT_HEADER)).toBe("user_b");
      return Response.json({ owner: "user_b" });
    });
    const stubs = new Map([
      [canonicalLifeOSUserName("user_a"), first],
      [canonicalLifeOSUserName("user_b"), second],
    ]);

    await handlePlanRequest(
      new Request("https://lifeos.test/api/plan", {
        method: "POST",
        headers: { [OWNER_SUBJECT_HEADER]: "user_b" },
        body: JSON.stringify({ asOf: "2026-08-10T06:00:00.000Z" }),
      }),
      deps("user_a", stubs),
    );
    await handlePlanRequest(
      new Request("https://lifeos.test/api/plan"),
      deps("user_b", stubs),
    );

    expect(first.calls).toHaveLength(1);
    expect(first.calls[0]?.init?.method).toBe("POST");
    expect(second.calls).toHaveLength(1);
    expect(second.calls[0]?.init?.method).toBe("GET");
  });
});

describe("legacy migration routing", () => {
  const workspaceId = "12345678_1234_1234_1234_123456789012";
  const userId = "user_123";

  it("is idempotent after the legacy workspace is already migrated", async () => {
    const source = new FakeStub(() => Response.json({ status: "migrated" }));
    const target = new FakeStub(() => {
      throw new Error("target should not be called");
    });

    const response = await handleLegacyMigrationRequest(
      new Request("https://lifeos.test/api/migrate/legacy-workspace", {
        method: "POST",
        body: JSON.stringify({ workspaceId }),
      }),
      deps(userId, new Map([[workspaceId, source], [canonicalLifeOSUserName(userId), target]])),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "already_migrated" });
  });

  it("rejects a legacy workspace already claimed by another user", async () => {
    const source = new FakeStub(() =>
      Response.json({ error: "Legacy workspace is already claimed" }, { status: 409 }),
    );
    const target = new FakeStub(() => {
      throw new Error("target should not be called");
    });

    const response = await handleLegacyMigrationRequest(
      new Request("https://lifeos.test/api/migrate/legacy-workspace", {
        method: "POST",
        body: JSON.stringify({ workspaceId }),
      }),
      deps(userId, new Map([[workspaceId, source], [canonicalLifeOSUserName(userId), target]])),
    );

    expect(response.status).toBe(409);
    expect(target.calls).toHaveLength(0);
  });

  it("preserves non-empty destination conflicts", async () => {
    const payload = { entities: [], systemState: [], auditHistory: [], metadata: [] };
    const source = new FakeStub(() => Response.json({ status: "claimed", payload }));
    const target = new FakeStub(() =>
      Response.json({ error: "Authenticated LifeOS already contains data" }, { status: 409 }),
    );

    const response = await handleLegacyMigrationRequest(
      new Request("https://lifeos.test/api/migrate/legacy-workspace", {
        method: "POST",
        body: JSON.stringify({ workspaceId }),
      }),
      deps(userId, new Map([[workspaceId, source], [canonicalLifeOSUserName(userId), target]])),
    );

    expect(response.status).toBe(409);
    expect(source.calls).toHaveLength(1);
    expect(target.calls).toHaveLength(1);
  });
});
