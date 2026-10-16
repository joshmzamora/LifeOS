import type { Event as LifeOSEvent } from "@lifeos/core";
import { isSameLocalDay } from "@/lib/dates/calendar";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import type { CalendarAvailability } from "@/lib/planning/calendar-availability";
import {
  eventIsInCalendar,
  isUpcomingRecommendationCandidate,
  mergeDiscoveryEvents,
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
  weekAvailabilityResolved: boolean;
  availabilityById: Record<string, CalendarAvailability>;
}

export interface UpcomingWeekModel {
  weekEvents: UtdEventCandidate[];
  addedEventIds: Set<string>;
  filtered: UtdEventCandidate[];
  allDayByDay: UtdEventCandidate[][];
  timedByDay: UtdEventCandidate[][];
  agendaByDay: UtdEventCandidate[][];
  recommendations: UtdEventCandidate[];
  nextEvents: UtdEventCandidate[];
  freeCount: number;
  conflictCount: number;
}

export function upcomingWeekEvents(
  officialEvents: UtdEventCandidate[],
  aiEvents: UtdEventCandidate[],
  days: Date[],
): UtdEventCandidate[] {
  if (days.length === 0) return [];

  const weekStart = days[0].getTime();
  const weekEnd = new Date(days[days.length - 1]);
  weekEnd.setDate(weekEnd.getDate() + 1);

  return mergeDiscoveryEvents(officialEvents, aiEvents)
    .filter((event) => {
      const start = Date.parse(event.start);
      const end = Date.parse(event.end);
      return Number.isFinite(start) && Number.isFinite(end) && end > weekStart && start < weekEnd.getTime();
    })
    .sort((left, right) => left.start.localeCompare(right.start));
}

export function buildUpcomingWeekModel({
  officialEvents,
  aiEvents,
  calendarEvents,
  days,
  filter,
  query,
  hideAdded,
  freeOnly,
  weekAvailabilityResolved,
  availabilityById,
}: BuildUpcomingWeekModelInput): UpcomingWeekModel {
  if (days.length === 0) {
    return {
      weekEvents: [],
      addedEventIds: new Set(),
      filtered: [],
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
  const filtered = weekEvents
    .filter((event) => upcomingFilterMatches(event, filter))
    .filter((event) => !hideAdded || !addedEventIds.has(event.externalId))
    .filter((event) => !freeOnly || !weekAvailabilityResolved || availabilityById[event.externalId]?.free === true)
    .filter((event) => (
      !normalizedQuery
      || `${event.title} ${event.location ?? ""} ${event.organizer ?? ""} ${event.priorityReason ?? ""}`
        .toLowerCase()
        .includes(normalizedQuery)
    ));

  const allDayByDay = days.map((day) => filtered.filter((event) => event.allDay && isSameLocalDay(new Date(event.start), day)));
  const timedByDay = days.map((day) => filtered.filter((event) => !event.allDay && isSameLocalDay(new Date(event.start), day)));
  const agendaByDay = days.map((day) => filtered.filter((event) => isSameLocalDay(new Date(event.start), day)));

  const recommendations = filtered
    .filter(isUpcomingRecommendationCandidate)
    .sort((left, right) => (
      upcomingRecommendationScore(right, availabilityById[right.externalId])
      - upcomingRecommendationScore(left, availabilityById[left.externalId])
      || left.start.localeCompare(right.start)
    ))
    .slice(0, 5);

  const recommendationIds = new Set(recommendations.map((event) => event.externalId));
  const nextEvents = filtered.filter((event) => !recommendationIds.has(event.externalId)).slice(0, 10);

  return {
    weekEvents,
    addedEventIds,
    filtered,
    allDayByDay,
    timedByDay,
    agendaByDay,
    recommendations,
    nextEvents,
    freeCount: filtered.filter((event) => availabilityById[event.externalId]?.free).length,
    conflictCount: filtered.filter((event) => availabilityById[event.externalId] && !availabilityById[event.externalId]?.free).length,
  };
}
