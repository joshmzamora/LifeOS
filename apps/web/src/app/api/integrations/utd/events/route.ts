import { buildUtdClubsRequestUrl, normalizeUtdClubsResponse } from "@/lib/integrations/utd/clubs";
import { normalizeUtdLocalistResponse, type UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { UTD_INTEGRATIONS, utdIntegrationById } from "@/lib/integrations/utd/registry";
import { mergeUtdEventSources, normalizeUtdAthleticsPage } from "@/lib/integrations/utd/sidearm";
import { UTD_UPCOMING_SOURCES, utdUpcomingSourceById } from "@/lib/integrations/utd/upcoming-sources";

const LOCALIST_EVENTS_URL = "https://calendar.utdallas.edu/api/2/events";
const LOCALIST_PAGE_LIMIT = 5;
const CALENDAR_URL = "https://calendar.utdallas.edu/";
const ATHLETICS_URL = "https://utdcomets.com/calendar";
const REGISTERED_EVENT_SOURCES = UTD_INTEGRATIONS
  .filter((source) => source.kind === "events" && source.availability === "live")
  .map(({ id, name, officialUrl }) => ({ id, name, officialUrl }));
const registeredEventSourceIds = new Set(REGISTERED_EVENT_SOURCES.map((source) => source.id));
const EVENT_SOURCES = [
  ...REGISTERED_EVENT_SOURCES,
  ...UTD_UPCOMING_SOURCES
    .filter((source) => source.liveInFeed && !registeredEventSourceIds.has(source.id))
    .map(({ id, label: name, officialUrl }) => ({ id, name, officialUrl })),
];

function clampDays(value: string | null): number {
  const parsed = Number(value ?? 45);
  if (!Number.isFinite(parsed)) return 45;
  return Math.max(1, Math.min(120, Math.round(parsed)));
}

function clampPages(value: string | null): number {
  const parsed = Number(value ?? LOCALIST_PAGE_LIMIT);
  if (!Number.isFinite(parsed)) return LOCALIST_PAGE_LIMIT;
  return Math.max(1, Math.min(LOCALIST_PAGE_LIMIT, Math.round(parsed)));
}

function unavailableEvents(): Response {
  return Response.json(
    {
      events: [],
      unavailable: true,
      message: "Live UT Dallas events are temporarily unavailable.",
      source: "Public UT Dallas event sources",
      sourceUrl: CALENDAR_URL,
      sources: EVENT_SOURCES,
    },
    {
      headers: {
        "cache-control": "public, max-age=30, s-maxage=60, stale-while-revalidate=180",
      },
    },
  );
}

async function loadLocalistPage(upstream: URL): Promise<unknown | null> {
  const response = await fetch(upstream, {
    headers: {
      accept: "application/json",
      "user-agent": "LifeOS/1.0 (+UT Dallas campus integration)",
    },
    next: { revalidate: 300 },
  });
  if (!response.ok) return null;
  return response.json();
}

async function loadLocalistEvents(upstream: URL, pageLimit: number): Promise<UtdEventCandidate[]> {
  const pageResults = await Promise.allSettled(
    Array.from({ length: pageLimit }, async (_, index) => {
      const pageUrl = new URL(upstream);
      pageUrl.searchParams.set("page", String(index + 1));
      return loadLocalistPage(pageUrl);
    }),
  );
  const pages = pageResults.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
  const seen = new Set<string>();
  return pages
    .flatMap((payload) => normalizeUtdLocalistResponse(payload))
    .filter((event) => {
      if (seen.has(event.externalId)) return false;
      seen.add(event.externalId);
      return true;
    })
    .sort((left, right) => left.start.localeCompare(right.start));
}

async function loadAthleticsEvents(): Promise<UtdEventCandidate[]> {
  const response = await fetch(ATHLETICS_URL, {
    headers: {
      accept: "text/html",
      "user-agent": "LifeOS/1.0 (+UT Dallas campus integration)",
    },
    next: { revalidate: 300 },
  });
  if (!response.ok) return [];
  return normalizeUtdAthleticsPage(await response.text());
}

async function loadUtdClubsEvents(days: number): Promise<UtdEventCandidate[]> {
  const response = await fetch(buildUtdClubsRequestUrl(), {
    headers: {
      accept: "application/json",
      "user-agent": "LifeOS/1.0 (+UT Dallas public club events)",
    },
    next: { revalidate: 300 },
  });
  if (!response.ok) return [];
  const now = Date.now();
  return normalizeUtdClubsResponse(await response.json(), now, now + days * 24 * 60 * 60 * 1_000);
}

function isLiveRequestedSource(id: string): boolean {
  if (utdUpcomingSourceById(id)?.liveInFeed) return true;
  const source = utdIntegrationById(id);
  return source?.kind === "events" && source.availability === "live";
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const days = clampDays(url.searchParams.get("days"));
  const pages = clampPages(url.searchParams.get("pages"));
  const requestedSources = url.searchParams.getAll("source").filter(isLiveRequestedSource);

  const upstream = new URL(LOCALIST_EVENTS_URL);
  upstream.searchParams.set("days", String(days));
  upstream.searchParams.set("pp", "100");
  upstream.searchParams.set("distinct", "true");
  upstream.searchParams.set("sort", "date");
  upstream.searchParams.set("for", "widget");

  const directOnly = new Set(["athletics-events", "utd-clubs"]);
  const wantsLocalist = requestedSources.length === 0 || requestedSources.some((id) => !directOnly.has(id));
  const wantsAthletics = requestedSources.length === 0 || requestedSources.includes("athletics-events");
  const wantsClubs = requestedSources.length === 0 || requestedSources.includes("utd-clubs") || requestedSources.includes("student-organizations");
  const [localistResult, athleticsResult, clubsResult] = await Promise.allSettled([
    wantsLocalist ? loadLocalistEvents(upstream, pages) : Promise.resolve([]),
    wantsAthletics ? loadAthleticsEvents() : Promise.resolve([]),
    wantsClubs ? loadUtdClubsEvents(days) : Promise.resolve([]),
  ]);

  const localistEvents = localistResult.status === "fulfilled" ? localistResult.value : [];
  const athleticsEvents = athleticsResult.status === "fulfilled" ? athleticsResult.value : [];
  const clubsEvents = clubsResult.status === "fulfilled" ? clubsResult.value : [];
  const sourceAvailable = localistEvents.length > 0 || athleticsEvents.length > 0 || clubsEvents.length > 0;
  if (!sourceAvailable) return unavailableEvents();

  const events = mergeUtdEventSources(
    mergeUtdEventSources(localistEvents, athleticsEvents),
    clubsEvents,
  ).filter((event) => requestedSources.length === 0 || event.sourceIds.some((id) => requestedSources.includes(id)));

  return Response.json(
    {
      events,
      unavailable: false,
      fetchedAt: new Date().toISOString(),
      source: "Public UT Dallas event sources",
      sourceUrl: CALENDAR_URL,
      sources: EVENT_SOURCES,
    },
    { headers: { "cache-control": "public, max-age=120, s-maxage=300, stale-while-revalidate=900" } },
  );
}
