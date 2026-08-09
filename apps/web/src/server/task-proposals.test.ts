import type { AppliedChangeSet } from "@lifeos/commands";
import type { LifeOSSnapshot, Task } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import {
  handleApplyTaskProposalRequest,
  handleCreateTaskProposalRequest,
  handleUndoChangeSetRequest,
  type StoredTaskProposal,
  type TaskProposalStore,
} from "./task-proposals";

const CREATED_AT = "2026-08-09T18:00:00.000Z";
const APPLIED_AT = "2026-08-09T18:05:00.000Z";
const UNDONE_AT = "2026-08-09T18:06:00.000Z";

function emptySnapshot(): LifeOSSnapshot {
  return { events: [], tasks: [], routines: [], schemaVersion: 1 };
}

function persistedClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

class MemoryTaskProposalStore implements TaskProposalStore {
  snapshot = emptySnapshot();
  revision = 0;
  proposals = new Map<string, StoredTaskProposal>();
  changeSets = new Map<string, AppliedChangeSet>();

  getSnapshot(): LifeOSSnapshot {
    return persistedClone(this.snapshot);
  }

  getWorkspaceRevision(): number {
    return this.revision;
  }

  getTaskProposal(id: string): StoredTaskProposal | undefined {
    const value = this.proposals.get(id);
    return value ? persistedClone(value) : undefined;
  }

  saveTaskProposal(record: StoredTaskProposal): void {
    this.proposals.set(record.proposal.id, persistedClone(record));
  }

  commitTaskProposal(record: StoredTaskProposal, appliedTask: Task, changeSet: AppliedChangeSet): boolean {
    if (this.revision !== changeSet.revisionBefore) return false;
    if (this.snapshot.tasks.some((task) => task.id === appliedTask.id)) return false;
    this.snapshot.tasks.push(persistedClone(appliedTask));
    this.proposals.set(record.proposal.id, persistedClone(record));
    this.changeSets.set(changeSet.id, persistedClone(changeSet));
    this.revision = changeSet.revisionAfter;
    return true;
  }

  getChangeSet(id: string): AppliedChangeSet | undefined {
    const value = this.changeSets.get(id);
    return value ? persistedClone(value) : undefined;
  }

  commitUndo(changeSet: AppliedChangeSet, expectedTask: Task, undoneAt: string): number | undefined {
    const current = this.snapshot.tasks.find((task) => task.id === expectedTask.id);
    if (JSON.stringify(current) !== JSON.stringify(expectedTask)) return undefined;
    this.snapshot.tasks = this.snapshot.tasks.filter((task) => task.id !== expectedTask.id);
    this.changeSets.set(changeSet.id, { ...persistedClone(changeSet), undoneAt });
    const proposal = this.proposals.get(changeSet.proposalId);
    if (proposal) {
      this.proposals.set(changeSet.proposalId, {
        ...proposal,
        proposal: { ...proposal.proposal, status: "undone" },
      });
    }
    this.revision += 1;
    return this.revision;
  }
}

function proposalRequest(estimatedMinutes: number | null = 60): Request {
  return new Request("https://lifeos.internal/commands/task-proposals", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      command: {
        schemaVersion: 1,
        id: "command-1",
        receivedAt: CREATED_AT,
        input: { modality: "form" },
        source: {
          clientId: "lifeos-web-form",
          clientKind: "lifeos_ui",
          implementation: "lifeos-web",
        },
      },
      interpretation: {
        schemaVersion: 1,
        commandId: "command-1",
        summary: "Add the safety report and find time for it.",
        intent: {
          kind: "create_task",
          requestedOutcome: "capture_and_schedule",
          values: {
            title: "Finish safety report",
            due: "2026-08-14T17:00:00.000Z",
            estimatedMinutes: estimatedMinutes ?? undefined,
            priority: "high",
            schedulingType: "flexible",
          },
        },
        extracted: [],
        missing: [],
        clarifications: [],
      },
      planning: {
        window: {
          start: "2026-08-10T07:00:00.000Z",
          end: "2026-08-10T12:00:00.000Z",
        },
        rules: {
          dayStartsAt: "07:00",
          dayEndsAt: "12:00",
          minimumBreakMinutes: 0,
          workingWindows: {},
          timeZone: "UTC",
        },
      },
    }),
  });
}

function post(path: string): Request {
  return new Request(`https://lifeos.internal${path}`, { method: "POST" });
}

function idFactory(ids: string[]): () => string {
  let index = 0;
  return () => ids[index++] ?? `generated-${index}`;
}

