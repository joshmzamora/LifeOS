export const WEEK_HOUR_HEIGHT = 64;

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
  const rawEnd = Math.min(24 * 60, Math.ceil((plannedEnd + 60) / 60) * 60);
  const endMinute = Math.min(24 * 60, Math.max(startMinute + 6 * 60, rawEnd));
  const hours = Array.from(
    { length: Math.max(1, Math.ceil((endMinute - startMinute) / 60)) },
    (_, index) => startMinute / 60 + index,
  );
  return { startMinute, endMinute, hours };
}

export function localMinuteOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60;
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

export function currentTimeTop(now: Date, window: Pick<WeekVisibleWindow, "startMinute" | "endMinute">, hourHeight = WEEK_HOUR_HEIGHT): number | null {
  const minute = localMinuteOfDay(now);
  if (minute < window.startMinute || minute > window.endMinute) return null;
  return ((minute - window.startMinute) / 60) * hourHeight;
}
