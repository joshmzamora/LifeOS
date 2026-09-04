import { normalizeUtdLocalistResponse, type UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { UTD_INTEGRATIONS, utdIntegrationById } from "@/lib/integrations/utd/registry";
import { mergeUtdEventSources, normalizeUtdAthleticsPage } from "@/lib/integrations/utd/sidearm";

const LOCALIST_EVENTS_URL = "https://calendar.utdallas.edu/api/2/events";
const CALENDAR_URL = "https://calendar.utdallas.edu/";
const ATHLETICS_URL = "https://utdcomets.com/calendar";
const EVENT_SOURCES = UTD_INTEGRATIONS
  .filter((source) => source.kind === "events" && source.availability === "live")
  .map(({ id, name, officialUrl }) => ({ id, name, officialUrl }));

function clampDays(value: string | null): number {
  const parsed = Number(value ?? 45);
  if (!Number.isFinite(parsed)) return 45;
  return Math.max(1, Math.min(120, Math.round(parsed)));
}

function unavailableEvents(): Response {
  return Response.json(
    {
      events: [],
      unavailable: true,
      message: "Live UT Dallas events are temporarily unavailable.",
      source: "Official UT Dallas calendars",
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

async function loadLocalistEvents(upstream: URL): Promise<UtdEventCandidate[]> {
  const response = await fetch(upstream, {
    headers: {
      accept: "application/json",
      "user-agent": "LifeOS/1.0 (+UT Dallas campus integration)",
    },
    next: { revalidate: 300 },
  });
  if (!response.ok) return [];
  return normalizeUtdLocalistResponse(await response.json());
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

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const days = clampDays(url.searchParams.get("days"));
  const requestedSources = url.searchParams.getAll("source").filter((id) => {
    const source = utdIntegrationById(id);
    return source?.kind === "events" && source.availability === "live";
  });

  const upstream = new URL(LOCALIST_EVENTS_URL);
  upstream.searchParams.set("days", String(days));
  upstream.searchParams.set("pp", "100");
  upstream.searchParams.set("distinct", "true");
  upstream.searchParams.set("sort", "date");
  upstream.searchParams.set("for", "widget");

  const wantsLocalist = requestedSources.length === 0 || requestedSources.some((id) => id !== "athletics-events");
  const wantsAthletics = requestedSources.length === 0 || requestedSources.includes("athletics-events");
  const [localistResult, athleticsResult] = await Promise.allSettled([
    wantsLocalist ? loadLocalistEvents(upstream) : Promise.resolve([]),
    wantsAthletics ? loadAthleticsEvents() : Promise.resolve([]),
  ]);

  const localistEvents = localistResult.status === "fulfilled" ? localistResult.value : [];
  const athleticsEvents = athleticsResult.status === "fulfilled" ? athleticsResult.value : [];
  const sourceAvailable = localistEvents.length > 0 || athleticsEvents.length > 0;
  if (!sourceAvailable) return unavailableEvents();

  const events = mergeUtdEventSources(localistEvents, athleticsEvents)
    .filter((event) => requestedSources.length === 0 || event.sourceIds.some((id) => requestedSources.includes(id)));
  return Response.json(
    {
      events,
      unavailable: false,
      fetchedAt: new Date().toISOString(),
      source: "Official UT Dallas calendars",
      sourceUrl: CALENDAR_URL,
      sources: EVENT_SOURCES,
    },
    { headers: { "cache-control": "public, max-age=120, s-maxage=300, stale-while-revalidate=900" } },
  );
}
