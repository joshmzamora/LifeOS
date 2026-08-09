import type {
  Constraint,
  Course,
  EntityRelationship,
  Event,
  ExecutionRecord,
  Goal,
  Habit,
  HealthMetric,
  Plan,
  PlannedBlock,
  PlanningPreferences,
  Project,
  Routine,
  Task,
} from "@lifeos/core";

export interface SchedulerWindow {
  start: string;
  end: string;
}

export interface SchedulerRules {
  dayStartsAt: string;
  dayEndsAt: string;
  minimumBreakMinutes: number;
  workingWindows: Record<number, SchedulerWindow[]>;
  durationFallbackMinutes?: number;
  timeQuantumMinutes: number;
  maxPlanningDays: number;
  maxRepairDepth: number;
  maxDisplacedBlocks: number;
  maxRepairCandidates: number;
}

export interface PreviousActivePlan {
  plan: Plan;
  blocks: PlannedBlock[];
}

export interface SchedulerInput {
  window: SchedulerWindow;
  asOf: string;
  schedulerVersion?: string;
  timezone?: string;
  events: Event[];
  tasks: Task[];
  routines: Routine[];
  goals?: Goal[];
  projects?: Project[];
  courses?: Course[];
  habits?: Habit[];
  healthMetrics?: HealthMetric[];
  constraints?: Constraint[];
  relationships?: EntityRelationship[];
  planningPreferences?: PlanningPreferences;
  executionHistory?: ExecutionRecord[];
  previousActivePlan?: PreviousActivePlan;
  rules?: Partial<SchedulerRules> & {
    workingWindows?: Record<number, SchedulerWindow[]>;
  };
}

export interface NormalizedSchedulerInput {
  window: SchedulerWindow;
  asOf: string;
  schedulerVersion: string;
  timezone: string;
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
  planningPreferences: PlanningPreferences;
  executionHistory: ExecutionRecord[];
  previousActivePlan?: PreviousActivePlan;
  rules: SchedulerRules;
}

export type UnscheduledReasonCode =
  | "missing_duration"
  | "invalid_duration"
  | "invalid_time_window"
  | "outside_planning_horizon"
  | "deadline_infeasible"
  | "hard_constraint_conflict"
  | "unsupported_hard_constraint"
  | "daily_load_limit"
  | "no_available_capacity"
  | "routine_window_unavailable"
  | "routine_occurrence_skipped"
  | "fixed_task_missing_time"
  | "displaced_by_higher_priority"
  | "optional_capacity_exhausted";

export interface UnscheduledItem {
  entityType: "task" | "routine";
  entityId: string;
  occurrenceKey?: string;
  code: UnscheduledReasonCode;
  message: string;
  blockingConstraintIds?: string[];
}

export type SchedulerDiagnosticCode =
  | "fixed_commitment_conflict"
  | "invalid_fixed_event"
  | "in_progress_hard_conflict";

export interface SchedulerDiagnostic {
  code: SchedulerDiagnosticCode;
  message: string;
  entityIds?: string[];
}

export interface SchedulePlan {
  plan: Plan;
  blocks: PlannedBlock[];
  unscheduled: UnscheduledItem[];
  unscheduledEntityIds: string[];
  diagnostics: SchedulerDiagnostic[];
  reusedPreviousPlan: boolean;
}

export interface DeterministicScheduler {
  createPlan(input: SchedulerInput): SchedulePlan;
}

export const DEFAULT_SCHEDULER_RULES: SchedulerRules = {
  dayStartsAt: "07:00",
  dayEndsAt: "22:00",
  minimumBreakMinutes: 10,
  workingWindows: {},
  durationFallbackMinutes: undefined,
  timeQuantumMinutes: 5,
  maxPlanningDays: 14,
  maxRepairDepth: 2,
  maxDisplacedBlocks: 3,
  maxRepairCandidates: 8,
};
