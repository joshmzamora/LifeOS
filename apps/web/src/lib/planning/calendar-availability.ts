import type { Event as LifeOSEvent, LifeOSSnapshot, WorkSession } from "@lifeos/core";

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

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const DAY_MS = 24 * 60 * 60 * 1_000;
export const DEFAULT_TIME_ZONE = "America/Chicago";
const formatterCache = new Map<string, Intl.DateTimeFormat>();

function validRange(startValue: string | Date, endValue: string | Date): { start: Date; end: Date } | null {
  const start = new Date(startValue);
  const end = new Date(endValue);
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
  return session.status === "planned" || session.status === "in_progress";
}

function formatter(timeZone: string): Intl.DateTimeFormat {
  const cached = formatterCache.get(timeZone);
  if (cached) return cached;
  const created = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  formatterCache.set(timeZone, created);
  return created;
}

export function zonedParts(date: Date, timeZone: string): ZonedParts {
  const values = new Map(formatter(timeZone).formatToParts(date).map((part) => [part.type, part.value]));
  return {
    year: Number(values.get("year")),
    month: Number(values.get("month")),
    day: Number(values.get("day")),
    hour: Number(values.get("hour")),
    minute: Number(values.get("minute")),
  };
}

function wallClockNumber(parts: ZonedParts): number {
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
}

function localDayNumber(parts: Pick<ZonedParts, "year" | "month" | "day">): number {
  return Date.UTC(parts.year, parts.month - 1, parts.day) / DAY_MS;
}

