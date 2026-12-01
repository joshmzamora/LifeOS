import { describe, expect, it } from "vitest";
import { canvasFeedAssignments } from "./assignment-feed";

const feed = (events: string) => `BEGIN:VCALENDAR\r\n${events}\r\nEND:VCALENDAR\r\n`;
const event = (uid: string, url: string) => `BEGIN:VEVENT\r\nUID:${uid}\r\nURL;VALUE=URI:${url}\r\nEND:VEVENT`;
const link = "https://elearning.utdallas.edu/calendar?include_contexts=course_42&month=12#assignment_7";

describe("Canvas assignment feed", () => {
  it("ignores office hours and deduplicates assignment overrides", () => {
    const content = feed([
      event("event-calendar-event-123", link),
      event("event-assignment-7", link),
      event("event-assignment-override-5", link),
    ].join("\r\n"));
    expect(canvasFeedAssignments(content)).toEqual([{ uid: "event-assignment-override-5", courseId: "42", assignmentId: "7" }]);
  });

  it("unfolds links and rejects unrelated hosts and invalid identifiers", () => {
    const folded = link.replace("contexts=", "contexts=\r\n ");
    const content = feed([
      event("event-assignment-7", folded),
      event("event-assignment-8", "https://example.com/calendar?include_contexts=course_42#assignment_8"),
      event("event-assignment-9", "https://elearning.utdallas.edu/calendar?include_contexts=course_42#event_9"),
    ].join("\r\n"));
    expect(canvasFeedAssignments(content)).toEqual([{ uid: "event-assignment-7", courseId: "42", assignmentId: "7" }]);
  });

  it("rejects incomplete feeds rather than treating them as empty", () => {
    expect(() => canvasFeedAssignments("BEGIN:VCALENDAR\r\n")).toThrow();
    expect(() => canvasFeedAssignments(feed("BEGIN:VEVENT\r\nUID:event-assignment-1"))).toThrow();
  });
});
