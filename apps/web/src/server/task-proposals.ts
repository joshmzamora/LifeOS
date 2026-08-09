import type {
  AppliedChangeSet,
  ApplyTaskProposalResponse,
  CanonicalTaskDraft,
  ClarificationQuestion,
  CommandEnvelope,
  CreateTaskInterpretation,
  CreateTaskProposalRequest,
  MissingInformation,
  TaskLifeChangeProposal,
  TaskPlanningRequest,
  TaskSchedulePreview,
  UndoChangeSetResponse,
} from "@lifeos/commands";
import type { AuditEntry, LifeOSSnapshot, PlannedTiming, Task } from "@lifeos/core";
import {
  createWorkspaceSchedulePlan,
  parsePlanningRequestBody,
  PlanningInputError,
  type PlanningRequestBody,
} from "./planning";

export interface StoredTaskProposal {
  proposal: TaskLifeChangeProposal;
  proposedTask: Task;
  planning?: PlanningRequestBody;
}

export interface TaskProposalStore {
  getSnapshot(): LifeOSSnapshot | Promise<LifeOSSnapshot>;
  getWorkspaceRevision(): number | Promise<number>;
  getTaskProposal(id: string): StoredTaskProposal | undefined | Promise<StoredTaskProposal | undefined>;
  saveTaskProposal(record: StoredTaskProposal): void | Promise<void>;
  commitTaskProposal(
    record: StoredTaskProposal,
    appliedTask: Task,
    changeSet: AppliedChangeSet,
  ): boolean | Promise<boolean>;
  getChangeSet(id: string): AppliedChangeSet | undefined | Promise<AppliedChangeSet | undefined>;
  commitUndo(
    changeSet: AppliedChangeSet,
    expectedTask: Task,
    undoneAt: string,
  ): number | undefined | Promise<number | undefined>;
}

export type ProposalErrorCode =
  | "invalid_command"
  | "invalid_interpretation"
  | "invalid_task"
  | "invalid_planning_request"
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

function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim() || value.length > 256) {
    throw new ProposalRequestError("invalid_command", `${field} must be a non-empty string.`, 400);
  }
  return value.trim();
}

function optionalString(value: unknown, field: string, maxLength = 4_000): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || value.length > maxLength) {
    throw new ProposalRequestError("invalid_task", `${field} must be a string.`, 400);
  }
  return value.trim() || undefined;
}

function parseCommand(value: unknown): CommandEnvelope {
  if (!isRecord(value) || value.schemaVersion !== 1) {
    throw new ProposalRequestError("invalid_command", "Command must use schema version 1.", 400);
  }
  if (!isRecord(value.input) || !isRecord(value.source)) {
    throw new ProposalRequestError("invalid_command", "Command input and source are required.", 400);
  }
  const modality = value.input.modality;
  if (!["text", "voice", "file", "form", "external"].includes(String(modality))) {
    throw new ProposalRequestError("invalid_command", "Command modality is not supported.", 400);
  }
  const clientKind = value.source.clientKind;
  if (!["lifeos_ui", "local_interpreter", "remote_interpreter", "integration"].includes(String(clientKind))) {
    throw new ProposalRequestError("invalid_command", "Command client kind is not supported.", 400);
  }
  const receivedAt = requiredString(value.receivedAt, "command.receivedAt");
  if (!Number.isFinite(Date.parse(receivedAt))) {
    throw new ProposalRequestError("invalid_command", "command.receivedAt must be an ISO date-time.", 400);
  }

  return {
    schemaVersion: 1,
    id: requiredString(value.id, "command.id"),
    conversationId: optionalString(value.conversationId, "command.conversationId", 256),
    receivedAt,
    input: {
      modality: modality as CommandEnvelope["input"]["modality"],
      text: optionalString(value.input.text, "command.input.text", 20_000),
    },
    source: {
      clientId: requiredString(value.source.clientId, "command.source.clientId"),
      clientKind: clientKind as CommandEnvelope["source"]["clientKind"],
      implementation: optionalString(value.source.implementation, "command.source.implementation", 256),
    },
  };
}

