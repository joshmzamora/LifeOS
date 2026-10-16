import type { AtomicLifeOSIntent, LifeOSCommand } from "@lifeos/commands";
import type { WorkSession } from "@lifeos/core";
import type { NotificationKind } from "./notification-coordinator";

export const NOTIFICATION_ACTION_MESSAGE = "lifeos-notification-action";

export type NotificationAction = "start" | "complete" | "skip" | "move_later" | "replan";
export type NotificationHandoffAction = NotificationAction | "open";

export interface NotificationActionHandoff {
  schemaVersion: 1;
  action: NotificationHandoffAction;
  workSessionId: string;
  deliveryId: string;
  workSessionVersion?: string;
  notificationKind?: NotificationKind;
  notificationIssuedAt?: string;
  validUntil?: string;
  contextVersion?: string;
}

export interface NotificationActionButton {
  action: NotificationAction;
  title: string;
}

const ACTION_LABELS: Record<NotificationAction, string> = {
  start: "Start",
  complete: "Complete",
  skip: "Skip",
  move_later: "Move Later",
  replan: "Replan",
};

const KIND_ACTIONS: Record<NotificationKind, NotificationAction[]> = {
  session_upcoming: ["start", "move_later", "skip"],
  session_missed: ["start", "replan", "move_later", "skip"],
  session_running_late: ["complete", "replan"],
  plan_attention: ["replan"],
  morning_briefing: [],
  evening_briefing: [],
  test: [],
};

const HANDOFF_KEYS = {
  action: "notificationAction",
  workSessionId: "workSessionId",
  deliveryId: "notificationDeliveryId",
  workSessionVersion: "workSessionVersion",
  notificationKind: "notificationKind",
  notificationIssuedAt: "notificationIssuedAt",
  validUntil: "notificationValidUntil",
  contextVersion: "notificationContextVersion",
} as const;

export function clearNotificationActionHandoff(url: URL): URL {
  const cleaned = new URL(url);
  for (const key of Object.values(HANDOFF_KEYS)) cleaned.searchParams.delete(key);
  return cleaned;
}

function boundedString(value: unknown, maximum = 256): string | undefined {
  if (typeof value !== "string") return undefined;
  const result = value.trim();
  return result && result.length <= maximum ? result : undefined;
}

export function notificationActionsForKind(kind: NotificationKind): NotificationActionButton[] {
  return KIND_ACTIONS[kind].map((action) => ({ action, title: ACTION_LABELS[action] }));
}

export function isNotificationActionValidForKind(
  action: NotificationHandoffAction,
  kind: NotificationKind | undefined,
): boolean {
  return action === "open" || Boolean(kind && KIND_ACTIONS[kind].includes(action));
}

export function isNotificationActionValidForSession(
  action: NotificationHandoffAction,
  session: WorkSession,
): boolean {
  if (action === "open") return true;
  if (session.status === "planned") {
    return action === "start" || action === "skip" || action === "move_later" || action === "replan";
  }
  if (session.status === "in_progress") return action === "complete" || action === "replan";
  return false;
}

function compactFingerprint(value: string, seed: number): string {
  let hash = seed >>> 0;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return (hash >>> 0).toString(36);
}

export function workSessionNotificationVersion(
  session: Pick<WorkSession, "id" | "plannedStart" | "plannedEnd" | "status" | "updatedAt" | "planFingerprint">,
): string {
  const value = [
    session.id,
    session.plannedStart,
    session.plannedEnd,
    session.status,
    session.updatedAt,
    session.planFingerprint,
  ].join("|");
  return `${compactFingerprint(value, 2_166_136_261)}-${compactFingerprint(value, 3_332_602_435)}`;
}

export function notificationActionCommandId(handoff: NotificationActionHandoff): string {
  return [
    "notification",
    handoff.deliveryId,
    handoff.notificationIssuedAt ?? "legacy",
    handoff.action,
    handoff.workSessionId,
  ].join(":");
}

export function createNotificationActionCommand(
  handoff: NotificationActionHandoff,
  intent: AtomicLifeOSIntent,
  summary: string,
  receivedAt: string,
): LifeOSCommand {
  return {
    schemaVersion: 1,
    id: notificationActionCommandId(handoff),
    receivedAt,
    input: { modality: "external" },
    source: {
      clientId: "lifeos-pwa-notification",
      clientKind: "integration",
      implementation: "pwa-notification-action",
    },
    intent,
    interpretation: {
      summary,
      extracted: [
        { path: "notification.action", value: handoff.action },
        { path: "workSession.id", value: handoff.workSessionId },
        { path: "notification.deliveryId", value: handoff.deliveryId },
      ],
      missing: [],
      clarifications: [],
    },
  };
}

