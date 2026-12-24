/**
 * Shared typed commands and proposal contracts; preserve consumer compatibility.
 * Read root AGENTS.md and the nearest scoped AGENTS.md before changing this module.
 */
import type {
  AdaptiveRoutinePolicy,
  EntityType,
  Event,
  RecurrenceRule,
  Routine,
  SchedulingType,
  Task,
  TaskPriority,
  WorkSession,
} from "@lifeos/core";
import type {
  ProposedTimeBlock,
  SchedulerRules,
  SchedulerWindow,
  UnscheduledEntity,
} from "@lifeos/scheduler";

export type InputModality = "text" | "voice" | "file" | "form" | "external";

export interface AttachmentRef {
  id: string;
  mediaType: string;
  fileName?: string;
}

export interface CommandSource {
  clientId: string;
  clientKind:
    | "lifeos_ui"
    | "local_interpreter"
    | "remote_interpreter"
    | "integration";
  implementation?: string;
}

export interface ExtractedValue {
  path: string;
  value: unknown;
  confidence?: number;
  evidence?: string;
}

export interface MissingInformation {
  path: string;
  reason: string;
  requiredFor: "valid_entity" | "requested_outcome" | "safe_execution";
}

export interface ClarificationQuestion {
  id: string;
  question: string;
  answersPath: string;
  answerKind: "text" | "date" | "time" | "duration" | "entity" | "choice";
  options?: Array<{ value: string; label: string }>;
}

export interface TaskDraft {
  title?: string;
  due?: string;
  estimatedMinutes?: number;
  priority?: TaskPriority;
  schedulingType?: SchedulingType;
  notes?: string;
}

export interface EventDraft {
  title?: string;
  start?: string;
  end?: string;
  recurrence?: RecurrenceRule;
  category?: string;
  schedulingType?: SchedulingType;
  notes?: string;
}

export interface RoutineDraft {
  title?: string;
  preferredWindow?: { start: string; end: string };
  daysOfWeek?: number[];
  estimatedMinutes?: number;
  schedulingType?: SchedulingType;
  active?: boolean;
  adaptive?: AdaptiveRoutinePolicy;
  notes?: string;
}

/** An omitted field keeps its saved value; null clears it. JSON cannot carry undefined. */
type PatchOf<T> = { [Field in keyof T]?: T[Field] | null };
export type TaskPatch = PatchOf<TaskDraft>;
export type EventPatch = PatchOf<EventDraft>;
export type RoutinePatch = PatchOf<RoutineDraft>;

export interface ScheduleRequest {
  window: SchedulerWindow;
  rules?: Partial<SchedulerRules>;
}

export type AtomicLifeOSIntent =
  | { kind: "create_task"; task: TaskDraft; schedule?: ScheduleRequest }
  | { kind: "update_task"; taskId: string; patch: TaskPatch }
  /** `task` carries the current details of a task kept outside this workspace, such as on Josh's shared list. */
  | ({ kind: "schedule_task"; taskId: string; task?: Pick<TaskDraft, "title" | "due" | "estimatedMinutes" | "priority"> } & ScheduleRequest)
  | { kind: "create_event"; event: EventDraft }
  | { kind: "update_event"; eventId: string; patch: EventPatch }
  | { kind: "create_routine"; routine: RoutineDraft }
  | { kind: "update_routine"; routineId: string; patch: RoutinePatch }
  | { kind: "delete_entity"; entityType: EntityType; entityId: string }
  | {
      kind: "set_task_status";
      taskId: string;
      status: "open" | "completed";
    }
  /** Checks off or reopens a private chore and adds or removes its next round with it.
   * `nextDue`: when that round is due; none for a one-off. `completedAt`: the completion being taken back. */
  | { kind: "set_chore_done"; taskId: string; done: boolean; nextDue?: string; completedAt?: string }
  | { kind: "start_work_session"; workSessionId: string; startedAt?: string }
  | {
      kind: "complete_work_session";
      workSessionId: string;
      completedAt?: string;
      actualMinutes?: number;
    }
  | { kind: "skip_work_session"; workSessionId: string; reason?: string }
  | ({ kind: "defer_work_session"; workSessionId: string; notBefore?: string } & ScheduleRequest)
  | { kind: "set_routine_active"; routineId: string; active: boolean }
  | ({ kind: "replan_schedule" } & ScheduleRequest)
  | ({ kind: "clear_schedule_window"; protectedWindow: SchedulerWindow } & ScheduleRequest)
  | ({ kind: "make_room"; task: TaskDraft } & ScheduleRequest);

