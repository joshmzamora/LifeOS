import type { Event as LifeOSEvent } from "@lifeos/core";
import type { UtdEventCandidate, UpcomingEventPriority } from "@/lib/integrations/utd/localist";
import { dedupeUpcomingEvents } from "@/lib/integrations/utd/upcoming-radar";
import type { CalendarAvailability } from "@/lib/planning/calendar-availability";

export type UpcomingFilterId =
  | "all"
  | "top"
  | "career"
  | "engineering"
  | "research"
  | "innovation"
  | "honors"
  | "clubs"
  | "academic"
  | "sports"
  | "arts"
  | "wellness";

export const UPCOMING_FILTERS: Array<{ id: UpcomingFilterId; label: string; sources: string[] }> = [
  { id: "all", label: "Everything", sources: [] },
  { id: "top", label: "Top picks", sources: [] },
  { id: "career", label: "Career", sources: ["career-events"] },
  { id: "engineering", label: "Engineering", sources: ["ecs-events"] },
  { id: "research", label: "Research", sources: ["research-events"] },
  { id: "innovation", label: "Innovation", sources: ["innovation-events"] },
  { id: "honors", label: "Honors", sources: ["honors-events"] },
  { id: "clubs", label: "Clubs", sources: ["utd-clubs", "student-organizations"] },
  { id: "academic", label: "Academic", sources: ["academic-calendar"] },
  { id: "sports", label: "Sports", sources: ["athletics-events", "urec-events"] },
  { id: "arts", label: "Arts", sources: ["arts-events", "bass-events"] },
  { id: "wellness", label: "Wellness", sources: ["health-events"] },
];

export const UPCOMING_PRIORITY_LABELS: Record<UpcomingEventPriority, string> = {
  must_attend: "Must attend",
  high_value: "High value",
  optional: "Optional",
  skip: "Skip",
};

export const UPCOMING_START_HOUR = 7;
export const UPCOMING_END_HOUR = 23;
export const UPCOMING_MOBILE_HOUR_HEIGHT = 50;
export const UPCOMING_DESKTOP_HOUR_HEIGHT = 64;

