import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";

export interface TimedEventLayout {
  event: UtdEventCandidate;
  lane: number;
  laneCount: number;
  groupId: string;
}

export interface TimedEventOverflow {
  groupId: string;
  lane: number;
  laneCount: number;
  start: string;
  end: string;
  hiddenEvents: UtdEventCandidate[];
}

export interface TimedEventLayoutResult {
  layouts: TimedEventLayout[];
  overflows: TimedEventOverflow[];
}

function parsedRange(event: UtdEventCandidate): { start: number; end: number } {
  const start = Date.parse(event.start);
  const parsedEnd = Date.parse(event.end);
  const end = Number.isFinite(parsedEnd) && parsedEnd > start ? parsedEnd : start + 60 * 60_000;
  return { start, end };
}

function priorityWeight(event: UtdEventCandidate): number {
  if (event.priority === "must_attend") return 4;
  if (event.priority === "high_value") return 3;
  if (event.priority === "optional") return 2;
  if (event.priority === "skip") return 0;
  return 1;
}

function sortHiddenEvents(events: UtdEventCandidate[]): UtdEventCandidate[] {
  return [...events].sort((left, right) => (
    priorityWeight(right) - priorityWeight(left)
    || left.start.localeCompare(right.start)
    || left.title.localeCompare(right.title)
  ));
}

interface AssignedEvent {
  event: UtdEventCandidate;
  lane: number;
}

function preferredVisibleLanes(assigned: AssignedEvent[], visibleCount: number): number[] {
  const scores = new Map<number, { max: number; total: number; firstStart: number }>();
  for (const item of assigned) {
    const weight = priorityWeight(item.event);
    const start = parsedRange(item.event).start;
    const current = scores.get(item.lane);
    scores.set(item.lane, {
      max: Math.max(current?.max ?? Number.NEGATIVE_INFINITY, weight),
      total: (current?.total ?? 0) + weight,
      firstStart: Math.min(current?.firstStart ?? Number.POSITIVE_INFINITY, start),
    });
  }

  return [...scores.entries()]
    .sort((left, right) => (
      right[1].max - left[1].max
      || right[1].total - left[1].total
      || left[1].firstStart - right[1].firstStart
      || left[0] - right[0]
    ))
    .slice(0, visibleCount)
    .map(([lane]) => lane)
    .sort((left, right) => left - right);
}

/**
 * Packs only genuinely-overlapping event groups together. A crowded noon block
 * must not make an unrelated 4 PM event narrow. When a collision group exceeds
 * the adaptive stack limit, the final visual lane is reserved for a compact "+N more" control.
 * Priority determines which source lanes remain visible so a Must Attend or
 * High Value event is not hidden merely because it received a later lane.
 */
export function layoutUpcomingTimedEvents(
  events: UtdEventCandidate[],
  maxStack = 3,
): TimedEventLayoutResult {
  const stack = Math.max(2, Math.floor(maxStack));
  const sorted = [...events]
    .filter((event) => Number.isFinite(Date.parse(event.start)))
    .sort((left, right) => (
      Date.parse(left.start) - Date.parse(right.start)
      || Date.parse(left.end) - Date.parse(right.end)
      || left.externalId.localeCompare(right.externalId)
    ));

  const groups: UtdEventCandidate[][] = [];
  let current: UtdEventCandidate[] = [];
  let currentEnd = Number.NEGATIVE_INFINITY;

  for (const event of sorted) {
    const { start, end } = parsedRange(event);
    if (current.length === 0 || start < currentEnd) {
      current.push(event);
      currentEnd = Math.max(currentEnd, end);
      continue;
    }
    groups.push(current);
    current = [event];
    currentEnd = end;
  }
  if (current.length > 0) groups.push(current);

  const layouts: TimedEventLayout[] = [];
  const overflows: TimedEventOverflow[] = [];

  groups.forEach((group, groupIndex) => {
    const laneEnds: number[] = [];
    const assigned: AssignedEvent[] = group.map((event) => {
      const { start, end } = parsedRange(event);
      let lane = laneEnds.findIndex((laneEnd) => laneEnd <= start);
      if (lane === -1) lane = laneEnds.length;
      laneEnds[lane] = end;
      return { event, lane };
    });

    const laneCount = Math.max(1, laneEnds.length);
    const groupId = `group-${groupIndex}-${group[0]?.externalId ?? "event"}`;
    if (laneCount < stack) {
      for (const item of assigned) layouts.push({ ...item, laneCount, groupId });
      return;
    }

    const visibleSourceLanes = preferredVisibleLanes(assigned, stack - 1);
    const visibleLaneSet = new Set(visibleSourceLanes);
    const visualLaneBySource = new Map(visibleSourceLanes.map((lane, index) => [lane, index]));
    const hidden = assigned.filter((item) => !visibleLaneSet.has(item.lane)).map((item) => item.event);

    for (const item of assigned) {
      const visualLane = visualLaneBySource.get(item.lane);
      if (visualLane === undefined) continue;
      layouts.push({ event: item.event, lane: visualLane, laneCount: stack, groupId });
    }

    const starts = group.map((event) => parsedRange(event).start);
    const ends = group.map((event) => parsedRange(event).end);
    overflows.push({
      groupId,
      lane: stack - 1,
      laneCount: stack,
      start: new Date(Math.min(...starts)).toISOString(),
      end: new Date(Math.max(...ends)).toISOString(),
      hiddenEvents: sortHiddenEvents(hidden),
    });
  });

  return { layouts, overflows };
}
