import type { Event as LifeOSEvent } from "@lifeos/core";
import type { UtdEventCandidate, UpcomingEventPriority } from "@/lib/integrations/utd/localist";
import { dedupeUpcomingEvents } from "@/lib/integrations/utd/upcoming-radar";
import { DEFAULT_TIME_ZONE, zonedParts, type CalendarAvailability } from "@/lib/planning/calendar-availability";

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

// Require a concrete activity or student-facing host. Calendars often append
// campus-wide boilerplate, so only use the beginning of a description for perks.
export function studentEventReason(event: UtdEventCandidate): string | null {
  const title = event.title;
  const intro = event.description?.slice(0, 320) ?? "";
  if (event.priority === "skip" || event.sourceIds.includes("academic-calendar")) return null;
  if (/\b(cancell?ed|deadline|dissertation|thesis defense|faculty senate|staff council|prospective students?|admissions?|registration dates?|payroll|closed for|university closure)\b/i.test(title)) return null;
  if (/\b(?:(?:faculty|staff|employees?|alumni|graduate students?)(?: and staff)?[ -]only|only open to (?:faculty|staff|employees?|graduate students?)|for faculty and staff|invite[ -]only|invitation only)\b/i.test(title + " " + intro)) return null;

  if (/\b(free (food|pizza|snacks?|lunch|dinner|coffee|tacos?|swag|shirts?)|giveaways?|pizza party|sock day)\b/i.test(title + " " + intro)) return "Food & giveaways";
  if (/\b(career|internships?|recruiting|employer|job fair|mock interview|r[eé]sum[eé]s?|networking|handshake)\b/i.test(title)) return "Career prep";
  if (/\b(hackathons?|makeathons?|workshops?|maker ?space|design challenge|pitch competition|undergraduate research|robotics|project showcase)\b/i.test(title)) return "Build & learn";
  if (/\b(mixers?|socials?|meetups?|game night|movie night|karaoke|trivia|concerts?|festivals?|comet con|cometville|canvas (?:&|and) clay|suaab|weeks? of welcome|homecoming|stress ?busters|open mic|block party|volunteering)\b/i.test(title)) return "Campus life";
  if (/\b(intramurals?|pickup|tournament|climbing|yoga|basketball|volleyball|soccer|group fitness|pickleball)\b/i.test(title) || event.sourceIds.includes("urec-events")) return "Sports & rec";
  if (/\b(clubs?|student orgs?|student organizations?|org fair|general body meeting)\b/i.test(title)
    || event.sourceIds.some(id => id === "utd-clubs" || id === "student-organizations")) return "Meet a club";
  return null;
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

/**
 * Campus feeds sometimes publish a recurring club meeting as one span covering
 * the whole term (e.g. Aug 27 4 PM → Dec 10). Anything longer than a week is
 * "ongoing": listed by its date range, never drawn as a timed block, checked
 * for conflicts, recommended, or offered as a single calendar event. Real
 * multi-day events (a conference, a weekend hackathon) stay in the week.
 */
const ONGOING_EVENT_MS = 7 * 24 * 60 * 60 * 1000;

export function isOngoingUpcomingEvent(event: UtdEventCandidate): boolean {
  const start = Date.parse(event.start);
  const end = Date.parse(event.end);
  return Number.isFinite(start) && Number.isFinite(end) && end - start > ONGOING_EVENT_MS;
}

function shortDate(value: number): string {
  return new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Last day an ongoing event covers; all-day ends are exclusive. */
function ongoingLastDay(event: UtdEventCandidate): number {
  return Date.parse(event.end) - (event.allDay ? 1 : 0);
}

export function upcomingEventTime(event: UtdEventCandidate): string {
  if (isOngoingUpcomingEvent(event)) return `${shortDate(Date.parse(event.start))} – ${shortDate(ongoingLastDay(event))}`;
  if (event.allDay) return "All day";
  const start = new Date(event.start);
  const end = new Date(event.end);
  // A weekend hackathon would otherwise read "6:00 PM–6:00 PM". A late night needs no day names.
  if (end.getTime() - start.getTime() > 12 * 60 * 60 * 1000 && start.toDateString() !== end.toDateString()) {
    const dayTime = { weekday: "short", hour: "numeric", minute: "2-digit" } as const;
    return `${start.toLocaleString(undefined, dayTime)} – ${end.toLocaleString(undefined, dayTime)}`;
  }
  return `${start.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}–${end.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

export function upcomingEventDay(event: UtdEventCandidate): string {
  if (isOngoingUpcomingEvent(event)) return `Through ${shortDate(ongoingLastDay(event))}`;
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
  day: Date = new Date(startValue),
): { top: number; height: number } {
  // Clip against the column's actual local day, not the event's start day.
  // This keeps overnight and multi-day events in the correct hour column.
  const year = day.getFullYear();
  const month = day.getMonth();
  const date = day.getDate();
  const visibleStart = new Date(year, month, date, UPCOMING_START_HOUR).getTime();
  const visibleEnd = new Date(year, month, date, UPCOMING_END_HOUR).getTime();
  const clippedStart = Math.max(visibleStart, Math.min(visibleEnd, Date.parse(startValue)));
  const clippedEnd = Math.max(clippedStart, Math.min(visibleEnd, Date.parse(endValue)));
  if (clippedEnd <= clippedStart) return { top: 0, height: 0 };
  return {
    top: ((clippedStart - visibleStart) / 3_600_000) * hourHeight,
    height: Math.max(
      hourHeight >= UPCOMING_DESKTOP_HOUR_HEIGHT ? 30 : 25,
      ((clippedEnd - clippedStart) / 3_600_000) * hourHeight,
    ),
  };
}

/** Subtitle range for the Upcoming header, which already shows the month as its title. */
export function upcomingWeekRangeLabel(days: Date[]): string {
  const first = days[0];
  const last = days[6];
  const start = first.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const end = first.getMonth() === last.getMonth()
    ? last.toLocaleDateString(undefined, { day: "numeric" })
    : last.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return `${start} – ${end}`;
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

/**
 * An all-day event means a calendar date, not an instant. Feeds send Dallas midnight and AI picks
 * with a bare date are stored as midnight UTC; move both to this device's midnight so the event
 * sits on its published date in any timezone.
 */
function withLocalAllDayDates(event: UtdEventCandidate): UtdEventCandidate {
  if (!event.allDay) return event;
  const local = (value: string): string => {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return value;
    // Dallas midnight is 5 or 6 AM UTC, so midnight UTC is always a bare date.
    const bareDate = date.getTime() % (24 * 60 * 60 * 1000) === 0;
    const { year, month, day, hour, minute } = zonedParts(date, bareDate ? "UTC" : DEFAULT_TIME_ZONE);
    return new Date(year, month - 1, day, hour, minute).toISOString();
  };
  return { ...event, start: local(event.start), end: local(event.end) };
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
      // The saved pick keeps the details it was saved with; the feed knows about later changes.
      title: existing.title,
      start: existing.start,
      end: existing.end,
      allDay: existing.allDay,
      location: existing.location || event.location,
      description: event.description || existing.description,
      organizer: event.organizer || existing.organizer,
      sourceIds: [...new Set([...existing.sourceIds, ...event.sourceIds])],
    });
  }
  return dedupeUpcomingEvents([...merged.values()].map(withLocalAllDayDates));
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
  if (isOngoingUpcomingEvent(event)) return null;
  const availability = availabilityById[event.externalId];
  if (availability?.free) return { label: "Free", state: "free" };
  if (availability && !availability.free) return { label: "Conflict", state: "conflict" };
  return loading ? { label: "Checking", state: "checking" } : null;
}
