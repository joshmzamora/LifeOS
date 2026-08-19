export type CalendarDayDirection = -1 | 1;

export interface CalendarDayTarget {
  weekOffset: -1 | 0 | 1;
  dayIndex: number;
}

export function adjacentCalendarDayTarget(
  selectedDayIndex: number,
  direction: CalendarDayDirection,
): CalendarDayTarget {
  const current = Math.min(6, Math.max(0, Math.round(selectedDayIndex)));
  const next = current + direction;
  if (next < 0) return { weekOffset: -1, dayIndex: 6 };
  if (next > 6) return { weekOffset: 1, dayIndex: 0 };
  return { weekOffset: 0, dayIndex: next };
}

export function calendarSwipeDirection(
  deltaX: number,
  deltaY: number,
  threshold = 58,
): CalendarDayDirection | null {
  if (Math.abs(deltaX) < threshold) return null;
  if (Math.abs(deltaX) < Math.abs(deltaY) * 1.25) return null;
  return deltaX < 0 ? 1 : -1;
}
