import {
  completedWorkSessionMinutes,
  plannedWorkSessionMinutes,
  taskEffortSummary,
  type LifeOSSnapshot,
} from "@lifeos/core";
import { eventOccurrencesInWindow, eventOverlapsWindow } from "@lifeos/scheduler";
import {
  notificationActionHandoffUrl,
  notificationActionsForKind,
  workSessionNotificationVersion,
  type NotificationActionButton,
} from "./notification-actions";

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const DELIVERY_RETENTION_MS = 14 * DAY_MS;
const MAX_DELIVERY_ATTEMPTS = 4;
const MAX_DELIVERIES_PER_ALARM = 8;
const RETRY_DELAYS_MS = [MINUTE_MS, 5 * MINUTE_MS, 15 * MINUTE_MS] as const;
const AT_START_DELIVERY_GRACE_MINUTES = 5;
const DELIVERY_CLAIM_LEASE_MS = 10 * MINUTE_MS;
const BRIEFING_MAX_LATE_MINUTES = {
  morning_briefing: 360,
  evening_briefing: 240,
} as const;
const CLOCK_PATTERN = /^(\d{2}):(\d{2})$/;
export const MAX_PUSH_INSTALLATIONS = 5;
export const TEST_NOTIFICATION_COOLDOWN_MS = MINUTE_MS;

export interface StoredPushSubscription {
  id: string;
  installationId?: string;
  endpoint: string;
  expirationTime: number | null;
  keys: { p256dh: string; auth: string };
  createdAt: string;
  updatedAt: string;
  userAgent?: string;
}

export interface NotificationPreferences {
  enabled: boolean;
  upcomingLeadMinutes: number;
  driftGraceMinutes: number;
  timeZone: string;
  morningBriefingEnabled: boolean;
  morningBriefingTime: string;
  eveningBriefingEnabled: boolean;
  eveningBriefingTime: string;
}

export type NotificationKind =
  | "session_upcoming"
  | "session_missed"
  | "session_running_late"
  | "plan_attention"
  | "morning_briefing"
  | "evening_briefing"
  | "test";

export function notificationDeliveryPolicy(kind: NotificationKind, validForSeconds?: number): {
  ttlSeconds: number;
  urgency: "normal" | "high";
} {
  const boundedValidity = typeof validForSeconds === "number" && Number.isFinite(validForSeconds)
    ? Math.max(0, Math.ceil(validForSeconds))
    : undefined;
  if (kind === "session_upcoming") return {
    ttlSeconds: boundedValidity ?? 15 * 60,
    urgency: "high",
  };
  if (kind === "session_missed" || kind === "session_running_late") {
    return { ttlSeconds: Math.min(60 * 60, boundedValidity ?? Number.POSITIVE_INFINITY), urgency: "high" };
  }
  if (kind === "test") return {
    ttlSeconds: Math.min(5 * 60, boundedValidity ?? Number.POSITIVE_INFINITY),
    urgency: "high",
  };
  return {
    ttlSeconds: Math.min(6 * 60 * 60, boundedValidity ?? Number.POSITIVE_INFINITY),
    urgency: "normal",
  };
}
export type NotificationDeliveryStatus = "pending" | "sent" | "failed" | "cancelled";

export interface NotificationDelivery {
  id: string;
  kind: NotificationKind;
  workSessionId?: string;
  taskId?: string;
  localDate?: string;
  scheduledFor: string;
  issuedAt?: string;
  claimedAt?: string;
  status: NotificationDeliveryStatus;
  attemptCount?: number;
  nextAttemptAt?: string;
  lastAttemptAt?: string;
  sentAt?: string;
  failedAt?: string;
  cancelledAt?: string;
  cancellationReason?: "state_changed" | "superseded";
  error?: string;
  deliveredSubscriptionIds?: string[];
}

export interface NotificationHealth {
  lastAttemptAt?: string;
  lastSuccessAt?: string;
  lastFailureAt?: string;
  lastError?: string;
  consecutiveFailures: number;
  nextAlarmAt?: string;
}

export class NotificationAlarmRunGuard {
  private running = false;

  tryStart(): boolean {
    if (this.running) return false;
    this.running = true;
    return true;
  }

  finish(): void {
    this.running = false;
  }
}

export async function completeAuthoritativeMutationResponse(
  response: Response,
  reconcile: () => Promise<unknown>,
  onReconciliationFailure: (error: unknown) => Promise<unknown> = async () => undefined,
): Promise<Response> {
  if (response.ok) {
    try {
      await reconcile();
    } catch (error) {
      try {
        await onReconciliationFailure(error);
      } catch {
        // The authoritative mutation receipt and exact Undo identity must never be lost.
      }
      response.headers.set("x-lifeos-background-coordination", "degraded");
    }
  }
  return response;
}

export interface NotificationCoordinatorState {
  revision?: number;
  preferences: NotificationPreferences;
  subscriptions: StoredPushSubscription[];
  deliveries: NotificationDelivery[];
  health: NotificationHealth;
  reconciledAt?: string;
}

export function upsertPushSubscription(
  subscriptions: StoredPushSubscription[],
  subscription: StoredPushSubscription,
): StoredPushSubscription[] {
  return [
    ...subscriptions.filter((item) =>
      item.endpoint !== subscription.endpoint &&
      (!subscription.installationId || item.installationId !== subscription.installationId)),
    subscription,
  ];
}

export function canRegisterPushInstallation(
  subscriptions: StoredPushSubscription[],
  endpoint: string,
  installationId: string | undefined,
): boolean {
  return subscriptions.length < MAX_PUSH_INSTALLATIONS || subscriptions.some((item) =>
    item.endpoint === endpoint || Boolean(installationId && item.installationId === installationId));
}

export function removePushInstallation(
  state: NotificationCoordinatorState,
  endpoint: string,
  installationId: string,
): NotificationCoordinatorState {
  const subscriptions = state.subscriptions.filter((item) =>
    item.endpoint !== endpoint && (!installationId || item.installationId !== installationId));
  return {
    ...state,
    subscriptions,
    preferences: subscriptions.length === 0
      ? { ...state.preferences, enabled: false }
      : state.preferences,
  };
}

export function canInstallationSyncTimeZone(
  state: NotificationCoordinatorState,
  installationId: string | undefined,
): boolean {
  return Boolean(installationId && state.subscriptions.some((item) => item.installationId === installationId));
}

