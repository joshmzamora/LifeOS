import type { LifeOSSnapshot, PlannedTiming, SchedulingType, WorkSessionStatus } from "@lifeos/core";
import type {
  SchedulePlan,
  SchedulerRules,
  SchedulerWindow,
  UnscheduledReason,
} from "@lifeos/scheduler";
import { startOfLocalDay } from "../dates/calendar";
import { getWorkspaceId, WORKSPACE_HEADER } from "../storage/workspace";
import { TIME_ZONE_HEADER } from "./time-zone";

export interface PlanPreviewBlock {
  id: string;
  entityId: string;
  entityType: "workSession" | "routine";
  taskId?: string;
  title: string;
  schedulingType: SchedulingType;
  start: string;
  end: string;
  reason: string;
}

export interface CommittedPlanBlock extends PlanPreviewBlock {
  appliedAt: string;
  planFingerprint: string;
  startedAt?: string;
  status?: WorkSessionStatus;
}

export interface PlanPreviewWarning {
  key: string;
  entityId: string;
  entityType: "task" | "routine";
  title: string;
  occurrenceDate?: string;
  reason: UnscheduledReason;
  detail: string;
}

export interface PlanPreviewViewModel {
  blocks: PlanPreviewBlock[];
  warnings: PlanPreviewWarning[];
  isEmpty: boolean;
}

export interface PlanPreviewClientOptions {
  fetcher?: typeof fetch;
  workspaceId?: string;
  signal?: AbortSignal;
  schedulerRules?: Pick<SchedulerRules, "dayStartsAt" | "dayEndsAt">;
}

function nextLocalDayStart(date: Date): Date {
  const next = startOfLocalDay(date);
  next.setDate(next.getDate() + 1);
  return next;
}

export function planningWindowForDate(date: Date): SchedulerWindow {
  return {
    start: startOfLocalDay(date).toISOString(),
    end: nextLocalDayStart(date).toISOString(),
  };
}

function requestOptions(options: PlanPreviewClientOptions): Pick<RequestInit, "cache" | "signal" | "headers"> {
  return {
    cache: "no-store",
    signal: options.signal ?? AbortSignal.timeout(4000),
    headers: {
      "content-type": "application/json",
      [WORKSPACE_HEADER]: options.workspaceId ?? getWorkspaceId(),
      [TIME_ZONE_HEADER]: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    },
  };
}

export async function requestPlanPreview(
  selectedDate: Date,
  options: PlanPreviewClientOptions = {},
): Promise<SchedulePlan> {
  const response = await (options.fetcher ?? fetch)("/api/plan", {
    ...requestOptions(options),
    method: "POST",
    body: JSON.stringify({
      window: planningWindowForDate(selectedDate),
      ...(options.schedulerRules ? { rules: options.schedulerRules } : {}),
    }),
  });

  if (!response.ok) {
    let detail = `Plan preview request failed with ${response.status}`;
    try {
      const body = (await response.json()) as { error?: unknown };
      if (typeof body.error === "string" && body.error.trim()) detail = body.error;
    } catch {
      // Keep the stable status-based fallback when the server body is unavailable.
    }
    throw new Error(detail);
  }

  return (await response.json()) as SchedulePlan;
}

function titleFor(
  snapshot: LifeOSSnapshot,
  entityType: "task" | "routine",
  entityId: string,
): string {
  if (entityType === "task") {
    return snapshot.tasks.find((task) => task.id === entityId)?.title ?? "Untitled task";
  }
  return snapshot.routines.find((routine) => routine.id === entityId)?.title ?? "Untitled routine";
}

function titleForBlock(snapshot: LifeOSSnapshot, block: SchedulePlan["blocks"][number]): string {
  return block.entityType === "workSession"
    ? titleFor(snapshot, "task", block.taskId ?? "")
    : titleFor(snapshot, "routine", block.entityId);
}

function schedulingTypeForBlock(
  snapshot: LifeOSSnapshot,
  block: SchedulePlan["blocks"][number],
): SchedulingType {
  return block.entityType === "workSession"
    ? schedulingTypeFor(snapshot, "task", block.taskId ?? "")
    : schedulingTypeFor(snapshot, "routine", block.entityId);
}

function schedulingTypeFor(
  snapshot: LifeOSSnapshot,
  entityType: "task" | "routine",
  entityId: string,
): SchedulingType {
  if (entityType === "task") {
    return snapshot.tasks.find((task) => task.id === entityId)?.schedulingType ?? "flexible";
  }
  return snapshot.routines.find((routine) => routine.id === entityId)?.schedulingType ?? "flexible";
}

export function createPlanPreviewViewModel(
  plan: SchedulePlan,
  snapshot: LifeOSSnapshot,
): PlanPreviewViewModel {
  const blocks = plan.blocks
    .map((block) => ({
      ...block,
      title: titleForBlock(snapshot, block),
      schedulingType: schedulingTypeForBlock(snapshot, block),
    }))
    .sort(
      (a, b) =>
        a.start.localeCompare(b.start) ||
        a.end.localeCompare(b.end) ||
        a.id.localeCompare(b.id),
    );

  const warnings = plan.unscheduled.map((item, index) => ({
    key: `${item.entityType}:${item.entityId}:${item.occurrenceDate ?? ""}:${item.reason}:${index}`,
    ...item,
    title: titleFor(snapshot, item.entityType, item.entityId),
  }));

  return {
    blocks,
    warnings,
    isEmpty: blocks.length === 0 && warnings.length === 0,
  };
}

function timingInWindow(timing: PlannedTiming, window: SchedulerWindow): boolean {
  return timing.start < window.end && timing.end > window.start;
}

export function createCommittedPlanViewModel(
  snapshot: LifeOSSnapshot,
  selectedDate: Date,
): CommittedPlanBlock[] {
  const window = planningWindowForDate(selectedDate);
  const blocks: CommittedPlanBlock[] = [];

  const tasksById = new Map(snapshot.tasks.map((task) => [task.id, task]));
  for (const session of snapshot.workSessions) {
    if (session.status === "cancelled") continue;
    if (!(session.plannedStart < window.end && session.plannedEnd > window.start)) continue;
    const task = tasksById.get(session.taskId);
    blocks.push({
      id: session.id,
      entityId: session.id,
      entityType: "workSession",
      taskId: session.taskId,
      title: task?.title ?? "Untitled task",
      schedulingType: task?.schedulingType ?? "flexible",
      start: session.plannedStart,
      end: session.plannedEnd,
      reason: session.schedulerReason,
      appliedAt: session.createdAt,
      planFingerprint: session.planFingerprint,
      startedAt: session.actual?.startedAt,
      status: session.status,
    });
  }

  for (const routine of snapshot.routines) {
    for (const timing of routine.planned ?? []) {
      if (!timingInWindow(timing, window)) continue;
      blocks.push({
        id: timing.blockId,
        entityId: routine.id,
        entityType: "routine",
        title: routine.title,
        schedulingType: routine.schedulingType,
        start: timing.start,
        end: timing.end,
        reason: "Committed from an applied LifeOS plan.",
        appliedAt: timing.appliedAt,
        planFingerprint: timing.planFingerprint,
      });
    }
  }

  return blocks.sort(
    (a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end) || a.id.localeCompare(b.id),
  );
}
