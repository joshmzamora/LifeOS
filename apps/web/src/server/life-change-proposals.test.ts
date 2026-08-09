import type {
  AppliedChangeSet,
  AtomicLifeOSIntent,
  LifeOSCommand,
} from "@lifeos/commands";
import type { Event, LifeOSSnapshot, Task } from "@lifeos/core";
import { describe, expect, it } from "vitest";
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
const WINDOW = {
  start: "2026-08-10T13:00:00.000Z",
  end: "2026-08-10T18:00:00.000Z",
};
const RULES = {
  dayStartsAt: "13:00",
  dayEndsAt: "18:00",
  minimumBreakMinutes: 0,
  workingWindows: {},
  timeZone: "UTC",
};

function emptySnapshot(): LifeOSSnapshot {
  return { events: [], tasks: [], routines: [], schemaVersion: 1 };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function entity(snapshot: LifeOSSnapshot, type: "event" | "task" | "routine", id: string) {
  if (type === "event") return snapshot.events.find((item) => item.id === id);
  if (type === "task") return snapshot.tasks.find((item) => item.id === id);
  return snapshot.routines.find((item) => item.id === id);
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

  getSnapshot(): LifeOSSnapshot {
    return clone(this.snapshot);
  }

  getWorkspaceRevision(): number {
    return this.revision;
  }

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
      const current = entity(this.snapshot, change.entityType, change.entityId) ?? null;
      if (stableStringify(current) !== stableStringify(change.before)) return false;
    }
    const candidate = clone(this.snapshot);
    for (const change of changeSet.changes) {
      const key = `${change.entityType}s` as "events" | "tasks" | "routines";
      const current = candidate[key] as Array<Event | Task>;
      const next = change.after
        ? [...current.filter((item) => item.id !== change.entityId), clone(change.after)]
        : current.filter((item) => item.id !== change.entityId);
      (candidate as unknown as Record<string, unknown>)[key] = next;
    }
    this.snapshot = candidate;
    this.proposals.set(record.proposal.id, clone(record));
    this.changeSets.set(changeSet.id, clone(changeSet));
    this.revision = changeSet.revisionAfter;
    this.commitCalls += 1;
    return true;
  }

  getChangeSet(id: string): AppliedChangeSet | undefined {
    const result = this.changeSets.get(id);
    return result ? clone(result) : undefined;
  }

  commitUndo(changeSet: AppliedChangeSet, undoneAt: string): number | undefined {
    for (const change of changeSet.changes) {
      const current = entity(this.snapshot, change.entityType, change.entityId) ?? null;
      if (stableStringify(current) !== stableStringify(change.after)) return undefined;
    }
    const candidate = clone(this.snapshot);
    for (const change of [...changeSet.changes].reverse()) {
      const key = `${change.entityType}s` as "events" | "tasks" | "routines";
      const current = candidate[key] as Array<Event | Task>;
      const next = change.before
        ? [...current.filter((item) => item.id !== change.entityId), clone(change.before)]
        : current.filter((item) => item.id !== change.entityId);
      (candidate as unknown as Record<string, unknown>)[key] = next;
    }
    this.snapshot = candidate;
    this.revision += 1;
    this.changeSets.set(changeSet.id, { ...clone(changeSet), undoneAt });
    const record = this.proposals.get(changeSet.proposalId);
    if (record) {
      this.proposals.set(changeSet.proposalId, {
        ...record,
        proposal: { ...record.proposal, status: "undone" },
      });
    }
    return this.revision;
  }
}