export function notificationActionHandoffUrl(
  handoff: NotificationActionHandoff,
  base = "/",
): string {
  const url = new URL(base, "https://lifeos.invalid");
  url.searchParams.set(HANDOFF_KEYS.action, handoff.action);
  url.searchParams.set(HANDOFF_KEYS.workSessionId, handoff.workSessionId);
  url.searchParams.set(HANDOFF_KEYS.deliveryId, handoff.deliveryId);
  if (handoff.workSessionVersion) {
    url.searchParams.set(HANDOFF_KEYS.workSessionVersion, handoff.workSessionVersion);
  }
  if (handoff.notificationKind) url.searchParams.set(HANDOFF_KEYS.notificationKind, handoff.notificationKind);
  if (handoff.notificationIssuedAt) url.searchParams.set(HANDOFF_KEYS.notificationIssuedAt, handoff.notificationIssuedAt);
  if (handoff.validUntil) url.searchParams.set(HANDOFF_KEYS.validUntil, handoff.validUntil);
  if (handoff.contextVersion) url.searchParams.set(HANDOFF_KEYS.contextVersion, handoff.contextVersion);
  return `${url.pathname}${url.search}${url.hash}`;
}

function handoffFromRecord(value: Record<string, unknown>): NotificationActionHandoff | undefined {
  const action = boundedString(value.action, 32);
  const workSessionId = boundedString(value.workSessionId);
  const deliveryId = boundedString(value.deliveryId);
  const workSessionVersion = boundedString(value.workSessionVersion, 64);
  const notificationKind = boundedString(value.notificationKind, 32);
  const notificationIssuedAt = boundedString(value.notificationIssuedAt, 64);
  const validUntil = boundedString(value.validUntil, 64);
  const contextVersion = boundedString(value.contextVersion, 64);
  if (
    !action ||
    !workSessionId ||
    !deliveryId ||
    !["open", "start", "complete", "skip", "move_later", "replan"].includes(action)
  ) return undefined;
  if (notificationKind && !Object.hasOwn(KIND_ACTIONS, notificationKind)) return undefined;
  if (notificationIssuedAt && !Number.isFinite(Date.parse(notificationIssuedAt))) return undefined;
  if (validUntil && !Number.isFinite(Date.parse(validUntil))) return undefined;
  return {
    schemaVersion: 1,
    action: action as NotificationHandoffAction,
    workSessionId,
    deliveryId,
    ...(workSessionVersion ? { workSessionVersion } : {}),
    ...(notificationKind ? { notificationKind: notificationKind as NotificationKind } : {}),
    ...(notificationIssuedAt ? { notificationIssuedAt: new Date(notificationIssuedAt).toISOString() } : {}),
    ...(validUntil ? { validUntil: new Date(validUntil).toISOString() } : {}),
    ...(contextVersion ? { contextVersion } : {}),
  };
}

export function parseNotificationActionHandoff(value: unknown): NotificationActionHandoff | undefined {
  if (value instanceof URL || value instanceof URLSearchParams) {
    const params = value instanceof URL ? value.searchParams : value;
    return handoffFromRecord({
      action: params.get(HANDOFF_KEYS.action),
      workSessionId: params.get(HANDOFF_KEYS.workSessionId),
      deliveryId: params.get(HANDOFF_KEYS.deliveryId),
      workSessionVersion: params.get(HANDOFF_KEYS.workSessionVersion),
      notificationKind: params.get(HANDOFF_KEYS.notificationKind),
      notificationIssuedAt: params.get(HANDOFF_KEYS.notificationIssuedAt),
      validUntil: params.get(HANDOFF_KEYS.validUntil),
      contextVersion: params.get(HANDOFF_KEYS.contextVersion),
    });
  }
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  if (record.type === NOTIFICATION_ACTION_MESSAGE && record.handoff && typeof record.handoff === "object") {
    return handoffFromRecord(record.handoff as Record<string, unknown>);
  }
  return handoffFromRecord(record);
}

export function notificationActionSignature(handoff: NotificationActionHandoff): string {
  return `${handoff.deliveryId}:${handoff.notificationIssuedAt ?? "legacy"}:${handoff.action}:${handoff.workSessionId}`;
}
