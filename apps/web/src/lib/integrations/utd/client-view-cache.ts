/**
 * UTD source snapshots; daily menu cache is venue/date keyed, stale-first and independently refreshed.
 * See root AGENTS.md and docs/RUNTIME_DATA_FLOW.md for cross-file invariants.
 */
import { listStorageKeys, profileLocalStorage } from "@/lib/storage/profile-storage";
import type { UtdEventCandidate } from "./localist";
const STORAGE_PREFIX = "lifeos.view-cache.v1:";

type CacheEntry<T> = {
  savedAt: number;
  value: T;
};

type FetchOptions<T> = {
  force?: boolean;
  maxAgeMs: number;
  /** Preserve the last usable snapshot if a provider responds with a 200 error payload. */
  shouldCache?: (value: T) => boolean;
};

const memoryCache = new Map<string, CacheEntry<unknown>>();
const inFlight = new Map<string, Promise<unknown>>();
const lastMenuCleanup = new WeakMap<Storage, number>();

export const CAMPUS_STATUS_CACHE = {
  key: "utd-campus-status",
  url: "/api/integrations/utd/campus-status",
  maxAgeMs: 5 * 60_000,
} as const;

export const DINING_STATUS_CACHE = {
  key: "utd-dining-status",
  url: "/api/integrations/utd/dining",
  maxAgeMs: 5 * 60_000,
} as const;

export interface UpcomingFeed {
  events?: UtdEventCandidate[];
  /** Every source was down. The route still answers 200. */
  unavailable?: boolean;
  /** Part of the main campus calendar could not be read. */
  incomplete?: boolean;
  message?: string;
}

/** Something to show, though perhaps not everything. */
export function isUsableUpcomingFeed(feed: UpcomingFeed | null | undefined): feed is UpcomingFeed & { events: UtdEventCandidate[] } {
  return Boolean(feed) && feed?.unavailable !== true && Array.isArray(feed?.events);
}

/** Only a full list may replace the saved one. */
export function isCompleteUpcomingFeed(feed: UpcomingFeed | null | undefined): boolean {
  return isUsableUpcomingFeed(feed) && feed.incomplete !== true;
}

export const UPCOMING_FULL_CACHE = {
  key: "utd-upcoming-full",
  url: "/api/integrations/utd/events?days=60",
  maxAgeMs: 12 * 60 * 60_000,
} as const;

/** Things to do around Dallas (app/api/events/dallas). */
export const DALLAS_EVENTS_CACHE = {
  key: "dallas-events",
  url: "/api/events/dallas",
  maxAgeMs: 24 * 60 * 60_000,
} as const;

export const DHW_LOCATION_ID = "5871478b3191a200db4e6a2b";
const MENU_MAX_AGE_MS = 30 * 60_000;
// Keep a previously fetched menu for its *own* day while a fresh copy loads.
// Never fall back to another date's dishes.
export const DINING_MENU_STALE_MAX_AGE_MS = 24 * 60 * 60_000;

function isMenuRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isCacheableDiningMenu(value: unknown, expectedDate: string): boolean {
  if (!isMenuRecord(value)) return false;
  const menu = value;
  return menu.unavailable !== true
    // A menu with a missing meal must not replace a complete saved one.
    && menu.incomplete !== true
    && Array.isArray(menu.periods)
    && menu.periods.length > 0
    && (menu.date === undefined || menu.date === expectedDate)
    && menu.periods.every((period: unknown) => isMenuRecord(period)
      && typeof period.id === "string"
      && typeof period.name === "string"
      && Array.isArray(period.categories)
      && period.categories.length > 0
      && period.categories.every((category: unknown) => isMenuRecord(category)
        && typeof category.id === "string"
        && typeof category.name === "string"
        && Array.isArray(category.items)
        && category.items.length > 0
        && category.items.every((item: unknown) => isMenuRecord(item)
          && typeof item.id === "string"
          && typeof item.name === "string"
          && Array.isArray(item.labels)
          && item.labels.every((label: unknown) => typeof label === "string"))));
}

function browserStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return profileLocalStorage();
  } catch {
    return null;
  }
}

function parseEntry<T>(value: string | null): CacheEntry<T> | null {
  if (!value) return null;
  try {
    const entry = JSON.parse(value) as Partial<CacheEntry<T>>;
    return typeof entry.savedAt === "number" && entry.value !== undefined
      ? { savedAt: entry.savedAt, value: entry.value }
      : null;
  } catch {
    return null;
  }
}

function isFreshEntry<T>(entry: CacheEntry<T> | null | undefined, maxAgeMs: number, now: number): entry is CacheEntry<T> {
  return !!entry && Number.isFinite(entry.savedAt)
    && entry.savedAt <= now && now - entry.savedAt <= maxAgeMs;
}

export function readClientViewSnapshot<T>(key: string, maxAgeMs: number): T | null {
  const now = Date.now();
  const memoryEntry = memoryCache.get(key) as CacheEntry<T> | undefined;
  if (isFreshEntry(memoryEntry, maxAgeMs, now) && validStatus(key, memoryEntry.value)) return memoryEntry.value;

  // Another tab may have persisted a newer snapshot after this tab's memory copy expired.
  let storedEntry: CacheEntry<T> | null = null;
  try {
    storedEntry = parseEntry<T>(browserStorage()?.getItem(`${STORAGE_PREFIX}${key}`) ?? null);
  } catch {
    // Storage failures must not prevent a normal network request.
  }
  if (!isFreshEntry(storedEntry, maxAgeMs, now)) {
    memoryCache.delete(key);
    return null;
  }
  memoryCache.set(key, storedEntry);
  return validStatus(key, storedEntry.value) ? storedEntry.value : null;
}

