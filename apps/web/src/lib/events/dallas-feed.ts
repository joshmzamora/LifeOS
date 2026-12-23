/** Fetches the Dallas calendars. worker/events-store.ts keeps one saved copy of each for everyone. */
import { DALLAS_SOURCES, parseRangers, parseStars, parseTribe, parseVisitPlano, type DallasSource } from "./dallas-sources";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";

export interface DallasFeed { events: UtdEventCandidate[]; unavailable: boolean; incomplete?: true; missing?: string[]; fetchedAt: string }
export const DALLAS_SOURCE_IDS = Object.keys(DALLAS_SOURCES) as DallasSource[];

const DAY = 86_400_000;
const DAYS = 21;
const TIMEOUT_MS = 8_000;
/** Enough for three weeks of the largest calendar, and a stop if a source miscounts. */
const MOST_PAGES = 5;

const dallasDay = (time: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date(time));

async function json(url: string): Promise<unknown> {
  const response = await fetch(url, { headers: { accept: "application/json", "user-agent": "Pod/1.0 (public event listings)" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}`);
  return response.json();
}

/** Every page, one after the other. A missing one fails the whole list, so part of it is never taken for all of it. */
async function pages(url: (page: number) => string, count: (body: unknown) => unknown): Promise<unknown[]> {
  const found: unknown[] = [];
  let last = 1;
  for (let page = 1; page <= last; page += 1) {
    const body = await json(url(page));
    if (!Array.isArray((body as { events?: unknown } | null)?.events)) throw new Error("No list of events in the answer");
    found.push(body);
    last = Math.min(MOST_PAGES, Number(count(body)) || 1);
  }
  return found;
}

/** A calendar that renamed its fields would look empty, and the empty list would replace the saved one. */
function understood(bodies: unknown[], events: UtdEventCandidate[]): UtdEventCandidate[] {
  if (!events.length && bodies.some((body) => (body as { events: unknown[] }).events.length)) throw new Error("None of the events could be read");
  return events;
}

export async function loadDallasSource(source: DallasSource, now = Date.now()): Promise<UtdEventCandidate[]> {
  const [today, last] = [dallasDay(now), dallasDay(now + DAYS * DAY)];
  if (source === "visit-plano") {
    const bodies = await pages((page) => `https://events.visitplano.com/api/2/events?days=${DAYS}&pp=100&distinct=true&page=${page}`, (body) => (body as { page?: { total?: unknown } }).page?.total);
    return understood(bodies, bodies.flatMap((body) => parseVisitPlano(body, now)));
  }
  if (source === "downtown-dallas" || source === "grandscape") {
    const host = source === "grandscape" ? "www.grandscape.com" : "downtowndallas.com";
    const bodies = await pages((page) => `https://${host}/wp-json/tribe/events/v1/events?per_page=50&page=${page}&start_date=${today}&end_date=${last}`, (body) => (body as { total_pages?: unknown }).total_pages);
    return understood(bodies, bodies.flatMap((body) => parseTribe(body, source)));
  }
  if (source === "stars") {
    // The NHL names a season by both of its years, and a new one starts in the summer.
    const year = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 8 ? 1 : 0);
    return parseStars(await json(`https://api-web.nhle.com/v1/club-schedule-season/DAL/${year}${year + 1}`), now, now + DAYS * DAY);
  }
  return parseRangers(await json(`https://statsapi.mlb.com/api/v1/schedule?sportId=1&teamId=140&startDate=${today}&endDate=${last}`), now, now + DAYS * DAY);
}

export function dallasFeed(lists: Array<{ source: DallasSource; events: UtdEventCandidate[] | null }>): DallasFeed {
  const missing = lists.filter(({ events }) => !events).map(({ source }) => DALLAS_SOURCES[source]);
  return {
    events: lists.flatMap(({ events }) => events ?? []).sort((left, right) => left.start.localeCompare(right.start)),
    unavailable: missing.length === lists.length,
    ...(missing.length ? { incomplete: true as const, missing } : {}),
    fetchedAt: new Date().toISOString(),
  };
}

/** Straight from the sources, for `next dev`, which has no Worker. */
export async function loadDallasFeed(): Promise<DallasFeed> {
  return dallasFeed(await Promise.all(DALLAS_SOURCE_IDS.map(async (source) => ({ source, events: await loadDallasSource(source).catch(() => null) }))));
}
