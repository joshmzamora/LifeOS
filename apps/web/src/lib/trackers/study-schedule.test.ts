import { describe, expect, it } from "vitest";
import { studyScheduleFor } from "./study-schedule";

describe("Track's study schedule", () => {
  it("shows each profile its own classes, never Josh's", () => {
    const codes = (id: string) => studyScheduleFor(id).courses.map((course) => course.code);
    expect(codes("joel")).toContain("CHEM 1311");
    expect(codes("arav")).toContain("ECON 2301");
    for (const id of ["joel", "arav"]) {
      expect(codes(id)).not.toContain("ENGR 2300");
      expect(studyScheduleFor(id).online).toBeUndefined();
    }
    expect(codes("josh")).toContain("ENGR 2300");
    expect(studyScheduleFor(null)).toEqual({ courses: [], meetings: [] });
  });

  it("lists a day's meetings in order with readable times", () => {
    const monday = studyScheduleFor("joel").meetings.filter((meeting) => meeting.day === 1);
    expect(monday.map((meeting) => meeting.start)).toEqual(["9:00 AM", "10:00 AM", "1:00 PM", "4:00 PM"]);
    const known = new Set(studyScheduleFor("joel").courses.map((course) => course.id));
    expect(monday.every((meeting) => known.has(meeting.courseId))).toBe(true);
  });
});