function command(
  id: string,
  intent: AtomicLifeOSIntent,
  source: LifeOSCommand["source"] = {
    clientId: "lifeos-web-form",
    clientKind: "lifeos_ui",
    implementation: "lifeos-web",
  },
): LifeOSCommand {
  return {
    schemaVersion: 1,
    id,
    receivedAt: RECEIVED_AT,
    input: { modality: "form" },
    source,
    intent,
    interpretation: {
      summary: `Execute ${intent.kind}.`,
      extracted: [],
      missing: [],
      clarifications: [],
    },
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

function fixedEvent(id = "fixed-event"): Event {
  return {
    id,
    title: "Doctor appointment",
    start: "2026-08-10T14:00:00.000Z",
    end: "2026-08-10T15:00:00.000Z",
    category: "Appointment",
    schedulingType: "fixed",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
  };
}

function planned(blockId: string, start = "2026-08-10T13:00:00.000Z", end = "2026-08-10T14:00:00.000Z") {
  return {
    blockId,
    start,
    end,
    planFingerprint: `plan-${blockId}`,
    appliedAt: "2026-08-09T00:00:00.000Z",
  };
}

describe("universal LifeOS proposal protocol", () => {
  it("returns the saved proposal when the exact command is retried", async () => {
    const store = new MemoryProposalStore();
    const input = command("retry-command", {
      kind: "create_task",
      task: { title: "Safety report", estimatedMinutes: 60 },
    });

    const first = await createLifeChangeProposal({ command: input }, store);
    const second = await createLifeChangeProposal({ command: clone(input) }, store);

    expect(second).toEqual(first);
    expect(store.proposals).toHaveLength(1);
  });

  it("produces an identical proposal for identical command and state", async () => {
    const input = command("same-command", {
      kind: "create_task",
      task: { title: "Safety report", estimatedMinutes: 60 },
      schedule: { window: WINDOW, rules: RULES },
    });
    const first = await createLifeChangeProposal({ command: input }, new MemoryProposalStore());
    const second = await createLifeChangeProposal({ command: clone(input) }, new MemoryProposalStore());

    expect(stableStringify(first.proposal)).toBe(stableStringify(second.proposal));
  });

  it("treats command ids as idempotency keys and rejects conflicting reuse", async () => {
    const store = new MemoryProposalStore();
    await createLifeChangeProposal({
      command: command("idempotent", { kind: "create_task", task: { title: "First" } }),
    }, store);

    await expect(createLifeChangeProposal({
      command: command("idempotent", { kind: "create_task", task: { title: "Different" } }),
    }, store)).rejects.toMatchObject({ code: "invalid_command", status: 409 });
    expect(store.proposals).toHaveLength(1);
  });

  it("asks only for missing duration before a requested scheduling action", async () => {
    const store = new MemoryProposalStore();
    const record = await createLifeChangeProposal({
      command: command("needs-duration", {
        kind: "create_task",
        task: { title: "Safety report" },
        schedule: { window: WINDOW, rules: RULES },
      }),
    }, store);

    expect(record.proposal).toMatchObject({
      status: "needs_clarification",
      missing: [{ path: "task.estimatedMinutes", requiredFor: "requested_outcome" }],
      clarifications: [{ answerKind: "duration" }],
      mutations: [{ entityType: "task" }],
    });
    await expect(applyLifeChangeProposal(record.proposal.id, store)).rejects.toMatchObject({
      code: "proposal_needs_clarification",
    });
    expect(store.getSnapshot()).toEqual(emptySnapshot());
  });

  it("applies a proposal once and returns the original result on retry", async () => {
    const store = new MemoryProposalStore();
    const record = await createLifeChangeProposal({
      command: command("apply-once", { kind: "create_task", task: { title: "One write" } }),
    }, store);

    const first = await applyLifeChangeProposal(record.proposal.id, store, {
      now: () => new Date(APPLIED_AT),
      createId: () => "change-once",
    });
    const second = await applyLifeChangeProposal(record.proposal.id, store, {
      now: () => new Date("2026-08-10T13:00:00.000Z"),
      createId: () => "change-duplicate",
    });

    expect(first.status).toBe("applied");
    expect(second).toMatchObject({
      status: "already_applied",
      changeSetId: "change-once",
      appliedAt: APPLIED_AT,
    });
    expect(store.commitCalls).toBe(1);
    expect(store.getSnapshot().tasks).toHaveLength(1);
  });

  it("persists an accepted schedule across a fresh snapshot read without proposing it again", async () => {
    const store = new MemoryProposalStore();
    const scheduled = await createLifeChangeProposal({
      command: command("persist-schedule", {
        kind: "create_task",
        task: { title: "Persisted work", estimatedMinutes: 60 },
        schedule: { window: WINDOW, rules: RULES },
      }),
    }, store);
    await applyLifeChangeProposal(scheduled.proposal.id, store, {
      now: () => new Date(APPLIED_AT),
      createId: () => "change-persisted",
    });

    const reloaded = clone(store.getSnapshot());
    expect(reloaded.tasks[0].planned).toHaveLength(1);
    const freshStore = new MemoryProposalStore(reloaded);
    const next = await createLifeChangeProposal({
      command: command("replan-persisted", { kind: "replan_schedule", window: WINDOW, rules: RULES }),
    }, freshStore);

    expect(next.proposal.mutations).toEqual([]);
    expect(next.proposal.preview?.schedule.blocks).toEqual([]);
  });

  it("atomically invalidates committed timing when a task scheduling input changes", async () => {
    const store = new MemoryProposalStore({
      ...emptySnapshot(),
      tasks: [
        task("edited", { estimatedMinutes: 60, planned: [planned("edited-block")] }),
        task("affected", {
          planned: [planned("affected-block", "2026-08-10T15:00:00.000Z", "2026-08-10T16:00:00.000Z")],
        }),
      ],
    });
    const record = await createLifeChangeProposal({
      command: command("edit-duration", {
        kind: "update_task",
        taskId: "edited",
        patch: { estimatedMinutes: 90 },
      }),
    }, store);

    expect(record.proposal.mutations).toHaveLength(2);
    expect(record.proposal.mutations.every((change) => change.after?.planned === undefined)).toBe(true);
    await applyLifeChangeProposal(record.proposal.id, store, {
      now: () => new Date(APPLIED_AT),
      createId: () => "change-edit-duration",
    });
    expect(store.getSnapshot().tasks.map((item) => item.planned)).toEqual([undefined, undefined]);
  });

  it("invalidates affected committed timing when a fixed event moves", async () => {
    const event = fixedEvent();
    const store = new MemoryProposalStore({
      ...emptySnapshot(),
      events: [event],
      tasks: [task("affected", { planned: [planned("affected-block")] })],
    });
    const record = await createLifeChangeProposal({
      command: command("move-event", {
        kind: "update_event",
        eventId: event.id,
        patch: { start: "2026-08-10T13:00:00.000Z", end: "2026-08-10T14:00:00.000Z" },
      }),
    }, store);

    expect(record.proposal.mutations.map((change) => `${change.entityType}:${change.entityId}`).sort()).toEqual([
      "event:fixed-event",
      "task:affected",
    ]);
    expect(record.proposal.mutations.find((change) => change.entityId === "affected")?.after?.planned).toBeUndefined();
  });

  it("invalidates affected committed timing when a fixed event is deleted", async () => {
    const event = fixedEvent();
    const store = new MemoryProposalStore({
      ...emptySnapshot(),
      events: [event],
      tasks: [task("affected", { planned: [planned("affected-block")] })],
    });
    const record = await createLifeChangeProposal({
      command: command("delete-event", {
        kind: "delete_entity",
        entityType: "event",
        entityId: event.id,
      }),
    }, store);

    expect(record.proposal.mutations.find((change) => change.entityType === "event")?.after).toBeNull();
    expect(record.proposal.mutations.find((change) => change.entityId === "affected")?.after?.planned).toBeUndefined();
  });

  it("rejects malformed HTTP requests without creating proposal state", async () => {
    const store = new MemoryProposalStore();
    const wrongMethod = await handleCreateLifeChangeProposalRequest(
      new Request("https://lifeos.test/commands/proposals", { method: "GET" }),
      store,
    );
    const malformed = await handleCreateLifeChangeProposalRequest(
      new Request("https://lifeos.test/commands/proposals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{",
      }),
      store,
    );

    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.get("allow")).toBe("POST");
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toMatchObject({ code: "invalid_command" });
    expect(store.proposals).toHaveLength(0);
  });

  it("never moves fixed events during a bounded replan", async () => {
    const event = fixedEvent();
    const store = new MemoryProposalStore({
      ...emptySnapshot(),
      events: [event],
      tasks: [task("work", {
        planned: [{
          blockId: "old-block",
          start: "2026-08-10T13:00:00.000Z",
          end: "2026-08-10T14:00:00.000Z",
          planFingerprint: "old",
          appliedAt: "2026-08-09T00:00:00.000Z",
        }],
      })],
    });
    const record = await createLifeChangeProposal({
      command: command("replan-fixed", { kind: "replan_schedule", window: WINDOW, rules: RULES }),
    }, store);

    expect(record.proposal.mutations.some((change) => change.entityType === "event")).toBe(false);
    expect(record.proposal.preview?.schedule.blocks.some((block) =>
      block.start < event.end && block.end > event.start)).toBe(false);
    await applyLifeChangeProposal(record.proposal.id, store, {
      now: () => new Date(APPLIED_AT),
      createId: () => "change-fixed",
    });
    expect(store.getSnapshot().events).toEqual([event]);
  });

  it("keeps planned work outside the bounded replan range unchanged", async () => {
    const outside = {
      blockId: "tomorrow",
      start: "2026-08-11T13:00:00.000Z",
      end: "2026-08-11T14:00:00.000Z",
      planFingerprint: "tomorrow-plan",
      appliedAt: "2026-08-09T00:00:00.000Z",
    };
    const store = new MemoryProposalStore({
      ...emptySnapshot(),
      tasks: [task("bounded", {
        planned: [{
          blockId: "today",
          start: "2026-08-10T13:00:00.000Z",
          end: "2026-08-10T14:00:00.000Z",
          planFingerprint: "today-plan",
          appliedAt: "2026-08-09T00:00:00.000Z",
        }, outside],
      })],
    });
    const record = await createLifeChangeProposal({
      command: command("bounded", { kind: "replan_schedule", window: WINDOW, rules: RULES }),
    }, store);
    const after = (record.proposal.mutations.find((change) => change.entityId === "bounded")?.after
      ?? store.getSnapshot().tasks.find((item) => item.id === "bounded")) as Task;

    expect(after.planned).toContainEqual(outside);
    expect(record.proposal.mutations.every((change) =>
      !change.after?.planned?.some((timing) => timing.start.startsWith("2026-08-11") && timing.blockId !== "tomorrow"))).toBe(true);
  });

  it("does not rewrite a committed block when deterministic placement is unchanged", async () => {
    const existing = task("stable", {
      planned: [{
        blockId: "stable-block",
        start: "2026-08-10T13:00:00.000Z",
        end: "2026-08-10T14:00:00.000Z",
        planFingerprint: "stable-plan",
        appliedAt: "2026-08-09T00:00:00.000Z",
      }],
    });
    const store = new MemoryProposalStore({ ...emptySnapshot(), tasks: [existing] });
    const record = await createLifeChangeProposal({
      command: command("stable-replan", { kind: "replan_schedule", window: WINDOW, rules: RULES }),
    }, store);

    expect(record.proposal.mutations).toEqual([]);
    expect(record.proposal.preview?.schedule.blocks).toEqual([]);
    expect(store.getSnapshot().tasks[0]).toEqual(existing);
  });

  it("applies a multi-change make-room proposal atomically", async () => {
    const existing = task("existing", {
      planned: [{
        blockId: "old-existing",
        start: "2026-08-10T13:00:00.000Z",
        end: "2026-08-10T14:00:00.000Z",
        planFingerprint: "old",
        appliedAt: "2026-08-09T00:00:00.000Z",
      }],
    });
    const store = new MemoryProposalStore({ ...emptySnapshot(), tasks: [existing] });
    const record = await createLifeChangeProposal({
      command: command("make-room", {
        kind: "make_room",
        task: { title: "Physics", estimatedMinutes: 120, priority: "high" },
        window: WINDOW,
        rules: RULES,
      }),
    }, store);

    expect(record.proposal.mutations.length).toBeGreaterThanOrEqual(2);
    expect(record.proposal.mutations.some((change) => change.before === null && change.entityType === "task")).toBe(true);
    const before = store.getSnapshot();
    store.failCommit = true;
    await expect(applyLifeChangeProposal(record.proposal.id, store, {
      now: () => new Date(APPLIED_AT),
      createId: () => "change-room",
    })).rejects.toMatchObject({ code: "stale_proposal" });
    expect(store.getSnapshot()).toEqual(before);

    store.failCommit = false;
    const applied = await applyLifeChangeProposal(record.proposal.id, store, {
      now: () => new Date(APPLIED_AT),
      createId: () => "change-room",
    });
    expect(store.getSnapshot().tasks).toHaveLength(2);
    await undoChangeSet(applied.changeSetId, store, { now: () => new Date(UNDONE_AT) });
    expect(store.getSnapshot()).toEqual(before);
  });

  it("preserves already-completed work during replanning", async () => {
    const completed = task("completed", {
      completed: true,
      actual: { completedAt: "2026-08-10T13:30:00.000Z", actualMinutes: 30 },
      planned: [{
        blockId: "completed-block",
        start: "2026-08-10T13:00:00.000Z",
        end: "2026-08-10T13:30:00.000Z",
        planFingerprint: "completed-plan",
        appliedAt: "2026-08-09T00:00:00.000Z",
      }],
    });
    const store = new MemoryProposalStore({ ...emptySnapshot(), tasks: [completed] });
    const record = await createLifeChangeProposal({
      command: command("preserve-completed", { kind: "replan_schedule", window: WINDOW, rules: RULES }),
    }, store);

    expect(record.proposal.mutations.some((change) => change.entityId === completed.id)).toBe(false);
    expect(store.getSnapshot().tasks[0]).toEqual(completed);
  });

  it("rejects a stale multi-change proposal before applying any part", async () => {
    const store = new MemoryProposalStore({ ...emptySnapshot(), tasks: [task("existing")] });
    const record = await createLifeChangeProposal({
      command: command("stale-room", {
        kind: "make_room",
        task: { title: "Physics", estimatedMinutes: 120 },
        window: WINDOW,
        rules: RULES,
      }),
    }, store);
    const before = store.getSnapshot();
    store.revision = 1;

    await expect(applyLifeChangeProposal(record.proposal.id, store)).rejects.toMatchObject({ code: "stale_proposal" });
    expect(store.getSnapshot()).toEqual(before);
  });

  it("undoes exact create, update, and delete effects", async () => {
    const original = task("target", { title: "Original" });
    const store = new MemoryProposalStore({ ...emptySnapshot(), tasks: [original] });

    const update = await createLifeChangeProposal({
      command: command("update", { kind: "update_task", taskId: "target", patch: { title: "Updated" } }),
    }, store);
    const updateResult = await applyLifeChangeProposal(update.proposal.id, store, {
      now: () => new Date(APPLIED_AT), createId: () => "change-update",
    });
    expect(store.getSnapshot().tasks[0].title).toBe("Updated");
    await undoChangeSet(updateResult.changeSetId, store, { now: () => new Date(UNDONE_AT) });
    expect(store.getSnapshot().tasks).toEqual([original]);

    const deletion = await createLifeChangeProposal({
      command: command("delete", { kind: "delete_entity", entityType: "task", entityId: "target" }),
    }, store);
    const deleteResult = await applyLifeChangeProposal(deletion.proposal.id, store, {
      now: () => new Date(APPLIED_AT), createId: () => "change-delete",
    });
    expect(store.getSnapshot().tasks).toEqual([]);
    await undoChangeSet(deleteResult.changeSetId, store, { now: () => new Date(UNDONE_AT) });
    expect(store.getSnapshot().tasks).toEqual([original]);

    const creation = await createLifeChangeProposal({
      command: command("create", { kind: "create_task", task: { title: "Created" } }),
    }, store);
    const createResult = await applyLifeChangeProposal(creation.proposal.id, store, {
      now: () => new Date(APPLIED_AT), createId: () => "change-create",
    });
    expect(store.getSnapshot().tasks).toHaveLength(2);
    await undoChangeSet(createResult.changeSetId, store, { now: () => new Date(UNDONE_AT) });
    expect(store.getSnapshot().tasks).toEqual([original]);
  });

  it("refuses exact undo after a conflicting later mutation", async () => {
    const store = new MemoryProposalStore();
    const record = await createLifeChangeProposal({
      command: command("conflict", { kind: "create_task", task: { title: "Created" } }),
    }, store);
    const result = await applyLifeChangeProposal(record.proposal.id, store, {
      now: () => new Date(APPLIED_AT), createId: () => "change-conflict",
    });
    store.snapshot.tasks[0] = { ...store.snapshot.tasks[0], title: "Edited later" };

    await expect(undoChangeSet(result.changeSetId, store)).rejects.toMatchObject({ code: "undo_conflict" });
    expect(store.getSnapshot().tasks[0].title).toBe("Edited later");
  });

  it("gives manual and future interpreter clients equivalent domain effects", async () => {
    const intent: AtomicLifeOSIntent = { kind: "create_task", task: { title: "Equivalent", estimatedMinutes: 30 } };
    const manual = await createLifeChangeProposal({ command: command("equivalent", intent) }, new MemoryProposalStore());
    const interpreted = await createLifeChangeProposal({
      command: command("equivalent", intent, {
        clientId: "future-client",
        clientKind: "remote_interpreter",
        implementation: "replaceable-adapter",
      }),
    }, new MemoryProposalStore());
    const domain = (record: StoredLifeChangeProposal) => {
      const after = record.proposal.mutations[0].after as Task;
      return {
        id: after.id,
        title: after.title,
        estimate: after.estimatedMinutes,
        priority: after.priority,
        schedulingType: after.schedulingType,
        completed: after.completed,
      };
    };

    expect(domain(manual)).toEqual(domain(interpreted));
  });

  it("serializes without provider-specific command schema and does not mutate entities during generation", async () => {
    const store = new MemoryProposalStore({ ...emptySnapshot(), events: [fixedEvent()] });
    const before = store.getSnapshot();
    const record = await createLifeChangeProposal({
      command: command("neutral", { kind: "create_event", event: {
        title: "Class",
        start: "2026-08-10T16:00:00.000Z",
        end: "2026-08-10T17:00:00.000Z",
      } }),
    }, store);
    const serialized = JSON.stringify(record.proposal);

    expect(serialized).not.toMatch(/openai|anthropic|ollama|hermes/i);
    expect(JSON.parse(serialized)).toMatchObject({ schemaVersion: 1, understoodIntent: { kind: "create_event" } });
    expect(store.getSnapshot()).toEqual(before);
  });
});
