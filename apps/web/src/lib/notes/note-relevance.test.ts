import type { Event } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import type { LifeNote } from "./note-model";
import { relevantNoteForEvent } from "./note-relevance";

function event(overrides: Partial<Event> = {}): Event {
  return {
    id: "event-1",
    title: "MECH 1208 Lecture",
    start: "2026-08-20T15:00:00.000Z",
    end: "2026-08-20T16:15:00.000Z",
    category: "Class",
    schedulingType: "fixed",
    createdAt: "2026-08-01T12:00:00.000Z",
    updatedAt: "2026-08-01T12:00:00.000Z",
    ...overrides,
  };
}

function note(id: string, links: LifeNote["links"], updatedAt = "2026-08-19T20:00:00.000Z"): LifeNote {
  return {
    version: 1,
    id,
    mode: "handwriting",
    title: `Notebook ${id}`,
    createdAt: updatedAt,
    updatedAt,
    pinned: false,
    links,
    ink: { pages: [] },
  };
}

describe("relevant note for event", () => {
  it("prefers a note explicitly linked to the event", () => {
    const direct = note("note-direct", [{ kind: "event", id: "event-1", label: "MECH 1208 Lecture" }]);
    const course = note("note-course", [{ kind: "course", id: "course-1", label: "MECH 1208 · Introduction to Mechanical Engineering" }]);
    const match = relevantNoteForEvent([course, direct], event());
    expect(match?.note.id).toBe("note-direct");
    expect(match?.relevance).toBe(0.99);
  });

  it("surfaces the latest course-linked notebook before the matching class", () => {
    const older = note("note-old", [{ kind: "course", id: "course-1", label: "MECH 1208 · Introduction to Mechanical Engineering" }], "2026-08-18T20:00:00.000Z");
    const latest = note("note-new", [{ kind: "course", id: "course-1", label: "MECH 1208 · Introduction to Mechanical Engineering" }], "2026-08-19T20:00:00.000Z");
    const match = relevantNoteForEvent([older, latest], event());
    expect(match?.note.id).toBe("note-new");
    expect(match?.reason).toBe("From this course");
  });

  it("does not surface an unrelated course note", () => {
    const unrelated = note("note-ee", [{ kind: "course", id: "course-2", label: "ECS 1100 · Introduction to Engineering" }]);
    expect(relevantNoteForEvent([unrelated], event())).toBeNull();
  });

  it("does not use a note updated after the upcoming class has started", () => {
    const future = note("note-future", [{ kind: "course", id: "course-1", label: "MECH 1208 · Introduction to Mechanical Engineering" }], "2026-08-20T17:00:00.000Z");
    expect(relevantNoteForEvent([future], event())).toBeNull();
  });
});
