import { describe, expect, it } from "vitest";
import { attentionPushPayload } from "./web-push";

const item = {
  id: "attention:test",
  dedupeKey: "upcoming_deadline:task:t1",
  kind: "upcoming_deadline" as const,
  severity: "warning" as const,
  status: "active" as const,
  title: "Due soon",
  message: "Task is due soon.",
  reasonCodes: ["deadline_within_6h"],
  firstSeenAt: "2026-08-09T12:00:00.000Z",
  lastSeenAt: "2026-08-09T12:00:00.000Z",
  pushEligible: true,
};

describe("Web Push payload", () => {
  it("contains only the deterministic attention artifact", () => {
    const payload = JSON.parse(attentionPushPayload(item));
    expect(payload).toEqual({
      version: 1,
      attentionId: "attention:test",
      kind: "upcoming_deadline",
      severity: "warning",
      title: "Due soon",
      body: "Task is due soon.",
      url: "/",
    });
    expect(JSON.stringify(payload)).not.toContain("userId");
    expect(JSON.stringify(payload)).not.toContain("provider");
  });
});