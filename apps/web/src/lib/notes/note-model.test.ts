import { describe, expect, it, vi } from "vitest";
import {
  createHandwritingNote,
  createVoiceNote,
  isLifeNote,
  noteSearchText,
  noteTitleFromTranscript,
  touchNote,
} from "./note-model";

describe("note model", () => {
  it("creates a Pencil-first handwriting notebook linked to its day", () => {
    vi.stubGlobal("crypto", { randomUUID: vi.fn().mockReturnValueOnce("note-1").mockReturnValueOnce("page-1") });
    const note = createHandwritingNote(new Date("2026-08-18T03:00:00.000Z"));
    expect(note.id).toBe("note-1");
    expect(note.mode).toBe("handwriting");
    expect(note.ink?.pages).toEqual([{ id: "page-1", strokes: [] }]);
    expect(note.links[0]).toMatchObject({ kind: "date", id: "2026-08-18" });
    expect(isLifeNote(note)).toBe(true);
    vi.unstubAllGlobals();
  });

  it("creates a voice note without inventing transcript text", () => {
    vi.stubGlobal("crypto", { randomUUID: vi.fn().mockReturnValue("voice-1") });
    const note = createVoiceNote(new Date("2026-08-18T03:00:00.000Z"));
    expect(note.mode).toBe("voice");
    expect(note.transcript).toBe("");
    expect(note.audio).toBeUndefined();
    vi.unstubAllGlobals();
  });

  it("derives a short useful title from live transcription", () => {
    expect(noteTitleFromTranscript(
      "Remember to ask the professor about the lab report deadline. Also check the rubric.",
      "Voice note",
    )).toBe("Remember to ask the professor about the lab");
    expect(noteTitleFromTranscript("   ", "Voice note")).toBe("Voice note");
  });

  it("searches titles, transcripts, and LifeOS links", () => {
    const note = {
      ...createVoiceNote(new Date("2026-08-18T03:00:00.000Z")),
      title: "Dynamics lecture",
      transcript: "Angular momentum and rigid body rotation",
      links: [{ kind: "event" as const, id: "class-1", label: "ENGR 2300" }],
    };
    const search = noteSearchText(note);
    expect(search).toContain("dynamics lecture");
    expect(search).toContain("angular momentum");
    expect(search).toContain("engr 2300");
  });

  it("touches a note without changing its identity", () => {
    vi.stubGlobal("crypto", { randomUUID: vi.fn().mockReturnValue("voice-1") });
    const note = createVoiceNote(new Date("2026-08-18T03:00:00.000Z"));
    const next = touchNote(note, { pinned: true }, new Date("2026-08-18T04:00:00.000Z"));
    expect(next.id).toBe(note.id);
    expect(next.pinned).toBe(true);
    expect(next.updatedAt).toBe("2026-08-18T04:00:00.000Z");
    vi.unstubAllGlobals();
  });
});
