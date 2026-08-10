import type { SchedulePlan } from "@lifeos/scheduler";
import { describe, expect, it } from "vitest";
import { requestPlanPreview } from "./plan-preview-client";

const WORKSPACE_ID = "workspace_12345678901234567890";
const RULES = { dayStartsAt: "08:30", dayEndsAt: "18:15" };

function plan(): SchedulePlan {
  return {
    generatedAt: "2026-08-10T05:00:00.000Z",
    inputFingerprint: "1234567890abcdef",
    blocks: [],
    unscheduledEntityIds: [],
    unscheduled: [],
  };
}

describe("planning preferences", () => {
  it("includes configured planning hours in preview requests", async () => {
    const calls: Array<[RequestInfo | URL, RequestInit | undefined]> = [];
    const fetcher = async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push([input, init]);
      return Response.json(plan());
    };

    await requestPlanPreview(new Date(2026, 7, 10, 12), {
      fetcher: fetcher as typeof fetch,
      workspaceId: WORKSPACE_ID,
      schedulerRules: RULES,
      signal: new AbortController().signal,
    });

    const [, init] = calls[0];
    expect(JSON.parse(String(init?.body))).toEqual({
      window: {
        start: new Date(2026, 7, 10).toISOString(),
        end: new Date(2026, 7, 11).toISOString(),
      },
      rules: RULES,
    });
  });
});
