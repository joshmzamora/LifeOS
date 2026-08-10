import type { Event, LifeOSSnapshot, Task, WorkSession } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import {
  canInstallationSyncTimeZone,
  canRegisterPushInstallation,
  completeAuthoritativeMutationResponse,
  createDailyBriefing,
  DEFAULT_NOTIFICATION_PREFERENCES,
  detectPlanAttention,
  detectScheduleDrift,
  dueNotificationDeliveries,
  localDateKey,
  localDateTimeInstant,
  mergeNotificationAlarmResult,
  nextNotificationAlarm,
  NotificationAlarmRunGuard,
  notificationCandidates,
  notificationCopy,
  notificationDeliveryPolicy,
  normalizeStoredNotificationPreferences,
  isTestNotificationCoolingDown,
  processNotificationAlarm,
  queueTestNotification,
  reconcileNotificationState,
  releaseNotificationClaimsForProcessing,
  removePushInstallation,
  stampDueNotificationIssuance,
  upsertPushSubscription,
  type NotificationCoordinatorState,
  type NotificationPreferences,
  type StoredPushSubscription,
} from "./notification-coordinator";

const NOW = "2026-08-10T14:30:00.000Z";
const CANDIDATE_NOW = "2026-08-10T13:40:00.000Z";

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "task-1",
    title: "Physics",
    estimatedMinutes: 60,
    priority: "normal",
    schedulingType: "flexible",
    completed: false,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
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

