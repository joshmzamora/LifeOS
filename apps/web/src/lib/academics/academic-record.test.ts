import { describe, expect, it } from "vitest";
import { summarizeCourseGrade, syllabusToWorkItems, type GradeEntry, type SyllabusMilestone } from "./academic-record";

describe("summarizeCourseGrade", () => {
  it("calculates weighted and points-based summaries without inventing missing grades", () => {
    const grades: GradeEntry[] = [
      { id: "g1", courseId: "math", title: "Exam 1", earnedPoints: 90, possiblePoints: 100, weight: 30 },
      { id: "g2", courseId: "math", title: "Homework", earnedPoints: 45, possiblePoints: 50, weight: 10 },
      { id: "g3", courseId: "physics", title: "Quiz", earnedPoints: 8, possiblePoints: 10 },
    ];

    expect(summarizeCourseGrade("math", grades)).toEqual({
      courseId: "math",
      gradedItems: 2,
      weightedPercent: 90,
      pointsPercent: 90,
    });
  });
});

describe("syllabusToWorkItems", () => {
  it("turns dated syllabus milestones into schedulable academic work", () => {
    const milestones: SyllabusMilestone[] = [
      { id: "exam-1", courseId: "math", title: "Exam 1", at: "2026-09-14T14:00:00.000Z", kind: "exam" },
      { id: "reading", courseId: "math", title: "Chapter 4", at: "2026-09-10T14:00:00.000Z", kind: "reading" },
    ];

    const work = syllabusToWorkItems(milestones, 45);
    expect(work).toHaveLength(2);
    expect(work[0]).toMatchObject({ id: "syllabus:exam-1", kind: "exam", priority: "high", estimatedMinutes: 45 });
  });
});
