import type { Event } from "@lifeos/core";
import type { LifeNote } from "./note-model";

export interface RelevantNoteMatch {
  note: LifeNote;
  relevance: number;
  reason: string;
}

function normalized(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}

function words(value: string): Set<string> {
  return new Set(normalized(value).split(" ").filter((word) => word.length >= 2));
}

function similarity(left: string, right: string): number {
  const a = words(left);
  const b = words(right);
  if (a.size === 0 || b.size === 0) return 0;
  let overlap = 0;
  for (const word of a) if (b.has(word)) overlap += 1;
  return overlap / Math.max(1, Math.min(a.size, b.size));
}

function courseLinkScore(label: string, event: Event): number {
  const eventText = `${event.title} ${event.notes ?? ""}`;
  const courseCode = label.split("·")[0]?.trim() ?? label;
  const normalizedEvent = normalized(eventText);
  const normalizedCode = normalized(courseCode);
  if (normalizedCode.length >= 4 && normalizedEvent.includes(normalizedCode)) return 0.97;

  const lexical = similarity(label, eventText);
  return lexical >= 0.5 ? Math.min(0.94, 0.72 + lexical * 0.22) : 0;
}

export function relevantNoteForEvent(notes: LifeNote[], event?: Event): RelevantNoteMatch | null {
  if (!event) return null;
  const eventStart = Date.parse(event.start);
  const candidates: RelevantNoteMatch[] = [];

  for (const note of notes) {
    const updated = Date.parse(note.updatedAt);
    if (Number.isFinite(eventStart) && Number.isFinite(updated) && updated > eventStart + 5 * 60_000) continue;

    if (note.links.some((link) => link.kind === "event" && link.id === event.id)) {
      candidates.push({
        note,
        relevance: 0.99,
        reason: "Linked to your next class or event",
      });
      continue;
    }

    const courseScore = note.links
      .filter((link) => link.kind === "course")
      .reduce((best, link) => Math.max(best, courseLinkScore(link.label, event)), 0);
    if (courseScore > 0) {
      candidates.push({
        note,
        relevance: courseScore,
        reason: "From this course",
      });
    }
  }

  return candidates
    .sort((left, right) => right.relevance - left.relevance
      || right.note.updatedAt.localeCompare(left.note.updatedAt))[0] ?? null;
}
