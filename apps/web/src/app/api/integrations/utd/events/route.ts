import { normalizeAcmUtdEvents } from "@/lib/integrations/utd/acm";
import { buildUtdClubsRequestUrl, normalizeUtdClubsResponse } from "@/lib/integrations/utd/clubs";
import { normalizeUtdLocalistResponse, type UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { UTD_INTEGRATIONS, utdIntegrationById } from "@/lib/integrations/utd/registry";
import { mergeUtdEventSources, normalizeUtdAthleticsPage } from "@/lib/integrations/utd/sidearm";
import {
  normalizeSpecialtyPage,
  normalizeStudentEmailArchive,
  type SpecialtyPageSource,
} from "@/lib/integrations/utd/specialty-pages";
import { UTD_UPCOMING_SOURCES, utdUpcomingSourceById } from "@/lib/integrations/utd/upcoming-sources";

const LOCALIST_EVENTS_URL = "https://calendar.utdallas.edu/api/2/events";
const LOCALIST_PAGE_LIMIT = 5;
// The answer waits for every source, so one that hangs must give up and let the others show.
const SOURCE_TIMEOUT_MS = 8_000;
const CALENDAR_URL = "https://calendar.utdallas.edu/";
const ATHLETICS_URL = "https://utdcomets.com/calendar";
const ACM_EVENTS_URL = "https://acmutd.co/api/events";
const STUDENT_EMAILS_URL = "https://sites.utdallas.edu/emails/1883-2/";
const SPECIALTY_PAGE_SOURCES: SpecialtyPageSource[] = [
  {
    id: "innovation-events",
    label: "Innovation",
    url: "https://innovation.utdallas.edu/",
    organizer: "Institute for Innovation and Entrepreneurship",
  },
  {
    id: "urec-events",
    label: "UREC",
    url: "https://urec.utdallas.edu/programs/events/",
    organizer: "University Recreation",
  },
  {
    id: "bass-events",
    label: "Bass Events",
    url: "https://bass.utdallas.edu/events/",
    organizer: "Harry W. Bass Jr. School of Arts, Humanities, and Technology",
  },
  {
    id: "honors-events",
    label: "Honors",
    url: "https://honors.utdallas.edu/national-merit-scholars-program/program-events-previews/",
    organizer: "Hobson Wildenthal Honors College",
  },
  {
    id: "academic-calendar",
    label: "Academic Calendar",
    url: "https://www.utdallas.edu/academics/calendar/",
    organizer: "UT Dallas Office of the Registrar",
  },
];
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
    signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS),
    next: { revalidate: 300 },
  });
  if (!response.ok) return null;
  return response.json();
}

/** The main campus calendar. `complete` is false when a page it says it has could not be read. */
async function loadLocalistEvents(upstream: URL, pageLimit: number): Promise<{ events: UtdEventCandidate[]; complete: boolean }> {
  const pageResults = await Promise.allSettled(
    Array.from({ length: pageLimit }, async (_, index) => {
      const pageUrl = new URL(upstream);
      pageUrl.searchParams.set("page", String(index + 1));
      return loadLocalistPage(pageUrl);
    }),
  );
  const pages = pageResults.map((result) => result.status === "fulfilled" ? result.value : null);
  const total = Number((pages.find((page) => page !== null) as { page?: { total?: unknown } } | undefined)?.page?.total);
  // Without a page count, only the first page is known to exist.
  const expected = pages.slice(0, Number.isInteger(total) && total > 0 ? total : 1);
  const seen = new Set<string>();
  const events = pages
    .flatMap((payload) => normalizeUtdLocalistResponse(payload))
    .filter((event) => {
      if (seen.has(event.externalId)) return false;
      seen.add(event.externalId);
      return true;
    })
    .sort((left, right) => left.start.localeCompare(right.start));
  return { events, complete: expected.every((page) => page !== null) };
}

async function loadAthleticsEvents(): Promise<UtdEventCandidate[]> {
  const response = await fetch(ATHLETICS_URL, {
    headers: {
      accept: "text/html",
      "user-agent": "LifeOS/1.0 (+UT Dallas campus integration)",
    },
    signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS),
    next: { revalidate: 300 },
  });
  if (!response.ok) throw new Error(`Source answered ${response.status}.`);
  return normalizeUtdAthleticsPage(await response.text());
}

async function loadUtdClubsEvents(days: number): Promise<UtdEventCandidate[]> {
  const response = await fetch(buildUtdClubsRequestUrl(), {
    headers: {
      accept: "application/json",
      "user-agent": "LifeOS/1.0 (+UT Dallas public club events)",
    },
    signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS),
    next: { revalidate: 300 },
  });
  if (!response.ok) throw new Error(`Source answered ${response.status}.`);
  const now = Date.now();
  return normalizeUtdClubsResponse(await response.json(), now, now + days * 24 * 60 * 60 * 1_000);
}

