import type { Event as LifeOSEvent } from "@lifeos/core";
import type { UtdEventCandidate } from "./localist";

export type UpcomingBadgeId =
  | "free-food"
  | "giveaway"
  | "free"
  | "rsvp"
  | "deadline"
  | "career"
  | "home-game"
  | "workshop"
  | "auditions";

export type UpcomingEventFeedback = "interested" | "not_interested";

export interface UpcomingBadge {
  id: UpcomingBadgeId;
  label: string;
}

export interface UpcomingCalendarFit {
  status: "free" | "conflict" | "unknown";
  label: string;
  conflictTitle?: string;
}

export interface UpcomingRankingOptions {
  now?: number;
  calendarEvents?: LifeOSEvent[];
  followedSourceIds?: string[];
  followedOrganizers?: string[];
  feedbackByEventId?: Record<string, UpcomingEventFeedback>;
  learningEvents?: UtdEventCandidate[];
}

const BADGE_RULES: Array<[UpcomingBadgeId, string, RegExp]> = [
  ["free-food", "FREE FOOD", /free\s+(?:food|lunch|dinner|breakfast|pizza|meal)|food\s+(?:will be|is)\s+provided|lunch\s+provided|dinner\s+provided|chick-fil-a/i],
  ["giveaway", "GIVEAWAY", /giveaway|free\s+(?:t-?shirt|shirt|swag|scarf|backpack)|while supplies last/i],
  ["deadline", "DEADLINE", /deadline|apply by|applications?\s+(?:close|due)|due by|submission(?:s)? due/i],
  ["rsvp", "RSVP", /\brsvp\b|registration required|register to attend|sign up to attend|reserve your spot/i],
  ["career", "CAREER", /career|recruit(?:er|ing|ment)?|employer|internship|job fair|networking/i],
  ["home-game", "HOME GAME", /\bvs\.?\s+/i],
  ["workshop", "WORKSHOP", /workshop|bootcamp|training session|hands-on session|clinic/i],
  ["auditions", "AUDITIONS", /audition|tryout/i],
  ["free", "FREE", /\bfree\b|no cost|\$0\b/i],
];

const INTEREST_RULES: Array<[number, RegExp]> = [
  [20, /robotics?|embedded|controls?|automation|autonomous|mechatronics|hardware/i],
  [16, /internship|career fair|recruit(?:er|ing|ment)?|employer|networking/i],
  [14, /electrical engineering|mechanical engineering|computer engineering|engineering/i],
  [12, /entrepreneur|startup|pitch competition|venture|founder|innovation/i],
  [10, /honors|national merit|collegium v|hobson wildenthal/i],
  [8, /hackathon|design competition|case competition|research showcase|research seminar/i],
];

const LEARNING_STOP_WORDS = new Set([
  "about", "after", "again", "also", "and", "are", "at", "for", "from", "have", "into", "our",
  "that", "the", "their", "this", "through", "to", "utd", "with", "you", "your", "event", "events",
  "student", "students", "university", "dallas", "campus", "join", "come", "will", "more", "all",
]);

function haystack(event: UtdEventCandidate): string {
  return `${event.title} ${event.description ?? ""} ${event.location ?? ""} ${event.organizer ?? ""}`;
}

function markerFor(candidate: UtdEventCandidate): string {
  return `UTD event ID: ${candidate.externalId}`;
}

function eventAlreadyAdded(candidate: UtdEventCandidate, calendarEvents: LifeOSEvent[]): boolean {
  const marker = markerFor(candidate);
  return calendarEvents.some((event) => event.notes?.includes(marker));
}

