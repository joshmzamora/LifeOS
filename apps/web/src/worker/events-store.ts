/**
 * One saved copy of each Dallas calendar for everyone, like dining-menu-store.ts. Phones get an answer at
 * once, each source is asked rarely, and a source that fails keeps showing its last good list.
 */
import { DALLAS_SOURCE_IDS, dallasFeed, loadDallasSource } from "../lib/events/dallas-feed";
import type { DallasSource } from "../lib/events/dallas-sources";
import type { UtdEventCandidate } from "../lib/integrations/utd/localist";

export const EVENTS_OBJECT = "lifeos-dallas-events-v1";
export const EVENTS_PATH = "/dallas-events";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const FRESH_MS: Record<DallasSource, number> = { "visit-plano": HOUR, "downtown-dallas": 2 * HOUR, grandscape: 2 * HOUR, stars: 12 * HOUR, rangers: 12 * HOUR };
/** After this a saved list is too old to show without a new look. */
const TOO_OLD_MS = 48 * HOUR;
/** How long an answer waits for a source: with nothing saved, and with a copy from another day. */
const FIRST_MS = 10_000;
const OLD_MS = 4_000;
const STALE_MS = 6 * HOUR;
const BACKOFF_MS = [2 * MINUTE, 10 * MINUTE, 30 * MINUTE];

const dallasDay = (time: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date(time));

type Row = { source: string; payload: string | null; saved_at: number; failures: number; retry_at: number };

export class EventsStore {
  private readonly pending = new Map<DallasSource, Promise<UtdEventCandidate[] | null>>();

  constructor(private readonly state: { storage: Pick<DurableObjectStorage, "sql">; waitUntil(work: Promise<unknown>): void }, private readonly load = loadDallasSource) {
    state.storage.sql.exec(`CREATE TABLE IF NOT EXISTS event_sources (
      source TEXT PRIMARY KEY, payload TEXT, saved_at INTEGER NOT NULL, failures INTEGER NOT NULL, retry_at INTEGER NOT NULL)`);
  }

  async serve(): Promise<Response> {
    const rows = new Map([...this.state.storage.sql.exec<Row>("SELECT source, payload, saved_at, failures, retry_at FROM event_sources")].map((row) => [row.source, row]));
    const lists = await Promise.all(DALLAS_SOURCE_IDS.map(async (source) => ({ source, events: await this.list(source, rows.get(source)) })));
    return Response.json(dallasFeed(lists), { headers: { "cache-control": "no-store" } });
  }

  private async list(source: DallasSource, row: Row | undefined): Promise<UtdEventCandidate[] | null> {
    const now = Date.now();
    const age = now - (row?.saved_at ?? 0);
    const saved = row?.payload && age < TOO_OLD_MS ? JSON.parse(row.payload) as UtdEventCandidate[] : null;
    if (saved && age < FRESH_MS[source]) return saved;
    if (row && now < row.retry_at) return saved;
    const refresh = this.refresh(source, row);
    this.state.waitUntil(refresh);
    // Calendars list only the next night of what repeats, so yesterday's copy misses most of today.
    const patience = !saved ? FIRST_MS : dallasDay(row!.saved_at) !== dallasDay(now) || age > STALE_MS ? OLD_MS : 0;
    if (!patience) return saved;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const enough = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), patience); });
    const fresh = await Promise.race([refresh, enough]);
    clearTimeout(timer);
    return fresh ?? saved;
  }

  private refresh(source: DallasSource, row: Row | undefined): Promise<UtdEventCandidate[] | null> {
    const existing = this.pending.get(source);
    if (existing) return existing;
    const write = (payload: string | null, savedAt: number, failures: number, retryAt: number) => this.state.storage.sql.exec(
      "INSERT OR REPLACE INTO event_sources (source, payload, saved_at, failures, retry_at) VALUES (?, ?, ?, ?, ?)", source, payload, savedAt, failures, retryAt);
    const work = this.load(source).then((events) => {
      write(JSON.stringify(events), Date.now(), 0, 0);
      return events;
    }, () => {
      const failures = (row?.failures ?? 0) + 1;
      write(row?.payload ?? null, row?.saved_at ?? 0, failures, Date.now() + BACKOFF_MS[Math.min(failures, BACKOFF_MS.length) - 1]);
      return null;
    }).finally(() => this.pending.delete(source));
    this.pending.set(source, work);
    return work;
  }
}
