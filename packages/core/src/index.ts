export type SchedulingType = "fixed" | "flexible" | "optional";

export type EntityType = "event" | "task" | "routine";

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
}

export interface BaseEntity {
  id: string;
  createdAt: string;
  updatedAt: string;
  source?: SourceMetadata;
  auditTrail?: AuditEntry[];
  planned?: PlannedTiming[];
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

export interface LifeOSSnapshot {
  events: Event[];
  tasks: Task[];
  routines: Routine[];
  schemaVersion: number;
}

export interface LifeOSRepository {
  getSnapshot(): Promise<LifeOSSnapshot>;
  saveEvent(event: Event): Promise<void>;
  saveTask(task: Task): Promise<void>;
  saveRoutine(routine: Routine): Promise<void>;
  delete(entityType: EntityType, id: string): Promise<void>;
}

export const EMPTY_SNAPSHOT: LifeOSSnapshot = {
  events: [],
  tasks: [],
  routines: [],
  schemaVersion: 1,
};
