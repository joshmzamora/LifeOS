import type { LifeOSSnapshot, PlannedBlock, Task } from "@lifeos/core";
import type { SchedulePlan, UnscheduledItem } from "@lifeos/scheduler";

export interface PersistedPlanView {
  plan: SchedulePlan["plan"];
  blocks: PlannedBlock[];
  unscheduled: UnscheduledItem[];
  reusedPreviousPlan?: boolean;
}

export interface ExecutionBlock {
  block: PlannedBlock;
  title: string;
  start: Date;
  end: Date;
  completed: boolean;
  actualMinutes: number;
}

export interface AttentionItem {
  key: string;
  entityType: "task" | "routine";
  entityId: string;
  title: string;
  reason: string;
  overdue: boolean;
}

export interface ProgressSummary {
  plannedBlocks: number;
  completedBlocks: number;
  plannedMinutes: number;
  actualMinutes: number;
  missedBlocks: number;
  overdueTasks: number;
  status: "empty" | "complete" | "on_track" | "attention";
}

function sameLocalDay(left: Date, right: Date): boolean {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  );
}

function blockDurationMinutes(block: PlannedBlock): number {
  return Math.max(0, Math.round((Date.parse(block.end) - Date.parse(block.start)) / 60_000));
}

function entityForBlock(data: LifeOSSnapshot, block: PlannedBlock) {
  return block.entityType === "task"
    ? data.tasks.find((task) => task.id === block.entityId)
    : data.routines.find((routine) => routine.id === block.entityId);
}

function blockCompleted(data: LifeOSSnapshot, block: PlannedBlock): boolean {
  if (block.entityType === "task") {
    const task = data.tasks.find((item) => item.id === block.entityId);
    return Boolean(task?.completed || task?.actual?.completedAt);
  }
  const routine = data.routines.find((item) => item.id === block.entityId);
  return Boolean(routine?.actual?.completedAt);
}

export function executionBlocksForDate(
  data: LifeOSSnapshot,
  plan: PersistedPlanView | null,
  selectedDate: Date,
): ExecutionBlock[] {
  if (!plan) return [];
  return plan.blocks
    .filter((block) => block.state === "planned" && sameLocalDay(new Date(block.start), selectedDate))
    .map((block) => {
      const entity = entityForBlock(data, block);
      const duration = blockDurationMinutes(block);
      return {
        block,
        title: entity && "title" in entity ? entity.title : "Planned block",
        start: new Date(block.start),
        end: new Date(block.end),
        completed: blockCompleted(data, block),
        actualMinutes: entity?.actual?.actualMinutes ?? (blockCompleted(data, block) ? duration : 0),
      };
    })
    .sort(
      (left, right) =>
        left.start.getTime() - right.start.getTime() ||
        left.end.getTime() - right.end.getTime() ||
        left.block.id.localeCompare(right.block.id),
    );
}

export function selectCurrentBlock(blocks: ExecutionBlock[], now: Date): ExecutionBlock | null {
  return blocks.find((item) => !item.completed && item.start <= now && item.end > now) ?? null;
}

export function selectNextBlocks(
  blocks: ExecutionBlock[],
  now: Date,
  selectedDate: Date,
): ExecutionBlock[] {
  const today = sameLocalDay(now, selectedDate);
  return blocks
    .filter((item) => !item.completed && (!today || item.start > now))
    .sort(
      (left, right) =>
        left.start.getTime() - right.start.getTime() ||
        left.block.id.localeCompare(right.block.id),
    );
}

function attentionTitle(data: LifeOSSnapshot, item: UnscheduledItem): string {
  if (item.entityType === "task") {
    return data.tasks.find((task) => task.id === item.entityId)?.title ?? "Task";
  }
  return data.routines.find((routine) => routine.id === item.entityId)?.title ?? "Routine";
}

function fallbackUnscheduledReason(task: Task): string {
  if (!task.estimatedMinutes || task.estimatedMinutes <= 0) {
    return "Not scheduled: no duration estimate is available.";
  }
  if (task.schedulingType === "fixed") {
    return "Not scheduled: fixed tasks need an explicit time.";
  }
  if (task.due) {
    return "Not scheduled in the active plan before its deadline.";
  }
  return "Not scheduled in the active plan.";
}

