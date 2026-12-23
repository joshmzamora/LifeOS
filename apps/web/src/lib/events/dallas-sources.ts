/**
 * Things to do around Dallas, from calendars that publish an open feed: Visit Plano (the same Localist
 * software as Comet Calendar), Downtown Dallas and Grandscape (The Events Calendar for WordPress), and the
 * leagues' own schedules for home games. app/api/events/dallas/route.ts fetches them.
 */
import { httpsUrl, milesFromCampus, normalizeUtdLocalistResponse, stripHtml, type UtdEventCandidate } from "@/lib/integrations/utd/localist";

export const DALLAS_SOURCES = {
  "visit-plano": "Visit Plano",
  "downtown-dallas": "Downtown Dallas",
  grandscape: "Grandscape",
  stars: "Dallas Stars",
  rangers: "Texas Rangers",
} as const;
export type DallasSource = keyof typeof DALLAS_SOURCES;

const HOUR = 3_600_000;

export function parseVisitPlano(value: unknown, now = Date.now()): UtdEventCandidate[] {
  return normalizeUtdLocalistResponse(value, now, {
    prefix: "visit-plano",
    home: "https://events.visitplano.com",
    classify: () => ["visit-plano"],
  });
}

interface TribeEvent {
  id?: number;
  title?: string;
  url?: string;
  description?: string;
  utc_start_date?: string;
  utc_end_date?: string;
  all_day?: boolean;
  cost?: string;
  image?: { url?: string; sizes?: Record<string, { url?: string; width?: number }> } | false;
  categories?: Array<{ name?: string }>;
  venue?: { venue?: string; address?: string; city?: string; geo_lat?: number; geo_lng?: number } | unknown[];
}

const NAMED: Record<string, string> = { amp: "&", quot: '"', apos: "'", nbsp: " ", lt: "<", gt: ">", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", hellip: "…", eacute: "é" };

/** WordPress sends its titles as HTML. */
export function plainText(value: unknown): string {
  if (typeof value !== "string") return "";
  return stripHtml(value.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (whole, decimal, hex, name) => {
    const code = decimal ? Number(decimal) : hex ? parseInt(hex, 16) : null;
    if (code !== null) return code > 31 && code < 0x110000 ? String.fromCodePoint(code) : " ";
    return NAMED[String(name).toLowerCase()] ?? whole;
  }));
}

/** "2026-12-23 16:00:00", always in UTC. */
const utc = (value: unknown) => typeof value === "string" ? Date.parse(`${value.replace(" ", "T")}Z`) : NaN;

export function parseTribe(value: unknown, source: DallasSource): UtdEventCandidate[] {
  const events = (value as { events?: unknown } | null)?.events;
  if (!Array.isArray(events)) return [];
  // One odd entry must not take the whole calendar with it.
  return events.flatMap((raw) => { try { return parseTribeEvent(raw, source); } catch { return []; } });
}

function parseTribeEvent(raw: unknown, source: DallasSource): UtdEventCandidate[] {
  const event = (raw ?? {}) as TribeEvent;
  const [start, end] = [utc(event.utc_start_date), utc(event.utc_end_date)];
  const title = plainText(event.title);
  const url = httpsUrl(event.url);
  if (!event.id || !title || !url || !Number.isFinite(start)) return [];
  const place = event.venue && !Array.isArray(event.venue) ? event.venue : undefined;
  const venue = plainText(place?.venue);
  const image = event.image ? httpsUrl(Object.values(event.image.sizes ?? {}).filter(({ width = 0 }) => width >= 480 && width <= 1024)
    .sort((left, right) => (right.width ?? 0) - (left.width ?? 0))[0]?.url) ?? httpsUrl(event.image.url) : undefined;
  const cost = plainText(event.cost).slice(0, 80);
  const description = plainText(event.description).slice(0, 600);
  const miles = milesFromCampus(place?.geo_lat, place?.geo_lng);
  const tags = (event.categories ?? []).map(({ name }) => plainText(name)).filter(Boolean);
  return [{
    externalId: `${source}:${event.id}`,
    title,
    start: new Date(start).toISOString(),
    end: new Date(end > start ? end : start + HOUR).toISOString(),
    allDay: event.all_day === true,
    url,
    sourceIds: [source],
    ingestionSource: "official",
    location: [venue || DALLAS_SOURCES[source], plainText(place?.address), plainText(place?.city)].filter(Boolean).join(" · "),
    venue: venue || DALLAS_SOURCES[source],
    ...(description ? { description } : {}),
    ...(image ? { image } : {}),
    ...(cost ? { cost } : {}),
    ...(/^free$/i.test(cost) ? { free: true } : {}),
    ...(miles !== undefined ? { miles } : {}),
    ...(tags.length ? { tags } : {}),
  }];
}

const game = (source: DallasSource, id: number, start: number, title: string, venue: string, miles: number, url: string): UtdEventCandidate => ({
  externalId: `${source}:${id}`,
  title,
  start: new Date(start).toISOString(),
  end: new Date(start + 3 * HOUR).toISOString(),
  allDay: false,
  url,
  sourceIds: [source],
  ingestionSource: "official",
  location: venue,
  venue,
  miles,
  tags: ["Sports", "Home game"],
});

/** The Stars' home games, from the NHL's schedule. */
export function parseStars(value: unknown, from: number, until: number): UtdEventCandidate[] {
  const games = (value as { games?: unknown } | null)?.games;
  if (!Array.isArray(games)) throw new Error("No games in the answer");
  return games.flatMap((raw) => {
    const match = (raw ?? {}) as { id?: number; startTimeUTC?: string; homeTeam?: { abbrev?: string }; awayTeam?: { commonName?: { default?: string } }; venue?: { default?: string }; gameScheduleState?: string };
    const start = Date.parse(match.startTimeUTC ?? "");
    const rival = match.awayTeam?.commonName?.default;
    if (!match.id || !rival || match.homeTeam?.abbrev !== "DAL" || match.gameScheduleState !== "OK" || !(start >= from && start < until)) return [];
    return [game("stars", match.id, start, `Stars vs ${rival}`, match.venue?.default ?? "American Airlines Center", 14, "https://www.nhl.com/stars/schedule")];
  });
}

/** The Rangers' home games, from MLB's schedule. */
export function parseRangers(value: unknown, from: number, until: number): UtdEventCandidate[] {
  const dates = (value as { dates?: unknown } | null)?.dates;
  if (!Array.isArray(dates)) throw new Error("No dates in the answer");
  return dates.flatMap((day) => (day as { games?: unknown[] })?.games ?? []).flatMap((raw) => {
    const match = (raw ?? {}) as { gamePk?: number; gameDate?: string; status?: { detailedState?: string }; venue?: { name?: string }; teams?: Record<"home" | "away", { team?: { id?: number; name?: string } }> };
    const start = Date.parse(match.gameDate ?? "");
    const rival = match.teams?.away.team?.name;
    if (!match.gamePk || !rival || match.teams?.home.team?.id !== 140 || !(start >= from && start < until)) return [];
    if (/postponed|cancel/i.test(match.status?.detailedState ?? "")) return [];
    return [game("rangers", match.gamePk, start, `Rangers vs ${rival}`, match.venue?.name ?? "Globe Life Field", 26, "https://www.mlb.com/rangers/schedule")];
  });
}
