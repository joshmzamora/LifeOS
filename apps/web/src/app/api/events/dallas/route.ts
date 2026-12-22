import { DALLAS_SOURCES, parseRangers, parseStars, parseTribe, parseVisitPlano, type DallasSource } from "@/lib/events/dallas-sources";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";

const DAY = 86_400_000;
const DAYS = 21;
// The answer waits for every source, so one that hangs must give up and let the others show.
const TIMEOUT_MS = 8_000;

const dallasDay = (time: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date(time));

async function json(url: string, revalidate: number): Promise<unknown> {
  const response = await fetch(url, {
    headers: { accept: "application/json", "user-agent": "Pod/1.0 (public event listings)" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    next: { revalidate },
  });
  if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}`);
  return response.json();
}

function loaders(now: number): Record<DallasSource, () => Promise<UtdEventCandidate[]>> {
  const [today, last] = [dallasDay(now), dallasDay(now + DAYS * DAY)];
  const plano = (page: number) => json(`https://events.visitplano.com/api/2/events?days=${DAYS}&pp=100&distinct=true&page=${page}`, 1_800);
  const tribe = (host: string) => `https://${host}/wp-json/tribe/events/v1/events?per_page=50&start_date=${today}&end_date=${last}`;
  // The NHL names a season by both of its years, and a new one starts in the summer.
  const year = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 8 ? 1 : 0);
  return {
    "visit-plano": async () => {
      const [first, second] = await Promise.allSettled([plano(1), plano(2)]);
      if (first.status === "rejected") throw first.reason;
      return [...parseVisitPlano(first.value, now), ...(second.status === "fulfilled" ? parseVisitPlano(second.value, now) : [])];
    },
    "downtown-dallas": async () => parseTribe(await json(tribe("downtowndallas.com"), 3_600), "downtown-dallas"),
    grandscape: async () => parseTribe(await json(tribe("www.grandscape.com"), 3_600), "grandscape"),
    stars: async () => parseStars(await json(`https://api-web.nhle.com/v1/club-schedule-season/DAL/${year}${year + 1}`, 21_600), now, now + DAYS * DAY),
    rangers: async () => parseRangers(await json(`https://statsapi.mlb.com/api/v1/schedule?sportId=1&teamId=140&startDate=${today}&endDate=${last}`, 21_600), now, now + DAYS * DAY),
  };
}

export async function GET(): Promise<Response> {
  const entries = Object.entries(loaders(Date.now())) as Array<[DallasSource, () => Promise<UtdEventCandidate[]>]>;
  const results = await Promise.allSettled(entries.map(([, load]) => load()));
  const missing = entries.filter((_, index) => results[index].status === "rejected").map(([source]) => DALLAS_SOURCES[source]);
  const events = results.flatMap((result) => result.status === "fulfilled" ? result.value : [])
    .sort((left, right) => left.start.localeCompare(right.start));
  return Response.json(
    { events, unavailable: missing.length === entries.length, ...(missing.length ? { incomplete: true, missing } : {}), fetchedAt: new Date().toISOString() },
    { headers: { "cache-control": missing.length
      ? "public, max-age=60, s-maxage=120, stale-while-revalidate=600"
      : "public, max-age=600, s-maxage=1800, stale-while-revalidate=21600" } },
  );
}
