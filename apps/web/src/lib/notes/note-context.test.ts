import { describe, expect, it } from "vitest";
import type { LifeOSSnapshot } from "@lifeos/core";
import type { AcademicCourse } from "@/lib/academics/course-model";
import { createVoiceNote, touchNote } from "./note-model";
import { approvedNoteLinks, suggestNoteContext } from "./note-context";

const emptySnapshot: LifeOSSnapshot = {
  events: [],
  tasks: [],
  routines: [],
  workSessions: [],
  schemaVersion: 2,
};

describe("suggestNoteContext", () => {
  it("strongly associates a note created during an event", () => {
    const note = createVoiceNote(new Date("2026-08-18T15:15:00.000Z"));
    const snapshot: LifeOSSnapshot = {
      ...emptySnapshot,
      events: [{
        id: "lecture",
        title: "MECH 1208 Lecture",
        start: "2026-08-18T15:00:00.000Z",
        end: "2026-08-18T16:15:00.000Z",
        category: "class",
        schedulingType: "fixed",
        createdAt: "2026-08-17T12:00:00.000Z",
        updatedAt: "2026-08-17T12:00:00.000Z",
      }],
    };

    const suggestions = suggestNoteContext({ note, snapshot });
    expect(suggestions[0]).toMatchObject({ kind: "event", id: "lecture" });
    expect(suggestions[0].confidence).toBeGreaterThan(0.9);
  });

  it("can infer the course from the class event without mutating the note", () => {
    const note = createVoiceNote(new Date("2026-08-18T15:15:00.000Z"));
    const course: AcademicCourse = {
      id: "mech-1208",
      code: "MECH 1208",
      title: "Introduction to Mechanical Engineering",
      institution: "UT Dallas",
      term: "Fall 2026",
      meetings: [],
    };
    const snapshot: LifeOSSnapshot = {
      ...emptySnapshot,
      events: [{
        id: "lecture",
        title: "MECH 1208 Lecture",
        start: "2026-08-18T15:00:00.000Z",
        end: "2026-08-18T16:15:00.000Z",
        category: "class",
        schedulingType: "fixed",
        createdAt: "2026-08-17T12:00:00.000Z",
        updatedAt: "2026-08-17T12:00:00.000Z",
      }],
    };

    const suggestions = suggestNoteContext({ note, snapshot, courses: [course] });
    expect(suggestions.some((item) => item.kind === "course" && item.id === course.id)).toBe(true);
    expect(note.links.some((link) => link.id === course.id)).toBe(false);
  });

  it("proposes a task link from a matching transcript and only materializes approved supported links", () => {
    const note = touchNote(
      createVoiceNote(new Date("2026-08-18T12:00:00.000Z")),
      { transcript: "I need to finish the controls homework before tomorrow." },
      new Date("2026-08-18T12:05:00.000Z"),
    );
    const snapshot: LifeOSSnapshot = {
      ...emptySnapshot,
      tasks: [{
        id: "controls-homework",
        title: "Finish controls homework",
        priority: "high",
        schedulingType: "flexible",
        completed: false,
        createdAt: "2026-08-17T12:00:00.000Z",
        updatedAt: "2026-08-17T12:00:00.000Z",
      }],
    };

    const suggestions = suggestNoteContext({ note, snapshot });
    const taskSuggestion = suggestions.find((item) => item.kind === "task");
    expect(taskSuggestion?.id).toBe("controls-homework");
    expect(approvedNoteLinks(taskSuggestion ? [taskSuggestion] : [])).toEqual([
      { kind: "task", id: "controls-homework", label: "Finish controls homework" },
    ]);
  });
});
