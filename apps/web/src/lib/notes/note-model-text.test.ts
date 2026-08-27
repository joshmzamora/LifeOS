import { describe, expect, it } from "vitest";
import { createTextNote, isLifeNote, noteSearchText, touchNote } from "./note-model";

describe("text LifeNotes", () => {
  it("creates searchable text notes with tags", () => {
    const note = createTextNote(new Date("2026-08-27T12:00:00Z"));
    const updated = touchNote(note, {
      title: "Neuropixels questions",
      content: "How does spike sorting separate neurons?",
      tags: ["Gu Lab", "EE"],
    }, new Date("2026-08-27T12:05:00Z"));

    expect(updated.mode).toBe("text");
    expect(isLifeNote(updated)).toBe(true);
    expect(noteSearchText(updated)).toContain("spike sorting");
    expect(noteSearchText(updated)).toContain("gu lab");
  });
});