function writeClientViewSnapshot<T>(key: string, value: T): void {
  const entry: CacheEntry<T> = { savedAt: Date.now(), value };
  memoryCache.set(key, entry);
  const storage = browserStorage();
  if (!storage) return;
  window.setTimeout(() => {
    try {
      if (key.startsWith("utd-menu:")) {
        const now = Date.now();
        const last = lastMenuCleanup.get(storage);
        if (last === undefined || now < last || now - last >= DINING_MENU_STALE_MAX_AGE_MS) {
          // Menus have date-specific keys. Remove only snapshots beyond their
          // existing stale-while-revalidate lifetime, never user state.
          for (const storageKey of listStorageKeys(storage)) {
            if (!storageKey.startsWith(`${STORAGE_PREFIX}utd-menu:`) || storageKey === `${STORAGE_PREFIX}${key}`) continue;
            if (!isFreshEntry(parseEntry(storage.getItem(storageKey)), DINING_MENU_STALE_MAX_AGE_MS, now)) {
              storage.removeItem(storageKey);
            }
          }
          for (const [cacheKey, cached] of memoryCache) {
            if (cacheKey.startsWith("utd-menu:") && !isFreshEntry(cached, DINING_MENU_STALE_MAX_AGE_MS, now)) memoryCache.delete(cacheKey);
          }
          lastMenuCleanup.set(storage, now);
        }
      }
      storage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(entry));
    } catch {
      // In-memory sharing still makes tab switches instant when storage is full or unavailable.
    }
  }, 0);
}

// Status services can return an HTTP success with an error body. Never
// replace working hours or hand unusable arrays to the campus screens.
function validStatus(key: string, value: unknown): boolean {
  if (key !== CAMPUS_STATUS_CACHE.key && key !== DINING_STATUS_CACHE.key) return true;
  if (!isMenuRecord(value) || value.unavailable === true) return false;
  if (key === DINING_STATUS_CACHE.key) {
    return Array.isArray(value.locations) && value.locations.every(place => typeof place?.venue === "string")
      && Array.isArray(value.openNow) && Array.isArray(value.schedule);
  }
  return Array.isArray(value.recreation) && value.recreation.every(place => typeof place?.name === "string")
    && isMenuRecord(value.sources) && (value.recreation.length > 0 || Boolean(value.library));
}

export async function fetchClientViewSnapshot<T>(
  key: string,
  url: string,
  { force = false, maxAgeMs, shouldCache }: FetchOptions<T>,
): Promise<T> {
  if (!force) {
    const cached = readClientViewSnapshot<T>(key, maxAgeMs);
    if (cached && (!shouldCache || shouldCache(cached))) return cached;
  }

  const existing = inFlight.get(key) as Promise<T> | undefined;
  if (existing) return existing;

  const request = fetch(url, { cache: force ? "no-cache" : "default", signal: AbortSignal.timeout(15_000) })
    .then(async (response) => {
      if (!response.ok) throw new Error(`Data request failed (${response.status}).`);
      const value = await response.json() as T;
      if (!validStatus(key, value)) throw new Error("Hours unavailable.");
      if (!shouldCache || shouldCache(value)) writeClientViewSnapshot(key, value);
      return value;
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, request);
  return request;
}

function dallasDate(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function diningMenuCache(locationId: string, date: string) {
  return {
    key: `utd-menu:${locationId}:${date}`,
    url: `/api/integrations/utd/dining/menu?locationId=${encodeURIComponent(locationId)}&date=${date}`,
    maxAgeMs: MENU_MAX_AGE_MS,
  } as const;
}

export function warmLifeOSView(view: "upcoming" | "utd" | "gym" | "hours" | "all" = "all"): void {
  if (view === "upcoming" || view === "all") {
    // Apart, so a slow or failed one never holds back the other.
    for (const cache of [UPCOMING_FULL_CACHE, DALLAS_EVENTS_CACHE]) {
      void fetchClientViewSnapshot(cache.key, cache.url, { ...cache, shouldCache: isCompleteUpcomingFeed }).catch(() => undefined);
    }
  }

  if (view === "gym" || view === "hours" || view === "all") {
    void fetchClientViewSnapshot(CAMPUS_STATUS_CACHE.key, CAMPUS_STATUS_CACHE.url, CAMPUS_STATUS_CACHE)
      .catch(() => undefined);
  }

  if (view === "utd" || view === "all") {
    // Preload today's known DHW menu in parallel. Dining status can be slow and
    // is only needed for the open/closed label, never for obtaining the menu.
    const menu = diningMenuCache(DHW_LOCATION_ID, dallasDate());
    void fetchClientViewSnapshot(menu.key, menu.url, {
      ...menu,
      shouldCache: (value) => isCacheableDiningMenu(value, dallasDate()),
    }).catch(() => undefined);
  }
  if (view === "utd" || view === "hours" || view === "all") {
    void fetchClientViewSnapshot(
      DINING_STATUS_CACHE.key, DINING_STATUS_CACHE.url, DINING_STATUS_CACHE,
    ).catch(() => undefined);
  }
}
