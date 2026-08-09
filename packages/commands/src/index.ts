import type { Event, Routine, SchedulingType, Task, TaskPriority } from "@lifeos/core";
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

export interface CommandEnvelope {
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
}

export interface TaskDraft {
  title: string;
  due?: string;
  estimatedMinutes?: number;
  priority?: TaskPriority;
  schedulingType?: SchedulingType;
  notes?: string;
}

export interface CanonicalTaskDraft extends TaskDraft {
  priority: TaskPriority;
  schedulingType: SchedulingType;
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

export interface CreateTaskInterpretation {
  schemaVersion: 1;
  commandId: string;
  summary: string;
  intent: {
    kind: "create_task";
    values: Partial<TaskDraft>;
    requestedOutcome: "capture" | "capture_and_schedule";
  };
  extracted: ExtractedValue[];
  missing: MissingInformation[];
  clarifications: ClarificationQuestion[];
}

export interface TaskPlanningRequest {
  window: SchedulerWindow;
  rules?: Partial<SchedulerRules>;
}

export interface CreateTaskProposalRequest {
  command: CommandEnvelope;
  interpretation: CreateTaskInterpretation;
  planning?: TaskPlanningRequest;
}

export interface CreateTaskMutation {
  kind: "create_task";
  taskId: string;
  ref: string;
  value: CanonicalTaskDraft;
}

export interface EvaluateSchedulerAction {
  kind: "evaluate";
  window: SchedulerWindow;
  includeProposedEntities: string[];
}

export interface TaskSchedulePreview {
  inputFingerprint: string;
  blocks: ProposedTimeBlock[];
  unscheduled: UnscheduledEntity[];
}

export type LifeChangeProposalStatus =
  | "needs_clarification"
  | "ready_for_review"
  | "applied"
  | "rejected"
  | "stale"
  | "undone";

export interface TaskLifeChangeProposal {
  schemaVersion: 1;
  id: string;
  commandId: string;
  createdAt: string;
  status: LifeChangeProposalStatus;
  understoodIntent: {
    kind: "create_task";
    summary: string;
  };
  baseRevision: number;
  stateFingerprint: string;
  missing: MissingInformation[];
  clarifications: ClarificationQuestion[];
  mutations: [CreateTaskMutation];
  schedulerActions: EvaluateSchedulerAction[];
  preview?: { schedule: TaskSchedulePreview };
  risk: {
    level: "low" | "moderate";
    confirmation: "required";
    reasons: string[];
    reversible: true;
  };
  provenance: {
    commandSource: CommandSource;
    interpretationId: string;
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
  entityType: "event" | "task" | "routine";
  entityId: string;
  before: Event | Task | Routine | null;
  after: Event | Task | Routine | null;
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

export interface ApplyTaskProposalResponse {
  status: "applied" | "already_applied";
  proposalId: string;
  changeSetId: string;
  taskId: string;
  appliedAt: string;
  revision: number;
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
