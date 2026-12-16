import type {
  AppliedChangeSet,
  AtomicLifeOSIntent,
  LifeOSCommand,
} from "@lifeos/commands";
import type { Event, LifeOSSnapshot, Routine, Task, WorkSession } from "@lifeos/core";
import { taskEffortSummary } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import { createManualCommand } from "../lib/commands/life-change-client";
import {
  applyLifeChangeProposal,
  createLifeChangeProposal,
  handleCreateLifeChangeProposalRequest,
  stableStringify,
  undoChangeSet,
  type LifeChangeProposalStore,
  type StoredLifeChangeProposal,
} from "./life-change-proposals";

const RECEIVED_AT = "2026-08-10T12:00:00.000Z";
const APPLIED_AT = "2026-08-10T12:01:00.000Z";
const UNDONE_AT = "2026-08-10T12:02:00.000Z";
const WINDOW = { start: "2026-08-10T13:00:00.000Z", end: "2026-08-10T19:00:00.000Z" };
const TOMORROW = { start: "2026-08-11T13:00:00.000Z", end: "2026-08-11T19:00:00.000Z" };
const RULES = {
  dayStartsAt: "13:00",
  dayEndsAt: "19:00",
  minimumBreakMinutes: 0,
  workingWindows: {},
  timeZone: "UTC",
};

function emptySnapshot(): LifeOSSnapshot {
  return { events: [], tasks: [], routines: [], workSessions: [], schemaVersion: 2 };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function entity(snapshot: LifeOSSnapshot, type: string, id: string) {
  if (type === "event") return snapshot.events.find((item) => item.id === id);
  if (type === "task") return snapshot.tasks.find((item) => item.id === id);
  if (type === "routine") return snapshot.routines.find((item) => item.id === id);
  return snapshot.workSessions.find((item) => item.id === id);
}

function replaceEntity(
  snapshot: LifeOSSnapshot,
  type: string,
  id: string,
  value: Event | Task | Routine | WorkSession | null,
): void {
  const key = type === "workSession" ? "workSessions" : `${type}s` as "events" | "tasks" | "routines";
  const current = snapshot[key] as Array<Event | Task | Routine | WorkSession>;
  (snapshot as unknown as Record<string, unknown>)[key] = value
    ? [...current.filter((item) => item.id !== id), clone(value)]
    : current.filter((item) => item.id !== id);
}

class MemoryProposalStore implements LifeChangeProposalStore {
  snapshot: LifeOSSnapshot;
  revision = 0;
  proposals = new Map<string, StoredLifeChangeProposal>();
  changeSets = new Map<string, AppliedChangeSet>();
  failCommit = false;
  commitCalls = 0;

  constructor(snapshot: LifeOSSnapshot = emptySnapshot()) {
    this.snapshot = clone(snapshot);
  }

  getSnapshot(): LifeOSSnapshot { return clone(this.snapshot); }
  getWorkspaceRevision(): number { return this.revision; }
  getLifeChangeProposal(id: string): StoredLifeChangeProposal | undefined {
    const record = this.proposals.get(id);
    return record ? clone(record) : undefined;
  }
  saveLifeChangeProposal(record: StoredLifeChangeProposal): void {
    this.proposals.set(record.proposal.id, clone(record));
  }
  commitLifeChangeProposal(record: StoredLifeChangeProposal, changeSet: AppliedChangeSet): boolean {
    if (this.failCommit || this.revision !== changeSet.revisionBefore) return false;
    for (const change of changeSet.changes) {
      if (stableStringify(entity(this.snapshot, change.entityType, change.entityId) ?? null) !== stableStringify(change.before)) return false;
    }
    const candidate = clone(this.snapshot);
    for (const change of changeSet.changes) replaceEntity(candidate, change.entityType, change.entityId, change.after);
    this.snapshot = candidate;
    this.proposals.set(record.proposal.id, clone(record));
    this.changeSets.set(changeSet.id, clone(changeSet));
    this.revision = changeSet.revisionAfter;
    this.commitCalls += 1;
    return true;
  }
  getChangeSet(id: string): AppliedChangeSet | undefined {
    const value = this.changeSets.get(id);
    return value ? clone(value) : undefined;
  }
  commitUndo(changeSet: AppliedChangeSet, undoneAt: string): number | undefined {
    for (const change of changeSet.changes) {
      if (stableStringify(entity(this.snapshot, change.entityType, change.entityId) ?? null) !== stableStringify(change.after)) return undefined;
    }
    const candidate = clone(this.snapshot);
    for (const change of [...changeSet.changes].reverse()) replaceEntity(candidate, change.entityType, change.entityId, change.before);
    this.snapshot = candidate;
    this.revision += 1;
    this.changeSets.set(changeSet.id, { ...clone(changeSet), undoneAt });
    const record = this.proposals.get(changeSet.proposalId);
    if (record) this.proposals.set(changeSet.proposalId, { ...record, proposal: { ...record.proposal, status: "undone" } });
    return this.revision;
  }
}

function command(id: string, intent: AtomicLifeOSIntent, source: LifeOSCommand["source"] = {
  clientId: "lifeos-web-form",
  clientKind: "lifeos_ui",
  implementation: "lifeos-web",
}): LifeOSCommand {
  return {
    schemaVersion: 1,
    id,
    receivedAt: RECEIVED_AT,
    input: { modality: "form" },
    source,
    intent,
    interpretation: { summary: `Execute ${intent.kind}.`, extracted: [], missing: [], clarifications: [] },
  };
}

function task(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    estimatedMinutes: 60,
    priority: "normal",
    schedulingType: "flexible",
    completed: false,
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    ...overrides,
  };
}

