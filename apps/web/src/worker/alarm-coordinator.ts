import {
  cancelPushDispatch,
  deferPushDispatch,
  duePushDispatches,
  enqueueAttentionEvaluation,
  evaluateAttention,
  finalizePushDispatch,
  getAttentionItem,
  listPushSubscriptions,
  markPushDispatchSending,
  nextAttentionWake,
  processAttentionIfDue,
  pushPolicyDecision,
  recordPushDelivery,
  subscriptionAlreadyDelivered,
  type PushSubscriptionRecord,
} from "./attention";
import {
  hasInProgressActiveBlock,
  planningStatusView,
  processPendingPlanning,
  type PlanningProcessResult,
} from "./automatic-replanning";
import type { SchedulerStorage } from "./plan-orchestration";
import { sendWebPush, type PushSendResult, type WebPushConfig } from "./web-push";

export interface PushSender {
  send(subscription: PushSubscriptionRecord, attentionId: string, now: string): Promise<PushSendResult>;
}

export function createWebPushSender(storage: SchedulerStorage, config: WebPushConfig): PushSender {
  return {
    async send(subscription, attentionId, now) {
      const item = getAttentionItem(storage.sql, attentionId);
      if (!item) return { ok: false, errorCode: "attention_missing", permanent: true };
      return sendWebPush(subscription, item, config, now);
    },
  };
}

function minIso(values: Array<string | undefined>): string | undefined {
  const finite = values.filter((value): value is string => Boolean(value));
  if (!finite.length) return undefined;
  return finite.reduce((minimum, value) => Date.parse(value) < Date.parse(minimum) ? value : minimum);
}

export function nextUnifiedAlarmAt(storage: SchedulerStorage, now: string): string | undefined {
  const planning = planningStatusView(storage.sql);
  const planningWake = planning.status === "queued" && !hasInProgressActiveBlock(storage.sql)
    ? planning.pending?.notBefore
    : undefined;
  return minIso([
    planningWake,
    nextAttentionWake(storage.sql, now),
  ]);
}

export async function processPushQueue(
  storage: SchedulerStorage,
  now: string,
  sender: PushSender | null,
): Promise<void> {
  for (const original of duePushDispatches(storage.sql, now, 10)) {
    const item = getAttentionItem(storage.sql, original.attentionId);
    if (!item || item.status !== "active") {
      storage.transaction(() => cancelPushDispatch(storage.sql, original.id, now));
      continue;
    }

    const policy = storage.transaction(() => pushPolicyDecision(storage.sql, item, now));
    if (!policy.allowed) {
      if (policy.reason === "quiet_hours" && policy.deferUntil) {
        storage.transaction(() => deferPushDispatch(storage.sql, original.id, policy.deferUntil!, now));
      } else {
        storage.transaction(() => cancelPushDispatch(storage.sql, original.id, now));
      }
      continue;
    }

    if (!sender) {
      storage.transaction(() => deferPushDispatch(
        storage.sql,
        original.id,
        new Date(Date.parse(now) + 10 * 60_000).toISOString(),
        now,
      ));
      continue;
    }

    const subscriptions = listPushSubscriptions(storage.sql);
    if (subscriptions.length === 0) {
      storage.transaction(() => cancelPushDispatch(storage.sql, original.id, now));
      continue;
    }

    const claimed = storage.transaction(() => markPushDispatchSending(storage.sql, original, now));
    if (!claimed) continue;
    let retryableFailures = 0;

    for (const subscription of subscriptions) {
      if (subscriptionAlreadyDelivered(storage.sql, claimed.id, subscription.id)) continue;
      const result = await sender.send(subscription, claimed.attentionId, now);
      storage.transaction(() => recordPushDelivery(storage.sql, claimed, subscription, result, now));
      if (!result.ok && !result.permanent) retryableFailures += 1;
    }

    storage.transaction(() => finalizePushDispatch(storage.sql, claimed, retryableFailures, now));
  }
}

export interface AlarmCycleResult {
  planning?: PlanningProcessResult;
  attentionEvaluated: boolean;
  nextAlarmAt?: string;
}

export async function processUnifiedAlarm(
  storage: SchedulerStorage,
  now: string,
  sender: PushSender | null,
): Promise<AlarmCycleResult> {
  const planningBefore = planningStatusView(storage.sql);
  let planning: PlanningProcessResult | undefined;
  if (planningBefore.status === "queued") {
    planning = processPendingPlanning(storage, now);
    if (planning.status === "published") {
      storage.transaction(() => enqueueAttentionEvaluation(storage.sql, "plan_published", now, true));
    }
  }

  let attentionEvaluated = false;
  const attentionResult = processAttentionIfDue(storage, now);
  if (attentionResult) attentionEvaluated = true;
  if (!attentionResult && !planning) {
    const wake = nextAttentionWake(storage.sql, now);
    if (wake && Date.parse(wake) <= Date.parse(now)) {
      evaluateAttention(storage, now);
      attentionEvaluated = true;
    }
  }

  await processPushQueue(storage, now, sender);
  return {
    planning,
    attentionEvaluated,
    nextAlarmAt: nextUnifiedAlarmAt(storage, now),
  };
}

export function scheduleAfterMutation(storage: SchedulerStorage, now: string): string | undefined {
  return nextUnifiedAlarmAt(storage, now);
}