function parseInterpretation(value: unknown): CreateTaskInterpretation {
  if (!isRecord(value) || value.schemaVersion !== 1 || !isRecord(value.intent)) {
    throw new ProposalRequestError(
      "invalid_interpretation",
      "Interpretation must use schema version 1 and contain an intent.",
      400,
    );
  }
  if (value.intent.kind !== "create_task" || !isRecord(value.intent.values)) {
    throw new ProposalRequestError(
      "invalid_interpretation",
      "This endpoint accepts only create_task interpretations.",
      400,
    );
  }
  if (!["capture", "capture_and_schedule"].includes(String(value.intent.requestedOutcome))) {
    throw new ProposalRequestError(
      "invalid_interpretation",
      "requestedOutcome must be capture or capture_and_schedule.",
      400,
    );
  }

  return {
    schemaVersion: 1,
    commandId: requiredString(value.commandId, "interpretation.commandId"),
    summary: requiredString(value.summary, "interpretation.summary"),
    intent: {
      kind: "create_task",
      values: value.intent.values,
      requestedOutcome: value.intent.requestedOutcome as "capture" | "capture_and_schedule",
    },
    extracted: Array.isArray(value.extracted) ? value.extracted as CreateTaskInterpretation["extracted"] : [],
    missing: Array.isArray(value.missing) ? value.missing as MissingInformation[] : [],
    clarifications: Array.isArray(value.clarifications)
      ? value.clarifications as ClarificationQuestion[]
      : [],
  };
}

function parseRequest(value: unknown): CreateTaskProposalRequest {
  if (!isRecord(value)) {
    throw new ProposalRequestError("invalid_command", "Proposal request must be an object.", 400);
  }
  const command = parseCommand(value.command);
  const interpretation = parseInterpretation(value.interpretation);
  if (command.id !== interpretation.commandId) {
    throw new ProposalRequestError(
      "invalid_interpretation",
      "Interpretation must reference the enclosing command.",
      400,
    );
  }
  return {
    command,
    interpretation,
    planning: isRecord(value.planning) ? value.planning as unknown as TaskPlanningRequest : undefined,
  };
}

function canonicalTaskDraft(values: Partial<CanonicalTaskDraft>): {
  draft: CanonicalTaskDraft;
  defaultedFields: string[];
} {
  const title = typeof values.title === "string" ? values.title.trim() : "";
  const due = optionalString(values.due, "task.due", 128);
  if (due && !Number.isFinite(Date.parse(due))) {
    throw new ProposalRequestError("invalid_task", "Task due date must be a valid ISO date-time.", 400);
  }
  const estimatedMinutes = values.estimatedMinutes;
  if (
    estimatedMinutes !== undefined &&
    (!Number.isInteger(estimatedMinutes) || estimatedMinutes < 1 || estimatedMinutes > 1_440)
  ) {
    throw new ProposalRequestError(
      "invalid_task",
      "Task estimate must be a whole number between 1 and 1440 minutes.",
      400,
    );
  }
  if (values.priority !== undefined && !["low", "normal", "high"].includes(values.priority)) {
    throw new ProposalRequestError("invalid_task", "Task priority is not supported.", 400);
  }
  if (
    values.schedulingType !== undefined &&
    !["fixed", "flexible", "optional"].includes(values.schedulingType)
  ) {
    throw new ProposalRequestError("invalid_task", "Task scheduling type is not supported.", 400);
  }

  const defaultedFields: string[] = [];
  if (!values.priority) defaultedFields.push("task.priority");
  if (!values.schedulingType) defaultedFields.push("task.schedulingType");
  const notes = optionalString(values.notes, "task.notes");
  return {
    draft: {
      title,
      priority: values.priority ?? "normal",
      schedulingType: values.schedulingType ?? "flexible",
      ...(due ? { due } : {}),
      ...(estimatedMinutes !== undefined ? { estimatedMinutes } : {}),
      ...(notes ? { notes } : {}),
    },
    defaultedFields,
  };
}