function session(id: string, taskId: string, overrides: Partial<WorkSession> = {}): WorkSession {
  return {
    id,
    taskId,
    plannedStart: "2026-08-10T13:00:00.000Z",
    plannedEnd: "2026-08-10T14:00:00.000Z",
    status: "planned",
    createdAt: "2026-08-09T00:00:00.000Z",
    updatedAt: "2026-08-09T00:00:00.000Z",
    planFingerprint: "old-plan",
    planningWindow: WINDOW,
    chunk: { index: 0, count: 1, plannedMinutes: 60 },
    schedulerReason: "Existing deterministic placement.",
    provenance: { kind: "scheduler" },
    ...overrides,
  };
}

it("accepts and applies an external Canvas deadline marker", async () => {
  const store = new MemoryProposalStore();
  const input = command("canvas-deadline", {
    kind: "create_event",
    event: {
      title: "Due: Physics — Project",
      start: "2026-12-03T05:59:59.000Z",
      end: "2026-12-03T06:00:59.000Z",
      category: "free",
      schedulingType: "optional",
      notes: "LifeOS Canvas assignment: 5:assignment:12",
    },
  }, { clientId: "lifeos-canvas-bridge", clientKind: "integration", implementation: "canvas-session-mcp" });
  input.input.modality = "external";
  const record = await createLifeChangeProposal({ command: input }, store);
  expect(record.proposal.status).toBe("ready_for_review");
  await applyLifeChangeProposal(record.proposal.id, store);
  expect(store.getSnapshot().events).toMatchObject([{ title: "Due: Physics — Project", category: "free" }]);
});

function fixedEvent(): Event {
  return {
    id: "fixed-event",
    title: "Doctor appointment",
    start: "2026-08-10T14:00:00.000Z",
    end: "2026-08-10T15:00:00.000Z",
    category: "Appointment",
    schedulingType: "fixed",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
  };
}

type LegacyNotificationAction = "start" | "complete" | "skip" | "replan";

function notificationCommand(
  action: LegacyNotificationAction,
  intent: AtomicLifeOSIntent,
  receivedAt = RECEIVED_AT,
): LifeOSCommand {
  const deliveryId = `delivery:${action}`;
  return {
    schemaVersion: 1,
    id: ["notification", deliveryId, receivedAt, action, "target"].join(":"),
    receivedAt,
    input: { modality: "external" },
    source: {
      clientId: "lifeos-pwa-notification",
      clientKind: "integration",
      implementation: "pwa-notification-action",
    },
    intent,
    interpretation: {
      summary: `Handle ${action} from a retired notification fixture.`,
      extracted: [
        { path: "notification.action", value: action },
        { path: "workSession.id", value: "target" },
        { path: "notification.deliveryId", value: deliveryId },
      ],
      missing: [],
      clarifications: [],
    },
  };
}

