import type {
  EntityRelationship,
  Event,
  ExecutionRecord,
  PlannedBlock,
  Project,
  Task,
} from "@lifeos/core";
import type { UnscheduledItem } from "@lifeos/scheduler";
import type { PlanChangedExplanation, PlanningControlState } from "../automatic-replanning";
import type { PersistedPlan } from "../plan-orchestration";
import type {
  AttentionCandidate,
  AttentionEvaluationResult,
  AttentionSeverity,
} from "./types";

const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;
const AT_RISK_LEAD_MS = 15 * MINUTE_MS;

export interface AttentionEvaluationInput {
  now: string;
  timezone: string;
  tasks: Task[];
  events: Event[];
  projects: Project[];
  relationships: EntityRelationship[];
  activePlan: PersistedPlan | null;
  executionRecords: ExecutionRecord[];
  planningControl: Pick<
    PlanningControlState,
    "publishedRevision" | "lastChange" | "lastPublishedUnscheduled"
  >;
  lastSeenPublishedRevision: number;
}

function isoMs(value: string): number | null {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatLocal(iso: string, timezone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

function severityForDeadline(msRemaining: number): AttentionSeverity {
  if (msRemaining <= 2 * HOUR_MS) return "urgent";
  if (msRemaining <= 6 * HOUR_MS) return "important";
  return "info";
}

function severityForPreparation(msRemaining: number): AttentionSeverity {
  return msRemaining <= 6 * HOUR_MS ? "urgent" : "important";
}

function pushThreshold(values: number[], threshold: number, nowMs: number): void {
  if (threshold > nowMs) values.push(threshold);
}

function taskById(tasks: Task[]): Map<string, Task> {
  return new Map(tasks.map((task) => [task.id, task]));
}

function terminalByBlock(records: ExecutionRecord[]): Set<string> {
  const terminal = new Set<string>();
  for (const record of records) {
    if (
      record.plannedBlockId &&
      ["completed", "partial", "skipped", "cancelled"].includes(record.status)
    ) {
      terminal.add(record.plannedBlockId);
    }
  }
  return terminal;
}

function startedByBlock(records: ExecutionRecord[]): Set<string> {
  const terminal = terminalByBlock(records);
  const started = new Set<string>();
  for (const record of records) {
    if (record.plannedBlockId && record.status === "started" && !terminal.has(record.plannedBlockId)) {
      started.add(record.plannedBlockId);
    }
  }
  return started;
}

function directRelatedTaskIds(eventId: string, relationships: EntityRelationship[]): string[] {
  const ids = new Set<string>();
  for (const relationship of relationships) {
    if (relationship.from.entityType === "event" && relationship.from.entityId === eventId && relationship.to.entityType === "task") {
      ids.add(relationship.to.entityId);
    }
    if (relationship.to.entityType === "event" && relationship.to.entityId === eventId && relationship.from.entityType === "task") {
      ids.add(relationship.from.entityId);
    }
  }
  return [...ids].sort();
}

function unscheduledByTask(items: UnscheduledItem[]): Map<string, UnscheduledItem> {
  const map = new Map<string, UnscheduledItem>();
  for (const item of items) {
    if (item.entityType === "task" && !map.has(item.entityId)) map.set(item.entityId, item);
  }
  return map;
}

function candidateTaskAlerts(
  input: AttentionEvaluationInput,
  nowMs: number,
  thresholds: number[],
): AttentionCandidate[] {
  const candidates: AttentionCandidate[] = [];
  const unscheduled = unscheduledByTask(input.planningControl.lastPublishedUnscheduled);

  for (const task of input.tasks) {
    if (task.completed) continue;
    const dominanceKey = `task:${task.id}`;
    const dueMs = task.due ? isoMs(task.due) : null;

    if (dueMs !== null) {
      const remaining = dueMs - nowMs;
      if (remaining < 0) {
        candidates.push({
          dedupeKey: `overdue_work:task:${task.id}`,
          dominanceKey,
          dominanceRank: 100,
          kind: "overdue_work",
          severity: "urgent",
          title: `Overdue: ${task.title}`,
          body: `This task was due ${formatLocal(task.due!, input.timezone)} and is still incomplete.`,
          sourceType: "task",
          sourceId: task.id,
          conditionHash: `overdue:${task.id}:${task.due}`,
          actionAt: task.due,
          payload: { due: task.due, priority: task.priority },
        });
      } else if (remaining <= DAY_MS) {
        candidates.push({
          dedupeKey: `upcoming_deadline:task:${task.id}`,
          dominanceKey,
          dominanceRank: 50,
          kind: "upcoming_deadline",
          severity: severityForDeadline(remaining),
          title: `Deadline coming up: ${task.title}`,
          body: `Due ${formatLocal(task.due!, input.timezone)}.`,
          sourceType: "task",
          sourceId: task.id,
          conditionHash: `upcoming:${task.id}:${task.due}`,
          actionAt: task.due,
          payload: { due: task.due, priority: task.priority },
        });
      } else {
        pushThreshold(thresholds, dueMs - DAY_MS, nowMs);
      }
      pushThreshold(thresholds, dueMs - 6 * HOUR_MS, nowMs);
      pushThreshold(thresholds, dueMs - 2 * HOUR_MS, nowMs);
      pushThreshold(thresholds, dueMs, nowMs);
    }

    const unscheduledItem = unscheduled.get(task.id);
    if (task.priority === "high" && unscheduledItem) {
      const severity: AttentionSeverity = dueMs !== null && dueMs - nowMs <= DAY_MS ? "urgent" : "important";
      candidates.push({
        dedupeKey: `unscheduled_high_priority:task:${task.id}`,
        dominanceKey,
        dominanceRank: 80,
        kind: "unscheduled_high_priority",
        severity,
        title: `High-priority work is unscheduled: ${task.title}`,
        body: unscheduledItem.message,
        sourceType: "task",
        sourceId: task.id,
        sourceOccurrenceKey: unscheduledItem.occurrenceKey,
        conditionHash: `unscheduled:${task.id}:${unscheduledItem.code}:${(unscheduledItem.blockingConstraintIds ?? []).slice().sort().join(",")}`,
        actionAt: task.due,
        payload: {
          code: unscheduledItem.code,
          blockingConstraintIds: unscheduledItem.blockingConstraintIds ?? [],
          due: task.due,
        },
      });
    }
  }

  return candidates;
}

function preparationAlerts(
  input: AttentionEvaluationInput,
  nowMs: number,
  thresholds: number[],
): AttentionCandidate[] {
  const candidates: AttentionCandidate[] = [];
  const tasks = taskById(input.tasks);

  for (const event of input.events) {
    if (event.schedulingType !== "fixed") continue;
    const startMs = isoMs(event.start);
    if (startMs === null || startMs <= nowMs) continue;
    const remaining = startMs - nowMs;
    if (remaining > DAY_MS) {
      pushThreshold(thresholds, startMs - DAY_MS, nowMs);
      continue;
    }

    const openRelated = directRelatedTaskIds(event.id, input.relationships)
      .map((id) => tasks.get(id))
      .filter((task): task is Task => Boolean(task && !task.completed));
    if (openRelated.length === 0) continue;

    const taskIds = openRelated.map((task) => task.id).sort();
    candidates.push({
      dedupeKey: `preparation_need:event:${event.id}`,
      dominanceKey: `event:${event.id}:preparation`,
      dominanceRank: 70,
      kind: "preparation_need",
      severity: severityForPreparation(remaining),
      title: `Preparation needed: ${event.title}`,
      body: `${openRelated.length} related ${openRelated.length === 1 ? "task is" : "tasks are"} still open before ${formatLocal(event.start, input.timezone)}.`,
      sourceType: "event",
      sourceId: event.id,
      conditionHash: `prep:${event.id}:${event.start}:${taskIds.join(",")}`,
      actionAt: event.start,
      payload: { eventStart: event.start, taskIds },
    });
    pushThreshold(thresholds, startMs - 6 * HOUR_MS, nowMs);
    pushThreshold(thresholds, startMs, nowMs);
  }

  return candidates;
}

function scheduleConflictAlerts(
  input: AttentionEvaluationInput,
  nowMs: number,
  thresholds: number[],
): AttentionCandidate[] {
  const candidates: AttentionCandidate[] = [];
  const horizon = nowMs + WEEK_MS;
  const fixed = input.events
    .filter((event) => event.schedulingType === "fixed")
    .map((event) => ({ event, start: isoMs(event.start), end: isoMs(event.end) }))
    .filter((value): value is { event: Event; start: number; end: number } =>
      value.start !== null && value.end !== null && value.end > nowMs && value.start < horizon && value.end > value.start,
    )
    .sort((a, b) => a.start - b.start || a.event.id.localeCompare(b.event.id));

  for (let index = 0; index < fixed.length; index += 1) {
    const left = fixed[index]!;
    for (let other = index + 1; other < fixed.length; other += 1) {
      const right = fixed[other]!;
      if (right.start >= left.end) break;
      if (right.end <= left.start) continue;
      const ids = [left.event.id, right.event.id].sort();
      const conflictStart = Math.max(left.start, right.start);
      const conflictEnd = Math.min(left.end, right.end);
      candidates.push({
        dedupeKey: `schedule_conflict:${ids.join(":")}`,
        dominanceKey: `schedule_conflict:${ids.join(":")}`,
        dominanceRank: 90,
        kind: "schedule_conflict",
        severity: conflictStart - nowMs <= 2 * HOUR_MS ? "urgent" : "important",
        title: "Fixed commitments overlap",
        body: `${left.event.title} conflicts with ${right.event.title} starting ${formatLocal(new Date(conflictStart).toISOString(), input.timezone)}.`,
        sourceType: "event",
        sourceId: ids[0]!,
        conditionHash: `conflict:${ids.join(":")}:${conflictStart}:${conflictEnd}`,
        actionAt: new Date(conflictStart).toISOString(),
        payload: { eventIds: ids, conflictStart: new Date(conflictStart).toISOString(), conflictEnd: new Date(conflictEnd).toISOString() },
      });
      pushThreshold(thresholds, conflictStart - 2 * HOUR_MS, nowMs);
      pushThreshold(thresholds, conflictEnd, nowMs);
    }
  }
  return candidates;
}

function planChangeAlert(
  input: AttentionEvaluationInput,
): AttentionCandidate[] {
  const change: PlanChangedExplanation | undefined = input.planningControl.lastChange;
  if (!change || change.publishedRevision <= input.lastSeenPublishedRevision) return [];
  const significant = change.changes.some((item) => item.kind === "became_unscheduled") || change.unscheduled.length > 0;
  return [{
    dedupeKey: `plan_changed:revision:${change.publishedRevision}`,
    dominanceKey: `plan_changed:revision:${change.publishedRevision}`,
    dominanceRank: 40,
    kind: "plan_changed",
    severity: significant ? "important" : "info",
    title: "Your plan changed",
    body: `${change.changes.length} planned ${change.changes.length === 1 ? "item changed" : "items changed"}${change.unscheduled.length ? `; ${change.unscheduled.length} item${change.unscheduled.length === 1 ? " is" : "s are"} unscheduled` : ""}.`,
    sourceType: "plan",
    sourceId: change.planId,
    conditionHash: `plan:${change.publishedRevision}:${change.planId}`,
    payload: {
      publishedRevision: change.publishedRevision,
      planId: change.planId,
      previousPlanId: change.previousPlanId,
      changes: change.changes,
      unscheduled: change.unscheduled,
    },
  }];
}

function blockRiskAlerts(
  input: AttentionEvaluationInput,
  nowMs: number,
  thresholds: number[],
): AttentionCandidate[] {
  const plan = input.activePlan;
  if (!plan) return [];
  const terminal = terminalByBlock(input.executionRecords);
  const started = startedByBlock(input.executionRecords);
  const candidates: AttentionCandidate[] = [];

  for (const block of plan.blocks.filter((value) => value.state === "planned")) {
    if (terminal.has(block.id) || started.has(block.id)) continue;
    const startMs = isoMs(block.start);
    const endMs = isoMs(block.end);
    if (startMs === null || endMs === null) continue;
    const riskStart = startMs - AT_RISK_LEAD_MS;
    pushThreshold(thresholds, riskStart, nowMs);
    pushThreshold(thresholds, startMs, nowMs);
    pushThreshold(thresholds, endMs, nowMs);

    let stage: "at_risk" | "late" | "missed" | null = null;
    if (nowMs >= endMs) stage = "missed";
    else if (nowMs >= startMs) stage = "late";
    else if (nowMs >= riskStart) stage = "at_risk";
    if (!stage) continue;

    const severity: AttentionSeverity = stage === "at_risk" ? "important" : "urgent";
    candidates.push({
      dedupeKey: `missed_at_risk_block:block:${block.id}`,
      dominanceKey: `planned_block:${block.id}`,
      dominanceRank: 85,
      kind: "missed_at_risk_block",
      severity,
      title: stage === "missed" ? "Planned block was missed" : "Planned block needs attention",
      body: stage === "missed"
        ? `The planned ${block.entityType} block ending ${formatLocal(block.end, input.timezone)} has no execution record.`
        : `The planned ${block.entityType} block ${stage === "late" ? "has started" : "starts soon"} and has not been started in LifeOS.`,
      sourceType: "planned_block",
      sourceId: block.id,
      sourceOccurrenceKey: block.entityType === "routine" ? `${block.entityId}:${block.start}` : undefined,
      conditionHash: `block-risk:${block.id}:${stage}`,
      actionAt: block.start,
      payload: { stage, planId: block.planId, entityType: block.entityType, entityId: block.entityId, start: block.start, end: block.end },
    });
  }
  return candidates;
}

function importantFollowUps(projects: Project[]): AttentionCandidate[] {
  return projects
    .filter((project) => project.status === "blocked" && (project.priority === "high" || project.priority === "critical"))
    .map((project) => ({
      dedupeKey: `important_follow_up:project:${project.id}`,
      dominanceKey: `project:${project.id}:follow_up`,
      dominanceRank: 60,
      kind: "important_follow_up" as const,
      severity: project.priority === "critical" ? "urgent" as const : "important" as const,
      title: `Blocked project needs follow-up: ${project.title}`,
      body: "This high-priority project is blocked and needs an explicit next step or dependency follow-up.",
      sourceType: "project" as const,
      sourceId: project.id,
      conditionHash: `follow-up:${project.id}:${project.status}:${project.priority}`,
      actionAt: project.targetDate,
      payload: { status: project.status, priority: project.priority, targetDate: project.targetDate },
    }));
}

function applyDominance(candidates: AttentionCandidate[]): AttentionCandidate[] {
  const selected = new Map<string, AttentionCandidate>();
  for (const candidate of candidates) {
    const current = selected.get(candidate.dominanceKey);
    if (
      !current ||
      candidate.dominanceRank > current.dominanceRank ||
      (candidate.dominanceRank === current.dominanceRank && candidate.dedupeKey.localeCompare(current.dedupeKey) < 0)
    ) {
      selected.set(candidate.dominanceKey, candidate);
    }
  }
  return [...selected.values()].sort((a, b) =>
    b.dominanceRank - a.dominanceRank || a.dedupeKey.localeCompare(b.dedupeKey),
  );
}

export function evaluateAttentionCandidates(input: AttentionEvaluationInput): AttentionEvaluationResult {
  const nowMs = isoMs(input.now);
  if (nowMs === null) throw new RangeError("Attention evaluation time is invalid");
  const thresholds: number[] = [];
  const all = [
    ...candidateTaskAlerts(input, nowMs, thresholds),
    ...preparationAlerts(input, nowMs, thresholds),
    ...scheduleConflictAlerts(input, nowMs, thresholds),
    ...planChangeAlert(input),
    ...blockRiskAlerts(input, nowMs, thresholds),
    ...importantFollowUps(input.projects),
  ];
  const candidates = applyDominance(all);
  const nextMs = thresholds.filter((value) => value > nowMs).sort((a, b) => a - b)[0];
  return {
    candidates,
    nextEvaluationAt: nextMs === undefined ? undefined : new Date(nextMs).toISOString(),
    observedPublishedRevision: input.planningControl.publishedRevision,
  };
}

export function activeBlockIdentity(block: PlannedBlock): string {
  return `${block.entityType}:${block.entityId}:${block.id}`;
}
