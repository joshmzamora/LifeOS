/**
 * Drives the real Worker entry, routes and Durable Objects on SQLite, with a passkey made in software.
 * Covers docs/PROFILE_LOCK.md: starting, cancelling, signing in, every route to the list, and the reset.
 */
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const NativeResponse = Response;
let env: CloudflareEnv;
vi.mock("cloudflare:workers", () => ({ DurableObject: class { constructor(protected ctx: DurableObjectState, protected env: CloudflareEnv) {} } }));
vi.mock("@opennextjs/cloudflare", () => ({ getCloudflareContext: () => ({ env }) }));
vi.mock("./open-next-stub", () => ({ default: { fetch: (request: Request) => route(request) } }));

import worker from "../../custom-worker";
import { LifeOSUserWithSharedSuite } from "./lifeos-user-with-shared-suite";
import { LifeOSDeviceLink } from "./lifeos-device-link";
import { LifeOSCalendarFeed } from "./lifeos-calendar-feed";
import { ownerResetsFor } from "./profile-lock-http";
import type { LockStatus } from "../lib/profile-lock/protocol";
import type { TodoSnapshot } from "../lib/storage/shared-todos";
import * as sharedTodosRoute from "@/app/api/shared-todos/route";
import * as dataRoute from "@/app/api/data/route";
import * as documentRoute from "@/app/api/todo-document/route";
import * as calendarRoute from "@/app/api/calendar-feed/route";
import * as upcomingRoute from "@/app/api/upcoming/events/route";
import * as proposalsRoute from "@/app/api/commands/proposals/route";
import * as stateRoute from "@/app/api/personal-state/[namespace]/route";
import * as suiteRoute from "@/app/api/shared-suite/route";

type Handler = (request: Request, context?: unknown) => Promise<Response>;
function route(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  const routes: Record<string, Partial<Record<string, unknown>>> = {
    "/api/shared-todos": sharedTodosRoute, "/api/data": dataRoute, "/api/todo-document": documentRoute, "/api/calendar-feed": calendarRoute,
    "/api/upcoming/events": upcomingRoute, "/api/commands/proposals": proposalsRoute, "/api/shared-suite": suiteRoute, "/api/personal-state/gym": stateRoute,
  };
  const handler = routes[pathname]?.[request.method] as Handler | undefined;
  return handler ? handler(request, { params: Promise.resolve({ namespace: "gym" }) }) : Promise.resolve(new Response(null, { status: 404 }));
}

const HOST = "https://pod.test";
const JOSH = "lifeos-shared-josh-todos-v1";
const PHONE = "11111111-1111-4111-8111-111111111111";
const LAPTOP = "22222222-2222-4222-8222-222222222222";
const STRANGER = "99999999-9999-4999-8999-999999999999";
const DAY = 86_400_000;

class FakeSocket {
  sent: string[] = [];
  closed: number | null = null;
  attachment: unknown = null;
  send(message: string) { this.sent.push(message); }
  close(code: number) { this.closed = code; }
  serializeAttachment(value: unknown) { this.attachment = structuredClone(value); }
  deserializeAttachment() { return this.attachment; }
}
interface Store { object: LifeOSUserWithSharedSuite; db: DatabaseSync; sockets: FakeSocket[] }
let stores: Map<string, Store>;

function sqlStorage(db: DatabaseSync) {
  return {
    getAlarm: async () => null, setAlarm: async () => undefined, deleteAlarm: async () => undefined,
    sql: { exec(query: string, ...args: (string | number)[]) {
      if (!args.length && query.includes(";")) { db.exec(query); return []; }
      return db.prepare(query).all(...args);
    } },
    transactionSync<T>(run: () => T) {
      db.exec("BEGIN");
      try { const result = run(); db.exec("COMMIT"); return result; } catch (error) { db.exec("ROLLBACK"); throw error; }
    },
  };
}
const objectId = (name: string) => ({ name, toString: () => `id-${name}` });
function store(name: string): Store {
  let found = stores.get(name);
  if (!found) {
    const db = new DatabaseSync(":memory:");
    const sockets: FakeSocket[] = [];
    const state = { id: { toString: () => `id-${name}` }, storage: sqlStorage(db), getWebSockets: () => sockets.filter((socket) => socket.closed === null), acceptWebSocket: (socket: FakeSocket) => sockets.push(socket) };
    found = { object: new LifeOSUserWithSharedSuite(state as unknown as DurableObjectState, env), db, sockets };
    stores.set(name, found);
  }
  return found;
}
function keyValueStorage() {
  const values = new Map<string, unknown>();
  const storage = { get: async (key: string) => values.get(key), put: async (key: string, value: unknown) => { values.set(key, value); }, delete: async (key: string) => values.delete(key), setAlarm: async () => undefined, deleteAll: async () => values.clear() };
  return { ...storage, transaction: <T>(run: (tx: typeof storage) => Promise<T>) => run(storage) };
}
function namespaceOf<T>(make: (state: DurableObjectState) => T) {
  const made = new Map<string, T>();
  return { idFromName: objectId, get: ({ name }: { name: string }) => {
    if (!made.has(name)) made.set(name, make({ storage: keyValueStorage() } as unknown as DurableObjectState));
    const object = made.get(name)! as T & { fetch?: (request: Request) => Promise<Response>; issue?: unknown; redeem?: unknown };
    return { fetch: (url: string, init?: RequestInit) => object.fetch!(new Request(url, init)), issue: (...args: [string, string]) => (object as unknown as LifeOSDeviceLink).issue(...args), redeem: (profile: string) => (object as unknown as LifeOSDeviceLink).redeem(profile) };
  } };
}

/** A browser: its own cookies, workspace key and address. */
class Device {
  cookies = new Map<string, string>();
  constructor(readonly workspace: string, readonly agent = "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X)", readonly address = "203.0.113.7", readonly origin = HOST) {}
  async request(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string>; profile?: string; workspace?: string } = {}): Promise<Response> {
    const method = init.method ?? (init.body === undefined ? "GET" : "POST");
    const headers: Record<string, string> = {
      "x-lifeos-profile": init.profile ?? "josh", "x-lifeos-workspace": init.workspace ?? this.workspace, "content-type": "application/json",
      "user-agent": this.agent, "cf-connecting-ip": this.address, ...(method === "GET" ? {} : { origin: this.origin }),
      ...(this.cookies.size ? { cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; ") } : {}), ...init.headers,
    };
    for (const name of Object.keys(headers)) if (headers[name] === "") delete headers[name];
    const response = await worker.fetch!(new Request(this.origin + path, { method, headers, ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }) }) as never, env, {} as ExecutionContext);
    for (const cookie of response.headers?.getSetCookie?.() ?? []) {
      const [, name, value, rest] = /^([^=]+)=([^;]*);(.*)$/.exec(cookie)!;
      if (/Max-Age=0/.test(rest)) this.cookies.delete(name); else this.cookies.set(name, value);
    }
    return response;
  }
  list() { return this.request("/api/shared-todos"); }
  save(taskId: string, title = taskId, id = `op-${taskId}`) { return this.request("/api/shared-todos", { body: { id, taskId, kind: "create", patch: { title } } }); }
  lock(action: string, body: object = {}) { return this.request("/api/profile-lock", { body: { action, ...body } }); }
  async status() { return await (await this.request("/api/profile-lock")).json() as LockStatus; }
  /** The app's own live connection. Resolves to the list's end of it, or to the refusal's status. */
  async connect(headers: Record<string, string> = {}, profile = "josh"): Promise<FakeSocket | number> {
    const before = stores.get(JOSH)?.sockets.length ?? 0;
    const response = await this.request(`/api/shared-todos/live?workspace=${this.workspace}&profile=${profile}`, { method: "GET", headers: { upgrade: "websocket", origin: this.origin, ...headers } });
    return response.status === 101 ? stores.get(JOSH)!.sockets[before] : response.status;
  }
}

const cbor = {
  head(major: number, value: number) { return value < 24 ? Buffer.from([(major << 5) | value]) : value < 256 ? Buffer.from([(major << 5) | 24, value]) : Buffer.from([(major << 5) | 25, value >> 8, value & 255]); },
  int(value: number) { return value >= 0 ? this.head(0, value) : this.head(1, -1 - value); },
  bytes(value: Buffer) { return Buffer.concat([this.head(2, value.length), value]); },
  text(value: string) { return Buffer.concat([this.head(3, value.length), Buffer.from(value)]); },
  map(entries: [Buffer, Buffer][]) { return Buffer.concat([this.head(5, entries.length), ...entries.flat()]); },
};
interface Answer { verified?: boolean; origin?: string; rpId?: string; type?: string; challenge?: string }
/** A passkey: ES256, with Face ID, on the phone. */
class Passkey {
  readonly id = randomBytes(16);
  readonly keys: { publicKey: KeyObject; privateKey: KeyObject } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  counter = 0;
  constructor(readonly origin = HOST) {}
  private data(flags: number, rpId: string, extra = Buffer.alloc(0)) {
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(this.counter);
    return Buffer.concat([createHash("sha256").update(rpId).digest(), Buffer.from([flags]), counter, extra]);
  }
  private client(type: string, challenge: string, answer: Answer) {
    return Buffer.from(JSON.stringify({ type: answer.type ?? type, challenge: answer.challenge ?? challenge, origin: answer.origin ?? this.origin, crossOrigin: false }));
  }
  create(options: { challenge: string }, answer: Answer = {}) {
    const { x, y } = this.keys.publicKey.export({ format: "jwk" }) as { x: string; y: string };
    const cose = cbor.map([[cbor.int(1), cbor.int(2)], [cbor.int(3), cbor.int(-7)], [cbor.int(-1), cbor.int(1)], [cbor.int(-2), cbor.bytes(Buffer.from(x, "base64url"))], [cbor.int(-3), cbor.bytes(Buffer.from(y, "base64url"))]]);
    const length = Buffer.from([0, this.id.length]);
    const authData = this.data(answer.verified === false ? 0x41 : 0x45, answer.rpId ?? new URL(this.origin).hostname, Buffer.concat([Buffer.alloc(16), length, this.id, cose]));
    const id = this.id.toString("base64url");
    return { id, rawId: id, type: "public-key", clientExtensionResults: {}, response: {
      clientDataJSON: this.client("webauthn.create", options.challenge, answer).toString("base64url"), transports: ["internal"],
      attestationObject: cbor.map([[cbor.text("fmt"), cbor.text("none")], [cbor.text("attStmt"), cbor.map([])], [cbor.text("authData"), cbor.bytes(authData)]]).toString("base64url"),
    } };
  }
  get(options: { challenge: string }, answer: Answer = {}) {
    const authData = this.data(answer.verified === false ? 0x01 : 0x05, answer.rpId ?? new URL(this.origin).hostname);
    const clientData = this.client("webauthn.get", options.challenge, answer);
    const signature = sign("sha256", Buffer.concat([authData, createHash("sha256").update(clientData).digest()]), this.keys.privateKey);
    const id = this.id.toString("base64url");
    return { id, rawId: id, type: "public-key", clientExtensionResults: {}, response: { clientDataJSON: clientData.toString("base64url"), authenticatorData: authData.toString("base64url"), signature: signature.toString("base64url") } };
  }
}

const json = async <T = Record<string, unknown>>(response: Promise<Response>) => await (await response).json() as T;
const wait = (milliseconds: number) => vi.setSystemTime(Date.now() + milliseconds);

