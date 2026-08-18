import type { Event, LifeOSSnapshot, Task } from "@lifeos/core";
import type { AcademicCourse } from "@/lib/academics/course-model";
import type { LifeNote, NoteLink } from "./note-model";

export type NoteContextKind = "event" | "task" | "course";

export interface NoteContextSuggestion {
  kind: NoteContextKind;
  id: string;
  label: string;
  confidence: number;
  reason: string;
}

export interface NoteContextInput {
  note: LifeNote;
  snapshot: LifeOSSnapshot;
  courses?: AcademicCourse[];
}

function normalizedWords(value: string): Set<string> {
  return new Set(
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .split(/\s+/)
      .filter((word) => word.length >= 3),
  );
}

function tokenSimilarity(left: string, right: string): number {
  const a = normalizedWords(left);
  const b = normalizedWords(right);
  if (a.size === 0 || b.size === 0) return 0;
  let overlap = 0;
  for (const word of a) if (b.has(word)) overlap += 1;
  return overlap / Math.max(1, Math.min(a.size, b.size));
}

function noteText(note: LifeNote): string {
  return [note.title, note.transcript ?? "", ...note.links.map((link) => link.label)].join(" ");
}

function temporalEventConfidence(note: LifeNote, event: Event): number {
  const noteAt = Date.parse(note.createdAt);
  const start = Date.parse(event.start);
  const end = Date.parse(event.end);
  if (![noteAt, start, end].every(Number.isFinite)) return 0;
  const before = start - 15 * 60_000;
  const after = end + 30 * 60_000;
  if (noteAt < before || noteAt > after) return 0;
  if (noteAt >= start && noteAt <= end) return 0.98;
  const distance = noteAt < start ? start - noteAt : noteAt - end;
  return Math.max(0.72, 0.92 - distance / (60 * 60_000));
}

function eventSuggestion(note: LifeNote, event: Event): NoteContextSuggestion | null {
  const temporal = temporalEventConfidence(note, event);
  const lexical = tokenSimilarity(noteText(note), `${event.title} ${event.notes ?? ""}`);
  const confidence = Math.max(temporal, lexical >= 0.5 ? 0.78 + lexical * 0.16 : 0);
  if (confidence < 0.7) return null;
  return {
    kind: "event",
    id: event.id,
    label: event.title,
    confidence: Math.min(1, confidence),
    reason: temporal >= lexical
      ? "Created around this event"
      : "The note matches this event",
  };
}

function taskSuggestion(note: LifeNote, task: Task): NoteContextSuggestion | null {
  const similarity = tokenSimilarity(noteText(note), `${task.title} ${task.notes ?? ""}`);
  if (similarity < 0.55) return null;
  return {
    kind: "task",
    id: task.id,
    label: task.title,
    confidence: Math.min(0.9, 0.62 + similarity * 0.28),
    reason: "The note mentions this task",
  };
}

function courseSuggestion(note: LifeNote, course: AcademicCourse, events: Event[]): NoteContextSuggestion | null {
  const text = noteText(note);
  const direct = Math.max(
    tokenSimilarity(text, course.code),
    tokenSimilarity(text, course.title),
  );
  const linkedEvent = events
    .map((event) => ({ event, confidence: temporalEventConfidence(note, event) }))
    .filter(({ confidence }) => confidence >= 0.72)
    .some(({ event }) => tokenSimilarity(`${event.title} ${event.notes ?? ""}`, `${course.code} ${course.title}`) >= 0.45);
  const confidence = linkedEvent ? Math.max(0.9, direct) : direct;
  if (confidence < 0.62) return null;
  return {
    kind: "course",
    id: course.id,
    label: `${course.code} · ${course.title}`,
    confidence: Math.min(0.98, confidence),
    reason: linkedEvent ? "Taken during a matching class event" : "The note matches this course",
  };
}

export function suggestNoteContext(input: NoteContextInput): NoteContextSuggestion[] {
  const suggestions: NoteContextSuggestion[] = [];
  for (const event of input.snapshot.events) {
    const suggestion = eventSuggestion(input.note, event);
    if (suggestion) suggestions.push(suggestion);
  }
  for (const task of input.snapshot.tasks.filter((item) => !item.completed)) {
    const suggestion = taskSuggestion(input.note, task);
    if (suggestion) suggestions.push(suggestion);
  }
  for (const course of input.courses ?? []) {
    const suggestion = courseSuggestion(input.note, course, input.snapshot.events);
    if (suggestion) suggestions.push(suggestion);
  }
  return suggestions
    .sort((left, right) => right.confidence - left.confidence || left.label.localeCompare(right.label))
    .slice(0, 5);
}

export function approvedNoteLinks(suggestions: NoteContextSuggestion[]): NoteLink[] {
  return suggestions
    .filter((suggestion): suggestion is NoteContextSuggestion & { kind: "event" | "task" } =>
      suggestion.kind === "event" || suggestion.kind === "task")
    .map((suggestion) => ({ kind: suggestion.kind, id: suggestion.id, label: suggestion.label }));
}