function dayParts(dayNumber: number): Pick<ZonedParts, "year" | "month" | "day"> {
  const date = new Date(dayNumber * DAY_MS);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

function weekStartDayNumber(dayNumber: number): number {
  const weekday = new Date(dayNumber * DAY_MS).getUTCDay();
  return dayNumber - ((weekday - 1 + 7) % 7);
}

export function zonedDate(parts: ZonedParts, timeZone: string): Date {
  const targetWall = wallClockNumber(parts);
  let utc = targetWall;
  for (let iteration = 0; iteration < 3; iteration += 1) {
    const representedWall = wallClockNumber(zonedParts(new Date(utc), timeZone));
    const adjustment = targetWall - representedWall;
    utc += adjustment;
    if (adjustment === 0) break;
  }
  return new Date(utc);
}

function eventBusyBlocks(event: LifeOSEvent, rangeStart: Date, rangeEnd: Date, timeZone: string): CalendarBusyBlock[] {
  const originalStart = new Date(event.start);
  const originalEnd = new Date(event.end);
  if (!Number.isFinite(originalStart.getTime()) || !Number.isFinite(originalEnd.getTime()) || originalEnd <= originalStart) return [];
  const duration = originalEnd.getTime() - originalStart.getTime();

  if (!event.recurrence) {
    return overlaps(originalStart, originalEnd, rangeStart, rangeEnd) ? [{
      kind: "event",
      id: event.id,
      title: event.title,
      start: originalStart.toISOString(),
      end: originalEnd.toISOString(),
      category: event.category,
    }] : [];
  }

  const originalLocal = zonedParts(originalStart, timeZone);
  const originalDay = localDayNumber(originalLocal);
  const originalWeekday = new Date(originalDay * DAY_MS).getUTCDay();
  const recurrenceDays = event.recurrence.daysOfWeek ?? [originalWeekday];
  const interval = Math.max(1, Math.round(event.recurrence.interval || 1));
  const recurrenceEnd = event.recurrence.until ? new Date(event.recurrence.until) : rangeEnd;
  const anchorWeek = weekStartDayNumber(originalDay);
  const searchStart = localDayNumber(zonedParts(new Date(rangeStart.getTime() - Math.max(0, duration)), timeZone));
  const searchEnd = localDayNumber(zonedParts(rangeEnd, timeZone)) + 1;
  const blocks: CalendarBusyBlock[] = [];

  for (let candidateDay = searchStart; candidateDay <= searchEnd; candidateDay += 1) {
    if (candidateDay < originalDay) continue;
    const weekday = new Date(candidateDay * DAY_MS).getUTCDay();
    if (!recurrenceDays.includes(weekday)) continue;
    const weeksFromAnchor = Math.floor((weekStartDayNumber(candidateDay) - anchorWeek) / 7);
    if (weeksFromAnchor < 0 || weeksFromAnchor % interval !== 0) continue;

    const date = dayParts(candidateDay);
    const occurrenceStart = zonedDate({ ...date, hour: originalLocal.hour, minute: originalLocal.minute }, timeZone);
    const occurrenceEnd = new Date(occurrenceStart.getTime() + duration);
    if (occurrenceStart < originalStart || occurrenceStart > recurrenceEnd) continue;
    if (!overlaps(occurrenceStart, occurrenceEnd, rangeStart, rangeEnd)) continue;
    blocks.push({
      kind: "event",
      id: event.id,
      title: event.title,
      start: occurrenceStart.toISOString(),
      end: occurrenceEnd.toISOString(),
      category: event.category,
    });
  }
  return blocks;
}

export function calendarAvailability(
  snapshot: Pick<LifeOSSnapshot, "events" | "tasks" | "workSessions">,
  startValue: string | Date,
  endValue: string | Date,
  options: { excludeEventId?: string; timeZone?: string } = {},
): CalendarAvailability {
  const range = validRange(startValue, endValue);
  if (!range) throw new Error("Availability requires a valid start and end time.");
  const timeZone = options.timeZone || DEFAULT_TIME_ZONE;

  const eventConflicts = snapshot.events
    .filter((event) => event.id !== options.excludeEventId && eventBlocksTime(event))
    .flatMap((event) => eventBusyBlocks(event, range.start, range.end, timeZone));

  const taskTitles = new Map(snapshot.tasks.map((task) => [task.id, task.title]));
  const workConflicts: CalendarBusyBlock[] = snapshot.workSessions
    .filter(workSessionBlocksTime)
    .flatMap((session) => {
      const start = new Date(session.plannedStart);
      const end = new Date(session.plannedEnd);
      // Invalid or zero-duration work sessions must not reserve calendar time.
      if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start || !overlaps(start, end, range.start, range.end)) return [];
      return [{
        kind: "workSession" as const,
        id: session.id,
        title: taskTitles.get(session.taskId) ?? "Planned work session",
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

/**
 * Expand recurring commitments once per nearby group of candidate ranges.
 * Bound the span so distant dates cannot force an expansion over unused weeks.
 * Preserve the original request order and each range's own event exclusion.
 */
export function calendarAvailabilityBatch(
  snapshot: Pick<LifeOSSnapshot, "events" | "tasks" | "workSessions">,
  ranges: Array<{ id: string; start: string; end: string; excludeEventId?: string }>,
): Array<CalendarAvailability & { id: string }> {
  const pending = ranges.map((input, index) => {
    const range = validRange(input.start, input.end);
    if (!range) throw new Error("Availability requires a valid start and end time.");
    return { input, index, ...range };
  }).sort((a, b) => a.start.getTime() - b.start.getTime());
  const results: Array<CalendarAvailability & { id: string }> = new Array(ranges.length);

  for (let first = 0; first < pending.length;) {
    const start = pending[first].start;
    let end = pending[first].end;
    let next = first + 1;
    while (next < pending.length) {
      const candidate = pending[next];
      const extendedEnd = Math.max(end.getTime(), candidate.end.getTime());
      if (candidate.start.getTime() - end.getTime() > DAY_MS
        || extendedEnd - start.getTime() > 7 * DAY_MS) break;
      end = new Date(extendedEnd);
      next += 1;
    }

    if (next === first + 1) {
      const { input, index } = pending[first];
      results[index] = { id: input.id, ...calendarAvailability(snapshot, start, end, input) };
    } else {
      const blocks = calendarAvailability(snapshot, start, end).conflicts.map((block) => ({
        block,
        start: Date.parse(block.start),
        end: Date.parse(block.end),
      }));
      for (let i = first; i < next; i += 1) {
        const range = pending[i];
        const rangeStart = range.start.getTime();
        const rangeEnd = range.end.getTime();
        const conflicts = blocks.filter(({ block, start, end }) => (
          start < rangeEnd && end > rangeStart
          && (block.kind !== "event" || block.id !== range.input.excludeEventId)
        )).map(({ block }) => block);
        results[range.index] = {
          id: range.input.id,
          free: conflicts.length === 0,
          start: range.start.toISOString(),
          end: range.end.toISOString(),
          conflicts,
        };
      }
    }
    first = next;
  }
  return results;
}
