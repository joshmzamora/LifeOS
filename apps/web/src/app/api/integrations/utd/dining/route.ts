import {
  mergeUtdDiningLocations,
  normalizeDineOnCampusLocations,
  officialUtdDiningScheduleFallback,
  parseUtdDiningOpenNow,
  parseUtdDiningSchedule,
  UTD_DINING_SCHEDULE_FALLBACK_CHECKED_AT,
  type UtdDiningDaySchedule,
  type UtdDiningLocation,
} from "@/lib/integrations/utd/dining";
import { reconcileDiningOpenStates, withScheduledDiningLocations } from "@/lib/integrations/utd/dining-status";

const AUXILIARY_DINING_URL = "https://services.utdallas.edu/dining/";
const DINE_ON_CAMPUS_SITE_ID = "5751fd3790975b60e04893f2";
const DINE_ON_CAMPUS_URL = `https://api.dineoncampus.com/v1/locations/status?site_id=${DINE_ON_CAMPUS_SITE_ID}&platform=0`;
const DINE_ON_CAMPUS_HOURS_URL = "https://dineoncampus.com/utdallasdining/hours-of-operation";

interface DiningSourceResult {
  ok: boolean;
  locations: UtdDiningLocation[];
  schedule: UtdDiningDaySchedule[];
  /** The schedule was read from the source now, not from the built-in snapshot. */
  scheduleLive?: boolean;
  upstreamStatus?: number;
}

function localDateInDallas(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function withDisplayNames(locations: UtdDiningLocation[]): UtdDiningLocation[] {
  return locations.map((location) => ({ ...location, name: location.venue }));
}

async function fetchDineOnCampus(date: string): Promise<DiningSourceResult> {
  try {
    const response = await fetch(DINE_ON_CAMPUS_URL, {
      headers: {
        accept: "application/json",
        "user-agent": "LifeOS/1.0 (+UT Dallas campus integration)",
      },
      next: { revalidate: 60 },
    });
    if (!response.ok) return { ok: false, locations: [], schedule: [], upstreamStatus: response.status };
    const body = await response.json() as unknown;
    const record = body && typeof body === "object" && !Array.isArray(body)
      ? body as { status?: unknown; locations?: unknown }
      : null;
    const ok = typeof record?.status === "string"
      && record.status.toLowerCase() !== "failure"
      && Array.isArray(record.locations);
    return {
      ok,
      locations: ok ? normalizeDineOnCampusLocations(body, date) : [],
      schedule: [],
    };
  } catch {
    return { ok: false, locations: [], schedule: [] };
  }
}

async function fetchAuxiliaryDining(): Promise<DiningSourceResult> {
  const fallbackSchedule = officialUtdDiningScheduleFallback();
  try {
    const response = await fetch(AUXILIARY_DINING_URL, {
      headers: {
        accept: "text/html,application/xhtml+xml",
        "user-agent": "LifeOS/1.0 (+UT Dallas campus integration)",
      },
      next: { revalidate: 180 },
    });
    if (!response.ok) return { ok: false, locations: [], schedule: fallbackSchedule, upstreamStatus: response.status };
    const html = await response.text();
    const schedule = parseUtdDiningSchedule(html);
    return {
      ok: true,
      locations: parseUtdDiningOpenNow(html),
      schedule: schedule.length > 0 ? schedule : fallbackSchedule,
      scheduleLive: schedule.length > 0,
    };
  } catch {
    return { ok: false, locations: [], schedule: fallbackSchedule };
  }
}

export async function GET(): Promise<Response> {
  const now = new Date();
  const date = localDateInDallas(now);
  const [dineOnCampus, auxiliary] = await Promise.all([
    fetchDineOnCampus(date),
    fetchAuxiliaryDining(),
  ]);

  const merged = mergeUtdDiningLocations(dineOnCampus.locations, auxiliary.locations);
  // The built-in snapshot knows nothing about breaks, so it never overrides a live status.
  const reconciled = auxiliary.scheduleLive ? reconcileDiningOpenStates(merged, auxiliary.schedule, now) : merged;
  const locations = withDisplayNames(
    withScheduledDiningLocations(reconciled, auxiliary.schedule, auxiliary.scheduleLive === true, now),
  );
  const openNow = locations.filter((location) => location.open === true);
  const unavailable = !dineOnCampus.ok && !auxiliary.ok;
  const sourceIds = [
    ...(dineOnCampus.ok ? ["dine-on-campus"] : []),
    ...(auxiliary.ok ? ["utd-auxiliary"] : []),
  ];

  return Response.json(
    {
      openNow,
      locations,
      schedule: auxiliary.schedule,
      scheduleSource: auxiliary.scheduleLive ? "live" : "official-snapshot",
      scheduleCheckedAt: auxiliary.scheduleLive ? date : UTD_DINING_SCHEDULE_FALLBACK_CHECKED_AT,
      unavailable,
      message: unavailable
        ? "UT Dallas dining sources are temporarily unavailable."
        : openNow.length === 0
          ? "No campus dining locations are reporting open right now."
          : null,
      fetchedAt: now.toISOString(),
      date,
      sourceIds,
      sources: {
        dineOnCampus: {
          available: dineOnCampus.ok,
          upstreamStatus: dineOnCampus.upstreamStatus,
          sourceUrl: DINE_ON_CAMPUS_HOURS_URL,
        },
        auxiliary: {
          available: auxiliary.ok,
          upstreamStatus: auxiliary.upstreamStatus,
          sourceUrl: AUXILIARY_DINING_URL,
        },
      },
      source: sourceIds.length > 1
        ? "UT Dallas Dining + Dine On Campus"
        : sourceIds[0] === "dine-on-campus"
          ? "Dine On Campus"
          : "UT Dallas Dining Services",
      sourceUrl: DINE_ON_CAMPUS_HOURS_URL,
    },
    {
      headers: {
        "cache-control": unavailable
          ? "public, max-age=20, s-maxage=30, stale-while-revalidate=90"
          : "public, max-age=30, s-maxage=60, stale-while-revalidate=180",
      },
    },
  );
}
