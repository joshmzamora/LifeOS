import { describe, expect, it } from "vitest";
import type { Event, Routine, Task } from "@lifeos/core";
import {
  createSchedulePlan,
  type SchedulerInput,
  type SchedulerRules,
} from "./index";

const CREATED_AT = "2026-08-09T00:00:00.000Z";

function rules(overrides: Partial<SchedulerRules> = {}): SchedulerRules {
  return {
    dayStartsAt: "09:00",
    dayEndsAt: "13:00",
    minimumBreakMinutes: 0,
    workingWindows: {},
    timeZone: "UTC",
    ...overrides,
  };
}

function task(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    priority: "normal",
    schedulingType: "flexible",
    completed: false,
    estimatedMinutes: 60,
    ...overrides,
  };
}

function event(id: string, start: string, end: string, overrides: Partial<Event> = {}): Event {
  return {
    id,
    title: id,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    category: "Work",
    schedulingType: "fixed",
    start,
    end,
    ...overrides,
  };
}

function routine(id: string, overrides: Partial<Routine> = {}): Routine {
  return {
    id,
    title: id,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    preferredWindow: { start: "09:00", end: "11:00" },
    daysOfWeek: [1],
    estimatedMinutes: 30,
    schedulingType: "fixed",
    active: true,
    ...overrides,
  };
}

function input(overrides: Partial<SchedulerInput> = {}): SchedulerInput {
  return {
    window: {
      start: "2026-08-10T09:00:00.000Z",
      end: "2026-08-10T13:00:00.000Z",
    },
    events: [],
    tasks: [],
    routines: [],
    rules: rules(),
    ...overrides,
  };
}