export interface LifeOSCommand {
  schemaVersion: 1;
  id: string;
  conversationId?: string;
  receivedAt: string;
  input: {
    modality: InputModality;
    text?: string;
    attachments?: AttachmentRef[];
  };
  source: CommandSource;
  intent: AtomicLifeOSIntent;
  interpretation: {
    summary: string;
    extracted: ExtractedValue[];
    missing: MissingInformation[];
    clarifications: ClarificationQuestion[];
  };
}

export interface CreateLifeChangeProposalRequest {
  command: LifeOSCommand;
}

export type LifeChangeProposalStatus =
  | "needs_clarification"
  | "ready_for_review"
  | "applied"
  | "rejected"
  | "stale"
  | "undone";

export interface ProposedEntityChange {
  kind: "entity_change";
  entityType: EntityType;
  entityId: string;
  before: Event | Task | Routine | WorkSession | null;
  after: Event | Task | Routine | WorkSession | null;
  reason: string;
}

export interface ProposedSchedulerAction {
  kind: "evaluate" | "replan" | "defer";
  window: SchedulerWindow;
  bounded: true;
  inputFingerprint: string;
  proposedBlockIds: string[];
}

export interface ScheduleProposalPreview {
  inputFingerprint: string;
  blocks: ProposedTimeBlock[];
  unscheduled: UnscheduledEntity[];
}

export type ProposalRiskLevel =
  | "routine_reversible"
  | "schedule_impacting"
  | "destructive";

export interface LifeChangeProposal {
  schemaVersion: 1;
  id: string;
  commandId: string;
  createdAt: string;
  status: LifeChangeProposalStatus;
  understoodIntent: {
    kind: AtomicLifeOSIntent["kind"];
    summary: string;
  };
  baseline: {
    workspaceRevision: number;
    stateFingerprint: string;
  };
  missing: MissingInformation[];
  clarifications: ClarificationQuestion[];
  mutations: ProposedEntityChange[];
  schedulerActions: ProposedSchedulerAction[];
  preview?: { schedule: ScheduleProposalPreview };
  risk: {
    level: ProposalRiskLevel;
    confirmation: "required" | "not_required";
    reasons: string[];
    reversible: true;
  };
  provenance: {
    commandSource: CommandSource;
    defaultedFields: string[];
  };
  audit: { correlationId: string };
  undo: {
    strategy: "exact_inverse_change_set";
    supported: true;
  };
  appliedChangeSetId?: string;
}

export interface AppliedEntityChange {
  entityType: EntityType;
  entityId: string;
  before: Event | Task | Routine | WorkSession | null;
  after: Event | Task | Routine | WorkSession | null;
}

export interface AppliedChangeSet {
  id: string;
  proposalId: string;
  appliedAt: string;
  revisionBefore: number;
  revisionAfter: number;
  changes: AppliedEntityChange[];
  undoneAt?: string;
}

export interface ApplyLifeChangeProposalResponse {
  status: "applied" | "already_applied";
  proposalId: string;
  changeSetId: string;
  appliedAt: string;
  revision: number;
  entityIds: string[];
  summary: string;
}

export interface UndoChangeSetResponse {
  status: "undone" | "already_undone";
  changeSetId: string;
  proposalId: string;
  undoneAt: string;
  revision: number;
  summary: string;
}
