import type { EntityType } from "@lifeos/core";

export const ATTENTION_PREFERENCES_NAMESPACE = "attention_preferences";
export const ATTENTION_CONTROL_NAMESPACE = "attention_control";

export type AttentionKind =
  | "upcoming_deadline"
  | "overdue_work"
  | "preparation_need"
  | "schedule_conflict"
  | "unscheduled_high_priority"
  | "plan_changed"
  | "missed_at_risk_block"
  | "important_follow_up";

export type AttentionSeverity = "info" | "important" | "urgent";
export type AttentionStatus = "active" | "snoozed" | "acknowledged" | "resolved";

export interface AttentionCandidate {
  dedupeKey: string;
  dominanceKey: string;
  dominanceRank: number;
  kind: AttentionKind;
  severity: AttentionSeverity;
  title: string;
  body: string;
  sourceType: EntityType | "plan" | "planned_block" | "relationship";
  sourceId: string;
  sourceOccurrenceKey?: string;
  conditionHash: string;
  actionAt?: string;
  payload: Record<string, unknown>;
}

export interface AttentionItem extends AttentionCandidate {
  id: string;
  status: AttentionStatus;
  firstDetectedAt: string;
  lastDetectedAt: string;
  activatedAt: string;
  acknowledgedAt?: string;
  snoozedUntil?: string;
  resolvedAt?: string;
  updatedAt: string;
  version: number;
}

export interface QuietHoursPreference {
  enabled: boolean;
  start: string;
  end: string;
}

export interface AttentionPreferences {
  version: 1;
  inAppEnabled: boolean;
  enabledKinds: Record<AttentionKind, boolean>;
  pushEnabled: boolean;
  pushKinds: Record<AttentionKind, boolean>;
  pushMinimumSeverity: AttentionSeverity;
  quietHours: QuietHoursPreference;
  maxPushPerLocalDay: number;
  defaultSnoozeMinutes: number;
}

export interface PendingAttentionEvaluation {
  targetStateVersion: number;
  firstTriggerAt: string;
  lastTriggerAt: string;
  notBefore: string;
  reasons: string[];
}

export interface AttentionControlState {
  version: 1;
  attentionStateVersion: number;
  status: "idle" | "queued" | "error";
  pending?: PendingAttentionEvaluation;
  lastEvaluatedAt?: string;
  nextEvaluationAt?: string;
  lastSeenPublishedRevision: number;
  lastError?: {
    message: string;
    at: string;
  };
}

export interface AttentionEvaluationResult {
  candidates: AttentionCandidate[];
  nextEvaluationAt?: string;
  observedPublishedRevision: number;
}

export interface PushSubscriptionRecord {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  deviceLabel?: string;
  createdAt: string;
  updatedAt: string;
  lastSuccessAt?: string;
  lastFailureAt?: string;
  failureCount: number;
  disabledAt?: string;
}

export type PushDispatchStatus = "queued" | "sending" | "retry" | "sent" | "failed" | "suppressed" | "cancelled";

export interface PushDispatchRecord {
  id: string;
  notificationKey: string;
  attentionId: string;
  conditionHash: string;
  severity: AttentionSeverity;
  status: PushDispatchStatus;
  attempt: number;
  notBefore: string;
  createdAt: string;
  updatedAt: string;
  sentAt?: string;
  errorCode?: string;
  localDayKey?: string;
}

export type PushDeliveryStatus = "sending" | "retry" | "sent" | "failed" | "suppressed";

export interface PushDeliveryRecord {
  id: string;
  dispatchId: string;
  attentionId: string;
  subscriptionId: string;
  conditionHash: string;
  status: PushDeliveryStatus;
  attempt: number;
  createdAt: string;
  updatedAt: string;
  lastAttemptAt?: string;
  sentAt?: string;
  responseStatus?: number;
  errorCode?: string;
}

export const ATTENTION_KINDS: AttentionKind[] = [
  "upcoming_deadline",
  "overdue_work",
  "preparation_need",
  "schedule_conflict",
  "unscheduled_high_priority",
  "plan_changed",
  "missed_at_risk_block",
  "important_follow_up",
];

function kindMap(value: boolean): Record<AttentionKind, boolean> {
  return Object.fromEntries(ATTENTION_KINDS.map((kind) => [kind, value])) as Record<AttentionKind, boolean>;
}

export const DEFAULT_ATTENTION_PREFERENCES: AttentionPreferences = {
  version: 1,
  inAppEnabled: true,
  enabledKinds: kindMap(true),
  pushEnabled: false,
  pushKinds: {
    upcoming_deadline: true,
    overdue_work: true,
    preparation_need: true,
    schedule_conflict: true,
    unscheduled_high_priority: true,
    plan_changed: false,
    missed_at_risk_block: true,
    important_follow_up: true,
  },
  pushMinimumSeverity: "important",
  quietHours: {
    enabled: true,
    start: "22:00",
    end: "07:00",
  },
  maxPushPerLocalDay: 6,
  defaultSnoozeMinutes: 60,
};

export const ATTENTION_SEVERITY_RANK: Record<AttentionSeverity, number> = {
  info: 1,
  important: 2,
  urgent: 3,
};
