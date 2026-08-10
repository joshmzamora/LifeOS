import type { LifeOSSnapshot, WorkSession } from "@lifeos/core";
import {
  notificationActionHandoffUrl,
  notificationActionsForKind,
  type NotificationActionButton,
} from "./notification-actions";

export interface StoredPushSubscription {
  id: string;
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
}

export type NotificationKind = "session_upcoming" | "session_missed" | "session_running_late";
export type NotificationDeliveryStatus = "pending" | "sent" | "failed";

export interface NotificationDelivery {
  id: string;
  kind: NotificationKind;
  workSessionId: string;
  taskId: string;
  scheduledFor: string;
  status: NotificationDeliveryStatus;
  sentAt?: string;
  failedAt?: string;
  error?: string;
}

export interface NotificationCoordinatorState {
  preferences: NotificationPreferences;
  subscriptions: StoredPushSubscription[];
  deliveries: NotificationDelivery[];
  reconciledAt?: string;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  enabled: false,
  upcomingLeadMinutes: 10,
  driftGraceMinutes: 15,
};

export const EMPTY_NOTIFICATION_COORDINATOR_STATE: NotificationCoordinatorState = {
  preferences: DEFAULT_NOTIFICATION_PREFERENCES,
  subscriptions: [],
  deliveries: [],
};

export interface ScheduleDriftSignal {
  id: string;
  kind: "missed_start" | "running_late";
  workSessionId: string;
  taskId: string;
  detectedAt: string;
  message: string;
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
    const grace = Math.max(0, graceMinutes) * 60_000;
    if (session.status === "planned" && nowMs > start + grace) signals.push({
      id: `missed_start:${session.id}:${session.plannedStart}`,
      kind: "missed_start" as const,
      workSessionId: session.id,
      taskId: session.taskId,
      detectedAt: now,
      message: "This work session has not started and the schedule may need attention.",
    });
    if (session.status === "in_progress" && nowMs > end + grace) signals.push({
      id: `running_late:${session.id}:${session.plannedEnd}`,
      kind: "running_late" as const,
      workSessionId: session.id,
      taskId: session.taskId,
      detectedAt: now,
      message: "This work session is running beyond its planned end.",
    });
  }
  return signals;
}

function delivery(
  session: WorkSession,
  kind: NotificationKind,
  scheduledFor: number,
): NotificationDelivery {
  return {
    id: `${kind}:${session.id}:${session.plannedStart}:${session.plannedEnd}`,
    kind,
    workSessionId: session.id,
    taskId: session.taskId,
    scheduledFor: new Date(scheduledFor).toISOString(),
    status: "pending",
  };
}

export function notificationCandidates(
  snapshot: LifeOSSnapshot,
  preferences: NotificationPreferences,
): NotificationDelivery[] {
  if (!preferences.enabled) return [];
  const result: NotificationDelivery[] = [];
  for (const session of snapshot.workSessions) {
    const start = Date.parse(session.plannedStart);
    const end = Date.parse(session.plannedEnd);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    if (session.status === "planned") {
      result.push(delivery(session, "session_upcoming", start - preferences.upcomingLeadMinutes * 60_000));
      result.push(delivery(session, "session_missed", start + preferences.driftGraceMinutes * 60_000));
    }
    if (session.status === "in_progress") {
      result.push(delivery(session, "session_running_late", end + preferences.driftGraceMinutes * 60_000));
    }
  }
  return result.sort((a, b) => Date.parse(a.scheduledFor) - Date.parse(b.scheduledFor) || a.id.localeCompare(b.id));
}

export function reconcileNotificationState(
  snapshot: LifeOSSnapshot,
  state: NotificationCoordinatorState,
  now: string,
): NotificationCoordinatorState {
  const prior = new Map(state.deliveries.map((item) => [item.id, item]));
  const candidates = notificationCandidates(snapshot, state.preferences).map((item) => prior.get(item.id) ?? item);
  return { ...state, deliveries: candidates, reconciledAt: now };
}

export function nextNotificationAlarm(state: NotificationCoordinatorState): number | undefined {
  const pending = state.deliveries
    .filter((item) => item.status === "pending")
    .map((item) => Date.parse(item.scheduledFor))
    .filter(Number.isFinite);
  return pending.length > 0 ? Math.min(...pending) : undefined;
}

export function dueNotificationDeliveries(
  snapshot: LifeOSSnapshot,
  state: NotificationCoordinatorState,
  now: string,
): NotificationDelivery[] {
  const nowMs = Date.parse(now);
  const sessions = new Map(snapshot.workSessions.map((session) => [session.id, session]));
  return state.deliveries.filter((item) => {
    if (item.status !== "pending" || Date.parse(item.scheduledFor) > nowMs) return false;
    const session = sessions.get(item.workSessionId);
    if (!session) return false;
    if (item.kind === "session_upcoming" || item.kind === "session_missed") return session.status === "planned";
    return session.status === "in_progress";
  });
}

export function notificationCopy(
  delivery: NotificationDelivery,
  snapshot: LifeOSSnapshot,
): {
  title: string;
  body: string;
  tag: string;
  data: Record<string, string>;
  actions: NotificationActionButton[];
} {
  const task = snapshot.tasks.find((item) => item.id === delivery.taskId);
  const title = task?.title ?? "Scheduled work";
  const data = {
    kind: delivery.kind,
    workSessionId: delivery.workSessionId,
    deliveryId: delivery.id,
    url: notificationActionHandoffUrl({
      schemaVersion: 1,
      action: "open",
      workSessionId: delivery.workSessionId,
      deliveryId: delivery.id,
    }),
  };
  const actions = notificationActionsForKind(delivery.kind);
  if (delivery.kind === "session_upcoming") return {
    title: `${title} starts soon`,
    body: "Start when you're ready or move it later.",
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
  return {
    title: `${title} is running past plan`,
    body: "Complete it now or ask LifeOS to replan the remaining work.",
    tag: delivery.id,
    data,
    actions,
  };
}
