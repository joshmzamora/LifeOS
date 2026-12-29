/**
 * One saved copy of each day's dining menu for everyone. Dine On Campus sometimes
 * refuses LifeOS, so this asks rarely, shares one request between callers, waits
 * longer after each refusal and keeps serving the last good menu for that day.
 */
import { DHW_LOCATION_ID } from "../lib/integrations/utd/client-view-cache";
import { loadDiningMenu, unavailableMenu, type DiningMenuBody } from "../lib/integrations/utd/dining-menu";

export const DINING_MENU_OBJECT = "lifeos-dining-menus-v1";
export const DINING_MENU_PATH = "/dining-menu";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const FRESH_MS = 120 * MINUTE;
/** An unposted menu can appear at any time. */
const EMPTY_FRESH_MS = 30 * MINUTE;
const BACKOFF_MS = [MINUTE, 5 * MINUTE, 15 * MINUTE];

type Row = { payload: string | null; saved_at: number; failures: number; retry_at: number };

/** Today, yesterday and the two weeks the provider posts. */
export const isStoredMenuDay = (date: string) => Math.abs(Date.parse(`${date}T12:00:00Z`) - Date.now() - 6.5 * DAY) <= 8 * DAY;

export class DiningMenuStore {
  private readonly pending = new Map<string, Promise<DiningMenuBody>>();

  constructor(private readonly storage: Pick<DurableObjectStorage, "sql">, private readonly load = loadDiningMenu) {
    storage.sql.exec(`CREATE TABLE IF NOT EXISTS dining_menus (
      date TEXT PRIMARY KEY, payload TEXT, saved_at INTEGER NOT NULL, failures INTEGER NOT NULL, retry_at INTEGER NOT NULL)`);
  }

  async serve(request: Request): Promise<Response> {
    const query = new URL(request.url).searchParams;
    const date = query.get("date") ?? "";
    // Nothing else, so callers can't fill the table.
    if (query.get("locationId") !== DHW_LOCATION_ID || !isStoredMenuDay(date)) {
      return new Response(null, { status: 404 });
    }
    return Response.json(await this.menu(date), { headers: { "cache-control": "no-store" } });
  }

  private async menu(date: string): Promise<DiningMenuBody> {
    const row = [...this.storage.sql.exec<Row>("SELECT payload, saved_at, failures, retry_at FROM dining_menus WHERE date = ?", date)][0];
    const saved = row?.payload ? JSON.parse(row.payload) as DiningMenuBody : null;
    const now = Date.now();
    if (saved && now - row.saved_at < (saved.periods.length ? FRESH_MS : EMPTY_FRESH_MS)) return saved;
    if (row && now < row.retry_at) return saved ?? unavailableMenu();
    const existing = this.pending.get(date);
    if (existing) return existing;
    const request = this.refresh(date, saved, row).finally(() => this.pending.delete(date));
    this.pending.set(date, request);
    return request;
  }

  private async refresh(date: string, saved: DiningMenuBody | null, row: Row | undefined): Promise<DiningMenuBody> {
    const menu = await this.load(DHW_LOCATION_ID, date).catch(() => unavailableMenu());
    const now = Date.now();
    const complete = !menu.unavailable && !menu.incomplete;
    const failures = complete ? 0 : (row?.failures ?? 0) + 1;
    this.storage.sql.exec("INSERT OR REPLACE INTO dining_menus (date, payload, saved_at, failures, retry_at) VALUES (?, ?, ?, ?, ?)",
      date,
      complete ? JSON.stringify(menu) : row?.payload ?? null,
      complete ? now : row?.saved_at ?? 0,
      failures,
      complete ? 0 : now + BACKOFF_MS[Math.min(failures - 1, BACKOFF_MS.length - 1)]);
    this.storage.sql.exec("DELETE FROM dining_menus WHERE date < ?", new Date(now - 2 * DAY).toISOString().slice(0, 10));
    // A partial menu is better than nothing, but never better than a complete saved one.
    return complete ? menu : saved?.periods.length ? saved : menu;
  }
}
