export const WEEK_HOUR_HEIGHT = 64;
export const WEEK_SNAP_MINUTES = 15;

export interface WeekVisibleWindow {
  startMinute: number;
  endMinute: number;
  hours: number[];
}

export interface WeekTimedLayout {
  top: number;
  height: number;
  startsBeforeWindow: boolean;
  endsAfterWindow: boolean;
}

function parseClock(value: string, fallback: number): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return fallback;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    return fallback;
  }
  return hours * 60 + minutes;
}

export function weekVisibleWindow(planningDayStart: string, planningDayEnd: string): WeekVisibleWindow {
  const plannedStart = parseClock(planningDayStart, 8 * 60);
  const plannedEnd = parseClock(planningDayEnd, 22 * 60);
  const startMinute = Math.max(0, Math.floor((plannedStart - 60) / 60) * 60);
  const paddedEnd = Math.ceil((plannedEnd + 60) / 60) * 60;
  const endMinute = Math.min(24 * 60, Math.max(startMinute + 6 * 60, paddedEnd));
  const hours = Array.from(
    { length: Math.max(1, Math.ceil((endMinute - startMinute) / 60)) },
    (_, index) => startMinute / 60 + index,
  );
  return { startMinute, endMinute, hours };
}

/** Highlight timed items for the current local day in both calendar layouts. */
export function todayEntryLabels(entries: ReadonlyArray<{ key: string; start: Date; end: Date }>, now: Date) {
  const labels = new Map<string, "Now" | "Next">();
  let next: { key: string; start: Date } | undefined;
  for (const entry of entries) {
    if (entry.start.toDateString() !== now.toDateString() || isAllDayLike(entry.start, entry.end) || entry.end <= now) continue;
    if (entry.start <= now) labels.set(entry.key, "Now");
    else if (!next || entry.start < next.start) next = entry;
  }
  if (next) labels.set(next.key, "Next");
  return labels;
}

export function localMinuteOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60;
}

export function snapCalendarMinute(minute: number, step = WEEK_SNAP_MINUTES): number {
  const safeStep = Math.max(1, Math.round(step));
  return Math.round(minute / safeStep) * safeStep;
}

export function dateAtCalendarMinute(day: Date, minute: number): Date {
  const clamped = Math.max(0, Math.min(24 * 60, Math.round(minute)));
  const result = new Date(day);
  result.setHours(0, clamped, 0, 0);
  return result;
}

export function moveCalendarRange(
  start: Date,
  end: Date,
  targetDay: Date,
  targetStartMinute: number,
  window: Pick<WeekVisibleWindow, "startMinute" | "endMinute">,
): { start: Date; end: Date } {
  const durationMinutes = Math.max(WEEK_SNAP_MINUTES, Math.round((end.getTime() - start.getTime()) / 60_000));
  const latestStart = Math.max(window.startMinute, window.endMinute - durationMinutes);
  const snappedStart = Math.max(
    window.startMinute,
    Math.min(latestStart, snapCalendarMinute(targetStartMinute)),
  );
  const nextStart = dateAtCalendarMinute(targetDay, snappedStart);
  return {
    start: nextStart,
    end: new Date(nextStart.getTime() + durationMinutes * 60_000),
  };
}

export function resizeCalendarRange(
  start: Date,
  targetEndMinute: number,
  window: Pick<WeekVisibleWindow, "startMinute" | "endMinute">,
  minimumMinutes = WEEK_SNAP_MINUTES,
): { start: Date; end: Date } {
  const startMinute = localMinuteOfDay(start);
  const minEnd = startMinute + Math.max(WEEK_SNAP_MINUTES, minimumMinutes);
  const snappedEnd = Math.max(minEnd, Math.min(window.endMinute, snapCalendarMinute(targetEndMinute)));
  return {
    start: new Date(start),
    end: dateAtCalendarMinute(start, snappedEnd),
  };
}

export function layoutTimedEntry(
  start: Date,
  end: Date,
  window: Pick<WeekVisibleWindow, "startMinute" | "endMinute">,
  hourHeight = WEEK_HOUR_HEIGHT,
): WeekTimedLayout | null {
  const rawStart = localMinuteOfDay(start);
  const rawEnd = end.toDateString() === start.toDateString()
    ? localMinuteOfDay(end)
    : 24 * 60;
  const clippedStart = Math.max(window.startMinute, rawStart);
  const clippedEnd = Math.min(window.endMinute, Math.max(rawStart + 5, rawEnd));
  if (clippedEnd <= window.startMinute || clippedStart >= window.endMinute || clippedEnd <= clippedStart) return null;
  return {
    top: ((clippedStart - window.startMinute) / 60) * hourHeight,
    height: Math.max(24, ((clippedEnd - clippedStart) / 60) * hourHeight),
    startsBeforeWindow: rawStart < window.startMinute,
    endsAfterWindow: rawEnd > window.endMinute,
  };
}

