import { nextCampusDay, type UtdEventCandidate } from "./localist";

type SidearmEvent = {
  id?: number | string;
  date?: string;
  date_utc?: string;
  end_date?: string | null;
  end_date_utc?: string | null;
  allday?: boolean;
  tbd?: boolean;
  location?: string;
  location_indicator?: "H" | "A" | "N" | string;
  tournament?: string | null;
  sport?: { title?: string };
  opponent?: { title?: string; name?: string };
  schedule?: { url?: string };
  type?: string;
};

type SidearmComponent = {
  type?: string;
  data?: SidearmEvent[];
};

const SIDEARM_OBJECT = /var obj = (\{.*?\});/gs;

function clean(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function eventTitle(event: SidearmEvent): string {
  const sport = clean(event.sport?.title);
  const opponent = clean(event.opponent?.title) || clean(event.opponent?.name);
  if (!sport) return "UT Dallas Athletics";
  if (!opponent) return sport;
  const joiner = event.location_indicator === "A" ? "at" : "vs";
  return `${sport} ${joiner} ${opponent}`;
}

function normalizeSidearmEvent(event: SidearmEvent, now: number): UtdEventCandidate | null {
  if (event.id === undefined || event.id === null) return null;
  const rawStart = clean(event.date_utc) || clean(event.date);
  const startMs = Date.parse(rawStart);
  if (!Number.isFinite(startMs)) return null;
  const rawEnd = clean(event.end_date_utc) || clean(event.end_date);
  const parsedEnd = Date.parse(rawEnd);
  const fallbackEnd = event.allday === true ? nextCampusDay(startMs) : startMs + 2 * 60 * 60 * 1_000;
  const endMs = Number.isFinite(parsedEnd) && parsedEnd > startMs ? parsedEnd : fallbackEnd;
  if (endMs < now) return null;

  const scheduleUrl = clean(event.schedule?.url);
  const location = clean(event.location);
  const details = [
    clean(event.tournament),
    event.tbd === true ? "Time to be announced" : "",
  ].filter(Boolean).join(" · ");

  return {
    externalId: `sidearm:${event.id}`,
    title: eventTitle(event),
    start: new Date(startMs).toISOString(),
    end: new Date(endMs).toISOString(),
    allDay: event.allday === true,
    ...(location ? { location } : {}),
    ...(details ? { description: details } : {}),
    url: scheduleUrl || "https://utdcomets.com/calendar",
    sourceIds: ["athletics-events"],
    ...(event.location_indicator === "N" ? { neutralSite: true } : {}),
  };
}

export function normalizeUtdAthleticsPage(html: string, now = Date.now()): UtdEventCandidate[] {
  const candidates: UtdEventCandidate[] = [];
  for (const match of html.matchAll(SIDEARM_OBJECT)) {
    try {
      const component = JSON.parse(match[1]) as SidearmComponent;
      if (component.type !== "events" || !Array.isArray(component.data)) continue;
      for (const event of component.data) {
        const normalized = normalizeSidearmEvent(event, now);
        if (normalized) candidates.push(normalized);
      }
    } catch {
      // Ignore unrelated or malformed component payloads and keep scanning.
    }
  }

  const seen = new Set<string>();
  return candidates
    .filter((event) => {
      if (seen.has(event.externalId)) return false;
      seen.add(event.externalId);
      return true;
    })
    .sort((left, right) => left.start.localeCompare(right.start));
}

function titleTokens(title: string): Set<string> {
  return new Set(title.toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter((token) => token.length > 2));
}

/** 0 when the events can't be the same one; otherwise 0–1, where 1 means the same title words. */
function eventSimilarity(left: UtdEventCandidate, right: UtdEventCandidate): number {
  if (Math.abs(Date.parse(left.start) - Date.parse(right.start)) > 5 * 60 * 1_000) return 0;
  const leftTokens = titleTokens(left.title);
  const rightTokens = titleTokens(right.title);
  if (leftTokens.size === 0 || rightTokens.size === 0) return 0;
  const overlap = [...leftTokens].filter((token) => rightTokens.has(token)).length;
  if (overlap / Math.min(leftTokens.size, rightTokens.size) < 0.6) return 0;
  return overlap / (leftTokens.size + rightTokens.size - overlap);
}

// These feeds give every event its own ID, so two entries in one feed are two events
// however alike their titles are. Scraped pages can list one event twice.
const FEED_WITH_EVENT_IDS = /^(?:localist|sidearm|utd-clubs|acm-utd):/;

function richerText(current: string | undefined, incoming: string | undefined): string | undefined {
  const currentValue = clean(current);
  const incomingValue = clean(incoming);
  if (!currentValue) return incomingValue || undefined;
  if (!incomingValue) return currentValue;
  return incomingValue.length > currentValue.length ? incomingValue : currentValue;
}

export function mergeUtdEventSources(
  primary: UtdEventCandidate[],
  secondary: UtdEventCandidate[],
): UtdEventCandidate[] {
  const merged = [...primary];
  // Pair the closest titles first, and let a primary event stand for only one entry of a feed
  // with IDs. Otherwise the women's game joins the men's game at the same time and disappears.
  const pairs = secondary
    .flatMap((event) => primary.map((candidate) => ({ event, candidate, score: eventSimilarity(candidate, event) })))
    .filter((pair) => pair.score > 0)
    .sort((left, right) => right.score - left.score);
  const duplicates = new Map<UtdEventCandidate, UtdEventCandidate>();
  const paired = new Set<UtdEventCandidate>();
  for (const { event, candidate } of pairs) {
    const hasId = FEED_WITH_EVENT_IDS.test(event.externalId);
    if (duplicates.has(event) || (hasId && paired.has(candidate))) continue;
    duplicates.set(event, candidate);
    if (hasId) paired.add(candidate);
  }
  for (const event of secondary) {
    const duplicate = duplicates.get(event) ?? (FEED_WITH_EVENT_IDS.test(event.externalId)
      ? undefined
      : merged.slice(primary.length).find((candidate) => eventSimilarity(candidate, event) > 0));
    if (duplicate) {
      duplicate.sourceIds = [...new Set([...duplicate.sourceIds, ...event.sourceIds])];
      duplicate.description = richerText(duplicate.description, event.description);
      duplicate.location = richerText(duplicate.location, event.location);
      duplicate.organizer = duplicate.organizer || event.organizer;
      continue;
    }
    merged.push(event);
  }
  return merged.sort((left, right) => left.start.localeCompare(right.start));
}