function sameDelivery(left: NotificationDelivery, right: NotificationDelivery): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function mergeNotificationAlarmResult(
  baseline: NotificationCoordinatorState,
  processed: NotificationCoordinatorState,
  latest: NotificationCoordinatorState,
): NotificationCoordinatorState {
  const baselineDeliveries = new Map(baseline.deliveries.map((item) => [item.id, item]));
  const processedDeliveries = new Map(processed.deliveries.map((item) => [item.id, item]));
  const rotatedSubscriptions = latest.subscriptions.filter((current) =>
    baseline.subscriptions.some((before) =>
      before.endpoint !== current.endpoint &&
      (before.id === current.id || Boolean(current.installationId && before.installationId === current.installationId))));
  const deliveries = latest.deliveries.map((current): NotificationDelivery => {
    const before = baselineDeliveries.get(current.id);
    const after = processedDeliveries.get(current.id);
    if (!before || !after || !sameDelivery(current, before)) return current;
    const deliveredSubscriptionIds = new Set(after.deliveredSubscriptionIds ?? []);
    const replacementStillNeedsDelivery = rotatedSubscriptions.some((replacement) =>
      !deliveredSubscriptionIds.has(replacement.id));
    if (
      replacementStillNeedsDelivery &&
      (after.status === "sent" || after.status === "failed") &&
      current.status === "pending"
    ) {
      return {
        ...current,
        issuedAt: after.issuedAt ?? current.issuedAt,
        claimedAt: undefined,
        status: "pending",
        attemptCount: after.attemptCount,
        lastAttemptAt: after.lastAttemptAt,
        nextAttemptAt: latest.reconciledAt ?? after.lastAttemptAt ?? current.scheduledFor,
        sentAt: undefined,
        failedAt: undefined,
        error: "Push subscription changed during delivery; retrying on the current endpoint.",
        deliveredSubscriptionIds: [...deliveredSubscriptionIds].sort(),
      };
    }
    return after;
  });

  const removedSubscriptions = baseline.subscriptions.filter((before) =>
    !processed.subscriptions.some((after) => after.id === before.id && after.endpoint === before.endpoint));
  const subscriptions = latest.subscriptions.filter((current) =>
    !removedSubscriptions.some((removed) => removed.id === current.id && removed.endpoint === current.endpoint));

  const processedAttemptAt = Date.parse(processed.health.lastAttemptAt ?? "");
  const latestAttemptAt = Date.parse(latest.health.lastAttemptAt ?? "");
  const health = Number.isFinite(processedAttemptAt)
    && (!Number.isFinite(latestAttemptAt) || processedAttemptAt >= latestAttemptAt)
    ? { ...latest.health, ...processed.health }
    : latest.health;

  return { ...latest, subscriptions, deliveries, health };
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  enabled: false,
  upcomingLeadMinutes: 10,
  driftGraceMinutes: 15,
  timeZone: "UTC",
  morningBriefingEnabled: true,
  morningBriefingTime: "07:30",
  eveningBriefingEnabled: true,
  eveningBriefingTime: "20:30",
};

export const EMPTY_NOTIFICATION_COORDINATOR_STATE: NotificationCoordinatorState = {
  revision: 0,
  preferences: DEFAULT_NOTIFICATION_PREFERENCES,
  subscriptions: [],
  deliveries: [],
  health: { consecutiveFailures: 0 },
};

export interface ScheduleDriftSignal {
  id: string;
  kind: "missed_start" | "running_late";
  workSessionId: string;
  taskId: string;
  detectedAt: string;
  message: string;
}

export interface PlanAttentionIssue {
  id: string;
  kind: "fixed_conflict" | "session_overlap" | "deadline_violation";
  workSessionId: string;
  taskId: string;
  message: string;
}

export interface DailyBriefing {
  period: "morning" | "evening";
  localDate: string;
  timeZone: string;
  generatedAt: string;
  /** The day's preserved schedule baseline. Completed and skipped sessions remain part of this count. */
  plannedSessions: number;
  fixedCommitments: number;
  completedMinutes: number;
  /** Planned duration for every non-cancelled session originally placed on this local day. */
  plannedMinutes: number;
  remainingUnscheduledMinutes: number;
  deadlinesAtRisk: Array<{
    taskId: string;
    title: string;
    due: string;
    remainingMinutes: number;
    estimateMissing?: boolean;
  }>;
  carriedForward: Array<{ taskId: string; title: string; remainingMinutes: number }>;
  nextFixedCommitment?: { title: string; start: string };
  replanAdvisable: boolean;
  reasons: string[];
}

export interface PushSendFailure {
  statusCode?: number;
  message: string;
}

export interface ProcessNotificationAlarmOptions {
  snapshot: LifeOSSnapshot;
  state: NotificationCoordinatorState;
  now: string;
  maxDeliveries?: number;
  send(subscription: StoredPushSubscription, payload: ReturnType<typeof notificationCopy>): Promise<void>;
}

function validTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(0);
    return true;
  } catch {
    return false;
  }
}

function validClock(value: string): boolean {
  const match = CLOCK_PATTERN.exec(value);
  return Boolean(match && Number(match[1]) <= 23 && Number(match[2]) <= 59);
}

export function normalizeNotificationPreferences(
  value: unknown,
  fallback: NotificationPreferences = DEFAULT_NOTIFICATION_PREFERENCES,
): NotificationPreferences {
  const input = value && typeof value === "object" ? value as Partial<NotificationPreferences> : {};
  const clamp = (candidate: unknown, prior: number, minimum: number, maximum: number) =>
    typeof candidate === "number" && Number.isFinite(candidate)
      ? Math.min(maximum, Math.max(minimum, Math.round(candidate)))
      : prior;
  return {
    enabled: input.enabled === undefined ? fallback.enabled : input.enabled === true,
    upcomingLeadMinutes: clamp(input.upcomingLeadMinutes, fallback.upcomingLeadMinutes, 0, 120),
    driftGraceMinutes: clamp(input.driftGraceMinutes, fallback.driftGraceMinutes, 5, 180),
    timeZone: typeof input.timeZone === "string" && validTimeZone(input.timeZone) ? input.timeZone : fallback.timeZone,
    morningBriefingEnabled: input.morningBriefingEnabled === undefined
      ? fallback.morningBriefingEnabled
      : input.morningBriefingEnabled === true,
    morningBriefingTime: typeof input.morningBriefingTime === "string" && validClock(input.morningBriefingTime)
      ? input.morningBriefingTime
      : fallback.morningBriefingTime,
    eveningBriefingEnabled: input.eveningBriefingEnabled === undefined
      ? fallback.eveningBriefingEnabled
      : input.eveningBriefingEnabled === true,
    eveningBriefingTime: typeof input.eveningBriefingTime === "string" && validClock(input.eveningBriefingTime)
      ? input.eveningBriefingTime
      : fallback.eveningBriefingTime,
  };
}

