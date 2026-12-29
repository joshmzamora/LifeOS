import http from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, webkit, type BrowserContext, type Page } from "@playwright/test";
import { expect, openDockTab, openDocument, openMoreScreen, openSettingsGroup, startInApp, test } from "./fixtures";

/**
 * Pod's real app and service worker across several releases. A small server in front of the local
 * Worker names every script and style after the live release and answers 404 for older ones, as
 * Cloudflare does after a deploy.
 *
 * Only Chromium runs with cut connections: WebKit's Linux network process can crash on those, with
 * any site, and loses its saved files with it. WebKit gets error answers instead.
 */
const worker = readFileSync(join(__dirname, "../public/sw.js"), "utf8")
  // The only difference from the shipped worker: a closed page's files may go after a second.
  .replace("const PAGE_LOADING_MS = 10 * 60_000;", "const PAGE_LOADING_MS = 1_000;");
const workerBeforeRecords = readFileSync(join(__dirname, "../src/lib/pwa/fixtures/sw-without-records.txt"), "utf8");
if (!worker.includes("PAGE_LOADING_MS = 1_000")) throw new Error("sw.js changed; update this spec");

async function startReleases(upstream: string, cuts: boolean) {
  const { build } = await (await fetch(`${upstream}/pod-assets.json`)).json() as { build: string };
  const site = { release: 1, worker, down: false, filesBeforeFailure: Infinity, downloads: 0 };
  const rename = (text: string) => text
    .replaceAll(build, `${build}r${site.release}`)
    .replace(/(chunks\/[\w~-]+)\.(js|css)/g, `$1.r${site.release}.$2`);
  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url!, "http://pod");
    const fail = () => { if (cuts) request.socket.destroy(); else response.writeHead(503).end(); };
    try {
      if (site.down) return fail();
      if (url.pathname === "/sw.js") return response.writeHead(200, { "content-type": "application/javascript", "cache-control": "no-store" }).end(site.worker);
      const file = /^(\/_next\/static\/chunks\/[\w~-]+)\.r(\d+)\.(js|css)$/.exec(url.pathname);
      if (file) {
        if (Number(file[2]) !== site.release) return response.writeHead(404).end();
        if (site.downloads >= site.filesBeforeFailure) return fail();
        site.downloads += 1;
      }
      const chunks: Buffer[] = [];
      for await (const part of request) chunks.push(part as Buffer);
      const answer = await fetch(upstream + (file ? `${file[1]}.${file[3]}` : url.pathname + url.search), {
        method: request.method, redirect: "manual",
        headers: Object.fromEntries(Object.entries(request.headers).filter(([name, value]) => typeof value === "string" && !["host", "connection", "accept-encoding", "content-length", "transfer-encoding", "origin", "if-none-match", "upgrade"].includes(name))) as Record<string, string>,
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      });
      const type = answer.headers.get("content-type") ?? "";
      const headers = Object.fromEntries([...answer.headers].filter(([name]) => !["content-encoding", "content-length", "transfer-encoding", "connection", "etag"].includes(name)));
      const body = Buffer.from(await answer.arrayBuffer());
      const named = file || url.pathname === "/" || url.pathname === "/pod-assets.json";
      response.writeHead(answer.status, headers).end(named && /html|javascript|css|json/.test(type) ? rename(body.toString("utf8")) : body);
    } catch { if (!response.headersSent) response.writeHead(502); response.end(); }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { site, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, close: () => { server.closeAllConnections(); server.close(); } };
}

/** The release of the saved home page, and how many scripts and styles are saved for each release. */
const savedFiles = (page: Page) => page.evaluate(async () => {
  const cache = await caches.open("lifeos-shell-v38");
  const files: Record<string, number> = {};
  for (const { url } of await cache.keys()) {
    const release = /\/chunks\/.+\.(r\d+)\.(?:js|css)$/.exec(url)?.[1];
    if (release) files[release] = (files[release] ?? 0) + 1;
  }
  const home = await (await cache.match("/"))?.text();
  return { home: home && /\.(r\d+)\.js/.exec(home)?.[1], files };
});
const releases = async (page: Page) => Object.keys((await savedFiles(page)).files).sort();
const expectApp = (page: Page) => expect(page.getByRole("heading", { name: "Events", level: 1 })).toBeVisible();
async function expectGym(page: Page) {
  await openDockTab(page, "Gym");
  await expect(page.getByRole("heading", { name: "Gym", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "This screen didn’t load" })).toHaveCount(0);
}

