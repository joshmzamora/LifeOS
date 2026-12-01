/** Canvas calendar UIDs distinguish assignments from ordinary calendar events. */
export interface CanvasFeedAssignment {
  uid: string;
  assignmentId: string;
  courseId: string;
}

/**
 * Extract only assignments with a resolvable Canvas course and assignment ID.
 * Dates are deliberately omitted: Canvas can serialize timed deadlines as
 * all-day values, so the assignment API must supply the actual deadline.
 */
export function canvasFeedAssignments(ics: string): CanvasFeedAssignment[] {
  const unfolded = ics.replace(/\r?\n[ \t]/g, "");
  if (!/^BEGIN:VCALENDAR\s*$/m.test(unfolded) || !/^END:VCALENDAR\s*$/m.test(unfolded)) {
    throw new Error("Invalid Canvas calendar feed.");
  }
  const results = new Map<string, CanvasFeedAssignment>();
  for (const block of unfolded.split(/\r?\nBEGIN:VEVENT\r?\n/).slice(1)) {
    const end = block.search(/\r?\nEND:VEVENT(?:\r?\n|$)/);
    if (end < 0) throw new Error("Incomplete Canvas calendar event.");
    const lines = block.slice(0, end).split(/\r?\n/);
    const uid = lines.find((line) => line.startsWith("UID:"))?.slice(4).trim() ?? "";
    if (!/^event-assignment-(?:override-)?\d+$/.test(uid)) continue;
    const urlLine = lines.find((line) => /^URL(?:;[^:]*)?:/i.test(line));
    if (!urlLine) continue;
    const rawUrl = urlLine.slice(urlLine.indexOf(":") + 1).replace(/\\,/g, ",").replace(/\\;/g, ";");
    try {
      const url = new URL(rawUrl);
      if (url.protocol !== "https:" || !["utdallas.instructure.com", "elearning.utdallas.edu"].includes(url.hostname)) continue;
      const courseId = /^course_(\d+)$/.exec(url.searchParams.get("include_contexts") ?? "")?.[1];
      const assignmentId = /^#assignment_(\d+)$/.exec(url.hash)?.[1];
      if (!courseId || !assignmentId) continue;
      results.set(`${courseId}:${assignmentId}`, { uid, courseId, assignmentId });
    } catch {
      // Ignore malformed or unrelated links rather than guessing their identity.
    }
  }
  return [...results.values()];
}
