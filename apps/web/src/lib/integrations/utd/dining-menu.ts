/** The Dine On Campus menu request, shared by the API route and the Worker that stores its answers. */
import {
  mergeDiningMenuPeriods,
  normalizeDineOnCampusMenu,
  type UtdDiningMenuPeriod,
} from "./dining";

const DINE_ON_CAMPUS_API = "https://api.dineoncampus.com/v1";
const DINE_ON_CAMPUS_SITE_URL = "https://dineoncampus.com/utdallasdining/whats-on-the-menu";
const MAX_PERIODS = 8;

export function validLocationId(value: string): boolean {
  return /^[a-zA-Z0-9_-]{2,80}$/.test(value);
}

const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);

/** The provider can answer HTTP 200 with a failure. That is a failed request, not an empty menu. */
async function fetchJson(url: URL, isAnswer: (body: Record<string, unknown>) => boolean): Promise<{ ok: boolean; status: number; body?: unknown }> {
  try {
    const response = await fetch(url, {
      headers: {
        accept: "application/json",
        "user-agent": "LifeOS/1.0 (+UT Dallas campus integration)",
      },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return { ok: false, status: response.status };
    const body = await response.json() as unknown;
    if (!isRecord(body) || String(body.status).toLowerCase() === "failure" || !isAnswer(body)) return { ok: false, status: 0 };
    return { ok: true, status: response.status, body };
  } catch {
    return { ok: false, status: 0 };
  }
}

export interface DiningMenuBody {
  periods: UtdDiningMenuPeriod[];
  unavailable: boolean;
  /** Some meals could not be loaded; the rest are valid. */
  incomplete?: boolean;
  message?: string;
  upstreamStatus?: number;
  date?: string;
  fetchedAt?: string;
  source: string;
  sourceUrl: string;
}

export function unavailableMenu(upstreamStatus = 0): DiningMenuBody {
  return {
    periods: [],
    unavailable: true,
    message: "This Dine On Campus menu is temporarily unavailable.",
    upstreamStatus: upstreamStatus || undefined,
    source: "Dine On Campus",
    sourceUrl: DINE_ON_CAMPUS_SITE_URL,
  };
}

/** Ask Dine On Campus for one day's menu. Callers should go through the shared copy (worker/dining-menu-store.ts). */
export async function loadDiningMenu(locationId: string, requestedDate: string): Promise<DiningMenuBody> {
  const periodsUrl = new URL(`${DINE_ON_CAMPUS_API}/location/${encodeURIComponent(locationId)}/periods`);
  periodsUrl.searchParams.set("platform", "0");
  periodsUrl.searchParams.set("date", requestedDate);
  const periodsResponse = await fetchJson(periodsUrl, (body) => Array.isArray(body.periods) || isRecord(body.menu));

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
      const detail = await fetchJson(detailUrl, (body) => isRecord(body.menu));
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
  return {
    periods,
    unavailable: false,
    ...(failedStatus !== null ? { incomplete: true } : {}),
    date: requestedDate,
    fetchedAt: new Date().toISOString(),
    source: "Dine On Campus",
    sourceUrl: DINE_ON_CAMPUS_SITE_URL,
  };
}
