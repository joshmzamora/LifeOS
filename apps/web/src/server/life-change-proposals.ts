/**
 * Validated server commands and life-change proposals; deterministic and revision safe.
 * Read root AGENTS.md and the nearest scoped AGENTS.md before changing this module.
 */
import type {
  AppliedChangeSet,
  ApplyLifeChangeProposalResponse,
  AtomicLifeOSIntent,
  ClarificationQuestion,
  CommandSource,
  CreateLifeChangeProposalRequest,
  EventDraft,
  LifeChangeProposal,
  LifeOSCommand,
  MissingInformation,
  ProposedEntityChange,
  ProposedSchedulerAction,
  ProposalRiskLevel,
  RoutineDraft,
  ScheduleProposalPreview,
  ScheduleRequest,
  TaskDraft,
  UndoChangeSetResponse,
} from "@lifeos/commands";
import type {
  AuditEntry,
  EntityType,
  Event,
  LifeOSSnapshot,
  Routine,
  SourceMetadata,
  Task,
  WorkSession,
} from "@lifeos/core";
import { taskEffortSummary } from "@lifeos/core";
import type { ProposedTimeBlock, SchedulerWindow } from "@lifeos/scheduler";
import {
  editEventEntity,
  editTaskEntity,
  setTaskCompletedEntity,
} from "../lib/items/item-operations";
import {
  createRoutineEntity,
  editRoutineEntity,
  setRoutineActiveEntity,
} from "../lib/routines/routine-operations";
import { applyChoreDone } from "../lib/todos/finish-chore";
import { prepareEntitySave } from "./entity-mutation-invalidation";
import {
  cancelWorkSessionEntity,
  completeWorkSessionEntity,
  moveWorkSessionEntity,
  skipWorkSessionEntity,
  startWorkSessionEntity,
} from "../lib/work-sessions/work-session-operations";
import {
  createWorkspaceSchedulePlan,
  parsePlanningRequestBody,
  PlanningInputError,
  type PlanningRequestBody,
} from "./planning";

export interface StoredLifeChangeProposal {
  command: LifeOSCommand;
  proposal: LifeChangeProposal;
}

export interface LifeChangeProposalStore {
  getSnapshot(): LifeOSSnapshot | Promise<LifeOSSnapshot>;
  getWorkspaceRevision(): number | Promise<number>;
  getLifeChangeProposal(
    id: string,
  ): StoredLifeChangeProposal | undefined | Promise<StoredLifeChangeProposal | undefined>;
  saveLifeChangeProposal(record: StoredLifeChangeProposal): void | Promise<void>;
  commitLifeChangeProposal(
    record: StoredLifeChangeProposal,
    changeSet: AppliedChangeSet,
  ): boolean | Promise<boolean>;
  getChangeSet(id: string): AppliedChangeSet | undefined | Promise<AppliedChangeSet | undefined>;
  commitUndo(
    changeSet: AppliedChangeSet,
    undoneAt: string,
  ): number | undefined | Promise<number | undefined>;
}

export type ProposalErrorCode =
  | "invalid_command"
  | "invalid_entity"
  | "invalid_planning_request"
  | "entity_not_found"
  | "proposal_not_found"
  | "proposal_needs_clarification"
  | "stale_proposal"
  | "change_set_not_found"
  | "undo_conflict";

export class ProposalRequestError extends Error {
  constructor(
    readonly code: ProposalErrorCode,
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ProposalRequestError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function requiredString(value: unknown, field: string, maxLength = 256): string {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) {
    throw new ProposalRequestError("invalid_command", `${field} must be a non-empty string.`, 400);
  }
  return value.trim();
}

function optionalString(value: unknown, field: string, maxLength = 4_000): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || value.length > maxLength) {
    throw new ProposalRequestError("invalid_entity", `${field} must be a string.`, 400);
  }
  return value.trim() || undefined;
}

