import { describe, expect, it } from "vitest";
import { EMPTY_SNAPSHOT, type Event, type WorkSession } from "@lifeos/core";
import { recommendedDailyMinutes, summarizeCourseLoad, type CourseWorkItem } from "@/lib/academics/course-model";
import { chooseRoutinePlacements, type AdaptiveRoutinePolicy } from "./adaptive-routine";
import { classifyGap } from "./gap-intelligence";
import { interruptionImpact } from "./interruption-actions";
import { planningHorizonWindow, summarizePlanningHorizon } from "./life-horizon";
import { estimateTransition } from "./transition-time";

describe("next-generation planning primitives", () => {
  it("classifies useful gaps without filling every minute", () => {
    expect(classifyGap({ start: "x", end: "y", minutes: 30 }).use).toBe("quick-task");
    expect(classifyGap({ start: "x", end: "y", minutes: 10 }).use).toBe("transition");
    expect(classifyGap({ start: "x", end: "y", minutes: 90, highPriorityWorkMinutes: 120 }).use).toBe("deep-work");
  });

  it("reserves preparation plus travel time", () => {
    const estimate = estimateTransition("2026-08-24T10:00:00-05:00", { minutes: 10, preparationMinutes: 5 });
    expect(estimate.totalMinutes).toBe(15);
    expect(estimate.leaveBy).toContain("14:45:00.000Z");
  });

  it("spreads course workload toward deadlines", () => {
    const now = new Date("2026-08-24T12:00:00Z");
    const work: CourseWorkItem[] = [{
      id: "calc-1",
      courseId: "calc3",
      title: "Homework",
      kind: "assignment",
      due: "2026-08-26T12:00:00Z",
      estimatedMinutes: 180,
    }];
    expect(summarizeCourseLoad("calc3", work, now).urgentMinutes).toBe(180);
    expect(recommendedDailyMinutes(work[0], now)).toBe(90);
  });

  it("scores flexible routines instead of hard-coding one exact slot", () => {
    const policy: AdaptiveRoutinePolicy = {
      id: "upper-a",
      title: "Upper",
      timesPerWeek: 1,
      minimumMinutes: 60,
      preferredMinutes: 75,
      preferredDays: [1, 3],
      recoveryHours: 36,
      priority: "important",
    };
    expect(chooseRoutinePlacements(policy, [
      { day: 2, startTime: "16:00", availableMinutes: 80, hoursSincePrevious: 48 },
      { day: 1, startTime: "15:30", availableMinutes: 75, hoursSincePrevious: 48 },
    ])[0].day).toBe(1);
  });

  it("models interruption actions as replanning inputs", () => {
    expect(interruptionImpact({ action: "running_late", sessionId: "s1", requestedAt: "2026-08-24T17:00:00Z" }).extraMinutes).toBe(15);
  });

  it("exposes now, today, week and semester planning windows", () => {
    const now = new Date("2026-08-24T12:00:00Z");
    expect(planningHorizonWindow("now", now).end.getTime() - now.getTime()).toBe(2 * 60 * 60 * 1000);
    expect(planningHorizonWindow("semester", now).end.getTime()).toBeGreaterThan(planningHorizonWindow("week", now).end.getTime());
  });

  it("counts recurring event occurrences in the active planning horizon", () => {
    const recurringClass: Event = {
      id: "class",
      title: "Class",
      start: "2026-08-03T10:00:00-05:00",
      end: "2026-08-03T11:00:00-05:00",
      recurrence: { frequency: "weekly", interval: 1, daysOfWeek: [1] },
      category: "Class",
      schedulingType: "fixed",
      createdAt: "2026-08-01T00:00:00Z",
      updatedAt: "2026-08-01T00:00:00Z",
    };
    const summary = summarizePlanningHorizon(
      { ...EMPTY_SNAPSHOT, events: [recurringClass] },
      "today",
      new Date("2026-08-24T12:00:00-05:00"),
    );
    expect(summary.fixedCommitments).toBe(1);
  });

  it("counts sessions that overlap a horizon even when they started before it", () => {
    const session: WorkSession = {
      id: "overnight",
      taskId: "task",
      plannedStart: "2026-08-23T23:30:00-05:00",
      plannedEnd: "2026-08-24T00:30:00-05:00",
      status: "planned",
      planFingerprint: "plan",
      planningWindow: { start: "2026-08-23T23:30:00-05:00", end: "2026-08-24T00:30:00-05:00" },
      chunk: { index: 0, count: 1, plannedMinutes: 60 },
      schedulerReason: "test",
      provenance: { kind: "scheduler" },
      createdAt: "2026-08-23T00:00:00Z",
      updatedAt: "2026-08-23T00:00:00Z",
    };
    const summary = summarizePlanningHorizon(
      { ...EMPTY_SNAPSHOT, workSessions: [session] },
      "today",
      new Date("2026-08-24T12:00:00-05:00"),
    );
    expect(summary.plannedSessions).toBe(1);
  });
});