function planningBody(value: TaskPlanningRequest | undefined): PlanningRequestBody | undefined {
  if (!value) return undefined;
  try {
    return parsePlanningRequestBody(value);
  } catch (error) {
    if (error instanceof PlanningInputError) {
      throw new ProposalRequestError("invalid_planning_request", error.message, 400);
    }
    throw error;
  }
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(",")}}`;
}

function fingerprint(value: unknown): string {
  const source = stableStringify(value);
  let hash = 0xcbf29ce484222325n;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= BigInt(source.charCodeAt(index));
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  return hash.toString(16).padStart(16, "0");
}

function taskSchedulePreview(
  snapshot: LifeOSSnapshot,
  task: Task,
  planning: PlanningRequestBody,
): TaskSchedulePreview {
  const schedule = createWorkspaceSchedulePlan(
    { ...snapshot, tasks: [...snapshot.tasks, task] },
    planning,
  );
  return {
    inputFingerprint: schedule.inputFingerprint,
    blocks: schedule.blocks.filter((block) => block.entityType === "task" && block.entityId === task.id),
    unscheduled: schedule.unscheduled.filter(
      (item) => item.entityType === "task" && item.entityId === task.id,
    ),
  };
}

function taskSource(command: CommandEnvelope): Task["source"] {
  return { kind: command.source.clientKind === "lifeos_ui" ? "manual" : "integration" };
}

export async function createTaskProposal(
  input: CreateTaskProposalRequest,
  store: TaskProposalStore,
  options: { now?: () => Date; createId?: () => string } = {},
): Promise<StoredTaskProposal> {
  const now = options.now ?? (() => new Date());
  const createId = options.createId ?? (() => crypto.randomUUID());
  const createdAt = now().toISOString();
  const proposalId = createId();
  const taskId = createId();
  const { draft, defaultedFields } = canonicalTaskDraft(input.interpretation.intent.values);
  const requestedOutcome = input.interpretation.intent.requestedOutcome;
  const missing: MissingInformation[] = [];
  const clarifications: ClarificationQuestion[] = [];

  if (!draft.title) {
    missing.push({
      path: "task.title",
      reason: "A task needs a title before LifeOS can save it.",
      requiredFor: "valid_entity",
    });
    clarifications.push({
      id: `${proposalId}:task-title`,
      question: "What should this task be called?",
      answersPath: "task.title",
      answerKind: "text",
    });
  }
  if (requestedOutcome === "capture_and_schedule" && draft.estimatedMinutes === undefined) {
    missing.push({
      path: "task.estimatedMinutes",
      reason: "The deterministic scheduler needs a duration estimate to reserve time.",
      requiredFor: "requested_outcome",
    });
    clarifications.push({
      id: `${proposalId}:task-estimate`,
      question: "How long do you expect this task to take?",
      answersPath: "task.estimatedMinutes",
      answerKind: "duration",
    });
  }

  const planning = requestedOutcome === "capture_and_schedule"
    ? planningBody(input.planning)
    : undefined;
  if (requestedOutcome === "capture_and_schedule" && missing.length === 0 && !planning) {
    throw new ProposalRequestError(
      "invalid_planning_request",
      "A planning window is required when the task should be scheduled.",
      400,
    );
  }

  const revisionResult = store.getWorkspaceRevision();
  const snapshotResult = store.getSnapshot();
  const [baseRevision, snapshot] = await Promise.all([revisionResult, snapshotResult]);
  const proposedTask: Task = {
    id: taskId,
    ...draft,
    completed: false,
    createdAt,
    updatedAt: createdAt,
    source: taskSource(input.command),
  };
  const schedule = planning && missing.length === 0
    ? taskSchedulePreview(snapshot, proposedTask, planning)
    : undefined;

  const proposal: TaskLifeChangeProposal = {
    schemaVersion: 1,
    id: proposalId,
    commandId: input.command.id,
    createdAt,
    status: missing.length > 0 ? "needs_clarification" : "ready_for_review",
    understoodIntent: {
      kind: "create_task",
      summary: input.interpretation.summary,
    },
    baseRevision,
    stateFingerprint: fingerprint({ revision: baseRevision, snapshot }),
    missing,
    clarifications,
    mutations: [{ kind: "create_task", taskId, ref: "new-task", value: draft }],
    schedulerActions: planning
      ? [{ kind: "evaluate", window: planning.window, includeProposedEntities: ["new-task"] }]
      : [],
    preview: schedule ? { schedule } : undefined,
    risk: {
      level: requestedOutcome === "capture_and_schedule" ? "moderate" : "low",
      confirmation: "required",
      reasons: requestedOutcome === "capture_and_schedule"
        ? ["Creates one task.", "Commits only the scheduler-selected block for this task."]
        : ["Creates one task."],
      reversible: true,
    },
    provenance: {
      commandSource: input.command.source,
      interpretationId: input.interpretation.commandId,
      defaultedFields,
    },
    audit: { correlationId: createId() },
    undo: { strategy: "exact_inverse_change_set", supported: true },
  };
  const record = { proposal, proposedTask, planning };
  await store.saveTaskProposal(record);
  return record;
}

function appliedTask(record: StoredTaskProposal, appliedAt: string): Task {
  const schedule = record.proposal.preview?.schedule;
  const timings: PlannedTiming[] = (schedule?.blocks ?? []).map((block) => ({
    blockId: block.id,
    start: block.start,
    end: block.end,
    planFingerprint: schedule!.inputFingerprint,
    appliedAt,
  }));
  const auditTrail: AuditEntry[] = [{
    id: `proposal-${record.proposal.id}`,
    at: appliedAt,
    actor: "user",
    action: "apply_proposal",
    summary: timings.length > 0
      ? "Task created and its proposed schedule block committed."
      : "Task created from a reviewed LifeOS proposal.",
  }];
  if (timings.length > 0) {
    auditTrail.push({
      id: `proposal-plan-${record.proposal.id}`,
      at: appliedAt,
      actor: "scheduler",
      action: "apply_plan",
      summary: "One scheduler-selected block committed.",
    });
  }
  return {
    ...record.proposedTask,
    updatedAt: appliedAt,
    planned: timings.length > 0 ? timings : undefined,
    auditTrail,
  };
}

function applyResponse(
  status: ApplyTaskProposalResponse["status"],
  record: StoredTaskProposal,
  changeSet: AppliedChangeSet,
): ApplyTaskProposalResponse {
  return {
    status,
    proposalId: record.proposal.id,
    changeSetId: changeSet.id,
    taskId: record.proposedTask.id,
    appliedAt: changeSet.appliedAt,
    revision: changeSet.revisionAfter,
    summary: `Added “${record.proposedTask.title}”.`,
  };
}

export async function applyTaskProposal(
  proposalId: string,
  store: TaskProposalStore,
  options: { now?: () => Date; createId?: () => string } = {},
): Promise<ApplyTaskProposalResponse> {
  const record = await store.getTaskProposal(proposalId);
  if (!record) {
    throw new ProposalRequestError("proposal_not_found", "Life change proposal was not found.", 404);
  }
  if (record.proposal.appliedChangeSetId) {
    const existing = await store.getChangeSet(record.proposal.appliedChangeSetId);
    if (existing) return applyResponse("already_applied", record, existing);
  }
  if (record.proposal.status === "needs_clarification") {
    throw new ProposalRequestError(
      "proposal_needs_clarification",
      "Answer the required clarification before applying this proposal.",
      409,
    );
  }
  const revisionResult = store.getWorkspaceRevision();
  const snapshotResult = store.getSnapshot();
  const [revision, snapshot] = await Promise.all([revisionResult, snapshotResult]);
  if (revision !== record.proposal.baseRevision) {
    throw new ProposalRequestError(
      "stale_proposal",
      "Your LifeOS workspace changed after this preview. Review a fresh proposal before applying it.",
      409,
    );
  }

  if (record.planning && record.proposal.preview) {
    const current = taskSchedulePreview(snapshot, record.proposedTask, record.planning);
    if (current.inputFingerprint !== record.proposal.preview.schedule.inputFingerprint) {
      throw new ProposalRequestError(
        "stale_proposal",
        "The deterministic schedule changed after this preview. Review a fresh proposal before applying it.",
        409,
      );
    }
  }

  const now = options.now ?? (() => new Date());
  const createId = options.createId ?? (() => crypto.randomUUID());
  const appliedAt = now().toISOString();
  const task = appliedTask(record, appliedAt);
  const changeSet: AppliedChangeSet = {
    id: createId(),
    proposalId,
    appliedAt,
    revisionBefore: revision,
    revisionAfter: revision + 1,
    changes: [{ entityType: "task", entityId: task.id, before: null, after: task }],
  };
  const committedRecord: StoredTaskProposal = {
    ...record,
    proposal: {
      ...record.proposal,
      status: "applied",
      appliedChangeSetId: changeSet.id,
    },
  };
  if (!await store.commitTaskProposal(committedRecord, task, changeSet)) {
    throw new ProposalRequestError(
      "stale_proposal",
      "Your LifeOS workspace changed while this proposal was being applied.",
      409,
    );
  }
  return applyResponse("applied", committedRecord, changeSet);
}

function taskChange(changeSet: AppliedChangeSet): Task {
  const change = changeSet.changes.length === 1 ? changeSet.changes[0] : undefined;
  if (change?.entityType !== "task" || change.before !== null || !change.after) {
    throw new ProposalRequestError(
      "undo_conflict",
      "This change set is not an exact task-creation change.",
      409,
    );
  }
  return change.after as Task;
}

export async function undoChangeSet(
  changeSetId: string,
  store: TaskProposalStore,
  options: { now?: () => Date } = {},
): Promise<UndoChangeSetResponse> {
  const changeSet = await store.getChangeSet(changeSetId);
  if (!changeSet) {
    throw new ProposalRequestError("change_set_not_found", "LifeOS change set was not found.", 404);
  }
  const after = taskChange(changeSet);
  if (changeSet.undoneAt) {
    return {
      status: "already_undone",
      changeSetId,
      proposalId: changeSet.proposalId,
      undoneAt: changeSet.undoneAt,
      revision: await store.getWorkspaceRevision(),
      summary: `Removed “${after.title}”.`,
    };
  }

  const undoneAt = (options.now ?? (() => new Date()))().toISOString();
  const revision = await store.commitUndo(changeSet, after, undoneAt);
  if (revision === undefined) {
    throw new ProposalRequestError(
      "undo_conflict",
      "This task changed after it was created, so LifeOS will not overwrite the newer state.",
      409,
    );
  }
  return {
    status: "undone",
    changeSetId,
    proposalId: changeSet.proposalId,
    undoneAt,
    revision,
    summary: `Removed “${after.title}”.`,
  };
}

async function requestBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new ProposalRequestError("invalid_command", "Request must contain valid JSON.", 400);
  }
}

function errorResponse(error: unknown): Response | undefined {
  if (error instanceof ProposalRequestError) {
    return json({ code: error.code, error: error.message }, error.status);
  }
  return undefined;
}

export async function handleCreateTaskProposalRequest(
  request: Request,
  store: TaskProposalStore,
  options: { now?: () => Date; createId?: () => string } = {},
): Promise<Response> {
  if (request.method !== "POST") {
    return new Response(null, { status: 405, headers: { allow: "POST", "cache-control": "no-store" } });
  }
  try {
    const parsed = parseRequest(await requestBody(request));
    const record = await createTaskProposal(parsed, store, options);
    return json(record.proposal, 201);
  } catch (error) {
    const response = errorResponse(error);
    if (response) return response;
    throw error;
  }
}

export async function handleApplyTaskProposalRequest(
  request: Request,
  proposalId: string,
  store: TaskProposalStore,
  options: { now?: () => Date; createId?: () => string } = {},
): Promise<Response> {
  if (request.method !== "POST") {
    return new Response(null, { status: 405, headers: { allow: "POST", "cache-control": "no-store" } });
  }
  try {
    return json(await applyTaskProposal(proposalId, store, options));
  } catch (error) {
    const response = errorResponse(error);
    if (response) return response;
    throw error;
  }
}

export async function handleUndoChangeSetRequest(
  request: Request,
  changeSetId: string,
  store: TaskProposalStore,
  options: { now?: () => Date } = {},
): Promise<Response> {
  if (request.method !== "POST") {
    return new Response(null, { status: 405, headers: { allow: "POST", "cache-control": "no-store" } });
  }
  try {
    return json(await undoChangeSet(changeSetId, store, options));
  } catch (error) {
    const response = errorResponse(error);
    if (response) return response;
    throw error;
  }
}
