/**
 * A small browser for testing public/sw.js across many releases: a server with one live release,
 * saved files with a size limit, open pages, and workers that can be stopped between any two steps.
 * Every step waits in a queue and a seeded choice picks the next, so each run can be repeated.
 * Test-only: the app never imports this.
 */
import { runInNewContext } from "node:vm";
import { readSource } from "@/test/read-source";

export const CACHE = "lifeos-shell-v38";
const ORIGIN = "https://lifeos.example";
const SOURCES = {
  now: () => readSource(import.meta.url, "../../../public/sw.js"),
  // The worker live phones ran until December 2026: no records, no lock, never deletes a file.
  before: () => readSource(import.meta.url, "./fixtures/sw-without-records.txt"),
};
export type WorkerVersion = keyof typeof SOURCES;
export type Release = { build: string; files: string[]; worker: WorkerVersion };
type Saved = { status: number; headers: [string, string][]; body: string };
type Page = { id: string; release: Release | null; path: string; loading: boolean; saved: boolean };
type Step = { owner: Worker | null; run: () => void; write: boolean };
type Handler = (event: Record<string, unknown>) => void;
type Worker = { version: WorkerVersion; alive: boolean; state: string; handlers: Map<string, Handler>; busy: number };

export const pathOf = (url: string) => new URL(url, ORIGIN).pathname;
export const chunk = (name: string) => `/_next/static/chunks/${name}.js`;

export class Phone {
  releases: Release[] = [];
  live!: Release;
  caches = new Map<string, Map<string, Saved>>();
  pages: Page[] = [];
  now = 1_800_000_000_000;
  offline = false;
  /** Chance that one download fails. */
  flaky = 0;
  missing = new Set<string>();
  /** Room for this many characters of saved bodies. */
  room = Infinity;
  /** Stop every worker after this many more cache writes and deletions. */
  stopAfter = Infinity;
  writes = 0;
  installed: Worker | null = null;
  installing: Worker | null = null;
  problems: string[] = [];
  log: string[] = [];
  private steps: Step[] = [];
  private locks: { worker: Worker; run: () => void }[] = [];
  private locked: Worker | null = null;
  private seed: number;
  private ids = 0;

  constructor(seed = 1) { this.seed = seed; }

