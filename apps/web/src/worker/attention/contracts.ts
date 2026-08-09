import type { EntityType } from "@lifeos/core";

export type AttentionKind =
  | "upcoming_deadline"
  | "overdue_work"
  | "preparation_needed"
  | "schedule_conflict"
  | "unscheduled_high_priority"
  | "plan_changed"
  | "missed_block"
  | "at_risk_block"
  | "important_follow_up";

export type AttentionSeverity = "info" | "warning" | "urgent" | "critical";
export type AttentionStatus = "active" | "snoozed" | "acknowledged" | "resolved";

export interface AttentionItem {
  id: string;
  dedupeKey: string;
  kind: AttentionKind;
  severity: AttentionSeverity;
  status: AttentionStatus;
  title: string;
  message: string;
  entityType?: EntityType;
  entityId?: string;
  plannedBlockId?: string;
  occurrenceKey?: string;
  dueAt?: string;
  firstSeenAt: string;
  lastSeenAt: string;
  snoozedUntil?: string;
  acknowledgedAt?: string;
  resolvedAt?: string;
  pushEligible: boolean;
  payload: Record<string, unknown>;
}

export interface AttentionPreferences {
  version: 1;
  pushEnabled: boolean;
  minimumPushSeverity: Exclude<AttentionSeverity, "info">;
  quietHours: {
    start: string;
    end: string;
  };
  dailyPushBudget: number;
  kindEnabled: Partial<Record<AttentionKind, boolean>>;
}

export const DEFAULT_ATTENTION_PREFERENCES: AttentionPreferences = {
  version: 1,
  pushEnabled: false,
  minimumPushSeverity: "urgent",
  quietHours: { start: "22:00", end: "07:00" },
  dailyPushBudget: 4,
  kindEnabled: {},
};

export type AttentionTriggerReason =
  | "domain_changed"
  | "relationship_changed"
  | "planning_preferences_changed"
  | "plan_published"
  | "execution_started"
  | "execution_terminal"
  | "legacy_import"
  | "manual_evaluation"
  | "snooze_expired"
  | "scheduled_threshold";

export interface AttentionControlState {
  version: 1;
  status: "idle" | "queued" | "error";
  pending?: {
    notBefore: string;
    reasons: AttentionTriggerReason[];
  };
  lastEvaluatedAt?: string;
  nextEvaluationAt?: string;
  lastPlanningRevision: number;
  pushBudgetDate?: string;
  pushBudgetCount: number;
  lastError?: {
    message: string;
    at: string;
  };
}

export interface PushSubscriptionRecord {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  expirationTime?: string;
  createdAt: string;
  updatedAt: string;
  disabledAt?: string;
  failureCount: number;
  lastSuccessAt?: string;
}

export interface PushDeliveryRecord {
  id: string;
  attentionId: string;
  subscriptionId: string;
  idempotencyKey: string;
  status: "pending" | "retry" | "sent" | "failed";
  attempt: number;
  nextAttemptAt?: string;
  responseStatus?: number;
  errorCode?: string;
  createdAt: string;
  updatedAt: string;
  sentAt?: string;
}

export const ATTENTION_CONTROL_NAMESPACE = "attention_control";
export const ATTENTION_PREFERENCES_NAMESPACE = "attention_preferences";
export const ATTENTION_DEBOUNCE_MS = 1_000;
export const PUSH_RETRY_DELAYS_MS = [30_000, 120_000, 600_000, 3_600_000] as const;

export const ATTENTION_SEVERITY_RANK: Record<AttentionSeverity, number> = {
  info: 0,
  warning: 1,
  urgent: 2,
  critical: 3,
};
