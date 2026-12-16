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

function likelySameEvent(left: UtdEventCandidate, right: UtdEventCandidate): boolean {
  if (Math.abs(Date.parse(left.start) - Date.parse(right.start)) > 5 * 60 * 1_000) return false;
  const leftTokens = titleTokens(left.title);
  const rightTokens = titleTokens(right.title);
  if (leftTokens.size === 0 || rightTokens.size === 0) return false;
  const overlap = [...leftTokens].filter((token) => rightTokens.has(token)).length;
  return overlap / Math.min(leftTokens.size, rightTokens.size) >= 0.6;
}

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
  for (const event of secondary) {
    const duplicate = merged.find((candidate) => likelySameEvent(candidate, event));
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