function learningTokens(event: UtdEventCandidate): Set<string> {
  return new Set(haystack(event)
    .toLowerCase()
    .replace(/[^a-z0-9+#]+/g, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !LEARNING_STOP_WORDS.has(token))
    .slice(0, 80));
}

function similarityScore(event: UtdEventCandidate, sample: UtdEventCandidate): number {
  let score = 0;
  const sharedSources = event.sourceIds.filter((sourceId) => sample.sourceIds.includes(sourceId) && sourceId !== "comet-calendar");
  if (sharedSources.length > 0) score += Math.min(12, 6 + sharedSources.length * 3);
  if (event.organizer && sample.organizer && event.organizer.toLowerCase() === sample.organizer.toLowerCase()) score += 18;

  const eventTokens = learningTokens(event);
  const sampleTokens = learningTokens(sample);
  let overlap = 0;
  for (const token of eventTokens) if (sampleTokens.has(token)) overlap += 1;
  score += Math.min(16, overlap * 2);
  return score;
}

function normalizedTitle(value: string): string {
  return value
    .toLowerCase()
    .replace(/\b(?:utd|ut dallas|the university of texas at dallas)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function roundedStart(event: UtdEventCandidate): number | null {
  const start = Date.parse(event.start);
  if (!Number.isFinite(start)) return null;
  return Math.round(start / (30 * 60_000));
}

function organizerKey(event: UtdEventCandidate): string {
  return event.organizer?.trim().toLowerCase() ?? "";
}

/** Two clubs can each list a "General Meeting" at 7 PM; one feed naming two hosts means two events. */
function separateHosts(left: UtdEventCandidate, right: UtdEventCandidate): boolean {
  const feed = (event: UtdEventCandidate) => event.externalId.split(":", 1)[0];
  return organizerKey(left) !== "" && organizerKey(right) !== ""
    && organizerKey(left) !== organizerKey(right) && feed(left) === feed(right);
}

/** "New Year's Eve Party" at two bars is two parties. */
function separatePlaces(left: UtdEventCandidate, right: UtdEventCandidate): boolean {
  const [one, other] = [left.venue, right.venue].map((venue) => normalizedTitle(venue ?? ""));
  return one !== "" && other !== "" && !one.includes(other) && !other.includes(one);
}

/**
 * Multiple UTD feeds sometimes surface the same event with different external IDs.
 * Keep the richer copy instead of making the user dismiss near-identical cards twice.
 */
export function dedupeUpcomingEvents(events: UtdEventCandidate[]): UtdEventCandidate[] {
  const byKey = new Map<string, UtdEventCandidate[]>();
  for (const event of events) {
    const title = normalizedTitle(event.title);
    const start = roundedStart(event);
    const key = title && start !== null ? `${title}:${start}` : event.externalId;
    const matches = byKey.get(key) ?? [];
    if (matches.length === 0) byKey.set(key, matches);
    let index = matches.findIndex((match) => organizerKey(match) !== "" && organizerKey(match) === organizerKey(event) && !separatePlaces(match, event));
    if (index < 0) index = matches.findIndex((match) => !separateHosts(match, event) && !separatePlaces(match, event));
    const existing = matches[index];
    if (!existing) {
      matches.push(event);
      continue;
    }
    const existingRichness = (existing.description?.length ?? 0) + (existing.location ? 40 : 0) + existing.sourceIds.length * 10;
    const eventRichness = (event.description?.length ?? 0) + (event.location ? 40 : 0) + event.sourceIds.length * 10;
    const [richer, other] = eventRichness > existingRichness ? [event, existing] : [existing, event];
    // Only the AI copy carries a priority, and it is often the one with less text.
    const ranked = richer.priority ? richer : other;
    matches[index] = {
      ...richer,
      sourceIds: [...new Set([...existing.sourceIds, ...event.sourceIds])],
      ...(ranked.priority ? { priority: ranked.priority } : {}),
      ...(ranked.priorityReason ? { priorityReason: ranked.priorityReason } : {}),
    };
  }
  return [...byKey.values()].flat();
}

export function learnedUpcomingPreferenceScore(
  event: UtdEventCandidate,
  options: Pick<UpcomingRankingOptions, "feedbackByEventId" | "learningEvents"> = {},
): number {
  const feedback = options.feedbackByEventId ?? {};
  const explicit = feedback[event.externalId];
  const learningEvents = options.learningEvents ?? [];
  const contributions: number[] = [];

  for (const sample of learningEvents) {
    if (sample.externalId === event.externalId) continue;
    const sampleFeedback = feedback[sample.externalId];
    if (!sampleFeedback) continue;
    const similarity = similarityScore(event, sample);
    if (similarity === 0) continue;
    contributions.push(sampleFeedback === "interested" ? similarity : -similarity);
  }

  // A large run of nearly identical events from one organizer should not dominate forever.
  // The strongest six examples are enough to learn the preference while keeping later feedback meaningful.
  const learned = contributions
    .sort((left, right) => Math.abs(right) - Math.abs(left))
    .slice(0, 6)
    .reduce((sum, value) => sum + value, 0);
  const bounded = Math.max(-45, Math.min(45, learned));
  if (explicit === "interested") return bounded + 55;
  if (explicit === "not_interested") return bounded - 120;
  return bounded;
}

export function upcomingEventBadges(event: UtdEventCandidate): UpcomingBadge[] {
  const text = haystack(event);
  const badges: UpcomingBadge[] = [];

  for (const [id, label, pattern] of BADGE_RULES) {
    if (id === "career" && event.sourceIds.includes("career-events")) {
      badges.push({ id, label });
      continue;
    }
    if (id === "home-game" && !event.sourceIds.includes("athletics-events")) continue;
    if (!pattern.test(text)) continue;
    if (id === "free" && badges.some((badge) => badge.id === "free-food" || badge.id === "giveaway")) continue;
    badges.push({ id, label });
  }

  return badges.slice(0, 4);
}

export function upcomingCalendarFit(candidate: UtdEventCandidate, calendarEvents: LifeOSEvent[]): UpcomingCalendarFit {
  if (candidate.allDay) return { status: "unknown", label: "Check your day" };
  const start = Date.parse(candidate.start);
  const end = Date.parse(candidate.end);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return { status: "unknown", label: "Time unavailable" };
  }

  const marker = markerFor(candidate);
  const conflict = calendarEvents.find((event) => {
    if (event.notes?.includes(marker)) return false;
    const eventStart = Date.parse(event.start);
    const eventEnd = Date.parse(event.end);
    if (!Number.isFinite(eventStart) || !Number.isFinite(eventEnd)) return false;
    return start < eventEnd && end > eventStart;
  });

  if (conflict) {
    return {
      status: "conflict",
      label: `Conflicts with ${conflict.title}`,
      conflictTitle: conflict.title,
    };
  }
  return { status: "free", label: "Free at this time" };
}

export function scoreUpcomingEvent(event: UtdEventCandidate, options: UpcomingRankingOptions = {}): number {
  const now = options.now ?? Date.now();
  const calendarEvents = options.calendarEvents ?? [];
  const followedSourceIds = new Set(options.followedSourceIds ?? []);
  const followedOrganizers = new Set((options.followedOrganizers ?? []).map((name) => name.toLowerCase()));
  const start = Date.parse(event.start);
  const hoursAway = Number.isFinite(start) ? (start - now) / 3_600_000 : Number.POSITIVE_INFINITY;
  let score = 0;

  if (hoursAway >= 0 && hoursAway <= 24) score += 18;
  else if (hoursAway <= 72) score += 13;
  else if (hoursAway <= 7 * 24) score += 8;
  else if (hoursAway <= 14 * 24) score += 4;

  const sourceWeights: Record<string, number> = {
    "career-events": 18,
    "ecs-events": 15,
    "honors-events": 13,
    "innovation-events": 12,
    "utd-clubs": 9,
    "student-organizations": 7,
    "athletics-events": 4,
    "urec-events": 4,
  };
  for (const sourceId of event.sourceIds) score += sourceWeights[sourceId] ?? 0;

  for (const sourceId of event.sourceIds) {
    if (followedSourceIds.has(sourceId)) score += 12;
  }
  if (event.organizer && followedOrganizers.has(event.organizer.toLowerCase())) score += 20;

  const text = haystack(event);
  for (const [weight, pattern] of INTEREST_RULES) {
    if (pattern.test(text)) score += weight;
  }

  for (const badge of upcomingEventBadges(event)) {
    if (badge.id === "free-food") score += 14;
    else if (badge.id === "giveaway") score += 9;
    else if (badge.id === "deadline") score += 11;
    else if (badge.id === "career") score += 8;
    else if (badge.id === "rsvp") score += 3;
  }

  const fit = upcomingCalendarFit(event, calendarEvents);
  if (fit.status === "free") score += 7;
  if (fit.status === "conflict") score -= 35;
  if (eventAlreadyAdded(event, calendarEvents)) score -= 25;

  score += learnedUpcomingPreferenceScore(event, options);
  return score;
}

export function rankUpcomingEvents(events: UtdEventCandidate[], options: UpcomingRankingOptions = {}): UtdEventCandidate[] {
  return dedupeUpcomingEvents(events).sort((left, right) => {
    const scoreDifference = scoreUpcomingEvent(right, options) - scoreUpcomingEvent(left, options);
    if (scoreDifference !== 0) return scoreDifference;
    return left.start.localeCompare(right.start);
  });
}

export function whyUpcomingEvent(event: UtdEventCandidate, options: UpcomingRankingOptions = {}): string {
  if ((options.feedbackByEventId ?? {})[event.externalId] === "interested") return "You marked this Interested";
  if (learnedUpcomingPreferenceScore(event, options) >= 12) return "Based on events you marked Interested";
  const followedOrganizers = new Set((options.followedOrganizers ?? []).map((name) => name.toLowerCase()));
  if (event.organizer && followedOrganizers.has(event.organizer.toLowerCase())) return `You follow ${event.organizer}`;
  if (event.sourceIds.some((id) => (options.followedSourceIds ?? []).includes(id))) return "From a source you follow";
  const badges = upcomingEventBadges(event);
  if (badges.some((badge) => badge.id === "free-food")) return "Free food";
  if (badges.some((badge) => badge.id === "career")) return "Career opportunity";
  const text = haystack(event);
  if (/robotics?|embedded|controls?|automation|autonomous|mechatronics|hardware/i.test(text)) return "Matches robotics and hardware interests";
  if (/engineering/i.test(text)) return "Engineering event";
  if (/entrepreneur|startup|pitch competition|venture|founder|innovation/i.test(text)) return "Entrepreneurship and innovation";
  if (/honors|national merit|collegium v|hobson wildenthal/i.test(text)) return "Honors programming";
  return "Timely campus event";
}