describe("WorkSession proposal pipeline", () => {
  it("splits a 180-minute task into deterministic 60-minute WorkSessions", async () => {
    const input = command("physics", {
      kind: "create_task",
      task: { title: "Physics", estimatedMinutes: 180, due: "2026-08-10T19:00:00.000Z" },
      schedule: { window: WINDOW, rules: RULES },
    });
    const first = await createLifeChangeProposal({ command: input }, new MemoryProposalStore());
    const second = await createLifeChangeProposal({ command: clone(input) }, new MemoryProposalStore());
    const sessions = first.proposal.mutations.filter((change) => change.entityType === "workSession");

    expect(sessions).toHaveLength(3);
    expect(sessions.map((change) => (change.after as WorkSession).chunk.plannedMinutes)).toEqual([60, 60, 60]);
    expect(stableStringify(second.proposal)).toBe(stableStringify(first.proposal));
  });

  it("uses command ids idempotently and rejects conflicting reuse", async () => {
    const store = new MemoryProposalStore();
    const input = command("same", { kind: "create_task", task: { title: "First" } });
    const first = await createLifeChangeProposal({ command: input }, store);
    expect(await createLifeChangeProposal({ command: clone(input) }, store)).toEqual(first);
    await expect(createLifeChangeProposal({
      command: command("same", { kind: "create_task", task: { title: "Different" } }),
    }, store)).rejects.toMatchObject({ code: "invalid_command" });
  });

  it("asks for duration before scheduling and refuses early application", async () => {
    const store = new MemoryProposalStore();
    const record = await createLifeChangeProposal({
      command: command("missing", { kind: "create_task", task: { title: "Report" }, schedule: { window: WINDOW, rules: RULES } }),
    }, store);
    expect(record.proposal).toMatchObject({
      status: "needs_clarification",
      missing: [{ path: "task.estimatedMinutes", requiredFor: "requested_outcome" }],
    });
    await expect(applyLifeChangeProposal(record.proposal.id, store)).rejects.toMatchObject({ code: "proposal_needs_clarification" });
  });

  it("never overlaps a fixed event or schedules after a hard deadline", async () => {
    const store = new MemoryProposalStore({ ...emptySnapshot(), events: [fixedEvent()] });
    const record = await createLifeChangeProposal({
      command: command("conflict-free", {
        kind: "create_task",
        task: { title: "Work", estimatedMinutes: 120, due: "2026-08-10T17:00:00.000Z" },
        schedule: { window: WINDOW, rules: RULES },
      }),
    }, store);
    const blocks = record.proposal.preview?.schedule.blocks ?? [];
    expect(blocks.every((block) => !(block.start < fixedEvent().end && block.end > fixedEvent().start))).toBe(true);
    expect(blocks.every((block) => block.end <= "2026-08-10T17:00:00.000Z")).toBe(true);
  });

  it("applies all sessions atomically and survives a fresh snapshot read", async () => {
    const store = new MemoryProposalStore();
    const record = await createLifeChangeProposal({
      command: command("atomic", {
        kind: "create_task",
        task: { title: "Physics", estimatedMinutes: 180 },
        schedule: { window: WINDOW, rules: RULES },
      }),
    }, store);
    const before = store.getSnapshot();
    store.failCommit = true;
    await expect(applyLifeChangeProposal(record.proposal.id, store)).rejects.toMatchObject({ code: "stale_proposal" });
    expect(store.getSnapshot()).toEqual(before);

    store.failCommit = false;
    await applyLifeChangeProposal(record.proposal.id, store, { now: () => new Date(APPLIED_AT), createId: () => "atomic-change" });
    const fresh = clone(store.getSnapshot());
    expect(fresh.tasks).toHaveLength(1);
    expect(fresh.workSessions).toHaveLength(3);
    expect(taskEffortSummary(fresh.tasks[0], fresh.workSessions).remainingUnscheduledMinutes).toBe(0);
  });

  it("returns the original apply result on retry without duplicating sessions", async () => {
    const store = new MemoryProposalStore();
    const record = await createLifeChangeProposal({ command: command("once", { kind: "create_task", task: { title: "Once" } }) }, store);
    const first = await applyLifeChangeProposal(record.proposal.id, store, { now: () => new Date(APPLIED_AT), createId: () => "once-change" });
    const second = await applyLifeChangeProposal(record.proposal.id, store, { createId: () => "duplicate" });
    expect(first.status).toBe("applied");
    expect(second).toMatchObject({ status: "already_applied", changeSetId: "once-change" });
    expect(store.commitCalls).toBe(1);
  });

  it("rejects stale multi-session proposals before applying any part", async () => {
    const store = new MemoryProposalStore();
    const record = await createLifeChangeProposal({
      command: command("stale", { kind: "make_room", task: { title: "Physics", estimatedMinutes: 180 }, window: WINDOW, rules: RULES }),
    }, store);
    store.revision = 1;
    await expect(applyLifeChangeProposal(record.proposal.id, store)).rejects.toMatchObject({ code: "stale_proposal" });
    expect(store.getSnapshot()).toEqual(emptySnapshot());
  });

  it("rejects a stale WorkSession operation after the session changed", async () => {
    const store = new MemoryProposalStore({ ...emptySnapshot(), tasks: [task("work")], workSessions: [session("target", "work")] });
    const record = await createLifeChangeProposal({
      command: command("stale-session", { kind: "skip_work_session", workSessionId: "target" }),
    }, store);
    store.snapshot.workSessions[0] = { ...store.snapshot.workSessions[0], status: "in_progress" };
    await expect(applyLifeChangeProposal(record.proposal.id, store)).rejects.toMatchObject({ code: "stale_proposal" });
    expect(store.getSnapshot().workSessions[0].status).toBe("in_progress");
  });

  it("subtracts completed actual effort and does not double-count planned effort", async () => {
    const existingTask = task("physics", { estimatedMinutes: 180 });
    const completed = session("done", "physics", {
      status: "completed",
      actual: { startedAt: "2026-08-09T13:00:00.000Z", completedAt: "2026-08-09T14:00:00.000Z", actualMinutes: 60 },
    });
    const planned = session("future", "physics", { plannedStart: "2026-08-11T13:00:00.000Z", plannedEnd: "2026-08-11T14:00:00.000Z" });
    const store = new MemoryProposalStore({ ...emptySnapshot(), tasks: [existingTask], workSessions: [completed, planned] });
    const record = await createLifeChangeProposal({
      command: command("remaining", { kind: "replan_schedule", window: WINDOW, rules: RULES }),
    }, store);
    const created = record.proposal.mutations.filter((change) => change.entityType === "workSession" && change.before === null);
    expect(created).toHaveLength(1);
    expect((created[0].after as WorkSession).chunk.plannedMinutes).toBe(60);
  });

  it("never moves completed or in-progress sessions during bounded replanning", async () => {
    const existingTask = task("work", { estimatedMinutes: 120 });
    const completed = session("done", "work", { status: "completed", actual: { actualMinutes: 60, completedAt: RECEIVED_AT } });
    const active = session("active", "work", { status: "in_progress", actual: { startedAt: RECEIVED_AT } });
    const store = new MemoryProposalStore({ ...emptySnapshot(), tasks: [existingTask], workSessions: [completed, active] });
    const record = await createLifeChangeProposal({ command: command("immutable", { kind: "replan_schedule", window: WINDOW, rules: RULES }) }, store);
    expect(record.proposal.mutations.some((change) => change.entityId === "done" || change.entityId === "active")).toBe(false);
  });

  it("does not churn planned sessions on unrelated days", async () => {
    const tomorrow = session("tomorrow", "work", { plannedStart: "2026-08-11T13:00:00.000Z", plannedEnd: "2026-08-11T14:00:00.000Z" });
    const store = new MemoryProposalStore({ ...emptySnapshot(), tasks: [task("work")], workSessions: [tomorrow] });
    const record = await createLifeChangeProposal({ command: command("bounded", { kind: "replan_schedule", window: WINDOW, rules: RULES }) }, store);
    expect(record.proposal.mutations.some((change) => change.entityId === tomorrow.id)).toBe(false);
    expect(store.getSnapshot().workSessions[0]).toEqual(tomorrow);
  });

  it("clears a requested period by moving only overlapping planned WorkSessions", async () => {
    const protectedWindow = { start: "2026-08-10T16:00:00.000Z", end: "2026-08-10T19:00:00.000Z" };
    const target = session("target", "work", {
      plannedStart: "2026-08-10T17:00:00.000Z",
      plannedEnd: "2026-08-10T18:00:00.000Z",
    });
    const unrelatedTask = task("unrelated");
    const unrelated = session("unrelated-session", unrelatedTask.id, {
      plannedStart: "2026-08-11T13:00:00.000Z",
      plannedEnd: "2026-08-11T14:00:00.000Z",
    });
    const store = new MemoryProposalStore({
      ...emptySnapshot(),
      tasks: [task("work"), unrelatedTask],
      workSessions: [target, unrelated],
    });
    const record = await createLifeChangeProposal({
      command: command("clear-night", {
        kind: "clear_schedule_window",
        protectedWindow,
        window: { start: WINDOW.start, end: TOMORROW.end },
        rules: RULES,
      }),
    }, store);
    const changed = record.proposal.mutations.find((change) => change.entityId === target.id);
    expect(changed).toBeDefined();
    expect(record.proposal.mutations.some((change) => change.entityId === unrelated.id)).toBe(false);
    const moved = changed?.after as WorkSession;
    expect(Date.parse(moved.plannedEnd) <= Date.parse(protectedWindow.start) || Date.parse(moved.plannedStart) >= Date.parse(protectedWindow.end)).toBe(true);
    expect(record.proposal.risk).toMatchObject({ level: "schedule_impacting", confirmation: "required" });
    expect(record.proposal.mutations.some((change) => change.entityType === "event")).toBe(false);
  });

  it("returns a structured no-change result when a protected period cannot be cleared", async () => {
    const protectedWindow = { start: "2026-08-10T16:00:00.000Z", end: "2026-08-10T19:00:00.000Z" };
    const target = session("target", "work", {
      plannedStart: "2026-08-10T17:00:00.000Z",
      plannedEnd: "2026-08-10T18:00:00.000Z",
    });
    const store = new MemoryProposalStore({ ...emptySnapshot(), tasks: [task("work")], workSessions: [target] });
    const record = await createLifeChangeProposal({
      command: command("clear-impossible", {
        kind: "clear_schedule_window",
        protectedWindow,
        window: protectedWindow,
        rules: RULES,
      }),
    }, store);
    expect(record.proposal.mutations).toEqual([]);
    expect(record.proposal.preview?.schedule.unscheduled).toEqual([
      expect.objectContaining({ entityId: "work", reason: "insufficient_capacity" }),
    ]);
  });

  it("Skip preserves history and returns its effort to scheduling demand", async () => {
    const planned = session("today", "work");
    const store = new MemoryProposalStore({ ...emptySnapshot(), tasks: [task("work")], workSessions: [planned] });
    const skip = await createLifeChangeProposal({ command: command("skip", { kind: "skip_work_session", workSessionId: planned.id }) }, store);
    await applyLifeChangeProposal(skip.proposal.id, store, { createId: () => "skip-change" });
    expect(store.getSnapshot().workSessions[0].status).toBe("skipped");

    const replan = await createLifeChangeProposal({ command: command("replace-skip", { kind: "replan_schedule", window: TOMORROW, rules: RULES }) }, store);
    expect(replan.proposal.mutations.some((change) => change.entityType === "workSession" && change.before === null)).toBe(true);
  });

  it("Defer moves a planned WorkSession into a valid later window", async () => {
    const planned = session("today", "work");
    const store = new MemoryProposalStore({ ...emptySnapshot(), tasks: [task("work")], workSessions: [planned] });
    const record = await createLifeChangeProposal({
      command: command("defer", { kind: "defer_work_session", workSessionId: planned.id, window: TOMORROW, rules: RULES }),
    }, store);
    const changed = record.proposal.mutations.find((change) => change.entityId === planned.id);
    expect((changed?.after as WorkSession).plannedStart.startsWith("2026-08-11")).toBe(true);
    expect((changed?.after as WorkSession).provenance.kind).toBe("defer");
  });

  it("Defer respects an exact user-requested not-before time inside the target window", async () => {
    const planned = session("today", "work");
    const store = new MemoryProposalStore({ ...emptySnapshot(), tasks: [task("work")], workSessions: [planned] });
    const notBefore = "2026-08-11T18:00:00.000Z";
    const record = await createLifeChangeProposal({
      command: command("defer-after-six", {
        kind: "defer_work_session",
        workSessionId: planned.id,
        window: TOMORROW,
        notBefore,
        rules: RULES,
      }),
    }, store);
    const changed = record.proposal.mutations.find((change) => change.entityId === planned.id);
    expect(Date.parse((changed?.after as WorkSession).plannedStart)).toBeGreaterThanOrEqual(Date.parse(notBefore));
  });

  it("returns a structured unscheduled reason when Defer is impossible", async () => {
    const planned = session("today", "work");
    const blocking: Event = { ...fixedEvent(), start: TOMORROW.start, end: TOMORROW.end };
    const store = new MemoryProposalStore({ ...emptySnapshot(), events: [blocking], tasks: [task("work")], workSessions: [planned] });
    const record = await createLifeChangeProposal({
      command: command("defer-impossible", { kind: "defer_work_session", workSessionId: planned.id, window: TOMORROW, rules: RULES }),
    }, store);
    expect(record.proposal.preview?.schedule.unscheduled).toEqual([
      expect.objectContaining({ entityId: "work", reason: "insufficient_capacity" }),
    ]);
    expect(record.proposal.mutations).toEqual([]);
  });

  it("completing a Task atomically cancels its future planned sessions", async () => {
    const planned = session("future", "work");
    const store = new MemoryProposalStore({ ...emptySnapshot(), tasks: [task("work")], workSessions: [planned] });
    const record = await createLifeChangeProposal({
      command: command("complete-task", { kind: "set_task_status", taskId: "work", status: "completed" }),
    }, store);
    expect(record.proposal.mutations.map((change) => change.entityType).sort()).toEqual(["task", "workSession"]);
    await applyLifeChangeProposal(record.proposal.id, store, { createId: () => "complete-task-change" });
    expect(store.getSnapshot().tasks[0].completed).toBe(true);
    expect(store.getSnapshot().workSessions[0].status).toBe("cancelled");
  });

  it("records session start and completion without overwriting planned timing", async () => {
    const planned = session("execute", "work");
    const store = new MemoryProposalStore({ ...emptySnapshot(), tasks: [task("work")], workSessions: [planned] });
    const start = await createLifeChangeProposal({ command: command("start", { kind: "start_work_session", workSessionId: planned.id }) }, store);
    await applyLifeChangeProposal(start.proposal.id, store, { createId: () => "start-change" });
    const complete = await createLifeChangeProposal({
      command: { ...command("complete", { kind: "complete_work_session", workSessionId: planned.id }), receivedAt: "2026-08-10T12:45:00.000Z" },
    }, store);
    await applyLifeChangeProposal(complete.proposal.id, store, { createId: () => "complete-change" });
    expect(store.getSnapshot().workSessions[0]).toMatchObject({
      status: "completed",
      plannedStart: planned.plannedStart,
      plannedEnd: planned.plannedEnd,
      actual: { startedAt: RECEIVED_AT, completedAt: "2026-08-10T12:45:00.000Z", actualMinutes: 45 },
    });
  });

  it.each([
    ["start", "planned", "in_progress"],
    ["complete", "in_progress", "completed"],
    ["skip", "planned", "skipped"],
  ] as const)("applies and exactly undoes notification %s through the proposal pipeline", async (action, beforeStatus, afterStatus) => {
    const beforeSession = session("target", "work", {
      status: beforeStatus,
      ...(beforeStatus === "in_progress" ? { actual: { startedAt: "2026-08-10T11:30:00.000Z" } } : {}),
    });
    const before = { ...emptySnapshot(), tasks: [task("work")], workSessions: [beforeSession] };
    const store = new MemoryProposalStore(before);
    const intent: AtomicLifeOSIntent = action === "start"
      ? { kind: "start_work_session", workSessionId: "target" }
      : action === "complete"
        ? { kind: "complete_work_session", workSessionId: "target" }
        : { kind: "skip_work_session", workSessionId: "target" };
    const record = await createLifeChangeProposal({ command: notificationCommand(action, intent) }, store);
    const applied = await applyLifeChangeProposal(record.proposal.id, store, { createId: () => `notification-${action}-change` });
    expect(store.getSnapshot().workSessions[0].status).toBe(afterStatus);
    await undoChangeSet(applied.changeSetId, store, { now: () => new Date(UNDONE_AT) });
    expect(store.getSnapshot()).toEqual(before);
  });

  it("deduplicates an identical notification action command and application", async () => {
    const store = new MemoryProposalStore({ ...emptySnapshot(), tasks: [task("work")], workSessions: [session("target", "work")] });
    const input = notificationCommand("start", { kind: "start_work_session", workSessionId: "target" });
    const first = await createLifeChangeProposal({ command: input }, store);
    const duplicate = await createLifeChangeProposal({ command: input }, store);
    expect(duplicate).toEqual(first);
    const applied = await applyLifeChangeProposal(first.proposal.id, store, { createId: () => "notification-once" });
    const appliedAgain = await applyLifeChangeProposal(duplicate.proposal.id, store);
    expect(appliedAgain).toMatchObject({ status: "already_applied", changeSetId: applied.changeSetId });
    expect(store.commitCalls).toBe(1);
  });

  it("deduplicates the same notification action across devices while preserving its first timestamp", async () => {
    const store = new MemoryProposalStore({ ...emptySnapshot(), tasks: [task("work")], workSessions: [session("target", "work")] });
    const firstInput = notificationCommand("start", { kind: "start_work_session", workSessionId: "target" });
    const secondInput = { ...firstInput, receivedAt: "2026-08-10T12:00:05.000Z" };

    const first = await createLifeChangeProposal({ command: firstInput }, store);
    const duplicate = await createLifeChangeProposal({ command: secondInput }, store);

    expect(duplicate).toEqual(first);
    expect(duplicate.command.receivedAt).toBe(RECEIVED_AT);
  });

  it("deduplicates notification replan clicks across a day boundary", async () => {
    const store = new MemoryProposalStore({ ...emptySnapshot(), tasks: [task("work")], workSessions: [session("target", "work")] });
    const firstInput = notificationCommand("replan", { kind: "replan_schedule", window: WINDOW, rules: RULES });
    const secondInput: LifeOSCommand = {
      ...firstInput,
      receivedAt: "2026-08-11T00:05:00.000Z",
      intent: {
        kind: "replan_schedule",
        window: { start: "2026-08-11T00:05:00.000Z", end: "2026-08-11T19:00:00.000Z" },
        rules: { ...RULES, dayStartsAt: "00:05" },
      },
    };

    const first = await createLifeChangeProposal({ command: firstInput }, store);
    const duplicate = await createLifeChangeProposal({ command: secondInput }, store);

    expect(duplicate).toEqual(first);
  });

  it("allows a newly issued notification action after exact Undo", async () => {
    const store = new MemoryProposalStore({ ...emptySnapshot(), tasks: [task("work")], workSessions: [session("target", "work")] });
    const first = await createLifeChangeProposal({
      command: notificationCommand("start", { kind: "start_work_session", workSessionId: "target" }),
    }, store);
    const applied = await applyLifeChangeProposal(first.proposal.id, store, { createId: () => "first-notification-action" });
    await undoChangeSet(applied.changeSetId, store, { now: () => new Date(UNDONE_AT) });

    const second = await createLifeChangeProposal({
      command: notificationCommand(
        "start",
        { kind: "start_work_session", workSessionId: "target" },
        "2026-08-10T12:03:00.000Z",
      ),
    }, store);
    await applyLifeChangeProposal(second.proposal.id, store, { createId: () => "second-notification-action" });

    expect(second.proposal.id).not.toBe(first.proposal.id);
    expect(store.getSnapshot().workSessions[0].status).toBe("in_progress");
    expect(store.commitCalls).toBe(2);
  });

  it("rejects a notification action that is invalid for authoritative state", async () => {
    const completed = session("target", "work", { status: "completed", actual: { completedAt: RECEIVED_AT, actualMinutes: 60 } });
    const store = new MemoryProposalStore({ ...emptySnapshot(), tasks: [task("work")], workSessions: [completed] });
    await expect(createLifeChangeProposal({
      command: notificationCommand("start", { kind: "start_work_session", workSessionId: "target" }),
    }, store)).rejects.toThrow("A completed work session cannot be started.");
    expect(store.getSnapshot().workSessions[0]).toEqual(completed);
  });

  it("exact Undo restores a multi-session schedule byte-for-byte", async () => {
    const store = new MemoryProposalStore();
    const before = store.getSnapshot();
    const record = await createLifeChangeProposal({
      command: command("undo-sessions", { kind: "make_room", task: { title: "Physics", estimatedMinutes: 180 }, window: WINDOW, rules: RULES }),
    }, store);
    const applied = await applyLifeChangeProposal(record.proposal.id, store, { createId: () => "undo-change" });
    await undoChangeSet(applied.changeSetId, store, { now: () => new Date(UNDONE_AT) });
    expect(store.getSnapshot()).toEqual(before);
  });

  it("refuses exact Undo after a conflicting later WorkSession mutation", async () => {
    const store = new MemoryProposalStore({ ...emptySnapshot(), tasks: [task("work")], workSessions: [session("target", "work")] });
    const record = await createLifeChangeProposal({ command: command("skip-conflict", { kind: "skip_work_session", workSessionId: "target" }) }, store);
    const applied = await applyLifeChangeProposal(record.proposal.id, store, { createId: () => "skip-conflict-change" });
    store.snapshot.workSessions[0].statusReason = "Edited later";
    await expect(undoChangeSet(applied.changeSetId, store)).rejects.toMatchObject({ code: "undo_conflict" });
  });

  it("cancels stale planned sessions atomically when a fixed event changes", async () => {
    const planned = session("affected", "work");
    const unrelated = session("unrelated", "work", {
      plannedStart: "2026-08-11T13:00:00.000Z",
      plannedEnd: "2026-08-11T14:00:00.000Z",
    });
    const store = new MemoryProposalStore({
      ...emptySnapshot(),
      tasks: [task("work")],
      workSessions: [planned, unrelated],
    });
    const record = await createLifeChangeProposal({
      command: command("new-event", { kind: "create_event", event: {
        title: "Meeting",
        start: "2026-08-10T13:30:00.000Z",
        end: "2026-08-10T14:30:00.000Z",
      } }),
    }, store);
    expect(record.proposal.mutations.map((change) => change.entityType).sort()).toEqual(["event", "workSession"]);
    const invalidated = record.proposal.mutations.find((change) => change.entityType === "workSession");
    expect(invalidated?.entityId).toBe("affected");
    expect((invalidated?.after as WorkSession).status).toBe("cancelled");
    expect(record.proposal.mutations.some((change) => change.entityId === "unrelated")).toBe(false);
  });

  it("keeps provider-specific model names out of the serialized protocol", async () => {
    const store = new MemoryProposalStore();
    const record = await createLifeChangeProposal({
      command: command("neutral", { kind: "create_task", task: { title: "Neutral" } }, {
        clientId: "future-client",
        clientKind: "remote_interpreter",
        implementation: "replaceable-adapter",
      }),
    }, store);
    expect(JSON.stringify(record.proposal)).not.toMatch(/openai|anthropic|ollama|hermes/i);
    expect(store.getSnapshot()).toEqual(emptySnapshot());
  });
});

