import { describe, expect, it } from "vitest";
import { recommendedDailyMinutes, summarizeCourseLoad, type CourseWorkItem } from "@/lib/academics/course-model";
import { estimateTransition } from "./transition-time";

describe("planning basics", () => {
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

});
