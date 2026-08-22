import type { LifeOSSnapshot } from "@lifeos/core";
import { expandEvents, endOfLocalDay, startOfLocalDay } from "@/lib/dates/calendar";
import { defaultCampusTransition, estimateTransition } from "./transition-time";

export interface NextContext {
  kind: "current" | "next" | "open";
  title: string;
  eventId?: string;
  start?: string;
  end?: string;
  location?: string;
  leaveBy?: string;
  minutesUntilStart?: number;
}

function locationFromNotes(notes?: string): string | undefined {
  const match = notes?.match(/(?:^|\n)Location:\s*([^\n]+)/i);
  return match?.[1]?.trim() || undefined;
}

export function getNextContext(snapshot: LifeOSSnapshot, now = new Date()): NextContext {
  const occurrences = expandEvents(snapshot.events, startOfLocalDay(now), endOfLocalDay(now))
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const current = occurrences.find((item) => item.start <= now && item.end > now);
  if (current) {
    return {
      kind: "current",
      title: current.title,
      eventId: current.eventId,
      start: current.start.toISOString(),
      end: current.end.toISOString(),
      location: locationFromNotes(snapshot.events.find((event) => event.id === current.eventId)?.notes),
    };
  }

  const next = occurrences.find((item) => item.start > now);
  if (!next) return { kind: "open", title: "Nothing fixed is coming up" };
  const event = snapshot.events.find((candidate) => candidate.id === next.eventId);
  const location = locationFromNotes(event?.notes);
  const transition = location
    ? estimateTransition(next.start.toISOString(), defaultCampusTransition(undefined, location))
    : undefined;
  return {
    kind: "next",
    title: next.title,
    eventId: next.eventId,
    start: next.start.toISOString(),
    end: next.end.toISOString(),
    location,
    leaveBy: transition?.leaveBy,
    minutesUntilStart: Math.max(0, Math.round((next.start.getTime() - now.getTime()) / 60_000)),
  };
}
