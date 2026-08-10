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
  session_upcoming: ["start", "skip", "move_later"],
  session_missed: ["start", "skip", "move_later", "replan"],
  session_running_late: ["complete", "replan"],
};

const HANDOFF_KEYS = {
  action: "notificationAction",
  workSessionId: "workSessionId",
  deliveryId: "notificationDeliveryId",
} as const;

function boundedString(value: unknown, maximum = 256): string | undefined {
  if (typeof value !== "string") return undefined;
  const result = value.trim();
  return result && result.length <= maximum ? result : undefined;
}

export function notificationActionsForKind(kind: NotificationKind): NotificationActionButton[] {
  return KIND_ACTIONS[kind].map((action) => ({ action, title: ACTION_LABELS[action] }));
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

export function notificationActionCommandId(handoff: NotificationActionHandoff): string {
  return `notification:${handoff.deliveryId}:${handoff.action}:${handoff.workSessionId}`;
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
  return `${url.pathname}${url.search}${url.hash}`;
}

function handoffFromRecord(value: Record<string, unknown>): NotificationActionHandoff | undefined {
  const action = boundedString(value.action, 32);
  const workSessionId = boundedString(value.workSessionId);
  const deliveryId = boundedString(value.deliveryId);
  if (
    !action ||
    !workSessionId ||
    !deliveryId ||
    !["open", "start", "complete", "skip", "move_later", "replan"].includes(action)
  ) return undefined;
  return {
    schemaVersion: 1,
    action: action as NotificationHandoffAction,
    workSessionId,
    deliveryId,
  };
}

export function parseNotificationActionHandoff(value: unknown): NotificationActionHandoff | undefined {
  if (value instanceof URL || value instanceof URLSearchParams) {
    const params = value instanceof URL ? value.searchParams : value;
    return handoffFromRecord({
      action: params.get(HANDOFF_KEYS.action),
      workSessionId: params.get(HANDOFF_KEYS.workSessionId),
      deliveryId: params.get(HANDOFF_KEYS.deliveryId),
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
  return `${handoff.deliveryId}:${handoff.action}:${handoff.workSessionId}`;
}