export function isAllDayLike(start: Date, end: Date): boolean {
  const durationMinutes = Math.max(0, (end.getTime() - start.getTime()) / 60_000);
  const midnightStart = start.getHours() === 0 && start.getMinutes() === 0;
  const midnightEnd = end.getHours() === 0 && end.getMinutes() === 0;
  return durationMinutes >= 12 * 60 || (midnightStart && midnightEnd && durationMinutes >= 23 * 60);
}

export function currentTimeTop(
  now: Date,
  window: Pick<WeekVisibleWindow, "startMinute" | "endMinute">,
  hourHeight = WEEK_HOUR_HEIGHT,
): number | null {
  const minute = localMinuteOfDay(now);
  if (minute < window.startMinute || minute > window.endMinute) return null;
  return ((minute - window.startMinute) / 60) * hourHeight;
}


export function smartFocusedDayWindow(
  ranges: Array<{ start: Date; end: Date }>,
  fallback: WeekVisibleWindow,
  paddingMinutes = 60,
  minimumSpanMinutes = 9 * 60,
): WeekVisibleWindow {
  const valid = ranges
    .filter(({ start, end }) => Number.isFinite(start.getTime()) && Number.isFinite(end.getTime()))
    .map(({ start, end }) => ({
      start: localMinuteOfDay(start),
      end: end.toDateString() === start.toDateString() ? localMinuteOfDay(end) : 24 * 60,
    }))
    .filter((range) => range.end > range.start);

  if (valid.length === 0) return fallback;

  const rawStart = Math.min(...valid.map((range) => range.start));
  const rawEnd = Math.max(...valid.map((range) => range.end));
  let startMinute = Math.max(0, Math.floor((rawStart - paddingMinutes) / 60) * 60);
  let endMinute = Math.min(24 * 60, Math.ceil((rawEnd + paddingMinutes) / 60) * 60);

  const minimumSpan = Math.max(6 * 60, minimumSpanMinutes);
  if (endMinute - startMinute < minimumSpan) {
    endMinute = Math.min(24 * 60, startMinute + minimumSpan);
    if (endMinute - startMinute < minimumSpan) {
      startMinute = Math.max(0, endMinute - minimumSpan);
    }
  }

  const hours = Array.from(
    { length: Math.max(1, Math.ceil((endMinute - startMinute) / 60)) },
    (_, index) => startMinute / 60 + index,
  );

  return { startMinute, endMinute, hours };
}

export interface WeekLaneLayout<T> {
  entry: T;
  lane: number;
  laneCount: number;
}

export function layoutOverlappingEntries<T extends { key: string; start: Date; end: Date }>(
  entries: T[],
): WeekLaneLayout<T>[] {
  const sorted = [...entries].sort((left, right) => (
    left.start.getTime() - right.start.getTime()
    || left.end.getTime() - right.end.getTime()
    || left.key.localeCompare(right.key)
  ));
  const groups: T[][] = [];
  let current: T[] = [];
  let currentEnd = Number.NEGATIVE_INFINITY;

  for (const entry of sorted) {
    const start = entry.start.getTime();
    const end = Math.max(start + 60_000, entry.end.getTime());
    if (current.length === 0 || start < currentEnd) {
      current.push(entry);
      currentEnd = Math.max(currentEnd, end);
      continue;
    }
    groups.push(current);
    current = [entry];
    currentEnd = end;
  }
  if (current.length > 0) groups.push(current);

  return groups.flatMap((group) => {
    const laneEnds: number[] = [];
    const assigned = group.map((entry) => {
      const start = entry.start.getTime();
      const end = Math.max(start + 60_000, entry.end.getTime());
      let lane = laneEnds.findIndex((laneEnd) => laneEnd <= start);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = end;
      return { entry, lane };
    });
    const laneCount = Math.max(1, laneEnds.length);
    return assigned.map(({ entry, lane }) => ({ entry, lane, laneCount }));
  });
}

