import { describe, expect, it } from "vitest";
import type { LifeNote } from "./note-model";
import { approvedNoteActionCandidates, extractNoteActionCandidates } from "./note-action-candidates";

function voiceNote(transcript: string): LifeNote {
  return {
    version: 1,
    id: "note-actions-1234",
    mode: "voice",
    title: "Lecture recap",
    createdAt: "2026-08-18T10:00:00.000Z",
    updatedAt: "2026-08-18T10:05:00.000Z",
    pinned: false,
    links: [],
    transcript,
  };
}

describe("note action candidates", () => {
  it("extracts explicit commitments without turning general transcript text into tasks", () => {
    const candidates = extractNoteActionCandidates(voiceNote(
      "The lecture covered free body diagrams. I need to email my professor about office hours. I should review chapter four before Friday. The examples were useful.",
    ));

    expect(candidates).toEqual([
      expect.objectContaining({
        title: "Email my professor about office hours",
        confidence: 0.96,
      }),
      expect.objectContaining({
        title: "Review chapter four before Friday",
        confidence: 0.82,
      }),
    ]);
  });

  it("recognizes explicit todo/reminder language and action bullets", () => {
    const candidates = extractNoteActionCandidates(voiceNote(`
Todo: submit the lab report
Remember to register for tutoring
- Review exam equations
- interesting point about thermodynamics
`));

    expect(candidates.map((candidate) => candidate.title)).toEqual([
      "Submit the lab report",
      "Register for tutoring",
      "Review exam equations",
    ]);
  });

  it("does not convert negative statements into action candidates", () => {
    const candidates = extractNoteActionCandidates(voiceNote(
      "I don't need to email the TA. I shouldn't reschedule the lab. No need to buy another textbook.",
    ));
    expect(candidates).toEqual([]);
  });

  it("deduplicates the same action and keeps the stronger signal", () => {
    const candidates = extractNoteActionCandidates(voiceNote(
      "I should submit the report. Todo: submit the report.",
    ));
    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      title: "Submit the report",
      confidence: 0.99,
    });
  });

  it("generates stable ids and applies only explicitly approved candidates", () => {
    const first = extractNoteActionCandidates(voiceNote("I need to email my professor. I need to finish homework."));
    const second = extractNoteActionCandidates(voiceNote("I need to email my professor. I need to finish homework."));
    expect(first.map((candidate) => candidate.id)).toEqual(second.map((candidate) => candidate.id));

    const approved = approvedNoteActionCandidates(first, [first[1]?.id ?? ""]);
    expect(approved).toHaveLength(1);
    expect(approved[0]?.title).toBe("Finish homework");
  });

  it("returns no actions for handwriting notes without a transcript", () => {
    const handwriting: LifeNote = {
      ...voiceNote(""),
      mode: "handwriting",
      ink: { pages: [] },
    };
    expect(extractNoteActionCandidates(handwriting)).toEqual([]);
  });
});
