import { describe, expect, it } from "vitest";
import type { Constraint, Event, Routine, Task } from "@lifeos/core";
import {
  createDeterministicScheduler,
  fingerprintSchedulerInput,
  normalizeSchedulerInput,
  sha256Hex,
  type SchedulerInput,
} from "./index";

const CREATED = "2026-08-09T12:00:00.000Z";
const MONDAY = "2026-08-10";

function task(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    priority: "normal",
    schedulingType: "flexible",
    completed: false,
    estimatedMinutes: 60,
    createdAt: CREATED,
    updatedAt: CREATED,
    ...overrides,
  };
}

function event(id: string, start: string, end: string): Event {
  return {
    id,
    title: id,
    start,
    end,
    category: "fixed",
    schedulingType: "fixed",
    createdAt: CREATED,
    updatedAt: CREATED,
  };
}

function routine(id: string, overrides: Partial<Routine> = {}): Routine {
  return {
    id,
    title: id,
    preferredWindow: { start: "18:00", end: "20:00" },
    daysOfWeek: [1],
    estimatedMinutes: 30,
    schedulingType: "flexible",
    active: true,
    createdAt: CREATED,
    updatedAt: CREATED,
    ...overrides,
  };
}

function constraint(
  id: string,
  kind: Constraint["kind"],
  strength: Constraint["strength"],
  rule: Record<string, unknown>,
): Constraint {
  return {
    id,
    title: id,
    enabled: true,
    strength,
    kind,
    rule,
    constraintSource: "user",
    createdAt: CREATED,
    updatedAt: CREATED,
  };
}

function input(overrides: Partial<SchedulerInput> = {}): SchedulerInput {
  return {
    window: {
      start: `${MONDAY}T07:00:00.000Z`,
      end: `${MONDAY}T22:00:00.000Z`,
    },
    asOf: `${MONDAY}T07:00:00.000Z`,
    timezone: "UTC",
    events: [],
    tasks: [],
    routines: [],
    planningPreferences: {
      timezone: "UTC",
      dayStartsAt: "07:00",
      dayEndsAt: "22:00",
      defaultMinimumBreakMinutes: 0,
    },
    rules: { minimumBreakMinutes: 0 },
    ...overrides,
  };
}

function blockFor(result: ReturnType<ReturnType<typeof createDeterministicScheduler>["createPlan"]>, id: string) {
  return result.blocks.find((block) => block.entityId === id);
}