describe("task life-change proposals", () => {
  it("creates a provider-independent proposal with a deterministic task-only preview", async () => {
    const store = new MemoryTaskProposalStore();
    const response = await handleCreateTaskProposalRequest(proposalRequest(), store, {
      now: () => new Date(CREATED_AT),
      createId: idFactory(["proposal-1", "task-1", "correlation-1"]),
    });

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      id: "proposal-1",
      status: "ready_for_review",
      baseRevision: 0,
      mutations: [{ kind: "create_task", taskId: "task-1" }],
      risk: { level: "moderate", confirmation: "required", reversible: true },
      provenance: {
        commandSource: { clientKind: "lifeos_ui", implementation: "lifeos-web" },
      },
      preview: {
        schedule: {
          blocks: [{ entityId: "task-1", start: "2026-08-10T07:00:00.000Z" }],
          unscheduled: [],
        },
      },
    });
    expect(store.snapshot.tasks).toEqual([]);
    expect(store.proposals).toHaveLength(1);
  });

  it("asks for only the missing duration when scheduling was requested", async () => {
    const store = new MemoryTaskProposalStore();
    const response = await handleCreateTaskProposalRequest(proposalRequest(null), store, {
      now: () => new Date(CREATED_AT),
      createId: idFactory(["proposal-1", "task-1", "correlation-1"]),
    });
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body).toMatchObject({
      status: "needs_clarification",
      missing: [{ path: "task.estimatedMinutes", requiredFor: "requested_outcome" }],
      clarifications: [{ answerKind: "duration" }],
    });
    const apply = await handleApplyTaskProposalRequest(
      post("/proposals/proposal-1/apply"),
      "proposal-1",
      store,
    );
    expect(apply.status).toBe(409);
    expect(await apply.json()).toMatchObject({ code: "proposal_needs_clarification" });
  });

  it("atomically applies the reviewed task and survives a fresh snapshot read", async () => {
    const store = new MemoryTaskProposalStore();
    await handleCreateTaskProposalRequest(proposalRequest(), store, {
      now: () => new Date(CREATED_AT),
      createId: idFactory(["proposal-1", "task-1", "correlation-1"]),
    });
    const apply = await handleApplyTaskProposalRequest(
      post("/proposals/proposal-1/apply"),
      "proposal-1",
      store,
      {
        now: () => new Date(APPLIED_AT),
        createId: idFactory(["change-1"]),
      },
    );

    expect(apply.status).toBe(200);
    expect(await apply.json()).toMatchObject({
      status: "applied",
      proposalId: "proposal-1",
      changeSetId: "change-1",
      taskId: "task-1",
      revision: 1,
    });
    const freshSnapshot = store.getSnapshot();
    expect(freshSnapshot.tasks).toHaveLength(1);
    expect(freshSnapshot.tasks[0]).toMatchObject({
      id: "task-1",
      title: "Finish safety report",
      source: { kind: "manual" },
      planned: [{ start: "2026-08-10T07:00:00.000Z", appliedAt: APPLIED_AT }],
    });
    expect(store.getChangeSet("change-1")?.changes[0]).toMatchObject({
      entityType: "task",
      before: null,
      after: { id: "task-1" },
    });
  });

  it("rejects a stale proposal before any mutation is committed", async () => {
    const store = new MemoryTaskProposalStore();
    await handleCreateTaskProposalRequest(proposalRequest(), store, {
      now: () => new Date(CREATED_AT),
      createId: idFactory(["proposal-1", "task-1", "correlation-1"]),
    });
    store.revision = 1;

    const response = await handleApplyTaskProposalRequest(
      post("/proposals/proposal-1/apply"),
      "proposal-1",
      store,
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "stale_proposal" });
    expect(store.snapshot.tasks).toEqual([]);
  });

  it("undoes the exact change and refuses to overwrite a task changed afterward", async () => {
    const store = new MemoryTaskProposalStore();
    await handleCreateTaskProposalRequest(proposalRequest(), store, {
      now: () => new Date(CREATED_AT),
      createId: idFactory(["proposal-1", "task-1", "correlation-1"]),
    });
    await handleApplyTaskProposalRequest(post("/proposals/proposal-1/apply"), "proposal-1", store, {
      now: () => new Date(APPLIED_AT),
      createId: idFactory(["change-1"]),
    });

    const undo = await handleUndoChangeSetRequest(
      post("/change-sets/change-1/undo"),
      "change-1",
      store,
      { now: () => new Date(UNDONE_AT) },
    );
    expect(undo.status).toBe(200);
    expect(await undo.json()).toMatchObject({ status: "undone", revision: 2 });
    expect(store.getSnapshot().tasks).toEqual([]);

    const repeated = await handleUndoChangeSetRequest(
      post("/change-sets/change-1/undo"),
      "change-1",
      store,
    );
    expect(await repeated.json()).toMatchObject({ status: "already_undone" });

    const conflictStore = new MemoryTaskProposalStore();
    await handleCreateTaskProposalRequest(proposalRequest(), conflictStore, {
      now: () => new Date(CREATED_AT),
      createId: idFactory(["proposal-2", "task-2", "correlation-2"]),
    });
    await handleApplyTaskProposalRequest(post("/proposals/proposal-2/apply"), "proposal-2", conflictStore, {
      now: () => new Date(APPLIED_AT),
      createId: idFactory(["change-2"]),
    });
    conflictStore.snapshot.tasks[0] = {
      ...conflictStore.snapshot.tasks[0],
      title: "Edited after apply",
      updatedAt: UNDONE_AT,
    };
    const conflict = await handleUndoChangeSetRequest(
      post("/change-sets/change-2/undo"),
      "change-2",
      conflictStore,
    );
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ code: "undo_conflict" });
    expect(conflictStore.snapshot.tasks[0].title).toBe("Edited after apply");
  });
});