describe("schedule one existing task", () => {
  it("reserves full remaining effort around committed routines without creating other routine work", async () => {
    const snapshot = emptySnapshot();
    snapshot.tasks = [task("target", { due: "2026-08-12T19:00:00Z" })];
    const protectedRoutine: Routine = { id: "routine", title: "Reserved routine", active: true, daysOfWeek: [1], estimatedMinutes: 60, preferredWindow: { start: "13:00", end: "14:00" }, schedulingType: "fixed", createdAt: RECEIVED_AT, updatedAt: RECEIVED_AT, planned: [{ blockId: "reserved", start: "2026-08-10T13:00:00Z", end: "2026-08-10T14:00:00Z", planFingerprint: "existing", appliedAt: RECEIVED_AT }] };
    snapshot.routines = [protectedRoutine];
    const store = new MemoryProposalStore(snapshot);
    const { proposal } = await createLifeChangeProposal({ command: command("full-reservation", { kind: "schedule_task", taskId: "target", window: WINDOW, rules: RULES }) }, store);
    const blocks = proposal.preview!.schedule.blocks;
    expect(blocks.reduce((sum, block) => sum + (Date.parse(block.end) - Date.parse(block.start)) / 60_000, 0)).toBe(60);
    expect(blocks.every(block => Date.parse(block.start) >= Date.parse("2026-08-10T14:00:00Z"))).toBe(true);
    await applyLifeChangeProposal(proposal.id, store);
    expect(store.snapshot.routines).toEqual(snapshot.routines);
  });
  it("reserves time under the original identity without changing other tasks, sessions or events", async () => {
    const snapshot = emptySnapshot();
    snapshot.tasks = [task("target"), task("unrelated")];
    snapshot.events = [fixedEvent()];
    snapshot.workSessions = [session("other", "unrelated")];
    const store = new MemoryProposalStore(snapshot);
    const record = await createLifeChangeProposal({ command: command("reserve-existing", { kind: "schedule_task", taskId: "target", window: WINDOW, rules: RULES }) }, store);
    const proposal = record.proposal;
    expect(proposal.status).toBe("ready_for_review");
    expect(proposal.preview?.schedule.blocks.length).toBeGreaterThan(0);
    expect(proposal.mutations.every(change => change.entityType === "workSession" && (change.after as WorkSession).taskId === "target")).toBe(true);
    await applyLifeChangeProposal(proposal.id, store, { now: () => new Date(APPLIED_AT) });
    expect(store.snapshot.tasks).toEqual(snapshot.tasks);
    expect(store.snapshot.events).toEqual(snapshot.events);
    expect(store.snapshot.workSessions.find(item => item.id === "other")).toEqual(snapshot.workSessions[0]);
    const retry = await createLifeChangeProposal({ command: command("reserve-again", { kind: "schedule_task", taskId: "target", window: WINDOW, rules: RULES }) }, store);
    expect(retry.proposal.preview?.schedule.blocks).toHaveLength(0);
  });
  it("reserves time for a task kept on another list, without copying that task here", async () => {
    const stale = task("shared", { estimatedMinutes: 30 });
    for (const tasks of [[], [stale]]) {
      const store = new MemoryProposalStore({ ...emptySnapshot(), tasks });
      const { proposal } = await createLifeChangeProposal({
        command: command("shared-list", {
          kind: "schedule_task", taskId: "shared", window: WINDOW, rules: RULES,
          task: { title: "Shared essay ".repeat(30), estimatedMinutes: 90, priority: "high" },
        }),
      }, store);
      const blocks = proposal.preview!.schedule.blocks;
      expect(blocks.reduce((sum, block) => sum + (Date.parse(block.end) - Date.parse(block.start)) / 60_000, 0)).toBe(90);
      await applyLifeChangeProposal(proposal.id, store);
      expect(store.getSnapshot().tasks).toEqual(tasks);
      expect(store.getSnapshot().workSessions.every((item) => item.taskId === "shared")).toBe(true);
    }
  });
  it("asks for an estimate and rejects completed tasks", async () => {
    const snapshot = emptySnapshot(); snapshot.tasks = [task("no-estimate", { estimatedMinutes: undefined }), task("done", { completed: true })];
    const store = new MemoryProposalStore(snapshot);
    const missing = await createLifeChangeProposal({ command: command("needs-duration", { kind: "schedule_task", taskId: "no-estimate", window: WINDOW, rules: RULES }) }, store);
    expect(missing.proposal.status).toBe("needs_clarification");
    await expect(createLifeChangeProposal({ command: command("already-done", { kind: "schedule_task", taskId: "done", window: WINDOW, rules: RULES }) }, store)).rejects.toThrow("Reopen this task");
  });
});

