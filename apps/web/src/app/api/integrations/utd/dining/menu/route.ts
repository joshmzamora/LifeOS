import {
  mergeDiningMenuPeriods,
  normalizeDineOnCampusMenu,
  type UtdDiningMenuPeriod,
} from "@/lib/integrations/utd/dining";

const DINE_ON_CAMPUS_API = "https://api.dineoncampus.com/v1";
const DINE_ON_CAMPUS_SITE_URL = "https://dineoncampus.com/utdallasdining/whats-on-the-menu";
const MAX_PERIODS = 8;
const RETRY_SOON = "public, max-age=20, s-maxage=30, stale-while-revalidate=90";

function validLocationId(value: string): boolean {
  return /^[a-zA-Z0-9_-]{2,80}$/.test(value);
}

function validDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T12:00:00Z`));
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

async function fetchJson(url: URL): Promise<{ ok: boolean; status: number; body?: unknown }> {
  try {
    const response = await fetch(url, {
      headers: {
        accept: "application/json",
        "user-agent": "LifeOS/1.0 (+UT Dallas campus integration)",
      },
      next: { revalidate: 300 },
    });
    if (!response.ok) return { ok: false, status: response.status };
    return { ok: true, status: response.status, body: await response.json() as unknown };
  } catch {
    return { ok: false, status: 0 };
  }
}

function unavailableMenu(upstreamStatus: number): Response {
  return Response.json(
    {
      periods: [],
      unavailable: true,
      message: "This Dine On Campus menu is temporarily unavailable.",
      upstreamStatus: upstreamStatus || undefined,
      source: "Dine On Campus",
      sourceUrl: DINE_ON_CAMPUS_SITE_URL,
    },
    { headers: { "cache-control": RETRY_SOON } },
  );
}

export async function GET(request: Request): Promise<Response> {
  const requestUrl = new URL(request.url);
  const locationId = requestUrl.searchParams.get("locationId")?.trim() ?? "";
  const requestedDate = requestUrl.searchParams.get("date")?.trim() || localDateInDallas();

  if (!validLocationId(locationId)) {
    return Response.json({ error: "A valid Dine On Campus locationId is required." }, { status: 400 });
  }
  if (!validDate(requestedDate)) {
    return Response.json({ error: "date must use YYYY-MM-DD." }, { status: 400 });
  }

  const periodsUrl = new URL(`${DINE_ON_CAMPUS_API}/location/${encodeURIComponent(locationId)}/periods`);
  periodsUrl.searchParams.set("platform", "0");
  periodsUrl.searchParams.set("date", requestedDate);
  const periodsResponse = await fetchJson(periodsUrl);

  if (!periodsResponse.ok || !periodsResponse.body) return unavailableMenu(periodsResponse.status);

  const directPeriods = normalizeDineOnCampusMenu(periodsResponse.body);
  const periodDescriptors = (() => {
    if (!periodsResponse.body || typeof periodsResponse.body !== "object" || Array.isArray(periodsResponse.body)) return [];
    const periods = (periodsResponse.body as { periods?: unknown }).periods;
    if (!Array.isArray(periods)) return [];
    return periods.flatMap((period) => {
      if (!period || typeof period !== "object" || Array.isArray(period)) return [];
      const id = (period as { id?: unknown }).id;
      return typeof id === "string" && validLocationId(id) ? [id] : [];
    }).slice(0, MAX_PERIODS);
  })();

  let detailPeriods: UtdDiningMenuPeriod[] = [];
  let failedStatus: number | null = null;
  if (periodDescriptors.length > 0) {
    const details = await Promise.all(periodDescriptors.map(async (periodId) => {
      const detailUrl = new URL(`${DINE_ON_CAMPUS_API}/location/${encodeURIComponent(locationId)}/periods/${encodeURIComponent(periodId)}`);
      detailUrl.searchParams.set("platform", "0");
      detailUrl.searchParams.set("date", requestedDate);
      const detail = await fetchJson(detailUrl);
      if (detail.ok && detail.body) return normalizeDineOnCampusMenu(detail.body);
      // The periods response already includes the dishes for one meal.
      if (!directPeriods.some((period) => period.id === periodId)) failedStatus = detail.status;
      return [];
    }));
    detailPeriods = mergeDiningMenuPeriods(...details);
  }

  const periods = mergeDiningMenuPeriods(directPeriods, detailPeriods);
  // A failed request is an outage, not a meal or a day without a posted menu.
  if (periods.length === 0 && failedStatus !== null) return unavailableMenu(failedStatus);
  return Response.json(
    {
      periods,
      unavailable: false,
      ...(failedStatus !== null ? { incomplete: true } : {}),
      date: requestedDate,
      fetchedAt: new Date().toISOString(),
      source: "Dine On Campus",
      sourceUrl: DINE_ON_CAMPUS_SITE_URL,
    },
    { headers: { "cache-control": failedStatus !== null ? RETRY_SOON : "public, max-age=120, s-maxage=300, stale-while-revalidate=900" } },
  );
}
