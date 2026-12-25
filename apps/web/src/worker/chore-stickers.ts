/**
 * Saved stickers, inside the shared suite's Durable Object. Their table is separate from the
 * snapshot, so an older Worker leaves them alone. A scan goes through the same operations a tap
 * in Pod does; nothing here changes a chore by itself. Who may ask is decided in
 * chore-sticker-page.ts, before a request gets this far.
 */
import type { SuiteOperation, SuiteSnapshot } from "../lib/storage/shared-suite";
import { isSuitePersonId, type SuitePersonId } from "../lib/suite/suite-model";
import { STICKER_LIMIT, isStickerChore, stickerChore, type ChoreSticker, type StickerChore } from "../lib/suite/chore-stickers";

export const STICKERS_PATH = "/chore-stickers";
export const STICKER_SCAN_PATH = "/chore-stickers/scan";
/** A tap is tried again within a week at most; after that it counts as made now. */
const LONGEST_WAIT = 7 * 86_400_000;

const JUST_NOW = 10 * 60_000;

/** What the page shows. */
export type StickerScan =
  | { state: "off" }
  | { state: "removed" }
  | ({ state: "ready"; tide: string; undone?: true; /** Finished at the time of this tap or visit. */ fresh?: true } & Omit<StickerChore, "complete" | "undo">);

type Row = { id: string; chore: string; title: string };
interface Suite {
  current(now: Date): SuiteSnapshot;
  apply(op: SuiteOperation, now: string): SuiteSnapshot;
  /** For Pod stats: this tap finished the chore. */
  scanned(person: SuitePersonId, at: Date): void;
}

export class ChoreStickers {
  constructor(private readonly sql: Pick<SqlStorage, "exec">, private readonly suite: Suite) {
    sql.exec(`CREATE TABLE IF NOT EXISTS chore_stickers (
      id TEXT PRIMARY KEY, chore TEXT NOT NULL UNIQUE, title TEXT NOT NULL, made_at INTEGER NOT NULL)`);
  }

  async serve(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const body = request.method === "POST" ? await request.json().catch(() => null) as Record<string, unknown> | null : null;
    if (request.method === "POST" && !body) return answer({ error: "Invalid sticker change." }, 400);
    if (url.pathname === STICKER_SCAN_PATH) return answer(this.scan(url.searchParams.get("id") ?? "", body));
    if (!body) return answer({ stickers: this.list() });
    if (body.action === "off" && typeof body.id === "string") {
      this.sql.exec("DELETE FROM chore_stickers WHERE id = ?", body.id);
      return answer({ stickers: this.list() });
    }
    return body.action === "make" && isStickerChore(body.chore) ? this.make(body.chore) : answer({ error: "Invalid sticker change." }, 400);
  }

  private rows(where = "", ...args: string[]): Row[] {
    return [...this.sql.exec<Row>(`SELECT id, chore, title FROM chore_stickers ${where} ORDER BY made_at, id`, ...args)];
  }

  private list(): ChoreSticker[] {
    const now = new Date();
    const suite = this.suite.current(now);
    return this.rows().map((row) => {
      const chore = stickerChore(row.chore, suite, now);
      return { ...row, ...(chore ? { title: chore.title } : { removed: true as const }) };
    });
  }

  /** A chore has one sticker, so asking twice, or two people asking, gives the same one. */
  private make(chore: string): Response {
    const found = stickerChore(chore, this.suite.current(new Date()), new Date());
    if (!found) return answer({ error: "Pod hasn’t saved this chore yet. Try again in a moment." }, 409);
    if (!this.rows("WHERE chore = ?", chore).length) {
      if (this.rows().length >= STICKER_LIMIT) return answer({ error: "That’s a lot of stickers. Turn off one you no longer use first." }, 409);
      const id = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(12)))).replaceAll("+", "-").replaceAll("/", "_");
      this.sql.exec("INSERT OR IGNORE INTO chore_stickers (id, chore, title, made_at) VALUES (?, ?, ?, ?)", id, chore, found.title, Date.now());
    }
    return answer({ stickers: this.list(), id: this.rows("WHERE chore = ?", chore)[0].id });
  }

  private scan(id: string, change: Record<string, unknown> | null): StickerScan {
    const [row] = this.rows("WHERE id = ?", id);
    if (!row) return { state: "off" };
    const now = Date.now();
    let seen = new Date(now);
    let suite = this.suite.current(seen);
    let undone = false;
    if (change && isSuitePersonId(change.who) && typeof change.op === "string" && /^[\w-]{16,64}$/.test(change.op)) {
      // The page keeps one id through every retry, so the suite counts it once.
      const op = `sticker:${change.op}`;
      if (change.do === "undo" && typeof change.at === "string" && Number.isFinite(Date.parse(change.at))) {
        // Its own week, which may have ended since.
        const chore = stickerChore(row.chore, suite, new Date(change.at));
        if (chore?.done?.by === change.who && chore.done.at === change.at) {
          suite = this.suite.apply(chore.undo(op, change.who, change.at), seen.toISOString());
          undone = true;
        }
      } else if (change.do === "done") {
        // How long ago the tap was, not when: the phone's clock may be wrong. A retry counts for the week of the tap.
        const waited = typeof change.waited === "number" && change.waited > 0 && change.waited < LONGEST_WAIT ? change.waited : 0;
        seen = new Date(now - waited);
        const chore = stickerChore(row.chore, suite, seen);
        if (chore && !chore.done) {
          suite = this.suite.apply(chore.complete(op, change.who), new Date(now).toISOString());
          if (stickerChore(row.chore, suite, seen)?.done?.by === change.who) this.suite.scanned(change.who, seen);
        }
      }
    }
    const chore = stickerChore(row.chore, suite, seen);
    if (!chore) return { state: "removed" };
    const { title, assignee, done, period, back, feedsTide } = chore;
    return { state: "ready", tide: suite.pet?.name ?? "Tide", title, assignee, done, period, back, feedsTide, ...(undone && !done ? { undone } : {}),
      ...(done && Math.abs(seen.getTime() - Date.parse(done.at)) < JUST_NOW ? { fresh: true as const } : {}) };
  }
}

const answer = (data: unknown, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });
