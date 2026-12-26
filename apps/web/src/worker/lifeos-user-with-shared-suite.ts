/**
 * Authoritative shared suite: rotation instances, idempotent operations
 * and the XP ledger for Josh, Joel and Arav. Extends the shared-todos
 * chain without changing existing classes or tables. Like Josh's shared
 * list this workspace is intentionally unauthenticated: anyone who can
 * open LifeOS and pick one of the three profiles can read/write the
 * suite and post XP as anyone (honor system). Gym details never enter
 * this object — only XP summaries posted by each device.
 */
import { ChoreStickers, STICKERS_PATH, STICKER_SCAN_PATH } from "./chore-stickers";
import { DINING_MENU_PATH, DiningMenuStore } from "./dining-menu-store";
import { EVENTS_PATH, EventsStore } from "./events-store";
import { PodStatsStore, STATS_PATH } from "./pod-stats";
import { LifeOSUserWithSharedTodos } from "./lifeos-user-with-shared-todos";
import {
  emptySuiteSnapshot,
  parseSuiteOperation,
  parseSuiteSnapshot,
  projectSuite,
  type SuiteOperation,
  type SuiteSnapshot,
} from "../lib/storage/shared-suite";
import {
  generateInstances,
  suitePeriodWindow,
  type SuiteInstance,
} from "../lib/suite/suite-model";

const SHARED_SUITE_PATH = "/shared-suite";
const SHARED_SUITE_LIVE_PATH = "/shared-suite/live";

export class LifeOSUserWithSharedSuite extends LifeOSUserWithSharedTodos {
  private readonly suiteStorage: DurableObjectStorage;
  private readonly suiteState: DurableObjectState;
  private diningMenus?: DiningMenuStore;
  private events?: EventsStore;
  private stickers?: ChoreStickers;
  private stats?: PodStatsStore;

  constructor(state: DurableObjectState, env: CloudflareEnv) {
    super(state, env);
    this.suiteStorage = state.storage;
    this.suiteState = state;
    state.storage.sql.exec(`CREATE TABLE IF NOT EXISTS shared_suite_ops (id TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS shared_suite_snapshot (id INTEGER PRIMARY KEY, payload TEXT NOT NULL);`);
  }

  private readSuite(): SuiteSnapshot {
    const row = [...this.suiteStorage.sql.exec<{ payload: string }>("SELECT payload FROM shared_suite_snapshot WHERE id = 1")][0];
    const parsed = row ? parseSuiteSnapshot(JSON.parse(row.payload)) : null;
    return parsed ?? emptySuiteSnapshot();
  }

  private persistSuite(snapshot: SuiteSnapshot): void {
    this.suiteStorage.sql.exec(
      "INSERT OR REPLACE INTO shared_suite_snapshot (id, payload) VALUES (1, ?)",
      JSON.stringify(snapshot),
    );
  }

  private ensureSuiteInstances(snapshot: SuiteSnapshot, now = new Date()): SuiteSnapshot {
    const { weekMondays, monthKeys } = suitePeriodWindow(now);
    const generated = generateInstances(weekMondays, monthKeys, snapshot.epochMonday);
    const byId = new Map(snapshot.instances.map((instance) => [instance.id, instance]));
    let added = false;
    for (const fresh of generated) {
      if (!byId.has(fresh.id)) {
        byId.set(fresh.id, fresh);
        added = true;
      }
    }
    const meetups = snapshot.meetups?.filter(item => item.end > now.getTime());
    if (meetups && meetups.length !== snapshot.meetups?.length) {
      snapshot = { ...snapshot, meetups, revision: snapshot.revision + 1 };
    }
    if (!added) return snapshot;
    const instances: SuiteInstance[] = [...byId.values()].sort((left, right) =>
      left.periodKey.localeCompare(right.periodKey) || left.id.localeCompare(right.id));
    return { ...snapshot, revision: snapshot.revision + 1, instances };
  }

  private currentSuite(now = new Date()): SuiteSnapshot {
    const stored = this.readSuite();
    const ensured = this.ensureSuiteInstances(stored, now);
    if (ensured !== stored) this.persistSuite(ensured);
    return ensured;
  }

  private broadcastSuite(snapshot: SuiteSnapshot): void {
    const message = JSON.stringify(snapshot);
    for (const socket of this.suiteState.getWebSockets()) {
      try { socket.send(message); } catch { /* Disconnected readers cannot fail a committed edit. */ }
    }
  }

  /** Saves one change once and tells every open app. */
  private applySuite(op: SuiteOperation, now: string): SuiteSnapshot {
    const result = this.suiteStorage.transactionSync(() => {
      const current = this.ensureSuiteInstances(this.readSuite(), new Date(now));
      if ([...this.suiteStorage.sql.exec("SELECT id FROM shared_suite_ops WHERE id = ?", op.id)].length) {
        return current;
      }
      const projected = projectSuite(
        { instances: current.instances, xpEvents: current.xpEvents, pet: current.pet, chores: current.chores, plans: current.plans, meetups: current.meetups },
        op,
        now,
      );
      this.suiteStorage.sql.exec("INSERT INTO shared_suite_ops (id) VALUES (?)", op.id);
      const next: SuiteSnapshot = { ...current, ...projected, revision: current.revision + 1 };
      this.persistSuite(next);
      return next;
    });
    this.broadcastSuite(result);
    return result;
  }

  private podStats(): PodStatsStore {
    return this.stats ??= new PodStatsStore(this.suiteStorage);
  }

  override async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === DINING_MENU_PATH) return (this.diningMenus ??= new DiningMenuStore(this.suiteStorage)).serve(request);
    if (path === EVENTS_PATH) return (this.events ??= new EventsStore(this.suiteState)).serve();
    if (path === STATS_PATH) return this.podStats().serve(request);
    if (path === STICKERS_PATH || path === STICKER_SCAN_PATH) {
      this.stickers ??= new ChoreStickers(this.suiteStorage.sql, { current: (now) => this.currentSuite(now), apply: (op, now) => this.applySuite(op, now), scanned: (person, at) => this.podStats().countScan(person, at) });
      return this.stickers.serve(request);
    }
    if (path !== SHARED_SUITE_PATH && path !== SHARED_SUITE_LIVE_PATH) {
      return super.fetch(request);
    }
    const headers = { "cache-control": "no-store" };
    if (path === SHARED_SUITE_LIVE_PATH) {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response(null, { status: 426 });
      const pair = new WebSocketPair();
      this.suiteState.acceptWebSocket(pair[1]);
      pair[1].send(JSON.stringify(this.currentSuite()));
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    if (request.method === "GET") {
      return Response.json(this.currentSuite(), { headers });
    }
    if (request.method !== "POST") return new Response(null, { status: 405 });
    const text = await request.text();
    if (text.length > 30000) return Response.json({ error: "Suite change is too large." }, { status: 413 });
    let operation;
    try { operation = parseSuiteOperation(JSON.parse(text)); } catch { /* Invalid JSON. */ }
    if (!operation) return Response.json({ error: "Invalid suite change." }, { status: 400 });
    const result = this.applySuite(operation, new Date().toISOString());
    return Response.json(result, { headers });
  }
}