describe("routine form fields", () => {
  const routineInput = {
    title: "Gym",
    active: true,
    daysOfWeek: [1, 3, 5],
    preferredWindow: { start: "17:00", end: "19:00" },
    estimatedMinutes: 60,
    schedulingType: "flexible" as const,
    adaptive: { timesPerWeek: 2, preferredDays: [1], avoidDays: [5], recoveryHours: 48 },
  };

  it("saves Smart weekly placement when a routine is created and edited", async () => {
    const store = new MemoryProposalStore();
    const created = await createLifeChangeProposal({ command: command("routine-new", { kind: "create_routine", routine: routineInput }) }, store);
    await applyLifeChangeProposal(created.proposal.id, store);
    const saved = store.getSnapshot().routines[0];
    expect(saved.adaptive).toEqual(routineInput.adaptive);

    const edited = await createLifeChangeProposal({
      command: command("routine-edit", { kind: "update_routine", routineId: saved.id, patch: { ...routineInput, title: "Gym session" } }),
    }, store);
    await applyLifeChangeProposal(edited.proposal.id, store);
    expect(store.getSnapshot().routines[0]).toMatchObject({ title: "Gym session", adaptive: routineInput.adaptive });
  });

  async function saveForm(store: MemoryProposalStore, intent: AtomicLifeOSIntent): Promise<void> {
    const response = await handleCreateLifeChangeProposalRequest(new Request("https://lifeos.internal/commands/proposals", {
      method: "POST",
      body: JSON.stringify({ command: createManualCommand(intent, "Save the form.") }),
    }), store);
    expect(response.status).toBe(201);
    await applyLifeChangeProposal((await response.json() as { id: string }).id, store);
  }

  it("clears routine notes and Smart weekly placement that the form left empty", async () => {
    const store = new MemoryProposalStore({
      ...emptySnapshot(),
      routines: [{ ...routineInput, id: "gym", notes: "Bring a towel", createdAt: RECEIVED_AT, updatedAt: RECEIVED_AT }],
    });
    await saveForm(store, {
      kind: "update_routine",
      routineId: "gym",
      patch: { ...routineInput, adaptive: undefined, notes: undefined },
    });
    const saved = store.getSnapshot().routines[0];
    expect(saved.title).toBe("Gym");
    expect(saved.notes).toBeUndefined();
    expect(saved.adaptive).toBeUndefined();
  });

  it("clears an emptied task date and estimate and a removed event repeat, and keeps fields the patch omits", async () => {
    const store = new MemoryProposalStore({
      ...emptySnapshot(),
      tasks: [task("report", { due: WINDOW.end, notes: "Keep me" })],
      events: [{ ...fixedEvent(), recurrence: { frequency: "weekly", interval: 1 } }],
    });
    await saveForm(store, { kind: "update_task", taskId: "report", patch: { title: "Report", due: undefined, estimatedMinutes: undefined } });
    await saveForm(store, { kind: "update_event", eventId: "fixed-event", patch: { title: "Doctor", recurrence: undefined } });
    const { tasks: [savedTask], events: [savedEvent] } = store.getSnapshot();
    expect(savedTask).toMatchObject({ title: "Report", notes: "Keep me" });
    expect(savedTask.due).toBeUndefined();
    expect(savedTask.estimatedMinutes).toBeUndefined();
    expect(savedEvent).toMatchObject({ title: "Doctor", start: fixedEvent().start });
    expect(savedEvent.recurrence).toBeUndefined();
  });
});