async function loadAcmUtdEvents(days: number, requestedSources: string[]): Promise<UtdEventCandidate[]> {
  const wantsAcm = requestedSources.length === 0
    || requestedSources.includes("acm-utd")
    || requestedSources.includes("student-organizations")
    || requestedSources.includes("ecs-events");
  if (!wantsAcm) return [];
  const now = Date.now();
  const upstream = new URL(ACM_EVENTS_URL);
  upstream.searchParams.set("timeMin", new Date(now).toISOString());
  const response = await fetch(upstream, {
    headers: {
      accept: "application/json",
      "user-agent": "LifeOS/1.0 (+ACM UTD public events)",
    },
    signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS),
    next: { revalidate: 300 },
  });
  if (!response.ok) return [];
  return normalizeAcmUtdEvents(await response.json(), now, now + days * 24 * 60 * 60 * 1_000);
}

async function loadSpecialtyEvents(days: number, requestedSources: string[]): Promise<UtdEventCandidate[]> {
  const selected = SPECIALTY_PAGE_SOURCES.filter((source) => requestedSources.length === 0 || requestedSources.includes(source.id));
  if (selected.length === 0) return [];
  const now = Date.now();
  const cutoff = now + days * 24 * 60 * 60 * 1_000;
  const results = await Promise.allSettled(selected.map(async (source) => {
    const response = await fetch(source.url, {
      headers: {
        accept: "text/html",
        "user-agent": "LifeOS/1.0 (+UT Dallas public specialty events)",
      },
      signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS),
      next: { revalidate: 600 },
    });
    if (!response.ok) return [];
    return normalizeSpecialtyPage(await response.text(), source, now, cutoff);
  }));
  return results.flatMap((result) => result.status === "fulfilled" ? result.value : []);
}

async function loadStudentEmailEvents(days: number, requestedSources: string[]): Promise<UtdEventCandidate[]> {
  if (requestedSources.length > 0 && !requestedSources.includes("student-emails")) return [];
  const response = await fetch(STUDENT_EMAILS_URL, {
    headers: {
      accept: "text/html",
      "user-agent": "LifeOS/1.0 (+UT Dallas public student announcements)",
    },
    signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS),
    next: { revalidate: 900 },
  });
  if (!response.ok) return [];
  const now = Date.now();
  return normalizeStudentEmailArchive(await response.text(), now, now + days * 24 * 60 * 60 * 1_000);
}

function isLiveRequestedSource(id: string): boolean {
  if (utdUpcomingSourceById(id)?.liveInFeed) return true;
  if (id === "student-emails" || id === "acm-utd") return true;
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

  const directOnly = new Set(["athletics-events", "utd-clubs", "student-emails", "acm-utd"]);
  const wantsLocalist = requestedSources.length === 0 || requestedSources.some((id) => !directOnly.has(id));
  const wantsAthletics = requestedSources.length === 0 || requestedSources.includes("athletics-events");
  const wantsClubs = requestedSources.length === 0 || requestedSources.includes("utd-clubs") || requestedSources.includes("student-organizations");
  const [localistResult, athleticsResult, clubsResult, acmResult, specialtyResult, studentEmailsResult] = await Promise.allSettled([
    wantsLocalist ? loadLocalistEvents(upstream, pages) : Promise.resolve({ events: [], complete: true }),
    wantsAthletics ? loadAthleticsEvents() : Promise.resolve([]),
    wantsClubs ? loadUtdClubsEvents(days) : Promise.resolve([]),
    loadAcmUtdEvents(days, requestedSources),
    loadSpecialtyEvents(days, requestedSources),
    loadStudentEmailEvents(days, requestedSources),
  ]);

  const localist = localistResult.status === "fulfilled" ? localistResult.value : { events: [], complete: false };
  const localistEvents = localist.events;
  const athleticsEvents = athleticsResult.status === "fulfilled" ? athleticsResult.value : [];
  const clubsEvents = clubsResult.status === "fulfilled" ? clubsResult.value : [];
  const acmEvents = acmResult.status === "fulfilled" ? acmResult.value : [];
  const specialtyEvents = specialtyResult.status === "fulfilled" ? specialtyResult.value : [];
  const studentEmailEvents = studentEmailsResult.status === "fulfilled" ? studentEmailsResult.value : [];
  const sourceAvailable = [localistEvents, athleticsEvents, clubsEvents, acmEvents, specialtyEvents, studentEmailEvents].some((items) => items.length > 0);
  if (!sourceAvailable) return unavailableEvents();

  // Without the calendar, the Comets' games or the clubs this is not the full list, and a phone must not
  // replace its saved one with it. A department's own page being down is not worth a warning.
  const complete = localist.complete && athleticsResult.status === "fulfilled" && clubsResult.status === "fulfilled";
  let events = mergeUtdEventSources(localistEvents, athleticsEvents);
  events = mergeUtdEventSources(events, clubsEvents);
  events = mergeUtdEventSources(events, acmEvents);
  events = mergeUtdEventSources(events, specialtyEvents);
  events = mergeUtdEventSources(events, studentEmailEvents);
  events = events.filter((event) => requestedSources.length === 0 || event.sourceIds.some((id) => requestedSources.includes(id)));

  return Response.json(
    {
      events,
      unavailable: false,
      ...(complete ? {} : { incomplete: true }),
      fetchedAt: new Date().toISOString(),
      source: "Public UT Dallas event sources",
      sourceUrl: CALENDAR_URL,
      sources: EVENT_SOURCES,
    },
    { headers: { "cache-control": complete
      ? "public, max-age=120, s-maxage=300, stale-while-revalidate=900"
      : "public, max-age=30, s-maxage=60, stale-while-revalidate=180" } },
  );
}