export function normalizeStoredNotificationPreferences(value: unknown): NotificationPreferences {
  const input = value && typeof value === "object" ? value as Partial<NotificationPreferences> : {};
  return normalizeNotificationPreferences(input, {
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    morningBriefingEnabled: false,
    eveningBriefingEnabled: false,
  });
}

function zonedParts(instant: number, timeZone: string): Record<string, number> {
  const parts: Record<string, number> = {};
  for (const part of new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(instant))) {
    if (part.type !== "literal") parts[part.type] = Number(part.value);
  }
  return parts;
}

export function localDateKey(instant: string | number, timeZone: string): string {
  const value = typeof instant === "number" ? instant : Date.parse(instant);
  if (!Number.isFinite(value) || !validTimeZone(timeZone)) throw new RangeError("A valid instant and IANA time zone are required.");
  const parts = zonedParts(value, timeZone);
  return `${String(parts.year).padStart(4, "0")}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

function addLocalDays(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

export function localDateTimeInstant(dateKey: string, clock: string, timeZone: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !validClock(clock) || !validTimeZone(timeZone)) {
    throw new RangeError("A valid local date, time, and IANA time zone are required.");
  }
  const [year, month, day] = dateKey.split("-").map(Number);
  const [hour, minute] = clock.split(":").map(Number);
  const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute);
  let candidate = targetAsUtc;
  for (let iteration = 0; iteration < 3; iteration += 1) {
    const parts = zonedParts(candidate, timeZone);
    const representedAsUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second ?? 0);
    candidate += targetAsUtc - representedAsUtc;
  }
  return candidate;
}

function localDayBounds(dateKey: string, timeZone: string): { start: number; end: number } {
  return {
    start: localDateTimeInstant(dateKey, "00:00", timeZone),
    end: localDateTimeInstant(addLocalDays(dateKey, 1), "00:00", timeZone),
  };
}

export function detectScheduleDrift(
  snapshot: LifeOSSnapshot,
  now: string,
  graceMinutes = DEFAULT_NOTIFICATION_PREFERENCES.driftGraceMinutes,
): ScheduleDriftSignal[] {
  const nowMs = Date.parse(now);
  if (!Number.isFinite(nowMs)) return [];
  const signals: ScheduleDriftSignal[] = [];
  for (const session of snapshot.workSessions) {
    const start = Date.parse(session.plannedStart);
    const end = Date.parse(session.plannedEnd);
    const grace = Math.max(0, graceMinutes) * MINUTE_MS;
    if (session.status === "planned" && nowMs > start + grace) signals.push({
      id: `missed_start:${session.id}:${session.plannedStart}`,
      kind: "missed_start",
      workSessionId: session.id,
      taskId: session.taskId,
      detectedAt: now,
      message: "This work session has not started and the schedule may need attention.",
    });
    if (session.status === "in_progress" && nowMs > end + grace) signals.push({
      id: `running_late:${session.id}:${session.plannedEnd}`,
      kind: "running_late",
      workSessionId: session.id,
      taskId: session.taskId,
      detectedAt: now,
      message: "This work session is running beyond its planned end.",
    });
  }
  return signals;
}

export function detectPlanAttention(snapshot: LifeOSSnapshot): PlanAttentionIssue[] {
  const planned = snapshot.workSessions
    .filter((session) => session.status === "planned")
    .sort((left, right) => left.plannedStart.localeCompare(right.plannedStart) || left.id.localeCompare(right.id));
  const tasks = new Map(snapshot.tasks.map((task) => [task.id, task]));
  const issues: PlanAttentionIssue[] = [];
  for (let index = 0; index < planned.length; index += 1) {
    const session = planned[index];
    const task = tasks.get(session.taskId);
    if (task?.due && Date.parse(session.plannedEnd) > Date.parse(task.due)) issues.push({
      id: `deadline:${session.id}:${task.due}`,
      kind: "deadline_violation",
      workSessionId: session.id,
      taskId: session.taskId,
      message: `${task.title} is scheduled after its deadline.`,
    });
    const timeZone = session.timeZone ?? "UTC";
    if (snapshot.events.some((event) => event.schedulingType === "fixed" && eventOverlapsWindow(
      event,
      { start: session.plannedStart, end: session.plannedEnd },
      timeZone,
    ))) issues.push({
      id: `fixed:${session.id}:${session.plannedStart}:${session.plannedEnd}`,
      kind: "fixed_conflict",
      workSessionId: session.id,
      taskId: session.taskId,
      message: `${task?.title ?? "Scheduled work"} conflicts with a fixed commitment.`,
    });
    for (let otherIndex = index + 1; otherIndex < planned.length; otherIndex += 1) {
      const other = planned[otherIndex];
      if (Date.parse(other.plannedStart) >= Date.parse(session.plannedEnd)) break;
      if (Date.parse(other.plannedEnd) > Date.parse(session.plannedStart)) issues.push({
        id: `overlap:${session.id}:${other.id}:${session.plannedStart}:${other.plannedStart}`,
        kind: "session_overlap",
        workSessionId: session.id,
        taskId: session.taskId,
        message: `${task?.title ?? "Scheduled work"} overlaps another work session.`,
      });
    }
  }
  return issues;
}

export function createDailyBriefing(
  snapshot: LifeOSSnapshot,
  now: string,
  timeZone: string,
  period: DailyBriefing["period"],
  driftGraceMinutes = DEFAULT_NOTIFICATION_PREFERENCES.driftGraceMinutes,
): DailyBriefing {
  const nowMs = Date.parse(now);
  const date = localDateKey(nowMs, timeZone);
  const bounds = localDayBounds(date, timeZone);
  const riskHorizonEnd = localDayBounds(addLocalDays(date, 1), timeZone).end;
  const sessions = snapshot.workSessions.filter((session) => {
    const start = Date.parse(session.plannedStart);
    return start >= bounds.start && start < bounds.end && session.status !== "cancelled";
  });
  const fixedEvents = snapshot.events.filter((event) => event.schedulingType === "fixed" && eventOverlapsWindow(
    event,
    { start: new Date(bounds.start).toISOString(), end: new Date(bounds.end).toISOString() },
    timeZone,
  ));
  const nextFixed = fixedEvents
    .flatMap((event) => eventOccurrencesInWindow(
      event,
      { start: new Date(bounds.start).toISOString(), end: new Date(bounds.end).toISOString() },
      timeZone,
    ).map((occurrence) => ({ title: event.title, start: occurrence.start })))
    .filter((occurrence) => Date.parse(occurrence.start) >= nowMs)
    .sort((left, right) => left.start.localeCompare(right.start))[0];
  const deadlinesAtRisk = snapshot.tasks.flatMap((task) => {
    if (task.completed || !task.due || Date.parse(task.due) > riskHorizonEnd) return [];
    const effort = taskEffortSummary(task, snapshot.workSessions);
    if (task.estimatedMinutes === undefined || task.estimatedMinutes <= 0) {
      return [{
        taskId: task.id,
        title: task.title,
        due: task.due,
        remainingMinutes: 0,
        estimateMissing: true,
      }];
    }
    const scheduledAfterDeadline = snapshot.workSessions.some((session) =>
      session.taskId === task.id
      && (session.status === "planned" || session.status === "in_progress")
      && Date.parse(session.plannedEnd) > Date.parse(task.due!));
    const remaining = scheduledAfterDeadline
      ? Math.max(effort.remainingUnscheduledMinutes, effort.estimatedMinutes - effort.completedMinutes)
      : effort.remainingUnscheduledMinutes;
    return remaining > 0 ? [{ taskId: task.id, title: task.title, due: task.due, remainingMinutes: remaining }] : [];
  });
  const drift = detectScheduleDrift(snapshot, now, driftGraceMinutes);
  const missed = drift.filter((signal) => signal.kind === "missed_start");
  const missedSessionIds = new Set(missed.map((signal) => signal.workSessionId));
  const missedMinutesByTask = new Map<string, number>();
  for (const session of snapshot.workSessions) {
    if (!missedSessionIds.has(session.id)) continue;
    missedMinutesByTask.set(
      session.taskId,
      (missedMinutesByTask.get(session.taskId) ?? 0) + plannedWorkSessionMinutes(session),
    );
  }
  const carriedForward = snapshot.tasks.flatMap((task) => {
    if (task.completed) return [];
    const effort = taskEffortSummary(task, snapshot.workSessions);
    const missedMinutes = missedMinutesByTask.get(task.id) ?? 0;
    const overdue = Boolean(task.due && Date.parse(task.due) < bounds.start);
    if (!overdue && missedMinutes === 0) return [];
    const outstandingMinutes = effort.estimatedMinutes > 0
      ? Math.max(0, effort.estimatedMinutes - effort.completedMinutes)
      : missedMinutes;
    const remainingMinutes = overdue
      ? outstandingMinutes
      : Math.min(outstandingMinutes, missedMinutes);
    return remainingMinutes > 0 ? [{ taskId: task.id, title: task.title, remainingMinutes }] : [];
  });
  const completedMinutes = snapshot.workSessions
    .filter((session) => {
      if (session.status !== "completed") return false;
      const completedAt = Date.parse(session.actual?.completedAt ?? session.actual?.startedAt ?? session.plannedStart);
      return completedAt >= bounds.start && completedAt < bounds.end;
    })
    .reduce((total, session) => total + completedWorkSessionMinutes(session), 0);
  const plannedMinutes = sessions.reduce((total, session) => total + plannedWorkSessionMinutes(session), 0);
  const remainingUnscheduledMinutes = snapshot.tasks
    .filter((task) => !task.completed)
    .reduce((total, task) => total + taskEffortSummary(task, snapshot.workSessions).remainingUnscheduledMinutes, 0);
  const issues = detectPlanAttention(snapshot).filter((issue) => {
    const affected = snapshot.workSessions.find((session) => session.id === issue.workSessionId);
    const start = Date.parse(affected?.plannedStart ?? "");
    return start >= bounds.start && start < bounds.end;
  });
  const reasons = [
    ...(deadlinesAtRisk.length > 0 ? [`${deadlinesAtRisk.length} deadline${deadlinesAtRisk.length === 1 ? "" : "s"} at risk`] : []),
    ...(carriedForward.length > 0 ? [`${carriedForward.length} unfinished item${carriedForward.length === 1 ? "" : "s"} carried forward`] : []),
    ...(issues.length > 0 ? [`${issues.length} schedule conflict${issues.length === 1 ? "" : "s"}`] : []),
    ...(missed.length > 0 ? [`${missed.length} missed work session${missed.length === 1 ? "" : "s"}`] : []),
    ...(remainingUnscheduledMinutes > 0 ? [`${remainingUnscheduledMinutes} minutes of task effort still need a place`] : []),
  ];
  return {
    period,
    localDate: date,
    timeZone,
    generatedAt: now,
    plannedSessions: sessions.length,
    fixedCommitments: fixedEvents.length,
    completedMinutes,
    plannedMinutes,
    remainingUnscheduledMinutes,
    deadlinesAtRisk,
    carriedForward,
    ...(nextFixed ? { nextFixedCommitment: nextFixed } : {}),
    replanAdvisable: reasons.length > 0,
    reasons,
  };
}

function delivery(
  kind: NotificationKind,
  scheduledFor: number,
  detail: Partial<Pick<NotificationDelivery, "workSessionId" | "taskId" | "localDate">> = {},
  identity = "",
): NotificationDelivery {
  return {
    id: [kind, detail.workSessionId, detail.localDate, identity].filter(Boolean).join(":"),
    kind,
    ...detail,
    scheduledFor: new Date(scheduledFor).toISOString(),
    status: "pending",
    attemptCount: 0,
  };
}

function sessionDeliveries(
  snapshot: LifeOSSnapshot,
  preferences: NotificationPreferences,
  now: string,
): NotificationDelivery[] {
  const nowMs = Date.parse(now);
  const missedWindowStart = nowMs - 6 * 60 * MINUTE_MS;
  const result: NotificationDelivery[] = [];
  for (const session of snapshot.workSessions) {
    const start = Date.parse(session.plannedStart);
    const end = Date.parse(session.plannedEnd);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    if (session.status === "planned") {
      const missedAt = start + preferences.driftGraceMinutes * MINUTE_MS;
      const atStartDeliveryEnd = start
        + Math.min(preferences.driftGraceMinutes, AT_START_DELIVERY_GRACE_MINUTES) * MINUTE_MS;
      const upcomingStillRelevant = nowMs < start
        || (preferences.upcomingLeadMinutes === 0 && nowMs < atStartDeliveryEnd);
      if (missedAt >= missedWindowStart && upcomingStillRelevant) {
        result.push(delivery("session_upcoming", start - preferences.upcomingLeadMinutes * MINUTE_MS, {
          workSessionId: session.id,
          taskId: session.taskId,
        }, `${session.plannedStart}:${session.plannedEnd}:lead=${preferences.upcomingLeadMinutes}`));
      }
      if (missedAt >= missedWindowStart) {
        result.push(delivery("session_missed", missedAt, {
          workSessionId: session.id,
          taskId: session.taskId,
        }, `${session.plannedStart}:${session.plannedEnd}:grace=${preferences.driftGraceMinutes}`));
      }
    }
    if (session.status === "in_progress") result.push(delivery(
      "session_running_late",
      end + preferences.driftGraceMinutes * MINUTE_MS,
      { workSessionId: session.id, taskId: session.taskId },
      `${session.plannedStart}:${session.plannedEnd}:grace=${preferences.driftGraceMinutes}`,
    ));
  }
  return result;
}

function briefingDeliveries(now: string, preferences: NotificationPreferences): NotificationDelivery[] {
  const nowMs = Date.parse(now);
  const today = localDateKey(nowMs, preferences.timeZone);
  const result: NotificationDelivery[] = [];
  const add = (kind: "morning_briefing" | "evening_briefing", clock: string, enabled: boolean, maxLateMinutes: number) => {
    if (!enabled) return;
    const todayAt = localDateTimeInstant(today, clock, preferences.timeZone);
    if (todayAt > nowMs || nowMs - todayAt < maxLateMinutes * MINUTE_MS) {
      result.push(delivery(kind, todayAt, { localDate: today }, `${clock}:${preferences.timeZone}`));
    }
    const tomorrow = addLocalDays(today, 1);
    result.push(delivery(kind, localDateTimeInstant(tomorrow, clock, preferences.timeZone), { localDate: tomorrow }, `${clock}:${preferences.timeZone}`));
  };
  add(
    "morning_briefing",
    preferences.morningBriefingTime,
    preferences.morningBriefingEnabled,
    BRIEFING_MAX_LATE_MINUTES.morning_briefing,
  );
  add(
    "evening_briefing",
    preferences.eveningBriefingTime,
    preferences.eveningBriefingEnabled,
    BRIEFING_MAX_LATE_MINUTES.evening_briefing,
  );
  return result;
}

export function planAttentionFingerprint(snapshot: LifeOSSnapshot): string | undefined {
  const issues = detectPlanAttention(snapshot);
  if (issues.length === 0) return undefined;
  const issueIdentity = issues.map((issue) => issue.id).sort().join("|");
  let firstHash = 2_166_136_261;
  let secondHash = 3_332_602_435;
  for (let index = 0; index < issueIdentity.length; index += 1) {
    const code = issueIdentity.charCodeAt(index);
    firstHash = Math.imul((firstHash ^ code) >>> 0, 16_777_619);
    secondHash = Math.imul((secondHash ^ code) >>> 0, 16_777_619);
  }
  return `${issues.length}-${(firstHash >>> 0).toString(36)}-${(secondHash >>> 0).toString(36)}`;
}

function planAttentionDeliveries(snapshot: LifeOSSnapshot, now: string): NotificationDelivery[] {
  const issues = detectPlanAttention(snapshot);
  if (issues.length === 0) return [];
  const first = issues[0];
  const fingerprint = planAttentionFingerprint(snapshot);
  if (!fingerprint) return [];
  return [delivery(
    "plan_attention",
    Date.parse(now) + 1_000,
    { workSessionId: first.workSessionId, taskId: first.taskId },
    fingerprint,
  )];
}

export function notificationCandidates(
  snapshot: LifeOSSnapshot,
  preferences: NotificationPreferences,
  now = new Date().toISOString(),
): NotificationDelivery[] {
  if (!preferences.enabled) return [];
  return [
    ...sessionDeliveries(snapshot, preferences, now),
    ...briefingDeliveries(now, preferences),
    ...planAttentionDeliveries(snapshot, now),
  ].sort((left, right) => Date.parse(left.scheduledFor) - Date.parse(right.scheduledFor) || left.id.localeCompare(right.id));
}

function terminalAt(delivery: NotificationDelivery): number {
  return Date.parse(delivery.sentAt ?? delivery.failedAt ?? delivery.cancelledAt ?? delivery.scheduledFor);
}

export function reconcileNotificationState(
  snapshot: LifeOSSnapshot,
  input: NotificationCoordinatorState,
  now: string,
): NotificationCoordinatorState {
  // Check-ins were retired; ignore their saved flags while retaining the
  // preference fields and old deliveries for storage compatibility.
  const preferences = normalizeNotificationPreferences({
    ...input.preferences,
    morningBriefingEnabled: false,
    eveningBriefingEnabled: false,
  });
  const nowMs = Date.parse(now);
  const subscriptions = input.subscriptions.filter((item) => item.expirationTime === null || item.expirationTime > nowMs);
  const prior = new Map(input.deliveries.map((item) => [item.id, item]));
  const adHoc = input.deliveries.filter((item) =>
    item.kind === "test" && item.status === "pending" && effectiveDeliveryTime(item) >= nowMs - 5 * MINUTE_MS);
  const current = [...notificationCandidates(snapshot, preferences, now), ...adHoc]
    .map((item) => {
      const previous = prior.get(item.id);
      return previous?.status === "cancelled" && previous.cancellationReason === "state_changed"
        ? item
        : previous ?? item;
    });
  const currentIds = new Set(current.map((item) => item.id));
  const cancelled = input.deliveries
    .filter((item) => !currentIds.has(item.id) && item.status === "pending")
    .map((item): NotificationDelivery => ({
      ...item,
      status: "cancelled",
      cancelledAt: now,
      cancellationReason: "state_changed",
      nextAttemptAt: undefined,
      error: "Authoritative LifeOS state changed before delivery.",
    }));
  const retained = input.deliveries.filter((item) =>
    !currentIds.has(item.id) && item.status !== "pending" && nowMs - terminalAt(item) <= DELIVERY_RETENTION_MS);
  const combined = [...retained, ...cancelled, ...current];
  const pending = combined.filter((item) => item.status === "pending");
  const terminal = combined
    .filter((item) => item.status !== "pending")
    .sort((left, right) => terminalAt(right) - terminalAt(left))
    .slice(0, 200);
  return {
    ...input,
    preferences,
    subscriptions,
    deliveries: [...pending, ...terminal]
      .sort((left, right) => Date.parse(left.scheduledFor) - Date.parse(right.scheduledFor) || left.id.localeCompare(right.id)),
    health: input.health ?? { consecutiveFailures: 0 },
    reconciledAt: now,
  };
}

function effectiveDeliveryTime(item: NotificationDelivery): number {
  return Date.parse(item.nextAttemptAt ?? item.scheduledFor);
}

export function stampDueNotificationIssuance(
  state: NotificationCoordinatorState,
  now: string,
): NotificationCoordinatorState {
  const nowMs = Date.parse(now);
  let changed = false;
  let claimed = 0;
  const deliveries = state.deliveries.map((item) => {
    if (
      item.status !== "pending"
      || effectiveDeliveryTime(item) > nowMs
      || claimed >= MAX_DELIVERIES_PER_ALARM
    ) return item;
    claimed += 1;
    changed = true;
    return {
      ...item,
      issuedAt: item.issuedAt ?? now,
      claimedAt: now,
      nextAttemptAt: new Date(nowMs + DELIVERY_CLAIM_LEASE_MS).toISOString(),
    };
  });
  return changed ? { ...state, deliveries } : state;
}

export function releaseNotificationClaimsForProcessing(
  state: NotificationCoordinatorState,
  claimedAt: string,
): NotificationCoordinatorState {
  return {
    ...state,
    deliveries: state.deliveries.map((item) => item.claimedAt === claimedAt
      ? { ...item, nextAttemptAt: claimedAt }
      : item),
  };
}

export function nextNotificationAlarm(state: NotificationCoordinatorState): number | undefined {
  const pending = state.deliveries
    .filter((item) => item.status === "pending")
    .map(effectiveDeliveryTime)
    .filter(Number.isFinite);
  return pending.length > 0 ? Math.min(...pending) : undefined;
}

function validForAuthoritativeState(
  item: NotificationDelivery,
  snapshot: LifeOSSnapshot,
  nowMs: number,
  preferences: NotificationPreferences,
): boolean {
  if (item.kind === "test") return true;
  if (item.kind === "morning_briefing" || item.kind === "evening_briefing") {
    return item.localDate === localDateKey(nowMs, preferences.timeZone)
      && nowMs < Date.parse(item.scheduledFor) + BRIEFING_MAX_LATE_MINUTES[item.kind] * MINUTE_MS;
  }
  if (item.kind === "plan_attention") return detectPlanAttention(snapshot).some((issue) => issue.workSessionId === item.workSessionId);
  const session = snapshot.workSessions.find((candidate) => candidate.id === item.workSessionId);
  if (!session) return false;
  const plannedStart = Date.parse(session.plannedStart);
  const plannedEnd = Date.parse(session.plannedEnd);
  if (item.kind === "session_upcoming") {
    const atStartGraceEnd = plannedStart
      + Math.min(preferences.driftGraceMinutes, AT_START_DELIVERY_GRACE_MINUTES) * MINUTE_MS;
    return session.status === "planned" && (
      nowMs < plannedStart
      || (preferences.upcomingLeadMinutes === 0 && nowMs < atStartGraceEnd)
    );
  }
  if (item.kind === "session_missed") {
    return session.status === "planned" && nowMs >= plannedStart + preferences.driftGraceMinutes * MINUTE_MS;
  }
  return session.status === "in_progress" && nowMs >= plannedEnd + preferences.driftGraceMinutes * MINUTE_MS;
}

export function dueNotificationDeliveries(
  snapshot: LifeOSSnapshot,
  state: NotificationCoordinatorState,
  now: string,
): NotificationDelivery[] {
  const nowMs = Date.parse(now);
  const due = state.deliveries.filter((item) =>
    item.status === "pending" && effectiveDeliveryTime(item) <= nowMs && validForAuthoritativeState(item, snapshot, nowMs, state.preferences));
  const missedSessions = new Set(due.filter((item) => item.kind === "session_missed").map((item) => item.workSessionId));
  return due.filter((item) => item.kind !== "session_upcoming" || !missedSessions.has(item.workSessionId));
}

function taskTitle(delivery: NotificationDelivery, snapshot: LifeOSSnapshot): string {
  const raw = snapshot.tasks.find((item) => item.id === delivery.taskId)?.title ?? "Scheduled work";
  const normalized = raw.trim().replace(/\s+/g, " ") || "Scheduled work";
  const characters = Array.from(normalized);
  return characters.length <= 120 ? normalized : `${characters.slice(0, 119).join("")}…`;
}

function notificationValidUntil(
  delivery: NotificationDelivery,
  snapshot: LifeOSSnapshot,
  preferences: NotificationPreferences,
  generatedAt: string,
): string {
  const generatedAtMs = Date.parse(generatedAt);
  const session = snapshot.workSessions.find((item) => item.id === delivery.workSessionId);
  if (delivery.kind === "session_upcoming" && session) {
    const start = Date.parse(session.plannedStart);
    return new Date(preferences.upcomingLeadMinutes === 0
      ? start + Math.min(preferences.driftGraceMinutes, AT_START_DELIVERY_GRACE_MINUTES) * MINUTE_MS
      : start).toISOString();
  }
  if (delivery.kind === "session_missed" && session) {
    return new Date(
      Date.parse(session.plannedStart) + (preferences.driftGraceMinutes + 6 * 60) * MINUTE_MS,
    ).toISOString();
  }
  if (
    (delivery.kind === "morning_briefing" || delivery.kind === "evening_briefing")
    && delivery.localDate
  ) {
    const localDayEnd = localDayBounds(delivery.localDate, preferences.timeZone).end;
    const freshnessEnd = Date.parse(delivery.scheduledFor)
      + BRIEFING_MAX_LATE_MINUTES[delivery.kind] * MINUTE_MS;
    return new Date(Math.min(localDayEnd, freshnessEnd)).toISOString();
  }
  return new Date(generatedAtMs + notificationDeliveryPolicy(delivery.kind).ttlSeconds * 1_000).toISOString();
}

export function notificationCopy(
  delivery: NotificationDelivery,
  snapshot: LifeOSSnapshot,
  preferences: NotificationPreferences = DEFAULT_NOTIFICATION_PREFERENCES,
  generatedAt = delivery.scheduledFor,
): {
  title: string;
  body: string;
  tag: string;
  data: { kind: NotificationKind } & Record<string, string>;
  actions: NotificationActionButton[];
} {
  if (delivery.kind === "morning_briefing" || delivery.kind === "evening_briefing") {
    const period = delivery.kind === "morning_briefing" ? "morning" : "evening";
    const briefing = createDailyBriefing(snapshot, generatedAt, preferences.timeZone, period);
    const morningBody = `${briefing.plannedSessions} work session${briefing.plannedSessions === 1 ? "" : "s"} and ${briefing.fixedCommitments} fixed commitment${briefing.fixedCommitments === 1 ? "" : "s"} today${briefing.replanAdvisable ? ". Your plan needs attention." : "."}`;
    const carriedForwardMinutes = briefing.carriedForward
      .reduce((total, item) => total + item.remainingMinutes, 0);
    const briefingBody = period === "morning"
      ? morningBody
      : `${briefing.completedMinutes} minutes completed${carriedForwardMinutes > 0
        ? ` · ${carriedForwardMinutes} minutes of missed or overdue work need attention.`
        : briefing.remainingUnscheduledMinutes > 0
          ? ` · ${briefing.remainingUnscheduledMinutes} minutes still need a place.`
          : briefing.replanAdvisable
            ? ". Your plan needs attention."
            : ". Your plan is clear."}`;
    return {
      title: period === "morning" ? "Your LifeOS day is ready" : "Your LifeOS evening check-in",
      body: briefingBody,
      tag: delivery.id,
      data: {
        kind: delivery.kind,
        deliveryId: delivery.id,
        notificationIssuedAt: generatedAt,
        validUntil: notificationValidUntil(delivery, snapshot, preferences, generatedAt),
        url: `/?briefing=${period}`,
      },
      actions: [],
    };
  }
  if (delivery.kind === "test") return {
    title: "LifeOS is watching your plan",
    body: "Background coordination is connected. You can safely close the app.",
    tag: delivery.id,
    data: {
      kind: delivery.kind,
      deliveryId: delivery.id,
      notificationIssuedAt: generatedAt,
      validUntil: notificationValidUntil(delivery, snapshot, preferences, generatedAt),
      url: "/?notifications=test",
    },
    actions: [],
  };
  const title = taskTitle(delivery, snapshot);
  const session = snapshot.workSessions.find((item) => item.id === delivery.workSessionId);
  const workSessionVersion = session ? workSessionNotificationVersion(session) : "";
  const contextVersion = delivery.kind === "plan_attention" ? planAttentionFingerprint(snapshot) : undefined;
  const validUntil = notificationValidUntil(delivery, snapshot, preferences, generatedAt);
  const data = {
    kind: delivery.kind,
    notificationKind: delivery.kind,
    workSessionId: delivery.workSessionId ?? "",
    deliveryId: delivery.id,
    workSessionVersion,
    notificationIssuedAt: generatedAt,
    ...(contextVersion ? { contextVersion } : {}),
    validUntil,
    url: notificationActionHandoffUrl({
      schemaVersion: 1,
      action: "open",
      workSessionId: delivery.workSessionId ?? "",
      deliveryId: delivery.id,
      ...(workSessionVersion ? { workSessionVersion } : {}),
      notificationKind: delivery.kind,
      notificationIssuedAt: generatedAt,
      validUntil,
      ...(contextVersion ? { contextVersion } : {}),
    }),
  };
  const actions = notificationActionsForKind(delivery.kind);
  if (delivery.kind === "session_upcoming") return {
    title: Date.parse(generatedAt) >= Date.parse(session?.plannedStart ?? "")
      ? `${title} is ready when you are`
      : `${title} starts soon`,
    body: Date.parse(generatedAt) >= Date.parse(session?.plannedStart ?? "")
      ? "It was scheduled to start. Start now or move it later."
      : "Start when you're ready or move it later.",
    tag: delivery.id,
    data,
    actions,
  };
  if (delivery.kind === "session_missed") return {
    title: `Still working on ${title}?`,
    body: "This session has not started. Start it, move it, or replan the remaining day.",
    tag: delivery.id,
    data,
    actions,
  };
  if (delivery.kind === "plan_attention") return {
    title: "Your LifeOS plan needs attention",
    body: "A scheduled work session conflicts with the maintained plan. Review a deterministic replan.",
    tag: delivery.id,
    data,
    actions,
  };
  return {
    title: `${title} is running past plan`,
    body: "Complete it now or ask LifeOS to replan the remaining work.",
    tag: delivery.id,
    data,
    actions,
  };
}

function errorDetail(error: unknown): PushSendFailure {
  const statusCode = typeof error === "object" && error && "statusCode" in error
    ? Number((error as { statusCode?: unknown }).statusCode)
    : undefined;
  return {
    ...(Number.isFinite(statusCode) ? { statusCode } : {}),
    message: error instanceof Error ? error.message : "Push delivery failed.",
  };
}

function cancelledSupersededIds(due: NotificationDelivery[]): Set<string> {
  const missed = new Set(due.filter((item) => item.kind === "session_missed").map((item) => item.workSessionId));
  return new Set(due
    .filter((item) => item.kind === "session_upcoming" && missed.has(item.workSessionId))
    .map((item) => item.id));
}

export async function processNotificationAlarm(
  options: ProcessNotificationAlarmOptions,
): Promise<NotificationCoordinatorState> {
  const { snapshot, now, send } = options;
  const nowMs = Date.parse(now);
  let state = reconcileNotificationState(snapshot, options.state, now);
  const claimedIds = new Set(state.deliveries
    .filter((item) => item.claimedAt === now)
    .map((item) => item.id));
  const processingClaims = claimedIds.size > 0;
  const allDue = state.deliveries.filter((item) =>
    item.status === "pending"
    && effectiveDeliveryTime(item) <= nowMs
    && (!processingClaims || claimedIds.has(item.id)));
  const eligible = dueNotificationDeliveries(snapshot, state, now)
    .filter((item) => !processingClaims || claimedIds.has(item.id));
  const deliveryLimit = Math.max(
    1,
    Math.min(MAX_DELIVERIES_PER_ALARM, options.maxDeliveries ?? MAX_DELIVERIES_PER_ALARM),
  );
  const selected = eligible.slice(0, deliveryLimit);
  const selectedIds = new Set(selected.map((item) => item.id));
  const eligibleIds = new Set(eligible.map((item) => item.id));
  const superseded = cancelledSupersededIds(allDue);
  const expiredEndpoints = new Set<string>();
  const updates = new Map<string, NotificationDelivery>();
  let anySuccess = false;
  let lastFailure: string | undefined;

  for (const item of allDue) {
    if (!selectedIds.has(item.id)) {
      if (eligibleIds.has(item.id)) continue;
      updates.set(item.id, {
        ...item,
        status: "cancelled",
        claimedAt: undefined,
        nextAttemptAt: undefined,
        cancelledAt: now,
        cancellationReason: superseded.has(item.id) ? "superseded" : "state_changed",
        error: superseded.has(item.id) ? "A newer notification replaced this reminder." : "Authoritative LifeOS state changed before delivery.",
      });
    }
  }

  for (const item of selected) {
    const issuedAt = item.issuedAt ?? now;
    const payload = notificationCopy(item, snapshot, state.preferences, issuedAt);
    const deliveredSubscriptionIds = new Set(item.deliveredSubscriptionIds ?? []);
    let transientSubscriptions = 0;
    let failure = "No active browser subscriptions.";
    for (const subscription of state.subscriptions) {
      if (subscription.expirationTime !== null && subscription.expirationTime <= nowMs) {
        expiredEndpoints.add(subscription.endpoint);
        continue;
      }
      if (deliveredSubscriptionIds.has(subscription.id)) continue;
      try {
        await send(subscription, payload);
        deliveredSubscriptionIds.add(subscription.id);
      } catch (error) {
        const detail = errorDetail(error);
        if (detail.statusCode === 404 || detail.statusCode === 410) expiredEndpoints.add(subscription.endpoint);
        else transientSubscriptions += 1;
        failure = detail.message;
      }
    }
    const attemptCount = (item.attemptCount ?? 0) + 1;
    const activeSubscriptionIds = state.subscriptions
      .filter((subscription) =>
        !expiredEndpoints.has(subscription.endpoint) &&
        (subscription.expirationTime === null || subscription.expirationTime > nowMs))
      .map((subscription) => subscription.id);
    const delivered = activeSubscriptionIds.length > 0 &&
      activeSubscriptionIds.every((subscriptionId) => deliveredSubscriptionIds.has(subscriptionId));
    if (delivered) {
      anySuccess = true;
      updates.set(item.id, {
        ...item,
        issuedAt,
        claimedAt: undefined,
        status: "sent",
        attemptCount,
        lastAttemptAt: now,
        sentAt: now,
        nextAttemptAt: undefined,
        error: undefined,
        deliveredSubscriptionIds: [...deliveredSubscriptionIds].sort(),
      });
    } else if (transientSubscriptions > 0 && attemptCount < MAX_DELIVERY_ATTEMPTS) {
      const retryAfter = RETRY_DELAYS_MS[Math.min(attemptCount - 1, RETRY_DELAYS_MS.length - 1)];
      lastFailure = failure;
      updates.set(item.id, {
        ...item,
        issuedAt,
        claimedAt: undefined,
        status: "pending",
        attemptCount,
        lastAttemptAt: now,
        nextAttemptAt: new Date(nowMs + retryAfter).toISOString(),
        error: failure,
        deliveredSubscriptionIds: [...deliveredSubscriptionIds].sort(),
      });
    } else {
      lastFailure = failure;
      updates.set(item.id, {
        ...item,
        issuedAt,
        claimedAt: undefined,
        status: "failed",
        attemptCount,
        lastAttemptAt: now,
        failedAt: now,
        nextAttemptAt: undefined,
        error: failure,
        deliveredSubscriptionIds: [...deliveredSubscriptionIds].sort(),
      });
    }
  }

  state = {
    ...state,
    subscriptions: state.subscriptions.filter((item) => !expiredEndpoints.has(item.endpoint)),
    deliveries: state.deliveries.map((item) => updates.get(item.id) ?? item),
    health: {
      ...state.health,
      ...(selected.length > 0 ? { lastAttemptAt: now } : {}),
      ...(anySuccess && !lastFailure ? { lastSuccessAt: now, lastError: undefined, consecutiveFailures: 0 } : {}),
      ...(lastFailure ? {
        lastFailureAt: now,
        lastError: lastFailure,
        consecutiveFailures: (state.health.consecutiveFailures ?? 0) + 1,
      } : {}),
    },
  };
  return reconcileNotificationState(snapshot, state, now);
}

export function queueTestNotification(state: NotificationCoordinatorState, now: string, id: string): NotificationCoordinatorState {
  const test = delivery("test", Date.parse(now) + 1_000, {}, id);
  return { ...state, deliveries: [...state.deliveries.filter((item) => item.id !== test.id), test] };
}

export function isTestNotificationCoolingDown(
  state: NotificationCoordinatorState,
  now: string,
): boolean {
  const cooldownStart = Date.parse(now) - TEST_NOTIFICATION_COOLDOWN_MS;
  return state.deliveries.some((item) =>
    item.kind === "test" && Date.parse(item.scheduledFor) >= cooldownStart);
}

export function withNextAlarmHealth(state: NotificationCoordinatorState, nextAlarm: number | undefined): NotificationCoordinatorState {
  return {
    ...state,
    health: {
      ...state.health,
      nextAlarmAt: nextAlarm === undefined ? undefined : new Date(nextAlarm).toISOString(),
    },
  };
}