function event(overrides: Partial<Event> = {}): Event {
  return {
    id: "event-1",
    title: "Lab",
    start: "2026-08-10T16:00:00.000Z",
    end: "2026-08-10T17:00:00.000Z",
    category: "school",
    schedulingType: "fixed",
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function snapshot(
  workSessions = [session()],
  overrides: Partial<LifeOSSnapshot> = {},
): LifeOSSnapshot {
  return {
    schemaVersion: 2,
    events: [],
    tasks: [task()],
    routines: [],
    workSessions,
    ...overrides,
  };
}

function preferences(overrides: Partial<NotificationPreferences> = {}): NotificationPreferences {
  return {
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    enabled: true,
    morningBriefingEnabled: false,
    eveningBriefingEnabled: false,
    ...overrides,
  };
}

function subscription(overrides: Partial<StoredPushSubscription> = {}): StoredPushSubscription {
  return {
    id: "subscription-1",
    installationId: "installation-1",
    endpoint: "https://push.example/subscription-1",
    expirationTime: null,
    keys: { p256dh: "p256dh", auth: "auth" },
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function state(overrides: Partial<NotificationCoordinatorState> = {}): NotificationCoordinatorState {
  return {
    preferences: preferences(),
    subscriptions: [],
    deliveries: [],
    health: { consecutiveFailures: 0 },
    ...overrides,
  };
}

describe("notification coordination and schedule drift", () => {
  it("migrates legacy enabled preferences without silently enabling new briefings", () => {
    expect(normalizeStoredNotificationPreferences({
      enabled: true,
      upcomingLeadMinutes: 10,
      driftGraceMinutes: 15,
    })).toMatchObject({
      enabled: true,
      timeZone: "UTC",
      morningBriefingEnabled: false,
      eveningBriefingEnabled: false,
    });
  });

  it("only lets a connected installation implicitly synchronize the workspace time zone", () => {
    const connected = state({ subscriptions: [subscription()] });

    expect(canInstallationSyncTimeZone(connected, "installation-1")).toBe(true);
    expect(canInstallationSyncTimeZone(connected, "disconnected-installation")).toBe(false);
    expect(canInstallationSyncTimeZone(connected, undefined)).toBe(false);
  });

  it("atomically disables coordination only when the final installation disconnects", () => {
    const first = subscription();
    const second = subscription({
      id: "subscription-2",
      installationId: "installation-2",
      endpoint: "https://push.example/subscription-2",
    });
    const oneRemaining = removePushInstallation(
      state({ subscriptions: [first, second] }),
      first.endpoint,
      first.installationId!,
    );
    expect(oneRemaining.subscriptions).toEqual([second]);
    expect(oneRemaining.preferences.enabled).toBe(true);

    const noneRemaining = removePushInstallation(oneRemaining, second.endpoint, second.installationId!);
    expect(noneRemaining.subscriptions).toEqual([]);
    expect(noneRemaining.preferences.enabled).toBe(false);
  });

  it("caps connected installations while still allowing endpoint replacement", () => {
    const subscriptions = Array.from({ length: 5 }, (_, index) => subscription({
      id: `subscription-${index}`,
      installationId: `installation-${index}`,
      endpoint: `https://push.example/subscription-${index}`,
    }));

    expect(canRegisterPushInstallation(subscriptions, "https://push.example/new", "installation-new")).toBe(false);
    expect(canRegisterPushInstallation(subscriptions, "https://push.example/replacement", "installation-3")).toBe(true);
    expect(canRegisterPushInstallation(subscriptions, subscriptions[2].endpoint, "another-id")).toBe(true);
  });

  it("rate-limits repeated test notifications without blocking later recovery checks", () => {
    const queued = queueTestNotification(state(), NOW, "cooldown");

    expect(isTestNotificationCoolingDown(queued, NOW)).toBe(true);
    expect(isTestNotificationCoolingDown(queued, "2026-08-10T14:31:02.000Z")).toBe(false);
  });

  it("creates deterministic upcoming and missed-session deliveries", () => {
    const candidates = notificationCandidates(snapshot(), state().preferences, CANDIDATE_NOW);
    expect(candidates.map((item) => [item.kind, item.scheduledFor])).toEqual([
      ["session_upcoming", "2026-08-10T13:50:00.000Z"],
      ["session_missed", "2026-08-10T14:15:00.000Z"],
    ]);
  });

  it("reconciles unsent reminders when notification timing preferences change", () => {
    const initial = reconcileNotificationState(snapshot(), state(), "2026-08-10T13:00:00.000Z");
    const changed = reconcileNotificationState(snapshot(), {
      ...initial,
      preferences: preferences({ upcomingLeadMinutes: 30, driftGraceMinutes: 30 }),
    }, "2026-08-10T13:01:00.000Z");

    expect(changed.deliveries.filter((item) => item.status === "pending").map((item) => [item.kind, item.scheduledFor])).toEqual([
      ["session_upcoming", "2026-08-10T13:30:00.000Z"],
      ["session_missed", "2026-08-10T14:30:00.000Z"],
    ]);
    expect(changed.deliveries.filter((item) => item.status === "cancelled")).toHaveLength(2);
  });

  it("does not flood a newly connected device with missed sessions from earlier local days", () => {
    const oldSession = session("planned", {
      plannedStart: "2026-08-09T14:00:00.000Z",
      plannedEnd: "2026-08-09T15:00:00.000Z",
    });

    expect(notificationCandidates(snapshot([oldSession]), preferences({ timeZone: "UTC" }), NOW)).toEqual([]);
  });
  it("keeps a fresh missed session actionable across the local midnight boundary", () => {
    const lateSession = session("planned", {
      plannedStart: "2026-08-09T23:55:00.000Z",
      plannedEnd: "2026-08-10T00:25:00.000Z",
      chunk: { index: 0, count: 1, plannedMinutes: 30 },
    });
    const candidates = notificationCandidates(
      snapshot([lateSession]),
      preferences({ timeZone: "UTC", driftGraceMinutes: 15 }),
      "2026-08-10T00:15:00.000Z",
    );

    expect(candidates.map((item) => item.kind)).toEqual(["session_missed"]);
    expect(candidates[0].scheduledFor).toBe("2026-08-10T00:10:00.000Z");
  });

  it("caps terminal history without discarding active future reminders", () => {
    const historical = Array.from({ length: 205 }, (_, index) => ({
      id: `history-${index}`,
      kind: "test" as const,
      scheduledFor: new Date(Date.parse(NOW) - index * 1_000).toISOString(),
      status: "sent" as const,
      sentAt: new Date(Date.parse(NOW) - index * 1_000).toISOString(),
    }));
    const reconciled = reconcileNotificationState(snapshot(), state({ deliveries: historical }), "2026-08-10T13:00:00.000Z");

    expect(reconciled.deliveries.filter((item) => item.status === "pending")).toHaveLength(2);
    expect(reconciled.deliveries.filter((item) => item.status !== "pending")).toHaveLength(200);
  });

  it("preserves sent delivery state while reconciling the current schedule", () => {
    const original = notificationCandidates(snapshot(), state().preferences, CANDIDATE_NOW);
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

  it("suppresses an overdue upcoming reminder when the missed reminder is also due", async () => {
    const initial = reconcileNotificationState(
      snapshot(),
      state({ subscriptions: [subscription()] }),
      "2026-08-10T13:40:00.000Z",
    );
    const sentKinds: string[] = [];
    const processed = await processNotificationAlarm({
      snapshot: snapshot(),
      state: initial,
      now: NOW,
      send: async (_subscription, payload) => {
        sentKinds.push(payload.data.kind);
      },
    });

    expect(sentKinds).toEqual(["session_missed"]);
    expect(processed.deliveries.find((item) => item.kind === "session_upcoming")).toMatchObject({
      status: "cancelled",
      error: "Authoritative LifeOS state changed before delivery.",
    });
    expect(processed.deliveries.find((item) => item.kind === "session_missed")).toMatchObject({
      status: "sent",
      attemptCount: 1,
      sentAt: NOW,
    });
  });

  it("cancels a queued reminder when the authoritative plan changes before its alarm", async () => {
    const initial = reconcileNotificationState(
      snapshot(),
      state({ subscriptions: [subscription()] }),
      "2026-08-10T13:40:00.000Z",
    );
    const oldUpcoming = initial.deliveries.find((item) => item.kind === "session_upcoming");
    const movedSnapshot = snapshot([session("planned", {
      plannedStart: "2026-08-10T18:00:00.000Z",
      plannedEnd: "2026-08-10T19:00:00.000Z",
      updatedAt: "2026-08-10T13:45:00.000Z",
      planFingerprint: "moved-plan",
    })]);
    let sendCount = 0;
    const processed = await processNotificationAlarm({
      snapshot: movedSnapshot,
      state: initial,
      now: "2026-08-10T13:50:00.000Z",
      send: async () => {
        sendCount += 1;
      },
    });

    expect(sendCount).toBe(0);
    expect(processed.deliveries.find((item) => item.id === oldUpcoming?.id)).toMatchObject({
      status: "cancelled",
      error: "Authoritative LifeOS state changed before delivery.",
    });
    expect(processed.deliveries.filter((item) => item.status === "pending").map((item) => item.scheduledFor)).toEqual([
      "2026-08-10T17:50:00.000Z",
      "2026-08-10T18:15:00.000Z",
    ]);
  });

  it("merges alarm outcomes without overwriting newer coordination state", async () => {
    const baseline = reconcileNotificationState(
      snapshot(),
      state({ revision: 1, subscriptions: [subscription()] }),
      "2026-08-10T13:40:00.000Z",
    );
    const processed = await processNotificationAlarm({
      snapshot: snapshot(),
      state: baseline,
      now: "2026-08-10T13:50:00.000Z",
      send: async () => undefined,
    });
    const testDelivery = queueTestNotification(state(), "2026-08-10T13:45:00.000Z", "newer-test").deliveries[0];
    const latest = {
      ...baseline,
      revision: 2,
      deliveries: [...baseline.deliveries, testDelivery],
    };

    const merged = mergeNotificationAlarmResult(baseline, processed, latest);
    expect(merged.revision).toBe(2);
    expect(merged.deliveries.find((item) => item.kind === "session_upcoming")?.status).toBe("sent");
    expect(merged.deliveries.find((item) => item.id === testDelivery.id)?.status).toBe("pending");

    const cancelledLatest = {
      ...latest,
      deliveries: latest.deliveries.map((item) => item.kind === "session_upcoming"
        ? { ...item, status: "cancelled" as const, cancellationReason: "state_changed" as const }
        : item),
    };
    expect(mergeNotificationAlarmResult(baseline, processed, cancelledLatest).deliveries
      .find((item) => item.kind === "session_upcoming")?.status).toBe("cancelled");
  });

  it("requeues an authoritative reminder when its installation rotates endpoints during an expired send", async () => {
    const alarmAt = "2026-08-10T13:50:00.000Z";
    const replacementAt = "2026-08-10T13:49:30.000Z";
    const original = subscription({
      id: "phone-subscription",
      installationId: "phone-installation",
      endpoint: "https://push.example/old-endpoint",
    });
    const reconciled = reconcileNotificationState(
      snapshot(),
      state({ revision: 1, subscriptions: [original] }),
      "2026-08-10T13:40:00.000Z",
    );
    const baseline = stampDueNotificationIssuance(reconciled, alarmAt);
    const processed = await processNotificationAlarm({
      snapshot: snapshot(),
      state: releaseNotificationClaimsForProcessing(baseline, alarmAt),
      now: alarmAt,
      send: async () => {
        throw Object.assign(new Error("The old endpoint expired."), { statusCode: 410 });
      },
    });
    expect(processed.subscriptions).toEqual([]);
    expect(processed.deliveries.find((item) => item.kind === "session_upcoming")?.status).toBe("failed");

    const replacement = subscription({
      ...original,
      endpoint: "https://push.example/new-endpoint",
      keys: { p256dh: "new-p256dh", auth: "new-auth" },
      updatedAt: replacementAt,
    });
    const latest: NotificationCoordinatorState = {
      ...baseline,
      revision: 2,
      subscriptions: upsertPushSubscription(baseline.subscriptions, replacement),
      reconciledAt: replacementAt,
    };
    const merged = mergeNotificationAlarmResult(baseline, processed, latest);
    expect(merged.subscriptions).toEqual([replacement]);
    expect(merged.deliveries.find((item) => item.kind === "session_upcoming")).toMatchObject({
      status: "pending",
      claimedAt: undefined,
      attemptCount: 1,
      nextAttemptAt: replacementAt,
      error: "Push subscription changed during delivery; retrying on the current endpoint.",
      deliveredSubscriptionIds: [],
    });

    const attemptedEndpoints: string[] = [];
    const retried = await processNotificationAlarm({
      snapshot: snapshot(),
      state: merged,
      now: "2026-08-10T13:50:01.000Z",
      send: async (current) => {
        attemptedEndpoints.push(current.endpoint);
      },
    });
    expect(attemptedEndpoints).toEqual([replacement.endpoint]);
    expect(retried.deliveries.find((item) => item.kind === "session_upcoming")).toMatchObject({
      status: "sent",
      attemptCount: 2,
      deliveredSubscriptionIds: [replacement.id],
    });
  });

  it("durably leases a due delivery without scheduling a concurrent second alarm", () => {
    const reconciled = reconcileNotificationState(
      snapshot(),
      state({ subscriptions: [subscription()] }),
      "2026-08-10T13:40:00.000Z",
    );
    const claimed = stampDueNotificationIssuance(reconciled, NOW);
    const missed = claimed.deliveries.find((item) => item.kind === "session_missed");

    expect(missed).toMatchObject({
      issuedAt: NOW,
      claimedAt: NOW,
      nextAttemptAt: "2026-08-10T14:40:00.000Z",
    });
    expect(nextNotificationAlarm(claimed)).toBe(Date.parse("2026-08-10T14:40:00.000Z"));
    expect(nextNotificationAlarm(releaseNotificationClaimsForProcessing(claimed, NOW))).toBe(Date.parse(NOW));
  });

  it("bounds each alarm batch and leaves excess due reminders pending", async () => {
    const deliveries = Array.from({ length: 10 }, (_, index) => ({
      id: `test:batch-${index}`,
      kind: "test" as const,
      scheduledFor: NOW,
      status: "pending" as const,
      attemptCount: 0,
    }));
    const current = state({ subscriptions: [subscription()], deliveries });
    const claimed = stampDueNotificationIssuance(current, NOW);

    expect(claimed.deliveries.filter((item) => item.claimedAt === NOW)).toHaveLength(8);
    const attempted: string[] = [];
    const processed = await processNotificationAlarm({
      snapshot: snapshot([], { tasks: [] }),
      state: releaseNotificationClaimsForProcessing(claimed, NOW),
      now: NOW,
      maxDeliveries: 8,
      send: async (_subscription, payload) => { attempted.push(payload.data.deliveryId); },
    });

    expect(attempted).toHaveLength(8);
    expect(processed.deliveries.filter((item) => item.status === "sent")).toHaveLength(8);
    expect(processed.deliveries.filter((item) => item.status === "pending")).toHaveLength(2);
    expect(nextNotificationAlarm(processed)).toBe(Date.parse(NOW));
  });

  it("detects missed starts and sessions running past plan", () => {
    expect(detectScheduleDrift(snapshot(), NOW, 15).map((item) => item.kind)).toEqual(["missed_start"]);
    expect(detectScheduleDrift(snapshot([session("in_progress", { plannedEnd: "2026-08-10T14:00:00.000Z" })]), NOW, 15).map((item) => item.kind)).toEqual(["running_late"]);
    expect(detectScheduleDrift(snapshot([session("completed")]), NOW, 15)).toEqual([]);
  });

  it("detects deterministic plan-attention issues and schedules one review notification", () => {
    const first = session("planned", {
      plannedStart: "2026-08-10T14:00:00.000Z",
      plannedEnd: "2026-08-10T15:00:00.000Z",
    });
    const second = session("planned", {
      id: "session-2",
      taskId: "task-2",
      plannedStart: "2026-08-10T14:30:00.000Z",
      plannedEnd: "2026-08-10T15:30:00.000Z",
      planningWindow: { start: "2026-08-10T12:00:00.000Z", end: "2026-08-10T22:00:00.000Z" },
    });
    const conflicted = snapshot([first, second], {
      tasks: [
        task({ due: "2026-08-10T14:45:00.000Z" }),
        task({ id: "task-2", title: "Chemistry" }),
      ],
      events: [event({ start: "2026-08-10T14:15:00.000Z", end: "2026-08-10T14:45:00.000Z" })],
    });

    const issues = detectPlanAttention(conflicted);
    expect(issues).toEqual(detectPlanAttention(conflicted));
    expect(new Set(issues.map((item) => item.kind))).toEqual(new Set([
      "deadline_violation",
      "fixed_conflict",
      "session_overlap",
    ]));
    const attention = notificationCandidates(conflicted, preferences(), NOW)
      .filter((item) => item.kind === "plan_attention");
    expect(attention).toHaveLength(1);
    expect(attention[0]).toMatchObject({
      workSessionId: "session-1",
      taskId: "task-1",
      scheduledFor: "2026-08-10T14:30:01.000Z",
    });
    expect(notificationCopy(attention[0], conflicted).actions).toEqual([{ action: "replan", title: "Replan" }]);
    expect(attention[0].id.length).toBeLessThan(128);
  });

  it("bounds today's briefing conflicts to the day its replan can affect", () => {
    const future = snapshot([
      session("planned", {
        plannedStart: "2026-08-17T14:00:00.000Z",
        plannedEnd: "2026-08-17T15:00:00.000Z",
      }),
      session("planned", {
        id: "session-2",
        taskId: "task-2",
        plannedStart: "2026-08-17T14:30:00.000Z",
        plannedEnd: "2026-08-17T15:30:00.000Z",
      }),
    ], { tasks: [task(), task({ id: "task-2", title: "Chemistry" })] });

    const briefing = createDailyBriefing(future, NOW, "UTC", "morning");
    expect(briefing.reasons.some((reason) => reason.includes("schedule conflict"))).toBe(false);
  });

  it("allows an at-start reminder briefly but suppresses a delayed starts-soon reminder", async () => {
    const initialAtStart = reconcileNotificationState(
      snapshot(),
      state({
        preferences: preferences({ upcomingLeadMinutes: 0 }),
        subscriptions: [subscription()],
      }),
      "2026-08-10T13:40:00.000Z",
    );
    const atStartPayloads: Array<ReturnType<typeof notificationCopy>> = [];
    await processNotificationAlarm({
      snapshot: snapshot(),
      state: initialAtStart,
      now: "2026-08-10T14:01:00.000Z",
      send: async (_subscription, payload) => { atStartPayloads.push(payload); },
    });
    expect(atStartPayloads.map((payload) => payload.data.kind)).toEqual(["session_upcoming"]);
    expect(atStartPayloads[0].title).toBe("Physics is ready when you are");

    const delayed = reconcileNotificationState(
      snapshot(),
      state({ subscriptions: [subscription()] }),
      "2026-08-10T13:40:00.000Z",
    );
    let delayedSendCount = 0;
    const processed = await processNotificationAlarm({
      snapshot: snapshot(),
      state: delayed,
      now: "2026-08-10T14:01:00.000Z",
      send: async () => { delayedSendCount += 1; },
    });
    expect(delayedSendCount).toBe(0);
    expect(processed.deliveries.find((item) => item.kind === "session_upcoming")).toMatchObject({
      status: "cancelled",
      cancellationReason: "state_changed",
    });
  });

  it("schedules briefings by local date across a daylight-saving boundary", () => {
    const chicago = preferences({
      timeZone: "America/Chicago",
      morningBriefingEnabled: true,
      eveningBriefingEnabled: true,
      morningBriefingTime: "07:30",
      eveningBriefingTime: "20:30",
    });
    const beforeSpringForward = "2026-03-08T11:00:00.000Z";

    expect(localDateKey(beforeSpringForward, chicago.timeZone)).toBe("2026-03-08");
    expect(localDateTimeInstant("2026-03-08", "07:30", chicago.timeZone)).toBe(Date.parse("2026-03-08T12:30:00.000Z"));
    expect(
      localDateTimeInstant("2026-03-09", "00:00", chicago.timeZone)
      - localDateTimeInstant("2026-03-08", "00:00", chicago.timeZone),
    ).toBe(23 * 60 * 60 * 1_000);

    const briefings = notificationCandidates(snapshot([], { tasks: [] }), chicago, beforeSpringForward)
      .filter((item) => item.kind === "morning_briefing" || item.kind === "evening_briefing");
    expect(briefings.map((item) => [item.kind, item.localDate, item.scheduledFor])).toEqual([
      ["morning_briefing", "2026-03-08", "2026-03-08T12:30:00.000Z"],
      ["evening_briefing", "2026-03-08", "2026-03-09T01:30:00.000Z"],
      ["morning_briefing", "2026-03-09", "2026-03-09T12:30:00.000Z"],
      ["evening_briefing", "2026-03-09", "2026-03-10T01:30:00.000Z"],
    ]);
  });

  it("resolves fall-back ambiguity and spring-forward nonexistent briefing times deterministically", () => {
    expect(localDateTimeInstant("2026-11-01", "01:30", "America/Chicago"))
      .toBe(Date.parse("2026-11-01T06:30:00.000Z"));
    expect(localDateTimeInstant("2026-03-08", "02:30", "America/Chicago"))
      .toBe(Date.parse("2026-03-08T08:30:00.000Z"));
  });

  it("reconciles briefing dates when the device travels across a local-day boundary", () => {
    const instant = "2026-08-10T02:00:00.000Z";
    const empty = snapshot([], { tasks: [] });
    const chicago = reconcileNotificationState(empty, state({
      preferences: preferences({
        timeZone: "America/Chicago",
        morningBriefingEnabled: true,
        eveningBriefingEnabled: true,
      }),
    }), instant);
    const tokyo = reconcileNotificationState(empty, {
      ...chicago,
      preferences: preferences({
        timeZone: "Asia/Tokyo",
        morningBriefingEnabled: true,
        eveningBriefingEnabled: true,
      }),
    }, instant);

    expect(tokyo.deliveries.filter((item) => item.status === "pending").every((item) =>
      item.localDate === "2026-08-10" || item.localDate === "2026-08-11")).toBe(true);
    expect(tokyo.deliveries.some((item) => item.status === "cancelled" && item.localDate === "2026-08-09")).toBe(true);
  });

  it("expires a late morning briefing at its freshness cutoff rather than local midnight", () => {
    const lateNow = "2026-08-10T13:29:00.000Z";
    const briefingPreferences = preferences({
      timeZone: "UTC",
      morningBriefingEnabled: true,
      morningBriefingTime: "07:30",
    });
    const item = notificationCandidates(
      snapshot([], { tasks: [] }),
      briefingPreferences,
      lateNow,
    ).find((candidate) => candidate.kind === "morning_briefing" && candidate.localDate === "2026-08-10");
    expect(item).toBeDefined();

    const payload = notificationCopy(item!, snapshot([], { tasks: [] }), briefingPreferences, lateNow);
    expect(payload.data.validUntil).toBe("2026-08-10T13:30:00.000Z");
    expect(notificationDeliveryPolicy("morning_briefing", (
      Date.parse(payload.data.validUntil) - Date.parse(lateNow)
    ) / 1_000)).toEqual({ ttlSeconds: 60, urgency: "normal" });

    const cutoffCandidates = notificationCandidates(
      snapshot([], { tasks: [] }),
      briefingPreferences,
      "2026-08-10T13:30:00.000Z",
    );
    expect(cutoffCandidates.some((candidate) =>
      candidate.kind === "morning_briefing" && candidate.localDate === "2026-08-10")).toBe(false);
  });

  it("builds repeatable morning and evening briefing facts from authoritative state", () => {
    const completed = session("completed", {
      id: "session-completed",
      plannedStart: "2026-08-10T12:00:00.000Z",
      plannedEnd: "2026-08-10T12:30:00.000Z",
      actual: {
        startedAt: "2026-08-10T12:00:00.000Z",
        completedAt: "2026-08-10T12:30:00.000Z",
        actualMinutes: 30,
      },
      chunk: { index: 0, count: 2, plannedMinutes: 30 },
    });
    const planned = session("planned", {
      id: "session-planned",
      chunk: { index: 1, count: 2, plannedMinutes: 60 },
    });
    const briefingSnapshot = snapshot([completed, planned], {
      tasks: [
        task({ estimatedMinutes: 180, due: "2026-08-10T22:00:00.000Z" }),
        task({
          id: "task-2",
          title: "Overdue reading",
          estimatedMinutes: 45,
          due: "2026-08-09T22:00:00.000Z",
        }),
      ],
      events: [event()],
    });

    const morning = createDailyBriefing(briefingSnapshot, NOW, "UTC", "morning");
    const repeated = createDailyBriefing(briefingSnapshot, NOW, "UTC", "morning");
    const evening = createDailyBriefing(briefingSnapshot, NOW, "UTC", "evening");

    expect(repeated).toEqual(morning);
    expect(morning).toMatchObject({
      period: "morning",
      localDate: "2026-08-10",
      timeZone: "UTC",
      plannedSessions: 2,
      fixedCommitments: 1,
      completedMinutes: 30,
      plannedMinutes: 90,
      remainingUnscheduledMinutes: 135,
      nextFixedCommitment: { title: "Lab", start: "2026-08-10T16:00:00.000Z" },
      replanAdvisable: true,
    });
    expect(morning.deadlinesAtRisk.map((item) => [item.title, item.remainingMinutes])).toEqual([
      ["Physics", 90],
      ["Overdue reading", 45],
    ]);
    expect(morning.carriedForward).toEqual([
      { taskId: "task-1", title: "Physics", remainingMinutes: 60 },
      { taskId: "task-2", title: "Overdue reading", remainingMinutes: 45 },
    ]);
    expect(morning.reasons).toEqual([
      "2 deadlines at risk",
      "2 unfinished items carried forward",
      "1 missed work session",
      "135 minutes of task effort still need a place",
    ]);
    expect(evening).toEqual({ ...morning, period: "evening" });
  });

  it("flags fully scheduled deadline violations and due tasks that still need an estimate", () => {
    const deadlineSnapshot = snapshot([
      session("planned", {
        plannedStart: "2026-08-11T10:00:00.000Z",
        plannedEnd: "2026-08-11T11:00:00.000Z",
      }),
    ], {
      tasks: [
        task({ due: "2026-08-11T09:00:00.000Z" }),
        task({
          id: "unestimated",
          title: "Call the dentist",
          due: "2026-08-11T18:00:00.000Z",
          estimatedMinutes: undefined,
        }),
      ],
    });

    const briefing = createDailyBriefing(deadlineSnapshot, NOW, "UTC", "evening");

    expect(briefing.deadlinesAtRisk).toEqual([
      {
        taskId: "task-1",
        title: "Physics",
        due: "2026-08-11T09:00:00.000Z",
        remainingMinutes: 60,
      },
      {
        taskId: "unestimated",
        title: "Call the dentist",
        due: "2026-08-11T18:00:00.000Z",
        remainingMinutes: 0,
        estimateMissing: true,
      },
    ]);
    expect(briefing.reasons).toContain("2 deadlines at risk");
  });

  it("uses the configured drift grace when generating briefing attention", () => {
    const briefingSnapshot = snapshot([session("planned", {
      plannedStart: "2026-08-10T14:00:00.000Z",
      plannedEnd: "2026-08-10T15:00:00.000Z",
    })], { tasks: [task({ due: undefined })] });

    expect(createDailyBriefing(briefingSnapshot, NOW, "UTC", "morning", 15).replanAdvisable).toBe(true);
    expect(createDailyBriefing(briefingSnapshot, NOW, "UTC", "morning", 60).replanAdvisable).toBe(false);
  });

  it("keeps the planned-effort baseline stable as a session completes or is skipped", () => {
    const futureSession = {
      plannedStart: "2026-08-10T18:00:00.000Z",
      plannedEnd: "2026-08-10T19:00:00.000Z",
    };
    const planned = createDailyBriefing(snapshot([
      session("planned", futureSession),
    ]), NOW, "UTC", "morning");
    const completed = createDailyBriefing(snapshot([
      session("completed", {
        ...futureSession,
        actual: {
          startedAt: "2026-08-10T13:30:00.000Z",
          completedAt: "2026-08-10T14:15:00.000Z",
          actualMinutes: 45,
        },
      }),
    ]), NOW, "UTC", "morning");
    const skipped = createDailyBriefing(snapshot([
      session("skipped", futureSession),
    ]), NOW, "UTC", "morning");

    expect([planned, completed, skipped].map((item) => ({
      plannedSessions: item.plannedSessions,
      plannedMinutes: item.plannedMinutes,
    }))).toEqual([
      { plannedSessions: 1, plannedMinutes: 60 },
      { plannedSessions: 1, plannedMinutes: 60 },
      { plannedSessions: 1, plannedMinutes: 60 },
    ]);
    expect(completed.completedMinutes).toBe(45);
    expect(skipped.completedMinutes).toBe(0);
    expect(skipped.remainingUnscheduledMinutes).toBe(60);
  });

  it("surfaces fully committed but missed work as carry-forward attention instead of plan clear", () => {
    const missedSnapshot = snapshot([session("planned", {
      plannedStart: "2026-08-10T12:00:00.000Z",
      plannedEnd: "2026-08-10T13:00:00.000Z",
    })], {
      tasks: [task({ due: "2026-08-11T22:00:00.000Z" })],
    });
    const briefing = createDailyBriefing(missedSnapshot, NOW, "UTC", "evening");

    expect(briefing.remainingUnscheduledMinutes).toBe(0);
    expect(briefing.carriedForward).toEqual([
      { taskId: "task-1", title: "Physics", remainingMinutes: 60 },
    ]);
    expect(briefing.replanAdvisable).toBe(true);
    expect(briefing.reasons).toEqual([
      "1 unfinished item carried forward",
      "1 missed work session",
    ]);

    const briefingPreferences = preferences({
      timeZone: "UTC",
      eveningBriefingEnabled: true,
      eveningBriefingTime: "20:30",
    });
    const eveningDelivery = notificationCandidates(
      missedSnapshot,
      briefingPreferences,
      "2026-08-10T20:30:00.000Z",
    ).find((item) => item.kind === "evening_briefing" && item.localDate === "2026-08-10");
    expect(eveningDelivery).toBeDefined();
    const eveningCopy = notificationCopy(
      eveningDelivery!,
      missedSnapshot,
      briefingPreferences,
      "2026-08-10T20:30:00.000Z",
    );
    expect(eveningCopy.body).toBe("0 minutes completed · 60 minutes of missed or overdue work need attention.");
    expect(eveningCopy.data.validUntil).toBe("2026-08-11T00:00:00.000Z");
  });

  it("builds actionable deterministic notification copy", () => {
    const item = notificationCandidates(snapshot(), state().preferences, CANDIDATE_NOW)[1];
    expect(notificationCopy(item, snapshot())).toMatchObject({
      title: "Still working on Physics?",
      data: { kind: "session_missed", workSessionId: "session-1", deliveryId: item.id },
      actions: [
        { action: "start", title: "Start" },
        { action: "replan", title: "Replan" },
        { action: "move_later", title: "Move Later" },
        { action: "skip", title: "Skip" },
      ],
    });
  });

  it("bounds user-authored text so Web Push payloads remain deliverable", () => {
    const longTitle = `Physics ${"assignment ".repeat(2_000)}`;
    const longSnapshot = snapshot([session()], { tasks: [task({ title: longTitle })] });
    const item = notificationCandidates(longSnapshot, state().preferences, CANDIDATE_NOW)[1];
    const payload = notificationCopy(item, longSnapshot);

    expect(Array.from(payload.title).length).toBeLessThanOrEqual(150);
    expect(new TextEncoder().encode(JSON.stringify(payload)).byteLength).toBeLessThan(4_096);
    expect(payload.title).toContain("…");
  });

  it("uses short-lived urgent delivery for time-sensitive execution prompts", () => {
    expect(notificationDeliveryPolicy("session_upcoming")).toEqual({ ttlSeconds: 900, urgency: "high" });
    expect(notificationDeliveryPolicy("session_upcoming", 30 * 60)).toEqual({ ttlSeconds: 1_800, urgency: "high" });
    expect(notificationDeliveryPolicy("session_missed")).toEqual({ ttlSeconds: 3_600, urgency: "high" });
    expect(notificationDeliveryPolicy("morning_briefing")).toEqual({ ttlSeconds: 21_600, urgency: "normal" });
  });

  it("prevents overlapping alarm executions while releasing the guard after completion", () => {
    const guard = new NotificationAlarmRunGuard();
    expect(guard.tryStart()).toBe(true);
    expect(guard.tryStart()).toBe(false);
    guard.finish();
    expect(guard.tryStart()).toBe(true);
  });

  it("preserves the exact Undo receipt when background reconciliation needs a durable retry", async () => {
    const response = Response.json({ status: "applied", changeSetId: "change-set-1" });
    const failedReconciliation = async () => { throw new Error("setAlarm failed"); };
    const failures: string[] = [];

    const degraded = await completeAuthoritativeMutationResponse(
      response,
      failedReconciliation,
      async (error) => { failures.push((error as Error).message); },
    );
    expect(degraded.headers.get("x-lifeos-background-coordination")).toBe("degraded");
    await expect(degraded.json()).resolves.toEqual({ status: "applied", changeSetId: "change-set-1" });
    expect(failures).toEqual(["setAlarm failed"]);

    const recovered = await completeAuthoritativeMutationResponse(
      Response.json({ status: "already_applied" }),
      async () => undefined,
    );
    expect(recovered.headers.has("x-lifeos-background-coordination")).toBe(false);
    await expect(recovered.json()).resolves.toEqual({ status: "already_applied" });
  });

  it("reconciles deliveries after an action is applied and exactly undone", () => {
    const beforeStart = "2026-08-10T13:40:00.000Z";
    const before = reconcileNotificationState(snapshot(), state(), beforeStart);
    const applied = reconcileNotificationState(snapshot([session("in_progress")]), before, beforeStart);
    expect(applied.deliveries.filter((item) => item.status === "pending").map((item) => item.kind)).toEqual([
      "session_running_late",
    ]);
    expect(applied.deliveries.filter((item) => item.status === "cancelled").map((item) => item.kind)).toEqual([
      "session_upcoming",
      "session_missed",
    ]);
    const undone = reconcileNotificationState(snapshot(), applied, beforeStart);
    expect(undone.deliveries.filter((item) => item.status === "pending").map((item) => item.kind)).toEqual([
      "session_upcoming",
      "session_missed",
    ]);
    expect(undone.deliveries.filter((item) => item.status === "cancelled").map((item) => item.kind)).toEqual([
      "session_running_late",
    ]);
  });

  it("reconciles multiple rapid plan changes without duplicate pending reminders", () => {
    const initial = reconcileNotificationState(snapshot(), state(), "2026-08-10T13:40:00.000Z");
    const sentUpcoming = initial.deliveries.find((item) => item.kind === "session_upcoming");
    expect(sentUpcoming).toBeDefined();
    initial.deliveries = initial.deliveries.map((item) => item.id === sentUpcoming?.id
      ? { ...item, status: "sent", sentAt: "2026-08-10T13:50:00.000Z" }
      : item);
    const firstMove = reconcileNotificationState(snapshot([session("planned", {
      plannedStart: "2026-08-10T18:00:00.000Z",
      plannedEnd: "2026-08-10T19:00:00.000Z",
      planFingerprint: "move-1",
    })]), initial, "2026-08-10T13:51:00.000Z");
    const secondMove = reconcileNotificationState(snapshot([session("planned", {
      plannedStart: "2026-08-10T20:00:00.000Z",
      plannedEnd: "2026-08-10T21:00:00.000Z",
      planFingerprint: "move-2",
    })]), firstMove, "2026-08-10T13:52:00.000Z");

    expect(secondMove.deliveries.filter((item) => item.status === "sent")).toHaveLength(1);
    expect(secondMove.deliveries.filter((item) => item.status === "pending").map((item) => [item.kind, item.scheduledFor])).toEqual([
      ["session_upcoming", "2026-08-10T19:50:00.000Z"],
      ["session_missed", "2026-08-10T20:15:00.000Z"],
    ]);
    expect(new Set(secondMove.deliveries.map((item) => item.id)).size).toBe(secondMove.deliveries.length);
  });

  it("retries transient failures with bounded backoff and eventually exhausts", async () => {
    let current = reconcileNotificationState(
      snapshot(),
      state({ subscriptions: [subscription()] }),
      "2026-08-10T13:40:00.000Z",
    );
    const attempts: string[] = [];
    const send = async () => {
      attempts.push("attempt");
      throw Object.assign(new Error("Push service unavailable."), { statusCode: 503 });
    };
    const alarmTimes = [
      "2026-08-10T14:30:00.000Z",
      "2026-08-10T14:31:00.000Z",
      "2026-08-10T14:36:00.000Z",
      "2026-08-10T14:51:00.000Z",
    ];
    const expectedNextAttempts = [
      "2026-08-10T14:31:00.000Z",
      "2026-08-10T14:36:00.000Z",
      "2026-08-10T14:51:00.000Z",
    ];

    for (let index = 0; index < alarmTimes.length; index += 1) {
      current = await processNotificationAlarm({ snapshot: snapshot(), state: current, now: alarmTimes[index], send });
      const missed = current.deliveries.find((item) => item.kind === "session_missed");
      if (index < expectedNextAttempts.length) {
        expect(missed).toMatchObject({
          status: "pending",
          attemptCount: index + 1,
          nextAttemptAt: expectedNextAttempts[index],
          error: "Push service unavailable.",
        });
      } else {
        expect(missed).toMatchObject({
          status: "failed",
          attemptCount: 4,
          failedAt: alarmTimes[index],
          error: "Push service unavailable.",
        });
        expect(missed?.nextAttemptAt).toBeUndefined();
      }
    }

    expect(attempts).toHaveLength(4);
    expect(current.health).toMatchObject({
      consecutiveFailures: 4,
      lastFailureAt: "2026-08-10T14:51:00.000Z",
      lastError: "Push service unavailable.",
    });
  });

  it("cleans up expired endpoints while delivering through a replacement subscription", async () => {
    const expired = subscription({
      id: "expired",
      endpoint: "https://push.example/expired",
      expirationTime: Date.parse(NOW) - 1,
    });
    const gone = subscription({ id: "gone", endpoint: "https://push.example/gone" });
    const replacement = subscription({ id: "replacement", endpoint: "https://push.example/replacement" });
    const initial = reconcileNotificationState(
      snapshot(),
      state({ subscriptions: [expired, gone, replacement] }),
      "2026-08-10T13:40:00.000Z",
    );
    const attempted: string[] = [];
    const processed = await processNotificationAlarm({
      snapshot: snapshot(),
      state: initial,
      now: NOW,
      send: async (item) => {
        attempted.push(item.endpoint);
        if (item.endpoint.endsWith("/gone")) {
          throw Object.assign(new Error("Subscription expired."), { statusCode: 410 });
        }
      },
    });

    expect(attempted).toEqual(["https://push.example/gone", "https://push.example/replacement"]);
    expect(processed.subscriptions.map((item) => item.endpoint)).toEqual(["https://push.example/replacement"]);
    expect(processed.deliveries.find((item) => item.kind === "session_missed")?.status).toBe("sent");
    expect(processed.health).toMatchObject({ consecutiveFailures: 0, lastSuccessAt: NOW });
  });

  it("replaces a rotated push endpoint for the same browser installation", () => {
    const original = subscription({
      id: "stable-subscription",
      installationId: "phone-installation",
      endpoint: "https://push.example/old-endpoint",
      createdAt: "2026-08-01T12:00:00.000Z",
    });
    const unrelated = subscription({
      id: "tablet-subscription",
      installationId: "tablet-installation",
      endpoint: "https://push.example/tablet",
    });
    const replacement = subscription({
      id: "stable-subscription",
      installationId: "phone-installation",
      endpoint: "https://push.example/new-endpoint",
      createdAt: original.createdAt,
      updatedAt: NOW,
    });

    const result = upsertPushSubscription([original, unrelated], replacement);
    expect(result).toEqual([unrelated, replacement]);
    expect(result.some((item) => item.endpoint === original.endpoint)).toBe(false);
  });

  it("retries only the subscription that had a transient network failure", async () => {
    const first = subscription({ id: "first", endpoint: "https://push.example/first" });
    const second = subscription({ id: "second", endpoint: "https://push.example/second" });
    const initial = reconcileNotificationState(
      snapshot(),
      state({ subscriptions: [first, second], health: { consecutiveFailures: 2, lastError: "Old failure" } }),
      "2026-08-10T13:40:00.000Z",
    );
    const attempted: string[] = [];
    const issuedAtValues: string[] = [];
    const partiallyDelivered = await processNotificationAlarm({
      snapshot: snapshot(),
      state: initial,
      now: NOW,
      send: async (item, payload) => {
        attempted.push(item.id);
        issuedAtValues.push(payload.data.notificationIssuedAt);
        if (item.id === "first") throw Object.assign(new Error("Temporary network failure."), { statusCode: 503 });
      },
    });

    expect(partiallyDelivered.deliveries.find((item) => item.kind === "session_missed")).toMatchObject({
      status: "pending",
      attemptCount: 1,
      nextAttemptAt: "2026-08-10T14:31:00.000Z",
      deliveredSubscriptionIds: ["second"],
    });
    expect(partiallyDelivered.health).toMatchObject({
      consecutiveFailures: 3,
      lastFailureAt: NOW,
      lastError: "Temporary network failure.",
    });

    const recovered = await processNotificationAlarm({
      snapshot: snapshot(),
      state: partiallyDelivered,
      now: "2026-08-10T14:31:00.000Z",
      send: async (item, payload) => {
        attempted.push(item.id);
        issuedAtValues.push(payload.data.notificationIssuedAt);
      },
    });
    expect(attempted).toEqual(["first", "second", "first"]);
    expect(issuedAtValues).toEqual([NOW, NOW, NOW]);
    expect(recovered.deliveries.find((item) => item.kind === "session_missed")).toMatchObject({
      status: "sent",
      attemptCount: 2,
      deliveredSubscriptionIds: ["first", "second"],
    });
    expect(recovered.subscriptions).toHaveLength(2);
    expect(recovered.health).toMatchObject({
      consecutiveFailures: 0,
      lastSuccessAt: "2026-08-10T14:31:00.000Z",
    });
    expect(recovered.health.lastError).toBeUndefined();
  });

  it("is idempotent when the same alarm is delivered more than once", async () => {
    const initial = reconcileNotificationState(
      snapshot(),
      state({ subscriptions: [subscription()] }),
      "2026-08-10T13:40:00.000Z",
    );
    let sendCount = 0;
    const send = async () => {
      sendCount += 1;
    };
    const first = await processNotificationAlarm({ snapshot: snapshot(), state: initial, now: NOW, send });
    const duplicate = await processNotificationAlarm({ snapshot: snapshot(), state: first, now: NOW, send });

    expect(sendCount).toBe(1);
    expect(duplicate.deliveries).toEqual(first.deliveries);
    expect(duplicate.health.lastSuccessAt).toBe(NOW);
  });

  it("queues one deterministic test notification and preserves it through alarm reconciliation", async () => {
    const queuedAt = "2026-08-10T13:00:00.000Z";
    const once = queueTestNotification(state({ subscriptions: [subscription()] }), queuedAt, "settings-check");
    const replaced = queueTestNotification(once, queuedAt, "settings-check");
    expect(replaced.deliveries).toHaveLength(1);
    expect(replaced.deliveries[0]).toMatchObject({
      id: "test:settings-check",
      kind: "test",
      status: "pending",
      scheduledFor: "2026-08-10T13:00:01.000Z",
    });
    expect(nextNotificationAlarm(replaced)).toBe(Date.parse("2026-08-10T13:00:01.000Z"));

    const payloads: Array<ReturnType<typeof notificationCopy>> = [];
    const processed = await processNotificationAlarm({
      snapshot: snapshot(),
      state: replaced,
      now: "2026-08-10T13:00:01.000Z",
      send: async (_item, payload) => {
        payloads.push(payload);
      },
    });
    expect(payloads).toHaveLength(1);
    expect(payloads[0]).toMatchObject({
      title: "LifeOS is watching your plan",
      data: { kind: "test", deliveryId: "test:settings-check" },
      actions: [],
    });
    expect(processed.deliveries.find((item) => item.id === "test:settings-check")?.status).toBe("sent");
  });
});