describe("queued command retries", () => {
  const post = (body: unknown) => new Request("https://lifeos.internal/commands/proposals", { method: "POST", body: JSON.stringify(body) });
  const gym: Routine = {
    id: "gym", title: "Gym", active: true, daysOfWeek: [1], estimatedMinutes: 60,
    preferredWindow: { start: "17:00", end: "19:00" }, schedulingType: "flexible",
    createdAt: RECEIVED_AT, updatedAt: RECEIVED_AT,
  };
  const pause = command("pause-gym", { kind: "set_routine_active", routineId: "gym", active: false });

  it("accepts the same command again after the first response was lost", async () => {
    const store = new MemoryProposalStore({ ...emptySnapshot(), routines: [gym] });
    const first = await (await handleCreateLifeChangeProposalRequest(post({ command: pause }), store)).json() as { id: string };
    await applyLifeChangeProposal(first.id, store);

    const retry = await handleCreateLifeChangeProposalRequest(post({ command: pause }), store);
    expect(retry.status).toBe(201);
    await expect(applyLifeChangeProposal(first.id, store)).resolves.toMatchObject({ status: "already_applied" });
    expect(store.commitCalls).toBe(1);
  });

  it("applies a retried command against the workspace as it is now", async () => {
    const store = new MemoryProposalStore({ ...emptySnapshot(), routines: [gym] });
    const unsent = await createLifeChangeProposal({ command: pause }, store);
    const other = await createLifeChangeProposal({ command: command("other", { kind: "create_task", task: { title: "Other" } }) }, store);
    await applyLifeChangeProposal(other.proposal.id, store);

    const retry = await createLifeChangeProposal({ command: clone(pause) }, store);
    expect(retry.proposal.id).toBe(unsent.proposal.id);
    await expect(applyLifeChangeProposal(retry.proposal.id, store)).resolves.toMatchObject({ status: "applied" });
    expect(store.getSnapshot().routines[0].active).toBe(false);
  });
});

