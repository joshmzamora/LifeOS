import type { LifeOSSnapshot, Task, WorkSession } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  detectScheduleDrift,
  dueNotificationDeliveries,
  nextNotificationAlarm,
  notificationCandidates,
  notificationCopy,
  reconcileNotificationState,
  type NotificationCoordinatorState,
} from "./notification-coordinator";

const NOW = "2026-08-10T14:30:00.000Z";

function task(): Task {
  return { id: "task-1", title: "Physics", estimatedMinutes: 60, priority: "normal", schedulingType: "flexible", completed: false, createdAt: NOW, updatedAt: NOW };
}

function session(status: WorkSession["status"] = "planned", overrides: Partial<WorkSession> = {}): WorkSession {
  return {
    id: "session-1",
    taskId: "task-1",
    plannedStart: "2026-08-10T14:00:00.000Z",
    plannedEnd: "2026-08-10T15:00:00.000Z",
    status,
    createdAt: NOW,
    updatedAt: NOW,
    planFingerprint: "plan",
    planningWindow: { start: "2026-08-10T12:00:00.000Z", end: "2026-08-10T22:00:00.000Z" },
    chunk: { index: 0, count: 1, plannedMinutes: 60 },
    schedulerReason: "Scheduled.",
    provenance: { kind: "scheduler" },
    ...overrides,
  };
}

function snapshot(workSessions = [session()]): LifeOSSnapshot {
  return { schemaVersion: 2, events: [], tasks: [task()], routines: [], workSessions };
}

function state(): NotificationCoordinatorState {
  return {
    preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES, enabled: true },
    subscriptions: [],
    deliveries: [],
  };
}

describe("notification coordination and schedule drift", () => {
  it("creates deterministic upcoming and missed-session deliveries", () => {
    const candidates = notificationCandidates(snapshot(), state().preferences);
    expect(candidates.map((item) => [item.kind, item.scheduledFor])).toEqual([
      ["session_upcoming", "2026-08-10T13:50:00.000Z"],
      ["session_missed", "2026-08-10T14:15:00.000Z"],
    ]);
  });

  it("preserves sent delivery state while reconciling the current schedule", () => {
    const original = notificationCandidates(snapshot(), state().preferences);
    const current = state();
    current.deliveries = [{ ...original[0], status: "sent", sentAt: NOW }];
    const reconciled = reconcileNotificationState(snapshot(), current, NOW);
    expect(reconciled.deliveries[0].status).toBe("sent");
    expect(reconciled.deliveries[1].status).toBe("pending");
    expect(nextNotificationAlarm(reconciled)).toBe(Date.parse("2026-08-10T14:15:00.000Z"));
  });

  it("does not deliver stale reminders after execution state changes", () => {
    const current = reconcileNotificationState(snapshot(), state(), NOW);
    expect(dueNotificationDeliveries(snapshot([session("completed")]), current, NOW)).toEqual([]);
  });

  it("detects missed starts and sessions running past plan", () => {
    expect(detectScheduleDrift(snapshot(), NOW, 15).map((item) => item.kind)).toEqual(["missed_start"]);
    expect(detectScheduleDrift(snapshot([session("in_progress", { plannedEnd: "2026-08-10T14:00:00.000Z" })]), NOW, 15).map((item) => item.kind)).toEqual(["running_late"]);
    expect(detectScheduleDrift(snapshot([session("completed")]), NOW, 15)).toEqual([]);
  });

  it("builds actionable deterministic notification copy", () => {
    const item = notificationCandidates(snapshot(), state().preferences)[1];
    expect(notificationCopy(item, snapshot())).toMatchObject({
      title: "Still working on Physics?",
      data: { kind: "session_missed", workSessionId: "session-1", deliveryId: item.id },
      actions: [
        { action: "start", title: "Start" },
        { action: "skip", title: "Skip" },
        { action: "move_later", title: "Move Later" },
        { action: "replan", title: "Replan" },
      ],
    });
  });

  it("reconciles deliveries after an action is applied and exactly undone", () => {
    const before = reconcileNotificationState(snapshot(), state(), NOW);
    const applied = reconcileNotificationState(snapshot([session("in_progress")]), before, NOW);
    expect(applied.deliveries.map((item) => item.kind)).toEqual(["session_running_late"]);
    const undone = reconcileNotificationState(snapshot(), applied, NOW);
    expect(undone.deliveries.map((item) => item.kind)).toEqual(["session_upcoming", "session_missed"]);
  });
});
