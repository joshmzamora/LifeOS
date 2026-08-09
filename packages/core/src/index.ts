export type SchedulingType = "fixed" | "flexible" | "optional";

export type EntityType =
  | "event"
  | "task"
  | "routine"
  | "goal"
  | "project"
  | "course"
  | "habit"
  | "health_metric"
  | "constraint";

export type ExecutionEntityType = "event" | "task" | "routine";
export type StrategicPriority = "low" | "normal" | "high" | "critical";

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

export interface BaseEntity {
  id: string;
  createdAt: string;
  updatedAt: string;
  source?: SourceMetadata;
  auditTrail?: AuditEntry[];
  actual?: ActualTiming;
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

export type TaskPriority = "low" | "normal" | "high";

export interface Task extends BaseEntity {
  title: string;
  due?: string;
  estimatedMinutes?: number;
  priority: TaskPriority;
  schedulingType: SchedulingType;
  completed: boolean;
  notes?: string;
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
  notes?: string;
}

export interface SuccessCriterion {
  id: string;
  description: string;
  achieved: boolean;
}

export interface Goal extends BaseEntity {
  title: string;
  description?: string;
  status: "active" | "paused" | "achieved" | "abandoned";
  horizon: "short_term" | "medium_term" | "long_term";
  priority: StrategicPriority;
  targetDate?: string;
  successCriteria?: SuccessCriterion[];
}

export interface Project extends BaseEntity {
  title: string;
  description?: string;
  status: "planned" | "active" | "blocked" | "completed" | "cancelled";
  priority: StrategicPriority;
  targetDate?: string;
}

export interface Course extends BaseEntity {
  title: string;
  code?: string;
  term?: string;
  instructor?: string;
  status: "upcoming" | "active" | "completed" | "dropped";
  metadata?: {
    credits?: number;
    gradeTarget?: number | string;
    gradingScheme?: unknown;
  };
}

export interface Habit extends BaseEntity {
  title: string;
  status: "active" | "paused" | "retired";
  cadence: {
    period: "day" | "week";
    targetCount: number;
  };
  minimumDurationMinutes?: number;
}

export interface HealthMetric extends BaseEntity {
  name: string;
  unit: string;
  category: "fitness" | "sleep" | "nutrition" | "body" | "recovery" | "custom";
  direction?: "increase" | "decrease" | "maintain" | "range";
  target?: {
    min?: number;
    max?: number;
    value?: number;
  };
}

export interface Constraint extends BaseEntity {
  title: string;
  enabled: boolean;
  strength: "hard" | "soft";
  kind:
    | "availability"
    | "blocked_time"
    | "work_window"
    | "max_daily_load"
    | "minimum_break"
    | "preferred_window"
    | "custom";
  scope?: {
    entityIds?: string[];
    entityTypes?: EntityType[];
    categories?: string[];
  };
  rule: Record<string, unknown>;
  constraintSource: "user" | "system" | "integration" | "ai";
}

export type LifeOSEntity =
  | Event
  | Task
  | Routine
  | Goal
  | Project
  | Course
  | Habit
  | HealthMetric
  | Constraint;

export interface EntityReference {
  entityType: EntityType;
  entityId: string;
}

export interface EntityRelationship {
  id: string;
  type: "belongs_to" | "supports" | "parent_of" | "implements" | "tracks" | "related_to";
  from: EntityReference;
  to: EntityReference;
  role?: string;
  createdAt: string;
}

export interface TimeWindow {
  start: string;
  end: string;
}

export interface PlanningPreferences {
  timezone: string;
  dayStartsAt: string;
  dayEndsAt: string;
  defaultMinimumBreakMinutes: number;
  preferredFocusBlockMinutes?: number;
  maximumFocusBlockMinutes?: number;
  preferredWorkWindows?: TimeWindow[];
  energyPreferences?: Record<string, unknown>;
}

export interface Plan {
  id: string;
  windowStart: string;
  windowEnd: string;
  generatedAt: string;
  schedulerVersion: string;
  inputFingerprint: string;
  status: "active" | "superseded" | "completed";
}

export interface PlannedBlock {
  id: string;
  planId: string;
  entityType: "task" | "routine";
  entityId: string;
  start: string;
  end: string;
  reason?: string;
  state: "planned" | "cancelled" | "superseded";
}

export interface ExecutionRecord {
  id: string;
  entityType: ExecutionEntityType;
  entityId: string;
  plannedBlockId?: string;
  occurrenceKey?: string;
  startedAt?: string;
  endedAt?: string;
  status: "started" | "completed" | "partial" | "skipped" | "cancelled";
  actualMinutes?: number;
  metrics?: Record<string, number>;
  recordedAt: string;
  source: "user" | "timer" | "integration" | "system";
}

export interface HealthMeasurement {
  id: string;
  metricId: string;
  recordedAt: string;
  value: number;
  unit: string;
  source?: "manual" | "apple_health" | "google_health" | "device" | "integration";
  metadata?: Record<string, unknown>;
}

export interface LifeOSSnapshot {
  events: Event[];
  tasks: Task[];
  routines: Routine[];
  goals: Goal[];
  projects: Project[];
  courses: Course[];
  habits: Habit[];
  healthMetrics: HealthMetric[];
  constraints: Constraint[];
  relationships: EntityRelationship[];
  schemaVersion: number;
}

export interface LifeOSRepository {
  getSnapshot(): Promise<LifeOSSnapshot>;
  saveEvent(event: Event): Promise<void>;
  saveTask(task: Task): Promise<void>;
  saveRoutine(routine: Routine): Promise<void>;
  delete(entityType: EntityType, id: string): Promise<void>;
}

export const CURRENT_LIFEOS_SCHEMA_VERSION = 3;

export const EMPTY_SNAPSHOT: LifeOSSnapshot = {
  events: [],
  tasks: [],
  routines: [],
  goals: [],
  projects: [],
  courses: [],
  habits: [],
  healthMetrics: [],
  constraints: [],
  relationships: [],
  schemaVersion: CURRENT_LIFEOS_SCHEMA_VERSION,
};

export function normalizeLifeOSSnapshot(snapshot: Partial<LifeOSSnapshot>): LifeOSSnapshot {
  return {
    events: snapshot.events ?? [],
    tasks: snapshot.tasks ?? [],
    routines: snapshot.routines ?? [],
    goals: snapshot.goals ?? [],
    projects: snapshot.projects ?? [],
    courses: snapshot.courses ?? [],
    habits: snapshot.habits ?? [],
    healthMetrics: snapshot.healthMetrics ?? [],
    constraints: snapshot.constraints ?? [],
    relationships: snapshot.relationships ?? [],
    schemaVersion: snapshot.schemaVersion ?? 1,
  };
}