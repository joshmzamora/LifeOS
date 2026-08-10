import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { LifeOSSnapshot } from "@lifeos/core";
import { DEFAULT_PREFERENCES } from "@/lib/preferences/preferences";
import {
  beginCoordinatorSubmission,
  CoordinatorComposer,
  coordinatorExamples,
  endCoordinatorSubmission,
  mergeVoiceText,
  speechPlaybackErrorMessage,
  speechTranscriptFromEvent,
  speechVoiceNameQuality,
  speechVoiceScore,
  voiceRecognitionErrorMessage,
} from "./coordinator-composer";

const EMPTY: LifeOSSnapshot = { schemaVersion: 2, events: [], tasks: [], routines: [], workSessions: [] };

describe("conversational coordinator UI", () => {
  it("accepts only one submission when Enter and the form submit in the same event", () => {
    const submission = { current: false };

    expect(beginCoordinatorSubmission(submission)).toBe(true);
    expect(beginCoordinatorSubmission(submission)).toBe(false);
  });

  it("keeps the submission locked through the event, then accepts the next turn", async () => {
    const submission = { current: false };

    expect(beginCoordinatorSubmission(submission)).toBe(true);
    endCoordinatorSubmission(submission);
    expect(beginCoordinatorSubmission(submission)).toBe(false);

    await Promise.resolve();

    expect(beginCoordinatorSubmission(submission)).toBe(true);
  });

  it("offers an immediately actionable example in an empty workspace", () => {
    expect(coordinatorExamples(EMPTY)).toContain("I need to finish the safety report before Friday. It’ll take two hours.");
  });

  it("uses a real planned task instead of a hard-coded Physics example", () => {
    const examples = coordinatorExamples({
      ...EMPTY,
      tasks: [{
        id: "task-1", title: "Safety review", estimatedMinutes: 60, priority: "normal", schedulingType: "flexible", completed: false,
        createdAt: "2026-08-09T12:00:00.000Z", updatedAt: "2026-08-09T12:00:00.000Z",
      }],
      workSessions: [{
        id: "session-1", taskId: "task-1", plannedStart: "2026-08-10T16:00:00.000Z", plannedEnd: "2026-08-10T17:00:00.000Z", status: "planned",
        createdAt: "2026-08-09T12:00:00.000Z", updatedAt: "2026-08-09T12:00:00.000Z", planFingerprint: "plan",
        planningWindow: { start: "2026-08-10T12:00:00.000Z", end: "2026-08-10T22:00:00.000Z" },
        chunk: { index: 0, count: 1, plannedMinutes: 60 }, schedulerReason: "Scheduled.", provenance: { kind: "scheduler" },
      }],
    });
    expect(examples).toContain("Move Safety review to tomorrow.");
    expect(examples.join(" ")).not.toContain("physics");
  });

  it("combines final and interim speech without losing dictated words", () => {
    expect(speechTranscriptFromEvent({
      results: [
        { 0: { transcript: "Move my lab" }, isFinal: true },
        { 0: { transcript: "to tomorrow afternoon" }, isFinal: false },
      ],
    })).toEqual({
      finalTranscript: "Move my lab",
      interimTranscript: "to tomorrow afternoon",
      transcript: "Move my lab to tomorrow afternoon",
    });
  });

  it("appends dictation to a typed prefix and keeps useful microphone errors", () => {
    expect(mergeVoiceText("Also", "move calculus to Friday")).toBe("Also move calculus to Friday");
    expect(mergeVoiceText("", "replan tonight")).toBe("replan tonight");
    expect(voiceRecognitionErrorMessage("not-allowed")).toContain("Microphone access is blocked");
    expect(voiceRecognitionErrorMessage("no-speech")).toContain("did not catch any speech");
  });

  it("turns speech playback failures into actionable guidance without treating cancellations as errors", () => {
    expect(speechPlaybackErrorMessage("not-allowed")).toContain("Tap Voice replies off and back on");
    expect(speechPlaybackErrorMessage("audio-busy")).toContain("media volume");
    expect(speechPlaybackErrorMessage("canceled")).toBe("");
    expect(speechPlaybackErrorMessage("interrupted")).toBe("");
  });

  it("prefers an exact local speech voice over weaker language matches", () => {
    const exactLocal = speechVoiceScore({ lang: "en-US", localService: true, default: false }, "en-US");
    const exactRemote = speechVoiceScore({ lang: "en-US", localService: false, default: false }, "en-US");
    const sameLanguage = speechVoiceScore({ lang: "en-GB", localService: true, default: true }, "en-US");
    const unrelated = speechVoiceScore({ lang: "fr-FR", localService: true, default: true }, "en-US");

    expect(exactLocal).toBeGreaterThan(exactRemote);
    expect(exactRemote).toBeGreaterThan(sameLanguage);
    expect(unrelated).toBeLessThan(sameLanguage);
  });

  it("ranks natural and premium voices above compact synthetic fallbacks", () => {
    expect(speechVoiceNameQuality("Microsoft Aria Online (Natural) - English (United States)"))
      .toBeGreaterThan(speechVoiceNameQuality("Microsoft David Desktop"));
    expect(speechVoiceNameQuality("Siri Voice 1")).toBeGreaterThan(0);
    expect(speechVoiceNameQuality("Samantha")).toBeGreaterThan(0);
    expect(speechVoiceNameQuality("English (US) Compact")).toBeLessThan(0);

    const naturalRemote = speechVoiceScore({
      lang: "en-US",
      localService: false,
      default: false,
      name: "Microsoft Aria Online (Natural) - English (United States)",
    }, "en-US");
    const genericLocal = speechVoiceScore({
      lang: "en-US",
      localService: true,
      default: true,
      name: "Generic English",
    }, "en-US");
    expect(naturalRemote).toBeGreaterThan(genericLocal);
  });

  it("renders voice-first guidance and accessible microphone, reply, and hands-free controls", () => {
    const html = renderToStaticMarkup(createElement(CoordinatorComposer, {
      snapshot: EMPTY,
      preferences: DEFAULT_PREFERENCES,
      onPropose: async () => { throw new Error("not submitted"); },
      onApply: async () => { throw new Error("not applied"); },
      onApplied: () => undefined,
    }));
    expect(html).toContain("Type or speak naturally. I’ll ask only for what’s missing.");
    expect(html).toContain("aria-label=\"Speak to LifeOS\"");
    expect(html).toContain("aria-label=\"Turn on LifeOS voice replies\"");
    expect(html).toContain("aria-label=\"Turn on hands-free voice mode\"");
    expect(html).not.toContain("Understands here");
    expect(html).toContain("safety report");
  });
});