describe("LifeOS deterministic scheduler", () => {
  it("orders deadline urgency ahead of ordinary priority", () => {
    const result = createDeterministicScheduler().createPlan(
      input({
        tasks: [
          task("ordinary-high", { priority: "high" }),
          task("due-soon", { priority: "low", due: `${MONDAY}T08:00:00.000Z` }),
        ],
      }),
    );

    expect(blockFor(result, "due-soon")?.start).toBe(`${MONDAY}T07:00:00.000Z`);
    expect(blockFor(result, "ordinary-high")?.start).toBe(`${MONDAY}T08:00:00.000Z`);
  });

  it("never lets a soft preference violate a hard blocked interval", () => {
    const result = createDeterministicScheduler().createPlan(
      input({
        tasks: [task("focus")],
        constraints: [
          constraint("hard-block", "blocked_time", "hard", {
            start: "08:00",
            end: "09:00",
          }),
          constraint("soft-window", "preferred_window", "soft", {
            start: "08:00",
            end: "10:00",
          }),
        ],
      }),
    );

    expect(blockFor(result, "focus")?.start).toBe(`${MONDAY}T09:00:00.000Z`);
  });

  it("expands routine occurrences with stable occurrence-derived block ids", () => {
    const result = createDeterministicScheduler().createPlan(
      input({
        window: {
          start: "2026-08-10T07:00:00.000Z",
          end: "2026-08-13T22:00:00.000Z",
        },
        routines: [routine("gym", { daysOfWeek: [1, 3] })],
      }),
    );

    const gym = result.blocks.filter((block) => block.entityId === "gym");
    expect(gym).toHaveLength(2);
    expect(gym.map((block) => block.start)).toEqual([
      "2026-08-10T18:00:00.000Z",
      "2026-08-12T18:00:00.000Z",
    ]);
    expect(gym[0]!.id).toContain("routine:gym:2026-08-10");
    expect(gym[1]!.id).toContain("routine:gym:2026-08-12");
  });

  it("does not invent a duration when task duration evidence is absent", () => {
    const result = createDeterministicScheduler().createPlan(
      input({ tasks: [task("unknown", { estimatedMinutes: undefined })] }),
    );

    expect(result.blocks).toHaveLength(0);
    expect(result.unscheduled).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ entityId: "unknown", code: "missing_duration" }),
      ]),
    );
  });

  it("uses lexical entity ids as the final deterministic tie-break", () => {
    const result = createDeterministicScheduler().createPlan(
      input({
        tasks: [task("b"), task("a")],
        rules: {
          minimumBreakMinutes: 0,
          workingWindows: { 1: [{ start: "07:00", end: "08:00" }] },
        },
      }),
    );

    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0]!.entityId).toBe("a");
    expect(result.unscheduled).toEqual(
      expect.arrayContaining([expect.objectContaining({ entityId: "b", code: "no_available_capacity" })]),
    );
  });

  it("produces identical SHA-256 fingerprints regardless of input collection order", () => {
    const forward = input({ tasks: [task("a"), task("b")] });
    const reverse = input({ tasks: [task("b"), task("a")] });

    expect(fingerprintSchedulerInput(normalizeSchedulerInput(forward))).toBe(
      fingerprintSchedulerInput(normalizeSchedulerInput(reverse)),
    );
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("retains a still-valid previous block when a weaker soft preference changes", () => {
    const scheduler = createDeterministicScheduler();
    const first = scheduler.createPlan(input({ tasks: [task("stable")] }));
    const second = scheduler.createPlan(
      input({
        tasks: [task("stable")],
        planningPreferences: {
          timezone: "UTC",
          dayStartsAt: "07:00",
          dayEndsAt: "22:00",
          defaultMinimumBreakMinutes: 0,
          preferredWorkWindows: [{ start: "12:00", end: "13:00" }],
        },
        previousActivePlan: { plan: first.plan, blocks: first.blocks },
      }),
    );

    expect(blockFor(first, "stable")?.start).toBe(`${MONDAY}T07:00:00.000Z`);
    expect(blockFor(second, "stable")?.start).toBe(`${MONDAY}T07:00:00.000Z`);
    expect(second.plan.inputFingerprint).not.toBe(first.plan.inputFingerprint);
  });

  it("honors bounded displacement limits when replanning prior blocks", () => {
    const scheduler = createDeterministicScheduler();
    const previous = scheduler.createPlan(
      input({
        window: { start: `${MONDAY}T07:00:00.000Z`, end: `${MONDAY}T11:00:00.000Z` },
        tasks: [task("low-a", { priority: "low" }), task("low-b", { priority: "low" })],
      }),
    );

    const limited = scheduler.createPlan(
      input({
        window: { start: `${MONDAY}T07:00:00.000Z`, end: `${MONDAY}T11:00:00.000Z` },
        tasks: [
          task("low-a", { priority: "low" }),
          task("low-b", { priority: "low" }),
          task("urgent", {
            priority: "high",
            estimatedMinutes: 120,
            due: `${MONDAY}T09:00:00.000Z`,
          }),
        ],
        rules: { minimumBreakMinutes: 0, maxDisplacedBlocks: 1 },
        previousActivePlan: { plan: previous.plan, blocks: previous.blocks },
      }),
    );

    expect(blockFor(limited, "low-a")?.start).toBe(`${MONDAY}T07:00:00.000Z`);
    expect(blockFor(limited, "low-b")?.start).toBe(`${MONDAY}T08:00:00.000Z`);
    expect(limited.unscheduled).toEqual(
      expect.arrayContaining([expect.objectContaining({ entityId: "urgent", code: "no_available_capacity" })]),
    );
  });

  it("can displace lower-ranked previous blocks within the configured bound", () => {
    const scheduler = createDeterministicScheduler();
    const previous = scheduler.createPlan(
      input({
        window: { start: `${MONDAY}T07:00:00.000Z`, end: `${MONDAY}T11:00:00.000Z` },
        tasks: [task("low-a", { priority: "low" }), task("low-b", { priority: "low" })],
      }),
    );
    const replanned = scheduler.createPlan(
      input({
        window: { start: `${MONDAY}T07:00:00.000Z`, end: `${MONDAY}T11:00:00.000Z` },
        tasks: [
          task("low-a", { priority: "low" }),
          task("low-b", { priority: "low" }),
          task("urgent", {
            priority: "high",
            estimatedMinutes: 120,
            due: `${MONDAY}T09:00:00.000Z`,
          }),
        ],
        rules: { minimumBreakMinutes: 0, maxDisplacedBlocks: 3 },
        previousActivePlan: { plan: previous.plan, blocks: previous.blocks },
      }),
    );

    expect(blockFor(replanned, "urgent")?.start).toBe(`${MONDAY}T07:00:00.000Z`);
    expect(blockFor(replanned, "low-a")?.start).toBe(`${MONDAY}T09:00:00.000Z`);
    expect(blockFor(replanned, "low-b")?.start).toBe(`${MONDAY}T10:00:00.000Z`);
  });

  it("schedules overdue tasks as early as possible instead of enforcing an expired deadline", () => {
    const result = createDeterministicScheduler().createPlan(
      input({
        events: [event("busy", `${MONDAY}T07:00:00.000Z`, `${MONDAY}T08:00:00.000Z`)],
        tasks: [task("overdue", { due: "2026-08-09T20:00:00.000Z" })],
      }),
    );

    expect(blockFor(result, "overdue")?.start).toBe(`${MONDAY}T08:00:00.000Z`);
    expect(result.unscheduled.find((item) => item.entityId === "overdue")).toBeUndefined();
  });

  it("distinguishes deadline infeasibility from general capacity exhaustion", () => {
    const deadline = createDeterministicScheduler().createPlan(
      input({
        events: [event("early-busy", `${MONDAY}T07:00:00.000Z`, `${MONDAY}T08:00:00.000Z`)],
        tasks: [task("deadline", { due: `${MONDAY}T08:00:00.000Z` })],
      }),
    );
    expect(deadline.unscheduled).toEqual(
      expect.arrayContaining([expect.objectContaining({ entityId: "deadline", code: "deadline_infeasible" })]),
    );

    const capacity = createDeterministicScheduler().createPlan(
      input({
        events: [event("all-day", `${MONDAY}T07:00:00.000Z`, `${MONDAY}T22:00:00.000Z`)],
        tasks: [task("capacity")],
      }),
    );
    expect(capacity.unscheduled).toEqual(
      expect.arrayContaining([expect.objectContaining({ entityId: "capacity", code: "no_available_capacity" })]),
    );
  });

  it("fails closed for an unsupported applicable hard constraint and freezes plan output", () => {
    const result = createDeterministicScheduler().createPlan(
      input({
        tasks: [task("blocked")],
        constraints: [constraint("future-hard-rule", "custom", "hard", { mode: "unknown" })],
      }),
    );

    expect(result.unscheduled).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          entityId: "blocked",
          code: "unsupported_hard_constraint",
          blockingConstraintIds: ["future-hard-rule"],
        }),
      ]),
    );
    expect(Object.isFrozen(result.plan)).toBe(true);
    expect(Object.isFrozen(result.blocks)).toBe(true);
  });
});
