import type { WorkSession } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import {
  createNotificationActionCommand,
  isNotificationActionValidForSession,
  notificationActionCommandId,
  notificationActionHandoffUrl,
  notificationActionsForKind,
  parseNotificationActionHandoff,
  type NotificationActionHandoff,
} from "./notification-actions";

const handoff: NotificationActionHandoff = {
  schemaVersion: 1,
  action: "start",
  workSessionId: "session-1",
  deliveryId: "session_upcoming:session-1:delivery",
};

function session(status: WorkSession["status"]): WorkSession {
  return {
    id: "session-1",
    taskId: "task-1",
    plannedStart: "2026-08-10T14:00:00.000Z",
    plannedEnd: "2026-08-10T15:00:00.000Z",
    status,
    createdAt: "2026-08-10T12:00:00.000Z",
    updatedAt: "2026-08-10T12:00:00.000Z",
    planFingerprint: "plan",
    planningWindow: { start: "2026-08-10T12:00:00.000Z", end: "2026-08-10T22:00:00.000Z" },
    chunk: { index: 0, count: 1, plannedMinutes: 60 },
    schedulerReason: "Scheduled.",
    provenance: { kind: "scheduler" },
  };
}

describe("actionable notification protocol", () => {
  it("maps notification kinds to only state-valid actions", () => {
    expect(notificationActionsForKind("session_upcoming").map((item) => item.action)).toEqual(["start", "skip", "move_later"]);
    expect(notificationActionsForKind("session_missed").map((item) => item.action)).toEqual(["start", "skip", "move_later", "replan"]);
    expect(notificationActionsForKind("session_running_late").map((item) => item.action)).toEqual(["complete", "replan"]);
  });

  it("serializes and parses a narrowly scoped non-secret handoff", () => {
    const url = notificationActionHandoffUrl(handoff);
    expect(parseNotificationActionHandoff(new URL(url, "https://lifeos.test"))).toEqual(handoff);
    expect(parseNotificationActionHandoff({ type: "lifeos-notification-action", handoff })).toEqual(handoff);
    expect(url).not.toMatch(/workspace|recovery|apiKey|provider/i);
  });

  it("rejects malformed or unsupported handoffs", () => {
    expect(parseNotificationActionHandoff({ ...handoff, action: "delete" })).toBeUndefined();
    expect(parseNotificationActionHandoff({ ...handoff, workSessionId: "x".repeat(300) })).toBeUndefined();
    expect(parseNotificationActionHandoff(null)).toBeUndefined();
  });

  it("validates actions again against current WorkSession state", () => {
    expect(isNotificationActionValidForSession("start", session("planned"))).toBe(true);
    expect(isNotificationActionValidForSession("complete", session("planned"))).toBe(false);
    expect(isNotificationActionValidForSession("complete", session("in_progress"))).toBe(true);
    expect(isNotificationActionValidForSession("start", session("completed"))).toBe(false);
  });

  it("creates deterministic provider-independent command identity", () => {
    const first = createNotificationActionCommand(
      handoff,
      { kind: "start_work_session", workSessionId: "session-1" },
      "Start this session.",
      "2026-08-10T13:55:00.000Z",
    );
    const second = createNotificationActionCommand(
      handoff,
      { kind: "start_work_session", workSessionId: "session-1" },
      "Start this session.",
      "2026-08-10T13:55:00.000Z",
    );
    expect(second).toEqual(first);
    expect(first.id).toBe(notificationActionCommandId(handoff));
    expect(first).toMatchObject({
      input: { modality: "external" },
      source: { clientKind: "integration", implementation: "pwa-notification-action" },
      intent: { kind: "start_work_session", workSessionId: "session-1" },
    });
  });
});