/** A device that has used this profile for `days`, as the server recorded it. */
async function used(device: Device, days: number) {
  await device.list();
  store(device.workspace).db.prepare("INSERT OR REPLACE INTO change_sets (id, proposal_id, payload, applied_at) VALUES (?, 'p', '{}', ?)").run(`c-${device.workspace}`, new Date(Date.now() - days * DAY).toISOString());
  store(JOSH).db.prepare("UPDATE profile_lock_devices SET first_seen = ? WHERE workspace = ?").run(Date.now() - days * DAY, device.workspace);
}
async function start(device: Device, passkey: Passkey) {
  const options = await json<{ challenge: string }>(device.lock("start-options"));
  const made = await json<{ code: string; draft: string }>(device.lock("start", { credential: passkey.create(options) }));
  const confirmed = await device.lock("start-confirm", made);
  expect(confirmed.status).toBe(200);
  return made.code;
}
async function unlock(device: Device, passkey: Passkey, answer?: Answer) {
  const options = await json<{ challenge: string }>(device.lock("unlock-options"));
  return device.lock("unlock", { credential: passkey.get(options, answer) });
}
/** Josh's phone started a lock three days ago. */
async function locked() {
  const phone = new Device(PHONE);
  const passkey = new Passkey();
  await used(phone, 30);
  await phone.save("groceries");
  const code = await start(phone, passkey);
  wait(3 * DAY + 1000);
  return { phone, passkey, code };
}
const stranger = () => new Device(STRANGER, "Mozilla/5.0 (Windows NT 10.0)", "198.51.100.9");
const laptop = () => new Device(LAPTOP, "Mozilla/5.0 (Macintosh)");

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-25T18:00:00Z"), toFake: ["Date"] });
  stores = new Map();
  env = {} as CloudflareEnv;
  Object.assign(env, {
    LIFEOS_USERS: { idFromName: objectId, get: ({ name }: { name: string }) => ({ fetch: (input: string | Request, init?: RequestInit) => store(name).object.fetch(typeof input === "string" ? new Request(input, init) : input) }) },
    LIFEOS_DEVICE_LINKS: namespaceOf((state) => new LifeOSDeviceLink(state, env)),
    LIFEOS_CALENDAR_FEEDS: namespaceOf((state) => new LifeOSCalendarFeed(state, env)),
  });
  vi.stubGlobal("WebSocketPair", class { 0 = {}; 1 = new FakeSocket(); });
  // Node can't make the answer that opens a live connection.
  vi.stubGlobal("Response", class extends NativeResponse {
    static [Symbol.hasInstance](value: unknown) { return value instanceof NativeResponse; }
    constructor(body?: BodyInit | null, init?: ResponseInit) {
      super(body, init?.status === 101 ? { ...init, status: 200 } : init);
      if (init?.status === 101) Object.defineProperty(this, "status", { value: 101 });
    }
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("without a lock", () => {
  it("answers exactly as before, on every device and connection", async () => {
    const [phone, other] = [new Device(PHONE), stranger()];
    expect((await phone.save("a")).status).toBe(200);
    const answer = await other.list();
    expect((await answer.json() as TodoSnapshot).tasks.map((task) => task.id)).toEqual(["a"]);
    expect([...answer.headers.keys()].sort()).toEqual(["cache-control", "content-type"]);
    const socket = await other.connect() as FakeSocket;
    await phone.save("b");
    expect(socket.sent).toHaveLength(2);
    expect(await other.status()).toEqual({ state: "off", signedIn: false });
    // A script says no origin and still works, as the Canvas bridge does.
    expect((await phone.request("/api/shared-todos", { body: { id: "c", taskId: "c", kind: "create", patch: { title: "c" } }, headers: { origin: "" } })).status).toBe(200);
  });

  it("answers a private request even when its first use can't be noted", async () => {
    const phone = new Device(PHONE);
    store(PHONE).db.exec("CREATE TRIGGER full BEFORE INSERT ON profile_lock BEGIN SELECT RAISE(FAIL, 'disk full'); END;");
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect((await phone.request("/api/data")).status).toBe(200);
    expect(warned).toHaveBeenCalledOnce();
    warned.mockRestore();
  });

  it("has nothing to unlock, change or cancel", async () => {
    const phone = new Device(PHONE);
    for (const action of ["unlock-options", "unlock", "recover", "cancel"]) expect((await phone.lock(action)).status, action).toBeGreaterThanOrEqual(400);
    for (const action of ["add-options", "add", "remove-passkey", "code", "code-confirm", "sign-out", "turn-off"]) expect((await phone.lock(action)).status, action).toBe(401);
  });
});

describe("starting a lock", () => {
  it("needs a device that has had this list, and a workspace, for two weeks", async () => {
    const device = new Device(PHONE);
    expect((await device.lock("start-options")).status).toBe(403);
    await used(device, 13);
    expect((await device.lock("start-options")).status).toBe(403);
    // An old workspace that only now opened this list.
    await used(device, 20);
    store(JOSH).db.prepare("UPDATE profile_lock_devices SET first_seen = ?").run(Date.now() - DAY);
    expect((await device.lock("start-options")).status).toBe(403);
    // A device from before the list kept these times has no row.
    store(JOSH).db.exec("DELETE FROM profile_lock_devices");
    expect((await device.lock("start-options")).status).toBe(200);
    // Its own age still counts then.
    const fresh = stranger();
    await used(fresh, 0);
    store(JOSH).db.exec("DELETE FROM profile_lock_devices");
    expect((await fresh.lock("start-options")).status).toBe(403);
    expect((await device.request("/api/profile-lock", { body: { action: "start-options" }, workspace: JOSH })).status).toBe(403);
  });

  it("counts what the server recorded, not what a device says about its past", async () => {
    const device = stranger();
    await device.list();
    const old = "2020-01-01T00:00:00.000Z";
    await device.request("/api/personal-state/gym", { method: "PUT", body: { baseRevision: null, payload: { version: 1, updatedAt: old } } });
    await device.request("/api/shared-todos", { body: { id: "x", taskId: "x", kind: "import", patch: { title: "Old", createdAt: old } } });
    store(JOSH).db.exec("DELETE FROM profile_lock_devices");
    expect((await device.lock("start-options")).status).toBe(403);
  });

  it("works for someone who only ever used To Do", async () => {
    const phone = new Device(PHONE);
    await phone.list();
    await phone.request("/api/data");
    wait(13 * DAY);
    expect((await phone.lock("start-options")).status).toBe(403);
    wait(DAY + 1000);
    expect((await phone.lock("start-options")).status).toBe(200);
    // Saved settings from before the first use was kept also show the age.
    const old = laptop();
    await old.list();
    await old.request("/api/personal-state/gym", { method: "PUT", body: { baseRevision: 0, payload: {} } });
    store(JOSH).db.exec("DELETE FROM profile_lock_devices");
    store(LAPTOP).db.exec("DELETE FROM profile_lock WHERE key = 'since'");
    store(LAPTOP).db.prepare("UPDATE personal_state SET updated_at = ?").run(new Date(Date.now() - 20 * DAY).toISOString());
    expect((await old.lock("start-options")).status).toBe(200);
  });

  it("changes nothing until the recovery code is typed back", async () => {
    const [phone, passkey] = [new Device(PHONE), new Passkey()];
    await used(phone, 30);
    const options = await json<{ challenge: string }>(phone.lock("start-options"));
    const made = await json<{ code: string; draft: string }>(phone.lock("start", { credential: passkey.create(options) }));
    expect(made.code).toMatch(/^[2-9A-HJ-NP-Z]{20}$/);
    expect((await phone.status()).state).toBe("off");
    expect((await phone.lock("start-confirm", { ...made, code: "2".repeat(20) })).status).toBe(400);
    expect((await phone.status()).state).toBe("off");
    expect((await phone.lock("start-confirm", made)).status).toBe(200);
    expect(await phone.status()).toMatchObject({ state: "waiting", signedIn: true, askedOn: "iPhone" });
    expect((await phone.lock("start-confirm", made)).status).toBe(409);
    expect((await phone.lock("start-options")).status).toBe(409);
  });

  it("forgets an unfinished start after half an hour", async () => {
    const [phone, passkey] = [new Device(PHONE), new Passkey()];
    await used(phone, 30);
    const options = await json<{ challenge: string }>(phone.lock("start-options"));
    const made = await json<{ code: string; draft: string }>(phone.lock("start", { credential: passkey.create(options) }));
    wait(31 * 60_000);
    expect((await phone.lock("start-confirm", made)).status).toBe(400);
  });

  it("refuses a passkey made without Face ID, for another address, or for another request", async () => {
    const phone = new Device(PHONE);
    await used(phone, 30);
    for (const answer of [{ verified: false }, { origin: "https://pod.example" }, { rpId: "pod.example" }, { type: "webauthn.get" }, { challenge: "abc" }]) {
      const options = await json<{ challenge: string }>(phone.lock("start-options"));
      expect((await phone.lock("start", { credential: new Passkey().create(options, answer) })).status, JSON.stringify(answer)).toBe(400);
    }
    for (const credential of [null, {}, "x", { response: {} }, { response: { clientDataJSON: "e30" } }]) expect((await phone.lock("start", { credential })).status).toBe(400);
  });

  it("stays open for three days, tells every device and lets any of them cancel", async () => {
    const [phone, other, passkey] = [new Device(PHONE), laptop(), new Passkey()];
    await used(phone, 30);
    await phone.save("a");
    await start(phone, passkey);
    wait(3 * DAY - 60_000);
    const answer = await other.list();
    expect(answer.status).toBe(200);
    expect(answer.headers.get("x-pod-lock")).toMatch(/^\d{13} iPhone$/);
    expect((await phone.list()).headers.has("x-pod-lock")).toBe(false);
    expect(await other.status()).toEqual({ state: "waiting", signedIn: false, startsAt: expect.any(Number), askedOn: "iPhone" });
    expect((await other.lock("cancel")).status).toBe(200);
    wait(DAY);
    expect((await other.list()).status).toBe(200);
    expect(await phone.status()).toEqual({ state: "off", signedIn: false, ended: { how: "cancelled", on: "Mac", at: expect.any(Number) } });
    // Every device hears it with the list, not only whoever opens Settings.
    expect((await phone.list()).headers.get("x-pod-lock-ended")).toMatch(/^\d{13} cancelled Mac$/);
    // What was made for the cancelled lock opens nothing later.
    expect((await unlock(phone, passkey)).status).toBe(409);
    expect((await (await other.list()).json() as TodoSnapshot).tasks).toHaveLength(1);
  });
});

describe("a locked list", () => {
  it("is given and changed only for the signed-in device", async () => {
    const { phone } = await locked();
    expect((await phone.list()).status).toBe(200);
    expect((await phone.save("milk")).status).toBe(200);
    for (const other of [stranger(), laptop(), new Device(PHONE)]) {
      const refused = await other.list();
      expect(refused.status).toBe(401);
      expect(await refused.json()).toEqual({ error: "Unlock to sync.", lock: "on" });
      expect((await other.save("mine")).status).toBe(401);
      expect(await other.connect()).toBe(401);
      expect(await other.status()).toEqual({ state: "on", signedIn: false });
      expect((await other.lock("cancel")).status).toBe(409);
    }
    expect((await (await phone.list()).json() as TodoSnapshot).tasks.map((task) => task.id).sort()).toEqual(["groceries", "milk"]);
  });

  it("can't be reached through any other route, name or header", async () => {
    const { phone } = await locked();
    const other = stranger();
    const secretHash = (store(JOSH).db.prepare("SELECT hash FROM profile_lock_sessions").get() as { hash: string }).hash;
    const names = [JOSH, JOSH.toUpperCase(), ` ${JOSH}`, `${JOSH}/`];
    const attempts: [string, Promise<Response>][] = [];
    for (const workspace of names) {
      for (const path of ["/api/data", "/api/todo-document", "/api/calendar-feed", "/api/upcoming/events", "/api/personal-state/gym", "/api/shared-todos"]) {
        for (const profile of ["josh", "none", "JOSH", ""]) attempts.push([`${path} ${workspace} ${profile}`, other.request(path, { workspace, profile })]);
      }
      attempts.push([`proposal ${workspace}`, other.request("/api/commands/proposals", { workspace, body: {} })]);
      attempts.push([`calendar ${workspace}`, other.request("/api/calendar-feed", { workspace, body: { profileLabel: "Pod" } })]);
      attempts.push([`link ${workspace}`, other.request("/api/device-link", { workspace, body: { action: "create", profile: "josh" } })]);
    }
    // Headers that are only the Worker's own to set.
    const forged = { "x-pod-session-hash": secretHash, "x-lifeos-import-josh-todos": "1", "x-lifeos-todo-source-workspace": PHONE, "x-pod-local": "1" };
    attempts.push(["forged read", other.request("/api/shared-todos", { headers: forged })]);
    attempts.push(["forged change", other.request("/api/shared-todos", { headers: forged, body: { id: "f", taskId: "f", kind: "create", patch: { title: "f" } } })]);
    attempts.push(["hash as cookie", other.request("/api/shared-todos", { headers: { cookie: `__Host-pod-unlock-josh=${secretHash}` } })]);
    attempts.push(["internal path", other.request("/shared-todos/migration")]);
    for (const [name, attempt] of attempts) {
      const response = await attempt;
      expect(await response.text(), name).not.toContain("groceries");
      expect(response.status, name).not.toBe(101);
    }
    expect(await other.connect(forged)).toBe(401);
    expect(await other.connect({}, "none")).toBeUndefined(); // Its own store, not this list.
    expect((await (await phone.list()).json() as TodoSnapshot).tasks.map((task) => task.id)).toEqual(["groceries"]);
  });

  it("refuses the list's own store on every path, whoever inside Pod asks", async () => {
    await locked();
    for (const path of ["/snapshot", "/shared-todos", "/shared-todos/migration", "/shared-todos/live", "/todo-document", "/personal-state/gym", "/calendar-feed", "/upcoming-events", "/commands/proposals", "/proposals/x/apply", "/change-sets/x/undo", "/plan", "/workspace-since"]) {
      for (const method of ["GET", "POST", "PUT", "DELETE"]) {
        const response = await store(JOSH).object.fetch(new Request(`https://lifeos.internal${path}`, { method, ...(method === "GET" ? {} : { body: "{}" }) }));
        expect(response.status, `${method} ${path}`).toBe(401);
      }
    }
  });

  it("gives nothing to a calendar link that was once made for the list itself", async () => {
    const token = "a".repeat(64);
    await env.LIFEOS_CALENDAR_FEEDS.get(env.LIFEOS_CALENDAR_FEEDS.idFromName(token)).fetch("https://lifeos.internal/configure", { method: "PUT", body: JSON.stringify({ workspaceId: JOSH, profileLabel: "Josh" }) });
    expect((await stranger().request(`/calendar/${token}.ics`)).status).toBe(200);
    await locked();
    expect((await stranger().request(`/calendar/${token}.ics`)).status).toBe(502);
  });

  it("takes in nothing from a device that isn't signed in, and its old list later", async () => {
    const { passkey } = await locked();
    const old = laptop();
    await store(LAPTOP).object.fetch(new Request("https://lifeos.internal/shared-todos", { method: "POST", body: JSON.stringify({ id: "o", taskId: "old", kind: "create", patch: { title: "Old laptop task" } }) }));
    await old.list();
    expect((store(JOSH).db.prepare("SELECT COUNT(*) AS n FROM shared_todo_migrations WHERE id LIKE ?").get(`%${LAPTOP}`) as { n: number }).n).toBe(0);
    expect((await unlock(old, passkey)).status).toBe(200);
    expect((await (await old.list()).json() as TodoSnapshot).tasks.map((task) => task.id).sort()).toEqual(["groceries", "old"]);
  });

  it("leaves the suite and the other people's lists as they were", async () => {
    const { phone } = await locked();
    const other = stranger();
    expect((await other.request("/api/shared-suite", { profile: "joel" })).status).toBe(200);
    expect((await other.request("/api/shared-suite")).status).toBe(200);
    expect((await other.request("/api/shared-todos", { profile: "joel" })).status).toBe(200);
    expect((await other.request("/api/shared-todos", { profile: "none" })).status).toBe(200);
    // Josh's sign-in means nothing for Joel's list.
    expect((await json<LockStatus>(phone.request("/api/profile-lock", { profile: "joel" }))).signedIn).toBe(false);
  });

  it("closes live connections that didn't sign in once it starts, and keeps the others", async () => {
    const [phone, other, passkey] = [new Device(PHONE), stranger(), new Passkey()];
    await used(phone, 30);
    const early = await other.connect() as FakeSocket;
    const idle = await other.connect() as FakeSocket;
    await start(phone, passkey);
    const own = await phone.connect() as FakeSocket;
    await phone.save("before");
    expect(early.sent.at(-1)).toContain("before");
    wait(3 * DAY + 1000);
    store(JOSH).object.webSocketMessage(idle as unknown as WebSocket, "ping");
    expect(idle.closed).toBe(4401);
    await phone.save("private");
    expect(early.closed).toBe(4401);
    expect(early.sent.join()).not.toContain("private");
    expect(own.sent.at(-1)).toContain("private");
    expect(own.closed).toBeNull();
  });
});

describe("signing in", () => {
  it("opens the list on another device with the same passkey", async () => {
    const { passkey } = await locked();
    const other = laptop();
    const answer = await unlock(other, passkey);
    expect(answer.status).toBe(200);
    expect(answer.headers.getSetCookie()[0]).toMatch(/^__Host-pod-unlock-josh=[\w-]{43}; Path=\/; Max-Age=15552000; HttpOnly; Secure; SameSite=Strict$/);
    expect(await answer.text()).toBe("{}");
    expect((await other.list()).status).toBe(200);
    expect((await other.status()).devices?.map((device) => [device.label, device.current])).toEqual([["Mac", true], ["iPhone", false]]);
  });

  it("refuses an unknown passkey, a missing Face ID check, another address and a used answer", async () => {
    const { passkey } = await locked();
    const other = stranger();
    expect((await unlock(other, new Passkey())).status).toBe(401);
    for (const answer of [{ verified: false }, { origin: "https://pod.example" }, { rpId: "pod.example" }, { type: "webauthn.create" }]) expect((await unlock(other, passkey, answer)).status, JSON.stringify(answer)).toBe(401);
    // The right ID, signed with another key.
    const copy = Object.assign(new Passkey(), { id: passkey.id });
    expect((await unlock(other, copy)).status).toBe(401);
    const credential = passkey.get(await json<{ challenge: string }>(other.lock("unlock-options")));
    expect((await laptop().lock("unlock", { credential })).status).toBe(200);
    expect((await other.lock("unlock", { credential })).status).toBe(400);
    const late = passkey.get(await json<{ challenge: string }>(other.lock("unlock-options")));
    wait(5 * 60_000 + 1000);
    expect((await other.lock("unlock", { credential: late })).status).toBe(400);
    expect(other.cookies.size).toBe(0);
  });

  it("notices a copied security key by its counter", async () => {
    const { passkey } = await locked();
    passkey.counter = 5;
    expect((await unlock(laptop(), passkey)).status).toBe(200);
    passkey.counter = 4;
    expect((await unlock(stranger(), passkey)).status).toBe(401);
  });

  it("still works for the person while others send many requests", async () => {
    const { phone, passkey } = await locked();
    const [other, neighbor] = [laptop(), new Device(STRANGER, "Mac", "203.0.113.7")];
    for (let address = 0; address < 11; address++) {
      const visitor = new Device(STRANGER, "Mac", `198.51.100.${address}`);
      for (let index = 0; index < 60; index++) await visitor.lock("unlock-options");
    }
    for (let index = 0; index < 100; index++) await neighbor.lock("unlock-options");
    for (let index = 0; index < 100; index++) await neighbor.lock("turn-off");
    expect((await unlock(other, passkey)).status).toBe(200);
    expect((await unlock(phone, passkey)).status).toBe(200);
    // With no room left at all, the oldest question makes way for a new one.
    const add = store(JOSH).db.prepare("INSERT INTO profile_lock_once (kind, hash, payload, expires) VALUES ('unlock', ?, '{}', ?)");
    for (let index = 0; index < 5000; index++) add.run(`x${index}`, Date.now() + 60_000);
    expect((await unlock(other, passkey)).status).toBe(200);
    expect((await phone.lock("add-options")).status).toBe(200);
    expect((await phone.request("/api/device-link", { body: { action: "create", profile: "josh" } })).status).toBe(200);
  });

  it("doesn't tell a stranger which passkeys or devices there are", async () => {
    await locked();
    const options = await json(stranger().lock("unlock-options"));
    expect(options.allowCredentials ?? []).toEqual([]);
  });

  it("takes the recovery code, however it is typed, and limits wrong ones", async () => {
    const { code } = await locked();
    const other = laptop();
    expect((await other.lock("recover", { code: code.toLowerCase().replace(/(.{4})/g, "$1 ") })).status).toBe(200);
    expect((await other.list()).status).toBe(200);
    const guesser = stranger();
    const answers = [];
    for (let index = 0; index < 11; index++) answers.push((await guesser.lock("recover", { code: "2".repeat(20) })).status);
    expect(answers).toEqual([...Array(10).fill(401), 429]);
    // Nor at the same address: the right code still works there.
    expect((await new Device(LAPTOP, "Mac", guesser.address).lock("recover", { code })).status).toBe(200);
    // Someone else's wrong tries don't stop the person at another address.
    expect((await new Device(LAPTOP, "Mac", "203.0.113.50").lock("recover", { code })).status).toBe(200);
  });

  it("lasts 180 days without use, and longer when used", async () => {
    const { phone } = await locked();
    wait(170 * DAY);
    const renewed = await phone.list();
    expect(renewed.headers.getSetCookie()).toHaveLength(1);
    expect(renewed.headers.has("x-pod-renew-session")).toBe(false);
    expect((await phone.list()).headers.getSetCookie()).toHaveLength(0);
    wait(170 * DAY);
    expect((await phone.list()).status).toBe(200);
    wait(181 * DAY);
    expect((await phone.list()).status).toBe(401);
    expect((await phone.status()).signedIn).toBe(false);
  });

  it("keeps neither the cookie nor the code in the store", async () => {
    const { phone, code } = await locked();
    const saved = JSON.stringify(["profile_lock", "profile_lock_passkeys", "profile_lock_sessions", "profile_lock_once"].map((table) => store(JOSH).db.prepare(`SELECT * FROM ${table}`).all()));
    expect(saved).not.toContain([...phone.cookies.values()][0]);
    expect(saved).not.toContain(code);
    expect(saved.toLowerCase()).not.toContain("josh");
  });
});

describe("changing the lock", () => {
  const CHANGES = ["add-options", "add", "remove-passkey", "code", "code-confirm", "turn-off"];

  it("always needs a recent Face ID, and signing in", async () => {
    const { phone, passkey } = await locked();
    for (const action of CHANGES) {
      const refused = await phone.lock(action);
      expect([refused.status, await refused.json()], action).toEqual([401, expect.objectContaining({ unlock: true })]);
      expect((await stranger().lock(action)).status, action).toBe(401);
    }
    expect((await unlock(phone, passkey)).status).toBe(200);
    expect((await phone.lock("code")).status).toBe(200);
    // Signing in again kept this device one line in the list, with a new secret.
    expect((await phone.status()).devices).toHaveLength(1);
  });

  it("adds a second passkey, and removes one with the devices it signed in", async () => {
    const { phone, passkey } = await locked();
    const lost = laptop();
    await unlock(lost, passkey);
    const socket = await lost.connect() as FakeSocket;
    await unlock(phone, passkey);
    const second = new Passkey();
    const options = await json<{ challenge: string; excludeCredentials: { id: string }[] }>(phone.lock("add-options"));
    expect(options.excludeCredentials.map(({ id }) => id)).toEqual([passkey.id.toString("base64url")]);
    // Never the only one: that would leave just the code.
    expect((await phone.lock("remove-passkey", { id: passkey.id.toString("base64url") })).status).toBe(409);
    expect((await phone.lock("add", { credential: second.create(options) })).status).toBe(200);
    expect((await unlock(phone, second)).status).toBe(200);
    expect((await phone.lock("remove-passkey", { id: passkey.id.toString("base64url") })).status).toBe(200);
    expect((await lost.list()).status).toBe(401);
    expect(socket.closed).toBe(4401);
    expect((await unlock(lost, passkey)).status).toBe(401);
    expect((await phone.list()).status).toBe(200);
  });

  it("replaces the recovery code only after the new one is typed back", async () => {
    const { phone, passkey, code } = await locked();
    await unlock(phone, passkey);
    const next = await json<{ code: string }>(phone.lock("code"));
    expect((await laptop().lock("recover", { code: next.code })).status).toBe(401);
    expect((await laptop().lock("recover", { code })).status).toBe(200);
    expect((await phone.lock("code-confirm", { code: next.code })).status).toBe(200);
    expect((await laptop().lock("recover", { code })).status).toBe(401);
    expect((await laptop().lock("recover", { code: next.code })).status).toBe(200);
  });

  it("signs out one device at once, here or from another", async () => {
    const { phone, passkey } = await locked();
    const other = laptop();
    await unlock(other, passkey);
    const socket = await other.connect() as FakeSocket;
    const copy = laptop();
    copy.cookies = new Map(other.cookies);
    const line = (await phone.status()).devices!.find((device) => !device.current)!;
    expect((await phone.lock("sign-out", { id: line.id })).status).toBe(200);
    expect(socket.closed).toBe(4401);
    expect((await other.list()).status).toBe(401);
    expect((await copy.list()).status).toBe(401);
    expect((await phone.lock("sign-out")).status).toBe(200);
    expect(phone.cookies.size).toBe(0);
    expect((await phone.list()).status).toBe(401);
  });

  it("turns off without touching the list, and can start over", async () => {
    const { phone, passkey, code } = await locked();
    await unlock(phone, passkey);
    expect((await phone.lock("turn-off")).status).toBe(200);
    expect(phone.cookies.size).toBe(0);
    expect((await (await stranger().list()).json() as TodoSnapshot).tasks.map((task) => task.id)).toEqual(["groceries"]);
    expect((await stranger().lock("recover", { code })).status).toBe(409);
    expect(await phone.status()).toEqual({ state: "off", signedIn: false });
    await start(phone, new Passkey());
    expect((await phone.status()).state).toBe("waiting");
  });
});

describe("device links", () => {
  const create = (device: Device, profile = "josh") => device.request("/api/device-link", { body: { action: "create", profile } });
  const redeem = (device: Device, code: string, profile = "josh") => device.request("/api/device-link", { body: { action: "redeem", profile, code } });

  it("sign the other device in when a signed-in device made them after Face ID", async () => {
    const { phone, passkey } = await locked();
    const early = await create(phone);
    expect([early.status, await early.json()]).toEqual([401, expect.objectContaining({ unlock: true })]);
    await unlock(phone, passkey);
    const { code } = await json<{ code: string }>(create(phone));
    const other = laptop();
    expect(await json(redeem(other, code))).toEqual({ workspaceId: PHONE });
    expect((await other.list()).status).toBe(200);
    expect((await redeem(stranger(), code)).status).toBe(404);
    // Enough to give that computer a passkey of its own.
    expect((await other.lock("add-options")).status).toBe(200);
  });

  it("stop signing in once the device that made them is signed out", async () => {
    const { phone, passkey } = await locked();
    const maker = laptop();
    await unlock(maker, passkey);
    const kept = await json<{ code: string }>(create(maker));
    // Face ID again on the same device doesn't end its link.
    await unlock(maker, passkey);
    const next = new Device("33333333-3333-4333-8333-333333333333");
    await redeem(next, kept.code);
    expect((await next.list()).status).toBe(200);

    const { code } = await json<{ code: string }>(create(maker));
    const line = (await phone.status()).devices!.find((device) => device.label === "Mac")!;
    await phone.lock("sign-out", { id: line.id });
    const late = stranger();
    expect(await json(redeem(late, code))).toEqual({ workspaceId: LAPTOP });
    expect(late.cookies.size).toBe(0);
    expect((await late.list()).status).toBe(401);
  });

  it("share only the workspace, as before, from a device that isn't signed in", async () => {
    const { phone } = await locked();
    const other = laptop();
    const { code } = await json<{ code: string }>(create(other));
    const next = stranger();
    expect(await json(redeem(next, code))).toEqual({ workspaceId: LAPTOP });
    expect(next.cookies.size).toBe(0);
    expect((await next.list()).status).toBe(401);
    for (const profile of ["joel", "none"]) expect((await create(phone, profile)).status).toBe(200);
  });
});

describe("where a request comes from", () => {
  it("refuses anything another page asks for, with or without a lock", async () => {
    const phone = new Device(PHONE);
    const changes: [string, Record<string, unknown>][] = [["/api/shared-todos", { body: {} }], ["/api/shared-suite", { body: {} }], ["/api/personal-state/gym", { method: "PUT", body: {} }], ["/api/calendar-feed", { method: "DELETE" }], ["/api/commands/proposals", { body: {} }], ["/api/device-link", { body: {} }], ["/api/profile-lock", { body: {} }]];
    for (const origin of ["https://pod.example", "null", "http://pod.test", "https://pod.test.example"]) {
      for (const [path, init] of changes) expect((await phone.request(path, { ...init, headers: { origin } })).status, `${path} ${origin}`).toBe(403);
      for (const path of ["/api/shared-todos/live", "/api/shared-suite/live"]) {
        expect((await phone.request(`${path}?workspace=${PHONE}&profile=josh`, { headers: { origin, upgrade: "websocket" } })).status).toBe(403);
      }
    }
  });

  it("doesn't let another page use the sign-in, and needs an origin for the lock itself", async () => {
    const { phone } = await locked();
    expect((await phone.request("/api/shared-todos", { headers: { origin: "https://pod.example" } })).status).toBe(403);
    expect((await phone.request("/api/profile-lock", { body: { action: "sign-out" }, headers: { origin: "" } })).status).toBe(403);
    expect((await phone.request("/api/profile-lock", { body: { action: "sign-out" }, headers: { "content-type": "text/plain" } })).status).toBe(403);
    expect((await phone.status()).signedIn).toBe(true);
  });
});

describe("a new web address", () => {
  it("opens with the recovery code or a device link, then with a passkey of its own", async () => {
    const { phone, passkey, code } = await locked();
    const moved = new Device(LAPTOP, "Mozilla/5.0 (iPhone)", "203.0.113.7", "https://new.pod.test");
    expect((await unlock(moved, new Passkey("https://new.pod.test"))).status).toBe(401);
    expect((await moved.lock("recover", { code })).status).toBe(200);
    expect((await moved.status()).passkeys).toMatchObject([{ here: false }]);
    const next = new Passkey("https://new.pod.test");
    const options = await json<{ challenge: string }>(moved.lock("add-options"));
    expect((await moved.lock("add", { credential: next.create(options) })).status).toBe(200);
    expect((await unlock(moved, next)).status).toBe(200);
    // The old address goes on working with the old one, and only with that.
    expect((await unlock(phone, passkey)).status).toBe(200);
    expect((await unlock(phone, next)).status).toBe(401);
  });
});

describe("the owner's reset", () => {
  it("turns off that lock once for each value and keeps the list", async () => {
    const { phone, passkey } = await locked();
    Object.assign(env, { POD_LOCK_RESET: "joel 1" });
    expect((await stranger().list()).status).toBe(401);
    Object.assign(env, { POD_LOCK_RESET: "joel 1, Josh  2027-01-05" });
    expect((await stranger().list()).status).toBe(200);
    expect(await phone.status()).toMatchObject({ state: "off", ended: { how: "reset" } });
    expect((await (await stranger().list()).json() as TodoSnapshot).tasks.map((task) => task.id)).toEqual(["groceries"]);
    // Left in place, it doesn't undo a later lock.
    await start(phone, passkey);
    wait(3 * DAY + 1000);
    expect((await stranger().list()).status).toBe(401);
  });

  it("reads only values that name a profile", () => {
    expect(ownerResetsFor({ POD_LOCK_RESET: "josh" }, "josh")).toEqual([]);
    expect(ownerResetsFor({ POD_LOCK_RESET: "joshua 1" }, "josh")).toEqual([]);
    expect(ownerResetsFor({ POD_LOCK_RESET: "josh 1" }, null)).toEqual([]);
    expect(ownerResetsFor({}, "josh")).toEqual([]);
  });

  it("reads every value for a profile, however it was typed", () => {
    for (const value of ["joel 1\njosh 2", "\"josh 2\"", "josh:2", "josh-2", "JOSH = 2"]) expect(ownerResetsFor({ POD_LOCK_RESET: value }, "josh"), value).toEqual(["2"]);
    expect(ownerResetsFor({ POD_LOCK_RESET: "josh 1, josh 2" }, "josh")).toEqual(["1", "2"]);
    expect(ownerResetsFor({ POD_LOCK_RESET: "joel 1\njosh 2" }, "joel")).toEqual(["1"]);
  });

  it("works again when a new value is added, and never with a used one", async () => {
    const { phone, passkey } = await locked();
    const again = async (value: string) => {
      Object.assign(env, { POD_LOCK_RESET: value });
      const { status } = await stranger().list();
      if (status === 200) { await start(phone, passkey); wait(3 * DAY + 1000); }
      return status;
    };
    expect([await again("josh a"), await again("josh a, josh b"), await again("josh a"), await again("josh b")]).toEqual([200, 200, 401, 401]);
    // Two new ones at once are one reset, and taking either away isn't another.
    expect([await again("josh c, josh d"), await again("josh c"), await again("josh d")]).toEqual([200, 401, 401]);
  });

  it("ignores shorter test periods on the real address", async () => {
    Object.assign(env, { POD_LOCK_WAIT_MS: "1", POD_LOCK_HISTORY_MS: "0" });
    const phone = new Device(PHONE);
    await used(phone, 1);
    expect((await phone.lock("start-options")).status).toBe(403);
    await used(new Device(LAPTOP), 30);
    await start(new Device(LAPTOP), new Passkey());
    wait(1000);
    expect((await stranger().list()).status).toBe(200);
  });
});
