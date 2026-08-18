import { describe, expect, it } from "vitest";
import { approvedSyllabusCandidates, parseSyllabusText } from "./syllabus-import";

const OPTIONS = {
  courseId: "mech-1208",
  defaultYear: 2026,
  sourceLabel: "MECH 1208 syllabus",
};

describe("syllabus import review", () => {
  it("extracts reviewable dates and section hints without applying anything", () => {
    const review = parseSyllabusText(`
Section: 001
Instructor: Dr. Ada Lovelace
Location: ECSW 1.315
Homework 1 due 8/31 at 11:59 PM
Exam 1 - September 23
Project presentation: Nov 18, 2026 2:30 PM
Final Exam: December 9, 2026 at 2 PM
`, OPTIONS);

    expect(review.section).toEqual({
      sectionCode: "001",
      professor: "Dr. Ada Lovelace",
      location: "ECSW 1.315",
    });
    expect(review.candidates).toEqual([
      expect.objectContaining({
        courseId: "mech-1208",
        title: "Homework 1",
        kind: "assignment",
        date: "2026-08-31",
        time: "23:59",
        confidence: 0.98,
      }),
      expect.objectContaining({
        title: "Exam 1",
        kind: "exam",
        date: "2026-09-23",
        confidence: 0.92,
      }),
      expect.objectContaining({
        title: "Project presentation",
        kind: "project",
        date: "2026-11-18",
        time: "14:30",
      }),
      expect.objectContaining({
        title: "Final Exam",
        kind: "exam",
        date: "2026-12-09",
        time: "14:00",
      }),
    ]);
    expect(review.candidates[1]).not.toHaveProperty("time");
    expect(review.warnings).toEqual([]);
  });

  it("does not invent a year when a date has no resolvable year", () => {
    const review = parseSyllabusText("Exam 1: September 23", { courseId: "course" });
    expect(review.candidates).toEqual([]);
    expect(review.warnings).toEqual(["Line 1: date could not be resolved without a year."]);
  });

  it("rejects impossible dates and reports them for review", () => {
    const review = parseSyllabusText("Homework due 2/30/2026", { courseId: "course" });
    expect(review.candidates).toEqual([]);
    expect(review.warnings).toEqual(["Line 1: date could not be resolved."]);
  });

  it("deduplicates repeated milestones and keeps stable candidate ids", () => {
    const input = "Exam 1 - Sep 23\nExam 1 - Sep 23";
    const first = parseSyllabusText(input, OPTIONS);
    const second = parseSyllabusText(input, OPTIONS);
    expect(first.candidates).toHaveLength(1);
    expect(second.candidates[0]?.id).toBe(first.candidates[0]?.id);
  });

  it("returns only explicitly approved candidates", () => {
    const review = parseSyllabusText("Exam 1 - Sep 23\nHomework 2 due 9/30", OPTIONS);
    const approvedId = review.candidates.find((candidate) => candidate.kind === "exam")?.id;
    expect(approvedId).toBeTruthy();
    const approved = approvedSyllabusCandidates(review, approvedId ? [approvedId] : []);
    expect(approved).toHaveLength(1);
    expect(approved[0]?.kind).toBe("exam");
  });
});