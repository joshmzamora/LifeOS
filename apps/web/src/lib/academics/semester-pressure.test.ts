import { describe, expect, it } from "vitest";
import type { AcademicCourse, CourseWorkItem } from "./course-model";
import { createSemesterPressureSummary } from "./semester-pressure";

const courses: AcademicCourse[] = [{
  id: "phys",
  code: "PHYS 2325",
  title: "Physics",
  institution: "UT Dallas",
  term: "Fall 2026",
  meetings: [],
}];

function work(overrides: Partial<CourseWorkItem>): CourseWorkItem {
  return {
    id: crypto.randomUUID(),
    courseId: "phys",
    title: "Work",
    kind: "assignment",
    due: "2026-08-27T18:00:00-05:00",
    estimatedMinutes: 60,
    ...overrides,
  };
}

describe("semester pressure", () => {
  it("groups open work into upcoming weeks", () => {
    const summary = createSemesterPressureSummary(courses, [
      work({ estimatedMinutes: 180 }),
      work({ due: "2026-09-03T18:00:00-05:00", estimatedMinutes: 120 }),
    ], new Date("2026-08-24T12:00:00-05:00"));
    expect(summary.weeks[0].totalMinutes).toBe(180);
    expect(summary.weeks[1].totalMinutes).toBe(120);
    expect(summary.openItems).toBe(2);
  });

  it("adds pressure for exams and projects", () => {
    const summary = createSemesterPressureSummary(courses, [
      work({ kind: "exam", estimatedMinutes: 420 }),
      work({ kind: "project", estimatedMinutes: 240 }),
    ], new Date("2026-08-24T12:00:00-05:00"));
    expect(summary.weeks[0].majorCount).toBe(2);
    expect(["heavy", "critical"]).toContain(summary.weeks[0].pressure);
  });

  it("signals when meaningful work should start now", () => {
    const summary = createSemesterPressureSummary(courses, [
      work({ kind: "exam", estimatedMinutes: 300 }),
    ], new Date("2026-08-24T12:00:00-05:00"));
    expect(summary.startNow).toBe(true);
    expect(summary.startNowReason).toContain("exam");
  });

  it("ignores non-finite and negative estimates instead of poisoning pressure totals", () => {
    const summary = createSemesterPressureSummary(courses, [
      work({ estimatedMinutes: Number.NaN }),
      work({ estimatedMinutes: Number.POSITIVE_INFINITY }),
      work({ estimatedMinutes: -45 }),
      work({ estimatedMinutes: 120 }),
    ], new Date("2026-08-24T12:00:00-05:00"));

    expect(summary.weeks[0].totalMinutes).toBe(120);
    expect(summary.totalMinutes).toBe(120);
    expect(summary.startNow).toBe(false);
    expect(Number.isFinite(summary.weeks[0].totalMinutes)).toBe(true);
  });
});
