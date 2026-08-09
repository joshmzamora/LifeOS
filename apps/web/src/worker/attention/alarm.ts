import {
  hasInProgressActiveBlock,
  planningStatusView,
  processPendingPlanning,
  type PlanningProcessResult,
} from "../automatic-replanning";
import type { SchedulerStorage } from "../plan-orchestration";
import {
  enqueueAttentionEvaluation,
  nextAttentionWakeAt,
  nextUnifiedWakeAt,
  processPendingAttention,
  type AttentionProcessResult,
} from "./orchestration";
import { deliverDuePushes, type PushProcessResult, type PushRuntimeEnv, type WebPushSender } from "./push";

export interface UnifiedAlarmResult {
  planning?: PlanningProcessResult;
  attention: AttentionProcessResult;
  push: PushProcessResult;
  nextAlarmAt?: string;
}

export async function processUnifiedAlarm(
  storage: SchedulerStorage,
  env: PushRuntimeEnv,
  now: string,
  sender?: WebPushSender,
): Promise<UnifiedAlarmResult> {
  let planning: PlanningProcessResult | undefined;
  if (planningStatusView(storage.sql).status === "queued") {
    planning = processPendingPlanning(storage, now);
    if (planning.status === "published") {
      storage.transaction(() => enqueueAttentionEvaluation(storage.sql, "plan_published", now, true));
    }
  }

  const attention = processPendingAttention(storage, now);
  const push = await deliverDuePushes(storage, env, now, sender);
  const nextAlarmAt = hasInProgressActiveBlock(storage.sql)
    ? nextAttentionWakeAt(storage.sql, now)
    : nextUnifiedWakeAt(storage.sql, now);
  return { planning, attention, push, nextAlarmAt };
}
