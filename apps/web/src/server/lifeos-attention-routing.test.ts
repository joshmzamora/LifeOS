import { describe, expect, it } from "vitest";
import {
  OWNER_SCHEME_HEADER,
  OWNER_SUBJECT_HEADER,
  canonicalLifeOSUserName,
  handleAttentionRequest,
  type RouteDependencies,
} from "./lifeos-routing";

function deps(userId: string | null) {
  const calls: Array<{ name: string; request: Request }> = [];
  const value: RouteDependencies = {
    getAuthenticatedUserId: async () => userId,
    resolveStub: (name) => ({
      fetch: async (input, init) => {
        const request = input instanceof Request ? input : new Request(input, init);
        calls.push({ name, request });
        return Response.json({ ok: true });
      },
    }),
  };
  return { deps: value, calls };
}

describe("attention routing isolation", () => {
  it("rejects unauthenticated requests", async () => {
    const context = deps(null);
    const response = await handleAttentionRequest(
      new Request("https://lifeos.test/api/attention"),
      context.deps,
      "/attention",
    );
    expect(response.status).toBe(401);
    expect(context.calls).toHaveLength(0);
  });

  it("routes only to the authenticated canonical DO and replaces forged owner headers", async () => {
    const context = deps("user-a");
    const request = new Request("https://lifeos.test/api/attention?includeResolved=true&limit=25", {
      headers: {
        [OWNER_SCHEME_HEADER]: "forged",
        [OWNER_SUBJECT_HEADER]: "user-b",
      },
    });
    const response = await handleAttentionRequest(request, context.deps, "/attention");
    expect(response.status).toBe(200);
    expect(context.calls).toHaveLength(1);
    expect(context.calls[0]!.name).toBe(canonicalLifeOSUserName("user-a"));
    expect(context.calls[0]!.request.headers.get(OWNER_SUBJECT_HEADER)).toBe("user-a");
    expect(new URL(context.calls[0]!.request.url).searchParams.get("includeResolved")).toBe("true");
  });

  it("isolates different authenticated users to different Durable Objects", async () => {
    const a = deps("user-a");
    const b = deps("user-b");
    await handleAttentionRequest(new Request("https://lifeos.test/api/attention/preferences"), a.deps, "/attention/preferences");
    await handleAttentionRequest(new Request("https://lifeos.test/api/attention/preferences"), b.deps, "/attention/preferences");
    expect(a.calls[0]!.name).toBe("lifeos:user:v1:user-a");
    expect(b.calls[0]!.name).toBe("lifeos:user:v1:user-b");
    expect(a.calls[0]!.name).not.toBe(b.calls[0]!.name);
  });
});