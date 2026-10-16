import type { Event, LifeOSSnapshot, Routine, Task } from "@lifeos/core";
import type { SchedulePlan } from "@lifeos/scheduler";
import { describe, expect, it } from "vitest";
import { buildSchedulerInput, handlePlanningRequest, parsePlanningRequestBody } from "./planning";

const CREATED_AT = "2026-08-01T00:00:00.000Z";
const WINDOW = {
  start: "2026-08-10T07:00:00.000Z",
  end: "2026-08-10T12:00:00.000Z",
};

function snapshot(overrides: Partial<LifeOSSnapshot> = {}): LifeOSSnapshot {
  return {
    events: [],
    tasks: [],
    routines: [],
    schemaVersion: 2,
    ...overrides,
    workSessions: overrides.workSessions ?? [],
  };
}

function event(overrides: Partial<Event> = {}): Event {
  return {
    id: "event-1",
    title: "Existing commitment",
    start: "2026-08-10T09:00:00.000Z",
    end: "2026-08-10T10:00:00.000Z",
    category: "Calendar",
    schedulingType: "fixed",
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "task-1",
    title: "Focused work",
    estimatedMinutes: 60,
    priority: "high",
    schedulingType: "flexible",
    completed: false,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function routine(overrides: Partial<Routine> = {}): Routine {
  return {
    id: "routine-1",
    title: "Daily routine",
    preferredWindow: { start: "10:30", end: "11:30" },
    daysOfWeek: [1],
    estimatedMinutes: 30,
    schedulingType: "flexible",
    active: true,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function planningRequest(body: unknown): Request {
  return new Request("https://lifeos.internal/plan", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function planFrom(response: Response): Promise<SchedulePlan> {
  return (await response.json()) as SchedulePlan;
}

describe("read-only backend planning", () => {
  it("plans incomplete tasks and active routines around existing events", async () => {
    let loads = 0;
    const response = await handlePlanningRequest(
      planningRequest({
        window: WINDOW,
        rules: {
          dayStartsAt: "07:00",
          dayEndsAt: "12:00",
          minimumBreakMinutes: 10,
        },
      }),
      () => {
        loads += 1;
        return snapshot({
          events: [event()],
          tasks: [task(), task({ id: "task-complete", completed: true })],
          routines: [routine(), routine({ id: "routine-inactive", active: false })],
        });
      },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(loads).toBe(1);

    const plan = await planFrom(response);
    expect(plan.generatedAt).toBe(WINDOW.start);
    expect(plan.blocks.map((block) => block.taskId ?? block.entityId)).toEqual(["task-1", "routine-1"]);
    expect(plan.blocks.some((block) => block.taskId === "task-complete")).toBe(false);
    expect(plan.blocks.some((block) => block.entityId === "routine-inactive")).toBe(false);
    expect(plan.unscheduledEntityIds).toEqual([]);
    expect(plan.unscheduled).toEqual([]);
  });

  it("returns a complete empty plan for an empty workspace using default rules", async () => {
    const response = await handlePlanningRequest(
      planningRequest({ window: WINDOW }),
      () => snapshot(),
    );

    expect(response.status).toBe(200);
    const plan = await planFrom(response);
    expect(plan.generatedAt).toBe(WINDOW.start);
    expect(plan.inputFingerprint).toMatch(/^[0-9a-f]{16}$/);
    expect(plan.blocks).toEqual([]);
    expect(plan.unscheduledEntityIds).toEqual([]);
    expect(plan.unscheduled).toEqual([]);
  });

  it("returns deterministic unschedulable reasons when commitments consume the window", async () => {
    const response = await handlePlanningRequest(
      planningRequest({
        window: {
          start: "2026-08-10T07:00:00.000Z",
          end: "2026-08-10T08:00:00.000Z",
        },
        rules: {
          dayStartsAt: "07:00",
          dayEndsAt: "08:00",
          minimumBreakMinutes: 0,
        },
      }),
      () =>
        snapshot({
          events: [
            event({
              start: "2026-08-10T07:00:00.000Z",
              end: "2026-08-10T08:00:00.000Z",
            }),
          ],
          tasks: [task({ estimatedMinutes: 30 })],
          routines: [
            routine({
              preferredWindow: { start: "07:00", end: "08:00" },
              schedulingType: "fixed",
              estimatedMinutes: 30,
            }),
          ],
        }),
    );

    expect(response.status).toBe(200);
    const plan = await planFrom(response);
    expect(plan.blocks).toEqual([]);
    expect(plan.unscheduledEntityIds).toEqual(["task-1", "routine-1"]);
    expect(plan.unscheduled).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          entityId: "task-1",
          entityType: "task",
          reason: "insufficient_capacity",
        }),
        expect.objectContaining({
          entityId: "routine-1",
          entityType: "routine",
          occurrenceDate: "2026-08-10",
          reason: "preferred_window_unavailable",
        }),
      ]),
    );
  });

  it("evaluates Chicago planning hours and routine preferred windows in local DST time", async () => {
    const response = await handlePlanningRequest(
      planningRequest({
        window: {
          start: "2026-08-10T05:00:00.000Z",
          end: "2026-08-11T05:00:00.000Z",
        },
        rules: {
          dayStartsAt: "07:00",
          dayEndsAt: "22:00",
          minimumBreakMinutes: 0,
          timeZone: "America/Chicago",
        },
      }),
      () =>
        snapshot({
          tasks: [task()],
          routines: [
            routine({
              preferredWindow: { start: "18:00", end: "19:00" },
              schedulingType: "fixed",
            }),
          ],
        }),
    );

    expect(response.status).toBe(200);
    const plan = await planFrom(response);
    expect(plan.blocks).toEqual([
      expect.objectContaining({
        taskId: "task-1",
        entityType: "workSession",
        start: "2026-08-10T12:00:00.000Z",
        end: "2026-08-10T13:00:00.000Z",
      }),
      expect.objectContaining({
        entityId: "routine-1",
        start: "2026-08-10T23:00:00.000Z",
        end: "2026-08-10T23:30:00.000Z",
      }),
    ]);
  });

  it("uses the local weekday when excluding an already-planned routine", () => {
    const body = parsePlanningRequestBody({
      window: {
        start: "2026-08-10T05:00:00.000Z",
        end: "2026-08-11T05:00:00.000Z",
      },
      rules: { timeZone: "America/Chicago" },
    });
    const input = buildSchedulerInput(
      snapshot({
        routines: [
          routine({
            planned: [
              {
                blockId: "planned-routine",
                start: "2026-08-10T23:00:00.000Z",
                end: "2026-08-10T23:30:00.000Z",
                planFingerprint: "1234567890abcdef",
                appliedAt: CREATED_AT,
              },
            ],
          }),
        ],
      }),
      body,
    );

    expect(input.routines).toEqual([]);
  });

  it("rejects an invalid IANA time zone before loading workspace data", async () => {
    let loaded = false;
    const response = await handlePlanningRequest(
      planningRequest({
        window: WINDOW,
        rules: { timeZone: "Mars/Olympus" },
      }),
      () => {
        loaded = true;
        return snapshot();
      },
    );

    expect(response.status).toBe(400);
    expect(loaded).toBe(false);
    expect(await response.json()).toEqual({
      code: "invalid_scheduler_rules",
      error: "timeZone must be a valid IANA time zone.",
    });
  });

  it("rejects an invalid planning window before loading workspace data", async () => {
    let loaded = false;
    const response = await handlePlanningRequest(
      planningRequest({
        window: {
          start: "2026-08-10T12:00:00.000Z",
          end: "2026-08-10T07:00:00.000Z",
        },
      }),
      () => {
        loaded = true;
        return snapshot();
      },
    );

    expect(response.status).toBe(400);
    expect(loaded).toBe(false);
    expect(await response.json()).toEqual({
      code: "invalid_planning_window",
      error: "Planning window must end after it starts.",
    });
  });
});
