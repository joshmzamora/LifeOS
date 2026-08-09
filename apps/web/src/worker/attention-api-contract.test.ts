import { describe, expect, it } from "vitest";
import { ATTENTION_KINDS, readAttentionPreferences } from "./attention";

// Lightweight contract coverage independent of Durable Object runtime adapters.
describe("attention API contracts", () => {
  it("keeps alert existence deterministic and finite", () => {
    expect(ATTENTION_KINDS).toEqual([
      "upcoming_deadline",
      "overdue_work",
      "preparation_needed",
      "schedule_conflict",
      "unscheduled_high_priority",
      "plan_changed",
      "missed_block",
      "at_risk_block",
      "important_follow_up",
    ]);
  });

  it("defaults to in-app attention with push opt-in", () => {
    const sql = {
      exec: () => ({ toArray: () => [], one: () => { throw new Error("not used"); } }),
    } as Parameters<typeof readAttentionPreferences>[0];
    const preferences = readAttentionPreferences(sql);
    expect(preferences.enabled).toBe(true);
    expect(preferences.pushEnabled).toBe(false);
    expect(preferences.pushMinSeverity).toBe("warning");
  });
});