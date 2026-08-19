export type CalendarDayDirection = -1 | 1;

export interface CalendarDayTarget {
  weekOffset: -1 | 0 | 1;
  dayIndex: number;
}

export interface CalendarOverlapItem<T> {
  value: T;
  start: number;
  end: number;
}

export interface CalendarOverlapLayout<T> extends CalendarOverlapItem<T> {
  lane: number;
  laneCount: number;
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

export function layoutCalendarOverlaps<T>(
  items: CalendarOverlapItem<T>[],
): CalendarOverlapLayout<T>[] {
  const sorted = items
    .map((item, index) => ({ ...item, index }))
    .sort((first, second) => first.start - second.start || first.end - second.end || first.index - second.index);
  const result: CalendarOverlapLayout<T>[] = [];

  let cursor = 0;
  while (cursor < sorted.length) {
    const cluster: typeof sorted = [];
    let clusterEnd = sorted[cursor].end;
    cluster.push(sorted[cursor]);
    cursor += 1;

    while (cursor < sorted.length && sorted[cursor].start < clusterEnd) {
      clusterEnd = Math.max(clusterEnd, sorted[cursor].end);
      cluster.push(sorted[cursor]);
      cursor += 1;
    }

    const laneEnds: number[] = [];
    const placed = cluster.map((item) => {
      let lane = laneEnds.findIndex((end) => end <= item.start);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = item.end;
      return { item, lane };
    });
    const laneCount = Math.max(1, laneEnds.length);
    for (const { item, lane } of placed) {
      result.push({
        value: item.value,
        start: item.start,
        end: item.end,
        lane,
        laneCount,
      });
    }
  }

  return result;
}