function comparableTitle(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function eventIsInCalendar(candidate: UtdEventCandidate, calendarEvents: LifeOSEvent[]): boolean {
  const utdMarker = `UTD event ID: ${candidate.externalId}`;
  const upcomingMarker = `Upcoming event ID: ${candidate.externalId}`;
  const title = comparableTitle(candidate.title);
  const start = Date.parse(candidate.start);
  return calendarEvents.some((event) => (
    event.notes?.includes(utdMarker)
    || event.notes?.includes(upcomingMarker)
    || (comparableTitle(event.title) === title && Math.abs(Date.parse(event.start) - start) < 60_000)
  ));
}

export function upcomingFilterMatches(event: UtdEventCandidate, filter: UpcomingFilterId): boolean {
  if (filter === "all") return event.priority !== "skip";
  if (filter === "top") return event.priority === "must_attend" || event.priority === "high_value";
  const sources = UPCOMING_FILTERS.find((item) => item.id === filter)?.sources ?? [];
  if (event.sourceIds.some((source) => sources.includes(source))) return true;
  const haystack = `${event.title} ${event.description ?? ""} ${event.organizer ?? ""}`;
  if (filter === "career") return /career|internship|recruit|employer|network/i.test(haystack);
  if (filter === "engineering") return /engineering|robot|mechanical|electrical|semiconductor|hardware|embedded|mechatronic|computer science|\becs\b/i.test(haystack);
  if (filter === "research") return /research|seminar|symposium|lab/i.test(haystack);
  if (filter === "innovation") return /entrepreneur|innovation|startup|founder|pitch|venture/i.test(haystack);
  if (filter === "honors") return /honors|hobson|collegium|national merit/i.test(haystack);
  if (filter === "clubs") return /club|student org|organization/i.test(haystack);
  if (filter === "academic") return /academic|registrar|class|exam|registration/i.test(haystack);
  if (filter === "sports") return /sport|basketball|soccer|volleyball|baseball|fitness|intramural/i.test(haystack);
  if (filter === "arts") return /arts|concert|theatre|theater|gallery|performance/i.test(haystack);
  if (filter === "wellness") return /health|wellness|counseling/i.test(haystack);
  return false;
}

export function upcomingEventTime(event: UtdEventCandidate): string {
  if (event.allDay) return "All day";
  const start = new Date(event.start);
  const end = new Date(event.end);
  return `${start.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}–${end.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

export function upcomingEventDay(event: UtdEventCandidate): string {
  return new Date(event.start).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

export function upcomingConflictTime(startValue: string, endValue: string): string {
  const start = new Date(startValue);
  const end = new Date(endValue);
  return `${start.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}–${end.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

export function upcomingRangePosition(
  startValue: string,
  endValue: string,
  hourHeight: number,
): { top: number; height: number } {
  // Event sources can serialize local times as UTC. Position them using the
  // viewer's local clock, just like the labels rendered in the week grid.
  const start = new Date(startValue);
  const end = new Date(endValue);
  const startMinutes = start.getHours() * 60 + start.getMinutes();
  // Preserve the next-day boundary when a late event crosses midnight.
  const localDayOffset = (
    Date.UTC(end.getFullYear(), end.getMonth(), end.getDate())
    - Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())
  ) / 86_400_000;
  const endMinutes = localDayOffset * 24 * 60 + end.getHours() * 60 + end.getMinutes();
  const visibleStart = UPCOMING_START_HOUR * 60;
  const visibleEnd = UPCOMING_END_HOUR * 60;
  const clippedStart = Math.max(visibleStart, Math.min(visibleEnd, startMinutes));
  const clippedEnd = Math.max(clippedStart + 15, Math.min(visibleEnd, endMinutes));
  return {
    top: ((clippedStart - visibleStart) / 60) * hourHeight,
    height: Math.max(
      hourHeight >= UPCOMING_DESKTOP_HOUR_HEIGHT ? 30 : 25,
      ((clippedEnd - clippedStart) / 60) * hourHeight,
    ),
  };
}

export function upcomingWeekTitle(days: Date[]): string {
  const first = days[0];
  const last = days[6];
  if (first.getMonth() === last.getMonth()) {
    return first.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  }
  return `${first.toLocaleDateString(undefined, { month: "short" })} – ${last.toLocaleDateString(undefined, { month: "short", year: "numeric" })}`;
}

export function upcomingSourceLabel(event: UtdEventCandidate): string {
  if (event.organizer) return event.organizer;
  if (event.ingestionSource === "ai") return "LifeOS discovery";
  if (event.sourceIds.includes("career-events")) return "Career Center";
  if (event.sourceIds.includes("ecs-events")) return "ECS";
  if (event.sourceIds.includes("utd-clubs")) return "UTD Clubs";
  if (event.sourceIds.includes("athletics-events")) return "Athletics";
  if (event.sourceIds.includes("honors-events")) return "Honors";
  if (event.sourceIds.includes("research-events")) return "Research";
  if (event.sourceIds.includes("innovation-events")) return "Innovation";
  return "UT Dallas";
}

export function upcomingCategoryLabel(event: UtdEventCandidate): string {
  const ordered: Array<[string, string]> = [
    ["career-events", "Career"],
    ["ecs-events", "Engineering"],
    ["research-events", "Research"],
    ["innovation-events", "Innovation"],
    ["honors-events", "Honors"],
    ["utd-clubs", "Clubs"],
    ["student-organizations", "Clubs"],
    ["academic-calendar", "Academic"],
    ["athletics-events", "Sports"],
    ["urec-events", "Sports"],
    ["arts-events", "Arts"],
    ["bass-events", "Arts"],
    ["health-events", "Wellness"],
  ];
  return ordered.find(([source]) => event.sourceIds.includes(source))?.[1] ?? "Campus";
}

export function mergeDiscoveryEvents(
  officialEvents: UtdEventCandidate[],
  aiEvents: UtdEventCandidate[],
): UtdEventCandidate[] {
  const merged = new Map<string, UtdEventCandidate>();
  for (const event of dedupeUpcomingEvents(officialEvents)) merged.set(event.externalId, event);
  for (const event of aiEvents) {
    const existing = merged.get(event.externalId);
    if (!existing) {
      merged.set(event.externalId, event);
      continue;
    }
    merged.set(event.externalId, {
      ...existing,
      ...event,
      location: event.location || existing.location,
      description: event.description || existing.description,
      organizer: event.organizer || existing.organizer,
      sourceIds: [...new Set([...existing.sourceIds, ...event.sourceIds])],
    });
  }
  return dedupeUpcomingEvents([...merged.values()]);
}

function priorityWeight(event: UtdEventCandidate): number {
  if (event.priority === "must_attend") return 5;
  if (event.priority === "high_value") return 4;
  if (event.priority === "optional") return 2;
  if (event.priority === "skip") return 0;
  return 1;
}

function interestWeight(event: UtdEventCandidate): number {
  let score = 0;
  if (event.sourceIds.includes("career-events")) score += 30;
  if (event.sourceIds.includes("ecs-events")) score += 30;
  if (event.sourceIds.includes("research-events")) score += 25;
  if (event.sourceIds.includes("innovation-events")) score += 25;
  if (event.sourceIds.includes("honors-events")) score += 16;
  return score;
}

export function isUpcomingRecommendationCandidate(event: UtdEventCandidate): boolean {
  return event.priority !== "skip" && (priorityWeight(event) >= 4 || interestWeight(event) > 0);
}

export function upcomingRecommendationScore(
  event: UtdEventCandidate,
  availability?: CalendarAvailability,
): number {
  const explicit = priorityWeight(event) * 100;
  const fit = availability?.free ? 18 : availability ? -12 : 0;
  const ai = event.ingestionSource === "ai" ? 8 : 0;
  return explicit + interestWeight(event) + fit + ai;
}

export function upcomingEventStatus(
  event: UtdEventCandidate,
  calendarEvents: LifeOSEvent[],
  availabilityById: Record<string, CalendarAvailability>,
  loading: boolean,
): { label: string; state: "added" | "free" | "conflict" | "checking" } | null {
  if (eventIsInCalendar(event, calendarEvents)) return { label: "Added", state: "added" };
  const availability = availabilityById[event.externalId];
  if (availability?.free) return { label: "Free", state: "free" };
  if (availability && !availability.free) return { label: "Conflict", state: "conflict" };
  return loading ? { label: "Checking", state: "checking" } : null;
}