describe("DeterministicTimeBlockScheduler", () => {
  it("orders equal-deadline tasks by priority and stable entity id", () => {
    const plan = createSchedulePlan(
      input({
        tasks: [
          task("normal-z"),
          task("high-b", { priority: "high" }),
          task("high-a", { priority: "high" }),
        ],
      }),
    );

    expect(plan.blocks.map((block) => block.entityId)).toEqual([
      "high-a",
      "high-b",
      "normal-z",
    ]);
    expect(plan.blocks.map((block) => block.start)).toEqual([
      "2026-08-10T09:00:00.000Z",
      "2026-08-10T10:00:00.000Z",
      "2026-08-10T11:00:00.000Z",
    ]);
  });

  it("keeps proposed work conflict-free around existing events and required breaks", () => {
    const plan = createSchedulePlan(
      input({
        events: [
          event(
            "meeting",
            "2026-08-10T10:00:00.000Z",
            "2026-08-10T11:00:00.000Z",
          ),
        ],
        tasks: [task("deep-work")],
        rules: rules({ minimumBreakMinutes: 10 }),
      }),
    );

    expect(plan.blocks).toHaveLength(1);
    expect(plan.blocks[0]).toMatchObject({
      entityId: "deep-work",
      start: "2026-08-10T11:10:00.000Z",
      end: "2026-08-10T12:10:00.000Z",
    });
  });

  it("returns an explicit insufficient-capacity reason when no block fits", () => {
    const plan = createSchedulePlan(
      input({
        window: {
          start: "2026-08-10T09:00:00.000Z",
          end: "2026-08-10T10:00:00.000Z",
        },
        events: [
          event(
            "meeting",
            "2026-08-10T09:30:00.000Z",
            "2026-08-10T10:00:00.000Z",
          ),
        ],
        tasks: [task("write", { estimatedMinutes: 45 })],
        rules: rules({ dayEndsAt: "10:00" }),
      }),
    );

    expect(plan.blocks).toEqual([]);
    expect(plan.unscheduled).toEqual([
      expect.objectContaining({
        entityId: "write",
        entityType: "task",
        reason: "insufficient_capacity",
      }),
    ]);
    expect(plan.unscheduledEntityIds).toEqual(["write"]);
  });

  it("uses due-date pressure before priority when capacity can serve only one task", () => {
    const plan = createSchedulePlan(
      input({
        window: {
          start: "2026-08-10T09:00:00.000Z",
          end: "2026-08-10T11:00:00.000Z",
        },
        events: [
          event(
            "meeting",
            "2026-08-10T10:00:00.000Z",
            "2026-08-10T11:00:00.000Z",
          ),
        ],
        tasks: [
          task("later-high", {
            priority: "high",
            due: "2026-08-11T10:00:00.000Z",
          }),
          task("soon-low", {
            priority: "low",
            due: "2026-08-10T10:00:00.000Z",
          }),
        ],
        rules: rules({ dayEndsAt: "11:00" }),
      }),
    );

    expect(plan.blocks.map((block) => block.entityId)).toEqual(["soon-low"]);
    expect(plan.unscheduled).toEqual([
      expect.objectContaining({
        entityId: "later-high",
        reason: "insufficient_capacity",
      }),
    ]);
  });

  it("schedules fixed routine occurrences only inside their preferred window", () => {
    const plan = createSchedulePlan(
      input({
        events: [
          event(
            "standup",
            "2026-08-10T09:00:00.000Z",
            "2026-08-10T09:30:00.000Z",
          ),
        ],
        routines: [routine("exercise")],
        rules: rules({ minimumBreakMinutes: 10 }),
      }),
    );

    expect(plan.blocks).toEqual([
      expect.objectContaining({
        entityId: "exercise",
        entityType: "routine",
        start: "2026-08-10T09:40:00.000Z",
        end: "2026-08-10T10:10:00.000Z",
      }),
    ]);
  });

  it("evaluates planning hours and routine weekdays in America/Chicago during DST", () => {
    const plan = createSchedulePlan({
      window: {
        start: "2026-08-10T05:00:00.000Z",
        end: "2026-08-11T05:00:00.000Z",
      },
      events: [],
      tasks: [task("morning")],
      routines: [
        routine("evening", {
          daysOfWeek: [1],
          preferredWindow: { start: "18:00", end: "19:00" },
        }),
      ],
      rules: rules({
        dayStartsAt: "07:00",
        dayEndsAt: "22:00",
        timeZone: "America/Chicago",
      }),
    });

    expect(plan.blocks).toEqual([
      expect.objectContaining({
        entityId: "morning",
        start: "2026-08-10T12:00:00.000Z",
        end: "2026-08-10T13:00:00.000Z",
      }),
      expect.objectContaining({
        entityId: "evening",
        start: "2026-08-10T23:00:00.000Z",
        end: "2026-08-10T23:30:00.000Z",
      }),
    ]);
  });

  it("handles a 23-hour America/Chicago spring-forward day", () => {
    const plan = createSchedulePlan({
      window: {
        start: "2026-03-08T06:00:00.000Z",
        end: "2026-03-09T05:00:00.000Z",
      },
      events: [],
      tasks: [task("sunday")],
      routines: [],
      rules: rules({
        dayStartsAt: "07:00",
        dayEndsAt: "22:00",
        timeZone: "America/Chicago",
      }),
    });

    expect(plan.blocks[0]).toMatchObject({
      entityId: "sunday",
      start: "2026-03-08T12:00:00.000Z",
      end: "2026-03-08T13:00:00.000Z",
    });
  });

  it("keeps recurring events at the same local wall-clock time across DST", () => {
    const plan = createSchedulePlan({
      window: {
        start: "2026-03-09T05:00:00.000Z",
        end: "2026-03-10T05:00:00.000Z",
      },
      events: [
        event(
          "weekly",
          "2026-03-02T15:00:00.000Z",
          "2026-03-02T16:00:00.000Z",
          { recurrence: { frequency: "weekly", interval: 1, daysOfWeek: [1] } },
        ),
      ],
      tasks: [task("after")],
      routines: [],
      rules: rules({
        dayStartsAt: "09:00",
        dayEndsAt: "12:00",
        timeZone: "America/Chicago",
      }),
    });

    expect(plan.blocks[0]).toMatchObject({
      entityId: "after",
      start: "2026-03-09T15:00:00.000Z",
      end: "2026-03-09T16:00:00.000Z",
    });
  });

  it("returns byte-for-byte equivalent output for identical input", () => {
    const schedulerInput = input({
      events: [
        event(
          "meeting",
          "2026-08-10T11:00:00.000Z",
          "2026-08-10T12:00:00.000Z",
        ),
      ],
      tasks: [task("write", { priority: "high", estimatedMinutes: 45 })],
      routines: [routine("exercise", { schedulingType: "flexible" })],
      rules: rules({ minimumBreakMinutes: 10 }),
    });

    const first = createSchedulePlan(schedulerInput);
    const second = createSchedulePlan(schedulerInput);

    expect(second).toEqual(first);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    expect(first.generatedAt).toBe(schedulerInput.window.start);
  });
});
