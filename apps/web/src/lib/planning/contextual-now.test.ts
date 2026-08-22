import { describe, expect, it } from "vitest";
import type { LifeOSSnapshot, Task, WorkSession } from "@lifeos/core";
import { recommendNow } from "./contextual-now";

function snapshot(patch: Partial<LifeOSSnapshot> = {}): LifeOSSnapshot {
  return {
    events: [],
    tasks: [],
    routines: [],
    workSessions: [],
    schemaVersion: 2,
    ...patch,
  };
}

function task(patch: Partial<Task> & Pick<Task, "id" | "title">): Task {
  const { id, title, ...rest } = patch;
  return {
    id,
    title,
    createdAt: "2026-08-17T12:00:00.000Z",
    updatedAt: "2026-08-17T12:00:00.000Z",
    priority: "normal",
    schedulingType: "flexible",
    completed: false,
    ...rest,
  };
}

describe("recommendNow", () => {
  it("keeps an in-progress work session above everything else", () => {
    const activeTask = task({ id: "task-1", title: "Finish design review", estimatedMinutes: 40, priority: "high" });
    const session: WorkSession = {
      id: "session-1",
      taskId: activeTask.id,
      createdAt: "2026-08-17T12:00:00.000Z",
      updatedAt: "2026-08-17T12:00:00.000Z",
      plannedStart: "2026-08-18T04:00:00.000Z",
      plannedEnd: "2026-08-18T05:00:00.000Z",
      status: "in_progress",
      planFingerprint: "plan",
      planningWindow: { start: "2026-08-18T00:00:00.000Z", end: "2026-08-19T00:00:00.000Z" },
      chunk: { index: 0, count: 1, plannedMinutes: 60 },
      schedulerReason: "planned",
      provenance: { kind: "scheduler" },
    };

    const result = recommendNow({
      snapshot: snapshot({ tasks: [activeTask], workSessions: [session] }),
      now: new Date("2026-08-18T04:15:00.000Z"),
    });

    expect(result.primary.kind).toBe("continue_session");
    expect(result.primary.title).toBe("Finish design review");
  });

  it("prefers an urgent task that fits before the next fixed event", () => {
    const result = recommendNow({
      snapshot: snapshot({
        events: [{
          id: "class",
          title: "Lecture",
          start: "2026-08-18T16:00:00.000Z",
          end: "2026-08-18T17:00:00.000Z",
          category: "class",
          schedulingType: "fixed",
          createdAt: "2026-08-17T12:00:00.000Z",
          updatedAt: "2026-08-17T12:00:00.000Z",
        }],
        tasks: [
          task({ id: "long", title: "Long project", estimatedMinutes: 180, priority: "high" }),
          task({ id: "fit", title: "Submit homework", estimatedMinutes: 35, priority: "high", due: "2026-08-18T19:00:00.000Z" }),
        ],
      }),
      now: new Date("2026-08-18T14:30:00.000Z"),
      transitionBufferMinutes: 10,
    });

    expect(result.freeMinutes).toBe(80);
    expect(result.primary.kind).toBe("do_task");
    expect(result.primary.entityId).toBe("fit");
  });

  it("surfaces the next gym routine as an alternative only when it fits", () => {
    const result = recommendNow({
      snapshot: snapshot(),
      now: new Date("2026-08-18T14:30:00.000Z"),
      gym: {
        routineId: "upper-b",
        routineName: "Upper B",
        estimatedMinutes: 65,
        ready: true,
        reason: "Next in your rotation",
      },
    });

    expect([result.primary, ...result.alternatives].some((item) => item.kind === "gym")).toBe(true);
  });

  it("keeps the exact event identity when repeated titles exist", () => {
    const result = recommendNow({
      snapshot: snapshot({
        events: [
          {
            id: "old-lab",
            title: "Lab meeting",
            start: "2026-08-18T13:00:00.000Z",
            end: "2026-08-18T14:00:00.000Z",
            category: "meeting",
            schedulingType: "fixed",
            createdAt: "2026-08-17T12:00:00.000Z",
            updatedAt: "2026-08-17T12:00:00.000Z",
          },
          {
            id: "current-lab",
            title: "Lab meeting",
            start: "2026-08-18T15:00:00.000Z",
            end: "2026-08-18T16:00:00.000Z",
            category: "meeting",
            schedulingType: "fixed",
            createdAt: "2026-08-17T12:00:00.000Z",
            updatedAt: "2026-08-17T12:00:00.000Z",
          },
        ],
      }),
      now: new Date("2026-08-18T15:15:00.000Z"),
    });

    expect(result.primary.kind).toBe("attend_event");
    expect(result.primary.entityId).toBe("current-lab");
  });

  it("prioritizes preparing for an event when there is no useful work block", () => {
    const result = recommendNow({
      snapshot: snapshot({
        events: [{
          id: "meeting",
          title: "Lab meeting",
          start: "2026-08-18T15:00:00.000Z",
          end: "2026-08-18T16:00:00.000Z",
          category: "meeting",
          schedulingType: "fixed",
          createdAt: "2026-08-17T12:00:00.000Z",
          updatedAt: "2026-08-17T12:00:00.000Z",
        }],
      }),
      now: new Date("2026-08-18T14:45:00.000Z"),
    });

    expect(result.primary.kind).toBe("prepare_event");
    expect(result.primary.title).toBe("Lab meeting");
    expect(result.primary.entityId).toBe("meeting");
  });
});
