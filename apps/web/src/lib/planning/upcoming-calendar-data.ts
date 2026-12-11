import type { Event as LifeOSEvent } from "@lifeos/core";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import type { CalendarAvailability } from "@/lib/planning/calendar-availability";
import {
  eventIsInCalendar,
  isOngoingUpcomingEvent,
  isUpcomingRecommendationCandidate,
  mergeDiscoveryEvents,
  UPCOMING_END_HOUR,
  UPCOMING_START_HOUR,
  studentEventReason,
  upcomingFilterMatches,
  upcomingRecommendationScore,
  type UpcomingFilterId,
} from "@/lib/planning/upcoming-calendar-presentation";

interface BuildUpcomingWeekModelInput {
  officialEvents: UtdEventCandidate[];
  aiEvents: UtdEventCandidate[];
  calendarEvents: LifeOSEvent[];
  days: Date[];
  filter: UpcomingFilterId;
  query: string;
  hideAdded: boolean;
  freeOnly: boolean;
  studentsOnly?: boolean;
  weekAvailabilityResolved: boolean;
  availabilityById: Record<string, CalendarAvailability>;
  /** When given, For You (recommendations, next events) skips events that already ended. */
  now?: number;
}

export interface UpcomingWeekModel {
  weekEvents: UtdEventCandidate[];
  addedEventIds: Set<string>;
  /** Dated events matching the filters; ongoing spans are in `ongoing`. */
  filtered: UtdEventCandidate[];
  /** Multi-day spans (see isOngoingUpcomingEvent), listed apart from the dated week. */
  ongoing: UtdEventCandidate[];
  allDayByDay: UtdEventCandidate[][];
  timedByDay: UtdEventCandidate[][];
  agendaByDay: UtdEventCandidate[][];
  recommendations: UtdEventCandidate[];
  nextEvents: UtdEventCandidate[];
  freeCount: number;
  conflictCount: number;
}

// Half-open ranges also handle overnight events and exclusive all-day end dates.
function eventOverlapsRange(event: UtdEventCandidate, rangeStart: number, rangeEnd: number): boolean {
  const start = Date.parse(event.start);
  const end = Date.parse(event.end);
  return Number.isFinite(start) && Number.isFinite(end)
    && end > start && end > rangeStart && start < rangeEnd;
}

function eventOverlapsLocalDay(
  event: UtdEventCandidate,
  day: Date,
  startHour = 0,
  endHour = 24,
): boolean {
  const year = day.getFullYear();
  const month = day.getMonth();
  const date = day.getDate();
  return eventOverlapsRange(
    event,
    new Date(year, month, date, startHour).getTime(),
    new Date(year, month, date, endHour).getTime(),
  );
}

export function upcomingWeekEvents(
  officialEvents: UtdEventCandidate[],
  aiEvents: UtdEventCandidate[],
  days: Date[],
): UtdEventCandidate[] {
  if (days.length === 0) return [];

  const firstDay = days[0];
  const lastDay = days[days.length - 1];
  const weekStart = new Date(firstDay.getFullYear(), firstDay.getMonth(), firstDay.getDate()).getTime();
  const weekEnd = new Date(lastDay.getFullYear(), lastDay.getMonth(), lastDay.getDate() + 1).getTime();

  return mergeDiscoveryEvents(officialEvents, aiEvents)
    .filter((event) => eventOverlapsRange(event, weekStart, weekEnd))
    .sort((left, right) => left.start.localeCompare(right.start));
}

export function buildUpcomingWeekModel({
  officialEvents,
  aiEvents,
  calendarEvents,
  days,
  filter,
  studentsOnly = false,
  query,
  hideAdded,
  freeOnly,
  weekAvailabilityResolved,
  availabilityById,
  now,
}: BuildUpcomingWeekModelInput): UpcomingWeekModel {
  if (days.length === 0) {
    return {
      weekEvents: [],
      addedEventIds: new Set(),
      filtered: [],
      ongoing: [],
      allDayByDay: [],
      timedByDay: [],
      agendaByDay: [],
      recommendations: [],
      nextEvents: [],
      freeCount: 0,
      conflictCount: 0,
    };
  }

  const weekEvents = upcomingWeekEvents(officialEvents, aiEvents, days);

  const addedEventIds = new Set(
    weekEvents
      .filter((event) => eventIsInCalendar(event, calendarEvents))
      .map((event) => event.externalId),
  );

  const normalizedQuery = query.trim().toLowerCase();
  const matching = weekEvents
    .filter((event) => upcomingFilterMatches(event, filter))
    .filter((event) => !studentsOnly || studentEventReason(event) !== null)
    .filter((event) => !hideAdded || !addedEventIds.has(event.externalId))
    // Until the week is verified, retain visible events instead of showing an unexplained empty calendar.
    .filter((event) => !freeOnly || !weekAvailabilityResolved || availabilityById[event.externalId]?.free === true)
    .filter((event) => (
      !normalizedQuery
      || `${event.title} ${event.location ?? ""} ${event.organizer ?? ""} ${event.priorityReason ?? ""}`
        .toLowerCase()
        .includes(normalizedQuery)
    ));
  const filtered = matching.filter((event) => !isOngoingUpcomingEvent(event));
  const ongoing = matching
    .filter(isOngoingUpcomingEvent)
    .sort((left, right) => left.end.localeCompare(right.end) || left.title.localeCompare(right.title));

  const allDayByDay = days.map((day) => filtered.filter((event) => event.allDay && eventOverlapsLocalDay(event, day)));
  // The hour grid only covers 7 AM–11 PM. Keep off-hours events in the agenda
  // without drawing misleading blocks at the grid's first or last hour.
  const timedByDay = days.map((day) => filtered.filter((event) => !event.allDay
    && eventOverlapsLocalDay(event, day, UPCOMING_START_HOUR, UPCOMING_END_HOUR)));
  const agendaByDay = days.map((day) => filtered.filter((event) => eventOverlapsLocalDay(event, day)));

  const notEnded = now === undefined ? filtered : filtered.filter((event) => Date.parse(event.end) > now);
  const recommendations = notEnded
    .filter((event) => studentsOnly || isUpcomingRecommendationCandidate(event))
    .sort((left, right) => (
      upcomingRecommendationScore(right, availabilityById[right.externalId])
      - upcomingRecommendationScore(left, availabilityById[left.externalId])
      || left.start.localeCompare(right.start)
    ))
    .slice(0, 5);

  const recommendationIds = new Set(recommendations.map((event) => event.externalId));
  const nextEvents = notEnded.filter((event) => !recommendationIds.has(event.externalId)).slice(0, 10);

  return {
    weekEvents,
    addedEventIds,
    filtered,
    ongoing,
    allDayByDay,
    timedByDay,
    agendaByDay,
    recommendations,
    nextEvents,
    freeCount: filtered.filter((event) => availabilityById[event.externalId]?.free).length,
    conflictCount: filtered.filter((event) => availabilityById[event.externalId] && !availabilityById[event.externalId]?.free).length,
  };
}
