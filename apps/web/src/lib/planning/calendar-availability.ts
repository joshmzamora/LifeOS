import type { Event as LifeOSEvent, LifeOSSnapshot, WorkSession } from "@lifeos/core";
import { expandEvents } from "@/lib/dates/calendar";

export interface CalendarBusyBlock {
  kind: "event" | "workSession";
  id: string;
  title: string;
  start: string;
  end: string;
  category?: string;
}

export interface CalendarAvailability {
  free: boolean;
  start: string;
  end: string;
  conflicts: CalendarBusyBlock[];
}

function validRange(startValue: string | Date, endValue: string | Date): { start: Date; end: Date } | null {
  const start = startValue instanceof Date ? new Date(startValue) : new Date(startValue);
  const end = endValue instanceof Date ? new Date(endValue) : new Date(endValue);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) return null;
  return { start, end };
}

function overlaps(start: Date, end: Date, rangeStart: Date, rangeEnd: Date): boolean {
  return start < rangeEnd && end > rangeStart;
}

function eventBlocksTime(event: LifeOSEvent): boolean {
  const category = event.category?.trim().toLowerCase() ?? "";
  return !/^(free|available|availability|open)$/.test(category);
}

function workSessionBlocksTime(session: WorkSession): boolean {
  return session.status !== "completed";
}

export function calendarAvailability(
  snapshot: Pick<LifeOSSnapshot, "events" | "workSessions">,
  startValue: string | Date,
  endValue: string | Date,
  options: { excludeEventId?: string } = {},
): CalendarAvailability {
  const range = validRange(startValue, endValue);
  if (!range) throw new Error("Availability requires a valid start and end time.");

  const events = snapshot.events.filter((event) => event.id !== options.excludeEventId && eventBlocksTime(event));
  const eventConflicts: CalendarBusyBlock[] = expandEvents(events, range.start, range.end)
    .filter((occurrence) => overlaps(occurrence.start, occurrence.end, range.start, range.end))
    .map((occurrence) => ({
      kind: "event" as const,
      id: occurrence.eventId,
      title: occurrence.title,
      start: occurrence.start.toISOString(),
      end: occurrence.end.toISOString(),
      category: occurrence.category,
    }));

  const workConflicts: CalendarBusyBlock[] = snapshot.workSessions
    .filter(workSessionBlocksTime)
    .flatMap((session) => {
      const start = new Date(session.plannedStart);
      const end = new Date(session.plannedEnd);
      if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || !overlaps(start, end, range.start, range.end)) return [];
      return [{
        kind: "workSession" as const,
        id: session.id,
        title: "Planned work session",
        start: start.toISOString(),
        end: end.toISOString(),
      }];
    });

  const conflicts = [...eventConflicts, ...workConflicts]
    .sort((left, right) => left.start.localeCompare(right.start));

  return {
    free: conflicts.length === 0,
    start: range.start.toISOString(),
    end: range.end.toISOString(),
    conflicts,
  };
}
