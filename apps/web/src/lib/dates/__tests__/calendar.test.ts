import { describe, expect, it } from "vitest";
import type { Event, Routine, Task } from "@lifeos/core";
import {
  DEFAULT_SCHEDULER_RULES,
  deterministicScheduler,
  type SchedulerInput,
} from "@lifeos/scheduler";
import { expandEvents, getWeekDays, startOfWeek } from "../calendar";

const baseEvent: Event = {
  id: "class-1",
  title: "Chemistry",
  start: "2026-08-03T09:00:00.000Z",
  end: "2026-08-03T10:00:00.000Z",
  category: "Class",
  schedulingType: "fixed",
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z",
};

const highPriorityTask: Task = {
  id: "task-high",
  title: "Finish proposal",
  due: "2026-08-10T17:00:00.000Z",
  estimatedMinutes: 60,
  priority: "high",
  schedulingType: "flexible",
  completed: false,
  createdAt: "2026-08-09T12:00:00.000Z",
  updatedAt: "2026-08-09T12:00:00.000Z",
};

const morningRoutine: Routine = {
  id: "routine-1",
  title: "Morning review",
  preferredWindow: { start: "08:00", end: "08:30" },
  daysOfWeek: [1],
  estimatedMinutes: 30,
  schedulingType: "flexible",
  active: true,
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z",
};

function schedulerInput(overrides: Partial<SchedulerInput> = {}): SchedulerInput {
  return {
    window: {
      start: "2026-08-10T05:00:00.000Z",
      end: "2026-08-11T05:00:00.000Z",
    },
    localDate: "2026-08-10",
    timeZone: "America/Chicago",
    planningInstant: "2026-08-10T12:00:00.000Z",
    events: [],
    tasks: [],
    routines: [],
    rules: {
      ...DEFAULT_SCHEDULER_RULES,
      dayStartsAt: "08:00",
      dayEndsAt: "12:00",
      minimumBreakMinutes: 10,
    },
    ...overrides,
  };
}

describe("calendar helpers", () => {
  it("starts a week on Monday", () => {
    const monday = startOfWeek(new Date(2026, 7, 9));
    expect(monday.getDay()).toBe(1);
    expect(monday.getDate()).toBe(3);
    expect(getWeekDays(monday)).toHaveLength(7);
  });

  it("expands weekly events inside the requested range", () => {
    const event: Event = {
      ...baseEvent,
      start: new Date(2026, 7, 3, 9).toISOString(),
      end: new Date(2026, 7, 3, 10).toISOString(),
      recurrence: { frequency: "weekly", interval: 1, daysOfWeek: [1, 3] },
    };
    const occurrences = expandEvents(
      [event],
      new Date(2026, 7, 3),
      new Date(2026, 7, 9, 23, 59),
    );

    expect(occurrences).toHaveLength(2);
    expect(occurrences.map((item) => item.start.getDay())).toEqual([1, 3]);
  });
});

describe("daily planning engine", () => {
  it("fits routines and priority work around fixed events with breaks", () => {
    const fixedEvent: Event = {
      ...baseEvent,
      id: "meeting",
      start: "2026-08-10T14:00:00.000Z",
      end: "2026-08-10T15:00:00.000Z",
    };
    const normalTask: Task = {
      ...highPriorityTask,
      id: "task-normal",
      title: "Read notes",
      due: undefined,
      priority: "normal",
    };
    const input = schedulerInput({
      events: [fixedEvent],
      tasks: [normalTask, highPriorityTask],
      routines: [morningRoutine],
    });

    const plan = deterministicScheduler.createPlan(input);

    expect(plan.blocks.map((block) => block.entityId)).toEqual(["routine-1", "task-high"]);
    expect(plan.blocks[0]?.start).toBe("2026-08-10T13:00:00.000Z");
    expect(plan.blocks[1]?.start).toBe("2026-08-10T15:10:00.000Z");
    expect(plan.unscheduledEntityIds).toContain("task-normal");
  });

  it("returns identical output for identical input", () => {
    const input = schedulerInput({ tasks: [highPriorityTask] });
    expect(deterministicScheduler.createPlan(input)).toEqual(deterministicScheduler.createPlan(input));
  });

  it("respects recurring events when finding open time", () => {
    const recurringClass: Event = {
      ...baseEvent,
      start: "2026-08-03T14:00:00.000Z",
      end: "2026-08-03T15:00:00.000Z",
      recurrence: { frequency: "weekly", interval: 1, daysOfWeek: [1] },
    };
    const longTask: Task = {
      ...highPriorityTask,
      estimatedMinutes: 120,
    };
    const input = schedulerInput({
      events: [recurringClass],
      tasks: [longTask],
      rules: {
        ...DEFAULT_SCHEDULER_RULES,
        dayStartsAt: "09:00",
        dayEndsAt: "12:00",
        minimumBreakMinutes: 10,
      },
    });

    const plan = deterministicScheduler.createPlan(input);

    expect(plan.blocks).toHaveLength(0);
    expect(plan.unscheduledEntityIds).toEqual(["task-high"]);
  });

  it("drops completed work from the next plan", () => {
    const input = schedulerInput({ tasks: [{ ...highPriorityTask, completed: true }] });
    const plan = deterministicScheduler.createPlan(input);
    expect(plan.blocks).toHaveLength(0);
    expect(plan.unscheduledEntityIds).toHaveLength(0);
  });

  it("never schedules new work before the current planning instant", () => {
    const input = schedulerInput({
      planningInstant: "2026-08-10T15:03:00.000Z",
      tasks: [highPriorityTask],
    });
    const plan = deterministicScheduler.createPlan(input);
    expect(plan.blocks[0]?.start).toBe("2026-08-10T15:03:00.000Z");
  });

  it("prioritizes urgency before fixed versus flexible labels", () => {
    const fixedBacklog: Task = {
      ...highPriorityTask,
      id: "fixed-backlog",
      title: "Someday fixed task",
      due: undefined,
      priority: "normal",
      schedulingType: "fixed",
      estimatedMinutes: 30,
    };
    const overduePriority: Task = {
      ...highPriorityTask,
      id: "overdue-priority",
      due: "2026-08-09T17:00:00.000Z",
      estimatedMinutes: 30,
    };
    const plan = deterministicScheduler.createPlan(
      schedulerInput({ tasks: [fixedBacklog, overduePriority] }),
    );
    expect(plan.blocks[0]?.entityId).toBe("overdue-priority");
  });
});
