/** Plan changes only for events created by this bridge; never infer deletions from a partial feed. */
const MARKER = "LifeOS Canvas assignment: ";
const TYPES = new Set(["assignment", "quiz", "discussion_topic"]);

export function planCanvasChanges(items, events) {
  if (!Array.isArray(items) || !Array.isArray(events)) throw new Error("Invalid sync snapshot");
  const existing = new Map();
  for (const event of events) {
    const match = typeof event.notes === "string" && /^LifeOS Canvas assignment: ([0-9]+:[a-z_]+:[0-9]+)$/m.exec(event.notes);
    if (match) existing.set(match[1], event);
  }
  const seen = new Set();
  const changes = [];
  for (const item of items) {
    if (!TYPES.has(item.type) || !Number.isSafeInteger(item.course_id) || !Number.isSafeInteger(item.id)) continue;
    const key = `${item.course_id}:${item.type}:${item.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const current = existing.get(key);
    if (item.submitted === true || item.graded === true) {
      if (current) changes.push({ kind: "delete_entity", entityType: "event", entityId: current.id });
      continue;
    }
    // A missing submission state is not evidence of unfinished work.
    if (item.submitted !== false || typeof item.title !== "string" || !item.title.trim() || !Number.isFinite(Date.parse(item.due))) continue;
    const due = new Date(item.due);
    const title = `Due: ${item.course || "Canvas"} — ${item.title.trim()}`;
    const notes = `${MARKER}${key}\n${typeof item.url === "string" ? item.url : ""}`.trim();
    const event = { title, start: due.toISOString(), end: new Date(due.getTime() + 60_000).toISOString(), category: "free", schedulingType: "optional", notes };
    if (!current) changes.push({ kind: "create_event", event });
    else if (Object.entries(event).some(([field, value]) => current[field] !== value)) changes.push({ kind: "update_event", eventId: current.id, patch: event });
  }
  return changes;
}