  random(): number {
    this.seed = (this.seed + 0x6d2b79f5) | 0;
    let t = Math.imul(this.seed ^ (this.seed >>> 15), 1 | this.seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  deploy(build: string, options: { own?: number; shared?: string[]; worker?: WorkerVersion } = {}): Release {
    const files = [...(options.shared ?? ["shared"]), ...Array.from({ length: options.own ?? 4 }, (_, index) => `${build}-${index}`)].map(chunk);
    const release = { build, files, worker: options.worker ?? "now" };
    this.releases.push(release);
    this.live = release;
    return release;
  }

  get store(): Map<string, Saved> { return this.caches.get(CACHE) ?? new Map(); }
  get files(): string[] { return [...this.store.keys()].filter((path) => path.startsWith("/_next/static/chunks/")); }
  releaseOf(html: string | undefined): Release | null { return this.releases.find(({ build }) => html?.includes(`build:${build};`)) ?? null; }
  get savedRelease(): Release | null { return this.releaseOf(this.store.get("/")?.body); }
  record(path: string) { const saved = this.store.get(`/__pod/${path}`); return saved && JSON.parse(saved.body); }

  // What must hold after every single write.
  private check(action: string) {
    const home = this.savedRelease;
    for (const file of home?.files ?? []) if (!this.store.has(file)) this.problems.push(`${action}: saved app ${home!.build} lost ${file}`);
  }

  private step<T>(owner: Worker | null, work: () => T, write = false): Promise<T> {
    // A stopped worker never hears back.
    if (owner && !owner.alive) return new Promise(() => undefined);
    return new Promise((resolve, reject) => {
      this.steps.push({ owner, write, run: () => { try { resolve(work()); } catch (error) { reject(error); } } });
    });
  }

  /** Run queued steps in a random order until nothing is left. */
  async settle(limit = Infinity) {
    for (let count = 0; count < limit; count += 1) {
      // Reading a body takes a few turns of the event loop, so an empty queue isn't always finished.
      for (let turn = 0; turn < 2 || (!this.steps.length && turn < 12); turn += 1) {
        await new Promise((resolve) => setImmediate(resolve));
        this.steps = this.steps.filter(({ owner }) => !owner || owner.alive);
      }
      if (!this.steps.length) return;
      const [next] = this.steps.splice(Math.floor(this.random() * this.steps.length), 1);
      next.run();
      if (next.write) {
        this.writes += 1;
        if (--this.stopAfter <= 0) { this.stopWorkers(); this.stopAfter = Infinity; }
      }
    }
  }

  stopWorkers() {
    for (const worker of [this.installed, this.installing, ...this.overlapping]) if (worker) this.stop(worker);
    this.installing = null;
    this.overlapping = [];
  }
  private overlapping: Worker[] = [];

  private stop(worker: Worker) {
    worker.alive = false;
    this.locks = this.locks.filter((waiting) => waiting.worker !== worker);
    if (this.locked === worker) { this.locked = null; this.nextLock(); }
  }

  private nextLock() {
    if (this.locked) return;
    const next = this.locks.shift();
    if (!next) return;
    this.locked = next.worker;
    next.run();
  }

  private fetchFromServer(input: string): Response {
    const path = pathOf(input);
    this.log.push(`fetch ${path}`);
    if (this.offline || (this.flaky && this.random() < this.flaky)) throw new TypeError("Load failed");
    if (this.missing.has(path)) return new Response("", { status: 404 });
    if (path === "/") return new Response(this.html(this.live), { headers: { "content-type": "text/html", "content-encoding": "br", "content-length": "7" } });
    if (path === "/pod-assets.json") return Response.json({ build: this.live.build, files: this.live.files });
    if (path.startsWith("/_next/")) return this.live.files.includes(path) ? new Response(path.padEnd(100, "."), { headers: { "content-type": "text/javascript" } }) : new Response("", { status: 404 });
    if (path.startsWith("/get")) return new Response(this.html(this.live), { headers: { "content-type": "text/html" } });
    return new Response("icon");
  }

  html(release: Release) { return `<title>build:${release.build};</title><script src="${release.files[0]}"></script><script src="${release.files.at(-1)}"></script>`; }

  private cacheFor(worker: Worker, name: string) {
    const keyOf = (key: string | { url: string }) => { const url = new URL(typeof key === "string" ? key : key.url, ORIGIN); return url.pathname + url.search; };
    const entries = () => this.caches.get(name) ?? this.caches.set(name, new Map()).get(name)!;
    const write = async (key: string | { url: string }, response: Response) => {
      const saved: Saved = { status: response.status, headers: [...response.headers], body: await response.text() };
      await this.step(worker, () => {
        const others = [...entries()].filter(([path]) => path !== keyOf(key)).reduce((sum, [path, value]) => sum + path.length + value.body.length, 0);
        if (others + keyOf(key).length + saved.body.length > this.room) throw new DOMException("Full", "QuotaExceededError");
        entries().set(keyOf(key), saved);
        this.log.push(`put ${keyOf(key)}`);
        this.check(`put ${keyOf(key)}`);
      }, true);
    };
    return {
      match: (key: string | { url: string }) => this.step(worker, () => {
        this.log.push(`match ${keyOf(key)}`);
        return this.read(entries().get(keyOf(key)));
      }),
      keys: () => this.step(worker, () => [...entries().keys()].map((path) => ({ url: ORIGIN + path }))),
      put: write,
      addAll: async (keys: string[]) => { for (const key of keys) await write(key, await this.step(worker, () => this.fetchFromServer(key))); },
      delete: (key: string | { url: string }) => this.step(worker, () => {
        const path = keyOf(key);
        for (const page of this.pages) {
          if (page.saved && page.release?.files.includes(path)) this.problems.push(`page ${page.id} on ${page.release.build} lost ${path}`);
        }
        this.log.push(`delete ${path}`);
        const found = entries().delete(path);
        this.check(`delete ${path}`);
        return found;
      }, true),
    };
  }
  private read(saved: Saved | undefined) { return saved && new Response(saved.body, { status: saved.status, headers: saved.headers }); }

  private start(version: WorkerVersion): Worker {
    const worker: Worker = { version, alive: true, state: "parsed", handlers: new Map(), busy: 0 };
    const installing = () => this.installing;
    const caches = {
      open: async (name: string) => this.cacheFor(worker, name),
      match: (key: string | { url: string }) => this.step(worker, () => {
        const url = new URL(typeof key === "string" ? key : key.url, ORIGIN);
        for (const entries of this.caches.values()) { const saved = entries.get(url.pathname + url.search); if (saved) return this.read(saved); }
      }),
      keys: () => this.step(worker, () => [...this.caches.keys()]),
      delete: (name: string) => this.step(worker, () => this.caches.delete(name)),
    };
    runInNewContext(SOURCES[version](), {
      self: {
        location: { origin: ORIGIN },
        addEventListener: (name: string, handler: Handler) => worker.handlers.set(name, handler),
        skipWaiting: () => undefined,
        navigator: { locks: { request: (_: string, work: () => Promise<unknown>) => new Promise((resolve, reject) => {
          if (!worker.alive) return;
          this.locks.push({ worker, run: () => {
            void Promise.resolve().then(work).then(resolve, reject).finally(() => { if (this.locked === worker) { this.locked = null; this.nextLock(); } });
          } });
          this.nextLock();
        }) } },
        serviceWorker: { get state() { return worker.state; } },
        registration: { get installing() { return installing(); }, waiting: null, getNotifications: async () => [] },
        clients: {
          claim: async () => undefined,
          matchAll: () => this.step(worker, () => this.pages.filter(({ loading }) => !loading).map(({ id }) => ({ id }))),
        },
      },
      URL, Response, Headers, DOMException,
      Date: { now: () => this.now },
      caches,
      fetch: (input: string | { url: string }) => this.step(worker, () => this.fetchFromServer(typeof input === "string" ? input : input.url)),
    });
    return worker;
  }

  private dispatch(worker: Worker, name: string, event: Record<string, unknown> = {}) {
    const work: Promise<unknown>[] = [];
    let answer: Promise<Response> | undefined;
    worker.busy += 1;
    worker.handlers.get(name)!({ ...event, waitUntil: (pending: Promise<unknown>) => { pending.catch(() => undefined); work.push(pending); }, respondWith: (response: Promise<Response>) => { answer = response; } });
    const done = (async () => { for (let index = 0; index < work.length || answer; index += 1) { if (answer) { await answer; answer = undefined; index = -1; continue; } await work[index]; } })()
      .finally(() => { worker.busy -= 1; });
    done.catch(() => undefined);
    return { answer, done };
  }

  /** The browser checks for a new worker after a page opens. */
  update() {
    if (this.offline || this.installing || this.installed?.version === this.live.worker && !this.freshWorker) return;
    this.freshWorker = false;
    const worker = this.start(this.live.worker);
    worker.state = "installing";
    this.installing = worker;
    void this.dispatch(worker, "install").done.then(() => {
      if (!worker.alive) return;
      const old = this.installed;
      if (old) { old.state = "redundant"; if (old.busy) this.overlapping.push(old); }
      this.installing = null;
      this.installed = worker;
      worker.state = "activated";
      this.dispatch(worker, "activate");
    }, () => { worker.alive = false; if (this.installing === worker) this.installing = null; });
  }
  /** Set when sw.js itself changed although its behavior didn't. */
  freshWorker = false;

  private active(): Worker | null {
    // A stopped worker starts again, without its memory, for the next request.
    if (this.installed && !this.installed.alive) { this.installed = this.start(this.installed.version); this.installed.state = "activated"; }
    return this.installed;
  }

  private async request(url: string, event: Record<string, unknown>): Promise<Response> {
    const worker = this.active();
    if (!worker) return this.step(null, () => this.fetchFromServer(url));
    const { answer } = this.dispatch(worker, "fetch", { ...event, request: { url: ORIGIN + url, method: "GET", mode: event.mode } });
    return answer ?? this.step(null, () => this.fetchFromServer(url));
  }

  /** Open Pod. Steps still have to run (settle) before the page has loaded. */
  open(path = "/"): Page {
    const page: Page = { id: `page-${++this.ids}`, release: null, path, loading: true, saved: false };
    this.pages.push(page);
    void this.request(path, { mode: "navigate", resultingClientId: page.id }).then(async (response) => {
      page.release = this.releaseOf(await response.text());
      const saved = page.release && page.release.files.every((file) => this.store.has(file));
      if (response.headers.has("x-pod-build") && !saved) this.problems.push(`${page.id} opened an incomplete app`);
      page.saved = Boolean(saved);
      page.loading = false;
      this.log.push(`${page.id} opened ${page.release?.build ?? "nothing"}`);
    }, () => { this.pages = this.pages.filter((other) => other !== page); });
    this.update();
    return page;
  }

  close(page: Page) { this.pages = this.pages.filter((other) => other !== page); }

  /** Whether an open page can load every file of its release, as when it opens Gym for the first time. */
  async loads(page: Page): Promise<boolean> {
    let failed = 0;
    for (const file of page.release?.files ?? ["none"]) {
      void this.request(file, { mode: "no-cors" }).then((response) => { if (response.status !== 200) failed += 1; }, () => { failed += 1; });
    }
    await this.settle();
    return !failed;
  }

  async refresh(): Promise<unknown> {
    let answer: unknown;
    this.dispatch(this.active()!, "message", { data: "lifeos-refresh-shell", ports: [{ postMessage: (value: unknown) => { answer = value; } }] });
    await this.settle();
    return answer;
  }

  /** Close every page and stop the workers, then let the time in which a page may be loading pass. */
  quit(minutes = 11) {
    this.pages = [];
    this.stopWorkers();
    this.now += minutes * 60_000;
  }

  /** Close Pod and open it again with no connection. */
  async reopensOffline(): Promise<boolean> {
    this.quit(0);
    const before = this.offline;
    this.offline = true;
    const page = this.open();
    await this.settle();
    const works = Boolean(page.release) && await this.loads(page);
    this.close(page);
    this.offline = before;
    return works;
  }
}
