/**
 * Saved Pod stats, inside the shared suite's Durable Object: a name from the fixed list, a day and a
 * number per person (lib/stats/pod-stats.ts). Their tables are separate from the suite's snapshot, so
 * an older Worker leaves them alone. No time of day, device or address is kept.
 *
 * There is no sign-in, so a count belongs to whichever profile was chosen. If a profile can be locked
 * (docs/PROFILE_LOCK.md), the check belongs in app/api/pod-stats/route.ts, on POST only: all three may
 * read. A 401 is safe there, because the app keeps its counts and sends them again later.
 */
import { isSuitePersonId, type SuitePersonId } from "../lib/suite/suite-model";
import { KEPT_DAYS, MOST_PER_DAY, addDays, parseStatsChange, type PodStats, type StatName, type StatUse, type StatsChange, type StatsPerson } from "../lib/stats/pod-stats";
import { SUITE_PROFILE_HEADER } from "../lib/storage/shared-suite";

export const STATS_PATH = "/pod-stats";
/** The page looks back four weeks. */
const SHOWN_DAYS = 35;
/** An app sends a few a day. */
const BATCHES_PER_DAY = 300;
const MAX_BODY = 20_000;

/** The apartment's day, for a sticker, which has no phone's day with it. */
const apartmentDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" });
const utcDay = () => new Date().toISOString().slice(0, 10);

export class PodStatsStore {
  private readonly sql: SqlStorage;

  constructor(private readonly storage: Pick<DurableObjectStorage, "sql" | "transactionSync">) {
    this.sql = storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS pod_stats_people (person TEXT PRIMARY KEY, counting INTEGER NOT NULL, since TEXT NOT NULL, round INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS pod_stats_days (person TEXT NOT NULL, day TEXT NOT NULL, name TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (person, day, name));
      CREATE TABLE IF NOT EXISTS pod_stats_batches (person TEXT NOT NULL, id TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY (person, id));`);
  }

  async serve(request: Request): Promise<Response> {
    const person = request.headers.get(SUITE_PROFILE_HEADER);
    if (!isSuitePersonId(person)) return answer({ error: "A valid suite profile is required." }, 400);
    if (request.method === "GET") return answer(this.everything());
    if (request.method !== "POST") return new Response(null, { status: 405 });
    const text = await request.text();
    if (text.length > MAX_BODY) return answer({ error: "Too much at once." }, 413);
    let change: StatsChange | null = null;
    try { change = parseStatsChange(JSON.parse(text), utcDay()); } catch { /* Not JSON. */ }
    if (!change) return answer({ error: "Not a valid count." }, 400);
    const applied = change;
    const fits = this.storage.transactionSync(() => this.apply(person, applied));
    return fits ? answer({ you: this.person(person) }) : answer({ error: "Too many counts today." }, 429);
  }

  /** A chore finished from its sticker, which happens outside the app. The caller makes sure it is counted once. */
  countScan(person: SuitePersonId, at: Date): void {
    // The chore is done by now, whatever happens here.
    try { if (this.person(person)?.counting) this.add(person, apartmentDay.format(at), "sticker-scan" satisfies StatUse, 1); } catch { /* One count less. */ }
  }

  private person(person: SuitePersonId): StatsPerson | undefined {
    const [row] = this.sql.exec<{ counting: number; since: string; round: number }>("SELECT counting, since, round FROM pod_stats_people WHERE person = ?", person);
    return row && { counting: row.counting === 1, since: row.since, round: row.round };
  }

  /** False when this person has sent more today than an app ever would. */
  private apply(person: SuitePersonId, change: StatsChange): boolean {
    const you = this.person(person);
    if (change.kind === "count") {
      // Someone who hasn't seen the note, turned counting off or deleted their counts since.
      if (!you?.counting || change.round !== you.round) return true;
      if ([...this.sql.exec("SELECT id FROM pod_stats_batches WHERE person = ? AND id = ?", person, change.id)].length) return true;
      const today = utcDay();
      const [{ sent }] = this.sql.exec<{ sent: number }>("SELECT COUNT(*) AS sent FROM pod_stats_batches WHERE person = ? AND day = ?", person, today);
      if (sent >= BATCHES_PER_DAY) return false;
      this.prune(today);
      this.sql.exec("INSERT INTO pod_stats_batches (person, id, day) VALUES (?, ?, ?)", person, change.id, today);
      for (const [day, counts] of Object.entries(change.days)) for (const [name, count] of Object.entries(counts)) this.add(person, day, name as StatName, count);
      return true;
    }
    const today = apartmentDay.format(new Date());
    // Being told again, on another device, changes no choice made since.
    if (!you && change.kind === "delete") return true;
    if (!you) this.sql.exec("INSERT INTO pod_stats_people (person, counting, since, round) VALUES (?, ?, ?, 0)", person, change.kind === "off" ? 0 : 1, today);
    else if (change.kind === "off") this.sql.exec("UPDATE pod_stats_people SET counting = 0, round = round + 1 WHERE person = ?", person);
    else if (change.kind === "on") {
      const [{ days }] = this.sql.exec<{ days: number }>("SELECT COUNT(*) AS days FROM pod_stats_days WHERE person = ?", person);
      this.sql.exec("UPDATE pod_stats_people SET counting = 1, since = ? WHERE person = ?", days ? you.since : today, person);
    } else if (change.kind === "delete") {
      this.sql.exec("DELETE FROM pod_stats_days WHERE person = ?", person);
      this.sql.exec("UPDATE pod_stats_people SET since = ?, round = round + 1 WHERE person = ?", today, person);
    }
    return true;
  }

  private add(person: SuitePersonId, day: string, name: StatName, count: number): void {
    this.sql.exec(`INSERT INTO pod_stats_days (person, day, name, count) VALUES (?, ?, ?, ?)
      ON CONFLICT (person, day, name) DO UPDATE SET count = min(${MOST_PER_DAY}, count + excluded.count)`, person, day, name, count);
  }

  /** A batch holds only days up to the one it was first sent on, so once its id is gone its days are refused too. */
  private prune(today: string): void {
    const oldest = addDays(today, -KEPT_DAYS);
    this.sql.exec("DELETE FROM pod_stats_days WHERE day < ?", oldest);
    this.sql.exec("DELETE FROM pod_stats_batches WHERE day < ?", addDays(oldest, -2));
  }

  private everything(): PodStats {
    const today = utcDay();
    const stats: PodStats = { people: {}, used: [] };
    for (const { person, counting, since, round } of this.sql.exec<{ person: string; counting: number; since: string; round: number }>("SELECT person, counting, since, round FROM pod_stats_people")) {
      if (isSuitePersonId(person)) stats.people[person] = { counting: counting === 1, since, round, days: {} };
    }
    for (const { person, day, name, count } of this.sql.exec<{ person: string; day: string; name: string; count: number }>("SELECT person, day, name, count FROM pod_stats_days WHERE day >= ?", addDays(today, -SHOWN_DAYS))) {
      const days = isSuitePersonId(person) ? stats.people[person]?.days : undefined;
      if (days) (days[day] ??= {})[name as StatName] = count;
    }
    stats.used = [...this.sql.exec<{ name: StatName }>("SELECT DISTINCT name FROM pod_stats_days WHERE day >= ? ORDER BY name", addDays(today, -KEPT_DAYS))].map(({ name }) => name);
    return stats;
  }
}

const answer = (data: unknown, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });
