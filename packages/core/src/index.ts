/**
 * Shared entity shapes and persistence contracts; preserve serialized compatibility.
 * Read root AGENTS.md and the nearest scoped AGENTS.md before changing this module.
 */
export type SchedulingType = "fixed" | "flexible" | "optional";

export type EntityType = "event" | "task" | "routine" | "workSession";

export interface SourceMetadata {
  kind: "manual" | "import" | "integration" | "ai";
  provider?: string;
  externalId?: string;
  importedAt?: string;
}

export interface AuditEntry {
  id: string;
  at: string;
  actor: "user" | "scheduler" | "import" | "ai";
  action: string;
  summary?: string;
}

export interface ActualTiming {
  startedAt?: string;
  completedAt?: string;
  actualMinutes?: number;
}

export interface PlannedTiming {
  blockId: string;
  start: string;
  end: string;
  planFingerprint: string;
  appliedAt: string;
  occurrenceDate?: string;
  timeZone?: string;
}

export interface BaseEntity {
  id: string;
  createdAt: string;
  updatedAt: string;
  source?: SourceMetadata;
  auditTrail?: AuditEntry[];
}

export interface RecurrenceRule {
  frequency: "weekly";
  interval: number;
  daysOfWeek?: number[];
  until?: string;
}

export interface Event extends BaseEntity {
  title: string;
  start: string;
  end: string;
  recurrence?: RecurrenceRule;
  category: string;
  schedulingType: SchedulingType;
  notes?: string;
}

/** Events saved as free time, such as Canvas deadline markers, never make the user busy. */
export function eventBlocksTime(event: Pick<Event, "category">): boolean {
  return !/^(free|available|availability|open)$/i.test(event.category?.trim() ?? "");
}

export type TaskPriority = "low" | "normal" | "high";

export interface Task extends BaseEntity {
  title: string;
  due?: string;
  estimatedMinutes?: number;
  priority: TaskPriority;
  schedulingType: SchedulingType;
  completed: boolean;
  completedAt?: string;
  notes?: string;
}

export interface AdaptiveRoutinePolicy {
  timesPerWeek: number;
  preferredDays?: number[];
  avoidDays?: number[];
  recoveryHours?: number;
}

export interface Routine extends BaseEntity {
  title: string;
  preferredWindow: {
    start: string;
    end: string;
  };
  daysOfWeek: number[];
  estimatedMinutes: number;
  schedulingType: SchedulingType;
  active: boolean;
  adaptive?: AdaptiveRoutinePolicy;
  planned?: PlannedTiming[];
  notes?: string;
}

export type WorkSessionStatus =
  | "planned"
  | "in_progress"
  | "completed"
  | "skipped"
  | "cancelled";

export interface WorkSessionProvenance {
  kind: "scheduler" | "replan" | "defer" | "manual";
  commandId?: string;
  proposalId?: string;
  derivedFromSessionId?: string;
}

export interface WorkSession extends BaseEntity {
  taskId: string;
  plannedStart: string;
  plannedEnd: string;
  status: WorkSessionStatus;
  actual?: ActualTiming;
  planFingerprint: string;
  planningWindow: {
    start: string;
    end: string;
  };
  timeZone?: string;
  chunk: {
    index: number;
    count: number;
    plannedMinutes: number;
  };
  schedulerReason: string;
  provenance: WorkSessionProvenance;
  statusReason?: string;
}

export interface LifeOSSnapshot {
  events: Event[];
  tasks: Task[];
  routines: Routine[];
  workSessions: WorkSession[];
  schemaVersion: number;
}

export interface LifeOSRepository {
  getSnapshot(): Promise<LifeOSSnapshot>;
}

export const EMPTY_SNAPSHOT: LifeOSSnapshot = {
  events: [],
  tasks: [],
  routines: [],
  workSessions: [],
  schemaVersion: 2,
};

export function normalizeLifeOSSnapshot(snapshot: Partial<LifeOSSnapshot>): LifeOSSnapshot {
  return {
    events: Array.isArray(snapshot.events) ? snapshot.events : [],
    tasks: Array.isArray(snapshot.tasks) ? snapshot.tasks : [],
    routines: Array.isArray(snapshot.routines) ? snapshot.routines : [],
    workSessions: Array.isArray(snapshot.workSessions) ? snapshot.workSessions : [],
    schemaVersion: 2,
  };
}

export function plannedWorkSessionMinutes(session: WorkSession): number {
  const start = Date.parse(session.plannedStart);
  const end = Date.parse(session.plannedEnd);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  return Math.round((end - start) / 60_000);
}

export function completedWorkSessionMinutes(session: WorkSession): number {
  if (session.status !== "completed") return 0;
  const actual = session.actual?.actualMinutes;
  return typeof actual === "number" && Number.isFinite(actual) && actual >= 0
    ? Math.round(actual)
    : plannedWorkSessionMinutes(session);
}

export interface TaskEffortSummary {
  estimatedMinutes: number;
  completedMinutes: number;
  committedMinutes: number;
  remainingUnscheduledMinutes: number;
}

export function taskEffortSummary(task: Task, sessions: WorkSession[]): TaskEffortSummary {
  const rawEstimate = task.estimatedMinutes;
  const estimatedMinutes = typeof rawEstimate === "number" && Number.isFinite(rawEstimate)
    ? Math.max(0, rawEstimate)
    : 0;
  const related = sessions.filter((session) => session.taskId === task.id);
  const completedMinutes = related.reduce(
    (total, session) => total + completedWorkSessionMinutes(session),
    0,
  );
  const committedMinutes = related
    .filter((session) => session.status === "planned" || session.status === "in_progress")
    .reduce((total, session) => total + plannedWorkSessionMinutes(session), 0);
  return {
    estimatedMinutes,
    completedMinutes,
    committedMinutes,
    remainingUnscheduledMinutes: task.completed
      ? 0
      : Math.max(0, estimatedMinutes - completedMinutes - committedMinutes),
  };
}
