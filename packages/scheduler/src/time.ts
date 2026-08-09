import type { SchedulerWindow } from "./types";

export interface Interval {
  start: number;
  end: number;
}

interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatter(timezone: string): Intl.DateTimeFormat {
  let value = formatterCache.get(timezone);
  if (!value) {
    value = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    formatterCache.set(timezone, value);
  }
  return value;
}

export function parseInstant(value: string): number | null {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function isClock(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function localPartsAt(instant: number, timezone: string): LocalParts {
  const values: Record<string, string> = {};
  for (const part of formatter(timezone).formatToParts(new Date(instant))) {
    if (part.type !== "literal") values[part.type] = part.value;
  }
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
  };
}

function offsetAt(instant: number, timezone: string): number {
  const parts = localPartsAt(instant, timezone);
  const localAsUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return localAsUtc - Math.floor(instant / 1000) * 1000;
}

function matchesLocal(
  instant: number,
  timezone: string,
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): boolean {
  const parts = localPartsAt(instant, timezone);
  return (
    parts.year === year &&
    parts.month === month &&
    parts.day === day &&
    parts.hour === hour &&
    parts.minute === minute
  );
}

function candidateInstants(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timezone: string,
): number[] {
  const wallUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  const offsets = new Set<number>([
    offsetAt(wallUtc, timezone),
    offsetAt(wallUtc - 12 * 60 * 60 * 1000, timezone),
    offsetAt(wallUtc + 12 * 60 * 60 * 1000, timezone),
  ]);
  const candidates: number[] = [];
  for (const offset of offsets) {
    const instant = wallUtc - offset;
    if (matchesLocal(instant, timezone, year, month, day, hour, minute)) candidates.push(instant);
  }
  return candidates.sort((a, b) => a - b);
}

export function localDateTimeToInstant(date: string, clock: string, timezone: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !isClock(clock)) {
    throw new RangeError(`Invalid local date/time: ${date} ${clock}`);
  }
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const [hour, minute] = clock.split(":").map(Number) as [number, number];
  const exact = candidateInstants(year, month, day, hour, minute, timezone);
  if (exact.length > 0) return exact[0]!;

  // DST spring-forward gap: move to the first valid local minute after the requested wall time.
  const base = Date.UTC(year, month - 1, day, hour, minute);
  for (let delta = 1; delta <= 180; delta += 1) {
    const shifted = new Date(base + delta * 60_000);
    const candidates = candidateInstants(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth() + 1,
      shifted.getUTCDate(),
      shifted.getUTCHours(),
      shifted.getUTCMinutes(),
      timezone,
    );
    if (candidates.length > 0) return candidates[0]!;
  }
  throw new RangeError(`Could not resolve local time ${date} ${clock} in ${timezone}`);
}

export function dateKeyAt(instant: number, timezone: string): string {
  const parts = localPartsAt(instant, timezone);
  return `${String(parts.year).padStart(4, "0")}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

export function clockAt(instant: number, timezone: string): string {
  const parts = localPartsAt(instant, timezone);
  return `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
}

export function dayOfWeek(date: string): number {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function addCalendarDays(date: string, amount: number): string {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const value = new Date(Date.UTC(year, month - 1, day + amount));
  return `${String(value.getUTCFullYear()).padStart(4, "0")}-${String(value.getUTCMonth() + 1).padStart(2, "0")}-${String(value.getUTCDate()).padStart(2, "0")}`;
}

export function calendarDayDistance(from: string, to: string): number {
  const [fy, fm, fd] = from.split("-").map(Number) as [number, number, number];
  const [ty, tm, td] = to.split("-").map(Number) as [number, number, number];
  return Math.floor((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

export function localDatesForWindow(start: number, end: number, timezone: string): string[] {
  if (end <= start) return [];
  const first = dateKeyAt(start, timezone);
  const last = dateKeyAt(end - 1, timezone);
  const count = calendarDayDistance(first, last);
  return Array.from({ length: count + 1 }, (_, index) => addCalendarDays(first, index));
}

export function intervalForLocalWindow(
  date: string,
  window: SchedulerWindow,
  timezone: string,
): Interval | null {
  if (isClock(window.start) && isClock(window.end)) {
    const start = localDateTimeToInstant(date, window.start, timezone);
    const endDate = window.end > window.start ? date : addCalendarDays(date, 1);
    const end = localDateTimeToInstant(endDate, window.end, timezone);
    return end > start ? { start, end } : null;
  }
  const start = parseInstant(window.start);
  const end = parseInstant(window.end);
  return start !== null && end !== null && end > start ? { start, end } : null;
}

export function clipInterval(interval: Interval, window: Interval): Interval | null {
  const start = Math.max(interval.start, window.start);
  const end = Math.min(interval.end, window.end);
  return end > start ? { start, end } : null;
}

export function mergeIntervals(intervals: Interval[]): Interval[] {
  const sorted = intervals
    .filter((interval) => interval.end > interval.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: Interval[] = [];
  for (const interval of sorted) {
    const last = merged.at(-1);
    if (last && interval.start <= last.end) {
      last.end = Math.max(last.end, interval.end);
    } else {
      merged.push({ ...interval });
    }
  }
  return merged;
}

export function subtractIntervals(base: Interval[], blocked: Interval[]): Interval[] {
  let result = mergeIntervals(base);
  for (const obstacle of mergeIntervals(blocked)) {
    const next: Interval[] = [];
    for (const interval of result) {
      if (obstacle.end <= interval.start || obstacle.start >= interval.end) {
        next.push(interval);
        continue;
      }
      if (obstacle.start > interval.start) next.push({ start: interval.start, end: obstacle.start });
      if (obstacle.end < interval.end) next.push({ start: obstacle.end, end: interval.end });
    }
    result = next;
  }
  return result;
}

export function intersectIntervalSets(left: Interval[], right: Interval[]): Interval[] {
  const a = mergeIntervals(left);
  const b = mergeIntervals(right);
  const result: Interval[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const start = Math.max(a[i]!.start, b[j]!.start);
    const end = Math.min(a[i]!.end, b[j]!.end);
    if (end > start) result.push({ start, end });
    if (a[i]!.end < b[j]!.end) i += 1;
    else j += 1;
  }
  return result;
}

export function overlaps(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end;
}

export function contains(outer: Interval, inner: Interval): boolean {
  return inner.start >= outer.start && inner.end <= outer.end;
}

export function roundUp(value: number, quantumMinutes: number): number {
  const quantum = quantumMinutes * 60_000;
  return Math.ceil(value / quantum) * quantum;
}

export function roundDurationMinutes(minutes: number, quantumMinutes: number): number {
  return Math.ceil(minutes / quantumMinutes) * quantumMinutes;
}