export function attentionItems(
  data: LifeOSSnapshot,
  plan: PersistedPlanView | null,
  now: Date,
): AttentionItem[] {
  const result: AttentionItem[] = [];
  const seen = new Set<string>();

  for (const item of plan?.unscheduled ?? []) {
    const key = `${item.entityType}:${item.entityId}:${item.occurrenceKey ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const task = item.entityType === "task" ? data.tasks.find((candidate) => candidate.id === item.entityId) : undefined;
    result.push({
      key,
      entityType: item.entityType,
      entityId: item.entityId,
      title: attentionTitle(data, item),
      reason: item.message,
      overdue: Boolean(task?.due && !task.completed && Date.parse(task.due) < now.getTime()),
    });
  }

  const scheduledTaskIds = new Set(
    (plan?.blocks ?? [])
      .filter((block) => block.entityType === "task" && block.state === "planned")
      .map((block) => block.entityId),
  );
  const planEnd = plan ? Date.parse(plan.plan.windowEnd) : null;

  for (const task of data.tasks) {
    if (task.completed) continue;
    const key = `task:${task.id}:`;
    if (seen.has(key)) continue;

    const dueAt = task.due ? Date.parse(task.due) : null;
    const overdue = dueAt !== null && dueAt < now.getTime();
    const scheduled = scheduledTaskIds.has(task.id);

    if (scheduled && !overdue) continue;
    if (!plan && !overdue) continue;
    if (!scheduled && !overdue && dueAt !== null && planEnd !== null && dueAt > planEnd) continue;

    seen.add(key);
    result.push({
      key,
      entityType: "task",
      entityId: task.id,
      title: task.title,
      reason: overdue
        ? scheduled
          ? "Overdue; the active plan still contains a recovery block."
          : "Overdue and not scheduled in the active plan."
        : fallbackUnscheduledReason(task),
      overdue,
    });
  }

  return result.sort(
    (left, right) =>
      Number(right.overdue) - Number(left.overdue) || left.title.localeCompare(right.title) || left.key.localeCompare(right.key),
  );
}

export function progressSummary(
  data: LifeOSSnapshot,
  blocks: ExecutionBlock[],
  now: Date,
): ProgressSummary {
  const plannedMinutes = blocks.reduce((total, item) => total + blockDurationMinutes(item.block), 0);
  const completedBlocks = blocks.filter((item) => item.completed).length;
  const actualMinutes = blocks.reduce((total, item) => total + item.actualMinutes, 0);
  const missedBlocks = blocks.filter((item) => !item.completed && item.end <= now).length;
  const overdueTasks = data.tasks.filter(
    (task) => !task.completed && task.due && Date.parse(task.due) < now.getTime(),
  ).length;

  let status: ProgressSummary["status"] = "on_track";
  if (blocks.length === 0) status = "empty";
  else if (completedBlocks === blocks.length) status = "complete";
  else if (missedBlocks > 0 || overdueTasks > 0) status = "attention";

  return {
    plannedBlocks: blocks.length,
    completedBlocks,
    plannedMinutes,
    actualMinutes,
    missedBlocks,
    overdueTasks,
    status,
  };
}

export function normalizePlanPayload(value: unknown): PersistedPlanView {
  if (!value || typeof value !== "object") throw new Error("Invalid plan response");
  const record = value as Record<string, unknown>;
  if (!record.plan || typeof record.plan !== "object" || !Array.isArray(record.blocks)) {
    throw new Error("Invalid plan response");
  }
  return {
    plan: record.plan as SchedulePlan["plan"],
    blocks: record.blocks as PlannedBlock[],
    unscheduled: Array.isArray(record.unscheduled) ? (record.unscheduled as UnscheduledItem[]) : [],
    reusedPreviousPlan: typeof record.reusedPreviousPlan === "boolean" ? record.reusedPreviousPlan : undefined,
  };
}