for (const [name, engine] of [["Chromium, cut connections", chromium], ["WebKit, error answers", webkit]] as const) {
  test.describe(name, () => {
    test.setTimeout(240_000);
    let context: BrowserContext;
    let server: Awaited<ReturnType<typeof startReleases>>;
    let close: () => Promise<void>;
    test.beforeEach(async ({ baseURL }) => {
      server = await startReleases(baseURL!, engine === chromium);
      const browser = await engine.launch();
      context = await browser.newContext({ serviceWorkers: "allow", viewport: { width: 393, height: 852 }, timezoneId: "America/Chicago", locale: "en-US" });
      close = async () => { await browser.close(); server.close(); };
    });
    test.afterEach(async () => { await close(); });

    async function open() {
      const page = await context.newPage();
      await startInApp(page);
      await page.goto(server.url);
      await expectApp(page);
      return page;
    }
    /** Launches Pod after a deploy and waits until that release is saved. */
    async function launch(release: number) {
      server.site.release = release;
      const page = await open();
      await expect.poll(async () => (await savedFiles(page)).home, { timeout: 30_000 }).toBe(`r${release}`);
      return page;
    }

    test("an open page keeps working through five releases, and closed ones leave two", async () => {
      const first = await launch(1);
      await first.waitForFunction(() => navigator.serviceWorker.controller);
      await first.reload();
      await expectApp(first);
      const each = (await savedFiles(first)).files.r1;
      for (const release of [2, 3, 4, 5]) await (await launch(release)).close();
      await first.waitForTimeout(1_100);
      await (await launch(5)).close();
      await expect.poll(() => releases(first)).toEqual(["r1", "r4", "r5"]);
      expect((await savedFiles(first)).files).toEqual({ r1: each, r4: each, r5: each });
      // Its files are gone from the server.
      await expectGym(first);
      await first.close();

      const last = await open();
      await last.waitForTimeout(1_100);
      const again = await open();
      await expect.poll(() => releases(again)).toEqual(["r4", "r5"]);
      server.site.down = true;
      await last.reload();
      await expectApp(last);
      await expectGym(last);
    });

    test("Settings verifies and saves an update without reloading the open app", async () => {
      const page = await launch(1);
      await page.waitForFunction(() => navigator.serviceWorker.controller);
      await page.setViewportSize({ width: 320, height: 568 });
      await openMoreScreen(page, "Settings");
      await openSettingsGroup(page, "Advanced");
      const region = page.getByRole("region", { name: "Offline access" });
      const button = region.getByRole("button", { name: "Check now" });
      const status = region.getByRole("status");
      await button.click();
      await expect(status).toContainText("Up to date");
      expect(await region.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      expect(await button.evaluate((el: HTMLElement) => el.offsetHeight)).toBeGreaterThanOrEqual(44);

      Object.assign(server.site, { release: 2, downloads: 0, filesBeforeFailure: 3 });
      await button.click();
      await expect(status).toContainText("update isn’t ready");
      expect((await savedFiles(page)).home).toBe("r1");
      server.site.filesBeforeFailure = Infinity;
      await button.click();
      await expect(status).toContainText("Update saved", { timeout: 15_000 });
      expect((await savedFiles(page)).home).toBe("r2");
      await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();

      server.site.down = true;
      await button.click();
      await expect(status).toContainText("Pod can open offline");
      await page.reload();
      await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
      // Verify that the page actually booted from the new release with the server down.
      expect(await page.evaluate(() => [...document.scripts].some(script => script.src.includes(".r2.js")))).toBe(true);
      await expectGym(page);
    });

    test("an interrupted update leaves the old app working and continues later", async () => {
      const page = await launch(1);
      await page.waitForFunction(() => navigator.serviceWorker.controller);
      const each = (await savedFiles(page)).files.r1;
      Object.assign(server.site, { release: 2, downloads: 0, filesBeforeFailure: 12 });
      await page.reload();
      await expectApp(page);
      await expect.poll(async () => (await savedFiles(page)).files.r2).toBe(12);
      expect((await savedFiles(page)).home).toBe("r1");
      server.site.down = true;
      for (let count = 0; count < 3; count += 1) { await page.reload(); await expectApp(page); }
      await expectGym(page);
      const preview = page.getByRole("region", { name: "Exercise preview" });
      await preview.getByRole("button", { name: /Smith Bench Press/ }).click();
      await expect(preview.locator(".form-frames")).toBeVisible();

      // Neither tool has been opened on this release. Both must work with
      // just the scripts saved before the interruption.
      await page.getByRole("button", { name: /^Past workouts/ }).click();
      await expect(page.getByRole("searchbox", { name: "Search workout history" })).toBeVisible();
      await page.getByRole("button", { name: "Close Gym" }).click();
      // The exercise preview scrolled the profile button off screen.
      await openDockTab(page, "Gym");
      await expect(page.locator("html")).toHaveAttribute("data-lifeos-scrolled", "false");
      await openMoreScreen(page, "To Do");
      await openDocument(page);
      await expect(page.getByRole("textbox", { name: "Document body" })).toBeVisible();

      Object.assign(server.site, { down: false, downloads: 0, filesBeforeFailure: Infinity });
      await (await launch(2)).close();
      expect(server.site.downloads).toBe(each - 12);
      expect((await savedFiles(page)).files).toEqual({ r1: each, r2: each });
    });

    test("phones with the earlier worker upgrade safely, and can roll back to it", async () => {
      server.site.worker = workerBeforeRecords;
      const old = await launch(1);
      await old.waitForFunction(() => navigator.serviceWorker.controller);
      await old.reload();
      await expectApp(old);
      await (await launch(2)).close();

      // Browsers may throttle automatic update checks across rapid reloads.
      // Exercise both migrations with the new worker actually controlling the page.
      async function changeWorker(page: Page, script: string, release: number) {
        // A navigation can already have an automatic update in flight. Keep the
        // old controller before switching the server so we cannot miss a fast
        // controllerchange or mistake a completed update check for activation.
        await page.waitForFunction(() => navigator.serviceWorker.controller?.state === "activated");
        const previous = await page.evaluateHandle(() => navigator.serviceWorker.controller);
        server.site.worker = script;
        server.site.release = release;
        try {
          await expect.poll(() => page.evaluate(async old => {
            const registration = await navigator.serviceWorker.ready;
            if (navigator.serviceWorker.controller === old && !registration.installing && !registration.waiting) {
              await registration.update();
            }
            const current = navigator.serviceWorker.controller;
            return current !== old && current?.state === "activated" && current === registration.active;
          }, previous), { timeout: 30_000, intervals: [500, 1_000, 2_000] }).toBe(true);
        } finally {
          await previous.dispose();
        }
      }

      await changeWorker(old, worker, 3);
      await (await launch(3)).close();
      await old.waitForTimeout(1_100);
      await (await launch(3)).close();
      await old.waitForTimeout(1_100);
      const upgraded = await launch(3);
      expect(await releases(old)).toEqual(["r1", "r2", "r3"]);
      await expectGym(old);
      await old.close();
      await expect.poll(async () => { await upgraded.waitForTimeout(1_100); await upgraded.reload(); return releases(upgraded); }, { timeout: 30_000 }).toEqual(["r3"]);

      await changeWorker(upgraded, workerBeforeRecords, 1);
      const back = await launch(1);
      server.site.down = true;
      await back.reload();
      await expectApp(back);
      await expectGym(back);
      expect((await savedFiles(back)).home).toBe("r1");
    });

    test("full storage gives up the release before, not the saved app", async () => {
      test.skip(engine !== chromium, "Only Chromium can set a storage limit in a test");
      await (await launch(1)).close();
      const page = await launch(2);
      await page.waitForTimeout(1_100);
      const each = (await savedFiles(page)).files.r2;
      const session = await context.newCDPSession(page);
      const origin = new URL(server.url).origin;
      const { usage } = await session.send("Storage.getUsageAndQuota", { origin });
      await session.send("Storage.overrideQuotaForOrigin", { origin, quotaSize: usage + 500_000 });
      server.site.release = 3;
      await page.reload();
      await expectApp(page);
      await expect.poll(async () => (await savedFiles(page)).files, { timeout: 30_000 }).toEqual({ r2: each, r3: each });
      await expect.poll(async () => (await savedFiles(page)).home).toBe("r3");
      await expectGym(page);
      server.site.down = true;
      await expectGym(await open());
    });
  });
}
