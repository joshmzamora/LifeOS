import { describe, expect, it, vi } from "vitest";
import { fetchCurrentPlan, requestReplan } from "./plan-client";

const payload = {
  plan: {
    id: "plan:1",
    windowStart: "2026-08-09T12:00:00.000Z",
    windowEnd: "2026-08-16T12:00:00.000Z",
    generatedAt: "2026-08-09T12:00:00.000Z",
    schedulerVersion: "lifeos-v3",
    inputFingerprint: "abc",
    status: "active",
  },
  blocks: [],
  unscheduled: [
    {
      entityType: "task",
      entityId: "task-1",
      code: "missing_duration",
      message: "No duration is available for this task.",
    },
  ],
  reusedPreviousPlan: false,
};

type FetchInput = Parameters<typeof fetch>[0];
type FetchInit = Parameters<typeof fetch>[1];

describe("plan client", () => {
  it("returns null when no active plan exists", async () => {
    const fetchImpl = vi.fn(async (input: FetchInput, init?: FetchInit) => {
      void input;
      void init;
      return new Response(JSON.stringify({ error: "No active plan" }), { status: 404 });
    });
    await expect(fetchCurrentPlan(fetchImpl as typeof fetch)).resolves.toBeNull();
  });

  it("replaces the client plan after a successful manual replan", async () => {
    const fetchImpl = vi.fn(async (input: FetchInput, init?: FetchInit) => {
      void input;
      void init;
      return Response.json(payload);
    });
    const result = await requestReplan(fetchImpl as typeof fetch, "2026-08-09T12:00:00.000Z");

    expect(fetchImpl).toHaveBeenCalledWith(
      "/api/plan",
      expect.objectContaining({ method: "POST" }),
    );
    const init = fetchImpl.mock.calls[0]?.[1];
    expect(JSON.parse(String(init?.body))).toEqual({ asOf: "2026-08-09T12:00:00.000Z" });
    expect(result.plan.id).toBe("plan:1");
    expect(result.unscheduled[0]?.message).toContain("No duration");
  });

  it("surfaces the backend error when manual replanning fails", async () => {
    const fetchImpl = vi.fn(async (input: FetchInput, init?: FetchInit) => {
      void input;
      void init;
      return Response.json({ error: "Plan regeneration failed" }, { status: 500 });
    });
    await expect(requestReplan(fetchImpl as typeof fetch)).rejects.toThrow("Plan regeneration failed");
  });
});