/** Omits undefined fields, as JSON does, so a stored value still equals the one that was saved. */
export function stableStringify(value: unknown): string {
  if (value === undefined) return "undefined";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(",")}}`;
}

export function fingerprint(value: unknown): string {
  const source = stableStringify(value);
  let hash = 0xcbf29ce484222325n;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= BigInt(source.charCodeAt(index));
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  return hash.toString(16).padStart(16, "0");
}

function parsePlanning(value: ScheduleRequest): PlanningRequestBody {
  try {
    return parsePlanningRequestBody(value);
  } catch (error) {
    if (error instanceof PlanningInputError) {
      throw new ProposalRequestError("invalid_planning_request", error.message, 400);
    }
    throw error;
  }
}

const START_STEP_MS = 5 * 60_000;

/** The app requests whole local days; time already gone when the command was made is not available. */
function planningFromNow(planning: PlanningRequestBody, command: LifeOSCommand): PlanningRequestBody {
  const earliest = Math.ceil(Date.parse(command.receivedAt) / START_STEP_MS) * START_STEP_MS;
  if (earliest <= Date.parse(planning.window.start)) return planning;
  if (earliest < Date.parse(planning.window.end)) {
    return { ...planning, window: { ...planning.window, start: new Date(earliest).toISOString() } };
  }
  // The whole window is over: offer no planning hours, so the task is still saved without a time.
  const workingWindows = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((weekday) => [weekday, []]));
  return { ...planning, rules: { ...planning.rules, workingWindows } };
}

function parseIntent(value: unknown): AtomicLifeOSIntent {
  if (!isRecord(value) || typeof value.kind !== "string") {
    throw new ProposalRequestError("invalid_command", "command.intent is required.", 400);
  }
  const kind = value.kind as AtomicLifeOSIntent["kind"];
  const supported: AtomicLifeOSIntent["kind"][] = [
    "create_task",
    "update_task",
    "schedule_task",
    "create_event",
    "update_event",
    "create_routine",
    "update_routine",
    "delete_entity",
    "set_task_status",
    "set_chore_done",
    "start_work_session",
    "complete_work_session",
    "skip_work_session",
    "defer_work_session",
    "set_routine_active",
    "replan_schedule",
    "clear_schedule_window",
    "make_room",
  ];
  if (!supported.includes(kind)) {
    throw new ProposalRequestError("invalid_command", `Unsupported command intent: ${value.kind}.`, 400);
  }
  if ((kind === "create_task" || kind === "make_room") && !isRecord(value.task)) {
    throw new ProposalRequestError("invalid_command", `${kind} requires a task draft.`, 400);
  }
  if (kind === "update_task" && !isRecord(value.patch)) {
    throw new ProposalRequestError("invalid_command", "update_task requires a patch.", 400);
  }
  if (kind === "create_event" && !isRecord(value.event)) {
    throw new ProposalRequestError("invalid_command", "create_event requires an event draft.", 400);
  }
  if (kind === "update_event" && !isRecord(value.patch)) {
    throw new ProposalRequestError("invalid_command", "update_event requires a patch.", 400);
  }
  if (kind === "create_routine" && !isRecord(value.routine)) {
    throw new ProposalRequestError("invalid_command", "create_routine requires a routine draft.", 400);
  }
  if (kind === "update_routine" && !isRecord(value.patch)) {
    throw new ProposalRequestError("invalid_command", "update_routine requires a patch.", 400);
  }
  if (kind === "delete_entity" && !["event", "task", "routine", "workSession"].includes(String(value.entityType))) {
    throw new ProposalRequestError("invalid_command", "delete_entity requires a supported entity type.", 400);
  }
  if (kind === "set_chore_done" && typeof value.done !== "boolean") {
    throw new ProposalRequestError("invalid_command", "set_chore_done requires done to be a boolean.", 400);
  }
  if (kind === "clear_schedule_window" && !isRecord(value.protectedWindow)) {
    throw new ProposalRequestError("invalid_command", "clear_schedule_window requires a protected window.", 400);
  }
  return value as unknown as AtomicLifeOSIntent;
}

export function parseLifeOSCommand(value: unknown): LifeOSCommand {
  if (!isRecord(value) || value.schemaVersion !== 1 || !isRecord(value.input) || !isRecord(value.source)) {
    throw new ProposalRequestError("invalid_command", "Command must use schema version 1.", 400);
  }
  const modality = String(value.input.modality);
  if (!["text", "voice", "file", "form", "external"].includes(modality)) {
    throw new ProposalRequestError("invalid_command", "Command modality is not supported.", 400);
  }
  const clientKind = String(value.source.clientKind);
  if (!["lifeos_ui", "local_interpreter", "remote_interpreter", "integration"].includes(clientKind)) {
    throw new ProposalRequestError("invalid_command", "Command client kind is not supported.", 400);
  }
  const receivedAt = requiredString(value.receivedAt, "command.receivedAt");
  if (!Number.isFinite(Date.parse(receivedAt))) {
    throw new ProposalRequestError("invalid_command", "command.receivedAt must be an ISO date-time.", 400);
  }
  const interpretation = isRecord(value.interpretation) ? value.interpretation : {};
  return {
    schemaVersion: 1,
    id: requiredString(value.id, "command.id"),
    conversationId: optionalString(value.conversationId, "command.conversationId", 256),
    receivedAt: new Date(receivedAt).toISOString(),
    input: {
      modality: modality as LifeOSCommand["input"]["modality"],
      text: optionalString(value.input.text, "command.input.text", 20_000),
      attachments: Array.isArray(value.input.attachments)
        ? value.input.attachments as LifeOSCommand["input"]["attachments"]
        : undefined,
    },
    source: {
      clientId: requiredString(value.source.clientId, "command.source.clientId"),
      clientKind: clientKind as CommandSource["clientKind"],
      implementation: optionalString(value.source.implementation, "command.source.implementation", 256),
    },
    intent: parseIntent(value.intent),
    interpretation: {
      summary: requiredString(interpretation.summary, "command.interpretation.summary", 1_000),
      extracted: Array.isArray(interpretation.extracted)
        ? interpretation.extracted as LifeOSCommand["interpretation"]["extracted"]
        : [],
      missing: Array.isArray(interpretation.missing)
        ? interpretation.missing as MissingInformation[]
        : [],
      clarifications: Array.isArray(interpretation.clarifications)
        ? interpretation.clarifications as ClarificationQuestion[]
        : [],
    },
  };
}

function parseRequest(value: unknown): CreateLifeChangeProposalRequest {
  if (!isRecord(value)) {
    throw new ProposalRequestError("invalid_command", "Proposal request must be an object.", 400);
  }
  return { command: parseLifeOSCommand(value.command) };
}

function sourceFor(command: LifeOSCommand): SourceMetadata {
  if (command.source.clientKind === "lifeos_ui") return { kind: "manual" };
  if (command.source.clientKind === "local_interpreter" || command.source.clientKind === "remote_interpreter") {
    return { kind: "ai", provider: command.source.implementation };
  }
  return { kind: "integration", provider: command.source.implementation };
}

function actorFor(command: LifeOSCommand): AuditEntry["actor"] {
  if (command.source.clientKind === "local_interpreter" || command.source.clientKind === "remote_interpreter") {
    return "ai";
  }
  if (command.source.clientKind === "integration") return "import";
  return "user";
}

function auditFor(command: LifeOSCommand, action: string, summary: string): AuditEntry {
  return {
    id: `command-${fingerprint(`${command.id}:${action}:${summary}`)}`,
    at: command.receivedAt,
    actor: actorFor(command),
    action,
    summary,
  };
}

function withAudit<T extends Event | Task | Routine | WorkSession>(
  entity: T,
  command: LifeOSCommand,
  action: string,
  summary: string,
): T {
  const audit = auditFor(command, action, summary);
  return {
    ...entity,
    auditTrail: [...(entity.auditTrail ?? []).filter((entry) => entry.id !== audit.id), audit],
  };
}

function addMissing(
  missing: MissingInformation[],
  clarifications: ClarificationQuestion[],
  proposalId: string,
  path: string,
  reason: string,
  question: string,
  answerKind: ClarificationQuestion["answerKind"],
  requiredFor: MissingInformation["requiredFor"] = "valid_entity",
): void {
  missing.push({ path, reason, requiredFor });
  clarifications.push({
    id: `${proposalId}:${path}`,
    question,
    answersPath: path,
    answerKind,
  });
}

function canonicalTaskDraft(
  values: TaskDraft,
  proposalId: string,
  missing: MissingInformation[],
  clarifications: ClarificationQuestion[],
  defaultedFields: string[],
): Required<Pick<Task, "title" | "priority" | "schedulingType">> & TaskDraft {
  const title = typeof values.title === "string" ? values.title.trim() : "";
  if (!title) {
    addMissing(missing, clarifications, proposalId, "task.title", "A task needs a title.", "What should this task be called?", "text");
  }
  const due = optionalString(values.due, "task.due", 128);
  if (due && !Number.isFinite(Date.parse(due))) {
    throw new ProposalRequestError("invalid_entity", "Task due date must be a valid ISO date-time.", 400);
  }
  if (values.estimatedMinutes !== undefined &&
      (!Number.isInteger(values.estimatedMinutes) || values.estimatedMinutes < 1 || values.estimatedMinutes > 1_440)) {
    throw new ProposalRequestError("invalid_entity", "Task estimate must be between 1 and 1440 minutes.", 400);
  }
  if (values.priority !== undefined && !["low", "normal", "high"].includes(values.priority)) {
    throw new ProposalRequestError("invalid_entity", "Task priority is not supported.", 400);
  }
  if (values.schedulingType !== undefined && !["fixed", "flexible", "optional"].includes(values.schedulingType)) {
    throw new ProposalRequestError("invalid_entity", "Task scheduling type is not supported.", 400);
  }
  if (!values.priority) defaultedFields.push("task.priority");
  if (!values.schedulingType) defaultedFields.push("task.schedulingType");
  return {
    title,
    priority: values.priority ?? "normal",
    schedulingType: values.schedulingType ?? "flexible",
    ...(due ? { due: new Date(due).toISOString() } : {}),
    ...(values.estimatedMinutes !== undefined ? { estimatedMinutes: values.estimatedMinutes } : {}),
    ...(optionalString(values.notes, "task.notes") ? { notes: optionalString(values.notes, "task.notes") } : {}),
  };
}

function canonicalEventDraft(
  values: EventDraft,
  proposalId: string,
  missing: MissingInformation[],
  clarifications: ClarificationQuestion[],
  defaultedFields: string[],
): EventDraft & Required<Pick<Event, "title" | "category" | "schedulingType">> {
  const title = typeof values.title === "string" ? values.title.trim() : "";
  if (!title) addMissing(missing, clarifications, proposalId, "event.title", "An event needs a title.", "What is the event called?", "text");
  if (!values.start) addMissing(missing, clarifications, proposalId, "event.start", "An event needs a start time.", "When does it start?", "time");
  if (!values.end) addMissing(missing, clarifications, proposalId, "event.end", "An event needs an end time.", "When does it end?", "time");
  if (values.start && !Number.isFinite(Date.parse(values.start))) {
    throw new ProposalRequestError("invalid_entity", "Event start must be an ISO date-time.", 400);
  }
  if (values.end && !Number.isFinite(Date.parse(values.end))) {
    throw new ProposalRequestError("invalid_entity", "Event end must be an ISO date-time.", 400);
  }
  if (values.start && values.end && Date.parse(values.end) <= Date.parse(values.start)) {
    throw new ProposalRequestError("invalid_entity", "Event must end after it starts.", 400);
  }
  if (!values.category) defaultedFields.push("event.category");
  if (!values.schedulingType) defaultedFields.push("event.schedulingType");
  return {
    title,
    category: values.category?.trim() || "Other",
    schedulingType: values.schedulingType ?? "fixed",
    ...(values.start ? { start: new Date(values.start).toISOString() } : {}),
    ...(values.end ? { end: new Date(values.end).toISOString() } : {}),
    ...(values.recurrence ? { recurrence: values.recurrence } : {}),
    ...(optionalString(values.notes, "event.notes") ? { notes: optionalString(values.notes, "event.notes") } : {}),
  };
}

function canonicalRoutineDraft(
  values: RoutineDraft,
  proposalId: string,
  missing: MissingInformation[],
  clarifications: ClarificationQuestion[],
  defaultedFields: string[],
): RoutineDraft & Required<Pick<Routine, "title" | "preferredWindow" | "daysOfWeek" | "estimatedMinutes" | "schedulingType" | "active">> {
  const title = typeof values.title === "string" ? values.title.trim() : "";
  if (!title) addMissing(missing, clarifications, proposalId, "routine.title", "A routine needs a title.", "What is the routine called?", "text");
  if (!values.preferredWindow) addMissing(missing, clarifications, proposalId, "routine.preferredWindow", "A routine needs a preferred window.", "When should it usually happen?", "time");
  if (!values.daysOfWeek?.length) addMissing(missing, clarifications, proposalId, "routine.daysOfWeek", "A routine needs at least one weekday.", "Which days should it happen?", "choice");
  if (values.estimatedMinutes === undefined) addMissing(missing, clarifications, proposalId, "routine.estimatedMinutes", "A routine needs a duration.", "How long does it take?", "duration");
  if (values.estimatedMinutes !== undefined && (!Number.isInteger(values.estimatedMinutes) || values.estimatedMinutes < 1 || values.estimatedMinutes > 1_440)) {
    throw new ProposalRequestError("invalid_entity", "Routine estimate must be between 1 and 1440 minutes.", 400);
  }
  if (!values.schedulingType) defaultedFields.push("routine.schedulingType");
  if (values.active === undefined) defaultedFields.push("routine.active");
  return {
    title,
    preferredWindow: values.preferredWindow ?? { start: "07:00", end: "08:00" },
    daysOfWeek: [...new Set(values.daysOfWeek ?? [])].filter((day) => Number.isInteger(day) && day >= 0 && day <= 6).sort((a, b) => a - b),
    estimatedMinutes: values.estimatedMinutes ?? 30,
    schedulingType: values.schedulingType ?? "flexible",
    active: values.active ?? true,
    ...(values.adaptive ? { adaptive: values.adaptive } : {}),
    ...(optionalString(values.notes, "routine.notes") ? { notes: optionalString(values.notes, "routine.notes") } : {}),
  };
}

/** Null clears a field; an omitted field keeps its saved value. */
function withPatch<T extends Event | Task | Routine>(entity: T, patch: { [field: string]: unknown }): T {
  const changes = Object.entries(patch)
    .filter(([, value]) => value !== undefined)
    .map(([field, value]) => [field, value ?? undefined]);
  return { ...entity, ...Object.fromEntries(changes) };
}

/** The task to find time for. Details sent with the request win over a copy saved here, which may be old. */
function taskToSchedule(
  snapshot: LifeOSSnapshot,
  intent: Extract<AtomicLifeOSIntent, { kind: "schedule_task" }>,
  command: LifeOSCommand,
): Task {
  const id = requiredString(intent.taskId, "intent.taskId");
  if (intent.task === undefined) return requireEntity<Task>(snapshot, "task", id);
  if (!isRecord(intent.task)) throw new ProposalRequestError("invalid_command", "intent.task must be an object.", 400);
  const { estimatedMinutes, priority } = intent.task;
  const due = optionalString(intent.task.due, "task.due", 128);
  if (due && !Number.isFinite(Date.parse(due))) {
    throw new ProposalRequestError("invalid_entity", "Task due date must be a valid ISO date-time.", 400);
  }
  if (estimatedMinutes !== undefined && (!Number.isInteger(estimatedMinutes) || estimatedMinutes < 1)) {
    throw new ProposalRequestError("invalid_entity", "Task estimate must be a whole number of minutes.", 400);
  }
  return {
    id,
    title: requiredString(intent.task.title, "task.title", 500),
    completed: false,
    priority: priority === "low" || priority === "high" ? priority : "normal",
    schedulingType: "flexible",
    ...(due ? { due } : {}),
    ...(estimatedMinutes !== undefined ? { estimatedMinutes } : {}),
    createdAt: command.receivedAt,
    updatedAt: command.receivedAt,
  };
}

function entityFromSnapshot(
  snapshot: LifeOSSnapshot,
  entityType: EntityType,
  entityId: string,
): Event | Task | Routine | WorkSession | undefined {
  if (entityType === "event") return snapshot.events.find((item) => item.id === entityId);
  if (entityType === "task") return snapshot.tasks.find((item) => item.id === entityId);
  if (entityType === "routine") return snapshot.routines.find((item) => item.id === entityId);
  return snapshot.workSessions.find((item) => item.id === entityId);
}

function requireEntity<T extends Event | Task | Routine | WorkSession>(
  snapshot: LifeOSSnapshot,
  entityType: EntityType,
  entityId: string,
): T {
  const entity = entityFromSnapshot(snapshot, entityType, entityId);
  if (!entity) {
    throw new ProposalRequestError("entity_not_found", `${entityType} ${entityId} was not found.`, 404);
  }
  return entity as T;
}

function mergeChanges(changes: ProposedEntityChange[]): ProposedEntityChange[] {
  const merged = new Map<string, ProposedEntityChange>();
  for (const change of changes) {
    const key = `${change.entityType}:${change.entityId}`;
    const previous = merged.get(key);
    merged.set(key, previous
      ? { ...change, before: previous.before, reason: `${previous.reason} ${change.reason}` }
      : change);
  }
  return [...merged.values()].filter((change) => stableStringify(change.before) !== stableStringify(change.after));
}

function preparedSaveChanges(
  snapshot: LifeOSSnapshot,
  entityType: EntityType,
  entity: Event | Task | Routine | WorkSession,
  command: LifeOSCommand,
  reason: string,
): ProposedEntityChange[] {
  const prepared = prepareEntitySave(snapshot, entityType, entity, command.receivedAt);
  return mergeChanges([
    ...prepared.invalidated.map((update) => ({
      kind: "entity_change" as const,
      entityType: update.entityType,
      entityId: update.entity.id,
      before: requireEntity(snapshot, update.entityType, update.entity.id),
      after: withAudit(update.entity, command, "invalidate_plan", "Committed timing cleared because scheduling inputs changed."),
      reason: "Invalidates a committed timing affected by this scheduling change.",
    })),
    {
      kind: "entity_change",
      entityType,
      entityId: prepared.entity.id,
      before: entityFromSnapshot(snapshot, entityType, prepared.entity.id) ?? null,
      after: prepared.entity,
      reason,
    },
  ]);
}

function preparedDeleteChanges(
  snapshot: LifeOSSnapshot,
  entityType: EntityType,
  entityId: string,
): ProposedEntityChange[] {
  const entity = requireEntity(snapshot, entityType, entityId);
  const dependentSessions = entityType === "task"
    ? snapshot.workSessions.filter((session) => session.taskId === entityId)
    : [];
  return mergeChanges([
    ...dependentSessions.map((session) => ({
      kind: "entity_change" as const,
      entityType: "workSession" as const,
      entityId: session.id,
      before: session,
      after: null,
      reason: "Deletes a WorkSession whose Task is being deleted.",
    })),
    {
      kind: "entity_change",
      entityType,
      entityId,
      before: entity,
      after: null,
      reason: `Deletes ${entityType}${"title" in entity ? ` named ${entity.title}` : ""}.`,
    },
  ]);
}

function timingOverlaps(timing: { start: string; end: string }, window: SchedulerWindow): boolean {
  return Date.parse(timing.start) < Date.parse(window.end) && Date.parse(timing.end) > Date.parse(window.start);
}

function plannedTiming(
  block: ProposedTimeBlock,
  planFingerprint: string,
  appliedAt: string,
  timeZone: string,
) {
  return {
    blockId: block.id,
    start: block.start,
    end: block.end,
    planFingerprint,
    appliedAt,
    timeZone,
    ...(block.entityType === "routine" ? { occurrenceDate: block.start.slice(0, 10) } : {}),
  };
}

function blockMinutes(block: ProposedTimeBlock): number {
  return Math.max(0, Math.round((Date.parse(block.end) - Date.parse(block.start)) / 60_000));
}

function sessionFromBlock(
  block: ProposedTimeBlock,
  planFingerprint: string,
  planningWindow: SchedulerWindow,
  timeZone: string,
  command: LifeOSCommand,
  provenanceKind: WorkSession["provenance"]["kind"],
): WorkSession {
  if (block.entityType !== "workSession" || !block.taskId) {
    throw new ProposalRequestError("invalid_planning_request", "The scheduler returned an invalid work session.", 500);
  }
  const session: WorkSession = {
    id: block.entityId,
    taskId: block.taskId,
    plannedStart: block.start,
    plannedEnd: block.end,
    status: "planned",
    createdAt: command.receivedAt,
    updatedAt: command.receivedAt,
    source: sourceFor(command),
    planFingerprint,
    planningWindow,
    timeZone,
    chunk: {
      index: block.chunkIndex ?? 0,
      count: block.chunkCount ?? 1,
      plannedMinutes: blockMinutes(block),
    },
    schedulerReason: block.reason,
    provenance: {
      kind: provenanceKind,
      commandId: command.id,
      proposalId: generatedId(command.id, "proposal"),
    },
  };
  return withAudit(session, command, "schedule_work_session", "Scheduled task effort as a WorkSession.");
}

interface BoundedReplanOptions {
  paceTasks?: boolean;
  taskIds?: Set<string>;
  movableSessionIds?: Set<string>;
  notBefore?: string;
  provenanceKind?: WorkSession["provenance"]["kind"];
}

function boundedReplan(
  baseline: LifeOSSnapshot,
  candidate: LifeOSSnapshot,
  planning: PlanningRequestBody,
  command: LifeOSCommand,
  options: BoundedReplanOptions = {},
): { changes: ProposedEntityChange[]; schedule: ScheduleProposalPreview; action: ProposedSchedulerAction } {
  const requestedStart = options.notBefore ? Date.parse(options.notBefore) : Date.parse(planning.window.start);
  if (!Number.isFinite(requestedStart)) {
    throw new ProposalRequestError("invalid_planning_request", "notBefore must be a valid ISO date-time.", 400);
  }
  const effectivePlanning: PlanningRequestBody = {
    ...planning,
    window: {
      ...planning.window,
      start: new Date(Math.max(Date.parse(planning.window.start), requestedStart)).toISOString(),
    },
  };
  if (Date.parse(effectivePlanning.window.end) <= Date.parse(effectivePlanning.window.start)) {
    throw new ProposalRequestError("invalid_planning_request", "No scheduling window remains after the requested not-before time.", 400);
  }

  const movableSessions = candidate.workSessions.filter((session) => {
    if (session.status !== "planned") return false;
    if (options.taskIds && !options.taskIds.has(session.taskId)) return false;
    if (options.movableSessionIds) return options.movableSessionIds.has(session.id);
    return timingOverlaps({ start: session.plannedStart, end: session.plannedEnd }, planning.window);
  });
  const movableIds = new Set(movableSessions.map((session) => session.id));
  const removedRoutineTimings = new Map<string, NonNullable<Routine["planned"]>>();
  const working: LifeOSSnapshot = {
    ...candidate,
    events: [...candidate.events],
    tasks: [...candidate.tasks],
    workSessions: candidate.workSessions.filter((session) => !movableIds.has(session.id)),
    routines: candidate.routines.map((routine) => {
      if (options.taskIds) return routine;
      if (routine.schedulingType === "fixed") return routine;
      const inside = (routine.planned ?? []).filter((timing) => timingOverlaps(timing, effectivePlanning.window));
      if (!inside.length) return routine;
      removedRoutineTimings.set(routine.id, inside);
      const retained = (routine.planned ?? []).filter((timing) => !timingOverlaps(timing, effectivePlanning.window));
      return { ...routine, planned: retained.length ? retained : undefined };
    }),
  };

  const schedulerSnapshot: LifeOSSnapshot = options.taskIds
    ? { ...working, tasks: working.tasks.filter((task) => options.taskIds?.has(task.id)) }
    : working;
  const plan = createWorkspaceSchedulePlan(schedulerSnapshot, effectivePlanning, options.taskIds
    ? { scheduleRoutines: false, paceTasks: options.paceTasks }
    : {});

  const removedByTask = new Map<string, WorkSession[]>();
  for (const session of movableSessions) {
    removedByTask.set(session.taskId, [...(removedByTask.get(session.taskId) ?? []), session]);
  }
  for (const sessions of removedByTask.values()) {
    sessions.sort((left, right) => left.plannedStart.localeCompare(right.plannedStart) || left.id.localeCompare(right.id));
  }

  const usedMovable = new Set<string>();
  const proposedSessions: WorkSession[] = [];
  const workSessionBlocks = plan.blocks.filter((block) => block.entityType === "workSession");
  for (const block of workSessionBlocks) {
    const candidates = removedByTask.get(block.taskId ?? "") ?? [];
    const existing = candidates.find((session) =>
      !usedMovable.has(session.id) && session.chunk.plannedMinutes === blockMinutes(block))
      ?? candidates.find((session) => !usedMovable.has(session.id));
    if (!existing) {
      proposedSessions.push(sessionFromBlock(
        block,
        plan.inputFingerprint,
        effectivePlanning.window,
        effectivePlanning.rules?.timeZone ?? "UTC",
        command,
        options.provenanceKind ?? "scheduler",
      ));
      continue;
    }
    usedMovable.add(existing.id);
    if (existing.plannedStart === block.start && existing.plannedEnd === block.end) {
      proposedSessions.push(existing);
      continue;
    }
    const moved = moveWorkSessionEntity(existing, {
      start: block.start,
      end: block.end,
      planFingerprint: plan.inputFingerprint,
      planningWindow: effectivePlanning.window,
      timeZone: effectivePlanning.rules?.timeZone ?? "UTC",
      schedulerReason: block.reason,
      provenance: {
        kind: options.provenanceKind ?? "replan",
        commandId: command.id,
        proposalId: generatedId(command.id, "proposal"),
        derivedFromSessionId: existing.id,
      },
    }, command.receivedAt);
    proposedSessions.push(withAudit(moved, command, "move_work_session", "Moved planned task effort deterministically."));
  }

  const restoredSessions = movableSessions.filter((session) => !usedMovable.has(session.id));
  const finalWorkSessions = [
    ...working.workSessions,
    ...proposedSessions,
    ...restoredSessions,
  ].sort((left, right) => left.plannedStart.localeCompare(right.plannedStart) || left.id.localeCompare(right.id));

  const finalSnapshot: LifeOSSnapshot = {
    ...working,
    tasks: [...working.tasks],
    workSessions: finalWorkSessions,
    routines: working.routines.map((routine) => {
      const blocks = plan.blocks.filter((block) => block.entityType === "routine" && block.entityId === routine.id);
      const removedTimings = removedRoutineTimings.get(routine.id) ?? [];
      const samePlacement = blocks.length === removedTimings.length && blocks.every((block, index) => {
        const previous = [...removedTimings].sort((left, right) => left.start.localeCompare(right.start))[index];
        return previous?.start === block.start && previous.end === block.end;
      });
      const newOccurrences = new Set(blocks.map((block) => block.start.slice(0, 10)));
      const restored = removedTimings.filter((timing) => {
        const occurrence = timing.occurrenceDate ?? timing.start.slice(0, 10);
        return samePlacement || !newOccurrences.has(occurrence);
      });
      if (!blocks.length && !removedRoutineTimings.has(routine.id)) return routine;
      const proposed = samePlacement ? [] : blocks.map((block) => plannedTiming(
        block,
        plan.inputFingerprint,
        command.receivedAt,
        effectivePlanning.rules?.timeZone ?? "UTC",
      ));
      const planned = [...(routine.planned ?? []), ...restored, ...proposed]
        .sort((left, right) => left.start.localeCompare(right.start) || left.blockId.localeCompare(right.blockId));
      const candidateRoutine = candidate.routines.find((item) => item.id === routine.id);
      if (candidateRoutine && stableStringify(candidateRoutine.planned) === stableStringify(planned.length ? planned : undefined)) {
        return candidateRoutine;
      }
      return withAudit({ ...routine, planned: planned.length ? planned : undefined, updatedAt: command.receivedAt }, command, "replan", "Bounded routine schedule replanned by Pod.");
    }),
  };

  const changes: ProposedEntityChange[] = [];
  for (const entityType of ["task", "routine", "workSession"] as const) {
    const entities = entityType === "task"
      ? finalSnapshot.tasks
      : entityType === "routine"
        ? finalSnapshot.routines
        : finalSnapshot.workSessions;
    for (const after of entities) {
      const before = entityFromSnapshot(baseline, entityType, after.id) ?? null;
      if (stableStringify(before) === stableStringify(after)) continue;
      changes.push({
        kind: "entity_change",
        entityType,
        entityId: after.id,
        before,
        after,
        reason: before
          ? `Updates bounded ${entityType} state with the deterministic result.`
          : entityType === "workSession"
            ? "Creates a deterministic WorkSession for task effort."
            : "Creates and schedules a new task.",
      });
    }
  }
  const mergedChanges = mergeChanges(changes);
  const changedTaskIds = new Set(mergedChanges
    .filter((change) => change.entityType === "workSession")
    .map((change) => (change.after ?? change.before) as WorkSession)
    .map((session) => session.taskId));
  const changedRoutineIds = new Set(mergedChanges
    .filter((change) => change.entityType === "routine")
    .map((change) => change.entityId));
  const changedBlocks = plan.blocks.filter((block) =>
    (block.entityType === "workSession" && block.taskId && changedTaskIds.has(block.taskId)) ||
    (block.entityType === "routine" && changedRoutineIds.has(block.entityId)));
  return {
    changes: mergedChanges,
    schedule: {
      inputFingerprint: plan.inputFingerprint,
      blocks: changedBlocks,
      unscheduled: plan.unscheduled,
    },
    action: {
      kind: options.provenanceKind === "defer" ? "defer" : "replan",
      window: effectivePlanning.window,
      bounded: true,
      inputFingerprint: plan.inputFingerprint,
      proposedBlockIds: changedBlocks.map((block) => block.id),
    },
  };
}

function riskFor(intent: AtomicLifeOSIntent, changes: ProposedEntityChange[]): LifeChangeProposal["risk"] {
  let level: ProposalRiskLevel = "routine_reversible";
  if (intent.kind === "delete_entity") level = "destructive";
  else if (intent.kind === "replan_schedule" || intent.kind === "clear_schedule_window" || intent.kind === "make_room" ||
      intent.kind === "defer_work_session" ||
      intent.kind === "create_event" || intent.kind === "update_event" ||
      changes.some((change) => change.entityType === "workSession" || change.entityType === "routine")) {
    level = "schedule_impacting";
  }
  const confirmation = intent.kind === "set_task_status" || intent.kind === "set_chore_done" || intent.kind === "set_routine_active" ||
      intent.kind === "start_work_session" || intent.kind === "complete_work_session" || intent.kind === "skip_work_session"
    ? "not_required"
    : "required";
  return {
    level,
    confirmation,
    reasons: [
      level === "destructive"
        ? "Deletes a saved Pod entity."
        : level === "schedule_impacting"
          ? "Changes committed or proposed schedule timing."
          : "Changes saved Pod data and can be reversed exactly.",
      `${changes.length} entity change${changes.length === 1 ? "" : "s"} will apply atomically.`,
    ],
    reversible: true,
  };
}

function generatedId(commandId: string, label: string): string {
  return `${label}-${fingerprint(`${commandId}:${label}`)}`;
}

function createTask(
  draft: TaskDraft,
  command: LifeOSCommand,
  taskId: string,
  proposalId: string,
  missing: MissingInformation[],
  clarifications: ClarificationQuestion[],
  defaultedFields: string[],
): Task {
  const normalized = canonicalTaskDraft(draft, proposalId, missing, clarifications, defaultedFields);
  return withAudit({
    ...normalized,
    id: taskId,
    completed: false,
    createdAt: command.receivedAt,
    updatedAt: command.receivedAt,
    source: sourceFor(command),
  }, command, "create_task", `Created task “${normalized.title || "Untitled task"}”.`);
}

function buildChanges(
  snapshot: LifeOSSnapshot,
  command: LifeOSCommand,
  proposalId: string,
): {
  changes: ProposedEntityChange[];
  schedule?: ScheduleProposalPreview;
  schedulerActions: ProposedSchedulerAction[];
  missing: MissingInformation[];
  clarifications: ClarificationQuestion[];
  defaultedFields: string[];
} {
  const missing = [...command.interpretation.missing];
  const clarifications = [...command.interpretation.clarifications];
  const defaultedFields: string[] = [];
  const intent = command.intent;
  let changes: ProposedEntityChange[] = [];
  let schedule: ScheduleProposalPreview | undefined;
  const schedulerActions: ProposedSchedulerAction[] = [];

  if (intent.kind === "create_task") {
    const task = createTask(intent.task, command, generatedId(command.id, "task"), proposalId, missing, clarifications, defaultedFields);
    if (intent.schedule && task.estimatedMinutes === undefined) {
      addMissing(missing, clarifications, proposalId, "task.estimatedMinutes", "The scheduler needs a duration estimate.", "How long will this task take?", "duration", "requested_outcome");
    }
    if (intent.schedule && missing.length === 0) {
      const planning = planningFromNow(parsePlanning(intent.schedule), command);
      const result = boundedReplan(
        snapshot,
        { ...snapshot, tasks: [...snapshot.tasks, task] },
        planning,
        command,
        { taskIds: new Set([task.id]), provenanceKind: "scheduler" },
      );
      changes = result.changes;
      schedule = result.schedule;
      schedulerActions.push({ ...result.action, kind: "evaluate" });
    } else {
      changes = [{ kind: "entity_change", entityType: "task", entityId: task.id, before: null, after: task, reason: "Creates a task using Pod-owned defaults." }];
    }
  } else if (intent.kind === "schedule_task") {
    const task = taskToSchedule(snapshot, intent, command);
    if (task.completed) throw new ProposalRequestError("invalid_command", "Reopen this task before scheduling it.", 400);
    if (task.estimatedMinutes === undefined) {
      addMissing(missing, clarifications, proposalId, "task.estimatedMinutes", "An estimate is needed to reserve time.", "How many minutes will this task take?", "duration", "requested_outcome");
    } else {
      const planning = parsePlanning(intent);
      const now = Date.parse(command.receivedAt);
      // Missed sessions keep counting as committed effort. Once nothing else is left to
      // schedule they are what the user is asking to place again.
      const replaceMissed = taskEffortSummary(task, snapshot.workSessions).remainingUnscheduledMinutes === 0;
      const movableSessionIds = new Set(snapshot.workSessions
        .filter((session) => session.taskId === task.id && session.status === "planned")
        .filter((session) => Date.parse(session.plannedEnd) <= now
          ? replaceMissed
          : Date.parse(session.plannedStart) >= now
            && timingOverlaps({ start: session.plannedStart, end: session.plannedEnd }, planning.window))
        .map((session) => session.id));
      // On both sides of the comparison, so the task itself is never saved here.
      const planned = { ...snapshot, tasks: [...snapshot.tasks.filter((item) => item.id !== task.id), task] };
      const result = boundedReplan(planned, planned, planningFromNow(planning, command), command, {
        taskIds: new Set([task.id]), movableSessionIds, provenanceKind: "scheduler", paceTasks: false,
      });
      changes = result.changes;
      schedule = result.schedule;
      schedulerActions.push({ ...result.action, kind: "evaluate" });
    }
  } else if (intent.kind === "update_task") {
    const existing = requireEntity<Task>(snapshot, "task", requiredString(intent.taskId, "intent.taskId"));
    const normalized = canonicalTaskDraft(withPatch(existing, intent.patch), proposalId, missing, clarifications, defaultedFields);
    const updated = withAudit(editTaskEntity(existing, normalized, command.receivedAt), command, "update_task", `Updated task “${normalized.title}”.`);
    changes = preparedSaveChanges(snapshot, "task", updated, command, "Updates the requested task fields.");
  } else if (intent.kind === "create_event") {
    const normalized = canonicalEventDraft(intent.event, proposalId, missing, clarifications, defaultedFields);
    if (missing.length === 0) {
      const event = withAudit({ ...normalized, id: generatedId(command.id, "event"), createdAt: command.receivedAt, updatedAt: command.receivedAt, source: sourceFor(command) } as Event, command, "create_event", `Created event “${normalized.title}”.`);
      changes = preparedSaveChanges(snapshot, "event", event, command, "Creates a fixed calendar commitment.");
    }
  } else if (intent.kind === "update_event") {
    const existing = requireEntity<Event>(snapshot, "event", requiredString(intent.eventId, "intent.eventId"));
    const normalized = canonicalEventDraft(withPatch(existing, intent.patch), proposalId, missing, clarifications, defaultedFields);
    const updated = withAudit(editEventEntity(existing, normalized as Parameters<typeof editEventEntity>[1], command.receivedAt), command, "update_event", `Updated event “${normalized.title}”.`);
    changes = preparedSaveChanges(snapshot, "event", updated, command, "Updates the requested event fields.");
  } else if (intent.kind === "create_routine") {
    const normalized = canonicalRoutineDraft(intent.routine, proposalId, missing, clarifications, defaultedFields);
    if (missing.length === 0) {
      const routine = withAudit(createRoutineEntity(normalized, { id: generatedId(command.id, "routine"), now: command.receivedAt }), command, "create_routine", `Created routine “${normalized.title}”.`);
      changes = [{ kind: "entity_change", entityType: "routine", entityId: routine.id, before: null, after: routine, reason: "Creates a recurring Pod routine." }];
    }
  } else if (intent.kind === "update_routine") {
    const existing = requireEntity<Routine>(snapshot, "routine", requiredString(intent.routineId, "intent.routineId"));
    const normalized = canonicalRoutineDraft(withPatch(existing, intent.patch), proposalId, missing, clarifications, defaultedFields);
    const updated = withAudit(editRoutineEntity(existing, normalized, command.receivedAt), command, "update_routine", `Updated routine “${normalized.title}”.`);
    changes = preparedSaveChanges(snapshot, "routine", updated, command, "Updates the requested routine fields.");
  } else if (intent.kind === "delete_entity") {
    changes = preparedDeleteChanges(snapshot, intent.entityType, requiredString(intent.entityId, "intent.entityId"));
  } else if (intent.kind === "set_task_status") {
    const existing = requireEntity<Task>(snapshot, "task", requiredString(intent.taskId, "intent.taskId"));
    if (!["open", "completed"].includes(intent.status)) {
      throw new ProposalRequestError("invalid_command", "Task status is not supported.", 400);
    }
    const statusTask = setTaskCompletedEntity(existing, intent.status === "completed", command.receivedAt);
    const updated = withAudit(statusTask, command, "set_task_status", `Set task status to ${intent.status}.`);
    changes = preparedSaveChanges(snapshot, "task", updated, command, `Sets task status to ${intent.status}.`);
    if (intent.status === "completed") {
      changes.push(...snapshot.workSessions
        .filter((session) => session.taskId === existing.id && session.status === "planned")
        .map((session) => ({
          kind: "entity_change" as const,
          entityType: "workSession" as const,
          entityId: session.id,
          before: session,
          after: withAudit(
            cancelWorkSessionEntity(session, command.receivedAt, "Cancelled because the Task was completed."),
            command,
            "cancel_work_session",
            "Cancelled future planned work after Task completion.",
          ),
          reason: "Atomically removes stale future work for a completed Task.",
        })));
    }
  } else if (intent.kind === "set_chore_done") {
    const existing = requireEntity<Task>(snapshot, "task", requiredString(intent.taskId, "intent.taskId"));
    const nextDue = optionalString(intent.nextDue, "intent.nextDue", 128);
    if (nextDue && !Number.isFinite(Date.parse(nextDue))) {
      throw new ProposalRequestError("invalid_entity", "The next due date must be a valid ISO date-time.", 400);
    }
    const result = applyChoreDone(existing, snapshot.tasks, {
      done: intent.done,
      nextDue: nextDue && new Date(nextDue).toISOString(),
      completedAt: optionalString(intent.completedAt, "intent.completedAt", 128),
    }, command.receivedAt);
    const status = intent.done ? "completed" : "open";
    if (result.task !== existing) {
      const updated = withAudit(result.task, command, "set_task_status", `Set task status to ${status}.`);
      changes = preparedSaveChanges(snapshot, "task", updated, command, `Sets task status to ${status}.`);
    }
    if (result.added) {
      const added = withAudit({ ...result.added, source: sourceFor(command) }, command, "create_task", `Created task “${result.added.title}”.`);
      changes.push({ kind: "entity_change", entityType: "task", entityId: added.id, before: null, after: added, reason: "Adds the next round of a repeating chore." });
    }
    if (result.removed) changes.push(...preparedDeleteChanges(snapshot, "task", result.removed.id));
  } else if (intent.kind === "start_work_session") {
    const existing = requireEntity<WorkSession>(snapshot, "workSession", requiredString(intent.workSessionId, "intent.workSessionId"));
    const startedAt = intent.startedAt ? new Date(requiredString(intent.startedAt, "intent.startedAt")).toISOString() : command.receivedAt;
    const updated = withAudit(startWorkSessionEntity(existing, startedAt), command, "start_work_session", "Started WorkSession execution.");
    changes = [{ kind: "entity_change", entityType: "workSession", entityId: existing.id, before: existing, after: updated, reason: "Records actual WorkSession start without changing planned timing." }];
  } else if (intent.kind === "complete_work_session") {
    const existing = requireEntity<WorkSession>(snapshot, "workSession", requiredString(intent.workSessionId, "intent.workSessionId"));
    if (intent.actualMinutes !== undefined && (!Number.isFinite(intent.actualMinutes) || intent.actualMinutes <= 0)) {
      throw new ProposalRequestError("invalid_entity", "actualMinutes must be greater than zero.", 400);
    }
    const completedAt = intent.completedAt ? new Date(requiredString(intent.completedAt, "intent.completedAt")).toISOString() : command.receivedAt;
    const updated = withAudit(completeWorkSessionEntity(existing, completedAt, intent.actualMinutes), command, "complete_work_session", "Completed WorkSession execution.");
    changes = [{ kind: "entity_change", entityType: "workSession", entityId: existing.id, before: existing, after: updated, reason: "Records actual WorkSession completion without changing planned timing." }];
  } else if (intent.kind === "skip_work_session") {
    const existing = requireEntity<WorkSession>(snapshot, "workSession", requiredString(intent.workSessionId, "intent.workSessionId"));
    const updated = withAudit(skipWorkSessionEntity(existing, command.receivedAt, intent.reason), command, "skip_work_session", "Skipped one planned WorkSession.");
    changes = [{ kind: "entity_change", entityType: "workSession", entityId: existing.id, before: existing, after: updated, reason: "Preserves skipped history and returns its effort to unscheduled demand." }];
  } else if (intent.kind === "defer_work_session") {
    const existing = requireEntity<WorkSession>(snapshot, "workSession", requiredString(intent.workSessionId, "intent.workSessionId"));
    if (existing.status !== "planned") {
      throw new ProposalRequestError("invalid_entity", `A ${existing.status} WorkSession cannot be deferred.`, 409);
    }
    const result = boundedReplan(snapshot, snapshot, parsePlanning(intent), command, {
      taskIds: new Set([existing.taskId]),
      movableSessionIds: new Set([existing.id]),
      notBefore: intent.notBefore,
      provenanceKind: "defer",
    });
    changes = result.changes;
    schedule = result.schedule;
    schedulerActions.push(result.action);
  } else if (intent.kind === "set_routine_active") {
    const existing = requireEntity<Routine>(snapshot, "routine", requiredString(intent.routineId, "intent.routineId"));
    if (typeof intent.active !== "boolean") {
      throw new ProposalRequestError("invalid_command", "Routine active state must be a boolean.", 400);
    }
    const updated = withAudit(
      setRoutineActiveEntity(existing, intent.active, command.receivedAt),
      command,
      "set_routine_active",
      intent.active ? "Activated routine." : "Paused routine.",
    );
    changes = preparedSaveChanges(snapshot, "routine", updated, command, intent.active ? "Activates the routine." : "Pauses the routine.");
  } else if (intent.kind === "replan_schedule") {
    const result = boundedReplan(snapshot, snapshot, parsePlanning(intent), command);
    changes = result.changes;
    schedule = result.schedule;
    schedulerActions.push(result.action);
  } else if (intent.kind === "clear_schedule_window") {
    const planning = parsePlanning(intent);
    const protectedWindow = parsePlanning({ window: intent.protectedWindow, rules: intent.rules }).window;
    const movable = snapshot.workSessions.filter((session) =>
      session.status === "planned" &&
      timingOverlaps({ start: session.plannedStart, end: session.plannedEnd }, protectedWindow));
    if (movable.length > 0) {
      const blocker: Event = {
        id: generatedId(command.id, "protected-window"),
        title: "Protected free time",
        start: protectedWindow.start,
        end: protectedWindow.end,
        category: "LifeOS",
        schedulingType: "fixed",
        createdAt: command.receivedAt,
        updatedAt: command.receivedAt,
        source: sourceFor(command),
      };
      const taskIds = new Set(movable.map((session) => session.taskId));
      const result = boundedReplan(
        snapshot,
        { ...snapshot, events: [...snapshot.events, blocker] },
        planning,
        command,
        {
          taskIds,
          movableSessionIds: new Set(movable.map((session) => session.id)),
          provenanceKind: "replan",
        },
      );
      changes = result.changes;
      schedule = result.schedule;
      schedulerActions.push(result.action);
    }
  } else if (intent.kind === "make_room") {
    const task = createTask(intent.task, command, generatedId(command.id, "task"), proposalId, missing, clarifications, defaultedFields);
    if (task.estimatedMinutes === undefined) {
      addMissing(missing, clarifications, proposalId, "task.estimatedMinutes", "Making room requires a duration estimate.", "How much time should Pod make room for?", "duration", "requested_outcome");
    }
    if (missing.length === 0) {
      const candidate = { ...snapshot, tasks: [...snapshot.tasks, task] };
      const result = boundedReplan(snapshot, candidate, planningFromNow(parsePlanning(intent), command), command, {
        taskIds: new Set([task.id]),
        provenanceKind: "scheduler",
      });
      changes = result.changes;
      schedule = result.schedule;
      schedulerActions.push(result.action);
    }
  }

  return { changes: mergeChanges(changes), schedule, schedulerActions, missing, clarifications, defaultedFields };
}

export async function createLifeChangeProposal(
  request: CreateLifeChangeProposalRequest,
  store: LifeChangeProposalStore,
): Promise<StoredLifeChangeProposal> {
  const command = request.command;
  const proposalId = generatedId(command.id, "proposal");
  const existing = await store.getLifeChangeProposal(proposalId);
  if (existing) {
    const exactMatch = stableStringify(existing.command) === stableStringify(command);
    const comparableNotificationCommand = (value: LifeOSCommand): LifeOSCommand => ({
      ...value,
      receivedAt: "notification-click-time",
      intent: value.intent.kind === "replan_schedule"
        ? {
            kind: "replan_schedule",
            window: { start: "notification-window", end: "notification-window" },
          }
        : value.intent,
    });
    const notificationRetry = existing.command.source.implementation === "pwa-notification-action"
      && command.source.implementation === "pwa-notification-action"
      && stableStringify(comparableNotificationCommand(existing.command))
        === stableStringify(comparableNotificationCommand(command));
    if (!exactMatch && !notificationRetry) {
      throw new ProposalRequestError(
        "invalid_command",
        "This command id was already used for a different Pod request.",
        409,
      );
    }
    // A queued command can be retried after other edits. Its unapplied proposal could then
    // never be applied, so prepare the same command again from the current workspace.
    const unapplied = !existing.proposal.appliedChangeSetId
      && (existing.proposal.status === "ready_for_review" || existing.proposal.status === "needs_clarification");
    if (!exactMatch || !unapplied) return existing;
  }
  const [workspaceRevision, snapshot] = await Promise.all([
    store.getWorkspaceRevision(),
    store.getSnapshot(),
  ]);
  if (existing
    && existing.proposal.baseline.workspaceRevision === workspaceRevision
    && existing.proposal.baseline.stateFingerprint === fingerprint(snapshot)) return existing;
  const built = buildChanges(snapshot, command, proposalId);
  const proposal: LifeChangeProposal = {
    schemaVersion: 1,
    id: proposalId,
    commandId: command.id,
    createdAt: command.receivedAt,
    status: built.missing.length ? "needs_clarification" : "ready_for_review",
    understoodIntent: { kind: command.intent.kind, summary: command.interpretation.summary },
    baseline: {
      workspaceRevision,
      stateFingerprint: fingerprint(snapshot),
    },
    missing: built.missing,
    clarifications: built.clarifications,
    mutations: built.changes,
    schedulerActions: built.schedulerActions,
    ...(built.schedule ? { preview: { schedule: built.schedule } } : {}),
    risk: riskFor(command.intent, built.changes),
    provenance: { commandSource: command.source, defaultedFields: built.defaultedFields },
    audit: { correlationId: generatedId(command.id, "correlation") },
    undo: { strategy: "exact_inverse_change_set", supported: true },
  };
  const record = { command, proposal };
  await store.saveLifeChangeProposal(record);
  return record;
}

function applySummary(proposal: LifeChangeProposal): string {
  const count = proposal.mutations.length;
  return `Applied ${count} Pod change${count === 1 ? "" : "s"}.`;
}

function applyResponse(
  status: ApplyLifeChangeProposalResponse["status"],
  record: StoredLifeChangeProposal,
  changeSet: AppliedChangeSet,
): ApplyLifeChangeProposalResponse {
  return {
    status,
    proposalId: record.proposal.id,
    changeSetId: changeSet.id,
    appliedAt: changeSet.appliedAt,
    revision: changeSet.revisionAfter,
    entityIds: [...new Set(changeSet.changes.map((change) => change.entityId))],
    summary: applySummary(record.proposal),
  };
}

export async function applyLifeChangeProposal(
  proposalId: string,
  store: LifeChangeProposalStore,
  options: { now?: () => Date; createId?: () => string } = {},
): Promise<ApplyLifeChangeProposalResponse> {
  const record = await store.getLifeChangeProposal(proposalId);
  if (!record) throw new ProposalRequestError("proposal_not_found", "Life change proposal was not found.", 404);
  if (record.proposal.appliedChangeSetId) {
    const existing = await store.getChangeSet(record.proposal.appliedChangeSetId);
    if (existing) return applyResponse("already_applied", record, existing);
  }
  if (record.proposal.status === "needs_clarification") {
    throw new ProposalRequestError("proposal_needs_clarification", "Answer the required clarification before applying this proposal.", 409);
  }
  const [revision, snapshot] = await Promise.all([store.getWorkspaceRevision(), store.getSnapshot()]);
  if (revision !== record.proposal.baseline.workspaceRevision || fingerprint(snapshot) !== record.proposal.baseline.stateFingerprint) {
    throw new ProposalRequestError("stale_proposal", "Your Pod workspace changed after this preview. Review a fresh proposal before applying it.", 409);
  }
  for (const change of record.proposal.mutations) {
    const current = entityFromSnapshot(snapshot, change.entityType, change.entityId) ?? null;
    if (stableStringify(current) !== stableStringify(change.before)) {
      throw new ProposalRequestError("stale_proposal", "A proposed entity changed after this preview. Review a fresh proposal before applying it.", 409);
    }
  }
  const appliedAt = (options.now ?? (() => new Date()))().toISOString();
  const changeSet: AppliedChangeSet = {
    id: options.createId?.() ?? crypto.randomUUID(),
    proposalId,
    appliedAt,
    revisionBefore: revision,
    revisionAfter: revision + 1,
    changes: record.proposal.mutations.map(({ entityType, entityId, before, after }) => ({ entityType, entityId, before, after })),
  };
  const committed: StoredLifeChangeProposal = {
    ...record,
    proposal: { ...record.proposal, status: "applied", appliedChangeSetId: changeSet.id },
  };
  if (!await store.commitLifeChangeProposal(committed, changeSet)) {
    throw new ProposalRequestError("stale_proposal", "Your Pod workspace changed while this proposal was being applied.", 409);
  }
  return applyResponse("applied", committed, changeSet);
}

export async function undoChangeSet(
  changeSetId: string,
  store: LifeChangeProposalStore,
  options: { now?: () => Date } = {},
): Promise<UndoChangeSetResponse> {
  const changeSet = await store.getChangeSet(changeSetId);
  if (!changeSet) throw new ProposalRequestError("change_set_not_found", "Pod change set was not found.", 404);
  if (changeSet.undoneAt) {
    return {
      status: "already_undone",
      changeSetId,
      proposalId: changeSet.proposalId,
      undoneAt: changeSet.undoneAt,
      revision: await store.getWorkspaceRevision(),
      summary: `Already undid ${changeSet.changes.length} Pod change${changeSet.changes.length === 1 ? "" : "s"}.`,
    };
  }
  const undoneAt = (options.now ?? (() => new Date()))().toISOString();
  const revision = await store.commitUndo(changeSet, undoneAt);
  if (revision === undefined) {
    throw new ProposalRequestError("undo_conflict", "A changed entity was edited later, so Pod will not overwrite the newer state.", 409);
  }
  return {
    status: "undone",
    changeSetId,
    proposalId: changeSet.proposalId,
    undoneAt,
    revision,
    summary: `Undid ${changeSet.changes.length} Pod change${changeSet.changes.length === 1 ? "" : "s"}.`,
  };
}

async function requestBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new ProposalRequestError("invalid_command", "Request must contain valid JSON.", 400);
  }
}

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { "cache-control": "no-store" } });
}

function errorResponse(error: unknown): Response | undefined {
  if (error instanceof ProposalRequestError) return json({ code: error.code, error: error.message }, error.status);
  if (error instanceof RangeError) return json({ code: "invalid_planning_request", error: error.message }, 400);
  return undefined;
}

export async function handleCreateLifeChangeProposalRequest(
  request: Request,
  store: LifeChangeProposalStore,
): Promise<Response> {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST", "cache-control": "no-store" } });
  try {
    const record = await createLifeChangeProposal(parseRequest(await requestBody(request)), store);
    return json(record.proposal, 201);
  } catch (error) {
    const response = errorResponse(error);
    if (response) return response;
    throw error;
  }
}

export async function handleApplyLifeChangeProposalRequest(
  request: Request,
  proposalId: string,
  store: LifeChangeProposalStore,
  options: { now?: () => Date; createId?: () => string } = {},
): Promise<Response> {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST", "cache-control": "no-store" } });
  try {
    return json(await applyLifeChangeProposal(proposalId, store, options));
  } catch (error) {
    const response = errorResponse(error);
    if (response) return response;
    throw error;
  }
}

export async function handleUndoChangeSetRequest(
  request: Request,
  changeSetId: string,
  store: LifeChangeProposalStore,
  options: { now?: () => Date } = {},
): Promise<Response> {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST", "cache-control": "no-store" } });
  try {
    return json(await undoChangeSet(changeSetId, store, options));
  } catch (error) {
    const response = errorResponse(error);
    if (response) return response;
    throw error;
  }
}
