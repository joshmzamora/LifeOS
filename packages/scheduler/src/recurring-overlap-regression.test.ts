import type { Event } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import { eventOccurrencesInWindow } from "./index";

function recurringEvent(): Event {
  return {
    id: "overnight-class",
    title: "Overnight class",
    start: "2026-08-10T23:00:00.000Z",
    end: "2026-08-11T01:00:00.000Z",
    recurrence: {
      frequency: "weekly",
      interval: 1,
      daysOfWeek: [1],
    },
    category: "Class",
    schedulingType: "fixed",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
  };
}

describe("recurring event window overlap", () => {
  it("includes an occurrence that starts before the window and ends inside it", () => {
    expect(eventOccurrencesInWindow(
      recurringEvent(),
      {
        start: "2026-08-11T00:30:00.000Z",
        end: "2026-08-11T02:00:00.000Z",
      },
      "UTC",
    )).toEqual([
      {
        start: "2026-08-11T00:30:00.000Z",
        end: "2026-08-11T01:00:00.000Z",
      },
    ]);
  });
});
