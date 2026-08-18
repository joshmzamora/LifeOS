import { describe, expect, it } from "vitest";
import {
  loadAcademicWorkspace,
  saveAcademicWorkspace,
  upsertGradeEntry,
  upsertSyllabusMilestone,
} from "./academic-workspace";

function storage(initial?: string) {
  let value = initial ?? null;
  return {
    getItem: () => value,
    setItem: (_key: string, next: string) => { value = next; },
    read: () => value,
  };
}

describe("academic workspace v2", () => {
  it("migrates the existing v1 course/work payload without losing anything", () => {
    const old = storage(JSON.stringify({
      version: 1,
      courses: [{
        id: "math",
        code: "MATH 2419",
        title: "Calculus III",
        institution: "Dallas College",
        term: "Fall 2026",
        meetings: [],
      }],
      work: [{
        id: "hw",
        courseId: "math",
        title: "Homework 1",
        kind: "assignment",
        due: "2026-08-30T23:59:00.000Z",
        estimatedMinutes: 60,
      }],
    }));

    const migrated = loadAcademicWorkspace(old);
    expect(migrated.version).toBe(2);
    expect(migrated.courses[0]?.code).toBe("MATH 2419");
    expect(migrated.work[0]?.id).toBe("hw");
    expect(migrated.sections).toEqual([]);
    expect(migrated.syllabus).toEqual([]);
    expect(migrated.grades).toEqual([]);
  });

  it("persists syllabus and grade data alongside the existing workload", () => {
    const memory = storage();
    let workspace = loadAcademicWorkspace(memory);
    workspace = upsertSyllabusMilestone(workspace, {
      id: "exam-1",
      courseId: workspace.courses[0]?.id ?? "course",
      title: "Exam 1",
      at: "2026-09-15T15:00:00.000Z",
      kind: "exam",
    });
    workspace = upsertGradeEntry(workspace, {
      id: "quiz-1",
      courseId: workspace.courses[0]?.id ?? "course",
      title: "Quiz 1",
      earnedPoints: 9,
      possiblePoints: 10,
    });

    saveAcademicWorkspace(memory, workspace);
    const restored = loadAcademicWorkspace(memory);
    expect(restored.syllabus?.[0]?.id).toBe("exam-1");
    expect(restored.grades?.[0]?.earnedPoints).toBe(9);
    expect(JSON.parse(memory.read() ?? "{}").version).toBe(2);
  });
});