it("does not let a Canvas deadline marker cancel or block reserved work", async () => {
  const marker = { title: "Due: Physics — Project", start: "2026-08-10T13:30:00.000Z", end: "2026-08-10T13:31:00.000Z", category: "free", schedulingType: "optional" as const };
  const store = new MemoryProposalStore({ ...emptySnapshot(), tasks: [task("work"), task("essay")], workSessions: [session("reserved", "work")] });
  const added = await createLifeChangeProposal({ command: command("marker", { kind: "create_event", event: marker }) }, store);
  await applyLifeChangeProposal(added.proposal.id, store);
  expect(store.getSnapshot().workSessions[0].status).toBe("planned");

  store.snapshot.workSessions = [];
  const { proposal } = await createLifeChangeProposal({ command: command("around-marker", { kind: "schedule_task", taskId: "essay", window: WINDOW, rules: RULES }) }, store);
  expect(proposal.preview?.schedule.blocks).toMatchObject([{ start: WINDOW.start }]);
});

describe("finding time from now on", () => {
  const CHICAGO = { dayStartsAt: "07:00", dayEndsAt: "22:00", timeZone: "America/Chicago" };
  // Local midnight to midnight, as the app sends it; the request is made at 3:02:11 PM.
  const TODAY = { start: "2026-08-10T05:00:00.000Z", end: "2026-08-11T05:00:00.000Z" };
  const NOW = "2026-08-10T20:02:11.000Z";

  it.each([
    ["an existing task", { kind: "schedule_task", taskId: "essay", window: TODAY, rules: CHICAGO }],
    ["a new task", { kind: "create_task", task: { title: "Essay", estimatedMinutes: 60 }, schedule: { window: TODAY, rules: CHICAGO } }],
  ] as [string, AtomicLifeOSIntent][])("never reserves time that has already passed today for %s", async (_label, intent) => {
    const store = new MemoryProposalStore({ ...emptySnapshot(), tasks: [task("essay")] });
    const { proposal } = await createLifeChangeProposal({ command: { ...command("today", intent), receivedAt: NOW } }, store);
    expect(proposal.preview?.schedule.blocks.map((block) => block.start)).toEqual(["2026-08-10T20:05:00.000Z"]);
  });

  it("reserves new time for a task whose planned session was missed", async () => {
    const missed = session("missed", "essay", { plannedStart: "2026-08-09T15:00:00.000Z", plannedEnd: "2026-08-09T16:00:00.000Z" });
    const store = new MemoryProposalStore({ ...emptySnapshot(), tasks: [task("essay")], workSessions: [missed] });
    const { proposal } = await createLifeChangeProposal({
      command: { ...command("missed", { kind: "schedule_task", taskId: "essay", window: TODAY, rules: CHICAGO }), receivedAt: NOW },
    }, store);
    expect(proposal.preview?.schedule.blocks).toHaveLength(1);
    await applyLifeChangeProposal(proposal.id, store);
    expect(store.getSnapshot().workSessions).toMatchObject([{ id: "missed", status: "planned", plannedStart: "2026-08-10T20:05:00.000Z" }]);
  });

  it("still lets a task be added when the chosen day is already over", async () => {
    const store = new MemoryProposalStore();
    const { proposal } = await createLifeChangeProposal({
      command: {
        ...command("late", { kind: "create_task", task: { title: "Essay", estimatedMinutes: 60 }, schedule: { window: TODAY, rules: CHICAGO } }),
        receivedAt: "2026-08-12T20:00:00.000Z",
      },
    }, store);
    expect(proposal.status).toBe("ready_for_review");
    expect(proposal.preview?.schedule).toMatchObject({ blocks: [], unscheduled: [{ reason: "no_planning_window" }] });
    await applyLifeChangeProposal(proposal.id, store);
    expect(store.getSnapshot()).toMatchObject({ tasks: [{ title: "Essay" }], workSessions: [] });
  });
});
